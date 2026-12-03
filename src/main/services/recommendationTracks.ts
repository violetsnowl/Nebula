import { mapKugouMobileTrack, mapNeteaseTrack, mapQQTrack } from '../adapters/mappers';
import { qishuiCoverUrl } from '../adapters/qishuiAdapter';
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

const kugouCover = (...values: unknown[]) => {
  const raw = values.map(text).find(Boolean) ?? '';
  return safeCover(raw.replace(/\{size\}/g, '400'));
};

/**
 * 酷狗「推荐卡」（youth/v1/song/single_card_recommend）的歌曲，以及听歌排行（user listen）的行。
 * 字段与日推不同：标题在 `ori_audio_name`（+ 后缀），歌手在 `authors[]`，歌曲本体在 `audio_info`
 * （顶层 `hash` 是点评条目的文件，不是歌曲；`mixsongid` / `album_audio_id` 与 `audio_info` 对应），
 * 专辑在 `album_info`。排行行没见过真数据，按同模块别的客户端读到的样子兼容：`name`（歌手 - 歌名）、`singername`、
 * `album_name`、`duration`（毫秒）、`image`。
 */
export function mapKugouCardRecommendation(raw: Row): Track | null {
  if (!raw) return null;
  const info: Row = raw.audio_info && typeof raw.audio_info === 'object' ? raw.audio_info : {};
  const hash = (text(info.hash) || text(info.hash_128) || text(raw.hash)).toUpperCase();
  const filename = text(raw.name || raw.filename);
  const [filenameArtist, ...filenameTitle] = filename.split(' - ');
  const suffix = text(raw.suffix_audio_name);
  const base = text(raw.ori_audio_name) || text(raw.songname) || (filenameTitle.length ? filenameTitle.join(' - ') : filename);
  const title = suffix && !base.includes(suffix) ? `${base} ${suffix}` : base;
  const authors = Array.isArray(raw.authors) ? raw.authors.map(author => text(author?.author_name)).filter(Boolean) : [];
  const split = (value: unknown) => text(value).split(/[、,，]/).map(part => part.trim()).filter(Boolean);
  const artists = authors.length ? authors : split(raw.author_name || raw.singername || (filenameTitle.length ? filenameArtist : ''));
  const album: Row = raw.album_info && typeof raw.album_info === 'object' ? raw.album_info : {};
  const milliseconds = number(info.timelength_128) || number(info.timelength) || number(raw.duration);
  const seconds = milliseconds > 10000 ? Math.round(milliseconds / 1000) : milliseconds;
  const track = mapKugouMobileTrack({
    hash, songname: title, singername: artists.join(','), album_name: text(album.album_name || raw.album_name), album_id: album.album_id ?? raw.album_id,
    imgurl: kugouCover(album.sizable_cover, info.trans_param?.union_cover, raw.sizable_cover, raw.image), duration: seconds,
  });
  if (!track) return null;
  return { ...track, extra: { ...track.extra, mixSongId: raw.mixsongid, albumAudioId: raw.album_audio_id,
    hqHash: text(info.hash_320), sqHash: text(info.hash_flac), privilege: number(info.privilege), ...isrcFrom(raw) } };
}

/**
 * 汽水车机推荐流（`/feed/song-tab/`）的曲目：外层是 `entity.media.track_entity`，目录信息在 `base_info`（id、name、duration_ms）、
 * `related_info`（artist_links、album_link）和 `display_info.cover_url`。64 位 id 一律当文字。只取目录字段，不碰 `player_info`。
 * 没有 artist_links 时退回词曲作者名单（与 Folia 的汽水规范化一致）。
 */
export function mapQishuiRecommendation(raw: Row): Track | null {
  const entity: Row = raw?.track_entity || raw?.entity?.media?.track_entity || raw?.entity?.track || raw?.track || raw;
  const base: Row = entity?.base_info ?? {};
  const id = String(base.id ?? entity?.id ?? '');
  const title = text(base.name);
  if (!/^\d+$/.test(id) || !title) return null;
  const names = (rows: unknown) => (Array.isArray(rows) ? rows : []).map(row => text(row?.name)).filter(Boolean);
  const artists = names(entity.related_info?.artist_links);
  const credited = artists.length ? artists : names(base.song_maker_team?.composers);
  const cover = qishuiCoverUrl(entity.display_info?.cover_url);
  const milliseconds = number(base.duration_ms);
  return {
    id: `qishui:${id}`, title, artist: credited.join(' / ') || '未知歌手', artists: credited,
    album: text(entity.related_info?.album_link?.name), cover: safeCover(cover),
    ...(safeCover(cover) ? { coverInfo: { url: safeCover(cover), verified: false } } : {}),
    duration: Math.round(milliseconds / 1000), platform: 'qishui', sourceId: id, originalUrl: '', fallbackUrl: '',
  };
}
