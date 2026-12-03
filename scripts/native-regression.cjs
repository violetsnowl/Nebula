// 原生化第 1 批回归：纯逻辑（外链白名单、主窗口导航、快捷键归类、崩溃重载节流、开发开关、日志脱敏与轮转）。
// 不启动 Electron、不联网、不碰任何资料目录。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  isAllowedExternalUrl,
  describeUrl,
  resolveDevUrl,
  isAppNavigation,
  classifyShortcut,
  shouldBlockShortcut,
  createCrashGuard,
} = require('../electron/securityPolicy.cjs');
const {
  trayTooltipOf,
  computeTrayMenuBounds,
  loadShellSettings,
  saveShellSettings,
} = require('../electron/tray.cjs');

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

// ---------- E7 外链白名单 ----------
test('外链：http / https / mailto 放行', () => {
  for (const ok of ['https://lyrae.top', 'http://127.0.0.1:5588/login', 'HTTPS://Example.com/a?b=1', 'mailto:a@b.com', '  https://www.google.com/device  ']) {
    assert.equal(isAllowedExternalUrl(ok), true, ok);
  }
});
test('外链：file / ms-settings / javascript / search-ms / data / 无协议 / 非字符串 一律拒绝', () => {
  const bad = [
    'file:///C:/Windows/System32/calc.exe',
    'FILE://server/share/a.exe',
    'ms-settings:privacy',
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'search-ms:query=a&crumb=location:C:\\',
    'data:text/html,<script>1</script>',
    'vscode://file/C:/x',
    'steam://run/1',
    'lyrae.top',
    '//lyrae.top/a',
    '/relative/path',
    'C:\\Windows\\notepad.exe',
    '',
    '   ',
  ];
  for (const b of bad) assert.equal(isAllowedExternalUrl(b), false, JSON.stringify(b));
  for (const b of [null, undefined, 3, {}, []]) assert.equal(isAllowedExternalUrl(b), false);
});
test('日志里的地址只留协议和主机，不带路径和查询串', () => {
  assert.equal(describeUrl('https://a.com/path?token=SECRET#x'), 'https://a.com');
  assert.equal(describeUrl('file:///C:/Users/me/a.mp3'), 'file:…');
  assert.equal(describeUrl('javascript:alert(document.cookie)'), 'javascript:…');
  assert.ok(!describeUrl('data:text/html;base64,SECRET').includes('SECRET'));
  assert.ok(describeUrl('not a url').startsWith('（'));
});

// ---------- E8 开发开关 ----------
test('开发服务器地址：开发版读环境变量，正式包一律忽略', () => {
  const env = { VITE_DEV_SERVER_URL: 'http://evil.example/' };
  assert.equal(resolveDevUrl(env, false), 'http://evil.example/');
  assert.equal(resolveDevUrl(env, true), '');
  assert.equal(resolveDevUrl({}, false), '');
  assert.equal(resolveDevUrl(undefined, false), '');
});

// ---------- E6 主窗口导航 ----------
test('导航：dist/index.html（带查询串、哈希）和开发服务器同源放行，其余拦截', () => {
  const indexHtmlPath = process.platform === 'win32' ? 'C:\\app\\resources\\app.asar\\dist\\index.html' : '/app/resources/app.asar/dist/index.html';
  const fileUrl = require('node:url').pathToFileURL(indexHtmlPath).href;
  const ctx = { devUrl: 'http://localhost:5173/', indexHtmlPath };
  assert.equal(isAppNavigation(fileUrl, ctx), true);
  assert.equal(isAppNavigation(fileUrl + '?demo=1#x', ctx), true);
  assert.equal(isAppNavigation('http://localhost:5173/', ctx), true);
  assert.equal(isAppNavigation('http://localhost:5173/src/main.tsx?t=1', ctx), true);
  // 拖进来的文件、链接、别的本地页面
  assert.equal(isAppNavigation('file:///C:/Users/me/song.mp3', ctx), false);
  assert.equal(isAppNavigation(require('node:url').pathToFileURL(path.join(path.dirname(indexHtmlPath), 'other.html')).href, ctx), false);
  assert.equal(isAppNavigation('https://example.com/', ctx), false);
  assert.equal(isAppNavigation('http://localhost:5174/', ctx), false);
  assert.equal(isAppNavigation('http://localhost.evil.com:5173/', ctx), false);
  assert.equal(isAppNavigation('javascript:alert(1)', ctx), false);
  assert.equal(isAppNavigation('data:text/html,hi', ctx), false);
  assert.equal(isAppNavigation('', ctx), false);
  assert.equal(isAppNavigation('wpweb://abc/', ctx), false);
  // 没有开发地址时（正式包），本机别的端口也不行
  assert.equal(isAppNavigation('http://localhost:5173/', { devUrl: '', indexHtmlPath }), false);
});

// ---------- E4 快捷键 ----------
const key = (k, mods = {}, type = 'keyDown') => ({ type, key: k, control: false, meta: false, shift: false, alt: false, ...mods });
test('快捷键：刷新、开发者工具被归类；复制粘贴等不受影响', () => {
  assert.equal(classifyShortcut(key('r', { control: true })), 'reload');
  assert.equal(classifyShortcut(key('R', { control: true, shift: true })), 'hard-reload');
  assert.equal(classifyShortcut(key('r', { meta: true })), 'reload');
  assert.equal(classifyShortcut(key('F5')), 'reload');
  assert.equal(classifyShortcut(key('F12')), 'devtools');
  assert.equal(classifyShortcut(key('I', { control: true, shift: true })), 'devtools');
  assert.equal(classifyShortcut(key('i', { meta: true, alt: true })), 'devtools');
  for (const k of ['c', 'v', 'x', 'a', 'z', 'y', 'f', 's']) assert.equal(classifyShortcut(key(k, { control: true })), null, 'Ctrl+' + k);
  assert.equal(classifyShortcut(key('z', { control: true, shift: true })), null);
  assert.equal(classifyShortcut(key('r')), null, '单独的 r 是打字');
  assert.equal(classifyShortcut(key('F11')), null);
  assert.equal(classifyShortcut(key('r', { control: true }, 'keyUp')), null);
  assert.equal(classifyShortcut(null), null);
});
test('快捷键：只有正式包才吞', () => {
  assert.equal(shouldBlockShortcut(key('F5'), true), true);
  assert.equal(shouldBlockShortcut(key('F5'), false), false);
  assert.equal(shouldBlockShortcut(key('c', { control: true }), true), false);
});

// ---------- E11 崩溃重载节流 ----------
test('崩溃：clean-exit 忽略；第一次重载，60 秒内第二次放弃；过了 60 秒又能重载', () => {
  let t = 1_000_000;
  const g = createCrashGuard({ now: () => t });
  assert.equal(g.decide('clean-exit'), 'ignore');
  assert.equal(g.decide('crashed'), 'reload');
  t += 30_000;
  assert.equal(g.decide('oom'), 'give-up');
  assert.equal(g.decide('clean-exit'), 'ignore');
  t += 31_000; // 距上次重载 61 秒
  assert.equal(g.decide('killed'), 'reload');
  t += 59_999;
  assert.equal(g.decide('crashed'), 'give-up');
});

// ---------- E2 应用身份 ----------
test('应用身份：主进程设的 AppUserModelId 和 electron-builder 的 appId 一致', () => {
  const cfg = require('../build/electron-builder.config.cjs')({ electronVersion: '0.0.0', outputDir: 'x' });
  const main = fs.readFileSync(path.join(__dirname, '../electron/main.cjs'), 'utf8');
  const id = (main.match(/const APP_USER_MODEL_ID = '([^']+)'/) || [])[1];
  assert.equal(id, cfg.appId);
  assert.ok(main.includes("process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID)"));
});

// ---------- U4 任务栏缩略图按钮 ----------
const { createThumbar } = require('../electron/thumbar.cjs');
const fakeWin = (ok = true) => ({ calls: [], destroyed: false, isDestroyed() { return this.destroyed; }, setThumbarButtons(b) { this.calls.push(b); return ok; } });
const thumbarWith = (win, extra = {}) => {
  const sent = [];
  const t = createThumbar({ nativeImage: { createFromPath: (p) => ({ path: path.basename(p) }) }, iconDir: 'icons', getWindow: () => win, send: (c) => sent.push(c), platform: 'win32', ...extra });
  return { t, sent };
};
test('缩略图按钮：没有歌曲时三个按钮置灰；有歌时图标和提示随播放状态换', () => {
  const win = fakeWin();
  const { t, sent } = thumbarWith(win);
  assert.equal(t.apply(), true);
  let b = win.calls.at(-1);
  assert.deepEqual(b.map((x) => x.tooltip), ['上一首', '播放', '下一首']);
  assert.ok(b.every((x) => x.flags.includes('disabled')));
  t.update({ hasSong: true, playing: false });
  b = win.calls.at(-1);
  assert.ok(b.every((x) => x.flags.length === 0));
  assert.equal(b[1].tooltip, '播放');
  assert.equal(b[1].icon.path, 'play.png');
  t.update({ hasSong: true, playing: true });
  b = win.calls.at(-1);
  assert.equal(b[1].tooltip, '暂停');
  assert.equal(b[1].icon.path, 'pause.png');
  assert.deepEqual([b[0].icon.path, b[2].icon.path], ['prev.png', 'next.png']);
  // 点按钮：发命令回渲染层
  b.forEach((x) => x.click());
  assert.deepEqual(sent, ['prev', 'toggle', 'next']);
  // 状态没变不重复设置
  const n = win.calls.length;
  t.update({ hasSong: true, playing: true });
  assert.equal(win.calls.length, n);
  // 脏数据按「没有歌 / 没在播」处理
  t.update({ hasSong: 'yes', playing: 1 });
  assert.ok(win.calls.at(-1).every((x) => x.flags.includes('disabled')));
});
test('缩略图按钮：窗口没显示（系统拒绝）后下次还会重设；非 Windows、窗口没了不动', () => {
  const win = fakeWin(false);
  const { t } = thumbarWith(win);
  assert.equal(t.update({ hasSong: true, playing: false }), false);
  const n = win.calls.length;
  t.update({ hasSong: true, playing: false });
  assert.equal(win.calls.length, n + 1, '上次失败，同样的状态也要再试');
  assert.equal(thumbarWith(win, { platform: 'darwin' }).t.apply(), null);
  win.destroyed = true;
  assert.equal(t.apply(), null);
  assert.equal(thumbarWith(null).t.apply(), null);
});
test('缩略图图标文件都在：prev / play / pause / next，各有 16 和 @2x 两档', () => {
  for (const n of ['prev', 'play', 'pause', 'next']) {
    for (const suffix of ['', '@2x']) assert.ok(fs.existsSync(path.join(__dirname, '../build/thumbar', n + suffix + '.png')), n + suffix);
  }
});

// ---------- E10 日志 ----------
const { redact, createFileLogger, formatArgs } = require('../electron/logger.cjs');
test('日志脱敏：Cookie、令牌、密码、授权头、地址里的令牌都不落盘', () => {
  const samples = [
    ['Cookie: MUSIC_U=abcdef123456; __csrf=zzz', 'abcdef123456'],
    ['Set-Cookie: sid=SECRETSID; Path=/', 'SECRETSID'],
    ['Authorization: Bearer eyJhbGciOi.payload.sig', 'eyJhbGciOi'],
    ['access_token=AT123456&refresh_token=RT123456', 'AT123456'],
    ['{"password":"hunter2","token":"TOK123"}', 'hunter2'],
    ['{"cookie":"a=b; c=d"}', 'a=b'],
    ['https://x.com/api?token=QQQ111&uin=42&msToken=MS222', 'QQQ111'],
    ['code_verifier=VERIFIER9', 'VERIFIER9'],
    ['musickey=Q_H_L_abcdefghijklmn', 'Q_H_L_abcdefghijklmn'],
    ['MUSIC_U=0123456789abcdef0123456789abcdef; other=1', '0123456789abcdef0123456789abcdef'],
    ['ptoken: SECRETPTOKEN', 'SECRETPTOKEN'],
  ];
  for (const [text, secret] of samples) {
    const out = redact(text);
    assert.ok(!out.includes(secret), `没脱敏：${text} → ${out}`);
    assert.ok(out.includes('***'), `没有占位：${out}`);
  }
  // 普通日志不被破坏
  assert.equal(redact('[更新] 检查更新失败：net::ERR_FAILED'), '[更新] 检查更新失败：net::ERR_FAILED');
  assert.equal(redact('[SongResolver] 解析 uin=42 失败'), '[SongResolver] 解析 uin=42 失败');
});
test('日志格式化：多个参数、Error、对象', () => {
  assert.equal(formatArgs(['a', 1, { x: 1 }]), 'a 1 {"x":1}');
  assert.ok(formatArgs([new Error('boom')]).includes('boom'));
  assert.equal(formatArgs(['%s 的 %d', 'x', 2]).includes('x'), true);
});
test('日志文件：带时间戳、超过上限轮转、只留指定份数、写入前脱敏', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrae-log-'));
  try {
    let n = 0;
    const logger = createFileLogger({ dir, name: 'main.log', maxBytes: 400, keep: 3, now: () => new Date(Date.UTC(2026, 11, 3, 1, 2, 3, 4 + n++)) });
    logger.write('INFO', 'Cookie: MUSIC_U=SECRETVALUE0123456789');
    const first = fs.readFileSync(path.join(dir, 'main.log'), 'utf8');
    assert.match(first, /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d\.\d{3}.* INFO /);
    assert.ok(!first.includes('SECRETVALUE'));
    for (let i = 0; i < 60; i++) logger.write('WARN', `第 ${i} 行，凑够长度凑够长度凑够长度`);
    logger.close();
    const files = fs.readdirSync(dir).sort();
    assert.deepEqual(files, ['main.log', 'main.log.1', 'main.log.2'], files.join());
    for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size <= 400 + 200, f);
    const all = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
    assert.ok(all.includes('第 59 行'), '最新的一行还在');
    assert.ok(!all.includes('SECRETVALUE'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('日志文件：写不进去（目录被占用）不抛错', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrae-log-'));
  try {
    fs.writeFileSync(path.join(dir, 'blocker'), 'x');
    const logger = createFileLogger({ dir: path.join(dir, 'blocker', 'sub'), name: 'main.log' });
    assert.doesNotThrow(() => logger.write('ERROR', 'x'));
    logger.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- 第 2 批：托盘菜单定位、提示文字、外壳设置 ----------
test('托盘提示文字：无歌为 Lyrae，有歌为 歌名 — 歌手', () => {
  assert.equal(trayTooltipOf(null), 'Lyrae');
  assert.equal(trayTooltipOf({ hasSong: false, title: '晴天', artist: '周杰伦' }), 'Lyrae');
  assert.equal(trayTooltipOf({ hasSong: true, title: '晴天', artist: '周杰伦' }), '晴天 — 周杰伦');
  assert.equal(trayTooltipOf({ hasSong: true, title: '纯音乐', artist: '' }), '纯音乐');
});

test('托盘菜单定位：下 / 上 / 左 / 右任务栏、自动隐藏与全 0 trayBounds 退回光标、越界夹紧', () => {
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  const cardHeight = 200;
  // 1) 底部任务栏
  const btm = computeTrayMenuBounds({
    bounds,
    workArea: { x: 0, y: 0, width: 1920, height: 1032 },
    trayBounds: { x: 1700, y: 1040, width: 32, height: 40 },
    cursor: { x: 0, y: 0 },
    cardHeight,
  });
  assert.equal(btm.edge, 'bottom');
  assert.equal(btm.cardY, 1032 - 8 - cardHeight);
  assert.equal(btm.x, btm.cardX - 16);
  assert.equal(btm.width, 256 + 32);

  // 2) 顶部任务栏 + 右边缘夹紧（锚点非常靠右）
  const top = computeTrayMenuBounds({
    bounds,
    workArea: { x: 0, y: 48, width: 1920, height: 1032 },
    trayBounds: { x: 1900, y: 8, width: 20, height: 32 },
    cursor: { x: 0, y: 0 },
    cardHeight,
  });
  assert.equal(top.edge, 'top');
  assert.equal(top.cardY, 48 + 8);
  assert.equal(top.cardX, 1920 - 8 - 256);

  // 3) 左侧任务栏
  const left = computeTrayMenuBounds({
    bounds,
    workArea: { x: 64, y: 0, width: 1856, height: 1080 },
    trayBounds: { x: 12, y: 900, width: 40, height: 32 },
    cursor: { x: 0, y: 0 },
    cardHeight,
  });
  assert.equal(left.edge, 'left');
  assert.equal(left.cardX, 64 + 8);
  assert.equal(left.cardY, 916 - 100);

  // 4) 右侧任务栏
  const right = computeTrayMenuBounds({
    bounds,
    workArea: { x: 0, y: 0, width: 1856, height: 1080 },
    trayBounds: { x: 1868, y: 900, width: 40, height: 32 },
    cursor: { x: 0, y: 0 },
    cardHeight,
  });
  assert.equal(right.edge, 'right');
  assert.equal(right.cardX, 1856 - 8 - 256);

  // 5) 自动隐藏任务栏（workArea === bounds）+ trayBounds 全 0（Win11 折叠区）→ 退回光标并就近靠边
  const autoRight = computeTrayMenuBounds({
    bounds,
    workArea: bounds,
    trayBounds: { x: 0, y: 0, width: 0, height: 0 },
    cursor: { x: 1910, y: 500 },
    cardHeight,
  });
  assert.equal(autoRight.edge, 'right');
  assert.equal(autoRight.cardX, 1920 - 8 - 256);
});

test('外壳设置读写：默认值与增量落盘', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrae-shell-'));
  try {
    const file = path.join(dir, 'shell-settings.json');
    assert.deepEqual(loadShellSettings(file), { closeToTray: true, openAtLogin: false, closeNotified: false });
    const s1 = saveShellSettings(file, { closeToTray: false });
    assert.deepEqual(s1, { closeToTray: false, openAtLogin: false, closeNotified: false });
    const s2 = saveShellSettings(file, { closeNotified: true }, s1);
    assert.deepEqual(loadShellSettings(file), { closeToTray: false, openAtLogin: false, closeNotified: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

let failed = 0;
for (const [name, fn] of cases) {
  try {
    fn();
    console.log('PASS', name);
  } catch (err) {
    failed++;
    console.log('FAIL', name, '\n  ', err && err.message);
  }
}
console.log(failed ? `FAILED ${failed}/${cases.length}` : `native-regression: ${cases.length} 项全部通过`);
process.exitCode = failed ? 1 : 0;
