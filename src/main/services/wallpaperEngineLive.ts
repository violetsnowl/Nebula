/**
 * 场景壁纸实时运行：让本机的 Wallpaper Engine 用官方命令行把场景放进一个独立的无边框窗口里跑（放在屏幕外），
 * 渲染进程再用桌面采集把这个窗口的画面当视频背景（取色、玻璃折射照常）。画面就是 WE 自己渲染的，
 * 特效、粒子、脚本、骨骼动画都和 WE 里一致。思路参考 Mineradio（GPL-3.0，只借思路，代码独立实现）。
 *
 * - 启动前核对 wallpaper64.exe 的数字签名（签名者 Skutta Software，即 WE 开发商），按大小 / 修改时间缓存结果；
 * - 带声音的场景先做一份静音副本：场景里带 sound 的对象改成 startsilent + volume 0，
 *   scene.json 改完用空格补齐原长度写回同一位置（包内其他条目的偏移不动），按原包大小 / 修改时间缓存；
 * - 同一时间只跑一张；窗口名带本软件标记，记在缓存目录里，下次启动时关掉上次异常退出留下的窗口。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

const SIGNER = /\bSkutta Software\b/i;
const TITLE_PREFIX = 'NebulaWE-';
const CONTROL_TIMEOUT_MS = 15_000;
const MAX_SCENE_JSON = 32 * 1024 * 1024;

export interface LiveTarget {
  /** WE 窗口（也就是采集画面）的像素尺寸。 */
  width: number;
  height: number;
  /** 窗口挪到的位置：所有屏幕的右下角，只留 1 像素在屏幕内。 */
  x: number;
  y: number;
}

export interface LiveSession {
  id: string;
  title: string;
  /** 桌面采集的窗口来源 id（window:<hwnd>:0）。 */
  sourceId: string;
  width: number;
  height: number;
}

export interface LiveOptions {
  /** 缓存目录：静音副本、上次的窗口名。 */
  cacheDir: string;
  /** 按窗口名找桌面采集来源（Electron 的 desktopCapturer，主进程注入）；找不到返回 ''。 */
  findWindowSource: (title: string) => Promise<string>;
  /** WE 窗口放哪、多大（主进程按主窗口与屏幕算）。 */
  target: () => LiveTarget;
  /** 测试用：替换执行外部程序。 */
  exec?: (file: string, args: string[]) => Promise<string>;
  /** 测试用：替换签名核对。 */
  verify?: (exe: string) => Promise<boolean>;
  /** 测试用：替换「把窗口挪走」。 */
  park?: (hwnd: string, x: number, y: number) => Promise<boolean>;
}

/**
 * 把 WE 窗口挪到 (x, y)（主进程算的是所有屏幕右下角，只留 1 像素在屏幕内，WE 仍认为窗口可见、照常渲染），
 * 并放到最底层、不抢焦点。WE 不接受负的 -x / -y，窗口会被放在 (0, 0)，压在软件下面：
 * 鼠标经过时系统把指针画进采集画面，背景里就多出一个延迟的鼠标（2026-11-29 用户实测）。
 */
function defaultPark(hwnd: string, x: number, y: number): Promise<boolean> {
  const script = [
    'Add-Type -Namespace NebulaWE -Name U -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);\';',
    // SWP_NOSIZE 0x1 | SWP_NOACTIVATE 0x10 ；HWND_BOTTOM = 1
    '[NebulaWE.U]::SetWindowPos([IntPtr][long]$env:NEBULA_HWND, [IntPtr]1, [int]$env:NEBULA_X, [int]$env:NEBULA_Y, 0, 0, 0x11)',
  ].join(' ');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15_000, env: { ...process.env, NEBULA_HWND: hwnd, NEBULA_X: String(x), NEBULA_Y: String(y) } },
      (error, stdout) => resolve(!error && /True/i.test(String(stdout))),
    );
  });
}

export class LiveError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

function defaultExec(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: CONTROL_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolve(String(stdout || '')),
    );
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- 场景包静音 ---------- */

interface PkgEntry {
  name: string;
  offset: number;
  size: number;
}

/** 读 scene.pkg 目录：u32 长度 + 魔数，u32 条目数，每条 u32 名长 + 名 + u32 偏移 + u32 大小；数据区紧随目录。 */
export async function readPkgIndex(file: string): Promise<{ base: number; entries: PkgEntry[] }> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const head = Buffer.alloc(16 * 1024 * 1024);
    const { bytesRead } = await fh.read(head, 0, head.length, 0);
    let p = 0;
    const need = (n: number) => {
      if (p + n > bytesRead) throw new LiveError('pkg-truncated', '场景包目录不完整');
    };
    const u32 = () => {
      need(4);
      const v = head.readUInt32LE(p);
      p += 4;
      return v;
    };
    const str = () => {
      const len = u32();
      if (len > 4096) throw new LiveError('pkg-bad', '场景包目录损坏');
      need(len);
      const s = head.toString('utf8', p, p + len);
      p += len;
      return s;
    };
    const magic = str();
    if (!/^PKGV\d{4}$/.test(magic)) throw new LiveError('pkg-bad', '不是场景包');
    const count = u32();
    if (count > 32768) throw new LiveError('pkg-bad', '场景包目录损坏');
    const entries: PkgEntry[] = [];
    for (let i = 0; i < count; i++) entries.push({ name: str(), offset: u32(), size: u32() });
    return { base: p, entries };
  } finally {
    await fh.close();
  }
}

/** 把场景里所有带声音的对象改成静音开场、音量 0；返回改了几个。 */
export function silenceScene(scene: unknown): number {
  let count = 0;
  let visited = 0;
  const walk = (value: unknown, depth: number): void => {
    if (!value || typeof value !== 'object' || depth > 128) return;
    if (++visited > 250_000) throw new LiveError('scene-too-complex', '场景太复杂');
    const obj = value as Record<string, unknown>;
    if ('sound' in obj && (typeof obj.sound === 'string' || Array.isArray(obj.sound))) {
      obj.startsilent = true;
      obj.volume = 0;
      count++;
    }
    for (const child of Object.values(obj)) walk(child, depth + 1);
  };
  walk(scene, 0);
  return count;
}

/** 改好的 scene.json 用空格补齐到原长度（JSON 允许尾随空白），超长就做不了。 */
export function padSceneJson(scene: unknown, originalLength: number): Buffer | null {
  const encoded = Buffer.from(JSON.stringify(scene), 'utf8');
  if (encoded.length > originalLength) return null;
  const out = Buffer.alloc(originalLength, 0x20);
  encoded.copy(out);
  return out;
}

function parseJson(buf: Buffer): unknown {
  return JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
}

/* ---------- 服务 ---------- */

export class WallpaperEngineLive {
  private active: LiveSession | null = null;
  private starting: Promise<LiveSession> | null = null;
  private signatureCache = new Map<string, { stamp: string; ok: boolean }>();
  private readonly exec: (file: string, args: string[]) => Promise<string>;

  constructor(private readonly opts: LiveOptions) {
    this.exec = opts.exec ?? defaultExec;
  }

  get current(): LiveSession | null {
    return this.active;
  }

  /** wallpaper64.exe 是不是 WE 开发商签名的正版程序（不是就不启动它）。 */
  async verified(exe: string): Promise<boolean> {
    if (this.opts.verify) return this.opts.verify(exe);
    const stat = await fs.promises.stat(exe).catch(() => null);
    if (!stat?.isFile()) return false;
    const key = path.resolve(exe).toLowerCase();
    const stamp = `${stat.size}:${Math.round(stat.mtimeMs)}`;
    const hit = this.signatureCache.get(key);
    if (hit && hit.stamp === stamp) return hit.ok;
    let ok = false;
    try {
      const script = `$s = Get-AuthenticodeSignature -LiteralPath $env:NEBULA_WE_EXE; if ($s.Status -eq 'Valid') { $s.SignerCertificate.Subject }`;
      const out = await new Promise<string>((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
          { windowsHide: true, timeout: 15_000, env: { ...process.env, NEBULA_WE_EXE: exe } },
          (error, stdout) => resolve(error ? '' : String(stdout || '')),
        );
      });
      ok = SIGNER.test(out);
    } catch {
      ok = false;
    }
    this.signatureCache.set(key, { stamp, ok });
    return ok;
  }

  /**
   * 准备给 WE 打开的 project.json：场景没有声音就用原文件；有声音就用静音副本（缓存）。
   * root 是壁纸目录（预设取原壁纸目录），scenePackage 是 scene.pkg 或未打包场景的入口 json。
   */
  async launchFile(id: string, root: string, scenePackage: string): Promise<string> {
    const original = path.join(root, 'project.json');
    const stat = await fs.promises.stat(scenePackage);
    const version = crypto.createHash('sha1').update(`${scenePackage}:${stat.size}:${Math.round(stat.mtimeMs)}`).digest('hex').slice(0, 10);
    const dir = path.join(this.opts.cacheDir, 'muted', `${id}-${version}`);
    const done = path.join(dir, '.ok');
    if (fs.existsSync(done)) return path.join(dir, 'project.json');

    const packed = path.extname(scenePackage).toLowerCase() !== '.json';
    // 先看有没有声音：没有就直接用原壁纸
    let sceneBuf: Buffer;
    let entry: PkgEntry | null = null;
    let base = 0;
    if (packed) {
      const index = await readPkgIndex(scenePackage);
      const project = parseJson(await fs.promises.readFile(original)) as { file?: unknown };
      const name = typeof project.file === 'string' && /\.json$/i.test(project.file) ? project.file : 'scene.json';
      entry = index.entries.find((e) => e.name === name) ?? index.entries.find((e) => e.name === 'scene.json') ?? null;
      if (!entry || entry.size > MAX_SCENE_JSON) return original;
      base = index.base;
      sceneBuf = Buffer.alloc(entry.size);
      const fh = await fs.promises.open(scenePackage, 'r');
      try {
        await fh.read(sceneBuf, 0, entry.size, base + entry.offset);
      } finally {
        await fh.close();
      }
    } else {
      sceneBuf = await fs.promises.readFile(scenePackage);
    }
    let scene: unknown;
    try {
      scene = parseJson(sceneBuf);
    } catch {
      return original;
    }
    if (silenceScene(scene) === 0) return original;
    // 打包的要原长度写回（包内偏移不动）；未打包的直接写新文件
    const patched = packed ? padSceneJson(scene, sceneBuf.length) : Buffer.from(JSON.stringify(scene), 'utf8');
    if (!patched) return original;

    // 做静音副本：旧版本清掉；打包的复制整包后在原位置覆盖 scene.json，未打包的复制整个目录再改入口 json
    await fs.promises.rm(path.join(this.opts.cacheDir, 'muted'), { recursive: true, force: true }).catch(() => {});
    if (packed) {
      await fs.promises.mkdir(dir, { recursive: true });
      for (const name of await fs.promises.readdir(root)) {
        const from = path.join(root, name);
        if ((await fs.promises.stat(from)).isFile()) await fs.promises.copyFile(from, path.join(dir, name));
      }
      const fh = await fs.promises.open(path.join(dir, path.basename(scenePackage)), 'r+');
      try {
        await fh.write(patched, 0, patched.length, base + entry!.offset);
      } finally {
        await fh.close();
      }
    } else {
      await fs.promises.cp(root, dir, { recursive: true });
      await fs.promises.writeFile(path.join(dir, path.relative(root, scenePackage)), patched);
    }
    await fs.promises.writeFile(done, '');
    return path.join(dir, 'project.json');
  }

  /** 启动（同一时间只跑一张；再启动会先关掉上一张）。 */
  async start(id: string, exe: string, root: string, scenePackage: string): Promise<LiveSession> {
    if (this.active?.id === id) return this.active;
    if (this.starting) await this.starting.catch(() => {});
    const run = this.launch(id, exe, root, scenePackage);
    this.starting = run;
    try {
      return await run;
    } finally {
      if (this.starting === run) this.starting = null;
    }
  }

  private async launch(id: string, exe: string, root: string, scenePackage: string): Promise<LiveSession> {
    await this.cleanup.catch(() => {});
    if (!(await this.verified(exe))) throw new LiveError('unsigned', 'Wallpaper Engine 程序签名校验没通过');
    await this.stop();
    const file = await this.launchFile(id, root, scenePackage);
    const t = this.opts.target();
    const width = Math.max(64, Math.min(7680, Math.round(t.width)));
    const height = Math.max(64, Math.min(4320, Math.round(t.height)));
    const title = `${TITLE_PREFIX}${id}`;
    await this.remember(exe, title);
    await this.exec(exe, [
      '-control', 'openWallpaper',
      '-file', file,
      '-playInWindow', title,
      '-width', String(width),
      '-height', String(height),
      // WE 不接受负坐标，先开在 (0, 0)，窗口出来后再挪走（见 defaultPark）
      '-x', '0',
      '-y', '0',
      '-borderless',
    ]);
    // 窗口出现一般 1–3 秒
    const deadline = Date.now() + 15_000;
    let sourceId = '';
    while (!sourceId && Date.now() < deadline) {
      await sleep(150);
      sourceId = await this.opts.findWindowSource(title).catch(() => '');
    }
    if (!sourceId) {
      await this.close(exe, title);
      throw new LiveError('no-window', 'Wallpaper Engine 没有打开场景窗口');
    }
    // 来源 id 是 window:<hwnd>:0；把窗口挪到屏幕角落外，避免鼠标指针被画进画面
    const hwnd = /^window:(\d+):/.exec(sourceId)?.[1] ?? '';
    if (hwnd) await (this.opts.park ?? defaultPark)(hwnd, Math.round(t.x), Math.round(t.y)).catch(() => false);
    this.active = { id, title, sourceId, width, height };
    this.activeExe = exe;
    return this.active;
  }

  private activeExe = '';

  /** 关掉当前这张（只在 id 对得上时关，避免切壁纸时旧背景卸载把新的关了）。 */
  async stop(id?: string): Promise<void> {
    const cur = this.active;
    if (!cur || (id && cur.id !== id)) return;
    this.active = null;
    await this.close(this.activeExe, cur.title);
    await this.forget();
  }

  /** 启动时的残留清理；启动新窗口前要等它做完，免得把刚开的窗口当残留关掉。 */
  private cleanup: Promise<void> = Promise.resolve();

  /** 启动时调用：关掉上次异常退出时留下的 WE 窗口。 */
  closeStale(): Promise<void> {
    this.cleanup = this.doCloseStale();
    return this.cleanup;
  }

  private async doCloseStale(): Promise<void> {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.stateFile(), 'utf8')) as { exe?: string; title?: string };
      if (raw.exe && raw.title?.startsWith(TITLE_PREFIX)) await this.close(raw.exe, raw.title);
    } catch {
      /* 没有就算了 */
    }
    await this.forget();
  }

  private async close(exe: string, title: string): Promise<void> {
    if (!exe || !title) return;
    await this.exec(exe, ['-control', 'closeWallpaper', '-location', title]).catch(() => {});
  }

  private stateFile(): string {
    return path.join(this.opts.cacheDir, 'active.json');
  }

  private async remember(exe: string, title: string): Promise<void> {
    await fs.promises.mkdir(this.opts.cacheDir, { recursive: true });
    await fs.promises.writeFile(this.stateFile(), JSON.stringify({ exe, title }));
  }

  private async forget(): Promise<void> {
    await fs.promises.rm(this.stateFile(), { force: true }).catch(() => {});
  }
}
