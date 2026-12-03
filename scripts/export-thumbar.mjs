// 任务栏缩略图按钮的图标（U4）：build/thumbar/{prev,play,pause,next}.png（16×16）和 @2x（32×32）
// 用法：node scripts/export-thumbar.mjs
// 图形就是播放条里那四个控制图标（src/components/player/icons.tsx，24 网格、圆角实心形），白色，
// 再描一圈 1.7 线宽的圆头圆角白线（§9.6 全局图标的线宽和端点），缩到 16。禁用态不另画，由系统按 disabled 标记灰化。
// 只依赖开发依赖 playwright-core 和本机 Chrome（NEBULA_CHROME 可覆盖路径），渲染办法同 export-icons.mjs。
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { chrome } = require('./qa-env.cjs');

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'thumbar');
const wrap = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#fff" stroke="#fff" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
// 与 player/icons.tsx 的几何一致（同一套圆角实心形）
const GLYPHS = {
  prev: wrap('<rect x="5.6" y="5.6" width="2" height="12.8" rx="1"/><path d="M17.5 6.2v11.6a.7.7 0 0 1-1.1.6L8.6 12.6a.7.7 0 0 1 0-1.2l7.8-5.8a.7.7 0 0 1 1.1.6z"/>'),
  next: wrap('<rect x="16.4" y="5.6" width="2" height="12.8" rx="1"/><path d="M6.5 6.2v11.6a.7.7 0 0 0 1.1.6l7.8-5.8a.7.7 0 0 0 0-1.2L7.6 5.6a.7.7 0 0 0-1.1.6z"/>'),
  play: wrap('<path d="M8.6 5.6v12.8a.6.6 0 0 0 .9.5l10.2-6.4a.6.6 0 0 0 0-1L9.5 5.1a.6.6 0 0 0-.9.5z"/>'),
  pause: wrap('<rect x="6.5" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.2"/>'),
};

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setContent('<body></body>');
mkdirSync(outDir, { recursive: true });
for (const [name, svg] of Object.entries(GLYPHS)) {
  for (const [suffix, size] of [['', 16], ['@2x', 32]]) {
    const b64 = await page.evaluate(async ([s, n]) => {
      const img = new Image();
      await new Promise((r) => { img.onload = r; img.src = 'data:image/svg+xml;base64,' + btoa(s); });
      const c = document.createElement('canvas');
      c.width = c.height = n;
      c.getContext('2d').drawImage(img, 0, 0, n, n);
      return c.toDataURL('image/png').split(',')[1];
    }, [svg, size]);
    writeFileSync(join(outDir, `${name}${suffix}.png`), Buffer.from(b64, 'base64'));
  }
}
await browser.close();
console.log('已写出', outDir);
