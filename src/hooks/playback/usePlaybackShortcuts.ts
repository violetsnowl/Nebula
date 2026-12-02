import { useEffect } from 'react';
import { audioPlayer } from '../../lib/audio/AudioPlayer';

/** 键盘焦点在可输入的地方（搜索框、Cookie 输入、改名等）时，按键归它，不当快捷键。 */
function typingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}

function isSpace(e: KeyboardEvent): boolean {
  return e.code === 'Space' || e.key === ' ';
}

/**
 * 全局播放快捷键（2026-12-02 起）。目前只有一个：空格 = 播放 / 暂停。
 * - 输入框里打字、按着 Ctrl / Alt / Meta、输入法组字时不接管；
 * - 焦点停在原生按钮上时也由这里接管，并拦掉按钮自己的空格激活，避免「切一次 + 按钮再点一次」抵消；
 *   自己处理了空格（preventDefault）的元素，如 role="button" 的歌单行，按它自己的来。
 */
export function usePlaybackShortcuts(): void {
  useEffect(() => {
    const claim = (e: KeyboardEvent): boolean =>
      isSpace(e) && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing && !typingTarget(e.target);
    const onDown = (e: KeyboardEvent) => {
      // 已被别处用掉的空格（带 role="button" 的行、星流等自己处理的键）不再切播放
      if (e.defaultPrevented || !claim(e)) return;
      // 门厅里由「继续播放」按钮负责开播（它还要收起门厅）
      if (document.querySelector('.app[data-foyer]')) return;
      e.preventDefault();
      if (e.repeat) return;
      audioPlayer.toggle();
    };
    // 按钮的空格激活发生在 keyup：一并拦掉
    const onUp = (e: KeyboardEvent) => {
      if (claim(e)) e.preventDefault();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);
}
