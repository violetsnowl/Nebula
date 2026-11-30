import { useCallback, useEffect, useRef, useState } from 'react';

const preferenceKey = 'music-nebula.recommendation-enabled';

function remembered(): boolean {
  try { return localStorage.getItem(preferenceKey) === 'true'; } catch { return false; }
}

function remember(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(preferenceKey, 'true');
    else localStorage.removeItem(preferenceKey);
  } catch { /* session-only if storage is unavailable */ }
}

export function useRecommendationGate() {
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const restored = useRef(false);
  const request = useCallback(async (next: boolean) => {
    const bridge = window.nebulaAPI;
    if (!bridge?.recommendSetEnabled || busy.current) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    if (!next) { setEnabled(false); remember(false); }
    try {
      const result = await bridge.recommendSetEnabled(next);
      if (result.ok && result.data === next) { setEnabled(next); remember(next); }
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);
  useEffect(() => {
    if (!restored.current && remembered()) void request(true);
    restored.current = true;
  }, [request]);
  const toggle = useCallback(() => request(!enabled), [request, enabled]);

  return { supported: !!window.nebulaAPI?.recommendSetEnabled, enabled, pending, failed, toggle };
}

export type RecommendationGate = ReturnType<typeof useRecommendationGate>;
