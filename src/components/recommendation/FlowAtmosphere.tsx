import { useEffect, useState, type CSSProperties } from 'react';
import { flowColors, type FlowPalette } from './flowColors';

export function FlowAtmosphere({ cover, palette, revealWallpaper, paused }: {
  cover?: string; palette?: FlowPalette; revealWallpaper: boolean; paused: boolean;
}) {
  const [layers, setLayers] = useState<{ id: number; cover?: string; palette: FlowPalette | null }[]>([{ id: 0, cover: palette ? cover : '', palette: palette ?? null }]);
  useEffect(() => {
    if (!palette && cover === undefined) return;
    let current = true;
    const apply = (resolved: FlowPalette | null) => {
      if (current) setLayers(previous => {
        const last = previous.at(-1)!;
        return last.cover === cover && last.palette === resolved ? previous : [last, { id: last.id + 1, cover, palette: resolved }];
      });
    };
    if (palette) apply(palette);
    else void flowColors(cover ?? '').then(apply);
    return () => { current = false; };
  }, [cover, palette]);

  useEffect(() => {
    if (layers.length === 1) return;
    const timer = window.setTimeout(() => setLayers(layers.slice(-1)), 820);
    return () => window.clearTimeout(timer);
  }, [layers]);

  const showsWallpaper = revealWallpaper && !layers.at(-1)?.palette;
  // 旧色雾收回时，新色雾可能仍在淡入。用实色挡住底图，保留星流的壁纸回退。
  const backing = layers[0]?.palette?.dusk ?? (revealWallpaper ? undefined : 'var(--flow-default-dusk)');
  return <div className="flow-atmosphere" aria-hidden="true" data-rest={paused ? '' : undefined}
    data-reveal-wallpaper={showsWallpaper ? '' : undefined} style={{ backgroundColor: showsWallpaper ? undefined : backing }}>
    {layers.map(({ id, palette }, index) => {
      const style = palette ? {
        '--flow-near': palette.near, '--flow-far': palette.far, '--flow-dusk': palette.dusk,
      } as CSSProperties : undefined;
      return <div className="flow-fog" key={id}
        data-seed={id === 0 ? '' : undefined}
        data-current={index === layers.length - 1 ? '' : undefined}
        data-wallpaper={!palette && revealWallpaper ? '' : undefined}
        data-cover-field={palette ? '' : undefined} style={style}><span /></div>;
    })}
  </div>;
}
