const { contextBridge, ipcRenderer } = require('electron');

const shellConfig = (() => {
  try {
    return ipcRenderer.sendSync('nebula:shell-config') || { nativeShell: false, platform: process.platform };
  } catch {
    return { nativeShell: false, platform: process.platform };
  }
})();

const sub = (channel, callback) => {
  const listener = (_event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

/** 渲染进程唯一入口：所有能力经 IPC 走主进程，Node 能力不暴露给页面。 */
contextBridge.exposeInMainWorld('nebulaAPI', {
  nativeShell: shellConfig.nativeShell === true,
  platform: typeof shellConfig.platform === 'string' ? shellConfig.platform : process.platform,
  windowState: () => ipcRenderer.invoke('nebula:window:state'),
  onWindowState: (cb) => sub('nebula:window:state-changed', cb),
  windowMinimize: () => ipcRenderer.send('nebula:window:minimize'),
  windowToggleMaximize: () => ipcRenderer.send('nebula:window:toggle-maximize'),
  windowClose: () => ipcRenderer.send('nebula:window:close'),
  setWindowButtonVisibility: (visible) => ipcRenderer.send('nebula:window:traffic-lights', visible === true),
  getShellSettings: () => ipcRenderer.invoke('nebula:shell-settings:get'),
  setShellSettings: (patch) => ipcRenderer.invoke('nebula:shell-settings:set', patch),
  onShellSettingsChanged: (cb) => sub('nebula:shell-settings:changed', cb),
  trayGetState: () => ipcRenderer.invoke('nebula:tray:get-state'),
  onTrayState: (cb) => sub('nebula:tray:state', cb),
  onTrayVisibility: (cb) => sub('nebula:tray:visibility', cb),
  trayAction: (action) => ipcRenderer.send('nebula:tray:action', action),
  trayResize: (height) => ipcRenderer.send('nebula:tray:resize', height),
  importPlaylist: (url) => ipcRenderer.invoke('nebula:import-playlist', { url }),
  resolveSong: (track, quality, options) => ipcRenderer.invoke('nebula:resolve-song', { track, quality, ...options }),
  songSources: (track) => ipcRenderer.invoke('nebula:song-sources', { track }),
  resolveOnPlatform: (track, platform, quality, options) => ipcRenderer.invoke('nebula:resolve-on-platform', { track, platform, quality, ...options }),
  cancelResolve: (requestId) => ipcRenderer.invoke('nebula:cancel-resolve', { requestId }),
  songQualities: (track) => ipcRenderer.invoke('nebula:song-qualities', { track }),
  fallbackSong: (track) => ipcRenderer.invoke('nebula:fallback-song', { track }),
  fetchLyric: (track, options) => ipcRenderer.invoke('nebula:lyric', { track, ...options }),
  lyricVersions: (track, options) => ipcRenderer.invoke('nebula:lyric-versions', { track, ...options }),
  chooseLyric: (track, choice) => ipcRenderer.invoke('nebula:lyric-choose', { track, ...choice }),
  fetchComments: (track, page) => ipcRenderer.invoke('nebula:comments', { track, page }),
  coverInfo: (track) => ipcRenderer.invoke('nebula:cover-info', { track }),
  songDetail: (track, opts) => ipcRenderer.invoke('nebula:song-detail', { track, withCredits: !!opts?.withCredits }),
  artistInfo: (platform, artistId) => ipcRenderer.invoke('nebula:artist-info', { platform, artistId }),
  artistSongs: (platform, artistId) => ipcRenderer.invoke('nebula:artist-songs', { platform, artistId }),
  artistSongsAll: (platform, artistId) => ipcRenderer.invoke('nebula:artist-songs-all', { platform, artistId }),
  artistAlbums: (platform, artistId) => ipcRenderer.invoke('nebula:artist-albums', { platform, artistId }),
  albumDetail: (platform, albumId, hint) => ipcRenderer.invoke('nebula:album-detail', { platform, albumId, albumName: hint?.name, artistName: hint?.artist }),
  searchSongs: (keyword, pageSize) => ipcRenderer.invoke('nebula:search-songs', { keyword, pageSize }),
  searchArtists: (keyword, pageSize) => ipcRenderer.invoke('nebula:search-artists', { keyword, pageSize }),
  resolveArtistByName: (name) => ipcRenderer.invoke('nebula:resolve-artist-by-name', { name }),
  resolveAlbumByTitle: (title, artist) => ipcRenderer.invoke('nebula:resolve-album-by-title', { title, artist }),
  loginQr: () => ipcRenderer.invoke('nebula:login:qr'),
  loginPoll: (unikey) => ipcRenderer.invoke('nebula:login:poll', { unikey }),
  loginPlatforms: () => ipcRenderer.invoke('nebula:login:platforms'),
  loginQrFor: (platform) => ipcRenderer.invoke('nebula:login:qr-platform', { platform }),
  loginPollFor: (platform, unikey) => ipcRenderer.invoke('nebula:login:poll-platform', { platform, unikey }),
  loginAccount: (platform) => ipcRenderer.invoke('nebula:login:account', { platform }),
  loginPlaylists: (platform) => ipcRenderer.invoke('nebula:login:playlists', { platform }),
  importPlaylistId: (platform, id) => ipcRenderer.invoke('nebula:import-playlist-id', { platform, id }),
  recommendEnabled: () => ipcRenderer.invoke('nebula:recommend:enabled'),
  recommendSetEnabled: (enabled) => ipcRenderer.invoke('nebula:recommend:set-enabled', { enabled }),
  recommendConstellation: (source) => ipcRenderer.invoke('nebula:recommend:constellation', { source }),
  recommendFlowOpen: (source, options) => ipcRenderer.invoke('nebula:recommend:flow-open', { source, options }),
  recommendFlowScenes: (source) => ipcRenderer.invoke('nebula:recommend:flow-scenes', { source }),
  recommendFlowPeek: (id) => ipcRenderer.invoke('nebula:recommend:flow-peek', { id }),
  recommendFlowFill: (id) => ipcRenderer.invoke('nebula:recommend:flow-fill', { id }),
  recommendFlowTake: (id) => ipcRenderer.invoke('nebula:recommend:flow-take', { id }),
  recommendFlowPlayed: (id, trackId) => ipcRenderer.invoke('nebula:recommend:flow-played', { id, trackId }),
  recommendFlowFeedback: (id, trackId, action) => ipcRenderer.invoke('nebula:recommend:flow-feedback', { id, trackId, action }),
  recommendFlowClose: (id) => ipcRenderer.invoke('nebula:recommend:flow-close', { id }),
  recommendFlowRecent: () => ipcRenderer.invoke('nebula:recommend:flow-recent'),
  mergedList: () => ipcRenderer.invoke('nebula:merged:list'),
  mergedGet: (id) => ipcRenderer.invoke('nebula:merged:get', { id }),
  mergedCreate: (payload) => ipcRenderer.invoke('nebula:merged:create', payload),
  mergedRefresh: (id, accounts) => ipcRenderer.invoke('nebula:merged:refresh', { id, accounts }),
  mergedRename: (id, name) => ipcRenderer.invoke('nebula:merged:rename', { id, name }),
  mergedDelete: (id) => ipcRenderer.invoke('nebula:merged:delete', { id }),
  spotifyLoginStart: () => ipcRenderer.invoke('nebula:login:spotify:start'),
  spotifyLoginStatus: () => ipcRenderer.invoke('nebula:login:spotify:status'),
  qqLoginWindow: () => ipcRenderer.invoke('nebula:login:qq:window'),
  kugouLoginWindow: () => ipcRenderer.invoke('nebula:login:kugou:window'),
  kuwoLoginWindow: () => ipcRenderer.invoke('nebula:login:kuwo:window'),
  applemusicLoginWindow: () => ipcRenderer.invoke('nebula:login:applemusic:window'),
  qishuiCarLoginQr: () => ipcRenderer.invoke('nebula:login:qishui-car:qr'),
  qishuiCarLoginPoll: (unikey) => ipcRenderer.invoke('nebula:login:qishui-car:poll', { unikey }),
  qishuiCarLoginStatus: () => ipcRenderer.invoke('nebula:login:qishui-car:status'),
  qishuiCarLogout: () => ipcRenderer.invoke('nebula:login:qishui-car:logout'),
  openLocalDirectory: () => ipcRenderer.invoke('nebula:open-local-directory'),
  openExternal: (url) => ipcRenderer.invoke('nebula:open-external', { url }),
  appVersion: () => ipcRenderer.invoke('nebula:app-version'),
  // 播放状态报给主进程（任务栏缩略图按钮与托盘菜单共用）、主进程转来的控制命令（prev / toggle / next），由 lib/audio/mediaSession.ts 调用
  reportPlayback: (state) =>
    ipcRenderer.send('nebula:playback-state', {
      hasSong: state?.hasSong === true,
      playing: state?.playing === true,
      title: typeof state?.title === 'string' ? state.title : '',
      artist: typeof state?.artist === 'string' ? state.artist : '',
      cover: typeof state?.cover === 'string' ? state.cover : '',
    }),
  onMediaCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('nebula:media-command', listener);
    return () => ipcRenderer.removeListener('nebula:media-command', listener);
  },
  updateState: () => ipcRenderer.invoke('nebula:update:state'),
  onUpdateState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('nebula:update:changed', listener);
    return () => ipcRenderer.removeListener('nebula:update:changed', listener);
  },
  updateCheck: () => ipcRenderer.invoke('nebula:update:check'),
  updateInstall: () => ipcRenderer.invoke('nebula:update:install'),
  updateOpenDownload: () => ipcRenderer.invoke('nebula:update:open-download'),
  wallpaperList: () => ipcRenderer.invoke('nebula:wallpaper:list'),
  wallpaperSet: (id) => ipcRenderer.invoke('nebula:wallpaper:set', { id }),
  wallpaperSaveClip: (id, data) => ipcRenderer.invoke('nebula:wallpaper:save-clip', { id, data }),
  wallpaperLoopbackSource: () => ipcRenderer.invoke('nebula:wallpaper:loopback-source'),
  wallpaperSceneRecipe: (id) => ipcRenderer.invoke('nebula:wallpaper:scene-recipe', { id }),
  wallpaperSaveStill: (id, data) => ipcRenderer.invoke('nebula:wallpaper:save-still', { id, data }),
  wallpaperLiveStop: (id) => ipcRenderer.invoke('nebula:wallpaper:live-stop', { id }),
  onSheetOpen: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('nebula:sheet:open', listener);
    return () => ipcRenderer.removeListener('nebula:sheet:open', listener);
  },
  onSheetClosed: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('nebula:sheet:closed', listener);
    return () => ipcRenderer.removeListener('nebula:sheet:closed', listener);
  },
  sheetBounds: (payload) => ipcRenderer.send('nebula:sheet:bounds', payload),
  sheetClose: (id) => ipcRenderer.send('nebula:sheet:close', { id }),
  setCookie: (platform, cookie, token, nickname) =>
    ipcRenderer.invoke('nebula:cookie:set', { platform, cookie, token, nickname }),
  getCookie: (platform) => ipcRenderer.invoke('nebula:cookie:get', { platform }),
  clearCookie: (platform) => ipcRenderer.invoke('nebula:cookie:clear', { platform }),
});
