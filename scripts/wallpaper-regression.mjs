/* 壁纸库回归：视频编码探测（moov 在文件末尾、64 位盒子长度、音轨在前）、编码可放判断、预览小片存取与协议 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { probeVideoCodec, videoFourccFromMoov, codecSupported, WallpaperLibrary } = require('../dist-main/index.cjs');

const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const full = (type, payload) => box(type, Buffer.alloc(4), payload); // version/flags
const hdlr = (handler) => full('hdlr', Buffer.concat([Buffer.alloc(4), Buffer.from(handler, 'latin1'), Buffer.alloc(12)]));
const stsd = (fourcc) => {
  const entry = box(fourcc, Buffer.alloc(78));
  const count = Buffer.alloc(4);
  count.writeUInt32BE(1, 0);
  return full('stsd', Buffer.concat([count, entry]));
};
const trak = (handler, fourcc) => box('trak', box('tkhd', Buffer.alloc(84)), box('mdia', hdlr(handler), box('minf', box('stbl', stsd(fourcc)))));
const moov = (...traks) => box('moov', box('mvhd', Buffer.alloc(100)), ...traks);
const mp4 = (moovBox, { moovFirst = false, bigMdat = false } = {}) => {
  const ftyp = box('ftyp', Buffer.from('isom\0\0\0\0isomavc1', 'latin1'));
  let mdat;
  if (bigMdat) {
    // size = 1 → 64 位长度
    const head = Buffer.alloc(16);
    head.writeUInt32BE(1, 0);
    head.write('mdat', 4, 'latin1');
    head.writeBigUInt64BE(BigInt(16 + 4096), 8);
    mdat = Buffer.concat([head, Buffer.alloc(4096)]);
  } else {
    mdat = box('mdat', Buffer.alloc(4096));
  }
  return moovFirst ? Buffer.concat([ftyp, moovBox, mdat]) : Buffer.concat([ftyp, mdat, moovBox]);
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-wp-'));
const write = (name, buf) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, buf);
  return file;
};

// 1. fourcc 映射与轨道选择：音轨在前也要拿到视频轨
assert.equal(videoFourccFromMoov(moov(trak('soun', 'mp4a'), trak('vide', 'avc1')).subarray(8)), 'avc1');
assert.equal(await probeVideoCodec(write('a.mp4', mp4(moov(trak('vide', 'avc1'))))), 'h264');
assert.equal(await probeVideoCodec(write('b.mp4', mp4(moov(trak('soun', 'mp4a'), trak('vide', 'hvc1')), { bigMdat: true }))), 'hevc');
assert.equal(await probeVideoCodec(write('c.mp4', mp4(moov(trak('vide', 'mp4v')), { moovFirst: true }))), 'mpeg4');
assert.equal(await probeVideoCodec(write('d.mov', mp4(moov(trak('vide', 'apcn'))))), 'other');
assert.equal(await probeVideoCodec(write('e.mp4', mp4(moov(trak('vide', 'vp09'))))), 'vp9');
assert.equal(await probeVideoCodec(write('f.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))), 'webm');
// 读不出来（截断 / 没有 moov）按 '' 处理，交给播放时兜底
assert.equal(await probeVideoCodec(write('g.mp4', Buffer.from('not a video'))), '');
assert.equal(await probeVideoCodec(path.join(dir, 'missing.mp4')), '');

// 2. 可放判断：mpeg4 Part 2 / 其他编码拦下；hevc 交给渲染进程按硬解判断
assert.equal(codecSupported('h264'), true);
assert.equal(codecSupported('hevc'), true);
assert.equal(codecSupported(''), true);
assert.equal(codecSupported('mpeg4'), false);
assert.equal(codecSupported('other'), false);

// 3. 预览小片：没有索引记录的 id 拒存；协议口令不对 404
const lib = new WallpaperLibrary(path.join(dir, 'clips'));
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200)]);
// 注入一条假索引（不走 Steam 扫描）
lib.index.set('0123456789abcdef', {
  id: '0123456789abcdef',
  projectRoot: dir,
  media: path.join(dir, 'a.mp4'),
  preview: '',
  scenePackage: '',
  videoCodec: 'h264',
  clipVersion: 'v1',
});
lib.snapshot = { at: Date.now(), items: [] };
assert.equal(await lib.saveClip('0123456789abcdef', new Uint8Array(Buffer.from('not webm, not webm, not webm, not webm, not webm, not webm, not webm'))), false, '非 webm 拒存');
assert.equal(await lib.saveClip('0123456789abcdef', new Uint8Array(webm)), true);
assert.ok(fs.existsSync(path.join(dir, 'clips', '0123456789abcdef-v1.webm')));
// 原视频换了（版本号变）：再存时删掉旧版本
lib.index.get('0123456789abcdef').clipVersion = 'v2';
assert.equal(await lib.saveClip('0123456789abcdef', new Uint8Array(webm)), true);
assert.deepEqual(fs.readdirSync(path.join(dir, 'clips')), ['0123456789abcdef-v2.webm']);

const clipRes = await lib.handle(new Request(lib.resolveMediaUrl('0123456789abcdef', 'clip')));
assert.equal(clipRes.status, 200);
assert.equal(clipRes.headers.get('content-type'), 'video/webm');
assert.equal(clipRes.headers.get('access-control-allow-origin'), '*', '取色要 CORS');
assert.equal((await clipRes.arrayBuffer()).byteLength, webm.length);
const tail = await lib.handle(new Request(lib.resolveMediaUrl('0123456789abcdef', 'media'), { headers: { range: 'bytes=-10' } }));
assert.equal(tail.status, 206);
assert.equal((await tail.arrayBuffer()).byteLength, 10, 'bytes=-N 取末尾');
const bad = await lib.handle(new Request('wallpaper://clip/0123456789abcdef?token=wrong'));
assert.equal(bad.status, 404);

// 4. 不支持的编码：设为背景时说明原因
lib.index.get('0123456789abcdef').videoCodec = 'mpeg4';
const set = await lib.setBackground('0123456789abcdef');
assert.ok(set.unsupported && /MPEG-4/.test(set.reason));

// 5. 预设接到本机原壁纸：类型 / 可放跟原壁纸，标题和预览用预设自己的；原壁纸不在本机保持 preset
{
  const { linkPresets } = require('../dist-main/index.cjs');
  const mk = (id, extra) => ({ id, title: id, projectType: 'video', mediaType: 'video', playable: true, videoCodec: 'h264', previewOnly: false, hasPreview: true, hasClip: false, source: 'workshop', workshopId: '', presetOf: '', ...extra });
  const rec = (id, extra) => ({ id, projectRoot: `/p/${id}`, media: '', preview: `/p/${id}/preview.jpg`, scenePackage: '', webEntry: '', videoCodec: '', clipVersion: '', dependency: '', presetValues: null, ...extra });
  const items = [
    mk('base', { title: '原壁纸', projectType: 'web', mediaType: '', playable: false, videoCodec: '', workshopId: '793602574' }),
    mk('pre', { title: '预设版', projectType: 'preset', mediaType: '', playable: false, videoCodec: '', previewOnly: true }),
    mk('orphan', { projectType: 'preset', mediaType: '', playable: false, previewOnly: true }),
  ];
  const index = new Map([
    ['base', rec('base', { webEntry: '/p/base/index.html' })],
    ['pre', rec('pre', { dependency: '793602574', presetValues: { speed: 2 } })],
    ['orphan', rec('orphan', { dependency: '111111111' })],
  ]);
  linkPresets(items, index);
  assert.equal(items[1].projectType, 'web');
  assert.equal(items[1].presetOf, '原壁纸');
  assert.equal(items[1].title, '预设版');
  assert.equal(index.get('pre').webEntry, '/p/base/index.html');
  assert.equal(index.get('pre').baseRoot, '/p/base');
  assert.equal(index.get('pre').preview, '/p/pre/preview.jpg', '预览用预设自己的');
  assert.equal(items[2].projectType, 'preset', '原壁纸不在本机保持预设');
}

// 6. 网页壁纸：属性合并、替身注入、wpweb 协议（入口注入、断网 CSP、越界 / 未知类型 404、预设取原壁纸目录）
{
  const { webUserProperties, injectWebShim, buildWebShim } = require('../dist-main/index.cjs');
  const props = webUserProperties(
    { speed: { type: 'slider', value: 1, min: 0 }, color: { type: 'color', value: '1 0 0' }, junk: 3 },
    { speed: 2.5, extra: true, nothing: null },
  );
  assert.deepEqual(props, { speed: { type: 'slider', value: 2.5 }, color: { type: 'color', value: '1 0 0' }, extra: { value: true } });
  const shim = buildWebShim({ t: { value: '</script><b>' } });
  assert.ok(!shim.slice(8, -9).includes('</script>'), '属性值里的 </script> 要转义');
  assert.match(injectWebShim('<html><head><title>x</title><script>a()</script></head></html>', '<S>'), /<head><S><title>/, '放在 head 最前面');
  assert.match(injectWebShim('<HTML lang="zh"><body></body></HTML>', '<S>'), /^<HTML lang="zh"><S><body>/);
  assert.equal(injectWebShim('plain', '<S>'), '<S>plain');

  const site = path.join(dir, 'web-base');
  const presetDir = path.join(dir, 'web-preset');
  fs.mkdirSync(path.join(site, 'js'), { recursive: true });
  fs.mkdirSync(presetDir, { recursive: true });
  fs.writeFileSync(path.join(site, 'project.json'), JSON.stringify({ type: 'web', file: 'index.html', general: { properties: { speed: { type: 'slider', value: 1 } } } }));
  fs.writeFileSync(path.join(site, 'index.html'), '<!doctype html><html><head><script>window.x=1</script></head><body></body></html>');
  fs.writeFileSync(path.join(site, 'js', 'app.js'), 'console.log(1)');
  fs.writeFileSync(path.join(site, 'evil.exe'), 'MZ');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'nope');
  const web = new WallpaperLibrary('');
  web.snapshot = { at: Date.now(), items: [] };
  web.index.set('aaaaaaaaaaaaaaaa', { id: 'aaaaaaaaaaaaaaaa', projectRoot: presetDir, baseRoot: site, media: '', preview: '', scenePackage: '', webEntry: path.join(site, 'index.html'), videoCodec: '', clipVersion: '', dependency: '1', presetValues: { speed: 9 } });
  const set = await web.setBackground('aaaaaaaaaaaaaaaa');
  assert.equal(set.type, 'web');
  assert.equal(set.url, 'wpweb://aaaaaaaaaaaaaaaa/index.html');
  const entry = await web.handleWeb(new Request(set.url));
  assert.equal(entry.status, 200);
  assert.match(entry.headers.get('content-security-policy'), /connect-src wpweb: data: blob:/, '默认断网');
  const html = await entry.text();
  assert.ok(html.indexOf('wallpaperRegisterAudioListener') < html.indexOf('window.x=1'), '替身在页面脚本之前');
  assert.match(html, /"speed":\{"type":"slider","value":9\}/, '预设参数覆盖默认值');
  assert.equal((await web.handleWeb(new Request('wpweb://aaaaaaaaaaaaaaaa/js/app.js'))).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await web.handleWeb(new Request('wpweb://aaaaaaaaaaaaaaaa/evil.exe'))).status, 404, '未知类型不给');
  assert.equal((await web.handleWeb(new Request('wpweb://aaaaaaaaaaaaaaaa/%2e%2e/secret.txt'))).status, 404, '不许出目录');
  assert.equal((await web.handleWeb(new Request('wpweb://aaaaaaaaaaaaaaaa/..%5csecret.txt'))).status, 404, '反斜杠也不许出目录');
  assert.equal((await web.handleWeb(new Request('wpweb://bbbbbbbbbbbbbbbb/index.html'))).status, 404);
  // 内嵌自己的页面放行、外站不行；入口不强加 UTF-8
  assert.match(entry.headers.get('content-security-policy'), /frame-src wpweb: blob: data:/);
  assert.equal(entry.headers.get('content-type'), 'text/html');
  // GBK 页面按原始字节注入：原字节不变，替身是纯 ASCII
  const gbk = Buffer.concat([Buffer.from('<html><head>'), Buffer.from([0xc4, 0xe3, 0xba, 0xc3]), Buffer.from('</head></html>')]);
  fs.writeFileSync(path.join(site, 'js', 'inner.html'), gbk);
  const inner = Buffer.from(await (await web.handleWeb(new Request('wpweb://aaaaaaaaaaaaaaaa/js/inner.html'))).arrayBuffer());
  assert.ok(inner.includes(Buffer.from([0xc4, 0xe3, 0xba, 0xc3])), 'GBK 字节原样保留');
  assert.ok(inner.toString('latin1').includes('AudioDestinationNode'), '内嵌页面也注入静音');
  assert.ok(!inner.toString('latin1').includes('wallpaperRegisterAudioListener'), '内嵌页面不注入完整替身');
  const zh = buildWebShim({ t: { value: '中文' } });
  assert.ok(/^[\x00-\x7f]*$/.test(zh), '替身全是 ASCII');
}

// 7. 场景静帧：没有缓存时要求合成；存非 JPEG 拒收；存好后设为背景返回 still 图片；换版本删旧图
{
  const scene = new WallpaperLibrary('', path.join(dir, 'stills'));
  scene.snapshot = { at: Date.now(), items: [] };
  scene.index.set('cccccccccccccccc', { id: 'cccccccccccccccc', projectRoot: dir, media: '', preview: '', scenePackage: path.join(dir, 'scene.pkg'), webEntry: '', videoCodec: '', clipVersion: '', dependency: '', presetValues: null, stillVersion: 's1' });
  assert.deepEqual(await scene.setBackground('cccccccccccccccc'), { needsStill: true });
  assert.equal(await scene.saveStill('cccccccccccccccc', new Uint8Array(webm)), false, '非 JPEG 拒收');
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
  assert.equal(await scene.saveStill('cccccccccccccccc', new Uint8Array(jpeg)), true);
  const set = await scene.setBackground('cccccccccccccccc');
  assert.equal(set.type, 'image');
  assert.match(set.url, /^wallpaper:\/\/still\/cccccccccccccccc\?token=/);
  const still = await scene.handle(new Request(set.url));
  assert.equal(still.status, 200);
  assert.equal(still.headers.get('content-type'), 'image/jpeg');
  scene.index.get('cccccccccccccccc').stillVersion = 's2';
  assert.deepEqual(await scene.setBackground('cccccccccccccccc'), { needsStill: true }, '场景包变了要重做');
  await scene.saveStill('cccccccccccccccc', new Uint8Array(jpeg));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'stills')), ['cccccccccccccccc-s2.jpg']);
  // 不给静帧目录：场景仍不可用
  const noStill = new WallpaperLibrary('');
  noStill.snapshot = scene.snapshot;
  noStill.index = scene.index;
  assert.ok((await noStill.setBackground('cccccccccccccccc')).unsupported);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('wallpaper-regression ok');
