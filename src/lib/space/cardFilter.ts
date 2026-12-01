/**
 * 聆听「散开」交接中卡片明暗的缓动。
 *
 * 原来靠 CSS `transition: filter .45s ease`：舞台帧循环几乎每帧改目标值，浏览器就每帧给每张卡打断、重建一次过渡。
 * 这里按同一套规则自己算——目标一变就从当前值重新起一段 0.45s ease，目标不变就把这一段走完——算好的值直接写进
 * `--card-filter`。时间用文档时间线，和 CSS 过渡取的是同一个时刻，所以走出来的曲线一样。
 */

const DURATION_MS = 450;

type Tone = readonly [brightness: number, saturate: number];

interface Ease {
  from: Tone;
  to: Tone;
  /** 目标原文：走完时原样写回（包括 `none`）。 */
  text: string;
  start: number;
}

const active = new Map<HTMLElement, Ease>();
let raf = 0;

const now = (): number => Number(document.timeline.currentTime ?? performance.now());

/** `none` 或 `brightness(a) [saturate(b)]`，缺省项按 1 */
function toneOf(text: string): Tone {
  const read = (name: string) => {
    const m = new RegExp(`${name}\\(([\\d.]+)\\)`).exec(text);
    return m ? Number(m[1]) : 1;
  };
  return [read('brightness'), read('saturate')];
}

/** CSS 的 ease，即 cubic-bezier(.25, .1, .25, 1) */
function cssEase(x: number): number {
  const at = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid, 0.25, 0.25) < x) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2, 0.1, 1);
}

function toneAt(e: Ease, time: number): Tone {
  const x = (time - e.start) / DURATION_MS;
  if (x >= 1) return e.to;
  const y = x <= 0 ? 0 : cssEase(x);
  return [e.from[0] + (e.to[0] - e.from[0]) * y, e.from[1] + (e.to[1] - e.from[1]) * y];
}

/** 写这一刻的值；这一段走完了返回 false */
function write(el: HTMLElement, e: Ease, time: number): boolean {
  if (time - e.start >= DURATION_MS) {
    el.style.setProperty('--card-filter', e.text);
    return false;
  }
  const [b, s] = toneAt(e, time);
  el.style.setProperty('--card-filter', `brightness(${b.toFixed(4)})${e.from[1] !== 1 || e.to[1] !== 1 ? ` saturate(${s.toFixed(4)})` : ''}`);
  return true;
}

/** 舞台帧停了以后，把没走完的几段走完 */
function tick(): void {
  raf = 0;
  const time = now();
  for (const [el, e] of active) {
    if (!el.isConnected || !write(el, e, time)) active.delete(el);
  }
  if (active.size) raf = requestAnimationFrame(tick);
}

/** 舞台帧给一张卡定了新的目标滤镜 */
export function easeCardFilter(el: HTMLElement, target: string): void {
  const time = now();
  let e = active.get(el);
  if (!e) {
    const current = el.style.getPropertyValue('--card-filter').trim() || 'none';
    if (current === target) return;
    e = { from: toneOf(current), to: toneOf(target), text: target, start: time };
    active.set(el, e);
  } else if (e.text !== target) {
    e.from = toneAt(e, time);
    e.to = toneOf(target);
    e.text = target;
    e.start = time;
  }
  if (!write(el, e, time)) active.delete(el);
  if (active.size && !raf) raf = requestAnimationFrame(tick);
}

/** 离开「散开」交接：和过渡规则撤掉时一样，没走完的直接落到目标值 */
export function settleCardFilters(): void {
  if (!active.size) return;
  for (const [el, e] of active) el.style.setProperty('--card-filter', e.text);
  active.clear();
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
