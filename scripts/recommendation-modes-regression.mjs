import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// 星流的「模式 / 场景」选择器（网易云 / 汽水私人 FM、酷狗猜你喜欢）：参数透传、会话按模式隔离、场景目录读取失败只隐藏场景。
// 全部假数据 / 假传输层，不联网；依赖 pnpm build:main 产物。
const require = createRequire(import.meta.url);
const api = require('../dist-main/index.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-recommendation-modes-'));
const dir = name => path.join(root, name);
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('通过 ' + name); }
const wait = () => new Promise(resolve => setImmediate(resolve));
const cookieStub = (values = {}) => {
  const map = new Map(Object.entries(values));
  const listeners = [];
  return { getHeader: key => map.get(key), onChange: listener => listeners.push(listener),
    change(key, value) { value === undefined ? map.delete(key) : map.set(key, value); listeners.forEach(listener => listener(key)); } };
};
const track = (platform, id) => ({ id: `${platform}:${id}`, title: `歌${id}`, artist: '样本歌手', album: '', cover: '', duration: 200,
  platform, sourceId: String(id), originalUrl: '', fallbackUrl: '' });
const kugouCookie = `KugooID=123456; t=fake-token; kg_mid=fakemid; kg_dfid=fakedfid; kg_client=mobile`;
const kugouRow = n => ({ hash: String(n).padStart(32, 'A'), filename: `样本歌手 - 歌${n}`, songname: `歌${n}`, author_name: '样本歌手',
  singerinfo: [{ name: '样本歌手', id: '1' }], album_id: '977905', time_length: 217, timelength_320: 217, mixsongid: 4000 + n,
  trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/20250101/x.jpg' } });
const qishuiItem = id => ({ type: 'track', id: String(id), entity: { media: { media_id: String(id), track_entity: {
  base_info: { id: String(id), name: `汽水歌${id}`, duration_ms: 200500 },
  related_info: { artist_links: [{ name: '歌手甲' }], album_link: { name: '样本专辑' } },
  display_info: { cover_url: { uri: 'tos-cn-v-x/abc', urls: ['https://p3-luna.douyinpic.com/img/'] } },
  player_info: { vid: 'SECRET-VID' },
} } } });
const carCookie = JSON.stringify({ v: 1, userId: 'u-1', ticket: 't1' });
const json = value => JSON.stringify(value);

try {
  await test('选项校验：每家只认自己的模式；默认流规整成空对象；非法的模式 / 场景一律 invalid-mode', () => {
    const ok = (source, raw, expected) => assert.deepEqual(api.normalizeFlowOptions(source, raw), expected);
    const bad = (source, raw) => assert.throws(() => api.normalizeFlowOptions(source, raw), /invalid-mode/, `${source} ${json(raw)}`);
    for (const raw of [undefined, null, {}, { mode: 'default' }]) ok('netease-fm', raw, {});
    ok('netease-fm', { mode: 'familiar' }, { mode: 'familiar' });
    ok('netease-fm', { mode: 'explore' }, { mode: 'explore' });
    ok('netease-fm', { mode: 'scene', scene: 'FOCUS' }, { mode: 'scene', scene: 'FOCUS' });
    ok('netease-fm', { scene: 'RAP' }, { mode: 'scene', scene: 'RAP' });
    ok('netease-fm', { mode: 'familiar', sceneName: '多余字段被丢掉' }, { mode: 'familiar' });
    bad('netease-fm', { mode: 'scene', scene: 'NOT_A_SCENE' });
    bad('netease-fm', { mode: 'scene' });
    bad('netease-fm', { mode: 'small' });
    bad('netease-fm', { mode: 'PUZZLE_MODE_RCMD' });
    bad('netease-fm', { mode: 'familiar', scene: 'FOCUS' });
    bad('netease-fm', { mode: 'default', scene: 'FOCUS' });
    bad('netease-fm', 'familiar');
    bad('netease-fm', [{ mode: 'familiar' }]);
    bad('netease-fm', { mode: 7 });
    ok('qishui-fm', { mode: 'scene', scene: '30' }, { mode: 'scene', scene: '30' });
    ok('qishui-fm', { mode: 'explore' }, { mode: 'explore' });
    bad('qishui-fm', { mode: 'scene', scene: 'FOCUS' });
    bad('qishui-fm', { mode: 'scene', scene: '1; drop' });
    bad('qishui-fm', { mode: 'small' });
    ok('kugou-fm', { mode: 'small' }, { mode: 'small' });
    ok('kugou-fm', { mode: 'default' }, {});
    for (const raw of [{ mode: 'peak' }, { mode: 'radio' }, { mode: 'familiar' }, { mode: 'scene', scene: '1' }]) bad('kugou-fm', raw);
    for (const source of ['qq-radio', 'bodian-recommend', 'spotify-radio', 'ytmusic-radio']) {
      ok(source, {}, {});
      bad(source, { mode: 'familiar' });
      bad(source, { mode: 'small' });
    }
    assert.deepEqual(api.FLOW_MODES['netease-fm'], ['default', 'familiar', 'explore', 'scene']);
    assert.deepEqual(api.FLOW_MODES['kugou-fm'], ['default', 'small']);
    assert.equal(Object.keys(api.FLOW_MODES).length, 3, '只有三家有模式行');
    assert.equal(api.flowModeKey({}), 'default');
    assert.equal(api.flowModeKey({ mode: 'scene', scene: 'FOCUS' }), 'scene:FOCUS');
    assert.notEqual(api.flowModeKey({ mode: 'scene', scene: 'FOCUS' }), api.flowModeKey({ mode: 'scene', scene: 'RAP' }));
    assert.equal(api.flowSelectionLabel({}), '');
    assert.equal(api.flowSelectionLabel({ mode: 'familiar' }), '熟悉');
    assert.equal(api.flowSelectionLabel({ mode: 'scene', scene: 'FOCUS' }, '专注'), '专注');
    assert.equal(api.flowSelectionLabel({ mode: 'scene', scene: 'FOCUS' }), '场景');
    assert.equal(api.flowSelectionLabel({ mode: 'small' }), '小众');
  });

  await test('网易云：内置场景清单 4 组 42 个，每个 id 都被选项校验接受；模式参数映射（默认流仍走原 personal_fm）', () => {
    const groups = api.NETEASE_SCENE_GROUPS;
    assert.deepEqual(groups.map(group => group.name), ['心情', '活动', '曲风', '语种']);
    assert.equal(groups.flatMap(group => group.scenes).length, 42);
    for (const scene of groups.flatMap(group => group.scenes)) {
      assert.ok(scene.name && /^[A-Z_]+$/.test(scene.id));
      assert.deepEqual(api.normalizeFlowOptions('netease-fm', { mode: 'scene', scene: scene.id }), { mode: 'scene', scene: scene.id });
    }
    assert.equal(api.neteaseFmQuery(undefined), null);
    assert.equal(api.neteaseFmQuery({}), null);
    assert.deepEqual(api.neteaseFmQuery({ mode: 'familiar' }), { mode: 'FAMILIAR' });
    assert.deepEqual(api.neteaseFmQuery({ mode: 'explore' }), { mode: 'EXPLORE' });
    assert.deepEqual(api.neteaseFmQuery({ mode: 'scene', scene: 'FOCUS' }), { mode: 'SCENE_RCMD', submode: 'FOCUS' });
    assert.equal(api.neteaseFmQuery({ mode: 'scene' }), null, '没有场景 id 不发场景请求');
  });

  await test('酷狗：默认 mode=normal，小众 mode=small；两种都只发取下一批 action=play，不带歌曲上报字段', async () => {
    const requests = [];
    const http = { requestJson: async (url, opts) => { requests.push({ url, body: opts.body }); return { status: 1, error_code: 0, data: { song_list: [kugouRow(1), kugouRow(2)] } }; } };
    const providers = api.createFlowProviders(http, {});
    await providers['kugou-fm'].pull(kugouCookie);
    await providers['kugou-fm'].pull(kugouCookie, {});
    await providers['kugou-fm'].pull(kugouCookie, { mode: 'small' });
    assert.deepEqual(requests.map(entry => entry.body.mode), ['normal', 'normal', 'small']);
    for (const { body } of requests) {
      assert.equal(body.action, 'play');
      for (const forbidden of ['hash', 'songid', 'playtime', 'cur_mark']) assert.ok(!(forbidden in body), `请求体不带 ${forbidden}`);
    }
    const flow = new api.RecommendationFlow(dir('kugou'), cookieStub({ kugou: kugouCookie }), providers);
    const opened = await flow.open('kugou-fm', { mode: 'small' });
    assert.equal(opened.status, 'open');
    assert.deepEqual(opened.state.options, { mode: 'small' });
    assert.equal(requests.at(-1).body.mode, 'small', '会话把模式交给提供者');
    await assert.rejects(flow.open('kugou-fm', { mode: 'peak' }), /invalid-mode/);
  });

  await test('汽水：熟悉 / 探索 / 场景翻成 feed_preference；请求体仍只读（played_media 为空）、不取播放地址', async () => {
    assert.deepEqual(api.qishuiFeedOptions(undefined), {});
    assert.deepEqual(api.qishuiFeedOptions({ mode: 'familiar' }), { preference: 'familiar' });
    assert.deepEqual(api.qishuiFeedOptions({ mode: 'explore' }), { preference: 'fresh' });
    assert.deepEqual(api.qishuiFeedOptions({ mode: 'scene', scene: '30' }), { scene: '30' });
    const fetches = [];
    const store = new api.CookieStore(dir('qishui-car.json'));
    store.set('qishui-car', json({ v: 1, deviceId: '1234567890123456789', ticket: 'fake-ticket', guardKey: 'k', guardCert: 'c', guardTsSign: 's',
      accessCode: 'a', openId: 'o', expiresAt: 1, userId: 'u-9', user: { nickname: 'n', isVip: false } }));
    const car = new api.QishuiCar(store, { fetch: async (url, init) => {
      fetches.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined });
      const reply = String(url).includes('/client/token/get/') ? { client_token: 'public-token' }
        : String(url).includes('/feed/mode/') ? { data: { feed_mode_block: [
          { title: '心情', feed_mode: [{ entity: { feed_mode: { scene_mode: { scene_mode_id: 11 }, text: '放松' } } }, { entity: { feed_mode: { scene_mode: { scene_mode_id: 12 }, text: '开心' } } }] },
          { title: '', feed_mode: [{ entity: { feed_mode: { scene_mode: { scene_mode_id: '13' }, text: '驾车' } } }, { entity: { feed_mode: { scene_mode: { scene_mode_id: 11 }, text: '重复' } } }, { entity: { feed_mode: { text: '没有 id' } } }] },
          { title: '空组', feed_mode: [] },
        ] } }
        : { data: { items: [qishuiItem('8001')], has_more: true } };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => reply };
    } });
    const feedBody = () => fetches.filter(entry => entry.url.includes('/feed/song-tab/')).at(-1).body;
    await car.fetchFeedItems(0, 5, { preference: 'familiar' });
    assert.equal(feedBody().feed_preference.preference_mode, 'familiar');
    assert.equal(feedBody().feed_preference.scene_mode_id, null);
    assert.equal(feedBody().feed_preference.scene_mode_select_time, null);
    await car.fetchFeedItems(0, 5, { preference: 'fresh' });
    assert.equal(feedBody().feed_preference.preference_mode, 'fresh');
    await car.fetchFeedItems(2, 5, { scene: '30', selectedAt: 1_700_000_000_000 });
    assert.equal(feedBody().feed_preference.scene_mode_id, 30);
    assert.equal(feedBody().feed_preference.scene_mode_select_time, 1_700_000_000_000);
    assert.equal(feedBody().feed_preference.preference_mode, null);
    assert.deepEqual(feedBody().played_media, []);
    await car.fetchFeedItems(0, 5);
    assert.deepEqual(feedBody().feed_preference, { scene_mode_id: null, scene_mode_select_time: null, preference_mode: null,
      total_request_count: 1, preference_mode_request_count: 1, current_mode_request_count: 1 }, '默认流请求体与以前完全一致');
    await assert.rejects(car.fetchFeedItems(0, 5, { scene: '30', preference: 'familiar' }), error => error.code === 'invalid-response');
    await assert.rejects(car.fetchFeedItems(0, 5, { scene: 'abc' }), error => error.code === 'invalid-response');
    await assert.rejects(car.fetchFeedItems(0, 5, { preference: 'Familiar!' }), error => error.code === 'invalid-response');
    const modes = await car.fetchFeedModes();
    assert.deepEqual(modes, [{ id: '11', name: '放松', group: '心情' }, { id: '12', name: '开心', group: '心情' }, { id: '13', name: '驾车', group: '' }], '按平台分组原样读，去重、丢掉没有 id 的');
    assert.ok(fetches.filter(entry => entry.url.includes('/feed/mode/')).every(entry => !('played_media' in entry.body)));
    assert.ok(!fetches.some(entry => /dislike|collect|playlist\/(add|del)|media\/mget/.test(entry.url)), '没有写接口、没有取播放地址');
    store.clear('qishui-car');
    await assert.rejects(car.fetchFeedModes(), error => error.code === 'auth-required');
  });

  await test('汽水星流：每种模式把参数交给读取；换模式新会话从第 0 次请求起；迟到的旧读取不给新会话的计数加一', async () => {
    const calls = [];
    let release;
    let hold = false;
    const gate = new Promise(resolve => { release = resolve; });
    let serial = 0;
    const car = { loadCredential: () => ({ userId: 'u-1' }), fetchFeedItems: async (requests, count, options) => {
      calls.push({ requests, count, ...options });
      if (hold) { hold = false; await gate; }
      return Array.from({ length: count }, () => qishuiItem(String(7000 + ++serial)));
    } };
    const cookies = cookieStub({ 'qishui-car': carCookie });
    const flow = new api.RecommendationFlow(dir('qishui-modes'), cookies, api.createFlowProviders({}, { qishui: { car } }));
    const first = await flow.open('qishui-fm');
    assert.equal(first.state.queue.length, 8);
    assert.deepEqual(calls[0], { requests: 0, count: 20, selectedAt: calls[0].selectedAt });
    assert.ok(!('preference' in calls[0]) && !('scene' in calls[0]));
    const familiar = await flow.open('qishui-fm', { mode: 'familiar' });
    assert.notEqual(familiar.state.id, first.state.id, '换模式是新会话');
    assert.equal(flow.peek(first.state.id), null, '旧会话收掉');
    assert.equal(calls[1].requests, 0);
    assert.equal(calls[1].preference, 'familiar');
    const same = await flow.open('qishui-fm', { mode: 'familiar' });
    assert.equal(same.state.id, familiar.state.id, '同模式复用会话');
    assert.equal(calls.length, 2);
    const explore = await flow.open('qishui-fm', { mode: 'explore' });
    assert.equal(calls[2].preference, 'fresh');
    const scene = await flow.open('qishui-fm', { mode: 'scene', scene: '30' });
    assert.equal(calls[3].scene, '30');
    assert.ok(calls[3].selectedAt > 0);
    const other = await flow.open('qishui-fm', { mode: 'scene', scene: '31' });
    assert.notEqual(other.state.id, scene.state.id, '换场景也是新会话');
    assert.equal(calls[4].scene, '31');
    assert.deepEqual(other.state.options, { mode: 'scene', scene: '31' });
    assert.equal(explore.state.options.mode, 'explore');
    // 迟到的旧读取：先让一个读取卡住，提供者换会话（reset）后它才回来，不能把新会话的请求计数拨快
    const providers = api.createFlowProviders({}, { qishui: { car } });
    const qishui = providers['qishui-fm'];
    calls.length = 0;
    hold = true;
    const stuck = qishui.pull('', { mode: 'explore' });
    await wait();
    qishui.reset();
    const fresh = await qishui.pull('', { mode: 'familiar' });
    release();
    assert.deepEqual(await stuck, [], '旧读取回来也不交曲目');
    assert.equal(fresh.length, 8);
    await qishui.pull('', { mode: 'familiar' });
    await qishui.pull('', { mode: 'familiar' });
    await qishui.pull('', { mode: 'familiar' });
    const familiarCalls = calls.filter(call => call.preference === 'familiar');
    assert.deepEqual(familiarCalls.map(call => call.requests), [0, 1], '新会话第一次是第 0 次、第二次是第 1 次（旧读取不给它加一）');
  });

  await test('汽水场景目录：按平台分组、缓存、读不到只当不可用（其余模式照常）；没有车机授权按未登录', async () => {
    let reads = 0;
    let broken = false;
    let userId = 'u-1';
    const car = { loadCredential: () => ({ userId }), fetchFeedItems: async () => [], fetchFeedModes: async () => {
      reads++;
      if (broken) throw new Error('offline');
      return [{ id: '11', name: '放松', group: '心情' }, { id: '12', name: '开心', group: '心情' }, { id: '13', name: '驾车', group: '' }, { id: '21', name: '深夜', group: '时段' }];
    } };
    const cookies = cookieStub({ 'qishui-car': carCookie });
    const flow = new api.RecommendationFlow(dir('qishui-scenes'), cookies, api.createFlowProviders({}, { qishui: { car } }));
    const read = await flow.scenes('qishui-fm');
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.groups.map(group => [group.name, group.scenes.map(scene => scene.name)]),
      [['心情', ['放松', '开心']], ['场景', ['驾车']], ['时段', ['深夜']]], '平台的分组名原样用，没名字的并进「场景」');
    assert.deepEqual(read.groups[0].scenes[0], { id: '11', name: '放松' });
    await flow.scenes('qishui-fm');
    assert.equal(reads, 1, '十分钟内用缓存');
    userId = 'u-2';
    await flow.scenes('qishui-fm');
    assert.equal(reads, 2, '换车机账号不用旧账号的缓存');
    userId = 'u-3';
    broken = true;
    assert.deepEqual(await flow.scenes('qishui-fm'), { status: 'unavailable' }, '读不到：只回不可用，不抛、不影响别的模式');
    const open = await flow.open('qishui-fm', { mode: 'familiar' });
    assert.equal(open.status, 'open', '场景读不到不影响熟悉 / 探索');
    cookies.change('qishui-car', undefined);
    assert.deepEqual(await flow.scenes('qishui-fm'), { status: 'notLoggedIn' });
    const empty = new api.RecommendationFlow(dir('qishui-empty'), cookieStub({ 'qishui-car': carCookie }), { 'qishui-fm': { pull: async () => [], scenes: async () => [{ id: 'g', name: '空', scenes: [] }] } });
    assert.deepEqual(await empty.scenes('qishui-fm'), { status: 'unavailable' }, '全是空组也当读不到');
    assert.deepEqual(await empty.scenes('qq-radio'), { status: 'notLoggedIn' });
    const noScenes = new api.RecommendationFlow(dir('no-scenes'), cookieStub({ kugou: kugouCookie }), api.createFlowProviders({}, {}));
    assert.deepEqual(await noScenes.scenes('kugou-fm'), { status: 'unavailable' }, '没有场景的来源');
    const ne = new api.RecommendationFlow(dir('ne-scenes'), cookieStub({ netease: 'MUSIC_U=fixture' }), api.createFlowProviders({}, {}));
    const neScenes = await ne.scenes('netease-fm');
    assert.equal(neScenes.status, 'ok');
    assert.equal(neScenes.groups.flatMap(group => group.scenes).length, 42);
  });

  await test('会话按「来源 + 模式」隔离：同模式复用，换模式不复用旧队列；账号隔离、冷却、取消照旧；模式不改反馈只存本地', async () => {
    const pulls = [];
    let resets = 0;
    let now = 1_000_000;
    const provider = (platform) => ({
      pull: async (_cookie, options) => {
        pulls.push(options);
        const tag = options?.mode === 'scene' ? `scene-${options.scene}` : options?.mode ?? 'default';
        return [1, 2, 3, 4].map(n => track(platform, `${tag}-${n}`));
      },
      reset: () => { resets++; },
    });
    const cookies = cookieStub({ netease: 'MUSIC_U=a' });
    const flow = new api.RecommendationFlow(dir('isolation'), cookies, { 'netease-fm': provider('netease') }, () => now);
    const a = await flow.open('netease-fm');
    assert.deepEqual(a.state.queue.map(item => item.sourceId).slice(0, 2), ['default-1', 'default-2']);
    assert.deepEqual(a.state.options, {});
    const again = await flow.open('netease-fm', {});
    assert.equal(again.state.id, a.state.id, '默认流复用');
    assert.equal((await flow.open('netease-fm', { mode: 'default' })).state.id, a.state.id);
    assert.equal(pulls.length, 1);
    const taken = await flow.take(a.state.id);
    assert.equal(taken.track.sourceId, 'default-1');
    assert.equal(flow.played(a.state.id, taken.track.id), true);
    const familiar = await flow.open('netease-fm', { mode: 'familiar' });
    assert.notEqual(familiar.state.id, a.state.id);
    assert.equal(flow.peek(a.state.id), null, '旧会话收掉，旧队列不复用');
    assert.ok(familiar.state.queue.every(item => item.sourceId.startsWith('familiar-')), '新队列只含新模式的一批');
    assert.deepEqual(familiar.state.options, { mode: 'familiar' });
    assert.deepEqual(pulls.at(-1), { mode: 'familiar' });
    assert.equal(resets, 2, '每个新会话前提供者先 reset');
    assert.equal(flow.feedback(a.state.id, taken.track.id, 'skip'), false, '旧会话 id 不再认');
    const scene = await flow.open('netease-fm', { mode: 'scene', scene: 'FOCUS' });
    assert.ok(scene.state.queue.every(item => item.sourceId.startsWith('scene-FOCUS-')));
    assert.deepEqual(pulls.at(-1), { mode: 'scene', scene: 'FOCUS' });
    const rap = await flow.open('netease-fm', { mode: 'scene', scene: 'RAP' });
    assert.notEqual(rap.state.id, scene.state.id);
    assert.ok(rap.state.queue.every(item => item.sourceId.startsWith('scene-RAP-')));
    const back = await flow.open('netease-fm');
    assert.ok(back.state.queue.every(item => item.sourceId.startsWith('default-')), '切回默认流也是新的一批，不复用旧队列');
    assert.notEqual(back.state.id, a.state.id);
    // 模式不动反馈语义：只存本地，没有远端写入
    const t = await flow.take(back.state.id);
    assert.equal(flow.feedback(back.state.id, t.track.id, 'dislike'), true);
    // 非法选项不开会话、不动现有会话
    await assert.rejects(flow.open('netease-fm', { mode: 'scene', scene: 'NOPE' }), /invalid-mode/);
    assert.ok(flow.peek(back.state.id), '非法选项不关掉现有会话');
    await assert.rejects(flow.open('qq-radio', { mode: 'familiar' }), /invalid-mode/);
    // 账号隔离：换账号收会话
    cookies.change('netease', 'MUSIC_U=b');
    assert.equal(flow.peek(back.state.id), null);
    const fresh = await flow.open('netease-fm', { mode: 'explore' });
    assert.notEqual(fresh.state.id, back.state.id);
  });

  await test('换模式时旧会话的迟到答复丢弃；新模式失败走冷却，不抛、不复用旧队列', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let now = 5_000_000;
    let failing = false;
    const provider = { pull: async (_cookie, options) => {
      if (options?.mode === 'familiar' && failing) throw new Error('offline');
      if (!options?.mode && gate) await gate;
      return [track('netease', `${options?.mode ?? 'default'}-1`), track('netease', `${options?.mode ?? 'default'}-2`)];
    } };
    const flow = new api.RecommendationFlow(dir('late'), cookieStub({ netease: 'MUSIC_U=a' }), { 'netease-fm': provider }, () => now);
    const slow = flow.open('netease-fm');
    await wait();
    release();
    const first = await slow;
    assert.equal(first.status, 'open');
    failing = true;
    const familiar = await flow.open('netease-fm', { mode: 'familiar' });
    assert.equal(familiar.status, 'open');
    assert.equal(familiar.state.queue.length, 0, '旧队列不顶替');
    assert.equal(familiar.state.status, 'waiting', '失败进入冷却');
    assert.ok(familiar.state.retryAt > now);
    // 旧会话在途的读取在换模式后才完成：不写进新会话
    let release2;
    const gate2 = new Promise(resolve => { release2 = resolve; });
    const lateProvider = { pull: async (_cookie, options) => {
      if (!options?.mode) { await gate2; return [track('netease', 'late-1')]; }
      return [track('netease', 'new-1')];
    } };
    const lateFlow = new api.RecommendationFlow(dir('late2'), cookieStub({ netease: 'MUSIC_U=a' }), { 'netease-fm': lateProvider }, () => now);
    const opening = lateFlow.open('netease-fm');
    await wait();
    const switching = lateFlow.open('netease-fm', { mode: 'explore' }); // 同一平台同一时间只有一次读取：新会话等旧读取结束再发
    await wait();
    release2();
    const orphan = await opening;
    const switched = await switching;
    assert.deepEqual(orphan, { status: 'closed' });
    assert.deepEqual(switched.state.queue.map(item => item.sourceId), ['new-1']);
    assert.deepEqual(lateFlow.peek(switched.state.id).queue.map(item => item.sourceId), ['new-1'], '迟到的旧批次没有混进来');
  });

  await test('IPC：flow-open 透传并校验选项，flow-scenes 返回场景分组；非法选项回 invalid-mode', async () => {
    const handlers = new Map();
    const ipc = (name, payload) => handlers.get(`nebula:recommend:${name}`)({}, payload);
    const seen = [];
    const cookies = cookieStub({ netease: 'MUSIC_U=a', kugou: kugouCookie });
    const providers = {
      'netease-fm': { pull: async (_c, options) => { seen.push(['netease', options]); return [track('netease', 'x1')]; }, scenes: async () => api.NETEASE_SCENE_GROUPS.map(group => ({ ...group })) },
      'kugou-fm': { pull: async (_c, options) => { seen.push(['kugou', options]); return [track('kugou', 'k1')]; } },
    };
    api.registerIpcHandlers({ handle: (name, listener) => handlers.set(name, listener) }, { recommendations: () => ({
      snapshots: new api.RecommendationSnapshots(dir('ipc-snap'), cookies, async () => { throw new Error('unused'); }),
      flow: new api.RecommendationFlow(dir('ipc-flow'), cookies, providers),
    }) });
    assert.deepEqual(await ipc('flow-open', { source: 'netease-fm' }), { ok: false, error: 'recommendation-disabled' });
    await ipc('set-enabled', { enabled: true });
    const open = await ipc('flow-open', { source: 'netease-fm', options: { mode: 'scene', scene: 'FOCUS' } });
    assert.equal(open.ok, true);
    assert.deepEqual(open.data.state.options, { mode: 'scene', scene: 'FOCUS' });
    assert.deepEqual(seen.at(-1), ['netease', { mode: 'scene', scene: 'FOCUS' }]);
    assert.deepEqual(await ipc('flow-open', { source: 'netease-fm', options: { mode: 'scene', scene: 'NOPE' } }), { ok: false, error: 'invalid-mode' });
    assert.deepEqual(await ipc('flow-open', { source: 'netease-fm', options: 'familiar' }), { ok: false, error: 'invalid-mode' });
    const kugou = await ipc('flow-open', { source: 'kugou-fm', options: { mode: 'small' } });
    assert.deepEqual(seen.at(-1), ['kugou', { mode: 'small' }]);
    assert.deepEqual(kugou.data.state.options, { mode: 'small' });
    const scenes = await ipc('flow-scenes', { source: 'netease-fm' });
    assert.equal(scenes.ok, true);
    assert.equal(scenes.data.status, 'ok');
    assert.equal(scenes.data.groups.length, 4);
    assert.deepEqual(await ipc('flow-scenes', { source: 'kugou-fm' }), { ok: true, data: { status: 'unavailable' } });
    assert.deepEqual(await ipc('flow-scenes', { source: '__proto__' }), { ok: false, error: 'invalid-source' });
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log(`星流模式 / 场景选择器回归通过（${passed} 项）`);
