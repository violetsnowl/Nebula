import { useCallback, useRef, useState } from 'react';

export function useRecommendationGate() {
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const toggle = useCallback(async () => {
    const bridge = window.nebulaAPI;
    if (!bridge?.recommendSetEnabled || busy.current) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    if (enabled) setEnabled(false);
    try {
      const result = await bridge.recommendSetEnabled(!enabled);
      if (result.ok && result.data === !enabled) setEnabled(result.data);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, [enabled]);

  return { supported: !!window.nebulaAPI?.recommendSetEnabled, enabled, pending, failed, toggle };
}

export type RecommendationGate = ReturnType<typeof useRecommendationGate>;
