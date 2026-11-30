import { useEffect, useState, type CSSProperties } from 'react';
import { useVisualAtmosphere } from '../../hooks/background/VisualAtmosphereContext';
import { flowColors, type FlowPalette } from './flowColors';

export function FlowAtmosphere({ cover }: { cover: string }) {
  const { isCoverBackground } = useVisualAtmosphere();
  const [layers, setLayers] = useState<{ id: number; cover: string; palette: FlowPalette | null }[]>([{ id: 0, cover: '', palette: null }]);
  useEffect(() => {
    let current = true;
    const apply = (palette: FlowPalette | null) => {
      if (current) setLayers(previous => {
        const last = previous.at(-1)!;
        return last.cover === cover ? previous : [last, { id: last.id + 1, cover, palette }];
      });
    };
    void flowColors(cover).then(apply);
    return () => { current = false; };
  }, [cover]);

  useEffect(() => {
    if (layers.length === 1) return;
    const timer = window.setTimeout(() => setLayers(layers.slice(-1)), 820);
    return () => window.clearTimeout(timer);
  }, [layers]);

  const showsWallpaper = !isCoverBackground && !layers.at(-1)?.palette;
  return <div className="flow-atmosphere" aria-hidden="true" data-reveal-wallpaper={showsWallpaper ? '' : undefined}>
    {layers.map(({ id, palette }, index) => {
      const style = palette ? {
        '--flow-near': palette.near, '--flow-far': palette.far, '--flow-dusk': palette.dusk,
      } as CSSProperties : undefined;
      return <div className="flow-fog" key={id}
        data-current={index === layers.length - 1 ? '' : undefined}
        data-wallpaper={!palette && !isCoverBackground ? '' : undefined}
        data-cover-field={palette ? '' : undefined} style={style}><span /></div>;
    })}
  </div>;
}
