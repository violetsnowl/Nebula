import { kugouCommonParams, kugouMobileHeaders, kugouMobileSign, kugouSignedQuery, parseKugouTicket } from '../adapters/kugouAdapter';
import { mapKugouRecommendation, mapNeteaseRecommendation, mapQishuiRecommendation, mapQqRecommendation } from './recommendationTracks';
import type { HttpClient } from '../http';
import type { AppleMusicClient } from '../adapters/applemusicAdapter';
import type { BodianAdapter } from '../adapters/bodianAdapter';
import type { QishuiAdapter } from '../adapters/qishuiAdapter';
import type { SpotifyAdapter } from '../adapters/spotifyAdapter';
import type { YtmusicAdapter } from '../adapters/ytmusicAdapter';
import { callNcmModule } from '../ncm/ncmApi';
import { cleanMetadataText } from '../parsers/metadataText';
import type { PlaylistSummary, Track } from '../types';
import { qqComm, qqCredential } from './qqSession';
import { readKugouCards, readKugouPersonalFm, readKugouRanks } from './recommendationKugou';
import { createBufferedFeed, createSeedRadio } from './recommendationRadio';
import { recommendationCalendarDate, type ConstellationReader, type ConstellationTrackList } from './recommendationSnapshots';
import type { FlowProvider, FlowSource } from './recommendationFlow';
import { NETEASE_SCENE_GROUPS, type FlowOptions, type FlowSceneGroup } from '../../lib/recommendation/flowModes';

const qqUrl = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const rows = (value: unknown): Record<string, any>[] => Array.isArray(value) ? value : [];
const tracks = (value: unknown, mapper: (row: Record<string, any>) => Track | null): Track[] =>
  rows(value).map(mapper).filter((track): track is Track => !!track);
const emptyTracks = () => ({ kind: 'tracks' as const, tracks: [] });

export async function readNeteaseRecommendation(module: string, cookie: string, query: Record<string, unknown> = {}) {
  const { status, body } = await callNcmModule(module, { ...query, cookie });
  if (status !== 200 || Number(body?.code) !== 200) throw new Error('网易云推荐暂不可用');
  return body;
}

export async function qqRecommendationRpc(http: HttpClient, cookie: string, module: string, method: string, param: Record<string, unknown>) {
  const payload = await http.requestJson<{code?: number; req_0?: {code?: number; data?: any}}>(qqUrl, {
    platform: 'qq', method: 'POST', cookie, timeoutMs: 8000,
    body: { comm: qqComm(qqCredential(cookie)), req_0: { module, method, param } },
  });
  if (payload.code !== 0 || payload.req_0?.code !== 0) throw new Error('QQ 推荐暂不可用');
  return payload.req_0.data;
}

function qqDailyId(payload: unknown, date: string): number | undefined {
  const ids = new Set<number>();
  const visit = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const entry = raw as { id?: unknown; subtype?: unknown; time?: unknown };
    const id = Number(entry.id);
    const timestamp = Number(entry.time) * 1000;
    if (Number(entry.subtype) === 510 && /^[1-9]\d*$/.test(String(entry.id)) && Number.isSafeInteger(id)
      && timestamp > 0 && timestamp < 8e15 && recommendationCalendarDate(timestamp) === date) ids.add(id);
    for (const child of Object.values(raw)) visit(child);
  };
  visit(payload);
  return ids.size === 1 ? ids.values().next().value : undefined;
}

/** QQ 歌单广场「推荐」上限：接口一次最多给 60 张，翻页无效。 */
const QQ_SQUARE_SIZE = 60;
/** QQ 首页 feed「为你打造」货架里，除每日 30 首（510）外的另一张日更歌单（新发风向）的卡片 subtype。 */
const QQ_FEED_NEW_WIND_SUBTYPE = 511;
const QQ_RANKS = [{ id: 'week', type: 2, name: '听歌排行 · 本周' }, { id: 'year', type: 4, name: '听歌排行 · 年榜' }] as const;
/** Spotify「为你制作」页有上百张歌单，只取页面靠前的这些（每日 Mix 等排在前面）。 */
const SPOTIFY_MADE_LIMIT = 30;
/** 网易云首页货架：翻页读几页（实测第 1 页 5 块、第 2 页 5 块、第 3 页空）。 */
const NETEASE_HOME_PAGES = 2;
/** 首页货架里不当「推荐歌单」的块：榜单、最近收听。 */
const NETEASE_HOME_SKIP = /TOPLIST|RECENT|HISTORY/;

function qqFeedPlaylistId(payload: unknown, subtype: number): string | undefined {
  const ids = new Set<string>();
  const visit = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const entry = raw as { id?: unknown; type?: unknown; subtype?: unknown };
    if (Number(entry.type) === 500 && Number(entry.subtype) === subtype && /^[1-9]\d{0,15}$/.test(String(entry.id))) ids.add(String(entry.id));
    for (const child of Object.values(raw)) visit(child);
  };
  visit(payload);
  return ids.size === 1 ? ids.values().next().value : undefined;
}

/** 歌单广场条目 `List[].Playlist.basic` → 摘要；没有可用 tid 的跳过，数量缺失记 0。 */
export function mapQqSquarePlaylists(list: unknown): PlaylistSummary[] {
  const seen = new Set<string>();
  return rows(list).flatMap(entry => {
    const basic = entry?.Playlist?.basic;
    const id = typeof basic?.tid === 'number' && Number.isSafeInteger(basic.tid) && basic.tid > 0 ? String(basic.tid) : '';
    const name = cleanMetadataText(basic?.title);
    if (!id || !name || seen.has(id)) return [];
    seen.add(id);
    const cover = [basic.cover?.default_url, basic.cover?.big_url, basic.cover?.medium_url, basic.cover?.small_url]
      .find((url): url is string => typeof url === 'string' && /^https?:\/\//.test(url)) ?? '';
    return [{ id, name, cover: cover.replace(/^http:/, 'https:'), trackCount: Number(basic.song_cnt) || 0 }];
  });
}

/** 首页货架的块 → 歌单摘要（只收 resourceType=list 的卡，去掉榜单和最近收听块，同 id 只留第一张）。 */
export function mapNeteaseHomePlaylists(blocks: unknown): PlaylistSummary[] {
  const seen = new Set<string>();
  return rows(blocks).flatMap(block => {
    if (NETEASE_HOME_SKIP.test(String(block?.blockCode ?? ''))) return [];
    return rows(block?.creatives).flatMap(creative => rows(creative?.resources)).flatMap(resource => {
      const id = String(resource?.resourceId ?? '');
      const name = cleanMetadataText(resource?.uiElement?.mainTitle?.title);
      if (resource?.resourceType !== 'list' || !/^\d+$/.test(id) || !name || seen.has(id)) return [];
      seen.add(id);
      return [{ id, name, cover: String(resource?.uiElement?.image?.imageUrl ?? '').replace(/^http:/, 'https:'), trackCount: 0 }];
    });
  });
}

/** 风格日推的答复 → 一张内联曲目列表，名字带上账号选的风格（如「风格日推 · 民谣 / R&B」）。导出给回归用。 */
export function mapNeteaseStyleDaily(data: unknown): ConstellationTrackList[] {
  const raw = (data ?? {}) as { dailySongs?: unknown; tags?: { tagVOList?: unknown } };
  const list = tracks(raw.dailySongs, row => mapNeteaseRecommendation(row));
  const tags = rows(raw.tags?.tagVOList).map(tag => cleanMetadataText(tag?.tagName)).filter(Boolean);
  const name = tags.length ? `风格日推 · ${tags.join(' / ')}` : '风格日推';
  return list.length ? [{ id: 'style', name, cover: list.find(track => track.cover)?.cover ?? '', tracks: list }] : [];
}

const rankList = (id: string, name: string, tracks: Track[]): ConstellationTrackList[] =>
  tracks.length ? [{ id, name, cover: tracks.find(track => track.cover)?.cover ?? '', tracks }] : [];

export function kugouRecommendationDate(value: unknown): string | undefined {
  const text = String(value ?? '');
  const match = text.match(/^(20\d{2})[-/]?(\d{2})[-/]?(\d{2})(?:$|[ T])/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  if (/^\d{10}(?:\d{3})?$/.test(text)) return recommendationCalendarDate(Number(text) * (text.length === 10 ? 1000 : 1));
  return undefined;
}

/** 读推荐歌单需要带账号令牌的适配器（令牌会在适配器里续期，不能在这里自己拼请求）。 */
export type ConstellationAdapters = {
  bodian?: Pick<BodianAdapter, 'fetchDiscoverSummaries' | 'fetchFeaturedSummaries'>;
  spotify?: Pick<SpotifyAdapter, 'fetchMadeForYou'>;
};

export function createConstellationReader(http: HttpClient, apple?: AppleMusicClient, adapters: ConstellationAdapters = {}): ConstellationReader {
  return async (source, cookie, date, calendarDate) => {
    if (source === 'bodian-discover') {
      if (!adapters.bodian) throw new Error('波点适配器未连接');
      return { kind: 'playlists', playlists: await adapters.bodian.fetchDiscoverSummaries(cookie) };
    }
    if (source === 'bodian-featured') {
      if (!adapters.bodian) throw new Error('波点适配器未连接');
      return { kind: 'playlists', playlists: await adapters.bodian.fetchFeaturedSummaries(cookie) };
    }
    if (source === 'spotify-made') {
      if (!adapters.spotify) throw new Error('Spotify 适配器未连接');
      return { kind: 'playlists', playlists: (await adapters.spotify.fetchMadeForYou()).slice(0, SPOTIFY_MADE_LIMIT) };
    }
    if (source === 'kugou-cards') return { kind: 'trackLists', lists: await readKugouCards(http, cookie) };
    if (source === 'kugou-rank') return { kind: 'trackLists', lists: await readKugouRanks(http, cookie) };
    if (source === 'qq-playlists') {
      const data = await qqRecommendationRpc(http, cookie, 'music.playlist.PlaylistSquare', 'GetRecommendFeed', { From: 0, Size: QQ_SQUARE_SIZE });
      return { kind: 'playlists', playlists: mapQqSquarePlaylists(data?.List) };
    }
    if (source === 'qq-rank') {
      const lists: ConstellationTrackList[] = [];
      for (const rank of QQ_RANKS) {
        const data = await qqRecommendationRpc(http, cookie, 'music.individuation.ListenReportSvr', 'GetRank', { type: rank.type, uin: '', version: 'v2', token: '' });
        lists.push(...rankList(rank.id, rank.name, tracks(data?.rank, row => mapQqRecommendation(row?.track))));
      }
      return { kind: 'trackLists', lists };
    }
    if (source === 'qq-foryou') {
      const feed = await qqRecommendationRpc(http, cookie, 'music.recommend.RecommendFeed', 'get_recommend_feed', {
        direction: 0, page: 1, v_cache: [], v_uniq: [], s_num: 0,
      });
      const id = qqFeedPlaylistId(feed, QQ_FEED_NEW_WIND_SUBTYPE);
      if (!id) return { kind: 'playlists', playlists: [] };
      const data = await qqRecommendationRpc(http, cookie, 'music.srfDissInfo.DissInfo', 'CgiGetDiss', { disstid: Number(id), song_begin: 0, song_num: 1, tag: true });
      if (Number(data?.code ?? 0) !== 0) throw new Error('QQ 为你打造详情暂不可用');
      // 网页身份读不到昵称，标题形如「的新发风向」：去掉悬空的「的」。
      const name = cleanMetadataText(data?.dirinfo?.title).replace(/^的/, '');
      const cover = String(data?.dirinfo?.picurl ?? '').replace(/^http:/, 'https:');
      return { kind: 'playlists', playlists: name ? [{ id, name, cover, trackCount: Number(data?.dirinfo?.songnum) || 0 }] : [] };
    }
    if (source === 'netease-style') {
      // 风格日推（#383，NCM 4.41 的 xeapi 通道）：按账号已选的风格每天另给 30 首；只读，不调 recommend_category_set 改风格
      const { status, body } = await callNcmModule('recommend_category_songs', { cookie });
      if (status !== 200 || Number(body?.code) !== 200) throw new Error('网易云风格日推暂不可用');
      return { kind: 'trackLists', lists: mapNeteaseStyleDaily(body?.data) };
    }
    if (source === 'netease-rank') {
      // login_status 的正文没有顶层 code，身份在 data.profile（未登录时 profile 为空）
      const account = await callNcmModule('login_status', { cookie });
      const uid = Number(account.body?.data?.profile?.userId ?? account.body?.profile?.userId);
      if (account.status !== 200 || !Number.isSafeInteger(uid) || uid <= 0) throw new Error('网易云账号信息暂不可用');
      const lists: ConstellationTrackList[] = [];
      for (const rank of [{ id: 'week', type: 1, field: 'weekData', name: '听歌排行 · 本周' }, { id: 'all', type: 0, field: 'allData', name: '听歌排行 · 全部' }]) {
        const { status, body } = await callNcmModule('user_record', { cookie, uid, type: rank.type });
        if (status !== 200 || Number(body?.code) !== 200 || !Array.isArray(body?.[rank.field])) throw new Error('网易云听歌排行暂不可用');
        lists.push(...rankList(rank.id, rank.name, tracks(body[rank.field], row => mapNeteaseRecommendation(row?.song))));
      }
      return { kind: 'trackLists', lists };
    }
    if (source === 'netease-home') {
      const blocks: unknown[] = [];
      let cursor = '';
      for (let page = 0; page < NETEASE_HOME_PAGES; page++) {
        const { status, body } = await callNcmModule('homepage_block_page', { cookie, refresh: !cursor, timestamp: Date.now(), ...(cursor ? { cursor } : {}) });
        if (status !== 200 || Number(body?.code) !== 200) throw new Error('网易云首页推荐暂不可用');
        blocks.push(...rows(body?.data?.blocks));
        const next = body?.data?.hasMore ? body?.data?.cursor : undefined;
        if (!next) break;
        cursor = typeof next === 'string' ? next : JSON.stringify(next);
      }
      return { kind: 'playlists', playlists: mapNeteaseHomePlaylists(blocks) };
    }
    if (source === 'applemusic-mixes') {
      if (!apple) throw new Error('Apple Music 页面桥未连接');
      return { kind: 'playlists', playlists: await apple.personalMixes() };
    }
    if (source === 'netease-daily') {
      const body = await readNeteaseRecommendation('recommend_songs', cookie);
      return { kind: 'tracks', tracks: tracks(body?.data?.dailySongs, mapNeteaseRecommendation) };
    }
    if (source === 'netease-playlists') {
      const body = await readNeteaseRecommendation('recommend_resource', cookie);
      const playlists: PlaylistSummary[] = rows(body?.recommend).flatMap(row => {
        const name = cleanMetadataText(row?.name);
        return /^\d+$/.test(String(row?.id)) && name ? [{ id: String(row.id), name,
          cover: String(row.picUrl ?? ''), trackCount: Number(row.trackCount) || 0, platform: 'netease' as const }] : [];
      });
      return { kind: 'playlists', playlists };
    }
    if (source === 'qq-daily') {
      const feed = await qqRecommendationRpc(http, cookie, 'music.recommend.RecommendFeed', 'get_recommend_feed', {
        direction: 0, page: 1, v_cache: [], v_uniq: [], s_num: 0,
      });
      const todayId = qqDailyId(feed, calendarDate);
      const id = todayId ?? (date !== calendarDate ? qqDailyId(feed, date) : undefined);
      if (!id) return emptyTracks();
      const data = await qqRecommendationRpc(http, cookie, 'music.srfDissInfo.DissInfo', 'CgiGetDiss', {
        disstid: id, song_begin: 0, song_num: 30, tag: true,
      });
      if (Number(data?.code ?? 0) !== 0) throw new Error('QQ 日推详情暂不可用');
      return { kind: 'tracks', date: todayId ? calendarDate : date, tracks: tracks(data?.songlist, row => mapQqRecommendation(row?.track ?? row)) };
    }
    if (source === 'qq-radar') {
      const unique = new Map<string, Track>();
      for (let page = 1; page <= 4 && unique.size < 30; page++) {
        const data = await qqRecommendationRpc(http, cookie, 'music.recommend.TrackRelationServer', 'GetRadarSong', { Page: page });
        for (const track of tracks(data?.VecSongs, row => mapQqRecommendation(row?.Track ?? row))) unique.set(track.id, track);
        if (!(data?.HasMore === true || data?.HasMore === 1) || !data?.VecSongs?.length) break;
      }
      return { kind: 'tracks', tracks: [...unique.values()].slice(0, 30) };
    }
    const ticket = parseKugouTicket(cookie);
    if (!ticket?.mobile) throw new Error('酷狗日推需要手机扫码登录');
    const params = kugouCommonParams(ticket, { platform: 'ios' });
    const data = await http.requestJson<{ status?: number; error_code?: number; errcode?: number; data?: Record<string, any> }>(
      'https://gateway.kugou.com/everyday_song_recommend?' + kugouSignedQuery(params, kugouMobileSign), {
      platform: 'kugou', method: 'POST', cookie: '', timeoutMs: 8000,
      headers: { ...kugouMobileHeaders(ticket.mid, ticket.dfid || '-', params.clienttime), 'x-router': 'everydayrec.service.kugou.com' },
    });
    if (data.status !== 1 || Number(data.error_code ?? data.errcode ?? 0) !== 0) throw new Error('酷狗日推暂不可用');
    const upstream = kugouRecommendationDate(data.data?.creation_date);
    if (!upstream || (upstream !== date && upstream !== calendarDate)) return emptyTracks();
    return { kind: 'tracks', date: upstream, tracks: tracks(data.data?.song_list, mapKugouRecommendation) };
  };
}

/** 星流来源要用的适配器（令牌在适配器里续期，不能在这里自己拼请求）；没传的来源会报「适配器未连接」。 */
export type FlowAdapters = {
  bodian?: Pick<BodianAdapter, 'fetchRecommendations'>;
  qishui?: Pick<QishuiAdapter, 'car'>;
  spotify?: Pick<SpotifyAdapter, 'fetchLikedSeeds' | 'fetchRadioTracks'>;
  ytmusic?: Pick<YtmusicAdapter, 'fetchLikedSeeds' | 'fetchRadioTracks'>;
};

/** 汽水车机推荐流一次要的曲目数（每次交出一小批，余下的留给下一次补货）。 */
const QISHUI_FEED_COUNT = 20;
/** 汽水场景目录的缓存时长（按车机账号分开存）。 */
const QISHUI_SCENES_TTL = 10 * 60_000;

/** 网易云私人 FM 的模式（`personal_fm_mode` 的 mode / submode）；默认流仍走原来的 `personal_fm`，零变化。 */
export function neteaseFmQuery(options?: FlowOptions): Record<string, unknown> | null {
  if (options?.mode === 'familiar') return { mode: 'FAMILIAR' };
  if (options?.mode === 'explore') return { mode: 'EXPLORE' };
  if (options?.mode === 'scene' && options.scene) return { mode: 'SCENE_RCMD', submode: options.scene };
  return null;
}

/** 汽水私人 FM 的模式（`/feed/song-tab/` 的 feed_preference）：熟悉 = preference familiar，探索 = preference fresh，场景 = scene id。 */
export function qishuiFeedOptions(options?: FlowOptions): { preference?: string; scene?: string } {
  if (options?.mode === 'familiar') return { preference: 'familiar' };
  if (options?.mode === 'explore') return { preference: 'fresh' };
  if (options?.mode === 'scene' && options.scene) return { scene: options.scene };
  return {};
}

export function createFlowProviders(http: HttpClient, adapters: FlowAdapters = {}): Record<FlowSource, FlowProvider> {
  const need = <T,>(adapter: T | undefined, name: string): T => {
    if (!adapter) throw new Error(`${name}适配器未连接`);
    return adapter;
  };
  // 汽水：请求计数决定首次请求标记；新会话（含换模式）从头计，选中场景的时刻也在这时重记。
  let qishuiRequests = 0;
  let qishuiGeneration = 0;
  let qishuiSelectedAt = 0;
  const qishui = createBufferedFeed<FlowOptions>(async options => {
    const mine = qishuiGeneration;
    if (qishuiRequests === 0) qishuiSelectedAt = Date.now();
    const items = await need(adapters.qishui, '汽水').car.fetchFeedItems(qishuiRequests, QISHUI_FEED_COUNT, { ...qishuiFeedOptions(options), selectedAt: qishuiSelectedAt });
    if (mine === qishuiGeneration) qishuiRequests++; // 读到一半被重置的旧请求不能给新会话的计数加一
    return tracks(items, mapQishuiRecommendation);
  });
  let qishuiScenes: { account: string; at: number; groups: FlowSceneGroup[] } | undefined;
  const readQishuiScenes = async (): Promise<FlowSceneGroup[]> => {
    const car = need(adapters.qishui, '汽水').car;
    const account = car.loadCredential()?.userId ?? '';
    if (qishuiScenes && qishuiScenes.account === account && Date.now() - qishuiScenes.at < QISHUI_SCENES_TTL) return qishuiScenes.groups;
    // 按平台给的分组原样排；分组没有名字的并进「场景」
    const groups: FlowSceneGroup[] = [];
    for (const scene of await car.fetchFeedModes()) {
      const name = scene.group || '场景';
      let group = groups.find(item => item.name === name);
      if (!group) groups.push(group = { id: `group-${groups.length}`, name, scenes: [] });
      group.scenes.push({ id: scene.id, name: scene.name });
    }
    qishuiScenes = { account, at: Date.now(), groups };
    return groups;
  };
  const spotify = createSeedRadio({
    seeds: () => need(adapters.spotify, 'Spotify').fetchLikedSeeds(),
    radio: seed => need(adapters.spotify, 'Spotify').fetchRadioTracks(seed.sourceId),
  });
  const ytmusic = createSeedRadio({
    seeds: () => need(adapters.ytmusic, 'YouTube Music').fetchLikedSeeds(),
    radio: seed => need(adapters.ytmusic, 'YouTube Music').fetchRadioTracks(seed.sourceId),
  });
  return {
    'netease-fm': {
      pull: async (cookie, options) => {
        const query = neteaseFmQuery(options);
        const body = query ? await readNeteaseRecommendation('personal_fm_mode', cookie, query) : await readNeteaseRecommendation('personal_fm', cookie);
        return tracks(body?.data, mapNeteaseRecommendation);
      },
      scenes: async () => NETEASE_SCENE_GROUPS.map(group => ({ ...group, scenes: group.scenes.map(scene => ({ ...scene })) })),
    },
    'qq-radio': { pull: async cookie => {
      const data = await qqRecommendationRpc(http, cookie, 'music.radioProxy.MbTrackRadioSvr', 'get_radio_track', { id: 99, num: 10 });
      return tracks(data?.tracks, mapQqRecommendation);
    } },
    'bodian-recommend': { pull: async cookie => {
      if (!adapters.bodian) throw new Error('波点推荐适配器未连接');
      return adapters.bodian.fetchRecommendations(cookie);
    } },
    'qishui-fm': {
      pull: (_cookie, options) => qishui.pull(options),
      reset: () => { qishuiGeneration++; qishuiRequests = 0; qishui.reset(); },
      scenes: () => readQishuiScenes(),
      ready: () => !!adapters.qishui?.car.loadCredential(),
    },
    'kugou-fm': {
      pull: (cookie, options) => readKugouPersonalFm(http, cookie, options),
      ready: cookie => !!parseKugouTicket(cookie)?.mobile,
    },
    'spotify-radio': { pull: () => spotify.pull(), reset: spotify.reset },
    'ytmusic-radio': { pull: () => ytmusic.pull(), reset: ytmusic.reset },
  };
}
