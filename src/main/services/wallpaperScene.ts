import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Wallpaper Engine 场景壁纸 -> 高清静帧配方。
 * 主进程只做：解 scene.pkg（或读未打包的散文件）、解析 scene.json / models / materials、把 .tex 解码成 PNG / 原图字节。
 * 图层合成交给渲染进程的 canvas。不引依赖、不 import electron。
 */

// ───────────────────────── 对外类型 ─────────────────────────

/** width / height 是裁掉 2 的幂补边之后的真实尺寸（精灵图为首帧）。 */
export interface SceneTexture {
  name: string;
  width: number;
  height: number;
  /** 视频贴图（mp4 塞在 .tex 里）：静帧无法解码，texture() 会返回 null，调用方应跳过该层 */
  video?: boolean;
}

export interface SceneLayer {
  /** textures 下标 */
  tex: number;
  /** 图层中心，场景像素，左上角为原点、y 向下（已从 WE 的 y 向上换算） */
  x: number;
  y: number;
  /** 绘制尺寸（size × scale）。scale 为负表示镜像，此时对应的 width / height 保留负号 */
  width: number;
  height: number;
  /** 弧度，顺时针为正 */
  rotation: number;
  /** 0..1 */
  alpha: number;
  /** material 混合模式为 additive 时为 true，其余按普通 alpha 混合 */
  additive: boolean;
}

export interface SceneRecipe {
  width: number;
  height: number;
  clearColor: [number, number, number];
  layers: SceneLayer[];
  textures: SceneTexture[];
}

export type SceneTextureMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/bmp';

/** 诊断信息：最近一次 texture() 的贴图格式与失败原因（统计 / 排错用，不影响接口语义）。 */
export interface SceneTextureDiag {
  version: number;
  format: number;
  /** TEXB000N 里的 freeImageFormat；-1 = 原始像素；旧版本无此字段时为 -1 */
  freeImage: number;
  flags: number;
  /** 失败原因代码；成功时为 undefined */
  error?: string;
}

// ───────────────────────── 通用小工具 ─────────────────────────

const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_PKG_ENTRIES = 1_000_000;
const MAX_TEX_BYTES = 768 * 1024 * 1024;
const MAX_TEX_PIXELS = 16384 * 16384;

class SceneError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** 绑定了用户属性的字段形如 { value, user }，一路取 value。 */
function unwrap(v: unknown): unknown {
  let cur = v;
  for (let i = 0; i < 4; i += 1) {
    if (cur && typeof cur === 'object' && !Array.isArray(cur) && 'value' in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>).value;
    } else break;
  }
  return cur;
}

function numList(v: unknown): number[] | null {
  const u = unwrap(v);
  if (typeof u === 'number') return Number.isFinite(u) ? [u] : null;
  if (typeof u === 'string') {
    const parts = u.trim().split(/\s+/).map(Number);
    return parts.length > 0 && parts.every(Number.isFinite) ? parts : null;
  }
  if (Array.isArray(u)) {
    const parts = u.map(Number);
    return parts.length > 0 && parts.every(Number.isFinite) ? parts : null;
  }
  return null;
}

function numOf(v: unknown, fallback: number): number {
  const l = numList(v);
  return l ? l[0] : fallback;
}

/** 三维向量；只给一个数时三个分量同值（scale 常见的写法）。 */
function vec3(v: unknown, fallback: [number, number, number]): [number, number, number] {
  const l = numList(v);
  if (!l) return fallback;
  if (l.length === 1) return [l[0], l[0], l[0]];
  return [l[0], l[1] ?? fallback[1], l[2] ?? fallback[2]];
}

function boolOf(v: unknown, fallback: boolean): boolean {
  const u = unwrap(v);
  if (typeof u === 'boolean') return u;
  if (typeof u === 'number') return u !== 0;
  return fallback;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function parseJson(buf: Buffer): unknown {
  const text = buf.toString('utf8').replace(/^﻿/, '');
  return JSON.parse(text);
}

// ───────────────────────── 数据源（pkg / 散文件） ─────────────────────────

interface FileHandle {
  size: number;
  read(offset: number, length: number): Promise<Buffer>;
  close(): Promise<void>;
}

interface SceneSource {
  has(name: string): boolean;
  readAll(name: string, limit: number): Promise<Buffer | null>;
  open(name: string): Promise<FileHandle | null>;
  close(): Promise<void>;
}

const normName = (name: string): string => name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();

async function readExactly(fh: fs.promises.FileHandle, offset: number, length: number): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(length);
  let got = 0;
  while (got < length) {
    const { bytesRead } = await fh.read(buf, got, length - got, offset + got);
    if (bytesRead <= 0) throw new SceneError('truncated');
    got += bytesRead;
  }
  return buf;
}

interface PkgEntry {
  name: string;
  offset: number;
  size: number;
}

class PkgSource implements SceneSource {
  private constructor(
    private readonly fh: fs.promises.FileHandle,
    private readonly base: number,
    private readonly entries: Map<string, PkgEntry>,
  ) {}

  /** 目录区：u32 魔数长度 + 魔数；u32 文件数；条目 { u32 名长 + 名字 + u32 偏移 + u32 大小 }；数据区紧随其后。 */
  static async open(file: string): Promise<PkgSource | null> {
    let fh: fs.promises.FileHandle | null = null;
    try {
      fh = await fs.promises.open(file, 'r');
      const { size: fileSize } = await fh.stat();
      // 目录按块惰性读取，不碰数据区
      let win = Buffer.alloc(0);
      let winStart = 0;
      let pos = 0;
      const need = async (n: number): Promise<Buffer> => {
        if (pos < winStart || pos + n > winStart + win.length) {
          const len = Math.min(Math.max(n, 256 * 1024), fileSize - pos);
          if (len < n) throw new SceneError('pkg-truncated');
          win = await readExactly(fh as fs.promises.FileHandle, pos, len);
          winStart = pos;
        }
        const out = win.subarray(pos - winStart, pos - winStart + n);
        pos += n;
        return out;
      };
      const u32 = async (): Promise<number> => (await need(4)).readUInt32LE(0);

      const magicLen = await u32();
      if (magicLen < 4 || magicLen > 64) throw new SceneError('pkg-magic');
      const magic = (await need(magicLen)).toString('latin1');
      if (!magic.startsWith('PKGV')) throw new SceneError('pkg-magic');
      const count = await u32();
      if (count > MAX_PKG_ENTRIES) throw new SceneError('pkg-count');
      const raw: PkgEntry[] = [];
      for (let i = 0; i < count; i += 1) {
        const nameLen = await u32();
        if (nameLen === 0 || nameLen > 1024) throw new SceneError('pkg-name');
        const name = (await need(nameLen)).toString('utf8');
        const offset = await u32();
        const size = await u32();
        raw.push({ name, offset, size });
      }
      const base = pos;
      const entries = new Map<string, PkgEntry>();
      for (const e of raw) {
        if (base + e.offset + e.size > fileSize) continue; // 越界条目直接丢弃
        entries.set(normName(e.name), e);
      }
      return new PkgSource(fh, base, entries);
    } catch {
      await fh?.close().catch(() => undefined);
      return null;
    }
  }

  has(name: string): boolean {
    return this.entries.has(normName(name));
  }

  async readAll(name: string, limit: number): Promise<Buffer | null> {
    const e = this.entries.get(normName(name));
    if (!e || e.size > limit) return null;
    return readExactly(this.fh, this.base + e.offset, e.size);
  }

  async open(name: string): Promise<FileHandle | null> {
    const e = this.entries.get(normName(name));
    if (!e) return null;
    const { fh, base } = this;
    return {
      size: e.size,
      read: async (offset, length) => {
        if (offset < 0 || length < 0 || offset + length > e.size) throw new SceneError('truncated');
        return readExactly(fh, base + e.offset + offset, length);
      },
      close: async () => undefined,
    };
  }

  async close(): Promise<void> {
    await this.fh.close().catch(() => undefined);
  }
}

class DirSource implements SceneSource {
  constructor(private readonly root: string) {}

  private resolve(name: string): string | null {
    const rel = name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || rel.split('/').some((seg) => seg === '..')) return null;
    const full = path.join(this.root, rel);
    return full.startsWith(this.root) ? full : null;
  }

  has(name: string): boolean {
    const full = this.resolve(name);
    if (!full) return false;
    try {
      return fs.statSync(full).isFile();
    } catch {
      return false;
    }
  }

  async readAll(name: string, limit: number): Promise<Buffer | null> {
    const full = this.resolve(name);
    if (!full) return null;
    try {
      const st = await fs.promises.stat(full);
      if (!st.isFile() || st.size > limit) return null;
      return await fs.promises.readFile(full);
    } catch {
      return null;
    }
  }

  async open(name: string): Promise<FileHandle | null> {
    const full = this.resolve(name);
    if (!full) return null;
    try {
      const fh = await fs.promises.open(full, 'r');
      const { size } = await fh.stat();
      return {
        size,
        read: (offset, length) => {
          if (offset < 0 || length < 0 || offset + length > size) return Promise.reject(new SceneError('truncated'));
          return readExactly(fh, offset, length);
        },
        close: () => fh.close().catch(() => undefined),
      };
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {}
}

// ───────────────────────── LZ4 块格式 ─────────────────────────

/** LZ4 块格式解压（非帧格式）。输出长度必须恰好等于 outSize，否则抛错。 */
export function lz4BlockDecompress(src: Buffer, outSize: number): Buffer {
  const out = Buffer.allocUnsafe(outSize);
  let ip = 0;
  let op = 0;
  const end = src.length;
  while (ip < end) {
    const token = src[ip++];
    let litLen = token >> 4;
    if (litLen === 15) {
      let b: number;
      do {
        if (ip >= end) throw new SceneError('lz4-corrupt');
        b = src[ip++];
        litLen += b;
      } while (b === 255);
    }
    if (ip + litLen > end || op + litLen > outSize) throw new SceneError('lz4-corrupt');
    src.copy(out, op, ip, ip + litLen);
    ip += litLen;
    op += litLen;
    if (ip >= end) break; // 最后一段只有字面量
    if (ip + 2 > end) throw new SceneError('lz4-corrupt');
    const offset = src[ip] | (src[ip + 1] << 8);
    ip += 2;
    if (offset === 0 || offset > op) throw new SceneError('lz4-corrupt');
    let matchLen = token & 15;
    if (matchLen === 15) {
      let b: number;
      do {
        if (ip >= end) throw new SceneError('lz4-corrupt');
        b = src[ip++];
        matchLen += b;
      } while (b === 255);
    }
    matchLen += 4;
    if (op + matchLen > outSize) throw new SceneError('lz4-corrupt');
    // 重叠拷贝必须逐字节
    for (let i = 0; i < matchLen; i += 1) out[op + i] = out[op - offset + i];
    op += matchLen;
  }
  if (op !== outSize) throw new SceneError('lz4-size');
  return out;
}

// ───────────────────────── PNG 编码 ─────────────────────────

let crcTable: Uint32Array | null = null;
function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** 最小 PNG 编码：8 位 RGBA，每行 filter 0。 */
export function encodePngRgba(rgba: Buffer, width: number, height: number): Buffer {
  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 位深
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 3 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ───────────────────────── DXT / 像素解码 ─────────────────────────

function rgb565(c: number, out: number[], o: number): void {
  const r = (c >> 11) & 31;
  const g = (c >> 5) & 63;
  const b = c & 31;
  out[o] = (r << 3) | (r >> 2);
  out[o + 1] = (g << 2) | (g >> 4);
  out[o + 2] = (b << 3) | (b >> 2);
}

/** 解 DXT1 / DXT3 / DXT5 到 RGBA8888（w×h，块按 4×4 对齐读取，多出的部分丢弃）。 */
function decodeDxt(data: Buffer, w: number, h: number, kind: 1 | 3 | 5): Buffer {
  const out = Buffer.alloc(w * h * 4);
  const bw = Math.ceil(w / 4);
  const bh = Math.ceil(h / 4);
  const blockSize = kind === 1 ? 8 : 16;
  const pal = new Array<number>(16).fill(0); // 4 色 × RGBA
  const alphas = new Array<number>(8).fill(0);
  for (let by = 0; by < bh; by += 1) {
    for (let bx = 0; bx < bw; bx += 1) {
      const p = (by * bw + bx) * blockSize;
      const cp = kind === 1 ? p : p + 8;
      const c0 = data.readUInt16LE(cp);
      const c1 = data.readUInt16LE(cp + 2);
      rgb565(c0, pal, 0);
      rgb565(c1, pal, 4);
      pal[3] = 255;
      pal[7] = 255;
      if (c0 > c1 || kind !== 1) {
        for (let i = 0; i < 3; i += 1) {
          pal[8 + i] = Math.floor((2 * pal[i] + pal[4 + i]) / 3);
          pal[12 + i] = Math.floor((pal[i] + 2 * pal[4 + i]) / 3);
        }
        pal[11] = 255;
        pal[15] = 255;
      } else {
        for (let i = 0; i < 3; i += 1) {
          pal[8 + i] = (pal[i] + pal[4 + i]) >> 1;
          pal[12 + i] = 0;
        }
        pal[11] = 255;
        pal[15] = 0; // DXT1 一位 alpha：透明黑
      }
      const idx = data.readUInt32LE(cp + 4);
      if (kind === 5) {
        const a0 = data[p];
        const a1 = data[p + 1];
        alphas[0] = a0;
        alphas[1] = a1;
        if (a0 > a1) {
          for (let i = 1; i <= 6; i += 1) alphas[1 + i] = Math.floor(((7 - i) * a0 + i * a1) / 7);
        } else {
          for (let i = 1; i <= 4; i += 1) alphas[1 + i] = Math.floor(((5 - i) * a0 + i * a1) / 5);
          alphas[6] = 0;
          alphas[7] = 255;
        }
      }
      for (let py = 0; py < 4; py += 1) {
        const y = by * 4 + py;
        if (y >= h) break;
        for (let px = 0; px < 4; px += 1) {
          const x = bx * 4 + px;
          if (x >= w) break;
          const bit = py * 4 + px;
          const ci = (idx >>> (bit * 2)) & 3;
          const o = (y * w + x) * 4;
          out[o] = pal[ci * 4];
          out[o + 1] = pal[ci * 4 + 1];
          out[o + 2] = pal[ci * 4 + 2];
          let a = pal[ci * 4 + 3];
          if (kind === 3) {
            const byte = data[p + (bit >> 1)];
            const nib = bit & 1 ? byte >> 4 : byte & 15;
            a = nib * 17;
          } else if (kind === 5) {
            // 16 个 3 位索引，共 48 位，从字节 2 起小端排列
            const bitPos = bit * 3;
            const byteIdx = p + 2 + (bitPos >> 3);
            const shift = bitPos & 7;
            let v = data[byteIdx] >> shift;
            if (shift > 5) v |= data[byteIdx + 1] << (8 - shift);
            a = alphas[v & 7];
          }
          out[o + 3] = a;
        }
      }
    }
  }
  return out;
}

// ───────────────────────── .tex 解析 ─────────────────────────

const TEX_RGBA8888 = 0;
const TEX_DXT5 = 4;
const TEX_DXT3 = 6;
const TEX_DXT1 = 7;
const TEX_RG88 = 8;
const TEX_R8 = 9;
const FLAG_GIF = 4;

interface TexMip {
  width: number;
  height: number;
  lz4: boolean;
  decompressed: number;
  bytes: number;
  /** 数据在文件内的偏移 */
  offset: number;
}

interface TexMeta {
  version: number;
  format: number;
  flags: number;
  texW: number;
  texH: number;
  imgW: number;
  imgH: number;
  freeImage: number;
  mip: TexMip;
  /** 精灵图首帧在整张图里的区域；null = 整张 */
  crop: { x: number; y: number; w: number; h: number } | null;
  /** 内嵌 mp4 视频 */
  video: boolean;
  /** 对外报告的真实尺寸 */
  width: number;
  height: number;
}

class Cursor {
  pos = 0;
  private win: Buffer = Buffer.alloc(0);
  private winStart = 0;
  constructor(private readonly fh: FileHandle) {}
  async take(n: number): Promise<Buffer> {
    if (n < 0 || this.pos + n > this.fh.size) throw new SceneError('tex-truncated');
    if (this.pos < this.winStart || this.pos + n > this.winStart + this.win.length) {
      const len = Math.min(Math.max(n, 4096), this.fh.size - this.pos);
      this.win = await this.fh.read(this.pos, len);
      this.winStart = this.pos;
    }
    const out = this.win.subarray(this.pos - this.winStart, this.pos - this.winStart + n);
    this.pos += n;
    return out;
  }
  async i32(): Promise<number> {
    return (await this.take(4)).readInt32LE(0);
  }
  async f32(): Promise<number> {
    return (await this.take(4)).readFloatLE(0);
  }
  async magic(prefix: string): Promise<number> {
    const raw = await this.take(9);
    const s = raw.toString('latin1');
    if (!s.startsWith(prefix) || !/^\d{4}$/.test(s.slice(4, 8))) throw new SceneError('tex-magic');
    return Number(s.slice(4, 8));
  }
}

/** mipmap 头：v1 = w h bytes；v2/v3 = w h lz4 decompressed bytes；v4 同 v2/v3（真实文件核对见回归脚本说明）。 */
async function readMipHeader(cur: Cursor, version: number): Promise<TexMip> {
  const width = await cur.i32();
  const height = await cur.i32();
  let lz4 = false;
  let decompressed = 0;
  if (version >= 2) {
    lz4 = (await cur.i32()) !== 0;
    decompressed = await cur.i32();
  }
  const bytes = await cur.i32();
  if (width < 0 || height < 0 || bytes < 0 || decompressed < 0 || bytes > MAX_TEX_BYTES || decompressed > MAX_TEX_BYTES) {
    throw new SceneError('tex-bad-mip');
  }
  const offset = cur.pos;
  return { width, height, lz4, decompressed: version >= 2 ? decompressed : bytes, bytes, offset };
}

async function parseTexMeta(fh: FileHandle): Promise<TexMeta> {
  const cur = new Cursor(fh);
  const headVersion = await cur.magic('TEXV'); // TEXV0005
  if (headVersion < 1) throw new SceneError('tex-magic');
  await cur.magic('TEXI'); // TEXI0001
  const format = await cur.i32();
  const flags = await cur.i32();
  const texW = await cur.i32();
  const texH = await cur.i32();
  const imgW = await cur.i32();
  const imgH = await cur.i32();
  await cur.i32(); // unk
  const version = await cur.magic('TEXB');
  if (version < 1 || version > 4) throw new SceneError(`tex-version-${version}`);
  const imageCount = await cur.i32();
  let freeImage = -1;
  let isVideo = false;
  if (version >= 3) freeImage = await cur.i32();
  if (version >= 4) {
    isVideo = (await cur.i32()) !== 0;
  }
  if (imageCount < 1 || imageCount > 4096) throw new SceneError('tex-image-count');
  if (imgW <= 0 || imgH <= 0 || imgW * imgH > MAX_TEX_PIXELS) throw new SceneError('tex-size');

  const mipCount0 = await cur.i32();
  if (mipCount0 < 1 || mipCount0 > 64) throw new SceneError('tex-mip-count');
  const mip = await readMipHeader(cur, version);
  // 部分壁纸把 mp4 直接塞在 .tex 里（TEXB0003 也有，只有 ftyp 能认出来）
  if (!isVideo && mip.bytes >= 12 && !mip.lz4 && freeImage === -1) {
    isVideo = (await fh.read(mip.offset + 4, 4)).toString('latin1') === 'ftyp';
  }

  let crop: TexMeta['crop'] = null;
  let width = imgW;
  let height = imgH;
  if (flags & FLAG_GIF) {
    // 精灵图：越过所有图的所有 mipmap，找到 TEXS 帧表，取首帧区域；任何环节对不上就整张返回
    try {
      cur.pos = mip.offset + mip.bytes;
      for (let m = 1; m < mipCount0; m += 1) {
        const h = await readMipHeader(cur, version);
        cur.pos = h.offset + h.bytes;
      }
      for (let i = 1; i < imageCount; i += 1) {
        const mc = await cur.i32();
        if (mc < 1 || mc > 64) throw new SceneError('sprite-skip');
        for (let m = 0; m < mc; m += 1) {
          const h = await readMipHeader(cur, version);
          cur.pos = h.offset + h.bytes;
        }
      }
      const texsVersion = await cur.magic('TEXS');
      const frames = await cur.i32();
      if (texsVersion >= 3) {
        await cur.i32(); // gifWidth
        await cur.i32(); // gifHeight
      }
      if (frames >= 1 && frames <= 100000) {
        await cur.i32(); // imageId
        await cur.f32(); // frametime
        const fx = await cur.f32();
        const fy = await cur.f32();
        const fw = await cur.f32();
        const fwy = await cur.f32();
        const fhx = await cur.f32();
        const fh2 = await cur.f32();
        // 帧矩形可能带 90 度旋转（宽高落在 widthY / heightX 上）
        const w = Math.round(Math.abs(fw) > 0 ? Math.abs(fw) : Math.abs(fhx));
        const h = Math.round(Math.abs(fh2) > 0 ? Math.abs(fh2) : Math.abs(fwy));
        const x = Math.round(fx);
        const y = Math.round(fy);
        if (w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= mip.width && y + h <= mip.height) {
          crop = { x, y, w, h };
          width = w;
          height = h;
        }
      }
    } catch {
      crop = null;
    }
  }
  return { version, format, flags, texW, texH, imgW, imgH, freeImage, mip, crop, video: isVideo, width, height };
}

function sniffImageMime(b: Buffer): SceneTextureMime | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 4 && b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return null;
}

async function decodeTex(
  fh: FileHandle,
  meta: TexMeta,
): Promise<{ mime: SceneTextureMime; bytes: Buffer }> {
  const { mip } = meta;
  if (meta.video) throw new SceneError('tex-video');
  let data = await fh.read(mip.offset, mip.bytes);
  if (mip.lz4) data = lz4BlockDecompress(data, mip.decompressed);

  if (meta.version >= 3 && meta.freeImage !== -1) {
    const mime = sniffImageMime(data);
    if (!mime) throw new SceneError(`embedded-unknown-${meta.freeImage}`);
    return { mime, bytes: data };
  }

  const w = mip.width;
  const h = mip.height;
  if (w <= 0 || h <= 0 || w * h > MAX_TEX_PIXELS) throw new SceneError('tex-size');
  let rgba: Buffer;
  switch (meta.format) {
    case TEX_RGBA8888: {
      if (data.length < w * h * 4) throw new SceneError('pixels-short');
      rgba = data.length === w * h * 4 ? data : data.subarray(0, w * h * 4);
      break;
    }
    case TEX_DXT1:
    case TEX_DXT3:
    case TEX_DXT5: {
      const kind = meta.format === TEX_DXT1 ? 1 : meta.format === TEX_DXT3 ? 3 : 5;
      const need = Math.ceil(w / 4) * Math.ceil(h / 4) * (kind === 1 ? 8 : 16);
      if (data.length < need) throw new SceneError('pixels-short');
      rgba = decodeDxt(data, w, h, kind);
      break;
    }
    case TEX_RG88: {
      // 两通道：R 作亮度，G 作 alpha（WE 里 RG88 多用于带遮罩的灰度图 / 法线），展开成 (r, r, r, g)
      if (data.length < w * h * 2) throw new SceneError('pixels-short');
      rgba = Buffer.allocUnsafe(w * h * 4);
      for (let i = 0, o = 0; i < w * h; i += 1, o += 4) {
        const r = data[i * 2];
        rgba[o] = r;
        rgba[o + 1] = r;
        rgba[o + 2] = r;
        rgba[o + 3] = data[i * 2 + 1];
      }
      break;
    }
    case TEX_R8: {
      // 单通道灰度（遮罩 / 光泽图），展开成不透明灰度 (v, v, v, 255)
      if (data.length < w * h) throw new SceneError('pixels-short');
      rgba = Buffer.allocUnsafe(w * h * 4);
      for (let i = 0, o = 0; i < w * h; i += 1, o += 4) {
        const v = data[i];
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
      break;
    }
    default:
      throw new SceneError(`format-${meta.format}`);
  }

  // 裁掉 2 的幂补边（左上角起），精灵图只取首帧区域
  const cx = meta.crop ? meta.crop.x : 0;
  const cy = meta.crop ? meta.crop.y : 0;
  const cw = Math.min(meta.crop ? meta.crop.w : meta.imgW, w - cx);
  const ch = Math.min(meta.crop ? meta.crop.h : meta.imgH, h - cy);
  if (cw <= 0 || ch <= 0) throw new SceneError('tex-size');
  if (cx === 0 && cy === 0 && cw === w && ch === h) {
    return { mime: 'image/png', bytes: encodePngRgba(rgba, w, h) };
  }
  const cropped = Buffer.allocUnsafe(cw * ch * 4);
  for (let y = 0; y < ch; y += 1) {
    rgba.copy(cropped, y * cw * 4, ((cy + y) * w + cx) * 4, ((cy + y) * w + cx + cw) * 4);
  }
  return { mime: 'image/png', bytes: encodePngRgba(cropped, cw, ch) };
}

// ───────────────────────── 场景解析 ─────────────────────────

interface Xform {
  x: number;
  y: number;
  sx: number;
  sy: number;
  /** WE 的角度：弧度，逆时针为正（y 向上坐标系） */
  rot: number;
  visible: boolean;
}

export class WallpaperScene {
  /** 诊断：最近一次 texture() 调用的贴图信息与失败原因 */
  diag: SceneTextureDiag | null = null;

  private recipeCache: SceneRecipe | null | undefined;
  private texNames: string[] = [];

  private constructor(
    private readonly source: SceneSource,
    private readonly entry: string,
  ) {}

  /**
   * projectRoot 是壁纸目录；场景可能是打包的 scene.pkg，也可能是未打包的散文件。
   * entry 是入口 json 文件名；不传时读 project.json 的 file 字段，缺省才用 scene.json。
   */
  static async open(projectRoot: string, entry?: string): Promise<WallpaperScene | null> {
    try {
      const root = path.resolve(projectRoot);
      let want = entry;
      if (!want) {
        try {
          const project = parseJson(await fs.promises.readFile(path.join(root, 'project.json')));
          const file = isRecord(project) ? unwrap(project.file) : null;
          if (typeof file === 'string' && /\.json$/i.test(file)) want = file;
        } catch {
          // 没有 / 读不出 project.json：用默认入口
        }
      }

      let source: SceneSource | null = null;
      for (const pkgName of ['scene.pkg', 'scene.pak']) {
        const pkgPath = path.join(root, pkgName);
        if (fs.existsSync(pkgPath)) {
          source = await PkgSource.open(pkgPath);
          if (source) break;
        }
      }
      if (!source) source = new DirSource(root);

      let chosen: string | null = null;
      for (const cand of [want, 'scene.json']) {
        if (cand && source.has(cand)) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        await source.close();
        return null;
      }
      return new WallpaperScene(source, chosen);
    } catch {
      return null;
    }
  }

  async recipe(): Promise<SceneRecipe | null> {
    if (this.recipeCache === undefined) {
      try {
        this.recipeCache = await this.buildRecipe();
      } catch {
        this.recipeCache = null;
      }
    }
    return this.recipeCache;
  }

  async texture(index: number): Promise<{ mime: SceneTextureMime; bytes: Buffer } | null> {
    this.diag = null;
    const recipe = await this.recipe();
    if (!recipe || !Number.isInteger(index) || index < 0 || index >= this.texNames.length) return null;
    const file = `materials/${this.texNames[index]}.tex`;
    let fh: FileHandle | null = null;
    let meta: TexMeta | null = null;
    try {
      fh = await this.source.open(file);
      if (!fh) throw new SceneError('tex-missing');
      meta = await parseTexMeta(fh);
      const result = await decodeTex(fh, meta);
      this.diag = { version: meta.version, format: meta.format, freeImage: meta.freeImage, flags: meta.flags };
      return result;
    } catch (err) {
      this.diag = {
        version: meta?.version ?? 0,
        format: meta?.format ?? -1,
        freeImage: meta?.freeImage ?? -1,
        flags: meta?.flags ?? 0,
        error: err instanceof SceneError ? err.code : 'decode-error',
      };
      return null;
    } finally {
      await fh?.close();
    }
  }

  async close(): Promise<void> {
    await this.source.close();
  }

  // ── 内部 ──

  private async readJson(name: string): Promise<unknown | null> {
    try {
      const buf = await this.source.readAll(name, MAX_JSON_BYTES);
      return buf ? parseJson(buf) : null;
    } catch {
      return null;
    }
  }

  /** 贴图尺寸只读头部，不解码像素。读不出来 = 这一层跳过。 */
  private async metaFor(name: string): Promise<TexMeta | null> {
    const file = `materials/${name}.tex`;
    let fh: FileHandle | null = null;
    try {
      fh = await this.source.open(file);
      if (!fh) return null;
      return await parseTexMeta(fh);
    } catch {
      return null;
    } finally {
      await fh?.close();
    }
  }

  private async buildRecipe(): Promise<SceneRecipe | null> {
    const scene = await this.readJson(this.entry);
    if (!isRecord(scene) || !Array.isArray(scene.objects)) return null;
    const general = isRecord(scene.general) ? scene.general : {};

    const cc = numList(general.clearcolor);
    const clearColor: [number, number, number] =
      cc && cc.length >= 3 ? [cc[0], cc[1], cc[2]] : [0, 0, 0];

    let sceneW = 0;
    let sceneH = 0;
    const proj = unwrap(general.orthogonalprojection);
    if (isRecord(proj)) {
      sceneW = numOf(proj.width, 0);
      sceneH = numOf(proj.height, 0);
    }

    const objects = scene.objects.filter(isRecord);
    const byId = new Map<number, Record<string, unknown>>();
    for (const o of objects) {
      const id = numOf(o.id, NaN);
      if (Number.isFinite(id)) byId.set(id, o);
    }

    // 世界变换：子对象坐标相对父对象；支持多层，深度有限
    const xformCache = new Map<Record<string, unknown>, Xform>();
    const xformOf = (o: Record<string, unknown>, depth: number): Xform => {
      const hit = xformCache.get(o);
      if (hit) return hit;
      const origin = vec3(o.origin, [0, 0, 0]);
      const scale = vec3(o.scale, [1, 1, 1]);
      const angles = vec3(o.angles, [0, 0, 0]);
      let xf: Xform = {
        x: origin[0],
        y: origin[1],
        sx: scale[0],
        sy: scale[1],
        rot: angles[2],
        visible: boolOf(o.visible, true),
      };
      const parentId = o.parent === undefined || o.parent === null ? NaN : numOf(o.parent, NaN);
      const parent = Number.isFinite(parentId) ? byId.get(parentId) : undefined;
      if (parent && parent !== o && depth < 8) {
        const p = xformOf(parent, depth + 1);
        const lx = origin[0] * p.sx;
        const ly = origin[1] * p.sy;
        const cos = Math.cos(p.rot);
        const sin = Math.sin(p.rot);
        xf = {
          x: p.x + lx * cos - ly * sin,
          y: p.y + lx * sin + ly * cos,
          sx: p.sx * scale[0],
          sy: p.sy * scale[1],
          rot: p.rot + angles[2],
          visible: xf.visible && p.visible,
        };
      }
      xformCache.set(o, xf);
      return xf;
    };

    interface Raw {
      texName: string;
      meta: TexMeta;
      xf: Xform;
      size: [number, number] | null;
      alpha: number;
      additive: boolean;
    }
    const raws: Raw[] = [];
    const metaByName = new Map<string, TexMeta | null>();

    for (const o of objects) {
      const imageRef = unwrap(o.image);
      if (typeof imageRef !== 'string' || !imageRef) continue; // 粒子 / 3D / 声音 / 文字 / 灯光 ...
      const xf = xformOf(o, 0);
      if (!xf.visible) continue;

      const model = await this.readJson(imageRef);
      if (!isRecord(model)) continue;
      if (boolOf(model.fullscreen, false) || boolOf(model.passthrough, false)) continue; // 特效用的全屏层
      const matRef = typeof model.material === 'string' ? model.material : null;
      if (!matRef) continue;
      const material = await this.readJson(matRef);
      if (!isRecord(material) || !Array.isArray(material.passes) || !isRecord(material.passes[0])) continue;
      const pass0 = material.passes[0];
      const texList = Array.isArray(pass0.textures) ? pass0.textures : [];
      const texName = typeof texList[0] === 'string' ? texList[0] : '';
      if (!texName || texName.startsWith('_rt_')) continue;

      let meta = metaByName.get(texName);
      if (meta === undefined) {
        meta = await this.metaFor(texName);
        metaByName.set(texName, meta);
      }
      if (!meta) continue;

      const sz = numList(o.size);
      const size: [number, number] | null = sz && sz.length >= 2 && sz[0] > 0 && sz[1] > 0 ? [sz[0], sz[1]] : null;
      const blending = typeof pass0.blending === 'string' ? pass0.blending.toLowerCase() : '';
      raws.push({
        texName,
        meta,
        xf,
        size,
        alpha: Math.min(1, Math.max(0, numOf(o.alpha, 1))),
        additive: blending === 'additive',
      });
    }

    if (sceneW <= 0 || sceneH <= 0) {
      // 缺少场景尺寸：用最大图层的绘制尺寸推断
      for (const r of raws) {
        const w = Math.abs((r.size ? r.size[0] : r.meta.width) * r.xf.sx);
        const h = Math.abs((r.size ? r.size[1] : r.meta.height) * r.xf.sy);
        sceneW = Math.max(sceneW, w);
        sceneH = Math.max(sceneH, h);
      }
      sceneW = Math.round(sceneW);
      sceneH = Math.round(sceneH);
    }
    if (sceneW <= 0 || sceneH <= 0 || raws.length === 0) return null;

    const textures: SceneTexture[] = [];
    const texIndex = new Map<string, number>();
    const layers: SceneLayer[] = [];
    for (const r of raws) {
      let ti = texIndex.get(r.texName);
      if (ti === undefined) {
        ti = textures.length;
        texIndex.set(r.texName, ti);
        textures.push(
          r.meta.video
            ? { name: r.texName, width: r.meta.width, height: r.meta.height, video: true }
            : { name: r.texName, width: r.meta.width, height: r.meta.height },
        );
      }
      const baseW = r.size ? r.size[0] : r.meta.width;
      const baseH = r.size ? r.size[1] : r.meta.height;
      layers.push({
        tex: ti,
        x: r.xf.x,
        y: sceneH - r.xf.y,
        width: baseW * r.xf.sx,
        height: baseH * r.xf.sy,
        rotation: -r.xf.rot,
        alpha: r.alpha,
        additive: r.additive,
      });
    }
    this.texNames = textures.map((t) => t.name);
    return { width: sceneW, height: sceneH, clearColor, layers, textures };
  }
}
