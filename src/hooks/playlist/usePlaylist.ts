import { useCallback, useRef, useState } from 'react';
import { audioPlayer } from '../../lib/audio/AudioPlayer';
import { libraryService } from '../../lib/library';
import type { Track } from '../../lib/catalog';
import type { PlaylistMeta } from '../../lib/playlistTypes';
import { getStartupSessionMeta } from '../../lib/session';

export type { PlaylistMeta };

/**
 * 歌单生命周期 / 播放队列（docs/project/ARCHITECTURE.md §2）：
 * 当前歌单身份 + 队列播放入口；歌曲数据来自 LibraryService（不持有 songs）。
 */
export function usePlaylist() {
  // 刷新后从会话记忆缓存读取歌单身份（不重复 parse 89 万字符）：列表里的「当前」标记、点它直接进详情都靠它
  const [currentPlaylist, setCurrentPlaylist] = useState<PlaylistMeta | null>(() => getStartupSessionMeta().playlist);
  const songsRef = useRef<Track[]>([]);
  songsRef.current = libraryService.getState().songs;

  // null = 当前曲库不属于任何平台歌单（本地文件夹）：清掉歌单身份，免得刷新后把旧歌单标成「当前」
  const setCurrent = useCallback((meta: PlaylistMeta | null) => setCurrentPlaylist(meta), []);

  const playFromList = useCallback((index: number) => {
    const song = songsRef.current[index];
    if (song) audioPlayer.playSong(song, songsRef.current);
  }, []);

  const playFromStart = useCallback(() => {
    const list = songsRef.current;
    if (list.length) audioPlayer.playSong(list[0]!, list);
  }, []);

  const insertNext = useCallback((track: Track) => {
    audioPlayer.insertNext(track);
  }, []);

  return { currentPlaylist, setCurrent, playFromList, playFromStart, insertNext };
}
