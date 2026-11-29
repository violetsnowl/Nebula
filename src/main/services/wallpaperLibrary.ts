import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { execFile } from 'node:child_process';
import { WEB_WALLPAPER_CSP, buildMuteShim, buildWebShim, injectWebShimBytes, webUserProperties } from './wallpaperWebShim';
import { WallpaperScene, type SceneRecipe } from './wallpaperScene';
import type { WallpaperEngineLive } from './wallpaperEngineLive';

const APP_ID = '431960';
const MAX_PROJECT_JSON = 1024 * 1024;
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.m4v', '.mov']);
const SAFE_EXT = new Set([...IMAGE_EXT, ...VIDEO_EXT]);
const SCENE_EXT = new Set(['.pkg', '.pak']);
const SCENE_JSON_EXT = new Set(['.json']);
const WEB_ENTRY_EXT = new Set(['.html', '.htm']);
const CACHE_TTL_MS = 30 * 1000;
/** 网格预览小片（渲染进程录的低分辨率 webm）的体积上限。 */
const MAX_CLIP_BYTES = 24 * 1024 * 1024;
/** moov 盒子读取上限：再长的 4K 视频索引也就几 MB。 */
const MAX_MOOV_BYTES = 32 * 1024 * 1024;

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/**
 * 视频编码（MP4 / MOV 读首个视频轨的样本描述，WebM 记作 webm）。
 * Chromium 能解：h264 / vp8 / vp9 / av1 / webm；hevc 看显卡硬解，由渲染进程用 MediaSource.isTypeSupported 判；
 * 其余（mpeg4 Part 2、ProRes、MJPEG、加密轨等）放不了。'' = 没读出来，按能放处理，交给播放时兜底。
 */
export type VideoCodec = 'h264' | 'hevc' | 'vp8' | 'vp9' | 'av1' | 'webm' | 'mpeg4' | 'other' | '';

const CODEC_LABEL: Record<string, string> = {
  mpeg4: 'MPEG-4 Part 2',
  other: '这种编码',
};

export function codecSupported(codec: VideoCodec): boolean {
  return codec !== 'mpeg4' && codec !== 'other';
}

export interface WallpaperItem {
  id: string;
  title: string;
  /** project.json 的 type（video / image / scene / web / application）；预设条目为 preset，读不出为 unknown。 */
  projectType: string;
  mediaType: 'video' | 'image' | '';
  /** 能设为背景：有媒体文件且编码 Chromium 能解（hevc 另由渲染进程按硬解能力判），或是网页壁纸。 */
  playable: boolean;
  /** 视频编码；非视频为 ''。 */
  videoCodec: VideoCodec;
  previewOnly: boolean;
  hasPreview: boolean;
  /** 已缓存网格用的低分辨率预览小片。 */
  hasClip: boolean;
  source: string;
  workshopId: string;
  /** 预设接到了本机的原壁纸时，原壁纸的标题；否则 ''。 */
  presetOf: string;
  /** 场景壁纸能交给本机 Wallpaper Engine 实时运行（找到了 WE 程序；签名在启动时核对）。 */
  live: boolean;
}

interface Record_ {
  id: string;
  projectRoot: string;
  /** 预设接到原壁纸后，画面文件所在的原壁纸目录（媒体 / 场景 / 网页都从这里取）。 */
  baseRoot?: string;
  media: string;
  preview: string;
  /** 场景入口：scene.pkg，或未打包场景的入口 json。 */
  scenePackage: string;
  /** 网页壁纸入口 html。 */
  webEntry: string;
  videoCodec: VideoCodec;
  /** 预览小片的版本号（随原视频大小 / 修改时间变），原视频换了旧小片自动作废。 */
  clipVersion: string;
  /** 预设指向的原壁纸创意工坊 id。 */
  dependency: string;
  /** 预设里存的参数值（网页壁纸的用户属性）。 */
  presetValues: Record<string, unknown> | null;
  /** 场景静帧的版本号（随场景包大小 / 修改时间变）。 */
  stillVersion?: string;
}

function normalizePath(value: string): string {
  const raw = String(value || '').trim().replace(/^"|"$/g, '');
  try {
    return raw ? path.resolve(raw) : '';
  } catch {
    return '';
  }
}

function pathKey(value: string): string {
  return normalizePath(value).replace(/[\\/]+$/, '').toLowerCase();
}

function opaqueId(value: string): string {
  return crypto.createHash('sha256').update(pathKey(value)).digest('hex').slice(0, 16);
}

function sanitizeText(value: unknown, fallback: string): string {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return text || fallback;
}

async function statSafe(target: string) {
  try {
    return await fs.promises.stat(target);
  } catch {
    return null;
  }
}

async function isDirectory(target: string): Promise<boolean> {
  const stat = await statSafe(target);
  return !!(stat && stat.isDirectory());
}

function knownContainers(root: string): Array<{ dir: string; source: 'workshop' | 'local' | 'builtin' }> {
  const projects = path.join(root, 'steamapps', 'common', 'wallpaper_engine', 'projects');
  return [
    { dir: path.join(root, 'steamapps', 'workshop', 'content', APP_ID), source: 'workshop' },
    { dir: path.join(projects, 'myprojects'), source: 'local' },
    // Wallpaper Engine 自带的壁纸（场景是未打包的散文件）
    { dir: path.join(projects, 'defaultprojects'), source: 'builtin' },
  ];
}

async function directProjectDirs(container: string): Promise<string[]> {
  let entries: fs.Dirent[] = [];
  try {
    entries = await fs.promises.readdir(container, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const root = path.join(container, entry.name);
    if ((await statSafe(path.join(root, 'project.json')))?.isFile()) out.push(root);
  }
  return out;
}

function execFileText(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', windowsHide: true, timeout: 2500, maxBuffer: 256 * 1024 },
      (error, stdout) => resolve(error ? '' : String(stdout || '')),
    );
  });
}

async function registrySteamRoots(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  const queries = [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
  ];
  const roots = new Set<string>();
  for (const [key, value] of queries) {
    const output = await execFileText('reg.exe', ['query', key, '/v', value]);
    const m = output.match(new RegExp(`${value}\\s+REG_\\w+\\s+(.+)$`, 'mi'));
    if (!m) continue;
    let found = normalizePath(m[1]!.replace(/\//g, path.sep));
    if (/steam\.exe$/i.test(found)) found = path.dirname(found);
    if (found) roots.add(found);
  }
  return [...roots];
}

async function readLibraryFolders(steamRoot: string): Promise<string[]> {
  const roots = new Set<string>([normalizePath(steamRoot)]);
  for (const file of [
    path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'),
    path.join(steamRoot, 'config', 'libraryfolders.vdf'),
  ]) {
    try {
      const text = (await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
      for (const match of text.matchAll(/"path"\s+"([^"]+)"/gi)) {
        const found = normalizePath(match[1]!.replace(/\\\\/g, '\\'));
        if (found) roots.add(found);
      }
    } catch {
      /* ignore */
    }
  }
  return [...roots];
}

async function discoverSteamRoots(): Promise<string[]> {
  const candidates = new Set<string>([
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Steam') : '',
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Steam') : '',
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'D:\\Steam',
    'D:\\SteamLibrary',
    'E:\\Steam',
    'E:\\SteamLibrary',
  ].filter(Boolean).map(normalizePath));
  for (const root of await registrySteamRoots()) candidates.add(root);
  const libraries = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || !(await isDirectory(candidate))) continue;
    for (const library of await readLibraryFolders(candidate)) {
      if (await isDirectory(library)) libraries.add(library);
    }
  }
  return [...libraries];
}

function extAllowed(file: string, set: Set<string>): boolean {
  return set.has(path.extname(file).toLowerCase());
}

async function resolveProjectFile(root: string, value: string, allowed: Set<string>): Promise<string> {
  const raw = String(value || '').trim().replace(/\//g, path.sep);
  if (!raw || path.isAbsolute(raw) || /^[a-z]:/i.test(raw) || raw.includes(':')) return '';
  const target = path.resolve(root, raw);
  if (path.relative(root, target).startsWith('..' + path.sep) || path.relative(root, target) === '..') return '';
  if (!extAllowed(target, allowed)) return '';
  try {
    const stat = await fs.promises.stat(target);
    return stat.isFile() ? target : '';
  } catch {
    return '';
  }
}

async function firstProjectFile(root: string, values: string[], allowed: Set<string>): Promise<string> {
  for (const value of values) {
    const target = await resolveProjectFile(root, value, allowed);
    if (target) return target;
  }
  return '';
}

async function readProjectManifest(root: string): Promise<Record<string, any> | null> {
  const file = path.join(root, 'project.json');
  const stat = await statSafe(file);
  if (!stat || !stat.isFile() || stat.size <= 0 || stat.size > MAX_PROJECT_JSON) return null;
  try {
    const value = JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/* ---------- 视频编码探测（只读盒子头，不解码） ---------- */

const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function fourccCodec(fourcc: string): VideoCodec {
  switch (fourcc) {
    case 'avc1':
    case 'avc3':
      return 'h264';
    case 'hvc1':
    case 'hev1':
      return 'hevc';
    case 'vp08':
      return 'vp8';
    case 'vp09':
      return 'vp9';
    case 'av01':
      return 'av1';
    case 'mp4v':
      return 'mpeg4';
    default:
      return 'other';
  }
}

/** 在 moov 盒子里找首个视频轨（hdlr = vide）的样本描述 fourcc。 */
export function videoFourccFromMoov(moov: Buffer): string {
  let found = '';
  const walk = (start: number, end: number, inVideoTrak: boolean): void => {
    let p = start;
    while (p + 8 <= end && !found) {
      let size = moov.readUInt32BE(p);
      const type = moov.toString('latin1', p + 4, p + 8);
      let header = 8;
      if (size === 1) {
        if (p + 16 > end) return;
        size = Number(moov.readBigUInt64BE(p + 8));
        header = 16;
      } else if (size === 0) {
        size = end - p;
      }
      if (size < header || p + size > end) return;
      const body = p + header;
      const boxEnd = p + size;
      if (type === 'trak') {
        // 先看这条轨是不是视频轨（mdia/hdlr 的 handler_type），再进去找 stsd
        walk(body, boxEnd, trakIsVideo(body, boxEnd));
      } else if (CONTAINER_BOXES.has(type)) {
        walk(body, boxEnd, inVideoTrak);
      } else if (type === 'stsd' && inVideoTrak) {
        // version/flags 4 + entry_count 4，随后第一条样本描述：size 4 + fourcc 4
        if (body + 16 <= boxEnd) found = moov.toString('latin1', body + 12, body + 16);
      }
      p = boxEnd;
    }
  };
  const trakIsVideo = (start: number, end: number): boolean => {
    const idx = moov.indexOf('hdlr', start, 'latin1');
    if (idx < 0 || idx >= end) return false;
    // 'hdlr' 之后：version/flags 4 + pre_defined 4 + handler_type 4
    return moov.toString('latin1', idx + 12, idx + 16) === 'vide';
  };
  walk(0, moov.length, false);
  return found;
}

/** 读 MP4 / MOV 顶层盒子，定位 moov（常在文件末尾，只跳读盒子头），返回视频编码。 */
export async function probeVideoCodec(file: string): Promise<VideoCodec> {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.webm') return 'webm';
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(file, 'r');
    const { size: fileSize } = await fh.stat();
    const head = Buffer.alloc(16);
    let p = 0;
    for (let guard = 0; guard < 64 && p + 8 <= fileSize; guard++) {
      const { bytesRead } = await fh.read(head, 0, 16, p);
      if (bytesRead < 8) break;
      let size = head.readUInt32BE(0);
      const type = head.toString('latin1', 4, 8);
      let header = 8;
      if (size === 1) {
        if (bytesRead < 16) break;
        size = Number(head.readBigUInt64BE(8));
        header = 16;
      } else if (size === 0) {
        size = fileSize - p;
      }
      if (size < header) break;
      if (type === 'moov') {
        const bodyLen = Math.min(size - header, MAX_MOOV_BYTES);
        const moov = Buffer.alloc(bodyLen);
        await fh.read(moov, 0, bodyLen, p + header);
        const fourcc = videoFourccFromMoov(moov);
        return fourcc ? fourccCodec(fourcc) : '';
      }
      p += size;
    }
    return '';
  } catch {
    return '';
  } finally {
    await fh?.close().catch(() => {});
  }
}

/* ---------- 索引 ---------- */

async function indexProject(
  root: string,
  source: string,
  codecOf: (file: string, stat: fs.Stats) => Promise<VideoCodec>,
): Promise<{ item: WallpaperItem; record: Record_ } | null> {
  const project = await readProjectManifest(root);
  if (!project) return null;
  let projectType = String(project.type || '').trim().toLowerCase();
  const fileField = String(project.file || '');
  const directExt = path.extname(fileField).toLowerCase();
  // 预设：只带一组参数、指向另一个创意工坊条目（dependency），自身没有画面；扫描完再按 dependency 接到原壁纸上
  const dependency = /^\d{5,32}$/.test(String(project.dependency ?? '')) ? String(project.dependency) : '';
  if (!projectType && dependency) projectType = 'preset';
  // 没写 type、入口是 .json 的（WE 自带的 audiophile / techno）按场景处理；入口是 .html 的按网页
  if (!projectType && directExt === '.json') projectType = 'scene';
  if (!projectType && (directExt === '.html' || directExt === '.htm')) projectType = 'web';
  if (!projectType && directExt === '.exe') projectType = 'application';
  const inferredMedia = VIDEO_EXT.has(directExt) ? 'video' : IMAGE_EXT.has(directExt) ? 'image' : '';
  const allowDirect = projectType === 'video' || projectType === 'image' || (!projectType && !!inferredMedia);
  const media = allowDirect ? await firstProjectFile(root, [fileField], SAFE_EXT) : '';
  // 场景：打包的 scene.pkg，或未打包的散文件（入口 json 直接在目录里）
  const scenePackage =
    projectType === 'scene'
      ? (await firstProjectFile(root, ['scene.pkg', 'scene.pak'], SCENE_EXT)) ||
        (await firstProjectFile(root, [fileField || 'scene.json'], SCENE_JSON_EXT))
      : '';
  const webEntry = projectType === 'web' ? await firstProjectFile(root, [fileField || 'index.html'], WEB_ENTRY_EXT) : '';
  const preview = await firstProjectFile(
    root,
    [project.preview, project.cover, 'preview.jpg', 'preview.jpeg', 'preview.png', 'preview.webp', 'cover.jpg', 'cover.png'],
    IMAGE_EXT,
  );
  if (!media && !preview && !scenePackage && !webEntry) return null;
  const mediaExt = path.extname(media).toLowerCase();
  const mediaType: 'video' | 'image' | '' = VIDEO_EXT.has(mediaExt) ? 'video' : IMAGE_EXT.has(mediaExt) ? 'image' : '';
  let videoCodec: VideoCodec = '';
  let clipVersion = '';
  if (mediaType === 'video') {
    const stat = await statSafe(media);
    if (stat) {
      videoCodec = await codecOf(media, stat);
      clipVersion = crypto.createHash('sha1').update(`${stat.size}:${Math.round(stat.mtimeMs)}`).digest('hex').slice(0, 8);
    }
  }
  let stillVersion = '';
  if (scenePackage) {
    const stat = await statSafe(scenePackage);
    if (stat) stillVersion = crypto.createHash('sha1').update(`${stat.size}:${Math.round(stat.mtimeMs)}`).digest('hex').slice(0, 8);
  }
  const id = opaqueId(root);
  const workshopId =
    /^\d{5,32}$/.test(String(project.workshopid ?? project.workshopId ?? project.publishedfileid ?? '')) ||
    /^\d{5,32}$/.test(path.basename(root))
      ? String(project.workshopid ?? project.workshopId ?? project.publishedfileid ?? path.basename(root))
      : '';
  return {
    item: {
      id,
      title: sanitizeText(project.title, path.basename(root)),
      projectType: projectType || mediaType || 'unknown',
      mediaType,
      // 能设为背景：媒体文件编码可解，或是有入口的网页壁纸，或是能做静帧的场景
      playable: (!!media && (mediaType !== 'video' || codecSupported(videoCodec))) || !!webEntry || !!scenePackage,
      videoCodec,
      previewOnly: !media && !scenePackage && !webEntry,
      hasPreview: !!preview,
      hasClip: false,
      source,
      workshopId,
      presetOf: '',
      live: false,
    },
    record: {
      id,
      projectRoot: root,
      media,
      preview,
      scenePackage,
      webEntry,
      videoCodec,
      clipVersion,
      dependency,
      presetValues: dependency && project.preset && typeof project.preset === 'object' ? (project.preset as Record<string, unknown>) : null,
      stillVersion,
    },
  };
}

/**
 * 预设接到原壁纸上：原壁纸在本机时，预设用原壁纸的画面（视频 / 场景 / 网页），标题和预览图用预设自己的，
 * 网页壁纸另把预设里的参数值交给壁纸（见 webProperties）。原壁纸不在本机的保持「预设」。
 */
export function linkPresets(items: WallpaperItem[], index: Map<string, Record_>): void {
  const byWorkshop = new Map<string, WallpaperItem>();
  for (const item of items) if (item.workshopId && item.projectType !== 'preset') byWorkshop.set(item.workshopId, item);
  for (const item of items) {
    if (item.projectType !== 'preset') continue;
    const record = index.get(item.id);
    const base = record?.dependency ? byWorkshop.get(record.dependency) : undefined;
    const baseRecord = base ? index.get(base.id) : undefined;
    if (!record || !base || !baseRecord) continue;
    record.baseRoot = baseRecord.projectRoot;
    record.media = baseRecord.media;
    record.scenePackage = baseRecord.scenePackage;
    record.webEntry = baseRecord.webEntry;
    record.videoCodec = baseRecord.videoCodec;
    record.clipVersion = baseRecord.clipVersion;
    record.stillVersion = baseRecord.stillVersion;
    item.projectType = base.projectType;
    item.mediaType = base.mediaType;
    item.videoCodec = base.videoCodec;
    item.playable = base.playable;
    item.previewOnly = base.previewOnly;
    item.presetOf = base.title;
    if (!item.hasPreview && base.hasPreview) {
      item.hasPreview = true;
      record.preview = baseRecord.preview;
    }
  }
}

export type WallpaperSetResult =
  | { url: string; type: 'video' | 'image' }
  /** 网页壁纸：url 是 wpweb://<id>/<入口>，preview 是取色用的预览图。 */
  | { url: string; type: 'web'; preview: string }
  /** 场景壁纸还没有静帧：渲染进程按 sceneRecipe 合成、saveStill 存下后再设一次（之后返回 image）。 */
  | { needsStill: true }
  /** 场景壁纸交给本机 WE 实时运行：sourceId 是 WE 窗口的桌面采集来源，渲染进程采集它当视频背景。 */
  | { url: string; type: 'live'; sourceId: string; width: number; height: number; preview: string }
  | { unsupported: true; reason: string };

/** 网页壁纸能用到的文件类型（其余一律 404）。 */
const WEB_MIME: Record<string, string> = {
  ...MIME,
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.frag': 'text/plain; charset=utf-8',
  '.vert': 'text/plain; charset=utf-8',
  '.obj': 'text/plain; charset=utf-8',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.atlas': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

function rangeResponse(
  request: Request,
  file: string,
  size: number,
  headers: Record<string, string>,
): Response {
  const m = /^bytes=(\d*)-(\d*)$/i.exec((request.headers.get('range') ?? '').trim());
  let start = 0;
  let end = Math.max(0, size - 1);
  let partial = false;
  if (m && (m[1] || m[2])) {
    partial = true;
    if (m[1]) {
      start = Math.max(0, Number(m[1]));
      if (m[2]) end = Math.min(size - 1, Number(m[2]));
    } else {
      // bytes=-N：最后 N 个字节
      start = Math.max(0, size - Number(m[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
  }
  const out: Record<string, string> = { ...headers, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' };
  if (partial) out['Content-Range'] = `bytes ${start}-${end}/${size}`;
  if (request.method === 'HEAD') return new Response(null, { status: partial ? 206 : 200, headers: out });
  const stream = fs.createReadStream(file, { start, end });
  return new Response(Readable.toWeb(stream) as ReadableStream, { status: partial ? 206 : 200, headers: out });
}

export class WallpaperLibrary {
  private index = new Map<string, Record_>();
  private snapshot: { at: number; items: WallpaperItem[] } | null = null;
  private scanning: Promise<WallpaperItem[]> | null = null;
  /** 编码探测结果按「路径 + 大小 + 修改时间」缓存，30 秒一次的重扫不重复读文件。 */
  private codecCache = new Map<string, { sig: string; codec: VideoCodec }>();
  readonly token = crypto.randomBytes(16).toString('hex');

  /** @param clipDir 网格预览小片的缓存目录（userData/wallpaper-previews）；不传则不缓存小片。 */
  /**
   * @param clipDir 网格预览小片的缓存目录（userData/wallpaper-previews）；不传则不缓存小片。
   * @param stillDir 场景静帧的缓存目录（userData/wallpaper-stills）；不传则场景壁纸不可用。
   */
  constructor(
    private readonly clipDir = '',
    private readonly stillDir = '',
    /** 场景壁纸实时运行（本机 WE）；不传则场景只有静帧。 */
    private readonly live: WallpaperEngineLive | null = null,
  ) {}

  /** 本机 wallpaper64.exe（扫描时找到）。 */
  private weExe = '';

  /** 关掉正在实时运行的场景（id 对得上才关）。 */
  async stopLive(id?: string): Promise<void> {
    await this.live?.stop(id ? String(id).toLowerCase() : undefined);
  }

  /** 正在合成静帧的场景（贴图请求连着来，开一次包复用；换场景或 60 秒不用就关）。 */
  private openScene: { id: string; scene: WallpaperScene; timer: ReturnType<typeof setTimeout> } | null = null;

  async list(): Promise<WallpaperItem[]> {
    if (this.snapshot && Date.now() - this.snapshot.at < CACHE_TTL_MS) return this.snapshot.items;
    // 并发调用（打开壁纸库 + 启动恢复）共用同一次扫描
    if (!this.scanning) this.scanning = this.scan().finally(() => (this.scanning = null));
    return this.scanning;
  }

  private async scan(): Promise<WallpaperItem[]> {
    const items: WallpaperItem[] = [];
    const index = new Map<string, Record_>();
    const seen = new Set<string>();
    const codecOf = async (file: string, stat: fs.Stats): Promise<VideoCodec> => {
      const sig = `${stat.size}:${stat.mtimeMs}`;
      const hit = this.codecCache.get(file);
      if (hit && hit.sig === sig) return hit.codec;
      const codec = await probeVideoCodec(file);
      this.codecCache.set(file, { sig, codec });
      return codec;
    };
    const clips = await this.existingClips();
    for (const root of await discoverSteamRoots()) {
      const exe = path.join(root, 'steamapps', 'common', 'wallpaper_engine', 'wallpaper64.exe');
      if (!this.weExe && (await statSafe(exe))?.isFile()) this.weExe = exe;
      for (const { dir: container, source } of knownContainers(root)) {
        if (!(await isDirectory(container)) || seen.has(pathKey(container))) continue;
        seen.add(pathKey(container));
        for (const projectRoot of await directProjectDirs(container)) {
          const indexed = await indexProject(projectRoot, source, codecOf);
          if (!indexed || index.has(indexed.item.id)) continue;
          const { item, record } = indexed;
          items.push(item);
          index.set(item.id, record);
        }
      }
    }
    linkPresets(items, index);
    for (const item of items) {
      const record = index.get(item.id)!;
      item.hasClip = item.playable && item.mediaType === 'video' && clips.has(this.clipName(record));
      item.live = !!record.scenePackage && !!this.live && !!this.weExe;
    }
    items.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    this.index = index;
    this.snapshot = { at: Date.now(), items };
    return items;
  }

  private record(id: string): Record_ | undefined {
    return this.index.get(String(id).toLowerCase());
  }

  /** 按 id 取记录；索引里没有（启动后还没扫过）就先扫一遍。 */
  private async ensureRecord(id: string): Promise<Record_ | undefined> {
    if (!this.record(id)) await this.list();
    return this.record(id);
  }

  resolveMedia(id: string, kind: 'media' | 'preview'): string {
    const record = this.record(id);
    if (!record) return '';
    const target = kind === 'media' ? record.media : record.preview;
    if (!target) return '';
    const resolved = normalizePath(target);
    // 文件必须在本壁纸目录里；预设的画面在原壁纸目录里
    const inside = [record.projectRoot, record.baseRoot].some((dir) => {
      if (!dir) return false;
      const rel = path.relative(normalizePath(dir), resolved);
      return !!rel && !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel);
    });
    if (!inside) return '';
    if (!extAllowed(resolved, SAFE_EXT)) return '';
    try {
      return fs.statSync(resolved).isFile() ? resolved : '';
    } catch {
      return '';
    }
  }

  /** 设为背景（也用于启动时按保存的 id 恢复：每次启动口令不同，地址要重新换）。 */
  async setBackground(id: string): Promise<WallpaperSetResult> {
    const record = await this.ensureRecord(id);
    if (!record) return { unsupported: true, reason: '找不到这张壁纸（可能已取消订阅或所在磁盘未连接）' };
    if (record.media) {
      const isVideo = extAllowed(record.media, VIDEO_EXT);
      if (isVideo && !codecSupported(record.videoCodec)) {
        return { unsupported: true, reason: `这个视频是 ${CODEC_LABEL[record.videoCodec] ?? '这种'} 编码，软件里放不了` };
      }
      return { url: `wallpaper://media/${record.id}?token=${this.token}`, type: isVideo ? 'video' : 'image' };
    }
    const site = this.webSite(record);
    if (site) {
      return {
        url: `wpweb://${record.id}/${site.entry.split('/').map(encodeURIComponent).join('/')}`,
        type: 'web',
        preview: record.preview ? this.resolveMediaUrl(record.id, 'preview') : '',
      };
    }
    if (record.scenePackage) {
      // 先交给本机 WE 实时运行；没装 WE、签名不对、启动失败都退回高清静帧
      if (this.live && this.weExe) {
        try {
          const s = await this.live.start(record.id, this.weExe, record.baseRoot || record.projectRoot, record.scenePackage);
          return {
            url: `welive://${record.id}`,
            type: 'live',
            sourceId: s.sourceId,
            width: s.width,
            height: s.height,
            preview: record.preview ? this.resolveMediaUrl(record.id, 'preview') : '',
          };
        } catch {
          /* 走静帧 */
        }
      }
      if (!this.stillDir || !record.stillVersion) return { unsupported: true, reason: '场景壁纸暂不支持' };
      const still = this.stillPath(record.id);
      if (still && (await statSafe(still))?.isFile()) return { url: this.resolveMediaUrl(record.id, 'still'), type: 'image' };
      return { needsStill: true };
    }
    return { unsupported: true, reason: '这类壁纸暂不支持' };
  }

  resolveMediaUrl(id: string, kind: 'media' | 'preview' | 'clip' | 'still'): string {
    return this.record(id) ? `wallpaper://${kind}/${id}?token=${this.token}` : '';
  }

  /* ---------- 场景静帧 ---------- */

  private stillPath(id: string): string {
    const record = this.record(id);
    if (!this.stillDir || !record?.stillVersion) return '';
    return path.join(this.stillDir, `${record.id}-${record.stillVersion}.jpg`);
  }

  private async scene(id: string): Promise<WallpaperScene | null> {
    if (this.openScene?.id === id) {
      clearTimeout(this.openScene.timer);
      this.openScene.timer = setTimeout(() => void this.closeScene(), 60_000);
      return this.openScene.scene;
    }
    await this.closeScene();
    const record = await this.ensureRecord(id);
    if (!record?.scenePackage) return null;
    const scene = await WallpaperScene.open(record.baseRoot || record.projectRoot);
    if (!scene) return null;
    this.openScene = { id: record.id, scene, timer: setTimeout(() => void this.closeScene(), 60_000) };
    return scene;
  }

  private async closeScene(): Promise<void> {
    const open = this.openScene;
    this.openScene = null;
    if (!open) return;
    clearTimeout(open.timer);
    await open.scene.close().catch(() => {});
  }

  /** 场景的合成配方 + 每张贴图的地址（视频贴图没有地址，合成时跳过）。 */
  async sceneRecipe(id: string): Promise<{ recipe: SceneRecipe; textureUrls: string[] } | null> {
    const scene = await this.scene(String(id).toLowerCase());
    const recipe = scene ? await scene.recipe() : null;
    if (!recipe) return null;
    const textureUrls = recipe.textures.map((t, n) =>
      t.video ? '' : `wallpaper://scenetex/${String(id).toLowerCase()}?token=${this.token}&n=${n}`,
    );
    return { recipe, textureUrls };
  }

  /** 保存渲染进程合成好的静帧（JPEG）；同一壁纸的旧版本一并删掉。 */
  async saveStill(id: string, data: Uint8Array): Promise<boolean> {
    const record = await this.ensureRecord(id);
    const target = record ? this.stillPath(record.id) : '';
    if (!record || !target) return false;
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    // JPEG 文件头 FF D8 FF；上限 40MB（8K 静帧也就十几 MB）
    if (bytes.length < 64 || bytes.length > 40 * 1024 * 1024 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return false;
    await fs.promises.mkdir(this.stillDir, { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, bytes);
    await fs.promises.rename(tmp, target);
    const name = path.basename(target);
    for (const other of await fs.promises.readdir(this.stillDir).catch(() => [] as string[])) {
      if (other !== name && other.startsWith(`${record.id}-`)) await fs.promises.rm(path.join(this.stillDir, other), { force: true });
    }
    return true;
  }

  /* ---------- 网格预览小片 ---------- */

  private clipName(record: Record_): string {
    return `${record.id}-${record.clipVersion}.webm`;
  }

  private async existingClips(): Promise<Set<string>> {
    if (!this.clipDir) return new Set();
    try {
      return new Set(await fs.promises.readdir(this.clipDir));
    } catch {
      return new Set();
    }
  }

  private clipPath(id: string): string {
    const record = this.record(id);
    if (!this.clipDir || !record || !record.clipVersion) return '';
    return path.join(this.clipDir, this.clipName(record));
  }

  /** 保存渲染进程录好的低分辨率预览小片（webm）；同一壁纸的旧版本一并删掉。 */
  async saveClip(id: string, data: Uint8Array): Promise<boolean> {
    const record = await this.ensureRecord(id);
    if (!this.clipDir || !record || !record.clipVersion || !extAllowed(record.media, VIDEO_EXT)) return false;
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    // WebM（EBML）文件头 1A 45 DF A3；体积有上限
    if (bytes.length < 64 || bytes.length > MAX_CLIP_BYTES || bytes.readUInt32BE(0) !== 0x1a45dfa3) return false;
    await fs.promises.mkdir(this.clipDir, { recursive: true });
    const name = this.clipName(record);
    const target = path.join(this.clipDir, name);
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, bytes);
    await fs.promises.rename(tmp, target);
    for (const other of await this.existingClips()) {
      if (other !== name && other.startsWith(`${record.id}-`)) await fs.promises.rm(path.join(this.clipDir, other), { force: true });
    }
    if (this.snapshot) {
      const item = this.snapshot.items.find((it) => it.id === record.id);
      if (item) item.hasClip = true;
    }
    return true;
  }

  /** wallpaper:// 协议处理：preview / media / clip + Range。 */
  async handle(request: Request): Promise<Response> {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    if (url.searchParams.get('token') !== this.token) return new Response('Not found', { status: 404 });
    const kind = ['media', 'preview', 'clip', 'still', 'scenetex'].includes(url.hostname) ? url.hostname : '';
    const id = decodeURIComponent(url.pathname.replace(/^\/+/, '')).toLowerCase();
    if (!kind || !/^[a-f0-9]{16}$/.test(id)) return new Response('Not found', { status: 404 });
    if (kind === 'scenetex') {
      // 场景贴图：现解码（原始像素转 PNG；内嵌的 JPEG / PNG 原样给）
      const n = Number(url.searchParams.get('n'));
      const scene = await this.scene(id);
      const tex = scene && Number.isInteger(n) ? await scene.texture(n) : null;
      if (!tex) return new Response('Not found', { status: 404 });
      return new Response(new Uint8Array(tex.bytes), {
        status: 200,
        headers: { 'Content-Type': tex.mime, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' },
      });
    }
    const file =
      kind === 'clip' ? this.clipPath(id) : kind === 'still' ? this.stillPath(id) : this.resolveMedia(id, kind as 'media' | 'preview');
    if (!file) return new Response('Not found', { status: 404 });
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    return rangeResponse(request, file, stat.size, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=300',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      // 页面（file://）用 crossOrigin 加载背景媒体才能在画布上取色；地址里的口令仍然把关
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    });
  }

  /* ---------- 网页壁纸 ---------- */

  /** 网页壁纸的文件根目录（预设取原壁纸目录）和入口的相对路径。 */
  private webSite(record: Record_): { root: string; entry: string } | null {
    if (!record.webEntry) return null;
    const root = normalizePath(record.baseRoot || record.projectRoot);
    const entry = path.relative(root, normalizePath(record.webEntry));
    if (!entry || entry.startsWith('..') || path.isAbsolute(entry)) return null;
    return { root, entry: entry.split(path.sep).join('/') };
  }

  /**
   * wpweb://<id>/<路径> 协议：把网页壁纸目录当成一个独立来源的小站点。
   * 每张壁纸是自己的来源（与软件页面、别的壁纸都不同源）；入口 html 注入 WE 接口替身；
   * 内容安全策略只许加载壁纸自己的文件（默认断网）。
   */
  async handleWeb(request: Request): Promise<Response> {
    const notFound = () => new Response('Not found', { status: 404 });
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return notFound();
    }
    const id = url.hostname.toLowerCase();
    if (!/^[a-f0-9]{16}$/.test(id)) return notFound();
    const record = await this.ensureRecord(id);
    const site = record ? this.webSite(record) : null;
    if (!record || !site) return notFound();
    let rel: string;
    try {
      rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || site.entry;
    } catch {
      return notFound();
    }
    const file = path.resolve(site.root, rel.replace(/\//g, path.sep));
    const inside = path.relative(site.root, file);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return notFound();
    const ext = path.extname(file).toLowerCase();
    const mime = WEB_MIME[ext];
    if (!mime) return notFound();
    const stat = await statSafe(file);
    if (!stat || !stat.isFile()) return notFound();
    const headers: Record<string, string> = {
      'Content-Type': mime,
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': WEB_WALLPAPER_CSP,
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.html' || ext === '.htm') {
      // 页面编码交给页面自己声明（meta / 嗅探），不强加 UTF-8；替身按原始字节注入
      headers['Content-Type'] = 'text/html';
      delete headers['X-Content-Type-Options'];
      let shim: string;
      if (normalizePath(file) === normalizePath(record.webEntry)) {
        const manifest = await readProjectManifest(site.root);
        shim = buildWebShim(webUserProperties(manifest?.general?.properties, record.presetValues));
      } else {
        // 壁纸里的其他页面（内嵌框架）：只注入静音
        shim = buildMuteShim();
      }
      const html = injectWebShimBytes(await fs.promises.readFile(file), shim);
      return new Response(request.method === 'HEAD' ? null : new Uint8Array(html), { status: 200, headers });
    }
    return rangeResponse(request, file, stat.size, headers);
  }
}
