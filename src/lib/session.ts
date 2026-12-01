import { audioPlayer, FOREIGN_SONG_ID } from './audio/AudioPlayer';
import { type Track } from './catalog';
import { toFrontendTrack, type DesktopTrack } from './playlist/ipcClient';
import type { PlaylistMeta } from './playlistTypes';

const SESSION_KEY = 'music-nebula.session';

/** 持久化在 localStorage `music-nebula.session` 的结构（#366：只解析一次，字段与格式 100% 不变）。 */
export interface SavedSession {
  tracks?: DesktopTrack[];
  mergedId?: string;
  currentId?: number;
  currentTrack?: DesktopTrack;
  resumeAfter?: number;
  playlist?: Partial<PlaylistMeta> | null;
}

export interface StartupSessionMeta {
  available: boolean;
  mergedId?: string;
  currentId?: number;
  currentTrack?: Pick<DesktopTrack, 'platform' | 'sourceId'>;
  playlist: PlaylistMeta | null;
}

interface SyncedBaseline {
  songsRef: Track[];
  currentId: number | undefined;
  transientKey: string | undefined;
  resumeAfter: number | undefined;
  playlist: PlaylistMeta | null;
}

let cachedDone = false;
let cachedSession: SavedSession | null = null;
let cachedMeta: StartupSessionMeta | null = null;
let syncedBaseline: SyncedBaseline | null = null;

function normalizePlaylistMeta(p: Partial<PlaylistMeta> | null | undefined): PlaylistMeta | null {
  if (!p || typeof p.platform !== 'string' || typeof p.id !== 'string') return null;
  return {
    platform: p.platform,
    id: p.id,
    name: typeof p.name === 'string' ? p.name : '',
    cover: typeof p.cover === 'string' ? p.cover : '',
    ...(Array.isArray(p.covers) ? { covers: p.covers.filter((x): x is string => typeof x === 'string') } : {}),
    ...(Array.isArray(p.sources) ? { sources: p.sources } : {}),
    ...(typeof p.dedupCount === 'number' ? { dedupCount: p.dedupCount } : {}),
  };
}

/** 整个启动过程只读并 JSON.parse 一次 `music-nebula.session`；损坏 JSON 安全兜底返回 null。 */
export function readStartupSessionOnce(): SavedSession | null {
  if (cachedDone) return cachedSession;
  cachedDone = true;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SESSION_KEY) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    cachedSession = parsed as SavedSession;
  } catch {
    cachedSession = null;
  }
  return cachedSession;
}

/** 给 App / usePlaylist 读取已解析并校验好的轻量启动元数据，避免重复 parse。 */
export function getStartupSessionMeta(): StartupSessionMeta {
  if (cachedMeta) return cachedMeta;
  const s = readStartupSessionOnce();
  if (!s) {
    cachedMeta = { available: false, playlist: null };
    return cachedMeta;
  }
  const hasTracks = Array.isArray(s.tracks) && s.tracks.length > 0;
  const mergedId = typeof s.mergedId === 'string' && s.mergedId.length > 0 ? s.mergedId : undefined;
  const ct = s.currentTrack && typeof s.currentTrack === 'object' ? s.currentTrack : undefined;
  cachedMeta = {
    available: hasTracks || !!mergedId,
    mergedId,
    currentId: typeof s.currentId === 'number' ? s.currentId : undefined,
    currentTrack: ct && typeof ct.platform === 'string' && typeof ct.sourceId === 'string'
      ? { platform: ct.platform, sourceId: ct.sourceId }
      : undefined,
    playlist: normalizePlaylistMeta(s.playlist),
  };
  return cachedMeta;
}

/**
 * 在 useStage 恢复完曲库与播放器后记录基线并释放闭包的 tracks 数组（#366）：
 * 若未改任何歌曲或播放状态，App.tsx 跳过启动冗余序列化与 localStorage 写回。
 */
export function restoreAudioAndRecordBaseline(
  restored: Track[],
  s: SavedSession,
  recordBaseline: boolean,
): void {
  const meta = getStartupSessionMeta();
  const hasTransient = !!(s.currentTrack && typeof s.currentTrack.platform === 'string' && typeof s.currentTrack.sourceId === 'string');
  if (hasTransient) {
    const transientTrack = toFrontendTrack(s.currentTrack!, FOREIGN_SONG_ID);
    const resumeArg = typeof s.resumeAfter === 'number' ? s.resumeAfter : -1;
    const effectiveResume = resumeArg >= 0 && resumeArg < restored.length ? resumeArg : -1;
    audioPlayer.restoreTransient(transientTrack, restored, resumeArg);
    syncedBaseline = recordBaseline
      ? {
          songsRef: restored,
          currentId: undefined,
          transientKey: `${s.currentTrack!.platform}:${s.currentTrack!.sourceId}`,
          resumeAfter: effectiveResume,
          playlist: meta.playlist,
        }
      : null;
  } else {
    const matched = typeof s.currentId === 'number' ? restored.find((t) => t.id === s.currentId) : undefined;
    const cur = matched ?? restored[0]!;
    audioPlayer.restore(cur, restored);
    syncedBaseline = recordBaseline && matched
      ? {
          songsRef: restored,
          currentId: matched.id,
          transientKey: undefined,
          resumeAfter: undefined,
          playlist: meta.playlist,
        }
      : null;
  }
}

export function clearStartupTracksCache(s: SavedSession | null): void {
  if (s) s.tracks = undefined;
}

/** 若与启动刚恢复出的快照完全一致，则跳过首次冗余序列化写回；任意变化即清除基线。 */
export function isInitialSessionUnchanged(
  songs: Track[],
  currentId: number | undefined,
  song: Track | null,
  listed: boolean,
  resumeAfter: number | undefined,
  playlist: PlaylistMeta | null,
): boolean {
  if (!syncedBaseline) return false;
  const transientKey = song && !listed ? `${song.source}:${song.sourceId}` : undefined;
  const same =
    songs === syncedBaseline.songsRef &&
    currentId === syncedBaseline.currentId &&
    transientKey === syncedBaseline.transientKey &&
    resumeAfter === syncedBaseline.resumeAfter &&
    playlist === syncedBaseline.playlist;
  if (!same) syncedBaseline = null;
  return same;
}
