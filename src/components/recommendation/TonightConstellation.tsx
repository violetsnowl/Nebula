import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';
import { tonightTrackLimit } from '../../hooks/recommendation/useTonightPlaylists';
import { flowColors } from './flowColors';

const chartWidth = 250;
const chartHeight = 90;
const points = [[48, 58], [112, 25], [191, 47], [226, 20], [220, 72], [170, 76], [139, 53], [103, 72], [70, 31], [35, 22], [18, 45], [59, 75]] as const;
const uncolored = 'var(--fg)';

type Props = { current?: DesktopTrack; active: boolean; save: (draft: DesktopTrack[]) => boolean };
type Kept = { track: DesktopTrack; tone: string };

export function TonightConstellation({ current, active, save }: Props) {
  const [tracks, setTracks] = useState<Kept[]>([]);
  const [arrived, setArrived] = useState(0);
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState('');
  const draft = useRef(tracks);
  const panel = useRef<HTMLElement>(null);
  const graph = useRef<HTMLDivElement>(null);
  const flight = useRef<HTMLSpanElement>(null);
  const motion = useRef<Animation>();
  const flying = useRef<Kept>();
  const fingerprint = tracks.map(({ track }) => track.id).join('\u0001');
  const already = tracks.some(({ track }) => track.id === current?.id);

  const finish = useCallback(() => {
    if (motion.current) {
      motion.current.onfinish = null;
      motion.current.cancel();
      motion.current = undefined;
    }
    if (flight.current) flight.current.hidden = true;
    flying.current = undefined;
    setArrived(draft.current.length);
  }, []);

  const leave = useCallback(() => {
    if (!active || !current || draft.current.length >= tonightTrackLimit || draft.current.some(({ track }) => track.id === current.id)) return;
    finish();
    const kept = { track: current, tone: uncolored };
    const updated = [...draft.current, kept];
    draft.current = updated;
    setTracks(updated);
    setNotice('已留下这首歌');
    void flowColors(current.cover).then(palette => {
      if (!palette || !panel.current || !draft.current.includes(kept)) return;
      const colored = { ...kept, tone: palette.star };
      draft.current = draft.current.map(entry => entry === kept ? colored : entry);
      setTracks(draft.current);
      if (flying.current === kept) flight.current?.style.setProperty('--tonight-tone', palette.star);
    });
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
    const endX = svgRect.left + pointX * svgRect.width / chartWidth, endY = svgRect.top + pointY * svgRect.height / chartHeight;
    const deltaX = endX - startX, deltaY = endY - startY;
    star.style.offsetPath = `path("M ${startX} ${startY} C ${startX + deltaX * .22} ${startY + deltaY * .65 - 32}, ${startX + deltaX * .72} ${endY - 39}, ${endX} ${endY}")`;
    star.style.setProperty('--tonight-tone', kept.tone);
    flying.current = kept;
    star.hidden = false;
    motion.current = star.animate([
      { offset: 0, offsetDistance: '0%', scale: '1.65', opacity: 0, easing: 'ease-in' },
      { offset: .15, offsetDistance: '0%', scale: '1', opacity: 1, easing: 'ease-in' },
      { offset: .56, offsetDistance: '61%', scale: '.94', opacity: 1, easing: 'cubic-bezier(.18,.68,.32,1)' },
      { offset: 1, offsetDistance: '100%', scale: '.58', opacity: 1 },
    ], 620);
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
    if (!save(draft.current.map(({ track }) => track))) { setNotice('无法保存到本机；可能已达上限或存储不可用。'); return; }
    setSaved(fingerprint);
    setNotice('已保存 · 左侧歌单 → 本地歌单');
  };
  const visible = tracks.slice(0, Math.min(arrived, points.length));
  return (
    <aside className="tonight" aria-label="今夜星座" ref={panel}>
      <header className="tonight-heading">
        <h3>今夜星座 <span>· {tracks.length}</span></h3>
        <button type="button" onClick={leave} disabled={!current || already || tracks.length >= tonightTrackLimit} aria-keyshortcuts="L">{already ? '已留下' : '留下'}</button>
      </header>
      <div className="tonight-sky" ref={graph}>
        <svg className="tonight-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} aria-hidden="true">
          {visible.slice(1).map(({ track, tone }, index) => <path key={track.id} pathLength="1"
            d={`M ${points[index]!.join(' ')} L ${points[index + 1]!.join(' ')}`}
            stroke={`color-mix(in srgb, ${visible[index]!.tone}, ${tone})`} />)}
        </svg>
        {visible.map(({ track, tone }, index) => {
          const [pointX, pointY] = points[index]!;
          return <span className="tonight-star" role="img" tabIndex={0} aria-label={track.title} key={track.id}
            style={{ left: `${pointX / chartWidth * 100}%`, top: `${pointY / chartHeight * 100}%`, '--tonight-tone': tone } as CSSProperties}>
            <span className="tonight-point" aria-hidden="true" />
            <span className="flow-track-name" aria-hidden="true">{track.title}</span>
          </span>;
        })}
      </div>
      {!!tracks.length && <div className="tonight-actions">
        <details className="tonight-list"><summary>已留下的歌</summary>
          <ol>{tracks.map(({ track }) => <li key={track.id} title={track.title}>{track.title}</li>)}</ol>
        </details>
        <button type="button" onClick={undo}>撤销</button>
        <button className="tonight-save" type="button" onClick={saveList} disabled={saved === fingerprint}>存为歌单</button>
      </div>}
      <p className="tonight-notice" role="status">{notice}</p>
      <span className="tonight-flight" hidden ref={flight} aria-hidden="true"><span className="tonight-tail" /><span className="tonight-comet" /></span>
    </aside>
  );
}
