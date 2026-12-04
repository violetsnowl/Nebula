const { app, BrowserWindow, WebContentsView, session, ipcMain, shell, dialog, protocol, screen, desktopCapturer, Menu, nativeImage, Tray, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { pathToFileURL } = require('url');
const { createSheetHost } = require('./embeddedSheet.cjs');
const { createAppleMusicEngine } = require('./appleMusicEngine.cjs');
const { resolveUserDataDir, testUserDataDirOf, testNativeShellOf } = require('./userDataLocation.cjs');
const { createUpdater } = require('./updater.cjs');
const { createFileLogger, mirrorConsole } = require('./logger.cjs');
const { createThumbar } = require('./thumbar.cjs');
const { createTrayShell, loadShellSettings, saveShellSettings, defaultShellSettings } = require('./tray.cjs');
const {
  isAllowedExternalUrl,
  describeUrl,
  resolveDevUrl,
  isAppNavigation,
  classifyShortcut,
  createCrashGuard,
} = require('./securityPolicy.cjs');

// 应用身份（E2，仅 Windows）：必须与 electron-builder 的 appId（build/electron-builder.config.cjs）一致，
// 安装包建的开始菜单快捷方式带的就是这个 ID，通知、系统媒体浮窗、任务栏分组显示的才是 Lyrae 和我们的图标。
// 开发版也设同一个：开发版没有快捷方式，系统媒体浮窗里应用名会直接显示这个 ID，任务栏仍按窗口图标分组；
// 开发版和安装版同时开着时任务栏会并成一组，不影响功能。
const APP_USER_MODEL_ID = 'top.lyrae.app';
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);

// 用户数据目录固定为 <appData>/Lyrae，首次启动从旧的 music-nebula 搬过来（见 userDataLocation.cjs）。
// 已经有人显式指定过数据目录时尊重它，不搬也不改：命令行 --user-data-dir（资料副本测试），
// 或测试启动器在 require 本文件之前 app.setPath('userData', …)（electron-regression、perf-launch）。
// 否则测试会把真实的 %APPDATA%\music-nebula 搬走。
//
// 测试包例外：打包脚本用 --test-user-data-dir 打出来的测试包，package.json 里带 lyraeTestUserDataDir，
// 直接用它、跳过上面所有判断，并且优先于命令行的 --user-data-dir。理由：整包更新完成后，安装器经资源管理器
// 拉起新版，命令行开关和环境变量都会丢，本机验收更新时只能靠写进包里的目录，新进程才不会落到真实资料上。
// 正式包的 package.json 绝没有这个字段（打包脚本断言）。
const pkgJson = require('../package.json');
const testUserDataDir = testUserDataDirOf(pkgJson);
// 自绘窗口栏与托盘外壳（#405 用户验收后默认开启）。开发版可用 LYRAE_NATIVE_SHELL=0 临时关掉，对照旧的系统窗口栏；
// 正式包不认这个环境变量。testNativeShellOf 保留给旧测试包。
const testNativeShell = testNativeShellOf(pkgJson);
const NATIVE_SHELL = testNativeShell || app.isPackaged || process.env.LYRAE_NATIVE_SHELL !== '0';
const START_HIDDEN = NATIVE_SHELL && process.argv.includes('--hidden');
if (testUserDataDir) {
  app.setPath('userData', testUserDataDir);
  console.log(`[数据目录] 测试包，固定使用 ${testUserDataDir}`);
} else {
  const userDataIsDefault =
    path.resolve(app.getPath('userData')) === path.resolve(app.getPath('appData'), app.getName());
  if (!app.commandLine.hasSwitch('user-data-dir') && userDataIsDefault) {
    const loc = resolveUserDataDir(app.getPath('appData'), (msg) => console.log(`[数据目录] ${msg}`));
    app.setPath('userData', loc.dir);
  }
}

// 单实例锁：锁跟 userData 目录绑定（Windows 上在该目录里建锁），所以必须在上面确定 userData 之后拿；
// 也必须在加载后端、起任何本地服务之前。拿不到锁说明同一份资料已经有一个天琴在跑，
// 第二个进程立刻退出，不建窗口、不起服务（顶层 return：CommonJS 模块允许）。
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

// 日志文件（E10）：必须在 userData 确定、拿到单实例锁之后；从这里起 console.log / info / warn / error 同时写
// <userData>/logs/main.log（5MB 轮转、保留 3 份、写入前脱敏，见 logger.cjs）。
const logger = createFileLogger({ dir: path.join(app.getPath('userData'), 'logs'), name: 'main.log' });
mirrorConsole(logger);
process.on('uncaughtExceptionMonitor', (err, origin) => logger.write('ERROR', `[主进程] 未捕获异常（${origin}）：${err && err.stack ? err.stack : err}`));
console.log(
  `[启动] Lyrae ${app.getVersion()} electron=${process.versions.electron} ${process.platform}-${process.arch} packaged=${app.isPackaged} userData=${app.getPath('userData')}`,
);

// 后端统一出口（esbuild 打包产物，见 package.json build:main）
const {
  registerIpcHandlers,
  RecommendationSnapshots,
  RecommendationFlow,
  createConstellationReader,
  createFlowProviders,
  CookieStore,
  setCookieDataDir,
  HttpClient,
  createAdapters,
  SongResolver,
  LyricService,
  AmllLyrics,
  AppleMusicLyrics,
  NeteaseLogin,
  QqLogin,
  KugouLogin,
  QishuiLogin,
  KuwoLogin,
  BodianLogin,
  YtmusicLogin,
  revokeYtmusicToken,
  AppleMusicLogin,
  QqRightsService,
  QqRenewService,
  qqSession,
  createQishuiLoginAdapter,
  createQishuiCarLogin,
  createKuwoLoginAdapter,
  createAppleMusicLoginAdapter,
  AudioProxy,
  LyricCache,
  LyricOverrides,
  WallpaperLibrary,
  WallpaperEngineLive,
  MergedPlaylistStore,
  createFallbackPriorityProvider,
  probeAudioUrl,
  clearProbeCache,
  primeNcmApi,
  normalizeCookieHeader,
  validatePlatformCookie,
  SPOTIFY_CLIENT_ID,
  SPOTIFY_REDIRECT_PORT,
  SPOTIFY_SCOPES,
} = require('../dist-main/index.cjs');

// wallpaper:// 自定义协议（壁纸预览/媒体服务，支持 Range）
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'wallpaper',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
  // 网页壁纸：每张壁纸是自己的来源 wpweb://<id>（标准、安全来源，localStorage / 模块脚本可用），跑在沙箱 iframe 里
  {
    scheme: 'wpweb',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
// 开发服务器地址只在开发版生效；正式包忽略环境变量 VITE_DEV_SERVER_URL（见 securityPolicy.cjs）
const DEV_URL = resolveDevUrl(process.env, app.isPackaged);
/** 主窗口引用（供子窗口回传背景设置）。 */
let mainWindow = null;
/** 任务栏缩略图按钮（Windows；app ready 后创建，见 thumbar.cjs）。 */
let thumbar = null;
/** 托盘图标与托盘菜单窗口（NATIVE_SHELL 打开时创建，见 tray.cjs）。 */
let trayShell = null;
let shellSettings = defaultShellSettings();
let isQuitting = false;
const SHELL_SETTINGS_FILE = () => path.join(app.getPath('userData'), 'shell-settings.json');

function showMainWindow() {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.moveTop?.();
  win.focus();
}

// 又启动了一次天琴：把已有窗口恢复并拉到前面（第二个进程已在上面自己退出；藏在托盘里也同样拉起来）
app.on('second-instance', () => {
  showMainWindow();
});
/** 内嵌页面宿主：第三方登录页 / 验证页都显示在主窗口自己的弹窗里，不另开带系统标题栏的窗口。 */
const sheetHost = createSheetHost({ WebContentsView, ipcMain, getMainWindow: () => mainWindow });

/** 用户在系统浏览器里完成授权的最长等待时间。 */
const SPOTIFY_AUTH_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Spotify OAuth（PKCE）：本地回调端口收 code → 换 token 存 CookieStore。
 * 授权页在用户的默认系统浏览器里打开（Google 等第三方登录拒绝在 Electron 窗口 / 视图里登录，
 * 而且系统浏览器通常已经登录过 Spotify）；回调页在浏览器里显示结果，超时 10 分钟自动放弃。
 */
function createSpotifyOAuth(cookies) {
  let busy = false;
  return {
    status: () => !!cookies.get('spotify')?.cookies,
    start: () =>
      new Promise((resolve, reject) => {
        if (busy) return resolve(false);
        busy = true;
        const verifier = crypto.randomBytes(32).toString('base64url');
        const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
        // 桌面客户端 ID 只接受登记过的回调：http://127.0.0.1:5588/login
        const port = SPOTIFY_REDIRECT_PORT;
        const redirectUri = `http://127.0.0.1:${port}/login`;
        let exchanging = false;
        let settled = false;
        let timer = null;
        const finish = (ok, err) => {
          if (settled) return;
          settled = true;
          busy = false;
          clearTimeout(timer);
          server.close();
          // 浏览器的保持连接不再占着：回结果页的响应发完后（1 秒）强制收掉剩余连接
          server.closeIdleConnections?.();
          setTimeout(() => server.closeAllConnections?.(), 1000).unref?.();
          if (err) reject(err);
          else resolve(ok);
        };
        const page = (text) =>
          `<!doctype html><meta charset="utf-8"><title>Spotify 登录</title><p style="font-family:sans-serif;padding:24px">${text}</p>`;
        const server = http.createServer(async (req, res) => {
          const url = new URL(req.url, `http://127.0.0.1:${port}`);
          if (url.pathname !== '/login') {
            res.writeHead(404);
            res.end();
            return;
          }
          const code = url.searchParams.get('code');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (!code || exchanging) {
            res.end(page(code ? '正在完成 Spotify 登录，请稍候…' : '授权未完成，请回到 Lyrae 重试。'));
            if (!code) finish(false);
            return;
          }
          exchanging = true;
          // 令牌换回来以后才回结果页，浏览器里看到的和应用里的结果一致。
          try {
            const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                redirect_uri: redirectUri,
                client_id: SPOTIFY_CLIENT_ID,
                code_verifier: verifier,
              }).toString(),
            });
            const tok = await tokenRes.json();
            if (tok.access_token) {
              cookies.set('spotify', tok.access_token, tok.refresh_token ?? '', 'Spotify');
              res.end(page('Spotify 已授权，可以回到 Lyrae 了。'));
              finish(true);
            } else {
              console.warn('[Spotify] 换取令牌失败：', tok.error || tokenRes.status);
              res.end(page('授权未完成，请回到 Lyrae 重试。'));
              finish(false);
            }
          } catch (err) {
            console.warn('[Spotify] 换取令牌请求失败：', err instanceof Error ? err.message : '');
            res.end(page('授权未完成，请回到 Lyrae 重试。'));
            finish(false);
          }
        });
        server.on('error', (err) => {
          console.warn('[Spotify] 本地回调端口不可用：', err && err.code);
          finish(false);
        });
        server.listen(port, '127.0.0.1', () => {
          const authUrl =
            `https://accounts.spotify.com/authorize?client_id=${SPOTIFY_CLIENT_ID}` +
            `&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}` +
            `&scope=${encodeURIComponent(SPOTIFY_SCOPES)}` +
            `&code_challenge_method=S256&code_challenge=${challenge}`;
          timer = setTimeout(() => finish(false, new Error('授权超时，请重试')), SPOTIFY_AUTH_TIMEOUT_MS);
          Promise.resolve(shell.openExternal(authUrl)).catch((err) => {
            console.warn('[Spotify] 打开系统浏览器失败：', err instanceof Error ? err.message : '');
            finish(false);
          });
        });
      }),
  };
}

/**
 * QQ 音乐官方登录：旧版 ptqrshow 二维码接口已被 403 封禁（网易云 QR 不受影响），
 * 改用官方登录页（独立 partition）扫码，登录后自动读取该 partition 的 Cookie
 * 做 normalize + 校验（uin + 播放票据），成功即落库并关闭窗口。
 */
function createQqLoginWindow(cookies) {
  return new Promise(async (resolve) => {
    const partition = 'persist:qq-music-login';
    const ses = session.fromPartition(partition);
    // 关键修复：每次打开登录窗口前清空该分区的登录态，
    // 避免残留旧账号 Cookie 导致“自动登回旧账号”、无法换号登录。
    try {
      await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });
    } catch (err) {
      console.warn("[QQ登录] 清理旧登录态失败:");
    }
    const sheet = sheetHost.open({
      platform: 'qq',
      title: '登录 QQ 音乐',
      partition,
      url: 'https://y.qq.com/',
    });

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      resolve(result);
    };

    // 每 2s 读取一次 partition Cookie，出现 uin + 播放票据即视为登录成功
    const timer = setInterval(async () => {
      try {
        const list = await ses.cookies.get({});
        const raw = list.map((c) => `${c.name}=${c.value}`).join('; ');
        const normalized = normalizeCookieHeader(raw);
        const v = validatePlatformCookie('qq', normalized);
        if (v.ok) {
          cookies.set('qq', normalized, undefined, 'QQ 音乐');
          finish({ ok: true, message: 'QQ 音乐登录成功' });
          sheet.close('done');
        }
      } catch {
        /* keep polling */
      }
    }, 2000);

    // 成功路径已先 finish，之后的关闭事件不会再把它改成取消
    sheet.closed.then(() => finish({ ok: false, error: '登录窗口已关闭' }));
  });
}

function createKugouLoginWindow(cookies, kugouLogin) {
  return new Promise(async (resolve) => {
    const partition = 'persist:kugou-login';
    const ses = session.fromPartition(partition);
    try {
      await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });
    } catch (err) {
      console.warn("[酷狗登录] 清理旧登录态失败:");
    }
    const win = new BrowserWindow({
      width: 1000,
      height: 800,
      backgroundColor: '#0b0c16',
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    win.setTitle('酷狗音乐登录（官方页面）');
    win.loadURL('https://www.kugou.com/');

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      resolve(result);
    };

    // 方式1：监听 Set-Cookie 响应头，直接捕获登录 cookie
    const capturedCookies = new Map();
    ses.webRequest.onHeadersReceived({ urls: ['*://*.kugou.com/*'] }, (details, callback) => {
      const headers = details.responseHeaders || {};
      const setCookie = headers['set-cookie'] || headers['Set-Cookie'];
      if (setCookie && Array.isArray(setCookie)) {
        for (const sc of setCookie) {
          const name = sc.split('=')[0].trim();
          const value = sc.split('=')[1] ? sc.split('=')[1].split(';')[0].trim() : '';
          if (name && value) {
            capturedCookies.set(name, value);
          }
        }
        // 检查是否捕获到关键字段
        const hasKugooID = capturedCookies.has('KugooID');
        const hasT = capturedCookies.has('t');
        const hasKuGoo = capturedCookies.has('KuGoo');
        console.log("[酷狗登录] Set-Cookie 捕获:");

        if (hasKuGoo || (hasKugooID && hasT)) {
          console.log("[酷狗登录] 通过 Set-Cookie 检测到登录态!");
          doLoginSuccess();
        }
      }
      callback({ cancel: false, responseHeaders: details.responseHeaders });
    });

    // 方式2：定时轮询 cookie store（备用）
    let pollCount = 0;
    const timer = setInterval(async () => {
      try {
        pollCount++;
        const list = await ses.cookies.get({});
        if (pollCount % 5 === 0) {
          console.log("[main.cjs] 接口状态变化");
        }

        // 合并两种来源的 cookie
        const allNames = new Set([...list.map(c => c.name), ...capturedCookies.keys()]);

        if (allNames.has('KuGoo') || (allNames.has('KugooID') && allNames.has('t'))) {
          console.log("[酷狗登录] 通过轮询检测到登录态!");
          doLoginSuccess();
        }
      } catch (err) {
        console.warn("[酷狗登录] 轮询异常:");
      }
    }, 1500);

    async function doLoginSuccess() {
      // warmup 导航触发 token 签发
      try {
        await win.loadURL('https://www.kugou.com/newuc/user/uc/type=edit');
      } catch { /* ignore */ }
      await new Promise((r) => setTimeout(r, 2000));

      // 收集所有 cookie（session + captured 合并，captured 优先覆盖）
      const list = await ses.cookies.get({});
      const merged = new Map();
      for (const c of list) merged.set(c.name, c.value);
      for (const [k, v] of capturedCookies) merged.set(k, v);
      const finalRaw = Array.from(merged.entries())
        .map(([k, v]) => `${k}=${v}`).join('; ');



      console.log("[酷狗登录] 保存 cookie 字段:");
      console.log("[酷狗登录] finalRaw 长度:");
      console.log("[酷狗登录] 包含 KugooID:");
      cookies.set('kugou', finalRaw, undefined, '酷狗音乐');
      if (!win.isDestroyed()) win.close();
      finish({ ok: true, message: '酷狗音乐登录成功' });
    }

    win.on('closed', () => finish({ ok: false, error: '登录窗口已关闭' }));
  });
}

/**
 * 酷我官方登录：打开官网并自动弹出登录框（账号密码 / 短信 / QQ / 微信均可），
 * 轮询独立 partition 的 Cookie，userid + sid/websid 齐全即落库并关闭窗口。
 */
function createKuwoLoginWindow(cookies) {
  return new Promise(async (resolve) => {
    const partition = 'persist:kuwo-login';
    const ses = session.fromPartition(partition);
    // 每次打开前清空该分区的登录态，避免残留旧账号导致自动登回旧号。
    try {
      await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });
    } catch (err) {
      console.warn('[酷我登录] 清理旧登录态失败:');
    }
    const sheet = sheetHost.open({
      platform: 'kuwo',
      title: '登录 酷我音乐',
      partition,
      url: 'https://www.kuwo.cn/?login=open',
    });

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      resolve(result);
    };

    // 每 2s 读取一次 partition Cookie，userid + sid/websid 齐全即视为登录成功
    const timer = setInterval(async () => {
      try {
        const list = await ses.cookies.get({});
        const raw = list.map((c) => `${c.name}=${c.value}`).join('; ');
        const normalized = normalizeCookieHeader(raw);
        const v = validatePlatformCookie('kuwo', normalized);
        if (v.ok) {
          cookies.set('kuwo', normalized, undefined, '酷我音乐');
          finish({ ok: true, message: '酷我音乐登录成功' });
          sheet.close('done');
        }
      } catch {
        /* keep polling */
      }
    }, 2000);

    sheet.closed.then(() => finish({ ok: false, error: '登录窗口已关闭' }));
  });
}

/**
 * 主窗口的大小、位置、是否最大化随重开保留（2026-11-21，#220）：userData/window-state.json。
 * 上次的位置已经不在任何屏幕上（拔了副屏、改了分辨率）时只沿用大小、交给系统居中。
 */
const WINDOW_STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');
function readWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(WINDOW_STATE_FILE(), 'utf8'));
    const width = Math.max(1024, Math.round(Number(s.width) || 1440));
    const height = Math.max(700, Math.round(Number(s.height) || 900));
    const out = { width, height, maximized: s.maximized === true };
    if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
      const area = screen.getDisplayMatching({ x: s.x, y: s.y, width, height }).workArea;
      // 标题栏那一条（顶部 40px）至少有一半落在这块屏幕里，才认上次的位置
      const visibleW = Math.min(s.x + width, area.x + area.width) - Math.max(s.x, area.x);
      const titleIn = s.y >= area.y - 10 && s.y + 40 <= area.y + area.height;
      if (visibleW >= width / 2 && titleIn) Object.assign(out, { x: Math.round(s.x), y: Math.round(s.y) });
    }
    return out;
  } catch {
    return { width: 1440, height: 900, maximized: false };
  }
}
function trackWindowState(win) {
  let timer = null;
  const save = () => {
    timer = null;
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    try {
      fs.writeFileSync(WINDOW_STATE_FILE(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }));
    } catch {
      /* 写不进去就下次用默认值 */
    }
  };
  const later = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, later);
  win.on('close', () => {
    if (timer) clearTimeout(timer);
    save();
  });
}

// 应用图标：开发期直接读 build/ 下的资产（打包后由 electron-builder 写进可执行文件）
const APP_ICON = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

function notifyCloseToTray() {
  if (!shellSettings || shellSettings.closeNotified) return;
  shellSettings = saveShellSettings(SHELL_SETTINGS_FILE(), { closeNotified: true }, shellSettings);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nebula:shell-settings:changed', shellSettings);
  console.log('[托盘] 首次缩到托盘，提示用户可从托盘退出');
  try {
    if (Notification.isSupported()) {
      new Notification({
        title: 'Lyrae',
        body: 'Lyrae 还在后台播放，可以从托盘图标退出',
        ...(fs.existsSync(APP_ICON) ? { icon: APP_ICON } : {}),
      }).show();
    }
  } catch {
    /* 部分桌面通知服务不可用：忽略 */
  }
}

function windowStateOf(win) {
  if (!win || win.isDestroyed()) return { maximized: false, focused: true };
  return { maximized: win.isMaximized(), focused: win.isFocused() };
}

function createWindow() {
  const ws = readWindowState();
  const win = new BrowserWindow({
    width: ws.width,
    height: ws.height,
    ...(ws.x !== undefined ? { x: ws.x, y: ws.y } : {}),
    ...(fs.existsSync(APP_ICON) ? { icon: APP_ICON } : {}),
    show: !START_HIDDEN,
    ...(NATIVE_SHELL
      ? process.platform === 'darwin'
        ? { titleBarStyle: 'hiddenInset' }
        : { frame: false }
      : {}),
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0a0b15',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  mainWindow = win;
  let pendingMaximize = START_HIDDEN && ws.maximized;
  if (ws.maximized && !START_HIDDEN) win.maximize();
  win.on('show', () => {
    if (pendingMaximize) {
      pendingMaximize = false;
      win.maximize();
    }
  });
  trackWindowState(win);
  if (NATIVE_SHELL) {
    const pushWinState = () => {
      if (!win.isDestroyed()) win.webContents.send('nebula:window:state-changed', windowStateOf(win));
    };
    for (const ev of ['maximize', 'unmaximize', 'focus', 'blur']) win.on(ev, pushWinState);
    win.webContents.on('did-finish-load', pushWinState);
    win.on('close', (event) => {
      if (isQuitting) return;
      if (process.platform === 'darwin') {
        event.preventDefault();
        win.hide();
        return;
      }
      if (trayShell?.hasTray && shellSettings?.closeToTray) {
        event.preventDefault();
        win.hide();
        notifyCloseToTray();
      }
    });
  }
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
    // trayShell 的预建隐藏菜单窗会让 BrowserWindow.getAllWindows() 仍为 1，
    // 所以当主窗口真正被关掉（而非缩到托盘）时必须主动清掉托盘与菜单窗并退出。
    if (process.platform !== 'darwin' && (!NATIVE_SHELL || isQuitting || !trayShell?.hasTray || !shellSettings?.closeToTray)) {
      isQuitting = true;
      trayShell?.dispose();
      app.quit();
    }
  });
  // 任务栏缩略图按钮：窗口第一次画出来、每次重新显示、页面重载后都要再设一次（窗口没显示时系统会拒绝）
  // Windows 刚显示窗口时 Explorer 可能还没建好任务栏按钮，首次返回 false 时在 600ms / 1800ms 后补试一次
  const applyThumbar = () => {
    if (thumbar?.apply() === false) {
      for (const delay of [600, 1800]) {
        setTimeout(() => {
          if (!win.isDestroyed() && win.isVisible() && thumbar?.lastResult?.() !== true) thumbar.apply();
        }, delay).unref?.();
      }
    }
  };
  win.once('ready-to-show', applyThumbar);
  win.on('show', applyThumbar);
  win.webContents.on('did-finish-load', applyThumbar);

  if (DEV_URL) {
    win.loadURL(DEV_URL);
  } else {
    const indexHtml = path.join(__dirname, '../dist/index.html');
    if (fs.existsSync(indexHtml)) {
      win.loadFile(indexHtml);
    } else {
      win.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            '<div style="font-family:sans-serif;background:#0a0b15;color:#fff;height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px">' +
              '<h2>未找到构建产物 dist/index.html</h2>' +
              '<p>请先运行 <code>pnpm build:desktop</code> 后再启动 electron .</p>' +
              '</div>',
          ),
      );
    }
  }

  // 网页壁纸的 iframe 不许把自己导航到外部网址（沙箱已禁止弹窗与顶层跳转，这里补上框架自身跳转）
  win.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return;
    const from = event.frame?.url ?? '';
    if (from.startsWith('wpweb:') && !String(event.url).startsWith('wpweb:')) event.preventDefault();
  });

  // 渲染层的 console.warn / console.error（含未捕获异常）转一份到主进程日志；info / debug 不收
  win.webContents.on('console-message', (event) => {
    const level = event.level;
    if (level !== 'warning' && level !== 'error') return;
    const where = event.sourceId ? ` (${String(event.sourceId).split(/[\/]/).pop()}:${event.lineNumber})` : '';
    logger.write(level === 'error' ? 'ERROR' : 'WARN', `[渲染层] ${event.message}${where}`);
  });

  // 主窗口主框架只许停在应用自己的页面：拖一个文件 / 链接进窗口会触发导航，不拦就白屏
  const indexHtmlPath = path.join(__dirname, '../dist/index.html');
  win.webContents.on('will-navigate', (event) => {
    if (isAppNavigation(event.url, { devUrl: DEV_URL, indexHtmlPath })) return;
    event.preventDefault();
    console.warn(`[导航] 拦截主窗口离开应用页面：${describeUrl(event.url)}`);
  });

  // 渲染进程崩溃：记日志并自动重载一次；60 秒内第二次就不再重载，免得循环崩溃
  const crashGuard = createCrashGuard();
  win.webContents.on('render-process-gone', (_event, details) => {
    const decision = crashGuard.decide(details.reason);
    if (decision === 'ignore') return;
    console.error(`[渲染进程] 异常退出 reason=${details.reason} exitCode=${details.exitCode}`);
    if (decision === 'give-up') {
      console.error('[渲染进程] 60 秒内再次崩溃，不再自动重载');
      return;
    }
    console.warn('[渲染进程] 自动重载一次');
    if (!win.isDestroyed()) win.webContents.reload();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void Promise.resolve(shell.openExternal(url)).catch(() => {});
    else console.warn(`[外链] 拒绝窗口打开的地址：${describeUrl(url)}`);
    return { action: 'deny' };
  });
}

/**
 * 默认菜单和快捷键（E4）：
 * - Windows / Linux 没有菜单栏；Mac 只留最简系统菜单（应用 / 编辑 / 窗口），Cmd+C / V / X / A / Z / Q / W / M 靠它。
 * - 正式包吞掉刷新（Ctrl+R、Ctrl+Shift+R、F5）和开发者工具（Ctrl+Shift+I、F12）；输入框里的复制粘贴等不受影响。
 * - 去掉菜单后开发版就没有「查看」菜单了，刷新和开发者工具改由这里直接提供。
 */
function setupMenuAndShortcuts() {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }
  app.on('web-contents-created', (_event, contents) => {
    contents.on('before-input-event', (event, input) => {
      const action = classifyShortcut(input);
      if (!action) return;
      if (app.isPackaged) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      if (action === 'devtools') contents.toggleDevTools();
      else if (action === 'hard-reload') contents.reloadIgnoringCache();
      else contents.reload();
    });
  });
}

/**
 * 全局请求拦截：
 * 1) onBeforeSendHeaders —— 对音乐平台域名注入 Referer/Origin/UA，解决 <audio> 防盗链 403；
 * 2) onHeadersReceived —— 放开跨域响应头，防止音频被 CORS 拦截。
 */
function setupRequestInterception() {
  const ses = session.defaultSession;
  const inject = (urls, headers) => {
    ses.webRequest.onBeforeSendHeaders({ urls }, (details, callback) => {
      details.requestHeaders = { ...details.requestHeaders, ...headers };
      callback({ requestHeaders: details.requestHeaders });
    });
  };

  inject(['*://*.music.163.com/*', '*://music.163.com/*', '*://*.music.126.net/*'], {
    Referer: 'https://music.163.com/',
    Origin: 'https://music.163.com',
    'User-Agent': UA,
  });

  inject(['*://*.qq.com/*', '*://y.qq.com/*', '*://*.gtimg.cn/*', '*://*.qpic.cn/*'], {
    Referer: 'https://y.qq.com/',
    Origin: 'https://y.qq.com',
    'User-Agent': UA,
  });

  inject(['*://*.kugou.com/*', '*://*.kugou.com.cn/*', '*://*.kugou.net/*'], {
    Referer: 'https://www.kugou.com/',
    Origin: 'https://www.kugou.com',
    'User-Agent': UA,
  });

  inject(['*://*.kuwo.cn/*', '*://kuwo.cn/*'], {
    Referer: 'https://www.kuwo.cn/',
    'User-Agent': UA,
  });

  ses.webRequest.onHeadersReceived(
    { urls: ['*://*.music.163.com/*', '*://*.music.126.net/*', '*://*.qq.com/*', '*://*.gtimg.cn/*', '*://*.kugou.com/*', '*://*.kugou.com.cn/*', '*://*.kuwo.cn/*', '*://*.douyinpic.com/*', '*://*.mzstatic.com/*'] },
    (details, callback) => {
      const responseHeaders = { ...details.responseHeaders };
      responseHeaders['Access-Control-Allow-Origin'] = ['*'];
      responseHeaders['Access-Control-Allow-Credentials'] = ['true'];
      callback({ responseHeaders });
    },
  );
}

/**
 * 本地音乐导入：系统原生文件夹选择器 → 递归扫描 mp3/flac/m4a/aac/ogg/wav →
 * music-metadata 提取 ID3/FLAC/M4A 元数据（歌名/歌手/专辑/内置封面/时长）→ 返回标准 Track 列表。
 */
async function handleOpenLocalDirectory() {
  const win = BrowserWindow.getFocusedWindow();
  const result = await dialog.showOpenDialog(win, {
    title: '选择本地音乐文件夹',
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths.length) {
    return { ok: true, data: { tracks: [], canceled: true } };
  }
  const root = result.filePaths[0];
  const files = [];
  const walk = (dir, depth) => {
    if (depth > 3 || files.length >= 500) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const en of entries) {
      const p = path.join(dir, en.name);
      if (en.isDirectory()) {
        walk(p, depth + 1);
      } else if (/\.(mp3|flac|m4a|aac|ogg|wav)$/i.test(en.name)) {
        files.push(p);
        if (files.length >= 500) return;
      }
    }
  };
  walk(root, 0);
  files.sort((a, b) => a.localeCompare(b));
  if (!files.length) {
    return { ok: true, data: { tracks: [], canceled: false } };
  }

  let mm;
  try {
    mm = await import('music-metadata');
  } catch (err) {
    return { ok: false, error: `music-metadata 加载失败: ${err instanceof Error ? err.message : String(err)}` };
  }

  const tracks = [];
  for (const f of files) {
    try {
      const meta = await mm.parseFile(f, { duration: true });
      const pic = meta.common.picture?.[0];
      const cover = pic?.data?.length
        ? `data:${pic.format || 'image/jpeg'};base64,${pic.data.toString('base64')}`
        : '';
      tracks.push({
        id: `local:${f}`,
        title: meta.common.title || path.basename(f, path.extname(f)),
        artist: meta.common.artist || (meta.common.artists || []).join(', ') || '未知歌手',
        artists: meta.common.artists ?? [],
        album: meta.common.album ?? '',
        cover,
        duration: Math.round(meta.format.duration || 0),
        platform: 'local',
        sourceId: f,
        originalUrl: pathToFileURL(f).href,
        fallbackUrl: '',
      });
    } catch {
      /* 损坏/不支持的音频跳过 */
    }
  }
  return { ok: true, data: { tracks, canceled: false } };
}

app.whenReady().then(async () => {
  setupMenuAndShortcuts();
  // Cookie/Token 安全落在应用用户数据目录，按平台隔离持久化
  setCookieDataDir(app.getPath('userData'));
  primeNcmApi();

  const cookies = new CookieStore();
  const http = new HttpClient(cookies);
  const audioProxy = new AudioProxy(cookies);
  await audioProxy.start();
  app.once('before-quit', () => audioProxy.dispose());
  const adapters = createAdapters(http, cookies);
  const resolver = new SongResolver(
    adapters,
    (m) => console.warn("[SongResolver]"),
    (url, platform, signal) =>
      probeAudioUrl(url, { platform, cookie: platform === 'qishui' ? '' : cookies.getHeader(platform), signal }).then((r) => r.ok),
  );
  // 歌词磁盘缓存 + 自定义覆盖（存 userData，跨重启保留）
  const lyricCache = new LyricCache(app.getPath('userData'));
  // 逐字歌词的额外来源：AMLL 社区库（只带歌曲 id，不带 Cookie）、Apple Music（没有登录标记时不碰页面引擎）
  const lyricService = new LyricService(adapters, lyricCache, {
    amll: new AmllLyrics(http),
    appleMusic: new AppleMusicLyrics(adapters.applemusic.client, cookies),
  }, new LyricOverrides(app.getPath('userData')));
  // 壁纸库网格的低分辨率预览小片缓存在 userData/wallpaper-previews（原视频换了按版本号自动作废）
  // 场景壁纸的高清静帧缓存在 userData/wallpaper-stills
  // 场景壁纸实时运行：本机 WE 在屏幕外的无边框窗口里跑，渲染进程采集该窗口当背景
  const wallpaperLive = new WallpaperEngineLive({
    cacheDir: path.join(app.getPath('userData'), 'wallpaper-live'),
    findWindowSource: async (title) => {
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
      return sources.find((s) => s.name === title)?.id ?? '';
    },
    target: () => {
      // 采集尺寸 = 主窗口内容区的物理像素（长边上限 3840）；窗口挪到所有屏幕右下角之外，只留 1 像素在屏幕内
      // （SetWindowPos 用物理像素：按各屏缩放换算右下角）
      const displays = screen.getAllDisplays();
      const right = Math.max(...displays.map((d) => Math.round((d.bounds.x + d.bounds.width) * (d.scaleFactor || 1))));
      const bottom = Math.max(...displays.map((d) => Math.round((d.bounds.y + d.bounds.height) * (d.scaleFactor || 1))));
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
      const bounds = win ? win.getContentBounds() : screen.getPrimaryDisplay().bounds;
      const scale = (win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()).scaleFactor || 1;
      let width = Math.round(bounds.width * scale);
      let height = Math.round(bounds.height * scale);
      const k = Math.min(1, 3840 / Math.max(width, height));
      width = Math.round(width * k);
      height = Math.round(height * k);
      return { width, height, x: right - 1, y: bottom - 1 };
    },
  });
  void wallpaperLive.closeStale();
  app.on('before-quit', () => {
    void wallpaperLive.stop();
  });
  const wallpaperLibrary = new WallpaperLibrary(
    path.join(app.getPath('userData'), 'wallpaper-previews'),
    path.join(app.getPath('userData'), 'wallpaper-stills'),
    wallpaperLive,
  );
  const mergedStore = new MergedPlaylistStore(app.getPath('userData'));
  protocol.handle('wallpaper', (request) => wallpaperLibrary.handle(request));
  protocol.handle('wpweb', (request) => wallpaperLibrary.handleWeb(request));
  // 网页壁纸不给任何权限（摄像头、麦克风、定位、通知等）；其他页面保持 Electron 默认的放行
  const isWallpaperUrl = (url) => String(url || '').startsWith('wpweb:');
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback, details) => {
    callback(!isWallpaperUrl(details?.requestingUrl));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, _permission, origin, details) => {
    return !isWallpaperUrl(origin) && !isWallpaperUrl(details?.requestingUrl);
  });
  // 网页壁纸要听声音时：给主窗口一个屏幕来源 id，渲染进程据此取系统回放音频（Windows 环回）做频谱，
  // 不碰播放器本身；只回应主窗口主框架
  ipcMain.handle('nebula:wallpaper:loopback-source', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) return '';
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    return sources[0]?.id ?? '';
  });
  const login = new NeteaseLogin(http, cookies);
  const qqRights = new QqRightsService(http);
  // QQ 号登录自动续期：启动 20 秒后检查一次、之后每 6 小时；票据用满 2 天或确认过期时续（见 services/qqRenew.ts）
  const qqRenew = new QqRenewService(http, cookies);
  app.once('before-quit', qqRenew.start());
  const qqLogin = new QqLogin(http, cookies, qqRights, qqRenew);
  const kugouLogin = new KugouLogin(cookies, http);
  // 汽水二次验证（2046）的验证页借主窗口的内嵌弹窗显示：签名引擎页面是个从不挂载的视图，需要时才交给宿主挂上去
  const qishuiLogin = new QishuiLogin(cookies, {
    WebContentsView,
    session,
    present: (view, title) =>
      sheetHost.open({
        platform: 'qishui',
        title,
        view,
        hint: '完成安全验证后会自动继续登录',
        placeholder: '正在加载安全验证…',
      }),
  });
  const kuwoLogin = new KuwoLogin(cookies, http);
  const bodianLogin = new BodianLogin(cookies);
  // YouTube Music：设备码登录；与适配器共用同一个协议客户端，令牌续期全局只有一个在进行
  const ytmusicLogin = new YtmusicLogin(cookies, adapters.ytmusic.client);
  // Apple Music：官方页面引擎（独立分区的 WebContentsView，从不挂载，登录时才交给内嵌弹窗显示）；
  // 适配器经「桥」在页面里读数据，令牌不出页面。UA 去掉 Electron / 应用名，用本机 Chrome 版本号。
  const appleEngine = createAppleMusicEngine({
    WebContentsView,
    session,
    sheetHost,
    userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`,
  });
  adapters.applemusic.client.setBridge(appleEngine);
  app.once('before-quit', () => appleEngine.dispose());
  const applemusicLogin = new AppleMusicLogin(cookies, adapters.applemusic.client);

  // 启动探活：已存 cookie 自动校验登录态，失败仅标记未登录，不抛异常
  login.probeLogin();
  const loginAdapters = {
    netease: {
      platform: 'netease',
      name: '网易云音乐',
      kind: 'qr',
      createQr: () => login.createQr(),
      pollLogin: (unikey) => login.pollLogin(unikey),
      getAccount: () => login.getAccount(),
      getMyPlaylists: () => login.getMyPlaylists(),
    },
    qq: {
      platform: 'qq',
      name: 'QQ 音乐',
      kind: 'qr',
      createQr: () => qqLogin.createQr(),
      pollLogin: (unikey) => qqLogin.pollLogin(unikey),
      getAccount: () => qqLogin.getAccount(),
      getMyPlaylists: () => qqLogin.getMyPlaylists(),
    },
    kugou: {
      platform: 'kugou',
      name: '酷狗音乐',
      kind: 'qr',
      createQr: () => kugouLogin.createQr(),
      pollLogin: (unikey) => kugouLogin.pollLogin(unikey),
      getAccount: () => kugouLogin.getAccount(),
      getMyPlaylists: () => adapters.kugou.fetchMyPlaylists(),
    },
    qishui: createQishuiLoginAdapter(qishuiLogin, { getMyPlaylists: () => adapters.qishui.fetchMyPlaylists() }),
    kuwo: createKuwoLoginAdapter({ getAccount: () => kuwoLogin.getAccount(), getMyPlaylists: () => adapters.kuwo.fetchMyPlaylists() }),
    bodian: {
      platform: 'bodian',
      name: '波点音乐',
      kind: 'qr',
      createQr: () => bodianLogin.createQr(),
      pollLogin: (unikey) => bodianLogin.pollLogin(unikey),
      getAccount: () => bodianLogin.getAccount(),
      getMyPlaylists: () => adapters.bodian.fetchMyPlaylists(),
    },
    ytmusic: {
      platform: 'ytmusic',
      name: 'YouTube Music',
      kind: 'device',
      createQr: () => ytmusicLogin.createQr(),
      pollLogin: (unikey) => ytmusicLogin.pollLogin(unikey),
      getAccount: () => ytmusicLogin.getAccount(),
      getMyPlaylists: () => adapters.ytmusic.fetchMyPlaylists(),
    },
    applemusic: createAppleMusicLoginAdapter({ getAccount: () => applemusicLogin.getAccount(), getMyPlaylists: () => adapters.applemusic.fetchMyPlaylists() }),
    spotify: {
      platform: 'spotify',
      name: 'Spotify',
      kind: 'oauth',
      getAccount: async () => {
        const rec = cookies.get('spotify');
        if (!rec?.cookies) return null;
        const me = await adapters.spotify.fetchMe();
        if (me === 'expired') return { loggedIn: false, authStatus: 'expired', error: 'Spotify 登录已过期，请重新授权' };
        if (!me) return { loggedIn: true, authStatus: 'unknown', userId: 'spotify', nickname: 'Spotify 用户' };
        return { loggedIn: true, authStatus: 'valid', userId: me.id, nickname: me.nickname, avatarUrl: me.avatarUrl, isVip: me.premium, isSvip: false };
      },
      getMyPlaylists: () => adapters.spotify.getMyPlaylists(),
    },
  };
  // 多平台 VIP 路由：按已登录账号的 SVIP/VIP 状态决定音源兜底顺序（汽水仅作歌单来源）
  const fallbackPriority = createFallbackPriorityProvider(loginAdapters);
  resolver.setFallbackTargets(fallbackPriority);
  cookies.onChange(() => { resolver.invalidate(); fallbackPriority.invalidate(); clearProbeCache(); qqSession(http).clear(); qqRights.clear(); });

  registerIpcHandlers(ipcMain, {
    recommendations: () => ({
      snapshots: new RecommendationSnapshots(app.getPath('userData'), cookies, createConstellationReader(http, adapters.applemusic.client, { bodian: adapters.bodian, spotify: adapters.spotify })),
      flow: new RecommendationFlow(app.getPath('userData'), cookies, createFlowProviders(http, { bodian: adapters.bodian, qishui: adapters.qishui, spotify: adapters.spotify, ytmusic: adapters.ytmusic })),
    }),
    adapters,
    resolver,
    lyricService,
    cookies,
    login,
    loginAdapters,
    audioProxy,
    spotifyOAuth: createSpotifyOAuth(cookies),
    qqLoginWindow: () => createQqLoginWindow(cookies),
    kugouLoginWindow: () => createKugouLoginWindow(cookies, kugouLogin),
    kuwoLoginWindow: () => createKuwoLoginWindow(cookies),
    // Apple Music：在内嵌弹窗里打开官方页面；登录成功后只在 CookieStore 记一条不含凭据的标记（登录态在页面分区里）
    applemusicLoginWindow: async () => {
      const r = await appleEngine.login();
      if (r.ok) cookies.set('applemusic', 'page-session', '', 'Apple Music');
      return r.ok ? { ok: true, message: 'Apple Music 登录成功' } : r;
    },
    // 汽水车机协议授权（抖音扫码）：适配器里的 QishuiCar 实例，取链也用同一个
    qishuiCar: createQishuiCarLogin(adapters.qishui.car),
    wallpaperLibrary,
    mergedStore,
    // 退出登录时同步清空 QQ / 酷我官方登录窗口独立分区的 Cookie，
    // 确保 CookieStore 与浏览器会话一并干净退出。
    onCookieClear: async (platform, previous) => {
      // YouTube Music：尽力撤销续期令牌（失败忽略、不记日志——令牌在请求地址里）
      if (platform === 'ytmusic' && previous?.token) void revokeYtmusicToken(previous.token);
      // Apple Music：退出时页面里取消授权并清空分区存储（登录态不在 CookieStore 里）
      if (platform === 'applemusic') {
        await appleEngine.logout();
        return;
      }
      const partitions = { qq: 'persist:qq-music-login', kuwo: 'persist:kuwo-login' };
      if (!partitions[platform]) return;
      try {
        await session.fromPartition(partitions[platform]).clearStorageData({
          storages: ['cookies', 'localstorage'],
        });
      } catch (err) {
        console.warn(`[${platform}登录] 退出时清理分区 Cookie 失败:`);
      }
    },
  });
  ipcMain.handle('nebula:open-local-directory', handleOpenLocalDirectory);
  ipcMain.handle('nebula:app-version', () => app.getVersion());
  // 应用内更新（electron/updater.cjs）：状态变化推给主窗口；「现在重启」「去下载」只认主窗口主框架
  const updater = createUpdater({
    app,
    shell,
    send: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nebula:update:changed', state);
    },
  });
  const fromMainWindow = (event) => !!mainWindow && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame;
  ipcMain.on('nebula:shell-config', (event) => {
    event.returnValue = { nativeShell: NATIVE_SHELL, platform: process.platform };
  });
  ipcMain.handle('nebula:update:state', () => updater.getState());
  ipcMain.handle('nebula:update:check', () => updater.check());
  ipcMain.handle('nebula:update:install', (event) => {
    if (!fromMainWindow(event)) return false;
    isQuitting = true;
    return updater.quitAndInstall();
  });
  ipcMain.handle('nebula:update:open-download', (event) => fromMainWindow(event) && updater.openDownload());
  app.once('before-quit', () => {
    isQuitting = true;
    updater.dispose();
    trayShell?.dispose();
  });
  // 只放行 http / https / mailto（file: / ms-settings: / search-ms: 等会让系统直接打开本机的东西）
  ipcMain.handle('nebula:open-external', (_event, payload) => {
    const url = String(payload?.url ?? '');
    if (isAllowedExternalUrl(url)) return shell.openExternal(url);
    console.warn(`[外链] 拒绝打开：${describeUrl(url)}`);
    return false;
  });
  setupRequestInterception();
  // 任务栏缩略图按钮：播放状态由渲染层的系统媒体会话模块报来（nebula:playback-state），点按钮时把命令发回去
  thumbar = createThumbar({
    nativeImage,
    iconDir: path.join(__dirname, '..', 'build', 'thumbar'),
    getWindow: () => mainWindow,
    send: (command) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nebula:media-command', command);
    },
  });
  // 窗口控制 + 外壳设置 + 托盘菜单（NATIVE_SHELL 打开时激活行为；开关关着时也安全兜底）
  shellSettings = loadShellSettings(SHELL_SETTINGS_FILE());
  const applyLoginItem = (openAtLogin) => {
    if (!NATIVE_SHELL || process.platform === 'linux') return;
    try {
      app.setLoginItemSettings({ openAtLogin: openAtLogin === true, args: ['--hidden'] });
    } catch (err) {
      console.warn(`[开机自启] 设置失败：${err instanceof Error ? err.message : ''}`);
    }
  };
  ipcMain.handle('nebula:window:state', (event) => (fromMainWindow(event) ? windowStateOf(mainWindow) : { maximized: false, focused: false }));
  ipcMain.on('nebula:window:minimize', (event) => {
    if (fromMainWindow(event) && mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
  ipcMain.on('nebula:window:toggle-maximize', (event) => {
    if (!fromMainWindow(event) || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('nebula:window:close', (event) => {
    if (fromMainWindow(event) && mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });
  ipcMain.on('nebula:window:traffic-lights', (event, visible) => {
    if (process.platform !== 'darwin' || !fromMainWindow(event) || !mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setWindowButtonVisibility?.(visible === true);
  });
  ipcMain.handle('nebula:shell-settings:get', (event) => (fromMainWindow(event) ? { ...shellSettings } : defaultShellSettings()));
  ipcMain.handle('nebula:shell-settings:set', (event, patch) => {
    if (!fromMainWindow(event)) return { ...shellSettings };
    const hadLogin = shellSettings.openAtLogin;
    shellSettings = saveShellSettings(SHELL_SETTINGS_FILE(), patch, shellSettings);
    if (shellSettings.openAtLogin !== hadLogin) applyLoginItem(shellSettings.openAtLogin);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nebula:shell-settings:changed', shellSettings);
    return { ...shellSettings };
  });

  if (NATIVE_SHELL) {
    const indexHtmlPath = path.join(__dirname, '../dist/index.html');
    const trayPreload = path.join(__dirname, 'preload.cjs');
    trayShell = createTrayShell({
      Tray,
      BrowserWindow,
      screen,
      nativeImage,
      iconPath: APP_ICON,
      preloadPath: trayPreload,
      loadMenuPage: (win) => {
        if (DEV_URL) {
          const u = new URL(DEV_URL);
          u.searchParams.set('tray', '1');
          return win.loadURL(u.toString());
        }
        return fs.existsSync(indexHtmlPath) ? win.loadFile(indexHtmlPath, { query: { tray: '1' } }) : win.loadURL('data:text/html,');
      },
      isSafeMenuNavigation: (url) => isAppNavigation(url, { devUrl: DEV_URL, indexHtmlPath }),
      getMainWindow: () => mainWindow,
      onCommand: (command) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nebula:media-command', command);
      },
      onShowMain: showMainWindow,
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });
    if (!app.isPackaged) app.__lyraeTray = trayShell;
  }
  const fromTrayMenu = (event) => !!trayShell?.isMenuSender(event.sender);
  ipcMain.handle('nebula:tray:get-state', (event) => (fromTrayMenu(event) ? trayShell.getPlaybackState() : { hasSong: false, playing: false, title: '', artist: '', cover: '' }));
  ipcMain.on('nebula:tray:action', (event, action) => {
    if (fromTrayMenu(event)) trayShell?.handleAction(action);
  });
  ipcMain.on('nebula:tray:resize', (event, height) => {
    if (fromTrayMenu(event)) trayShell?.setCardHeight(height);
  });

  ipcMain.on('nebula:playback-state', (event, state) => {
    if (!fromMainWindow(event)) return;
    thumbar.update(state);
    trayShell?.updatePlayback(state);
  });
  createWindow();
  trayShell?.schedulePrecreate(10000);
  updater.start(); // 开发版为 disabled，什么都不做

  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) showMainWindow();
    else if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
