// 安装包冒烟的一部分（由 package-smoke.cjs 调用，不单独用）：在「装好的那份 app.asar」里验两件事——
//   1) kuromoji 日语罗马音转写（字典文件能从 asar / asar.unpacked 里读到）；
//   2) 解灰闸生效，且包里的 unblockmusic-utils 是禁用桩。
// 为什么单独跑：安装包里的 Lyrae.exe 打了安全熔断（不能当 Node 用、不开 --inspect），没法再从外面往主进程里塞脚本。
// 所以由 package-smoke.cjs 用「没打熔断的开发版 electron.exe（ELECTRON_RUN_AS_NODE=1）」读安装目录里的 app.asar：
// 代码、依赖、字典都是安装后的真文件，只有运行壳不同。用法：electron.exe package-smoke-asar.cjs <app.asar 路径>
const path = require('node:path');
(async () => {
  const asar = process.argv[2];
  const out = { asar };
  const app = (p) => path.join(asar, p);
  const m = require(app('dist-main/index.cjs'));
  try {
    out.roman = await m.romanizeJapaneseLines(['丸ノ内サディスティック', '君の名前は']);
  } catch (e) {
    out.roman = 'ERR ' + e.message;
  }
  let blocked = false;
  try {
    await m.callNcmModule('song_url_match', { id: 1 });
  } catch (e) {
    blocked = /已被禁用/.test(e.message);
  }
  let stubThrows = false;
  let stubError = '';
  try {
    require(require.resolve('@neteasecloudmusicapienhanced/unblockmusic-utils', { paths: [path.join(asar, 'node_modules', '@neteasecloudmusicapienhanced', 'api')] })).matchID(1);
  } catch (e) {
    stubError = String(e.message);
    stubThrows = /Lyrae 不支持解灰/.test(stubError);
  }
  out.gate = { blocked, stubThrows, stubError };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
})().catch((e) => {
  console.log('RESULT ' + JSON.stringify({ error: e.message }));
  process.exit(1);
});
