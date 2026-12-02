import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useVisualAtmosphere } from '../../hooks/background/VisualAtmosphereContext';
import { flowLabels, flowSourcePlatform, type RecommendationFlowView } from '../../hooks/recommendation/useRecommendationFlow';
import type { TonightDraftItem } from '../../hooks/recommendation/useTonightPlaylists';
import type { AccountState } from '../../lib/accounts';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';
import type { FlowSource } from '../../main/services/recommendationFlow';
import { platformMeta } from '../platforms';
import { TonightConstellation } from './TonightConstellation';
import { FlowAtmosphere } from './FlowAtmosphere';
import { FlowRiver } from './FlowRiver';
import './recommendation.css';

type Props = {
  view: RecommendationFlowView;
  accounts: Record<string, AccountState>;
  playing: boolean;
  hidden: boolean;
  blocked: boolean;
  failed: boolean;
  sharedAtmosphere?: boolean;
  tonightDraft: TonightDraftItem[];
  setTonightDraft: Dispatch<SetStateAction<TonightDraftItem[]>>;
  tonightSavedFingerprint: string;
  move: (step: -1 | 1) => void;
  open: (source: FlowSource, restart?: boolean) => void;
  close: () => void;
  saveTonight: (draft: DesktopTrack[]) => boolean;
};

const sources = Object.keys(flowLabels) as FlowSource[];

function statusLine(view: RecommendationFlowView, failed: boolean): string {
  const { state, alert } = view;
  if (alert === 'opening' || state?.status === 'loading') return '正在接上星流…';
  if (alert === 'login') return '请先在右侧账号面板登录此来源。';
  if (alert === 'unavailable') return '连接未完成，星流暂歇。';
  if (state?.queue.length === 0) {
    if (state.endReason === 'empty') return '这一路的推荐已听完。';
    if (state.endReason === 'duplicate') return '没有未出现过的歌，星流已停。';
    if (state.endReason === 'upstream') return '来源未能继续提供推荐，星流已停。';
    if (state.retryAt) return '来源暂缓供给，稍后可手动接续。';
    if (state.status === 'unavailable') return '暂时取不到推荐，星流已停。';
    if (state.status === 'empty') return '暂时没有新推荐。';
  }
  return failed ? '这首歌暂不可播放，可手动切换。' : '';
}

export function RecommendationStage({
  view,
  accounts,
  playing,
  hidden,
  blocked,
  failed,
  sharedAtmosphere,
  tonightDraft,
  setTonightDraft,
  tonightSavedFingerprint,
  move,
  open,
  close,
  saveTonight,
}: Props) {
  const stage = useRef<HTMLElement>(null);
  const sourceMenuRef = useRef<HTMLDivElement>(null);
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const { isCoverBackground } = useVisualAtmosphere();
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const current = view.entries[view.cursor]?.track;
  const status = statusLine(view, failed);
  const hasNext = view.entries.length > view.cursor + 1 || !!view.state?.queue.length;
  const restart = !hasNext && view.alert !== 'opening' && view.state?.status !== 'loading' && (view.source === 'bodian-recommend' || !view.state);

  useEffect(() => {
    const change = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);

  // 隐藏或被浮层阻断时自动收起星流来源弹层
  useEffect(() => {
    if (hidden || blocked) setSourceMenuOpen(false);
  }, [hidden, blocked]);

  // 点击弹层外部 / 按 Escape 收起星流来源弹层（优先拦截 Escape，避免误退星流）
  useEffect(() => {
    if (!sourceMenuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(event.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSourceMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [sourceMenuOpen]);

  useEffect(() => {
    const node = stage.current;
    if (!node || hidden || blocked) return;
    let wheelAt = 0;
    let wheelDelta = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.altKey || (event.target as HTMLElement | null)?.closest('button, select, .flow-source-pop')) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
      const now = performance.now();
      if (now - wheelAt > 130 || Math.sign(delta) !== Math.sign(wheelDelta)) wheelDelta = 0;
      wheelAt = now;
      wheelDelta += delta;
      if (Math.abs(wheelDelta) >= 44) {
        move(wheelDelta > 0 ? 1 : -1);
        wheelDelta = 0;
      }
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || (event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('.side-dock [aria-expanded="true"], [role="dialog"], .flow-source-pop')) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        move(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Escape' && node.contains(event.target as Node)) close();
    };
    node.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', keyboard, true);
    return () => { node.removeEventListener('wheel', wheel); window.removeEventListener('keydown', keyboard, true); };
  }, [hidden, blocked, move, close]);

  // 来源列表排序：已登录来源优先，保持原有固定次序
  const orderedSources = [...sources].sort((a, b) => {
    const aLogged = !!accounts[flowSourcePlatform[a]]?.loggedIn;
    const bLogged = !!accounts[flowSourcePlatform[b]]?.loggedIn;
    if (aLogged !== bLogged) return aLogged ? -1 : 1;
    return sources.indexOf(a) - sources.indexOf(b);
  });

  const activePlatformMeta = platformMeta(flowSourcePlatform[view.source]);

  return (
    <section className="flow-stage" ref={stage} hidden={hidden} aria-label="星流" tabIndex={-1}
      data-rest={!playing || !visible ? '' : undefined} data-direction={view.direction}>
      {!hidden && visible && !sharedAtmosphere && <FlowAtmosphere cover={current?.cover ?? ''} revealWallpaper={!isCoverBackground} paused={!playing} />}
      {!hidden && visible && current && <FlowRiver key={view.state?.id ?? view.source} view={view} active={playing} />}
      {current && <div className="flow-cover-hit" aria-hidden="true" />}
      <TonightConstellation
        current={current}
        active={!hidden && !blocked}
        tracks={tonightDraft}
        setTracks={setTonightDraft}
        savedFingerprint={tonightSavedFingerprint}
        save={saveTonight}
      />
      <button className="flow-exit" type="button" onClick={close}>‹ 回主舞台</button>
      <div className="flow-current" aria-live="polite">
        <h2>{current?.title ?? '星流'}</h2>
        {current?.artist && <p>{current.artist}</p>}
      </div>
      <footer className="flow-footer">
        <p className="flow-status" role="status">{status}</p>
        <div className="flow-controls">
          <button type="button" aria-label="星流上一首" onClick={() => move(-1)} disabled={view.cursor <= 0}>↑</button>
          <div className="flow-source-wrap" ref={sourceMenuRef}>
            <button
              type="button"
              className={`flow-source-btn${sourceMenuOpen ? ' is-open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={sourceMenuOpen}
              aria-label="星流来源"
              onClick={() => setSourceMenuOpen(openNow => !openNow)}
            >
              <span className="flow-source-prefix">星流</span>
              <span className="flow-source-sep" aria-hidden="true">·</span>
              {activePlatformMeta.logo ? <img src={activePlatformMeta.logo} alt="" className="flow-source-logo" /> : null}
              <span className="flow-source-label">{flowLabels[view.source]}</span>
              <svg className="flow-source-caret" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
                <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {sourceMenuOpen && (
              <div className="flow-source-pop glass-g3" role="listbox" aria-label="切换星流来源">
                {orderedSources.map(source => {
                  const platform = flowSourcePlatform[source];
                  const logged = !!accounts[platform]?.loggedIn;
                  const meta = platformMeta(platform);
                  const active = source === view.source;
                  return (
                    <button
                      key={source}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`flow-source-item${active ? ' is-current' : ''}${!logged ? ' is-unlogged' : ''}`}
                      onClick={() => {
                        setSourceMenuOpen(false);
                        if (source !== view.source) open(source);
                      }}
                    >
                      <span className="flow-source-item-main">
                        {meta.logo ? <img src={meta.logo} alt="" className="flow-source-logo" /> : null}
                        <span>{flowLabels[source]}</span>
                      </span>
                      <span className="flow-source-item-meta">
                        {active ? '当前' : !logged ? '未登录' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button type="button" aria-label="星流下一首" onClick={() => move(1)} disabled={!view.state || restart}>↓</button>
        </div>
        {status && !hasNext && (restart ? <button className="flow-retry" type="button" onClick={() => open(view.source, true)}>重新打开星流</button>
          : view.state?.status !== 'loading' && <button className="flow-retry" type="button" onClick={() => move(1)}>接续星流</button>)}
      </footer>
    </section>
  );
}
