const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');

function runScenarios({ fresh, record, capture, diagnose, policy, report, save, sleep, quantile, metric, frameStats }) {
  const playing = (page) => page.waitForFunction(() => window.__nebula.player.getState().playing);
  const stageReady = async (page) => {
    await page.waitForFunction(() => document.querySelectorAll('.stage-3d .music-card').length > 10);
    await sleep(3400);
  };
  const trigger = (page, name, callback, value) => page.evaluate(({ label, command, data }) => {
    window.__nebulaPerf.mark(label);
    const n = window.__nebula;
    if (command === 'play') n.player.toggle();
    if (command === 'next') n.player.next();
    if (command === 'mode') n.player.setMode(data);
  }, { label: name, command: callback, data: value });
  const park = (page) => page.mouse.move(policy.width * .53, policy.height * .26);
  const stageInfo = (page) => page.evaluate(() => ({ cards: document.querySelectorAll('.stage-3d .music-card').length,
    readyCovers: document.querySelectorAll('.stage-3d .music-card[data-img-ready="1"]').length, zoom: window.__nebula.zoom(),
    perfLevel: document.documentElement.dataset.perf || null }));
  const next = async (page, name) => {
    const previous = await page.evaluate(() => window.__nebula.player.getState().song?.sourceId);
    await trigger(page, name, 'next');
    await page.waitForFunction((before) => window.__nebula.player.getState().song?.sourceId !== before, previous);
    await playing(page);
  };
  const openDock = async (page) => {
    await page.mouse.move(1, Math.round(policy.height / 2));
    await page.getByRole('navigation', { name: '左侧工具' }).getByRole('button', { name: '歌单', exact: true }).click();
  };
  const enterFlow = async (page) => {
    await openDock(page);
    await page.getByRole('button', { name: '进入星流' }).click();
    await page.locator('.flow-orbit[data-ready] img').first().waitFor({ state: 'visible' });
    await playing(page);
    await park(page);
    await sleep(950);
  };
  const steady = (page, name, ms = policy.steady) => capture(page, name, () => sleep(ms));
  const mark = (page, name) => page.evaluate((label) => window.__nebulaPerf.mark(label), name);
  async function zoomDense(page) {
    await page.evaluate(() => {
      const n = window.__nebula;
      const { center } = n.space();
      n.lookAt(center.x, center.y, Math.min(.48, n.zoom()));
    });
    await sleep(1300);
  }

  async function cold() {
    for (const foyer of [false, true]) {
      const trials = [];
      for (let i = 0; i < policy.runs; i++) {
        trials.push(await fresh({ foyer, startup: true }, async ({ app, page, meta }) => {
          await page.waitForFunction(() => window.__nebulaPerf.startup.response !== undefined, null, { timeout: 15_000 });
          const main = await app.evaluate(() => globalThis.nebulaPerf.state());
          const renderer = await page.evaluate(() => ({ start: window.__nebulaPerf.timeOrigin, ...window.__nebulaPerf.startup,
            firstPaint: performance.getEntriesByName('first-paint')[0]?.startTime ?? null }));
          const msToInteractive = renderer.start - main.start + renderer.response;
          const msToScene = renderer.start - main.start + renderer.scene;
          return { msToInteractive, msToScene, inputToFeedback: renderer.response - renderer.input,
            main: main.marks, renderer, tracks: meta.renderer.tracks, hz: meta.hz };
        }));
      }
      const list = trials.map((row) => row.msToInteractive);
      const p50 = metric(quantile(list, .5));
      const p90 = metric(quantile(list, .9));
      const sceneP50 = metric(quantile(trials.map((row) => row.msToScene), .5));
      const startupFrames = frameStats(trials.map((row) => row.renderer), trials[0].hz, true);
      const pass = p50 <= 1500 && p90 <= 2500;
      report.cases[foyer ? 'cold-foyer' : 'cold-stage'] = { p50, p90, sceneP50, overTwoNative: startupFrames.overTwoNative, pass, trials };
      save();
      console.log(`冷启动${foyer ? '门厅' : '星云'} P50 ${p50} ms P90 ${p90} ms，${pass ? '通过' : '未通过'}`);
    }
  }

  async function stage() {
    await fresh({}, async ({ page, meta }) => {
      await stageReady(page);
      await park(page);
      record('stage-idle-paused', meta, [await steady(page, 'stage-idle-paused')], false, await stageInfo(page));
    });
    await fresh({}, async ({ page, meta }) => {
      await stageReady(page);
      await park(page);
      await trigger(page, 'play', 'play');
      await playing(page);
      await sleep(1100);
      record('stage-idle-playing', meta, [await steady(page, 'stage-idle-playing')], false, await stageInfo(page));
    });

    await fresh({}, async ({ page, meta }) => {
      await stageReady(page);
      await park(page);
      await trigger(page, 'play', 'play');
      await playing(page);
      await zoomDense(page);
      const drag = async () => {
        const before = await page.evaluate(() => window.__nebula.space().center);
        const client = await page.context().newCDPSession(page);
        const x = Math.round(policy.width * .37), y = Math.round(policy.height * .40);
        const pointer = (type, px, py, buttons) => client.send('Input.dispatchMouseEvent', { type, x: px, y: py, button: 'left', buttons, clickCount: 1 });
        try {
          await pointer('mouseMoved', x, y, 0);
          await mark(page, 'drag-input');
          await pointer('mousePressed', x, y, 1);
          const moves = [];
          for (let index = 1; index <= 60; index++) {
            const px = x + 150 * Math.sin(index / 13), py = y + 75 * Math.sin(index / 17);
            moves.push(pointer('mouseMoved', px, py, 1).then(() => null, (error) => error));
            await sleep(32);
          }
          const error = (await Promise.all(moves)).find(Boolean);
          if (error) throw error;
        } finally {
          try { await pointer('mouseReleased', x, y, 0); }
          finally { await client.detach(); }
        }
        await sleep(330);
        const after = await page.evaluate(() => window.__nebula.space().center);
        assert(Math.hypot(after.x - before.x, after.y - before.y) > 10, '拖拽未移动星云镜头');
      };
      const dragRuns = [];
      for (let i = 0; i < 3; i++) dragRuns.push(await capture(page, 'stage-drag', drag));
      record('stage-drag', meta, dragRuns, true, await stageInfo(page));
      await diagnose(page, 'stage-drag', () => capture(page, 'stage-drag', drag, true));

      const change = async () => { await next(page, 'stage-switch-input'); await sleep(1050); };
      const runs = [];
      for (let i = 0; i < policy.switches; i++) runs.push(await capture(page, 'stage-switch', change));
      record('stage-switch', meta, runs, true, await stageInfo(page));
      await diagnose(page, 'stage-switch', () => capture(page, 'stage-switch', change, true));
    });

    await fresh({ listenStyle: 'part', handoff: true }, async ({ page, meta }) => {
      await stageReady(page);
      await zoomDense(page);
      const enterPart = async () => {
        await park(page);
        await trigger(page, 'part-play', 'play');
        await playing(page);
        await sleep(2300);
      };
      const part = async () => { await page.waitForFunction(() => !!document.querySelector('.app[data-lk-full]')); await sleep(350); };
      await enterPart();
      record('stage-part', meta, [await capture(page, 'stage-part', part)], true, await stageInfo(page));
      await trigger(page, 'part-pause', 'play');
      await page.waitForFunction(() => !document.querySelector('.app[data-lk]'));
      await enterPart();
      await diagnose(page, 'stage-part', () => capture(page, 'stage-part', part, true));
    });
  }

  async function constellation() {
    await fresh({ recommendation: true }, async ({ page, meta }) => {
      await stageReady(page);
      await openDock(page);
      await page.getByRole('button', { name: '今日星团', exact: true }).click();
      const row = page.locator('.rec-source').filter({ hasText: 'QQ 音乐日推' });
      const condense = async () => {
        await page.evaluate(() => localStorage.removeItem('music-nebula.constellation-seen.qq-daily'));
        await mark(page, 'constellation-load');
        await row.locator('.rec-action').click();
        await row.locator('.rec-cover.is-gathering').waitFor({ state: 'visible' });
        await row.locator('.rec-cover.is-gathering').waitFor({ state: 'hidden' });
      };
      record('constellation-gather', meta, [await capture(page, 'constellation-gather', condense)], true);
      await diagnose(page, 'constellation-gather', () => capture(page, 'constellation-gather', condense));
      await park(page);
      const open = async () => { await mark(page, 'constellation-open'); await row.locator('.rec-entry').click(); await sleep(1100); };
      record('constellation-open', meta, [await capture(page, 'constellation-open', open)], true);
    });
  }

  async function flow() {
    await fresh({ recommendation: true }, async ({ page, meta }) => {
      await stageReady(page);
      await enterFlow(page);
      record('flow-idle-playing', meta, [await steady(page, 'flow-idle-playing')], false);
    });

    await fresh({ recommendation: true }, async ({ page, meta }) => {
      await stageReady(page);
      await enterFlow(page);
      const currentTitle = () => page.locator('.flow-current h2').textContent();
      // 夹具标题按队列顺序编号，落点可直接按编号差核对：快速连滚三格应停在第三首。
      const steps = { next: 1, prev: -1, wheel: 3 };
      const landings = [];
      const move = async (type) => {
        const title = await currentTitle();
        if (type === 'wheel') await park(page);
        await mark(page, `flow-input-${type}`);
        if (type === 'wheel') {
          // 间隔大于一帧、小于产品的 110ms 合并窗：同时派发会被内核并成两次事件。
          for (let notch = 0; notch < 3; notch++) {
            await page.mouse.wheel(0, 88);
            if (notch < 2) await sleep(35);
          }
        } else {
          await page.getByRole('button', { name: type === 'next' ? '星流下一首' : '星流上一首' }).click();
        }
        await page.waitForFunction((previous) => document.querySelector('.flow-current h2')?.textContent !== previous, title);
        await mark(page, 'flow-title-updated');
        await playing(page);
        await sleep(1050);
        const landed = await currentTitle();
        const number = (text) => Number(/\d+/.exec(text)[0]);
        landings.push({ type, from: title, to: landed });
        assert.equal(number(landed) - number(title), steps[type], `星流 ${type} 落点不符：${title} → ${landed}`);
        assert.equal(await page.evaluate(() => window.__nebula.player.getState().song?.title), landed, '星流标题与正在播放的曲目不一致');
      };
      for (const variant of ['first', 'revisit', 'wheel']) {
        const runs = [];
        for (let index = 0; index < policy.switches; index++) {
          const direction = variant === 'first' ? 'next' : variant === 'wheel' ? 'wheel' : index % 2 ? 'next' : 'prev';
          runs.push(await capture(page, `flow-${variant}`, () => move(direction)));
        }
        record(`flow-${variant}`, meta, runs, true, { landings: landings.splice(0) });
      }
      await diagnose(page, 'flow-switch', () => capture(page, 'flow-switch', () => move('next')));
    });
  }

  async function enterListenSpace(page) {
    await mark(page, 'listen-space-input');
    await page.locator('.bp-cover').click();
    await page.locator('.ls-root.is-shown').waitFor({ state: 'attached' });
    await sleep(750);
  }

  async function playLibraryTrack(page) {
    await page.evaluate(() => {
      const n = window.__nebula;
      const songs = n.songsData();
      n.player.playSong(songs[0], songs);
    });
    await playing(page);
  }

  async function lyrics() {
    await fresh({}, async ({ page, meta }) => {
      await stageReady(page);
      await trigger(page, 'lyric-play', 'play');
      await playing(page);
      await page.waitForFunction(() => !!document.querySelector('.u'));
      record('lyrics-roam', meta, [await steady(page, 'lyrics-roam')], false);
    });
    await fresh({}, async ({ page, meta }) => {
      await stageReady(page);
      await playLibraryTrack(page);
      await enterListenSpace(page);
      record('lyrics-listen-space', meta, [await steady(page, 'lyrics-listen-space')], false);
    });
    await fresh({}, async ({ page, meta }) => {
      await stageReady(page);
      await playLibraryTrack(page);
      await enterListenSpace(page);
      const change = async () => { await next(page, 'lyric-switch'); await sleep(1150); };
      const runs = [];
      for (let i = 0; i < policy.switches; i++) runs.push(await capture(page, 'lyrics-switch', change));
      record('lyrics-switch', meta, runs, true);
      await diagnose(page, 'lyrics-switch', () => capture(page, 'lyrics-switch', change));
    });

    await fresh({ stageMode: 'travel', handoff: true }, async ({ page, meta }) => {
      await stageReady(page);
      await park(page);
      await trigger(page, 'travel-play', 'play');
      await playing(page);
      await sleep(2200);
      const waitTravel = () => page.waitForFunction(() => !!document.querySelector('.app[data-lk-full] .travel-space canvas'));
      record('travel-enter', meta, [await capture(page, 'travel-enter', async () => { await waitTravel(); await sleep(500); })], true);
      await page.waitForFunction(() => {
        const probe = window.__nebulaTravel?.probe?.();
        return probe?.gl && probe.lines?.some((line) => line.op > .3);
      });
      record('travel-playing', meta, [await steady(page, 'travel-playing')], false);
    });
    await fresh({ stageMode: 'travel', handoff: true }, async ({ page, meta }) => {
      await stageReady(page);
      await park(page);
      await playLibraryTrack(page);
      await page.locator('.app[data-lk-full] .travel-space canvas').waitFor({ state: 'attached' });
      const change = async () => { await next(page, 'travel-switch'); await sleep(1200); };
      const runs = [];
      for (let i = 0; i < policy.switches; i++) runs.push(await capture(page, 'travel-switch', change));
      record('travel-switch', meta, runs, true);
      await diagnose(page, 'travel-switch', () => capture(page, 'travel-switch', change));
      record('travel-exit', meta, [await capture(page, 'travel-exit', () => enterListenSpace(page))], true);
    });
  }

  async function sample(app, client) {
    const [main, dom] = await Promise.all([
      app.evaluate(() => globalThis.nebulaPerf.sample()),
      client.send('Memory.getDOMCounters'),
    ]);
    return { at: Date.now(), dom, ...main };
  }

  // Playwright 默认给每个页面开焦点模拟，最小化后页面仍报告可见。公开接口关不掉它自己的那次设置，
  // 只能经进程内对象向原会话发送；升级 playwright-core 后这里取不到会直接报错。
  async function releaseFocusEmulation(page) {
    const session = page._connection?.toImpl?.(page)?.delegate?._mainFrameSession?._client;
    assert(session, '取不到 Playwright 内部会话，无法关闭焦点模拟');
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  }

  async function disableNetworkRecording(page) {
    const session = page._connection?.toImpl?.(page)?.delegate?._mainFrameSession?._client;
    assert(session, '取不到 Playwright 内部会话，无法关闭网络记录');
    await session.send('Network.disable');
  }

  async function lifecycle() {
    await fresh({ stageMode: 'travel', handoff: true, nativeBackground: true }, async ({ app, page, meta }) => {
      await releaseFocusEmulation(page);
      await stageReady(page);
      const client = await page.context().newCDPSession(page);
      try {
        await park(page);
        await playLibraryTrack(page);
        await page.locator('.app[data-lk-full] .travel-space canvas').waitFor({ state: 'attached' });
        const foreground = await sample(app, client);
        const background = await capture(page, 'background', async () => {
          await app.evaluate(() => globalThis.nebulaPerf.minimize());
          await sleep(1000);
          await sample(app, client);
          const visibility = await page.evaluate(() => document.visibilityState);
          assert.equal(visibility, 'hidden');
          await sleep(15_000);
        });
        const minimized = await sample(app, client);
        const hiddenFrames = background.frames.filter((time) => time > background.started + 2_000).length;
        const resumeStart = Date.now();
        await app.evaluate(() => globalThis.nebulaPerf.restore());
        await page.waitForFunction(() => document.visibilityState === 'visible', null, { polling: 20 });
        const resumeVisibleMs = Date.now() - resumeStart;
        const restored = await steady(page, 'restore', 1000);
        report.cases['lifecycle-minimized'] = { hiddenFrames, pass: hiddenFrames === 0, foreground, minimized, background };
        record('lifecycle-resume', meta, [restored], true, { resumeVisibleMs });
      } finally { await client.detach(); }
    });

    await fresh({ stageMode: 'travel', handoff: true, recommendation: true }, async ({ app, page }) => {
      await disableNetworkRecording(page);
      await stageReady(page);
      const client = await page.context().newCDPSession(page);
      try {
        // 每次取样前强制回收脚本内存并静置，读到的是留下来的占用。
        const retained = async () => {
          await sleep(5_000);
          await client.send('HeapProfiler.collectGarbage');
          await sleep(1_000);
          return { ...await sample(app, client), heap: await client.send('Runtime.getHeapUsage') };
        };
        const cycles = [await retained()];
        for (let index = 0; index < policy.cycles; index++) {
          await enterFlow(page);
          await page.locator('.flow-exit').click();
          await page.locator('.flow-stage').waitFor({ state: 'detached' });
          await park(page);
          await playLibraryTrack(page);
          await page.locator('.app[data-lk-full] .travel-space canvas').waitFor({ state: 'attached' });
          await enterListenSpace(page);
          await page.keyboard.press('Escape');
          await trigger(page, 'lifecycle-pause', 'play');
          // 穿行画布在该舞台模式下常驻，退回漫游以交接属性消失为准。
          await page.waitForFunction(() => !document.querySelector('.app[data-lk], .ls-root.is-shown'));
          cycles.push(await retained());
          // 只记趋势，是否逐轮垫高由基线报告判断。
          report.cases['lifecycle-cycles'] = { pass: null, networkRecording: false, cycles };
          save();
        }
        const totals = cycles.map((row) => metric(row.metrics.reduce((sum, item) => sum + (item.privateKiB || 0), 0) / 1024));
        console.log(`重复进退 ${policy.cycles} 轮，私有内存合计 MiB：${totals.join(' → ')}`);
      } finally { await client.detach(); }
    });
  }

  async function soak() {
    const modes = policy.soakMode === 'both' ? [false, true] : [policy.soakMode === 'playing'];
    for (const play of modes) {
      await fresh({ foreground: false }, async ({ app, page, meta }) => {
        await disableNetworkRecording(page);
        await stageReady(page);
        await park(page);
        if (play) { await trigger(page, 'soak-mode', 'mode', 'sequential'); await trigger(page, 'soak-play', 'play'); await playing(page); }
        const client = await page.context().newCDPSession(page);
        const key = play ? 'soak-playing' : 'soak-paused';
        const samples = [];
        const sum = (row, basis) => row.metrics.reduce((total, item) => total + (item[basis] || 0), 0) / 1024;
        try {
          console.log(`${key} 预热 ${policy.warmup / 60000} 分钟，随后采集 ${policy.soak / 60000} 分钟`);
          await sleep(policy.warmup);
          const deadline = performance.now() + policy.soak;
          do {
            const row = await sample(app, client);
            row.window = await app.evaluate(() => globalThis.nebulaPerf.window());
            row.renderer =await page.evaluate(() => {
              const state = window.__nebula.player.getState();
              return { visible: document.visibilityState, playing: state.playing, intended: state.playIntent, trackIndex: state.song?.id ?? null,
                position: state.currentTime, perfLevel: document.documentElement.dataset.perf || null };
            });
            samples.push(row);
            report.cases[key] = { samples, phase: 'sampling' };
            save();
            await sleep(Math.min(policy.memory, Math.max(0, deadline - performance.now())));
          } while (performance.now() < deadline);
          samples.push(await sample(app, client));
          const ended = samples.at(-1).at;
          const basis = samples.every((row) => row.metrics.every((item) => item.privateKiB !== null)) ? 'privateKiB' : 'workingSetKiB';
          const windowMs = Math.min(300_000, policy.soak / 4);
          const head = samples.filter((row) => row.at <= samples[0].at + windowMs).map((row) => sum(row, basis));
          const tail = samples.filter((row) => row.at >= ended - windowMs).map((row) => sum(row, basis));
          const startMiB = quantile(head, .5);
          const endMiB = quantile(tail, .5);
          const deltaMiB = endMiB - startMiB;
          const limit = Math.max(50, startMiB * .10);
          const lateWindow = Math.min(1_200_000, policy.soak / 2);
          const late = samples.filter((row) => row.at >= ended - lateWindow);
          const before = late.slice(0, Math.ceil(late.length / 2)).map((row) => sum(row, basis));
          const after = late.slice(Math.ceil(late.length / 2)).map((row) => sum(row, basis));
          const tailChangeMiB = after.length ? quantile(after, .5) - quantile(before, .5) : null;
          const usage = samples.slice(0, -1).map((row) => row.renderer);
          const trackChanges = usage.filter((state, index) => index > 0 && state.trackIndex !== usage[index - 1].trackIndex).length;
          const playbackObserved = play ? usage.some((state) => state.playing && state.position > 0) : usage.every((state) => !state.playing);
          const pass = basis === 'privateKiB' && deltaMiB <= limit && tailChangeMiB !== null && tailChangeMiB <= 10 &&
            playbackObserved && usage.every((state) => state.visible === 'visible' && state.intended === play) &&
            samples.slice(0, -1).every((row) => !row.window.minimized);
          const endFrames = await steady(page, `${key}-final-frames`, Math.min(10_000, policy.steady));
          record(key, meta, [endFrames], false, { memory: { startMiB, endMiB, deltaMiB, limit, tailChangeMiB, basis, pass, trackChanges, networkRecording: false, samples } });
        } finally { await client.detach(); }
      });
    }
  }

  return { cold, stage, constellation, flow, lyrics, lifecycle, soak };
}

module.exports = { runScenarios };
