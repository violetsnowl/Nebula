/**
 * 网页壁纸的音频频谱（Wallpaper Engine 的 wallpaperRegisterAudioListener 格式）。
 *
 * 播放器是普通 <audio>（播放链路已封板，不接 WebAudio），所以这里取 Windows 系统回放（环回）音频做分析：
 * 主进程给一个屏幕来源 id，getUserMedia 以 chromeMediaSource: 'desktop' 同时要音视频（Chromium 要求），
 * 视频轨立刻停掉，只留音频接分析器；不接扬声器，不会回声。只有壁纸注册了音频监听时才开，换走壁纸即关。
 *
 * 输出 128 个值：左声道 64 段 + 右声道 64 段，从低频到高频按对数分段，0–1 左右。
 */

const BANDS = 64;
const MIN_HZ = 30;
const MAX_HZ = 16000;

export interface SpectrumSource {
  /** 当前一帧的 128 个值。 */
  read: () => number[];
  stop: () => void;
}

interface LegacyDesktopConstraints {
  mandatory: { chromeMediaSource: 'desktop'; chromeMediaSourceId?: string };
}

export async function startLoopbackSpectrum(): Promise<SpectrumSource | null> {
  const api = window.nebulaAPI;
  if (!api?.wallpaperLoopbackSource || !navigator.mediaDevices?.getUserMedia) return null;
  let stream: MediaStream;
  try {
    const sourceId = await api.wallpaperLoopbackSource();
    if (!sourceId) return null;
    const audio: LegacyDesktopConstraints = { mandatory: { chromeMediaSource: 'desktop' } };
    const video: LegacyDesktopConstraints = { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } };
    // Electron 的桌面采集仍走旧式 mandatory 约束，标准类型里没有，这里绕过类型检查
    stream = await navigator.mediaDevices.getUserMedia({ audio, video } as unknown as MediaStreamConstraints);
  } catch {
    return null;
  }
  for (const track of stream.getVideoTracks()) track.stop();
  if (!stream.getAudioTracks().length) return null;

  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const splitter = ctx.createChannelSplitter(2);
  source.connect(splitter);
  const analysers = [0, 1].map((ch) => {
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    a.smoothingTimeConstant = 0.55;
    a.minDecibels = -90;
    a.maxDecibels = -20;
    splitter.connect(a, ch);
    return a;
  });
  const binCount = analysers[0]!.frequencyBinCount;
  const hzPerBin = ctx.sampleRate / 2 / binCount;
  // 对数分段的 FFT 下标边界
  const edges: number[] = [];
  for (let i = 0; i <= BANDS; i++) {
    const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, i / BANDS);
    edges.push(Math.min(binCount - 1, Math.max(0, Math.round(hz / hzPerBin))));
  }
  const buf = new Uint8Array(binCount);
  const out = new Array<number>(BANDS * 2).fill(0);

  return {
    read: () => {
      analysers.forEach((a, ch) => {
        a.getByteFrequencyData(buf);
        for (let b = 0; b < BANDS; b++) {
          const from = edges[b]!;
          const to = Math.max(from + 1, edges[b + 1]!);
          let peak = 0;
          for (let k = from; k < to && k < binCount; k++) if (buf[k]! > peak) peak = buf[k]!;
          out[ch * BANDS + b] = Math.pow(peak / 255, 1.4);
        }
      });
      return out.slice();
    },
    stop: () => {
      for (const track of stream.getTracks()) track.stop();
      source.disconnect();
      void ctx.close().catch(() => {});
    },
  };
}
