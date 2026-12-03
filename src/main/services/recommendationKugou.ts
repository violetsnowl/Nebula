import crypto from 'node:crypto';
import { KUGOU_MOBILE_APPID, KUGOU_MOBILE_CLIENTVER, kugouCommonParams, kugouMobileHeaders, kugouMobileSign, kugouParamsKey, kugouSignedQuery, parseKugouTicket } from '../adapters/kugouAdapter';
import type { HttpClient } from '../http';
import type { Track } from '../types';
import type { FlowOptions } from '../../lib/recommendation/flowModes';
import type { ConstellationTrackList } from './recommendationSnapshots';
import { mapKugouCardRecommendation, mapKugouRecommendation } from './recommendationTracks';

/**
 * 酷狗的推荐卡与听歌排行（Folia 首页同源；接口地址与参数参考 Folia 与 MIT 许可的 KuGouMusicApi，代码自写）。
 * 签名、公共参数、请求头与日推同一套手机端协议，需要手机扫码登录取得的票据。
 */

/** 推荐卡：card_id → 兜底名字（正常用接口返回的 card_title）。顺序即 Folia 的顺序。 */
export const KUGOU_CARDS = [
  { id: 3006, name: 'VIP 专属推荐' },
  { id: 3001, name: '私人专属好歌' },
  { id: 3004, name: '小众宝藏佳作' },
  { id: 3014, name: '喜欢这首歌的 TA 也喜欢' },
  { id: 3101, name: '概念 er 新推' },
  { id: 3005, name: '潮流尝鲜' },
] as const;
const CARD_PAGE_SIZE = 30;

/** 听歌排行：list_type 0 = 最近一周前 120 首，1 = 全部累计前 120 首。 */
export const KUGOU_RANKS = [
  { id: 'week', type: 0, name: '听歌排行 · 本周' },
  { id: 'all', type: 1, name: '听歌排行 · 累计' },
] as const;

type Reply = { status?: number; error_code?: number; errcode?: number; data?: Record<string, any> };
const accepted = (reply: Reply) => reply?.status === 1 && Number(reply.error_code ?? reply.errcode ?? 0) === 0;
const tracksOf = (rows: unknown): Track[] => {
  const seen = new Set<string>();
  return (Array.isArray(rows) ? rows : []).flatMap(row => {
    const track = mapKugouCardRecommendation(row);
    if (!track || seen.has(track.id)) return [];
    seen.add(track.id);
    return [track];
  });
};

/** 6 张推荐卡，每张 30 首；没歌的卡跳过，任何一次请求失败整体失败（不缓存残缺的一份）。 */
export async function readKugouCards(http: HttpClient, cookie: string): Promise<ConstellationTrackList[]> {
  const ticket = parseKugouTicket(cookie);
  if (!ticket?.mobile) throw new Error('酷狗推荐卡需要手机扫码登录');
  const body = { tagid: '', u_info: '', source_mixsong: '' };
  const lists: ConstellationTrackList[] = [];
  for (const card of KUGOU_CARDS) {
    const params = kugouCommonParams(ticket, { card_id: card.id, area_code: 1, platform: 'ios', module_id: 1, ver: 'v2', pagesize: CARD_PAGE_SIZE, clientver: 12500 });
    const query = kugouSignedQuery(params, p => kugouMobileSign(p, JSON.stringify(body)));
    const reply = await http.requestJson<Reply>(`https://gateway.kugou.com/youth/v1/song/single_card_recommend?${query}`, {
      platform: 'kugou', method: 'POST', body, cookie: '', timeoutMs: 8000,
      headers: kugouMobileHeaders(ticket.mid, ticket.dfid || '-', params.clienttime),
    });
    if (!accepted(reply)) throw new Error('酷狗推荐卡暂不可用');
    const tracks = tracksOf(reply.data?.song_list);
    if (!tracks.length) continue;
    const title = typeof reply.data?.card_info?.card_title === 'string' ? reply.data.card_info.card_title.trim() : '';
    lists.push({ id: `card-${card.id}`, name: title || card.name, cover: tracks.find(track => track.cover)?.cover ?? '', tracks });
  }
  return lists;
}

/** 酷狗客户端的 RSA 公钥（KuGouMusicApi 内置常量）。 */
const RANK_PUBLIC_KEY = '-----BEGIN PUBLIC KEY-----\nMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDIAG7QOELSYoIJvTFJhMpe1s/gbjDJX51HBNnEl5HXqTW6lQ7LC8jr9fWZTwusknp+sVGzwd40MwP6U5yDE27M/X1+UR4tvOGOqp94TJtQ1EPnWGWXngpeIW5GxoQGao1rmYWAu6oi1z9XkChrsUdC6DJE5E221wf/4WLFxwAtRQIDAQAB\n-----END PUBLIC KEY-----';

/** 无填充的原始 RSA（明文右侧补零到密钥长度），结果为定长大写 hex：排行接口的 `p` 字段就是这样加密 `{clienttime, token}`。 */
export function kugouRankSignature(payload: { clienttime: number; token: string }): string {
  const jwk = crypto.createPublicKey(RANK_PUBLIC_KEY).export({ format: 'jwk' });
  const big = (value: string | undefined) => BigInt('0x' + Buffer.from(String(value), 'base64url').toString('hex'));
  const modulus = big(jwk.n), exponent = big(jwk.e);
  const size = Math.ceil(modulus.toString(2).length / 8);
  const message = Buffer.alloc(size);
  const plain = Buffer.from(JSON.stringify(payload));
  if (plain.length > size) throw new Error('酷狗排行签名内容过长');
  plain.copy(message);
  let result = 1n, base = BigInt('0x' + message.toString('hex')) % modulus, power = exponent;
  while (power > 0n) {
    if (power & 1n) result = (result * base) % modulus;
    base = (base * base) % modulus;
    power >>= 1n;
  }
  return result.toString(16).padStart(size * 2, '0').toUpperCase();
}

/** 本周 / 累计两张听歌排行；没有收听记录的时段跳过。 */
export async function readKugouRanks(http: HttpClient, cookie: string): Promise<ConstellationTrackList[]> {
  const ticket = parseKugouTicket(cookie);
  if (!ticket?.mobile) throw new Error('酷狗听歌排行需要手机扫码登录');
  const lists: ConstellationTrackList[] = [];
  for (const rank of KUGOU_RANKS) {
    const clienttime = Math.floor(Date.now() / 1000);
    const body = { t_userid: ticket.userid, userid: ticket.userid, list_type: rank.type, area_code: 1, cover: 2,
      p: kugouRankSignature({ clienttime, token: ticket.token }) };
    const params = kugouCommonParams(ticket, { plat: 0 }, clienttime);
    const query = kugouSignedQuery(params, p => kugouMobileSign(p, JSON.stringify(body)));
    const reply = await http.requestJson<Reply>(`https://listenservice.kugou.com/v2/get_list?${query}`, {
      platform: 'kugou', method: 'POST', body, cookie: '', timeoutMs: 8000,
      headers: kugouMobileHeaders(ticket.mid, ticket.dfid || '-', params.clienttime),
    });
    if (!accepted(reply)) throw new Error('酷狗听歌排行暂不可用');
    const tracks = tracksOf(reply.data?.lists);
    if (!tracks.length) continue;
    lists.push({ id: rank.id, name: rank.name, cover: tracks.find(track => track.cover)?.cover ?? '', tracks });
  }
  return lists;
}

/**
 * 酷狗私人 FM（猜你喜欢，Folia 的 `getPersonalFm` 同源；参数参考 MIT 许可的 KuGouMusicApi `module/personal_fm.js`，代码自写）。
 * 接口 `/v2/personal_recommend` 是读写混用的：`action` 可取 play / login / garbage（不喜欢）/ click_red（红心）/ black_singer / download 等。
 * 这里只发 Folia 默认的取下一批形态：`action=play`，不带 hash / songid / playtime / cur_mark / is_overplay，
 * 即没有任何「正在播哪首、播了多久、喜不喜欢」的上报，也不调用任何反馈动作。
 * `mode`：默认 `normal`（推荐），选「小众」发 `small`；`peak`（30 秒高潮）、`radio` 与歌曲池不接。
 */
export async function readKugouPersonalFm(http: HttpClient, cookie: string, options?: FlowOptions): Promise<Track[]> {
  const ticket = parseKugouTicket(cookie);
  if (!ticket?.mobile) throw new Error('酷狗私人 FM 需要手机扫码登录');
  const time = Date.now();
  const body = {
    appid: KUGOU_MOBILE_APPID, clienttime: time, mid: ticket.mid, action: 'play', recommend_source_locked: 0, song_pool_id: 0,
    callerid: 0, m_type: 1, platform: 'ios', area_code: 1, remain_songcnt: 0, clientver: KUGOU_MOBILE_CLIENTVER,
    is_overplay: 0, mode: options?.mode === 'small' ? 'small' : 'normal', fakem: 'ca981cfc583a4c37f28d2d49000013c16a0a', key: kugouParamsKey(time),
    userid: ticket.userid, kguid: ticket.userid, token: ticket.token,
  };
  const params = kugouCommonParams(ticket);
  const query = kugouSignedQuery(params, p => kugouMobileSign(p, JSON.stringify(body)));
  const reply = await http.requestJson<Reply>(`https://gateway.kugou.com/v2/personal_recommend?${query}`, {
    platform: 'kugou', method: 'POST', body, cookie: '', timeoutMs: 8000,
    headers: { ...kugouMobileHeaders(ticket.mid, ticket.dfid || '-', params.clienttime), 'x-router': 'persnfm.service.kugou.com' },
  });
  if (!accepted(reply)) throw new Error('酷狗私人 FM 暂不可用');
  // 歌曲行与日推同形状（filename / songname / author_name / hash_320…），走日推的映射。
  const seen = new Set<string>();
  return (Array.isArray(reply.data?.song_list) ? reply.data.song_list : []).flatMap((row: Record<string, any>) => {
    // 私人 FM 的行没有 sizable_cover，封面在 trans_param.union_cover（带 {size} 占位）。
    const track = mapKugouRecommendation({ ...row, sizable_cover: row?.sizable_cover || row?.trans_param?.union_cover });
    if (!track || seen.has(track.id)) return [];
    seen.add(track.id);
    return [track];
  });
}
