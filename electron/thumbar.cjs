// 任务栏缩略图按钮（U4，仅 Windows）：鼠标停在任务栏图标上时，预览图下面的「上一首 / 播放·暂停 / 下一首」。
// 状态不另造一套：渲染层 lib/audio/mediaSession.ts 在同步系统媒体会话（E1）的同一处，把「有没有歌、是否在播」报给主进程，
// 这里只负责把它画成三个按钮；点按钮时把命令发回渲染层，由它调用和界面按钮、媒体键完全相同的播放器方法。
// 图标由 scripts/export-thumbar.mjs 生成在 build/thumbar/（16×16，旁边有 @2x），白色。
// 纯逻辑可单测：nativeImage、窗口、发送函数都从外面传进来（scripts/native-regression.cjs）。
const path = require('path');

const COMMANDS = ['prev', 'toggle', 'next'];

/**
 * @param {{
 *   nativeImage: { createFromPath: (p: string) => unknown },
 *   iconDir: string,
 *   getWindow: () => { isDestroyed(): boolean, setThumbarButtons(buttons: unknown[]): boolean } | null,
 *   send: (command: 'prev' | 'toggle' | 'next') => void,
 *   platform?: string,
 *   warn?: (msg: string) => void,
 *   info?: (msg: string) => void,
 * }} deps
 */
function createThumbar({ nativeImage, iconDir, getWindow, send, platform = process.platform, warn = (m) => console.warn(m), info = (m) => console.log(m) }) {
  let state = { hasSong: false, playing: false };
  let lastResult = null;
  let lastLogged = null;
  const images = {};
  const image = (name) => (images[name] ??= nativeImage.createFromPath(path.join(iconDir, `${name}.png`)));

  /** 当前状态对应的三个按钮；没有歌曲时三个都置灰（disabled）。 */
  function buttons() {
    const flags = state.hasSong ? [] : ['disabled'];
    return [
      { tooltip: '上一首', icon: image('prev'), flags: [...flags], click: () => send('prev') },
      { tooltip: state.playing ? '暂停' : '播放', icon: image(state.playing ? 'pause' : 'play'), flags: [...flags], click: () => send('toggle') },
      { tooltip: '下一首', icon: image('next'), flags: [...flags], click: () => send('next') },
    ];
  }

  /** 把当前状态画到任务栏上。窗口还没显示出来时系统会拒绝（返回 false），窗口显示 / 页面重载后要再调一次。 */
  function apply() {
    if (platform !== 'win32') return null;
    const win = getWindow();
    if (!win || win.isDestroyed()) return null;
    try {
      lastResult = win.setThumbarButtons(buttons());
    } catch (err) {
      lastResult = false;
      warn(`[任务栏按钮] 设置失败：${err instanceof Error ? err.message : ''}`);
    }
    // 结果变了才记（窗口没显示时系统会拒绝，之后又成功，各记一次；验收也靠这一行确认 setThumbarButtons 返回 true）
    if (lastResult !== lastLogged) {
      lastLogged = lastResult;
      info(`[任务栏按钮] setThumbarButtons 返回 ${lastResult}`);
    }
    return lastResult;
  }

  return {
    COMMANDS,
    /** 渲染层报来的播放状态；没变就不动任务栏。 */
    update(next) {
      const s = { hasSong: next?.hasSong === true, playing: next?.playing === true };
      if (s.hasSong === state.hasSong && s.playing === state.playing && lastResult === true) return lastResult;
      state = s;
      return apply();
    },
    apply,
    getState: () => ({ ...state }),
    lastResult: () => lastResult,
    buttons,
  };
}

module.exports = { createThumbar };
