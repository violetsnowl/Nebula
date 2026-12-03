import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// 系统推荐歌单的扩展来源（对照 Folia 补齐）：QQ 歌单广场 / 听歌排行 / 为你打造、网易云首页货架 / 听歌排行、
// 酷狗推荐卡 / 听歌排行、波点个性化与精选、Spotify「为你制作」。假数据，不联网；依赖 pnpm build:main 产物。
const require = createRequire(import.meta.url);
const api = require('../dist-main/index.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-recommendation-sources-'));
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('通过 ' + name); }
const cookieStub = (values = {}) => {
  const map = new Map(Object.entries(values));
  const listeners = [];
  return { getHeader: platform => map.get(platform), onChange: listener => listeners.push(listener),
    change(platform, value) { value === undefined ? map.delete(platform) : map.set(platform, value); listeners.forEach(listener => listener(platform)); } };
};

try {
  await test('来源表：新来源都属于有推荐的平台，快照不存空内容', async () => {
    const platforms = new Set(Object.values(api.constellationSources));
    assert.deepEqual([...platforms].sort(), ['applemusic', 'bodian', 'kugou', 'netease', 'qq', 'spotify']);
    for (const source of ['netease-home', 'netease-rank', 'netease-style', 'qq-foryou', 'qq-rank', 'qq-playlists', 'kugou-cards', 'kugou-rank', 'bodian-discover', 'bodian-featured', 'spotify-made']) {
      assert.ok(source in api.constellationSources, source);
    }
    assert.equal(api.constellationSize({ kind: 'trackLists', lists: [{ id: 'a', name: 'a', cover: '', tracks: [] }] }), 0);
    assert.equal(api.constellationSize({ kind: 'trackLists', lists: [{ id: 'a', name: 'a', cover: '', tracks: [{}, {}] }, { id: 'b', name: 'b', cover: '', tracks: [{}] }] }), 3);
  });

  await test('网易云风格日推（#383）：dailySongs 映射成一张内联列表，名字带账号选的风格；没歌就不出列表', () => {
    const song = (id, name) => ({ id, name, ar: [{ id: 1, name: '余佳运' }], al: { id: 2, name: '专辑', picUrl: 'http://p1.music.126.net/a.jpg' }, dt: 257272 });
    const lists = api.mapNeteaseStyleDaily({ dailySongs: [song(11, '九月底'), song(12, '另一首')], tags: { tagVOList: [{ tagName: '民谣' }, { tagName: 'R&B' }] } });
    assert.equal(lists.length, 1);
    assert.equal(lists[0].name, '风格日推 · 民谣 / R&B');
    assert.equal(lists[0].tracks.length, 2);
    assert.equal(lists[0].tracks[0].title, '九月底');
    assert.equal(api.mapNeteaseStyleDaily({ dailySongs: [song(13, 'x')] })[0].name, '风格日推');
    assert.deepEqual(api.mapNeteaseStyleDaily({ dailySongs: [] }), []);
    assert.deepEqual(api.mapNeteaseStyleDaily(undefined), []);
  });

  await test('QQ 歌单广场：只收有 tid 与标题的条目，封面取第一张可用的，重复 tid 只留一次', () => {
    const entry = (tid, title, extra = {}) => ({ Playlist: { basic: { tid, title, song_cnt: 12, cover: { default_url: '', big_url: 'http://y.gtimg.cn/a.jpg' }, ...extra } } });
    const list = api.mapQqSquarePlaylists([entry(701, '欧美 | 致幻女嗓'), entry(701, '重复'), entry(0, '无效 tid'), entry('x', '字符串 tid'), entry(702, ''), entry(703, '没有数量', { song_cnt: undefined }), {}, null]);
    assert.deepEqual(list.map(item => item.id), ['701', '703']);
    assert.equal(list[0].cover, 'https://y.gtimg.cn/a.jpg');
    assert.equal(list[0].trackCount, 12);
    assert.equal(list[1].trackCount, 0);
  });

  await test('网易云首页货架：只收歌单卡，跳过榜单和最近收听块，同一歌单只留一次', () => {
    const card = (id, title, type = 'list') => ({ resourceType: type, resourceId: String(id), uiElement: { mainTitle: { title }, image: { imageUrl: 'http://p1.music.126.net/a.jpg' } } });
    const block = (blockCode, ...resources) => ({ blockCode, creatives: [{ resources }] });
    const list = api.mapNeteaseHomePlaylists([
      block('HOMEPAGE_BLOCK_PLAYLIST_RCMD', card(11, '推荐一'), card(12, '推荐二'), card(13, '一首歌', 'song'), card(14, '')),
      block('HOMEPAGE_BLOCK_TOPLIST', card(21, '飙升榜')),
      block('HOMEPAGE_RECENT_PLAY', card(22, '最近播放')),
      block('HOMEPAGE_BLOCK_MGC_PLAYLIST', card(11, '推荐一（重复）'), card(31, '私人雷达')),
      block('HOMEPAGE_BLOCK_OFFICIAL_PLAYLIST', { resourceType: 'list', resourceId: 'abc', uiElement: { mainTitle: { title: '坏 id' } } }, card(41, '场景')),
    ]);
    assert.deepEqual(list.map(item => item.id), ['11', '12', '31', '41']);
    assert.equal(list[0].cover, 'https://p1.music.126.net/a.jpg');
    assert.deepEqual(api.mapNeteaseHomePlaylists(null), []);
  });

  await test('酷狗推荐卡歌曲：歌曲本体取 audio_info，歌手取 authors，专辑与封面取 album_info', () => {
    const card = { hash: 'f'.repeat(32), ori_audio_name: '样本歌曲', suffix_audio_name: '(Live)', author_name: '甲、乙',
      authors: [{ author_name: '歌手甲' }, { author_name: '歌手乙' }], mixsongid: 469639223, album_audio_id: '469639223',
      audio_info: { hash: 'd2aeeaf618b2674dad802d977611efe5', hash_320: 'abd57a12', hash_flac: '4f7ded16', privilege: '8', timelength_128: '299702' },
      album_info: { album_name: '样本专辑', album_id: '1646142', sizable_cover: 'http://imge.kugou.com/stdmusic/{size}/a.jpg' } };
    const track = api.mapKugouCardRecommendation(card);
    assert.equal(track.id, 'kugou:D2AEEAF618B2674DAD802D977611EFE5');
    assert.equal(track.title, '样本歌曲 (Live)');
    assert.deepEqual(track.artists, ['歌手甲', '歌手乙']);
    assert.equal(track.album, '样本专辑');
    assert.equal(track.duration, 300);
    assert.equal(track.cover, 'https://imge.kugou.com/stdmusic/400/a.jpg');
    assert.equal(track.extra.albumAudioId, '469639223');
    assert.equal(track.extra.hqHash, 'abd57a12');
    assert.equal(track.originalUrl + track.fallbackUrl, '');
    // 排行行（未见过真数据，按同模块别的客户端读到的样子）：「歌手 - 歌名」、毫秒时长
    const row = api.mapKugouCardRecommendation({ hash: 'a'.repeat(32), name: '歌手 - 排行歌', singername: '歌手', album_name: '专辑', duration: 285309,
      image: 'http://imge.kugou.com/stdmusic/{size}/b.jpg', listen_count: 9 });
    assert.equal(row.title, '排行歌');
    assert.equal(row.artist, '歌手');
    assert.equal(row.duration, 285);
    assert.equal(row.cover, 'https://imge.kugou.com/stdmusic/400/b.jpg');
    assert.equal(api.mapKugouCardRecommendation({ audio_info: {}, ori_audio_name: '没有 hash' }), null);
    assert.equal(api.mapKugouCardRecommendation(null), null);
  });

  await test('酷狗排行签名：定长大写十六进制，同输入同输出，随 token 变化，内容过长报错', () => {
    const sign = token => api.kugouRankSignature({ clienttime: 1700000000, token });
    const first = sign('token-a');
    assert.match(first, /^[0-9A-F]{256}$/);
    assert.equal(first, sign('token-a'));
    assert.notEqual(first, sign('token-b'));
    assert.throws(() => api.kugouRankSignature({ clienttime: 1, token: 'x'.repeat(200) }), /过长/);
  });

  // 假请求层：QQ 的 musicu 与酷狗网关
  const QQ_COOKIE = 'uin=o123456; qm_keyst=fixturekey';
  const KG_COOKIE = 'KugooID=424242; t=fixturetoken; kg_client=mobile; kg_mid=fixturemid; kg_dfid=fixturedfid';
  const qqTrack = (mid, title) => ({ mid, id: 1, name: title, singer: [{ name: '歌手' }], interval: 200, album: { mid: 'albummid', name: '专辑' }, file: { media_mid: mid } });
  const fakeHttp = routes => {
    const calls = [];
    return { calls, requestJson: async (url, options) => {
      const call = { url, method: options?.body?.req_0?.method, module: options?.body?.req_0?.module, param: options?.body?.req_0?.param, body: options?.body };
      calls.push(call);
      const handler = routes(call);
      if (handler instanceof Error) throw handler;
      return handler;
    } };
  };
  const qqOk = data => ({ code: 0, req_0: { code: 0, data } });

  await test('QQ 来源：歌单广场、听歌排行（周 + 年）、为你打造；传输失败整体失败，空榜跳过', async () => {
    const http = fakeHttp(call => {
      if (call.method === 'GetRecommendFeed') return qqOk({ List: [{ Playlist: { basic: { tid: 801, title: '广场歌单', song_cnt: 40, cover: { default_url: 'https://y.gtimg.cn/c.jpg' } } } }] });
      if (call.method === 'GetRank') return call.param.type === 2
        ? qqOk({ rank: [{ track: qqTrack('m1', '周榜一'), listenCnt: 9 }, { track: qqTrack('m2', '周榜二'), listenCnt: 3 }, { track: null }] })
        : qqOk({ rank: null });
      if (call.method === 'get_recommend_feed') return qqOk({ v_shelf: [{ id: 201, v_niche: [{ v_card: [
        { id: '5152467816', type: 500, jumptype: 10014, subtype: 510 }, { id: '5943783050', type: 500, jumptype: 10014, subtype: 511 }] }] }] });
      if (call.method === 'CgiGetDiss') return qqOk({ code: 0, dirinfo: { title: '的新发风向', picurl: 'http://y.gtimg.cn/d.jpg', songnum: 30 } });
      return new Error('unexpected ' + call.method);
    });
    const read = api.createConstellationReader(http);
    const square = await read('qq-playlists', QQ_COOKIE, '2026-12-02', '2026-12-02');
    assert.equal(square.kind, 'playlists');
    assert.deepEqual(square.playlists.map(item => item.id), ['801']);
    const squareCall = http.calls.find(call => call.method === 'GetRecommendFeed');
    assert.deepEqual(squareCall.param, { From: 0, Size: 60 });
    const rank = await read('qq-rank', QQ_COOKIE, '2026-12-02', '2026-12-02');
    assert.equal(rank.kind, 'trackLists');
    assert.deepEqual(rank.lists.map(list => [list.id, list.name, list.tracks.length]), [['week', '听歌排行 · 本周', 2]], '年榜为空就跳过');
    assert.deepEqual(http.calls.filter(call => call.method === 'GetRank').map(call => call.param.type), [2, 4]);
    assert.equal(rank.lists[0].tracks[0].id, 'qq:m1');
    const foryou = await read('qq-foryou', QQ_COOKIE, '2026-12-02', '2026-12-02');
    assert.deepEqual(foryou.playlists, [{ id: '5943783050', name: '新发风向', cover: 'https://y.gtimg.cn/d.jpg', trackCount: 30 }]);
    assert.equal(http.calls.find(call => call.method === 'CgiGetDiss').param.disstid, 5943783050);
    // 没有 511 卡：空，不报错；两张同 subtype 的卡分不清哪张：也当空
    const none = api.createConstellationReader(fakeHttp(call => call.method === 'get_recommend_feed'
      ? qqOk({ v_shelf: [{ v_niche: [{ v_card: [{ id: '1', type: 500, subtype: 510 }] }] }] }) : new Error('unexpected')));
    assert.deepEqual((await none('qq-foryou', QQ_COOKIE, 'd', 'd')).playlists, []);
    const failing = api.createConstellationReader(fakeHttp(call => call.param.type === 4 ? { code: 500, req_0: { code: 0 } } : qqOk({ rank: [{ track: qqTrack('m1', '周榜一') }] })));
    await assert.rejects(failing('qq-rank', QQ_COOKIE, 'd', 'd'), /QQ 推荐暂不可用/, '任何一榜失败整体失败，不缓存残缺的一份');
  });

  await test('酷狗来源：6 张推荐卡（空卡跳过）与两张排行；未手机登录报错；业务码非 0 整体失败', async () => {
    const cardIds = [];
    const song = n => ({ hash: n.toString(16).padStart(32, 'a'), ori_audio_name: `歌${n}`, authors: [{ author_name: '歌手' }],
      audio_info: { hash: n.toString(16).padStart(32, 'b'), timelength_128: '200000' }, album_info: { album_name: '专辑', sizable_cover: 'https://imge.kugou.com/{size}/c.jpg' } });
    const make = failure => ({ calls: [], requestJson: async function (url, options) {
      this.calls.push({ url, options });
      if (failure) return { status: 0, error_code: 20010 };
      if (url.includes('single_card_recommend')) {
        const id = Number(new URL(url).searchParams.get('card_id'));
        cardIds.push(id);
        return { status: 1, error_code: 0, data: { card_info: { card_title: id === 3014 ? '' : `卡 ${id}`, card_id: id }, song_list: id === 3101 ? [] : [song(id), song(id), song(id + 1)] } };
      }
      assert.match(url, /^https:\/\/listenservice\.kugou\.com\/v2\/get_list\?/);
      const type = options.body.list_type;
      assert.match(options.body.p, /^[0-9A-F]{256}$/);
      assert.equal(options.body.userid, '424242');
      return { status: 1, error_code: 0, data: { lists: type === 0 ? [{ hash: 'c'.repeat(32), name: '歌手 - 本周歌', singername: '歌手', duration: 200000, listen_count: 5 }] : [] } };
    } });
    const http = make(false);
    const read = api.createConstellationReader(http);
    const cards = await read('kugou-cards', KG_COOKIE, 'd', 'd');
    assert.equal(cards.kind, 'trackLists');
    assert.deepEqual(cardIds, [3006, 3001, 3004, 3014, 3101, 3005]);
    assert.deepEqual(cards.lists.map(list => list.name), ['卡 3006', '卡 3001', '卡 3004', '喜欢这首歌的 TA 也喜欢', '卡 3005'], '空卡跳过，没有标题用兜底名');
    assert.equal(cards.lists[0].tracks.length, 2, '卡内重复的歌只留一首');
    const first = new URL(http.calls[0].url);
    assert.equal(first.pathname, '/youth/v1/song/single_card_recommend');
    assert.equal(first.searchParams.get('pagesize'), '30');
    assert.equal(first.searchParams.get('clientver'), '12500');
    assert.ok(first.searchParams.get('signature'));
    assert.deepEqual(http.calls[0].options.body, { tagid: '', u_info: '', source_mixsong: '' });
    const ranks = await read('kugou-rank', KG_COOKIE, 'd', 'd');
    assert.deepEqual(ranks.lists.map(list => [list.id, list.tracks.length]), [['week', 1]], '没有记录的累计榜跳过');
    await assert.rejects(read('kugou-cards', 'KugooID=1; t=x', 'd', 'd'), /手机扫码/);
    await assert.rejects(api.createConstellationReader(make(true))('kugou-rank', KG_COOKIE, 'd', 'd'), /暂不可用/);
  });

  await test('波点 / Spotify 来源经适配器读取，缺适配器时报错', async () => {
    const seen = [];
    const adapters = {
      bodian: { fetchDiscoverSummaries: async cookie => { seen.push(['discover', cookie]); return [{ id: 'discover-0', name: '潮趣日推', cover: '', trackCount: 0 }]; },
        fetchFeaturedSummaries: async cookie => { seen.push(['featured', cookie]); return [{ id: '9:4', name: '最热', cover: '', trackCount: 5 }]; } },
      spotify: { fetchMadeForYou: async () => Array.from({ length: 80 }, (_, index) => ({ id: String(index).padStart(22, 'x'), name: `Mix ${index}`, cover: '', trackCount: 50 })) },
    };
    const read = api.createConstellationReader({}, undefined, adapters);
    assert.deepEqual((await read('bodian-discover', 'uid=1', 'd', 'd')).playlists.map(item => item.id), ['discover-0']);
    assert.deepEqual((await read('bodian-featured', 'uid=1', 'd', 'd')).playlists.map(item => item.id), ['9:4']);
    assert.deepEqual(seen, [['discover', 'uid=1'], ['featured', 'uid=1']]);
    const made = await read('spotify-made', 'token', 'd', 'd');
    assert.equal(made.playlists.length, 30, 'Spotify 为你制作只取前 30 张');
    assert.equal(made.playlists[0].name, 'Mix 0');
    await assert.rejects(api.createConstellationReader({})('bodian-discover', 'uid=1', 'd', 'd'), /波点适配器未连接/);
    await assert.rejects(api.createConstellationReader({})('spotify-made', 'token', 'd', 'd'), /Spotify 适配器未连接/);
  });

  await test('Spotify「为你制作」页：只收歌单卡，按页面顺序去重，数量缺失记 0', () => {
    const id = n => String(n).padStart(22, 'a');
    const card = (n, name, extra = {}) => ({ content: { data: { __typename: 'Playlist', uri: `spotify:playlist:${id(n)}`, name, images: { items: [{ sources: [{ url: 'https://i.scdn.co/a.jpg', width: 300, height: 300 }] }] }, content: { totalCount: 50 }, ...extra } } });
    const response = { data: { browse: { sections: { items: [
      { sectionItems: { items: [card(1, 'Daily Mix 1'), card(2, 'Discover Weekly'), card(1, '重复'), { content: { data: { __typename: 'Album', uri: `spotify:album:${id(9)}`, name: '专辑' } } }] } },
      { sectionItems: { items: [card(3, 'Mix 无数量', { content: {} }), card(4, ''), { content: { data: { __typename: 'Playlist', uri: 'spotify:playlist:short', name: '坏 uri' } } }] } },
    ] } } } };
    const list = api.mapSpotifyMadeForYou(response);
    assert.deepEqual(list.map(item => item.name), ['Daily Mix 1', 'Discover Weekly', 'Mix 无数量']);
    assert.equal(list[0].id, id(1));
    assert.equal(list[0].cover, 'https://i.scdn.co/a.jpg');
    assert.equal(list[2].trackCount, 0);
    assert.deepEqual(api.mapSpotifyMadeForYou(null), []);
  });

  await test('波点适配器：个性化摘要来自 home/module，点开 discover-N 才读 aiPlaylistDetail；精选只取最热一组', async () => {
    const calls = [];
    const transport = async request => {
      const url = new URL(request.url);
      calls.push({ path: url.pathname, query: url.searchParams });
      const ok = data => ({ status: 200, text: JSON.stringify({ code: 200, msg: 'success', data }) });
      const song = n => ({ id: 900000 + n, name: `歌${n}`, albumId: 7, album: '专辑', albumPic: `https://img4.kuwo.cn/star/albumcover/800/${n}.jpg`, artist: '歌手', artistId: 5, duration: 200 });
      if (url.pathname === '/api/service/home/module') return ok({ moduleName: '个性化歌单', songList: [
        { id: 0, title: '潮趣日推', songs: [song(1)] }, { id: 1, title: '新歌大赏', songs: [] }, { id: 'x', title: '坏 id', songs: [] }, { id: 2, title: '', songs: [] }] });
      if (url.pathname === '/api/service/home/aiPlaylistDetail') return ok({ title: '潮趣日推', subTitle: '「为你量身打造的专属歌单」', musicList: [song(1), song(2)] });
      if (url.pathname === '/api/service/finds/playlist') return ok({ lists: [
        { title: '流行歌单', cateId: '88', playLists: [{ id: 5, name: '不收', sourceType: 4 }] },
        { title: '最热歌单', cateId: 'hot', playLists: [{ id: 3678442295, name: '热歌一', pic: 'http://img1.kuwo.cn/a.jpg', musicCount: 235, sourceType: 4 }, { id: 3678442295, name: '重复', sourceType: 4 }, { id: 'x', name: '坏' }] }] });
      throw new Error('未预期的请求 ' + url.pathname);
    };
    const cookies = new api.CookieStore(path.join(root, 'bodian-cookies.json'));
    cookies.set('bodian', 'uid=424242; token=0123456789abcdef0123456789abcdef; devid=' + 'a'.repeat(32));
    const adapter = new api.BodianAdapter({}, cookies, transport);
    const cookie = cookies.getHeader('bodian');
    const discover = await adapter.fetchDiscoverSummaries(cookie);
    assert.deepEqual(discover, [{ id: 'discover-0', name: '潮趣日推', trackCount: 0, cover: 'https://img4.kuwo.cn/star/albumcover/800/1.jpg' }, { id: 'discover-1', name: '新歌大赏', trackCount: 0, cover: '' }]);
    assert.equal(calls.filter(call => call.path === '/api/service/home/aiPlaylistDetail').length, 0, '摘要阶段不预拉曲目');
    assert.equal(calls[0].query.get('moduleId'), '1');
    const opened = await adapter.fetchPlaylist('discover-0');
    assert.equal(opened.name, '潮趣日推');
    assert.equal(opened.id, 'discover-0');
    assert.equal(opened.tracks.length, 2);
    assert.equal(opened.description, '「为你量身打造的专属歌单」');
    assert.equal(calls.at(-1).query.get('index'), '0');
    const featured = await adapter.fetchFeaturedSummaries(cookie);
    assert.deepEqual(featured, [{ id: '3678442295:4', name: '热歌一', cover: 'http://img1.kuwo.cn/a.jpg', trackCount: 235 }]);
    await assert.rejects(adapter.fetchDiscoverSummaries('uid=0'), /需要桌面登录/);
  });

  await test('快照：trackLists 内联曲目与来源分开存；空内容按 empty；Spotify 令牌轮换不清快照，登出才清', async () => {
    const list = id => ({ id, name: `榜 ${id}`, cover: '', tracks: [api.mapQqRecommendation({ mid: id, name: id, singer: [{ name: '歌手' }], interval: 100, album: { mid: 'a', name: '专辑' } })] });
    const accounts = cookieStub({ qq: 'fixture-qq', spotify: 'access-1', bodian: 'uid=1; token=t' });
    let reads = 0;
    const now = Date.parse('2026-12-02T03:00:00Z');
    const read = async source => {
      reads++;
      if (source === 'qq-rank') return { kind: 'trackLists', lists: [list('week'), list('year')] };
      if (source === 'qq-foryou') return { kind: 'trackLists', lists: [{ id: 'empty', name: '空', cover: '', tracks: [] }] };
      return { kind: 'playlists', playlists: [{ id: 'p'.repeat(22), name: 'Mix', cover: '', trackCount: 3 }] };
    };
    const snapshots = new api.RecommendationSnapshots(path.join(root, 'snapshots'), accounts, read, () => now);
    const ranks = await snapshots.get('qq-rank');
    assert.equal(ranks.status, 'ready');
    assert.deepEqual(ranks.snapshot.lists.map(item => item.id), ['week', 'year']);
    assert.equal(ranks.snapshot.platform, 'qq');
    assert.deepEqual(await snapshots.get('qq-rank'), ranks);
    assert.equal(reads, 1, '同一刷新周期内复用');
    assert.equal((await snapshots.get('qq-foryou')).status, 'empty', '全部列表为空算 empty');
    const made = await snapshots.get('spotify-made');
    assert.equal(made.status, 'ready');
    assert.equal(made.snapshot.platform, 'spotify');
    const readsBefore = reads;
    accounts.change('spotify', 'access-2');
    assert.deepEqual(await snapshots.get('spotify-made'), made, '令牌每小时轮换不是换账号，快照保留');
    assert.equal(reads, readsBefore);
    const restored = new api.RecommendationSnapshots(path.join(root, 'snapshots'), cookieStub({ qq: 'fixture-qq', spotify: 'access-3' }), async () => assert.fail('同一天应读磁盘'), () => now);
    assert.deepEqual((await restored.get('spotify-made')).snapshot.playlists, made.snapshot.playlists, '重启后换了令牌也能读回');
    assert.equal((await restored.get('qq-rank')).snapshot.lists.length, 2);
    accounts.change('spotify', undefined);
    assert.deepEqual(await snapshots.get('spotify-made'), { status: 'notLoggedIn' });
    accounts.change('spotify', 'access-4');
    await snapshots.get('spotify-made');
    assert.equal(reads, readsBefore + 1, '登出再登录要重新读');
    accounts.change('bodian', 'uid=2; token=t2');
    await snapshots.get('bodian-featured');
    accounts.change('bodian', 'uid=3; token=t3');
    const before = reads;
    await snapshots.get('bodian-featured');
    assert.equal(reads, before + 1, '波点换账号要重新读');
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log(`推荐来源扩展回归通过（${passed} 项）`);
