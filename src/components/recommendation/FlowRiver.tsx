import { useLayoutEffect, useRef, useState } from 'react';
import type { RecommendationFlowView } from '../../hooks/recommendation/useRecommendationFlow';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';

const nodeLimit = 15;
const nearLimit = 4;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const fraction = clamp(value); return fraction * fraction * (3 - 2 * fraction); };

function project(depth: number) {
  if (depth < 0) {
    const past = -depth;
    return {
      x: -45 * (1 - Math.exp(-past * .86)), y: 29 * (1 - Math.exp(-past * .58)),
      size: 1 / (1 + past * 1.05) ** 1.04, air: 1 - smooth(past), blur: Math.min(4, 2.4 * past),
    };
  }
  const progress = depth / (depth + 1.12);
  const distance = (progress - .44) / .2;
  const bend = 9 * (1 - Math.exp(-depth * 4)) * Math.exp(-distance * distance);
  return {
    x: 46.4 * progress,
    y: bend - 8 * smooth((progress - .48) / .42),
    size: 1 / (1 + depth * 1.2) ** 1.08,
    air: 1 - .81 * progress ** 1.22,
    blur: Math.min(4, depth ** 1.23 * .94),
  };
}

function paint(nodes: Iterable<HTMLDivElement>, position: number) {
  for (const node of nodes) {
    const depth = Number(node.dataset.order) - position;
    const { x: horizontal, y: vertical, size, air, blur } = project(depth);
    const detail = smooth((nearLimit + .85 - depth) / .72);
    node.style.transform = `translate3d(${horizontal.toFixed(3)}vw,${vertical.toFixed(3)}vh,0)`;
    node.style.zIndex = `${200 - Math.min(192, Math.round(Math.abs(depth) * 16))}`;
    node.style.setProperty('--river-air', air.toFixed(3));
    node.style.setProperty('--river-dot', `${(2.4 + 5.2 * size).toFixed(2)}px`);
    if (node.hasAttribute('data-art')) {
      node.style.setProperty('--river-size', size.toFixed(4));
      node.style.setProperty('--river-detail', detail.toFixed(3));
      node.style.setProperty('--river-filter', blur > .08 ? `blur(${blur.toFixed(2)}px)` : 'none');
    }
  }
}

function RiverTrack({ track, order, slot, art, setNode }: {
  track: DesktopTrack; order: number; slot: number; art: boolean; setNode: (node: HTMLDivElement | null) => void;
}) {
  const [loadedCover, setLoadedCover] = useState('');
  const cover = art ? track.cover : '';
  const ready = !!cover && loadedCover === cover;
  const hint = slot > 0 && !ready;
  return <div className="flow-orbit" ref={setNode} data-order={order} data-slot={slot} data-art={cover ? '' : undefined}
    data-ready={ready ? '' : undefined} data-past={slot < 0 ? '' : undefined}>
    {cover && <span className="river-focus" aria-hidden="true"><span className="river-art">
      <img src={cover} alt="" draggable={false} onLoad={() => setLoadedCover(cover)} onError={() => setLoadedCover('')}
        ref={node => { if (node?.complete && node.naturalWidth) setLoadedCover(cover); }} />
    </span></span>}
    <span className="river-probe" data-hint={hint ? '' : undefined}
      tabIndex={hint ? 0 : undefined} aria-label={hint ? `待播：${track.title}` : undefined}
      role={hint ? 'img' : undefined} aria-hidden={!hint || undefined}>
      <span className="flow-signal" aria-hidden="true" />
      {hint && <span className="flow-track-name" aria-hidden="true">{track.title}</span>}
    </span>
  </div>;
}

export function FlowRiver({ view, active }: { view: RecommendationFlowView; active: boolean }) {
  const origin = -(view.entries[0]?.playbackId ?? 0);
  const target = origin + view.cursor;
  const camera = useRef({ position: target, velocity: 0 });
  const [rest, setRest] = useState(target);
  const root = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<number, HTMLDivElement>());
  const moving = active && rest !== target;
  const start = Math.max(0, view.cursor - 1);
  const base = [...view.entries.slice(start, start + nodeLimit).map(entry => entry.track), ...view.state?.queue ?? []];
  const departure = Math.round(camera.current.position) - origin;
  const carry = moving && (departure < start || departure >= start + nodeLimit) ? view.entries[departure] : undefined;
  const items = base.slice(0, nodeLimit - Number(!!carry)).map((track, index) => ({ track, index: start + index }));
  if (carry) items.unshift({ track: carry.track, index: departure });

  useLayoutEffect(() => { paint(nodes.current.values(), camera.current.position); });
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const travel = camera.current;
    let frame = 0;
    const settle = () => {
      travel.position = target;
      travel.velocity = 0;
      delete node.dataset.moving;
      paint(nodes.current.values(), target);
      setRest(target);
    };
    if (!active || matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(travel.position - target) < .002) {
      settle();
      return;
    }
    const offset = travel.position - target;
    const damping = 12.5;
    const slope = Math.max(-32, Math.min(32, travel.velocity)) + damping * offset;
    const begin = performance.now();
    node.dataset.moving = '';
    const draw = (now: number) => {
      const elapsed = (now - begin) / 1000;
      const attenuation = Math.exp(-damping * elapsed);
      const delta = (offset + slope * elapsed) * attenuation;
      if (elapsed >= .74 || (elapsed > .42 && Math.abs(delta) < .013)) { settle(); return; }
      travel.position = target + delta;
      travel.velocity = (slope - damping * (offset + slope * elapsed)) * attenuation;
      paint(nodes.current.values(), travel.position);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [active, target]);

  return <div className="flow-depth" ref={root}>
    {items.map(({ track, index }) => {
      const order = origin + index;
      const slot = order - target;
      const art = slot === 0 || (active && (slot > 0 && slot <= nearLimit || moving && (slot === -1 || index === departure)));
      return <RiverTrack key={track.id} track={track} order={order} slot={slot} art={art} setNode={node => {
        if (node) nodes.current.set(order, node);
        else nodes.current.delete(order);
      }} />;
    })}
  </div>;
}
