const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const Module = require('node:module');
const { createHash } = require('node:crypto');
const { monitorEventLoopDelay, performance } = require('node:perf_hooks');
const electron = require('electron');
const { lyricFixture, recommendedTracks } = require('./perf-fixtures.cjs');

const config = JSON.parse(process.env.NEBULA_PERF_LAUNCH);
const { app, BrowserWindow, ipcMain, powerSaveBlocker, protocol, screen, session } = electron;
const main = path.resolve(__dirname, '../electron/main.cjs');
const backend = path.resolve(__dirname, '../dist-main/index.cjs');
const rendererBuild = path.resolve(__dirname, '../dist');
const profile = fs.realpathSync(config.profile);
assert.equal(path.basename(profile), 'profile');
assert.match(path.basename(path.dirname(profile)), /^nebula-perf-/);
assert.equal(fs.readFileSync(path.join(path.dirname(profile), 'owner'), 'utf8'), config.owner);
assert(!fs.existsSync(path.join(profile, 'wallpaper-live')));
app.setPath('userData', profile);
app.setPath('sessionData', profile);
// Only the minimize/restore run needs to see native visibility throttling.
// During visible benchmarks the Playwright defaults avoid 1 Hz samples caused by Windows occlusion detection.
if (config.renderer.nativeBackground) {
  for (const option of ['disable-background-timer-throttling', 'disable-backgrounding-occluded-windows', 'disable-renderer-backgrounding']) {
    app.commandLine.removeSwitch(option);
  }
}
app.commandLine.appendSwitch('use-angle', config.angle);
app.commandLine.appendSwitch('disable-background-networking');

const start = performance.timeOrigin;
const marks = {};
const mark = (name) => { marks[name] = performance.now(); };
mark('launcher');
const delay = monitorEventLoopDelay({ resolution: 10 });
delay.enable();
const isolation = { wallpaperStub: 0, wallpaperDenied: 0, externalDenied: 0, externalImages: 0, localMediaResolves: 0 };
let ownedWindow;
const limiter = global.fetch;
global.fetch = (input, ...args) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.origin === config.origin) return limiter(input, ...args);
  isolation.externalDenied++;
  return Promise.reject(new Error('qa:perf offline'));
};

app.on('ready', () => {
  mark('electronReady');
  if (config.renderer.keepDisplayAwake) {
    const blocker = powerSaveBlocker.start('prevent-display-sleep');
    app.once('before-quit', () => powerSaveBlocker.stop(blocker));
  }
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'file:///*', 'wallpaper://*/*', 'wpweb://*/*'] }, (request, reply) => {
    const url = new URL(request.url);
    if (url.origin === config.origin) { reply({}); return; }
    if (url.protocol === 'file:') {
      const relative = path.relative(rendererBuild, fileURLToPath(url));
      if (!relative.startsWith('..') && !path.isAbsolute(relative)) { reply({}); return; }
    }
    if (request.resourceType === 'image' && /^https?:$/.test(url.protocol)) {
      const size = /(?:[?&]param=|R|\/)(\d+)[xy]\d+/i.exec(url.href)?.[1] || '800';
      const key = createHash('sha256').update(url.href).digest('hex').slice(0, 16);
      isolation.externalImages++;
      reply({ redirectURL: `${config.origin}/cover/${key}?size=${size}` });
      return;
    }
    isolation.externalDenied++;
    reply({ cancel: true });
  });
});

const ok = (data) => ({ ok: true, data });
const denied = { ok: false, error: 'qa:perf offline' };
const lyric = lyricFixture();
const recommended = recommendedTracks(config.origin);
let nextFlow = 0;
let flowId = 0;
let enabled = false;
function flowState() {
  return { id: `perf-${flowId}`, source: 'qq-radio', queue: recommended.slice(nextFlow, nextFlow + 12), history: [], status: 'ready', retryAt: 0 };
}
const fixtures = {
  'nebula:resolve-song': ({ track, quality }) => {
    isolation.localMediaResolves++;
    const key = createHash('sha256').update(String(track.sourceId)).digest('hex').slice(0, 16);
    return ok({ url: `${config.origin}/audio/${key}.wav`, quality, playable: true, fallback: false, platform: track.platform, sourceId: track.sourceId });
  },
  'nebula:song-qualities': () => ok([]),
  'nebula:cancel-resolve': () => ok(true),
  'nebula:lyric': () => ok(lyric),
  'nebula:login:account': ({ platform }) => ok({ platform, loggedIn: platform === 'qq', nickname: '性能样本' }),
  'nebula:login:playlists': () => ok([]),
  'nebula:recommend:enabled': () => ok(enabled),
  'nebula:recommend:set-enabled': (args) => ok(enabled = args.enabled),
  'nebula:recommend:constellation': ({ source }) => ok({ status: 'ready', snapshot: {
    kind: 'tracks', source, date: '2099-01-01', stale: false, tracks: recommended.slice(0, 30),
  } }),
  'nebula:recommend:flow-open': () => { flowId++; nextFlow = 0; return ok({ status: 'open', state: flowState() }); },
  'nebula:recommend:flow-peek': () => ok(flowState()),
  'nebula:recommend:flow-fill': () => ok(flowState()),
  'nebula:recommend:flow-take': () => { const track = recommended[nextFlow++]; return ok({ track, state: flowState() }); },
  'nebula:recommend:flow-played': () => ok(true),
  'nebula:recommend:flow-feedback': () => ok(true),
  'nebula:recommend:flow-close': () => ok(true),
  'nebula:recommend:flow-recent': () => ok([]),
};
const offlineReads = new Set(['nebula:merged:list', 'nebula:merged:get', 'nebula:login:platforms', 'nebula:cookie:list']);
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => {
  if (channel.startsWith('nebula:wallpaper:')) return handle(channel, () => { isolation.wallpaperDenied++; return denied; });
  const fixture = fixtures[channel];
  if (fixture) return handle(channel, (_event, args = {}) => fixture(args));
  return handle(channel, offlineReads.has(channel) ? handler : () => denied);
};
const handleProtocol = protocol.handle.bind(protocol);
protocol.handle = (scheme, handler) => handleProtocol(scheme, ['wallpaper', 'wpweb'].includes(scheme) ? () => new Response(null, { status: 403 }) : handler);

class IsolatedWallpaper {
  constructor() { isolation.wallpaperStub++; }
  async closeStale() { isolation.wallpaperStub++; }
  async stop() {}
}

function timedConstruction(Constructor, name) {
  return new Proxy(Constructor, {
    construct(target, args, self) {
      mark(`${name}Start`);
      try { return Reflect.construct(target, args, self); }
      finally { mark(`${name}End`); }
    },
  });
}

class MeasuredWindow extends BrowserWindow {
  constructor(options) {
    mark('windowStart');
    // 复制来的窗口位置可能让测试窗探出屏幕，居中后每次呈现面积一致。
    const { x, y, ...rest } = options;
    super({ ...rest, width: config.width, height: config.height, useContentSize: true, center: true,
      alwaysOnTop: config.renderer.foreground,
      webPreferences: { ...options.webPreferences, backgroundThrottling: !!config.renderer.nativeBackground,
        preload: path.join(__dirname, 'perf-preload.cjs') } });
    ownedWindow = this;
    this.show();
    this.webContents.on('did-finish-load', () => {
      this.show();
      if (config.renderer.foreground) this.focus();
      mark('documentLoaded');
    });
    mark('windowEnd');
  }

  // A copied maximized state must not replace the requested content size.
  maximize() {}
}

const load = Module._load;
Module._load = function (id, parent, ...args) {
  const result = load.call(this, id, parent, ...args);
  if (parent?.filename !== main) return result;
  if (id === 'electron') return { ...electron, BrowserWindow: MeasuredWindow, shell: { openExternal: async () => false } };
  if (!id.endsWith('dist-main/index.cjs')) return result;
  assert.equal(require.resolve(id, { paths: [path.dirname(main)] }), backend);
  result.NeteaseLogin.prototype.probeLogin = () => {};
  result.QqRenewService.prototype.start = () => () => {};
  return { ...result, WallpaperEngineLive: IsolatedWallpaper, primeNcmApi: () => {},
    LyricCache: timedConstruction(result.LyricCache, 'lyricCache'),
    MergedPlaylistStore: timedConstruction(result.MergedPlaylistStore, 'mergedStore'),
    CookieStore: timedConstruction(result.CookieStore, 'cookieStore') };
};

globalThis.nebulaPerf = {
  state() {
    const window = ownedWindow;
    const display = window ? screen.getDisplayMatching(window.getBounds()) : screen.getPrimaryDisplay();
    return { start, marks, isolation, actualProfile: app.getPath('userData'),
      visible: window?.isVisible(), display: { bounds: display.bounds, scaleFactor: display.scaleFactor, refreshHz: display.displayFrequency },
      gpu: app.getGPUFeatureStatus(), electron: process.versions.electron };
  },
  // 页面里的焦点被 Playwright 模拟为恒真，窗口真实状态只能从主进程读。
  window() {
    return { focused: ownedWindow.isFocused(), onTop: ownedWindow.isAlwaysOnTop(), minimized: ownedWindow.isMinimized(),
      bounds: ownedWindow.getContentBounds() };
  },
  minimize() { ownedWindow.minimize(); },
  restore() { ownedWindow.restore(); ownedWindow.focus(); },
  sample() {
    const metrics = app.getAppMetrics().map(({ pid, type, cpu, memory }) => ({ pid, type,
      cpu: cpu.percentCPUUsage, privateKiB: memory.privateBytes ?? null, workingSetKiB: memory.workingSetSize }));
    const eventLoopP95 = delay.count ? delay.percentile(95) / 1e6 : null;
    delay.reset();
    return { metrics, eventLoopP95 };
  },
};

try { require(main); } finally { Module._load = load; }
