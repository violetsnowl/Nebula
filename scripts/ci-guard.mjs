/**
 * CI 发布前护栏与产物收集校验（只查不发）。
 * 子命令：
 *   --check-tag <vX.Y.Z> [--pkg <package.json>] [--github-output]
 *   --resolve-version [--input-version <x.y.z>] [--pkg <package.json>] [--github-output]
 *   --check-staging <stagingDir> [--expect-version <x.y.z>]
 *   --collect-assets --platform <win|mac|linux> --version <x.y.z> --dist <distDir> --out <releaseAssetsDir>
 *   --check-release-assets --version <x.y.z> --dir <allAssetsDir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertTestFieldPolicy } from './package-args.mjs';

const VERSION_RE = /^\d+\.\d+\.\d+$/;

export function isPrereleaseVersion(version) {
  if (!VERSION_RE.test(version)) throw new Error(`版本号必须是 x.y.z，收到「${version}」`);
  return Number(version.split('.')[0]) < 1;
}

export function checkTagMatchesPkg({ tag, rootPkg }) {
  if (typeof tag !== 'string' || !tag.startsWith('v')) throw new Error(`Tag 必须以 v 开头，收到「${tag}」`);
  const version = tag.slice(1);
  if (!VERSION_RE.test(version)) throw new Error(`Tag 版本号必须是 vX.Y.Z，收到「${tag}」`);
  if (!rootPkg || rootPkg.version !== version) {
    throw new Error(`Tag 版本（${version}）与根 package.json 版本（${rootPkg?.version}）不一致，禁止发布`);
  }
  return { version, prerelease: isPrereleaseVersion(version), override_version: false };
}

export function resolveDispatchVersion({ inputVersion, rootPkg }) {
  const raw = String(inputVersion || '').trim();
  const version = raw || rootPkg?.version;
  if (!VERSION_RE.test(version || '')) throw new Error(`版本必须是 x.y.z，收到「${version}」`);
  return { version, prerelease: isPrereleaseVersion(version), override_version: version !== rootPkg?.version };
}

export function checkStagedApp(stagingDir, expectVersion) {
  const pkgPath = path.join(stagingDir, 'package.json');
  if (!fs.existsSync(pkgPath)) throw new Error(`缺少暂存目录 package.json：${pkgPath}`);
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assertTestFieldPolicy(pkg, undefined, false);
  if (expectVersion && pkg.version !== expectVersion) {
    throw new Error(`暂存目录 package.json 版本（${pkg.version}）与期望版本（${expectVersion}）不一致`);
  }
  const nm = path.join(stagingDir, 'node_modules');
  if (!fs.existsSync(nm)) throw new Error(`缺少暂存目录 node_modules：${nm}`);
  const problems = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '@unblockneteasemusic') problems.push(`发现禁止目录：${path.relative(stagingDir, full)}`);
        walk(full);
      } else if (/\.(exe|dll|node)$/i.test(e.name)) {
        problems.push(`发现原生 / 可执行文件：${path.relative(stagingDir, full)}`);
      }
    }
  };
  walk(nm);
  const stubDir = path.join(nm, '@neteasecloudmusicapienhanced', 'unblockmusic-utils');
  let hasStub = false;
  try {
    const stubPkg = JSON.parse(fs.readFileSync(path.join(stubDir, 'package.json'), 'utf8'));
    hasStub = stubPkg.version === '0.0.0-lyrae-disabled';
  } catch {
    /* ignore */
  }
  if (!hasStub) problems.push('unblockmusic-utils 不是禁用桩');
  if (problems.length) throw new Error('暂存目录发布前检查未通过：\n  ' + problems.join('\n  '));
  return pkg;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function collectAndVerifyAssets({ distDir, outDir, platform, version }) {
  if (!VERSION_RE.test(version)) throw new Error(`version 必须是 x.y.z，收到「${version}」`);
  const ver = escapeRegExp(version);
  const rulesByPlatform = {
    win: [
      { key: 'win-exe', re: new RegExp(`^Lyrae-Setup-${ver}\\.exe$`), required: true },
      { key: 'win-blockmap', re: new RegExp(`^Lyrae-Setup-${ver}\\.exe\\.blockmap$`), required: true },
      { key: 'win-yml', re: /^latest\.yml$/, required: true },
    ],
    mac: [
      { key: 'mac-arm64-dmg', re: new RegExp(`^Lyrae-${ver}-mac-arm64\\.dmg$`), required: true },
      { key: 'mac-arm64-dmg-blockmap', re: new RegExp(`^Lyrae-${ver}-mac-arm64\\.dmg\\.blockmap$`), required: true },
      { key: 'mac-x64-dmg', re: new RegExp(`^Lyrae-${ver}-mac-x64\\.dmg$`), required: true },
      { key: 'mac-x64-dmg-blockmap', re: new RegExp(`^Lyrae-${ver}-mac-x64\\.dmg\\.blockmap$`), required: true },
      { key: 'mac-arm64-zip', re: new RegExp(`^Lyrae-${ver}-mac-arm64\\.zip$`), required: true },
      { key: 'mac-arm64-zip-blockmap', re: new RegExp(`^Lyrae-${ver}-mac-arm64\\.zip\\.blockmap$`), required: true },
      { key: 'mac-x64-zip', re: new RegExp(`^Lyrae-${ver}-mac-x64\\.zip$`), required: true },
      { key: 'mac-x64-zip-blockmap', re: new RegExp(`^Lyrae-${ver}-mac-x64\\.zip\\.blockmap$`), required: true },
      { key: 'mac-yml', re: /^latest-mac\.yml$/, required: true },
    ],
    linux: [
      { key: 'linux-appimage', re: new RegExp(`^Lyrae-${ver}-linux-(?:x86_64|amd64|x64)\\.AppImage$`), required: true },
      { key: 'linux-blockmap', re: new RegExp(`^Lyrae-${ver}-linux-(?:x86_64|amd64|x64)\\.AppImage\\.blockmap$`), required: false },
      { key: 'linux-yml', re: /^latest-linux\.yml$/, required: true },
    ],
  };
  const rules = rulesByPlatform[platform];
  if (!rules) throw new Error(`未知平台：${platform}`);

  const entries = fs.existsSync(distDir) ? fs.readdirSync(distDir, { withFileTypes: true }).filter((e) => e.isFile()) : [];
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const collected = [];
  for (const rule of rules) {
    const matched = entries.filter((e) => rule.re.test(e.name));
    if (rule.required && matched.length === 0) {
      throw new Error(`平台 ${platform} 缺少必须的发布资产（规则 ${rule.key}，目录 ${distDir}）`);
    }
    for (const m of matched) {
      fs.copyFileSync(path.join(distDir, m.name), path.join(outDir, m.name));
      collected.push(m.name);
    }
  }
  return collected;
}

export function checkAllReleaseAssets(allDir, version) {
  if (!VERSION_RE.test(version)) throw new Error(`version 必须是 x.y.z，收到「${version}」`);
  const ver = escapeRegExp(version);
  const files = fs.readdirSync(allDir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
  const required = [
    new RegExp(`^Lyrae-Setup-${ver}\\.exe$`),
    new RegExp(`^Lyrae-Setup-${ver}\\.exe\\.blockmap$`),
    /^latest\.yml$/,
    new RegExp(`^Lyrae-${ver}-mac-arm64\\.dmg$`),
    new RegExp(`^Lyrae-${ver}-mac-arm64\\.dmg\\.blockmap$`),
    new RegExp(`^Lyrae-${ver}-mac-x64\\.dmg$`),
    new RegExp(`^Lyrae-${ver}-mac-x64\\.dmg\\.blockmap$`),
    new RegExp(`^Lyrae-${ver}-mac-arm64\\.zip$`),
    new RegExp(`^Lyrae-${ver}-mac-arm64\\.zip\\.blockmap$`),
    new RegExp(`^Lyrae-${ver}-mac-x64\\.zip$`),
    new RegExp(`^Lyrae-${ver}-mac-x64\\.zip\\.blockmap$`),
    /^latest-mac\.yml$/,
    new RegExp(`^Lyrae-${ver}-linux-(?:x86_64|amd64|x64)\\.AppImage$`),
    /^latest-linux\.yml$/,
    /^latest\.json$/,
  ];
  const missing = required.filter((re) => !files.some((f) => re.test(f)));
  if (missing.length) throw new Error(`Release 资产不齐（目录 ${allDir}）：缺少 ${missing.map(String).join(', ')}`);
  return files;
}

function writeGithubOutput(vars) {
  const out = process.env.GITHUB_OUTPUT;
  if (!out) return;
  const lines = Object.entries(vars).map(([k, v]) => `${k}=${v}`);
  fs.appendFileSync(out, lines.join('\n') + '\n', 'utf8');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const argv = process.argv.slice(2);
  const val = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
  };
  const ghOut = argv.includes('--github-output');
  const pkgFile = path.resolve(val('--pkg') || 'package.json');

  if (argv.includes('--check-tag')) {
    const rootPkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    const res = checkTagMatchesPkg({ tag: val('--check-tag'), rootPkg });
    if (ghOut) writeGithubOutput(res);
    console.log(`[ci-guard] tag 校验通过：version=${res.version} prerelease=${res.prerelease}`);
  } else if (argv.includes('--resolve-version')) {
    const rootPkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    const res = resolveDispatchVersion({ inputVersion: val('--input-version'), rootPkg });
    if (ghOut) writeGithubOutput(res);
    console.log(`[ci-guard] dispatch 版本解析：version=${res.version} prerelease=${res.prerelease}`);
  } else if (argv.includes('--check-staging')) {
    const dir = path.resolve(val('--check-staging') || '');
    const pkg = checkStagedApp(dir, val('--expect-version'));
    console.log(`[ci-guard] 暂存目录校验通过：version=${pkg.version}`);
  } else if (argv.includes('--collect-assets')) {
    const collected = collectAndVerifyAssets({
      distDir: path.resolve(val('--dist') || ''),
      outDir: path.resolve(val('--out') || ''),
      platform: val('--platform'),
      version: val('--version'),
    });
    console.log(`[ci-guard] 已收集 ${collected.length} 个资产：${collected.join(', ')}`);
  } else if (argv.includes('--check-release-assets')) {
    const files = checkAllReleaseAssets(path.resolve(val('--dir') || ''), val('--version'));
    console.log(`[ci-guard] Release 资产齐备（${files.length} 个）：${files.join(', ')}`);
  } else {
    throw new Error('未知指令');
  }
}
