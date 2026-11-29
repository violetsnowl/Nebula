import { useCallback, useEffect, useState } from 'react';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';

const key = 'music-nebula.tonight-playlists';
const listLimit = 24;
export const tonightTrackLimit = 200;
export const tonightPlatform = 'nebula-local';

export type TonightPlaylist = { id: string; name: string; tracks: DesktopTrack[] };

function load(): TonightPlaylist[] {
  const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (!Array.isArray(raw)) throw new Error('invalid local playlists');
  return raw.filter((item): item is TonightPlaylist => !!item && typeof item.id === 'string' &&
    typeof item.name === 'string' && Array.isArray(item.tracks) && item.tracks.every((track: unknown) => !!track &&
      typeof track === 'object' && 'id' in track && 'title' in track && 'platform' in track && 'sourceId' in track)).slice(0, listLimit);
}

export function useTonightPlaylists(enabled: boolean) {
  const [lists, setLists] = useState<TonightPlaylist[]>([]);
  useEffect(() => {
    if (!enabled) { setLists([]); return; }
    try { setLists(load()); } catch { setLists([]); }
  }, [enabled]);
  const save = useCallback((draft: DesktopTrack[]): boolean => {
    if (!enabled || !draft.length) return false;
    try {
      const older = load();
      if (older.length >= listLimit) return false;
      const tracks = draft.slice(0, tonightTrackLimit).map(({ id, title, artist, album, cover, duration, platform, sourceId, artists, altSources }) =>
        ({ id, title, artist, album, cover, duration, platform, sourceId, artists, altSources, originalUrl: '', fallbackUrl: '' }));
      const created = { id: `tonight:${window.crypto.randomUUID()}`, name: `今夜星座 · ${new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(new Date())}`, tracks };
      const next = [created, ...older];
      localStorage.setItem(key, JSON.stringify(next));
      setLists(next);
      return true;
    } catch { return false; }
  }, [enabled]);
  const remove = useCallback((id: string): boolean => {
    if (!enabled) return false;
    try {
      const next = load().filter(list => list.id !== id);
      localStorage.setItem(key, JSON.stringify(next));
      setLists(next);
      return true;
    } catch { return false; }
  }, [enabled]);
  return { lists: enabled ? lists : [], save, remove };
}
