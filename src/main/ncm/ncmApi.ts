import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { requestScope, throwIfCancelled, withRequestScope } from '../requestScope';

/**
 * 网易云成熟库接入层（@neteasecloudmusicapienhanced/api）。
 *
 * 该库每个 API 模块都是 `async (query, request) => { status, body, cookie }`，
 * 我们直接按函数调用，不启动它的 Express 服务；加密/匿名 token/风控全部由库处理。
 * 启动时只需：1) 确保 os.tmpdir()/anonymous_token 存在；2) 调一次 generateConfig 刷匿名 token。
 */

const PKG = '@neteasecloudmusicapienhanced/api';
const require_ = createRequire(__filename);

interface NcmModuleResult {
  status: number;
  body: Record<string, any>;
  cookie: string[];
}

type NcmModule = (query: Record<string, unknown>, request: unknown) => Promise<NcmModuleResult>;

let bootPromise: Promise<void> | null = null;
const privateLogs = new AsyncLocalStorage<boolean>();
let installed = false;
function installTransport(): void {
  if (installed) return;
  const libraryRequire = createRequire(require_.resolve(`${PKG}/util/request.js`));
  const axios = libraryRequire('axios');
  axios.interceptors.request.use((config: any) => {
    const scope = requestScope();
    if (scope) {
      config.signal = scope.signal;
      config.timeout = Math.max(1, Math.min(config.timeout || Infinity, scope.deadline - Date.now()));
    }
    return config;
  });
  // 上游库会输出带 Cookie 的完整错误对象。只抑制库调用上下文，保留本应用脱敏诊断。
  for (const key of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[key].bind(console);
    console[key] = (...args: unknown[]) => { if (!privateLogs.getStore()) original(...args); };
  }
  installed = true;
}

async function bootstrap(): Promise<void> {
  const tokenPath = path.join(os.tmpdir(), 'anonymous_token');
  try {
    if (!fs.existsSync(tokenPath)) fs.writeFileSync(tokenPath, '', 'utf-8');
  } catch {
    /* tmp 不可写时继续，库内部会降级 */
  }
  const generateConfig = require_(`${PKG}/generateConfig.js`) as unknown;
  if (typeof generateConfig === 'function') {
    await (generateConfig as () => Promise<void>)();
  }
}

function ensureBoot(): Promise<void> {
  if (!bootPromise) {
    // 库在加载 request.js 时读取已有匿名 token；新进程无需再等一次注册和公钥刷新。
    // 过期/不存在的配置仍走原初始化，不能用固定匿名 token 替代。
    // 4.41 起 xeapi 通道（风格日推等）要先领公钥，存在同目录的 xeapi_public_key；没有它也得走一次初始化（#383）。
    try {
      const stat = fs.statSync(path.join(os.tmpdir(), 'anonymous_token'));
      const xeapiKey = fs.statSync(path.join(os.tmpdir(), 'xeapi_public_key'));
      if (stat.size > 0 && xeapiKey.size > 0 && Date.now() - stat.mtimeMs < 24 * 3600_000) return bootPromise = Promise.resolve();
    } catch { /* 第一次启动，或升级到 4.41 后还没有 xeapi 公钥 */ }
    bootPromise = withRequestScope(5000, bootstrap, { detached: true }).catch(() => {
      bootPromise = null;
    });
  }
  return bootPromise;
}

/** 桌面启动时预热，首次点播与匿名注册并行；错误由具体请求处理。 */
export function primeNcmApi(): void {
  installTransport();
  void privateLogs.run(true, ensureBoot);
}

/**
 * 解灰防护闸：网易云接口库自带 unblockmusic-utils（从别的音源找替代链接绕过付费），违反「不绕过付费权限」红线。
 * 我们的代码不调用它，这里让它不可能被误触发：名字含 match / unblock 的模块一律拒绝
 * （song_url_match 是解灰；audio_match / cloud_match / search_match / search_multimatch 我们没用，一并挡掉），
 * 并且 song_url_v1 一类模块的入参里不许带 unblock 字段。名字不分大小写比对（Windows 文件系统不区分大小写）。
 */
const BLOCKED_NCM_MODULE = /match|unblock/i;

export function isBlockedNcmModule(name: string): boolean {
  return BLOCKED_NCM_MODULE.test(name);
}

/** 过闸：被拒绝的模块直接抛错（不会加载它），其余返回去掉了 unblock 字段的入参副本。 */
export function guardNcmCall(name: string, query: Record<string, unknown>): Record<string, unknown> {
  if (isBlockedNcmModule(name)) throw new Error(`网易云接口模块 ${name} 已被禁用`);
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (key.toLowerCase() !== 'unblock') clean[key] = value;
  }
  return clean;
}

function loadModule(name: string): NcmModule {
  return require_(`${PKG}/module/${name}.js`) as NcmModule;
}

/** 调用库模块；模块/request 均按需加载（require 自身带缓存）。 */
export async function callNcmModule(
  name: string,
  query: Record<string, unknown>,
): Promise<NcmModuleResult> {
  const safeQuery = guardNcmCall(name, query);
  installTransport();
  return privateLogs.run(true, () => withRequestScope(12000, async () => {
    await ensureBoot();
    throwIfCancelled();
    const fn = loadModule(name);
    const request = require_(`${PKG}/util/request.js`) as unknown;
    return fn(safeQuery, request);
  }));
}

/** 便捷：包装成带 [Netease][Action] 日志的调用，抛错统一转为 null 友好信息。 */
export async function callNcmSafe(
  name: string,
  query: Record<string, unknown>,
): Promise<NcmModuleResult | null> {
  try {
    const res = await callNcmModule(name, query);
    if (res.status !== 200) {
      console.warn(`[Netease][${name}] HTTP ${res.status}`);
      return null;
    }
    return res;
  } catch {
    throwIfCancelled();
    console.warn(`[Netease][${name}] 调用失败`);
    return null;
  }
}
