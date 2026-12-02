import { useEffect, useState } from 'react';

/** #338–#373 实验期记在本地的开关偏好；转正后不再读，启动时顺手清掉。 */
const legacyKey = 'music-nebula.recommendation-enabled';

/**
 * 推荐流（今日推荐歌单 + 星流）：2026-12-02 用户拍板转正（#375），不再挂在舞台实验室。
 * 启动时打开主进程推荐服务的门（`recommendSetEnabled(true)`）。门本身不取数、不预热，
 * 只有打开歌单面板、进入星流等显式动作才按需取数（RECOMMEND_FLOW.md §6）。
 * 没有桌面桥（浏览器预览）时保持关闭，不露空入口。
 */
export function useRecommendationGate() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    try { localStorage.removeItem(legacyKey); } catch { /* storage 不可用时无需清理 */ }
    const bridge = window.nebulaAPI;
    if (!bridge?.recommendSetEnabled) return;
    let alive = true;
    bridge.recommendSetEnabled(true)
      .then((result) => { if (alive && result.ok && result.data === true) setEnabled(true); })
      .catch(() => { /* 桥异常时保持关闭，不露入口 */ });
    return () => { alive = false; };
  }, []);
  return { enabled };
}

export type RecommendationGate = ReturnType<typeof useRecommendationGate>;
