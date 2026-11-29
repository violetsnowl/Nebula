import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useOverlayScrollbar } from '../lib/overlayScrollbar';
import { IconClose } from './icons';
import './modals.css';
import type { DesktopWallpaperItem, DesktopWallpaperSetResult } from '../lib/playlist/ipcClient';
import { hasDesktopAPI } from '../lib/playlist/ipcClient';
import { ClipDecodeError, MAX_PARALLEL, clipRecordingSupported, recordPreviewClip, type ClipJob } from '../lib/wallpaperClip';
import { SceneStillError, composeSceneStill } from '../lib/sceneStill';

interface WallpaperPickerProps {
  onClose: () => void;
  onApply: (item: DesktopWallpaperItem, result: DesktopWallpaperSetResult) => void;
}

/** HEVC 只有显卡能硬解时 Chromium 才放得了。 */
const HEVC_OK = (() => {
  try {
    const type = 'video/mp4; codecs="hvc1.1.6.L153.B0"';
    return (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type)) ||
      document.createElement('video').canPlayType(type) !== '';
  } catch {
    return false;
  }
})();

const CODEC_UNSUPPORTED = new Set(['mpeg4', 'other']);

function kindLabel(item: DesktopWallpaperItem, playable: boolean): string {
  const base = baseKindLabel(item, playable);
  // 预设接到了原壁纸：标「预设」，类型跟原壁纸走
  return item.presetOf ? `预设 · ${base}` : base;
}

function baseKindLabel(item: DesktopWallpaperItem, playable: boolean): string {
  if (item.mediaType === 'video') return playable ? '视频壁纸' : '视频壁纸 · 编码不支持';
  if (item.mediaType === 'image') return '静态壁纸';
  switch (item.projectType) {
    case 'scene':
      if (!playable) return '场景壁纸 · 做不了静帧';
      return item.live ? '场景壁纸 · Wallpaper Engine 实时' : '场景壁纸 · 静帧';
    case 'web':
      return playable ? '网页壁纸' : '网页壁纸 · 缺少入口文件';
    case 'application':
      return '程序壁纸 · 不支持';
    case 'preset':
      return '预设 · 原壁纸不在本机';
    default:
      return '缺少媒体文件';
  }
}

/** 选中但放不了时给的说明（主进程已拦下的编码由它的 reason 说明）。 */
function unplayableReason(item: DesktopWallpaperItem, broken: boolean): string {
  if (broken) return item.projectType === 'scene' ? '这个场景做不了静帧' : '这个视频解码失败，软件里放不了';
  if (item.videoCodec === 'hevc' && !HEVC_OK) return '这个视频是 HEVC 编码，这台电脑的显卡解不了';
  return '';
}

const SHELL_STYLE = { '--mdl-w': '1100px' } as CSSProperties;

/** 合成并保存场景静帧；成功返回 ''，失败返回给用户看的原因。 */
async function makeSceneStill(id: string): Promise<string> {
  const api = window.nebulaAPI!;
  const recipe = await api.wallpaperSceneRecipe(id);
  if (!recipe.ok || !recipe.data) return '这个场景解析不了，做不了静帧';
  try {
    const blob = await composeSceneStill(recipe.data);
    const saved = await api.wallpaperSaveStill(id, new Uint8Array(await blob.arrayBuffer()));
    return saved.ok && saved.data.saved ? '' : '静帧保存失败';
  } catch (e) {
    return e instanceof SceneStillError ? e.message : '静帧生成失败';
  }
}

/** 把录制中的画布挂进卡片（画布由 wallpaperClip 持有，录完换成小片视频）。 */
function CanvasSlot({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.appendChild(canvas);
    return () => {
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
  }, [canvas]);
  return <span className="wp-canvas" ref={ref} />;
}

/**
 * 本机 Wallpaper Engine 壁纸库（Steam 创意工坊 + 本地项目）。
 * 外壳与信息弹窗同一套（NEBULA_UI_SYSTEM §9.4）：遮罩是同级的独立一层，Esc / 点遮罩 / 右上角关闭，
 * 进出 = 透明度 + 8px 位移；网格是唯一的滚动容器。
 * 视频卡片播低分辨率预览小片（见 lib/wallpaperClip.ts），只有视野内的卡片挂视频。
 */
export function WallpaperPicker({ onClose, onApply }: WallpaperPickerProps) {
  const [items, setItems] = useState<DesktopWallpaperItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef(0);
  useOverlayScrollbar(gridRef);

  /** 视野内（含上下 140px 预载）的卡片 id。 */
  const [visible, setVisible] = useState<ReadonlySet<string>>(() => new Set());
  const [clipUrls, setClipUrls] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState<Record<string, HTMLCanvasElement>>({});
  const [broken, setBroken] = useState<Record<string, true>>({});
  const jobs = useRef(new Map<string, ClipJob>());
  const tried = useRef(new Set<string>());

  const canPlay = useCallback(
    (item: DesktopWallpaperItem): boolean =>
      item.playable &&
      !broken[item.id] &&
      !CODEC_UNSUPPORTED.has(item.videoCodec) &&
      (item.videoCodec !== 'hevc' || HEVC_OK),
    [broken],
  );

  /** 收起：先播 0.28s 退出动画，再通知上层卸载。 */
  const requestClose = useCallback(() => {
    if (leaveTimer.current) return;
    setLeaving(true);
    leaveTimer.current = window.setTimeout(onClose, 280);
  }, [onClose]);
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // §9.4：Esc 关闭；关闭后焦点回到打开它的元素
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [requestClose]);

  useEffect(() => {
    if (!hasDesktopAPI()) {
      setError('壁纸库仅桌面版可用');
      setLoading(false);
      return;
    }
    let cancelled = false;
    window.nebulaAPI!
      .wallpaperList()
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setItems(res.data);
          setClipUrls(Object.fromEntries(res.data.filter((it) => it.clipUrl).map((it) => [it.id, it.clipUrl])));
        } else setError(res.error);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 关闭时丢弃没录完的小片
  useEffect(
    () => () => {
      for (const job of jobs.current.values()) job.cancel();
      jobs.current.clear();
    },
    [],
  );

  // 视野判断：只有视野内的卡片挂视频 / 排队录小片，滚出去即卸载视频，不占解码
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.id;
            if (!id) continue;
            if (entry.isIntersecting) next.add(id);
            else next.delete(id);
          }
          return next;
        });
      },
      { root: grid, rootMargin: '140px' },
    );
    for (const card of grid.querySelectorAll<HTMLElement>('.wp-card')) io.observe(card);
    return () => io.disconnect();
  }, [items]);

  // 录小片的排队：视野内、能放、还没有小片的视频壁纸，最多同时录 MAX_PARALLEL 张；
  // 滚出视野的正在录的取消（下次看到再录）
  useEffect(() => {
    if (!hasDesktopAPI() || !clipRecordingSupported()) return;
    for (const [id, job] of jobs.current) {
      if (!visible.has(id)) {
        job.cancel();
        jobs.current.delete(id);
        tried.current.delete(id);
        setRecording(({ [id]: _drop, ...rest }) => rest);
      }
    }
    for (const item of items) {
      if (jobs.current.size >= MAX_PARALLEL) break;
      const id = item.id;
      if (!visible.has(id) || item.mediaType !== 'video' || !item.mediaUrl || !canPlay(item)) continue;
      if (clipUrls[id] || jobs.current.has(id) || tried.current.has(id)) continue;
      tried.current.add(id);
      const job = recordPreviewClip(item.mediaUrl);
      jobs.current.set(id, job);
      setRecording((prev) => ({ ...prev, [id]: job.canvas }));
      job.done
        .then(async (blob) => {
          if (!blob || jobs.current.get(id) !== job) return;
          const res = await window.nebulaAPI!.wallpaperSaveClip(id, new Uint8Array(await blob.arrayBuffer()));
          // 存不下来（超限等）就这次先用内存里的小片
          const url = res.ok && res.data.saved ? res.data.clipUrl : URL.createObjectURL(blob);
          setClipUrls((prev) => ({ ...prev, [id]: url }));
        })
        .catch((e) => {
          if (e instanceof ClipDecodeError) setBroken((prev) => ({ ...prev, [id]: true }));
        })
        .finally(() => {
          if (jobs.current.get(id) !== job) return;
          jobs.current.delete(id);
          setRecording(({ [id]: _drop, ...rest }) => rest);
        });
    }
  }, [items, visible, clipUrls, canPlay]);

  const busy = useRef(false);
  const apply = async (item: DesktopWallpaperItem): Promise<void> => {
    if (busy.current) return;
    setHint('');
    if (!hasDesktopAPI()) return;
    const local = item.playable ? unplayableReason(item, !!broken[item.id]) : '';
    if (local) {
      setHint(local);
      return;
    }
    busy.current = true;
    try {
      if (item.live) setHint('正在用 Wallpaper Engine 载入场景…');
      let res = await window.nebulaAPI!.wallpaperSet(item.id);
      if (res.ok && 'needsStill' in res.data) {
        // 场景壁纸第一次用：叠图层合成高清静帧、存进缓存，再设一次
        setHint('正在生成高清静帧…');
        const reason = await makeSceneStill(item.id);
        if (reason) {
          setHint(reason);
          // 这次打开期间卡片改标做不了，免得反复点
          setBroken((prev) => ({ ...prev, [item.id]: true }));
          return;
        }
        res = await window.nebulaAPI!.wallpaperSet(item.id);
      }
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if ('unsupported' in res.data) {
        setHint(res.data.reason);
        return;
      }
      if ('needsStill' in res.data) {
        setHint('静帧没有存下来，请再试一次');
        return;
      }
      onApply(item, res.data);
      requestClose();
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className={`info-overlay${leaving ? ' is-out' : ''}`}>
      {/* 遮罩独立一层：点它关闭；面板不以它为祖先，G3 玻璃才能采到背后画面 */}
      <div className="info-veil" onPointerDown={requestClose} />
      <div className="info-modal glass-g3 wps-panel" style={SHELL_STYLE} role="dialog" aria-label="Wallpaper Engine 壁纸库">
        <button type="button" className="mdl-x" aria-label="关闭" onClick={requestClose}>
          <IconClose size={18} />
        </button>
        <div className="sht-head">
          <div className="sht-text">
            <h2 className="sht-title">Wallpaper Engine 壁纸库</h2>
          </div>
        </div>
        {hint && <div className="wps-hint is-note">{hint}</div>}
        {loading && <div className="wps-hint">正在扫描本机壁纸…</div>}
        {error && <div className="wps-hint is-error">{error}</div>}
        {!loading && !error && items.length === 0 && (
          <div className="wps-hint">未发现壁纸（检查 Steam 创意工坊 431960 或本地项目目录）</div>
        )}
        <div className="wp-grid" ref={gridRef}>
          {items.map((item) => {
            const playable = canPlay(item);
            const inView = visible.has(item.id);
            const clip = clipUrls[item.id];
            const canvas = recording[item.id];
            return (
              <button
                key={item.id}
                data-id={item.id}
                className="wp-card"
                onClick={() => void apply(item)}
                data-tip={playable ? '点击设为背景' : kindLabel(item, playable)}
              >
                <div className="wp-preview">
                  {playable && item.mediaType === 'video' && inView && clip ? (
                    <video src={clip} autoPlay muted loop playsInline />
                  ) : playable && item.mediaType === 'video' && inView && canvas ? (
                    <CanvasSlot canvas={canvas} />
                  ) : item.previewUrl ? (
                    <img src={item.previewUrl} alt="" loading="lazy" />
                  ) : (
                    <span className="wp-ph" />
                  )}
                  {!playable && <span className="wp-badge">{item.mediaType === 'video' ? '编码不支持' : '不可播放'}</span>}
                </div>
                <div className="wp-meta">
                  <span className="wp-name">{item.title}</span>
                  <span className="wp-kind">{kindLabel(item, playable)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
