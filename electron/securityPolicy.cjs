// 主进程的安全策略（纯函数，可单测，见 scripts/native-regression.cjs）：
// 外链白名单（E7）、主窗口允许的导航（E6）、正式包要吞掉的快捷键（E4）、渲染进程崩溃重载节流（E11）、
// 开发用开关在正式包里是否生效（E8）。不 require electron，调用方把 app.isPackaged 之类传进来。
const { fileURLToPath } = require('url');
const path = require('path');

/** 交给系统去打开的协议白名单：网页和邮件，其余（file: / ms-settings: / search-ms: / javascript: …）一律拒绝。 */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

function isAllowedExternalUrl(raw) {
  if (typeof raw !== 'string') return false;
  const text = raw.trim();
  // 没有协议（或相对地址）直接拒绝；new URL 对没有协议的字符串会抛错
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) return false;
  let u;
  try {
    u = new URL(text);
  } catch {
    return false;
  }
  return EXTERNAL_PROTOCOLS.has(u.protocol);
}

/** 写日志用：只留协议和主机，路径、查询串（可能带令牌）和 data: 正文都不记。 */
function describeUrl(raw) {
  const text = String(raw ?? '').trim();
  try {
    const u = new URL(text);
    return u.host ? `${u.protocol}//${u.host}` : `${u.protocol}…`;
  } catch {
    return '（无协议或无法解析）';
  }
}

/**
 * 开发服务器地址：只在开发版（未打包）里生效。正式包忽略环境变量 VITE_DEV_SERVER_URL，
 * 否则设了它就能让主窗口加载外部网页，而那个网页拿得到我们的内部接口。
 */
function resolveDevUrl(env, isPackaged) {
  if (isPackaged) return '';
  const v = env && env.VITE_DEV_SERVER_URL;
  return typeof v === 'string' ? v : '';
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * 主窗口主框架的导航是否属于应用自己的页面：开发服务器（同源）或 dist/index.html（查询串、哈希随意）。
 * 其余一律拦：拖一个文件进窗口会导航到 file:///那个文件，拖一个链接会导航到那个网址，都会让主窗口白屏。
 */
function isAppNavigation(target, { devUrl, indexHtmlPath }) {
  let u;
  try {
    u = new URL(String(target));
  } catch {
    return false;
  }
  if (devUrl) {
    try {
      const dev = new URL(devUrl);
      if (u.origin !== 'null' && u.origin === dev.origin) return true;
    } catch {
      /* 开发地址写坏了：当作没有 */
    }
  }
  if (u.protocol === 'file:' && indexHtmlPath) {
    try {
      return samePath(fileURLToPath(u), indexHtmlPath);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * 键盘输入归类：'reload' | 'hard-reload' | 'devtools' | null。
 * Ctrl+R / Cmd+R、F5 → reload；Ctrl+Shift+R → hard-reload；Ctrl+Shift+I、Cmd+Alt+I、F12 → devtools。
 * 只看按下（keyDown / rawKeyDown）。输入框里的 Ctrl+C / V / X / A / Z 不在其中，原样放行。
 */
function classifyShortcut(input) {
  if (!input || (input.type !== 'keyDown' && input.type !== 'rawKeyDown')) return null;
  const key = String(input.key || '').toLowerCase();
  const mod = !!(input.control || input.meta);
  if (key === 'f5') return 'reload';
  if (key === 'f12') return 'devtools';
  if (key === 'r' && mod && !input.alt) return input.shift ? 'hard-reload' : 'reload';
  if (key === 'i' && mod && (input.shift || input.alt)) return 'devtools';
  return null;
}

/** 正式包里要吞掉刷新和开发者工具的快捷键。 */
function shouldBlockShortcut(input, isPackaged) {
  return !!isPackaged && classifyShortcut(input) !== null;
}

/**
 * 渲染进程崩溃的处理：不是正常退出才处理；第一次自动重载，60 秒内第二次就不再重载（避免死循环），只记日志。
 * 返回 'ignore' | 'reload' | 'give-up'。
 */
function createCrashGuard({ windowMs = 60_000, now = Date.now } = {}) {
  let last = -Infinity;
  return {
    decide(reason) {
      if (reason === 'clean-exit') return 'ignore';
      const t = now();
      if (t - last < windowMs) return 'give-up';
      last = t; // 只有真的重载过才记时间：放弃的那几次不顺延窗口
      return 'reload';
    },
  };
}

module.exports = {
  EXTERNAL_PROTOCOLS,
  isAllowedExternalUrl,
  describeUrl,
  resolveDevUrl,
  isAppNavigation,
  classifyShortcut,
  shouldBlockShortcut,
  createCrashGuard,
};
