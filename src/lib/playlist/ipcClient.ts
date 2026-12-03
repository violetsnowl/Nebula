import type { Track, TrackAltSource } from '../catalog';
import type { ConstellationSource, ConstellationResult } from '../../main/services/recommendationSnapshots';
import type { FlowSource, FlowState, FlowFeedback, FlowHistoryEntry, RecommendationFlow } from '../../main/services/recommendationFlow';
import type { FlowOptions } from '../recommendation/flowModes';
import type { MergeSourceRef, MergedPlaylistStats, MergedPlaylistSummary } from '../playlistTypes';

/** 与 src/main/types.ts 对齐的桌面端数据结构（渲染进程侧只读映射）。 */
export interface DesktopCoverInfo {url:string;width?:number;height?:number;verified:boolean}

export interface DesktopTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover: string;
  coverInfo?: DesktopCoverInfo;
  duration: number;
  platform: string;
  sourceId: string;
  originalUrl: string;
  fallbackUrl: string;
  quality?: string;
  artists?: string[];
  extra?: Record<string, unknown>;
  altSources?: TrackAltSource[];
}

export interface PlaybackMetadata {
  coverInfo?: DesktopCoverInfo;
  artists?: string[];
  extra?: Record<string, unknown>;
  altSources?: TrackAltSource[];
  resolvedAt?: number;
  expiresAt?: number;
}

export interface DesktopResolveResult {
  url: string;
  fallback: boolean;
  platform: string;
  sourceId: string;
  sourceDuration?: number;
  trial?: boolean;
  trialEndTime?: number;
  quality?: string;
  playable?: boolean;
  error?: string;
  code?: string;
  resolvedAt?: number;
  expiresAt?: number;
}

export interface DesktopQualityOption {
  level: string;
  label: string;
  needsVip?: boolean;
  needsSvip?: boolean;
}

export interface DesktopPlaybackSourceOption {
  platform: string;
  tier: 'svip' | 'vip' | 'free' | 'guest';
  isOriginal: boolean;
  sourceId?: string;
}

export interface DesktopPlaylistResult {
  platformName: string;
  name: string;
  cover: string;
  tracks: DesktopTrack[];
}

export interface DesktopMergedPlaylistResponse {
  record: MergedPlaylistSummary;
  playlist: DesktopPlaylistResult & {
    id: string;
    covers: string[];
    sources: MergeSourceRef[];
    trackCount: number;
    dedupCount: number;
  };
  stats?: MergedPlaylistStats;
}

export interface DesktopPlaylistSummary {
  id: string;
  name: string;
  cover: string;
  trackCount: number;
}

export interface DesktopLoginPlatform {
  platform: string;
  name: string;
  kind: 'qr' | 'oauth' | 'window' | 'device' | 'unavailable';
  unavailableReason: string | null;
}

export interface DesktopAccountInfo {
  loggedIn: boolean;
  authStatus?: 'missing' | 'valid' | 'expired' | 'unknown';
  error?: string;
  userId?: string;
  nickname?: string;
  avatarUrl?: string;
  vipType?: number;
  isVip?: boolean;
  isSvip?: boolean;
}

export interface DesktopWallpaperItem {
  id: string;
  title: string;
  projectType: string;
  mediaType: 'video' | 'image' | '';
  /** 有可用媒体文件且编码 Chromium 能解；hevc 还要看显卡硬解（见 WallpaperPicker 的 canPlay）。 */
  playable: boolean;
  /** 视频编码（h264 / hevc / vp8 / vp9 / av1 / webm / mpeg4 / other）；非视频或没读出来为 ''。 */
  videoCodec: string;
  previewOnly: boolean;
  hasPreview: boolean;
  hasClip: boolean;
  source: string;
  previewUrl: string;
  mediaUrl: string;
  /** 已缓存的低分辨率预览小片（网格里播它，不拉 4K 原片）。 */
  clipUrl: string;
  /** 预设接到了本机的原壁纸时，原壁纸的标题；否则 ''。 */
  presetOf: string;
  /** 场景壁纸能交给本机 Wallpaper Engine 实时运行。 */
  live: boolean;
}

export type DesktopWallpaperSetResult =
  | { url: string; type: 'video' | 'image' }
  | { url: string; type: 'web'; preview: string }
  /** 场景壁纸还没有静帧：先合成（lib/sceneStill.ts）再设一次。 */
  | { needsStill: true }
  /** 场景壁纸由本机 WE 实时运行：采集 sourceId 这个窗口当背景。 */
  | { url: string; type: 'live'; sourceId: string; width: number; height: number; preview: string }
  | { unsupported: true; reason: string };

export interface DesktopSceneRecipe {
  recipe: {
    width: number;
    height: number;
    clearColor: [number, number, number];
    layers: Array<{ tex: number; x: number; y: number; width: number; height: number; rotation: number; alpha: number; additive: boolean }>;
    textures: Array<{ name: string; width: number; height: number; video?: boolean }>;
  };
  textureUrls: string[];
}

export interface DesktopArtistRef {
  id: string;
  name: string;
}

export interface DesktopSongDetail {
  platform: string;
  title: string;
  artists: DesktopArtistRef[];
  album: { id: string; name: string; cover: string; publishDate?: string };
  duration?: number;
  credits?: Array<{ role: string; name: string }>;
  /** 详情实际来源；fallback=true 表示本平台取不到，用的是同一录音在该平台的详情。 */
  source?: DesktopContentSource;
  /** 制作团队单独从其他平台补来时的平台。 */
  creditsFrom?: string;
}

export interface DesktopContentSource {
  platform: string;
  sourceId: string;
  fallback: boolean;
}

export interface DesktopArtistInfo {
  platform: string;
  id: string;
  name: string;
  avatar: string;
  description?: string;
}

export interface DesktopAlbumSummary {
  platform: string;
  id: string;
  name: string;
  cover: string;
  artist?: string;
  year?: number;
  songCount?: number;
}

/** 专辑详情（歌手页专辑点击进入）。 */
export interface DesktopAlbumDetail {
  platform: string;
  id: string;
  name: string;
  cover: string;
  year?: number;
  artist?: string;
  tracks: DesktopTrack[];
  /** 详情实际来自哪个平台（本平台取不到时按专辑名 + 歌手转到别家）。 */
  source?: { platform: string; sourceId: string; fallback: boolean };
}

/** 全网搜歌的一条结果（#227）：同一录音的多个平台来源合并成一条，sources 至少含 primary。 */
export interface DesktopSearchSongGroup {
  primary: DesktopTrack;
  sources: DesktopTrack[];
}

/** 全网歌手搜索命中（含平台定位，可直接打开歌手页）。 */
export interface DesktopArtistHit {
  platform: string;
  id: string;
  name: string;
  avatar?: string;
}

export interface DesktopCommentItem {
  nickname: string;
  avatarUrl: string;
  content: string;
  likedCount: number;
}

export interface DesktopCommentResult {
  hot: DesktopCommentItem[];
  latest: DesktopCommentItem[];
  latestTotal?: number;
  hasMoreLatest?: boolean;
  /** 评论实际来源；fallback=true 表示本平台没有，取的是同一录音在该平台的评论。 */
  source?: DesktopContentSource;
}

/** 手动选定的歌词来源（AMLL 的 sourceId 是 `matchedBy:id`）。 */
export interface DesktopLyricPick {
  platform: string;
  sourceId: string;
}
/** 「歌词版本」列表里的一份（后端 listLyricVersions）。 */
export interface DesktopLyricVersion extends DesktopLyricPick {
  coverage: { textLines: number; wordLines: number; translatedLines: number; romanLines: number; bgLines: number; agentLines: number };
  /** 时长和当前这首差几秒；按 id 确认同一录音的、没有时长的为 null。 */
  durationDiffSec: number | null;
}
export interface DesktopLyricVersions {
  pick: DesktopLyricPick | null;
  offsetMs: number;
  versions: DesktopLyricVersion[];
}

type IpcResult<T> = Promise<{ ok: true; data: T } | { ok: false; error: string }>;

/** 主进程要求显示的内嵌页面弹窗。 */
export interface DesktopSheetOpen {
  id: number;
  platform: string;
  title: string;
  /** 页头一句话说明；缺省按平台取登录说明。 */
  hint?: string;
  /** 页面画出来之前的占位文字。 */
  placeholder?: string;
}

/** 弹窗正文区位置（CSS 像素 = DIP，相对窗口内容区左上角）。 */
export interface DesktopSheetBounds {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 应用内更新状态（主进程 electron/updater.cjs 推送）。 */
export type DesktopUpdateStatus = 'disabled' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'manual' | 'error';
export interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  /** 新版本号（downloading / ready / manual 时有）。 */
  version: string | null;
  /** 下载进度 0–100。 */
  percent: number;
  /** 上次查完的时间戳（毫秒）。 */
  checkedAt: number | null;
  /** Mac 的下载地址（manual 时有；打开由主进程按白名单把关）。 */
  downloadUrl: string | null;
}

export interface DesktopApi {
  recommendEnabled?: () => IpcResult<boolean>;
  recommendSetEnabled?: (enabled: boolean) => IpcResult<boolean>;
  recommendConstellation?: (source: ConstellationSource) => IpcResult<ConstellationResult>;
  recommendFlowOpen?: (source: FlowSource, options?: FlowOptions) => IpcResult<Awaited<ReturnType<RecommendationFlow['open']>>>;
  recommendFlowScenes?: (source: FlowSource) => IpcResult<Awaited<ReturnType<RecommendationFlow['scenes']>>>;
  recommendFlowPeek?: (id: string) => IpcResult<FlowState | null>;
  recommendFlowFill?: (id: string) => IpcResult<FlowState | null>;
  recommendFlowTake?: (id: string) => IpcResult<Awaited<ReturnType<RecommendationFlow['take']>>>;
  recommendFlowPlayed?: (id: string, trackId: string) => IpcResult<boolean>;
  recommendFlowFeedback?: (id: string, trackId: string, action: FlowFeedback) => IpcResult<boolean>;
  recommendFlowClose?: (id: string) => IpcResult<boolean>;
  recommendFlowRecent?: () => IpcResult<FlowHistoryEntry[]>;
  importPlaylist: (url: string) => IpcResult<DesktopPlaylistResult>;
  resolveSong: (track: DesktopTrack, quality?: string, options?: { requestId?: string; forceRefresh?: boolean; preferPlatform?: string }) => IpcResult<DesktopResolveResult | null>;
  songSources?: (track: DesktopTrack) => IpcResult<DesktopPlaybackSourceOption[]>;
  resolveOnPlatform?: (track: DesktopTrack, platform: string, quality?: string, options?: { requestId?: string }) => IpcResult<DesktopResolveResult | null>;
  cancelResolve?: (requestId: string) => IpcResult<boolean>;
  songQualities: (track: DesktopTrack) => IpcResult<DesktopQualityOption[]>;
  fallbackSong: (track: DesktopTrack) => IpcResult<DesktopTrack | null>;
  /** origin：兜底播放时用户点的原曲，只给 AMLL / Apple 歌词来源提供查询 id（缓存键和身份仍按 track）。 */
  fetchLyric: (track: DesktopTrack, options?: {requestId?:string; origin?: DesktopTrack}) => IpcResult<unknown>;
  /** 歌词版本列表（手动换歌词）：requestId 可取消；origin 同 fetchLyric。 */
  lyricVersions: (track: DesktopTrack, options?: {requestId?:string; origin?: DesktopTrack}) => IpcResult<DesktopLyricVersions>;
  /** 手动换歌词：pick = null 恢复自动合并；offsetMs 缺省 = 保持原来的微调（范围 ±5000，0.1 秒一档）。 */
  chooseLyric: (track: DesktopTrack, choice: {pick: DesktopLyricPick | null; offsetMs?: number}) => IpcResult<boolean>;
  coverInfo?: (track:DesktopTrack) => IpcResult<DesktopCoverInfo|null>;
  fetchComments: (track: DesktopTrack, page?: number) => IpcResult<DesktopCommentResult | null>;
  songDetail: (track: DesktopTrack, opts?: { withCredits?: boolean }) => IpcResult<DesktopSongDetail | null>;
  artistInfo: (platform: string, artistId: string) => IpcResult<DesktopArtistInfo | null>;
  artistSongs: (platform: string, artistId: string) => IpcResult<DesktopTrack[]>;
  artistSongsAll: (platform: string, artistId: string) => IpcResult<DesktopTrack[]>;
  artistAlbums: (platform: string, artistId: string) => IpcResult<DesktopAlbumSummary[]>;
  albumDetail: (platform: string, albumId: string, hint?: { name?: string; artist?: string }) => IpcResult<DesktopAlbumDetail | null>;
  searchSongs: (keyword: string, pageSize?: number) => IpcResult<DesktopSearchSongGroup[]>;
  searchArtists: (keyword: string, pageSize?: number) => IpcResult<DesktopArtistHit[]>;
  resolveArtistByName: (name: string) => IpcResult<DesktopArtistHit | null>;
  resolveAlbumByTitle: (title: string, artist?: string) => IpcResult<DesktopAlbumSummary | null>;
  loginQr: () => IpcResult<{ unikey: string; payload: string }>;
  loginPoll: (unikey: string) => IpcResult<{ ok: boolean; message: string }>;
  loginPlatforms: () => IpcResult<DesktopLoginPlatform[]>;
  loginQrFor: (platform: string) => IpcResult<{ unikey: string; payload: string; imageDataUrl?: string; userCode?: string; verificationUrl?: string; expiresIn?: number; interval?: number }>;
  loginPollFor: (platform: string, unikey: string) => IpcResult<{ ok: boolean; message: string; final?: boolean }>;
  loginAccount: (platform: string) => IpcResult<DesktopAccountInfo | null>;
  loginPlaylists: (platform: string) => IpcResult<DesktopPlaylistSummary[]>;
  importPlaylistId: (platform: string, id: string) => IpcResult<DesktopPlaylistResult>;
  spotifyLoginStart: () => IpcResult<boolean>;
  spotifyLoginStatus: () => IpcResult<boolean>;
  qqLoginWindow: () => IpcResult<{ ok: boolean; message?: string; error?: string }>;
  kugouLoginWindow: () => IpcResult<{ ok: boolean; message?: string; error?: string }>;
  kuwoLoginWindow: () => IpcResult<{ ok: boolean; message?: string; error?: string }>;
  applemusicLoginWindow: () => IpcResult<{ ok: boolean; message?: string; error?: string }>;
  /** 汽水车机协议的抖音扫码授权（#212）：授权后汽水的歌能在汽水本平台出声（只有标准音质）。和汽水登录互相独立。 */
  qishuiCarLoginQr?: () => IpcResult<{ unikey: string; payload: string; imageDataUrl?: string; expiresIn?: number }>;
  qishuiCarLoginPoll?: (unikey: string) => IpcResult<{ ok: boolean; message: string; final?: boolean; state?: string }>;
  qishuiCarLoginStatus?: () => IpcResult<{ state: 'authorized' | 'unauthorized' | 'expired'; nickname?: string; isVip?: boolean; expiresAt?: number }>;
  qishuiCarLogout?: () => IpcResult<boolean>;
  openLocalDirectory: () => IpcResult<{ tracks: DesktopTrack[]; canceled?: boolean }>;
  openExternal: (url: string) => IpcResult<boolean>;
  /** 播放状态报给主进程（任务栏缩略图按钮与托盘菜单共用）；缩略图 / 托盘命令从 onMediaCommand 回来。 */
  reportPlayback?: (state: { hasSong: boolean; playing: boolean; title?: string; artist?: string; cover?: string }) => void;
  onMediaCommand?: (cb: (command: 'play' | 'pause' | 'toggle' | 'prev' | 'next') => void) => () => void;
  /** 第 2 批原生外壳：自绘窗口栏 + 托盘开窗 + 关窗 / 自启设置。 */
  nativeShell?: boolean;
  platform?: string;
  windowState?: () => Promise<{ maximized: boolean; focused: boolean }>;
  onWindowState?: (cb: (state: { maximized: boolean; focused: boolean }) => void) => () => void;
  windowMinimize?: () => void;
  windowToggleMaximize?: () => void;
  windowClose?: () => void;
  setWindowButtonVisibility?: (visible: boolean) => void;
  getShellSettings?: () => Promise<{ closeToTray: boolean; openAtLogin: boolean; closeNotified: boolean }>;
  setShellSettings?: (patch: Partial<{ closeToTray: boolean; openAtLogin: boolean }>) => Promise<{ closeToTray: boolean; openAtLogin: boolean; closeNotified: boolean }>;
  onShellSettingsChanged?: (cb: (s: { closeToTray: boolean; openAtLogin: boolean; closeNotified: boolean }) => void) => () => void;
  trayGetState?: () => Promise<{ hasSong: boolean; playing: boolean; title: string; artist: string; cover: string }>;
  onTrayState?: (cb: (s: { hasSong: boolean; playing: boolean; title: string; artist: string; cover: string }) => void) => () => void;
  onTrayVisibility?: (cb: (v: { visible: boolean; edge: 'top' | 'bottom' | 'left' | 'right' }) => void) => () => void;
  trayAction?: (action: 'prev' | 'toggle' | 'next' | 'show-main' | 'quit' | 'close-menu') => void;
  trayResize?: (height: number) => void;
  /** 应用真实版本号（主进程 app.getVersion()，与自动更新认的是同一个来源）。 */
  appVersion?: () => Promise<string>;
  /** 应用内更新：取当前状态 / 订阅状态变化（返回退订函数）/ 立即检查（返回检查结束时的状态）/ 现在重启（装好新版）/ Mac 去下载。 */
  updateState?: () => Promise<DesktopUpdateState>;
  onUpdateState?: (cb: (state: DesktopUpdateState) => void) => () => void;
  updateCheck?: () => Promise<DesktopUpdateState>;
  updateInstall?: () => Promise<boolean>;
  updateOpenDownload?: () => Promise<boolean>;
  wallpaperList: () => IpcResult<DesktopWallpaperItem[]>;
  wallpaperSet: (id: string) => IpcResult<DesktopWallpaperSetResult>;
  wallpaperSaveClip: (id: string, data: Uint8Array) => IpcResult<{ saved: boolean; clipUrl: string }>;
  /** 网页壁纸听声音用：主窗口的屏幕来源 id（取 Windows 系统回放音频），拿不到为 ''。 */
  wallpaperLoopbackSource: () => Promise<string>;
  wallpaperSceneRecipe: (id: string) => IpcResult<DesktopSceneRecipe | null>;
  wallpaperSaveStill: (id: string, data: Uint8Array) => IpcResult<{ saved: boolean }>;
  wallpaperLiveStop: (id: string) => IpcResult<boolean>;
  /** 内嵌页面弹窗（登录页 / 验证页）：主进程请求渲染进程画外壳，渲染进程回报正文区位置、用户关闭。 */
  onSheetOpen: (cb: (sheet: DesktopSheetOpen) => void) => () => void;
  onSheetClosed: (cb: (sheet: { id: number }) => void) => () => void;
  sheetBounds: (payload: DesktopSheetBounds) => void;
  sheetClose: (id: number) => void;
  setCookie: (platform: string, cookie: string, token?: string, nickname?: string) => IpcResult<boolean>;
  getCookie: (platform: string) => IpcResult<unknown>;
  clearCookie: (platform: string) => IpcResult<boolean>;
  mergedList?: () => IpcResult<MergedPlaylistSummary[]>;
  mergedGet?: (id: string) => IpcResult<DesktopMergedPlaylistResponse>;
  mergedCreate?: (payload: {
    name?: string;
    sources: MergeSourceRef[];
    accounts?: Record<string, { loggedIn?: boolean; isVip?: boolean; isSvip?: boolean }>;
  }) => IpcResult<DesktopMergedPlaylistResponse>;
  mergedRefresh?: (
    id: string,
    accounts?: Record<string, { loggedIn?: boolean; isVip?: boolean; isSvip?: boolean }>,
  ) => IpcResult<DesktopMergedPlaylistResponse>;
  mergedRename?: (id: string, name: string) => IpcResult<MergedPlaylistSummary>;
  mergedDelete?: (id: string) => IpcResult<boolean>;
}

declare global {
  interface Window {
    nebulaAPI?: DesktopApi;
  }
}

export function hasDesktopAPI(): boolean {
  return typeof window !== 'undefined' && !!window.nebulaAPI?.importPlaylist;
}

function hueFromId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** 后端标准 Track → 前端 Track（保留平台 sourceId 供后续取流/歌词/评论）。 */
export function toFrontendTrack(
  t: DesktopTrack,
  index: number,
  extra?: { trial?: boolean; trialEndTime?: number; quality?: string; via?: Track['via']; resolvedAt?: number; expiresAt?: number },
): Track & PlaybackMetadata {
  const hue = hueFromId(t.id);
  return {
    id: index,
    title: t.title,
    artist: t.artist,
    style: t.platform,
    hue1: hue,
    hue2: (hue + 80) % 360,
    // 旧会话留下的随机代理端口不能跨进程恢复；实时解析时 extra 明确标识本次结果。
    audio: !extra && t.platform !== 'local' && /^http:\/\/127\.0\.0\.1:\d+\/api\/audio/.test(t.originalUrl)
      ? '' : t.originalUrl || t.fallbackUrl || '',
    source: t.platform,
    sourceId: t.sourceId,
    album: t.album,
    cover: t.cover,
    coverInfo: t.coverInfo,
    duration: t.duration,
    trial: extra?.trial,
    trialEndTime: extra?.trialEndTime,
    quality: extra?.quality ?? t.quality,
    via: extra?.via,
    artists: t.artists,
    extra: t.extra,
    altSources: t.altSources,
    resolvedAt: extra?.resolvedAt,
    expiresAt: extra?.expiresAt,
  };
}

/** 解析结果里的兜底平台（主平台直取时为空）。 */
export function viaOf(r: DesktopResolveResult): Track['via'] {
  if (!r.fallback || !r.platform || !r.sourceId) return undefined;
  return {
    platform: r.platform,
    sourceId: r.sourceId,
    ...(r.sourceDuration ? { duration: r.sourceDuration } : {}),
  };
}

/** 实际供流平台上的这首歌（音质列表 / 音质切换用）：有兜底平台时换成兜底平台的身份，不带旧地址。 */
export function streamTrack(t: Track): DesktopTrack {
  const b = toBackendTrack(t);
  if (!t.via) return { ...b, originalUrl: '' };
  const viaAlt = b.altSources?.find(
    (a) => a.platform === t.via!.platform && a.sourceId === t.via!.sourceId,
  );
  const viaExtra = viaAlt?.extra ?? (viaAlt?.albumId ? { albumId: viaAlt.albumId } : undefined);
  return {
    ...b,
    id: `${t.via.platform}:${t.via.sourceId}`,
    platform: t.via.platform,
    sourceId: t.via.sourceId,
    duration: t.via.duration ?? viaAlt?.duration ?? b.duration,
    originalUrl: '',
    extra: viaExtra,
    altSources: undefined,
  };
}

/** 前端 Track → 后端标准 Track（IPC 用）。 */
export function toBackendTrack(t: Track): DesktopTrack {
  return {
    id: `${t.source}:${t.sourceId ?? t.id}`,
    title: t.title,
    artist: t.artist,
    album: t.album ?? '',
    cover: t.cover ?? '',
    duration: t.duration ?? 0,
    platform: t.source,
    sourceId: t.sourceId ?? String(t.id),
    // 远程音源只在内存使用：IPC 重取与会话记忆均不携带过期直链/随机代理端口。
    originalUrl: t.source === 'local' || t.source === 'demo' ? t.audio : '',
    fallbackUrl: '',
    coverInfo: (t as Track & PlaybackMetadata).coverInfo,
    artists: (t as Track & PlaybackMetadata).artists,
    extra: (t as Track & PlaybackMetadata).extra,
    altSources: (t as Track & PlaybackMetadata).altSources,
  };
}
