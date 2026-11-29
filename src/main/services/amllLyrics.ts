import type { HttpClient } from '../http';
import type { Lyric, Track } from '../types';
import { fromTtml } from '../parsers/ttml';
import { LYRIC_ID_ORDER, normalizeLyricId, type LyricIdKey, type LyricIds } from './lyricSourceIds';
import { recordingMatch, searchKeyword } from './recordingMatch';

/*
 * AMLL 社区逐字歌词库（api.amll.dev）客户端。
 * GET /v1/lyrics/get?<键>=<值>：命中 200 + { status, data: { …id 列表…, lyrics: "<tt …>" } }；没收录 404。
 * 按平台 id 最多试 3 次；补查先搜歌名、在本地核对歌手和版本，再按 AMLL 记录 id 取歌词。请求不带 Cookie / 账号信息。
 */

const BASE_URL = 'https://api.amll.dev/v1/lyrics/get';
const QUERY_KEY: Record<LyricIdKey, string> = { ncm: 'ncmMusicId', qq: 'qqMusicId', apple: 'appleMusicId', spotify: 'spotifyId', isrc: 'isrc' };
const RECORD_KEY: Record<LyricIdKey, string> = { ncm: 'ncmMusicIds', qq: 'qqMusicIds', apple: 'appleMusicIds', spotify: 'spotifyIds', isrc: 'isrcs' };

const REQUEST_TIMEOUT_MS = 3000;
const MAX_REQUESTS = 3;
const SEARCH_PAGE_SIZE = 50;
const SEARCH_CANDIDATES = 2;
const HIT_TTL_MS = 24 * 3600_000;
const MISS_TTL_MS = 6 * 3600_000;
const BREAKER_MS = 5 * 60_000;
const CACHE_MAX = 1000;
/** 响应体上限（字符）；TTML 本身另有 2MB 上限。 */
const BODY_MAX = 4 * 1024 * 1024;

/** AMLL 记录里列出的各类 id。 */
export type AmllRecord = Record<LyricIdKey, string[]>;
export interface AmllHit {
  lyric: Lyric;
  /** 命中时用的是哪一类 id。 */
  matchedBy: LyricIdKey;
  /** 用来查的那个 id。 */
  id: string;
  record: AmllRecord;
}
export interface AmllNamedHit {
  id: string;
  lyric: Lyric;
  /** 搜索结果无时长、专辑也不一致时，需要用现有歌词时间轴确认。 */
  needsAlignment: boolean;
}
/** LyricService 依赖的最小接口，测试里可以注入假的。 */
export interface AmllSource {
  lookup(ids: LyricIds): Promise<AmllHit | null>;
  search?(track: Track): Promise<AmllNamedHit[]>;
  lookupRecord?(id: string): Promise<Lyric | null>;
}
export interface AmllOptions {
  timeoutMs?: number;
  /** 测试用：可控时钟。 */
  now?: () => number;
  baseUrl?: string;
}

interface CacheEntry {
  at: number;
  ttl: number;
  value: { lyric: Lyric; record: AmllRecord } | null;
}
interface SearchRow { id: string; titles: string[]; artists: string[]; albums: string[] }

function ids(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number').map(String).slice(0, 20) : [];
}

function recordId(value: unknown): string | undefined {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return undefined;
  return normalizeLyricId('ncm', value);
}

function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).filter((name): name is string => typeof name === 'string' && !!name.trim() && name.length <= 300);
}

export class AmllLyrics implements AmllSource {
  private cache = new Map<string, CacheEntry>();
  private searches = new Map<string, { until: number; rows: SearchRow[] }>();
  private blockedUntil = 0;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly baseUrl: string;

  /** http 只用 requestRaw；这里显式传空 Cookie，请求里不会有任何账号信息。 */
  constructor(private http: Pick<HttpClient, 'requestRaw'>, options: AmllOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.now = options.now ?? Date.now;
    this.baseUrl = options.baseUrl ?? BASE_URL;
  }

  async lookup(query: LyricIds): Promise<AmllHit | null> {
    let requests = 0;
    for (const key of LYRIC_ID_ORDER) {
      const id = normalizeLyricId(key, query[key]);
      if (!id) continue;
      const cached = this.cacheGet(`${key}:${id}`);
      if (cached !== undefined) {
        if (cached) return { ...cached, matchedBy: key, id };
        continue;
      }
      if (this.now() < this.blockedUntil) continue; // 熔断中：只用缓存
      if (requests >= MAX_REQUESTS) break;
      requests++;
      let outcome: CacheEntry['value'] | 'skip';
      try {
        outcome = await this.fetchOne(key, id);
      } catch {
        break; // 超时 / 取消 / 网络错误：不缓存，也不再试后面的 id
      }
      if (outcome === 'skip') continue;
      this.cacheSet(key, id, outcome);
      if (outcome) return { ...outcome, matchedBy: key, id };
    }
    return null;
  }

  async search(track: Track): Promise<AmllNamedHit[]> {
    // 接口按歌名搜。把歌手拼进 q 会漏掉有效结果，歌手交给同录音判定。
    const name = searchKeyword({ ...track, artist: '', artists: [] }).slice(0, 200);
    if (!name || !(track.artists?.length || track.artist)) return [];
    const rows = await this.searchRows(name);
    const candidates = rows.flatMap(({ id, titles, artists, albums }) => {
      const decisions = titles.flatMap((title) => [...albums, ''].map((album) => recordingMatch({
        ...track, title, artist: artists[0] ?? '', artists, album, duration: 0, extra: undefined,
      }, track)));
      const match = decisions.filter((m) => m.ok || m.note === 'missing-duration').sort((a, b) => a.rank - b.rank)[0];
      return match ? [{ id, rank: match.rank, needsAlignment: !match.ok }] : [];
    }).sort((a, b) => a.rank - b.rank).slice(0, SEARCH_CANDIDATES);
    const hits = await Promise.all(candidates.map(async ({ id, needsAlignment }) => {
      const lyric = await this.lookupRecord(id);
      return lyric ? { id, lyric, needsAlignment } : null;
    }));
    return hits.filter((hit): hit is AmllNamedHit => !!hit);
  }

  async lookupRecord(value: string): Promise<Lyric | null> {
    const id = recordId(value);
    if (!id) return null;
    const key = `record:${id}`;
    const cached = this.cacheGet(key);
    if (cached !== undefined) return cached?.lyric ?? null;
    if (this.now() < this.blockedUntil) return null;
    try {
      const data = await this.getData(`${this.baseUrl}?id=${encodeURIComponent(id)}`);
      if (data === 'skip') return null;
      const parsed = data && recordId(data.id) === id ? this.parseLyric(data) : null;
      this.put(key, parsed, parsed ? HIT_TTL_MS : MISS_TTL_MS);
      return parsed?.lyric ?? null;
    } catch {
      return null;
    }
  }

  private async searchRows(name: string): Promise<SearchRow[]> {
    const cached = this.searches.get(name);
    if (cached && cached.until > this.now()) return cached.rows;
    if (this.now() < this.blockedUntil) return [];
    const url = this.baseUrl.replace(/\/get$/, '/search');
    const data = await this.getData(`${url}?q=${encodeURIComponent(name)}`);
    if (data === 'skip') return [];
    const items = Array.isArray(data?.items) ? data.items.slice(0, SEARCH_PAGE_SIZE) : [];
    const rows = items.flatMap((row: unknown) => {
      if (!row || typeof row !== 'object') return [];
      const item = row as Record<string, unknown>;
      const id = recordId(item.id);
      return id ? [{ id, titles: names(item.musicNames), artists: names(item.artistNames), albums: names(item.albumNames) }] : [];
    });
    this.searches.delete(name);
    this.searches.set(name, { until: this.now() + (rows.length ? HIT_TTL_MS : MISS_TTL_MS), rows });
    while (this.searches.size > CACHE_MAX) this.searches.delete(this.searches.keys().next().value!);
    return rows;
  }

  /** 单次请求：命中返回内容，没收录 / 内容不可用返回 null，状态异常（不缓存）返回 'skip'。 */
  private async fetchOne(key: LyricIdKey, id: string): Promise<CacheEntry['value'] | 'skip'> {
    const data = await this.getData(`${this.baseUrl}?${QUERY_KEY[key]}=${encodeURIComponent(id)}`);
    if (!data || data === 'skip') return data;
    const listed = ids(data[RECORD_KEY[key]]).map((value) => normalizeLyricId(key, value));
    // 防串：记录里必须确实列着我们查的这个 id。
    return listed.includes(id) ? this.parseLyric(data) : null;
  }

  private async getData(url: string): Promise<Record<string, unknown> | null | 'skip'> {
    const res = await this.http.requestRaw(url, { platform: 'applemusic', cookie: '', timeoutMs: this.timeoutMs, headers: { Accept: 'application/json' } });
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) {
      this.blockedUntil = this.now() + BREAKER_MS;
      return 'skip';
    }
    if (res.status !== 200) return 'skip';
    if (typeof res.text !== 'string' || res.text.length > BODY_MAX) return null;
    try {
      const data = (JSON.parse(res.text) as { data?: Record<string, unknown> })?.data;
      return data && typeof data === 'object' ? data : null;
    } catch {
      return null;
    }
  }

  private parseLyric(data: Record<string, unknown>): CacheEntry['value'] {
    if (typeof data.lyrics !== 'string') return null;
    const record = {} as AmllRecord;
    for (const k of LYRIC_ID_ORDER) record[k] = ids(data[RECORD_KEY[k]]);
    const lyric = fromTtml(data.lyrics, 'amll');
    return lyric ? { lyric, record } : null;
  }

  private cacheGet(k: string): CacheEntry['value'] | undefined {
    const e = this.cache.get(k);
    if (!e) return undefined;
    if (this.now() - e.at >= e.ttl) {
      this.cache.delete(k);
      return undefined;
    }
    return e.value;
  }

  private put(k: string, value: CacheEntry['value'], ttl: number): void {
    this.cache.delete(k);
    this.cache.set(k, { at: this.now(), ttl, value });
    while (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
  }

  private cacheSet(key: LyricIdKey, id: string, value: CacheEntry['value']): void {
    this.put(`${key}:${id}`, value, value ? HIT_TTL_MS : MISS_TTL_MS);
    if (!value) return;
    // 命中的记录同时列着别的 id：之后按它们查也不用再请求
    for (const k of LYRIC_ID_ORDER) {
      for (const other of value.record[k].slice(0, 5)) {
        const norm = normalizeLyricId(k, other);
        if (norm && !this.cache.has(`${k}:${norm}`)) this.put(`${k}:${norm}`, value, HIT_TTL_MS);
      }
    }
  }
}
