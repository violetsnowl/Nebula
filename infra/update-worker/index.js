/**
 * Lyrae 更新转发 Worker（Cloudflare Worker，绑定 update.lyrae.top）。
 * 所有文件均来自公开 GitHub Release（violetsnowl/Lyrae），不存二进制文件：
 *   - /latest.yml、/latest-mac.yml、/latest-linux.yml
 *     → 查最新非草稿 Release（含 prerelease），查询结果缓存 5 分钟，302 + Cache-Control: no-cache；
 *   - /latest.json
 *     → 同上定位资产后在 Worker 内跟随重定向拉取正文、JSON.parse 校验并返回 200，
 *       正文缓存 5 分钟（public, max-age=300），带 Access-Control-Allow-Origin: * 供官网跨域读取，
 *       OPTIONS 预检返回 204；
 *   - 带版本号的安装包与 .blockmap（严格白名单正则）
 *     → 直接按文件名解析版本号，302 到 releases/download/v<版本>/<文件名>，带长缓存头；
 *   - 其余路径 404；只允许 GET / HEAD（及 /latest.json 的 OPTIONS）；上游异常或非法 JSON 返回 502 且不缓存。
 */

const GITHUB_RELEASES_API = 'https://api.github.com/repos/violetsnowl/Lyrae/releases?per_page=10';
const GITHUB_DOWNLOAD_PREFIX = 'https://github.com/violetsnowl/Lyrae/releases/download/';
const CACHE_KEY_URL = 'https://update.lyrae.top/__internal/latest-release-v1.json';
const LATEST_JSON_CACHE_KEY_URL = 'https://update.lyrae.top/__internal/latest-json-v1.json';
const CACHE_TTL_SECONDS = 300;
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
};

export const REDIRECT_MANIFEST_FILES = new Set([
  'latest.yml',
  'latest-mac.yml',
  'latest-linux.yml',
]);

export const MANIFEST_FILES = new Set([
  ...REDIRECT_MANIFEST_FILES,
  'latest.json',
]);

export const VERSIONED_ASSET_PATTERNS = [
  /^Lyrae-Setup-(\d+\.\d+\.\d+)\.exe(?:\.blockmap)?$/,
  /^Lyrae-(\d+\.\d+\.\d+)-mac-(?:arm64|x64)\.(?:dmg|zip)(?:\.blockmap)?$/,
  /^Lyrae-(\d+\.\d+\.\d+)-linux-(?:x86_64|amd64|x64)\.AppImage(?:\.blockmap)?$/,
];

/** 从请求路径提取单段合法文件名，拒绝路径穿越、多级路径与特殊编码。 */
export function extractRootFilename(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/')) return null;
  const rest = pathname.slice(1);
  if (!rest || rest.includes('/') || rest.includes('\\') || rest.includes('%') || rest.includes('..')) {
    return null;
  }
  return /^[A-Za-z0-9._-]+$/.test(rest) ? rest : null;
}

/** 若是允许的带版本产物文件名，返回 { filename, version }，否则返回 null。 */
export function matchVersionedAsset(filename) {
  if (!filename) return null;
  for (const re of VERSIONED_ASSET_PATTERNS) {
    const m = filename.match(re);
    if (m) return { filename, version: m[1] };
  }
  return null;
}

function makeResponse(status, method, body, extraHeaders = {}) {
  return new Response(method === 'HEAD' ? null : body, {
    status,
    headers: {
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function makeRedirect(location, method, cacheControl) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function parseRequestFilename(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const rawPathMatch = typeof rawUrl === 'string' ? rawUrl.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+([^?#]*)/) : null;
  const rawPathname = rawPathMatch ? rawPathMatch[1] : '';
  if (rawPathname !== url.pathname) return null;
  return extractRootFilename(url.pathname);
}

async function writeCacheEntry(cache, ctx, cacheReq, body) {
  if (!cache) return;
  const entry = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
    },
  });
  const putPromise = cache.put(cacheReq, entry);
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise);
  else await putPromise;
}

/** 从 GitHub Releases 列表选出最新的非草稿 Release（包含 prerelease）。 */
export function pickLatestRelease(releases) {
  if (!Array.isArray(releases)) return null;
  const rel = releases.find((r) => r && typeof r === 'object' && r.draft !== true && Array.isArray(r.assets));
  if (!rel) return null;
  return {
    tag_name: String(rel.tag_name || ''),
    assets: rel.assets
      .filter((a) => a && typeof a.name === 'string' && typeof a.browser_download_url === 'string')
      .map((a) => ({ name: a.name, browser_download_url: a.browser_download_url })),
  };
}

async function getLatestRelease({ env, ctx, fetchFn, cache }) {
  const cacheReq = new Request(CACHE_KEY_URL, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(cacheReq);
    if (cached && cached.ok) {
      try {
        const parsed = await cached.json();
        if (parsed && Array.isArray(parsed.assets)) return { ok: true, release: parsed };
      } catch {
        /* 缓存损坏时重新拉取 */
      }
    }
  }

  const headers = {
    'User-Agent': 'lyrae-update-worker',
    Accept: 'application/vnd.github+json',
  };
  if (env?.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }

  let res;
  let data;
  try {
    res = await fetchFn(GITHUB_RELEASES_API, { headers });
    if (!res.ok) {
      return { ok: false, status: 502, reason: `GitHub API HTTP ${res.status}` };
    }
    data = await res.json();
    if (!Array.isArray(data)) {
      return { ok: false, status: 502, reason: 'GitHub API 返回非数组' };
    }
  } catch (err) {
    return { ok: false, status: 502, reason: `GitHub API 请求失败：${err?.message || err}` };
  }

  const picked = pickLatestRelease(data);
  if (!picked) {
    // 无已发布版本时不写缓存
    return { ok: false, status: 404, reason: '没有非草稿 Release' };
  }

  await writeCacheEntry(cache, ctx, cacheReq, JSON.stringify(picked));
  return { ok: true, release: picked };
}

async function resolveManifestAsset(filename, { env, ctx, fetchFn, cache }) {
  const result = await getLatestRelease({ env, ctx, fetchFn, cache });
  if (!result.ok) {
    return { ok: false, status: result.status, reason: result.reason, cacheControl: 'no-store' };
  }
  const asset = result.release.assets.find(
    (a) => a.name === filename && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(GITHUB_DOWNLOAD_PREFIX),
  );
  if (!asset) {
    return { ok: false, status: 404, reason: `Release 缺少资产 ${filename}`, cacheControl: 'no-cache' };
  }
  return { ok: true, asset };
}

function makeLatestJsonResponse(status, method, body, cacheControl) {
  return makeResponse(status, method, body, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
  });
}

async function handleLatestJson({ env, ctx, fetchFn, cache, method }) {
  const jsonCacheControl = `public, max-age=${CACHE_TTL_SECONDS}`;
  const cacheReq = new Request(LATEST_JSON_CACHE_KEY_URL, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(cacheReq);
    if (cached && cached.ok) {
      try {
        const cachedText = await cached.text();
        JSON.parse(cachedText);
        return makeLatestJsonResponse(200, method, cachedText, jsonCacheControl);
      } catch {
        /* 缓存损坏时重新拉取 */
      }
    }
  }

  const resolved = await resolveManifestAsset('latest.json', { env, ctx, fetchFn, cache });
  if (!resolved.ok) {
    return makeResponse(resolved.status, method, resolved.reason, {
      ...CORS_HEADERS,
      'Cache-Control': resolved.cacheControl,
    });
  }

  let rawText;
  try {
    const assetRes = await fetchFn(resolved.asset.browser_download_url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'lyrae-update-worker' },
    });
    if (!assetRes.ok) {
      return makeResponse(502, method, `latest.json 上游返回 HTTP ${assetRes.status}`, {
        ...CORS_HEADERS,
        'Cache-Control': 'no-store',
      });
    }
    rawText = await assetRes.text();
    JSON.parse(rawText);
  } catch (err) {
    return makeResponse(502, method, `latest.json 拉取或解析失败：${err?.message || err}`, {
      ...CORS_HEADERS,
      'Cache-Control': 'no-store',
    });
  }

  await writeCacheEntry(cache, ctx, cacheReq, rawText);
  return makeLatestJsonResponse(200, method, rawText, jsonCacheControl);
}

export async function handleRequest(request, env = {}, ctx = {}, deps = {}) {
  const method = (request.method || 'GET').toUpperCase();
  const filename = parseRequestFilename(request.url);

  if (method === 'OPTIONS') {
    if (filename === 'latest.json') {
      return new Response(null, {
        status: 204,
        headers: {
          ...CORS_HEADERS,
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return makeResponse(405, method, 'Method Not Allowed', {
      Allow: 'GET, HEAD',
      'Cache-Control': 'no-store',
    });
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return makeResponse(405, method, 'Method Not Allowed', {
      Allow: 'GET, HEAD',
      'Cache-Control': 'no-store',
    });
  }

  if (!filename) {
    return makeResponse(404, method, 'Not Found', { 'Cache-Control': 'no-store' });
  }

  // 1) 版本化安装包 / .blockmap：不查 GitHub API，直接解析版本号并长缓存 302
  const versioned = matchVersionedAsset(filename);
  if (versioned) {
    const target = `${GITHUB_DOWNLOAD_PREFIX}v${versioned.version}/${versioned.filename}`;
    return makeRedirect(target, method, 'public, max-age=31536000, immutable');
  }

  const fetchFn = deps.fetchFn || globalThis.fetch;
  const cache = deps.cache !== undefined ? deps.cache : globalThis.caches?.default || null;

  // 2) /latest.json：在 Worker 内拉取并校验 JSON 后直接返回正文（带 CORS + 5 分钟缓存）
  if (filename === 'latest.json') {
    return handleLatestJson({ env, ctx, fetchFn, cache, method });
  }

  // 3) 其余清单文件：查最新非草稿 Release（含 prerelease），302 + no-cache
  if (REDIRECT_MANIFEST_FILES.has(filename)) {
    const resolved = await resolveManifestAsset(filename, { env, ctx, fetchFn, cache });
    if (!resolved.ok) {
      return makeResponse(resolved.status, method, resolved.reason, { 'Cache-Control': resolved.cacheControl });
    }
    return makeRedirect(resolved.asset.browser_download_url, method, 'no-cache');
  }

  return makeResponse(404, method, 'Not Found', { 'Cache-Control': 'no-store' });
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
};
