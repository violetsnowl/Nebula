import { mapKugouMobileTrack, mapNeteaseTrack, mapQQTrack } from '../adapters/mappers';
import type { Track } from '../types';

type Row = Record<string, any>;
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const safeCover = (value: unknown) => /^https?:\/\//i.test(text(value)) ? text(value).replace(/^http:/i, 'https:') : '';
const number = (value: unknown) => typeof value === 'number' || typeof value === 'string' ? Number(value) || 0 : 0;
const isrcFrom = (raw: Row) => {
  const isrc = text(raw.isrc || raw.ISRC || raw.file?.isrc).replace(/-/g, '').toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc) ? { isrc } : {};
};

export function mapNeteaseRecommendation(raw: Row): Track | null {
  const track = mapNeteaseTrack(raw);
  if (!track) return null;
  const albumId = raw.al?.id ?? raw.album?.id;
  return { ...track, cover: safeCover(track.cover), extra: { ...(albumId != null ? { albumId } : {}), ...isrcFrom(raw) } };
}

export function mapQqRecommendation(raw: Row): Track | null {
  const track = mapQQTrack(raw);
  if (!track) return null;
  return { ...track, duration: number(raw.interval), cover: track.cover || safeCover(raw.cover ?? raw.album?.picUrl),
    extra: { ...track.extra, ...isrcFrom(raw) } };
}

export function mapKugouRecommendation(raw: Row): Track | null {
  if (!raw) return null;
  const filename = text(raw.filename);
  const artists = Array.isArray(raw.singerinfo) ? raw.singerinfo.map(singer => text(singer?.name || singer?.singername || singer?.author_name)).filter(Boolean) : [];
  const [, ...titleParts] = filename.split(' - ');
  const length = text(raw.time_length).match(/^(\d{1,3}):(\d{2})$/);
  const seconds = number(raw.timelength_320) || number(raw.duration) || (length ? Number(length[1]) * 60 + Number(length[2]) : number(raw.time_length));
  const track = mapKugouMobileTrack({ ...raw,
    songname: text(raw.songname) || titleParts.join(' - ') || filename,
    singername: artists.join(',') || text(raw.singername) || text(raw.author_name) || (titleParts.length ? filename.split(' - ')[0] : ''),
    imgurl: safeCover(raw.sizable_cover || raw.imgurl || raw.album_img), duration: seconds,
  });
  if (!track) return null;
  return { ...track, extra: { ...track.extra, mixSongId: raw.mixsongid, albumAudioId: raw.album_audio_id,
    hqHash: text(raw.hash_320), sqHash: text(raw.hash_flac || raw.hash_ape), resHash: text(raw.hash_high),
    privilege: number(raw.privilege), ...isrcFrom(raw) } };
}
