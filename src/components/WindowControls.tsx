import { memo, useEffect, useRef, useState } from 'react';
import './window-controls.css';

interface WindowControlsProps {
  searchOpen: boolean;
  onOpenSearch: (focusInput?: boolean) => void;
  onCloseSearch: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * 自绘窗口栏（U1）：
 * - 36px 顶带拖拽区（非最大化时避开顶部 4px 系统改大小边界）+ 正中 64×2px 光痕搜索感应区；
 * - Windows / Linux 右上角三键（46×36），Mac 改用原生交通灯并用 setWindowButtonVisibility 配合聆听淡出；
 * - 接 Ctrl+K / Ctrl+F / '/'（输入框外）/ Esc 搜索快捷键。
 */
export const WindowControls = memo(function WindowControls({
  searchOpen,
  onOpenSearch,
  onCloseSearch,
}: WindowControlsProps) {
  const api = typeof window !== 'undefined' ? window.nebulaAPI : undefined;
  const isMac = api?.platform === 'darwin';
  const [winState, setWinState] = useState({ maximized: false, focused: true });
  const hoverTimerRef = useRef<number>(0);

  useEffect(() => {
    let alive = true;
    api?.windowState?.().then((s) => {
      if (alive && s) setWinState(s);
    }).catch(() => {});
    const off = api?.onWindowState?.((s) => {
      if (alive && s) setWinState(s);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [api]);

  useEffect(() => {
    if (!isMac) return;
    const appEl = document.querySelector('.app');
    const syncMacButtons = () => {
      const hidden = !!appEl?.hasAttribute('data-listen') && !appEl.hasAttribute('data-listen-pin');
      api?.setWindowButtonVisibility?.(!hidden);
    };
    syncMacButtons();
    if (!appEl) return;
    const mo = new MutationObserver(syncMacButtons);
    mo.observe(appEl, { attributes: true, attributeFilter: ['data-listen', 'data-listen-pin'] });
    return () => mo.disconnect();
  }, [api, isMac]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && (key === 'k' || key === 'f')) {
        e.preventDefault();
        onOpenSearch(true);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/' && !isEditableTarget(e.target)) {
        e.preventDefault();
        onOpenSearch(true);
        return;
      }
      if (e.key === 'Escape' && searchOpen && !document.querySelector('.ctx-menu, .info-modal')) {
        e.preventDefault();
        onCloseSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMac, searchOpen, onOpenSearch, onCloseSearch]);

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  const enterSensor = () => {
    const appEl = document.querySelector('.app');
    const inListen = !!appEl?.hasAttribute('data-listen') && !appEl.hasAttribute('data-listen-pin');
    if (searchOpen || inListen) return;
    window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = 0;
      onOpenSearch(false);
    }, 80);
  };
  const leaveSensor = () => {
    window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = 0;
  };

  return (
    <div
      className="wb-root"
      data-maximized={winState.maximized ? '1' : undefined}
      data-blurred={!winState.focused ? '1' : undefined}
    >
      <div className="wb-drag" />
      <div
        className={`wb-sensor${searchOpen ? ' is-hidden is-suppressed' : ''}`}
        onPointerEnter={enterSensor}
        onPointerLeave={leaveSensor}
      >
        <div className="wb-seam" />
      </div>
      {!isMac && (
        <div className="wb-btns">
          <button
            type="button"
            className="wb-btn wb-min"
            aria-label="最小化"
            onClick={() => api?.windowMinimize?.()}
          >
            <span className="wb-icon">
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
                <line x1="1.5" y1="5" x2="8.5" y2="5" />
              </svg>
            </span>
          </button>
          <button
            type="button"
            className="wb-btn wb-max"
            aria-label={winState.maximized ? '还原' : '最大化'}
            onClick={() => api?.windowToggleMaximize?.()}
          >
            <span className="wb-icon">
              {winState.maximized ? (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3.2 3.2V1.8c0-.4.3-.7.7-.7h4.3c.4 0 .7.3.7.7v4.3c0 .4-.3.7-.7.7H6.8" />
                  <rect x="1.2" y="3.2" width="5.6" height="5.6" rx="0.8" />
                </svg>
              ) : (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="1.5" y="1.5" width="7" height="7" rx="1" />
                </svg>
              )}
            </span>
          </button>
          <button
            type="button"
            className="wb-btn wb-close"
            aria-label="关闭"
            onClick={() => api?.windowClose?.()}
          >
            <span className="wb-icon">
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
                <line x1="1.8" y1="1.8" x2="8.2" y2="8.2" />
                <line x1="8.2" y1="1.8" x2="1.8" y2="8.2" />
              </svg>
            </span>
          </button>
        </div>
      )}
    </div>
  );
});
