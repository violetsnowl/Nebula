import { useEffect, useState } from 'react';
import type { BackgroundSetting } from '../../lib/backgrounds';
import { PRESET_AMBIENT } from '../../lib/bgSampler';
import { fieldFromHue, flowColors, sampleFlowColors, type FlowPalette } from '../recommendation/flowColors';

const nebula = PRESET_AMBIENT.nebula!;
const defaultField = fieldFromHue(nebula.hue, nebula.sat * 100);

export function useFoyerPalette(active: boolean, background: BackgroundSetting, cover: string): FlowPalette {
  const [wall, setWall] = useState<{ setting: BackgroundSetting; field: FlowPalette | null }>();
  const [recent, setRecent] = useState<{ cover: string; field: FlowPalette | null }>();

  useEffect(() => {
    if (!active || !cover) return;
    let current = true;
    void flowColors(cover).then(field => { if (current) setRecent({ cover, field }); });
    return () => { current = false; };
  }, [active, cover]);

  useEffect(() => {
    if (!active || background.type === 'cover') return;
    const store = (field: FlowPalette | null) => setWall({ setting: background, field });
    if (background.type === 'preset') {
      const tone = PRESET_AMBIENT[background.id];
      if (tone) store(fieldFromHue(tone.hue, tone.sat * 100));
      return;
    }
    const src = background.type === 'image' ? background.url : background.type === 'web' || background.type === 'live' ? background.preview : '';
    if (src) {
      let current = true;
      void flowColors(src).then(field => { if (current) store(field); });
      return () => { current = false; };
    }
    if (background.type !== 'video' && background.type !== 'live') return;
    const video = document.querySelector<HTMLVideoElement>('video.bg-media');
    if (!video) return;
    const sample = () => { if (video.readyState >= 2) store(sampleFlowColors(video)); };
    sample();
    video.addEventListener('loadeddata', sample, { once: true });
    return () => video.removeEventListener('loadeddata', sample);
  }, [active, background]);

  return (wall?.setting === background ? wall.field : null) ?? (recent?.cover === cover ? recent.field : null) ?? defaultField;
}
