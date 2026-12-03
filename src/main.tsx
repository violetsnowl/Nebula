import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { TrayMenuApp } from './components/TrayMenuApp';
import { PlaybackProvider } from './hooks/playback/PlaybackContext';
import './styles.css';
import { loadBundledFonts } from './lib/fonts';
import { installMediaSession } from './lib/audio/mediaSession';

const isTrayMenu = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tray') === '1';

if (isTrayMenu) {
  document.documentElement.toggleAttribute('data-tray-menu', true);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <TrayMenuApp />
    </React.StrictMode>,
  );
} else {
  if (typeof window !== 'undefined' && window.nebulaAPI?.nativeShell) {
    document.documentElement.toggleAttribute('data-native-shell', true);
  }
  // 打包的拉丁 / 韩文字体（public/fonts）：在渲染之前挂上，歌词引擎在字体到位后会重新量字宽
  loadBundledFonts();
  // 系统媒体控制（音量浮窗、锁屏、媒体键）接到同一个播放器
  installMediaSession();

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <PlaybackProvider>
        <App />
      </PlaybackProvider>
    </React.StrictMode>,
  );
}
