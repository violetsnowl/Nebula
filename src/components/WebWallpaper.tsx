import { useEffect, useRef } from 'react';
import { usePlayback } from '../hooks/playback/PlaybackContext';
import { audioPlayer } from '../lib/audio/AudioPlayer';
import { startLoopbackSpectrum, type SpectrumSource } from '../lib/wallpaperAudio';

/**
 * 网页壁纸（Wallpaper Engine type = web）当背景：沙箱 iframe 跑壁纸自己的页面（wpweb://<id>，与软件不同源，
 * 不许弹窗、跳出、表单、下载，内容安全策略只许加载壁纸自己的文件）。软件经 postMessage 给它：
 * - 音频频谱：壁纸注册了音频监听才开（lib/wallpaperAudio.ts），约 30 帧 / 秒；
 * - 正在播放：歌名 / 歌手 / 专辑、封面缩略图与主色、播放 / 暂停、进度（每秒一次）。
 * 替身脚本见 main/services/wallpaperWebShim.ts。
 */
export function WebWallpaper({ url }: { url: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const { song, playing } = usePlayback();
  const wantsMedia = useRef(false);
  const latest = useRef({ song, playing });
  latest.current = { song, playing };
  const thumbRef = useRef<{ cover: string; value: Record<string, string> } | null>(null);

  const post = (type: string, value?: unknown, extra?: Record<string, unknown>) => {
    frameRef.current?.contentWindow?.postMessage({ __nebulaWe: 1, type, value, ...extra }, '*');
  };

  const sendMedia = () => {
    if (!wantsMedia.current) return;
    const { song: s, playing: p } = latest.current;
    post('media-status', { enabled: true });
    post('media-props', {
      title: s?.title ?? '',
      artist: s?.artist ?? '',
      albumTitle: s?.album ?? '',
      subTitle: '',
      albumArtist: '',
      genres: '',
      contentType: 'music',
    });
    post('media-playback', { state: !s ? 0 : p ? 1 : 2 });
    const st = audioPlayer.getState();
    post('media-timeline', { position: st.currentTime || 0, duration: st.duration || 0 });
    const cover = s?.cover ?? '';
    if (thumbRef.current?.cover === cover) {
      post('media-thumbnail', thumbRef.current.value);
      return;
    }
    void coverThumbnail(cover).then((value) => {
      if ((latest.current.song?.cover ?? '') !== cover) return;
      thumbRef.current = { cover, value };
      post('media-thumbnail', value);
    });
  };

  // 壁纸发来的请求：要声音 / 要正在播放
  useEffect(() => {
    let spectrum: SpectrumSource | null = null;
    let starting = false;
    let timer = 0;
    let disposed = false;
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const d = e.data as { __nebulaWe?: number; type?: string } | null;
      if (!d || d.__nebulaWe !== 1) return;
      if (d.type === 'wants-media' || (d.type === 'hello' && wantsMedia.current)) {
        wantsMedia.current = true;
        sendMedia();
      } else if (d.type === 'wants-audio' && !spectrum && !starting) {
        starting = true;
        void startLoopbackSpectrum().then((s) => {
          starting = false;
          if (disposed) {
            s?.stop();
            return;
          }
          spectrum = s;
          if (s) timer = window.setInterval(() => post('audio', undefined, { bins: s.read() }), 33);
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      disposed = true;
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
      spectrum?.stop();
    };
    // 换壁纸（url 变）时整个重来
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // 歌、播放状态变了推一次；进度每秒推一次
  useEffect(() => {
    sendMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song, playing]);
  useEffect(() => {
    const iv = window.setInterval(() => {
      if (!wantsMedia.current) return;
      const st = audioPlayer.getState();
      post('media-timeline', { position: st.currentTime || 0, duration: st.duration || 0 });
    }, 1000);
    return () => window.clearInterval(iv);
  }, []);

  // 窗口最小化 / 切到后台时告诉壁纸暂停（WE 的 setPaused）
  useEffect(() => {
    const onVis = () => post('paused', document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  return (
    <iframe
      ref={frameRef}
      key={url}
      className="bg-web"
      src={url}
      title="网页壁纸"
      sandbox="allow-scripts allow-same-origin"
      allow="autoplay"
      referrerPolicy="no-referrer"
      tabIndex={-1}
      aria-hidden="true"
    />
  );
}

/** 封面缩略图（data URL）与主色，WE 的 wallpaperRegisterMediaThumbnailListener 格式；取不到给空值。 */
async function coverThumbnail(cover: string): Promise<Record<string, string>> {
  const empty = { thumbnail: '', primaryColor: '', secondaryColor: '', tertiaryColor: '', textColor: '', highContrastColor: '' };
  if (!cover) return empty;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = cover;
    await img.decode();
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return empty;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 16) {
      r += data[i]!;
      g += data[i + 1]!;
      b += data[i + 2]!;
      n++;
    }
    r = Math.round(r / n);
    g = Math.round(g / n);
    b = Math.round(b / n);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const primary = `rgb(${r}, ${g}, ${b})`;
    const text = lum > 0.55 ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)';
    return {
      thumbnail: canvas.toDataURL('image/jpeg', 0.85),
      primaryColor: primary,
      secondaryColor: primary,
      tertiaryColor: primary,
      textColor: text,
      highContrastColor: text,
    };
  } catch {
    return empty;
  }
}
