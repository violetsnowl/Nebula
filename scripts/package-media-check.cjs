// 安装包的系统集成验收（#397 / #398）：`node scripts/package-media-check.cjs <安装后 Lyrae.exe> --test-user-data-dir <目录> [选项]`
// 不接进 qa 链，打完测试包、/S 静默安装后手动跑（仅 Windows）。检查：
//   E1  系统媒体会话（SMTC，音量浮窗那个）里只有 Lyrae 一个会话，应用身份含 top.lyrae.app，歌名 / 歌手 / 专辑 / 封面正确；
//       通过 SMTC 发「下一首」「暂停」「播放」「上一首」，播放器真的切歌 / 暂停 / 续播；
//   U4  任务栏缩略图按钮：main.log 里 setThumbarButtons 返回 true；（点按钮需要用户目测，这里不动鼠标）
//   E3  藏到后台继续播放：窗口隐藏（Win32 ShowWindow SW_HIDE，等价于 win.hide()）2 分钟以上，自动切歌由 <audio> 的 ended 事件驱动，
//       切歌时刻和音频实际结束时刻相差 ≤ 2 秒；再显示回来，界面上的歌曲、进度、歌词对得上。最小化同样验一次。
// 规矩：只用测试包（--test-user-data-dir 写进包里的目录）+ 启动再加 --user-data-dir 双保险；绝不碰 %APPDATA%\Lyrae；
//       播放全用本地音频（lyrae-dist/test-audio，三段约 20 秒，ffmpeg 生成，缺了会自动生成）；不调任何平台的取播放地址接口
//       （歌词检查只查歌词，用 3 次搜索拿歌曲 id）。
//   选项：--hide-seconds N（默认 130）、--min-seconds N（最小化时长，默认 70）、--no-hide（跳过 E3）
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { pathToFileURL } = require('node:url');
const { qaRequire } = require('./qa-env.cjs');
const { chromium } = qaRequire('playwright-core');

const root = path.resolve(__dirname, '..');
const distRoot = path.resolve(root, '..', 'lyrae-dist');
const audioDir = path.join(distRoot, 'test-audio');
const argv = process.argv.slice(2).filter((a) => a !== '--');
const optValue = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
};
const exe = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const testUserData = optValue('--test-user-data-dir');
const hideSeconds = Number(optValue('--hide-seconds', 130));
const minSeconds = Number(optValue('--min-seconds', 70));
const skipHide = argv.includes('--no-hide');
if (!exe || !fs.existsSync(exe) || !/Lyrae\.exe$/i.test(exe) || !testUserData) {
  console.error('用法：node scripts/package-media-check.cjs <安装后 Lyrae.exe> --test-user-data-dir <测试包写死的目录> [--hide-seconds 130] [--min-seconds 70] [--no-hide]');
  process.exit(2);
}
if (/[\\/]AppData[\\/]Roaming[\\/]Lyrae([\\/]|$)/i.test(testUserData)) {
  console.error('拒绝：--test-user-data-dir 指到了真实资料目录');
  process.exit(2);
}

const results = [];
const rec = (name, ok, detail) => {
  results.push({ name, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 500) : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const killTree = (pid) => {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* 已退出 */ }
};
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
const getJson = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
  }).on('error', reject);
});
const ps = (command, timeout = 30000) => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { encoding: 'utf8', timeout });
const probe = (action = '') => {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'smtc-probe.ps1'), ...(action ? ['-Action', action] : [])], { encoding: 'utf8', timeout: 60000 });
  return JSON.parse(out.trim().split('\n').pop());
};
const showWindow = (hwnd, cmd) => ps(`Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);'; [W.U]::ShowWindow([IntPtr]${hwnd}, ${cmd})`);

/** 三段约 20 秒、带标签的 mp3（第一段带内嵌封面）。缺了就用 ffmpeg 生成。 */
function ensureAudio() {
  fs.mkdirSync(audioDir, { recursive: true });
  const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (!fs.existsSync(path.join(audioDir, 'cover.png'))) ff(['-f', 'lavfi', '-i', 'color=c=0x3366cc:s=600x600', '-frames:v', '1', path.join(audioDir, 'cover.png')]);
  for (let i = 1; i <= 3; i++) {
    const out = path.join(audioDir, `track${i}.mp3`);
    if (fs.existsSync(out)) continue;
    const tags = ['-metadata', `title=Lyrae测试曲${i}`, '-metadata', `artist=测试歌手${i}`, '-metadata', 'album=测试专辑'];
    const tone = ['-f', 'lavfi', '-i', `sine=frequency=${200 + i * 150}:duration=20`];
    if (i === 1) ff([...tone, '-i', path.join(audioDir, 'cover.png'), '-map', '0', '-map', '1', '-c:a', 'libmp3lame', '-b:a', '96k', '-c:v', 'mjpeg', '-id3v2_version', '3', ...tags, out]);
    else ff([...tone, '-c:a', 'libmp3lame', '-b:a', '96k', ...tags, out]);
  }
}

(async () => {
  ensureAudio();
  const mmCover = `data:image/png;base64,${fs.readFileSync(path.join(audioDir, 'cover.png')).toString('base64')}`;
  const files = [1, 2, 3].map((i) => path.join(audioDir, `track${i}.mp3`));
  const logFile = path.join(testUserData, 'logs', 'main.log');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const tmpUd = path.join(distRoot, 'tmp-userdata', 'media-check-' + Date.now());
  fs.mkdirSync(tmpUd, { recursive: true });
  let child;
  let browser;
  try {
    if (execFileSync('tasklist', ['/FI', 'IMAGENAME eq Lyrae.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).includes('Lyrae.exe')) throw new Error('已有 Lyrae.exe 在运行，先退出再测');
    const port = await freePort();
    child = spawn(exe, ['--user-data-dir=' + tmpUd, '--remote-debugging-port=' + port], { env, stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) {
      if (child.exitCode !== null) throw new Error('Lyrae.exe 启动后退出了 exit=' + child.exitCode);
      try { ready = !!(await getJson(`http://127.0.0.1:${port}/json/version`)).webSocketDebuggerUrl; } catch { await sleep(250); }
    }
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 60000 });
    const context = browser.contexts()[0];
    let page;
    for (let i = 0; i < 240 && !page; i++) {
      page = context.pages().find((p) => /\/index\.html(\?|#|$)/.test(p.url()));
      if (!page) await sleep(250);
    }
    await page.waitForFunction(() => window.nebulaAPI?.appVersion, null, { timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('root')?.children.length > 0, null, { timeout: 60000 });
    // 播放器句柄：window.__nebula.player；没有就打开演示星云开关再刷新（只是为了让页面暴露它）
    let hasPlayer = await page.evaluate(() => !!window.__nebula?.player).catch(() => false);
    if (!hasPlayer) {
      await page.evaluate(() => localStorage.setItem('music-nebula.dev.demo-nebula', '1'));
      await page.reload();
      await page.waitForFunction(() => !!window.__nebula?.player, null, { timeout: 60000 });
    }
    await sleep(1500);

    // ---- E1：播放本地音频，读系统媒体会话 ----
    const mkTrack = (i, extra = {}) => ({
      id: i, source: 'local', sourceId: files[i], title: `Lyrae测试曲${i + 1}`, artist: `测试歌手${i + 1}`, album: '测试专辑',
      style: '', hue1: 0, hue2: 0, audio: pathToFileURL(files[i]).href, duration: 20, cover: i === 0 ? mmCover : '', ...extra,
    });
    const queue = [0, 1, 2].map((i) => mkTrack(i));
    await page.evaluate((q) => { window.__nebula.player.playSong(q[0], q); }, queue);
    await page.waitForFunction(() => window.__nebula.player.state.playing && window.__nebula.player.el.currentTime > 0.5, null, { timeout: 30000 });
    await sleep(1500);
    let s = probe();
    const mine = s.sessions;
    rec('E1 系统媒体会话里只有 Lyrae 一个会话（身份含 top.lyrae.app）', mine.length === 1 && /top\.lyrae\.app/.test(mine[0].app), { total: s.total, apps: mine.map((x) => x.app) });
    const m0 = mine[0] || {};
    rec('E1 歌名 / 歌手 / 专辑正确，状态 Playing', m0.title === 'Lyrae测试曲1' && m0.artist === '测试歌手1' && m0.album === '测试专辑' && m0.status === 'Playing', { title: m0.title, artist: m0.artist, album: m0.album, status: m0.status });
    rec('E1 封面（数据地址形式的内嵌封面）进了系统会话', m0.hasThumbnail === true, { hasThumbnail: m0.hasThumbnail });
    rec('E1 时长和进度跟随播放器', Math.abs(m0.duration - 20) < 1.5 && m0.position >= 0, { position: m0.position, duration: m0.duration });
    const titleNow = () => page.evaluate(() => window.__nebula.player.getState().song?.title);
    s = probe('next');
    await sleep(1800);
    rec('E1 经系统发「下一首」：播放器真的切到第二首', s.sessions[0]?.actionResult === true && (await titleNow()) === 'Lyrae测试曲2', { actionResult: s.sessions[0]?.actionResult, now: await titleNow() });
    const afterNext = probe().sessions[0] || {};
    rec('E1 系统会话随之更新到第二首（第二首没有封面，会话里的封面也没了）', afterNext.title === 'Lyrae测试曲2' && afterNext.artist === '测试歌手2' && afterNext.hasThumbnail === false, { title: afterNext.title, artist: afterNext.artist, hasThumbnail: afterNext.hasThumbnail });
    s = probe('pause');
    await sleep(1500);
    const pausedState = await page.evaluate(() => ({ intent: window.__nebula.player.getState().playIntent, paused: window.__nebula.player.el.paused }));
    const afterPause = probe().sessions[0] || {};
    rec('E1 经系统发「暂停」：播放器真的暂停，系统状态 Paused', s.sessions[0]?.actionResult === true && pausedState.intent === false && pausedState.paused === true && afterPause.status === 'Paused', { pausedState, status: afterPause.status });
    s = probe('play');
    await sleep(1800);
    const playingState = await page.evaluate(() => ({ intent: window.__nebula.player.getState().playIntent, paused: window.__nebula.player.el.paused }));
    rec('E1 经系统发「播放」：续播', s.sessions[0]?.actionResult === true && playingState.intent === true && playingState.paused === false, playingState);
    s = probe('prev');
    await sleep(1800);
    rec('E1 经系统发「上一首」：回到第一首', s.sessions[0]?.actionResult === true && (await titleNow()) === 'Lyrae测试曲1', { now: await titleNow() });

    // ---- U4：任务栏缩略图按钮 ----
    const log1 = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
    rec('U4 main.log 里 setThumbarButtons 返回 true', /\[任务栏按钮\] setThumbarButtons 返回 true/.test(log1) && !/setThumbarButtons 返回 false(?![\s\S]*返回 true)/.test(log1), (log1.match(/\[任务栏按钮\][^\n]*/g) || []).slice(0, 4));

    // ---- E3：藏到后台继续播放 ----
    if (!skipHide) {
      // 歌词检查用：三首歌的歌词用真实歌曲 id 拉（只查歌词，音频还是本地文件）
      const picks = [];
      for (const kw of ['晴天 周杰伦', '七里香 周杰伦', '稻香 周杰伦']) {
        const r = await page.evaluate((k) => window.nebulaAPI.searchSongs(k, 1), kw);
        const first = (Array.isArray(r?.data) ? r.data : r?.data?.tracks || [])[0];
        const t = first?.primary || first;
        if (t?.sourceId && t?.title) picks.push(t);
      }
      const lyricQueue = picks.length === 3 ? picks.map((t, i) => ({
        id: i, source: t.platform || 'netease', sourceId: String(t.sourceId), title: t.title, artist: t.artist, album: t.album || '',
        style: '', hue1: 0, hue2: 0, audio: pathToFileURL(files[i]).href, duration: 20, cover: '', resolvedAt: Date.now(), expiresAt: Date.now() + 3600e3,
      })) : queue;
      const hasLyrics = picks.length === 3;
      // 页面里记录：每次换歌的时刻、<audio> ended 事件的时刻
      await page.evaluate((q) => {
        const p = window.__nebula.player;
        window.__rec = [];
        const origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (...a) {
          if (!this.__recEnded) { this.__recEnded = true; this.addEventListener('ended', () => window.__rec.push({ k: 'ended', t: Date.now() })); }
          return origPlay.apply(this, a);
        };
        let last = '';
        p.subscribe(() => { const t = p.getState().song?.title; if (t && t !== last) { last = t; window.__rec.push({ k: 'song', t: Date.now(), title: t }); } });
        p.playSong(q[0], q);
      }, lyricQueue);
      await page.waitForFunction(() => window.__nebula.player.state.playing && window.__nebula.player.el.currentTime > 0.5, null, { timeout: 30000 });
      await sleep(1000);

      const mainHwnd = ps([
        `Add-Type -Namespace W -Name F -MemberDefinition 'public delegate bool EP(System.IntPtr h, System.IntPtr l); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EP p, System.IntPtr l); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetClassName(System.IntPtr h, System.Text.StringBuilder s, int n);'`,
        `$script:found = [IntPtr]::Zero`,
        `$cb = [W.F+EP]{ param($h,$l); [uint32]$p=0; [W.F]::GetWindowThreadProcessId($h,[ref]$p)|Out-Null; if($p -eq ${child.pid} -and [W.F]::IsWindowVisible($h)){ $s=New-Object System.Text.StringBuilder 64; [W.F]::GetClassName($h,$s,64)|Out-Null; if($s.ToString() -eq 'Chrome_WidgetWin_1'){ $script:found=$h; return $false } }; return $true }`,
        `[W.F]::EnumWindows($cb,[IntPtr]::Zero)|Out-Null`,
        `if($script:found -eq [IntPtr]::Zero){ $script:found=(Get-Process -Id ${child.pid}).MainWindowHandle }`,
        `[int64]$script:found`,
      ].join('; ')).trim();
      const runWindowState = async (label, hideCmd, showCmd, seconds) => {
        // SMTC 观察者（独立 PowerShell 进程，每 500ms 一行带时间戳）
        const watch = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'smtc-probe.ps1'), '-WatchSeconds', String(seconds + 8), '-IntervalMs', '500'], { stdio: ['ignore', 'pipe', 'ignore'] });
        const samples = [];
        let buf = '';
        watch.stdout.on('data', (d) => {
          buf += d;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            try { const o = JSON.parse(line); samples.push({ t: o.t, title: o.sessions?.[0]?.title, status: o.sessions?.[0]?.status, pos: o.sessions?.[0]?.position }); } catch { /* 半行 */ }
          }
        });
        await sleep(1500);
        await page.evaluate(() => { window.__rec.length = 0; });
        const t0 = Date.now();
        showWindow(mainHwnd, hideCmd);
        await sleep(1500);
        const vis = ps(`Add-Type -Namespace W -Name V -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);'; "$([W.V]::IsWindowVisible([IntPtr]${mainHwnd})),$([W.V]::IsIconic([IntPtr]${mainHwnd}))"`).trim();
        await sleep(Math.max(0, seconds * 1000 - (Date.now() - t0)));
        const rec1 = await page.evaluate(() => window.__rec.slice());
        showWindow(mainHwnd, showCmd);
        await sleep(2500);
        const ui = await page.evaluate(() => {
          const p = window.__nebula.player;
          return { title: p.getState().song?.title, pos: p.position(), playing: p.getState().playing, domText: document.body.innerText };
        });
        const after = probe().sessions[0] || {};
        watch.kill();
        // 分析：每一次 ended → 下一首 song 的延迟
        const ends = rec1.filter((r) => r.k === 'ended');
        const songs = rec1.filter((r) => r.k === 'song');
        const lat = ends.map((e) => { const n = songs.find((s2) => s2.t >= e.t - 50); return n ? n.t - e.t : null; });
        // 外部观察（SMTC 采样）：标题变化次数
        const titles = samples.filter((x) => x.t >= t0 && x.t <= t0 + seconds * 1000).map((x) => x.title).filter(Boolean);
        let changes = 0;
        for (let i = 1; i < titles.length; i++) if (titles[i] !== titles[i - 1]) changes++;
        const expectedSwitches = Math.floor(seconds / 20) - 1;
        rec(`E3 ${label}：窗口真的不可见 / 最小化（visible,iconic=${vis}）`, label === '隐藏' ? vis.startsWith('False') : vis.endsWith('True'), vis);
        rec(`E3 ${label} ${seconds} 秒：自动切歌 ≥${expectedSwitches} 次（页面记录 ended 事件 ${ends.length} 次，系统会话观察到标题变化 ${changes} 次）`, ends.length >= expectedSwitches && changes >= expectedSwitches, { ends: ends.length, changes, expectedSwitches });
        rec(`E3 ${label}：每次 ended → 换歌延迟 ≤ 2 秒`, lat.length > 0 && lat.every((x) => x !== null && x <= 2000), lat);
        // 外部时间轴核对：SMTC 看到的标题变化时刻应落在页面 ended 事件之后 2 秒内
        const extLat = ends.map((e) => {
          const before = samples.find((x) => x.t >= e.t - 600 && x.title);
          const sw = samples.find((x) => x.t >= e.t && x.title && before && x.title !== before.title);
          return sw ? sw.t - e.t : null;
        });
        rec(`E3 ${label}：系统会话外部观察的换歌时刻与 ended 相差 ≤ 2.5 秒（含 500ms 采样间隔）`, extLat.length > 0 && extLat.every((x) => x !== null && x <= 2500), extLat);
        const domHas = ui.domText.includes(ui.title || '\u0000');
        rec(`E3 ${label}后显示回来：界面当前歌曲与播放器、系统会话一致`, ui.title === after.title && ui.playing === true && domHas, { ui: { title: ui.title, pos: Math.round(ui.pos * 10) / 10, playing: ui.playing, domHasTitle: domHas }, smtc: { title: after.title, pos: after.positionNow } });
        rec(`E3 ${label}后显示回来：进度与系统会话相差 ≤ 2.5 秒`, Math.abs(ui.pos - after.positionNow) <= 2.5, { ui: ui.pos, smtc: after.positionNow });
        return ui;
      };
      await runWindowState('隐藏', 0 /* SW_HIDE */, 5 /* SW_SHOW */, hideSeconds);
      await runWindowState('最小化', 6 /* SW_MINIMIZE */, 9 /* SW_RESTORE */, minSeconds);
      // 歌词：显示回来后，界面渲染的歌词行 = 同一首歌词数据在当前播放位置的那一行
      if (hasLyrics) {
        const lyr = await page.evaluate(async () => {
          const p = window.__nebula.player;
          const song = p.getState().song;
          const res = await window.nebulaAPI.fetchLyric({ id: song.sourceId, sourceId: song.sourceId, platform: song.source, title: song.title, artist: song.artist, album: song.album || '', duration: song.duration || 0, cover: '', originalUrl: '', fallbackUrl: '' });
          return { ok: !!res?.ok, keys: res?.data ? Object.keys(res.data).slice(0, 8) : [], lrc: res?.data?.lrc || res?.data?.raw || res?.data?.lyric || '', structured: Array.isArray(res?.data?.lines) ? res.data.lines.map((x) => ({ t: Number(x.timeMs || 0) / 1000, text: String(x.text || '').trim() })).filter((x) => x.text) : [], pos: p.position(), title: song.title };
        });
        // 歌词行：优先 structured lines，回退 LRC 文本 → 当前位置之前最近的一行
        const lrcLines = (lyr.lrc || '').split('\n').map((l) => { const m = /^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/.exec(l.trim()); return m ? { t: Number(m[1]) * 60 + Number(m[2]), text: m[3].trim() } : null; }).filter((x) => x && x.text);
        const lines = lrcLines.length ? lrcLines : lyr.structured;
        const targetLine = [...lines].reverse().find((l) => l.t <= lyr.pos) || lines[0];
        const domText = await page.evaluate(() => document.body.innerText);
        rec('E3 歌词：界面里能找到当前播放位置对应的那一行歌词', !!targetLine && domText.includes(targetLine.text), { title: lyr.title, pos: Math.round(lyr.pos * 10) / 10, line: targetLine?.text, lines: lines.length, ok: lyr.ok, keys: lyr.keys });
      } else {
        console.log('SKIP E3 歌词：搜索没拿到歌曲 id');
      }
    }
  } finally {
    try { await browser?.close(); } catch { /* 已断开 */ }
    if (child) killTree(child.pid);
    fs.rmSync(tmpUd, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `FAILED ${failed.length}` : 'ALL PASS');
  process.exitCode = failed.length ? 1 : 0;
})().catch((e) => {
  console.error('MEDIA CHECK ERROR', e.message);
  process.exitCode = 2;
});
