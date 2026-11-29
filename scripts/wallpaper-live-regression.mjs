/* 场景实时运行（本机 WE）回归：静音改写、包内原位置写回、无声直接用原文件、启动 / 停止 / 误关保护、签名不对不启动 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { WallpaperEngineLive, silenceScene, padSceneJson, readPkgIndex } = require('../dist-main/index.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-welive-'));

// 造一个场景包：scene.json（格式化，留出补空格余量）+ 一张假贴图
function makePkg(file, scene) {
  const entries = [
    ['scene.json', Buffer.from(JSON.stringify(scene, null, 2))],
    ['materials/a.tex', Buffer.from('TEXV0005-fake-texture-bytes')],
  ];
  const head = [];
  const str = (s) => {
    const b = Buffer.from(s);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(b.length);
    head.push(len, b);
  };
  const u32 = (v) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v);
    head.push(b);
  };
  str('PKGV0001');
  u32(entries.length);
  let off = 0;
  for (const [name, data] of entries) {
    str(name);
    u32(off);
    u32(data.length);
    off += data.length;
  }
  fs.writeFileSync(file, Buffer.concat([...head, ...entries.map((e) => e[1])]));
}

// 1. 静音改写与补长
{
  const scene = { objects: [{ name: 'a', sound: ['s.mp3'], volume: 1 }, { name: 'b', image: 'x' }, { nested: { sound: 'y.ogg' } }] };
  assert.equal(silenceScene(scene), 2);
  assert.equal(scene.objects[0].volume, 0);
  assert.equal(scene.objects[0].startsilent, true);
  assert.equal(scene.objects[2].nested.volume, 0);
  assert.equal(scene.objects[1].volume, undefined);
  const padded = padSceneJson({ a: 1 }, 20);
  assert.equal(padded.length, 20);
  assert.deepEqual(JSON.parse(padded.toString()), { a: 1 });
  assert.equal(padSceneJson({ long: 'x'.repeat(50) }, 10), null, '超长做不了');
}

// 2. 静音副本：只改 scene.json 那段字节，别的条目原样；无声场景用原文件；结果缓存
const calls = [];
const parks = [];
const live = new WallpaperEngineLive({
  cacheDir: path.join(dir, 'cache'),
  findWindowSource: async (title) => (title.startsWith('NebulaWE-') ? 'window:123:0' : ''),
  target: () => ({ width: 1920, height: 1080, x: -3000, y: 0 }),
  exec: async (file, args) => {
    calls.push(args);
    return '';
  },
  verify: async (exe) => exe.endsWith('good.exe'),
  park: async (hwnd, x, y) => (parks.push([hwnd, x, y]), true),
});
{
  const loud = path.join(dir, 'loud');
  fs.mkdirSync(loud);
  fs.writeFileSync(path.join(loud, 'project.json'), JSON.stringify({ type: 'scene', file: 'scene.json' }));
  makePkg(path.join(loud, 'scene.pkg'), { objects: [{ sound: ['rain.mp3'], volume: 0.8 }, { image: 'models/a.json' }] });
  const file = await live.launchFile('aaaaaaaaaaaaaaaa', loud, path.join(loud, 'scene.pkg'));
  assert.notEqual(file, path.join(loud, 'project.json'), '有声音要用副本');
  const copyPkg = path.join(path.dirname(file), 'scene.pkg');
  assert.equal(fs.statSync(copyPkg).size, fs.statSync(path.join(loud, 'scene.pkg')).size, '包大小不变');
  const idx = await readPkgIndex(copyPkg);
  const buf = fs.readFileSync(copyPkg);
  const sceneEntry = idx.entries.find((e) => e.name === 'scene.json');
  const scene = JSON.parse(buf.subarray(idx.base + sceneEntry.offset, idx.base + sceneEntry.offset + sceneEntry.size).toString());
  assert.equal(scene.objects[0].volume, 0);
  const tex = idx.entries.find((e) => e.name === 'materials/a.tex');
  assert.equal(buf.subarray(idx.base + tex.offset, idx.base + tex.offset + tex.size).toString(), 'TEXV0005-fake-texture-bytes', '其他条目不动');
  assert.equal(await live.launchFile('aaaaaaaaaaaaaaaa', loud, path.join(loud, 'scene.pkg')), file, '缓存命中');

  const quiet = path.join(dir, 'quiet');
  fs.mkdirSync(quiet);
  fs.writeFileSync(path.join(quiet, 'project.json'), JSON.stringify({ type: 'scene', file: 'scene.json' }));
  makePkg(path.join(quiet, 'scene.pkg'), { objects: [{ image: 'models/a.json' }] });
  assert.equal(await live.launchFile('bbbbbbbbbbbbbbbb', quiet, path.join(quiet, 'scene.pkg')), path.join(quiet, 'project.json'), '无声用原文件');

  // 未打包场景（入口 json 在目录里）
  const loose = path.join(dir, 'loose');
  fs.mkdirSync(loose);
  fs.writeFileSync(path.join(loose, 'project.json'), JSON.stringify({ type: 'scene', file: 'scene.json' }));
  fs.writeFileSync(path.join(loose, 'scene.json'), JSON.stringify({ objects: [{ sound: 'a.ogg' }] }, null, 2));
  const looseFile = await live.launchFile('cccccccccccccccc', loose, path.join(loose, 'scene.json'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(looseFile), 'scene.json'), 'utf8')).objects[0].volume, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(loose, 'scene.json'), 'utf8')).objects[0].volume, undefined, '原文件不动');

  // 3. 启动 / 停止：命令行参数、只跑一张、旧 id 卸载不误关新的
  const quietPkg = path.join(quiet, 'scene.pkg');
  await assert.rejects(live.start('bbbbbbbbbbbbbbbb', 'C:/bad.exe', quiet, quietPkg), /签名/);
  assert.equal(calls.length, 0, '签名不对不启动');
  const s1 = await live.start('bbbbbbbbbbbbbbbb', 'C:/good.exe', quiet, quietPkg);
  assert.equal(s1.sourceId, 'window:123:0');
  const open = calls.find((a) => a[1] === 'openWallpaper');
  assert.deepEqual(open.slice(open.indexOf('-playInWindow'), open.indexOf('-playInWindow') + 2), ['-playInWindow', 'NebulaWE-bbbbbbbbbbbbbbbb']);
  assert.ok(open.includes('-borderless'));
  assert.equal(open[open.indexOf('-x') + 1], '0', 'WE 不接受负坐标，先开在 0,0');
  assert.deepEqual(parks[0], ['123', -3000, 0], '窗口出来后按来源里的句柄挪走');
  calls.length = 0;
  await live.start('aaaaaaaaaaaaaaaa', 'C:/good.exe', loud, path.join(loud, 'scene.pkg'));
  assert.deepEqual(calls[0], ['-control', 'closeWallpaper', '-location', 'NebulaWE-bbbbbbbbbbbbbbbb'], '启动新的先关旧的');
  calls.length = 0;
  await live.stop('bbbbbbbbbbbbbbbb');
  assert.equal(calls.length, 0, '旧背景卸载不误关新的');
  assert.equal(live.current.id, 'aaaaaaaaaaaaaaaa');
  // 4. 异常退出后下次启动清掉残留窗口
  const fresh = new WallpaperEngineLive({ cacheDir: path.join(dir, 'cache'), findWindowSource: async () => '', target: () => ({ width: 1, height: 1, x: 0, y: 0 }), exec: async (f, a) => (calls.push(a), '') });
  await fresh.closeStale();
  assert.deepEqual(calls[0], ['-control', 'closeWallpaper', '-location', 'NebulaWE-aaaaaaaaaaaaaaaa']);
  // 窗口始终没出现：关掉并报错
  const never = new WallpaperEngineLive({ cacheDir: path.join(dir, 'c2'), findWindowSource: async () => '', target: () => ({ width: 64, height: 64, x: 0, y: 0 }), exec: async () => '', verify: async () => true });
  const t0 = Date.now();
  await assert.rejects(never.start('dddddddddddddddd', 'C:/good.exe', quiet, quietPkg), /没有打开/);
  assert.ok(Date.now() - t0 < 20000);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('wallpaper-live-regression ok');
