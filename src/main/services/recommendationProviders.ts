import { kugouCommonParams, kugouMobileHeaders, kugouMobileSign, kugouSignedQuery, parseKugouTicket } from '../adapters/kugouAdapter';
import { mapKugouRecommendation, mapNeteaseRecommendation, mapQqRecommendation } from './recommendationTracks';
import type { HttpClient } from '../http';
import type { AppleMusicClient } from '../adapters/applemusicAdapter';
import type { BodianAdapter } from '../adapters/bodianAdapter';
import { callNcmModule } from '../ncm/ncmApi';
import { cleanMetadataText } from '../parsers/metadataText';
import type { PlaylistSummary, Track } from '../types';
import { qqComm, qqCredential } from './qqSession';
import { recommendationCalendarDate, type ConstellationReader } from './recommendationSnapshots';
import type { FlowProvider, FlowSource } from './recommendationFlow';

const qqUrl = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const rows = (value: unknown): Record<string, any>[] => Array.isArray(value) ? value : [];
const tracks = (value: unknown, mapper: (row: Record<string, any>) => Track | null): Track[] =>
  rows(value).map(mapper).filter((track): track is Track => !!track);
const emptyTracks = () => ({ kind: 'tracks' as const, tracks: [] });

export async function readNeteaseRecommendation(module: string, cookie: string) {
  const { status, body } = await callNcmModule(module, { cookie });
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

export function kugouRecommendationDate(value: unknown): string | undefined {
  const text = String(value ?? '');
  const match = text.match(/^(20\d{2})[-/]?(\d{2})[-/]?(\d{2})(?:$|[ T])/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  if (/^\d{10}(?:\d{3})?$/.test(text)) return recommendationCalendarDate(Number(text) * (text.length === 10 ? 1000 : 1));
  return undefined;
}

export function createConstellationReader(http: HttpClient, apple?: AppleMusicClient): ConstellationReader {
  return async (source, cookie, date, calendarDate) => {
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

export function createFlowProviders(http: HttpClient, bodian?: BodianAdapter): Record<FlowSource, FlowProvider> {
  return {
    'netease-fm': { pull: async cookie => {
      const body = await readNeteaseRecommendation('personal_fm', cookie);
      return tracks(body?.data, mapNeteaseRecommendation);
    } },
    'qq-radio': { pull: async cookie => {
      const data = await qqRecommendationRpc(http, cookie, 'music.radioProxy.MbTrackRadioSvr', 'get_radio_track', { id: 99, num: 10 });
      return tracks(data?.tracks, mapQqRecommendation);
    } },
    'bodian-recommend': { pull: async cookie => {
      if (!bodian) throw new Error('波点推荐适配器未连接');
      return bodian.fetchRecommendations(cookie);
    } },
  };
}
