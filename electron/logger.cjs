// 主进程日志文件（E10）：console.log / info / warn / error 照常输出，同时写进 <userData>/logs/main.log。
// - 每行带本地时间戳和级别；单文件超过上限就轮转（main.log → main.log.1 → main.log.2），总共保留 keep 份；
// - 写文件之前一律脱敏：Cookie、令牌、密码、授权头不落盘（现有日志本来就不打这些，这是兜底）；
// - 写不进去（目录被占、磁盘满）就静默放弃，绝不影响应用；
// - 不引入第三方依赖。纯逻辑，可单测（scripts/native-regression.cjs）。
const fs = require('fs');
const path = require('path');
const util = require('util');

const MASK = '***';
const MAX_LINE = 8000;

// 值要抹掉的字段名（不区分大小写）：各平台的登录凭据、OAuth 令牌、通用的密码 / 密钥 / 会话字段
const SECRET_KEYS = [
  'cookies?',
  'set-cookie',
  'authorization',
  'proxy-authorization',
  '[a-z0-9_-]*token[a-z0-9_-]*',
  'password',
  'passwd',
  'pwd',
  'secret',
  'client_?secret',
  'api_?key',
  'code_?verifier',
  'verifier',
  'music_?u',
  'music_?key',
  'qm_?keyst',
  'qqmusic_?key',
  'p_l?skey',
  'l?skey',
  'wxskey',
  'kugoo',
  'kugooid',
  'sid',
  'websid',
  'sess(?:ion)?_?id',
  'sessdata',
  'ticket',
  'signature',
  '__csrf',
].join('|');

const RULES = [
  // 整行的请求 / 响应头：Cookie: a=b; c=d
  [/\b((?:set-)?cookie|(?:proxy-)?authorization)(\s*:\s*)[^\r\n]*/gi, `$1$2${MASK}`],
  // Bearer / Basic 凭据
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/g, `$1 ${MASK}`],
  // JWT
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g, MASK],
  // JSON 里的字段："password":"…"（整串抹掉，值里有空格、分号也一样）
  [new RegExp(`("(?:${SECRET_KEYS})"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"`, 'gi'), `$1"${MASK}"`],
  // 字段=值 / 字段: 值（地址查询串、Cookie 串、普通文本）
  [new RegExp(`(?<![A-Za-z0-9])((?:${SECRET_KEYS})\\s*[=:]\\s*)(["']?)[^\\s;&"',}\\]]+\\2`, 'gi'), `$1${MASK}`],
];

function redact(text) {
  let out = String(text);
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return out;
}

function formatArgs(args) {
  if (typeof args[0] === 'string' && /%[sdifjoOc%]/.test(args[0])) return util.format(...args);
  return args
    .map((a) => {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.stack || `${a.name}: ${a.message}`;
      if (a === undefined) return 'undefined';
      try {
        const j = JSON.stringify(a);
        return j === undefined ? String(a) : j;
      } catch {
        return util.inspect(a, { depth: 2, breakLength: Infinity });
      }
    })
    .join(' ');
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
function timestamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/**
 * @param {{ dir: string, name?: string, maxBytes?: number, keep?: number, now?: () => Date }} opts
 */
function createFileLogger({ dir, name = 'main.log', maxBytes = 5 * 1024 * 1024, keep = 3, now = () => new Date() }) {
  const file = path.join(dir, name);
  let size = -1; // -1：还没量过
  let dead = false;

  function open() {
    fs.mkdirSync(dir, { recursive: true });
    try {
      size = fs.statSync(file).size;
    } catch {
      size = 0;
    }
  }

  function rotate() {
    // main.log.(keep-2) 是最老的一份，直接被覆盖掉；其余依次往后挪一位
    for (let i = keep - 2; i >= 1; i--) {
      const from = path.join(dir, `${name}.${i}`);
      const to = path.join(dir, `${name}.${i + 1}`);
      try {
        if (i + 1 >= keep) fs.rmSync(to, { force: true });
        if (fs.existsSync(from)) fs.renameSync(from, to);
      } catch {
        /* 挪不动就算了，下面照样新开 */
      }
    }
    try {
      if (keep <= 1) fs.rmSync(file, { force: true });
      else fs.renameSync(file, path.join(dir, `${name}.1`));
    } catch {
      /* 同上 */
    }
    size = 0;
  }

  return {
    file,
    write(level, message) {
      if (dead) return;
      try {
        if (size < 0) open();
        let text = redact(message);
        if (text.length > MAX_LINE) text = `${text.slice(0, MAX_LINE)}…（已截断）`;
        const line = `${timestamp(now())} ${level} ${text.replace(/\r?\n/g, '\n  ')}\n`;
        const bytes = Buffer.byteLength(line);
        if (size > 0 && size + bytes > maxBytes) rotate();
        fs.appendFileSync(file, line);
        size += bytes;
      } catch {
        dead = true; // 写不进去：本次运行不再尝试
      }
    },
    close() {
      dead = true;
    },
  };
}

/** 让 console 的 log / info / warn / error 同时写文件；返回还原函数。原有的控制台输出不变。 */
function mirrorConsole(logger, target = console) {
  const levels = { log: 'INFO', info: 'INFO', warn: 'WARN', error: 'ERROR' };
  const originals = {};
  for (const [method, level] of Object.entries(levels)) {
    originals[method] = target[method];
    target[method] = (...args) => {
      try {
        logger.write(level, formatArgs(args));
      } catch {
        /* 日志出错不能影响业务 */
      }
      return originals[method].apply(target, args);
    };
  }
  return () => {
    for (const [method, fn] of Object.entries(originals)) target[method] = fn;
  };
}

module.exports = { redact, formatArgs, createFileLogger, mirrorConsole, timestamp };
