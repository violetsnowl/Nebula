/**
 * 生成官网与 macOS 自动更新读取的 `latest.json`（格式见发布第 1 步 C 简报）。
 * 用法：
 *   node scripts/make-latest-json.mjs --version 0.9.1 --page https://github.com/violetsnowl/Lyrae/releases/tag/v0.9.1 --dir ./assets [--out ./assets/latest.json] [--allow-missing]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_FEED = 'https://update.lyrae.top';
const DEFAULT_PAGE_PREFIX = 'https://github.com/violetsnowl/Lyrae/releases/tag/v';
const VERSION_RE = /^\d+\.\d+\.\d+$/;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function listFilesRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/**
 * 在产物目录中匹配各平台安装包（只认当前版本的正式包命名）。
 * @returns {Record<'mac-arm64'|'mac-x64'|'win-x64'|'linux-x64', string>} 各键值为纯文件名
 */
export function findReleaseAssets(artifactsDir, version) {
  if (!VERSION_RE.test(version)) throw new Error(`version 必须是 x.y.z，收到「${version}」`);
  const ver = escapeRegExp(version);
  const patterns = {
    'mac-arm64': new RegExp(`^Lyrae-${ver}-mac-arm64\\.dmg$`),
    'mac-x64': new RegExp(`^Lyrae-${ver}-mac-x64\\.dmg$`),
    'win-x64': new RegExp(`^Lyrae-Setup-${ver}\\.exe$`),
    'linux-x64': new RegExp(`^Lyrae-${ver}-linux-(?:x86_64|amd64|x64)\\.AppImage$`),
  };
  const files = listFilesRecursive(artifactsDir);
  const found = {};
  for (const filePath of files) {
    const name = path.basename(filePath);
    for (const [key, re] of Object.entries(patterns)) {
      if (re.test(name)) {
        if (found[key] && found[key] !== name) throw new Error(`发现多个 ${key} 安装包：${found[key]}、${name}`);
        found[key] = name;
      }
    }
  }
  return found;
}

/**
 * 组装 latest.json 对象并校验完整性。
 */
export function buildLatestJson({ version, page, dir, date, notes, feedUrl = DEFAULT_FEED, allowMissing = false }) {
  if (!VERSION_RE.test(version)) throw new Error(`version 必须是 x.y.z，收到「${version}」`);
  const cleanFeed = String(feedUrl || DEFAULT_FEED).replace(/\/+$/, '');
  const resolvedPage = page || `${DEFAULT_PAGE_PREFIX}${version}`;
  if (!/^https:\/\//.test(resolvedPage)) throw new Error(`page 必须是 https 地址，收到「${resolvedPage}」`);

  const found = findReleaseAssets(dir, version);
  const expectedKeys = ['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64'];
  const missing = expectedKeys.filter((k) => !found[k]);
  if (!allowMissing && missing.length) {
    throw new Error(`产物目录缺少安装包（${missing.join(', ')}），目录：${dir}`);
  }

  const files = {};
  for (const key of expectedKeys) {
    if (found[key]) files[key] = `${cleanFeed}/${found[key]}`;
  }

  return {
    version,
    date: date || new Date().toISOString().slice(0, 10),
    notes: notes || `Lyrae v${version}`,
    page: resolvedPage,
    files,
  };
}

function parseCli(argv) {
  const opts = { allowMissing: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allow-missing') {
      opts.allowMissing = true;
      continue;
    }
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺少值`);
      return argv[++i];
    };
    if (a === '--version') opts.version = next();
    else if (a === '--page' || a === '--release-url') opts.page = next();
    else if (a === '--dir') opts.dir = next();
    else if (a === '--out') opts.out = next();
    else if (a === '--date') opts.date = next();
    else if (a === '--notes') opts.notes = next();
    else if (a === '--feed') opts.feedUrl = next();
    else throw new Error(`未知参数：${a}`);
  }
  if (!opts.version) throw new Error('缺少 --version <x.y.z>');
  if (!opts.dir) throw new Error('缺少 --dir <产物目录>');
  return opts;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const opts = parseCli(process.argv.slice(2));
  const dir = path.resolve(opts.dir);
  const out = path.resolve(opts.out || path.join(dir, 'latest.json'));
  const json = buildLatestJson({ ...opts, dir });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(json, null, 2) + '\n', 'utf8');
  console.log(`[latest.json] 已生成 ${out}（files: ${Object.keys(json.files).join(', ') || '无'}）`);
}
