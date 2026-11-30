const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { parseArgs } = require('node:util');
const { qaRequire } = require('./qa-env.cjs');
const { serveFixtures } = require('./perf-fixtures.cjs');
const { trace } = require('./perf-trace.cjs');
const { runScenarios } = require('./perf-scenarios.cjs');

const root = path.resolve(__dirname, '..');
const launcher = path.join(__dirname, 'perf-launch.cjs');
const groups = ['cold', 'stage', 'constellation', 'flow', 'lyrics', 'lifecycle', 'soak'];
const options = Object.fromEntries(['profile', 'out', 'groups', 'width', 'height', 'hz', 'angle', 'runs', 'switches', 'steady-seconds',
  'warmup-minutes', 'soak-minutes', 'soak-mode', 'memory-seconds', 'cycles', 'traces'].map((name) => [name, { type: 'string' }]));
options.help = { type: 'boolean' };
const { values: args } = parseArgs({ options });

function number(name, fallback, min, max) {
  const value = args[name] === undefined ? fallback : Number(args[name]);
  if (value === undefined) return value;
  assert(Number.isInteger(value) && value >= min && value <= max, `--${name} 必须为 ${min}–${max} 的整数`);
  return value;
}

const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
};
const metric = (value) => value === null ? null : Math.round(value * 1000) / 1000;

function frameStats(recordings, hz, dynamic) {
  const windows = recordings.map(({ frames }) => frames.slice(1).map((at, index) => at - frames[index]));
  // 测试窗被最小化后页面仍报告可见，画面不再合成，rAF 约 1 秒一次。
  // 这类区间整段作废并保留原始数据，pass 记 null，另行复核。
  const usable = windows.filter((window, index) => {
    const { visibilityAtStart, visibilityAtEnd, started, ended, windowAtStart, windowAtEnd } = recordings[index];
    if (visibilityAtStart && (visibilityAtStart !== 'visible' || visibilityAtEnd !== 'visible')) return false;
    if (windowAtStart?.minimized || windowAtEnd?.minimized) return false;
    if (ended - started > 1_500 && window.length < 2) return false;
    return !window.some((interval) => interval >= 950 && interval <= 1_100);
  });
  const invalidWindows = windows.length - usable.length;
  const all = usable.flat();
  const share = (condition) => all.length ? metric(all.filter(condition).length / all.length * 100) : null;
  const p95 = quantile(all, .95);
  const over25 = share((ms) => ms >= 25);
  const repeatedStops = usable.filter((window) => window.some((ms) => ms >= 50)).length;
  return { count: all.length, p50: metric(quantile(all, .5)), p95: metric(p95), p99: metric(quantile(all, .99)),
    max: metric(quantile(all, 1)), over25, hz, overTwoNative: hz ? share((ms) => ms > 2_000 / hz) : null,
    windowsWith50ms: repeatedStops, invalidWindows,
    pass: invalidWindows || !all.length ? null : p95 <= 17.5 && over25 < (dynamic ? 2 : 1) && repeatedStops < 2 };
}

function profileCopy(source) {
  const temp = fs.realpathSync(os.tmpdir());
  const parent = fs.mkdtempSync(path.join(temp, 'nebula-perf-'));
  const owner = randomUUID();
  fs.writeFileSync(path.join(parent, 'owner'), owner, { flag: 'wx' });
  const profile = path.join(parent, 'profile');
  const dispose = () => {
    assert.equal(path.dirname(fs.realpathSync(parent)), temp);
    assert.match(path.basename(parent), /^nebula-perf-/);
    assert.equal(fs.readFileSync(path.join(parent, 'owner'), 'utf8'), owner);
    fs.rmSync(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  };
  try {
    fs.cpSync(source, profile, { recursive: true, filter: (from) => {
      if (from === source) return true;
      if (/^(?:cache|code cache|gpucache|dawn.*|wallpaper-live|lock|singleton.*|devtoolsactiveport)$/i.test(path.basename(from))) return false;
      return !fs.lstatSync(from).isSymbolicLink();
    } });
    const file = path.join(profile, 'cookies.json');
    if (fs.existsSync(file)) {
      const cookies = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      assert(cookies && typeof cookies === 'object' && !Array.isArray(cookies));
      delete cookies.spotify;
      fs.writeFileSync(file, JSON.stringify(cookies), 'utf8');
    }
    const apple = path.join('Partitions', 'applemusic-login');
    assert.equal(fs.existsSync(path.join(profile, apple)), fs.existsSync(path.join(source, apple)), 'Apple Music 分区未成功复制');
    return { profile, owner, dispose };
  } catch (error) { dispose(); throw error; }
}

async function main() {
  if (args.help) {
    console.log('pnpm qa:perf --profile=用户资料目录 --out=审计目录 [--groups=cold,stage,constellation,flow,lyrics,lifecycle,soak]');
    console.log('可用 NEBULA_PERF_PROFILE / NEBULA_PERF_OUT。先执行 pnpm build:desktop。');
    console.log('--width=1440 --height=900 --hz=显示器原生刷新率（默认读取 Electron） --angle=d3d11 --runs=10');
    console.log('--switches=10 --steady-seconds=30 --cycles=8（重复进退轮数） --warmup-minutes=10 --soak-minutes=60 --soak-mode=both|paused|playing --memory-seconds=30 --traces=on|off');
    return;
  }
  const sourceArg = args.profile || process.env.NEBULA_PERF_PROFILE;
  const outputArg = args.out || process.env.NEBULA_PERF_OUT;
  assert(sourceArg && outputArg, '请指定 --profile 和 --out。');
  const source = fs.realpathSync(sourceArg);
  assert(fs.statSync(source).isDirectory(), '资料来源必须是目录');
  const inSource = (candidate) => {
    const relative = path.relative(source, candidate);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
  };
  const outputPath = path.resolve(outputArg);
  assert(!inSource(outputPath), '输出目录必须在资料本体之外');
  let existingParent = outputPath;
  while (!fs.existsSync(existingParent)) existingParent = path.dirname(existingParent);
  assert(!inSource(fs.realpathSync(existingParent)), '输出目录必须在资料本体之外');
  fs.mkdirSync(outputPath, { recursive: true });
  assert(!inSource(fs.realpathSync(outputPath)), '输出目录必须在资料本体之外');
  const selected = (args.groups || groups.slice(0, -1).join(',')).split(',');
  assert(selected.length && selected.every((group) => groups.includes(group)), '--groups 包含未知场景');
  assert(['on', 'off', undefined].includes(args.traces), '--traces 只接受 on 或 off');
  const soakMode = args['soak-mode'] || 'both';
  assert(['both', 'paused', 'playing'].includes(soakMode), '--soak-mode 只接受 both、paused 或 playing');
  const policy = { width: number('width', 1440, 1024, 8000), height: number('height', 900, 700, 8000),
    hz: number('hz', undefined, 20, 800), angle: args.angle || 'd3d11', runs: number('runs', 10, 1, 40),
    switches: number('switches', 10, 1, 30), steady: number('steady-seconds', 30, 2, 120) * 1_000,
    warmup: number('warmup-minutes', 10, 0, 60) * 60_000, soak: number('soak-minutes', 60, 1, 240) * 60_000,
    memory: number('memory-seconds', 30, 2, 120) * 1_000, cycles: number('cycles', 8, 1, 40), traces: args.traces !== 'off', soakMode };
  const browser = qaRequire('playwright-core')._electron;
  const buildFiles = ['dist/index.html', 'dist-main/index.cjs'];
  const build = Object.fromEntries(buildFiles.map((file) => [file, createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')]));
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const output = fs.mkdtempSync(path.join(outputPath, `baseline-${new Date().toISOString().slice(0, 10)}-`));
  const report = { commit, build, started: new Date().toISOString(), policy, fixture: 'offline-v1', cases: {}, sessions: [], failures: [] };
  const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
  save();
  console.log(`性能数据目录 ${output}`);
  const server = await serveFixtures();
  const controller = new AbortController();
  const stop = () => controller.abort(new Error('收到停止信号'));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const sleep = (ms) => wait(ms, undefined, { signal: controller.signal });

  async function fresh(overrides, action) {
    controller.signal.throwIfAborted();
    const copy = profileCopy(source);
    const config = { profile: copy.profile, owner: copy.owner, origin: server.origin,
      width: policy.width, height: policy.height, angle: policy.angle,
      renderer: { foyer: false, handoff: false, listenStyle: 'sink', stageMode: 'roam', recommendation: false,
        foreground: true, keepDisplayAwake: true, ...overrides } };
    const env = { ...process.env, NEBULA_PERF_LAUNCH: JSON.stringify(config), ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.NEBULA_DEV_URL;
    delete env.VITE_DEV_SERVER_URL;
    let app;
    const run = { settings: config.renderer, cleaned: false, rendererErrors: [] };
    report.sessions.push(run);
    try {
      app = await browser.launch({ executablePath: require('electron'), args: [launcher, `--user-data-dir=${copy.profile}`], cwd: root, env, timeout: 30_000 });
      running = app;
      const page = await app.firstWindow();
      page.setDefaultTimeout(12_000);
      page.on('pageerror', (error) => {
        const message = (error.stack || `${error.name} ${error.message}`).replace(/(?:https?|file):\/\/[^\s()]+/gi, (location) => {
          const point = /:(\d+):(\d+)$/.exec(location);
          return point ? `[renderer]${point[0]}` : '[URL]';
        });
        run.rendererErrors.push(message);
        console.error(`渲染异常 ${message.split('\n').slice(0, 2).join(' ')}`);
      });
      await page.waitForFunction(() => window.__nebulaPerf && window.__nebula?.total > 0 && document.querySelector('.stage-3d .music-card'), null, { timeout: 20_000 });
      const state = await app.evaluate(() => globalThis.nebulaPerf.state());
      assert.equal(state.actualProfile, copy.profile);
      assert.equal(state.isolation.wallpaperStub, 2, 'Wallpaper Engine 运行时替身未生效');
      assert(state.visible, '性能基线必须使用可见窗口');
      const hz = policy.hz || state.display.refreshHz || null;
      assert(hz && hz > 0, '无法读取物理刷新率，请明确传入 --hz');
      const renderer = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
        tracks: window.__nebula.total, visibility: document.visibilityState }));
      assert.equal(renderer.visibility, 'visible');
      const meta = { display: state.display, hz, gpu: state.gpu, electron: state.electron, renderer };
      report.environment ??= meta;
      run.environment = meta;
      const result = await action({ app, page, state, meta });
      if (!report.gpuRenderer) {
        report.gpuRenderer = await app.evaluate(async ({ app: electronApp }) => {
          const info = await electronApp.getGPUInfo('complete');
          return info.auxAttributes?.glRenderer || null;
        }).catch(() => null);
      }
      return result;
    } finally {
      try {
        if (app) {
          const last = await app.evaluate(() => globalThis.nebulaPerf.state()).catch(() => null);
          if (last) { run.isolation = last.isolation; run.main = last.marks; }
          await app.close();
        }
      } finally { copy.dispose(); run.cleaned = true; save(); }
    }
  }

  function record(name, meta, recordings, dynamic, details = {}) {
    const result = { ...frameStats(recordings, meta.hz, dynamic), ...details, recordings };
    if (result.memory) { result.framePass = result.pass; result.pass &&= result.memory.pass; }
    report.cases[name] = result;
    const verdict = result.pass === null ? `采样无效（${result.invalidWindows} 段）` : result.pass ? '通过' : '未通过';
    console.log(`${name} ${result.count} 帧，P95 ${result.p95} ms，原生双周期 ${result.overTwoNative}%，${verdict}`);
    save();
    return result;
  }

  let running;
  const windowState = () => running.evaluate(() => globalThis.nebulaPerf.window());

  async function capture(page, name, action, filters = false) {
    const windowAtStart = await windowState();
    await page.evaluate(([label, inspect]) => window.__nebulaPerf.begin(label, inspect), [name, filters]);
    try { await action(); }
    catch (error) { await page.evaluate(() => window.__nebulaPerf.end()).catch(() => {}); throw error; }
    const data = await page.evaluate(() => window.__nebulaPerf.end());
    return { ...data, windowAtStart, windowAtEnd: await windowState() };
  }

  async function diagnose(page, name, action) {
    if (!policy.traces) return;
    await sleep(350);
    const client = await page.context().newCDPSession(page);
    try {
      const sample = await trace(client, action, path.join(output, `${name}.trace.json.gz`));
      await page.screenshot({ path: path.join(output, `${name}.jpg`), type: 'jpeg', quality: 85, timeout: 12_000 });
      if (sample) fs.writeFileSync(path.join(output, `${name}.diagnostic.json`), JSON.stringify(sample));
    } finally { await client.detach(); }
  }

  try {
    const scenarios = runScenarios({ fresh, record, capture, diagnose, policy, report, save, sleep, quantile, metric, frameStats });
    for (const group of groups.filter((value) => selected.includes(value))) {
      controller.signal.throwIfAborted();
      console.log(`开始 ${group}`);
      try { await scenarios[group](); }
      catch (error) { report.failures.push({ group, message: error.message }); save(); console.error(`${group} ${error.message}`); }
    }
    report.finished = new Date().toISOString();
    save();
    if (report.failures.length) process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await server.close();
  }
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { profileCopy, frameStats };
