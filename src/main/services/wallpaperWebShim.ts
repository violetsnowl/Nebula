/**
 * 网页壁纸里的 Wallpaper Engine 接口替身：注入到入口 html 的 <head> 最前面（页面自己的内联脚本往往一加载就注册监听）。
 *
 * 壁纸跑在沙箱 iframe 里（来源 wpweb://<id>，与软件页面不同源），和软件只通过 postMessage 交流，
 * 消息都带 __nebulaWe: 1：
 * - 壁纸 → 软件：hello / wants-audio（注册了音频监听，软件才开始分析声音）/ wants-media（注册了正在播放监听）
 * - 软件 → 壁纸：audio（128 个值：左声道 64 段 + 右声道 64 段，低频到高频）/ media-props / media-thumbnail /
 *   media-playback / media-timeline / media-status / paused
 * 用户属性（project.json 的 general.properties 默认值，预设的参数值覆盖）在页面 load 后经
 * wallpaperPropertyListener.applyUserProperties 交给壁纸；监听器晚设置的，3 秒内补一次。
 */
export function buildWebShim(userProperties: Record<string, unknown>): string {
  // 全部转成 ASCII（\uXXXX）：注入到 GBK 等非 UTF-8 页面里也不会乱码
  const props = JSON.stringify(userProperties).replace(/[<\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `<script>(function(){
var PROPS=${props};
${MUTE_SNIPPET}
var audio=[],media={props:[],thumb:[],playback:[],timeline:[],status:[]};
window.wallpaperMediaIntegration={PLAYBACK_STOPPED:0,PLAYBACK_PLAYING:1,PLAYBACK_PAUSED:2};
function post(m){try{m.__nebulaWe=1;parent.postMessage(m,'*');}catch(e){}}
function call(list,v){for(var i=0;i<list.length;i++){try{list[i](v);}catch(e){}}}
window.wallpaperRegisterAudioListener=function(cb){if(typeof cb!=='function')return;audio.push(cb);if(audio.length===1)post({type:'wants-audio'});};
function reg(k){return function(cb){if(typeof cb!=='function')return;media[k].push(cb);post({type:'wants-media'});};}
window.wallpaperRegisterMediaPropertiesListener=reg('props');
window.wallpaperRegisterMediaThumbnailListener=reg('thumb');
window.wallpaperRegisterMediaPlaybackListener=reg('playback');
window.wallpaperRegisterMediaTimelineListener=reg('timeline');
window.wallpaperRegisterMediaStatusListener=reg('status');
window.wallpaperRequestRandomFileForProperty=function(){};
window.addEventListener('message',function(e){
  if(e.source!==parent)return;var d=e.data;if(!d||d.__nebulaWe!==1)return;
  switch(d.type){
    case 'audio':call(audio,d.bins);break;
    case 'media-props':call(media.props,d.value);break;
    case 'media-thumbnail':call(media.thumb,d.value);break;
    case 'media-playback':call(media.playback,d.value);break;
    case 'media-timeline':call(media.timeline,d.value);break;
    case 'media-status':call(media.status,d.value);break;
    case 'paused':var l=window.wallpaperPropertyListener;if(l&&typeof l.setPaused==='function'){try{l.setPaused(!!d.value);}catch(err){}}break;
  }
});
var applied=false;
function apply(){var l=window.wallpaperPropertyListener;if(!l)return false;if(applied)return true;applied=true;
  try{if(typeof l.applyGeneralProperties==='function')l.applyGeneralProperties({fps:60});}catch(e){}
  try{if(typeof l.applyUserProperties==='function')l.applyUserProperties(PROPS);}catch(e){}
  return true;}
window.addEventListener('load',function(){if(apply())return;var n=0;var t=setInterval(function(){if(apply()||++n>30)clearInterval(t);},100);});
post({type:'hello'});
})();</script>`;
}

/**
 * 壁纸自带的声音一律静音（软件本身在放歌，「有声」壁纸的背景音乐会混进去）：
 * <audio>/<video> 开播即静音；WebAudio 不接到扬声器（分析器之类照常工作，可视化不受影响）。
 */
const MUTE_SNIPPET = `try{
document.addEventListener('play',function(e){var t=e.target;if(t&&'muted' in t)t.muted=true;},true);
var mp=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){this.muted=true;return mp.apply(this,arguments);};
var nc=AudioNode.prototype.connect;AudioNode.prototype.connect=function(d){if(typeof AudioDestinationNode!=='undefined'&&d instanceof AudioDestinationNode)return d;return nc.apply(this,arguments);};
}catch(e){}`;

/** 只含静音片段的脚本，注入到壁纸里的其他页面（内嵌框架）。 */
export function buildMuteShim(): string {
  return `<script>(function(){${MUTE_SNIPPET}})();</script>`;
}

/** 入口 html 里插入替身：放在 <head> 开头；没有 <head> 就放在 <html> 后或最前面。 */
export function injectWebShim(html: string, shim: string): string {
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + shim + html.slice(head.index + head[0].length);
  const root = /<html(\s[^>]*)?>/i.exec(html);
  if (root) return html.slice(0, root.index + root[0].length) + shim + html.slice(root.index + root[0].length);
  return shim + html;
}

/**
 * 按原始字节注入（页面可能是 GBK 等非 UTF-8 编码，不能先按 UTF-8 解码再写回）：
 * 用 latin1 一字节对一字节地找 <head>/<html> 的位置，把纯 ASCII 的替身插进去。
 */
export function injectWebShimBytes(html: Buffer, shim: string): Buffer {
  const text = html.toString('latin1');
  const out = injectWebShim(text, '\u0000NEBULA_SHIM\u0000');
  const at = out.indexOf('\u0000NEBULA_SHIM\u0000');
  return Buffer.concat([html.subarray(0, at), Buffer.from(shim, 'ascii'), html.subarray(at)]);
}

/**
 * 用户属性：project.json 的 general.properties 取 { type, value }，预设里的值覆盖 value。
 * WE 传给 applyUserProperties 的就是这个形状（颜色是 "r g b" 0–1 的字符串）。
 */
export function webUserProperties(
  declared: unknown,
  presetValues: Record<string, unknown> | null,
): Record<string, { type?: string; value: unknown }> {
  const out: Record<string, { type?: string; value: unknown }> = {};
  if (declared && typeof declared === 'object') {
    for (const [key, raw] of Object.entries(declared as Record<string, unknown>)) {
      if (!raw || typeof raw !== 'object') continue;
      const p = raw as { type?: unknown; value?: unknown };
      out[key] = { ...(typeof p.type === 'string' ? { type: p.type } : {}), value: p.value };
    }
  }
  if (presetValues) {
    for (const [key, value] of Object.entries(presetValues)) {
      if (value === null || value === undefined) continue;
      out[key] = { ...(out[key] ?? {}), value };
    }
  }
  return out;
}

/** 网页壁纸的内容安全策略：只许加载壁纸自己的文件（默认断网，用户 2026-11-29 同意）。 */
export const WEB_WALLPAPER_CSP = [
  "default-src wpweb: data: blob: 'unsafe-inline' 'unsafe-eval'",
  'connect-src wpweb: data: blob:',
  'img-src wpweb: data: blob:',
  'media-src wpweb: data: blob:',
  'font-src wpweb: data:',
  "worker-src wpweb: blob:",
  // 壁纸自己的页面可以再嵌自己的页面（如「阳光与落叶」入口页套一层 3D 场景页），外站不行
  'frame-src wpweb: blob: data:',
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');
