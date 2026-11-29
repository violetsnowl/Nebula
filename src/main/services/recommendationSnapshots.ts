import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CookieStore } from '../cookieStore';
import type { PlaylistSummary, Track } from '../types';

export const constellationSources = {
  'netease-daily': 'netease', 'netease-playlists': 'netease',
  'qq-daily': 'qq', 'qq-radar': 'qq', 'kugou-daily': 'kugou',
  'applemusic-mixes': 'applemusic',
} as const;
export type ConstellationSource = keyof typeof constellationSources;
export type RecommendationPlatform = typeof constellationSources[ConstellationSource];
export type ConstellationContent = (
  | { kind: 'tracks'; tracks: Track[] }
  | { kind: 'playlists'; playlists: PlaylistSummary[] }
) & { date?: string };
export type ConstellationSnapshot = ConstellationContent & {
  source: ConstellationSource; platform: RecommendationPlatform; date: string;
  fetchedAt: number; refreshAt: number; stale: boolean;
  playbackHints?: Record<string, 'needs-fallback' | 'unplayable'>;
};
export type ConstellationResult =
  | { status: 'ready'; snapshot: ConstellationSnapshot; retryAt?: number }
  | { status: 'notLoggedIn' | 'accountChanged' | 'empty' | 'unavailable'; retryAt?: number };
export type ConstellationReader = (source: ConstellationSource, cookie: string, date: string, calendarDate: string) => Promise<ConstellationContent>;

const chinaOffset = 8 * 3600_000;
const refreshOffset = 6 * 3600_000;
const dayMs = 24 * 3600_000;
export const recommendationCalendarDate = (time: number) => new Date(time + chinaOffset).toISOString().slice(0, 10);

export function constellationPeriod(time: number): { date: string; refreshAt: number } {
  const shifted = time + chinaOffset - refreshOffset;
  return {
    date: new Date(shifted).toISOString().slice(0, 10),
    refreshAt: (Math.floor(shifted / dayMs) + 1) * dayMs - chinaOffset + refreshOffset,
  };
}

export const recommendationAccountKey = (cookie: string) => createHash('sha256').update(cookie).digest('hex');

export function readRecommendationFile<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T ?? fallback; }
  catch { return fallback; }
}

export function writeRecommendationFile(file: string, data: unknown): void {
  const temp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
}

type Stored = { account: string; snapshot: ConstellationSnapshot };

export class RecommendationSnapshots {
  private readonly file: string;
  private readonly latest: Partial<Record<ConstellationSource, Stored>>;
  private readonly active = new Map<string, Promise<ConstellationResult>>();
  private readonly cooldown = new Map<ConstellationSource, { until: number; status: 'empty' | 'unavailable' }>();
  private readonly generation = new Map<RecommendationPlatform, number>();

  constructor(directory: string, private readonly cookies: CookieStore, private readonly read: ConstellationReader,
    private readonly now: () => number = Date.now) {
    this.file = path.join(directory, 'recommendation-snapshots.json');
    const saved = readRecommendationFile<Partial<Record<ConstellationSource, Stored>>>(this.file, {});
    this.latest = {};
    for (const source of Object.keys(constellationSources) as ConstellationSource[]) {
      const platform = constellationSources[source];
      const cookie = cookies.getHeader(platform);
      const entry = saved[source];
      if (cookie && entry?.account === this.accountKey(platform, cookie) && entry.snapshot?.source === source) this.latest[source] = entry;
    }
    cookies.onChange(platform => {
      if (platform !== 'netease' && platform !== 'qq' && platform !== 'kugou' && platform !== 'applemusic') return;
      this.generation.set(platform, (this.generation.get(platform) ?? 0) + 1);
      for (const source of Object.keys(constellationSources) as ConstellationSource[]) {
        if (constellationSources[source] !== platform) continue;
        delete this.latest[source];
        this.cooldown.delete(source);
      }
      this.persist();
    });
  }

  private persist(): void {
    try { writeRecommendationFile(this.file, this.latest); } catch { console.warn('[Recommendation] 快照未能写入磁盘'); }
  }

  private accountKey(platform: RecommendationPlatform, cookie: string): string {
    return recommendationAccountKey(platform === 'applemusic' ? `${cookie}:${this.cookies.get(platform)?.updatedAt ?? ''}` : cookie);
  }

  private forDisplay(snapshot: ConstellationSnapshot): ConstellationSnapshot {
    if (snapshot.source !== 'kugou-daily' || snapshot.kind !== 'tracks') return snapshot;
    const playbackHints = Object.fromEntries(snapshot.tracks.map(track => [track.id, 'needs-fallback' as const]));
    return { ...snapshot, playbackHints };
  }

  async get(source: ConstellationSource): Promise<ConstellationResult> {
    const platform = constellationSources[source];
    const cookie = this.cookies.getHeader(platform);
    if (!cookie) return { status: 'notLoggedIn' };
    const account = this.accountKey(platform, cookie);
    const generation = this.generation.get(platform) ?? 0;
    const period = constellationPeriod(this.now());
    const entry = this.latest[source];
    const previous = entry?.account === account ? entry.snapshot : undefined;
    if (previous && this.now() < previous.refreshAt) return { status: 'ready', snapshot: this.forDisplay(previous) };
    const fallback = (status: 'empty' | 'unavailable', retryAt?: number): ConstellationResult => previous
      ? { status: 'ready', snapshot: this.forDisplay({ ...previous, stale: true }), retryAt } : { status, retryAt };
    const waiting = this.cooldown.get(source);
    if (waiting && waiting.until > this.now()) return fallback(waiting.status, waiting.until);
    const key = `${source}:${generation}:${period.date}`;
    const pending = this.active.get(key);
    if (pending) return pending;
    const sameAccount = () => (this.generation.get(platform) ?? 0) === generation && this.cookies.getHeader(platform) === cookie;
    const fail = (status: 'empty' | 'unavailable'): ConstellationResult => {
      const retryAt = this.now() + 60_000;
      this.cooldown.set(source, { until: retryAt, status });
      return fallback(status, retryAt);
    };
    const task = (async (): Promise<ConstellationResult> => {
      try {
        const content = await this.read(source, cookie, period.date, recommendationCalendarDate(this.now()));
        if (!sameAccount()) return { status: 'accountChanged' };
        if (constellationPeriod(this.now()).date !== period.date) {
          const newer = this.latest[source];
          return newer?.account === account && newer.snapshot.refreshAt > this.now()
            ? { status: 'ready', snapshot: this.forDisplay(newer.snapshot) } : fallback('unavailable');
        }
        if (!(content.kind === 'tracks' ? content.tracks.length : content.playlists.length)) return fail('empty');
        const date = content.date ?? period.date;
        const refreshAt = period.refreshAt + (date > period.date ? dayMs : 0);
        const snapshot = { ...content, date, refreshAt, source, platform, fetchedAt: this.now(), stale: false };
        this.latest[source] = { account, snapshot };
        this.cooldown.delete(source);
        this.persist();
        return { status: 'ready', snapshot: this.forDisplay(snapshot) };
      } catch {
        if (!sameAccount()) return { status: 'accountChanged' };
        if (constellationPeriod(this.now()).date !== period.date) return fallback('unavailable');
        return fail('unavailable');
      }
    })();
    this.active.set(key, task);
    try { return await task; } finally { this.active.delete(key); }
  }
}
