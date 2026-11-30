import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';
import { tonightTrackLimit } from '../../hooks/recommendation/useTonightPlaylists';

const points = [[25, 42], [62, 26], [100, 43], [145, 12], [170, 33], [201, 19], [191, 61], [150, 53], [124, 70], [86, 62], [55, 61], [20, 72]] as const;

type Props = { current?: DesktopTrack; active: boolean; save: (draft: DesktopTrack[]) => boolean };

export function TonightConstellation({ current, active, save }: Props) {
  const [tracks, setTracks] = useState<DesktopTrack[]>([]);
  const [arrived, setArrived] = useState(0);
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState('');
  const draft = useRef(tracks);
  const panel = useRef<HTMLElement>(null);
  const graph = useRef<SVGSVGElement>(null);
  const flight = useRef<HTMLSpanElement>(null);
  const motion = useRef<Animation>();
  const fingerprint = tracks.map(track => track.id).join('\u0001');
  const already = tracks.some(track => track.id === current?.id);

  const finish = useCallback(() => {
    if (motion.current) {
      motion.current.onfinish = null;
      motion.current.cancel();
      motion.current = undefined;
    }
    if (flight.current) flight.current.hidden = true;
    setArrived(draft.current.length);
  }, []);

  const leave = useCallback(() => {
    if (!active || !current || draft.current.length >= tonightTrackLimit || draft.current.some(track => track.id === current.id)) return;
    finish();
    const updated = [...draft.current, current];
    draft.current = updated;
    setTracks(updated);
    setNotice('已留下这首歌');
    const cover = panel.current?.closest('.flow-stage')?.querySelector('.flow-orbit[data-slot="0"] .river-art, .flow-cover-hit');
    const coverRect = cover?.getBoundingClientRect();
    const svgRect = graph.current?.getBoundingClientRect();
    const star = flight.current;
    if (!coverRect || !svgRect || !star || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setArrived(updated.length);
      return;
    }
    const [pointX, pointY] = points[Math.min(updated.length, points.length) - 1]!;
    const startX = coverRect.left + coverRect.width / 2, startY = coverRect.top + coverRect.height / 2;
    const endX = svgRect.left + pointX * svgRect.width / 218, endY = svgRect.top + pointY * svgRect.height / 84;
    const deltaX = endX - startX, deltaY = endY - startY;
    const step = (x: number, y: number, scale: number) => `translate(${x}px, ${y}px) scale(${scale})`;
    Object.assign(star.style, { left: `${startX - 17}px`, top: `${startY - 17}px` });
    star.hidden = false;
    motion.current = star.animate([
      { offset: 0, transform: step(0, 0, 2.6), opacity: 0, easing: 'ease-in' },
      { offset: .17, transform: step(0, 0, .9), opacity: .8, easing: 'cubic-bezier(.18,.82,.29,1)' },
      { offset: .57, transform: step(deltaX * .52, deltaY * .72 - 58, .52), opacity: 1, easing: 'ease-out' },
      { offset: 1, transform: step(deltaX, deltaY, .13), opacity: 1 },
    ], 560);
    motion.current.onfinish = finish;
  }, [active, current, finish]);

  useEffect(() => {
    if (!active) { finish(); return; }
    const node = panel.current?.closest('.flow-stage');
    const key = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'l' || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.repeat ||
          (event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      leave();
    };
    const doubleClick = (event: Event) => {
      if ((event.target as HTMLElement | null)?.closest('.flow-cover-hit')) leave();
    };
    const visibility = () => { if (document.hidden) finish(); };
    window.addEventListener('keydown', key);
    node?.addEventListener('dblclick', doubleClick);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('keydown', key); node?.removeEventListener('dblclick', doubleClick); document.removeEventListener('visibilitychange', visibility); };
  }, [active, finish, leave]);

  useEffect(() => () => { if (motion.current) { motion.current.onfinish = null; motion.current.cancel(); } }, []);

  const undo = () => {
    draft.current = draft.current.slice(0, -1);
    finish();
    setTracks(draft.current);
    setNotice('已撤销上一次留下');
  };
  const saveList = () => {
    if (!save(draft.current)) { setNotice('无法保存到本机；可能已达上限或存储不可用。'); return; }
    setSaved(fingerprint);
    setNotice('已保存 · 左侧歌单 → 本地歌单');
  };
  const visiblePoints = points.slice(0, arrived);
  return (
    <aside className="tonight" aria-label="今夜星座" ref={panel}>
      <h3>今夜星座 <span>{tracks.length || ''}</span></h3>
      <svg className="tonight-chart" viewBox="0 0 218 84" ref={graph} aria-hidden="true">
        {visiblePoints.length > 1 && <polyline key={visiblePoints.length} pathLength="1" points={visiblePoints.map(point => point.join(',')).join(' ')} />}
        {visiblePoints.map(([x, y], index) => <circle key={index} cx={x} cy={y} r={index === visiblePoints.length - 1 ? 3.3 : 2.2} />)}
      </svg>
      <div className="tonight-actions">
        <button type="button" onClick={leave} disabled={!current || already || tracks.length >= tonightTrackLimit} aria-keyshortcuts="L">{already ? '已留下' : '留下'}</button>
        {!!tracks.length && <><button type="button" onClick={undo}>撤销</button>
          <button type="button" onClick={saveList} disabled={saved === fingerprint}>存为歌单</button></>}
      </div>
      {!!tracks.length && <details className="tonight-list"><summary>已留下的歌</summary>
        <ol>{tracks.map(track => <li key={track.id} title={track.title}>{track.title}</li>)}</ol>
      </details>}
      <p className="tonight-notice" role="status">{notice}</p>
      <span className="tonight-flight" hidden ref={flight} aria-hidden="true" />
    </aside>
  );
}
