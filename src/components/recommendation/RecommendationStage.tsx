import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { flowLabels, type RecommendationFlowView } from '../../hooks/recommendation/useRecommendationFlow';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';
import type { FlowSource } from '../../main/services/recommendationFlow';
import { TonightConstellation } from './TonightConstellation';
import { FlowAtmosphere } from './FlowAtmosphere';
import './recommendation.css';

type Props = {
  view: RecommendationFlowView;
  playing: boolean;
  hidden: boolean;
  blocked: boolean;
  failed: boolean;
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

function FlowCover({ track, slot, images }: { track: DesktopTrack; slot: number; images: boolean }) {
  const [loadedCover, setLoadedCover] = useState('');
  const style = { '--flow-depth': Math.max(0, slot), '--flow-ribbon': Math.sin(slot * .44), '--flow-lift': Math.pow(Math.max(slot, 0), .66) } as CSSProperties;
  const image = track.cover && (slot === 0 || (images && slot >= -1 && slot <= 3));
  const ready = !!image && loadedCover === track.cover;
  return (
    <div className="flow-orbit" style={style} data-slot={slot <= 3 ? slot : 'far'} data-ready={ready ? '' : undefined}>
      <span className="flow-signal" />
      {image && <img src={track.cover} alt="" draggable={false} onLoad={() => setLoadedCover(track.cover)}
        onError={() => setLoadedCover('')} ref={node => { if (node?.complete && node.naturalWidth) setLoadedCover(track.cover); }} />}
    </div>
  );
}

export function RecommendationStage({ view, playing, hidden, blocked, failed, move, open, close, saveTonight }: Props) {
  const stage = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const current = view.entries[view.cursor]?.track;
  const status = statusLine(view, failed);
  const hasNext = view.entries.length > view.cursor + 1 || !!view.state?.queue.length;
  const items = [...view.entries.slice(Math.max(0, view.cursor - 2), view.cursor + 13).map(item => item.track), ...view.state?.queue ?? []].slice(0, 15);
  const firstSlot = -Math.min(2, Math.max(0, view.cursor));
  const restart = !hasNext && view.alert !== 'opening' && view.state?.status !== 'loading' && (view.source === 'bodian-recommend' || !view.state);

  useEffect(() => {
    const change = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);

  useEffect(() => {
    const node = stage.current;
    if (!node || hidden || blocked) return;
    let wheelAt = 0;
    let wheelDelta = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.altKey || (event.target as HTMLElement | null)?.closest('button, select')) return;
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
      if (document.querySelector('.side-dock [aria-expanded="true"], [role="dialog"]')) return;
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

  return (
    <section className="flow-stage" ref={stage} hidden={hidden} aria-label="星流" tabIndex={-1}
      data-rest={!playing || !visible ? '' : undefined} data-direction={view.direction}>
      {!hidden && visible && <FlowAtmosphere cover={current?.cover ?? ''} />}
      {!hidden && visible && <div className="flow-depth" aria-hidden="true">
        {items.map((track, index) => <FlowCover key={track.id} track={track} slot={firstSlot + index} images={playing} />)}
      </div>}
      {current && <div className="flow-cover-hit" aria-hidden="true" />}
      <TonightConstellation current={current} active={!hidden && !blocked} save={saveTonight} />
      <button className="flow-exit" type="button" onClick={close}>‹ 回主舞台</button>
      <div className="flow-current" aria-live="polite">
        <h2>{current?.title ?? '星流'}</h2>
        {current?.artist && <p>{current.artist}</p>}
      </div>
      <footer className="flow-footer">
        <p className="flow-status" role="status">{status}</p>
        <div className="flow-controls">
          <button type="button" aria-label="星流上一首" onClick={() => move(-1)} disabled={view.cursor <= 0}>↑</button>
          <label className="flow-source">星流 · <select aria-label="星流来源" value={view.source}
            onChange={event => open(event.target.value as FlowSource)}>
            {sources.map(source => <option value={source} key={source}>{flowLabels[source]}</option>)}
          </select></label>
          <button type="button" aria-label="星流下一首" onClick={() => move(1)} disabled={!view.state || restart}>↓</button>
        </div>
        {status && !hasNext && (restart ? <button className="flow-retry" type="button" onClick={() => open(view.source, true)}>重新打开星流</button>
          : view.state?.status !== 'loading' && <button className="flow-retry" type="button" onClick={() => move(1)}>接续星流</button>)}
      </footer>
    </section>
  );
}
