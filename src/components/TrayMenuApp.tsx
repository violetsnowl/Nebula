import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconNext, IconPause, IconPlay, IconPrev } from './player/icons';
import { extractEnvironment } from '../lib/environment';
import './tray-menu.css';

interface TrayState {
  hasSong: boolean;
  playing: boolean;
  title: string;
  artist: string;
  cover: string;
}

const EMPTY_TRAY: TrayState = { hasSong: false, playing: false, title: '', artist: '', cover: '' };

/**
 * 托盘菜单独立小窗口页面（?tray=1，规范 §B）：
 * - 带音乐时展示 44×44 小封面、歌名/歌手、上一首/播放·暂停/下一首、分隔线、显示 Lyrae、退出；
 * - 无歌时只留两行动作，由 ResizeObserver 实时通知主进程收紧窗口高度；
 * - 采样当前封面主色作为左上角 15% 柔和漫射光；无封面则保持中性深色。
 */
export function TrayMenuApp() {
  const api = typeof window !== 'undefined' ? window.nebulaAPI : undefined;
  const [state, setState] = useState<TrayState>(EMPTY_TRAY);
  const [vis, setVis] = useState<{ visible: boolean; edge: 'top' | 'bottom' | 'left' | 'right' }>({
    visible: false,
    edge: 'bottom',
  });
  const [glowRgb, setGlowRgb] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-tray-menu', true);
    let alive = true;
    api?.trayGetState?.().then((s) => {
      if (alive && s) setState(s);
    }).catch(() => {});
    const offState = api?.onTrayState?.((s) => {
      if (alive && s) setState(s);
    });
    const offVis = api?.onTrayVisibility?.((v) => {
      if (!alive || !v) return;
      if (v.visible) {
        // 先保持未进场帧，下一帧加 is-shown 走 160ms 方向浮入
        setVis({ visible: false, edge: v.edge });
        requestAnimationFrame(() => {
          if (alive) setVis({ visible: true, edge: v.edge });
        });
      } else {
        setVis({ visible: false, edge: v.edge });
      }
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        api?.trayAction?.('close-menu');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      alive = false;
      offState?.();
      offVis?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [api]);

  useEffect(() => {
    if (!state.hasSong || !state.cover) {
      setGlowRgb(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    if (!state.cover.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const pal = extractEnvironment(img);
      const c = pal?.acc || pal?.e1;
      setGlowRgb(c ? `${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}` : null);
    };
    img.onerror = () => {
      if (!cancelled) setGlowRgb(null);
    };
    img.src = state.cover;
    return () => {
      cancelled = true;
    };
  }, [state.hasSong, state.cover]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const reportHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) api?.trayResize?.(h);
    };
    reportHeight();
    const ro = new ResizeObserver(reportHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [api, state.hasSong]);

  const act = (a: 'prev' | 'toggle' | 'next' | 'show-main' | 'quit') => api?.trayAction?.(a);
  const glow = glowRgb ? `radial-gradient(190px 140px at 34px 34px, rgba(${glowRgb}, 0.16), transparent 72%)` : undefined;

  return (
    <div className="tray-wrap">
      <div
        ref={cardRef}
        className={`tray-card${vis.visible ? ' is-shown' : ''}`}
        data-edge={vis.edge}
        data-has-song={state.hasSong ? '1' : '0'}
        style={glow ? ({ '--tray-glow': glow } as React.CSSProperties) : undefined}
      >
        {state.hasSong && (
          <>
            <button type="button" className="tray-music" onClick={() => act('show-main')}>
              <span className="tray-cover">
                {state.cover ? <img src={state.cover} alt="" /> : null}
              </span>
              <span className="tray-meta">
                <div className="tray-title">{state.title}</div>
                <div className="tray-artist">{state.artist}</div>
              </span>
            </button>
            <div className="tray-controls">
              <button type="button" className="tray-ctrl" aria-label="上一首" onClick={() => act('prev')}>
                <IconPrev />
              </button>
              <button
                type="button"
                className="tray-ctrl"
                aria-label={state.playing ? '暂停' : '播放'}
                onClick={() => act('toggle')}
              >
                {state.playing ? <IconPause /> : <IconPlay />}
              </button>
              <button type="button" className="tray-ctrl" aria-label="下一首" onClick={() => act('next')}>
                <IconNext />
              </button>
            </div>
            <div className="tray-sep" />
          </>
        )}
        <div className="tray-actions">
          <button type="button" className="tray-row" onClick={() => act('show-main')}>
            显示 Lyrae
          </button>
          <button type="button" className="tray-row" onClick={() => act('quit')}>
            退出
          </button>
        </div>
      </div>
    </div>
  );
}
