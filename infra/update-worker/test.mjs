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

  for (const path of ['/latest.yml', '/latest-mac.yml', '/latest-linux.yml']) {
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
  assert.equal(apiCalls, 1, '第 2–3 个 yml 请求应命中缓存');
  assert.equal(seenAuth, 'Bearer tok_test');

  // 模拟 5 分钟缓存过期，下一次应重新调 API
  for (const item of cache.store.values()) item.expiresAt = Date.now() - 1000;
  const refreshed = await handleRequest(new Request('https://update.lyrae.top/latest.yml'), {}, {}, { fetchFn, cache });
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
    new Request('https://update.lyrae.top/latest-mac.yml', { method: 'HEAD' }),
    {},
    {},
    { fetchFn, cache },
  );
  assert.equal(seenAuth, undefined);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://github.com/violetsnowl/Lyrae/releases/download/v1.0.0/latest-mac.yml');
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

  const r1 = await handleRequest(new Request('https://update.lyrae.top/latest.yml'), {}, {}, { fetchFn, cache });
  assert.equal(r1.status, 502);
  assert.equal(cache.store.size, 0, 'API 报错不得写缓存');

  failMode = 'network';
  const r2 = await handleRequest(new Request('https://update.lyrae.top/latest.yml'), {}, {}, { fetchFn, cache });
  assert.equal(r2.status, 502);
  assert.equal(cache.store.size, 0, '网络异常不得写缓存');

  failMode = 'ok';
  const r3 = await handleRequest(new Request('https://update.lyrae.top/latest.yml'), {}, {}, { fetchFn, cache });
  assert.equal(r3.status, 302);
  assert.equal(r3.headers.get('Location'), 'https://github.com/violetsnowl/Lyrae/releases/download/v0.9.3/latest.yml');
  assert.equal(cache.store.size, 1);
});

test('最新 Release 缺少请求清单资产时返回 404', async () => {
  const cache = createFakeCache();
  const fetchFn = async () =>
    new Response(JSON.stringify([makeRelease({ tag: 'v0.9.4', prerelease: true, assets: ['latest.yml'] })]), { status: 200 });
  const res = await handleRequest(new Request('https://update.lyrae.top/latest-mac.yml'), {}, {}, { fetchFn, cache });
  assert.equal(res.status, 404);
});

test('latest.json：返回 200、正文与资产一致、带跨域头与 5 分钟缓存', async () => {
  const cache = createFakeCache();
  const payload = JSON.stringify(
    {
      version: '0.9.5',
      platforms: {
        win32: { url: 'https://update.lyrae.top/Lyrae-Setup-0.9.5.exe' },
      },
    },
    null,
    2,
  );
  let apiCalls = 0;
  let assetCalls = 0;
  let redirectOpt;

  const fetchFn = async (url, opts) => {
    if (String(url).includes('/releases?per_page=10')) {
      apiCalls++;
      return new Response(JSON.stringify([makeRelease({ tag: 'v0.9.5', prerelease: true })]), { status: 200 });
    }
    assetCalls++;
    redirectOpt = opts?.redirect;
    return new Response(payload, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
  };

  const r1 = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal(r1.headers.get('Cache-Control'), 'public, max-age=300');
  assert.equal(r1.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(redirectOpt, 'follow');
  assert.equal(await r1.text(), payload);
  assert.equal(apiCalls, 1);
  assert.equal(assetCalls, 1);

  // 5 分钟内第 2 次 GET 与 HEAD 都应直接命中正文缓存
  const r2 = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(await r2.text(), payload);

  const headRes = await handleRequest(new Request('https://update.lyrae.top/latest.json', { method: 'HEAD' }), {}, {}, { fetchFn, cache });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(headRes.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal(await headRes.text(), '');
  assert.equal(apiCalls, 1);
  assert.equal(assetCalls, 1);

  // 缓存过期后再次拉取
  for (const item of cache.store.values()) item.expiresAt = Date.now() - 1000;
  const r3 = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(r3.status, 200);
  assert.equal(apiCalls, 2);
  assert.equal(assetCalls, 2);
});

test('OPTIONS 预检：/latest.json 返回 204 带 CORS 头，其余路径回 405', async () => {
  const fetchFn = async () => {
    throw new Error('OPTIONS 不应请求上游');
  };
  const preflight = await handleRequest(
    new Request('https://update.lyrae.top/latest.json', { method: 'OPTIONS' }),
    {},
    {},
    { fetchFn, cache: createFakeCache() },
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, HEAD, OPTIONS');
  assert.equal(await preflight.text(), '');

  for (const p of ['/latest.yml', '/latest-mac.yml', '/Lyrae-Setup-0.9.5.exe', '/', '/favicon.ico']) {
    const res = await handleRequest(
      new Request(`https://update.lyrae.top${p}`, { method: 'OPTIONS' }),
      {},
      {},
      { fetchFn, cache: createFakeCache() },
    );
    assert.equal(res.status, 405, `预期 OPTIONS ${p} 返回 405，实际 ${res.status}`);
  }
});

test('latest.json：资产内容非 JSON 或上游拉取失败时返回 502 且不缓存正文', async () => {
  const cache = createFakeCache();
  let assetMode = 'not_json';
  const fetchFn = async (url) => {
    if (String(url).includes('/releases?per_page=10')) {
      return new Response(JSON.stringify([makeRelease({ tag: 'v0.9.6', prerelease: true })]), { status: 200 });
    }
    if (assetMode === 'not_json') {
      return new Response('<html>not json</html>', { status: 200 });
    }
    if (assetMode === 'http503') {
      return new Response('service unavailable', { status: 503 });
    }
    return new Response('{"version":"0.9.6"}', { status: 200 });
  };

  const badJson = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(badJson.status, 502);
  assert.equal(cache.store.has('https://update.lyrae.top/__internal/latest-json-v1.json'), false, '非 JSON 不得缓存正文');

  assetMode = 'http503';
  const badStatus = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(badStatus.status, 502);
  assert.equal(cache.store.has('https://update.lyrae.top/__internal/latest-json-v1.json'), false, '上游异常不得缓存正文');

  assetMode = 'ok';
  const okRes = await handleRequest(new Request('https://update.lyrae.top/latest.json'), {}, {}, { fetchFn, cache });
  assert.equal(okRes.status, 200);
  assert.equal(await okRes.text(), '{"version":"0.9.6"}');
  assert.equal(cache.store.has('https://update.lyrae.top/__internal/latest-json-v1.json'), true);
});
