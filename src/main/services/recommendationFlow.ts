import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { CookieStore } from '../cookieStore';
import type { Track } from '../types';
import { readRecommendationFile, recommendationAccountKey, writeRecommendationFile } from './recommendationSnapshots';

export const flowSources = { 'netease-fm': 'netease', 'qq-radio': 'qq', 'bodian-recommend': 'bodian' } as const;
export type FlowSource = keyof typeof flowSources;
export type FlowFeedback = 'like' | 'dislike' | 'skip';
export type FlowProvider = {
  pull: (cookie: string) => Promise<Track[]>;
  feedback?: (track: Track, action: FlowFeedback, cookie: string) => Promise<void>;
};
export type FlowHistoryEntry = { source: FlowSource; track: Track; playedAt: number };
export type FlowState = {
  id: string;
  source: FlowSource;
  queue: Track[];
  history: FlowHistoryEntry[];
  status: 'ready' | 'loading' | 'waiting' | 'empty' | 'unavailable' | 'ended';
  endReason?: 'empty' | 'duplicate' | 'upstream';
  retryAt?: number;
};
type Entry = FlowHistoryEntry & { account: string };
type FeedbackEntry = { source: FlowSource; trackId: string; action: FlowFeedback; at: number; account: string };
type Ledger = { history: Entry[]; feedback: FeedbackEntry[] };
type Session = {
  id: string; source: FlowSource; account: string; cookie: string;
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
    cookies.onChange(platform => {
      if (platform !== 'netease' && platform !== 'qq' && platform !== 'bodian') return;
      if (this.current && flowSources[this.current.source] === platform) this.close(this.current.id);
      const history = this.ledger.history.filter(entry => flowSources[entry.source] !== platform);
      const feedback = this.ledger.feedback.filter(entry => flowSources[entry.source] !== platform);
      if (history.length === this.ledger.history.length && feedback.length === this.ledger.feedback.length) return;
      this.ledger.history = history; this.ledger.feedback = feedback;
      this.persist();
    });
  }

  private visible(source: FlowSource, account: string): boolean {
    const cookie = this.cookies.getHeader(flowSources[source]);
    return !!cookie && recommendationAccountKey(cookie) === account;
  }

  private persist(): void {
    try { writeRecommendationFile(this.file, this.ledger); } catch { console.warn('[Recommendation] 星流记录未能写入磁盘'); }
  }

  private state(session: Session): FlowState {
    const waiting = session.retryAt > this.now();
    return { id: session.id, source: session.source, queue: [...session.queue], history: [...session.history],
      status: session.queue.length ? 'ready' : session.pending ? 'loading' : session.endReason ? 'ended' : waiting ? 'waiting' : session.result,
      ...(session.endReason ? { endReason: session.endReason } : {}),
      ...(waiting ? { retryAt: session.retryAt } : {}) };
  }

  private session(id: string): Session | undefined {
    return this.current?.id === id ? this.current : undefined;
  }

  async open(source: FlowSource): Promise<{status: 'notLoggedIn' | 'closed'} | {status: 'open'; state: FlowState}> {
    const cookie = this.cookies.getHeader(flowSources[source]);
    if (!cookie) return { status: 'notLoggedIn' };
    if (this.current?.source === source && this.current.cookie === cookie) {
      const existing = this.current;
      await existing.pending;
      return this.current === existing ? { status: 'open', state: this.state(existing) } : { status: 'closed' };
    }
    const session: Session = { id: randomUUID(), source, cookie, account: recommendationAccountKey(cookie),
      queue: [], seen: new Set(), taken: new Map(), acknowledged: new Set(), history: [], errors: 0, retryAt: 0, result: 'empty' };
    this.current = session;
    await this.refill(session);
    return this.current === session ? { status: 'open', state: this.state(session) } : { status: 'closed' };
  }

  peek(id: string): FlowState | null {
    const session = this.session(id);
    return session ? this.state(session) : null;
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
        const request = this.providers[session.source].pull(session.cookie);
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
