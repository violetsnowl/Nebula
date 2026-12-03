// 天琴 / Lyrae 应用图标导出：build/icon-src/ → build/icon.ico、icon.icns、icon.png
// 用法：node scripts/export-icons.mjs
//   icon-src/win.svg、mac.svg：1024 光学母版（≥64px 用它）
//   icon-src/small/<win|mac>-<16|24|32|48>.svg：逐像素重绘（≤48px 用它）
// 只依赖开发依赖 playwright-core 和本机 Chrome（NEBULA_CHROME 可覆盖路径）。
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { chrome } = require('./qa-env.cjs');

const buildDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'build');
const srcDir = join(buildDir, 'icon-src');
const dataUrl = (p) => 'data:image/svg+xml;base64,' + readFileSync(p).toString('base64');
const source = (kind, n) => {
  const small = join(srcDir, 'small', `${kind}-${n}.svg`);
  return n <= 48 && existsSync(small) ? dataUrl(small) : dataUrl(join(srcDir, `${kind}.svg`));
};

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setContent('<body></body>');
async function png(kind, n) {
  const b64 = await page.evaluate(async ([s, size]) => {
    const img = new Image();
    await new Promise((r) => { img.onload = r; img.src = s; });
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').drawImage(img, 0, 0, size, size);
    return c.toDataURL('image/png').split(',')[1];
  }, [source(kind, n), n]);
  return Buffer.from(b64, 'base64');
}

// ICO：PNG 压缩条目（Windows Vista 起支持）
function ico(entries) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach(([n, buf], i) => {
    const o = i * 16;
    dir.writeUInt8(n >= 256 ? 0 : n, o);
    dir.writeUInt8(n >= 256 ? 0 : n, o + 1);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(buf.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += buf.length;
  });
  return Buffer.concat([head, dir, ...entries.map((e) => e[1])]);
}

// ICNS：PNG 条目
function icns(entries) {
  const parts = entries.map(([type, buf]) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, 'ascii');
    h.writeUInt32BE(buf.length + 8, 4);
    return Buffer.concat([h, buf]);
  });
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'ascii');
  h.writeUInt32BE(8 + parts.reduce((a, b) => a + b.length, 0), 4);
  return Buffer.concat([h, ...parts]);
}

mkdirSync(buildDir, { recursive: true });
const win = {}, mac = {};
for (const n of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  win[n] = await png('win', n);
  mac[n] = await png('mac', n);
}
writeFileSync(join(buildDir, 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256].map((n) => [n, win[n]])));
writeFileSync(join(buildDir, 'icon.icns'), icns([
  ['icp4', mac[16]], ['icp5', mac[32]], ['icp6', mac[64]], ['ic07', mac[128]], ['ic08', mac[256]],
  ['ic09', mac[512]], ['ic10', mac[1024]], ['ic11', mac[32]], ['ic12', mac[64]], ['ic13', mac[256]], ['ic14', mac[512]],
]));
writeFileSync(join(buildDir, 'icon.png'), win[1024]);
await browser.close();
console.log('图标已导出到', buildDir);
