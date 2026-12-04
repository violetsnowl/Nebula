/**
 * 打包脚本（Lyrae）：`node scripts/package-app.mjs --win | --mac | --linux`
 * 一般经 `pnpm package:win` 调用（先 build:desktop 出 dist/ 和 dist-main/）。
 * 测试包（本机验收整包更新用）：加 `--version <x.y.z> --test-user-data-dir <绝对路径>`，产物在 lyrae-dist/test-builds/<版本>/，
 * 细节见 scripts/package-args.mjs。
 *
 * 为什么要暂存目录：仓库用 pnpm（符号链接式 node_modules），electron-builder 直接打会漏依赖、带进一堆开发依赖。
 * 所以单独拼一个干净目录，只放运行时要的东西，再让 electron-builder 在那里打包：
 *   1) 清空并新建暂存目录；
 *   2) 拷 build/app-deps/ 的 package.json + package-lock.json，npm ci --omit=dev 装运行时依赖；
 *   3) 装完以后再改写暂存目录的 package.json（名字 / 版本 / main 等，保留 dependencies）；
 *   4) 拷运行时文件，位置与仓库相同（主进程按相对路径读）；
 *   5) 调 electron-builder。
 * 产物、暂存目录都在仓库外的同级目录 lyrae-dist/；下载缓存指到 E 盘（只在本脚本的进程里设，不改系统环境变量）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { assertTestFieldPolicy, buildStagedPackage, parsePackageArgs } from './package-args.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.resolve(process.env.LYRAE_DIST_DIR || path.join(root, '..', 'lyrae-dist'));
const staging = path.join(distRoot, 'staging');

let args;
try {
  args = parsePackageArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
const { platform, version: versionOverride, testUserDataDir, testNativeShell } = args;
// 测试包输出到 lyrae-dist/test-builds/<版本>/，不和正式产物混在一起
const outputDir = testUserDataDir || testNativeShell ? path.join(distRoot, 'test-builds', versionOverride) : distRoot;

// ---- 下载缓存放 E 盘（C 盘只出不进）。只在本进程里设，子进程（npm、electron-builder）继承 ----
const cacheRoot = process.env.LYRAE_CACHE_ROOT || (process.platform === 'win32' ? 'E:\\devtools' : '');
if (cacheRoot) {
  process.env.ELECTRON_CACHE = path.join(cacheRoot, 'electron-cache', 'electron');
  process.env.ELECTRON_BUILDER_CACHE = path.join(cacheRoot, 'electron-cache', 'builder');
  process.env.npm_config_cache = path.join(cacheRoot, 'npm-cache');
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version;

// ---- 解灰引擎不进安装包 ----
// 网易云接口库的 song_url_v1.js 在函数体开头无条件 require unblockmusic-utils（它会拉进整套解灰服务端
// @unblockneteasemusic/server 和 node-windows 的提权 / 装服务 exe）。直接删掉会让网易云取链挂掉，
// 所以换成只有 matchID 的禁用桩：库里用到的导出只有 matchID（song_url_match / song_url_v1 / server.js），调用即抛错。
const UNBLOCK_UTILS = path.join('node_modules', '@neteasecloudmusicapienhanced', 'unblockmusic-utils');
const UNBLOCK_STUB_PKG =
  JSON.stringify(
    {
      name: '@neteasecloudmusicapienhanced/unblockmusic-utils',
      version: '0.0.0-lyrae-disabled',
      description: 'Lyrae 的禁用桩：不支持「解灰」，调用即抛错。',
      main: 'index.js',
      private: true,
    },
    null,
    2,
  ) + '\n';
const UNBLOCK_STUB_INDEX = `'use strict';
// Lyrae 的禁用桩：不支持「解灰」（用别的音源替换网易云无法播放的链接，绕过付费权限）。
// 网易云接口库只用到 matchID；调用一律抛错。
function matchID() {
  throw new Error('Lyrae 不支持解灰：该功能已被移除');
}
module.exports = { matchID };
`;

/** 删掉 node_modules 里从依赖根出发走不到的包（只在换掉解灰引擎之后用：它拖进来的几十个包就此无人依赖）。返回被删的包名。 */
function pruneUnreachable(appDir) {
  const nm = path.join(appDir, 'node_modules');
  const readPkg = (dir) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    } catch {
      return null;
    }
  };
  // 与 Node 的解析一致：从包所在目录起逐级往上找 node_modules/<name>
  const resolveDir = (fromDir, name) => {
    for (let dir = fromDir; ; dir = path.dirname(dir)) {
      const cand = path.join(dir, 'node_modules', name);
      if (fs.existsSync(path.join(cand, 'package.json'))) return cand;
      if (dir === appDir || dir === path.dirname(dir)) return null;
    }
  };
  const reached = new Set();
  const walk = (dir, pkg) => {
    if (reached.has(dir)) return;
    reached.add(dir);
    const deps = { ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies };
    for (const name of Object.keys(deps)) {
      const d = resolveDir(dir, name);
      const p = d && readPkg(d);
      if (p) walk(d, p);
    }
  };
  walk(appDir, readPkg(appDir));
  const removed = [];
  const scan = (modulesDir) => {
    for (const entry of fs.readdirSync(modulesDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
      const dirs = entry.name.startsWith('@')
        ? fs.readdirSync(path.join(modulesDir, entry.name)).map((n) => path.join(modulesDir, entry.name, n))
        : [path.join(modulesDir, entry.name)];
      for (const dir of dirs) {
        if (!reached.has(dir)) {
          removed.push(path.relative(nm, dir).split(path.sep).join('/'));
          fs.rmSync(dir, { recursive: true, force: true });
        } else if (fs.existsSync(path.join(dir, 'node_modules'))) scan(path.join(dir, 'node_modules'));
      }
      if (entry.name.startsWith('@') && !fs.readdirSync(path.join(modulesDir, entry.name)).length) fs.rmSync(path.join(modulesDir, entry.name), { recursive: true, force: true });
    }
  };
  scan(nm);
  return removed;
}

/** 硬检查：任何一条命中就让打包失败。别放宽——真有本来就该有的原生文件，停下来问。 */
function assertCleanDeps(appDir) {
  const nm = path.join(appDir, 'node_modules');
  const problems = [];
  const walkFiles = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '@unblockneteasemusic') problems.push(`出现 @unblockneteasemusic 目录：${path.relative(appDir, full)}`);
        walkFiles(full);
      } else if (/\.(exe|dll|node)$/i.test(e.name)) problems.push(`出现原生 / 可执行文件：${path.relative(appDir, full)}`);
    }
  };
  walkFiles(nm);
  const stub = path.join(appDir, UNBLOCK_UTILS);
  let ok = false;
  try {
    ok =
      fs.readFileSync(path.join(stub, 'package.json'), 'utf8') === UNBLOCK_STUB_PKG &&
      fs.readFileSync(path.join(stub, 'index.js'), 'utf8') === UNBLOCK_STUB_INDEX &&
      fs.readdirSync(stub).sort().join() === 'index.js,package.json';
  } catch {
    /* 不存在也算不是桩 */
  }
  if (!ok) problems.push('unblockmusic-utils 不是Lyrae 的禁用桩');
  if (problems.length) throw new Error('安装包依赖硬检查未通过：\n  ' + problems.join('\n  '));
}

function step(msg) {
  console.log(`\n[打包] ${msg}`);
}
function run(cmd, args, cwd) {
  // Windows 上 npm 是 npm.cmd，需要经 shell；参数全是脚本里写死的，没有外部输入
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 失败（退出码 ${r.status}）`);
}
function copyInto(rel, filter) {
  const from = path.join(root, rel);
  if (!fs.existsSync(from)) throw new Error(`缺少 ${rel}（先跑 pnpm build:desktop？）`);
  fs.cpSync(from, path.join(staging, rel), { recursive: true, filter });
}

const started = Date.now();
if (versionOverride) console.warn(`\n[打包] 注意：版本号被 --version 覆盖为 ${versionOverride}（仓库根 package.json 不变）`);
if (testUserDataDir) {
  console.warn('\n' + '='.repeat(72));
  console.warn(`[打包] 这是测试包！版本 ${versionOverride}，用户数据目录固定为 ${testUserDataDir}`);
  console.warn(`[打包] 产物在 ${outputDir}，只用来本机验收，绝不能发布。`);
  console.warn('='.repeat(72));
}

// 1) 清空并新建暂存目录（只动 lyrae-dist/staging，别处一概不碰）
step(`清空暂存目录 ${staging}`);
if (path.basename(staging) !== 'staging' || path.dirname(staging) !== distRoot) throw new Error('暂存目录路径异常');
fs.rmSync(staging, { recursive: true, force: true });
fs.mkdirSync(staging, { recursive: true });

// 2) 依赖清单 → npm ci（锁文件平时只读，打包不改写）
step('拷依赖清单并 npm ci --omit=dev');
for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(root, 'build', 'app-deps', f), path.join(staging, f));
run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], staging);

// 3) 装完以后再改写 package.json：名字 / 版本 / 入口等取自根 package.json，保留装好的 dependencies
step('改写暂存目录 package.json');
const stagedPkg = JSON.parse(fs.readFileSync(path.join(staging, 'package.json'), 'utf8'));
const finalPkg = buildStagedPackage({ rootPkg, stagedPkg, version: versionOverride, testUserDataDir, testNativeShell });
assertTestFieldPolicy(finalPkg, testUserDataDir, testNativeShell);
fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify(finalPkg, null, 2) + '\n');
// 再从磁盘读回来断一次：以实际写进去的文件为准
assertTestFieldPolicy(JSON.parse(fs.readFileSync(path.join(staging, 'package.json'), 'utf8')), testUserDataDir, testNativeShell);

// 3b) 解灰引擎不进安装包：换成禁用桩，删掉它拖进来的服务端，再清掉因此无人依赖的包
step('换掉解灰引擎（禁用桩），清理无人依赖的包');
fs.rmSync(path.join(staging, UNBLOCK_UTILS), { recursive: true, force: true });
fs.mkdirSync(path.join(staging, UNBLOCK_UTILS), { recursive: true });
fs.writeFileSync(path.join(staging, UNBLOCK_UTILS, 'package.json'), UNBLOCK_STUB_PKG);
fs.writeFileSync(path.join(staging, UNBLOCK_UTILS, 'index.js'), UNBLOCK_STUB_INDEX);
for (const p of ['@unblockneteasemusic', 'node-windows']) fs.rmSync(path.join(staging, 'node_modules', p), { recursive: true, force: true });
const pruned = pruneUnreachable(staging);
console.log(`[打包] 清掉 ${pruned.length} 个无人依赖的包：${pruned.join(', ')}`);
assertCleanDeps(staging);

// 4) 拷运行时文件，保持与仓库相同的相对位置
step('拷运行时文件');
copyInto('dist'); // 渲染层
copyInto('dist-main'); // 后端 bundle
copyInto('electron', (src) => !fs.statSync(src).isFile() || src.endsWith('.cjs')); // 主进程 / preload
copyInto('src/main/login/qishui-sign-engine'); // 汽水登录运行时按 ../src/main/login/qishui-sign-engine 读
copyInto('build', (src) => {
  // 只要图标：主进程 path.join(__dirname,'..','build', icon.*) 给窗口设图标，electron-builder 也从这里取
  if (src === path.join(root, 'build')) return true;
  // 任务栏缩略图按钮的图标 build/thumbar/*.png（electron/thumbar.cjs 运行时读）
  if (src === path.join(root, 'build', 'thumbar')) return true;
  if (path.dirname(src) === path.join(root, 'build', 'thumbar')) return /\.png$/.test(src);
  return path.basename(path.dirname(src)) === 'build' && (/^icon\.[^.]+$/.test(path.basename(src)) || path.basename(src) === 'dmg-background.png');
});

function localElectronDist() {
  if (platform !== 'win' || process.platform !== 'win32') return undefined;
  const dir = path.join(root, 'node_modules', 'electron', 'dist');
  return fs.existsSync(path.join(dir, 'electron.exe')) ? dir : undefined;
}

// 5) electron-builder
step(`electron-builder（Electron ${electronVersion}，目标 ${platform}）`);
const { build, Platform } = require('electron-builder');
const createConfig = require(path.join(root, 'build', 'electron-builder.config.cjs'));
const config = createConfig({
  electronVersion,
  // 本机打 Windows 时优先用仓库里已有的 Electron（省一次下载）；那个目录不存在（比如 CI 上 pnpm 没跑 electron 的
  // 安装脚本）就交给 electron-builder 自己下载对应版本，和 Mac、Linux 一样（#408）
  electronDist: localElectronDist(),
  outputDir,
  stagingDir: staging,
});
process.chdir(staging);
await build({
  projectDir: staging,
  targets: { win: Platform.WINDOWS, mac: Platform.MAC, linux: Platform.LINUX }[platform].createTarget(),
  config,
  publish: 'never',
});

console.log(`\n[打包] 完成，用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒，产物在 ${outputDir}`);
