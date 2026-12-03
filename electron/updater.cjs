// 应用内更新（#392）：Windows / Linux 用 electron-updater（下载整包、退出时静默安装）；
// Mac 没有签名证书，自动换包做不了，只读 latest.json 告诉用户「有新版」，让用户自己去下载。
// 纯逻辑（版本比较、更新地址校验、latest.json 解析、下载地址白名单）都做成可单测的函数，
// 状态机 createUpdater 的外部依赖（electron 的 app / shell、electron-updater、fetch、计时器）全部可注入。
// 真正的更新地址在 build/electron-builder.config.cjs 的 publish.url（electron-builder 会写进 resources/app-update.yml）；
// 这里的 DEFAULT_FEED 只给 Mac 用（Mac 不加载 electron-updater，读不到 app-update.yml），回归脚本会核对两处一致。
'use strict';

const DEFAULT_FEED = 'https://update.lyrae.top';
/** 应用 ready 后第一次检查的延迟（不拖慢启动）、之后的间隔。 */
const FIRST_CHECK_DELAY_MS = 15 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** 一次检查最长等多久：超过就按出错处理，保证状态不会永远停在 checking。 */
const WATCHDOG_MS = 60 * 1000;
/** Mac 读 latest.json 的超时：更新地址会 302 到 GitHub，国内常见连接挂死却不报错。 */
const FETCH_TIMEOUT_MS = 15 * 1000;
/** 「去下载」只放行这几个主机（https）。 */
const DOWNLOAD_HOSTS = new Set(['lyrae.top', 'update.lyrae.top', 'github.com']);

const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** x.y.z → [x, y, z]；格式不对返回 null。 */
function parseVersion(v) {
  if (typeof v !== 'string' || !VERSION_RE.test(v)) return null;
  return v.split('.').map(Number);
}

/** 比较两个 x.y.z：a<b 为 -1，相等 0，a>b 为 1；任一格式不对返回 null。 */
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/** remote 比 current 新才算新（相同版本不算；格式不对一律不算）。 */
function isNewerVersion(remote, current) {
  return compareVersions(remote, current) === 1;
}

/**
 * 测试开关 --update-feed 的值：只接受 http://127.0.0.1:<端口> 或 http://localhost:<端口>（本地模拟服务器）。
 * 返回规范化后的地址（不带结尾斜杠）；不合法返回 null。
 */
function parseFeedOverride(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:') return null;
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null;
  if (!/^\d+$/.test(u.port)) return null;
  if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return null;
  return `http://${u.hostname}:${u.port}`;
}

/** 从命令行里取 --update-feed=<url> 的值（没有返回 undefined；不校验）。 */
function feedArgFrom(argv) {
  const prefix = '--update-feed=';
  const hit = (argv || []).find((a) => typeof a === 'string' && a.startsWith(prefix));
  return hit === undefined ? undefined : hit.slice(prefix.length);
}

/** 「去下载」能打开的地址：https，主机恰好是白名单里的一个，不带账号密码、不带端口。 */
function isAllowedDownloadUrl(raw) {
  if (typeof raw !== 'string' || !raw) return false;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && DOWNLOAD_HOSTS.has(u.hostname) && !u.username && !u.password && !u.port;
}

/**
 * 解析 latest.json（格式见发布简报附录；Mac 和官网共用）：只认 version（必需，x.y.z）、files、page，其余忽略。
 * downloadUrl：先取 files["mac-" + arch]，取不到用 page，两者都没有就报错。
 * 返回 { ok: true, version, downloadUrl } 或 { ok: false, error }，从不抛异常。
 */
function parseLatestJson(json, arch) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { ok: false, error: 'latest.json 不是对象' };
  if (typeof json.version !== 'string' || !VERSION_RE.test(json.version)) return { ok: false, error: 'latest.json 缺少合法的 version' };
  const files = json.files && typeof json.files === 'object' && !Array.isArray(json.files) ? json.files : null;
  const byArch = files && typeof files[`mac-${arch}`] === 'string' ? files[`mac-${arch}`] : '';
  const page = typeof json.page === 'string' ? json.page : '';
  const downloadUrl = byArch || page;
  if (!downloadUrl) return { ok: false, error: 'latest.json 里没有可用的下载地址' };
  return { ok: true, version: json.version, downloadUrl };
}

const newState = (status) => ({ status, version: null, percent: 0, checkedAt: null, downloadUrl: null });

/**
 * 更新状态机。
 * 状态：disabled（开发版）/ idle（还没查过）/ checking / latest / downloading / ready（已下好）/ manual（Mac 有新版）/ error。
 * @param {object} deps
 * @param {{ isPackaged: boolean, getVersion: () => string }} deps.app
 * @param {{ openExternal: (url: string) => Promise<unknown> }} deps.shell
 * @param {(state: object) => void} [deps.send] 状态每次变化都调用（主进程把它推给渲染层）
 * @param {string} [deps.platform]
 * @param {string} [deps.arch]
 * @param {string[]} [deps.argv]
 * @param {() => object} [deps.loadUpdater] 返回 electron-updater 的 autoUpdater；只在非 Mac 的检查里才调用
 * @param {typeof fetch} [deps.fetchFn]
 */
function createUpdater(deps) {
  const {
    app,
    shell,
    send = () => {},
    platform = process.platform,
    arch = process.arch,
    argv = process.argv,
    loadUpdater = () => require('electron-updater').autoUpdater,
    fetchFn = (...a) => fetch(...a),
    now = Date.now,
    watchdogMs = WATCHDOG_MS,
    fetchTimeoutMs = FETCH_TIMEOUT_MS,
    firstCheckDelayMs = FIRST_CHECK_DELAY_MS,
    checkIntervalMs = CHECK_INTERVAL_MS,
  } = deps;
  const warn = deps.warn || ((msg) => console.warn(`[更新] ${msg}`));
  const info = deps.info || ((msg) => console.log(`[更新] ${msg}`));

  const enabled = app.isPackaged === true;
  const isMac = platform === 'darwin';
  let state = newState(enabled ? 'idle' : 'disabled');

  // 测试开关：把更新地址换成本机模拟服务器；其他一律忽略并记日志
  const rawFeed = feedArgFrom(argv);
  const feedOverride = rawFeed === undefined ? null : parseFeedOverride(rawFeed);
  if (rawFeed !== undefined && !feedOverride) warn('忽略不合法的 --update-feed（只接受 http://127.0.0.1:<端口> 或 http://localhost:<端口>）');

  const snapshot = () => ({ ...state });
  function setState(patch) {
    const next = { ...state, ...patch };
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    try {
      send(snapshot());
    } catch (err) {
      warn(`推送状态失败：${err && err.message}`);
    }
  }
  /** 出错：状态 error、主进程记一条警告；不弹任何对话框，下个周期照常再查。 */
  function fail(err) {
    warn(`检查更新失败：${(err && err.message) || err}`);
    setState({ status: 'error', version: null, percent: 0, downloadUrl: null });
  }

  // ---- Windows / Linux：electron-updater ----
  let au = null;
  function ensureAutoUpdater() {
    if (au) return au;
    au = loadUpdater();
    au.autoDownload = true; // 找到新版就下
    au.autoInstallOnAppQuit = true; // 下好以后用户正常退出时静默装上，下次打开就是新版
    au.disableWebInstaller = true;
    au.logger = {
      info: (m) => info(`electron-updater：${m}`),
      warn: (m) => warn(`electron-updater：${m}`),
      error: (m) => warn(`electron-updater：${m}`),
      debug: () => {},
    };
    // 不写 publisherName 时 electron-updater 不做签名校验（NsisUpdater.verifySignature 直接返回 null）
    if (feedOverride) au.setFeedURL({ provider: 'generic', url: feedOverride });
    au.on('update-available', (i) => setState({ status: 'downloading', version: String(i && i.version), percent: 0 }));
    au.on('update-not-available', () => setState({ status: 'latest', version: null, percent: 0, checkedAt: now() }));
    au.on('download-progress', (p) => {
      if (state.status !== 'downloading') return;
      setState({ percent: Math.max(0, Math.min(99, Math.round((p && p.percent) || 0))) });
    });
    au.on('update-downloaded', (i) => setState({ status: 'ready', version: String(i && i.version), percent: 100, checkedAt: now() }));
    au.on('error', (err) => fail(err));
    return au;
  }

  async function checkWithElectronUpdater(token) {
    const updater = ensureAutoUpdater();
    const result = await updater.checkForUpdates();
    if (token.expired) return;
    if (!result) {
      // electron-updater 认为自己没启用（未打包）：不应走到这里，保险起见当作禁用
      setState({ status: 'disabled' });
    } else if (state.status === 'checking') {
      // 事件没来得及改状态时，按结果补上
      setState(result.isUpdateAvailable ? { status: 'downloading', version: String(result.updateInfo && result.updateInfo.version), percent: 0 } : { status: 'latest', checkedAt: now() });
    }
  }

  // ---- Mac：只读 latest.json ----
  async function checkWithLatestJson(token) {
    const base = feedOverride || DEFAULT_FEED;
    const res = await fetchFn(`${base}/latest.json`, {
      signal: AbortSignal.timeout(fetchTimeoutMs),
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`latest.json 请求失败（HTTP ${res.status}）`);
    const parsed = parseLatestJson(await res.json(), arch);
    if (token.expired) return;
    if (!parsed.ok) throw new Error(parsed.error);
    if (isNewerVersion(parsed.version, app.getVersion())) {
      setState({ status: 'manual', version: parsed.version, percent: 0, downloadUrl: parsed.downloadUrl, checkedAt: now() });
    } else {
      setState({ status: 'latest', version: null, percent: 0, downloadUrl: null, checkedAt: now() });
    }
  }

  // ---- 检查（同一时刻只跑一个） ----
  let inflight = null;
  /** 立即检查一次，返回结束时的状态快照。已下好 / 在下载 / 已知有新版（Mac）时不重复检查。 */
  function check() {
    if (!enabled) return Promise.resolve(snapshot());
    if (inflight) return inflight;
    if (state.status === 'ready' || state.status === 'downloading' || state.status === 'manual') return Promise.resolve(snapshot());
    const token = { expired: false };
    setState({ status: 'checking', version: null, percent: 0, downloadUrl: null });
    let timer = null;
    const run = (async () => {
      try {
        await (isMac ? checkWithLatestJson(token) : checkWithElectronUpdater(token));
      } catch (err) {
        if (!token.expired) fail(err);
      }
    })();
    // 看门狗：超过 watchdogMs 还没结果就按出错处理，并放开锁，手动检查一直点得动
    const dog = new Promise((resolve) => {
      timer = setTimeout(() => {
        token.expired = true;
        fail(new Error(`检查超过 ${Math.round(watchdogMs / 1000)} 秒没有结果`));
        resolve();
      }, watchdogMs);
    });
    const p = Promise.race([run, dog]).then(() => {
      clearTimeout(timer);
      if (inflight === p) inflight = null;
      return snapshot();
    });
    inflight = p;
    return p;
  }

  // ---- 定时 ----
  let firstTimer = null;
  let intervalTimer = null;
  function start() {
    if (!enabled || firstTimer || intervalTimer) return;
    firstTimer = setTimeout(() => void check(), firstCheckDelayMs);
    intervalTimer = setInterval(() => void check(), checkIntervalMs);
    firstTimer.unref?.();
    intervalTimer.unref?.();
  }
  function dispose() {
    clearTimeout(firstTimer);
    clearInterval(intervalTimer);
    firstTimer = intervalTimer = null;
  }

  /** 「现在重启」：静默安装并在装完后重新打开。只有 ready 时有效。 */
  function quitAndInstall() {
    if (!enabled || isMac || state.status !== 'ready' || !au) return false;
    try {
      au.quitAndInstall(true, true);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }

  /** Mac「去下载」：用系统浏览器打开 downloadUrl，只放行白名单地址。 */
  function openDownload() {
    if (state.status !== 'manual' || !isAllowedDownloadUrl(state.downloadUrl)) {
      warn('拒绝打开下载地址（状态不对或地址不在白名单内）');
      return false;
    }
    Promise.resolve(shell.openExternal(state.downloadUrl)).catch((err) => warn(`打开下载页失败：${err && err.message}`));
    return true;
  }

  return { getState: snapshot, check, start, dispose, quitAndInstall, openDownload };
}

module.exports = {
  createUpdater,
  parseVersion,
  compareVersions,
  isNewerVersion,
  parseFeedOverride,
  feedArgFrom,
  isAllowedDownloadUrl,
  parseLatestJson,
  DEFAULT_FEED,
  DOWNLOAD_HOSTS,
  FIRST_CHECK_DELAY_MS,
  CHECK_INTERVAL_MS,
  WATCHDOG_MS,
  FETCH_TIMEOUT_MS,
};
