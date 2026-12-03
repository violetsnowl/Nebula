import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountState } from '../../lib/accounts';
import { audioPlayer, type PlayMode } from '../../lib/audio/AudioPlayer';
import { libraryService } from '../../lib/library';
import { toFrontendTrack, type DesktopTrack } from '../../lib/playlist/ipcClient';
import { normalizeFlowOptions, sameFlowOptions, type FlowOptions } from '../../lib/recommendation/flowModes';
import type { FlowSource, FlowState } from '../../main/services/recommendationFlow';

export type StarflowChannel = 'playlist' | FlowSource;

/** 一个来源当前选的模式 / 场景；`sceneName` 只用来在胶囊里显示场景名（汽水的场景名来自平台目录，不在内置清单里）。默认流是空对象。 */
export type FlowSelection = FlowOptions & { sceneName?: string };

const MODE_PREF_KEY = 'music-nebula.flow-modes';

/** 每个来源上次选的模式 / 场景（本地偏好，读写都不抛错；坏掉的条目按默认流处理）。 */
function readModePrefs(): Partial<Record<FlowSource, FlowSelection>> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(MODE_PREF_KEY) ?? '{}') as Record<string, unknown>;
    const out: Partial<Record<FlowSource, FlowSelection>> = {};
    for (const source of Object.keys(flowLabels) as FlowSource[]) {
      const entry = raw?.[source];
      if (!entry || typeof entry !== 'object') continue;
      try {
        const options = normalizeFlowOptions(source, entry);
        const sceneName = (entry as { sceneName?: unknown }).sceneName;
        out[source] = options.mode === 'scene' && typeof sceneName === 'string' && sceneName.length <= 40 ? { ...options, sceneName } : options;
      } catch { /* 条目失效（场景下线 / 模式改名）：忽略，走默认流 */ }
    }
    return out;
  } catch { return {}; }
}

const readModePref = (source: FlowSource): FlowSelection => readModePrefs()[source] ?? {};

function writeModePref(source: FlowSource, selection: FlowSelection): void {
  try {
    const prefs = readModePrefs();
    if (selection.mode && selection.mode !== 'default') prefs[source] = selection; else delete prefs[source];
    window.localStorage.setItem(MODE_PREF_KEY, JSON.stringify(prefs));
  } catch { /* 存不下就只在本次有效 */ }
}

export interface FlowRiverTrack {
  id: string;
  title: string;
  artist: string;
  cover: string;
}

export interface FlowRiverItem {
  key: string;
  track: FlowRiverTrack;
  order: number;
}

/** 来源玻璃弹层的排列顺序（已登录的会排到前面）。 */
export const flowLabels: Record<FlowSource, string> = {
  'netease-fm': '网易云私人 FM',
  'qq-radio': 'QQ 猜你喜欢',
  'bodian-recommend': '波点推荐',
  'qishui-fm': '汽水私人 FM',
  'kugou-fm': '酷狗猜你喜欢',
  'spotify-radio': 'Spotify 歌曲电台',
  'ytmusic-radio': 'YouTube Music 歌曲电台',
};

export const flowSourcePlatform: Record<FlowSource, 'netease' | 'qq' | 'bodian' | 'qishui' | 'kugou' | 'spotify' | 'ytmusic'> = {
  'netease-fm': 'netease',
  'qq-radio': 'qq',
  'bodian-recommend': 'bodian',
  'qishui-fm': 'qishui',
  'kugou-fm': 'kugou',
  'spotify-radio': 'spotify',
  'ytmusic-radio': 'ytmusic',
};

/** 登录不够用时的提示：这几家的星流不吃普通登录（汽水要车机授权，酷狗要手机扫码票据）。 */
export const flowLoginHints: Partial<Record<FlowSource, string>> = {
  'qishui-fm': '汽水星流需要先在账号面板里完成「车机授权」。',
  'kugou-fm': '酷狗星流需要用手机扫码登录。',
};

type Entry = { track: DesktopTrack; playbackId: number };
type Alert = 'opening' | 'login' | 'unavailable' | null;
type Session = {
  source: FlowSource;
  accountSig: string;
  selection: FlowSelection;
  /** 换模式时沿用旧会话的河流键，避免整条河流重挂。 */
  riverKey?: string;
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

export interface RecommendationFlowView {
  channel: StarflowChannel;
  source?: FlowSource;
  /** 平台推荐流当前的模式 / 场景（默认流是空对象）。 */
  selection?: FlowSelection;
  state?: FlowState;
  riverKey: string;
  riverItems: FlowRiverItem[];
  riverTarget: number;
  current?: FlowRiverTrack;
  canPrev: boolean;
  canNext: boolean;
  alert: Alert;
  direction: -1 | 1;
  playlistMode?: PlayMode;
  activePlaybackId?: number;
}

const retained = 40;
const coalesceMs = 110;
let nextPlaybackId = -10000;

function signatureFor(accounts: Record<string, AccountState>, source: FlowSource): string {
  const acc = accounts[flowSourcePlatform[source]];
  return JSON.stringify([!!acc?.loggedIn, acc?.nickname ?? '', acc?.avatarUrl ?? '', acc?.auth ?? '']);
}

function buildRemoteRiver(session: Session): {
  riverKey: string;
  riverItems: FlowRiverItem[];
  riverTarget: number;
  current?: FlowRiverTrack;
  canPrev: boolean;
  canNext: boolean;
} {
  const origin = -(session.entries[0]?.playbackId ?? 0);
  const target = origin + session.cursor;
  const start = Math.max(0, session.cursor - 2);
  const items: FlowRiverItem[] = [];
  for (let i = start; i < session.entries.length && items.length < 15; i++) {
    const t = session.entries[i]!.track;
    items.push({
      key: `${t.id}:${origin + i}`,
      track: { id: t.id, title: t.title, artist: t.artist, cover: t.cover },
      order: origin + i,
    });
  }
  const queue = session.remote?.queue ?? [];
  for (let q = 0; q < queue.length && items.length < 15; q++) {
    const t = queue[q]!;
    const idx = session.entries.length + q;
    items.push({
      key: `${t.id}:q:${origin + idx}`,
      track: { id: t.id, title: t.title, artist: t.artist, cover: t.cover },
      order: origin + idx,
    });
  }
  const cur = session.entries[session.cursor]?.track;
  return {
    riverKey: session.riverKey ?? `remote:${session.id ?? session.source}`,
    riverItems: items,
    riverTarget: target,
    current: cur ? { id: cur.id, title: cur.title, artist: cur.artist, cover: cur.cover } : undefined,
    canPrev: session.cursor > 0,
    canNext: session.entries.length > session.cursor + 1 || queue.length > 0,
  };
}

function buildPlaylistView(direction: -1 | 1): RecommendationFlowView {
  const q = audioPlayer.getFlowQueueView();
  const riverItems: FlowRiverItem[] = q.items.map(({ key, track, order }) => ({
    key,
    order,
    track: {
      id: `${track.source}:${track.sourceId ?? track.id}`,
      title: track.title,
      artist: track.artist,
      cover: track.cover ?? '',
    },
  }));
  const cur = q.current;
  return {
    channel: 'playlist',
    riverKey: `playlist:${q.orderVersion}`,
    riverItems,
    riverTarget: q.cursor,
    current: cur
      ? {
          id: `${cur.source}:${cur.sourceId ?? cur.id}`,
          title: cur.title,
          artist: cur.artist,
          cover: cur.cover ?? '',
        }
      : undefined,
    canPrev: q.canPrev,
    canNext: q.canNext,
    alert: null,
    direction,
    playlistMode: q.mode,
    activePlaybackId: cur?.id,
  };
}

export function useRecommendationFlow(enabled: boolean, accounts: Record<string, AccountState>) {
  const [view, setView] = useState<RecommendationFlowView | null>(null);
  const visibleRef = useRef(false);
  const channelRef = useRef<StarflowChannel>('playlist');
  const lastChannelRef = useRef<StarflowChannel | null>(null);
  const lastRemoteSourceRef = useRef<FlowSource | null>(null);
  const switchingRef = useRef(false);
  const sessionRef = useRef<Session>();
  const playlistStepRef = useRef<{ delta: number; timer?: number; direction: -1 | 1 }>({ delta: 0, direction: 1 });
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const operations = useRef(Promise.resolve());
  const queue = useCallback((run: () => Promise<void>) => {
    operations.current = operations.current.then(run).catch(() => {});
  }, []);

  const publishRemote = useCallback((session: Session, alert: Alert = null, direction?: -1 | 1) => {
    if (sessionRef.current !== session) return;
    session.lastAlert = alert;
    if (direction) session.lastDirection = direction;
    if (!visibleRef.current || channelRef.current !== session.source) return;
    const river = buildRemoteRiver(session);
    const activeEntry = session.entries[session.cursor];
    setView({
      channel: session.source,
      source: session.source,
      selection: session.selection,
      state: session.remote,
      ...river,
      alert,
      direction: session.lastDirection,
      activePlaybackId: activeEntry?.playbackId,
    });
  }, []);

  const publishPlaylist = useCallback((direction?: -1 | 1) => {
    if (!visibleRef.current || channelRef.current !== 'playlist') return;
    if (direction) playlistStepRef.current.direction = direction;
    setView(buildPlaylistView(playlistStepRef.current.direction));
  }, []);

  const watchRefill = useCallback(function watchRefill(session: Session) {
    window.clearTimeout(session.peekTimer);
    if (!visibleRef.current || channelRef.current !== session.source) return;
    let checks = 0;
    const peek = async () => {
      if (sessionRef.current !== session || !visibleRef.current || channelRef.current !== session.source || !session.id || session.busy) return;
      try {
        const response = await window.nebulaAPI?.recommendFlowPeek?.(session.id);
        if (sessionRef.current !== session || !visibleRef.current || channelRef.current !== session.source || session.busy || !response?.ok || !response.data) return;
        const before = session.remote;
        session.remote = response.data;
        if (before?.status !== response.data.status || before?.queue.length !== response.data.queue.length ||
            before?.endReason !== response.data.endReason || before?.retryAt !== response.data.retryAt) publishRemote(session);
        if (++checks < 30 && response.data.queue.length <= 3 && !response.data.endReason && !response.data.retryAt &&
            (response.data.status === 'ready' || response.data.status === 'loading')) {
          session.peekTimer = window.setTimeout(peek, 360);
        }
      } catch { /* 只读观察，不重试网络请求 */ }
    };
    session.peekTimer = window.setTimeout(peek, 180);
  }, [publishRemote]);

  const flushRemote = useCallback(async function flushRemote(session: Session) {
    if (sessionRef.current !== session || !visibleRef.current || channelRef.current !== session.source || session.busy || !session.id) return;
    if (session.target === session.cursor) return;
    if (session.settleAt > performance.now()) {
      session.timer = window.setTimeout(() => void flushRemote(session), Math.ceil(session.settleAt - performance.now()));
      return;
    }
    session.busy = true;
    window.clearTimeout(session.peekTimer);
    try {
      let dupSkips = 0;
      while (session.target >= session.entries.length && sessionRef.current === session && visibleRef.current && channelRef.current === session.source) {
        if (session.remote?.endReason && !session.remote.queue.length) break;
        if (session.remote?.retryAt && session.remote.retryAt > Date.now() && !session.remote.queue.length) break;
        const taking = window.nebulaAPI?.recommendFlowTake?.(session.id);
        if (session.remote && !session.remote.queue.length) publishRemote(session, 'opening');
        const result = await taking;
        if (sessionRef.current !== session) return;
        if (!result?.ok || !result.data) { session.target = Math.max(0, session.cursor); publishRemote(session, 'unavailable'); return; }
        session.remote = result.data.state;
        const track = result.data.track;
        if (!track) break;
        // 换模式后新会话的去重是重新开始的：刚放过（还留在条目里）的同一首跳过，最多连跳 5 次以防上游一直回同一首
        if (dupSkips < 5 && session.entries.some((e) => e.track.id === track.id)) { dupSkips++; continue; }
        session.entries.push({ track, playbackId: nextPlaybackId-- });
      }
      if (sessionRef.current !== session || !visibleRef.current || channelRef.current !== session.source) return;
      session.target = Math.min(session.target, session.entries.length - 1);
      if (session.settleAt > performance.now()) { publishRemote(session); return; }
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
        publishRemote(session, null, direction);
        switchingRef.current = true;
        try {
          audioPlayer.playFlowTrack(toFrontendTrack(entry.track, entry.playbackId));
        } finally {
          switchingRef.current = false;
        }
      } else publishRemote(session);
    } catch {
      session.target = Math.max(0, session.cursor);
      publishRemote(session, 'unavailable');
    } finally {
      session.busy = false;
      if (sessionRef.current === session && visibleRef.current && channelRef.current === session.source) {
        watchRefill(session);
        if (session.target !== session.cursor) session.timer = window.setTimeout(() => void flushRemote(session), Math.max(0, session.settleAt - performance.now()));
      }
    }
  }, [publishRemote, watchRefill]);

  const move = useCallback((step: -1 | 1, automatic = false) => {
    if (!visibleRef.current) return;
    if (channelRef.current === 'playlist') {
      const bucket = playlistStepRef.current;
      bucket.delta = Math.max(-12, Math.min(12, bucket.delta + step));
      bucket.direction = step;
      window.clearTimeout(bucket.timer);
      bucket.timer = window.setTimeout(() => {
        const delta = bucket.delta;
        bucket.delta = 0;
        if (delta !== 0 && visibleRef.current && channelRef.current === 'playlist') {
          audioPlayer.stepFlowPlaylist(delta);
        }
      }, coalesceMs);
      return;
    }
    const session = sessionRef.current;
    if (!session) return;
    if (automatic && session.cursor + 1 === session.entries.length && !session.remote?.queue.length && session.remote?.status !== 'loading') return;
    const candidate = Math.max(0, Math.min(session.cursor + 12, session.target + step));
    if (candidate === session.target && step < 0) return;
    session.target = candidate;
    session.settleAt = performance.now() + coalesceMs;
    window.clearTimeout(session.timer);
    session.timer = window.setTimeout(() => void flushRemote(session), coalesceMs);
  }, [flushRemote]);

  /** 仅退回主舞台：不断播当前曲，不销毁平台星流保活会话，便于再次进入星流无缝续接。 */
  const leave = useCallback(() => {
    visibleRef.current = false;
    window.clearTimeout(playlistStepRef.current.timer);
    playlistStepRef.current.delta = 0;
    setView(null);
    audioPlayer.setFlowNavigation(null);
    const session = sessionRef.current;
    if (!session) return;
    window.clearTimeout(session.timer);
    window.clearTimeout(session.peekTimer);
    if (session.cursor >= 0) session.target = session.cursor;
    const entry = session.entries[session.cursor];
    const state = audioPlayer.getState();
    if (entry && state.playing && state.song?.id === entry.playbackId && !session.acknowledged.has(entry.track.id) && session.id) {
      session.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(session.id, entry.track.id).catch(() => {});
    }
  }, []);

  /** 彻底销毁当前平台推荐流会话（切其他平台电台、重开、账号变更、关闭实验开关或卸载时调用；不打断音频）。 */
  const destroyRemote = useCallback(() => {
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

  /** 切换到「当前歌单」星流模式：保留平台推荐流会话，不打断当前已在播的歌单曲目。 */
  const openPlaylistChannel = useCallback(() => {
    if (!enabled) return;
    window.clearTimeout(playlistStepRef.current.timer);
    playlistStepRef.current.delta = 0;
    if (sessionRef.current) {
      window.clearTimeout(sessionRef.current.timer);
      window.clearTimeout(sessionRef.current.peekTimer);
    }
    audioPlayer.setFlowNavigation(null);
    channelRef.current = 'playlist';
    lastChannelRef.current = 'playlist';
    visibleRef.current = true;
    switchingRef.current = true;
    try {
      const resumed = audioPlayer.resumePlaylistFromFlow(true);
      if (!resumed) {
        const libSongs = libraryService.getState().songs;
        if (libSongs.length) audioPlayer.playSong(libSongs[0]!, libSongs);
      }
    } finally {
      switchingRef.current = false;
    }
    publishPlaylist(1);
  }, [enabled, publishPlaylist]);

  /** 向后端开会话并接上：新会话和换模式共用。`resume` = 当前这首还在放，只把待播换成新来的一批，不动当前曲。 */
  const startOpen = useCallback((session: Session, resume: boolean) => {
    const { source, selection } = session;
    queue(async () => {
      if (sessionRef.current !== session) return;
      try {
        const options: FlowOptions = selection.mode && selection.mode !== 'default'
          ? { mode: selection.mode, ...(selection.scene ? { scene: selection.scene } : {}) } : {};
        const result = await window.nebulaAPI?.recommendFlowOpen?.(source, options);
        if (sessionRef.current !== session) {
          if (result?.ok && result.data.status === 'open') await window.nebulaAPI?.recommendFlowClose?.(result.data.state.id);
          return;
        }
        if (!result?.ok || result.data.status === 'closed') { publishRemote(session, 'unavailable'); return; }
        if (result.data.status !== 'open') { publishRemote(session, 'login'); return; }
        session.id = result.data.state.id;
        session.remote = result.data.state;
        if (resume) { publishRemote(session); watchRefill(session); return; }
        if (visibleRef.current && channelRef.current === source && session.remote.queue.length) void flushRemote(session);
        else publishRemote(session);
      } catch { publishRemote(session, 'unavailable'); }
    });
  }, [flushRemote, publishRemote, queue, watchRefill]);

  /**
   * 换模式 / 场景：用新模式重开这个来源的会话，但不打断正在放的这首——保留到当前曲为止的条目，
   * 河流里后面的待播换成新模式的那一批，下一首起来自新模式。旧会话的迟到答复由会话对象比对丢掉。
   */
  const switchRemoteMode = useCallback((old: Session, selection: FlowSelection) => {
    window.clearTimeout(old.timer);
    window.clearTimeout(old.peekTimer);
    const entry = old.entries[old.cursor];
    const state = audioPlayer.getState();
    // 正在放的这首还没回执就先回执：新会话不认旧会话取出的曲目
    if (entry && old.id && state.playing && state.song?.id === entry.playbackId && !old.acknowledged.has(entry.track.id)) {
      old.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(old.id, entry.track.id).catch(() => {});
    }
    const session: Session = {
      source: old.source,
      accountSig: old.accountSig,
      selection,
      riverKey: old.riverKey ?? `remote:${old.id ?? old.source}`,
      entries: old.entries.slice(0, old.cursor + 1),
      cursor: old.cursor,
      target: old.cursor,
      busy: false,
      settleAt: 0,
      acknowledged: old.acknowledged,
      lastAlert: 'opening',
      lastDirection: old.lastDirection,
    };
    sessionRef.current = session;
    publishRemote(session, 'opening');
    startOpen(session, true);
  }, [publishRemote, startOpen]);

  const openRemote = useCallback((source: FlowSource, restart = false, selection?: FlowSelection) => {
    if (!enabled) return;
    window.clearTimeout(playlistStepRef.current.timer);
    playlistStepRef.current.delta = 0;
    const currentSig = signatureFor(accountsRef.current, source);
    const existing = sessionRef.current;
    const wanted = selection ?? readModePref(source);
    channelRef.current = source;
    lastChannelRef.current = source;
    lastRemoteSourceRef.current = source;

    // 命中同来源、同账号、同模式的保活会话：直接恢复画面，并接续上次那首歌（若本就正在播则零中断）
    if (!restart && existing && existing.source === source && existing.accountSig === currentSig && existing.id) {
      // 同来源同账号但模式变了：换模式，不打断当前曲（还没放出过一首时没有可保留的，按新会话处理）
      if (!sameFlowOptions(existing.selection, wanted) && existing.cursor >= 0) {
        visibleRef.current = true;
        audioPlayer.setFlowNavigation(move);
        switchRemoteMode(existing, wanted);
        return;
      }
      if (sameFlowOptions(existing.selection, wanted)) {
        visibleRef.current = true;
        audioPlayer.setFlowNavigation(move);
        const entry = existing.entries[existing.cursor];
        if (entry) {
          publishRemote(existing, null);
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
          publishRemote(existing, existing.remote?.queue.length ? 'opening' : existing.lastAlert);
          if (existing.remote?.queue.length) void flushRemote(existing);
          else watchRefill(existing);
        }
        return;
      }
    }

    // 首次进入、切换平台电台、账号变更或显式重开：收掉旧远端会话后新建
    destroyRemote();
    visibleRef.current = true;
    const session: Session = {
      source,
      accountSig: currentSig,
      selection: wanted,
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
    publishRemote(session, 'opening');
    startOpen(session, false);
  }, [enabled, destroyRemote, move, publishRemote, switchRemoteMode, startOpen, flushRemote, watchRefill]);

  /** 切到某个来源；平台推荐流可带模式 / 场景（弹层里选的），会记成这个来源下次的默认。 */
  const selectChannel = useCallback((channel: StarflowChannel, restart = false, selection?: FlowSelection) => {
    if (channel === 'playlist') { openPlaylistChannel(); return; }
    if (selection) writeModePref(channel, selection);
    openRemote(channel, restart, selection);
  }, [openPlaylistChannel, openRemote]);

  /**
   * 入口智能分发：
   *  - 若当前正在播保活的平台推荐流曲目，无缝回到该推荐流；
   *  - 否则只要当前有用户歌单，默认以「当前歌单」铺成星流（不打断主舞台正在放的歌）；
   *  - 无歌单时回退到上次已登录来源或默认推荐流。
   */
  const enter = useCallback((fallbackSource: FlowSource, hasPlaylist: boolean) => {
    const existing = sessionRef.current;
    const state = audioPlayer.getState();
    const activeEntry = existing && existing.cursor >= 0 ? existing.entries[existing.cursor] : undefined;
    const currentlyPlayingRemote =
      !!existing?.id &&
      existing.accountSig === signatureFor(accountsRef.current, existing.source) &&
      !!activeEntry &&
      state.song?.id === activeEntry.playbackId;

    if (currentlyPlayingRemote && existing) {
      openRemote(existing.source, false);
      return;
    }
    if (hasPlaylist) {
      openPlaylistChannel();
      return;
    }
    if (existing?.id && existing.accountSig === signatureFor(accountsRef.current, existing.source)) {
      openRemote(existing.source, false);
      return;
    }
    const remembered = lastRemoteSourceRef.current;
    const rememberedLogged = remembered && !!accountsRef.current[flowSourcePlatform[remembered]]?.loggedIn;
    openRemote(rememberedLogged ? remembered : fallbackSource, false);
  }, [openPlaylistChannel, openRemote]);

  // 任一星流平台登录状态变化时，清理其失效的保活会话；若正在看它则原地刷新状态
  const sourceSigs = (Object.keys(flowLabels) as FlowSource[]).map(source => signatureFor(accounts, source)).join('|');
  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    const latestSig = signatureFor(accountsRef.current, session.source);
    if (session.accountSig === latestSig) return;
    const wasViewingThis = visibleRef.current && channelRef.current === session.source;
    const source = session.source;
    destroyRemote();
    if (wasViewingThis && enabled) openRemote(source, true);
  }, [sourceSigs, enabled, destroyRemote, openRemote]);

  useEffect(() => {
    if (!enabled) {
      visibleRef.current = false;
      window.clearTimeout(playlistStepRef.current.timer);
      playlistStepRef.current.delta = 0;
      setView(null);
      destroyRemote();
    }
  }, [enabled, destroyRemote]);

  useEffect(() => destroyRemote, [destroyRemote]);

  useEffect(() => audioPlayer.subscribe(() => {
    if (visibleRef.current && channelRef.current === 'playlist') {
      publishPlaylist();
      return;
    }
    const session = sessionRef.current;
    if (!session) return;
    const entry = session.entries[session.cursor];
    if (!entry) return;
    const state = audioPlayer.getState();
    // 正在平台推荐流界面内且用户主动点播了非推荐流曲目（如搜索 / 歌单详情点歌）：收起星流画面，但保留会话
    if (visibleRef.current && channelRef.current === session.source && !switchingRef.current && state.song?.id !== entry.playbackId) {
      leave();
      return;
    }
    const id = session.id;
    if (id && state.playing && state.song?.id === entry.playbackId && !session.acknowledged.has(entry.track.id)) {
      session.acknowledged.add(entry.track.id);
      void window.nebulaAPI?.recommendFlowPlayed?.(id, entry.track.id).catch(() => {});
    }
  }), [leave, publishPlaylist]);

  return { view: enabled ? view : null, open: openRemote, selectChannel, enter, leave, close: leave, move };
}
