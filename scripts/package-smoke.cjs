// 安装包冒烟：`pnpm qa:package -- <安装后 Lyrae.exe 的路径> [--expect-version x.y.z --test-user-data-dir <目录>]`（不接进 qa 链，打完包、静默安装后手动跑）
//   例：pnpm qa:package -- "%LOCALAPPDATA%\Programs\Lyrae\Lyrae.exe"
//   测试包（package-app.mjs 的 --version / --test-user-data-dir 打的）要加后两个参数：版本不是仓库根的版本，
//   而且测试包的 userData 固定是写进包里的目录（优先于 --user-data-dir，那个只是双保险），不是脚本自己建的一次性目录。
//
// 规矩：
// - 所有检查都发生在「安装后的 Lyrae.exe 进程」里（Playwright _electron 驱动），不是拿本机 Node 去 require 仓库里的模块。
// - 脚本自己在 E:\CUFE\vibecoding\lyrae-dist\tmp-userdata\ 下建一次性资料目录，启动时一定带 --user-data-dir；
//   不带资料目录绝不启动，跑完删掉。绝不碰 %APPDATA%\Lyrae（真实资料）。
// - 安装只能用 `Lyrae-Setup-x.y.z.exe /S`（一键安装不带 /S 会自动拉起不带资料目录的 Lyrae.exe）。
// - 卸载（`"Uninstall Lyrae.exe" /S`）是异步自删的：目录约 5 秒、快捷方式约 6 秒才消失，**卸载后要等 8 秒以上再检查**。
// - 只会各点一两次网易云、汽水的接口，不取播放地址。
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { qaRequire } = require('./qa-env.cjs');
const { _electron } = qaRequire('playwright-core');

const root = path.resolve(__dirname, '..');
const tmpRoot = path.resolve(root, '..', 'lyrae-dist', 'tmp-userdata');
const argv = process.argv.slice(2).filter((a) => a !== '--');
const optValue = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const expectVersion = optValue('--expect-version');
const expectUserData = optValue('--test-user-data-dir');
const exe = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (!exe || !fs.existsSync(exe) || !/Lyrae\.exe$/i.test(exe)) {
  console.error('用法：node scripts/package-smoke.cjs <安装后 Lyrae.exe 的路径>');
  process.exit(2);
}
const results = [];
const rec = (name, ok, detail) => {
  results.push({ name, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 400) : ''));
};
const lyraeProcs = () => {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Lyrae.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    return out.split('\n').filter((l) => /Lyrae\.exe/i.test(l)).length;
  } catch {
    return -1;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nativeFiles = (dir) => {
  const found = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(exe|dll|node)$/i.test(e.name)) found.push(path.relative(dir, full));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return found;
};

(async () => {
  // 一次性资料目录：启动前先建好，所有启动都带上它
  fs.mkdirSync(tmpRoot, { recursive: true });
  const ud = path.join(tmpRoot, 'smoke-' + crypto.randomBytes(4).toString('hex'));
  fs.mkdirSync(ud);
  const userDataArg = '--user-data-dir=' + ud;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    if (lyraeProcs() > 0) throw new Error('已有 Lyrae.exe 在运行，先退出再测（避免和别的实例混淆）');
    const pkgVersion = expectVersion || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

    // 0) 静态：安装目录里 asar 外面不该有 exe / dll / node（解灰服务端和提权、装服务的 exe 不进安装包）
    const unpacked = path.join(path.dirname(exe), 'resources', 'app.asar.unpacked');
    const strays = nativeFiles(unpacked);
    rec('app.asar.unpacked 里没有 exe / dll / node', strays.length === 0, strays);

    app = await _electron.launch({ executablePath: exe, args: [userDataArg], env, timeout: 60000 });
    let log = '';
    app.process().stdout?.on('data', (d) => { log += d; });
    app.process().stderr?.on('data', (d) => { log += d; });
    const page = await app.firstWindow();
    page.on('console', (m) => { if (/Cannot find module|ENOENT/.test(m.text())) log += '[renderer] ' + m.text() + '\n'; });
    await page.waitForFunction(() => window.nebulaAPI?.appVersion, null, { timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('root')?.children.length > 0, null, { timeout: 60000 });
    await sleep(2500);

    // 1) 窗口标题 + 主界面渲染
    const title = await page.title();
    const winTitle = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()));
    const bodyLen = await page.evaluate(() => document.body.innerText.length + document.querySelectorAll('canvas,img,button').length);
    rec('窗口标题「Lyrae」', title === 'Lyrae' && winTitle.includes('Lyrae'), { title, winTitle });
    rec('主界面渲染', bodyLen > 20, { bodyLen });
    const ud2 = await app.evaluate(({ app }) => app.getPath('userData'));
    const wantUd = expectUserData || ud;
    rec('userData 是测试目录', ud2.toLowerCase() === wantUd.toLowerCase(), ud2);

    // 2) 关于页版本号（IPC + 真实界面）
    const ver = await page.evaluate(() => window.nebulaAPI.appVersion());
    rec(expectVersion ? 'IPC 版本号 = 期望版本' : 'IPC 版本号 = 根 package.json', ver === pkgVersion, { ver, pkgVersion });
    const clicked = await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const textOf = (el) => (el.getAttribute('aria-label') || el.title || el.textContent || '').trim();
      const all = () => [...document.querySelectorAll('button,[role=button],[role=tab]')];
      const log = [];
      const settings = all().find((b) => /^设置/.test(textOf(b)));
      log.push('settings:' + (settings ? textOf(settings) : 'none'));
      if (settings) { settings.click(); await wait(800); }
      const look = all().find((b) => textOf(b) === '外观');
      log.push('look:' + (look ? 'yes' : 'none'));
      if (look) { look.click(); await wait(800); }
      return log;
    });
    // 设置 › 外观：版本号在「检查更新」分组的那一行（名称「Lyrae v<版本>」），页脚只剩一句说明
    const aboutRow = await page.evaluate(() => [...document.querySelectorAll('.sd-panel .g-title')].find((t) => t.textContent.trim() === '检查更新')?.nextElementSibling?.querySelector('.lbl')?.childNodes ? [...[...document.querySelectorAll('.sd-panel .g-title')].find((t) => t.textContent.trim() === '检查更新').nextElementSibling.querySelector('.lbl').childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() : '');
    const foot = await page.evaluate(() => document.querySelector('.rp-foot')?.innerText || '');
    rec('外观页「检查更新」分组显示「Lyrae v<版本>」', aboutRow === 'Lyrae v' + pkgVersion && foot.includes('下次打开会回到'), { aboutRow, foot, clicked });

    // 3) 网易云：二维码 + 不登录搜索
    const qr = await page.evaluate(() => window.nebulaAPI.loginQrFor('netease'));
    rec('网易云二维码能生成', qr?.ok === true && !!(qr.data?.imageDataUrl || qr.data?.payload), { ok: qr?.ok, keys: Object.keys(qr?.data || {}), err: qr?.error });
    const sr = await page.evaluate(() => window.nebulaAPI.searchSongs('晴天 周杰伦', 5));
    const nSongs = Array.isArray(sr?.data) ? sr.data.length : Array.isArray(sr?.data?.tracks) ? sr.data.tracks.length : -1;
    rec('不登录搜索有结果', sr?.ok === true && nSongs > 0, { ok: sr?.ok, nSongs, err: sr?.error });

    // 4) 汽水：登录入口 → 签名引擎页面
    const qs = await page.evaluate(() => window.nebulaAPI.loginQrFor('qishui'));
    await sleep(1500);
    const urls = await app.evaluate(({ webContents }) => webContents.getAllWebContents().map((w) => w.getURL()));
    const engine = urls.filter((u) => /^http:\/\/127\.0\.0\.1:\d+\/security_(seed|host)\.html/.test(u));
    rec('汽水签名引擎页面已加载', engine.length > 0, { qishuiQrOk: qs?.ok, qishuiErr: qs?.error, engine });

    // 5) kuromoji：安装后进程里的后端 bundle 真实转写
    let roman;
    try {
      roman = await app.evaluate(async () => {
        const m = process.mainModule.require('../dist-main/index.cjs');
        return m.romanizeJapaneseLines(['丸ノ内サディスティック', '君の名前は']);
      });
    } catch (e) {
      roman = 'ERR ' + e.message;
    }
    rec('kuromoji 日语罗马音转写成功（字典加载）', Array.isArray(roman) && roman.every((s) => typeof s === 'string' && s.length > 0), roman);

    // 6) 解灰：闸生效，且包里的 unblockmusic-utils 是禁用桩（调用即抛错）
    const gate = await app.evaluate(async () => {
      const m = process.mainModule.require('../dist-main/index.cjs');
      let blocked = false;
      try { await m.callNcmModule('song_url_match', { id: 1 }); } catch (e) { blocked = /已被禁用/.test(e.message); }
      let stubThrows = false;
      let stubError = '';
      try {
        process.mainModule.require('@neteasecloudmusicapienhanced/unblockmusic-utils').matchID(1);
      } catch (e) { stubError = String(e.message); stubThrows = /Lyrae 不支持解灰/.test(stubError); }
      return { blocked, stubThrows, stubError };
    });
    rec('解灰闸生效、解灰引擎是禁用桩', gate.blocked === true && gate.stubThrows === true, gate);

    // 7) 单实例：同一个资料目录再起一次
    const before = lyraeProcs();
    const second = spawn(exe, [userDataArg], { stdio: 'ignore' });
    const secondExit = await new Promise((resolve) => {
      const t = setTimeout(() => resolve('未退出'), 15000);
      second.on('exit', (code) => { clearTimeout(t); resolve(code); });
    });
    await sleep(1500);
    const winCount = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    rec('单实例：第二个进程自己退出，窗口数不变', secondExit !== '未退出' && winCount === 1, { secondExit, winCount, procsBefore: before, procsAfter: lyraeProcs() });

    // 8) 主进程日志
    const bad = log.split('\n').filter((l) => /Cannot find module|ENOENT/.test(l));
    rec('主进程日志无 Cannot find module / ENOENT', bad.length === 0, bad.slice(0, 5));

    // 9) 关窗口 → 3 秒内没有残留进程
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()));
    const t0 = Date.now();
    let left = lyraeProcs();
    while (left > 0 && Date.now() - t0 < 3000) { await sleep(250); left = lyraeProcs(); }
    rec('关窗口后 3 秒内无 Lyrae.exe 残留', left === 0, { left, ms: Date.now() - t0 });
  } finally {
    await sleep(500);
    try { await app?.close(); } catch { /* 已退出 */ }
    // 只删自己建的一次性资料目录（必须在 tmp-userdata 之下）
    if (ud.startsWith(tmpRoot + path.sep)) fs.rmSync(ud, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `FAILED ${failed.length}` : 'ALL PASS');
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => {
  console.error('SMOKE ERROR', e.message);
  process.exitCode = 2;
});
