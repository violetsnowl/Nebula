import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// 星流的平台来源扩展（对照 Folia 补齐）：汽水车机推荐流、酷狗私人 FM、Spotify 歌曲电台、YouTube Music 歌曲电台。
// 全部假数据 / 假传输层，不联网；依赖 pnpm build:main 产物。
const require = createRequire(import.meta.url);
const api = require('../dist-main/index.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-recommendation-radio-'));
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
const track = (platform, id, extra = {}) => ({ id: `${platform}:${id}`, title: `歌${id}`, artist: '样本歌手', album: '', cover: '', duration: 200,
  platform, sourceId: String(id), originalUrl: '', fallbackUrl: '', ...extra });
const sid = n => String(n).padStart(22, 'A');

const qishuiItem = (id, over = {}) => ({ type: 'track', id: String(id), entity: { media: { media_id: String(id), track_entity: {
  base_info: { id: String(id), name: `汽水歌${id}`, duration_ms: 200500, song_maker_team: { composers: [{ name: '作曲人' }] }, ...over.base },
  related_info: { artist_links: [{ name: '歌手甲' }, { name: '歌手乙' }], album_link: { name: '样本专辑' }, ...over.related },
  display_info: { cover_url: { uri: 'tos-cn-v-x/abc', urls: ['https://p3-luna.douyinpic.com/img/'] }, ...over.display },
  player_info: { vid: 'SECRET-VID' },
} } } });

const kugouCookie = (mobile = true) => `KugooID=123456; t=fake-token; kg_mid=fakemid; kg_dfid=fakedfid${mobile ? '; kg_client=mobile' : ''}`;
const kugouRow = (n, over = {}) => ({ hash: String(n).padStart(32, 'A'), filename: `样本歌手 - 歌${n}`, songname: `歌${n}`, author_name: '样本歌手',
  singerinfo: [{ name: '样本歌手', id: '1' }], album_id: '977905', time_length: 217, timelength_320: 217, mixsongid: 4000 + n,
  trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/20250101/x.jpg' }, ...over });

const panelVideo = (id, over = {}) => ({ playlistPanelVideoRenderer: {
  videoId: id, title: { runs: [{ text: over.title ?? `电台歌${id}` }] },
  longBylineText: { runs: [
    { text: over.artist ?? '样本歌手', navigationEndpoint: { browseEndpoint: { browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } } } } },
    { text: ' • ' },
    { text: over.album ?? '样本专辑', navigationEndpoint: { browseEndpoint: { browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ALBUM' } } } } },
    { text: ' • ' }, { text: '2020' },
  ] },
  lengthText: { runs: [{ text: over.length ?? '3:30' }] },
  thumbnail: { thumbnails: [{ url: 'https://lh3.googleusercontent.com/small', width: 60, height: 60 }, { url: 'https://lh3.googleusercontent.com/big', width: 226, height: 226 }] },
  navigationEndpoint: { watchEndpoint: { watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: over.type ?? 'MUSIC_VIDEO_TYPE_ATV' } } } },
} });
const vid = n => `vid${String(n).padStart(8, '0')}`;
const nextAnswer = (ids, wrap = false) => ({ contents: { singleColumnMusicWatchNextResultsRenderer: { tabbedRenderer: { watchNextTabbedResultsRenderer: { tabs: [{ tabRenderer: { content: {
  musicQueueRenderer: { content: { playlistPanelRenderer: { contents: ids.map(id => wrap ? { playlistPanelVideoWrapperRenderer: { primaryRenderer: panelVideo(id) } } : panelVideo(id)) } } } } } }] } } } } });
const videoTile = (id, dur = '3:45') => ({ tileRenderer: {
  header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360 }] },
    thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: dur } } }] } },
  metadata: { tileMetadataRenderer: { title: { simpleText: `喜欢的歌 ${id}` }, lines: [{ lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: '歌手甲' }] } } }] } }] } },
  onSelectCommand: { watchEndpoint: { videoId: id } }, contentId: id, contentType: 'TILE_CONTENT_TYPE_VIDEO' } });

try {
  await test('来源表：七个来源各自对应平台，汽水星流读车机票据条目而不是 PC 登录', () => {
    assert.deepEqual(Object.keys(api.flowSources).sort(),
      ['bodian-recommend', 'kugou-fm', 'netease-fm', 'qishui-fm', 'qq-radio', 'spotify-radio', 'ytmusic-radio']);
    assert.equal(api.flowSources['qishui-fm'], 'qishui');
    assert.equal(api.flowCookieKey('qishui-fm'), 'qishui-car');
    assert.equal(api.flowCookieKey('kugou-fm'), 'kugou');
    assert.equal(api.flowCookieKey('netease-fm'), 'netease');
    assert.equal(api.flowAccountKey('spotify-radio', 'token-a'), api.flowAccountKey('spotify-radio', 'token-b'), 'Spotify 令牌轮换不换账号');
    assert.equal(api.flowAccountKey('ytmusic-radio', 'token-a'), api.flowAccountKey('ytmusic-radio', 'token-b'));
    assert.notEqual(api.flowAccountKey('netease-fm', 'a'), api.flowAccountKey('netease-fm', 'b'));
    const car = ticket => JSON.stringify({ v: 1, userId: 'u-1', ticket });
    assert.equal(api.flowAccountKey('qishui-fm', car('t1')), api.flowAccountKey('qishui-fm', car('t2')), '汽水票据续期不换账号');
    assert.notEqual(api.flowAccountKey('qishui-fm', car('t1')), api.flowAccountKey('qishui-fm', JSON.stringify({ v: 1, userId: 'u-2' })));
  });

  await test('汽水推荐流映射：只取目录字段，歌手取 artist_links，没有时退回词曲作者，封面补尺寸后缀', () => {
    const mapped = api.mapQishuiRecommendation(qishuiItem('7036147463854262273'));
    assert.equal(mapped.id, 'qishui:7036147463854262273');
    assert.equal(mapped.sourceId, '7036147463854262273');
    assert.equal(mapped.platform, 'qishui');
    assert.equal(mapped.title, '汽水歌7036147463854262273');
    assert.deepEqual(mapped.artists, ['歌手甲', '歌手乙']);
    assert.equal(mapped.artist, '歌手甲 / 歌手乙');
    assert.equal(mapped.album, '样本专辑');
    assert.equal(mapped.duration, 201);
    assert.equal(mapped.cover, 'https://p3-luna.douyinpic.com/img/tos-cn-v-x/abc~c5_500x500.jpg');
    assert.equal(mapped.originalUrl + mapped.fallbackUrl, '');
    assert.ok(!JSON.stringify(mapped).includes('SECRET-VID'), '不带播放信息');
    assert.deepEqual(api.mapQishuiRecommendation(qishuiItem('55', { related: { artist_links: [] } })).artists, ['作曲人']);
    assert.equal(api.mapQishuiRecommendation(qishuiItem('abc')), null, '非数字 id 丢掉');
    assert.equal(api.mapQishuiRecommendation(qishuiItem('56', { base: { name: '' } })), null);
    assert.equal(api.mapQishuiRecommendation(null), null);
  });

  await test('汽水星流：每次交一小批，余下的留给下次；请求计数从 0 起，新会话重新计；没有车机票据不请求', async () => {
    const calls = [];
    let credential = { userId: 'u-1' };
    let serial = 0;
    const car = { loadCredential: () => credential, fetchFeedItems: async (requests, count) => {
      calls.push([requests, count]);
      return Array.from({ length: count }, () => qishuiItem(String(7000 + ++serial)));
    } };
    const cookies = cookieStub({ 'qishui-car': JSON.stringify({ v: 1, userId: 'u-1', ticket: 't1' }) });
    const providers = api.createFlowProviders({}, { qishui: { car } });
    const flow = new api.RecommendationFlow(dir('qishui'), cookies, providers);
    const opened = await flow.open('qishui-fm');
    assert.equal(opened.status, 'open');
    assert.equal(opened.state.queue.length, 8);
    assert.deepEqual(calls, [[0, 20]], '首次请求');
    const id = opened.state.id;
    for (let i = 0; i < 8; i++) assert.ok((await flow.take(id)).track);
    await wait();
    assert.equal(calls.length, 1, '读到的 20 首先消化完，不急着再请求');
    const state = flow.peek(id);
    assert.ok(state.queue.length >= 8 && state.queue.length <= 12);
    const ids = new Set();
    for (let i = 0; i < 40; i++) {
      const taken = await flow.take(id);
      if (!taken?.track) break;
      assert.ok(!ids.has(taken.track.sourceId), '同一首不重复交');
      ids.add(taken.track.sourceId);
    }
    assert.ok(calls.length >= 2 && calls[1][0] === 1, '第二次请求带上请求数');
    // 票据续期（cookie 串变了，账号没变）：同一会话继续
    cookies.change('qishui-car', JSON.stringify({ v: 1, userId: 'u-1', ticket: 't2-renewed' }));
    assert.ok(flow.peek(id), '续期不关会话');
    const again = await flow.open('qishui-fm');
    assert.equal(again.state.id, id, '同账号复用会话');
    // 换账号：旧会话收掉，新会话从头计数
    cookies.change('qishui-car', JSON.stringify({ v: 1, userId: 'u-2', ticket: 't3' }));
    assert.equal(flow.peek(id), null);
    const before = calls.length;
    const second = await flow.open('qishui-fm');
    assert.equal(second.status, 'open');
    assert.deepEqual(calls[before], [0, 20], '新会话重新计数');
    // 没有车机授权记录：当未登录，不请求
    credential = null;
    flow.close(second.state.id);
    const none = await flow.open('qishui-fm');
    assert.deepEqual(none, { status: 'notLoggedIn' });
    assert.equal(calls.length, before + 1);
    cookies.change('qishui-car', undefined);
    assert.deepEqual(await flow.open('qishui-fm'), { status: 'notLoggedIn' });
  });

  await test('汽水读推荐流：请求体只读（played_media 为空、不带场景与偏好）、走公共读取、不要求票据未过期', async () => {
    const fetches = [];
    const cookies = cookieStub();
    const store = new api.CookieStore(dir('qishui-car.json'));
    store.set('qishui-car', JSON.stringify({ v: 1, deviceId: '1234567890123456789', ticket: 'fake-ticket', guardKey: 'k', guardCert: 'c', guardTsSign: 's',
      accessCode: 'a', openId: 'o', expiresAt: 1, userId: 'u-9', user: { nickname: 'n', isVip: false } }));
    const car = new api.QishuiCar(store, { fetch: async (url, init) => {
      fetches.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined, headers: init?.headers ?? {} });
      const json = String(url).includes('/client/token/get/') ? { client_token: 'public-token' } : { data: { items: [qishuiItem('8001'), { type: 'ad', id: 'x' }], has_more: true } };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => json };
    } });
    void cookies;
    const first = await car.fetchFeedItems(0, 12);
    assert.equal(first.length, 1, '只收 track 类型');
    const feed = fetches.find(entry => entry.url.includes('/feed/song-tab/'));
    assert.ok(feed.url.startsWith('https://open.douyin.com/api/luna/v1/platform/feed/song-tab/?'));
    assert.equal(feed.headers['access-token'], 'public-token', '公共读取用客户端令牌');
    assert.ok(!('bd-ticket-guard-client-data' in feed.headers), '不带票据签名');
    assert.deepEqual(feed.body.played_media, []);
    assert.equal(feed.body.count, 12);
    assert.equal(feed.body.is_first_request, true);
    assert.equal(feed.body.with_client_cache, false);
    assert.deepEqual(feed.body.feed_preference, { scene_mode_id: null, scene_mode_select_time: null, preference_mode: null,
      total_request_count: 1, preference_mode_request_count: 1, current_mode_request_count: 1 });
    assert.equal(feed.body.common_params.user_id, 'u-9');
    await car.fetchFeedItems(3, 10);
    const later = fetches.filter(entry => entry.url.includes('/feed/song-tab/')).at(-1).body;
    assert.equal(later.is_first_request, false);
    assert.equal(later.with_client_cache, true);
    assert.equal(later.feed_preference.total_request_count, 4);
    store.clear('qishui-car');
    await assert.rejects(car.fetchFeedItems(0, 5), error => error.code === 'auth-required');
    assert.ok(!fetches.some(entry => /dislike|collect|playlist\/(add|del)|media\/mget/.test(entry.url)), '没有写接口、没有取播放地址');
  });

  await test('酷狗私人 FM：只发 action=play 的取下一批，不带歌曲上报字段；封面取 union_cover；网页票据不够用', async () => {
    const requests = [];
    const http = { requestJson: async (url, opts) => {
      requests.push({ url, opts });
      return { status: 1, error_code: 0, data: { song_list: [kugouRow(1), kugouRow(2), kugouRow(1), { songname: '没有 hash' }, null] } };
    } };
    const providers = api.createFlowProviders(http, {});
    const list = await providers['kugou-fm'].pull(kugouCookie());
    assert.equal(requests.length, 1);
    const { url, opts } = requests[0];
    assert.ok(url.startsWith('https://gateway.kugou.com/v2/personal_recommend?'));
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers['x-router'], 'persnfm.service.kugou.com');
    const body = opts.body;
    assert.equal(body.action, 'play');
    for (const forbidden of ['hash', 'songid', 'playtime', 'cur_mark']) assert.ok(!(forbidden in body), `请求体不带 ${forbidden}`);
    assert.equal(body.is_overplay, 0);
    assert.equal(body.mode, 'normal');
    assert.equal(body.appid, 1005);
    assert.equal(body.key, api.kugouParamsKey(body.clienttime), '参数密钥按请求体时间生成');
    assert.equal(body.userid, '123456');
    assert.equal(body.token, 'fake-token');
    const query = new URL(url).searchParams;
    const params = Object.fromEntries([...query].filter(([name]) => name !== 'signature'));
    assert.equal(query.get('signature'), api.kugouMobileSign(params, JSON.stringify(body)), '签名覆盖整个请求体');
    assert.deepEqual(list.map(item => item.sourceId), ['A'.repeat(31) + '1', 'A'.repeat(31) + '2']);
    assert.equal(list[0].platform, 'kugou');
    assert.equal(list[0].cover, 'https://imge.kugou.com/stdmusic/0/20250101/x.jpg');
    assert.equal(list[0].extra.mixSongId, 4001);
    assert.equal(list[0].originalUrl + list[0].fallbackUrl, '');
    assert.equal(providers['kugou-fm'].ready(kugouCookie(true)), true);
    assert.equal(providers['kugou-fm'].ready(kugouCookie(false)), false, '网页登录票据不能读私人 FM');
    const flow = new api.RecommendationFlow(dir('kugou'), cookieStub({ kugou: kugouCookie(false) }), providers);
    assert.deepEqual(await flow.open('kugou-fm'), { status: 'notLoggedIn' });
    assert.equal(requests.length, 1, '网页票据不发请求');
    const refused = api.createFlowProviders({ requestJson: async () => ({ status: 0, error_code: 20017 }) }, {});
    await assert.rejects(refused['kugou-fm'].pull(kugouCookie()), /暂不可用/);
  });

  await test('单曲电台引擎：随机种子、不交种子本身、一首只交一次、电台用完换种子、种子用完重读喜欢的歌', async () => {
    let likedRead = 0;
    let liked = [track('spotify', 'a'), track('spotify', 'b')];
    const radioReads = [];
    const radios = { a: ['a', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6'], b: ['b', 'x3', 'y1', 'y2', 'y3', 'y4'], c: ['c', 'z1', 'z2'] };
    const engine = api.createSeedRadio({
      seeds: async () => { likedRead++; return liked; },
      radio: async seed => { radioReads.push(seed.sourceId); return (radios[seed.sourceId] ?? []).map(id => track('spotify', id)); },
    }, { random: () => 0 });
    const first = await engine.pull();
    assert.equal(likedRead, 1);
    assert.deepEqual(first.map(item => item.sourceId), ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'y1', 'y2'], '种子 a 的电台读完、再读 b 的电台补满一批，种子 a / b 自己不交，x3 只交一次');
    assert.deepEqual(radioReads, ['a', 'b']);
    const second = await engine.pull();
    assert.deepEqual(second.map(item => item.sourceId), ['y3', 'y4']);
    assert.equal(likedRead, 1, '还有电台没交完时不重读');
    assert.deepEqual(await engine.pull(), [], '没有新种子就交空表，不编造');
    assert.equal(likedRead, 2, '种子和电台都用完时重读一次喜欢的歌');
    liked = [...liked, track('spotify', 'c')];
    assert.deepEqual((await engine.pull()).map(item => item.sourceId), ['z1', 'z2'], '期间新点赞的歌成为新种子');
    engine.reset();
    radioReads.length = 0;
    assert.equal((await engine.pull()).length, 8, '新会话重新开始');
    assert.equal(radioReads[0], 'a');
  });

  await test('单曲电台引擎：读失败的处理、迟到的旧读取不写回新会话', async () => {
    const failing = api.createSeedRadio({ seeds: async () => { throw new Error('offline'); }, radio: async () => [] });
    await assert.rejects(failing.pull(), /offline/);
    let attempts = 0;
    const flaky = api.createSeedRadio({ seeds: async () => [track('ytmusic', 's1')],
      radio: async () => { if (++attempts <= 2) throw new Error('offline'); return [track('ytmusic', 's1'), track('ytmusic', 'r1')]; } }, { random: () => 0 });
    await assert.rejects(flaky.pull(), /offline/);
    assert.deepEqual((await flaky.pull()).map(item => item.sourceId), ['r1'], '失败的种子留着，下次再试');
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let phase = 0;
    const slow = api.createSeedRadio({ seeds: async () => { if (phase++ === 0) await gate; return [track('spotify', 'old')]; }, radio: async seed => [track('spotify', `${seed.sourceId}-r`)] });
    const stale = slow.pull();
    await wait();
    slow.reset();
    release();
    assert.deepEqual(await stale, [], '重置前发出的读取返回空');
    assert.deepEqual((await slow.pull()).map(item => item.sourceId), ['old-r']);
    const buffered = api.createBufferedFeed(async () => Array.from({ length: 20 }, (_, index) => track('qishui', index + 1)));
    assert.equal((await buffered.pull()).length, 8);
    assert.equal((await buffered.pull()).length, 8);
    assert.equal((await buffered.pull()).length, 4);
  });

  await test('Spotify 适配器：喜欢的歌走 fetchLibraryTracks，电台走 spclient 再按歌单读曲目；404 / 没有歌单当空；令牌轮换不影响账号', async () => {
    const store = new api.CookieStore(dir('spotify.json'));
    store.set('spotify', 'access-token-1', 'refresh-token-1', 'Spotify');
    const calls = [];
    const trackData = (id, name) => ({ uri: `spotify:track:${sid(id)}`, name, artists: { items: [{ profile: { name: '歌手' } }] },
      albumOfTrack: { name: '专辑', coverArt: { sources: [{ url: 'https://i.scdn.co/a', width: 300, height: 300 }] } } });
    let radioAnswer = { mediaItems: [{ uri: `spotify:playlist:${sid(900)}` }] };
    const http = { requestJson: async (url, opts) => {
      calls.push({ url, opts });
      if (url.includes('pathfinder')) {
        if (opts.body.operationName === 'fetchLibraryTracks') {
          return { data: { me: { library: { tracks: { totalCount: 2, items: [
            { track: { _uri: `spotify:track:${sid(1)}`, data: { ...trackData(1, '点赞一'), duration: { totalMilliseconds: 180000 } } } },
            { track: { _uri: `spotify:track:${sid(2)}`, data: { ...trackData(2, '点赞二'), duration: { totalMilliseconds: 181000 } } } },
          ] } } } } };
        }
        return { data: { playlistV2: { content: { items: [1, 2, 3].map(n => ({ itemV2: { data: { ...trackData(10 + n, `电台歌${n}`), trackDuration: { totalMilliseconds: 200000 } } } })) } } } };
      }
      if (url.includes('seed_to_playlist')) { if (radioAnswer === 404) throw new Error('HTTP 404 Not Found'); return radioAnswer; }
      throw new Error('unexpected ' + url);
    } };
    const adapter = new api.SpotifyAdapter(http, store);
    const seeds = await adapter.fetchLikedSeeds(50);
    assert.deepEqual(seeds.map(item => item.sourceId), [sid(1), sid(2)]);
    assert.equal(seeds[0].id, `spotify:${sid(1)}`);
    assert.deepEqual(calls[0].opts.body.variables, { offset: 0, limit: 50 });
    const radio = await adapter.fetchRadioTracks(sid(1));
    assert.deepEqual(radio.map(item => item.title), ['电台歌1', '电台歌2', '电台歌3']);
    const spclient = calls.find(call => call.url.includes('seed_to_playlist'));
    assert.equal(spclient.url, `https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/spotify:track:${sid(1)}?response-format=json`);
    assert.equal(spclient.opts.method, undefined, 'spclient 只发 GET');
    const playlistCall = calls.at(-1);
    assert.equal(playlistCall.opts.body.operationName, 'fetchPlaylist');
    assert.equal(playlistCall.opts.body.variables.uri, `spotify:playlist:${sid(900)}`);
    radioAnswer = 404;
    assert.deepEqual(await adapter.fetchRadioTracks(sid(1)), []);
    radioAnswer = { mediaItems: [{ uri: 'spotify:show:abc' }] };
    assert.deepEqual(await adapter.fetchRadioTracks(sid(1)), []);
    assert.deepEqual(await adapter.fetchRadioTracks('not-an-id'), []);
    assert.ok(!calls.some(call => /like|dislike|skip|feedback/i.test(call.url + JSON.stringify(call.opts?.body ?? ''))), '没有任何反馈 / 写入请求');

    // 接进星流：令牌轮换不关会话，登出才关
    const cookies = cookieStub({ spotify: 'access-token-1' });
    radioAnswer = { mediaItems: [{ uri: `spotify:playlist:${sid(900)}` }] };
    const flow = new api.RecommendationFlow(dir('spotify-flow'), cookies, api.createFlowProviders({}, { spotify: adapter }));
    const opened = await flow.open('spotify-radio');
    assert.equal(opened.status, 'open');
    assert.equal(opened.state.queue.length, 3, '电台歌（种子本身不交）');
    const played = await flow.take(opened.state.id);
    flow.played(opened.state.id, played.track.id);
    cookies.change('spotify', 'access-token-2');
    assert.ok(flow.peek(opened.state.id), '令牌轮换不关会话');
    assert.equal(flow.recent().length, 1, '轮换不清历史');
    assert.equal((await flow.open('spotify-radio')).state.id, opened.state.id);
    cookies.change('spotify', undefined);
    assert.equal(flow.peek(opened.state.id), null, '登出关会话');
    assert.equal(flow.recent().length, 0);
    assert.deepEqual(await flow.open('spotify-radio'), { status: 'notLoggedIn' });
  });

  await test('YouTube Music 电台映射：歌手 / 专辑取署名行页面类型，播客和长视频丢掉，同一视频只留一首，wrapper 包装也认', () => {
    const answer = nextAnswer([vid(1), vid(2), vid(1)]);
    const parsed = api.parseYtmusicRadio(answer);
    assert.deepEqual(parsed.map(item => item.sourceId), [vid(1), vid(2)]);
    assert.equal(parsed[0].id, `ytmusic:${vid(1)}`);
    assert.equal(parsed[0].platform, 'ytmusic');
    assert.deepEqual(parsed[0].artists, ['样本歌手']);
    assert.equal(parsed[0].album, '样本专辑');
    assert.equal(parsed[0].duration, 210);
    assert.equal(parsed[0].cover, 'https://lh3.googleusercontent.com/big');
    assert.equal(api.parseYtmusicRadio(nextAnswer([vid(3)], true))[0].sourceId, vid(3));
    const direct = (over, id = vid(4)) => api.mapYtmusicRadioTrack(panelVideo(id, over).playlistPanelVideoRenderer);
    assert.equal(direct({ type: 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE' }), null);
    assert.equal(direct({ length: '1:02:03' }), null);
    assert.equal(direct({ title: '' }), null);
    assert.equal(direct({}, 'short'), null);
    assert.equal(direct({ type: 'MUSIC_VIDEO_TYPE_OMV' }).sourceId, vid(4));
    assert.deepEqual(api.parseYtmusicRadio({}), []);
    const plain = api.mapYtmusicRadioTrack({ videoId: vid(5), title: { runs: [{ text: '歌' }] }, longBylineText: { runs: [{ text: '甲, 乙' }, { text: ' • ' }, { text: '专辑' }] }, lengthText: { runs: [{ text: '2:00' }] } });
    assert.deepEqual(plain.artists, ['甲', '乙'], '没有页面类型时退回第一段');
  });

  await test('YouTube Music 适配器：种子读「赞过的视频」第一页（用登录令牌），电台走网页端访客 next（不带令牌）', async () => {
    const store = new api.CookieStore(dir('ytm.json'));
    store.set('ytmusic', 'tv-access-token', 'tv-refresh-token', 'YouTube Music');
    const sent = [];
    const adapter = new api.YtmusicAdapter({}, store, async request => {
      sent.push(request);
      if (request.url.includes('/browse')) {
        const tiles = [videoTile(vid(1)), videoTile(vid(2), '2:10:00'), videoTile(vid(3), '4:01'), videoTile(vid(1))];
        return { status: 200, text: JSON.stringify({ contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { twoColumnRenderer: {
          rightColumn: { playlistVideoListRenderer: { contents: tiles } } } } } } } } }) };
      }
      return { status: 200, text: JSON.stringify(nextAnswer([vid(7), vid(8)])) };
    });
    const seeds = await adapter.fetchLikedSeeds();
    assert.deepEqual(seeds.map(item => item.sourceId), [vid(1), vid(3)], '超过 15 分钟的丢掉，重复的只留一首');
    const browse = sent[0];
    assert.equal(JSON.parse(browse.body).browseId, 'VLLL');
    assert.equal(browse.headers.Authorization, 'Bearer tv-access-token');
    assert.equal(sent.length, 1, '只一次请求，不翻页');
    const radio = await adapter.fetchRadioTracks(vid(1));
    assert.deepEqual(radio.map(item => item.sourceId), [vid(7), vid(8)]);
    const next = sent[1];
    assert.equal(next.url, 'https://music.youtube.com/youtubei/v1/next?prettyPrint=false');
    assert.ok(!('Authorization' in next.headers) && !('Cookie' in next.headers), '电台读取是访客身份');
    const body = JSON.parse(next.body);
    assert.equal(body.playlistId, `RDAMVM${vid(1)}`);
    assert.equal(body.videoId, vid(1));
    assert.equal(body.context.client.clientName, 'WEB_REMIX');
    assert.deepEqual(await adapter.fetchRadioTracks('bad'), []);
    assert.equal(sent.length, 2);
    const loggedOut = new api.YtmusicAdapter({}, new api.CookieStore(dir('ytm-none.json')), async () => assert.fail('未登录不请求'));
    await assert.rejects(loggedOut.fetchLikedSeeds(), error => error instanceof api.YtmusicAuthExpired);
    const failing = new api.YtmusicAdapter({}, store, async () => ({ status: 400, text: '' }));
    await assert.rejects(failing.fetchRadioTracks(vid(1)), /HTTP 400/);

    // 接进星流：每个会话先读种子再读电台；令牌续期不换账号
    const cookies = cookieStub({ ytmusic: 'tv-access-token' });
    const flow = new api.RecommendationFlow(dir('ytm-flow'), cookies, api.createFlowProviders({}, { ytmusic: adapter }));
    const opened = await flow.open('ytmusic-radio');
    assert.equal(opened.status, 'open');
    assert.deepEqual(opened.state.queue.map(item => item.sourceId), [vid(7), vid(8)]);
    cookies.change('ytmusic', 'tv-access-token-renewed');
    assert.equal((await flow.open('ytmusic-radio')).state.id, opened.state.id);
    cookies.change('ytmusic', undefined);
    assert.equal(flow.peek(opened.state.id), null);
  });

  await test('缺适配器 / 上游失败：当「暂不可用」走冷却，不抛到会话外；平台不符的曲目丢弃', async () => {
    let now = 1_000_000;
    const cookies = cookieStub({ spotify: 'token', 'qishui-car': JSON.stringify({ v: 1, userId: 'u' }) });
    const flow = new api.RecommendationFlow(dir('missing'), cookies, api.createFlowProviders({}, {}), () => now);
    const spotify = await flow.open('spotify-radio');
    assert.equal(spotify.state.status, 'waiting', '失败后进入冷却');
    assert.ok(spotify.state.retryAt > now);
    flow.close(spotify.state.id);
    const mismatch = new api.RecommendationFlow(dir('mismatch'), cookies, { 'spotify-radio': { pull: async () => [track('netease', 1), track('spotify', 2)] } }, () => now);
    const opened = await mismatch.open('spotify-radio');
    assert.deepEqual(opened.state.queue.map(item => item.id), ['spotify:2']);
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log(`星流平台来源扩展回归通过（${passed} 项）`);
