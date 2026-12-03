// 用户数据目录定位（#386、#388）：从此固定为 <appData>/Lyrae，与产品名、package.json 的 name 脱钩。
// 旧版（Music Nebula 时期）的目录是 <appData>/music-nebula：第一次启动新版时整体改名搬过去。
// 必须在 app ready 之前调用——这时还没有任何文件被锁；Windows cookie 的 DPAPI 密钥在
// Local State 里，跟着目录一起走，密钥本身与路径无关，搬完照常解密。
//
// #388 教训：Electron 启动时会先按产品名自动建一个空的 <appData>/Lyrae，所以「新目录存在」
// 不能说明已经搬过。改用标记文件：只有带标记的 Lyrae 才算「真正在用的新目录」；
// 不带标记的 Lyrae 碰上旧目录，就把它挪到一边（不删）、再把旧目录搬过来。
const fs = require('fs');
const path = require('path');

const LEGACY_DIR = 'music-nebula';
const CURRENT_DIR = 'Lyrae';
const MARKER = '.lyrae-userdata';

const hasMarker = (dir) => fs.existsSync(path.join(dir, MARKER));
function stamp(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (!hasMarker(dir)) fs.writeFileSync(path.join(dir, MARKER), new Date().toISOString());
  } catch { /* 写不了标记只影响下次判断，不影响本次使用 */ }
}

/**
 * @param {string} appData  app.getPath('appData')
 * @param {(msg: string) => void} [log]
 * @returns {{ dir: string, migrated: boolean, reason: string, setAside?: string }}
 */
function resolveUserDataDir(appData, log = () => {}) {
  const next = path.join(appData, CURRENT_DIR);
  const old = path.join(appData, LEGACY_DIR);
  const hasNext = fs.existsSync(next);
  const hasOld = fs.existsSync(old);

  if (hasNext && hasMarker(next)) {
    // 新目录已经是正式在用的：旧目录（若还在）原样留着，不合并、不覆盖
    if (hasOld) log(`新旧目录同时存在，使用 ${CURRENT_DIR}，旧的 ${LEGACY_DIR} 保持原样`);
    return { dir: next, migrated: false, reason: hasOld ? 'both-exist' : 'current' };
  }
  if (!hasOld) {
    // 全新安装，或旧版本 #386 搬过但还没有标记的新目录：补上标记
    stamp(next);
    return { dir: next, migrated: false, reason: hasNext ? 'current' : 'fresh' };
  }

  // 有旧目录、新目录没标记（不存在，或是 Electron 自动建的 / 失败运行留下的）：搬
  let setAside;
  if (hasNext) {
    setAside = `${next}.unused-${Date.now()}`;
    try {
      fs.renameSync(next, setAside);
    } catch (err) {
      log(`无法挪开未使用的 ${CURRENT_DIR}（${err && err.code}），本次继续使用旧目录`);
      return { dir: old, migrated: false, reason: 'rename-failed' };
    }
  }
  try {
    fs.renameSync(old, next);
  } catch (err) {
    if (setAside) { try { fs.renameSync(setAside, next); } catch { /* 留在一边也不丢数据 */ } }
    log(`搬迁失败（${err && err.code}），本次继续使用旧目录`);
    return { dir: old, migrated: false, reason: 'rename-failed' };
  }
  stamp(next);
  log(`已把 ${LEGACY_DIR} 搬到 ${CURRENT_DIR}${setAside ? `（启动时自动建的空目录挪到了 ${path.basename(setAside)}）` : ''}`);
  return { dir: next, migrated: true, reason: 'migrated', ...(setAside ? { setAside } : {}) };
}

/**
 * 测试包专用：应用自己的 package.json 里的 lyraeTestUserDataDir（只有 `--test-user-data-dir` 打出来的测试包才有，
 * 正式包绝没有，打包脚本会断言）。只认绝对路径；没有或不合法返回 null。
 * 为什么要写进包里：更新完成后安装器经资源管理器拉起新版，命令行开关和环境变量都会丢，
 * 本机验收「整包更新」时只能靠写进包里的目录，新进程才不会落到用户的真实资料 %APPDATA%\Lyrae。
 * @param {unknown} pkg 应用的 package.json 内容
 * @returns {string | null}
 */
function testUserDataDirOf(pkg) {
  const v = pkg && typeof pkg === 'object' ? pkg.lyraeTestUserDataDir : undefined;
  return typeof v === 'string' && v && path.isAbsolute(v) ? v : null;
}

function testNativeShellOf(pkg) {
  return !!(pkg && typeof pkg === 'object' && pkg.lyraeTestNativeShell === true);
}

module.exports = { resolveUserDataDir, testUserDataDirOf, testNativeShellOf, LEGACY_DIR, CURRENT_DIR, MARKER };
