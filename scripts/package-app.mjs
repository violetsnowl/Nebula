/**
 * 打包脚本（天琴 / Lyrae）：`node scripts/package-app.mjs --win | --mac | --linux`
 * 一般经 `pnpm package:win` 调用（先 build:desktop 出 dist/ 和 dist-main/）。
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

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.resolve(process.env.LYRAE_DIST_DIR || path.join(root, '..', 'lyrae-dist'));
const staging = path.join(distRoot, 'staging');

const platform = process.argv.includes('--win')
  ? 'win'
  : process.argv.includes('--mac')
    ? 'mac'
    : process.argv.includes('--linux')
      ? 'linux'
      : null;
if (!platform) {
  console.error('用法：node scripts/package-app.mjs --win | --mac | --linux');
  process.exit(2);
}

// ---- 下载缓存放 E 盘（C 盘只出不进）。只在本进程里设，子进程（npm、electron-builder）继承 ----
const cacheRoot = process.env.LYRAE_CACHE_ROOT || (process.platform === 'win32' ? 'E:\\devtools' : '');
if (cacheRoot) {
  process.env.ELECTRON_CACHE = path.join(cacheRoot, 'electron-cache', 'electron');
  process.env.ELECTRON_BUILDER_CACHE = path.join(cacheRoot, 'electron-cache', 'builder');
  process.env.npm_config_cache = path.join(cacheRoot, 'npm-cache');
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version;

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
const finalPkg = {
  name: rootPkg.name,
  productName: rootPkg.productName,
  version: rootPkg.version,
  description: rootPkg.description,
  main: 'electron/main.cjs',
  // 根 package.json 暂时没有 author：不写的话 exe 的「公司名」会留着 Electron 自带的 GitHub, Inc.，安装信息的发布者也是空的
  author: rootPkg.author ?? 'Lyrae',
  license: rootPkg.license,
  dependencies: stagedPkg.dependencies,
};
for (const k of Object.keys(finalPkg)) if (finalPkg[k] === undefined) delete finalPkg[k];
fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify(finalPkg, null, 2) + '\n');

// 4) 拷运行时文件，保持与仓库相同的相对位置
step('拷运行时文件');
copyInto('dist'); // 渲染层
copyInto('dist-main'); // 后端 bundle
copyInto('electron', (src) => !fs.statSync(src).isFile() || src.endsWith('.cjs')); // 主进程 / preload
copyInto('src/main/login/qishui-sign-engine'); // 汽水登录运行时按 ../src/main/login/qishui-sign-engine 读
copyInto('build', (src) => {
  // 只要图标：主进程 path.join(__dirname,'..','build', icon.*) 给窗口设图标，electron-builder 也从这里取
  if (src === path.join(root, 'build')) return true;
  return path.basename(path.dirname(src)) === 'build' && /^icon\.[^.]+$/.test(path.basename(src));
});

// 5) electron-builder
step(`electron-builder（Electron ${electronVersion}，目标 ${platform}）`);
const { build, Platform } = require('electron-builder');
const createConfig = require(path.join(root, 'build', 'electron-builder.config.cjs'));
const config = createConfig({
  electronVersion,
  // 只在「本机打 Windows」时用仓库里已有的 Electron；CI 在别的系统上打包，由 electron-builder 下载对应架构的
  electronDist: platform === 'win' && process.platform === 'win32' ? path.join(root, 'node_modules', 'electron', 'dist') : undefined,
  outputDir: distRoot,
});
process.chdir(staging);
await build({
  projectDir: staging,
  targets: { win: Platform.WINDOWS, mac: Platform.MAC, linux: Platform.LINUX }[platform].createTarget(),
  config,
  publish: 'never',
});

console.log(`\n[打包] 完成，用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒，产物在 ${distRoot}`);
