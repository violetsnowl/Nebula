import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { CookieKey, CookieStore } from '../cookieStore';
import type { Track } from '../types';
import { flowModeKey, normalizeFlowOptions, type FlowOptions, type FlowSceneGroup } from '../../lib/recommendation/flowModes';
import { readRecommendationFile, recommendationAccountKey, writeRecommendationFile } from './recommendationSnapshots';

/** 星流来源 → 产出曲目的平台（也是 `Track.platform` 必须等于的值）。 */
export const flowSources = {
  'netease-fm': 'netease', 'qq-radio': 'qq', 'bodian-recommend': 'bodian',
  'qishui-fm': 'qishui', 'kugou-fm': 'kugou', 'spotify-radio': 'spotify', 'ytmusic-radio': 'ytmusic',
} as const;
export type FlowSource = keyof typeof flowSources;
export type FlowFeedback = 'like' | 'dislike' | 'skip';
export type FlowProvider = {
  /** `options` 是会话的模式 / 场景（默认流是空对象）；提供者按来源自己的参数表翻译，不调任何反馈接口。 */
  pull: (cookie: string, options?: FlowOptions) => Promise<Track[]>;
  /** 有场景可选的来源：场景分组（网易云是内置清单，汽水读车机 `/feed/mode/`）。读不到抛错，前端只隐藏「场景」。 */
  scenes?: (cookie: string) => Promise<FlowSceneGroup[]>;
  feedback?: (track: Track, action: FlowFeedback, cookie: string) => Promise<void>;
  /** 有状态的来源（种子、电台、读到一半的批次）：每开一个新会话前清空。 */
  reset?: () => void;
  /** 登录记录是否够用（如酷狗要手机扫码票据）；不够就按未登录处理，不去请求上游。 */
  ready?: (cookie: string) => boolean;
};
/** 存登录的条目：多数就是平台本身；汽水的星流用车机授权（qishui-car），不是 PC 扫码登录（qishui）。 */
export const flowCookieKey = (source: FlowSource): CookieKey => source === 'qishui-fm' ? 'qishui-car' : flowSources[source];
/** 令牌会轮换 / 续期的来源：登录记录变化不等于换账号。 */
const renewing: ReadonlySet<FlowSource> = new Set<FlowSource>(['qishui-fm', 'spotify-radio', 'ytmusic-radio']);
/**
 * 账号标识：多数平台是登录记录的哈希；Spotify / YouTube Music 的访问令牌每小时轮换且没有可读的账号号，用常量（换号靠登出清理）；
 * 汽水车机票据续期会换票据，用票据里的 userId。
 */
export function flowAccountKey(source: FlowSource, cookie: string): string {
  if (source === 'spotify-radio' || source === 'ytmusic-radio') return recommendationAccountKey(source);
  if (source === 'qishui-fm') {
    try {
      const userId = JSON.parse(cookie)?.userId;
      if (typeof userId === 'string' && userId) return recommendationAccountKey(`qishui-car:${userId}`);
    } catch { /* 不是预期的票据，退回整串哈希 */ }
  }
  return recommendationAccountKey(cookie);
}
export type FlowHistoryEntry = { source: FlowSource; track: Track; playedAt: number };
export type FlowState = {
  id: string;
  source: FlowSource;
  queue: Track[];
  history: FlowHistoryEntry[];
  /** 本会话的模式 / 场景；默认流是空对象。 */
  options?: FlowOptions;
  status: 'ready' | 'loading' | 'waiting' | 'empty' | 'unavailable' | 'ended';
  endReason?: 'empty' | 'duplicate' | 'upstream';
  retryAt?: number;
};
type Entry = FlowHistoryEntry & { account: string };
type FeedbackEntry = { source: FlowSource; trackId: string; action: FlowFeedback; at: number; account: string };
type Ledger = { history: Entry[]; feedback: FeedbackEntry[] };
type Session = {
  id: string; source: FlowSource; account: string; cookie: string; options: FlowOptions; modeKey: string;
  queue: Track[]; seen: Set<string>; taken: Map<string, Track>; acknowledged: Set<string>;
  history: FlowHistoryEntry[]; errors: number; retryAt: number;
  result: 'ready' | 'empty' | 'unavailable'; pending?: Promise<void>;
  endReason?: FlowState['endReason'];
};

const historyLimit = 200;
const prefetchThreshold = 3;
const queueLimit = 12;
const firstCooldown = 2_000;
const maxCooldown = 120_000;

export class RecommendationFlow {
  private current?: Session;
  private readonly file: string;
  private readonly ledger: Ledger;
  private readonly pulls = new Map<FlowSource, Promise<Track[]>>();

  constructor(directory: string, private readonly cookies: CookieStore, private readonly providers: Record<FlowSource, FlowProvider>,
    private readonly now: () => number = Date.now) {
    this.file = path.join(directory, 'recommendation-flow.json');
    const saved = readRecommendationFile<Partial<Ledger>>(this.file, {});
    this.ledger = {
      history: (Array.isArray(saved.history) ? saved.history : []).filter(entry => this.visible(entry.source, entry.account)).slice(-historyLimit),
      feedback: (Array.isArray(saved.feedback) ? saved.feedback : []).filter(entry => this.visible(entry.source, entry.account)).slice(-historyLimit),
    };
    cookies.onChange(key => {
      const affected = (Object.keys(flowSources) as FlowSource[]).filter(source => flowCookieKey(source) === key);
      if (!affected.length) return;
      const cookie = cookies.getHeader(key);
      // 令牌轮换 / 续期：仍然登录且账号没变就什么都不动；账号变了或登出才收会话、清记录。
      const kept = (source: FlowSource, account: string) => renewing.has(source) && !!cookie && flowAccountKey(source, cookie) === account;
      if (this.current && affected.includes(this.current.source) && !kept(this.current.source, this.current.account)) this.close(this.current.id);
      const history = this.ledger.history.filter(entry => !affected.includes(entry.source) || kept(entry.source, entry.account));
      const feedback = this.ledger.feedback.filter(entry => !affected.includes(entry.source) || kept(entry.source, entry.account));
      if (history.length === this.ledger.history.length && feedback.length === this.ledger.feedback.length) return;
      this.ledger.history = history; this.ledger.feedback = feedback;
      this.persist();
    });
  }

  private visible(source: FlowSource, account: string): boolean {
    const cookie = this.cookies.getHeader(flowCookieKey(source));
    return !!cookie && flowAccountKey(source, cookie) === account;
  }

  private persist(): void {
    try { writeRecommendationFile(this.file, this.ledger); } catch { console.warn('[Recommendation] 星流记录未能写入磁盘'); }
  }

  private state(session: Session): FlowState {
    const waiting = session.retryAt > this.now();
    return { id: session.id, source: session.source, queue: [...session.queue], history: [...session.history], options: { ...session.options },
      status: session.queue.length ? 'ready' : session.pending ? 'loading' : session.endReason ? 'ended' : waiting ? 'waiting' : session.result,
      ...(session.endReason ? { endReason: session.endReason } : {}),
      ...(waiting ? { retryAt: session.retryAt } : {}) };
  }

  private session(id: string): Session | undefined {
    return this.current?.id === id ? this.current : undefined;
  }

  /**
   * 开会话。`rawOptions` 是模式 / 场景（缺省 = 默认流）；会话按「来源 + 账号 + 模式」区分：换模式不复用旧队列，
   * 旧会话收掉、提供者先 `reset`，新会话从新模式的第一批开始。非法的模式 / 场景抛 `invalid-mode`。
   */
  async open(source: FlowSource, rawOptions?: unknown): Promise<{status: 'notLoggedIn' | 'closed'} | {status: 'open'; state: FlowState}> {
    const options = normalizeFlowOptions(source, rawOptions);
    const modeKey = flowModeKey(options);
    const cookie = this.cookies.getHeader(flowCookieKey(source));
    if (!cookie || this.providers[source]?.ready?.(cookie) === false) return { status: 'notLoggedIn' };
    const account = flowAccountKey(source, cookie);
    if (this.current?.source === source && this.current.account === account && this.current.modeKey === modeKey) {
      const existing = this.current;
      existing.cookie = cookie;
      await existing.pending;
      return this.current === existing ? { status: 'open', state: this.state(existing) } : { status: 'closed' };
    }
    const session: Session = { id: randomUUID(), source, cookie, account, options, modeKey,
      queue: [], seen: new Set(), taken: new Map(), acknowledged: new Set(), history: [], errors: 0, retryAt: 0, result: 'empty' };
    this.providers[source]?.reset?.();
    this.current = session;
    await this.refill(session);
    return this.current === session ? { status: 'open', state: this.state(session) } : { status: 'closed' };
  }

  peek(id: string): FlowState | null {
    const session = this.session(id);
    return session ? this.state(session) : null;
  }

  /** 来源的场景分组；读不到（或来源没有场景）按 `unavailable`，登录不够用按 `notLoggedIn`，都不进会话、不写任何东西。 */
  async scenes(source: FlowSource): Promise<{ status: 'ok'; groups: FlowSceneGroup[] } | { status: 'notLoggedIn' | 'unavailable' }> {
    const cookie = this.cookies.getHeader(flowCookieKey(source));
    if (!cookie || this.providers[source]?.ready?.(cookie) === false) return { status: 'notLoggedIn' };
    const read = this.providers[source]?.scenes;
    if (!read) return { status: 'unavailable' };
    try {
      const groups = (await read(cookie)).filter(group => group.scenes.length);
      return groups.length ? { status: 'ok', groups } : { status: 'unavailable' };
    } catch { return { status: 'unavailable' }; }
  }

  async fill(id: string): Promise<FlowState | null> {
    const session = this.session(id);
    if (!session) return null;
    await this.refill(session);
    return this.current === session ? this.state(session) : null;
  }

  async take(id: string): Promise<{ track: Track | null; state: FlowState } | null> {
    const session = this.session(id);
    if (!session) return null;
    if (!session.queue.length) await this.refill(session);
    if (this.current !== session) return null;
    const track = session.queue.shift() ?? null;
    if (track) {
      session.taken.set(track.id, track);
      if (session.taken.size > historyLimit) session.taken.delete(session.taken.keys().next().value!);
      if (session.queue.length <= prefetchThreshold) void this.refill(session);
    }
    return { track, state: this.state(session) };
  }

  played(id: string, trackId: string): boolean {
    const session = this.session(id);
    const track = session?.taken.get(trackId);
    if (!session || !track) return false;
    if (session.acknowledged.has(trackId)) return true;
    session.acknowledged.add(trackId);
    const entry = { source: session.source, track, playedAt: this.now() };
    session.history.push(entry);
    if (session.history.length > historyLimit) session.history.shift();
    this.ledger.history.push({ ...entry, account: session.account });
    if (this.ledger.history.length > historyLimit) this.ledger.history.shift();
    this.persist();
    return true;
  }

  feedback(id: string, trackId: string, action: FlowFeedback): boolean {
    const session = this.session(id);
    if (!session?.taken.has(trackId) || !(['like', 'dislike', 'skip'] as const).includes(action)) return false;
    this.ledger.feedback.push({ source: session.source, trackId, action, account: session.account, at: this.now() });
    if (this.ledger.feedback.length > historyLimit) this.ledger.feedback.shift();
    this.persist();
    return true;
  }

  recent(): FlowHistoryEntry[] {
    return this.ledger.history.filter(entry => this.visible(entry.source, entry.account)).slice().reverse()
      .map(({ source, track, playedAt }) => ({ source, track, playedAt }));
  }

  close(id: string): boolean {
    if (!this.session(id)) return false;
    this.current = undefined;
    return true;
  }

  closeCurrent(): void { this.current = undefined; }

  private refill(session: Session): Promise<void> {
    if (session.pending) return session.pending;
    if (this.current !== session || session.endReason || session.queue.length > prefetchThreshold || session.retryAt > this.now()) return Promise.resolve();
    const task = Promise.resolve().then(async () => {
      try {
        const predecessor = this.pulls.get(session.source);
        if (predecessor) await predecessor.catch(() => undefined);
        if (this.current !== session) return;
        const request = this.providers[session.source].pull(this.cookies.getHeader(flowCookieKey(session.source)) ?? session.cookie, session.options);
        this.pulls.set(session.source, request);
        let batch: Track[];
        try { batch = await request; } finally { this.pulls.delete(session.source); }
        if (this.current !== session) return;
        let added = 0;
        for (const track of batch) {
          if (session.queue.length >= queueLimit) break;
          if (track.platform !== flowSources[session.source] || !track.sourceId || session.seen.has(track.sourceId)) continue;
          session.seen.add(track.sourceId);
          session.queue.push(track);
          added++;
        }
        if (added) {
          session.result = 'ready'; session.errors = 0; session.retryAt = 0;
        } else if (session.source === 'bodian-recommend') session.endReason = batch.length ? 'duplicate' : 'empty';
        else this.cooldown(session, 'empty');
      } catch {
        if (this.current === session) {
          if (session.source === 'bodian-recommend') session.endReason = 'upstream';
          else this.cooldown(session, 'unavailable');
        }
      } finally { session.pending = undefined; }
    });
    session.pending = task;
    return task;
  }

  private cooldown(session: Session, reason: 'empty' | 'unavailable'): void {
    session.result = reason;
    session.errors++;
    session.retryAt = this.now() + Math.min(maxCooldown, firstCooldown * 2 ** (session.errors - 1));
  }
}
