/**
 * 场景壁纸高清静帧：按主进程给的合成配方（main/services/wallpaperScene.ts）在画布上叠图层，输出 JPEG。
 * 场景尺寸就是 WE 的正交投影尺寸（常见 1920×1080 / 3840×2160），按原尺寸出图，长边最多 7680。
 * 特效、粒子、脚本、骨骼动画都不做，只叠图层本身；主画面是视频贴图的场景做不了静帧。
 */
import type { DesktopSceneRecipe } from './playlist/ipcClient';

const MAX_SIDE = 7680;
const JPEG_QUALITY = 0.92;

export class SceneStillError extends Error {}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function composeSceneStill({ recipe, textureUrls }: DesktopSceneRecipe): Promise<Blob> {
  const area = recipe.width * recipe.height;
  if (!(area > 0)) throw new SceneStillError('场景尺寸无效');
  // 主画面是视频贴图（盖住场景一半以上）：静帧只剩边角装饰，不如不做
  const videoCover = recipe.layers.reduce((sum, l) => {
    const t = recipe.textures[l.tex];
    return t?.video ? sum + Math.abs(l.width * l.height) : sum;
  }, 0);
  if (videoCover >= area * 0.5) throw new SceneStillError('这个场景的主画面是视频，做不了静帧');

  const scale = Math.min(1, MAX_SIDE / Math.max(recipe.width, recipe.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(recipe.width * scale);
  canvas.height = Math.round(recipe.height * scale);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new SceneStillError('画布不可用');
  const [r, g, b] = recipe.clearColor.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);

  // 贴图并发取（同一张贴图可能被多个图层用）
  const images = await Promise.all(textureUrls.map((url) => (url ? loadImage(url) : Promise.resolve(null))));
  let drawn = 0;
  for (const layer of recipe.layers) {
    const img = images[layer.tex];
    if (!img || layer.alpha <= 0 || !layer.width || !layer.height) continue;
    ctx.save();
    ctx.translate(layer.x, layer.y);
    if (layer.rotation) ctx.rotate(layer.rotation);
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.alpha));
    ctx.globalCompositeOperation = layer.additive ? 'lighter' : 'source-over';
    // 宽高为负表示镜像，drawImage 直接吃负值
    ctx.drawImage(img, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
    ctx.restore();
    drawn++;
  }
  if (!drawn) throw new SceneStillError('这个场景没有可用的图层');
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  if (!blob) throw new SceneStillError('静帧编码失败');
  return blob;
}
