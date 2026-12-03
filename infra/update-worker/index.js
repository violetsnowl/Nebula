/**
 * Lyrae 更新转发 Worker（Cloudflare Worker，绑定 update.lyrae.top）。
 * 所有文件均来自公开 GitHub Release（violetsnowl/Lyrae），不存二进制文件：
 *   - /latest.yml、/latest-mac.yml、/latest-linux.yml、/latest.json
 *     → 查最新非草稿 Release（含 prerelease），结果缓存 5 分钟，302 + Cache-Control: no-cache；
 *   - 带版本号的安装包与 .blockmap（严格白名单正则）
 *     → 直接按文件名解析版本号，302 到 releases/download/v<版本>/<文件名>，带长缓存头；
 *   - 其余路径 404；只允许 GET / HEAD；API 异常返回 502 且不缓存错误结果。
 */

const GITHUB_RELEASES_API = 'https://api.github.com/repos/violetsnowl/Lyrae/releases?per_page=10';
const GITHUB_DOWNLOAD_PREFIX = 'https://github.com/violetsnowl/Lyrae/releases/download/';
const CACHE_KEY_URL = 'https://update.lyrae.top/__internal/latest-release-v1.json';
const CACHE_TTL_SECONDS = 300;

export const MANIFEST_FILES = new Set([
  'latest.yml',
  'latest-mac.yml',
  'latest-linux.yml',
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

  if (cache) {
    const entry = new Response(JSON.stringify(picked), {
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

  return { ok: true, release: picked };
}

export async function handleRequest(request, env = {}, ctx = {}, deps = {}) {
  const method = (request.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return makeResponse(405, method, 'Method Not Allowed', {
      Allow: 'GET, HEAD',
      'Cache-Control': 'no-store',
    });
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return makeResponse(404, method, 'Not Found', { 'Cache-Control': 'no-store' });
  }

  const rawPathMatch = typeof request.url === 'string' ? request.url.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+([^?#]*)/) : null;
  const rawPathname = rawPathMatch ? rawPathMatch[1] : '';
  if (rawPathname !== url.pathname) {
    return makeResponse(404, method, 'Not Found', { 'Cache-Control': 'no-store' });
  }

  const filename = extractRootFilename(url.pathname);
  if (!filename) {
    return makeResponse(404, method, 'Not Found', { 'Cache-Control': 'no-store' });
  }

  // 1) 版本化安装包 / .blockmap：不查 GitHub API，直接解析版本号并长缓存 302
  const versioned = matchVersionedAsset(filename);
  if (versioned) {
    const target = `${GITHUB_DOWNLOAD_PREFIX}v${versioned.version}/${versioned.filename}`;
    return makeRedirect(target, method, 'public, max-age=31536000, immutable');
  }

  // 2) 清单文件：查最新非草稿 Release（含 prerelease），302 + no-cache
  if (MANIFEST_FILES.has(filename)) {
    const fetchFn = deps.fetchFn || globalThis.fetch;
    const cache = deps.cache !== undefined ? deps.cache : globalThis.caches?.default || null;
    const result = await getLatestRelease({ env, ctx, fetchFn, cache });
    if (!result.ok) {
      return makeResponse(result.status, method, result.reason, { 'Cache-Control': 'no-store' });
    }
    const asset = result.release.assets.find(
      (a) => a.name === filename && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(GITHUB_DOWNLOAD_PREFIX),
    );
    if (!asset) {
      return makeResponse(404, method, `Release 缺少资产 ${filename}`, { 'Cache-Control': 'no-cache' });
    }
    return makeRedirect(asset.browser_download_url, method, 'no-cache');
  }

  return makeResponse(404, method, 'Not Found', { 'Cache-Control': 'no-store' });
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
};
