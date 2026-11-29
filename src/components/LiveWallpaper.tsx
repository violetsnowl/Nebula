import { useEffect, useRef, useState } from 'react';

interface LegacyDesktopConstraints {
  mandatory: {
    chromeMediaSource: 'desktop';
    chromeMediaSourceId: string;
    maxWidth: number;
    maxHeight: number;
    maxFrameRate: number;
  };
}

/**
 * 场景壁纸实时背景：主进程已让本机 Wallpaper Engine 在屏幕外的无边框窗口里跑这张场景
 * （main/services/wallpaperEngineLive.ts），这里用桌面采集把那个窗口的画面接进 <video class="bg-media">，
 * 取色、玻璃折射与普通视频背景一样。采集断了（WE 被关、崩溃）就退回预览图。卸载时让主进程关掉 WE 窗口。
 */
export function LiveWallpaper({
  id,
  sourceId,
  width,
  height,
  preview,
}: {
  id: string;
  sourceId: string;
  width: number;
  height: number;
  preview: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    setFailed(false);
    const video: LegacyDesktopConstraints = {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: sourceId,
        maxWidth: Math.max(64, width),
        maxHeight: Math.max(64, height),
        maxFrameRate: 60,
      },
    };
    // Electron 的窗口采集仍走旧式 mandatory 约束，标准类型里没有
    navigator.mediaDevices
      .getUserMedia({ audio: false, video } as unknown as MediaStreamConstraints)
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        s.getVideoTracks()[0]?.addEventListener('ended', () => setFailed(true));
        const el = videoRef.current;
        if (el) {
          el.srcObject = s;
          void el.play().catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [sourceId, width, height]);

  // 背景换走（组件卸载）时关掉 WE 窗口；主进程只在 id 对得上时关，切到另一张场景不会误关新窗口
  useEffect(
    () => () => {
      void window.nebulaAPI?.wallpaperLiveStop(id);
    },
    [id],
  );

  if (failed) {
    return preview ? <img className="bg-media" src={preview} crossOrigin="anonymous" alt="" draggable={false} /> : null;
  }
  return <video ref={videoRef} className="bg-media" muted playsInline />;
}
