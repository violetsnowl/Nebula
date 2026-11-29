import { useCallback, useEffect, useRef, useState } from 'react';
import { audioPlayer } from '../../lib/audio/AudioPlayer';
import { toFrontendTrack, type DesktopTrack } from '../../lib/playlist/ipcClient';
import type { FlowSource, FlowState } from '../../main/services/recommendationFlow';

export const flowLabels: Record<FlowSource, string> = {
  'netease-fm': '网易云私人 FM',
  'qq-radio': 'QQ 猜你喜欢',
  'bodian-recommend': '波点推荐',
};

type Entry = { track: DesktopTrack; playbackId: number };
type Session = {
  source: FlowSource; id?: string; remote?: FlowState; entries: Entry[];
  cursor: number; target: number; busy: boolean; timer?: number; settleAt: number;
  peekTimer?: number; acknowledged: Set<string>;
};
type Alert = 'opening' | 'login' | 'unavailable' | null;
type View = { source: FlowSource; state?: FlowState; entries: Entry[]; cursor: number; alert: Alert; direction: -1 | 1 };
const retained = 40;
const coalesceMs = 110;
let nextPlaybackId = -10000;

export function useRecommendationFlow(enabled: boolean) {
  const [view, setView] = useState<View | null>(null);
  const sessionRef = useRef<Session>();
  const operations = useRef(Promise.resolve());
  const queue = useCallback((run: () => Promise<void>) => {
    operations.current = operations.current.then(run).catch(() => {});
  }, []);

  const publish = useCallback((session: Session, alert: Alert = null, direction?: -1 | 1) => {
    if (sessionRef.current !== session) return;
    setView(previous => ({ source: session.source, state: session.remote, entries: [...session.entries], cursor: session.cursor,
      alert, direction: direction ?? previous?.direction ?? 1 }));
  }, []);

  const watchRefill = useCallback(function watchRefill(session: Session) {
    window.clearTimeout(session.peekTimer);
    let checks = 0;
    const peek = async () => {
      if (sessionRef.current !== session || !session.id || session.busy) return;
      try {
        const response = await window.nebulaAPI?.recommendFlowPeek?.(session.id);
        if (sessionRef.current !== session || session.busy || !response?.ok || !response.data) return;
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
    if (sessionRef.current !== session || session.busy || !session.id) return;
    if (session.target === session.cursor) return;
    if (session.settleAt > performance.now()) {
      session.timer = window.setTimeout(() => void flush(session), Math.ceil(session.settleAt - performance.now()));
      return;
    }
    session.busy = true;
    window.clearTimeout(session.peekTimer);
    try {
      while (session.target >= session.entries.length && sessionRef.current === session) {
        if (session.remote?.endReason && !session.remote.queue.length) break;
        if (session.remote?.retryAt && session.remote.retryAt > Date.now() && !session.remote.queue.length) break;
        const taking = window.nebulaAPI?.recommendFlowTake?.(session.id);
        if (session.remote && !session.remote.queue.length) publish(session, 'opening');
        const result = await taking;
        if (sessionRef.current !== session) return;
        if (!result?.ok || !result.data) { session.target = session.cursor; publish(session, 'unavailable'); return; }
        session.remote = result.data.state;
        const track = result.data.track;
        if (!track) break;
        session.entries.push({ track, playbackId: nextPlaybackId-- });
      }
      if (sessionRef.current !== session) return;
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
        audioPlayer.playFlowTrack(toFrontendTrack(entry.track, entry.playbackId));
      } else publish(session);
    } catch {
      session.target = session.cursor;
      publish(session, 'unavailable');
    } finally {
      session.busy = false;
      if (sessionRef.current === session) {
        watchRefill(session);
        if (session.target !== session.cursor) session.timer = window.setTimeout(() => void flush(session), Math.max(0, session.settleAt - performance.now()));
      }
    }
  }, [publish, watchRefill]);

  const move = useCallback((step: -1 | 1, automatic = false) => {
    const session = sessionRef.current;
    if (!session) return;
    if (automatic && session.cursor + 1 === session.entries.length && !session.remote?.queue.length && session.remote?.status !== 'loading') return;
    const candidate = Math.max(0, Math.min(session.cursor + 12, session.target + step));
    if (candidate === session.target && step < 0) return;
    session.target = candidate;
    session.settleAt = performance.now() + coalesceMs;
    window.clearTimeout(session.timer);
    session.timer = window.setTimeout(() => void flush(session), coalesceMs);
  }, [flush]);

  const detach = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = undefined;
    if (!session) return;
    window.clearTimeout(session.timer);
    window.clearTimeout(session.peekTimer);
    audioPlayer.setFlowNavigation(null);
    const entry = session.entries[session.cursor];
    const state = audioPlayer.getState();
    if (entry && state.playing && state.song?.id === entry.playbackId && !session.acknowledged.has(entry.track.id) && session.id) {
      void window.nebulaAPI?.recommendFlowPlayed?.(session.id, entry.track.id).catch(() => {});
    }
    if (entry) audioPlayer.pauseFlowTrack(entry.playbackId);
    const id = session.id;
    if (id) queue(async () => { await window.nebulaAPI?.recommendFlowClose?.(id); });
  }, [queue]);

  const close = useCallback(() => { detach(); setView(null); }, [detach]);

  const open = useCallback((source: FlowSource, restart = false) => {
    if (!enabled || (!restart && sessionRef.current?.source === source)) return;
    detach();
    const session: Session = { source, entries: [], cursor: -1, target: 0, busy: false, settleAt: 0, acknowledged: new Set() };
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
        if (session.remote.queue.length) void flush(session);
        else publish(session);
      } catch { publish(session, 'unavailable'); }
    });
  }, [enabled, detach, move, publish, queue, flush]);

  useEffect(() => { if (!enabled) close(); }, [enabled, close]);
  useEffect(() => detach, [detach]);
  useEffect(() => audioPlayer.subscribe(() => {
    const session = sessionRef.current;
    if (!session) return;
    const entry = session.entries[session.cursor];
    if (!entry) return;
    const state = audioPlayer.getState();
    if (state.song?.id !== entry.playbackId) { close(); return; }
    const id = session.id;
    if (id && state.playing && !session.acknowledged.has(entry.track.id)) {
      session.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(id, entry.track.id).catch(() => {});
    }
  }), [close]);

  return { view: enabled ? view : null, open, close, move };
}

export type RecommendationFlowView = NonNullable<ReturnType<typeof useRecommendationFlow>['view']>;
