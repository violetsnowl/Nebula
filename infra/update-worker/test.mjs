import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRootFilename, handleRequest, matchVersionedAsset } from './index.js';

function createFakeCache() {
  const store = new Map();
  return {
    store,
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      const item = store.get(key);
      if (!item) return undefined;
      if (Date.now() > item.expiresAt) {
        store.delete(key);
        return undefined;
      }
      return item.res.clone();
    },
    async put(req, res) {
      const key = typeof req === 'string' ? req : req.url;
      const cc = res.headers.get('Cache-Control') || '';
      const m = cc.match(/max-age=(\d+)/);
      const maxAgeMs = m ? Number(m[1]) * 1000 : 0;
      store.set(key, { res: res.clone(), expiresAt: Date.now() + maxAgeMs });
    },
  };
}

function makeRelease({ tag, draft = false, prerelease = false, assets }) {
  return {
    tag_name: tag,
    draft,
    prerelease,
    assets: (assets || ['latest.yml', 'latest-mac.yml', 'latest-linux.yml', 'latest.json']).map((name) => ({
      name,
      browser_download_url: `https://github.com/violetsnowl/Lyrae/releases/download/${tag}/${name}`,
    })),
  };
}

test('清单路由：跳过 draft、选中最新 prerelease，302 并带 no-cache，且 5 分钟内走缓存', async () => {
  const cache = createFakeCache();
  let apiCalls = 0;
  let seenAuth = '';
  const fetchFn = async (url, opts) => {
    apiCalls++;
    seenAuth = opts?.headers?.Authorization || '';
    return new Response(
      JSON.stringify([
        makeRelease({ tag: 'v0.9.2', draft: true, prerelease: true }),
        makeRelease({ tag: 'v0.9.1', draft: false, prerelease: true }),
        makeRelease({ tag: 'v0.9.0', draft: false, prerelease: false }),
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  for (const path of ['/latest.yml', '/latest-mac.yml', '/latest-linux.yml', '/latest.json']) {
    const res = await handleRequest(
      new Request(`https://update.lyrae.top${path}`),
      { GITHUB_TOKEN: 'tok_test' },
      {},
      { fetchFn, cache },
    );
    assert.equal(res.status, 302);
    assert.equal(
      res.headers.get('Location'),
      `https://github.com/violetsnowl/Lyrae/releases/download/v0.9.1${path}`,
    );
    assert.equal(res.headers.get('Cache-Control'), 'no-cache');
  }
  assert.equal(apiCalls, 1, '第 2–4 个清单请求应命中缓存');
  assert.equal(seenAuth, 'Bearer tok_test');

  // 模拟 5 分钟缓存过期，下一次应重新调 API
  for (const item of cache.store.values()) item.expiresAt = Date.now() - 1000;
  const refreshed = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(refreshed.status, 302);
  assert.equal(apiCalls, 2);
});

test('清单路由：不传 GITHUB_TOKEN 也能工作，HEAD 请求无响应体', async () => {
  const cache = createFakeCache();
  let seenAuth;
  const fetchFn = async (_url, opts) => {
    seenAuth = opts?.headers?.Authorization;
    return new Response(JSON.stringify([makeRelease({ tag: 'v1.0.0', prerelease: false })]), { status: 200 });
  };
  const res = await handleRequest(
    new Request('https://update.lyrae.top/latest.json', { method: 'HEAD' }),
    {},
    {},
    { fetchFn, cache },
  );
  assert.equal(seenAuth, undefined);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://github.com/violetsnowl/Lyrae/releases/download/v1.0.0/latest.json');
  assert.equal(await res.text(), '');
});

test('带版本号文件：解析版本并 302 到对应 tag 下载地址，不调 API 且带长缓存', async () => {
  let apiCalls = 0;
  const fetchFn = async () => {
    apiCalls++;
    return new Response('[]', { status: 200 });
  };

  const cases = [
    ['/Lyrae-Setup-0.9.1.exe', '0.9.1'],
    ['/Lyrae-Setup-0.9.1.exe.blockmap', '0.9.1'],
    ['/Lyrae-0.9.1-mac-arm64.dmg', '0.9.1'],
    ['/Lyrae-0.9.1-mac-x64.dmg.blockmap', '0.9.1'],
    ['/Lyrae-0.9.1-mac-arm64.zip', '0.9.1'],
    ['/Lyrae-0.9.1-linux-x86_64.AppImage', '0.9.1'],
  ];

  for (const [reqPath, ver] of cases) {
    assert.equal(matchVersionedAsset(reqPath.slice(1))?.version, ver);
    const res = await handleRequest(new Request(`https://update.lyrae.top${reqPath}`), {}, {}, { fetchFn, cache: createFakeCache() });
    assert.equal(res.status, 302);
    assert.equal(
      res.headers.get('Location'),
      `https://github.com/violetsnowl/Lyrae/releases/download/v${ver}${reqPath}`,
    );
    assert.match(res.headers.get('Cache-Control') || '', /max-age=\d{6,}/);
  }
  assert.equal(apiCalls, 0);
});

test('非白名单路径 404，非 GET/HEAD 返回 405', async () => {
  const fetchFn = async () => new Response('[]', { status: 200 });
  const badPaths = [
    '/',
    '/index.html',
    '/favicon.ico',
    '/Lyrae-Setup-latest.exe',
    '/Lyrae-Setup-0.9.1.exe/extra',
    '/sub/Lyrae-Setup-0.9.1.exe',
    '//Lyrae-Setup-0.9.1.exe',
    '/..%2fLyrae-Setup-0.9.1.exe',
    '/%2e%2e/latest.json',
    '/Lyrae-0.9.1-win-evil.exe',
    '/latest.yml.bak',
  ];
  assert.equal(extractRootFilename('/../Lyrae-Setup-0.9.1.exe'), null);
  for (const p of badPaths) {
    const res = await handleRequest(new Request(`https://update.lyrae.top${p}`), {}, {}, { fetchFn, cache: createFakeCache() });
    assert.equal(res.status, 404, `预期 ${p} 返回 404，实际 ${res.status}`);
  }
  const postRes = await handleRequest(new Request('https://update.lyrae.top/latest.json', { method: 'POST' }), {}, {}, { fetchFn, cache: createFakeCache() });
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get('Allow'), 'GET, HEAD');
});

test('GitHub API 失败返回 502 且不缓存错误结果，恢复后可立即成功', async () => {
  const cache = createFakeCache();
  let failMode = 'status500';
  const fetchFn = async () => {
    if (failMode === 'status500') return new Response('boom', { status: 500 });
    if (failMode === 'network') throw new Error('ECONNRESET');
    return new Response(JSON.stringify([makeRelease({ tag: 'v0.9.3', prerelease: true })]), { status: 200 });
  };

  const r1 = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(r1.status, 502);
  assert.equal(cache.store.size, 0, 'API 报错不得写缓存');

  failMode = 'network';
  const r2 = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(r2.status, 502);
  assert.equal(cache.store.size, 0, '网络异常不得写缓存');

  failMode = 'ok';
  const r3 = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(r3.status, 302);
  assert.equal(r3.headers.get('Location'), 'https://github.com/violetsnowl/Lyrae/releases/download/v0.9.3/latest.json');
  assert.equal(cache.store.size, 1);
});

test('最新 Release 缺少请求清单资产时返回 404', async () => {
  const cache = createFakeCache();
  const fetchFn = async () =>
    new Response(JSON.stringify([makeRelease({ tag: 'v0.9.4', prerelease: true, assets: ['latest.yml'] })]), { status: 200 });
  const res = await handleRequest(new Request('https://update.lyrae.top/latest-mac.yml'), {}, {}, { fetchFn, cache });
  assert.equal(res.status, 404);
});
