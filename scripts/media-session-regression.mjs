// E1 系统媒体控制回归：假的 navigator.mediaSession + 假的 <audio>，验证元数据、动作转发、进度上报、状态上报。
// 不启动浏览器，不联网。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
const require = createRequire(import.meta.url);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-media-session-test-'));
buildSync({ entryPoints: ['src/lib/audio/mediaSession.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(temp, 'ms.cjs') });

class FakeAudio extends EventTarget {
  _src = ''; currentSrc = ''; paused = true; currentTime = 0; duration = 240;
  readyState = 0; error = null; ended = false; volume = .9; muted = false;
  get src() { return this._src; }
  set src(v) { this._src = v; this.currentSrc = v; this.currentTime = 0; this.error = null; this.readyState = 0; }
  getAttribute(name) { return name === 'src' ? this._src || null : null; }
  removeAttribute(name) { if (name === 'src') this._src = ''; }
  load() { this.currentSrc = this._src; this.currentTime = 0; this.error = null; this.paused = true; this.readyState = 0; }
  async play() {
    this.paused = false; this.ended = false; this.readyState = 4;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('loadedmetadata'));
    this.dispatchEvent(new Event('playing'));
  }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
}
class FakeMediaMetadata { constructor(init) { Object.assign(this, init); } }
globalThis.Audio = FakeAudio;
globalThis.MediaMetadata = FakeMediaMetadata;
globalThis.window = { setTimeout, clearTimeout };
const { installMediaSession, artworkFor } = require(path.join(temp, 'ms.cjs'));
const { audioPlayer } = (() => {
  // mediaSession.ts 内部引用的同一个 AudioPlayer 单例：再打一份入口拿到它
  buildSync({ entryPoints: ['src/lib/audio/AudioPlayer.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(temp, 'player.cjs') });
  return require(path.join(temp, 'player.cjs'));
})();

const fakeSession = () => {
  const s = { metadata: null, playbackState: 'none', handlers: {}, positions: [] };
  s.setActionHandler = (a, h) => { if (h) s.handlers[a] = h; else delete s.handlers[a]; };
  s.setPositionState = (st) => { s.positions.push(st ?? null); };
  return s;
};
const track = (id, extra = {}) => ({ id, source: 'local', sourceId: String(id), title: `歌${id}`, artist: `手${id}`, album: `专辑${id}`, cover: `data:image/png;base64,AAAA${id}`, style: '', hue1: 0, hue2: 0, audio: `file:///t${id}.mp3`, duration: 240, ...extra });
const tick = () => new Promise((r) => setImmediate(r));

const cases = [];
const test = (name, run) => cases.push({ name, run });

test('注册 7 个动作；封面给 512 和 256 两个尺寸；没有封面就没有 artwork', async () => {
  const s = fakeSession();
  const off = installMediaSession(audioPlayer, s, undefined);
  assert.deepEqual(Object.keys(s.handlers).sort(), ['nexttrack', 'pause', 'play', 'previoustrack', 'seekbackward', 'seekforward', 'seekto']);
  assert.deepEqual(artworkFor('http://a/b.jpg'), [{ src: 'http://a/b.jpg', sizes: '512x512' }, { src: 'http://a/b.jpg', sizes: '256x256' }]);
  assert.deepEqual(artworkFor(''), []);
  assert.deepEqual(artworkFor(undefined), []);
  off();
  assert.deepEqual(Object.keys(s.handlers), []);
});

test('换歌更新元数据，播放状态跟随播放意图，进度只在需要时上报', async () => {
  audioPlayer.stop();
  const s = fakeSession();
  const reports = [];
  const off = installMediaSession(audioPlayer, s, { report: (r) => reports.push(r) });
  assert.equal(s.metadata, null);
  assert.equal(s.playbackState, 'none');
  const q = [track(1), track(2), track(3, { cover: '' })];
  audioPlayer.playSong(q[0], q);
  await tick();
  assert.equal(s.metadata.title, '歌1');
  assert.equal(s.metadata.artist, '手1');
  assert.equal(s.metadata.album, '专辑1');
  assert.equal(s.metadata.artwork.length, 2);
  assert.equal(s.metadata.artwork[0].src, q[0].cover);
  assert.equal(s.playbackState, 'playing');
  assert.deepEqual(reports.at(-1), { hasSong: true, playing: true, title: '歌1', artist: '手1', cover: q[0].cover });
  const first = s.positions.at(-1);
  assert.equal(first.duration, 240);
  assert.equal(first.playbackRate, 1);
  // 同样的位置反复 timeupdate：不重复上报
  const n = s.positions.length;
  for (let i = 0; i < 30; i++) audioPlayer.el.dispatchEvent(new Event('timeupdate'));
  assert.equal(s.positions.length, n, '正常播放不该每次 timeupdate 都报');
  // 被拖动：重报
  audioPlayer.seek(100);
  assert.equal(s.positions.at(-1).position, 100);
  // 暂停：状态变 paused，进度重报一次
  audioPlayer.toggle();
  assert.equal(s.playbackState, 'paused');
  assert.deepEqual(reports.at(-1), { hasSong: true, playing: false, title: '歌1', artist: '手1', cover: q[0].cover });
  // 换歌：元数据换掉，无封面的歌没有 artwork
  audioPlayer.playSong(q[2], q);
  await tick();
  assert.equal(s.metadata.title, '歌3');
  assert.deepEqual(s.metadata.artwork, []);
  assert.equal(s.playbackState, 'playing');
  assert.deepEqual(reports.at(-1), { hasSong: true, playing: true, title: '歌3', artist: '手3', cover: '' });
  // 停止：清空
  audioPlayer.stop();
  assert.equal(s.metadata, null);
  assert.equal(s.playbackState, 'none');
  assert.deepEqual(reports.at(-1), { hasSong: false, playing: false, title: '', artist: '', cover: '' });
  off();
});

test('系统发来的动作全部走播放器自己的方法', async () => {
  audioPlayer.stop();
  const s = fakeSession();
  let command;
  const off = installMediaSession(audioPlayer, s, { onCommand: (cb) => { command = cb; return () => {}; } });
  const q = [track(1), track(2), track(3)];
  audioPlayer.playSong(q[0], q);
  await tick();
  s.handlers.pause({});
  assert.equal(audioPlayer.getState().playIntent, false);
  s.handlers.pause({}); // 已经暂停：再来不会又切回播放
  assert.equal(audioPlayer.getState().playIntent, false);
  s.handlers.play({});
  assert.equal(audioPlayer.getState().playIntent, true);
  s.handlers.play({});
  assert.equal(audioPlayer.getState().playIntent, true, '已经在播：再 play 不会变暂停');
  s.handlers.nexttrack({});
  await tick();
  assert.equal(audioPlayer.getState().song.id, 2);
  s.handlers.previoustrack({});
  await tick();
  assert.equal(audioPlayer.getState().song.id, 1);
  s.handlers.seekto({ seekTime: 90 });
  assert.equal(audioPlayer.el.currentTime, 90);
  s.handlers.seekforward({});
  assert.equal(audioPlayer.el.currentTime, 100);
  s.handlers.seekbackward({ seekOffset: 30 });
  assert.equal(audioPlayer.el.currentTime, 70);
  s.handlers.seekto({}); // 没给时间：忽略
  assert.equal(audioPlayer.el.currentTime, 70);
  // 主进程转来的命令（任务栏缩略图按钮）
  command('next');
  await tick();
  assert.equal(audioPlayer.getState().song.id, 2);
  command('toggle');
  assert.equal(audioPlayer.getState().playIntent, false);
  command('toggle');
  assert.equal(audioPlayer.getState().playIntent, true);
  command('prev');
  await tick();
  assert.equal(audioPlayer.getState().song.id, 1);
  audioPlayer.stop();
  off();
});

test('没有 mediaSession 的环境（浏览器旧版本、测试）不抛错', () => {
  const off = installMediaSession(audioPlayer, undefined, undefined);
  off();
});

let failed = 0;
for (const c of cases) {
  try {
    await c.run();
    console.log('PASS', c.name);
  } catch (e) {
    failed++;
    console.log('FAIL', c.name, '\n  ', e && e.message);
  }
}
fs.rmSync(temp, { recursive: true, force: true });
console.log(failed ? `FAILED ${failed}/${cases.length}` : `media-session-regression: ${cases.length} 项全部通过`);
process.exitCode = failed ? 1 : 0;
