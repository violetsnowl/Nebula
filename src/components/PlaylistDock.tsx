import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AccountState } from '../lib/accounts';
import type { Track } from '../lib/catalog';
import {
  hasDesktopAPI,
  type DesktopTrack,
  type DesktopMergedPlaylistResponse,
} from '../lib/playlist/ipcClient';
import type { MergeSourceRef, MergedPlaylistSummary, PlaylistMeta } from '../lib/playlistTypes';
import { usePlayback } from '../hooks/playback/PlaybackContext';
import type { ImportStatus } from './ImportBar';
import { DOCK_PLATFORM_ORDER, platformMeta } from './platforms';
import { SideDock } from './dock/SideDock';
import { IconChevronLeft, IconChevronRight, IconFolder } from './icons';
import {
  useRecommendedPlaylists,
  type RecommendedPlaylistEntry,
} from '../hooks/recommendation/useRecommendedPlaylists';
import { tonightPlatform, type TonightPlaylist } from '../hooks/recommendation/useTonightPlaylists';
import './dock/left-panel.css';

interface MergeCallbackResult {
  ok: boolean;
  response?: DesktopMergedPlaylistResponse;
  notice?: string;
  error?: string;
}

interface PlaylistDockProps {
  visible: boolean;
  accounts: Record<string, AccountState>;
  importStatus: ImportStatus;
  importMessage: string;
  songs: Track[];
  currentPlaylist: PlaylistMeta | null;
  onEnter: () => void;
  onLeave: () => void;
  onImportPlaylist: (platform: string, id: string) => void;
  onImportUrl: (url: string) => void;
  onGoLogin: (platform: string) => void;
  onRefreshAll: () => void;
  onPlaySongFromList: (index: number) => void;
  onPlayPlaylist: () => void;
  onSongContextMenu: (e: React.MouseEvent, track: Track) => void;
  /** 导入本地文件夹（与顶栏 ♪ 同一个入口）。 */
  onOpenLocal: () => void;
  /** 鼠标靠近左边缘（提示光痕变亮）。 */
  near: boolean;
  /** 面板开 / 关：通知边缘感应钉住或解除。 */
  onPinChange: (open: boolean) => void;
  /** 外部打开某一页（首次启动空状态的「粘贴歌单链接」）：nonce 变化时打开 panel 页，focusInput 时聚焦链接输入框。 */
  openRequest?: { panel: PanelId; focusInput?: boolean; nonce: number };
  mergedPlaylists?: MergedPlaylistSummary[];
  mergeBusy?: boolean;
  mergeError?: string;
  mergeNotice?: string;
  onImportMerged?: (id: string) => void;
  onCreateMerged?: (sources: MergeSourceRef[], name: string) => Promise<MergeCallbackResult>;
  onRefreshMerged?: (id: string) => Promise<MergeCallbackResult>;
  onDeleteMerged?: (id: string) => Promise<boolean>;
  onClearCurrentPlaylist?: () => void;
  onClearMergeFeedback?: () => void;
  recommendationEnabled?: boolean;
  onOpenRecommendation?: (meta: PlaylistMeta, tracks: DesktopTrack[]) => void;
  inFlow?: boolean;
  onToggleFlow?: () => void;
  tonightPlaylists?: TonightPlaylist[];
  onRemoveTonight?: (id: string) => boolean;
}

export type PanelId = 'playlists' | 'import';
type LibView = 'list' | 'detail' | 'merge';

/** 面板内被选中的歌单（点进详情时记下，返回列表后仍保留，供离场动画使用）。 */
interface SelectedPlaylist {
  platform: string;
  id: string;
  name: string;
  cover: string;
  recommendation?: true;
  trackCount: number;
  covers?: string[];
  sources?: MergeSourceRef[];
  dedupCount?: number;
}

/** 推入动画状态：当前视图 + 正在离场的视图（NAV_MS 后移除）。 */
interface NavState {
  view: LibView;
  prev: LibView | null;
  dir: 'fwd' | 'back';
  /** 新视图是否已经滑到位（false = 还停在屏幕外一侧）。 */
  entered: boolean;
}

const NAV_MS = 300;

/** 视图的推入动画类名：新视图先停在屏幕外一侧，离场视图立刻滑向另一侧。 */
function viewClass(kind: LibView, nav: NavState): string {
  if (kind === nav.view) {
    if (nav.entered) return '';
    return nav.dir === 'fwd' ? ' hidden-right' : ' hidden-left';
  }
  return nav.dir === 'fwd' ? ' hidden-left' : ' hidden-right';
}

/** 带 role="button" 的行：回车 / 空格等同点击。 */
function activateOnKey(e: React.KeyboardEvent, fn: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
}

/** 封面方块：有图用背景图，没有就是中性占位。 */
/** 歌单详情顶部紧凑栏的高度（和 left-panel.css 的 .pl-bar 一致）。 */
const BAR_H = 52;

function Cover({ src, className }: { src?: string; className: string }) {
  return (
    <span
      className={`${className}${src ? '' : ' ph'}`}
      style={src ? { backgroundImage: `url(${src})` } : undefined}
    />
  );
}

/** 整合歌单 2x2 拼贴封面（1 张或缺失时退回常规 Cover）。 */
function CollageCover({ src, covers, className }: { src?: string; covers?: string[]; className: string }) {
  const pics = (covers ?? []).filter(Boolean).slice(0, 4);
  if (pics.length >= 2) {
    return (
      <span className={`${className} cv-collage`} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => {
          const u = pics[i % pics.length];
          return <span key={i} style={{ backgroundImage: `url(${u})` }} />;
        })}
      </span>
    );
  }
  return <Cover src={pics[0] || src} className={className} />;
}

/** 歌单详情里的一行歌曲（1500 首也要顺滑：memo + content-visibility）。 */
const SongRow = memo(function SongRow({
  song,
  index,
  current,
  needsFallback,
  onPlay,
  onContextMenu,
}: {
  song: Track;
  index: number;
  current: boolean;
  needsFallback?: boolean;
  onPlay: (index: number) => void;
  onContextMenu: (e: React.MouseEvent, track: Track) => void;
}) {
  return (
    <div
      className={`song${current ? ' is-cur' : ''}`}
      role="button"
      tabIndex={0}
      onDoubleClick={() => onPlay(index)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onPlay(index);
        }
      }}
      onContextMenu={(e) => onContextMenu(e, song)}
    >
      <span className="idx">{index + 1}</span>
      <Cover src={song.cover} className="cv" />
      <span className="t">
        <b>{song.title}</b>
        <small>{song.artist}{needsFallback ? ' · 需换源' : ''}</small>
      </span>
    </div>
  );
});

/** 手动导入：输入框 + 按钮（回车 / 点按钮导入；留空 = 演示歌单，与既有行为一致）。 */
function ManualImport({
  status,
  onImport,
  inputRef,
}: {
  status: ImportStatus;
  onImport: (url: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [value, setValue] = useState('');
  return (
    <div className="manual-import">
      <div className="field">
        <input
          ref={inputRef}
          className="input"
          type="text"
          placeholder="网易云 / QQ / 酷狗 / 酷我 / 波点 / 汽水 / Spotify / YouTube Music / Apple Music 的歌单链接"
          aria-label="歌单链接"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onImport(value.trim());
          }}
          spellCheck={false}
        />
        <button type="button" className="btn sec" onClick={() => onImport(value.trim())}>
          导入
        </button>
      </div>
      {status === 'error' && <div className="ok-line">歌单链接无效</div>}
      {status === 'parsing' && <div className="ok-line">正在导入…</div>}
    </div>
  );
}

/**
 * 左侧 Dock 的面板内容（样张 F）：
 *  - 「歌单」：已登录平台的歌单合在一起 + 平台筛选，点歌单在面板内推入详情；
 *  - 「导入」：粘贴链接、本地文件夹。
 * 外壳与开合机制在 dock/SideDock.tsx；视觉真源：样张 F（docs/design/NEBULA_UI_SYSTEM.md §9.2）。
 */
export const PlaylistDock = memo(function PlaylistDock({
  visible,
  accounts,
  importStatus,
  importMessage,
  songs,
  currentPlaylist,
  onEnter,
  onLeave,
  onImportPlaylist,
  onImportUrl,
  onGoLogin,
  onRefreshAll,
  onPlaySongFromList,
  onPlayPlaylist,
  onSongContextMenu,
  onOpenLocal,
  near,
  onPinChange,
  openRequest,
  mergedPlaylists = [],
  mergeBusy = false,
  mergeError = '',
  mergeNotice = '',
  onImportMerged,
  onCreateMerged,
  onRefreshMerged,
  onDeleteMerged,
  onClearCurrentPlaylist,
  onClearMergeFeedback,
  recommendationEnabled = false,
  onOpenRecommendation,
  inFlow = false,
  onToggleFlow,
  tonightPlaylists = [],
  onRemoveTonight,
}: PlaylistDockProps) {
  const [active, setActive] = useState<PanelId | null>(null);
  const lastRef = useRef<PanelId>('playlists');
  if (active) lastRef.current = active;
  const shown = active ?? lastRef.current;

  // 外部打开某一页：和点小球同一条路径（setActive），要聚焦时等导入页渲染出来再聚焦输入框
  const importInputRef = useRef<HTMLInputElement>(null);
  const handledReq = useRef(0);
  const [focusPending, setFocusPending] = useState(false);
  useEffect(() => {
    if (!openRequest || openRequest.nonce === handledReq.current) return;
    handledReq.current = openRequest.nonce;
    setActive(openRequest.panel);
    if (openRequest.focusInput) setFocusPending(true);
  }, [openRequest]);
  useEffect(() => {
    if (!focusPending || active !== 'import') return;
    const raf = requestAnimationFrame(() => {
      importInputRef.current?.focus({ preventScroll: true });
      setFocusPending(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [focusPending, active]);

  const [filter, setFilter] = useState<string>('all');
  const [sel, setSel] = useState<SelectedPlaylist | null>(null);
  const [nav, setNav] = useState<NavState>({ view: 'list', prev: null, dir: 'fwd', entered: true });
  const navRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<number[]>([]);
  const { song: playing } = usePlayback();
  // 歌单详情：大页头（含「播放全部」）滚出顶部后，顶部浮出一条紧凑栏（返回 · 封面 · 歌单名 · 播放 · 回到顶部）
  const actionsRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const mergeFooterRef = useRef<HTMLDivElement>(null);
  const [mergeBarOn, setMergeBarOn] = useState(false);
  const [mergeDraftName, setMergeDraftName] = useState('');
  const [mergePicked, setMergePicked] = useState<MergeSourceRef[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [localDeleteFailed, setLocalDeleteFailed] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [recRefreshNonce, setRecRefreshNonce] = useState(0);
  const [recDetailError, setRecDetailError] = useState('');
  const recLoadSeqRef = useRef(0);

  useEffect(
    () => () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
    },
    [],
  );

  const scroller = (): HTMLElement | null => navRef.current?.closest<HTMLElement>('.sd-scroll') ?? null;

  /** 列表 ↔ 详情 / 整合构建的推入动画（样张 F renderLib 的 React 版）。 */
  const go = (view: LibView) => {
    if (view === nav.view) return;
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
    const dir: 'fwd' | 'back' =
      view === 'list' || (nav.view === 'detail' && view === 'merge') ? 'back' : 'fwd';
    setNav({ view, prev: nav.view, dir, entered: false });
    const scrollEl = scroller();
    if (scrollEl) scrollEl.scrollTop = 0;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setNav((n) => (n.view === view ? { ...n, entered: true } : n))),
    );
    timersRef.current.push(
      window.setTimeout(() => setNav((n) => (n.view === view ? { ...n, prev: null, entered: true } : n)), NAV_MS),
    );
  };

  const isCurrent = (platform: string, id: string): boolean =>
    !!currentPlaylist && currentPlaylist.platform === platform && currentPlaylist.id === id;

  const openPlaylist = (pl: SelectedPlaylist) => {
    recLoadSeqRef.current++;
    setRecDetailError('');
    onClearMergeFeedback?.();
    setConfirmDeleteId(null);
    setSourcesOpen(false);
    // 不是当前歌单：先载入星云（与以前点歌单的行为一致），再推入详情
    if (!isCurrent(pl.platform, pl.id)) onImportPlaylist(pl.platform, pl.id);
    setSel(pl);
    go('detail');
  };

  const openRecommendedEntry = (item: RecommendedPlaylistEntry) => {
    const seq = ++recLoadSeqRef.current;
    setRecDetailError('');
    onClearMergeFeedback?.();
    setConfirmDeleteId(null);
    setSourcesOpen(false);
    const selected: SelectedPlaylist = {
      platform: item.platform,
      id: item.id,
      name: item.name,
      cover: item.cover,
      recommendation: true,
      trackCount: item.trackCount,
    };
    setSel(selected);
    go('detail');
    if (isCurrent(item.platform, item.id)) return;
    if (item.kind === 'tracks') {
      onOpenRecommendation?.(
        {
          platform: item.platform,
          id: item.id,
          name: item.name,
          cover: item.cover,
          recommendation: true,
          playbackHints: item.playbackHints,
        },
        item.tracks ?? [],
      );
      return;
    }
    if (!item.remotePlaylistId || !window.nebulaAPI?.importPlaylistId) {
      setRecDetailError('这张推荐歌单暂时打不开，可返回重试');
      return;
    }
    void window.nebulaAPI
      .importPlaylistId(item.platform, item.remotePlaylistId)
      .then((res) => {
        if (recLoadSeqRef.current !== seq) return;
        if (!res?.ok) {
          setRecDetailError('这张推荐歌单暂时打不开，可返回重试');
          return;
        }
        const resolvedName = res.data.name || item.name;
        const resolvedCover = res.data.cover || item.cover;
        setSel((cur) =>
          cur && cur.platform === item.platform && cur.id === item.id
            ? { ...cur, name: resolvedName, cover: resolvedCover, trackCount: res.data.tracks.length }
            : cur,
        );
        onOpenRecommendation?.(
          {
            platform: item.platform,
            id: item.id,
            name: resolvedName,
            cover: resolvedCover,
            recommendation: true,
          },
          res.data.tracks,
        );
      })
      .catch(() => {
        if (recLoadSeqRef.current === seq) setRecDetailError('这张推荐歌单暂时打不开，可返回重试');
      });
  };

  const openMergedPlaylist = (m: MergedPlaylistSummary) => {
    onClearMergeFeedback?.();
    setConfirmDeleteId(null);
    setSourcesOpen(false);
    if (!isCurrent('merged', m.id)) onImportMerged?.(m.id);
    setSel({
      platform: 'merged',
      id: m.id,
      name: m.name,
      cover: m.covers[0] || '',
      covers: m.covers,
      sources: m.sources,
      trackCount: m.trackCount,
      dedupCount: m.dedupCount,
    });
    go('detail');
  };

  const openMergeBuilder = (initial?: MergeSourceRef[]) => {
    onClearMergeFeedback?.();
    setConfirmDeleteId(null);
    setSourcesOpen(false);
    setMergeDraftName('');
    setMergePicked(initial ?? []);
    go('merge');
  };

  const togglePickSource = (src: MergeSourceRef) => {
    setMergePicked((prev) => {
      const idx = prev.findIndex((x) => x.platform === src.platform && x.id === src.id);
      if (idx >= 0) return prev.filter((_, i) => i !== idx);
      return [...prev, src];
    });
  };

  const isPlayingTrack = useCallback(
    (t: Track): boolean => {
      if (!playing) return false;
      if (playing.sourceId && t.sourceId) return playing.source === t.source && playing.sourceId === t.sourceId;
      return playing.source === t.source && playing.id === t.id;
    },
    [playing],
  );

  // ---------- 视图：歌单列表 ----------
  const loggedIn = DOCK_PLATFORM_ORDER.filter((p) => accounts[p]?.loggedIn);
  const loadingPfs = DOCK_PLATFORM_ORDER.filter((p) => accounts[p]?.loading);
  const notLoggedIn = DOCK_PLATFORM_ORDER.filter((p) => !accounts[p]?.loggedIn && !accounts[p]?.loading);
  // 登录已过期的平台（#157）：提示行优先说它，按钮直接去重新登录
  const lapsed = notLoggedIn.find((p) => !!accounts[p]?.auth);
  const lapsedLine = lapsed ? `${platformMeta(lapsed).name}登录已过期` : null;
  const totalPlaylists = loggedIn.reduce((n, p) => n + (accounts[p]?.playlists.length ?? 0), 0);
  const canMerge = hasDesktopAPI() && !!onCreateMerged && totalPlaylists >= 2;
  const likedPicks = useMemo<MergeSourceRef[]>(() => {
    const out: MergeSourceRef[] = [];
    for (const p of loggedIn) {
      const list = accounts[p]?.playlists ?? [];
      const hit =
        list.find((pl) => /^(?:.*我喜欢.*|.*喜欢的音乐.*|喜爱歌曲|liked\s*songs|favorite\s*songs|赞过的音乐)$/i.test(pl.name)) ||
        list.find((pl) => /喜欢|喜爱|liked|favorite/i.test(pl.name));
      if (hit) out.push({ platform: p, id: hit.id, name: hit.name, cover: hit.cover });
    }
    return out;
  }, [accounts, loggedIn]);
  const likedKeySet = useMemo(() => new Set(likedPicks.map((x) => `${x.platform}:${x.id}`)), [likedPicks]);
  const allLikedPicked =
    likedPicks.length >= 2 &&
    likedPicks.every((lp) => mergePicked.some((m) => m.platform === lp.platform && m.id === lp.id));
  const toggleAllLiked = () => {
    setMergePicked((prev) => {
      if (allLikedPicked) {
        return prev.filter((x) => !likedKeySet.has(`${x.platform}:${x.id}`));
      }
      const existing = new Set(prev.map((x) => `${x.platform}:${x.id}`));
      const toAdd = likedPicks.filter((lp) => !existing.has(`${lp.platform}:${lp.id}`));
      return [...prev, ...toAdd];
    });
  };
  // 筛选的平台退出登录后自动回到「全部」
  const curFilter = loggedIn.some((p) => p === filter) ? filter : 'all';
  const shownPfs = loggedIn.filter((p) => curFilter === 'all' || p === curFilter);
  const shownLoading = loadingPfs.filter((p) => curFilter === 'all' || p === curFilter);
  const hasRows = shownPfs.some((p) => (accounts[p]?.playlists.length ?? 0) > 0) || shownLoading.length > 0;
  const rec = useRecommendedPlaylists(
    recommendationEnabled && !!onOpenRecommendation,
    active === 'playlists' && nav.view === 'list',
    shownPfs,
    accounts,
    recRefreshNonce,
  );

  const listView = (
    <div key="list" className={`view${viewClass('list', nav)}`}>
      <div className="win-head">
        <h2>歌单</h2>
        <span className="win-side">
          <span className="sub">
            {totalPlaylists} 个歌单 · {loggedIn.length} 个平台
          </span>
          <button
            type="button"
            className="btn text"
            onClick={() => {
              onRefreshAll();
              if (recommendationEnabled) setRecRefreshNonce((n) => n + 1);
            }}
          >
            刷新
          </button>
        </span>
      </div>

      {loggedIn.length > 0 && (
        <div className="chips">
          <button type="button" className="chip-f" aria-pressed={curFilter === 'all'} onClick={() => setFilter('all')}>
            全部
          </button>
          {loggedIn.map((p) => {
            const meta = platformMeta(p);
            return (
              <button
                key={p}
                type="button"
                className="chip-f"
                aria-pressed={curFilter === p}
                aria-label={meta.name}
                onClick={() => setFilter(p)}
              >
                {meta.logo ? <img alt="" src={meta.logo} /> : curFilter === p ? null : meta.name.slice(0, 1)}
                {curFilter === p ? meta.name : ''}
              </button>
            );
          })}
        </div>
      )}

      {canMerge && (
        <div className="group merge-entry-group">
          <div
            className="row btn-row merge-entry"
            role="button"
            tabIndex={0}
            onClick={() => openMergeBuilder()}
            onKeyDown={(e) => activateOnKey(e, () => openMergeBuilder())}
          >
            <span className="merge-entry-ic" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
                <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
                <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
                <path d="M13.5 16.75h6.5M16.75 13.5v6.5" />
              </svg>
            </span>
            <span className="lbl">
              <span className="merge-entry-title">整合多歌单</span>
              <small>跨平台或同平台合并去重，生成独立空间</small>
            </span>
            <span className="chev"><IconChevronRight size={14} /></span>
          </div>
        </div>
      )}

      {curFilter === 'all' && tonightPlaylists.length > 0 && onOpenRecommendation && <>
        <div className="g-title">本地歌单</div>
        <div className="group">
          {tonightPlaylists.map(list => {
            const cover = list.tracks.find(track => track.cover)?.cover ?? '';
            const open = () => {
              const meta = { id: list.id, name: list.name, cover, platform: tonightPlatform };
              if (!isCurrent(tonightPlatform, list.id)) onOpenRecommendation(meta, list.tracks);
              setConfirmDeleteId(null);
              setLocalDeleteFailed(false);
              setSel({ ...meta, trackCount: list.tracks.length });
              go('detail');
            };
            const current = isCurrent(tonightPlatform, list.id);
            return <div key={list.id} className={`pl-row${current ? ' is-cur' : ''}`} role="button" tabIndex={0}
              onClick={open} onKeyDown={event => activateOnKey(event, open)}>
              <CollageCover src={cover} className="cv" />
              <span className="lbl"><span className="nm">{list.name}</span><small>{list.tracks.length} 首</small></span>
              {current ? <span className="now">当前</span> : <span className="chev"><IconChevronRight size={14} /></span>}
            </div>;
          })}
        </div>
      </>}
      {curFilter === 'all' && mergedPlaylists.length > 0 && (
        <>
          <div className="g-title">整合歌单</div>
          <div className="group">
            {mergedPlaylists.map((m) => {
              const cur = isCurrent('merged', m.id);
              const open = () => openMergedPlaylist(m);
              return (
                <div
                  key={`merged:${m.id}`}
                  className={`pl-row${cur ? ' is-cur' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => activateOnKey(e, open)}
                >
                  <CollageCover covers={m.covers} className="cv" />
                  <span className="lbl">
                    <span className="nm">{m.name}</span>
                    <small>
                      {m.trackCount.toLocaleString('en-US')} 首 · 来自 {m.sources.length} 个歌单
                      {m.dedupCount > 0 ? ` · 去重 ${m.dedupCount} 首` : ''}
                    </small>
                  </span>
                  {cur ? <span className="now">当前</span> : <span className="chev"><IconChevronRight size={14} /></span>}
                </div>
              );
            })}
          </div>
        </>
      )}

      {hasRows && (
        <>
          <div className="g-title">歌单</div>
          <div className="group">
            {shownPfs.flatMap((p) => {
              const meta = platformMeta(p);
              return (accounts[p]?.playlists ?? []).map((pl) => {
                const cur = isCurrent(p, pl.id);
                const open = () =>
                  openPlaylist({
                    platform: p,
                    id: pl.id,
                    name: pl.name,
                    cover: pl.cover,
                    trackCount: pl.trackCount,
                  });
                return (
                  <div
                    key={`${p}:${pl.id}`}
                    className={`pl-row${cur ? ' is-cur' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={open}
                    onKeyDown={(e) => activateOnKey(e, open)}
                  >
                    <Cover src={pl.cover} className="cv" />
                    <span className="lbl">
                      <span className="nm">{pl.name}</span>
                      <small>
                        {meta.logo ? <img alt="" src={meta.logo} /> : null}
                        {/* Apple Music 的资料库歌单列表不带曲目数（给的是 0）：不显示数量，免得误导成「0 首」 */}
                        {p === 'applemusic' && pl.trackCount === 0 ? '' : `${pl.trackCount.toLocaleString('en-US')} 首`}
                      </small>
                    </span>
                    {cur ? <span className="now">当前</span> : <span className="chev"><IconChevronRight size={14} /></span>}
                  </div>
                );
              });
            })}
            {shownLoading.map((p) => (
              <div key={`loading:${p}`} className="row pl-loading">
                <span className="lbl">正在获取{platformMeta(p).name}的歌单…</span>
              </div>
            ))}
          </div>
        </>
      )}

      {recommendationEnabled && onOpenRecommendation && rec.hasSupportedPlatform && (rec.entries.length > 0 || rec.loading || rec.hasFailed) && (
        <>
          <div className="g-title">系统推荐歌单</div>
          <div className="group">
            {rec.entries.map((item) => {
              const meta = platformMeta(item.platform);
              const cur = isCurrent(item.platform, item.id);
              const open = () => openRecommendedEntry(item);
              return (
                <div
                  key={item.id}
                  className={`pl-row${cur ? ' is-cur' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => activateOnKey(e, open)}
                >
                  <Cover src={item.cover} className="cv" />
                  <span className="lbl">
                    <span className="nm">{item.name}</span>
                    <small>
                      {meta.logo ? <img alt="" src={meta.logo} /> : null}
                      {item.subtitle}
                    </small>
                  </span>
                  {cur ? <span className="now">当前</span> : <span className="chev"><IconChevronRight size={14} /></span>}
                </div>
              );
            })}
            {rec.loading && (
              <div className="row pl-loading">
                <span className="lbl">正在获取系统推荐歌单…</span>
              </div>
            )}
            {!rec.loading && rec.entries.length === 0 && rec.hasFailed && (
              <div className="row pl-loading">
                <span className="lbl">系统推荐暂不可用</span>
                <button type="button" className="btn text" onClick={rec.retry}>
                  重试
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {loggedIn.length === 0 && loadingPfs.length === 0 && (
        <>
          <div className="hint-inline">
            <span className={lapsedLine ? 'is-warn' : undefined}>{lapsedLine ?? '还没有歌单'}</span>
            <span>
              <button type="button" className="btn text" onClick={() => onGoLogin(lapsed ?? DOCK_PLATFORM_ORDER[0]!)}>
                {lapsed ? '重新登录' : '去登录'}
              </button>
              <button type="button" className="btn text" onClick={() => setActive('import')}>
                去导入
              </button>
            </span>
          </div>
        </>
      )}

      {loggedIn.length > 0 && notLoggedIn.length > 0 && (
        // 一行：短句 + 文字按钮（审查第 22 条），不再写满两行
        <div className="hint-inline">
          <span className={lapsedLine ? 'is-warn' : undefined}>{lapsedLine ?? `还有 ${notLoggedIn.length} 个平台未登录`}</span>
          <button type="button" className="btn text" onClick={() => onGoLogin(lapsed ?? notLoggedIn[0]!)}>
            {lapsed ? '重新登录' : '去登录'}
          </button>
        </div>
      )}
    </div>
  );

  // ---------- 视图：歌单详情 ----------
  // 载入完成 = 选中的已经是当前歌单（歌曲在这一刻就已写入曲库；导入状态要等星云 4 秒的卡片揭示结束才变，不必等它）
  const ready = !!sel && isCurrent(sel.platform, sel.id);
  const selMeta = sel ? platformMeta(sel.platform) : null;
  const isMergedSel = sel?.platform === 'merged';
  const isTonightSel = sel?.platform === tonightPlatform;
  const liveMerged = isMergedSel ? mergedPlaylists.find((m) => m.id === sel.id) : undefined;
  const detailCover = (ready && currentPlaylist?.cover) || liveMerged?.covers[0] || sel?.cover;
  const detailCovers = liveMerged?.covers ?? (ready ? currentPlaylist?.covers : undefined) ?? sel?.covers;
  const detailSources = liveMerged?.sources ?? (ready ? currentPlaylist?.sources : undefined) ?? sel?.sources;
  const detailDedup = liveMerged?.dedupCount ?? (ready ? currentPlaylist?.dedupCount : undefined) ?? sel?.dedupCount;

  const handleRefreshMerged = async () => {
    if (!sel || !isMergedSel || !onRefreshMerged || mergeBusy) return;
    const res = await onRefreshMerged(sel.id);
    if (res.ok && res.response) {
      const rec = res.response.record;
      setSel({
        platform: 'merged',
        id: rec.id,
        name: rec.name,
        cover: rec.covers[0] || '',
        covers: rec.covers,
        sources: rec.sources,
        trackCount: rec.trackCount,
        dedupCount: rec.dedupCount,
      });
    }
  };

  const handleDeleteMerged = async () => {
    if (!sel || !isMergedSel || !onDeleteMerged) return;
    if (confirmDeleteId !== sel.id) {
      setConfirmDeleteId(sel.id);
      return;
    }
    const deletingCurrent = isCurrent('merged', sel.id);
    const removed = await onDeleteMerged(sel.id);
    if (removed) {
      setConfirmDeleteId(null);
      if (deletingCurrent) onClearCurrentPlaylist?.();
      go('list');
    }
  };

  const estMergeCount = useMemo(() => {
    let total = 0;
    for (const s of mergePicked) {
      const hit = accounts[s.platform]?.playlists.find((p) => p.id === s.id);
      total += hit?.trackCount ?? 0;
    }
    return total;
  }, [mergePicked, accounts]);

  const handleCreateMerged = async () => {
    if (!onCreateMerged || mergePicked.length < 2 || mergeBusy) return;
    const res = await onCreateMerged(mergePicked, mergeDraftName);
    if (!res.ok || !res.response) return;
    const rec = res.response.record;
    setSourcesOpen(false);
    setSel({
      platform: 'merged',
      id: rec.id,
      name: rec.name,
      cover: rec.covers[0] || '',
      covers: rec.covers,
      sources: rec.sources,
      trackCount: rec.trackCount,
      dedupCount: rec.dedupCount,
    });
    go('detail');
  };

  const inDetail = shown === 'playlists' && nav.view === 'detail' && !!sel;
  useEffect(() => {
    const target = actionsRef.current;
    const root = scroller();
    if (!inDetail || !target || !root) {
      setStuck(false);
      return;
    }
    // 「播放全部」那一行滑到紧凑栏（52px）后面时，紧凑栏出现
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        const top = e.rootBounds?.top ?? root.getBoundingClientRect().top + BAR_H;
        setStuck(!e.isIntersecting && e.boundingClientRect.top < top);
      },
      { root, rootMargin: `-${BAR_H}px 0px 0px 0px`, threshold: 0 },
    );
    io.observe(target);
    return () => {
      io.disconnect();
      setStuck(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inDetail, sel?.platform, sel?.id]);

  // 整合页面：当底部原位「生成整合歌单」按钮在视口下方未露面时，面板底边浮出常驻紧凑条
  const MERGE_BAR_H = 56;
  const inMerge = shown === 'playlists' && nav.view === 'merge';
  useEffect(() => {
    const target = mergeFooterRef.current;
    const root = scroller();
    if (!inMerge || !target || !root) {
      setMergeBarOn(false);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        const bottom = e.rootBounds?.bottom ?? root.getBoundingClientRect().bottom - MERGE_BAR_H;
        setMergeBarOn(!e.isIntersecting && e.boundingClientRect.top > bottom - 8);
      },
      { root, rootMargin: `0px 0px -${MERGE_BAR_H}px 0px`, threshold: 0 },
    );
    io.observe(target);
    return () => {
      io.disconnect();
      setMergeBarOn(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMerge, totalPlaylists]);

  const toTop = () => scroller()?.scrollTo({ top: 0, behavior: 'smooth' });

  // 紧凑栏放在滚动区外面（SideDock 的 overlay 插槽）：栏下面的列表用遮罩淡出，栏直接落在面板玻璃上
  const topBar =
    inDetail && sel && selMeta ? (
      <div className={`pl-bar${stuck ? ' is-on' : ''}`} aria-hidden={!stuck}>
        <button
          type="button"
          className="pl-bar-back"
          aria-label="返回歌单"
          data-tip="返回歌单"
          tabIndex={stuck ? 0 : -1}
          onClick={() => go('list')}
        >
          <IconChevronLeft size={18} />
        </button>
        <CollageCover src={detailCover} covers={detailCovers} className="cv" />
        <span className="pl-bar-name">{liveMerged?.name ?? sel.name}</span>
        <button
          type="button"
          className="pl-bar-play"
          aria-label="播放全部"
          data-tip="播放全部"
          tabIndex={stuck ? 0 : -1}
          disabled={!ready || songs.length === 0}
          onClick={onPlayPlaylist}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8.5 6.2v11.6c0 .6.66.97 1.17.65l9.1-5.8a.77.77 0 0 0 0-1.3l-9.1-5.8a.77.77 0 0 0-1.17.65Z" fill="currentColor" />
          </svg>
        </button>
        <button
          type="button"
          className="pl-bar-top"
          aria-label="回到顶部"
          data-tip="回到顶部"
          tabIndex={stuck ? 0 : -1}
          onClick={toTop}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 18.5V6.5M6.5 12 12 6.5l5.5 5.5" />
          </svg>
        </button>
      </div>
    ) : null;

  const mergeBar = inMerge ? (
    <div className={`merge-bar${mergeBarOn ? ' is-on' : ''}`} aria-hidden={!mergeBarOn}>
      {mergeError && <div className="merge-bar-err">{mergeError}</div>}
      <div className="merge-bar-row">
        <div className="merge-bar-info">
          <span className="merge-bar-cnt">
            {mergePicked.length === 0 ? '至少选 2 个歌单' : `已选 ${mergePicked.length} 个歌单`}
          </span>
          <small>
            {mergePicked.length === 1
              ? '再选 1 个即可整合'
              : estMergeCount > 0
                ? `原始约 ${estMergeCount.toLocaleString('en-US')} 首`
                : '按勾选顺序去重'}
          </small>
        </div>
        <button
          type="button"
          className="btn primary merge-bar-btn"
          tabIndex={mergeBarOn ? 0 : -1}
          disabled={mergePicked.length < 2 || mergeBusy}
          onClick={() => void handleCreateMerged()}
        >
          {mergeBusy ? '整合中…' : '生成整合歌单'}
        </button>
      </div>
    </div>
  ) : null;

  const detailView = (
    <div key="detail" className={`view${viewClass('detail', nav)}`}>
      <button type="button" className="back" onClick={() => go('list')}>
        <IconChevronLeft size={16} />
        歌单
      </button>
      {sel && selMeta && (
        <>
          <div className="pl-head">
            <CollageCover src={detailCover} covers={detailCovers} className="cv" />
            <div className="pl-info">
              <h3 title={liveMerged?.name ?? sel.name}>{liveMerged?.name ?? sel.name}</h3>
              <div className="meta">
                {selMeta.logo ? <img alt="" src={selMeta.logo} /> : null}
                {isTonightSel ? 'Nebula 本地歌单' : selMeta.name}
                {(sel.platform === 'applemusic' || sel.recommendation) && !ready && sel.trackCount === 0
                  ? ''
                  : ` · ${(ready ? songs.length : liveMerged?.trackCount ?? sel.trackCount).toLocaleString('en-US')} 首`}
                {isMergedSel && detailDedup && detailDedup > 0 ? ` · 去重 ${detailDedup} 首` : ''}
              </div>
            </div>
          </div>
          <div className="pl-actions" ref={actionsRef}>
            <button
              type="button"
              className="btn primary"
              disabled={!ready || songs.length === 0}
              onClick={onPlayPlaylist}
            >
              播放全部
            </button>
            {isTonightSel && onRemoveTonight && <button className="btn sec" type="button" onClick={() => {
              if (confirmDeleteId !== sel.id) { setConfirmDeleteId(sel.id); return; }
              if (!onRemoveTonight(sel.id)) { setLocalDeleteFailed(true); return; }
              setConfirmDeleteId(null);
              if (ready) onClearCurrentPlaylist?.();
              go('list');
            }}>{confirmDeleteId === sel.id ? '确认删除' : '删除本地歌单'}</button>}
            {isMergedSel && onRefreshMerged && (
              <button
                type="button"
                className="btn sec"
                disabled={mergeBusy}
                onClick={() => void handleRefreshMerged()}
              >
                {mergeBusy ? '刷新中…' : '刷新快照'}
              </button>
            )}
            {isMergedSel && onDeleteMerged && (
              <button
                type="button"
                className="btn danger"
                disabled={mergeBusy}
                onClick={() => void handleDeleteMerged()}
              >
                {confirmDeleteId === sel.id ? '确认删除' : '删除'}
              </button>
            )}
          </div>
          {isMergedSel && mergeError && <p className="hint-line is-error">{mergeError}</p>}
          {isMergedSel && !mergeError && mergeNotice && <p className="hint-line">{mergeNotice}</p>}
          {isMergedSel && detailSources && detailSources.length > 0 && (() => {
            const uniquePlatforms = [...new Set(detailSources.map((s) => s.platform))];
            const toggleSources = () => setSourcesOpen((v) => !v);
            return (
              <div className="group merge-sources-card">
                <div
                  className="row btn-row merge-sources-head"
                  role="button"
                  tabIndex={0}
                  aria-expanded={sourcesOpen}
                  onClick={toggleSources}
                  onKeyDown={(e) => activateOnKey(e, toggleSources)}
                >
                  <span className="merge-src-logos" aria-hidden="true">
                    {uniquePlatforms.slice(0, 5).map((p) => {
                      const pm = platformMeta(p);
                      return pm.logo ? <img key={p} alt="" src={pm.logo} /> : null;
                    })}
                  </span>
                  <span className="lbl">
                    来源歌单 · {detailSources.length} 个歌单
                    {uniquePlatforms.length >= 2 ? ` · ${uniquePlatforms.length} 个平台` : ''}
                  </span>
                  <span className="val">{sourcesOpen ? '收起' : '展开'}</span>
                  <span className={`chev${sourcesOpen ? ' is-open' : ''}`}>
                    <IconChevronRight size={14} />
                  </span>
                </div>
                {sourcesOpen && (
                  <div className="merge-sources-list">
                    {detailSources.map((s, idx) => {
                      const pm = platformMeta(s.platform);
                      return (
                        <div key={`${s.platform}:${s.id}:${idx}`} className="merge-source-item">
                          {pm.logo ? <img alt="" src={pm.logo} /> : <span className="merge-source-dot" />}
                          <span className="merge-source-nm" title={s.name}>{s.name}</span>
                          <span className="merge-source-pf">{pm.name}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
          {isTonightSel && localDeleteFailed && <p className="hint-line" role="status">暂时无法删除这张本地歌单。</p>}
          {!sel.recommendation && !isMergedSel && !isTonightSel && ready && songs.length > 0 && songs.length < 80 && canMerge && (
            <div className="hint-inline">
              <span>曲库偏小，可整合多个歌单丰富星云与穿行</span>
              <button
                type="button"
                className="btn text"
                onClick={() =>
                  openMergeBuilder([
                    { platform: sel.platform, id: sel.id, name: sel.name, cover: detailCover },
                  ])
                }
              >
                去整合
              </button>
            </div>
          )}
          {ready && songs.length === 0 ? (
            <p className="hint-line">这个歌单是空的</p>
          ) : ready ? (
            <div className="group">
              {songs.map((song, i) => (
                <SongRow
                  key={`${song.source}:${song.sourceId ?? song.id}:${i}`}
                  song={song}
                  index={i}
                  current={isPlayingTrack(song)}
                  needsFallback={currentPlaylist?.playbackHints?.[i] === 'needs-fallback'}
                  onPlay={onPlaySongFromList}
                  onContextMenu={onSongContextMenu}
                />
              ))}
            </div>
          ) : (
            <p className="hint-line">
              {recDetailError
                ? recDetailError
                : importStatus === 'error'
                  ? importMessage || '导入失败'
                  : '正在导入…'}
            </p>
          )}
        </>
      )}
    </div>
  );

  const mergeView = (
    <div key="merge" className={`view${viewClass('merge', nav)}`}>
      <button type="button" className="back" onClick={() => go('list')}>
        <IconChevronLeft size={16} />
        歌单
      </button>
      <div className="win-head">
        <h2>整合歌单</h2>
        <span className="sub">勾选下方歌单 · 自动去重</span>
      </div>

      <div className="g-title">为新整合歌单命名（选填）</div>
      <div className="group">
        <div className="merge-name-box">
          <input
            type="text"
            className="merge-name-input"
            placeholder="输入整合后的新歌单名（留空将自动按来源命名）"
            aria-label="为新整合歌单命名"
            value={mergeDraftName}
            onChange={(e) => setMergeDraftName(e.target.value)}
            maxLength={60}
          />
        </div>
      </div>

      {likedPicks.length >= 2 && (
        <div className="group merge-quick-group">
          <div
            className="row btn-row"
            role="button"
            tabIndex={0}
            aria-pressed={allLikedPicked}
            onClick={toggleAllLiked}
            onKeyDown={(e) => activateOnKey(e, toggleAllLiked)}
          >
            <span className="lbl">
              勾选各平台「我喜欢」
              <small className={allLikedPicked ? 'is-active-sub' : undefined}>
                {allLikedPicked
                  ? `已生效 · 已选 ${likedPicks.length} 个平台红心歌单，再次点击取消`
                  : `一键勾选 ${likedPicks.length} 个已登录平台的红心歌单`}
              </small>
            </span>
            <button
              type="button"
              className="tg"
              role="switch"
              aria-checked={allLikedPicked}
              aria-label="一键勾选各平台我喜欢"
              onClick={(e) => {
                e.stopPropagation();
                toggleAllLiked();
              }}
            >
              <i />
            </button>
          </div>
        </div>
      )}

      {loggedIn.map((p) => {
        const meta = platformMeta(p);
        const list = accounts[p]?.playlists ?? [];
        if (!list.length) return null;
        return (
          <div key={`merge-src:${p}`}>
            <div className="g-title">{meta.name}</div>
            <div className="group">
              {list.map((pl) => {
                const pickIndex = mergePicked.findIndex((x) => x.platform === p && x.id === pl.id);
                const picked = pickIndex >= 0;
                const toggle = () =>
                  togglePickSource({ platform: p, id: pl.id, name: pl.name, cover: pl.cover });
                return (
                  <div
                    key={`pick:${p}:${pl.id}`}
                    className={`pl-row${picked ? ' is-picked' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={picked}
                    onClick={toggle}
                    onKeyDown={(e) => activateOnKey(e, toggle)}
                  >
                    <Cover src={pl.cover} className="cv" />
                    <span className="lbl">
                      <span className="nm">{pl.name}</span>
                      <small>
                        {meta.logo ? <img alt="" src={meta.logo} /> : null}
                        {p === 'applemusic' && pl.trackCount === 0 ? '' : `${pl.trackCount.toLocaleString('en-US')} 首`}
                      </small>
                    </span>
                    <span className="merge-check">{picked ? pickIndex + 1 : ''}</span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="merge-footer" ref={mergeFooterRef}>
        {mergeError && <p className="hint-line is-error">{mergeError}</p>}
        <div className="merge-summary">
          已选 {mergePicked.length} 个歌单
          {estMergeCount > 0 ? ` · 原始约 ${estMergeCount.toLocaleString('en-US')} 首` : ''}
        </div>
        <button
          type="button"
          className="btn primary full"
          disabled={mergePicked.length < 2 || mergeBusy}
          onClick={() => void handleCreateMerged()}
        >
          {mergeBusy ? '正在拉取并去重…' : '生成整合歌单'}
        </button>
      </div>
    </div>
  );

  const playlistsView = (
    <div className="nav" ref={navRef}>
      {nav.prev === 'list' || nav.view === 'list' ? listView : null}
      {nav.prev === 'detail' || nav.view === 'detail' ? detailView : null}
      {nav.prev === 'merge' || nav.view === 'merge' ? mergeView : null}
    </div>
  );

  // ---------- 视图：导入 ----------
  const importView = (
    <>
      <div className="win-head">
        <h2>导入</h2>
      </div>
      <div className="g-title">粘贴歌单链接</div>
      <div className="group">
        <ManualImport status={importStatus} onImport={onImportUrl} inputRef={importInputRef} />
      </div>
      <div className="g-title">其他方式</div>
      <div className="group">
        <div
          className="row btn-row"
          role="button"
          tabIndex={0}
          onClick={onOpenLocal}
          onKeyDown={(e) => activateOnKey(e, onOpenLocal)}
        >
          <span className="lbl">
            本地文件夹…<small>选择文件夹，自动读取歌名、歌手和封面</small>
          </span>
          <span className="act">
            <IconFolder size={15} />
          </span>
        </div>
        <div
          className="row btn-row"
          role="button"
          tabIndex={0}
          onClick={() => setActive('playlists')}
          onKeyDown={(e) => activateOnKey(e, () => setActive('playlists'))}
        >
          <span className="lbl">
            已登录平台的歌单<small>登录后自动出现在「歌单」里，不用手动导入</small>
          </span>
          <span className="chev">
            <IconChevronRight size={14} />
          </span>
        </div>
      </div>
      {/* 取消选择 / 空文件夹的短提示（几秒后由 usePlaylistImport 清掉） */}
      {importStatus === 'warn' && importMessage && (
        <p className="hint-line" role="status">
          {importMessage}
        </p>
      )}
    </>
  );

  return (
    <SideDock
      side="left"
      overlay={inDetail ? topBar : inMerge ? mergeBar : null}
      panelClass={
        inDetail
          ? `fade-top${stuck ? ' is-bar-on' : ''}`
          : inMerge
            ? `fade-bottom${mergeBarOn ? ' is-mbar-on' : ''}`
            : undefined
      }
      visible={visible}
      near={near}
      active={active}
      onActiveChange={(id) => setActive(id === 'playlists' || id === 'import' ? id : null)}
      onPinChange={onPinChange}
      onEnter={onEnter}
      onLeave={onLeave}
      items={[
        {
          id: 'playlists',
          label: '歌单',
          icon: (
            // 三条横线（上两条长、第三条短）+ 右下角一个小八分音符：歌单 = 一列歌（审查第 18 条）
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 6.5h16M4 11.5h16M4 16.5h6.5" />
              <path d="M18.6 21V15.8" />
              <path d="M18.6 15.8c.2 1.1 1.4 1.6 2.4 1.9" />
              <circle cx="16.9" cy="20.9" r="1.7" fill="currentColor" stroke="none" />
            </svg>
          ),
        },
        {
          id: 'import',
          label: '导入',
          icon: (
            // 箭头落进托盘：向下箭头 + 开口向上的托盘（审查第 18 条）
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v10" />
              <path d="M7.8 10.2L12 14.4l4.2-4.2" />
              <path d="M5 15.5v2.2a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8-1.8v-2.2" />
            </svg>
          ),
        },
        ...(onToggleFlow
          ? [
              {
                id: 'stage-switch',
                label: inFlow ? '回到星云' : '进入星流',
                dividerBefore: true,
                className: inFlow ? 'sd-orb-stage is-in-flow' : 'sd-orb-stage',
                onAction: onToggleFlow,
                icon: (
                  <span className="sd-orb-swap" aria-hidden="true">
                    {/* 主舞台态：斜向流动的星河轨迹 + 领航四角星与伴星，点按进入星流 */}
                    <svg
                      className="sd-glyph-flow"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3.6 17.8C7.4 17.2 10.5 14.4 13.5 10.6" strokeWidth={1.75} />
                      <path d="M5.4 20.2C8.9 19.4 11.5 17.3 13.8 14.5" strokeWidth={1.25} opacity={0.5} />
                      <path
                        d="M17.2 3.1l.85 2.75 2.75.85-2.75.85-.85 2.75-.85-2.75-2.75-.85 2.75-.85Z"
                        fill="currentColor"
                        stroke="none"
                      />
                      <circle cx="9.8" cy="6.6" r="1.15" fill="currentColor" stroke="none" opacity={0.72} />
                      <circle cx="19.3" cy="13.8" r="1.05" fill="currentColor" stroke="none" opacity={0.55} />
                    </svg>
                    {/* 星流态：中心主封面 + 错落悬浮的空间封面星群，点按回到星云 */}
                    <svg
                      className="sd-glyph-nebula"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="8.2" y="8.2" width="7.6" height="7.6" rx="2.1" strokeWidth={1.75} />
                      <rect x="3.1" y="4.2" width="3.8" height="3.8" rx="1.1" strokeWidth={1.45} opacity={0.82} />
                      <rect x="16.9" y="3.6" width="3.6" height="3.6" rx="1.05" strokeWidth={1.45} opacity={0.72} />
                      <rect x="17.1" y="15.8" width="4" height="4" rx="1.15" strokeWidth={1.45} opacity={0.86} />
                      <circle cx="5.2" cy="18.1" r="1.4" fill="currentColor" stroke="none" opacity={0.62} />
                      <circle cx="12.1" cy="4.2" r="0.95" fill="currentColor" stroke="none" opacity={0.46} />
                    </svg>
                  </span>
                ),
              },
            ]
          : []),
      ]}
    >
      {shown === 'playlists' ? playlistsView : importView}
    </SideDock>
  );
});
