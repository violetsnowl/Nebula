export interface BackgroundPreset {
  id: string;
  name: string;
  dynamic: boolean;
  layerClass: string;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'midnight', name: '午夜星空', dynamic: false, layerClass: 'bg-midnight' },
  { id: 'nebula', name: '星云', dynamic: false, layerClass: 'bg-nebula' },
  { id: 'sunset', name: '暮色', dynamic: false, layerClass: 'bg-sunset' },
  { id: 'aurora', name: '极光', dynamic: true, layerClass: 'bg-aurora' },
  { id: 'synthwave', name: '赛博', dynamic: true, layerClass: 'bg-synthwave' },
];

export type BackgroundSetting =
  | { type: 'preset'; id: string }
  | { type: 'image'; url: string }
  | { type: 'video'; url: string }
  /** 壁纸库的网页壁纸：url 是 wpweb://<id>/<入口>，在沙箱 iframe 里跑；preview 是取色用的预览图。 */
  | { type: 'web'; url: string; preview: string }
  /** 场景壁纸由本机 Wallpaper Engine 实时运行：url 是 welive://<id>，采集窗口来源 sourceId；preview 取色 / 失败兜底。 */
  | { type: 'live'; url: string; sourceId: string; width: number; height: number; preview: string }
  | { type: 'cover' };

/** 封面背景渲染模式（docs/project/ARCHITECTURE.md：共享类型，BackgroundLayer 从 lib 取）。 */
/** nebula = 环境光（默认）；blend = 雾中封面（环境光里多一层雾化的封面原图，NEBULA_UI_SYSTEM §4.3）。
 *  原图直铺 / 磨砂暗化 / 纯色纹理 / 仅取色 / 棱镜已于 2026-11-12 删除（不符合 §2 原则），存储里的旧值迁移到 nebula。 */
export type CoverBgMode = 'nebula' | 'blend';

const STORAGE_KEY = 'music-nebula.bg';

/** 壁纸库媒体的地址前缀（wallpaper://media/<id>?token=…，口令每次启动都换）；场景静帧是 wallpaper://still/<id>。 */
const WALLPAPER_MEDIA = 'wallpaper://media/';
const WALLPAPER_FILE = /^wallpaper:\/\/(media|still)\//;
/** 网页壁纸的地址前缀（wpweb://<id>/<入口>）。 */
const WALLPAPER_WEB = 'wpweb://';
/** 场景实时运行的标记地址（welive://<id>，不是真地址，重开时按 id 重新启动）。 */
const WALLPAPER_LIVE = 'welive://';

/** 背景是不是壁纸库里的壁纸：是则返回壁纸 id。 */
export function wallpaperIdOf(setting: BackgroundSetting): string {
  let rest = '';
  const file = (setting.type === 'image' || setting.type === 'video') && WALLPAPER_FILE.exec(setting.url);
  if (file) {
    rest = setting.url.slice(file[0].length);
  } else if (setting.type === 'web' && setting.url.startsWith(WALLPAPER_WEB)) {
    rest = setting.url.slice(WALLPAPER_WEB.length);
  } else if (setting.type === 'live' && setting.url.startsWith(WALLPAPER_LIVE)) {
    rest = setting.url.slice(WALLPAPER_LIVE.length);
  } else {
    return '';
  }
  const id = rest.split(/[?#/]/)[0] ?? '';
  return /^[a-f0-9]{16}$/i.test(id) ? id.toLowerCase() : '';
}

/** 读出保存的背景。壁纸库壁纸存的是不带口令的地址，要由 useBackground 按 id 向主进程重新换地址后再用。 */
export function loadBackground(): BackgroundSetting {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as BackgroundSetting;
      if (
        (s.type === 'image' || s.type === 'video') &&
        typeof s.url === 'string' &&
        (s.url.startsWith('data:') || wallpaperIdOf(s))
      ) {
        return s;
      }
      if (s.type === 'web' && typeof s.url === 'string' && wallpaperIdOf(s)) return { type: 'web', url: s.url, preview: '' };
      if (s.type === 'live' && typeof s.url === 'string' && wallpaperIdOf(s)) {
        return { type: 'live', url: s.url, sourceId: '', width: 0, height: 0, preview: '' };
      }
      if (s.type === 'cover') return s;
    }
  } catch {
    /* localStorage 不可用时忽略 */
  }
  // 默认：封面混合层；无歌单时由 App 回退到隐藏的午夜星空
  return { type: 'cover' };
}

export function saveBackground(setting: BackgroundSetting): void {
  try {
    // 壁纸库壁纸：只存 id（去掉本次启动的口令），下次启动重新换地址
    const wallpaperId = wallpaperIdOf(setting);
    if (wallpaperId && (setting.type === 'image' || setting.type === 'video')) {
      const prefix = WALLPAPER_FILE.exec(setting.url)?.[0] ?? WALLPAPER_MEDIA;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ type: setting.type, url: `${prefix}${wallpaperId}` }));
      return;
    }
    if (wallpaperId && setting.type === 'web') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ type: 'web', url: `${WALLPAPER_WEB}${wallpaperId}/` }));
      return;
    }
    if (wallpaperId && setting.type === 'live') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ type: 'live', url: `${WALLPAPER_LIVE}${wallpaperId}` }));
      return;
    }
    if (setting.type === 'web' || setting.type === 'live') return;
    // 大图 / 视频使用 objectURL，仅当前会话有效，不持久化
    if (setting.type === 'image' && !setting.url.startsWith('data:')) return;
    if (setting.type === 'video') return;
    if (setting.type === 'cover') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(setting));
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(setting));
  } catch {
    /* ignore */
  }
}
