/* 场景壁纸高清静帧回归：pkg / 散文件两种来源，recipe 坐标换算与跳过规则，.tex 解码（RGBA / DXT1 / DXT5 / R8 / RG88 / 内嵌 PNG / LZ4 / 视频） */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { WallpaperScene, lz4BlockDecompress, encodePngRgba } = require('../dist-main/index.cjs');

// ───────── 造样本的小工具 ─────────

const i32 = (...vals) => {
  const b = Buffer.alloc(vals.length * 4);
  vals.forEach((v, i) => b.writeInt32LE(v, i * 4));
  return b;
};
const cstr = (s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.from([0])]);

/** 拼一个 .tex：mip 是第 0 级；version 1..4。 */
function makeTex({ version = 3, format = 0, flags = 0, texW, texH, imgW, imgH, freeImage = -1, video = false, lz4 = false, decompressed = 0, mipW, mipH, data }) {
  const parts = [cstr('TEXV0005'), cstr('TEXI0001'), i32(format, flags, texW, texH, imgW, imgH, 0), cstr(`TEXB000${version}`), i32(1)];
  if (version >= 3) parts.push(i32(freeImage));
  if (version >= 4) parts.push(i32(video ? 1 : 0));
  parts.push(i32(1)); // mipmapCount
  if (version === 1) parts.push(i32(mipW ?? texW, mipH ?? texH, data.length));
  else parts.push(i32(mipW ?? texW, mipH ?? texH, lz4 ? 1 : 0, decompressed, data.length));
  parts.push(data);
  return Buffer.concat(parts);
}

/** 只有字面量的 LZ4 块。 */
function lz4Literal(raw) {
  const n = raw.length;
  const head = [Math.min(n, 15) << 4];
  if (n >= 15) {
    let rest = n - 15;
    while (rest >= 255) {
      head.push(255);
      rest -= 255;
    }
    head.push(rest);
  }
  return Buffer.concat([Buffer.from(head), raw]);
}

/** 最小 PNG 解码（只认 8 位 RGBA、filter 0，足够解 encodePngRgba 的输出）。 */
function decodePng(png) {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString('latin1', pos + 4, pos + 8);
    const body = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      assert.equal(body[8], 8);
      assert.equal(body[9], 6);
    } else if (type === 'IDAT') idat.push(body);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * (width * 4 + 1)], 0);
    raw.copy(rgba, y * width * 4, y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1));
  }
  return { width, height, rgba };
}
const px = (img, x, y) => [...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

// ───────── 0. 编码器 / LZ4 单元 ─────────

{
  const img = decodePng(encodePngRgba(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), 2, 2));
  assert.equal(img.width, 2);
  assert.deepEqual(px(img, 1, 1), [13, 14, 15, 16]);
  // 字面量 4 个 + 重叠匹配（偏移 4、长度 12）+ 结尾字面量 1 个
  const block = Buffer.concat([Buffer.from([0x48]), Buffer.from('ABCD'), Buffer.from([4, 0]), Buffer.from([0x10]), Buffer.from('E')]);
  assert.equal(lz4BlockDecompress(block, 17).toString(), 'ABCD'.repeat(4) + 'E');
  assert.throws(() => lz4BlockDecompress(block, 18));
  assert.throws(() => lz4BlockDecompress(Buffer.from([0x40, 0x41]), 4));
  // 长字面量（>= 15 要扩展字节）
  const long = Buffer.alloc(300, 7);
  assert.deepEqual(lz4BlockDecompress(lz4Literal(long), 300), long);
}

// ───────── 1. 贴图样本 ─────────

const rgbaPattern = (w, h) => {
  const b = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) b.set([x * 10, y * 10, 200, 255 - x], (y * w + x) * 4);
  }
  return b;
};

// RGBA8888：8x8 补边，真实 4x4
const texRgba = makeTex({ format: 0, texW: 8, texH: 8, imgW: 4, imgH: 4, data: rgbaPattern(8, 8) });

// DXT1：8x8 补边，真实 6x5；四个块分别取色 0 / 1 / 2 / 3
const dxtBlock = (c0, c1, idx) => {
  const b = Buffer.alloc(8);
  b.writeUInt16LE(c0, 0);
  b.writeUInt16LE(c1, 2);
  b.writeUInt32LE(idx, 4);
  return b;
};
const texDxt1 = makeTex({
  format: 7,
  texW: 8,
  texH: 8,
  imgW: 6,
  imgH: 5,
  data: Buffer.concat([dxtBlock(0xf800, 0x001f, 0), dxtBlock(0xf800, 0x001f, 0x55555555), dxtBlock(0xf800, 0x001f, 0xaaaaaaaa), dxtBlock(0xf800, 0x001f, 0xffffffff)]),
});

// DXT5：4x4，alpha 两端点 200 / 40；3 位索引全 1 -> a1 = 40，左上角像素改成索引 7 -> (1×200 + 6×40) / 7 = 62；颜色块全取 color0（红）
const dxt5Alpha = (() => {
  let v = 0n;
  for (let i = 0n; i < 16n; i += 1n) v |= (i === 0n ? 7n : 1n) << (3n * i);
  const b = Buffer.alloc(6);
  for (let i = 0; i < 6; i += 1) b[i] = Number((v >> BigInt(8 * i)) & 0xffn);
  return b;
})();
const texDxt5 = makeTex({
  format: 4,
  texW: 4,
  texH: 4,
  imgW: 4,
  imgH: 4,
  data: Buffer.concat([Buffer.from([200, 40]), dxt5Alpha, dxtBlock(0xf800, 0x001f, 0)]),
});

// R8：2x2 灰度；RG88：2x1
const texR8 = makeTex({ format: 9, texW: 2, texH: 2, imgW: 2, imgH: 2, data: Buffer.from([0, 64, 128, 255]) });
const texRg88 = makeTex({ format: 8, texW: 2, texH: 1, imgW: 2, imgH: 1, data: Buffer.from([10, 20, 30, 40]) });

// 内嵌 PNG（TEXB0003，freeImageFormat = 13）与内嵌 JPEG 头（freeImageFormat = 2，字节原样返回）
const embeddedPng = encodePngRgba(Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 9, 9, 128, 1, 2, 3, 4, 5, 6, 7, 8]), 3, 2);
const texPng = makeTex({ format: 0, texW: 4, texH: 2, imgW: 3, imgH: 2, freeImage: 13, data: embeddedPng });
const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const texJpg = makeTex({ version: 4, format: 0, texW: 8, texH: 8, imgW: 6, imgH: 6, freeImage: 2, data: fakeJpeg });

// LZ4 压缩的 RGBA（版本 2 的 mipmap 头）
const lz4Raw = rgbaPattern(4, 4);
const texLz4 = makeTex({ version: 2, format: 0, texW: 4, texH: 4, imgW: 4, imgH: 4, lz4: true, decompressed: lz4Raw.length, data: lz4Literal(lz4Raw) });

// 视频贴图（版本 4 的 mp4 标记）与 TEXB0003 里直接塞 mp4
const texVideo4 = makeTex({ version: 4, format: 0, texW: 16, texH: 16, imgW: 16, imgH: 16, video: true, data: Buffer.alloc(32) });
const texVideo3 = makeTex({ version: 3, format: 0, texW: 16, texH: 16, imgW: 16, imgH: 16, data: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(24)]) });

// 版本 1 的 mipmap 头
const texV1 = makeTex({ version: 1, format: 9, texW: 2, texH: 1, imgW: 2, imgH: 1, data: Buffer.from([5, 6]) });

// ───────── 2. 场景样本 ─────────

const matJson = (tex, blending = 'translucent') => JSON.stringify({ passes: [{ blending, shader: 'genericimage2', textures: [tex] }] });
const modelJson = (mat, extra = {}) => JSON.stringify({ material: `materials/${mat}.json`, ...extra });

const sceneJson = JSON.stringify({
  general: { clearcolor: '0.5 0 1', orthogonalprojection: { width: 200, height: 100 } },
  objects: [
    // 1. 基本换算：中心 (50,20) -> y 向下 80；size × scale = 20x20；z 轴弧度 0.5 -> 顺时针 -0.5；alpha 取绑定值
    { id: 1, image: 'models/rgba.json', origin: '50 20 0', scale: '2 2 1', size: '10 10', alpha: { user: 'a', value: 0.5 }, angles: '0 0 0.5', visible: true },
    // 2. 绑定属性写法、缺 size 用贴图尺寸、加法混合
    { id: 2, image: 'models/dxt1.json', origin: { value: '10 90 0', user: 'o' }, scale: { value: '1 1 1' }, visible: { value: true, user: 'v' } },
    // 3. 内嵌 PNG
    { id: 3, image: 'models/png.json', origin: '150 50 0', size: '30 20' },
    // 4. LZ4
    { id: 4, image: 'models/lz4.json', origin: '20 20 0' },
    // 以下全部应被跳过
    { id: 5, image: 'models/rgba.json', origin: '0 0 0', visible: { value: false, user: 'hide' } },
    { id: 6, particle: 'particles/x.json', origin: '0 0 0' },
    { id: 7, image: 'models/fullscreen.json', origin: '0 0 0' },
    { id: 8, image: 'models/rt.json', origin: '0 0 0' },
    { id: 9, image: 'models/missing.json', origin: '0 0 0' },
    { id: 20, model: 'models/3d.mdl', origin: '0 0 0' },
    { id: 21, image: 'models/passthrough.json', origin: '0 0 0' },
    { id: 22, image: 'models/notex.json', origin: '0 0 0' },
    // 父子：父对象只是个分组（无 image）
    { id: 10, image: null, origin: '100 50 0', scale: '2 2 1' },
    { id: 11, image: 'models/rgba.json', parent: 10, origin: '10 5 0', size: '4 4' },
    { id: 12, image: 'models/rgba.json', origin: '30 30 0', scale: '-1 1 1', size: '10 10' },
    // 父对象不可见 -> 子对象跟着不可见
    { id: 13, image: null, origin: '0 0 0', visible: false },
    { id: 14, image: 'models/rgba.json', parent: 13, origin: '1 1 0' },
    // 其余格式
    { id: 30, image: 'models/dxt5.json', origin: '0 0 0' },
    { id: 31, image: 'models/r8.json', origin: '0 0 0' },
    { id: 32, image: 'models/rg88.json', origin: '0 0 0' },
    { id: 33, image: 'models/jpg.json', origin: '0 0 0' },
    { id: 34, image: 'models/video4.json', origin: '0 0 0' },
    { id: 35, image: 'models/video3.json', origin: '0 0 0' },
    { id: 36, image: 'models/v1.json', origin: '0 0 0' },
  ],
});

const files = {
  'custom.json': sceneJson,
  'models/rgba.json': modelJson('rgba'),
  'models/dxt1.json': modelJson('dxt1'),
  'models/png.json': modelJson('png'),
  'models/lz4.json': modelJson('lz4'),
  'models/fullscreen.json': modelJson('rgba', { fullscreen: true }),
  'models/passthrough.json': modelJson('rgba', { passthrough: true }),
  'models/rt.json': modelJson('rt'),
  'models/missing.json': modelJson('nothere'),
  'models/notex.json': '{"nomaterial":true}',
  'models/dxt5.json': modelJson('dxt5'),
  'models/r8.json': modelJson('r8'),
  'models/rg88.json': modelJson('rg88'),
  'models/jpg.json': modelJson('jpg'),
  'models/video4.json': modelJson('video4'),
  'models/video3.json': modelJson('video3'),
  'models/v1.json': modelJson('v1'),
  'materials/rgba.json': matJson('rgba'),
  'materials/dxt1.json': matJson('dxt1', 'additive'),
  'materials/png.json': matJson('png'),
  'materials/lz4.json': matJson('lz4'),
  'materials/rt.json': matJson('_rt_FullFrameBuffer'),
  'materials/nothere.json': matJson('nothere'),
  'materials/dxt5.json': matJson('dxt5'),
  'materials/r8.json': matJson('r8'),
  'materials/rg88.json': matJson('rg88'),
  'materials/jpg.json': matJson('jpg'),
  'materials/video4.json': matJson('video4'),
  'materials/video3.json': matJson('video3'),
  'materials/v1.json': matJson('v1'),
  'materials/rgba.tex': texRgba,
  'materials/dxt1.tex': texDxt1,
  'materials/png.tex': texPng,
  'materials/lz4.tex': texLz4,
  'materials/dxt5.tex': texDxt5,
  'materials/r8.tex': texR8,
  'materials/rg88.tex': texRg88,
  'materials/jpg.tex': texJpg,
  'materials/video4.tex': texVideo4,
  'materials/video3.tex': texVideo3,
  'materials/v1.tex': texV1,
};

const toBuf = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8'));

/** 打成 scene.pkg（PKGV0002）：数据区紧随目录。 */
function buildPkg(entries) {
  const names = Object.keys(entries);
  const dir = [];
  let offset = 0;
  const bodies = [];
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n, 0);
    return b;
  };
  dir.push(u32(8), Buffer.from('PKGV0002'), u32(names.length));
  for (const name of names) {
    const body = toBuf(entries[name]);
    const nb = Buffer.from(name, 'utf8');
    dir.push(u32(nb.length), nb, u32(offset), u32(body.length));
    bodies.push(body);
    offset += body.length;
  }
  return Buffer.concat([...dir, ...bodies]);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-scene-'));
const projectJson = JSON.stringify({ file: 'custom.json', type: 'scene', title: 'synthetic' });

// 打包版：project.json 在磁盘上，其余在 scene.pkg 里（入口名读 project.json 的 file）
const pkgDir = path.join(root, 'pkg');
fs.mkdirSync(pkgDir);
fs.writeFileSync(path.join(pkgDir, 'project.json'), projectJson);
fs.writeFileSync(path.join(pkgDir, 'scene.pkg'), buildPkg(files));

// 散文件版
const looseDir = path.join(root, 'loose');
fs.mkdirSync(looseDir);
fs.writeFileSync(path.join(looseDir, 'project.json'), projectJson);
for (const [name, body] of Object.entries(files)) {
  const full = path.join(looseDir, name);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, toBuf(body));
}

// 入口缺省 scene.json、且 project.json 缺失
const bareDir = path.join(root, 'bare');
fs.mkdirSync(bareDir);
fs.writeFileSync(path.join(bareDir, 'scene.pkg'), buildPkg({ ...files, 'scene.json': sceneJson }));

// ───────── 3. 断言 ─────────

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} != ${b}`);

async function check(scene, label) {
  assert.ok(scene, `${label}: open`);
  const recipe = await scene.recipe();
  assert.ok(recipe, `${label}: recipe`);
  assert.equal(recipe.width, 200);
  assert.equal(recipe.height, 100);
  assert.deepEqual(recipe.clearColor, [0.5, 0, 1]);

  const names = recipe.textures.map((t) => t.name);
  // 贴图按名字去重：rgba 被 4 个对象用到，只出现一次
  assert.equal(new Set(names).size, names.length, `${label}: textures 去重`);
  for (const skipped of ['_rt_FullFrameBuffer', 'nothere']) assert.ok(!names.includes(skipped), `${label}: ${skipped} 应被跳过`);
  const T = (n) => names.indexOf(n);
  assert.ok(T('rgba') >= 0 && T('dxt1') >= 0 && T('png') >= 0 && T('lz4') >= 0);

  const byTex = (n) => recipe.layers.filter((l) => l.tex === T(n));
  // rgba 被 id 1 / 11 / 12 使用（5 不可见、14 父不可见、7 / 21 特效层都不算）
  assert.equal(byTex('rgba').length, 3, `${label}: rgba 层数`);
  const [l1, l11, l12] = byTex('rgba');

  // id 1：基本换算
  close(l1.x, 50);
  close(l1.y, 80);
  close(l1.width, 20);
  close(l1.height, 20);
  close(l1.rotation, -0.5);
  close(l1.alpha, 0.5);
  assert.equal(l1.additive, false);

  // id 11：父子偏移 (100 + 10×2, 50 + 5×2) = (120, 60) -> y 向下 40；尺寸 4 × 父缩放 2
  close(l11.x, 120);
  close(l11.y, 40);
  close(l11.width, 8);
  close(l11.height, 8);

  // id 12：负缩放保留负号表示镜像
  close(l12.width, -10);
  close(l12.height, 10);

  // id 2：绑定写法 + 缺 size 用贴图首帧尺寸（6x5）+ 加法混合
  const [d1] = byTex('dxt1');
  close(d1.x, 10);
  close(d1.y, 10);
  close(d1.width, 6);
  close(d1.height, 5);
  assert.equal(d1.additive, true);
  assert.deepEqual(recipe.textures[T('dxt1')], { name: 'dxt1', width: 6, height: 5 });

  // id 3 / 4
  const [p1] = byTex('png');
  close(p1.x, 150);
  close(p1.y, 50);
  close(p1.width, 30);
  close(p1.height, 20);
  const [z1] = byTex('lz4');
  close(z1.width, 4);

  // 绘制顺序：按 objects 顺序（rgba 的第一层先于 dxt1，dxt1 先于 png）
  assert.ok(recipe.layers.indexOf(l1) < recipe.layers.indexOf(d1));
  assert.ok(recipe.layers.indexOf(d1) < recipe.layers.indexOf(p1));

  // 视频贴图：保留在 textures 里并标记 video，texture() 返回 null
  assert.equal(recipe.textures[T('video4')].video, true);
  assert.equal(recipe.textures[T('video3')].video, true);
  assert.equal(await scene.texture(T('video4')), null);
  assert.equal(scene.diag.error, 'tex-video');
  assert.equal(await scene.texture(T('video3')), null);
  assert.equal(recipe.textures[T('rgba')].video, undefined);

  // 越界下标
  assert.equal(await scene.texture(-1), null);
  assert.equal(await scene.texture(999), null);

  // RGBA8888：裁掉补边，4x4，像素原样
  {
    const t = await scene.texture(T('rgba'));
    assert.equal(t.mime, 'image/png');
    const img = decodePng(t.bytes);
    assert.equal(img.width, 4);
    assert.equal(img.height, 4);
    assert.deepEqual(px(img, 0, 0), [0, 0, 200, 255]);
    assert.deepEqual(px(img, 3, 2), [30, 20, 200, 252]);
  }
  // DXT1：裁成 6x5；四个块 = color0 / color1 / 2/3 混合 / 1/3 混合
  {
    const t = await scene.texture(T('dxt1'));
    const img = decodePng(t.bytes);
    assert.equal(img.width, 6);
    assert.equal(img.height, 5);
    assert.deepEqual(px(img, 0, 0), [255, 0, 0, 255]);
    assert.deepEqual(px(img, 4, 0), [0, 0, 255, 255]);
    assert.deepEqual(px(img, 0, 4), [170, 0, 85, 255]);
    assert.deepEqual(px(img, 5, 4), [85, 0, 170, 255]);
  }
  // DXT5：alpha 取 a1 = 40；左上角为索引 7
  {
    const img = decodePng((await scene.texture(T('dxt5'))).bytes);
    assert.equal(img.width, 4);
    assert.deepEqual(px(img, 2, 3), [255, 0, 0, 40]);
    assert.deepEqual(px(img, 0, 0), [255, 0, 0, 62]);
    assert.equal(scene.diag.format, 4);
  }
  // R8：灰度不透明；RG88：(r, r, r, g)
  {
    const img = decodePng((await scene.texture(T('r8'))).bytes);
    assert.deepEqual(px(img, 1, 0), [64, 64, 64, 255]);
    assert.deepEqual(px(img, 1, 1), [255, 255, 255, 255]);
    const rg = decodePng((await scene.texture(T('rg88'))).bytes);
    assert.deepEqual(px(rg, 0, 0), [10, 10, 10, 20]);
    assert.deepEqual(px(rg, 1, 0), [30, 30, 30, 40]);
  }
  // 内嵌 PNG：原样返回；内嵌 JPEG：按魔数判 mime，原样返回
  {
    const t = await scene.texture(T('png'));
    assert.equal(t.mime, 'image/png');
    assert.ok(t.bytes.equals(embeddedPng));
    assert.equal(scene.diag.freeImage, 13);
    const j = await scene.texture(T('jpg'));
    assert.equal(j.mime, 'image/jpeg');
    assert.ok(j.bytes.equals(fakeJpeg));
  }
  // LZ4 压缩的 RGBA
  {
    const img = decodePng((await scene.texture(T('lz4'))).bytes);
    assert.equal(img.width, 4);
    assert.deepEqual(px(img, 2, 3), [20, 30, 200, 253]);
  }
  // 版本 1 的 mipmap 头
  {
    const img = decodePng((await scene.texture(T('v1'))).bytes);
    assert.deepEqual(px(img, 1, 0), [6, 6, 6, 255]);
  }
  await scene.close();
}

await check(await WallpaperScene.open(pkgDir), 'pkg');
await check(await WallpaperScene.open(looseDir), 'loose');
await check(await WallpaperScene.open(pkgDir, 'custom.json'), 'pkg+entry');
// 没有 project.json：回落到 scene.json
{
  const s = await WallpaperScene.open(bareDir);
  assert.ok(s);
  assert.ok(await s.recipe());
  await s.close();
}

// ───────── 4. 失败路径：不抛、返回 null ─────────

assert.equal(await WallpaperScene.open(path.join(root, 'nope')), null);
{
  // 缺入口
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  assert.equal(await WallpaperScene.open(empty), null);

  // 入口 json 坏掉：open 成功但 recipe 为 null
  const bad = path.join(root, 'bad');
  fs.mkdirSync(bad);
  fs.writeFileSync(path.join(bad, 'scene.json'), '{ not json');
  const s = await WallpaperScene.open(bad);
  assert.ok(s);
  assert.equal(await s.recipe(), null);
  assert.equal(await s.texture(0), null);
  await s.close();

  // 缺少 orthogonalprojection：用最大图层推断尺寸
  const noProj = path.join(root, 'noproj');
  fs.mkdirSync(path.join(noProj, 'models'), { recursive: true });
  fs.mkdirSync(path.join(noProj, 'materials'), { recursive: true });
  fs.writeFileSync(path.join(noProj, 'scene.json'), JSON.stringify({ general: {}, objects: [{ id: 1, image: 'models/a.json', origin: '0 0 0' }] }));
  fs.writeFileSync(path.join(noProj, 'models/a.json'), modelJson('a'));
  fs.writeFileSync(path.join(noProj, 'materials/a.json'), matJson('a'));
  fs.writeFileSync(path.join(noProj, 'materials/a.tex'), texRgba);
  const s2 = await WallpaperScene.open(noProj);
  const r2 = await s2.recipe();
  assert.equal(r2.width, 4);
  assert.equal(r2.height, 4);
  assert.deepEqual(r2.clearColor, [0, 0, 0]);
  await s2.close();

  // 截断的 pkg：open 返回 null，不抛
  const trunc = path.join(root, 'trunc');
  fs.mkdirSync(trunc);
  fs.writeFileSync(path.join(trunc, 'scene.pkg'), buildPkg(files).subarray(0, 40));
  fs.writeFileSync(path.join(trunc, 'scene.json'), sceneJson);
  const s3 = await WallpaperScene.open(trunc);
  // pkg 坏了会回落到散文件目录，此时贴图都读不到：不抛、没有可用图层即 null
  assert.equal(s3 === null ? null : await s3.recipe(), null);
  await s3?.close();
}

fs.rmSync(root, { recursive: true, force: true });
console.log('scene-still-regression ok');
