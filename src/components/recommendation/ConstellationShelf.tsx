import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AccountState } from '../../lib/accounts';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';
import type { PlaylistMeta } from '../../lib/playlistTypes';
import { brightRgb, sampleTone, thumbUrl, toneOf } from '../../lib/space/tone';
import type { ConstellationResult, ConstellationSource } from '../../main/services/recommendationSnapshots';
import './recommendation.css';

const daily = [
  ['netease-daily', 'netease', '网易云日推'],
  ['qq-daily', 'qq', 'QQ 音乐日推'],
  ['kugou-daily', 'kugou', '酷狗日推'],
] as const;

const curated = [
  ['qq-radar', 'qq', 'QQ 音乐雷达'],
  ['netease-playlists', 'netease', '网易云个性歌单'],
  ['applemusic-mixes', 'applemusic', 'Apple Music 私人 Mix'],
] as const;

const statuses = {
  notLoggedIn: '登录后可见', accountChanged: '登录已变更', empty: '暂无推荐', unavailable: '暂不可用',
};

type OpenPlaylist = (meta: PlaylistMeta, tracks: DesktopTrack[]) => void;
type Source = typeof daily[number] | typeof curated[number];

function firstToday(source: ConstellationSource, date: string, mark = false) {
  try {
    const key = `music-nebula.constellation-seen.${source}`;
    if (localStorage.getItem(key) === date) return false;
    if (mark) localStorage.setItem(key, date);
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const colorOf = (tone: Parameters<typeof brightRgb>[0]) => `rgb(${brightRgb(tone).join(' ')})`;

function Cover({ url, dust = [], onGathered }: { url?: string; dust?: string[]; onGathered?: () => void }) {
  const [failed, setFailed] = useState(false);
  const tone = toneOf(url);
  const tint = dust[0] ?? (tone ? colorOf(tone) : undefined);
  const style = tint ? { '--rec-tone': tint } as CSSProperties : undefined;
  return (
    <span aria-hidden="true" className={`rec-cover${dust.length ? ' is-gathering' : ''}`} style={style}>
      {url && !failed ? <img src={thumbUrl(url)} alt="" loading="lazy" onError={() => setFailed(true)} /> : null}
      {dust.length > 0 && <span className="rec-dust" onAnimationEnd={onGathered}>{dust.map((color, index) => (
        <i key={index} style={{ '--dust-tone': color, '--a': `${index * 137.508}deg`, '--r': `${15 + index % 4 * 3}px` } as CSSProperties} />
      ))}</span>}
    </span>
  );
}

function SourceRow({ entry, isDaily, onOpen }: { entry: Source; isDaily: boolean; onOpen: OpenPlaylist }) {
  const [source, platform, label] = entry;
  const [result, setResult] = useState<ConstellationResult>();
  const [pending, setPending] = useState(false);
  const [openError, setOpenError] = useState(false);
  const [dust, setDust] = useState<string[]>([]);
  const alive = useRef(false);
  const busy = useRef(false);
  const sampling = useRef<AbortController>();
  useEffect(() => { alive.current = true; return () => { alive.current = false; sampling.current?.abort(); }; }, []);

  const load = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    let answer: ConstellationResult = { status: 'unavailable' };
    try {
      const response = await window.nebulaAPI?.recommendConstellation?.(source);
      if (response?.ok) answer = response.data;
    } catch { /* 本行独立回退 */ }
    let colors: string[] = [];
    if (alive.current && isDaily && answer.status === 'ready' && answer.snapshot.kind === 'tracks' && !answer.snapshot.stale) {
      const { date, tracks } = answer.snapshot;
      if (firstToday(source, date)) {
        const covers = [...new Set(tracks.map((track) => track.cover).filter(Boolean))].slice(0, 3);
        const controller = new AbortController();
        sampling.current = controller;
        const timeout = window.setTimeout(() => controller.abort(), 700);
        const tones = await Promise.all(covers.map((cover) => toneOf(cover) ?? sampleTone(cover, controller.signal)));
        window.clearTimeout(timeout);
        sampling.current = undefined;
        if (alive.current && firstToday(source, date, true)) colors = tones.flatMap((tone) => tone ? [colorOf(tone)] : []);
      }
    }
    busy.current = false;
    if (!alive.current) return;
    setPending(false);
    setResult(answer);
    setDust(colors.length ? Array.from({ length: colors.length * 3 }, (_, index) => colors[index % colors.length]!) : []);
  };

  const snapshot = result?.status === 'ready' ? result.snapshot : undefined;
  const shortDate = snapshot?.date.replace(/^\d{4}-0?(\d+)-0?(\d+)$/, '$1·$2');
  const tracks = snapshot?.kind === 'tracks' ? snapshot.tracks : undefined;
  const cover = tracks?.find((track) => track.cover)?.cover;
  const date = isDaily && shortDate ? `${snapshot?.stale ? '上次 · ' : ''}${shortDate}` : snapshot?.stale ? '上次缓存' : '';
  const detail = [date, source === 'kugou-daily' && tracks && '部分歌曲可能换源', tracks && `${tracks.length} 首`].filter(Boolean).join(' · ');
  const openTracks = () => {
    if (!tracks || !snapshot) return;
    onOpen({ platform, id: `recommend:${source}:${snapshot.date}`, name: label, cover: cover ?? '', recommendation: true,
      playbackHints: tracks.map((track) => snapshot.playbackHints?.[track.id] ?? null) }, tracks);
  };

  const openSummary = async (id: string, name: string, listingCover: string) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setOpenError(false);
    try {
      const response = await window.nebulaAPI?.importPlaylistId(platform, id);
      if (!alive.current) return;
      if (response?.ok) onOpen({ platform, id: `recommend:${source}:${id}`, name: response.data.name || name,
        cover: response.data.cover || listingCover, recommendation: true }, response.data.tracks);
      else setOpenError(true);
    } catch { if (alive.current) setOpenError(true); }
    finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  };

  return (
    <li className="rec-source">
      <div className="rec-source-line">
        {tracks ? (
          <button type="button" className="rec-entry" onClick={openTracks}>
            <Cover key={cover} url={cover} dust={dust} onGathered={() => setDust([])} />
            <span><b>{label}</b><small>{detail}</small></span>
          </button>
        ) : <span className="rec-source-name">{label}{date && <small> · {date}</small>}</span>}
        {!tracks && !snapshot && <button type="button" className="rec-action" disabled={pending} onClick={() => void load()}>
          {pending ? '加载中…' : result && result.status !== 'ready' ? `${statuses[result.status]} · 重试` : '查看'}
        </button>}
        {isDaily && tracks && snapshot && <button type="button" className="rec-action" disabled={pending} onClick={() => void load()}>
          {pending ? '刷新中…' : '刷新'}
        </button>}
      </div>
      {snapshot?.kind === 'playlists' && <ul className="rec-summaries">
        {snapshot.playlists.map((playlist) => <li key={playlist.id}>
          <button type="button" disabled={pending} className="rec-entry" onClick={() => void openSummary(playlist.id, playlist.name, playlist.cover)}>
            <Cover key={playlist.cover} url={playlist.cover} /><span><b>{playlist.name}</b></span>
          </button>
        </li>)}
      </ul>}
      {openError && <small role="status">这张歌单暂时打不开，可再试一次。</small>}
    </li>
  );
}

export function ConstellationShelf({ accounts, onOpen, expandNonce }: { accounts: Record<string, AccountState>; onOpen: OpenPlaylist; expandNonce?: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (expandNonce !== undefined) setOpen(true); }, [expandNonce]);
  const row = (entry: Source, isDaily: boolean) => {
    const auth = accounts[entry[1]];
    return <SourceRow key={JSON.stringify([entry[0], auth?.loggedIn, auth?.nickname, auth?.avatarUrl, auth?.auth])}
      entry={entry} isDaily={isDaily} onOpen={onOpen} />;
  };
  return (
    <section className="rec-shelf" aria-label="今日星团">
      <button type="button" className="rec-shelf-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>今日星团</button>
      {open && <>
        <ul>{daily.map((entry) => row(entry, true))}</ul>
        <h3>推荐歌单</h3>
        <ul>{curated.map((entry) => row(entry, false))}</ul>
      </>}
    </section>
  );
}
