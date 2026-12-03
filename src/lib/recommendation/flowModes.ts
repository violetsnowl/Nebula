import type { FlowSource } from '../../main/services/recommendationFlow';

/**
 * 星流的「模式 / 场景」：网易云、汽水的私人 FM 有推荐 / 熟悉 / 探索 / 场景，酷狗猜你喜欢有推荐 / 小众。
 * 纯数据与校验，主进程（会话、提供者）和渲染进程（弹层）共用；每个来源的模式表就是这里唯一的真源。
 * 参数与中文叫法参考 Folia（AGPL-3.0，只借参数与叫法，代码自写）。
 */
export type FlowMode = 'default' | 'familiar' | 'explore' | 'scene' | 'small';
/** 会话与提供者看到的选择。默认流就是 `{}`；场景是 `{ mode: 'scene', scene }`。 */
export type FlowOptions = { mode?: FlowMode; scene?: string };
export type FlowScene = { id: string; name: string };
export type FlowSceneGroup = { id: string; name: string; scenes: FlowScene[] };

export const FLOW_MODE_LABELS: Record<FlowMode, string> = {
  default: '推荐', familiar: '熟悉', explore: '探索', scene: '场景', small: '小众',
};

const privateFm: readonly FlowMode[] = ['default', 'familiar', 'explore', 'scene'];

/** 有模式选择的来源及其模式（顺序即弹层里的顺序）；不在表里的来源只有默认流。 */
export const FLOW_MODES: Partial<Record<FlowSource, readonly FlowMode[]>> = {
  'netease-fm': privateFm,
  'qishui-fm': privateFm,
  'kugou-fm': ['default', 'small'],
};

const group = (id: string, name: string, scenes: [string, string][]): FlowSceneGroup =>
  ({ id, name, scenes: scenes.map(([sceneId, sceneName]) => ({ id: sceneId, name: sceneName })) });

/** 网易云私人 FM 的场景（`personal_fm_mode` 的 submode 参数，SCENE_RCMD 下用）。id 是网易云自己的参数，名字是网易云客户端里的叫法。 */
export const NETEASE_SCENE_GROUPS: readonly FlowSceneGroup[] = [
  group('mood', '心情', [['NIGHT_EMO', '伤感'], ['CURE', '治愈'], ['CHEERFUL', '欢快'], ['LYRICAL', '抒情'],
    ['INSPIRATIONAL', '励志'], ['RELAX', '放松'], ['SWEET', '情歌']]),
  group('activity', '活动', [['EXERCISE', '运动'], ['FOCUS', '专注'], ['SLEEP_HELP', '助眠'], ['TAKE_SHOWER', '洗澡'],
    ['COMMUTE', '出行'], ['COFFEE_SHOP', '咖啡馆'], ['GAMES', '游戏'], ['DANCE', '舞蹈'], ['RAINY', '雨天']]),
  group('genre', '曲风', [['RHYTHM_BLUES', 'R&B'], ['RAP', '说唱'], ['K_POP', 'K-Pop'], ['ELECTRONIC', '电音'], ['ROCK', '摇滚'],
    ['FOLK', '民谣'], ['GUDIAN', '古典'], ['JAZZ', '爵士'], ['BLUE', '蓝调'], ['PUNK', '放克'], ['COUNTRY', '乡村乐'],
    ['LIGHT', '轻音乐'], ['GUOFENG', '国风'], ['MANYAO', '慢摇DJ'], ['MUSICAL', '音乐剧'], ['ACG', '二次元'],
    ['JINGDIAN', '经典'], ['ORIGINAL_MUSICIAL', '宝藏原创'], ['YINGSHI', '影视']]),
  group('language', '语种', [['CHINESE', '华语'], ['ENGLISH', '欧美'], ['YUEYU', '粤语'], ['JAPANESE', '日语'],
    ['FRANCH', '法语'], ['LATIN', '拉丁'], ['GLOBAL', '全球']]),
];
const neteaseSceneIds: ReadonlySet<string> = new Set(NETEASE_SCENE_GROUPS.flatMap(item => item.scenes.map(scene => scene.id)));

const invalid = () => new Error('invalid-mode');

/**
 * 把前端 / IPC 传来的选择规整成标准形状：默认流 → `{}`；`familiar` / `explore` / `small` → `{ mode }`；场景 → `{ mode: 'scene', scene }`。
 * 来源不支持的模式、未知的场景（网易云只认上面的清单，汽水只认数字 id）、多余的字段一律抛 `invalid-mode`。
 */
export function normalizeFlowOptions(source: FlowSource, raw: unknown): FlowOptions {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
  const { mode, scene } = raw as { mode?: unknown; scene?: unknown };
  if (mode !== undefined && typeof mode !== 'string') throw invalid();
  if (scene !== undefined && typeof scene !== 'string') throw invalid();
  const supported = FLOW_MODES[source] ?? [];
  const wanted = (mode ?? (scene !== undefined ? 'scene' : 'default')) as FlowMode;
  if (wanted === 'default') {
    if (scene !== undefined) throw invalid();
    return {};
  }
  if (!supported.includes(wanted)) throw invalid();
  if (wanted !== 'scene') {
    if (scene !== undefined) throw invalid();
    return { mode: wanted };
  }
  const known = source === 'netease-fm' ? !!scene && neteaseSceneIds.has(scene) : !!scene && /^\d{1,18}$/.test(scene);
  if (!known) throw invalid();
  return { mode: 'scene', scene };
}

/** 会话区分模式的键：同来源同账号同键才复用会话。 */
export function flowModeKey(options: FlowOptions = {}): string {
  return options.mode === 'scene' ? `scene:${options.scene}` : options.mode ?? 'default';
}

export const sameFlowOptions = (a: FlowOptions | undefined, b: FlowOptions | undefined): boolean => flowModeKey(a) === flowModeKey(b);

/** 弹层胶囊里跟在来源名后面的模式名：默认流不带；场景带场景名（没存下名字就写「场景」）。 */
export function flowSelectionLabel(options: FlowOptions | undefined, sceneName?: string): string {
  if (!options?.mode || options.mode === 'default') return '';
  if (options.mode === 'scene') return sceneName || FLOW_MODE_LABELS.scene;
  return FLOW_MODE_LABELS[options.mode];
}
