// #392 应用内更新回归：纯逻辑 + 状态机（假的 electron-updater / fetch / 计时器），不联网、不碰真实资料目录
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const {
  createUpdater,
  compareVersions,
  isNewerVersion,
  parseFeedOverride,
  feedArgFrom,
  isAllowedDownloadUrl,
  parseLatestJson,
  DEFAULT_FEED,
} = require('../electron/updater.cjs');
const { testUserDataDirOf } = require('../electron/userDataLocation.cjs');

const cases = [];
const test = (name, fn) => cases.push([name, fn]);
const tick = () => new Promise((r) => setImmediate(r));

// ---------- 版本比较 ----------
test('版本比较：0.9.0 < 0.9.1 < 0.10.0 < 1.0.0，相同不算新', () => {
  const order = ['0.9.0', '0.9.1', '0.10.0', '1.0.0'];
  for (let i = 0; i < order.length; i++) {
    for (let j = 0; j < order.length; j++) {
      assert.equal(compareVersions(order[i], order[j]), Math.sign(i - j), `${order[i]} vs ${order[j]}`);
    }
  }
  assert.equal(isNewerVersion('0.9.1', '0.9.0'), true);
  assert.equal(isNewerVersion('0.9.0', '0.9.0'), false);
  assert.equal(isNewerVersion('0.9.0', '0.9.1'), false);
  assert.equal(isNewerVersion('0.10.0', '0.9.9'), true);
  // 格式不对一律不算新
  for (const bad of ['', 'x', '1.0', '1.0.0-beta', 'v1.0.0', null, undefined, 3]) assert.equal(isNewerVersion(bad, '0.9.0'), false);
  assert.equal(isNewerVersion('1.0.0', 'dev'), false);
});

// ---------- --update-feed ----------
test('--update-feed 只接受回环地址 + 端口', () => {
  assert.equal(parseFeedOverride('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
  assert.equal(parseFeedOverride('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(parseFeedOverride('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080');
  for (const bad of [
    'https://evil.example',
    'http://192.168.1.2:8080',
    'file:///C:/x',
    'https://127.0.0.1:8080', // 只认 http
    'http://127.0.0.1', // 要端口
    'http://127.0.0.1.evil.example:80',
    'http://evil.example@127.0.0.1:80',
    'http://user:pw@127.0.0.1:80',
    'http://127.0.0.1:8080/x',
    'http://127.0.0.1:8080/?a=1',
    'http://0.0.0.0:80',
    'http://[::1]:80',
    '',
    'not a url',
    undefined,
    null,
  ]) {
    assert.equal(parseFeedOverride(bad), null, String(bad));
  }
  assert.equal(feedArgFrom(['a', '--update-feed=http://127.0.0.1:1']), 'http://127.0.0.1:1');
  assert.equal(feedArgFrom(['a']), undefined);
});

// ---------- latest.json ----------
test('latest.json：缺字段 / 类型错误 → 报错，不抛异常', () => {
  const bad = [
    null,
    undefined,
    'str',
    [],
    {},
    { version: 1 },
    { version: '1.0' },
    { version: '1.0.0' }, // 没有任何下载地址
    { version: '1.0.0', files: 'x' },
    { version: '1.0.0', files: { 'mac-arm64': 5 }, page: 7 },
    { version: '1.0.0', files: null, page: null },
  ];
  for (const b of bad) {
    const r = parseLatestJson(b, 'arm64');
    assert.equal(r.ok, false, JSON.stringify(b));
    assert.equal(typeof r.error, 'string');
  }
});

test('latest.json：按架构选 mac-arm64 / mac-x64，缺该架构退回 page', () => {
  const j = {
    version: '0.9.1',
    date: '2026-12-05',
    notes: 'x',
    page: 'https://github.com/violetsnowl/Lyrae/releases/tag/v0.9.1',
    files: {
      'mac-arm64': 'https://update.lyrae.top/Lyrae-0.9.1-mac-arm64.dmg',
      'mac-x64': 'https://update.lyrae.top/Lyrae-0.9.1-mac-x64.dmg',
      'win-x64': 'https://update.lyrae.top/Lyrae-Setup-0.9.1.exe',
    },
  };
  assert.deepEqual(parseLatestJson(j, 'arm64'), { ok: true, version: '0.9.1', downloadUrl: j.files['mac-arm64'] });
  assert.deepEqual(parseLatestJson(j, 'x64'), { ok: true, version: '0.9.1', downloadUrl: j.files['mac-x64'] });
  const noX64 = { ...j, files: { 'mac-arm64': j.files['mac-arm64'] } };
  assert.equal(parseLatestJson(noX64, 'x64').downloadUrl, j.page);
  assert.equal(parseLatestJson({ version: '0.9.1', page: j.page }, 'arm64').downloadUrl, j.page);
  assert.equal(parseLatestJson({ version: '0.9.1', files: { 'mac-arm64': 'u' } }, 'x64').ok, false); // 没 page 也没这个架构
});

// ---------- 去下载白名单 ----------
test('「去下载」地址白名单：https + lyrae.top / update.lyrae.top / github.com', () => {
  for (const ok of ['https://lyrae.top/download', 'https://update.lyrae.top/Lyrae-0.9.1-mac-arm64.dmg', 'https://github.com/violetsnowl/Lyrae/releases/tag/v0.9.1']) {
    assert.equal(isAllowedDownloadUrl(ok), true, ok);
  }
  for (const bad of [
    'http://lyrae.top/x',
    'https://evil.example/lyrae.top',
    'https://lyrae.top.evil.example/',
    'https://github.com.evil.example/',
    'https://evil.example@github.com@evil.example/',
    'https://user:pw@github.com/',
    'https://github.com:8443/',
    'https://www.lyrae.top/',
    'javascript:alert(1)',
    'file:///C:/Windows/System32/calc.exe',
    '//github.com/x',
    '',
    null,
    undefined,
    42,
  ]) {
    assert.equal(isAllowedDownloadUrl(bad), false, String(bad));
  }
});

// ---------- 测试包的资料目录 ----------
test('lyraeTestUserDataDir 只接受绝对路径', () => {
  const abs = path.resolve('some', 'dir');
  assert.equal(testUserDataDirOf({ lyraeTestUserDataDir: abs }), abs);
  for (const bad of [{}, null, undefined, 'x', { lyraeTestUserDataDir: '' }, { lyraeTestUserDataDir: 'rel/dir' }, { lyraeTestUserDataDir: '.' }, { lyraeTestUserDataDir: 5 }, { lyraeTestUserDataDir: null }]) {
    assert.equal(testUserDataDirOf(bad), null, JSON.stringify(bad));
  }
});

// ---------- 两处更新地址一致 ----------
test('updater.cjs 的 DEFAULT_FEED 与 electron-builder 配置的 publish.url 一致', () => {
  const cfg = require('../build/electron-builder.config.cjs')({ electronVersion: '0.0.0', outputDir: 'x' });
  assert.equal(cfg.publish.provider, 'generic');
  assert.equal(cfg.publish.url, DEFAULT_FEED);
});

// ---------- 打包脚本 ----------
test('打包脚本参数：--test-user-data-dir 必须和 --version 同给、必须绝对路径', async () => {
  const { parsePackageArgs } = await import('./package-args.mjs');
  const abs = path.resolve('tmp-ud');
  assert.deepEqual(parsePackageArgs(['--win']), { platform: 'win' });
  assert.deepEqual(parsePackageArgs(['--win', '--version', '0.9.1', '--test-user-data-dir', abs]), { platform: 'win', version: '0.9.1', testUserDataDir: abs });
  assert.deepEqual(parsePackageArgs(['--win', `--version=0.9.1`, `--test-user-data-dir=${abs}`]), { platform: 'win', version: '0.9.1', testUserDataDir: abs });
  assert.throws(() => parsePackageArgs(['--win', '--test-user-data-dir', abs]), /必须和 --version 同时给/);
  assert.throws(() => parsePackageArgs(['--win', '--version', '0.9.1', '--test-user-data-dir', 'rel/dir']), /绝对路径/);
  assert.throws(() => parsePackageArgs(['--win', '--version', '0.9.1', '--test-user-data-dir']), /绝对路径/);
  assert.throws(() => parsePackageArgs(['--win', '--version', 'v1']), /x\.y\.z/);
  assert.throws(() => parsePackageArgs([]), /用法/);
});

test('打包脚本：没给 --test-user-data-dir 时，最终 package.json 里没有 lyraeTestUserDataDir', async () => {
  const { buildStagedPackage, assertTestFieldPolicy } = await import('./package-args.mjs');
  const rootPkg = { name: 'lyrae', productName: 'Lyrae', version: '0.1.0', description: 'd', license: 'GPL-3.0' };
  const stagedPkg = { dependencies: { a: '1.0.0' } };
  const abs = path.resolve('tmp-ud');
  const formal = buildStagedPackage({ rootPkg, stagedPkg });
  assert.equal('lyraeTestUserDataDir' in formal, false);
  assert.equal(formal.version, '0.1.0');
  assertTestFieldPolicy(formal, undefined);
  // 只改版本不带测试目录：仍然不能有
  const versioned = buildStagedPackage({ rootPkg, stagedPkg, version: '0.9.1' });
  assert.equal(versioned.version, '0.9.1');
  assert.equal('lyraeTestUserDataDir' in versioned, false);
  // 测试包：有，且等于参数
  const test = buildStagedPackage({ rootPkg, stagedPkg, version: '0.9.1', testUserDataDir: abs });
  assert.equal(test.lyraeTestUserDataDir, abs);
  assertTestFieldPolicy(test, abs);
  // 闸本身：正式构建混进字段就抛错；测试包字段对不上也抛错
  assert.throws(() => assertTestFieldPolicy({ ...formal, lyraeTestUserDataDir: abs }, undefined), /不能有 lyraeTestUserDataDir/);
  assert.throws(() => assertTestFieldPolicy({ ...formal, lyraeTestUserDataDir: undefined }, undefined), /不能有/); // 键存在就算有
  assert.throws(() => assertTestFieldPolicy(formal, abs), /不一致/);
  // 仓库根 package.json 本身不能带
  const root = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal('lyraeTestUserDataDir' in root, false);
  assert.equal('lyraeTestNativeShell' in root, false);

  // --test-native-shell 政策同样严格
  const withShell = buildStagedPackage({ rootPkg, stagedPkg, version: '0.9.7', testUserDataDir: abs, testNativeShell: true });
  assert.equal(withShell.lyraeTestNativeShell, true);
  assertTestFieldPolicy(withShell, abs, true);
  assert.throws(() => assertTestFieldPolicy({ ...formal, lyraeTestNativeShell: true }, undefined, false), /不能有 lyraeTestNativeShell/);
  assert.throws(() => assertTestFieldPolicy(test, abs, true), /lyraeTestNativeShell 必须为 true/);
});

// ---------- 状态机 ----------
const fakeApp = (over = {}) => ({ isPackaged: true, getVersion: () => '0.9.0', ...over });
const fakeShell = () => {
  const opened = [];
  return { opened, openExternal: async (u) => void opened.push(u) };
};
/** 假的 electron-updater autoUpdater：checkForUpdates 的行为由测试给。 */
function fakeAutoUpdater(onCheck) {
  const au = new EventEmitter();
  au.calls = { setFeedURL: [], quitAndInstall: [], checks: 0 };
  au.setFeedURL = (o) => au.calls.setFeedURL.push(o);
  au.quitAndInstall = (...a) => au.calls.quitAndInstall.push(a);
  au.checkForUpdates = () => {
    au.calls.checks++;
    return onCheck(au);
  };
  return au;
}
function harness({ au, app = fakeApp(), platform = 'win32', arch = 'x64', argv = [], fetchFn, ...rest } = {}) {
  const pushed = [];
  const warns = [];
  const shell = fakeShell();
  const u = createUpdater({
    app,
    shell,
    send: (s) => pushed.push(s),
    platform,
    arch,
    argv,
    loadUpdater: () => au,
    fetchFn,
    warn: (m) => warns.push(m),
    info: () => {},
    ...rest,
  });
  return { u, pushed, warns, shell };
}

test('开发版（未打包）：disabled，不检查、不加载 electron-updater', async () => {
  let loaded = 0;
  const { u, pushed } = harness({ app: fakeApp({ isPackaged: false }), au: null, loadUpdater: () => void loaded++ });
  assert.equal(u.getState().status, 'disabled');
  const s = await u.check();
  assert.equal(s.status, 'disabled');
  u.start();
  u.dispose();
  assert.equal(loaded, 0);
  assert.equal(pushed.length, 0);
});

test('Windows：checking → downloading（进度递增）→ ready，每次变化都推送；现在重启 = quitAndInstall(true, true)', async () => {
  const au = fakeAutoUpdater(async (a) => {
    a.emit('checking-for-update');
    a.emit('update-available', { version: '0.9.1' });
    for (const p of [3, 40, 40.2, 99.9, 100]) a.emit('download-progress', { percent: p });
    a.emit('update-downloaded', { version: '0.9.1' });
    return { isUpdateAvailable: true, updateInfo: { version: '0.9.1' } };
  });
  const { u, pushed } = harness({ au });
  assert.equal(u.getState().status, 'idle');
  assert.equal(u.quitAndInstall(), false); // 还没下好
  await u.check();
  const seq = pushed.map((s) => `${s.status}:${s.percent}`);
  assert.deepEqual(seq, ['checking:0', 'downloading:0', 'downloading:3', 'downloading:40', 'downloading:99', 'ready:100']);
  const end = u.getState();
  assert.equal(end.status, 'ready');
  assert.equal(end.version, '0.9.1');
  assert.equal(typeof end.checkedAt, 'number');
  assert.equal(au.autoDownload, true);
  assert.equal(au.autoInstallOnAppQuit, true);
  assert.equal(u.quitAndInstall(), true);
  assert.deepEqual(au.calls.quitAndInstall, [[true, true]]);
  // 已下好以后不再重复检查
  await u.check();
  assert.equal(au.calls.checks, 1);
});

test('Windows：已是最新 → latest + checkedAt；再点能再查', async () => {
  const au = fakeAutoUpdater(async (a) => {
    a.emit('update-not-available', { version: '0.9.0' });
    return { isUpdateAvailable: false };
  });
  const { u } = harness({ au, now: () => 1234 });
  const s = await u.check();
  assert.equal(s.status, 'latest');
  assert.equal(s.checkedAt, 1234);
  await u.check();
  assert.equal(au.calls.checks, 2);
});

test('Windows：出错（断网 / 404 / yml 解析失败）→ error，只记警告，不抛；下次照常再查', async () => {
  let n = 0;
  const au = fakeAutoUpdater(async (a) => {
    n++;
    if (n === 1) {
      const e = new Error('net::ERR_CONNECTION_REFUSED');
      a.emit('error', e); // electron-updater 会同时发事件并 reject
      throw e;
    }
    a.emit('update-not-available', {});
    return { isUpdateAvailable: false };
  });
  const { u, warns } = harness({ au });
  const s = await u.check();
  assert.equal(s.status, 'error');
  assert.ok(warns.some((w) => w.includes('检查更新失败')));
  assert.equal((await u.check()).status, 'latest');
});

test('同一时刻只跑一个检查', async () => {
  let release;
  const au = fakeAutoUpdater(() => new Promise((r) => (release = () => { au.emit('update-not-available', {}); r({ isUpdateAvailable: false }); })));
  const { u } = harness({ au });
  const a = u.check();
  const b = u.check();
  assert.equal(a, b);
  await tick();
  assert.equal(au.calls.checks, 1);
  release();
  assert.equal((await a).status, 'latest');
});

test('看门狗：检查卡住超时 → error，之后还能再手动检查', async () => {
  let n = 0;
  const au = fakeAutoUpdater((a) => {
    n++;
    if (n === 1) return new Promise(() => {}); // 永远不返回
    a.emit('update-not-available', {});
    return Promise.resolve({ isUpdateAvailable: false });
  });
  const { u, warns } = harness({ au, watchdogMs: 30 });
  const s = await u.check();
  assert.equal(s.status, 'error');
  assert.ok(warns.some((w) => w.includes('没有结果')));
  assert.equal((await u.check()).status, 'latest');
});

test('Windows：开发验收开关 --update-feed 合法时覆盖更新地址；不合法时忽略并记日志', async () => {
  const mk = (feed) => {
    const au = fakeAutoUpdater(async (a) => (a.emit('update-not-available', {}), { isUpdateAvailable: false }));
    const h = harness({ au, argv: ['x', `--update-feed=${feed}`] });
    return { au, ...h };
  };
  const good = mk('http://127.0.0.1:4567');
  await good.u.check();
  assert.deepEqual(good.au.calls.setFeedURL, [{ provider: 'generic', url: 'http://127.0.0.1:4567' }]);
  const bad = mk('https://evil.example');
  assert.ok(bad.warns.some((w) => w.includes('--update-feed')));
  await bad.u.check();
  assert.deepEqual(bad.au.calls.setFeedURL, []);
});

const jsonRes = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('Mac：不加载 electron-updater；读 latest.json，有新版 → manual，带 15 秒超时', async () => {
  const seen = [];
  const { u, pushed, shell } = harness({
    au: null,
    platform: 'darwin',
    arch: 'arm64',
    loadUpdater: () => { throw new Error('Mac 不应加载 electron-updater'); },
    fetchFn: async (url, init) => {
      seen.push([url, init]);
      return jsonRes({ version: '0.9.1', page: 'https://github.com/violetsnowl/Lyrae/releases/tag/v0.9.1', files: { 'mac-arm64': 'https://update.lyrae.top/Lyrae-0.9.1-mac-arm64.dmg' } });
    },
  });
  const s = await u.check();
  assert.equal(s.status, 'manual');
  assert.equal(s.version, '0.9.1');
  assert.equal(s.downloadUrl, 'https://update.lyrae.top/Lyrae-0.9.1-mac-arm64.dmg');
  assert.equal(seen[0][0], `${DEFAULT_FEED}/latest.json`);
  assert.ok(seen[0][1].signal instanceof AbortSignal, '要带 AbortSignal.timeout');
  assert.deepEqual(pushed.map((p) => p.status), ['checking', 'manual']);
  assert.equal(u.quitAndInstall(), false);
  assert.equal(u.openDownload(), true);
  assert.deepEqual(shell.opened, ['https://update.lyrae.top/Lyrae-0.9.1-mac-arm64.dmg']);
});

test('Mac：同版本 → latest；latest.json 有问题 / HTTP 错误 / 请求失败 → error，不抛异常', async () => {
  const run = async (fetchFn) => {
    const { u, warns } = harness({ au: null, platform: 'darwin', fetchFn });
    return { s: await u.check(), warns };
  };
  assert.equal((await run(async () => jsonRes({ version: '0.9.0', page: 'https://lyrae.top/' }))).s.status, 'latest');
  assert.equal((await run(async () => jsonRes({ version: '0.8.0', page: 'https://lyrae.top/' }))).s.status, 'latest');
  for (const f of [
    async () => jsonRes({ nope: 1 }),
    async () => jsonRes({ version: '0.9.1' }),
    async () => jsonRes('str'),
    async () => jsonRes({}, 404),
    async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }),
    async () => { throw new TypeError('fetch failed'); },
  ]) {
    const { s, warns } = await run(f);
    assert.equal(s.status, 'error');
    assert.ok(warns.length >= 1);
  }
});

test('Mac：fetch 挂死 → 先被 15 秒超时（这里缩短）/ 看门狗兜底，状态回到 error', async () => {
  const { u } = harness({ au: null, platform: 'darwin', fetchFn: () => new Promise(() => {}), watchdogMs: 30 });
  assert.equal((await u.check()).status, 'error');
});

test('Mac「去下载」：地址不在白名单、或状态不是 manual → 拒绝', async () => {
  const { u, shell } = harness({
    au: null,
    platform: 'darwin',
    fetchFn: async () => jsonRes({ version: '0.9.1', page: 'https://evil.example/x' }),
  });
  assert.equal(u.openDownload(), false); // idle
  await u.check();
  assert.equal(u.getState().status, 'manual');
  assert.equal(u.openDownload(), false); // 地址不在白名单
  assert.deepEqual(shell.opened, []);
});

test('Mac 分支源码里 process.platform === darwin 时不会 require electron-updater', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'updater.cjs'), 'utf8');
  // electron-updater 只在 loadUpdater 默认实现里 require，且只被非 Mac 分支（ensureAutoUpdater）调用
  assert.equal((src.match(/require\('electron-updater'\)/g) || []).length, 1);
  assert.match(src, /isMac \? checkWithLatestJson\(token\) : checkWithElectronUpdater\(token\)/);
});

test('CI 工具：make-latest-json 产出符合附录格式且可被 parseLatestJson 消费，缺包时报错', async () => {
  const { buildLatestJson } = await import('./make-latest-json.mjs');
  const tmpBase =
    process.platform === 'win32' && fs.existsSync('E:\\CUFE\\vibecoding\\lyrae-dist')
      ? 'E:\\CUFE\\vibecoding\\lyrae-dist\\tmp-userdata'
      : os.tmpdir();
  fs.mkdirSync(tmpBase, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmpBase, 'latest-json-'));
  try {
    for (const f of [
      'Lyrae-0.9.9-mac-arm64.dmg',
      'Lyrae-0.9.9-mac-x64.dmg',
      'Lyrae-Setup-0.9.9.exe',
      'Lyrae-0.9.9-linux-x86_64.AppImage',
    ]) {
      fs.writeFileSync(path.join(dir, f), '');
    }
    const out = buildLatestJson({
      version: '0.9.9',
      page: 'https://github.com/violetsnowl/Lyrae/releases/tag/v0.9.9',
      dir,
      date: '2026-12-03',
      notes: 'test notes',
    });
    assert.deepEqual(out, {
      version: '0.9.9',
      date: '2026-12-03',
      notes: 'test notes',
      page: 'https://github.com/violetsnowl/Lyrae/releases/tag/v0.9.9',
      files: {
        'mac-arm64': 'https://update.lyrae.top/Lyrae-0.9.9-mac-arm64.dmg',
        'mac-x64': 'https://update.lyrae.top/Lyrae-0.9.9-mac-x64.dmg',
        'win-x64': 'https://update.lyrae.top/Lyrae-Setup-0.9.9.exe',
        'linux-x64': 'https://update.lyrae.top/Lyrae-0.9.9-linux-x86_64.AppImage',
      },
    });
    assert.equal(parseLatestJson(out, 'arm64').downloadUrl, out.files['mac-arm64']);
    assert.equal(parseLatestJson(out, 'x64').downloadUrl, out.files['mac-x64']);

    fs.rmSync(path.join(dir, 'Lyrae-0.9.9-linux-x86_64.AppImage'));
    assert.throws(() => buildLatestJson({ version: '0.9.9', dir }), /缺少安装包.*linux-x64/);
    const partial = buildLatestJson({ version: '0.9.9', dir, allowMissing: true });
    assert.equal('linux-x64' in partial.files, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CI 护栏与 DMG 预留：tag 版本一致校验、prerelease 判断、暂存目录无测试字段及 DMG 背景按存在启用', async () => {
  const { checkTagMatchesPkg, resolveDispatchVersion, checkStagedApp, isPrereleaseVersion } = await import('./ci-guard.mjs');
  const createBuilderConfig = require('../build/electron-builder.config.cjs');

  assert.equal(isPrereleaseVersion('0.9.9'), true);
  assert.equal(isPrereleaseVersion('1.0.0'), false);
  assert.deepEqual(checkTagMatchesPkg({ tag: 'v0.1.0', rootPkg: { version: '0.1.0' } }), {
    version: '0.1.0',
    prerelease: true,
    override_version: false,
  });
  assert.deepEqual(resolveDispatchVersion({ inputVersion: '0.9.9', rootPkg: { version: '0.1.0' } }), {
    version: '0.9.9',
    prerelease: true,
    override_version: true,
  });
  assert.throws(() => checkTagMatchesPkg({ tag: 'v0.2.0', rootPkg: { version: '0.1.0' } }), /不一致/);

  const tmpBase =
    process.platform === 'win32' && fs.existsSync('E:\\CUFE\\vibecoding\\lyrae-dist')
      ? 'E:\\CUFE\\vibecoding\\lyrae-dist\\tmp-userdata'
      : os.tmpdir();
  fs.mkdirSync(tmpBase, { recursive: true });
  const staging = fs.mkdtempSync(path.join(tmpBase, 'ci-guard-'));
  try {
    const stubDir = path.join(staging, 'node_modules', '@neteasecloudmusicapienhanced', 'unblockmusic-utils');
    fs.mkdirSync(stubDir, { recursive: true });
    fs.writeFileSync(path.join(stubDir, 'package.json'), JSON.stringify({ version: '0.0.0-lyrae-disabled' }));
    fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify({ name: 'lyrae', version: '0.1.0' }));
    assert.equal(checkStagedApp(staging, '0.1.0').version, '0.1.0');

    // Mac dmg 无背景图时不设 background，有 build/dmg-background.png 时自动带上
    const cfgWithoutBg = createBuilderConfig({ electronVersion: '43.3.0', outputDir: staging, stagingDir: staging });
    assert.equal('background' in cfgWithoutBg.dmg, false);
    assert.equal(cfgWithoutBg.dmg.contents.length, 2);
    assert.equal(cfgWithoutBg.dmg.contents[1].path, '/Applications');

    fs.mkdirSync(path.join(staging, 'build'), { recursive: true });
    fs.writeFileSync(path.join(staging, 'build', 'dmg-background.png'), 'png');
    const cfgWithBg = createBuilderConfig({ electronVersion: '43.3.0', outputDir: staging, stagingDir: staging });
    assert.equal(cfgWithBg.dmg.background, 'build/dmg-background.png');

    // 含测试字段或原生文件时拦截
    fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify({ name: 'lyrae', version: '0.1.0', lyraeTestNativeShell: true }));
    assert.throws(() => checkStagedApp(staging, '0.1.0'), /lyraeTestNativeShell/);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
});

(async () => {
  let failed = 0;
  for (const [name, fn] of cases) {
    try {
      await fn();
      console.log(`  ✔ ${name}`);
    } catch (err) {
      failed++;
      console.error(`  ✘ ${name}\n    ${err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n    ') : err}`);
    }
  }
  console.log(failed ? `[应用内更新] ${failed} 项失败` : `[应用内更新] ${cases.length} 项全部通过`);
  process.exit(failed ? 1 : 0);
})();
