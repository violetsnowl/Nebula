/**
 * 壁纸库网格的低分辨率预览小片。
 *
 * 视频壁纸大多是 4K、30–115 Mbps 的原片，网格里每张卡片直接播原片，等于一屏同时解码六七路 4K。
 * 卡片在 4K 屏全屏时也只有约 500 物理像素宽，所以第一次看到某张壁纸时，用隐藏的 <video> 播一遍原片，
 * 逐帧画到 640 宽的画布上、用 MediaRecorder 录成 webm，交给主进程缓存；以后网格只播这个小片。
 * 录制期间卡片直接显示这块画布（也是动的），同时最多录 MAX_PARALLEL 张。
 */

/** 小片宽度：4K 屏 200% 缩放下卡片约 500 物理像素，640 留一点余量。 */
export const CLIP_WIDTH = 640;
/** 原片不超过这个长度就整段录（首尾相接循环不跳），更长的只录开头 LONG_CLIP_SEC 秒。 */
const FULL_LOOP_MAX_SEC = 20;
const LONG_CLIP_SEC = 12;
const BITRATE = 2_500_000;
export const MAX_PARALLEL = 2;

export interface ClipJob {
  /** 录制中可直接挂进卡片显示的画布。 */
  canvas: HTMLCanvasElement;
  /** 录好的 webm；被取消返回 null；原片解不了抛 ClipDecodeError。 */
  done: Promise<Blob | null>;
  cancel: () => void;
}

export class ClipDecodeError extends Error {}

function pickMime(): string {
  for (const mime of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function clipRecordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!pickMime() && 'captureStream' in HTMLCanvasElement.prototype;
}

export function recordPreviewClip(src: string): ClipJob {
  const canvas = document.createElement('canvas');
  canvas.width = CLIP_WIDTH;
  canvas.height = Math.round(CLIP_WIDTH * 9 / 16);
  const ctx = canvas.getContext('2d', { alpha: false });
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  let cancelled = false;
  let recorder: MediaRecorder | null = null;
  let frameHandle = 0;
  let timer = 0;
  let finish: (blob: Blob | null) => void = () => {};

  const cleanup = (): void => {
    window.clearTimeout(timer);
    if (frameHandle && 'cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(frameHandle);
    video.pause();
    video.removeAttribute('src');
    video.load();
  };

  const draw = (): void => {
    if (ctx && video.videoWidth) ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  };

  const done = new Promise<Blob | null>((resolve, reject) => {
    finish = resolve;
    const mime = pickMime();
    if (!ctx || !mime) {
      reject(new Error('录制不可用'));
      return;
    }
    video.addEventListener(
      'error',
      () => {
        cleanup();
        if (!cancelled) reject(new ClipDecodeError('原片解码失败'));
      },
      { once: true },
    );
    video.addEventListener(
      'loadeddata',
      () => {
        if (cancelled) return;
        // 按原片比例定画布高度（偶数，编码器要求）
        if (video.videoWidth && video.videoHeight) {
          const w = Math.min(CLIP_WIDTH, video.videoWidth);
          canvas.width = w - (w % 2);
          const h = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
          canvas.height = Math.max(2, h - (h % 2));
        }
        draw();
        const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : LONG_CLIP_SEC;
        const target = total <= FULL_LOOP_MAX_SEC ? total : LONG_CLIP_SEC;
        const chunks: Blob[] = [];
        recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: BITRATE });
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onstop = () => {
          cleanup();
          finish(cancelled || !chunks.length ? null : new Blob(chunks, { type: 'video/webm' }));
        };
        const stop = (): void => {
          if (recorder && recorder.state !== 'inactive') recorder.stop();
        };
        const onFrame = (): void => {
          draw();
          if (video.currentTime >= target - 0.02) {
            stop();
            return;
          }
          frameHandle = video.requestVideoFrameCallback(onFrame);
        };
        video.addEventListener('ended', stop, { once: true });
        recorder.start(1000);
        frameHandle = video.requestVideoFrameCallback(onFrame);
        // 保险：原片卡住时最多多等 15 秒
        timer = window.setTimeout(stop, (target + 15) * 1000);
        video.play().catch(() => {
          cleanup();
          if (!cancelled) reject(new ClipDecodeError('原片无法播放'));
        });
      },
      { once: true },
    );
    video.src = src;
  });

  return {
    canvas,
    done,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop(); // onstop 里清理并以 null 收尾
      } else {
        cleanup();
        finish(null);
      }
    },
  };
}
