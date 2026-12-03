import { useSyncExternalStore } from 'react';
import type { DesktopUpdateState } from './playlist/ipcClient';

/**
 * 应用内更新（桌面版）的渲染层状态：主进程（electron/updater.cjs）推送，这里只存一份、给界面订阅。
 * 浏览器预览没有桌面接口，状态一直是 null，界面据此整块不显示。
 */
export type { DesktopUpdateState, DesktopUpdateStatus } from './playlist/ipcClient';

let current: DesktopUpdateState | null = null;
const listeners = new Set<() => void>();
let started = false;

function set(next: DesktopUpdateState | null | undefined) {
  if (!next || typeof next.status !== 'string') return;
  current = next;
  listeners.forEach((l) => l());
}

/** 第一次有人订阅时才去接主进程：先挂推送再取当前状态，两者来自同一个通道，不会错序。 */
function ensureStarted() {
  if (started) return;
  started = true;
  const api = typeof window !== 'undefined' ? window.nebulaAPI : undefined;
  if (!api?.updateState || !api.onUpdateState) return;
  api.onUpdateState(set);
  void api.updateState().then(set).catch(() => {});
}

function subscribe(listener: () => void): () => void {
  ensureStarted();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 当前更新状态；没有桌面接口时为 null。 */
export function useUpdateState(): DesktopUpdateState | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/** 立即检查一次，返回检查结束时的状态（没有桌面接口返回 null）。 */
export async function checkForUpdate(): Promise<DesktopUpdateState | null> {
  try {
    const s = await window.nebulaAPI?.updateCheck?.();
    if (s) set(s);
    return s ?? null;
  } catch {
    return null;
  }
}

export function installUpdate(): void {
  void window.nebulaAPI?.updateInstall?.().catch(() => {});
}

export function openUpdateDownload(): void {
  void window.nebulaAPI?.updateOpenDownload?.().catch(() => {});
}

/** 「已是最新 · 14:05 查过 / 12 月 3 日查过」：今天只写时间，否则写月日。 */
export function formatCheckedAt(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const n = new Date(now);
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const pad = (v: number) => String(v).padStart(2, '0');
  return sameDay ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 名称下面的小字（idle 不显示）。 */
export function updateNote(s: DesktopUpdateState): string {
  switch (s.status) {
    case 'disabled':
      return '开发版不检查更新';
    case 'idle':
      return '';
    case 'checking':
      return '正在检查…';
    case 'latest':
      return s.checkedAt ? `已是最新 · ${formatCheckedAt(s.checkedAt)}查过` : '已是最新';
    case 'downloading':
      return `正在下载 v${s.version} · ${s.percent}%`;
    case 'ready':
      return typeof window !== 'undefined' && window.nebulaAPI?.nativeShell
        ? `v${s.version} 已下好，退出 Lyrae 后自动换上`
        : `v${s.version} 已下好，下次打开 Lyrae 时自动换上`;
    case 'manual':
      return `v${s.version} 已发布`;
    case 'error':
      return '这次没查到更新，稍后会再试';
  }
}

const NOTIFIED_KEY = 'music-nebula.update-notified';

function readNotified(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * 同一个版本只提示一次（已提示过的版本号记在本地存储里）：该提示时返回 Toast 文字并记下，否则返回 null。
 * ready = Windows / Linux 已下好；manual = Mac 有新版要自己去下载。
 */
export function takeUpdateNotice(s: DesktopUpdateState | null): string | null {
  if (!s?.version || (s.status !== 'ready' && s.status !== 'manual')) return null;
  const seen = readNotified();
  if (seen.includes(s.version)) return null;
  try {
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify([...seen, s.version].slice(-20)));
  } catch {
    /* 存不进去最多下次再提示一次 */
  }
  return s.status === 'ready'
    ? typeof window !== 'undefined' && window.nebulaAPI?.nativeShell
      ? `新版本 v${s.version} 已下好，退出 Lyrae 后自动换上`
      : `新版本 v${s.version} 已下好，下次打开 Lyrae 时自动换上`
    : `Lyrae v${s.version} 发布了，可以在 设置 › 外观 里下载`;
}
