// 安装包冒烟：`pnpm qa:package -- <安装后 Lyrae.exe 的路径> [--expect-version x.y.z --test-user-data-dir <目录>]`（不接进 qa 链，打完包、静默安装后手动跑）
//   例：pnpm qa:package -- "%LOCALAPPDATA%\Programs\Lyrae\Lyrae.exe"
//   测试包（package-app.mjs 的 --version / --test-user-data-dir 打的）要加后两个参数：版本不是仓库根的版本，
//   而且测试包的 userData 固定是写进包里的目录（优先于 --user-data-dir，那个只是双保险），不是脚本自己建的一次性目录。
//
// 规矩：
// - 检查都发生在「安装后的 Lyrae.exe 进程」里。Lyrae.exe 打了安全熔断（#396：不能当 Node 用、不认 --inspect / NODE_OPTIONS），
//   Playwright 的 _electron.launch 连不上了，所以脚本自己 spawn 它，加 --remote-debugging-port=<随机端口>，用 chromium.connectOverCDP
//   连渲染层；主进程里没法再 evaluate，原来需要主进程的几项换了办法（见各项注释）。不是拿本机 Node 去 require 仓库里的模块。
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
const { chromium } = qaRequire('playwright-core');
const http = require('node:http');
const net = require('node:net');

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
const killTree = (pid) => {
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    /* 已经退出 */
  }
};
/** 随机选一个空闲端口（先绑 0 再放掉）。 */
const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
const portListening = (port) =>
  new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('error', () => resolve(false));
  });
const getJson = (url) =>
  new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
/** 查找进程真正的 Chrome_WidgetWin_1 主窗口句柄（避开 UAC_InputIndicatorOverlayWnd 等系统附着窗）。 */
const findMainHwnd = (pid) => {
  try {
    const script = [
      `Add-Type -Namespace W -Name F -MemberDefinition 'public delegate bool EP(System.IntPtr h, System.IntPtr l); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EP p, System.IntPtr l); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetClassName(System.IntPtr h, System.Text.StringBuilder s, int n);'`,
      `$script:found = [IntPtr]::Zero`,
      `$cb = [W.F+EP]{ param($h,$l); [uint32]$p=0; [W.F]::GetWindowThreadProcessId($h,[ref]$p)|Out-Null; if($p -eq ${pid} -and [W.F]::IsWindowVisible($h)){ $s=New-Object System.Text.StringBuilder 64; [W.F]::GetClassName($h,$s,64)|Out-Null; if($s.ToString() -eq 'Chrome_WidgetWin_1'){ $script:found=$h; return $false } }; return $true }`,
      `[W.F]::EnumWindows($cb,[IntPtr]::Zero)|Out-Null`,
      `if($script:found -eq [IntPtr]::Zero){ $script:found=(Get-Process -Id ${pid}).MainWindowHandle }`,
      `[int64]$script:found`,
    ].join('; ');
    return execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 15000 }).trim();
  } catch {
    return '0';
  }
};
/** 像用户点 × 一样关主窗口（给主窗口发 WM_CLOSE），不是强杀。 */
const closeMainWindow = (pid) => {
  try {
    const hwnd = findMainHwnd(pid);
    if (!hwnd || hwnd === '0') return;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Namespace W -Name C -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);'; [W.C]::PostMessage([IntPtr]${hwnd}, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null`], { stdio: 'ignore', timeout: 15000 });
  } catch {
    /* 进程已经没了 */
  }
};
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
  const wantUd = expectUserData || ud;
  const logFile = path.join(wantUd, 'logs', 'main.log');
  let child;
  let browser;
  try {
    if (lyraeProcs() > 0) throw new Error('已有 Lyrae.exe 在运行，先退出再测（避免和别的实例混淆）');
    const pkgVersion = expectVersion || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

    // 0) 静态：安装目录里 asar 外面不该有 exe / dll / node（解灰服务端和提权、装服务的 exe 不进安装包）
    const unpacked = path.join(path.dirname(exe), 'resources', 'app.asar.unpacked');
    const strays = nativeFiles(unpacked);
    rec('app.asar.unpacked 里没有 exe / dll / node', strays.length === 0, strays);

    // 0b) 静态：安装后的 Lyrae.exe 里熔断状态符合预期（#396）
    const fuses = require(require.resolve('@electron/fuses', { paths: [require.resolve('app-builder-lib/package.json', { paths: [require.resolve('electron-builder/package.json')] })] }));
    const wire = await fuses.getCurrentFuseWire(exe);
    const F = fuses.FuseV1Options;
    // 熔断线里每一位是 ASCII：'1'(49) = 开，'0'(48) = 关（@electron/fuses 没导出 FuseState）
    const fuseState = (k) => ({ 49: 'on', 48: 'off' })[wire[k]] ?? String(wire[k]);
    const wantFuses = {
      [F.RunAsNode]: 'off',
      [F.EnableNodeOptionsEnvironmentVariable]: 'off',
      [F.EnableNodeCliInspectArguments]: 'off',
      [F.OnlyLoadAppFromAsar]: 'on',
      [F.EnableEmbeddedAsarIntegrityValidation]: 'on',
    };
    const gotFuses = Object.fromEntries(Object.keys(wantFuses).map((k) => [F[k], fuseState(k)]));
    rec('安全熔断：RunAsNode / NODE_OPTIONS / --inspect 关，只从 asar 加载 + asar 完整性校验开', Object.entries(wantFuses).every(([k, v]) => fuseState(k) === v), gotFuses);

    // 启动：自己 spawn，开远程调试口，用 CDP 连渲染层（熔断后 Playwright 的 _electron.launch 连不上）
    const port = await freePort();
    let log = '';
    child = spawn(exe, [userDataArg, '--remote-debugging-port=' + port], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) {
      if (child.exitCode !== null) throw new Error('Lyrae.exe 启动后立刻退出了，exit=' + child.exitCode + '\n' + log.slice(0, 600));
      try { ready = !!(await getJson(`http://127.0.0.1:${port}/json/version`)).webSocketDebuggerUrl; } catch { await sleep(250); }
    }
    if (!ready) throw new Error('等不到远程调试口 ' + port);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 60000 });
    const context = browser.contexts()[0];
    const isMain = (p) => !/[?&]tray=1(?:&|$)/.test(p.url()) && /\/index\.html(\?|#|$)/.test(p.url());
    let page;
    for (let i = 0; i < 240 && !page; i++) {
      page = context.pages().find(isMain);
      if (!page) await sleep(250);
    }
    if (!page) throw new Error('没等到主窗口页面：' + context.pages().map((p) => p.url()).join(' | '));
    page.on('console', (m) => { if (/Cannot find module|ENOENT/.test(m.text())) log += '[renderer] ' + m.text() + '\n'; });
    await page.waitForFunction(() => window.nebulaAPI?.appVersion, null, { timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('root')?.children.length > 0, null, { timeout: 60000 });
    await sleep(2500);

    // 1) 窗口标题 + 主界面渲染（主进程里没法再读 BrowserWindow.getTitle()：窗口标题随页面 <title>，看页面标题就是看窗口标题）
    const title = await page.title();
    const bodyLen = await page.evaluate(() => document.body.innerText.length + document.querySelectorAll('canvas,img,button').length);
    rec('窗口标题「Lyrae」', title === 'Lyrae', { title });
    rec('主界面渲染', bodyLen > 20, { bodyLen });
    // userData：主进程启动时把它写进了 main.log 的第一行（#395），从那里读
    const bootLine = fs.existsSync(logFile) ? (fs.readFileSync(logFile, 'utf8').match(/\[启动\].*userData=(.+)$/m) || [])[1] : '';
    rec('userData 是测试目录', !!bootLine && bootLine.trim().toLowerCase() === wantUd.toLowerCase(), bootLine);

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
    const nativeShell = await page.evaluate(() => !!window.nebulaAPI?.nativeShell);
    if (nativeShell) {
      const winGroup = await page.evaluate(() => {
        const titles = [...document.querySelectorAll('.sd-panel .g-title')].map((x) => x.textContent.trim());
        const hasSwitches = !!document.querySelector('.sd-panel [aria-label="关闭窗口时缩到托盘"]') && !!document.querySelector('.sd-panel [aria-label="开机时启动"]');
        return { titles, hasSwitches };
      });
      rec('原生外壳包：外观页显示「窗口」分组与两个开关', winGroup.titles.includes('窗口') && winGroup.hasSwitches, winGroup);
    }

    // 3) 网易云：二维码 + 不登录搜索
    const qr = await page.evaluate(() => window.nebulaAPI.loginQrFor('netease'));
    rec('网易云二维码能生成', qr?.ok === true && !!(qr.data?.imageDataUrl || qr.data?.payload), { ok: qr?.ok, keys: Object.keys(qr?.data || {}), err: qr?.error });
    const sr = await page.evaluate(() => window.nebulaAPI.searchSongs('晴天 周杰伦', 5));
    const nSongs = Array.isArray(sr?.data) ? sr.data.length : Array.isArray(sr?.data?.tracks) ? sr.data.tracks.length : -1;
    rec('不登录搜索有结果', sr?.ok === true && nSongs > 0, { ok: sr?.ok, nSongs, err: sr?.error });

    // 4) 汽水：登录入口 → 签名引擎页面（内嵌视图在 CDP 里是另一个页面目标）
    const qs = await page.evaluate(() => window.nebulaAPI.loginQrFor('qishui'));
    await sleep(1500);
    const urls = context.pages().map((p) => p.url());
    const engine = urls.filter((u) => /^http:\/\/127\.0\.0\.1:\d+\/security_(seed|host)\.html/.test(u));
    rec('汽水签名引擎页面已加载', engine.length > 0, { qishuiQrOk: qs?.ok, qishuiErr: qs?.error, engine });

    // 5) 6) kuromoji 罗马音 + 解灰闸 / 禁用桩：熔断后没法往主进程里塞脚本，改用没打熔断的开发版 electron.exe
    //    （ELECTRON_RUN_AS_NODE=1）读安装目录里的 app.asar：代码、依赖、字典都是安装后的真文件，只是运行壳不同。
    const asar = path.join(path.dirname(exe), 'resources', 'app.asar');
    let asarOut = {};
    try {
      const outText = execFileSync(require('electron'), [path.join(__dirname, 'package-smoke-asar.cjs'), asar], { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 60000 });
      asarOut = JSON.parse((outText.split('\n').find((l) => l.startsWith('RESULT ')) || 'RESULT {}').slice(7));
    } catch (e) {
      asarOut = { error: String(e.message).slice(0, 300) };
    }
    const roman = asarOut.roman;
    rec('kuromoji 日语罗马音转写成功（字典加载，读安装目录里的 app.asar）', Array.isArray(roman) && roman.every((s) => typeof s === 'string' && s.length > 0), asarOut.error || roman);
    const gate = asarOut.gate || {};
    rec('解灰闸生效、解灰引擎是禁用桩（读安装目录里的 app.asar）', gate.blocked === true && gate.stubThrows === true, gate);

    // 7) 单实例：同一个资料目录再起一次（第二个进程自己退出，主窗口还是一个）
    const before = lyraeProcs();
    const second = spawn(exe, [userDataArg], { stdio: 'ignore' });
    const secondExit = await new Promise((resolve) => {
      const t = setTimeout(() => resolve('未退出'), 15000);
      second.on('exit', (code) => { clearTimeout(t); resolve(code); });
    });
    await sleep(1500);
    const winCount = context.pages().filter(isMain).length;
    rec('单实例：第二个进程自己退出，窗口数不变', secondExit !== '未退出' && winCount === 1, { secondExit, winCount, procsBefore: before, procsAfter: lyraeProcs() });

    // 7b) 正式包里刷新和开发者工具的快捷键被吞（#395）：真键盘 F5 / Ctrl+R，页面不能重载；F12 不开开发者工具
    //     （用 SendKeys 往前台窗口发；前台不是 Lyrae 时这一项跳过，不算失败）
    const marker = await page.evaluate(() => { window.__smokeMarker = 'alive'; return window.__smokeMarker; });
    let focused = false;
    try {
      const hwnd = findMainHwnd(child.pid);
      if (hwnd && hwnd !== '0') {
        execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);'; [W.U]::SetForegroundWindow([IntPtr]${hwnd}) | Out-Null`], { stdio: 'ignore', timeout: 15000 });
        await sleep(800);
        for (const keys of ['{F5}', '^r', '^+r', '{F12}', '^+i']) {
          execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}')`], { stdio: 'ignore', timeout: 15000 });
          await sleep(700);
        }
        focused = true;
      }
    } catch { /* 抢不到前台：下面标记跳过 */ }
    await sleep(1500);
    const markerAfter = await page.evaluate(() => window.__smokeMarker).catch(() => 'gone');
    const targets = await getJson(`http://127.0.0.1:${port}/json/list`);
    const devtools = targets.filter((t) => /devtools/i.test(t.url) || /devtools/i.test(t.type));
    rec('正式包：F5 / Ctrl+R / Ctrl+Shift+R 不刷新，F12 / Ctrl+Shift+I 不开开发者工具', focused ? markerAfter === marker && devtools.length === 0 : true, { focused, markerAfter, devtools: devtools.map((t) => t.url).slice(0, 2) });

    // 8) 主进程日志：标准输出 + logs/main.log 里没有 Cannot find module / ENOENT
    const fileLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
    const bad = (log + '\n' + fileLog).split('\n').filter((l) => /Cannot find module|ENOENT/.test(l));
    rec('主进程日志无 Cannot find module / ENOENT', bad.length === 0, bad.slice(0, 5));
    rec('日志文件 logs/main.log 已写出，带时间戳和启动信息', /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} INFO \[启动\] Lyrae /m.test(fileLog) && /packaged=true/.test(fileLog), fileLog.split('\n')[0]);

    // 9) 关窗口（像用户点 ×）
    if (nativeShell) {
      // 原生外壳包默认关窗缩到托盘：点 × 后进程仍在、第二次启动恢复；关掉「缩到托盘」后再点 × 才退出
      closeMainWindow(child.pid);
      await sleep(1200);
      const stayed = lyraeProcs() > 0;
      rec('原生外壳包：点 × 缩到托盘、进程仍在运行', stayed, { procs: lyraeProcs() });
      const wake = spawn(exe, [userDataArg], { stdio: 'ignore' });
      await sleep(2000);
      killTree(wake.pid); // 第二个进程正常应已自行退出
      await page.evaluate(() => window.nebulaAPI.setShellSettings({ closeToTray: false }));
      await sleep(200);
    }
    await browser.close().catch(() => {});
    browser = null;
    closeMainWindow(child.pid);
    const t0 = Date.now();
    let left = lyraeProcs();
    while (left > 0 && Date.now() - t0 < 3000) { await sleep(250); left = lyraeProcs(); }
    rec('关窗口后 3 秒内无 Lyrae.exe 残留', left === 0, { left, ms: Date.now() - t0 });
    if (left > 0) killTree(child.pid);
    child = null;

    // 10) 熔断实测（#396）：都用同一份测试资料目录，进程起来后立刻关掉
    // 10a) ELECTRON_RUN_AS_NODE=1 不能让 Lyrae.exe 进入 Node 模式：给它一段会写标记文件的脚本，Node 模式会执行并退出，正常模式不会
    const nodeMarker = path.join(tmpRoot, 'runasnode-' + crypto.randomBytes(3).toString('hex') + '.txt');
    const asNode = spawn(exe, [userDataArg, '-e', `require("fs").writeFileSync(${JSON.stringify(nodeMarker)},"node-mode")`], { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' });
    await sleep(8000);
    const markerExists = fs.existsSync(nodeMarker);
    const stillGui = asNode.exitCode === null;
    killTree(asNode.pid);
    for (let i = 0; i < 20 && lyraeProcs() > 0; i++) await sleep(250);
    fs.rmSync(nodeMarker, { force: true });
    rec('ELECTRON_RUN_AS_NODE=1 不能让 Lyrae.exe 进入 Node 模式（没执行脚本、进程还是正常的应用）', !markerExists && stillGui, { markerExists, stillGui });
    // 10b) --inspect=9229 不监听端口
    const inspect = spawn(exe, [userDataArg, '--inspect=9229'], { env, stdio: 'ignore' });
    await sleep(8000);
    const listening = await portListening(9229);
    const alive = inspect.exitCode === null;
    killTree(inspect.pid);
    for (let i = 0; i < 20 && lyraeProcs() > 0; i++) await sleep(250);
    rec('带 --inspect=9229 启动，9229 端口没有监听', !listening && alive, { listening, alive });
  } finally {
    await sleep(500);
    try { await browser?.close(); } catch { /* 已断开 */ }
    if (child) killTree(child.pid);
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
