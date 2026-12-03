import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const api = require('../dist-main/index.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-recommendation-fixture-'));
const dir = name => path.join(root, name);
const tick = () => new Promise(resolve => setImmediate(resolve));
const cookieStub = () => {
  const values = new Map([['netease', 'fixture-account-a'], ['qq', 'fixture-account-q'], ['kugou', 'fixture-account-k']]);
  const listeners = [];
  return { getHeader: platform => values.get(platform), onChange: listener => listeners.push(listener),
    change(platform, value) { values.set(platform, value); listeners.forEach(listener => listener(platform)); } };
};
const start = Date.parse('2026-11-29T21:59:59Z');
const track = id => api.mapNeteaseRecommendation({ id, name: '样本歌曲', dt: 186240, ar: [{ name: '样本歌手' }],
  al: { id: 333, name: '样本专辑', picUrl: 'https://example.invalid/a.png' }, isrc: 'ZZ-000-26-00001' });
const content = (...ids) => ({ kind: 'tracks', tracks: ids.map(track) });
const unused = { pull: async () => { assert.fail('upstream must not be called'); } };
const deferred = () => { let resolve; const promise = new Promise(accept => { resolve = accept; }); return { promise, resolve }; };

try {
  const apple = new api.AppleMusicAdapter();
  const requests = [];
  const group = '/v1/me/recommendations/fixture-group/contents';
  const catalog = '/v1/catalog/jp/playlists/pl.fixture';
  const song = id => ({ id, type: 'songs', attributes: {name: '样本歌曲', artistName: '样本歌手', durationInMillis: 204000, isrc: 'ZZ0002600001'} });
  apple.client.setBridge({call: async request => {
    requests.push(request);
    if (request.path === '/v1/me/recommendations') return {status: 200, data: [{id: 'fixture-group', relationships: {contents: {href: group, data: [{type: 'playlists'}]}}}]};
    if (request.path === group) return {status: 200, data: [
      {type: 'playlists', href: catalog, attributes: {name: '样本 Mix', playlistType: 'personal-mix'}},
      {type: 'playlists', href: `${catalog}-editorial`, attributes: {name: '编辑歌单', playlistType: 'editorial'}},
      {type: 'stations', href: catalog, attributes: {name: '电台', playlistType: 'personal-mix'}},
    ]};
    if (request.path === catalog) return {status: 200, data: [{attributes: {name: '样本 Mix'}}]};
    if (request.path === `${catalog}/tracks` && !request.query) return {status: 200, data: [song('101')], next: `${catalog}/tracks?offset=1&limit=2&l=ja`};
    assert.deepEqual(request.query, {offset: '1', limit: '2', l: 'ja'});
    return {status: 200, data: [song('102'), song('103')]};
  }});
  const mix = await api.createConstellationReader({}, apple.client)('applemusic-mixes');
  assert.deepEqual(mix.playlists.map(entry => entry.id), ['jp:pl.fixture']);
  assert.equal(requests.length, 2, '推荐列表不预拉歌单曲目');
  const opened = await apple.fetchPlaylist(mix.playlists[0].id);
  assert.equal(opened.tracks.length, 3);
  assert.equal(opened.tracks[0].extra.isrc, 'ZZ0002600001');
  for (const next of ['https://external.invalid/x?offset=1', `${catalog}-other/tracks?offset=1`, `${catalog}/tracks?offset=0`, `${catalog}/tracks?offset=2&token=fixture`]) {
    apple.client.setBridge({call: async () => ({status: 200, next})});
    await assert.rejects(apple.client.catalogPlaylistTracks('jp', 'pl.fixture'), /续页地址不合法/);
  }

  const qq = api.mapQqRecommendation({ mid: 'fixture-mid', id: 301, name: '样本歌曲', singer: [{ name: '样本歌手' }],
    interval: '197', album: { mid: 'fixture-album', name: '样本专辑' }, file: { media_mid: 'fixture-media' } });
  const kg = api.mapKugouRecommendation({ hash: 'a'.repeat(32), hash_320: 'b'.repeat(32), hash_flac: 'c'.repeat(32),
    filename: '样本歌手 - 样本歌曲', author_name: '样本歌手', album_id: 401, album_audio_id: 402, album_name: '样本专辑',
    mixsongid: 403, sizable_cover: 'http://example.invalid/{size}/k.png', timelength_320: 284, time_length: '4:44' });
  assert.equal(track(1).extra.isrc, 'ZZ0002600001');
  assert.equal(track(1).extra.albumId, 333);
  assert.equal(qq.extra.mediaMid, 'fixture-media');
  assert.equal(qq.duration, 197);
  assert.equal(kg.title, '样本歌曲');
  assert.equal(kg.artist, '样本歌手');
  assert.equal(kg.album, '样本专辑');
  assert.equal(kg.duration, 284);
  assert.equal(kg.cover, 'https://example.invalid/0/k.png');
  assert.equal(kg.extra.albumId, 401);
  assert.equal(kg.extra.albumAudioId, 402);
  assert.equal(kg.extra.sqHash, 'c'.repeat(32));
  for (const sample of [track(1), qq, kg]) assert.equal(sample.originalUrl + sample.fallbackUrl, '');

  const accounts = cookieStub();
  let now = start, reads = 0, offline = false, pending;
  const read = async (_source, _cookie, date) => {
    reads++;
    if (pending) return pending.promise;
    if (offline) throw new Error('offline');
    return { ...content(reads), date };
  };
  const snapshots = new api.RecommendationSnapshots(dir('snapshots'), accounts, read, () => now);
  const get = () => snapshots.get('netease-daily');
  const [first, sameTime] = await Promise.all([get(), get()]);
  assert.equal(reads, 1);
  assert.equal(first.snapshot.date, '2026-11-29');
  assert.equal(first.snapshot.refreshAt, start + 1000);
  assert.deepEqual(first, sameTime);
  assert.deepEqual(await get(), first);
  const restored = new api.RecommendationSnapshots(dir('snapshots'), cookieStub(), async () => assert.fail('same day should read disk'), () => now);
  assert.deepEqual(await restored.get('netease-daily'), first);
  now += 1000;
  const next = await get();
  assert.equal(reads, 2);
  assert.equal(next.snapshot.date, '2026-11-30');
  assert.equal(next.snapshot.stale, false);
  now += 86400000;
  offline = true;
  const stale = await get();
  assert.equal(stale.status, 'ready');
  assert.deepEqual(stale.snapshot, { ...next.snapshot, stale: true });
  assert.equal(stale.retryAt, now + 60000);
  assert.deepEqual(await get(), stale);
  assert.equal(reads, 3);
  accounts.change('netease', 'fixture-account-b');
  assert.equal((await get()).status, 'unavailable');
  assert.equal(reads, 4);
  accounts.change('netease', 'fixture-account-c');
  pending = deferred();
  const oldAccount = get();
  accounts.change('netease', 'fixture-account-d');
  pending.resolve(content(11));
  assert.deepEqual(await oldAccount, { status: 'accountChanged' });
  pending = undefined;
  assert.equal((await get()).status, 'unavailable');
  accounts.change('netease', undefined);
  assert.deepEqual(await get(), { status: 'notLoggedIn' });
  assert.equal(reads, 6);

  const early = new api.RecommendationSnapshots(dir('early'), accounts, async () => ({ ...content(20), date: '2026-11-30' }), () => start);
  const earlyResult = await early.get('kugou-daily');
  assert.equal(earlyResult.snapshot.date, '2026-11-30');
  assert.equal(earlyResult.snapshot.refreshAt, start + 86401000);
  assert.deepEqual(earlyResult.snapshot.playbackHints, { 'netease:20': 'needs-fallback' });
  const kugouCache = new api.RecommendationSnapshots(dir('early'), accounts, async () => { throw new Error('offline'); }, () => start + 86401000);
  const kugouStale = await kugouCache.get('kugou-daily');
  assert.equal(kugouStale.snapshot.stale, true);
  assert.deepEqual(kugouStale.snapshot.playbackHints, earlyResult.snapshot.playbackHints);

  const flowAccounts = cookieStub();
  const secondBatch = deferred();
  let pulls = 0, providerFeedback = 0;
  const provider = { pull: async () => {
    switch (++pulls) {
      case 1: return [1, 1, 2, 3, 4, 5].map(track);
      case 2: return secondBatch.promise;
      case 3: case 4: throw new Error('offline');
      case 5: return [1, 2, 6].map(track);
      default: return [6, 7].map(track);
    }
  }, feedback: async () => { providerFeedback++; } };
  const flow = new api.RecommendationFlow(dir('flow'), flowAccounts, { 'netease-fm': provider, 'qq-radio': unused }, () => now);
  const session = (await flow.open('netease-fm')).state;
  const ids = state => state.queue.map(item => item.sourceId);
  assert.deepEqual(ids(session), ['1', '2', '3', '4', '5']);
  const firstTake = await flow.take(session.id);
  assert.equal(firstTake.track.id, 'netease:1');
  assert.equal(firstTake.state.queue.length, 4);
  assert.equal(pulls, 1);
  const secondTake = await flow.take(session.id);
  assert.equal(secondTake.track.id, 'netease:2');
  assert.equal(secondTake.state.queue.length, 3);
  assert.equal(pulls, 2);
  const shared = flow.fill(session.id);
  secondBatch.resolve([1, 3, 6, 6, 7].map(track));
  assert.deepEqual(ids(await shared), ['3', '4', '5', '6', '7']);
  assert.equal(pulls, 2);
  assert.equal(flow.recent().length, 0);
  assert.equal(flow.played(session.id, 'netease:7'), false);
  assert.equal(flow.played(session.id, 'netease:1'), true);
  assert.equal(flow.played(session.id, 'netease:1'), true);
  assert.equal(flow.feedback(session.id, 'netease:2', 'skip'), true);
  assert.equal(providerFeedback, 0);
  const saved = fs.readFileSync(path.join(dir('flow'), 'recommendation-flow.json'), 'utf8');
  assert.equal(saved.includes('fixture-account-a'), false);
  assert.equal(JSON.parse(saved).feedback[0].action, 'skip');
  assert.equal(JSON.parse(saved).history.length, 1);
  for (const id of [3, 4, 5, 6, 7]) assert.equal((await flow.take(session.id)).track.id, `netease:${id}`);
  assert.equal(pulls, 3);
  const waiting = await flow.take(session.id);
  assert.equal(waiting.track, null);
  assert.equal(waiting.state.retryAt, now + 2000);
  assert.equal(waiting.state.status, 'waiting');
  now += 1999;
  assert.equal((await flow.fill(session.id)).retryAt, now + 1);
  assert.equal(pulls, 3);
  now++;
  assert.equal((await flow.fill(session.id)).retryAt, now + 4000);
  assert.equal(pulls, 4);
  now += 4000;
  assert.equal((await flow.fill(session.id)).retryAt, now + 8000);
  assert.equal((await flow.take(session.id)).track, null);
  assert.equal(pulls, 5);
  now += 8000;
  assert.equal((await flow.fill(session.id)).retryAt, now + 16000);
  assert.equal(pulls, 6);
  flowAccounts.change('netease', 'fixture-account-other');
  assert.equal(flow.peek(session.id), null);
  assert.deepEqual(flow.recent(), []);

  let sequence = 0;
  const longProviders = { 'netease-fm': { pull: async () => Array.from({ length: 5 }, () => track(++sequence)) }, 'qq-radio': unused };
  const longFlow = new api.RecommendationFlow(dir('recent'), cookieStub(), longProviders, () => now);
  const historyId = (await longFlow.open('netease-fm')).state.id;
  for (let index = 1; index <= 203; index++) {
    const { track: played } = await longFlow.take(historyId);
    assert.equal(played.id, `netease:${index}`);
    assert.equal(longFlow.played(historyId, played.id), true);
  }
  assert.equal(longFlow.peek(historyId).history.length, 200);
  const restarted = new api.RecommendationFlow(dir('recent'), cookieStub(), longProviders, () => now);
  const recent = restarted.recent();
  assert.equal(recent.length, 200);
  assert.equal(recent[0].track.id, 'netease:203');
  assert.equal(recent.at(-1).track.id, 'netease:4');

  const handlers = new Map();
  const late = deferred();
  let created = 0, ipcPulls = 0;
  const ipcAccounts = cookieStub();
  const ipc = (name, payload) => handlers.get(`nebula:recommend:${name}`)({}, payload);
  api.registerIpcHandlers({ handle: (name, listener) => handlers.set(name, listener) }, { recommendations: () => {
    created++;
    return { snapshots: new api.RecommendationSnapshots(dir('ipc'), ipcAccounts, () => { ipcPulls++; return late.promise; }),
      flow: new api.RecommendationFlow(dir('ipc'), ipcAccounts, { 'netease-fm': unused, 'qq-radio': unused }) };
  } });
  assert.deepEqual(await ipc('enabled'), { ok: true, data: false });
  assert.deepEqual(await ipc('constellation', { source: 'netease-daily' }), { ok: false, error: 'recommendation-disabled' });
  assert.deepEqual(await ipc('flow-open', { source: 'qq-radio' }), { ok: false, error: 'recommendation-disabled' });
  assert.equal(created, 0);
  assert.equal(ipcPulls, 0);
  assert.deepEqual(await ipc('set-enabled', { enabled: 'true' }), { ok: false, error: 'invalid-enabled' });
  assert.deepEqual(await ipc('set-enabled', { enabled: true }), { ok: true, data: true });
  assert.equal(created, 0);
  assert.equal(ipcPulls, 0);
  assert.deepEqual(await ipc('constellation', { source: '__proto__' }), { ok: false, error: 'invalid-source' });
  assert.equal(ipcPulls, 0);
  const loading = ipc('constellation', { source: 'netease-daily' });
  await tick();
  assert.equal(ipcPulls, 1);
  assert.deepEqual(await ipc('set-enabled', { enabled: false }), { ok: true, data: false });
  late.resolve(content(93));
  assert.deepEqual(await loading, { ok: false, error: 'recommendation-disabled' });
  const bodianAccounts = cookieStub();
  bodianAccounts.change('bodian', 'uid=100001; token=fixture-bodian');
  let bodianRead = 0;
  const bodianAdapter = new api.BodianAdapter({}, bodianAccounts, async ({url, method, body}) => {
    const request = new URL(url);
    assert.equal(request.pathname, '/api/service/music/recommendList');
    assert.equal(request.searchParams.get('pn'), '1');
    assert.equal(method, 'GET');
    assert.equal(body, undefined);
    bodianRead++;
    const ids = [1, 2, 3, 4, 5, 6];
    return {status: 200, text: JSON.stringify({code: 200, data: {musicList: ids.map(id => ({id, name: '样本歌曲', artist: '样本歌手', duration: 202}))}})};
  });
  const bodianFlow = new api.RecommendationFlow(dir('bodian'), bodianAccounts, api.createFlowProviders({}, { bodian: bodianAdapter }));
  const bodianSession = (await bodianFlow.open('bodian-recommend')).state;
  assert.equal(bodianSession.queue.length, 6);
  for (let i = 1; i <= 6; i++) assert.equal((await bodianFlow.take(bodianSession.id)).track.sourceId, String(i));
  assert.deepEqual((await bodianFlow.fill(bodianSession.id)).endReason, 'duplicate');
  assert.equal((await bodianFlow.take(bodianSession.id)).state.status, 'ended');
  assert.equal(bodianRead, 2);
  for (const reason of ['empty', 'upstream']) {
    let calls = 0;
    const terminal = new api.RecommendationFlow(dir(reason), bodianAccounts, { 'bodian-recommend': {pull: async () => {
      calls++;
      if (reason === 'upstream') throw new Error('upstream');
      return [];
    }} });
    const opened = (await terminal.open('bodian-recommend')).state;
    assert.equal(opened.status, 'ended');
    assert.equal(opened.endReason, reason);
    assert.equal((await terminal.take(opened.id)).track, null);
    assert.equal(calls, 1);
  }
  console.log('recommendation-regression ok');
} finally {
  const target = fs.realpathSync(root);
  assert.equal(path.dirname(target), fs.realpathSync(os.tmpdir()));
  assert.match(path.basename(target), /^nebula-recommendation-fixture-[\w-]+$/);
  fs.rmSync(target, { recursive: true, force: true });
}
