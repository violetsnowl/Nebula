import { audioPlayer } from './AudioPlayer';

/**
 * 系统媒体控制（E1）：把播放器接到 `navigator.mediaSession`。
 * Windows 音量浮窗 / 锁屏、键盘媒体键、Mac 控制中心、Linux MPRIS 都认它。
 *
 * 只做「同步」和「转发」，不另写一套播放逻辑：
 * - 状态从 audioPlayer 读（歌名、歌手、专辑、封面、播放意图、位置）；
 * - 系统发来的控制（播放 / 暂停 / 上一首 / 下一首 / 拖进度）全部调用界面按钮用的同一批方法；
 * - 同一个模块顺手把「有没有歌、是否在播」报给主进程（任务栏缩略图按钮用），不再另造一套状态。
 */

type Player = Pick<typeof audioPlayer, 'subscribe' | 'getState' | 'toggle' | 'prev' | 'next' | 'seek' | 'position'>;

export type MediaCommand = 'play' | 'pause' | 'toggle' | 'prev' | 'next';

export interface MediaSessionBridge {
  /** 把播放状态与当前歌曲信息报给主进程（任务栏缩略图按钮与托盘菜单共用）。 */
  report?: (state: { hasSong: boolean; playing: boolean; title?: string; artist?: string; cover?: string }) => void;
  /** 主进程转来的控制命令（任务栏缩略图按钮 / 托盘菜单）；返回取消订阅。 */
  onCommand?: (callback: (command: MediaCommand) => void) => () => void;
}

/** 默认的快进 / 快退步长（秒），系统没给 seekOffset 时用。 */
const SEEK_STEP = 10;
/** 位置偏离「按播放速度推算」超过这么多秒，就认为被拖动了，要重新报给系统。 */
const DRIFT = 1.5;

/** 封面给系统两个尺寸（同一个地址，由系统自己缩放）。没有封面就不给 artwork。 */
export function artworkFor(cover: string | undefined): MediaImage[] {
  if (!cover) return [];
  return [
    { src: cover, sizes: '512x512' },
    { src: cover, sizes: '256x256' },
  ];
}

/** 桌面端经 preload 暴露的两个口子；浏览器里没有，返回 undefined。 */
function desktopBridge(): MediaSessionBridge | undefined {
  const api = typeof window !== 'undefined' ? window.nebulaAPI : undefined;
  const report = api?.reportPlayback;
  const onCommand = api?.onMediaCommand;
  if (!report || !onCommand) return undefined;
  return { report: (state) => report(state), onCommand: (callback) => onCommand(callback) };
}

export function installMediaSession(
  player: Player = audioPlayer,
  session: MediaSession | undefined = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined,
  bridge: MediaSessionBridge | undefined = desktopBridge(),
): () => void {
  if (!session) return () => {};

  const seekBy = (delta: number) => player.seek(player.position() + delta);
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => { if (!player.getState().playIntent) player.toggle(); }],
    ['pause', () => { if (player.getState().playIntent) player.toggle(); }],
    ['previoustrack', () => player.prev()],
    ['nexttrack', () => player.next()],
    ['seekto', (d) => { if (typeof d.seekTime === 'number') player.seek(d.seekTime); }],
    ['seekbackward', (d) => seekBy(-(d.seekOffset || SEEK_STEP))],
    ['seekforward', (d) => seekBy(d.seekOffset || SEEK_STEP)],
  ];
  for (const [action, handler] of handlers) {
    try {
      session.setActionHandler(action, handler);
    } catch {
      /* 这个平台不认这个动作：跳过 */
    }
  }

  let metaKey = '';
  let lastPlaying: boolean | null = null;
  let lastReport = '';
  // 上一次报给系统的进度：用来推算「正常播放时现在应该在哪」，偏离太多才重报
  let pos: { duration: number; at: number; time: number; playing: boolean } | null = null;
  let hadSong = false;

  const sync = () => {
    const st = player.getState();
    const song = st.song;

    // 1) 元数据：只在歌名 / 歌手 / 专辑 / 封面变了时重设
    const cover = song?.cover ?? '';
    const key = song ? [song.title, song.artist, song.album ?? '', cover.length, cover.slice(0, 96)].join('\u0001') : '';
    if (key !== metaKey) {
      metaKey = key;
      try {
        session.metadata = song
          ? new MediaMetadata({ title: song.title, artist: song.artist, album: song.album ?? '', artwork: artworkFor(cover) })
          : null;
      } catch {
        /* 封面格式不合法等：不让它影响播放 */
      }
      pos = null; // 换歌：进度一定要重报
    }

    // 2) 播放状态：看「播放意图」，换歌取链的空档不闪成暂停
    const playing = !!song && st.playIntent;
    if (playing !== lastPlaying || !!song !== hadSong) {
      lastPlaying = playing;
      session.playbackState = song ? (playing ? 'playing' : 'paused') : 'none';
    }
    hadSong = !!song;

    // 3) 进度：时长已知才报；换歌、播放 / 暂停切换、时长变化、被拖动时更新
    const duration = st.duration;
    if (song && Number.isFinite(duration) && duration > 0) {
      const now = Date.now();
      const time = Math.min(duration, Math.max(0, player.position()));
      const expected = pos && pos.playing ? pos.time + (now - pos.at) / 1000 : pos?.time ?? 0;
      if (!pos || pos.duration !== duration || pos.playing !== playing || Math.abs(time - expected) > DRIFT) {
        pos = { duration, at: now, time, playing };
        try {
          session.setPositionState({ duration, playbackRate: 1, position: time });
        } catch {
          /* 参数不合法（刚好在换源的瞬间）：下一次再报 */
        }
      }
    } else if (pos) {
      pos = null;
      try {
        session.setPositionState();
      } catch {
        /* ignore */
      }
    }

    // 4) 报给主进程（任务栏缩略图按钮与托盘菜单共用）：有没有歌、是否在播、歌名 / 歌手 / 封面
    const report = `${!!song}:${playing}:${key}`;
    if (report !== lastReport) {
      lastReport = report;
      bridge?.report?.({
        hasSong: !!song,
        playing,
        title: song?.title ?? '',
        artist: song?.artist ?? '',
        cover,
      });
    }
  };

  const offPlayer = player.subscribe(sync);
  const offCommand = bridge?.onCommand?.((command) => {
    const st = player.getState();
    if (command === 'prev') player.prev();
    else if (command === 'next') player.next();
    else if (command === 'play') { if (!st.playIntent) player.toggle(); }
    else if (command === 'pause') { if (st.playIntent) player.toggle(); }
    else player.toggle();
  });
  sync();

  return () => {
    offPlayer();
    offCommand?.();
    for (const [action] of handlers) {
      try {
        session.setActionHandler(action, null);
      } catch {
        /* ignore */
      }
    }
  };
}
