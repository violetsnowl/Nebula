import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useInterfaceSettingsContext } from '../../hooks/interfaceSettings/InterfaceSettingsContext';
import { audioPlayer } from '../../lib/audio/AudioPlayer';
import { detectScript, songPace, toEngineLine, type EngineLine } from '../../lib/listen/model';
import { useListenSettings } from '../../lib/listen/settings';
import {
  TYPO,
  Vars,
  measureUnits,
  renderUnits,
  restUnit,
  unitFrame,
  waveOf,
  wholeLift,
  type UnitRt,
} from '../../lib/listen/words';
import type { LyricLineUI } from '../../lib/lyrics';
import '../listen/lyric-words.css';

interface LineDom {
  row: HTMLDivElement;
  words: HTMLSpanElement;
  rts: UnitRt[] | null;
  whole: Vars | null;
  line: EngineLine;
  active: boolean;
}

const LINE_LEAD_S = 0.14;
const SPRING_K = 108;
const SPRING_DAMP = 21;

function findActiveLine(lines: EngineLine[], t: number): number {
  if (!lines.length) return -1;
  const probe = t + LINE_LEAD_S;
  if (probe < lines[0]!.s) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]!.s <= probe) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function relBucket(index: number, activeIdx: number): string {
  if (activeIdx < 0) {
    if (index === 0) return 'next1';
    if (index === 1) return 'next2';
    return 'far';
  }
  const d = index - activeIdx;
  if (d === 0) return 'cur';
  if (d === -1) return 'past1';
  if (d === 1) return 'next1';
  if (d === -2) return 'past2';
  if (d === 2) return 'next2';
  return 'far';
}

/**
 * 星流专属歌词场：固定于左侧偏上至中段，以克制的 3D 透视平面向右侧中央封面微倾，
 * 复用听音空间同一套衬线字体、封面取色（--ly-a）与逐字波浪/扫光引擎（lib/listen/words.ts）；
 * 刻意只展示约 5 句原文、不放翻译/注音、无外发光或装饰星轨，与「听音空间」保持清晰分工。
 */
export function FlowLyrics({
  lines,
  songKey,
  active,
}: {
  lines: LyricLineUI[];
  songKey: string;
  active: boolean;
}) {
  const { lyricSettings } = useInterfaceSettingsContext();
  const listen = useListenSettings();
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const domsRef = useRef<LineDom[]>([]);
  const metricsRef = useRef<{ tops: number[]; heights: number[]; viewH: number }>({ tops: [], heights: [], viewH: 340 });

  const script = useMemo(() => detectScript(lines), [lines]);
  const typo = TYPO[listen.font][script];
  const engineLines = useMemo<EngineLine[]>(() => {
    const clean = lines.filter((l) => !!l.text?.trim() || !!l.words?.length);
    if (!clean.length) return [];
    const pace = songPace(clean);
    return clean.map((l, i) => {
      const next = clean[i + 1];
      return toEngineLine(l, next ? next.timeMs / 1000 : undefined, pace);
    });
  }, [lines]);

  // 切歌或歌词到达时构建原生 DOM 逐字节点并同步测量行高与字宽
  useLayoutEffect(() => {
    const track = trackRef.current;
    const viewport = viewportRef.current;
    if (!track || !viewport) return;
    track.innerHTML = '';
    const built: LineDom[] = engineLines.map((line) => {
      const row = document.createElement('div');
      row.className = 'fls-line';
      row.dataset.rel = 'far';
      const words = document.createElement('span');
      words.className = 'fls-words';
      let rts: UnitRt[] | null = null;
      let whole: Vars | null = null;
      if (line.units?.length) {
        rts = renderUnits(words, line.units);
      } else {
        words.classList.add('fls-whole');
        const sp = document.createElement('span');
        sp.className = 'u';
        sp.textContent = line.text;
        words.appendChild(sp);
        whole = new Vars(sp);
      }
      row.appendChild(words);
      track.appendChild(row);
      return { row, words, rts, whole, line, active: false };
    });
    domsRef.current = built;

    let alive = true;
    const measure = () => {
      if (!alive) return;
      const tops: number[] = [];
      const heights: number[] = [];
      for (const item of built) {
        tops.push(item.row.offsetTop);
        heights.push(item.row.offsetHeight);
        if (item.rts) measureUnits(item.rts);
      }
      metricsRef.current = { tops, heights, viewH: viewport.clientHeight || 380 };
    };
    measure();
    void document.fonts?.ready?.then(measure);

    const ro = new ResizeObserver(measure);
    ro.observe(viewport);
    return () => {
      alive = false;
      ro.disconnect();
      domsRef.current = [];
    };
  }, [engineLines, songKey, listen.font, lyricSettings.bold]);

  // 帧循环：平滑时钟 + 垂直弹簧落位 + 仅对当前句跑逐字波浪/扫光
  useEffect(() => {
    if (!active || !engineLines.length) return;
    const track = trackRef.current;
    if (!track) return;

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let lastNow = 0;
    let lastPos = -1;
    let extrap = 0;
    let smooth = audioPlayer.position();
    let activeIdx = -2;
    let scrollY = 0;
    let scrollV = 0;
    let positioned = false;

    const targetScrollFor = (idx: number) => {
      const { tops, heights, viewH } = metricsRef.current;
      const focusIdx = idx >= 0 ? idx : 0;
      const top = tops[focusIdx] ?? 0;
      const h = heights[focusIdx] ?? 32;
      return Math.round(viewH * 0.42 - (top + h * 0.5));
    };

    const applyFrame = (t: number, dt: number, snap: boolean) => {
      const doms = domsRef.current;
      if (!doms.length) return;
      const idx = findActiveLine(engineLines, t);
      if (idx !== activeIdx) {
        const prev = activeIdx >= 0 ? doms[activeIdx] : undefined;
        if (prev) {
          prev.active = false;
          prev.words.classList.remove('is-grad');
          prev.words.classList.add('is-settle');
          prev.rts?.forEach(restUnit);
          prev.whole?.rest();
        }
        activeIdx = idx;
        for (let i = 0; i < doms.length; i++) {
          const item = doms[i]!;
          const rel = relBucket(i, idx);
          if (item.row.dataset.rel !== rel) item.row.dataset.rel = rel;
          if (i !== idx && item.active) {
            item.active = false;
            item.words.classList.remove('is-grad');
            item.rts?.forEach(restUnit);
            item.whole?.rest();
          }
        }
        const cur = idx >= 0 ? doms[idx] : undefined;
        if (cur) {
          cur.active = true;
          cur.words.classList.remove('is-settle');
          if (cur.rts) cur.words.classList.add('is-grad');
        }
      }

      // 垂直阻尼弹簧平滑推进，切歌首帧或减弱动效直接落位
      const goalY = targetScrollFor(activeIdx);
      if (!positioned || snap || reduced) {
        scrollY = goalY;
        scrollV = 0;
        positioned = true;
      } else {
        const force = (goalY - scrollY) * SPRING_K - scrollV * SPRING_DAMP;
        scrollV += force * dt;
        scrollY += scrollV * dt;
        if (Math.abs(goalY - scrollY) < 0.2 && Math.abs(scrollV) < 1) {
          scrollY = goalY;
          scrollV = 0;
        }
      }
      track.style.transform = `translate3d(0, ${scrollY.toFixed(2)}px, 0)`;

      // 仅更新当前句的逐字状态（零浪费在其他隐藏/远景句上）
      const cur = activeIdx >= 0 ? doms[activeIdx] : undefined;
      if (cur) {
        if (cur.rts) {
          const wave = reduced ? null : waveOf(cur.rts, cur.line.dens, t);
          for (const rt of cur.rts) unitFrame(rt, t, listen.scheme, !reduced, wave, cur.line.dens);
        } else if (cur.whole && !reduced) {
          const lift = wholeLift(cur.line.s, cur.line.e, cur.line.dens, t);
          cur.whole.set('--lift', lift.toFixed(4));
        }
      }
    };

    // 首帧同步落位，避免打开星流时从第 0 句跳闪
    applyFrame(smooth, 1 / 60, true);

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 1 / 60;
      lastNow = now;
      const rawPos = audioPlayer.position();
      const playing = audioPlayer.state.playing;
      const jumped = lastPos >= 0 && Math.abs(rawPos - smooth) > 0.65;
      if (playing && rawPos === lastPos) extrap = Math.min(0.25, extrap + dt);
      else extrap = 0;
      lastPos = rawPos;
      let cand = playing ? rawPos + extrap : rawPos;
      // 读数刚更新时可能比外推值略小：保持单调，防止高刷屏下波浪往回微抖（同 LyricColumn.tsx）
      if (playing && cand < smooth && smooth - cand < 0.15) cand = smooth;
      smooth = cand;
      applyFrame(smooth, dt, jumped);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, engineLines, listen.scheme, songKey]);

  if (!engineLines.length) return null;

  const lcA = lyricSettings.lyricColorSource === 'custom' ? lyricSettings.customColor : 'var(--ly-a, rgb(238 240 244))';
  const style = {
    '--fls-font': typo.f,
    '--fls-ls': typo.ls,
    '--fls-w': lyricSettings.bold ? 700 : typo.w,
    '--lc-a': lcA,
    '--lc-rest': listen.scheme === 'mono' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.9)',
  } as CSSProperties;

  return (
    <div className="flow-lyrics-stage lw" data-scheme={listen.scheme} style={style} aria-hidden="true">
      <div className="flow-lyrics-plane" ref={viewportRef}>
        <div className="flow-lyrics-track" ref={trackRef} />
      </div>
    </div>
  );
}
