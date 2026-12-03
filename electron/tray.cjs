// 系统托盘与自绘玻璃托盘菜单（U2 / U3，specs: lyrae-titlebar-tray-spec.md §B / §C）。
// 纯定位、状态、配置逻辑全部拆成独立导出，不依赖 electron，供 scripts/native-regression.cjs 单测。
const fs = require('fs');
const path = require('path');

const CARD_WIDTH = 256;
const OUTER_MARGIN = 16;
const WORKAREA_GAP = 8;
const DEFAULT_CARD_HEIGHT = 188;

function defaultShellSettings() {
  return { closeToTray: true, openAtLogin: false, closeNotified: false };
}

function normalizeShellSettings(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    closeToTray: obj.closeToTray !== false,
    openAtLogin: obj.openAtLogin === true,
    closeNotified: obj.closeNotified === true,
  };
}

function loadShellSettings(filePath) {
  try {
    return normalizeShellSettings(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch {
    return defaultShellSettings();
  }
}

function saveShellSettings(filePath, patch, current = defaultShellSettings()) {
  const next = normalizeShellSettings({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2));
  } catch {
    /* 写盘失败不阻断运行 */
  }
  return next;
}

/** 托盘悬停提示文字：无歌为 Lyrae，有歌为「歌名 — 歌手」。 */
function trayTooltipOf(state) {
  const title = typeof state?.title === 'string' ? state.title.trim() : '';
  const artist = typeof state?.artist === 'string' ? state.artist.trim() : '';
  if (!state?.hasSong || !title) return 'Lyrae';
  return artist ? `${title} — ${artist}` : title;
}

/**
 * 判断任务栏贴屏幕哪条边（top / bottom / left / right）。
 * 优先比较 display.bounds 与 display.workArea；任务栏自动隐藏（bounds === workArea）时，看锚点离 workArea 哪条边最近。
 */
function detectTaskbarEdge({ bounds, workArea, anchor }) {
  const wa = workArea || { x: 0, y: 0, width: 1280, height: 800 };
  const b = bounds || wa;
  const insets = [
    { edge: 'bottom', val: b.y + b.height - (wa.y + wa.height) },
    { edge: 'top', val: wa.y - b.y },
    { edge: 'right', val: b.x + b.width - (wa.x + wa.width) },
    { edge: 'left', val: wa.x - b.x },
  ];
  let best = insets[0];
  for (const item of insets) if (item.val > best.val) best = item;
  if (best.val > 0) return best.edge;

  const ax = Number.isFinite(anchor?.x) ? anchor.x : wa.x + wa.width - 60;
  const ay = Number.isFinite(anchor?.y) ? anchor.y : wa.y + wa.height - 16;
  const dists = [
    { edge: 'bottom', d: Math.abs(wa.y + wa.height - ay) },
    { edge: 'top', d: Math.abs(ay - wa.y) },
    { edge: 'left', d: Math.abs(ax - wa.x) },
    { edge: 'right', d: Math.abs(wa.x + wa.width - ax) },
  ];
  let closest = dists[0];
  for (const item of dists) if (item.d < closest.d) closest = item;
  return closest.edge;
}

const clamp = (v, min, max) => (max < min ? min : Math.min(max, Math.max(min, v)));

/**
 * 计算托盘菜单窗口（含四周 16px 透明阴影边距）的位置与尺寸（specs §B4/B5）：
 * - 锚点取 tray.getBounds() 中心；全 0 时（Win11 折叠托盘区等）退回 cursor；
 * - 可见卡片宽 256px，贴对应 workArea 内沿缩进 8px，另一轴以锚点为中心，再夹在 workArea 内（四周 ≥ 8px）。
 */
function computeTrayMenuBounds({
  bounds,
  workArea,
  trayBounds,
  cursor,
  cardWidth = CARD_WIDTH,
  cardHeight = DEFAULT_CARD_HEIGHT,
  margin = OUTER_MARGIN,
  gap = WORKAREA_GAP,
}) {
  const wa = workArea || { x: 0, y: 0, width: 1280, height: 800 };
  const hasTrayRect = !!(trayBounds && (trayBounds.width > 0 || trayBounds.height > 0));
  const ax = hasTrayRect ? trayBounds.x + trayBounds.width / 2 : Number.isFinite(cursor?.x) ? cursor.x : wa.x + wa.width - 48;
  const ay = hasTrayRect ? trayBounds.y + trayBounds.height / 2 : Number.isFinite(cursor?.y) ? cursor.y : wa.y + wa.height - 16;
  const edge = detectTaskbarEdge({ bounds, workArea: wa, anchor: { x: ax, y: ay } });

  let cardX;
  let cardY;
  if (edge === 'top') {
    cardY = wa.y + gap;
    cardX = Math.round(ax - cardWidth / 2);
  } else if (edge === 'left') {
    cardX = wa.x + gap;
    cardY = Math.round(ay - cardHeight / 2);
  } else if (edge === 'right') {
    cardX = wa.x + wa.width - gap - cardWidth;
    cardY = Math.round(ay - cardHeight / 2);
  } else {
    cardY = wa.y + wa.height - gap - cardHeight;
    cardX = Math.round(ax - cardWidth / 2);
  }

  const maxX = wa.x + wa.width - gap - cardWidth;
  const maxY = wa.y + wa.height - gap - cardHeight;
  cardX = Math.round(clamp(cardX, wa.x + gap, maxX));
  cardY = Math.round(clamp(cardY, wa.y + gap, maxY));

  return {
    x: cardX - margin,
    y: cardY - margin,
    width: Math.round(cardWidth + margin * 2),
    height: Math.round(cardHeight + margin * 2),
    cardX,
    cardY,
    edge,
  };
}

function createTrayShell({
  Tray,
  BrowserWindow,
  screen,
  nativeImage,
  iconPath,
  preloadPath,
  loadMenuPage,
  isSafeMenuNavigation,
  getMainWindow,
  onCommand,
  onShowMain,
  onQuit,
  info = (m) => console.log(m),
  warn = (m) => console.warn(m),
  platform = process.platform,
}) {
  let tray = null;
  let menuWin = null;
  let menuLoaded = false;
  let menuLoadingPromise = null;
  let precreateTimer = null;
  let hideTimer = null;
  let isVisible = false;
  let lastBlurHideAt = 0;
  let lastEdge = 'bottom';
  let cardHeight = DEFAULT_CARD_HEIGHT;
  let playback = { hasSong: false, playing: false, title: '', artist: '', cover: '' };

  if (platform !== 'darwin' && Tray && nativeImage) {
    try {
      const img = nativeImage.createFromPath(iconPath);
      if (img && !img.isEmpty()) {
        tray = new Tray(img);
        tray.setToolTip('Lyrae');
        tray.on('click', () => {
          hideMenu('immediate');
          onShowMain();
        });
        tray.on('double-click', () => {
          hideMenu('immediate');
          onShowMain();
        });
        tray.on('right-click', () => {
          if (isVisible) {
            hideMenu('toggle');
            return;
          }
          // 点击托盘图标时焦点离开菜单窗，blur 会先于 right-click 到 20–100ms
          if (Date.now() - lastBlurHideAt < 250) return;
          void showMenu();
        });
        info('[托盘] 已创建系统托盘图标');
      } else {
        warn('[托盘] 图标为空，降级为无托盘');
      }
    } catch (err) {
      tray = null;
      warn(`[托盘] 创建失败，降级为直接退出：${err instanceof Error ? err.message : ''}`);
    }
  }

  async function ensureMenuWindow() {
    if (menuWin && !menuWin.isDestroyed()) {
      if (!menuLoaded && menuLoadingPromise) await menuLoadingPromise;
      return menuWin;
    }
    menuWin = new BrowserWindow({
      width: CARD_WIDTH + OUTER_MARGIN * 2,
      height: cardHeight + OUTER_MARGIN * 2,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
      },
    });
    try {
      menuWin.setAlwaysOnTop(true, 'pop-up-menu');
    } catch {
      /* ignore */
    }
    menuWin.webContents.on('will-navigate', (event) => {
      if (!isSafeMenuNavigation?.(event.url)) event.preventDefault();
    });
    menuWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    menuWin.on('blur', () => {
      if (!isVisible) return;
      lastBlurHideAt = Date.now();
      hideMenu('blur');
    });
    menuWin.on('closed', () => {
      menuWin = null;
      menuLoaded = false;
      menuLoadingPromise = null;
      isVisible = false;
    });

    menuLoadingPromise = Promise.resolve(loadMenuPage(menuWin))
      .then(() => {
        menuLoaded = true;
        if (menuWin && !menuWin.isDestroyed()) menuWin.webContents.send('nebula:tray:state', playback);
      })
      .catch((err) => {
        warn(`[托盘菜单] 页面加载失败：${err instanceof Error ? err.message : ''}`);
      });
    await menuLoadingPromise;
    return menuWin;
  }

  function schedulePrecreate(delayMs = 10000) {
    if (!tray || precreateTimer) return;
    precreateTimer = setTimeout(() => {
      precreateTimer = null;
      if (!menuWin && tray) void ensureMenuWindow();
    }, delayMs);
    precreateTimer.unref?.();
  }

  function layoutBounds() {
    let tb = null;
    try {
      tb = tray?.getBounds?.() || null;
    } catch {
      tb = null;
    }
    const cursor = screen.getCursorScreenPoint();
    const hasTrayRect = !!(tb && (tb.width > 0 || tb.height > 0));
    const refPoint = hasTrayRect ? { x: Math.round(tb.x + tb.width / 2), y: Math.round(tb.y + tb.height / 2) } : cursor;
    const disp = screen.getDisplayNearestPoint(refPoint) || screen.getPrimaryDisplay();
    return computeTrayMenuBounds({
      bounds: disp.bounds,
      workArea: disp.workArea,
      trayBounds: tb,
      cursor,
      cardHeight,
    });
  }

  async function showMenu() {
    if (!tray) return false;
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    const win = await ensureMenuWindow();
    if (!win || win.isDestroyed()) return false;
    const b = layoutBounds();
    lastEdge = b.edge;
    win.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
    win.webContents.send('nebula:tray:state', playback);
    win.webContents.send('nebula:tray:visibility', { visible: true, edge: b.edge });
    win.show();
    win.focus();
    isVisible = true;
    return true;
  }

  function hideMenu(reason = 'blur') {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (!menuWin || menuWin.isDestroyed()) {
      isVisible = false;
      return;
    }
    isVisible = false;
    if (reason === 'immediate') {
      menuWin.hide();
      return;
    }
    menuWin.webContents.send('nebula:tray:visibility', { visible: false, edge: lastEdge });
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (menuWin && !menuWin.isDestroyed() && !isVisible) menuWin.hide();
    }, 100);
  }

  function setCardHeight(nextH) {
    const h = Math.max(80, Math.min(480, Math.round(Number(nextH) || DEFAULT_CARD_HEIGHT)));
    if (h === cardHeight) return;
    cardHeight = h;
    if (menuWin && !menuWin.isDestroyed() && isVisible) {
      const b = layoutBounds();
      menuWin.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
    }
  }

  function updatePlayback(next) {
    playback = {
      hasSong: next?.hasSong === true,
      playing: next?.playing === true,
      title: typeof next?.title === 'string' ? next.title : '',
      artist: typeof next?.artist === 'string' ? next.artist : '',
      cover: typeof next?.cover === 'string' ? next.cover : '',
    };
    if (tray) {
      try {
        tray.setToolTip(trayTooltipOf(playback));
      } catch {
        /* ignore */
      }
    }
    if (menuWin && !menuWin.isDestroyed()) menuWin.webContents.send('nebula:tray:state', playback);
  }

  function handleAction(action) {
    if (action === 'prev' || action === 'toggle' || action === 'next' || action === 'play' || action === 'pause') {
      onCommand?.(action);
    } else if (action === 'show-main') {
      hideMenu('immediate');
      onShowMain?.();
    } else if (action === 'quit') {
      hideMenu('immediate');
      onQuit?.();
    } else if (action === 'close-menu') {
      hideMenu('esc');
    }
  }

  function dispose() {
    if (precreateTimer) {
      clearTimeout(precreateTimer);
      precreateTimer = null;
    }
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (menuWin && !menuWin.isDestroyed()) {
      menuWin.destroy();
      menuWin = null;
    }
    if (tray) {
      try {
        tray.destroy();
      } catch {
        /* ignore */
      }
      tray = null;
    }
  }

  return {
    get hasTray() {
      return !!tray;
    },
    isMenuVisible: () => isVisible,
    isMenuSender: (contents) => !!menuWin && !menuWin.isDestroyed() && contents === menuWin.webContents,
    getMainWindow,
    ensureMenuWindow,
    schedulePrecreate,
    showMenu,
    hideMenu,
    setCardHeight,
    updatePlayback,
    getPlaybackState: () => ({ ...playback }),
    handleAction,
    dispose,
  };
}

module.exports = {
  CARD_WIDTH,
  OUTER_MARGIN,
  WORKAREA_GAP,
  defaultShellSettings,
  normalizeShellSettings,
  loadShellSettings,
  saveShellSettings,
  trayTooltipOf,
  detectTaskbarEdge,
  computeTrayMenuBounds,
  createTrayShell,
};
