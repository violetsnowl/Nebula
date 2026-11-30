import { useState } from 'react';
import type { Track } from '../../lib/catalog';
import type { EmptyPhase } from '../EmptyNebula';
import './foyer.css';

function greeting(hour: number) {
  if (hour < 5 || hour >= 23) return '夜里适合慢一点的歌';
  if (hour < 11) return '用一首歌开始今天';
  if (hour < 18) return '给今天留一首歌';
  return '今晚，想听点什么';
}

function Arrow({ play }: { play?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill={play ? 'currentColor' : 'none'}
    stroke={play ? 'none' : 'currentColor'} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={play ? 'M8 5v14l11-7z' : 'M5 12h13m-5-5 5 5-5 5'} />
  </svg>;
}

type Props = {
  phase: EmptyPhase;
  song: Track | null;
  onResume: () => void;
  onMain?: () => void;
  onFlow?: () => void;
  onConstellation?: () => void;
  onImport: () => void;
  onLogin: () => void;
};

export function Foyer({ phase, song, onResume, onMain, onFlow, onConstellation, onImport, onLogin }: Props) {
  const [welcome] = useState(() => greeting(new Date().getHours()));
  const [brokenArt, setBrokenArt] = useState('');
  if (phase === 'off') return null;
  const leaving = phase === 'leaving';
  const primary = onFlow ? { label: '进入星流', action: onFlow }
    : onConstellation ? { label: '今日星团', action: onConstellation }
      : onMain ? { label: '进入星云', action: onMain } : { label: '导入音乐', action: onImport };
  return <section className="foyer" aria-labelledby="foyer-title" aria-hidden={leaving || undefined}>
    <div className="foyer-copy">
      <h1 id="foyer-title">{welcome}</h1>
      {song ? <button className="foyer-resume" type="button" disabled={leaving} onClick={onResume}>
        {song.cover && brokenArt !== song.cover && <img src={song.cover} onError={() => setBrokenArt(song.cover ?? '')} alt="" draggable={false} />}
        <span className="foyer-resume-copy">
          <span className="foyer-action-label">继续播放 <Arrow play /></span>
          <span className="foyer-song">{song.title}</span>
          {song.artist && <span className="foyer-artist">{song.artist}</span>}
        </span>
      </button> : <button className="foyer-primary" type="button" disabled={leaving} onClick={primary.action}>
        {primary.label} <Arrow />
      </button>}
      <div className="foyer-links">
        {onConstellation && (song || primary.action !== onConstellation) && <button type="button" disabled={leaving} onClick={onConstellation}>今日星团</button>}
        {onFlow && song && <button type="button" disabled={leaving} onClick={onFlow}>进入星流</button>}
        {onMain && (song || primary.action !== onMain) && <button type="button" disabled={leaving} onClick={onMain}>进入星云</button>}
        {!onMain && (onFlow || onConstellation) && <button type="button" disabled={leaving} onClick={onImport}>导入音乐</button>}
        {!onMain && !onFlow && !onConstellation && <button type="button" disabled={leaving} onClick={onLogin}>连接音乐平台</button>}
      </div>
    </div>
  </section>;
}
