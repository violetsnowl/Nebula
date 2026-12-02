import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountState } from '../../lib/accounts';
import { audioPlayer } from '../../lib/audio/AudioPlayer';
import { toFrontendTrack, type DesktopTrack } from '../../lib/playlist/ipcClient';
import type { FlowSource, FlowState } from '../../main/services/recommendationFlow';

export const flowLabels: Record<FlowSource, string> = {
  'netease-fm': '网易云私人 FM',
  'qq-radio': 'QQ 猜你喜欢',
  'bodian-recommend': '波点推荐',
};

export const flowSourcePlatform: Record<FlowSource, 'netease' | 'qq' | 'bodian'> = {
  'netease-fm': 'netease',
  'qq-radio': 'qq',
  'bodian-recommend': 'bodian',
};

type Entry = { track: DesktopTrack; playbackId: number };
type Alert = 'opening' | 'login' | 'unavailable' | null;
type Session = {
  source: FlowSource;
  accountSig: string;
  id?: string;
  remote?: FlowState;
  entries: Entry[];
  cursor: number;
  target: number;
  busy: boolean;
  timer?: number;
  settleAt: number;
  peekTimer?: number;
  acknowledged: Set<string>;
  lastAlert: Alert;
  lastDirection: -1 | 1;
};
type View = { source: FlowSource; state?: FlowState; entries: Entry[]; cursor: number; alert: Alert; direction: -1 | 1 };
const retained = 40;
const coalesceMs = 110;
let nextPlaybackId = -10000;

function signatureFor(accounts: Record<string, AccountState>, source: FlowSource): string {
  const acc = accounts[flowSourcePlatform[source]];
  return JSON.stringify([!!acc?.loggedIn, acc?.nickname ?? '', acc?.avatarUrl ?? '', acc?.auth ?? '']);
}

export function useRecommendationFlow(enabled: boolean, accounts: Record<string, AccountState>) {
  const [view, setView] = useState<View | null>(null);
  const visibleRef = useRef(false);
  const switchingRef = useRef(false);
  const sessionRef = useRef<Session>();
  const lastSourceRef = useRef<FlowSource | null>(null);
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const operations = useRef(Promise.resolve());
  const queue = useCallback((run: () => Promise<void>) => {
    operations.current = operations.current.then(run).catch(() => {});
  }, []);

  const publish = useCallback((session: Session, alert: Alert = null, direction?: -1 | 1) => {
    if (sessionRef.current !== session) return;
    session.lastAlert = alert;
    if (direction) session.lastDirection = direction;
    if (!visibleRef.current) return;
    setView({
      source: session.source,
      state: session.remote,
      entries: [...session.entries],
      cursor: session.cursor,
      alert,
      direction: session.lastDirection,
    });
  }, []);

  const watchRefill = useCallback(function watchRefill(session: Session) {
    window.clearTimeout(session.peekTimer);
    if (!visibleRef.current) return;
    let checks = 0;
    const peek = async () => {
      if (sessionRef.current !== session || !visibleRef.current || !session.id || session.busy) return;
      try {
        const response = await window.nebulaAPI?.recommendFlowPeek?.(session.id);
        if (sessionRef.current !== session || !visibleRef.current || session.busy || !response?.ok || !response.data) return;
        const before = session.remote;
        session.remote = response.data;
        if (before?.status !== response.data.status || before?.queue.length !== response.data.queue.length ||
            before?.endReason !== response.data.endReason || before?.retryAt !== response.data.retryAt) publish(session);
        if (++checks < 30 && response.data.queue.length <= 3 && !response.data.endReason && !response.data.retryAt &&
            (response.data.status === 'ready' || response.data.status === 'loading')) {
          session.peekTimer = window.setTimeout(peek, 360);
        }
      } catch { /* 只读观察，不重试网络请求 */ }
    };
    session.peekTimer = window.setTimeout(peek, 180);
  }, [publish]);

  const flush = useCallback(async function flush(session: Session) {
    if (sessionRef.current !== session || !visibleRef.current || session.busy || !session.id) return;
    if (session.target === session.cursor) return;
    if (session.settleAt > performance.now()) {
      session.timer = window.setTimeout(() => void flush(session), Math.ceil(session.settleAt - performance.now()));
      return;
    }
    session.busy = true;
    window.clearTimeout(session.peekTimer);
    try {
      while (session.target >= session.entries.length && sessionRef.current === session && visibleRef.current) {
        if (session.remote?.endReason && !session.remote.queue.length) break;
        if (session.remote?.retryAt && session.remote.retryAt > Date.now() && !session.remote.queue.length) break;
        const taking = window.nebulaAPI?.recommendFlowTake?.(session.id);
        if (session.remote && !session.remote.queue.length) publish(session, 'opening');
        const result = await taking;
        if (sessionRef.current !== session) return;
        if (!result?.ok || !result.data) { session.target = Math.max(0, session.cursor); publish(session, 'unavailable'); return; }
        session.remote = result.data.state;
        const track = result.data.track;
        if (!track) break;
        session.entries.push({ track, playbackId: nextPlaybackId-- });
      }
      if (sessionRef.current !== session || !visibleRef.current) return;
      session.target = Math.min(session.target, session.entries.length - 1);
      if (session.settleAt > performance.now()) { publish(session); return; }
      const entry = session.entries[session.target];
      if (entry && session.target !== session.cursor) {
        const direction = session.target < session.cursor ? -1 : 1;
        session.cursor = session.target;
        const excess = Math.min(session.entries.length - retained, session.cursor);
        if (excess > 0) {
          for (const removed of session.entries.splice(0, excess)) session.acknowledged.delete(removed.track.id);
          session.cursor -= excess;
          session.target -= excess;
        }
        publish(session, null, direction);
        switchingRef.current = true;
        try {
          audioPlayer.playFlowTrack(toFrontendTrack(entry.track, entry.playbackId));
        } finally {
          switchingRef.current = false;
        }
      } else publish(session);
    } catch {
      session.target = Math.max(0, session.cursor);
      publish(session, 'unavailable');
    } finally {
      session.busy = false;
      if (sessionRef.current === session && visibleRef.current) {
        watchRefill(session);
        if (session.target !== session.cursor) session.timer = window.setTimeout(() => void flush(session), Math.max(0, session.settleAt - performance.now()));
      }
    }
  }, [publish, watchRefill]);

  const move = useCallback((step: -1 | 1, automatic = false) => {
    const session = sessionRef.current;
    if (!session || !visibleRef.current) return;
    if (automatic && session.cursor + 1 === session.entries.length && !session.remote?.queue.length && session.remote?.status !== 'loading') return;
    const candidate = Math.max(0, Math.min(session.cursor + 12, session.target + step));
    if (candidate === session.target && step < 0) return;
    session.target = candidate;
    session.settleAt = performance.now() + coalesceMs;
    window.clearTimeout(session.timer);
    session.timer = window.setTimeout(() => void flush(session), coalesceMs);
  }, [flush]);

  /** 仅退回主舞台，不断播、不销毁会话，以便再次进入星流时无缝接续上次曲目与队列。 */
  const leave = useCallback(() => {
    const session = sessionRef.current;
    visibleRef.current = false;
    setView(null);
    if (!session) return;
    window.clearTimeout(session.timer);
    window.clearTimeout(session.peekTimer);
    if (session.cursor >= 0) session.target = session.cursor;
    audioPlayer.setFlowNavigation(null);
    const entry = session.entries[session.cursor];
    const state = audioPlayer.getState();
    if (entry && state.playing && state.song?.id === entry.playbackId && !session.acknowledged.has(entry.track.id) && session.id) {
      session.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(session.id, entry.track.id).catch(() => {});
    }
  }, []);

  /** 彻底销毁当前星流会话（切换来源、显式重开、账号变更、关闭实验开关或卸载时调用；不打断已在播放的音频）。 */
  const destroy = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = undefined;
    if (!session) return;
    window.clearTimeout(session.timer);
    window.clearTimeout(session.peekTimer);
    audioPlayer.setFlowNavigation(null);
    const entry = session.entries[session.cursor];
    const state = audioPlayer.getState();
    if (entry && state.playing && state.song?.id === entry.playbackId && !session.acknowledged.has(entry.track.id) && session.id) {
      session.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(session.id, entry.track.id).catch(() => {});
    }
    const id = session.id;
    if (id) queue(async () => { await window.nebulaAPI?.recommendFlowClose?.(id); });
  }, [queue]);

  const open = useCallback((source: FlowSource, restart = false) => {
    if (!enabled) return;
    const currentSig = signatureFor(accountsRef.current, source);
    const existing = sessionRef.current;
    lastSourceRef.current = source;

    // 命中同来源、同账号的保活会话：直接恢复画面，并接续上次那首歌（若本就正在播则零中断）
    if (!restart && existing && existing.source === source && existing.accountSig === currentSig && existing.id) {
      visibleRef.current = true;
      audioPlayer.setFlowNavigation(move);
      const entry = existing.entries[existing.cursor];
      if (entry) {
        publish(existing, null);
        const state = audioPlayer.getState();
        if (state.song?.id === entry.playbackId) {
          if (!state.playing && !state.loading) audioPlayer.toggle();
        } else {
          switchingRef.current = true;
          try {
            audioPlayer.playFlowTrack(toFrontendTrack(entry.track, entry.playbackId));
          } finally {
            switchingRef.current = false;
          }
        }
        watchRefill(existing);
      } else {
        existing.target = 0;
        existing.settleAt = 0;
        publish(existing, existing.remote?.queue.length ? 'opening' : existing.lastAlert);
        if (existing.remote?.queue.length) void flush(existing);
        else watchRefill(existing);
      }
      return;
    }

    // 首次进入、切换来源、账号变更或显式重开：收掉旧会话后新建
    destroy();
    visibleRef.current = true;
    const session: Session = {
      source,
      accountSig: currentSig,
      entries: [],
      cursor: -1,
      target: 0,
      busy: false,
      settleAt: 0,
      acknowledged: new Set(),
      lastAlert: 'opening',
      lastDirection: 1,
    };
    sessionRef.current = session;
    audioPlayer.setFlowNavigation(move);
    publish(session, 'opening');
    queue(async () => {
      if (sessionRef.current !== session) return;
      try {
        const result = await window.nebulaAPI?.recommendFlowOpen?.(source);
        if (sessionRef.current !== session) {
          if (result?.ok && result.data.status === 'open') await window.nebulaAPI?.recommendFlowClose?.(result.data.state.id);
          return;
        }
        if (!result?.ok || result.data.status === 'closed') { publish(session, 'unavailable'); return; }
        if (result.data.status !== 'open') { publish(session, 'login'); return; }
        session.id = result.data.state.id;
        session.remote = result.data.state;
        if (visibleRef.current && session.remote.queue.length) void flush(session);
        else publish(session);
      } catch { publish(session, 'unavailable'); }
    });
  }, [enabled, destroy, move, publish, queue, flush, watchRefill]);

  /** 进入星流（优先续接已有会话或上次选中的已登录来源，否则落到推荐默认来源）。 */
  const enter = useCallback((fallbackSource: FlowSource) => {
    const existing = sessionRef.current;
    if (existing?.id && existing.accountSig === signatureFor(accountsRef.current, existing.source)) {
      open(existing.source, false);
      return;
    }
    const remembered = lastSourceRef.current;
    const rememberedLogged = remembered && !!accountsRef.current[flowSourcePlatform[remembered]]?.loggedIn;
    open(rememberedLogged ? remembered : fallbackSource, false);
  }, [open]);

  // 任一星流平台登录状态变化时，清理其失效的保活会话；若正在看它则原地刷新状态
  const neteaseSig = signatureFor(accounts, 'netease-fm');
  const qqSig = signatureFor(accounts, 'qq-radio');
  const bodianSig = signatureFor(accounts, 'bodian-recommend');
  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    const latestSig = signatureFor(accountsRef.current, session.source);
    if (session.accountSig === latestSig) return;
    const wasVisible = visibleRef.current;
    const source = session.source;
    destroy();
    if (wasVisible && enabled) open(source, true);
  }, [neteaseSig, qqSig, bodianSig, enabled, destroy, open]);

  useEffect(() => {
    if (!enabled) {
      visibleRef.current = false;
      setView(null);
      destroy();
    }
  }, [enabled, destroy]);

  useEffect(() => destroy, [destroy]);

  useEffect(() => audioPlayer.subscribe(() => {
    const session = sessionRef.current;
    if (!session) return;
    const entry = session.entries[session.cursor];
    if (!entry) return;
    const state = audioPlayer.getState();
    // 正在星流界面内且用户主动点播了非星流曲目（如搜索 / 歌单详情点歌）：收起星流画面，但保留星流会话以便下次续听
    if (visibleRef.current && !switchingRef.current && state.song?.id !== entry.playbackId) {
      leave();
      return;
    }
    const id = session.id;
    if (id && state.playing && state.song?.id === entry.playbackId && !session.acknowledged.has(entry.track.id)) {
      session.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(id, entry.track.id).catch(() => {});
    }
  }), [leave]);

  return { view: enabled ? view : null, open, enter, leave, close: leave, move };
}

export type RecommendationFlowView = NonNullable<ReturnType<typeof useRecommendationFlow>['view']>;
