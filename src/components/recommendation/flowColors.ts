import { rgbToHsl } from '../../lib/coverColors';

export type FlowPalette = { near: string; far: string; dusk: string; star: string };

const samples = new Map<string, Promise<FlowPalette | null>>();
const hueDistance = (first: number, second: number) => Math.abs(((first - second + 540) % 360) - 180);
const color = (hue: number, sat: number, light: number) => `hsl(${Math.round(hue)} ${Math.round(sat)}% ${light}%)`;

export function fieldFromHue(hue: number, sat: number, secondary?: number): FlowPalette {
  const farHue = secondary ?? hue + (hue >= 85 && hue < 265 ? 100 : -80);
  return { near: color(hue, sat, 33), far: color(farHue, sat * .86, 27), dusk: color(hue - 12, sat * .62, 9), star: color(hue, sat, 74) };
}

function readColors(image: CanvasImageSource): FlowPalette | null {
  const size = 36;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, chroma: 0, count: 0, x: 0, y: 0 }));
  for (let index = 0; index < data.length; index += 4) {
    const [red, green, blue, alpha] = [data[index]!, data[index + 1]!, data[index + 2]!, data[index + 3]!];
    const chroma = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255;
    if (alpha < 160 || chroma < .047) continue;
    const [hue, , light] = rgbToHsl(red, green, blue);
    if (light < .05 || light > .95) continue;
    const bin = bins[Math.round(hue * bins.length) % bins.length]!;
    const weight = chroma ** 1.5;
    bin.weight += weight;
    bin.chroma += chroma * weight;
    bin.x += Math.cos(hue * Math.PI * 2) * weight;
    bin.y += Math.sin(hue * Math.PI * 2) * weight;
    bin.count++;
  }
  const picks = bins.filter(bin => bin.count >= 5).sort((first, second) => second.weight - first.weight);
  const main = picks[0];
  if (!main) return null;
  const angle = (bin: typeof main) => (Math.atan2(bin.y, bin.x) * 180 / Math.PI + 360) % 360;
  const hue = angle(main);
  const shade = picks.find(bin => bin.weight >= main.weight * .2 && hueDistance(hue, angle(bin)) >= 35);
  const sat = Math.min(82, Math.max(52, 42 + main.chroma / main.weight * 58));
  return fieldFromHue(hue, sat, shade ? angle(shade) : undefined);
}

export function sampleFlowColors(image: CanvasImageSource): FlowPalette | null {
  try { return readColors(image); } catch { return null; }
}

export function flowColors(src: string): Promise<FlowPalette | null> {
  if (!src) return Promise.resolve(null);
  const cached = samples.get(src);
  if (cached) return cached;
  const pending = new Promise<FlowPalette | null>(resolve => {
    const image = new Image();
    const finish = (value: FlowPalette | null) => {
      window.clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(value);
    };
    const timer = window.setTimeout(() => { finish(null); image.removeAttribute('src'); }, 4000);
    image.crossOrigin = 'anonymous';
    image.onload = () => finish(sampleFlowColors(image));
    image.onerror = () => finish(null);
    image.src = src;
  });
  samples.set(src, pending);
  if (samples.size > 48) samples.delete(samples.keys().next().value!);
  void pending.then(palette => { if (!palette && samples.get(src) === pending) samples.delete(src); });
  return pending;
}
