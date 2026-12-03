/* eslint-disable */
// Phase 1.5 自动化 QA（无头 Chrome + 本机 Chrome）
// 验证：曲库总量 / 视口密度 / 重叠 / 透镜景深 / 悬浮转正 / 缩放下限 / 首尾相接 / 虚拟化 / 背景系统 / 拖动不闪烁

const fs = require('fs');
const os = require('os');
const path = require('path');
const { qaRequire, chrome } = require('./qa-env.cjs');
const { PNG } = qaRequire('pngjs');
const { chromium } = qaRequire('playwright-core');

const CHROME = chrome;
const OUT_DIR = path.join(__dirname, '..', '..', 'nebula-outputs');
const HTML_PATH = path.join(OUT_DIR, 'index.html');

function log(label, value) {
  console.log(`[QA] ${label}: ${value}`);
}

/** 主舞台同时挂成 DOM 卡片的上限（与 src/hooks/stage/useStage.ts 的 MAX_MOUNT 一致）。 */
const MAX_MOUNT = 140;
/** 缩放下限（最远约 0.28 倍，封面还认得出；1000 首、1600×900 下约在这附近）。 */
const ZOOM_FLOOR = 0.279;

function parseMatrixScale(transform) {
  const m = transform.match(/^matrix(?:3d)?\((.*)\)$/);
  if (!m) return 0;
  const n = m[1].split(',').map(Number);
  return Math.hypot(n[0], n[1]);
}

function parseBlur(filter) {
  const m = filter.match(/blur\(([\d.]+)px\)/);
  return m ? Number(m[1]) : 0;
}

function parseRotationDeg(transform) {
  const m = transform.match(/^matrix(?:3d)?\((.*)\)$/);
  if (!m) return null;
  const n = m[1].split(',').map(Number);
  return (Math.atan2(n[1], n[0]) * 180) / Math.PI;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 构造一张测试用上传背景图
  const testPng = path.join(os.tmpdir(), 'qa-bg-test.png');
  {
    const p = new PNG({ width: 320, height: 180 });
    for (let y = 0; y < 180; y++) {
      for (let x = 0; x < 320; x++) {
        const i = (y * 320 + x) * 4;
        p.data[i] = 30 + (x * 200) / 320;
        p.data[i + 1] = 80 + (y * 120) / 180;
        p.data[i + 2] = 220;
        p.data[i + 3] = 255;
      }
    }
    fs.writeFileSync(testPng, PNG.sync.write(p));
  }

  // 本地静音音频（8kHz 8 位单声道 WAV）。
  // 空域歌词逐字层那一项直接用 20 秒的 data URL（#139）；其余播放用例的演示曲目地址还是 soundhelix.com，
  // 由下面的 page.route 就地拦下、返回 4 分钟的静音 WAV——不再走外网（网慢时「置灰恢复」等用例 15 秒内播不起来，#193）。
  const makeWav = (seconds) => {
    const rate = 8000;
    const n = rate * seconds;
    const b = Buffer.alloc(44 + n, 128);
    b.write('RIFF', 0);
    b.writeUInt32LE(36 + n, 4);
    b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20);
    b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24);
    b.writeUInt32LE(rate, 28);
    b.writeUInt16LE(1, 32);
    b.writeUInt16LE(8, 34);
    b.write('data', 36);
    b.writeUInt32LE(n, 40);
    return b;
  };
  const lyricAudio = `data:audio/wav;base64,${makeWav(20).toString('base64')}`;
  const demoAudio = makeWav(240);
  let demoAudioServed = 0;

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--force-color-profile=srgb', '--hide-scrollbars'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/Failed to load resource|ERR_|net::|Audio|media/i.test(msg.text())) {
      errors.push(`console: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));
  // 演示曲目的音频（soundhelix.com）一律由本地静音 WAV 代替，QA 不依赖外网
  await page.route(/^https?:\/\/(?:www\.)?soundhelix\.com\//i, (route) => {
    demoAudioServed++;
    return route.fulfill({
      status: 200,
      contentType: 'audio/wav',
      headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
      body: demoAudio,
    });
  });

  // 舞台测试依赖演示星云（1000 首）：首次启动默认是空状态，这里用 ?demo=1 显式打开演示曲库
  const APP_URL = `file:///${HTML_PATH.replace(/\\/g, '/')}`;
  await page.goto(`${APP_URL}?demo=1`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);

  // ---------- 0) 首次启动空状态（不带 demo 开关、全新存储）----------
  let emptyOk = false;
  let foyerFirstOk = false;
  // 门厅转正（#377）：全新存储、空曲库首次启动先看到门厅（问候 + 导入音乐 / 连接音乐平台），空状态在门厅后面不露
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const first = await ctx.newPage();
    first.on('pageerror', (err) => errors.push(`pageerror(first-run-foyer): ${String(err)}`));
    await first.goto(APP_URL, { waitUntil: 'load' });
    await first.waitForTimeout(1500);
    const foyerFirst = await first.evaluate(() => {
      const vis = (el) => !!el && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
      return {
        attr: document.querySelector('.app')?.getAttribute('data-foyer') ?? null,
        title: vis(document.querySelector('.foyer h1')),
        buttons: Array.from(document.querySelectorAll('.foyer button')).map((b) => (b.textContent || '').trim()),
        emptyHero: vis(document.querySelector('.empty-nebula .en-hero h2')),
        cards: document.querySelectorAll('.music-card').length,
        barVisible: vis(document.querySelector('.player-surface')),
      };
    });
    foyerFirstOk =
      !!foyerFirst.attr && foyerFirst.title && foyerFirst.buttons.some((t) => t.includes('导入音乐')) &&
      foyerFirst.buttons.some((t) => t.includes('连接音乐平台')) && !foyerFirst.emptyHero && foyerFirst.cards === 0 && !foyerFirst.barVisible;
    log('首次启动先见门厅（#377 转正）', JSON.stringify(foyerFirst));
    await ctx.close();
  }
  // 门厅之后的空状态（性能脚本用的 noFoyer 跳过门厅）：标题可见、没有卡片、没有显示播放条 / 回到中心
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('music-nebula.stage-space.v3', JSON.stringify({ noFoyer: true }));
      } catch {}
    });
    const first = await ctx.newPage();
    first.on('pageerror', (err) => errors.push(`pageerror(first-run): ${String(err)}`));
    await first.goto(APP_URL, { waitUntil: 'load' });
    await first.waitForTimeout(1500);
    const emptyState = await first.evaluate(() => {
      const vis = (el) => !!el && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
      const h = document.querySelector('.empty-nebula .en-hero h2');
      return {
        title: h ? h.textContent : '',
        titleVisible: vis(h),
        cards: document.querySelectorAll('.music-card').length,
        ghosts: document.querySelectorAll('.en-ghosts span').length,
        buttons: Array.from(document.querySelectorAll('.en-acts .en-btn')).map((b) => b.textContent),
        barVisible: vis(document.querySelector('.player-surface')),
        centerVisible: vis(document.querySelector('.center-btn')),
      };
    });
    log('首次启动：标题', emptyState.title);
    log('首次启动：空卡轮廓数(35–45)', emptyState.ghosts);
    log('首次启动：无 .music-card', emptyState.cards === 0);
    log('首次启动：播放条 / 回到中心均不显示', !emptyState.barVisible && !emptyState.centerVisible);
    emptyOk =
      emptyState.title === '把你的歌，放进星云' &&
      emptyState.titleVisible &&
      emptyState.cards === 0 &&
      emptyState.ghosts >= 35 &&
      emptyState.ghosts <= 45 &&
      emptyState.buttons.join('|') === '登录音乐平台|粘贴歌单链接|本地文件夹…' &&
      !emptyState.barVisible &&
      !emptyState.centerVisible;
    await ctx.close();
  }

  // ---------- 1) 密度与虚拟化 ----------
  const stats = await page.evaluate(() => {
    const vw = innerWidth;
    const vh = innerHeight;
    const cards = Array.from(document.querySelectorAll('.music-card')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left,
        y: r.top,
        w: r.width,
        h: r.height,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
        intersect: r.left < vw && r.top < vh && r.right > 0 && r.bottom > 0,
        transform: getComputedStyle(el).transform,
        filter: getComputedStyle(el).filter,
        z: Number(getComputedStyle(el).zIndex) || 0,
      };
    });
    const visible = cards.filter((c) => c.intersect);
    const stage = document.querySelector('.stage-3d');
    return {
      total: window.__nebula?.total ?? -1,
      mounted: cards.length,
      onScreen: visible.length,
      pan: window.__nebula?.pan(),
      cards: visible,
      // 新星云的结构：有界舞台、星层画布；所有挂载卡片（不只是屏幕内的）都不带模糊滤镜
      bounded: !!(stage && stage.classList.contains('is-bounded')),
      canvas: !!document.querySelector('canvas.space-stars'),
      blurred: cards.filter((c) => /blur\(/.test(c.filter)).length,
    };
  });
  log('曲库总量', stats.total);
  log(`已挂载 DOM 卡片数(≤${MAX_MOUNT})`, stats.mounted);
  log('视口内卡片数(15–140)', stats.onScreen);
  log('初始 pan', JSON.stringify(stats.pan));
  log('有界舞台 / 星层画布', `${stats.bounded} / ${stats.canvas}`);

  // ---------- 2) 零重叠 ----------
  let overlaps = 0;
  for (let i = 0; i < stats.cards.length; i++) {
    for (let j = i + 1; j < stats.cards.length; j++) {
      const a = stats.cards[i];
      const b = stats.cards[j];
      const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ix > 1 && iy > 1) overlaps++;
    }
  }
  log('重叠卡片对数(允许自然重叠，仅记录)', overlaps);

  // ---------- 3) 透镜景深 ----------
  // 新星云过 Sarkar–Brown 透镜：中心的卡片放大、层叠更高，外圈压缩变小；任何卡片都不加模糊
  const vw = 1600;
  const vh = 900;
  let nearest = null;
  let farthest = null;
  for (const c of stats.cards) {
    const d = Math.hypot(c.cx - vw / 2, c.cy - vh / 2);
    c.dist = d;
    c.scale = parseMatrixScale(c.transform);
    c.blur = parseBlur(c.filter);
    if (!nearest || d < nearest.dist) nearest = c;
    if (!farthest || d > farthest.dist) farthest = c;
  }
  log('中心最近卡片 scale/blur/dist', `${nearest.scale.toFixed(3)} / ${nearest.blur.toFixed(2)}px / ${Math.round(nearest.dist)}`);
  log('边缘最远卡片 scale/blur/dist', `${farthest.scale.toFixed(3)} / ${farthest.blur.toFixed(2)}px / ${Math.round(farthest.dist)}`);
  log('中心卡 z-index / 边缘卡 z-index', `${nearest.z} / ${farthest.z}`);
  log('带模糊滤镜的卡片数(应为 0)', stats.blurred);

  // ---------- 4) 帧耗时 ----------
  const idleFrameMs = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const t0 = performance.now();
        const loop = () => {
          n++;
          if (n >= 30) resolve(Number(((performance.now() - t0) / n).toFixed(2)));
          else requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      }),
  );
  log('空闲平均帧耗时(ms)', idleFrameMs);


  const activePanMs = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const stage = document.querySelector('.stage-3d');
        stage.dispatchEvent(
          new PointerEvent('pointerdown', {
            pointerId: 1,
            clientX: 700,
            clientY: 400,
            bubbles: true,
            pointerType: 'mouse',
            button: 0,
          }),
        );
        let x = 700;
        const iv = setInterval(() => {
          x -= 8;
          window.dispatchEvent(
            new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: 400, bubbles: true }),
          );
        }, 16);
        let n = 0;
        const t0 = performance.now();
        const tick = () => {
          n++;
          if (n >= 20) {
            clearInterval(iv);
            window.dispatchEvent(
              new PointerEvent('pointerup', { pointerId: 1, clientX: x, clientY: 400, bubbles: true }),
            );
            resolve(Number(((performance.now() - t0) / n).toFixed(2)));
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
  );
  log('平移中平均帧耗时(ms)', activePanMs);

  // 停稳惯性
  await page.mouse.wheel(0, 1);
  await page.waitForTimeout(1600);

  // ---------- 5) 悬浮焦点 ----------
  const hoverTarget = await page.evaluate(() => {
    const vw = innerWidth;
    const vh = innerHeight;
    let best = null;
    let bestD = Infinity;
    for (const el of document.querySelectorAll('.music-card')) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(cx - vw / 2, cy - vh / 2);
      if (d < bestD) {
        bestD = d;
        // 同时记下悬浮前的缩放，悬浮后要比它大
        const m = getComputedStyle(el).transform.match(/^matrix(?:3d)?\((.*)\)$/);
        const n = m ? m[1].split(',').map(Number) : [0, 0];
        best = { x: cx, y: cy, baseScale: Math.hypot(n[0], n[1]) };
      }
    }
    return best;
  });
  if (!hoverTarget) {
    console.error('[QA] 未找到可悬浮的卡片');
    process.exit(1);
  }
  await page.mouse.move(hoverTarget.x, hoverTarget.y);
  await page.mouse.move(hoverTarget.x + 1, hoverTarget.y + 1);
  await page.waitForTimeout(900);
  const hoverState = await page.evaluate(() => {
    const el = document.querySelector('.music-card.is-hovered');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      transform: cs.transform,
      filter: cs.filter,
      z: cs.zIndex,
      scale: parseMatrixScaleSafe(cs.transform),
    };
    function parseMatrixScaleSafe(t) {
      const m = t.match(/^matrix(?:3d)?\((.*)\)$/);
      if (!m) return 0;
      const n = m[1].split(',').map(Number);
      return Math.hypot(n[0], n[1]);
    }
  });
  const hoverDeg = hoverState ? parseRotationDeg(hoverState.transform) : null;
  const hoverBlur = hoverState ? parseBlur(hoverState.filter) : null;
  log('悬浮后存在', !!hoverState);
  log('悬浮后旋转角(应≈0)', hoverDeg);
  log('悬浮后 blur(应=0)', hoverBlur);
  log('悬浮后 zIndex', hoverState?.z);
  log('悬浮前 / 后 scale(后应更大)', `${hoverTarget.baseScale.toFixed(3)} / ${hoverState?.scale.toFixed(3)}`);
  await page.mouse.move(20, 20);

  // ---------- 6) 拖拽平移 ----------
  const beforeDrag = await page.evaluate(() => {
    const el = document.querySelector('.music-card');
    return {
      x: el?.style.getPropertyValue('--card-x'),
      pan: window.__nebula?.pan(),
    };
  });
  await page.mouse.move(80, 80);
  await page.mouse.down();
  await page.mouse.move(280, 200, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  const afterDrag = await page.evaluate(() => {
    const el = document.querySelector('.music-card');
    return {
      x: el?.style.getPropertyValue('--card-x'),
      pan: window.__nebula?.pan(),
      mounted: document.querySelectorAll('.music-card').length,
    };
  });
  log('拖拽前 pan / 卡片--card-x', `${JSON.stringify(beforeDrag.pan)} / ${beforeDrag.x}`);
  log('拖拽后 pan / 卡片--card-x', `${JSON.stringify(afterDrag.pan)} / ${afterDrag.x}`);
  log('拖拽后挂载数', afterDrag.mounted);

  // ---------- 7) 缩放下限 + 首尾相接 ----------
  // 滚轮一直往外缩：停在下限（最远约 0.28 倍），再滚也不会更低
  await page.mouse.move(800, 450);
  const wheelOut = async (n) => {
    for (let i = 0; i < n; i++) {
      await page.mouse.wheel(0, 1600);
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(500);
  };
  await wheelOut(6);
  const zoomFloor1 = await page.evaluate(() => window.__nebula.zoom());
  await wheelOut(10);
  const zoomFloor2 = await page.evaluate(() => window.__nebula.zoom());
  log('滚轮缩到底后 zoom(应 ≥ 下限)', zoomFloor1.toFixed(4));
  log('继续滚轮后 zoom(应不再变小)', zoomFloor2.toFixed(4));
  // 首尾相接：镜头飞到离原点很近的地方（pan 本该是负的），pan 要回绕进 [0, period)；再长距离拖几次仍在范围内
  const period = await page.evaluate(() => window.__nebula.space().period);
  await page.evaluate((T) => window.__nebula.lookAt(T * 0.02, T * 0.02, 1), period);
  await page.waitForTimeout(600);
  const wrapA = await page.evaluate(() => ({ pan: window.__nebula.pan(), mounted: document.querySelectorAll('.music-card').length }));
  for (const [x0, x1, dy] of [[100, 1500, 120], [1500, 100, -180], [100, 1500, 200], [1500, 100, -60]]) {
    await page.mouse.move(x0, 300);
    await page.mouse.down();
    await page.mouse.move(x1, 300 + dy, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1200);
  const afterWheel = await page.evaluate(() => ({
    pan: window.__nebula.pan(),
    mounted: document.querySelectorAll('.music-card').length,
  }));
  const inPeriod = (p) => p.x >= 0 && p.x < period && p.y >= 0 && p.y < period;
  log('period', Math.round(period));
  log('飞到原点附近后 pan(应在 [0,period)，且 x 回绕到靠近 period)', JSON.stringify(wrapA.pan));
  log('长距离拖动后 pan(应仍在 [0,period))', JSON.stringify(afterWheel.pan));
  log('回绕后挂载数(应>0)', `${wrapA.mounted} / ${afterWheel.mounted}`);

  // ---------- 8) 回到中心 ----------
  // 还没有当前歌时「回到中心」按设计隐藏（visibility:hidden），Playwright 的可见性检查点不了；
  // 这里直接触发 DOM click，照样走 React 的 onClick，断言（重置后 pan）保持不变
  await page.evaluate(() => document.querySelector('.center-btn').click());
  await page.waitForTimeout(500);
  const afterReset = await page.evaluate(() => window.__nebula?.pan());
  log('重置后 pan', JSON.stringify(afterReset));

  // ---------- 9) 背景系统 ----------
  // 右侧 Dock 由边缘感应触发：先移到右边缘
  await page.mouse.move(1596, 420);
  await page.waitForTimeout(600);
  // 点「设置」小球滑出右侧面板（样张 F：小球 → 固定侧面板）→ 切到背景设置
  await page.locator('.sd-rail.sd-right .sd-orb[aria-label="设置"]').click();
  await page.waitForTimeout(600);
  await page.locator('.sd-panel.sd-right .seg.wide button', { hasText: '背景' }).click();
  await page.waitForTimeout(400);
  // 跟随当前播放歌曲封面（底部第三张方案卡）；无歌单时回退隐藏的午夜星空
  await page.locator('.sd-panel.sd-right [data-bg="env"]').click();
  await page.waitForTimeout(400);
  log('封面背景(无封面→环境光中性兜底)', await page.evaluate(() => !!document.querySelector('.bg-layer.bg-env, .bg-layer.bg-midnight')));

  await page.waitForTimeout(200);
  await page.setInputFiles('input[type="file"]', testPng);
  await page.waitForFunction(() => {
    const img = document.querySelector('.bg-media');
    return img && img.complete && img.naturalWidth > 0;
  });
  log('自定义图片上传生效', await page.evaluate(() => {
    const img = document.querySelector('.bg-media');
    return img ? `${img.naturalWidth}x${img.naturalHeight}` : 'none';
  }));

  await page.waitForTimeout(200);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1200);
  log('刷新后背景存在(默认封面/午夜备用)', await page.evaluate(() => !!document.querySelector('.bg-layer')));

  // ---------- 10) 歌单导入与播放器 ----------
  // 10a. 导入演示歌单（输入留空）
  // 左侧 Dock 由边缘感应触发：小球浮出后点「导入」，滑出左侧面板
  await page.mouse.move(4, 420);
  await page.waitForTimeout(600);
  // B1（#375）无桌面桥开局：左 Dock 有别的小球、但没有星流小球（无桥不露空入口）
  const noBridgeOrbs = await page.evaluate(() => ({
    bridge: !!window.nebulaAPI,
    orbs: document.querySelectorAll('.sd-rail.sd-left .sd-orb').length,
    stage: document.querySelectorAll('.sd-rail.sd-left .sd-orb-stage').length,
  }));
  const noBridgeOrbOk = !noBridgeOrbs.bridge && noBridgeOrbs.orbs > 0 && noBridgeOrbs.stage === 0;
  log('推荐流转正 B1 无桥开局左 Dock 无星流小球', noBridgeOrbOk ? 'PASS' : `FAIL ${JSON.stringify(noBridgeOrbs)}`);
  await page.locator('.sd-rail.sd-left .sd-orb[aria-label="导入"]').click();
  await page.waitForTimeout(500);
  await page.locator('.manual-import .input').fill('');
  await page.locator('.manual-import .input').press('Enter');
  await page.waitForFunction(() => window.__nebula && window.__nebula.total === 16, null, {
    timeout: 15000,
  });
  await page.waitForFunction(
    () => window.__nebula.revealed() >= 16 && document.querySelectorAll('.music-card').length >= 10,
    null,
    { timeout: 15000 },
  );
  const importTotal = await page.evaluate(() => window.__nebula.total);
  const mountedAfterImport = await page.evaluate(() => document.querySelectorAll('.music-card').length);
  log('导入后曲库数(应为16)', importTotal);
  log('导入后挂载卡片数', mountedAfterImport);

  // 10a+. 侧面板点开后常驻（样张 F）：鼠标移开不收起；Esc 关闭后小球列按延迟收回
  await page.mouse.move(800, 450);
  await page.waitForTimeout(800);
  const panelStays = await page.evaluate(() => !!document.querySelector('.sd-panel.sd-left.is-open'));
  log('左侧面板移开后保持打开', panelStays);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
  const edgeHideOk = await page.evaluate(
    () => !document.querySelector('.sd-panel.sd-left.is-open') && !document.querySelector('.sd-rail.sd-left.is-shown'),
  );
  log('Esc 关闭后左侧收回', edgeHideOk);

  // 10a++. 播放模式：顺序 → 单曲循环 → 随机（Fisher-Yates 全歌单洗牌）
  const modeCycle = await page.evaluate(() => {
    const p = window.__nebula.player;
    const all = window.__nebula.songsData();
    p.playSong(all[0], all);
    const seen = [];
    for (let i = 0; i < 3; i++) {
      p.cycleMode();
      seen.push(p.getState().mode);
    }
    return seen;
  });
  await page.evaluate(() => window.__nebula.player.setMode('random'));
  const shuffle = await page.evaluate(() => {
    const p = window.__nebula.player;
    const ids = new Set();
    for (let i = 0; i < 12; i++) {
      p.next();
      ids.add(p.getState().song?.id);
    }
    return { mode: p.getState().mode, unique: ids.size };
  });
  await page.evaluate(() => window.__nebula.player.setMode('sequential'));
  const modeOk = JSON.stringify(modeCycle) === JSON.stringify(['random', 'repeat-one', 'sequential']);
  log('播放模式循环', modeCycle.join(' -> '));
  log('随机模式 12 次切歌不重复', `${shuffle.unique}/12`);
  const shuffleOk = modeOk && shuffle.mode === 'random' && shuffle.unique === 12;

  // 10a++++. 「下一首播放」插队位置（随机 / 顺序两种模式；被插歌曲在当前曲之前；对当前曲自己插队）
  const insertNext = await page.evaluate(() => {
    const p = window.__nebula.player;
    const all = window.__nebula.songsData();
    const up = () => p.getQueueSnapshot();
    const out = {};
    p.setMode('random');
    p.playSong(all[0], all);
    p.next(); p.next(); p.next();
    // 挑两首不是当前曲的歌（随机模式下当前曲可能正好是任何一首；对当前曲插队按设计会被忽略）
    const cur = p.getState().song?.id;
    const [a, b] = all.filter((t) => t.id !== cur);
    p.insertNext(a);
    p.insertNext(b);
    out.randomFifo = up().upcoming[0]?.id === a.id && up().upcoming[1]?.id === b.id;
    p.setMode('sequential');
    p.playSong(all[5], all);
    p.insertNext(all[2]);
    out.beforeCurrent = up().current?.id === all[5].id && up().upcoming[0]?.id === all[2].id;
    p.insertNext(all[5]);
    out.selfNoop = up().current?.id === all[5].id && up().upcoming[0]?.id === all[2].id;
    p.next();
    out.playsInserted = p.getState().song?.id === all[2].id;
    return out;
  });
  const insertOk = Object.values(insertNext).every(Boolean);
  log('下一首播放插队', JSON.stringify(insertNext));

  // 10a+++++. 会话恢复后第一次点播放：要真的开始播放（以前卡在「播放中 + 加载中」）
  await page.evaluate(() => {
    const p = window.__nebula.player;
    const all = window.__nebula.songsData();
    p.stop();
    p.restore(all[3], all);
    p.toggle();
  });
  const restorePlay = await page
    .waitForFunction(
      () => {
        const s = window.__nebula.player.getState();
        return s.playing && !s.loading && s.currentTime > 0.05;
      },
      null,
      { timeout: 12000 },
    )
    .then(() => true)
    .catch(() => false);
  log('恢复后首次播放', restorePlay);

  // 10a+++. 音量面板悬停向上展开
  await page.locator('.bp-tools .vol-ctl').hover();
  await page.waitForSelector('.vol-pop .vol-slider', { state: 'visible', timeout: 4000 });
  const volAfter = await page.locator('.vol-pop .vol-slider').count();
  log('音量面板展开', `0 -> ${volAfter}`);
  const volOk = volAfter > 0;

  // 10a++++. 自绘细滑杆（2026-11-16）：拖到 25% 时音量、读数、图标声波档位跟着变；胶囊高度不超过 34px
  const vol0 = await page.evaluate(() => window.__nebula.player.getState().volume);
  const vBox = await page.locator('.vol-pop .vol-slider').boundingBox();
  await page.mouse.move(vBox.x + vBox.width * 0.4, vBox.y + vBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(vBox.x + vBox.width * 0.25, vBox.y + vBox.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const volUi = await page.evaluate(() => {
    const sl = document.querySelector('.vol-pop .vol-slider');
    const pop = document.querySelector('.vol-pop');
    return {
      now: Number(sl?.getAttribute('aria-valuenow')),
      vol: +window.__nebula.player.getState().volume.toFixed(2),
      num: document.querySelector('.vol-pop .vol-num')?.textContent,
      lv: document.querySelector('.bp-vol .vol-ico')?.getAttribute('data-lv'),
      h: pop ? Math.round(pop.getBoundingClientRect().height) : 0,
      native: !!document.querySelector('.vol-pop input[type=range]'),
    };
  });
  await page.evaluate((v) => window.__nebula.player.setVolume(v), vol0);
  const volUiOk =
    Math.abs(volUi.now - 25) <= 3 &&
    Math.abs(volUi.vol - 0.25) <= 0.03 &&
    volUi.num === String(volUi.now) &&
    volUi.lv === '1' &&
    volUi.h > 0 &&
    volUi.h <= 34 &&
    !volUi.native;
  log('音量细滑杆', JSON.stringify(volUi));

  // 10a++++++. 状态提示不改变播放条高度（以前「正在解析音源」插成一行，把整条播放条顶高）；
  // 嵌在播放条里的弹层不能继承播放条的折射贴图（以前队列顶部被套出一块「独立的胶囊」）
  const barLayout = await page.evaluate(async () => {
    const bar = document.querySelector('.player-surface');
    const h0 = bar.getBoundingClientRect().height;
    window.__nebula.player.setError('正在获取音源…');
    await new Promise((r) => setTimeout(r, 120));
    const h1 = bar.getBoundingClientRect().height;
    const inMeta = !!document.querySelector('.bp-meta .bp-status');
    window.__nebula.player.setError(null);
    const pop = document.querySelector('.vol-pop');
    const popFilter = pop ? getComputedStyle(pop).backdropFilter : '';
    return { h0: Math.round(h0), h1: Math.round(h1), inMeta, popFilter };
  });
  const barLayoutOk =
    barLayout.h0 === 72 && barLayout.h0 === barLayout.h1 && barLayout.inMeta && !/url\(/.test(barLayout.popFilter);
  log('状态提示与弹层材质', JSON.stringify(barLayout));

  // 10a+++++++. 播放条新规格（NEBULA_UI_SYSTEM §9.1）：几何、回到中心的位置、平时不显示时间、
  // 悬停播放条出时间、悬停细线出时间点气泡、封面带 data-np-cover、播放条上不再有来源平台文字
  await page.mouse.move(700, 250);
  await page.waitForTimeout(500);
  const barGeo = await page.evaluate(() => {
    const bar = document.querySelector('.player-surface');
    const btn = document.querySelector('.center-btn');
    const b = bar.getBoundingClientRect();
    const c = btn.getBoundingClientRect();
    const cover = document.querySelector('.bp-cover[data-np-cover]');
    const cr = cover ? cover.getBoundingClientRect() : null;
    return {
      w: Math.round(b.width),
      expectW: Math.round(Math.min(920, Math.max(560, innerWidth * 0.56))),
      bottom: Math.round(innerHeight - b.bottom),
      gap: Math.round(c.left - b.right),
      dy: Math.round(c.top + c.height / 2 - (b.top + b.height / 2)),
      cover: cr ? Math.round(cr.width) : 0,
      noSrc: !document.querySelector('.bp-artist-src'),
      timeIdle: Number(getComputedStyle(document.querySelector('.bp-time')).opacity),
      trackH: document.querySelector('.bp-progress-track').getBoundingClientRect().height,
      leftTimeIdle: Number(getComputedStyle(document.querySelector('.bp-left-time')).opacity),
    };
  });
  const barBox = await page.locator('.player-surface').boundingBox();
  await page.mouse.move(barBox.x + barBox.width * 0.45, barBox.y + barBox.height * 0.55);
  await page.waitForTimeout(500);
  const barHover = await page.evaluate(() => ({
    time: Number(getComputedStyle(document.querySelector('.bp-time')).opacity),
    trackH: document.querySelector('.bp-progress-track').getBoundingClientRect().height,
    text: document.querySelector('.bp-time').textContent,
  }));
  const hasDur = await page.evaluate(() => window.__nebula.player.getState().duration > 0);
  const trackBox = await page.locator('.player-surface .bp-progress-track').boundingBox();
  await page.mouse.move(trackBox.x + trackBox.width * 0.3, trackBox.y + trackBox.height / 2);
  await page.waitForTimeout(250);
  const bubbleText = await page.evaluate(() => document.querySelector('.bp-seek-bubble')?.textContent ?? null);
  await page.mouse.move(700, 250);
  await page.waitForTimeout(300);
  const bubbleGone = await page.evaluate(() => !document.querySelector('.bp-seek-bubble'));
  const barNewOk =
    Math.abs(barGeo.w - barGeo.expectW) <= 1 &&
    barGeo.bottom === 20 &&
    barGeo.gap === 14 &&
    Math.abs(barGeo.dy) <= 1 &&
    barGeo.cover === 48 &&
    barGeo.noSrc &&
    barGeo.timeIdle === 0 &&
    barGeo.leftTimeIdle === 0 &&
    barGeo.trackH === 2 &&
    barHover.time > 0.95 &&
    barHover.trackH === 3 &&
    /^\d+:\d\d \/ \d+:\d\d$/.test(barHover.text) &&
    (!hasDur || /^\d+:\d\d$/.test(bubbleText ?? '')) &&
    bubbleGone;
  log('播放条新规格', JSON.stringify({ barGeo, barHover, bubbleText, bubbleGone }));

  // 10a++++++++. 听音空间（NEBULA_UI_SYSTEM §9.9）：点播放条封面进入（.app[data-ls]、听音空间显示、播放条缩成胶囊、
  // 播放条封面让位）；大封面落在位置槽上；Esc 收起后大封面卸下、播放条封面复原（同帧交接，不能留在隐藏状态）
  const lsOpen = await page.evaluate(async () => {
    const cover = document.querySelector('.bp-cover[data-np-cover]');
    if (!cover) return { ok: false };
    cover.click();
    await new Promise((r) => setTimeout(r, 1000));
    const hero = document.querySelector('.ls-hero');
    const slot = document.querySelector('.ls-slot');
    const hr = hero ? hero.getBoundingClientRect() : null;
    const sr = slot ? slot.getBoundingClientRect() : null;
    return {
      ok: true,
      dataLs: document.querySelector('.app').hasAttribute('data-ls'),
      shown: !!document.querySelector('.ls-root.is-shown'),
      heroOnSlot: !!hr && !!sr && Math.abs(hr.left - sr.left) < 1.5 && Math.abs(hr.top - sr.top) < 1.5 && Math.abs(hr.width - sr.width) < 1.5,
      barW: Math.round(document.querySelector('.player-surface').getBoundingClientRect().width),
      coverHidden: getComputedStyle(cover).visibility === 'hidden',
    };
  });
  // 水平布局（#129）：中等窗口位置和原来一样（封面左边距 ≈ 10.6vw）；2K 下整组居中，右边留白和左边相当
  const lsGeo = () =>
    page.evaluate(() => {
      const sr = document.querySelector('.ls-slot')?.getBoundingClientRect();
      const col = document.querySelector('.ls-col')?.getBoundingClientRect();
      if (!sr || !col) return null;
      // 歌词栏宽 = 一行最宽 + 40k（QA 的歌可能没有歌词，按栏右边量，右边留白会比按最长一行量少约 45px）
      return { W: innerWidth, left: Math.round(sr.left), top: Math.round(sr.top), cv: Math.round(sr.width), gap: Math.round(col.left - sr.right), right: Math.round(innerWidth - col.right), colW: Math.round(col.width) };
    });
  const lsMid = await lsGeo();
  await page.setViewportSize({ width: 2544, height: 1375 });
  await page.waitForTimeout(500);
  const lsWide = await lsGeo();
  // 窄窗口（#131）：封面和歌词之间至少 0.24 × 封面；竖长窗口里封面中心落在 37.7% 高处
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.waitForTimeout(500);
  const lsNarrow = await lsGeo();
  await page.setViewportSize({ width: 1280, height: 1380 });
  await page.waitForTimeout(500);
  const lsTall = await lsGeo();
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(500);
  const lsLayoutOk =
    !!lsMid && !!lsWide &&
    Math.abs(lsMid.left - 1600 * 0.106) <= 4 &&
    lsWide.right / lsWide.left > 0.65 && lsWide.right / lsWide.left < 1 &&
    lsWide.colW < 2544 * 0.4 &&
    !!lsNarrow && lsNarrow.gap >= lsNarrow.cv * 0.24 - 2 &&
    !!lsTall && lsTall.gap >= lsTall.cv * 0.24 - 2 && Math.abs(lsTall.top + lsTall.cv / 2 - 1380 * 0.377) <= 3;
  log('听音空间整组居中', JSON.stringify({ lsMid, lsWide, lsNarrow, lsTall }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1000);
  const lsClosed = await page.evaluate(() => ({
    dataLs: document.querySelector('.app').hasAttribute('data-ls'),
    root: !!document.querySelector('.ls-root'),
    hero: !!document.querySelector('.ls-hero'),
    coverVisible: getComputedStyle(document.querySelector('.bp-cover[data-np-cover]')).visibility !== 'hidden',
  }));
  const listenOk =
    lsOpen.ok && lsOpen.dataLs && lsOpen.shown && lsOpen.heroOnSlot && lsOpen.barW <= 641 && lsOpen.coverHidden &&
    !lsClosed.dataLs && !lsClosed.root && !lsClosed.hero && lsClosed.coverVisible;
  log('听音空间进出', JSON.stringify({ lsOpen, lsClosed }));

  // 主舞台星云（#133 / #134 / #135 / #136 / #137）：三种排法都能排布（位置都是有限数）、有封面层画布；
  // 画布首尾相接、没有边界；滚轮一直往外缩会停在下限（最远约 0.28 倍，封面还认得出；小歌单下限更高）；
  // 拖动不闪烁（#137 回归）：换排法等够久之后，拖动期间没有卡片重放进场动画、DOM 里没有卡片被挪动，也没有同一首歌挂了两张。
  // 顺序最后落在默认排法（按颜色），后面的用例都跑在默认体验上。
  const spaceLab = { ok: true };
  if (!(await page.evaluate(() => !!(window.__nebula && window.__nebula.stageMode)))) spaceLab.ok = false;
  const probeStage = () =>
    page.evaluate(() => {
      const n = window.__nebula;
      const st = document.querySelector('.stage-3d');
      const cards = [...document.querySelectorAll('.stage-3d .music-card')];
      const bad = cards.filter((c) => !Number.isFinite(parseFloat(c.style.getPropertyValue('--card-x')))).length;
      const sp = n.space();
      const ids = cards.map((c) => c.getAttribute('data-song-id'));
      return {
        bounded: !!(st && st.classList.contains('is-bounded')),
        canvas: !!document.querySelector('.space-stars'),
        cards: cards.length,
        bad,
        dups: ids.length - new Set(ids).size,
        zoom: +sp.zoom.toFixed(3),
        period: Math.round(sp.period),
        clusters: sp.clusters,
        labelsIsArray: Array.isArray(sp.labels),
      };
    });
  for (const m of spaceLab.ok ? ['cluster', 'random', 'chroma'] : []) {
    // 每次换排法舞台都会重建 __nebula，所以每次都取最新的；等够久（> 1s），让进场淡入（data-arriving 约 0.9s）过去
    await page.evaluate((mode) => window.__nebula.stageMode(mode), m);
    await page.waitForTimeout(1400);
    const a = await probeStage();
    // 拖动不闪烁：监听进场动画重放 + 卡片 DOM 节点被挪动（同一次回调里既被移除又被加入）
    await page.evaluate(() => {
      const st = document.querySelector('.stage-3d');
      const plane = document.querySelector('.space-plane');
      const w = (window.__qaFlicker = { anim: 0, moved: 0, arriving: st.hasAttribute('data-arriving') });
      st.addEventListener(
        'animationstart',
        (e) => {
          if (e.animationName === 'space-card-in') w.anim++;
        },
        true,
      );
      new MutationObserver((recs) => {
        const removed = new Set();
        const added = new Set();
        for (const r of recs) {
          r.removedNodes.forEach((x) => x.classList && x.classList.contains('music-card') && removed.add(x));
          r.addedNodes.forEach((x) => x.classList && x.classList.contains('music-card') && added.add(x));
        }
        for (const x of added) if (removed.has(x)) w.moved++;
      }).observe(plane, { childList: true });
    });
    await page.evaluate(() => {
      const c = window.__nebula.space().center;
      window.__nebula.lookAt(c.x, c.y, 1);
    });
    await page.waitForTimeout(1200);
    for (const [x0, y0, x1, y1] of [[400, 450, 1100, 450], [1100, 450, 400, 520], [800, 200, 800, 700], [800, 700, 820, 150]]) {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.mouse.move(x1, y1, { steps: 14 });
      await page.mouse.up();
      await page.waitForTimeout(350);
    }
    await page.waitForTimeout(800);
    const flicker = await page.evaluate(() => ({ ...window.__qaFlicker, dragMounted: document.querySelectorAll('.stage-3d .music-card').length }));
    const dragDups = (await probeStage()).dups;
    await page.mouse.move(20, 20);
    // 滚轮一直往外缩，看停在不在下限
    await page.evaluate(async () => {
      const st = document.querySelector('.stage-3d');
      const r = st.getBoundingClientRect();
      for (let i = 0; i < 20; i++) st.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, clientX: r.width / 2, clientY: r.height / 2, bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(1000);
    spaceLab[m] = { a, b: await probeStage(), flicker: { ...flicker, dragDups } };
  }
  const spaceOk =
    spaceLab.ok &&
    ['cluster', 'chroma', 'random'].every((m) => {
      const v = spaceLab[m];
      return (
        v.a.bounded && v.a.canvas && v.a.cards >= 8 && v.a.bad === 0 && v.a.dups === 0 && v.a.period > 0 && v.b.zoom >= 0.279 && v.b.bad === 0 &&
        // #137 回归：拖动期间没有进场动画重放、没有卡片 DOM 被挪动、没有重复的歌
        !v.flicker.arriving && v.flicker.anim === 0 && v.flicker.moved === 0 && v.flicker.dragDups === 0 && v.flicker.dragMounted > 0
      );
    }) &&
    spaceLab.cluster.a.clusters > 1 &&
    spaceLab.cluster.a.labelsIsArray;
  log('主舞台星云', JSON.stringify(spaceLab));


  // 10b. 点击卡片播放
  const cardCenter = await page.evaluate(() => {
    const vw = innerWidth;
    const vh = innerHeight;
    let best = null;
    let bestD = Infinity;
    for (const el of document.querySelectorAll('.music-card')) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cx < 20 || cx > vw - 20 || cy < 20 || cy > vh - 20) continue;
      const d = Math.hypot(cx - vw / 2, cy - vh / 2);
      if (d < bestD) {
        bestD = d;
        best = { x: cx, y: cy };
      }
    }
    return best;
  });
  if (!cardCenter) {
    console.error('[QA] 导入后未找到可播放卡片');
    process.exit(1);
  }
  await page.mouse.click(cardCenter.x, cardCenter.y);
  await page.waitForFunction(() => window.__nebula.player.getState().song !== null, null, {
    timeout: 8000,
  });
  // playing 事件才表示实际出流；不能在点击后的同一帧把 play 请求当作已播放。
  await page.waitForFunction(() => {
    const s = window.__nebula.player.getState();
    return s.playing && !s.loading;
  }, null, { timeout: 10000 });
  const playState1 = await page.evaluate(() => {
    const s = window.__nebula.player.getState();
    return { title: s.song?.title, playing: s.playing };
  });
  log('点击卡片后播放状态', JSON.stringify(playState1));
  let duration = 0;
  try {
    await page.waitForFunction(() => window.__nebula.player.getState().duration > 0, null, {
      timeout: 8000,
    });
    duration = await page.evaluate(() => window.__nebula.player.getState().duration);
  } catch {
    log('音频元数据加载超时（网络受限，跳过时长断言）', 'n/a');
  }
  log('音频时长(秒)', duration.toFixed(1));

  // 10b+. 点击卡片会打开二级播放窗口：先 Esc 关闭，回到主界面操作底部条
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);

  // 10c. 播放 / 暂停
  await page.locator('.player-surface .bp-play').click();
  await page.waitForFunction(() => !window.__nebula.player.getState().playing);
  log('暂停后 playing=false', await page.evaluate(() => window.__nebula.player.getState().playing === false));
  await page.locator('.player-surface .bp-play').click();
  await page.waitForFunction(() => window.__nebula.player.getState().playing);
  log('恢复播放 playing=true', 'ok');

  // 10c'. 空格键（#377）：焦点停在播放键上按空格只切一次（不和按钮自己的空格激活叠加）；在输入框里打空格不切
  const playingNow = () => page.evaluate(() => window.__nebula.player.getState().playing);
  const sp0 = await playingNow();
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  const sp1 = await playingNow();
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  const sp2 = await playingNow();
  await page.evaluate(() => {
    const i = document.createElement('input');
    i.id = 'qa-space-input';
    document.body.appendChild(i);
    i.focus();
  });
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const sp3 = await playingNow();
  const typed = await page.evaluate(() => {
    const i = document.getElementById('qa-space-input');
    const v = i?.value;
    i?.remove();
    return v;
  });
  const spaceKeyOk = sp0 === true && sp1 === false && sp2 === true && sp3 === true && typed === ' ';
  log('空格键播放 / 暂停（输入框里不切）', JSON.stringify({ sp0, sp1, sp2, sp3, typed }));
  if (!sp3) {
    await page.locator('.player-surface .bp-play').click();
    await page.waitForFunction(() => window.__nebula.player.getState().playing);
  }


  // 10c+. 进度填充逐帧亚像素推进（2026-11-16）：连续 40 帧采样填充右缘，应基本每帧都在动、出现小数像素、整体单调
  await page.waitForTimeout(600);
  const progSmooth = await page.evaluate(
    () =>
      new Promise((res) => {
        const fill = document.querySelector('.bp-progress-fill');
        const xs = [];
        const step = () => {
          xs.push(fill.getBoundingClientRect().right);
          if (xs.length < 40) requestAnimationFrame(step);
          else {
            let moved = 0;
            let back = 0;
            let frac = 0;
            for (let i = 1; i < xs.length; i++) {
              if (xs[i] > xs[i - 1] + 1e-4) moved++;
              if (xs[i] < xs[i - 1] - 0.5) back++;
              if (Math.abs(xs[i] - Math.round(xs[i])) > 0.01) frac++;
            }
            res({ frames: xs.length - 1, moved, back, frac, tf: fill.style.transform.slice(0, 40) });
          }
        };
        requestAnimationFrame(step);
      }),
  );
  const progSmoothOk = progSmooth.moved >= progSmooth.frames * 0.6 && progSmooth.back === 0 && progSmooth.frac > 0;
  log('进度填充逐帧推进', JSON.stringify(progSmooth));

  // 10d. 下一首 / 上一首
  const idBefore = await page.evaluate(() => window.__nebula.player.getState().song.id);
  await page.locator('.player-surface .bp-ctrl[aria-label="下一首"]').click();
  await page.waitForFunction(
    (prev) => {
      const s = window.__nebula.player.getState();
      return s.song && s.song.id !== prev;
    },
    idBefore,
    { timeout: 8000 },
  );
  const idAfterNext = await page.evaluate(() => window.__nebula.player.getState().song.id);
  log('下一首切换', `${idBefore} -> ${idAfterNext}`);
  await page.locator('.player-surface .bp-ctrl[aria-label="上一首"]').click();
  await page.waitForFunction(
    (prev) => {
      const s = window.__nebula.player.getState();
      return s.song && s.song.id === prev;
    },
    idBefore,
    { timeout: 8000 },
  );
  log('上一首返回', 'ok');

  // 10e. 进度条 seek：断言「点进度条 60% 处 → 发出跳到 60% 的请求」。
  // 不看 currentTime：QA 用的是网络 MP3，刚缓冲时浏览器不允许跳到很远的位置，会复位到 0，和界面接线无关。
  // （以前 ProgressLine 没挂 ref，点了根本不会发请求，这里又只打印不断言，所以一直没发现。）
  let seekOk = true;
  const curDuration = await page
    .waitForFunction(() => window.__nebula.player.getState().duration > 0, null, { timeout: 15000 })
    .then(() => page.evaluate(() => window.__nebula.player.getState().duration))
    .catch(() => 0);
  if (curDuration > 0) {
    await page.evaluate(() => {
      const p = window.__nebula.player;
      window.__seekCalls = [];
      const orig = Object.getPrototypeOf(p).seek;
      p.seek = function (t) {
        window.__seekCalls.push(t);
        return orig.call(this, t);
      };
    });
    const box = await page.locator('.player-surface .bp-progress-track').boundingBox();
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
    await page.waitForTimeout(300);
    const calls = await page.evaluate(() => {
      delete window.__nebula.player.seek;
      return window.__seekCalls;
    });
    const last = calls[calls.length - 1];
    log('进度条点 60% 发出的跳转', calls.length ? `${last.toFixed(1)}s / ${curDuration.toFixed(1)}s` : '没有调用 seek');
    seekOk = typeof last === 'number' && last >= curDuration * 0.55 && last <= curDuration * 0.65;
  } else {
    log('seek 测试', '跳过（当前歌曲没有时长）');
  }

  // 10f. 坏链接自动跳歌 + 卡片置灰
  const goodAudio0 = await page.evaluate(() => window.__nebula.songsData()[0].audio);
  await page.evaluate(() => {
    window.__nebula.setSongAudio(0, 'https://127.0.0.1:1/broken.mp3');
  });
  await page.waitForTimeout(500);
  const brokenCard = await page.evaluate(() => {
    const el = document.querySelector('.music-card[data-song-id="0"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < 20 || cx > innerWidth - 20 || cy < 20 || cy > innerHeight - 20) return null;
    return { x: cx, y: cy };
  });
  if (brokenCard) {
    await page.mouse.click(brokenCard.x, brokenCard.y);
  } else {
    await page.evaluate(() => {
      const n = window.__nebula;
      const bad = { ...n.songsData()[0], audio: 'https://127.0.0.1:1/broken.mp3' };
      n.player.playSong(bad, [bad, n.songsData()[1]]);
    });
  }
  await page.waitForFunction(() => {
    const s = window.__nebula.player.getState();
    return s.song && s.song.id !== 0;
  }, null, { timeout: 10000 });
  const skippedTo = await page.evaluate(() => window.__nebula.player.getState().song.id);
  await page.waitForFunction(() => document.querySelectorAll('.music-card.is-failed').length > 0, null, {
    timeout: 5000,
  });
  const failedCount = await page.evaluate(() => document.querySelectorAll('.music-card.is-failed').length);
  log('坏链接自动跳到下一首(期望1)', skippedTo);
  log('置灰卡片数(应≥1)', failedCount);

  // 10f+. 同一首之后真正播起来（如重新登录后再点）→ 置灰恢复
  await page.evaluate((url) => {
    const n = window.__nebula;
    n.setSongAudio(0, url);
  }, goodAudio0);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const n = window.__nebula;
    n.player.playSong(n.songsData()[0], n.songsData());
  });
  const failedRecovered = await page
    .waitForFunction(
      () => {
        const s = window.__nebula.player.getState();
        return s.song?.id === 0 && s.playing && !document.querySelector('.music-card.is-failed[data-song-id="0"]');
      },
      null,
      { timeout: 15000 },
    )
    .then(() => true)
    .catch(() => false);
  log('重新播放成功后置灰恢复', failedRecovered);
  if (!failedRecovered) {
    log('置灰恢复诊断', JSON.stringify(await page.evaluate(() => {
      const s = window.__nebula.player.getState();
      const el = document.querySelector('.music-card[data-song-id="0"]');
      return { id: s.song?.id, playing: s.playing, loading: s.loading, failed: s.failed, error: s.error, t: s.currentTime,
        audio0: String(window.__nebula.songsData()[0].audio).slice(0, 60), card: el ? el.className : null,
        failedCards: [...document.querySelectorAll('.music-card.is-failed')].map((e) => e.getAttribute('data-song-id')) };
    })));
  }

  // 10g. 音质选择（注入桌面 API stub，验证列表拉取 + 菜单交互 + 切源）
  await page.evaluate(() => {
    window.nebulaAPI = {
      importPlaylist: async () => ({ ok: true, data: null }),
      importPlaylistId: async () => ({ ok: true, data: null }),
      resolveSong: async (track, quality) => ({
        ok: true,
        data: {
          url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
          quality,
          playable: true,
          fallback: false,
          platform: 'netease',
          sourceId: track.sourceId,
        },
      }),
      songQualities: async () => ({
        ok: true,
        data: [
          { level: 'lossless', label: '无损' },
          { level: 'exhigh', label: '极高' },
          { level: 'standard', label: '标准' },
        ],
      }),
      fallbackSong: async () => ({ ok: false, error: 'no' }),
      // 逐字歌词（YRC 格式）：每 3.5 秒一句、每字 300ms，用来验证空域歌词的逐字层（#124）
      fetchLyric: async () => {
        const text = '星光落在远方的海面';
        const lines = [];
        let yrc = '';
        for (let i = 0; i < 120; i++) {
          const t = 500 + i * 3500;
          lines.push({ timeMs: t, text });
          yrc += `[${t},${text.length * 300}]` + [...text].map((c, j) => `(${t + j * 300},300,0)${c}`).join('') + '\n';
        }
        return { ok: true, data: { source: 'netease', lines, yrc } };
      },
      fetchComments: async () => ({ ok: false, error: 'no' }),
      loginAccount: async () => ({ ok: true, data: { loggedIn: false } }),
      loginPlaylists: async () => ({ ok: true, data: [] }),
      openLocalDirectory: async () => ({
        ok: true,
        data: {
          tracks: [
            {
              id: 'local:C:/Music/Test Song.mp3',
              title: 'Local Test',
              artist: 'Local Artist',
              album: 'Local Album',
              cover: '',
              duration: 180,
              platform: 'local',
              sourceId: 'C:/Music/Test Song.mp3',
              originalUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
              fallbackUrl: '',
            },
          ],
        },
      }),
    };
    const demo = window.__nebula.songsData()[0];
    const track = {
      ...demo,
      source: 'netease',
      sourceId: '123456',
      audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
    };
    window.__nebula.player.playSong(track, [track]);
  });
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('.bp-tools .bp-quality');
      return !!btn && !btn.disabled;
    },
    null,
    { timeout: 8000 },
  );
  await page.locator('.bp-tools .bp-quality').click();
  await page.waitForSelector('.quality-pop .quality-item', { state: 'visible', timeout: 4000 });
  const qualityItems = await page.locator('.quality-pop .quality-item').count();
  await page.locator('.quality-pop .quality-item', { hasText: '无损' }).click();
  await page.waitForTimeout(300);
  const qualityState = await page.evaluate(() => {
    const s = window.__nebula.player.getState();
    return {
      quality: s.quality,
      switched: (s.song?.audio || '').includes('SoundHelix-Song-2'),
    };
  });
  log('音质菜单项数', qualityItems);
  log('音质切换后 quality/switched', JSON.stringify(qualityState));

  // 10g+. QQ 登录过期（#157）：播放条那句提示本身是按钮 → 打开 QQ 详情并说明过期；
  // 同时重查 QQ 账号，账号列表那一行变成警告色的点 +「登录已过期」
  await page.evaluate(() => {
    window.nebulaAPI.loginAccount = async (p) =>
      p === 'qq'
        ? { ok: true, data: { loggedIn: false, authStatus: 'expired', error: 'QQ 登录已过期，请重新登录' } }
        : { ok: true, data: { loggedIn: false } };
    window.__nebula.player.setError('QQ 登录已过期，请重新登录');
  });
  const lapseBtn = await page
    .waitForSelector('.bp-status.is-warn.is-action', { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  if (lapseBtn) await page.locator('.bp-status.is-warn.is-action').click();
  await page.waitForTimeout(1000);
  const lapse = await page.evaluate(() => {
    const d = document.querySelector('.sd-panel.sd-right .rp-detail');
    const row = [...document.querySelectorAll('.sd-panel.sd-right .rp-status')].find((s) => /登录已过期/.test(s.textContent || ''));
    return {
      title: d?.querySelector('h3')?.textContent || '',
      note: d?.querySelector('.rp-lapsed')?.textContent || '',
      row: !!row && !!row.querySelector('.rp-dot.is-warn'),
    };
  });
  const lapseOk = lapseBtn && /QQ/.test(lapse.title) && /登录已过期/.test(lapse.note) && lapse.row;
  log('QQ 登录过期提示', JSON.stringify({ btn: lapseBtn, ...lapse }));
  await page.evaluate(() => window.__nebula.player.setError(null));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);

  // 10g++. 听音空间大封面清晰度（#158）：后端实测原图更大 → 解码好后换上原图；
  // 听音空间开着时换到一首读不出原图尺寸的歌 → 不连换两次，直接落在它自己的小图上
  const bigCover = await page.evaluate(async (audio) => {
    const mk = (px, color) => {
      const c = document.createElement('canvas');
      c.width = c.height = px;
      const g = c.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, px, px);
      return c.toDataURL('image/png');
    };
    const small = mk(64, '#c04080');
    const big = mk(900, '#40c080');
    const small2 = mk(64, '#8040c0');
    window.nebulaAPI.coverInfo = async (t) =>
      t.sourceId === 'qa-cover-big'
        ? { ok: true, data: { url: big, width: 900, height: 900, verified: true } }
        : { ok: true, data: { url: t.cover, verified: false } };
    const n = window.__nebula;
    const base = n.songsData()[0];
    const heroHas = (u) => (document.querySelector('.ls-hero')?.getAttribute('style') || '').includes(u);
    const until = async (f, ms) => {
      const t0 = performance.now();
      while (!f() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 80));
      return f();
    };
    const s1 = { ...base, source: 'qq', sourceId: 'qa-cover-big', cover: small, audio };
    n.player.playSong(s1, [s1]);
    await new Promise((r) => setTimeout(r, 300));
    document.querySelector('.bp-cover[data-np-cover]').click();
    const upgraded = await until(() => heroHas(big), 4000);
    const s2 = { ...base, source: 'qq', sourceId: 'qa-cover-small', cover: small2, audio };
    n.player.playSong(s2, [s2]);
    const second = await until(() => heroHas(small2), 3000);
    await new Promise((r) => setTimeout(r, 1000));
    return { upgraded, second, settled: heroHas(small2) && !heroHas(big) };
  }, lyricAudio);
  const bigCoverOk = bigCover.upgraded && bigCover.second && bigCover.settled;
  log('听音空间大封面换原图', JSON.stringify(bigCover));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1000);

  // 10g+++. 读音（#161 罗马音，#172 假名注音）：有读音的歌，听音空间默认不显示、翻译按钮左边多一个读音按钮；
  // 打开后日语句默认同时显示汉字注音和罗马音（#173 可在面板里分别开关），韩语句显示罗马音；
  // 点开后罗马音在原文正下方、翻译之前；和原文一样的（英文行）不挂
  const roman = await page.evaluate(async (audio) => {
    const api = window.nebulaAPI;
    const keep = api.fetchLyric;
    // 第 4 句是韩语（#166）：QQ 写法一个音节一段、这一句没有双空格，要按原文的词拼回
    // 第 5、6 句（#169）：QQ 日语罗马音在英文词前后空两格，这种行占到三成以上时日语音节也不能被拼成一串
    const jp = ['君の名前を呼んでいる', '星の海を渡って', 'Hello world', '그때 꿈만 같았던', 'Baby 私ちょっと', 'Baby you you yeah'];
    const ro = ['kimi no namae wo yonde iru', 'hoshi no umi wo watatte', 'Hello world', 'geu ddae ggum man ga tat deon', "Baby  wa ta shi cho 't to", 'Baby  you  you  yeah'];
    const fmt = (t) => `[${String(Math.floor(t / 60000)).padStart(2, '0')}:${String(Math.floor((t % 60000) / 1000)).padStart(2, '0')}.${String(Math.floor((t % 1000) / 10)).padStart(2, '0')}]`;
    api.fetchLyric = async () => {
      const lines = [];
      let romalrc = '';
      for (let i = 0; i < 40; i++) {
        const t = 500 + i * 3000;
        lines.push({ timeMs: t, text: jp[i % 6], translation: i % 6 === 2 || i % 6 === 5 ? undefined : '叫着你的名字' });
        romalrc += `${fmt(t)}${ro[i % 6]}\n`;
      }
      return { ok: true, data: { source: 'netease', lines, romalrc } };
    };
    const n = window.__nebula;
    const s = { ...n.songsData()[0], source: 'netease', sourceId: 'qa-roman', cover: '', audio };
    n.player.playSong(s, [s]);
    await new Promise((r) => setTimeout(r, 600));
    document.querySelector('.bp-cover[data-np-cover]').click();
    const until = async (f, ms) => {
      const t0 = performance.now();
      while (!f() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 80));
      return f();
    };
    await until(() => !!document.querySelector('.ls-lyrics .ly-ro'), 5000);
    const root = document.querySelector('.ls-lyrics');
    const btn = document.querySelector('.ls-rob');
    const roEl = root?.querySelector('.ly-ro');
    const before = {
      btn: !!btn,
      pressed: btn?.getAttribute('aria-pressed'),
      hidden: !!roEl && getComputedStyle(roEl).display === 'none',
    };
    const rbBefore = root?.querySelector('.ly-rb');
    before.rubyHidden = !!rbBefore && getComputedStyle(rbBefore).display === 'none';
    btn?.click();
    await new Promise((r) => setTimeout(r, 400));
    // 韩语句：罗马音照常在原文下面、翻译之前
    const koEl = [...(root?.querySelectorAll('.ly-ro') || [])].find((e) => e.textContent === 'geuddae ggumman gatatdeon');
    const line = koEl?.closest('.ly-line');
    const kids = line ? [...line.children].map((c) => c.className.split(' ')[0]) : [];
    // 日语句（#172）：默认「假名注音」——汉字上方标平假名，罗马音行不显示；注音落在对应汉字的正上方
    const jaLine = roEl?.closest('.ly-line');
    const rbs = jaLine ? [...jaLine.querySelectorAll('.ly-rb')] : [];
    let rubyCentered = false;
    if (rbs[0] && jaLine) {
      const main = jaLine.querySelector('.ly-main');
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const at = n.data.indexOf('君');
        if (at >= 0 && !n.parentElement.closest('.ly-rb')) {
          const rg = document.createRange();
          rg.setStart(n, at);
          rg.setEnd(n, at + 1);
          const kr = rg.getBoundingClientRect();
          const rr = rbs[0].getBoundingClientRect();
          rubyCentered = Math.abs(kr.left + kr.width / 2 - (rr.left + rr.width / 2)) < 4 && rr.bottom <= kr.top + 4;
          break;
        }
      }
    }
    const after = {
      pressed: btn?.getAttribute('aria-pressed'),
      shown: !!koEl && getComputedStyle(koEl).display !== 'none',
      text: roEl?.textContent || '',
      jaRomanShown: !!roEl && getComputedStyle(roEl).display !== 'none',
      ruby: rbs.map((e) => e.textContent).join('/'),
      rubyShown: !!rbs[0] && getComputedStyle(rbs[0]).display !== 'none',
      rubyCentered,
      order: kids.join(','),
      // 英文行（Hello world）的罗马音和原文一样：不挂
      latinDup: [...(root?.querySelectorAll('.ly-ro') || [])].some((e) => e.textContent === 'Hello world'),
      korean: [...(root?.querySelectorAll('.ly-ro') || [])].some((e) => e.textContent === 'geuddae ggumman gatatdeon'),
      japaneseKept: [...(root?.querySelectorAll('.ly-ro') || [])].some((e) => e.textContent === "Baby wa ta shi cho 't to"),
    };
    window.__qaKeepLyric = keep;
    return { before, after };
  }, lyricAudio);
  // 日语读音面板（#173）：悬停读音按钮弹出，「罗马音」「汉字注音」各自勾选，最后一项勾不掉；
  // 右键弹出的移开鼠标不收，Esc 只收面板、不退出听音空间
  const jaRomanVisible = () =>
    page.evaluate(() => {
      const e = [...document.querySelectorAll('.ls-lyrics .ly-line.is-ja .ly-ro')][0];
      return !!e && getComputedStyle(e).display !== 'none';
    });
  const rubyVisible = () =>
    page.evaluate(() => {
      const e = document.querySelector('.ls-lyrics .ly-rb');
      return !!e && getComputedStyle(e).display !== 'none';
    });
  await page.hover('.ls-rob');
  await page.waitForTimeout(500);
  const panel = { items: await page.locator('.ls-rdpop .ls-rdpop-item').count() };
  if (panel.items === 2) {
    await page.locator('.ls-rdpop .ls-rdpop-item', { hasText: '罗马音' }).click();
    await page.waitForTimeout(300);
    panel.romanOff = !(await jaRomanVisible()) && (await rubyVisible());
    // 只剩汉字注音：勾不掉
    await page.locator('.ls-rdpop .ls-rdpop-item', { hasText: '汉字注音' }).click();
    await page.waitForTimeout(300);
    panel.lastKept = await rubyVisible();
    await page.locator('.ls-rdpop .ls-rdpop-item', { hasText: '罗马音' }).click();
    await page.waitForTimeout(300);
    panel.bothBack = (await jaRomanVisible()) && (await rubyVisible());
  }
  await page.mouse.move(400, 300);
  await page.waitForTimeout(600);
  panel.hoverClosed = !(await page.$('.ls-rdpop'));
  await page.click('.ls-rob', { button: 'right' });
  await page.mouse.move(400, 300);
  await page.waitForTimeout(600);
  panel.pinnedStays = !!(await page.$('.ls-rdpop'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  panel.escClosed = !(await page.$('.ls-rdpop')) && !!(await page.$('.ls-root'));
  roman.panel = panel;
  await page.evaluate(() => {
    document.querySelector('.ls-rob')?.click();
    window.nebulaAPI.fetchLyric = window.__qaKeepLyric;
  });
  await page.waitForTimeout(200);
  const romanOk =
    roman.before.btn && roman.before.pressed === 'false' && roman.before.hidden && roman.before.rubyHidden &&
    roman.after.pressed === 'true' && roman.after.shown && /kimi|hoshi/.test(roman.after.text) &&
    roman.after.jaRomanShown && roman.after.ruby === 'きみ/なまえ/よ' && roman.after.rubyShown && roman.after.rubyCentered &&
    roman.panel.items === 2 && roman.panel.romanOff && roman.panel.lastKept && roman.panel.bothBack &&
    roman.panel.hoverClosed && roman.panel.pinnedStays && roman.panel.escClosed &&
    /^ly-main,ly-ro,ly-tr/.test(roman.after.order) && !roman.after.latinDup && roman.after.korean && roman.after.japaneseKept;
  log('听音空间读音（罗马音 / 假名注音）', JSON.stringify(roman));

  // 10g++++. 歌词版本（手动换歌词，方案 A）：右键歌词栏 → 右栏「歌词版本」页（不弹系统菜单）；点一行 / 点 + 都会写给后端；
  // Esc 回到歌词（听音空间不收起）；控制台无错由全局 errors 检查
  await page.evaluate(() => {
    const calls = [];
    window.__qaChoose = calls;
    window.nebulaAPI.lyricVersions = async () => ({
      ok: true,
      data: {
        pick: null,
        offsetMs: 0,
        versions: [
          { platform: 'qq', sourceId: 'qa-x', coverage: { textLines: 10, wordLines: 6, translatedLines: 0, romanLines: 0, bgLines: 0, agentLines: 0 }, durationDiffSec: null },
          { platform: 'amll', sourceId: 'ncm:1', coverage: { textLines: 10, wordLines: 10, translatedLines: 8, romanLines: 0, bgLines: 3, agentLines: 0 }, durationDiffSec: 2.6 },
        ],
      },
    });
    window.nebulaAPI.chooseLyric = async (track, choice) => {
      calls.push(choice);
      return { ok: true, data: true };
    };
  });
  const colBox = await page.locator('.ls-col').boundingBox();
  await page.mouse.click(colBox.x + colBox.width * 0.4, colBox.y + colBox.height * 0.4, { button: 'right' });
  await page.waitForSelector('.lv-pane', { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(600);
  const lyricVer = await page.evaluate(() => ({
    pane: !!document.querySelector('.ls-root.has-pane .lv-pane'),
    title: document.querySelector('.lv-title')?.textContent,
    rows: document.querySelectorAll('.lv-row').length,
    autoChecked: document.querySelector('.lv-row')?.getAttribute('aria-checked') === 'true',
    descs: [...document.querySelectorAll('.lv-row .lv-desc')].map((e) => e.textContent),
    offset: document.querySelector('.lv-val')?.textContent,
    stepBtns: document.querySelectorAll('.lv-stepbtn[aria-label]').length,
    noText: !document.querySelector('.lv-stepbtn')?.textContent, // 按钮里没有文字字符，用 SVG 图标
  }));
  await page.locator('.lv-row').nth(2).click();
  await page.waitForTimeout(300);
  await page.locator('.lv-stepbtn[aria-label="歌词推后 0.1 秒"]').click();
  await page.locator('.lv-stepbtn[aria-label="歌词推后 0.1 秒"]').click();
  await page.waitForTimeout(700);
  lyricVer.calls = await page.evaluate(() => window.__qaChoose);
  lyricVer.checkedAfter = await page.evaluate(() => [...document.querySelectorAll('.lv-row')].map((e) => e.getAttribute('aria-checked')).join(','));
  lyricVer.offsetAfter = await page.evaluate(() => document.querySelector('.lv-val')?.textContent);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  lyricVer.escBack = await page.evaluate(() => !document.querySelector('.lv-pane') && !document.querySelector('.ls-root.has-pane') && !!document.querySelector('.ls-root.is-shown'));
  const lyricVerOk =
    lyricVer.pane && lyricVer.title === '歌词版本' && lyricVer.rows === 3 && lyricVer.autoChecked &&
    /逐字 60%/.test(lyricVer.descs[1]) && /逐字 100% · 翻译 · 和声 · 时长差 2.6 秒，可能不是同一版本/.test(lyricVer.descs[2]) &&
    lyricVer.offset === '0.0 秒' && lyricVer.stepBtns === 2 && lyricVer.noText &&
    lyricVer.calls.length >= 2 && lyricVer.calls[0].pick?.platform === 'amll' && lyricVer.calls[0].pick.sourceId === 'ncm:1' && lyricVer.calls[0].offsetMs === 0 &&
    lyricVer.calls.at(-1).offsetMs === 200 && lyricVer.calls.at(-1).pick?.platform === 'amll' &&
    lyricVer.checkedAfter === 'false,false,true' && lyricVer.offsetAfter === '+0.2 秒' && lyricVer.escBack;
  log('歌词版本（右键歌词栏 → 右栏页 → 选择 / 微调 → Esc 返回）', JSON.stringify(lyricVer));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1000);

  // 10h. 本地音乐导入：顶部边缘感应 → 圆形按钮 → 星云卡片生成
  await page.mouse.move(800, 4);
  await page.waitForTimeout(600);
  await page.locator('.local-btn').click();
  await page.waitForFunction(() => window.__nebula?.total === 1, null, { timeout: 8000 });
  const localOk = await page.evaluate(() => {
    const s = window.__nebula.songsData()[0];
    return {
      title: s.title === 'Local Test',
      source: s.source === 'local',
      audio: (s.audio || '').includes('SoundHelix-Song-3'),
    };
  });
  log('本地音乐导入', JSON.stringify(localOk));

  // 10c-. 空域歌词换用听音空间的逐字层（#124）：当前句是 .u 逐字、带扫光进度；倾斜不超过 3°；
  // 漫游（没进入聆听）时退成氛围：当前句半透明；旧的扫光 / 上浮节点不再出现
  await page.evaluate((audio) => {
    const n = window.__nebula;
    const s0 = { ...n.songsData()[1], source: 'netease', sourceId: 'qa-lyric', audio };
    n.player.playSong(s0, [s0]);
  }, lyricAudio);
  await page.mouse.move(700, 250);
  await page.waitForSelector('.lyrics-layer .flow-lyric.is-current .u', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);
  const z1 = await page.evaluate(() => {
    const cur = document.querySelector('.lyrics-layer .flow-lyric.is-current');
    if (!cur)
      return {
        missing: true,
        layer: !!document.querySelector('.lyrics-layer'),
        flights: document.querySelectorAll('.flow-lyric').length,
        t: window.__nebula.player.getState().currentTime,
        song: window.__nebula.player.getState().song?.sourceId ?? null,
      };
    const us = [...cur.querySelectorAll('.u')];
    const ps = us.map((u) => Number(u.style.getPropertyValue('--p') || 0));
    const m = (cur.style.transform.match(/rotate\((-?[\d.]+)deg\)/) || [])[1];
    return {
      units: us.length,
      grad: cur.classList.contains('is-grad'),
      pMax: Math.max(...ps),
      rot: m ? Math.abs(Number(m)) : null,
      op: Number(cur.style.opacity),
      listening: !!document.querySelector('.app[data-listen]'),
      old: document.querySelectorAll('.fl-word').length,
      caption: !!document.querySelector('.lyric-caption'),
    };
  });
  const z1Ok =
    !!z1 && z1.units === 9 && z1.grad && z1.pMax > 0 && z1.rot !== null && z1.rot <= 3.2 && z1.old === 0 && z1.caption &&
    (z1.listening || z1.op <= 0.66);
  log('空域歌词逐字层', JSON.stringify(z1));

  // 10c--. 字幕暗晕只压亮处（#125）：字幕根上不能有 opacity / filter（否则 backdrop-filter 看不到身后），
  // 暗晕用色调曲线滤镜
  const capHaze = await page.evaluate(() => {
    const cap = document.querySelector('.lyric-caption');
    const haze = cap?.querySelector('.lc-haze');
    if (!cap || !haze) return null;
    const cs = getComputedStyle(cap);
    return {
      rootOp: cs.opacity,
      rootFilter: cs.filter,
      backdrop: getComputedStyle(haze).backdropFilter,
      tone: !!document.getElementById('lc-cap-tone'),
    };
  });
  const capHazeOk =
    !!capHaze && capHaze.rootOp === '1' && capHaze.rootFilter === 'none' && /url\(/.test(capHaze.backdrop) && capHaze.tone;
  log('字幕暗晕只压亮处', JSON.stringify(capHaze));

  // 10c---. 设置面板开着、刚拖过滑杆（焦点留在 range 上），鼠标不动也要进入聆听（#125）
  await page.mouse.move(1596, 420);
  await page.waitForTimeout(600);
  await page.locator('.sd-rail.sd-right .sd-orb[aria-label="设置"]').click();
  await page.waitForTimeout(600);
  // 设置面板重排（#128）：「鼠标停多久」在「聆听」页；滑杆在「歌词」页
  await page.locator('.sd-panel.sd-right .seg.wide button', { hasText: '聆听' }).click();
  await page.waitForTimeout(300);
  const listenPage = await page.evaluate(() => ({
    stageTiles: document.querySelectorAll('.sd-panel.sd-right [data-stage-tile]').length,
    tiles: document.querySelectorAll('.sd-panel.sd-right [data-listen-tile]').length,
    intro: !!document.querySelector('.sd-panel.sd-right .intro'),
  }));
  await page.locator('.sd-panel.sd-right [data-stage-tile="travel"]').click();
  await page.waitForTimeout(120);
  const awayTravel = await page.evaluate(() => {
    const el = document.querySelector('.sd-panel.sd-right [data-listen-away]');
    return { off: !!el?.classList.contains('is-off'), dis: el?.getAttribute('aria-disabled') };
  });
  await page.locator('.sd-panel.sd-right [data-stage-tile="page"]').click();
  await page.waitForTimeout(120);
  const awayPage = await page.evaluate(() => {
    const el = document.querySelector('.sd-panel.sd-right [data-listen-away]');
    return { off: !!el?.classList.contains('is-off'), dis: el?.getAttribute('aria-disabled') };
  });
  await page.locator('.sd-panel.sd-right [data-stage-tile="roam"]').click();
  await page.waitForTimeout(120);
  const awayRoam = await page.evaluate(() => {
    const el = document.querySelector('.sd-panel.sd-right [data-listen-away]');
    return { off: !!el?.classList.contains('is-off'), dis: el?.getAttribute('aria-disabled') };
  });
  await page.locator('.sd-panel.sd-right button', { hasText: '3 秒' }).first().click();
  // 常驻聆听（2026-11-22）：打开「进入后常驻」，静止进入聆听后动鼠标不退出、光标照常、左上角收起键可点，点了回到漫游
  let pinCheck = null;
  {
    const tg = page.locator('.sd-panel.sd-right [aria-label="进入聆听后常驻"]');
    const hasTg = (await tg.count()) > 0;
    if (hasTg) {
      await tg.click();
      await page.waitForTimeout(200);
      await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 9000 }).catch(() => {});
      await page.waitForTimeout(1800);
      const inPin = await page.evaluate(() => ({ listen: !!document.querySelector('.app[data-listen]'), pin: !!document.querySelector('.app[data-listen-pin]') }));
      await page.mouse.move(700, 400);
      await page.mouse.move(760, 460, { steps: 6 });
      await page.mouse.wheel(0, 40);
      await page.waitForTimeout(600);
      const afterMove = await page.evaluate(() => {
        const app = document.querySelector('.app');
        const exit = document.querySelector('.listen-exit');
        const stage = document.querySelector('.stage-3d');
        return {
          listen: !!document.querySelector('.app[data-listen]'),
          cursor: getComputedStyle(app).cursor,
          stagePe: stage ? getComputedStyle(stage).pointerEvents : '',
          exitOp: exit ? Number(getComputedStyle(exit).opacity) : -1,
          exitPe: exit ? getComputedStyle(exit).pointerEvents : '',
        };
      });
      // 常驻聆听下背景星云不响应鼠标拖拽与滚轮缩放（先点一下空白收起右侧设置面板，再真正测背景拖拽与滚轮）
      await page.mouse.click(360, 260);
      await page.waitForTimeout(200);
      const beforeDragBg = await page.evaluate(() => ({ pan: window.__nebula.pan(), zoom: window.__nebula.zoom() }));
      await page.mouse.move(360, 260);
      await page.mouse.down();
      await page.mouse.move(520, 340, { steps: 6 });
      await page.mouse.up();
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(200);
      const afterDragBg = await page.evaluate(() => ({ pan: window.__nebula.pan(), zoom: window.__nebula.zoom() }));
      const dragAttempt = {
        panMoved: Math.hypot(afterDragBg.pan.x - beforeDragBg.pan.x, afterDragBg.pan.y - beforeDragBg.pan.y) > 0.01,
        zoomChanged: Math.abs(afterDragBg.zoom - beforeDragBg.zoom) > 0.001,
      };
      await page.evaluate(() => document.querySelector('.listen-exit')?.click());
      await page.waitForTimeout(500);
      const afterExit = await page.evaluate(() => ({ listen: !!document.querySelector('.app[data-listen]'), pin: !!document.querySelector('.app[data-listen-pin]') }));
      await page.mouse.move(1596, 420);
      await page.waitForTimeout(400);
      await page.locator('.sd-rail.sd-right .sd-orb[aria-label="设置"]').click();
      await page.waitForTimeout(400);
      await tg.click();
      await page.waitForTimeout(200);
      pinCheck = { inPin, afterMove, dragAttempt, afterExit };
    } else pinCheck = { hasTg };
  }
  await page.locator('.sd-panel.sd-right .seg.wide button', { hasText: '歌词' }).click();
  await page.waitForTimeout(300);
  // 歌词页：一张预览 + 手动切换；同页两段控件左右对齐；「更多排版」默认收起
  const lyricPage = await page.evaluate(() => {
    const p = document.querySelector('.sd-panel.sd-right');
    const segs = [...p.querySelectorAll('.group .seg')].filter((s) => s.querySelectorAll(':scope > button').length === 2 && s.getClientRects().length && s.closest('.more-body:not(.open)') === null);
    const rs = segs.map((s) => s.getBoundingClientRect());
    return {
      head: p.querySelectorAll('.pv-head button').length,
      previews: p.querySelectorAll('.pv-box').length,
      oldListenPreview: !!p.querySelector('.set-page > .lsp-prev'),
      segs: segs.length,
      aligned: rs.every((r) => Math.abs(r.left - rs[0].left) < 1 && Math.abs(r.right - rs[0].right) < 1),
      moreOpen: !!p.querySelector('.more-body.open'),
      nativeColor: !!p.querySelector('input[type="color"]'),
    };
  });
  const setOk =
    listenPage.stageTiles === 3 && listenPage.tiles === 3 && listenPage.intro &&
    awayTravel.off && awayTravel.dis === 'true' &&
    awayPage.off && awayPage.dis === 'true' &&
    !awayRoam.off && awayRoam.dis === 'false' &&
    lyricPage.head === 2 && lyricPage.previews === 1 && !lyricPage.oldListenPreview &&
    lyricPage.segs >= 3 && lyricPage.aligned && !lyricPage.moreOpen && !lyricPage.nativeColor;
  log('设置面板重排', JSON.stringify({ listenPage, awayTravel, awayPage, awayRoam, lyricPage }));
  log('常驻聆听（动鼠标不退出、背景不拖星云、收起键离开）', JSON.stringify(pinCheck));
  const pinOk =
    !!pinCheck && !!pinCheck.inPin && pinCheck.inPin.listen && pinCheck.inPin.pin &&
    pinCheck.afterMove.listen && pinCheck.afterMove.cursor !== 'none' && pinCheck.afterMove.stagePe === 'none' &&
    pinCheck.afterMove.exitOp > 0.9 && pinCheck.afterMove.exitPe === 'auto' &&
    !pinCheck.dragAttempt.panMoved && !pinCheck.dragAttempt.zoomChanged &&
    !pinCheck.afterExit.listen && !pinCheck.afterExit.pin;
  await page.evaluate(() => document.querySelector('.sd-panel.sd-right input[type="range"]')?.focus());
  const idleStart = await page.evaluate(() => ({
    panel: !!document.querySelector('.sd-panel.sd-right'),
    focusRange: document.activeElement?.getAttribute('type') === 'range',
  }));
  await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 6000 }).catch(() => {});
  const idleInPanel = await page.evaluate(() => ({
    listening: !!document.querySelector('.app[data-listen]'),
    panelStill: !!document.querySelector('.sd-panel.sd-right'),
  }));
  const idleOk = idleStart.panel && idleInPanel.listening && idleInPanel.panelStill;
  log('设置面板里静止也进入聆听', JSON.stringify({ idleStart, idleInPanel }));

  // #377：「隐藏星云卡片」「隐藏星云上的歌词」都打开时静止照样进入聆听；漫游态不出歌词，聆听时歌词层在。测完关回去
  const hideToggle = (label) => page.locator(`.sd-panel.sd-right button[aria-label="${label}"]`).click();
  // 这段要等一次静止交接（约 10 秒），测完把播放位置拨回来，免得后面按时间点取样的用例（穿行等）整体错后
  const hideT0 = await page.evaluate(() => window.__nebula.player.getState().currentTime);
  await page.locator('.sd-panel.sd-right .seg.wide button', { hasText: '外观' }).click();
  await hideToggle('隐藏星云卡片');
  await hideToggle('隐藏星云上的歌词');
  await page.waitForTimeout(900);
  const hideRoam = await page.evaluate(() => {
    const ops = [...document.querySelectorAll('.lyrics-layer .flow-lyric')].map((el) => Number(getComputedStyle(el).opacity));
    const cap = document.querySelector('.lyric-caption');
    return {
      listening: !!document.querySelector('.app[data-listen]'),
      layer: !!document.querySelector('.lyrics-layer'),
      maxOp: ops.length ? Math.max(...ops) : 0,
      capO: cap ? Number(cap.style.getPropertyValue('--cap-o') || 0) : 0,
      cardsHidden: !!document.querySelector('.stage-3d.is-cards-hidden'),
    };
  });
  await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 9000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const hideListen = await page.evaluate(() => {
    const ops = [...document.querySelectorAll('.lyrics-layer .flow-lyric')].map((el) => Number(getComputedStyle(el).opacity));
    return { listening: !!document.querySelector('.app[data-listen]'), maxOp: ops.length ? Math.max(...ops) : 0 };
  });
  await hideToggle('隐藏星云卡片');
  await hideToggle('隐藏星云上的歌词');
  await page.locator('.sd-panel.sd-right .seg.wide button', { hasText: '聆听' }).click();
  await page.evaluate((t) => window.__nebula.player.seek(t), hideT0);
  const hideOk =
    !hideRoam.listening && hideRoam.layer && hideRoam.cardsHidden && hideRoam.maxOp < 0.05 && hideRoam.capO < 0.05 &&
    hideListen.listening && hideListen.maxOp > 0.5;
  log('隐藏卡片 + 隐藏歌词时仍能进入聆听（漫游态不出歌词）', JSON.stringify({ hideRoam, hideListen }));
  // 回到聆听态，后面的段落用例要在聆听中测
  await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 9000 }).catch(() => {});

  // 漫游歌词升级（样张 M，fe/next）：聆听中段落引擎在写星云的压暗倍数，字的光在；舞台实验室里关掉后回到旧样子
  await page.waitForTimeout(500);
  const shapeOn = await page.evaluate(() => {
    const stageStyle = document.querySelector('.stage-3d')?.style;
    const bgStyle = document.querySelector('.bg-layer')?.style;
    const light = document.querySelector('.lyrics-layer .fl-light');
    return {
      sdep: stageStyle?.getPropertyValue('--sdep') ?? '',
      sopen: bgStyle?.getPropertyValue('--sopen') ?? '',
      attr: document.querySelector('.lyrics-layer')?.hasAttribute('data-shape') ?? false,
      light: !!light,
      stageFilter: getComputedStyle(document.querySelector('.stage-3d')).filter,
    };
  });
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  await page.evaluate(() => [...document.querySelectorAll('.space-lab .sl-row')].find((b) => b.textContent.includes('段落'))?.click());
  await page.waitForTimeout(300);
  const shapeOff = await page.evaluate(() => ({
    sdep: document.querySelector('.stage-3d')?.style.getPropertyValue('--sdep') ?? '',
    attr: document.querySelector('.lyrics-layer')?.hasAttribute('data-shape') ?? false,
    panel: !!document.querySelector('.space-lab'),
    pressed: [...document.querySelectorAll('.space-lab .sl-row')].find((b) => b.textContent.includes('段落'))?.getAttribute('aria-pressed') ?? null,
    lyr: document.querySelectorAll('.lyrics-layer').length,
  }));
  await page.evaluate(() => [...document.querySelectorAll('.space-lab .sl-row')].find((b) => b.textContent.includes('段落'))?.click());
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(200);
  const shapeOk =
    Number(shapeOn.sdep) > 0 && shapeOn.sopen !== '' && shapeOn.attr && shapeOn.light && shapeOff.sdep === '' && !shapeOff.attr;
  log('漫游歌词随段落起伏（开 / 关）', JSON.stringify({ shapeOn, shapeOff }));

  // 版面（样张 M，fe/next）：实验室选「版面」→ 聆听中版面出现、漫游歌词让开；切回漫游歌词后版面卸掉
  const pickStage = (label) =>
    page.evaluate((lb) => [...document.querySelectorAll('.space-lab .sl-seg[aria-label="聆听时的舞台"] button')].find((b) => b.textContent === lb)?.click(), label);
  // 版面转场（逐字飞入）：动一下鼠标回到漫游，等重新进入聆听，在交接进度 .35–.75 之间抓一帧：
  // 替身的字数等于这句的字数、替身看得见、漫游歌词里这句藏起来了（按文字匹配：中文演示歌每句文字相同，
  // 还在淡出的下一句也会被算进来，所以阈值放到 .12；被接手那句本身是 0）
  const sampleMorph = async (shot) => {
    await page.mouse.move(640, 300);
    await page.mouse.move(672, 330);
    await page.waitForFunction(() => !document.querySelector('.app[data-lk]'), null, { timeout: 3000 }).catch(() => {});
    await page
      .waitForFunction(
        () => {
          const v = parseFloat(document.querySelector('.stage-3d')?.style.getPropertyValue('--lk') || '0');
          return v > 0.35 && v < 0.75;
        },
        null,
        { timeout: 9000, polling: 16 },
      )
      .catch(() => {});
    const r = await page.evaluate(() => {
      const m = document.querySelector('.lp-morph');
      const text = m ? [...m.querySelectorAll('.lpm-a .lpm-u')].map((s) => s.textContent).join('') : '';
      const norm = (s) => (s || '').replace(/\s+/g, '');
      // 被接手的那句（不论当前还是正在离场）要藏起来；其余漫游句子要已经淡得很低
      const fls = [...document.querySelectorAll('.lyrics-layer .flow-lyric')];
      const same = fls.filter((f) => norm(f.textContent) === norm(text));
      const others = fls.filter((f) => norm(f.textContent) !== norm(text));
      return {
        lk: parseFloat(document.querySelector('.stage-3d')?.style.getPropertyValue('--lk') || '0'),
        spans: m ? m.querySelectorAll('.lpm-a .lpm-u').length : 0,
        clonesB: m ? m.querySelectorAll('.lpm-b .lpm-u').length : 0,
        text,
        op: m ? Number(m.style.opacity) : 0,
        z1Op: same.length ? Math.max(...same.map((f) => Number(f.style.opacity))) : null,
        othersOp: others.length ? Math.max(...others.map((f) => Number(f.style.opacity))) : null,
      };
    });
    // 落位精度（第三版「克隆替身」）：把替身推到交接终点，版面那份克隆和版面真字逐字比中心 / 宽高；
    // 推到起点，漫游那份克隆和漫游真字比（漫游的句子带 0–3° 倾斜，外接框会大一点，放宽到 2.5px）
    const landing = await page.evaluate(() => {
      const p = window.__nebulaLyricPage;
      const max = (rows) => (rows && rows.length ? Math.max(...rows.flat().map((v) => Math.abs(v))) : null);
      const pair = p?.pair(0.5);
      const endRows = p?.probe(1);
      // 落位最差的那个字（中心 x / y、宽、高的偏差），排查用
      const worst = endRows && endRows.length ? endRows.reduce((a, b) => (Math.max(...b.map(Math.abs)) > Math.max(...a.map(Math.abs)) ? b : a)) : null;
      // 中心偏差决定落位跳不跳；盒子宽高差 1–2px 时字号相同、字形不动（大字在竖排里的盒子高度会差一点），单独放宽到 2px
      return { end: max(endRows && endRows.map((r) => r.slice(0, 2))), size: max(endRows && endRows.map((r) => r.slice(2))), worst, start: max(p?.probe(0)), mid: pair ? pair[0] : null };
    });
    r.landEnd = landing.end;
    r.worst = landing.worst;
    r.landSize = landing.size;
    r.landStart = landing.start;
    r.mid = landing.mid;
    if (shot && process.env.NEBULA_QA_SHOT) await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, shot) });
    return r;
  };
  const morphOk = (r) =>
    !!r && r.lk > 0.3 && r.lk < 0.8 && r.spans > 0 && r.clonesB === r.spans && r.op > 0.5 && (r.z1Op === null || r.z1Op < Math.max(0.12, 1 - (Math.min(1, r.lk / 0.55) ** 2) * (3 - 2 * Math.min(1, r.lk / 0.55)) + 0.03)) &&
    (r.othersOp === null || r.othersOp < Math.max(0.25, 1 - (Math.min(1, r.lk / 0.55) ** 2) * (3 - 2 * Math.min(1, r.lk / 0.55)) + 0.03)) && r.landEnd !== null && r.landEnd <= 1 && (r.landSize === null || r.landSize <= 2) && r.landStart !== null && r.landStart <= 2.5;
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  await pickStage('版面');
  await page.keyboard.press('Control+Shift+M');
  await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2200);
  const pageOn = await page.evaluate(() => {
    const root = document.querySelector('.lyric-page');
    const shown = [...document.querySelectorAll('.lyric-page .lp-page')].filter((p) => p.style.display === 'block');
    const cur = document.querySelector('.lyric-page .lp-line.is-cur, .lyric-page .lp-line.is-past');
    const fl = document.querySelector('.lyrics-layer .flow-lyric');
    return {
      listening: !!document.querySelector('.app[data-listen]'),
      mode: document.documentElement.dataset.stageMode ?? null,
      op: root ? Number(root.style.opacity) : -1,
      pages: document.querySelectorAll('.lyric-page .lp-page').length,
      shown: shown.length,
      pageNo: shown[0]?.querySelector('.lp-no')?.textContent ?? null,
      folio: !!document.querySelector('.lyric-page .lp-folio'),
      unitOverlap: window.__nebulaLyricPage?.overlap() ?? null,
      grain: !!document.querySelector('.lyric-page .lp-grain'),
      lineState: cur ? cur.className : null,
      units: cur ? cur.querySelectorAll('.u').length : 0,
      flOp: fl ? Number(fl.style.opacity) : null,
      stageFilter: getComputedStyle(document.querySelector('.stage-3d')).filter,
    };
  });
  // 调试用：设了 NEBULA_QA_SHOT（目录）时拍下聆听中的版面，只给开发时目测，不进仓库
  if (process.env.NEBULA_QA_SHOT) await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, 'lyric-page.png') });
  // 中文竖排的逐字飞入
  const morphZh = await sampleMorph('morph-zh.png');
  log('版面转场·竖排逐字飞入', JSON.stringify(morphZh));
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  await pickStage('漫游歌词');
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  const pageOff = await page.evaluate(() => ({
    root: !!document.querySelector('.lyric-page'),
    mode: document.documentElement.dataset.stageMode ?? null,
  }));
  const pageOk =
    pageOn.listening && pageOn.mode === 'page' && pageOn.op > 0.5 && pageOn.pages >= 1 && pageOn.shown >= 1 && !!pageOn.pageNo && !pageOn.folio && pageOn.grain && pageOn.unitOverlap !== null && pageOn.unitOverlap <= 0.5 &&
    !!pageOn.lineState && pageOn.units > 0 && (pageOn.flOp === null || pageOn.flOp < 0.2) && /blur/.test(pageOn.stageFilter) &&
    !pageOff.root && pageOff.mode === null;
  log('版面（聆听中取代漫游歌词）', JSON.stringify({ pageOn, pageOff }));

  // 穿行（初版，travel-opus5.5）：实验室选「穿行」→ 聆听中穿行出现、星云与漫游歌词退开；画了封面、歌词在画面内、帧耗时低；
  // 打开听音空间时穿行淡出、漫游歌词不抢着做一镜到底；切回漫游歌词后穿行卸掉
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  await pickStage('穿行');
  await page.keyboard.press('Control+Shift+M');
  await page.mouse.move(640, 300);
  await page.mouse.move(672, 330);
  await page.waitForFunction(() => !document.querySelector('.app[data-lk]'), null, { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => !!document.querySelector('.app[data-lk-full]'), null, { timeout: 9000 }).catch(() => {});
  await page.waitForTimeout(1600);
  // 穿行正式版「空间歌词」（NEBULA_UI_SYSTEM §7.1c）：选择「穿行」直接进入 WebGL2 三维舞台，
  // 封面与路径歌词都画出来、没唱完的句子不出画面、帧耗时低、小曲库弹轻量提示、星云与漫游歌词退让隐藏
  const travelOn = await page.evaluate(() => {
    const p = window.__nebulaTravel ? window.__nebulaTravel.probe() : null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const seen = p ? p.lines.filter((l) => l.op > 0.3) : [];
    const cv = document.querySelector('.travel-space canvas');
    return {
      listening: !!document.querySelector('.app[data-listen]'),
      mode: document.documentElement.dataset.stageMode ?? null,
      gl: p ? p.gl === true : false,
      canvas: !!cv && cv.width > 0,
      op: p ? p.op : -1,
      covers: p ? p.covers : 0,
      quads: p ? p.quads : 0,
      slots: p ? p.slots : 0,
      seen: seen.length,
      cur: seen.some((l) => l.state === 'cur' || l.state === 'past'),
      // 唱完的那句会迎面放大着飞出画面（有意），只量还没唱完的
      out: seen.filter((l) => !l.done).filter((l) => l.x < -2 || l.y < -2 || l.x + l.w > vw + 2 || l.y + l.h > vh + 2).length,
      frame: p ? p.frameMs : null,
      stageHidden: (() => {
        const el = document.querySelector('.stage-3d');
        const s = getComputedStyle(el);
        return parseFloat(s.opacity) === 0 && s.pointerEvents === 'none' && el.inert === true;
      })(),
      roamHidden: getComputedStyle(document.querySelector('.lyrics-layer')).visibility === 'hidden',
      smallNotice: (document.querySelector('.mode-toast')?.textContent || '').includes('曲目较少'),
    };
  });
  // 改窗口大小超 15% 重排路线与封面槽位：1600×900 → 1024×640 → 还原，验证重建计数递增、字不出画幅
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.waitForTimeout(450);
  const travelResize = await page.evaluate(() => {
    const p = window.__nebulaTravel ? window.__nebulaTravel.probe() : null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const seen = p ? p.lines.filter((l) => l.op > 0.3) : [];
    return {
      rebuilds: p ? p.rebuilds : 0,
      seen: seen.length,
      out: seen.filter((l) => !l.done).filter((l) => l.x < -2 || l.y < -2 || l.x + l.w > vw + 2 || l.y + l.h > vh + 2).length,
    };
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(350);
  await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
  await page.waitForTimeout(700);
  const travelLs = await page.evaluate(() => ({
    ls: !!document.querySelector('.ls-root'),
    op: window.__nebulaTravel ? window.__nebulaTravel.probe().op : -1,
    roamFly: window.__nebulaRoamFly ? window.__nebulaRoamFly.probe() !== null : false,
    stageInert: document.querySelector('.stage-3d')?.inert ?? true,
  }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  await pickStage('漫游歌词');
  await page.keyboard.press('Control+Shift+M');
  await page.waitForTimeout(300);
  const travelOff = await page.evaluate(() => ({
    root: !!document.querySelector('.travel-stage'),
    mode: document.documentElement.dataset.stageMode ?? null,
    stageInert: document.querySelector('.stage-3d')?.inert ?? true,
  }));
  const travelOk =
    travelOn.listening && travelOn.mode === 'travel' && travelOn.gl && travelOn.canvas && travelOn.op > 0.9 &&
    travelOn.covers > 0 && travelOn.quads > travelOn.covers && travelOn.seen >= 1 && travelOn.cur && travelOn.out === 0 &&
    travelOn.smallNotice &&
    !!travelOn.frame && travelOn.frame.n > 30 && travelOn.frame.p95 < 6 && travelOn.stageHidden && travelOn.roamHidden &&
    travelResize.rebuilds >= 1 && travelResize.seen >= 1 && travelResize.out === 0 &&
    travelLs.ls && travelLs.op < 0.05 && !travelLs.roamFly && !travelLs.stageInert && !travelOff.root && travelOff.mode === null && !travelOff.stageInert;
  log('穿行·空间歌词（聆听中取代星云与漫游歌词）', JSON.stringify({ travelOn, travelResize, travelLs, travelOff }));

  // 版面·英文占位歌（样张 M 的原创歌词，带中文翻译，有主歌 / 预副歌 / 副歌 / 间奏 / 桥段）：
  // 判定间奏三点（跳到间奏中段，三点出现且在亮、这时没有页）；设了 NEBULA_QA_SHOT 时另外跳到各段拍一张给开发目测
  let gapDots = null;
  let morphEn = null;
  const tplChecks = { en: null, zh: null };
  let lsFlyCheck = null;
  let pageLsLeakCheck = null;
  const TPLS = ['held', 'spine', 'justify', 'foot', 'bleed', 'diag', 'field', 'groove', 'grid', 'corner', 'fault', 'drum', 'register', 'cut'];
  /** 逐套强制版式：跳到用了这套的第一页的第一句唱到一半，量 bounds（out = 跑出画幅的字数，clash = 不同句子的字互相压住多少像素）。 */
  const checkTemplates = async (tag) => {
    const out = {};
    // 前面的步骤把设置面板留在右边开着：逐套检查和截图时先藏起来（不影响量字，只为了截图看得到右半边）
    await page.evaluate(() => document.querySelector('.sd-panel.sd-right')?.style.setProperty('visibility', 'hidden'));
    for (const id of TPLS) {
      await page.evaluate((x) => window.__nebulaLyricPage && window.__nebulaLyricPage.force(x), id);
      await page.waitForTimeout(500);
      const pg = await page.evaluate((x) => (window.__nebulaLyricPage ? window.__nebulaLyricPage.pages().find((p) => p.tpl === x) : null), id);
      if (!pg) {
        out[id] = 'n/a';
        continue;
      }
      await page.evaluate((s) => window.__nebula.player.seek(s), pg.s + 1.4);
      await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1300);
      const b = await page.evaluate((x) => (window.__nebulaLyricPage.bounds() || []).find((q) => q.tpl === x) || null, id);
      out[id] = b ? { units: b.units, out: b.out, clash: b.clash, bar: b.bar, no: b.no } : 'hidden';
      if (process.env.NEBULA_QA_SHOT) await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, `tpl-${tag}-${id}.png`) });
    }
    await page.evaluate(() => window.__nebulaLyricPage && window.__nebulaLyricPage.force(null));
    await page.evaluate(() => document.querySelector('.sd-panel.sd-right')?.style.removeProperty('visibility'));
    await page.waitForTimeout(300);
    return out;
  };
  {
    const EN = {
      V1: [['Streetlights hum the song they never finish', '路灯哼着那首从没唱完的歌'], ['I keep your letters folded in my coat', '我把你的信折好放在大衣里'], ['Every bus goes somewhere I have been before', '每一班车都开往我去过的地方'], ['Every window holds a light I used to know', '每扇窗都亮着我认得的灯']],
      P: [['And when the evening tears along the seam', '当夜色沿着缝线裂开'], ['I hear you calling through the static', '我听见你穿过杂音在喊我']],
      C: [['We are paper lanterns', '我们是纸灯笼'], ['Rising over the river tonight', '今夜升起在河面上'], ['If the wind will not carry us home', '如果风不肯带我们回家'], ['We will burn our own way to the light', '我们就自己烧出一条路到光那里']],
      V2: [['The city folds its map along the water', '城市沿着河水折起它的地图'], ['The radio keeps reading out our names', '收音机一遍遍念着我们的名字'], ['I counted every bridge from here to morning', '我数过从这里到清晨的每一座桥'], ['None of them were ever quite the same', '没有哪一座完全相同']],
      B: [['Hold the flame a little longer', '再护住火光久一点'], ['Let it shake but never fall', '让它摇晃 但别落下'], ['Even ashes learn to fly', '灰烬也会学会飞']],
      // 尾声把副歌里的短句再唱两遍：回声滚筒（样张 O）要「本页至少两遍、全曲四遍以上」
      O: [['Paper lanterns', '纸灯笼'], ['Over the river', '在河面上'], ['Paper lanterns', '纸灯笼']],
    };
    const plan = [['V1'], ['P'], ['C'], ['V2'], ['P'], ['C'], ['gap'], ['B'], ['C'], ['C'], ['O']];
    const lines = [];
    let yrc = '';
    let t = 3000;
    const shots = [];
    let gapMid = 0;
    for (const [key] of plan) {
      if (key === 'gap') {
        // 上一句唱完是 t − 450 − 800；间奏三点占 [唱完 + 1.6s, 下一句 − 2.2s]
        const gapS = t - 1250;
        t += 6000;
        gapMid = (gapS + 1600 + t - 2200) / 2;
        continue;
      }
      shots.push([key, t + 2600]);
      for (const [text, tr] of EN[key]) {
        const ws = text.split(' ');
        const d = 330;
        lines.push({ timeMs: t, text, translation: tr });
        // 每句最后一个词唱 1.23s（负形镂空要末句收在 1.2s 以上的长音上）；句距不变
        yrc += `[${t},${ws.length * d + 900}]` + ws.map((w, j) => `(${t + j * d},${j === ws.length - 1 ? d + 900 : d},0)${w}${j < ws.length - 1 ? ' ' : ''}`).join('') + '\n';
        t += ws.length * d + 700 + 450;
      }
      t += 800;
    }
    const longAudio = `data:audio/wav;base64,${makeWav(Math.ceil(t / 1000) + 5).toString('base64')}`;
    await page.evaluate((data) => {
      window.nebulaAPI.fetchLyric = async () => ({ ok: true, data });
    }, { source: 'netease', lines, yrc });
    await page.keyboard.press('Control+Shift+M');
    await page.waitForTimeout(300);
    await pickStage('版面');
    await page.keyboard.press('Control+Shift+M');
    await page.evaluate((audio) => {
      const n = window.__nebula;
      const s0 = { ...n.songsData()[1], source: 'netease', sourceId: 'qa-en-page', title: 'Paper Lanterns', audio };
      n.player.playSong(s0, [s0]);
    }, longAudio);
    await page.waitForTimeout(1500);
    let shotN = 0;
    for (const [key, at] of process.env.NEBULA_QA_SHOT ? shots : []) {
      await page.evaluate((s) => window.__nebula.player.seek(s), at / 1000);
      await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1800);
      await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, `page-en-${String(++shotN).padStart(2, '0')}-${key}.png`) });
    }
    await page.evaluate((s) => window.__nebula.player.seek(s), (gapMid - 800) / 1000);
    await page.waitForFunction(() => !!document.querySelector('.app[data-listen]'), null, { timeout: 8000 }).catch(() => {});
    await page.evaluate((s) => window.__nebula.player.seek(s), (gapMid - 300) / 1000);
    await page.waitForTimeout(900);
    gapDots = await page.evaluate(() => {
      const g = [...document.querySelectorAll('.lyric-page .lp-gap')].find((x) => x.style.display === 'flex');
      const shownPages = [...document.querySelectorAll('.lyric-page .lp-page')].filter((p) => p.style.display === 'block' && Number(p.style.opacity) > 0.5).length;
      return {
        count: document.querySelectorAll('.lyric-page .lp-gap').length,
        shown: !!g,
        ops: g ? [...g.children].map((i) => Number(i.style.opacity)) : [],
        shownPages,
        t: window.__nebula.player.getState().currentTime,
      };
    });
    if (process.env.NEBULA_QA_SHOT) await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, 'page-en-gap.png') });
    // 英文横排的逐字飞入：卡在两句之间（上一句刚唱完、下一句还没开始）进入聆听——上一版在这里不接手
    const v2 = lines.findIndex((l) => l.text.startsWith('The radio'));
    const between = (lines[v2].timeMs - 300) / 1000;
    await page.evaluate((s) => window.__nebula.player.seek(s), between - 3.25);
    morphEn = await sampleMorph('morph-en.png');
    // 样张 N 的十套大胆版式：逐套强制（__nebulaLyricPage.force），跳到用了这套的第一页，查字不出画幅、不同句子的字不互相压住
    // 版面 ↔ 听音空间一镜到底（2026-11-22）：打开常驻聆听，聆听中点开听音空间，版面这一页逐字飞到歌词栏；
    // 收起后回到常驻聆听，字飞回版面。量两次落位（替身推到终点，终点那份克隆和真字的中心差）
    lsFlyCheck = await (async () => {
      const tab = (name) => page.evaluate((n) => [...document.querySelectorAll('.sd-panel.sd-right .seg.wide button')].find((b) => b.textContent === n)?.click(), name);
      const pinTg = () => page.evaluate(() => document.querySelector('.sd-panel.sd-right [aria-label="进入聆听后常驻"]')?.click());
      await tab('聆听');
      await page.waitForTimeout(200);
      await pinTg();
      // 跳到这一页最后一句：前面唱完的三句里，歌词栏一般只看得见两句半，看不见的那句不该飞（只飞两边都看得见的公共部分）
      await page.evaluate((s) => window.__nebula.player.seek(s), lines[3].timeMs / 1000 + 1);
      await page.waitForFunction(() => !!document.querySelector('.app[data-listen-pin]'), null, { timeout: 9000 }).catch(() => {});
      await page.waitForTimeout(1800);
      const pinned = await page.evaluate(() => !!document.querySelector('.app[data-listen-pin]'));
      await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
      await page.waitForTimeout(250);
      // 替身要看得见（上一版替身同步了原字的隐藏样式，全程不可见、QA 只量了位置没发现）
      // 也不能半路淡没（上上版全程乘歌词栏还在淡入的透明度，替身几乎看不见）：数透明度 > .3 且字本身可见的替身
      const inVis = await page.evaluate(() => [...document.querySelectorAll('.lp-lsfly .lpm-u')].filter((u) => getComputedStyle(u.firstElementChild).visibility === 'visible' && parseFloat(u.parentElement.style.opacity || '1') > 0.3).length);
      const inFly = await page.evaluate(() => window.__nebulaLyricPage?.lsProbe());
      if (process.env.NEBULA_QA_SHOT) await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, 'ls-fly-in.png') });
      await page.waitForTimeout(1300);
      const inDone = await page.evaluate(() => ({ layer: !!document.querySelector('.lp-lsfly'), hidden: [...document.querySelectorAll('.ls-col .u')].filter((u) => u.hasAttribute('data-flyhide')).length }));
      await page.evaluate(() => document.querySelector('.ls-exit')?.click());
      await page.waitForTimeout(350);
      const outFly = await page.evaluate(() => window.__nebulaLyricPage?.lsProbe());
      if (process.env.NEBULA_QA_SHOT) await page.screenshot({ path: path.join(process.env.NEBULA_QA_SHOT, 'ls-fly-out.png') });
      await page.waitForTimeout(2200);
      const back = await page.evaluate(() => ({ pin: !!document.querySelector('.app[data-listen-pin]'), layer: !!document.querySelector('.lp-lsfly'), hidden: [...document.querySelectorAll('.lyric-page .u')].filter((u) => u.hasAttribute('data-flyhide')).length }));
      await page.evaluate(() => document.querySelector('.listen-exit')?.click());
      await pinTg();
      await tab('歌词');
      await page.waitForTimeout(300);
      const worst = (p) => (p && p.err.length ? Math.max(...p.err.flat().map(Math.abs)) : null);
      const lsLog = await page.evaluate(() => (window.__nebulaLyricPage?.lsLog || []).slice(-8));
      return { lsLog, pinned, inVis, inOff: inFly ? inFly.off : -1, inN: inFly ? inFly.n : 0, inErr: worst(inFly), inDone, outN: outFly ? outFly.n : 0, outErr: worst(outFly), back };
    })();
    tplChecks.en = await checkTemplates('en');
    // 中文占位歌（原创歌词、逐字时间、无翻译，主歌 / 预副歌 / 副歌 / 桥段 / 尾声）：同样逐套查一遍竖排（唱片纹强制横排）
    {
      const ZH = {
        V1: ['晚风把旧信吹到窗前', '路灯一盏一盏替我数着', '你说过的那条河', '现在流到哪里了'],
        P: ['我把心事折成纸船', '放进没有名字的河'],
        C: ['等一束光　穿过很长的夜', '等一束光　落在你的肩', '我们都是迟到的人', '却还在路上'],
        V2: ['车站的钟停在九点', '我数着站台上的雨', '每一班车都开走了', '只剩下我的影子'],
        B: ['把名字写在水上', '看它慢慢走远', '远到再也看不见'],
        O: ['等一束光', '落在你的肩'],
      };
      const zlines = [];
      let zyrc = '';
      let zt = 3000;
      for (const key of ['V1', 'P', 'C', 'V2', 'P', 'C', 'B', 'C', 'O']) {
        for (const text of ZH[key]) {
          const cs = [...text];
          const d = 300;
          zlines.push({ timeMs: zt, text });
          zyrc += `[${zt},${cs.length * d + 900}]` + cs.map((c, j) => `(${zt + j * d},${j === cs.length - 1 ? d + 900 : d},0)${c}`).join('') + '\n';
          zt += cs.length * d + 700 + 450;
        }
        zt += 800;
      }
      const zAudio = `data:audio/wav;base64,${makeWav(Math.ceil(zt / 1000) + 5).toString('base64')}`;
      await page.evaluate((data) => {
        window.nebulaAPI.fetchLyric = async () => ({ ok: true, data });
      }, { source: 'netease', lines: zlines, yrc: zyrc });
      await page.evaluate((audio) => {
        const n = window.__nebula;
        const s0 = { ...n.songsData()[2], source: 'netease', sourceId: 'qa-zh-page', title: '等一束光', audio };
        n.player.playSong(s0, [s0]);
      }, zAudio);
      await page.waitForTimeout(1500);
      tplChecks.zh = await checkTemplates('zh');
    }
    // 版面 ↔ 听音空间防叠加回归：间奏空档期从版面点开听音空间，以及听音空间内切歌，版面均不能叠加在听音空间上
    pageLsLeakCheck = await (async () => {
      const tab = (name) => page.evaluate((n) => [...document.querySelectorAll('.sd-panel.sd-right .seg.wide button')].find((b) => b.textContent === n)?.click(), name);
      const pinTg = () => page.evaluate(() => document.querySelector('.sd-panel.sd-right [aria-label="进入聆听后常驻"]')?.click());
      const mkTrackData = (linesSpec) => {
        const ls = [];
        let yrc = '';
        for (const [t, text] of linesSpec) {
          const ws = text.split(' ');
          const d = 300;
          ls.push({ timeMs: t, text });
          yrc += `[${t},${ws.length * d + 500}]` + ws.map((w, j) => `(${t + j * d},${j === ws.length - 1 ? d + 500 : d},0)${w}${j < ws.length - 1 ? ' ' : ''}`).join('') + '\n';
        }
        return { source: 'netease', lines: ls, yrc };
      };
      const song1Data = mkTrackData([
        [1000, 'Silent lantern by the shore'],
        [3000, 'Drifting slowly from the pier'],
        [13500, 'Morning gathers on the tide'],
        [15500, 'Every echo disappears'],
      ]);
      const song2Data = mkTrackData([
        [1000, 'Second harbor lights awake'],
        [3200, 'Paper shadows cross the hall'],
        [5400, 'Silver rain begins to fall'],
      ]);
      const leakAudio = `data:audio/wav;base64,${makeWav(25).toString('base64')}`;
      await tab('聆听');
      await page.waitForTimeout(180);
      await pinTg();
      await page.evaluate(
        ({ data, audio }) => {
          window.nebulaAPI.fetchLyric = async () => ({ ok: true, data });
          const n = window.__nebula;
          const s1 = { ...n.songsData()[3], source: 'netease', sourceId: 'qa-page-gap-open', title: 'Gap Open', audio };
          n.player.playSong(s1, [s1]);
        },
        { data: song1Data, audio: leakAudio },
      );
      await page.waitForFunction(() => !!document.querySelector('.app[data-listen-pin]'), null, { timeout: 9000 }).catch(() => {});
      await page.waitForTimeout(1800);
      // 1) 跳到长间奏空档（无任何页 opacity > 0.5）点开听音空间
      await page.evaluate(() => window.__nebula.player.seek(7.5));
      await page.waitForTimeout(300);
      const beforeGap = await page.evaluate(() => ({
        pin: !!document.querySelector('.app[data-listen-pin]'),
        pageOp: parseFloat(getComputedStyle(document.querySelector('.lyric-page')).opacity || '0'),
        shownPages: [...document.querySelectorAll('.lyric-page .lp-page')].filter((p) => p.style.display === 'block' && Number(p.style.opacity) > 0.5).length,
      }));
      await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
      await page.waitForTimeout(480);
      const gapOpen = await page.evaluate(() => ({
        lsShown: !!document.querySelector('.ls-root.is-shown'),
        pageOp: parseFloat(getComputedStyle(document.querySelector('.lyric-page')).opacity || '1'),
      }));
      // 2) 仍在听音空间内直接切换下一首歌
      await page.evaluate(
        ({ data, audio }) => {
          window.nebulaAPI.fetchLyric = async () => ({ ok: true, data });
          const n = window.__nebula;
          const s2 = { ...n.songsData()[4], source: 'netease', sourceId: 'qa-page-ls-switch', title: 'Switch In LS', audio };
          n.player.playSong(s2, [s2]);
        },
        { data: song2Data, audio: leakAudio },
      );
      await page.waitForTimeout(550);
      const switchInLs = await page.evaluate(() => ({
        lsShown: !!document.querySelector('.ls-root.is-shown'),
        pageOp: parseFloat(getComputedStyle(document.querySelector('.lyric-page')).opacity || '1'),
      }));
      // 3) 切歌后收起听音空间，应干净回到常驻版面且无飞字残留
      await page.evaluate(() => document.querySelector('.ls-exit')?.click());
      await page.waitForTimeout(1000);
      const afterClose = await page.evaluate(() => ({
        lsRoot: !!document.querySelector('.ls-root'),
        pin: !!document.querySelector('.app[data-listen-pin]'),
        pageOp: parseFloat(getComputedStyle(document.querySelector('.lyric-page')).opacity || '0'),
        flyLayer: !!document.querySelector('.lp-lsfly'),
        flyHide: document.querySelectorAll('.lyric-page [data-flyhide]').length,
      }));
      // 4) 穿行正式版 3D 间奏三点、切歌取词三点与双向一镜到底回归（仍在常驻聆听下，省去重等静止）
      await page.evaluate(() => {
        document.querySelector('.sd-panel.sd-right [data-stage-tile="travel"]')?.click();
      });
      await page.evaluate(
        ({ data, audio }) => {
          window.nebulaAPI.fetchLyric = async () => ({ ok: true, data });
          const n = window.__nebula;
          const s1 = { ...n.songsData()[3], source: 'netease', sourceId: 'qa-travel-gap-dots', title: 'Travel Gap', audio };
          n.player.playSong(s1, [s1]);
        },
        { data: song1Data, audio: leakAudio },
      );
      await page.waitForTimeout(350);
      // 4a) 穿行第二版 ↔ 听音空间当前句双向一镜到底（常驻聆听下往返飞字，量落位误差与清理）
      await page.evaluate(() => window.__nebula.player.seek(1.5));
      await page.waitForTimeout(320);
      await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
      await page.waitForTimeout(260);
      const tvFlyIn = await page.evaluate(() => window.__nebulaTravel?.lsProbe?.() ?? null);
      await page.waitForTimeout(600);
      const tvFlyInDone = await page.evaluate(() => ({
        op: window.__nebulaTravel?.probe?.()?.op ?? -1,
        layer: !!document.querySelector('.lp-lsfly'),
      }));
      await page.evaluate(() => window.__nebula.player.seek(1.5));
      await page.waitForTimeout(180);
      await page.evaluate(() => document.querySelector('.ls-exit')?.click());
      await page.waitForTimeout(260);
      const tvFlyOut = await page.evaluate(() => window.__nebulaTravel?.lsProbe?.() ?? null);
      await page.waitForTimeout(750);
      const tvFlyOutDone = await page.evaluate(() => ({
        op: window.__nebulaTravel?.probe?.()?.op ?? -1,
        layer: !!document.querySelector('.lp-lsfly'),
        hidden: document.querySelectorAll('[data-flyhide]').length,
      }));
      const tvWorst = (p) => (p && p.err && p.err.length ? Math.max(...p.err.flat().map(Math.abs)) : null);
      const travelLsFly = {
        inN: tvFlyIn?.n ?? 0,
        inOff: tvFlyIn?.off ?? -1,
        inErr: tvWorst(tvFlyIn),
        inDone: tvFlyInDone,
        outN: tvFlyOut?.n ?? 0,
        outErr: tvWorst(tvFlyOut),
        outDone: tvFlyOutDone,
      };
      await page.evaluate(() => window.__nebula.player.seek(8.2));
      await page.waitForTimeout(450);
      const travelGapDots = await page.evaluate(() => window.__nebulaTravel?.probe?.()?.dots ?? null);
      await page.evaluate(
        ({ audio }) => {
          window.nebulaAPI.fetchLyric = () => new Promise(() => {});
          const n = window.__nebula;
          const s3 = { ...n.songsData()[5], source: 'netease', sourceId: 'qa-travel-loading-dots', title: 'Travel Loading', audio };
          n.player.playSong(s3, [s3]);
        },
        { audio: leakAudio },
      );
      await page.waitForTimeout(550);
      const travelLoadDots = await page.evaluate(() => window.__nebulaTravel?.probe?.()?.dots ?? null);
      // 4b) 漫游 ↔ 穿行当前句一镜到底（保持淡入淡出与轻纵深推入的同时，当前句逐字飞离 3D 曲线落回漫游态并清空残留）
      await page.evaluate(
        ({ data, audio }) => {
          window.nebulaAPI.fetchLyric = async () => ({ ok: true, data });
          const n = window.__nebula;
          const s2 = { ...n.songsData()[4], source: 'netease', sourceId: 'qa-page-ls-switch-back', title: 'Switch Back', audio };
          n.player.playSong(s2, [s2]);
        },
        { data: song2Data, audio: leakAudio },
      );
      await page.waitForTimeout(350);
      await page.evaluate(() => window.__nebula.player.seek(1.5));
      await page.waitForTimeout(260);
      await page.evaluate(() => document.querySelector('.listen-exit')?.click());
      await page.waitForTimeout(220);
      const tvMorphOut = await page.evaluate(() => window.__nebulaTravel?.morphProbe?.() ?? null);
      await page.waitForTimeout(1400);
      const tvMorphClean = await page.evaluate(() => ({
        layers: document.querySelectorAll('.lp-lsfly').length,
        hidden: document.querySelectorAll('[data-flyhide]').length,
      }));
      const travelRoamMorph = {
        dir: tvMorphOut?.dir ?? null,
        n: tvMorphOut?.n ?? 0,
        err: tvWorst(tvMorphOut),
        clean: tvMorphClean,
      };
      // 还原默认状态，免影响后续 stageFlyExtra
      await page.evaluate(() => {
        document.querySelector('.sd-panel.sd-right [data-stage-tile="page"]')?.click();
      });
      await page.waitForTimeout(250);
      await pinTg();
      await tab('歌词');
      await page.waitForTimeout(250);
      return { beforeGap, gapOpen, switchInLs, afterClose, travelLsFly, travelRoamMorph, travelGapDots, travelLoadDots };
    })();
    await page.keyboard.press('Control+Shift+M');
    await page.waitForTimeout(300);
    await pickStage('漫游歌词');
    await page.keyboard.press('Control+Shift+M');
  }
  // 主舞台（版面漫游态 / 底部字幕 / 日语假名注音 / 途中切歌）↔ 听音空间一镜到底回归（fe/next-27）
  const stageFlyExtra = await (async () => {
    const worst = (p) => (p && p.err && p.err.length ? Math.max(...p.err.flat().map(Math.abs)) : null);
    const tab = (name) =>
      page.evaluate((n) => [...document.querySelectorAll('.sd-panel.sd-right .seg.wide button')].find((b) => b.textContent === n)?.click(), name);
    const pickRoam = (label) =>
      page.evaluate((lb) => [...document.querySelectorAll('.sd-panel.sd-right [aria-label="平时的歌词"] button')].find((b) => b.textContent === lb)?.click(), label);

    // 1) 版面模式处于漫游态（k = 0）时进出听音空间：不闪版面、星云不误加虚化压暗滤镜、由漫游歌词双向飞入飞回
    await page.keyboard.press('Control+Shift+M');
    await page.waitForTimeout(250);
    await pickStage('版面');
    await page.keyboard.press('Control+Shift+M');
    await page.evaluate(() => window.__nebula.player.seek(3.6));
    await page.mouse.move(620, 320);
    await page.mouse.move(660, 350);
    await page.waitForFunction(() => !document.querySelector('.app[data-lk]'), null, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(180);
    await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
    await page.waitForTimeout(260);
    const prIn = await page.evaluate(() => {
      const p = window.__nebulaRoamFly?.probe() ?? null;
      return {
        pageOp: Number(document.querySelector('.lyric-page')?.style.opacity || 0),
        stageFilter: getComputedStyle(document.querySelector('.stage-3d')).filter,
        n: p ? p.n : 0,
        off: p ? p.off : -1,
        err: p ? p.err : [],
      };
    });
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('.ls-exit')?.click());
    await page.waitForTimeout(260);
    const prOut = await page.evaluate(() => {
      const p = window.__nebulaRoamFly?.probe() ?? null;
      return {
        pageOp: Number(document.querySelector('.lyric-page')?.style.opacity || 0),
        stageFilter: getComputedStyle(document.querySelector('.stage-3d')).filter,
        n: p ? p.n : 0,
        err: p ? p.err : [],
      };
    });
    await page.waitForTimeout(750);
    await page.keyboard.press('Control+Shift+M');
    await page.waitForTimeout(250);
    await pickStage('漫游歌词');
    await page.keyboard.press('Control+Shift+M');

    // 2) 只开底部字幕（平时的歌词 = 底部字幕）：从屏幕底部真实坐标起飞并落回，不堆到屏幕正中心
    await tab('聆听');
    await page.waitForTimeout(180);
    await pickRoam('底部字幕');
    await page.evaluate(() => window.__nebula.player.seek(3.6));
    await page.mouse.move(610, 310);
    await page.mouse.move(650, 340);
    await page.waitForFunction(() => !document.querySelector('.app[data-lk]'), null, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(220);
    await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
    await page.waitForTimeout(260);
    const capIn = await page.evaluate(() => {
      const p = window.__nebulaRoamFly?.probe() ?? null;
      const vh = window.innerHeight || 1;
      const xs = p ? p.starts.map((s) => s.x) : [];
      const ys = p ? p.starts.map((s) => s.y) : [];
      return {
        n: p ? p.n : 0,
        off: p ? p.off : -1,
        err: p ? p.err : [],
        minYRatio: ys.length ? Math.round((Math.min(...ys) / vh) * 1000) / 1000 : 0,
        spanX: xs.length ? Math.round((Math.max(...xs) - Math.min(...xs)) * 10) / 10 : 0,
      };
    });
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('.ls-exit')?.click());
    await page.waitForTimeout(260);
    const capOut = await page.evaluate(() => {
      const p = window.__nebulaRoamFly?.probe() ?? null;
      return { n: p ? p.n : 0, err: p ? p.err : [] };
    });
    await page.waitForTimeout(750);
    await pickRoam('淡淡一句');
    await tab('歌词');
    await page.waitForTimeout(180);

    // 3) 日语假名注音行（.ly-rb 挂在 .u 内）一镜到底匹配与克隆清洗 + 4) 飞行途中切歌零 DOM 残留
    const jaAudio = `data:audio/wav;base64,${makeWav(45).toString('base64')}`;
    await page.evaluate((audio) => {
      const jp = ['君の名前を呼んでいる', '星の海を渡って'];
      const ro = ['kimi no namae wo yonde iru', 'hoshi no umi wo watatte'];
      const fmt = (ms) =>
        `[${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}.${String(Math.floor((ms % 1000) / 10)).padStart(2, '0')}]`;
      const lines = [];
      let yrc = '';
      let romalrc = '';
      for (let i = 0; i < 12; i++) {
        const t = 1000 + i * 3200;
        const text = jp[i % 2];
        const cs = [...text];
        const d = 240;
        lines.push({ timeMs: t, text });
        yrc += `[${t},${cs.length * d + 400}]` + cs.map((c, j) => `(${t + j * d},${j === cs.length - 1 ? d + 400 : d},0)${c}`).join('') + '\n';
        romalrc += `${fmt(t)}${ro[i % 2]}\n`;
      }
      window.nebulaAPI.fetchLyric = async () => ({ ok: true, data: { source: 'netease', lines, yrc, romalrc } });
      const n = window.__nebula;
      const s0 = { ...n.songsData()[0], source: 'netease', sourceId: 'qa-ja-fly', title: '君の名前', audio };
      n.player.playSong(s0, [s0]);
    }, jaAudio);
    await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
    await page.waitForFunction(() => !!document.querySelector('.ls-lyrics .ly-rb'), null, { timeout: 4000 }).catch(() => {});
    await page.evaluate(() => {
      const btn = document.querySelector('.ls-rob');
      if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click();
    });
    await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector('.ls-exit')?.click());
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__nebula.player.seek(1.4));
    await page.mouse.move(630, 330);
    await page.mouse.move(670, 360);
    await page.waitForFunction(() => !document.querySelector('.app[data-lk]'), null, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(220);
    await page.evaluate(() => document.querySelector('.bp-cover[data-np-cover]')?.click());
    await page.waitForTimeout(240);
    const jaFly = await page.evaluate(() => {
      const p = window.__nebulaRoamFly?.probe() ?? null;
      return {
        colRuby: document.querySelectorAll('.ls-col .ly-rb').length,
        flyDirty: document.querySelectorAll('.lp-lsfly .ly-rb, .lp-lsfly .ly-ro, .lp-lsfly .ly-tr, .lp-lsfly .ly-bg').length,
        aliveBefore: document.querySelectorAll('.lp-lsfly').length,
        n: p ? p.n : 0,
        off: p ? p.off : -1,
        err: p ? p.err : [],
      };
    });
    // 飞行尚未结束（240ms < 800ms）时立即切歌：旧歌曲的 .lp-lsfly 与 [data-flyhide] 必须随清理归零
    await page.evaluate((audio) => {
      const n = window.__nebula;
      const s2 = { ...n.songsData()[1], source: 'netease', sourceId: 'qa-switch-clean', title: 'Switch Clean', audio };
      n.player.playSong(s2, [s2]);
    }, jaAudio);
    await page.waitForTimeout(160);
    const midSwitch = await page.evaluate(() => ({
      layers: document.querySelectorAll('.lp-lsfly').length,
      hidden: document.querySelectorAll('[data-flyhide]').length,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(750);

    return {
      pageRoam: {
        inPageOp: prIn.pageOp,
        inFilter: prIn.stageFilter,
        inN: prIn.n,
        inOff: prIn.off,
        inErr: worst(prIn),
        outPageOp: prOut.pageOp,
        outFilter: prOut.stageFilter,
        outN: prOut.n,
        outErr: worst(prOut),
      },
      caption: {
        inN: capIn.n,
        inOff: capIn.off,
        inErr: worst(capIn),
        minYRatio: capIn.minYRatio,
        spanX: capIn.spanX,
        outN: capOut.n,
        outErr: worst(capOut),
      },
      ruby: {
        colRuby: jaFly.colRuby,
        flyDirty: jaFly.flyDirty,
        aliveBefore: jaFly.aliveBefore,
        n: jaFly.n,
        off: jaFly.off,
        err: worst(jaFly),
      },
      midSwitch,
    };
  })();
  log('主舞台 ↔ 听音空间扩展回归（版面漫游态 / 底部字幕 / 日语注音 / 途中切歌）', JSON.stringify(stageFlyExtra));
  const stageFlyExtraOk =
    stageFlyExtra.pageRoam.inPageOp === 0 &&
    stageFlyExtra.pageRoam.inFilter === 'none' &&
    stageFlyExtra.pageRoam.inN > 0 &&
    stageFlyExtra.pageRoam.inOff === 0 &&
    stageFlyExtra.pageRoam.inErr !== null &&
    stageFlyExtra.pageRoam.inErr <= 1.5 &&
    stageFlyExtra.pageRoam.outPageOp === 0 &&
    stageFlyExtra.pageRoam.outFilter === 'none' &&
    stageFlyExtra.pageRoam.outN > 0 &&
    stageFlyExtra.pageRoam.outErr !== null &&
    stageFlyExtra.pageRoam.outErr <= 1.5 &&
    stageFlyExtra.caption.inN >= 5 &&
    stageFlyExtra.caption.inOff === 0 &&
    stageFlyExtra.caption.inErr !== null &&
    stageFlyExtra.caption.inErr <= 1.5 &&
    stageFlyExtra.caption.minYRatio > 0.72 &&
    stageFlyExtra.caption.spanX > 30 &&
    stageFlyExtra.caption.outN >= 5 &&
    stageFlyExtra.caption.outErr !== null &&
    stageFlyExtra.caption.outErr <= 1.5 &&
    stageFlyExtra.ruby.colRuby > 0 &&
    stageFlyExtra.ruby.flyDirty === 0 &&
    stageFlyExtra.ruby.aliveBefore === 1 &&
    stageFlyExtra.ruby.n > 0 &&
    stageFlyExtra.ruby.off === 0 &&
    stageFlyExtra.ruby.err !== null &&
    stageFlyExtra.ruby.err <= 1.5 &&
    stageFlyExtra.midSwitch.layers === 0 &&
    stageFlyExtra.midSwitch.hidden === 0;
  const gapOk = !!gapDots && gapDots.count >= 1 && gapDots.shown && gapDots.ops.some((o) => o > 0.2) && gapDots.shownPages === 0;
  log('版面·间奏三点', JSON.stringify(gapDots));
  log('版面转场·横排逐字飞入（两句之间进入聆听）', JSON.stringify(morphEn));
  const morphPass = morphOk(morphZh) && morphOk(morphEn);
  log('版面·十套大胆版式（英文 / 中文）', JSON.stringify(tplChecks));
  log('版面 ↔ 听音空间一镜到底', JSON.stringify(lsFlyCheck));
  log('版面 ↔ 听音空间防叠加（间奏打开 / 空间内切歌）', JSON.stringify(pageLsLeakCheck));
  const lsFlyOk =
    !!lsFlyCheck && lsFlyCheck.pinned && lsFlyCheck.inVis > 0 && lsFlyCheck.inOff === 0 && lsFlyCheck.inN > 0 && lsFlyCheck.inErr !== null && lsFlyCheck.inErr <= 1.5 && !lsFlyCheck.inDone.layer && lsFlyCheck.inDone.hidden === 0 &&
    lsFlyCheck.outN > 0 && lsFlyCheck.outErr !== null && lsFlyCheck.outErr <= 1.5 && lsFlyCheck.back.pin && !lsFlyCheck.back.layer && lsFlyCheck.back.hidden === 0;
  const pageLsLeakOk =
    !!pageLsLeakCheck &&
    pageLsLeakCheck.beforeGap.pin &&
    pageLsLeakCheck.beforeGap.pageOp >= 0.99 &&
    pageLsLeakCheck.beforeGap.shownPages === 0 &&
    pageLsLeakCheck.gapOpen.lsShown &&
    pageLsLeakCheck.gapOpen.pageOp <= 0.001 &&
    pageLsLeakCheck.switchInLs.lsShown &&
    pageLsLeakCheck.switchInLs.pageOp <= 0.001 &&
    !pageLsLeakCheck.afterClose.lsRoot &&
    pageLsLeakCheck.afterClose.pin &&
    pageLsLeakCheck.afterClose.pageOp >= 0.99 &&
    !pageLsLeakCheck.afterClose.flyLayer &&
    pageLsLeakCheck.afterClose.flyHide === 0 &&
    pageLsLeakCheck.travelLsFly?.inN > 0 &&
    pageLsLeakCheck.travelLsFly.inOff === 0 &&
    pageLsLeakCheck.travelLsFly.inErr !== null &&
    pageLsLeakCheck.travelLsFly.inErr <= 1.5 &&
    pageLsLeakCheck.travelLsFly.inDone.op < 0.05 &&
    !pageLsLeakCheck.travelLsFly.inDone.layer &&
    pageLsLeakCheck.travelLsFly.outN > 0 &&
    pageLsLeakCheck.travelLsFly.outErr !== null &&
    pageLsLeakCheck.travelLsFly.outErr <= 1.5 &&
    pageLsLeakCheck.travelLsFly.outDone.op > 0.9 &&
    !pageLsLeakCheck.travelLsFly.outDone.layer &&
    pageLsLeakCheck.travelLsFly.outDone.hidden === 0 &&
    pageLsLeakCheck.travelRoamMorph?.dir === 'out' &&
    pageLsLeakCheck.travelRoamMorph.n > 0 &&
    pageLsLeakCheck.travelRoamMorph.err !== null &&
    pageLsLeakCheck.travelRoamMorph.err <= 1.5 &&
    pageLsLeakCheck.travelRoamMorph.clean?.layers === 0 &&
    pageLsLeakCheck.travelRoamMorph.clean?.hidden === 0 &&
    pageLsLeakCheck.travelGapDots?.mode === 'interlude' &&
    pageLsLeakCheck.travelGapDots.op > 0.4 &&
    pageLsLeakCheck.travelGapDots.levels?.[0] > 0.2 &&
    pageLsLeakCheck.travelLoadDots?.mode === 'loading' &&
    pageLsLeakCheck.travelLoadDots.op > 0.3;
  // 每套至少在一首歌里用上；用上的页：没有字跑出画幅、不同句子的字最多压住 2px
  const tplOk =
    !!tplChecks.en &&
    !!tplChecks.zh &&
    TPLS.every((id) => [tplChecks.en[id], tplChecks.zh[id]].some((r) => r && typeof r === 'object')) &&
    TPLS.every((id) => [tplChecks.en[id], tplChecks.zh[id]].every((r) => r === 'n/a' || (r && typeof r === 'object' && r.units > 0 && r.out === 0 && r.clash <= 2 && r.bar === 0 && r.no === 0)));

  // #220 播放偏好随重开保留：音量、静音、播放顺序写进 localStorage，刷新后读回
  const prefsSet = await page.evaluate(() => {
    const p = window.__nebula.player;
    p.setVolume(0.37);
    if (!p.getState().muted) p.toggleMute();
    p.setMode('random');
    return JSON.parse(localStorage.getItem('music-nebula.player') || 'null');
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__nebula?.player, null, { timeout: 10000 });
  const prefsBack = await page.evaluate(() => {
    const s = window.__nebula.player.getState();
    return { volume: s.volume, muted: s.muted, mode: s.mode };
  });
  const prefsOk =
    prefsSet?.volume === 0.37 && prefsSet?.muted === true && prefsSet?.mode === 'random' &&
    Math.abs(prefsBack.volume - 0.37) < 0.001 && prefsBack.muted === true && prefsBack.mode === 'random';
  log('播放偏好随重开保留（音量 / 静音 / 顺序）', JSON.stringify({ prefsSet, prefsBack }));

  // ---------- 11) 推荐流转正（#375）：新开上下文，页面脚本运行前注入桌面桥桩（开局就有桥）----------
  // 推荐流（今日推荐 + 星流）不再挂在舞台实验室：有桥启动即自动 recommendSetEnabled(true)，左 Dock 出星流小球；
  // 星流内歌词 / 强调色读本曲封面（--cover-ly-a / --cover-acc），不跟壁纸取色的根节点 --ly-a / --acc
  const recoFails = [];
  const recoCheck = (id, desc, ok, detail) => {
    log(`推荐流转正 ${id} ${desc}`, ok ? 'PASS' : `FAIL ${JSON.stringify(detail ?? null)}`);
    if (!ok) recoFails.push(id);
  };
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await ctx.route(/^https?:\/\/(?:www\.)?soundhelix\.com\//i, (route) => {
      demoAudioServed++;
      return route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
        body: demoAudio,
      });
    });
    await ctx.addInitScript(() => {
      const calls = [];
      window.__qaRecommendCalls = calls;
      const rec = (name, make) => async (...args) => {
        calls.push({ name, args });
        return make(...args);
      };
      const unsupported = () => ({ ok: false, error: 'not-supported' });
      window.nebulaAPI = {
        importPlaylist: async () => ({ ok: true, data: null }),
        importPlaylistId: async () => ({ ok: true, data: null }),
        resolveSong: async (track, quality) => ({
          ok: true,
          data: {
            url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
            quality,
            playable: true,
            fallback: false,
            platform: 'netease',
            sourceId: track.sourceId,
          },
        }),
        songQualities: async () => ({ ok: true, data: [{ level: 'standard', label: '标准' }] }),
        fallbackSong: async () => ({ ok: false, error: 'no' }),
        // 逐字歌词（YRC 格式）：每 3.5 秒一句、每字 300ms
        fetchLyric: async () => {
          const text = '星光落在远方的海面';
          const lines = [];
          let yrc = '';
          for (let i = 0; i < 120; i++) {
            const t = 500 + i * 3500;
            lines.push({ timeMs: t, text });
            yrc += `[${t},${text.length * 300}]` + [...text].map((c, j) => `(${t + j * 300},300,0)${c}`).join('') + '\n';
          }
          return { ok: true, data: { source: 'netease', lines, yrc } };
        },
        fetchComments: async () => ({ ok: false, error: 'no' }),
        loginPlatforms: async () => ({ ok: true, data: [] }),
        loginAccount: async () => ({ ok: true, data: { loggedIn: false } }),
        loginPlaylists: async () => ({ ok: true, data: [] }),
        openLocalDirectory: async () => ({ ok: true, data: { tracks: [] } }),
        recommendEnabled: rec('recommendEnabled', () => ({ ok: true, data: true })),
        recommendSetEnabled: rec('recommendSetEnabled', (v) => ({ ok: true, data: v })),
        recommendConstellation: rec('recommendConstellation', unsupported),
        // 模式选择器用例（A8）才会置 window.__qaFlow：平台推荐流开会话时按模式给一批带前缀的桩曲目；其余用例仍是 unsupported
        recommendFlowOpen: rec('recommendFlowOpen', (source, options) => {
          const flow = window.__qaFlow;
          if (!flow) return unsupported();
          const key = options?.mode === 'scene' ? `scene-${options.scene}` : options?.mode ?? 'default';
          const label = { default: '默认', familiar: '熟悉', explore: '探索' }[key] ?? key;
          const id = `qa-flow-${++flow.n}`;
          flow.queues[id] = [1, 2, 3, 4, 5].map((i) => ({
            id: `netease:${key}-${i}`, title: `${label}曲${i}`, artist: '桩歌手', album: '', cover: '', duration: 200,
            platform: 'netease', sourceId: `${key}-${i}`, originalUrl: '', fallbackUrl: '',
          }));
          return { ok: true, data: { status: 'open', state: { id, source, queue: flow.queues[id].slice(), history: [], status: 'ready', options: options ?? {} } } };
        }),
        recommendFlowPeek: rec('recommendFlowPeek', unsupported),
        recommendFlowFill: rec('recommendFlowFill', unsupported),
        recommendFlowTake: rec('recommendFlowTake', (id) => {
          const queue = window.__qaFlow?.queues[id];
          if (!queue) return unsupported();
          const track = queue.shift() ?? null;
          return { ok: true, data: { track, state: { id, source: 'netease-fm', queue: queue.slice(), history: [], status: queue.length ? 'ready' : 'empty' } } };
        }),
        recommendFlowScenes: rec('recommendFlowScenes', unsupported),
        recommendFlowPlayed: rec('recommendFlowPlayed', () => ({ ok: true, data: true })),
        recommendFlowFeedback: rec('recommendFlowFeedback', () => ({ ok: true, data: true })),
        recommendFlowClose: rec('recommendFlowClose', () => ({ ok: true, data: true })),
        recommendFlowRecent: rec('recommendFlowRecent', () => ({ ok: true, data: [] })),
      };
    });
    const rp = await ctx.newPage();
    rp.on('console', (msg) => {
      if (msg.type() === 'error' && !/Failed to load resource|ERR_|net::|Audio|media/i.test(msg.text())) {
        errors.push(`console(reco): ${msg.text()}`);
      }
    });
    rp.on('pageerror', (err) => errors.push(`pageerror(reco): ${String(err)}`));
    await rp.goto(`${APP_URL}?demo=1`, { waitUntil: 'load' });
    await rp.waitForFunction(() => !!window.__nebula?.player, null, { timeout: 10000 });
    await rp.waitForTimeout(1200);
    const callsOf = (name) => rp.evaluate((n) => window.__qaRecommendCalls.filter((c) => c.name === n).length, name);
    const normColor = (s) => String(s ?? '').replace(/\(\s+/g, '(').replace(/\s*[,/]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const openLeftDock = async () => {
      await rp.mouse.move(4, 420);
      await rp.waitForTimeout(600);
    };

    // A1 不打开实验室，应用自己打开推荐流的门
    const a1 = await rp.evaluate(() => ({
      lab: document.querySelectorAll('.space-lab').length,
      enabledCalls: window.__qaRecommendCalls.filter((c) => c.name === 'recommendSetEnabled').map((c) => c.args[0]),
    }));
    recoCheck('A1', '启动后未开实验室、应用自行调用 recommendSetEnabled(true)', a1.lab === 0 && a1.enabledCalls.includes(true), a1);

    // A2 左 Dock 第 3 颗星流小球
    await openLeftDock();
    const orb = rp.locator('.sd-rail.sd-left .sd-orb-stage');
    const a2 = await rp.evaluate(() => {
      const orbs = [...document.querySelectorAll('.sd-rail.sd-left .sd-orb')];
      const idx = orbs.findIndex((o) => o.classList.contains('sd-orb-stage'));
      return {
        n: orbs.length,
        idx,
        stage: orbs.filter((o) => o.classList.contains('sd-orb-stage')).length,
        label: orbs[idx]?.getAttribute('aria-label') || '',
      };
    });
    recoCheck('A2', '左 Dock 第 3 颗为星流小球（进入星流）', a2.stage === 1 && a2.idx === 2 && a2.label === '进入星流', a2);

    // A3 实验室面板：没有「推荐流」「门厅」开关（两者都已转正，#375 / #377）
    await rp.keyboard.press('Control+Shift+KeyM');
    const labOpened = await rp.waitForSelector('.space-lab', { state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
    const a3 = await rp.evaluate(() => {
      const rows = [...document.querySelectorAll('.space-lab .sl-tg')].map((b) => (b.textContent || '').trim());
      return { rows, reco: rows.some((t) => t === '推荐流' || /推荐流/.test(t)), foyer: rows.some((t) => /门厅/.test(t)) };
    });
    recoCheck('A3', '实验室无「推荐流」「门厅」开关', labOpened && !a3.reco && !a3.foyer, { labOpened, ...a3 });
    await rp.keyboard.press('Control+Shift+KeyM');
    await rp.waitForSelector('.space-lab', { state: 'detached', timeout: 3000 }).catch(() => {});
    await rp.waitForTimeout(300);

    // A4 有已载入歌单：点小球进星流，不走平台推荐流远程会话
    await openLeftDock();
    await orb.click();
    const flowShown = await rp.waitForSelector('.flow-stage', { state: 'visible', timeout: 6000 }).then(() => true).catch(() => false);
    await rp.waitForTimeout(800);
    const a4 = await rp.evaluate(() => ({
      flow: document.querySelector('.app[data-flow]') !== null,
      openCalls: window.__qaRecommendCalls.filter((c) => c.name === 'recommendFlowOpen').length,
    }));
    recoCheck('A4', '进星流：data-flow + .flow-stage 可见且未调用 recommendFlowOpen', flowShown && a4.flow && a4.openCalls === 0, { flowShown, ...a4 });

    // A5 取色解耦：模拟壁纸模式（根节点 --ly-a / --acc 是壁纸色，--cover-* 是本曲封面色）
    // 先换成有 sourceId 的曲目，歌词桩才会被拉取、星流歌词层才会渲染
    await rp.evaluate(() => {
      const demo = window.__nebula.songsData()[0];
      const track = { ...demo, source: 'netease', sourceId: '123456', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' };
      window.__nebula.player.playSong(track, [track]);
    });
    const lyricsShown = await rp.waitForSelector('.flow-lyrics-stage', { state: 'attached', timeout: 6000 }).then(() => true).catch(() => false);
    const a5 = await rp.evaluate(() => {
      const root = document.documentElement;
      root.style.setProperty('--ly-a', 'rgb(200 120 40)');
      root.style.setProperty('--acc', 'rgb(200 120 40)');
      root.style.setProperty('--cover-ly-a', 'rgb(40 120 200)');
      root.style.setProperty('--cover-acc', 'rgb(40 120 200)');
      const read = (el, name) => (el ? getComputedStyle(el).getPropertyValue(name) : null);
      const stage = document.querySelector('.flow-stage');
      const app = document.querySelector('.app');
      const lyr = document.querySelector('.flow-lyrics-stage');
      return {
        stageLyA: read(stage, '--ly-a'),
        stageAcc: read(stage, '--acc'),
        appLyA: read(app, '--ly-a'),
        appAcc: read(app, '--acc'),
        lcA: read(lyr, '--lc-a'),
      };
    });
    const blue = 'rgb(40 120 200)';
    const orange = 'rgb(200 120 40)';
    recoCheck(
      'A5',
      '星流内 --ly-a / --acc 取封面色，.app 仍是壁纸色',
      normColor(a5.stageLyA) === blue && normColor(a5.stageAcc) === blue && normColor(a5.appLyA) === orange && normColor(a5.appAcc) === orange,
      a5,
    );
    if (lyricsShown) {
      recoCheck('A5b', '星流歌词层 --lc-a 取封面色', normColor(a5.lcA) === blue, a5);
    } else {
      log('推荐流转正 A5b 星流歌词层 --lc-a', 'SKIP（.flow-lyrics-stage 未渲染）');
    }

    // A7（#376）听音空间 / 版面 / 穿行的根节点同样改读本曲那组颜色；.app（主舞台）仍是壁纸色
    const a7 = await rp.evaluate(() => {
      const root = document.documentElement;
      const pairs = { '--ly-a': '--cover-ly-a', '--acc': '--cover-acc', '--e1': '--cover-e1', '--e2': '--cover-e2', '--ebase': '--cover-ebase' };
      for (const [env, cover] of Object.entries(pairs)) {
        root.style.setProperty(env, 'rgb(200 120 40)');
        root.style.setProperty(cover, 'rgb(40 120 200)');
      }
      const app = document.querySelector('.app');
      const out = {};
      for (const cls of ['ls-root', 'lyric-page', 'travel-stage']) {
        const el = document.createElement('div');
        el.className = cls;
        el.style.display = 'none';
        app.appendChild(el);
        const cs = getComputedStyle(el);
        out[cls] = Object.keys(pairs).map((k) => cs.getPropertyValue(k));
        el.remove();
      }
      out.app = Object.keys(pairs).map((k) => getComputedStyle(app).getPropertyValue(k));
      return out;
    });
    const allAre = (list, c) => Array.isArray(list) && list.every((v) => normColor(v) === c);
    recoCheck(
      'A7',
      '听音空间 / 版面 / 穿行根节点取封面色，.app 仍是壁纸色',
      allAre(a7['ls-root'], blue) && allAre(a7['lyric-page'], blue) && allAre(a7['travel-stage'], blue) && allAre(a7.app, orange),
      a7,
    );

    // A6 再点小球（回到星云）退回主舞台
    await openLeftDock();
    const a6Label = await rp.locator('.sd-rail.sd-left .sd-orb-stage').getAttribute('aria-label');
    await rp.locator('.sd-rail.sd-left .sd-orb-stage').click();
    await rp.waitForFunction(() => document.querySelector('.app[data-flow]') === null, null, { timeout: 4000 }).catch(() => {});
    const a6 = await rp.evaluate(() => ({ flow: document.querySelector('.app[data-flow]') !== null }));
    recoCheck('A6', '点「回到星云」退回主舞台（data-flow 消失）', a6Label === '回到星云' && !a6.flow, { a6Label, ...a6 });

    // A8 星流来源弹层的「模式 / 场景」选择器（网易云私人 FM）：模式行只在当前来源下面；点「熟悉」用带 mode 的请求重开会话，
    // 当前曲不被换掉、胶囊标签带上「· 熟悉」，下一首来自新模式；空格在模式按钮上是选择而不是播放 / 暂停；场景区按组展开、选中生效、几何不出画面；选择记入本地偏好
    await rp.evaluate(() => { window.__qaFlow = { n: 0, queues: {} }; });
    await openLeftDock();
    await orb.click();
    await rp.waitForSelector('.flow-stage', { state: 'visible', timeout: 6000 }).catch(() => {});
    await rp.waitForTimeout(500);
    await rp.locator('.flow-source-btn').click();
    await rp.locator('.flow-source-item', { hasText: '网易云私人 FM' }).click();
    const a8Title = () => rp.evaluate(() => document.querySelector('.flow-current h2')?.textContent ?? '');
    const a8Label = () => rp.evaluate(() => document.querySelector('.flow-source-label')?.textContent ?? '');
    const a8Song = () => rp.evaluate(() => { const s = window.__nebula.player.getState(); return { id: s.song?.id ?? null, playing: !!s.playing }; });
    const a8Opens = () => rp.evaluate(() => window.__qaRecommendCalls.filter((c) => c.name === 'recommendFlowOpen').map((c) => c.args[1] ?? null));
    await rp.waitForFunction(() => /默认曲1/.test(document.querySelector('.flow-current h2')?.textContent ?? ''), null, { timeout: 6000 }).catch(() => {});
    const before = { title: await a8Title(), song: await a8Song(), label: await a8Label() };
    await rp.locator('.flow-source-btn').click();
    const modes = await rp.evaluate(() => {
      const row = document.querySelector('.flow-source-pop .flow-mode-row');
      const prev = row?.previousElementSibling;
      return {
        rows: document.querySelectorAll('.flow-mode-row').length,
        words: [...(row?.querySelectorAll('.flow-mode') ?? [])].map((b) => (b.textContent || '').trim()),
        on: [...(row?.querySelectorAll('.flow-mode.is-on') ?? [])].map((b) => (b.textContent || '').trim()),
        underActive: !!prev?.classList.contains('is-current') && /网易云私人 FM/.test(prev?.textContent ?? ''),
        sceneArea: document.querySelectorAll('.flow-scene-area').length,
      };
    });
    await rp.locator('.flow-mode', { hasText: '熟悉' }).click();
    await rp.waitForFunction(() => /· 熟悉/.test(document.querySelector('.flow-source-label')?.textContent ?? ''), null, { timeout: 6000 }).catch(() => {});
    await rp.waitForTimeout(400);
    const familiar = { title: await a8Title(), song: await a8Song(), label: await a8Label(), opens: await a8Opens() };
    const familiarOn = await rp.evaluate(() => [...document.querySelectorAll('.flow-mode.is-on')].map((b) => (b.textContent || '').trim()));
    // 空格：在模式按钮上是「选择」，不切播放 / 暂停
    const spaceBefore = await a8Song();
    await rp.locator('.flow-mode', { hasText: '探索' }).focus();
    await rp.keyboard.press('Space');
    await rp.waitForFunction(() => /· 探索/.test(document.querySelector('.flow-source-label')?.textContent ?? ''), null, { timeout: 6000 }).catch(() => {});
    await rp.waitForTimeout(300);
    const space = { label: await a8Label(), song: await a8Song(), opens: await a8Opens(), title: await a8Title() };
    // 场景区：点「场景」展开，按组排开；选一个即生效，几何都在画面内
    await rp.locator('.flow-mode', { hasText: '场景' }).click();
    await rp.waitForSelector('.flow-scene-area', { state: 'visible', timeout: 3000 }).catch(() => {});
    const scenes = await rp.evaluate(() => {
      const area = document.querySelector('.flow-scene-area');
      const pop = document.querySelector('.flow-source-pop');
      const r = (el) => { const b = el?.getBoundingClientRect(); return b ? { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) } : null; };
      return {
        groups: [...(area?.querySelectorAll('.flow-scene-group-name') ?? [])].map((n) => n.textContent),
        words: area?.querySelectorAll('.flow-scene').length ?? 0,
        scrolls: !!area && area.scrollHeight > area.clientHeight,
        pop: r(pop), area: r(area), vw: innerWidth, vh: innerHeight,
        exit: r(document.querySelector('.flow-exit')),
      };
    });
    await rp.locator('.flow-scene', { hasText: '专注' }).click();
    await rp.waitForFunction(() => /· 专注/.test(document.querySelector('.flow-source-label')?.textContent ?? ''), null, { timeout: 6000 }).catch(() => {});
    await rp.waitForTimeout(300);
    const scene = { label: await a8Label(), opens: await a8Opens(), on: await rp.evaluate(() => [...document.querySelectorAll('.flow-scene.is-on')].map((b) => b.textContent)) };
    await rp.locator('.flow-mode', { hasText: '场景' }).click();
    const collapsed = await rp.evaluate(() => document.querySelectorAll('.flow-scene-area').length);
    const prefs = await rp.evaluate(() => localStorage.getItem('music-nebula.flow-modes'));
    await rp.keyboard.press('Escape');
    await rp.locator('button[aria-label="星流下一首"]').click();
    await rp.waitForFunction(() => /scene-FOCUS曲1/.test(document.querySelector('.flow-current h2')?.textContent ?? ''), null, { timeout: 6000 }).catch(() => {});
    const next = await a8Title();
    const inView = (b) => !!b && b.l >= 0 && b.t >= 0 && b.r <= scenes.vw && b.b <= scenes.vh;
    const a8Checks = {
      start: before.title === '默认曲1' && before.label === '网易云私人 FM',
      row: modes.rows === 1 && modes.underActive && modes.sceneArea === 0 && JSON.stringify(modes.words) === JSON.stringify(['推荐', '熟悉', '探索', '场景']) && JSON.stringify(modes.on) === JSON.stringify(['推荐']),
      familiar: familiar.opens.length === 2 && JSON.stringify(familiar.opens[0]) === '{}' && JSON.stringify(familiar.opens[1]) === JSON.stringify({ mode: 'familiar' }) &&
        familiar.title === before.title && familiar.song.id === before.song.id && familiar.label === '网易云私人 FM · 熟悉' && JSON.stringify(familiarOn) === JSON.stringify(['熟悉']),
      space: space.opens.length === 3 && JSON.stringify(space.opens[2]) === JSON.stringify({ mode: 'explore' }) && space.label === '网易云私人 FM · 探索' &&
        space.song.id === spaceBefore.id && space.song.playing === spaceBefore.playing && space.title === before.title,
      scenes: JSON.stringify(scenes.groups) === JSON.stringify(['心情', '活动', '曲风', '语种']) && scenes.words === 42 && scenes.scrolls &&
        inView(scenes.pop) && inView(scenes.area) && scenes.pop.t > scenes.exit.b,
      scene: scene.opens.length === 4 && JSON.stringify(scene.opens[3]) === JSON.stringify({ mode: 'scene', scene: 'FOCUS' }) && scene.label === '网易云私人 FM · 专注' &&
        JSON.stringify(scene.on) === JSON.stringify(['专注']) && collapsed === 0,
      prefs: (() => { try { const p = JSON.parse(prefs); return p['netease-fm']?.mode === 'scene' && p['netease-fm']?.scene === 'FOCUS' && p['netease-fm']?.sceneName === '专注'; } catch { return false; } })(),
      next: /scene-FOCUS曲1/.test(next),
    };
    recoCheck(
      'A8',
      '星流弹层模式 / 场景选择器：模式行只在当前来源下；点「熟悉」带 mode 重开且当前曲不换、胶囊带「· 熟悉」；空格选中；场景区按组展开、几何在画面内、选中生效并记入偏好',
      Object.values(a8Checks).every(Boolean),
      { a8Checks, before, modes, familiar, space, scenes, scene, collapsed, prefs, next },
    );
    await ctx.close();
  }

  log('演示音频由本地 WAV 代替的次数(应≥1)', demoAudioServed);
  log('控制台错误数', errors.length);
  if (errors.length) console.log(errors.join('\n'));

  await browser.close();

  const failed =
    recoFails.length > 0 ||
    !noBridgeOrbOk ||
    !prefsOk ||
    !romanOk ||
    !lyricVerOk ||
    !lapseOk ||
    !bigCoverOk ||
    !listenOk ||
    !spaceOk ||
    !lsLayoutOk ||
    stats.total !== 1000 ||
    stats.mounted > MAX_MOUNT ||
    stats.onScreen < 15 ||
    stats.onScreen > MAX_MOUNT ||
    !stats.bounded ||
    !stats.canvas ||
    // 透镜景深：中心的卡片更大、层叠更高；新星云不用模糊滤镜
    nearest.scale - farthest.scale < 0.05 ||
    nearest.z <= farthest.z ||
    stats.blurred > 0 ||
    idleFrameMs > 150 ||
    !hoverState ||
    hoverDeg === null ||
    Math.abs(hoverDeg) > 1 ||
    hoverBlur !== 0 ||
    hoverState.z !== '10000' ||
    hoverState.scale <= hoverTarget.baseScale ||
    beforeDrag.pan.x === afterDrag.pan.x ||
    zoomFloor1 < ZOOM_FLOOR ||
    Math.abs(zoomFloor2 - zoomFloor1) > 0.002 ||
    !inPeriod(wrapA.pan) ||
    wrapA.pan.x < period / 2 ||
    !inPeriod(afterWheel.pan) ||
    wrapA.mounted === 0 ||
    afterWheel.mounted === 0 ||
    importTotal !== 16 ||
    mountedAfterImport < 10 ||
    !playState1.title ||
    !playState1.playing ||
    idAfterNext === idBefore ||
    skippedTo !== 1 ||
    failedCount < 1 ||
    !failedRecovered ||
    qualityItems < 3 ||
    !qualityState.quality ||
    !qualityState.switched ||
    !emptyOk ||
    !foyerFirstOk ||
    !edgeHideOk ||
    !panelStays ||
    !shuffleOk ||
    !insertOk ||
    !restorePlay ||
    !seekOk ||
    !volOk ||
    !volUiOk ||
    !z1Ok ||
    !shapeOk ||
    !pageOk ||
    !travelOk ||
    !gapOk ||
    !morphPass ||
    !tplOk ||
    !lsFlyOk ||
    !pageLsLeakOk ||
    !stageFlyExtraOk ||
    !pinOk ||
    !capHazeOk ||
    !idleOk ||
    !hideOk ||
    !spaceKeyOk ||
    !setOk ||
    !progSmoothOk ||
    !barLayoutOk ||
    !barNewOk ||
    !localOk.title ||
    !localOk.source ||
    !localOk.audio ||
    demoAudioServed < 1 ||
    errors.length > 0;

  const diagnostics = {
    recommendGate: recoFails.length > 0 ? recoFails.join('/') : false,
    noBridgeOrb: !noBridgeOrbOk,
    listenSpace: !listenOk,
    listenLayout: !lsLayoutOk,
    stageNebula: !spaceOk,
    total: stats.total !== 1000,
    mounted: stats.mounted > MAX_MOUNT,
    onScreen: stats.onScreen < 15 || stats.onScreen > MAX_MOUNT,
    stageStructure: !stats.bounded || !stats.canvas,
    lensScale: nearest.scale - farthest.scale < 0.05,
    lensZ: nearest.z <= farthest.z,
    noBlur: stats.blurred > 0,
    idleMs: idleFrameMs > 150,
    hover:
      !hoverState ||
      hoverDeg === null ||
      Math.abs(hoverDeg) > 1 ||
      hoverBlur !== 0 ||
      hoverState.z !== '10000' ||
      hoverState.scale <= hoverTarget.baseScale,
    drag: beforeDrag.pan.x === afterDrag.pan.x,
    zoomFloor: zoomFloor1 < ZOOM_FLOOR || Math.abs(zoomFloor2 - zoomFloor1) > 0.002,
    wrapTorus:
      !inPeriod(wrapA.pan) || wrapA.pan.x < period / 2 || !inPeriod(afterWheel.pan) || wrapA.mounted === 0 || afterWheel.mounted === 0,
    importOk: importTotal !== 16 || mountedAfterImport < 10,
    play: !playState1.title || !playState1.playing,
    nav: idAfterNext === idBefore,
    skip: skippedTo !== 1,
    failedCard: failedCount < 1,
    failedRecover: !failedRecovered,
    qualityMenu: qualityItems < 3 || !qualityState.quality || !qualityState.switched,
    authLapse: !lapseOk,
    bigCover: !bigCoverOk,
    roman: !romanOk,
    lyricVersions: !lyricVerOk,
    firstRunEmpty: !emptyOk,
    firstRunFoyer: !foyerFirstOk,
    edgeHide: !edgeHideOk,
    panelStays: !panelStays,
    shuffle: !shuffleOk,
    insertNext: !insertOk,
    restorePlay: !restorePlay,
    seek: !seekOk,
    volHover: !volOk,
    volSlider: !volUiOk,
    z1Words: !z1Ok,
    lyricShape: !shapeOk,
    lyricPage: !pageOk,
    travelStage: !travelOk,
    pageGapDots: !gapOk,
    pageMorph: !morphPass,
    pageTemplates: !tplOk,
    pageToListen: !lsFlyOk,
    pageLsLeak: !pageLsLeakOk,
    stageFlyExtra: !stageFlyExtraOk,
    listenPin: !pinOk,
    captionHaze: !capHazeOk,
    idleInPanel: !idleOk,
    hideStillListens: !hideOk,
    spaceKey: !spaceKeyOk,
    settingsLayout: !setOk,
    progressSmooth: !progSmoothOk,
    barLayout: !barLayoutOk,
    barSpec: !barNewOk,
    localImport: !localOk.title || !localOk.source || !localOk.audio,
    localDemoAudio: demoAudioServed < 1,
    consoleErrors: errors.length > 0,
  };
  const bad = Object.entries(diagnostics).filter(([, v]) => v);
  if (bad.length) {
    console.log('[QA] 未通过项:', bad.map(([k]) => k).join(', '));
  }

  if (failed) {
    console.error('[QA] 存在未通过项');
    process.exit(1);
  }
  console.log('[QA] 全部通过 ✔');
}

main().catch((err) => {
  console.error('[QA] 失败:', err);
  process.exit(1);
});
