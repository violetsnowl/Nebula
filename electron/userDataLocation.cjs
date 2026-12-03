// 用户数据目录定位（#385）：从此固定为 <appData>/Lyrae，与产品名、package.json 的 name 脱钩。
// 旧版（Music Nebula 时期）的目录是 <appData>/music-nebula：第一次启动新版时整体改名搬过去。
// 必须在 app ready 之前调用——这时还没有任何文件被锁；Windows cookie 的 DPAPI 密钥在
// Local State 里，跟着目录一起走，密钥本身与路径无关，搬完照常解密。
const fs = require('fs');
const path = require('path');

const LEGACY_DIR = 'music-nebula';
const CURRENT_DIR = 'Lyrae';

/**
 * @param {string} appData  app.getPath('appData')
 * @param {(msg: string) => void} [log]
 * @returns {{ dir: string, migrated: boolean, reason: string }}
 */
function resolveUserDataDir(appData, log = () => {}) {
  const next = path.join(appData, CURRENT_DIR);
  const old = path.join(appData, LEGACY_DIR);
  const hasNext = fs.existsSync(next);
  const hasOld = fs.existsSync(old);
  if (hasNext) {
    // 两个都在：不合并、不覆盖，以新目录为准，旧目录原样留着由用户处理
    if (hasOld) log(`新旧目录同时存在，使用 ${CURRENT_DIR}，旧的 ${LEGACY_DIR} 保持原样`);
    return { dir: next, migrated: false, reason: hasOld ? 'both-exist' : 'current' };
  }
  if (!hasOld) return { dir: next, migrated: false, reason: 'fresh' };
  try {
    fs.renameSync(old, next);
    log(`已把 ${LEGACY_DIR} 搬到 ${CURRENT_DIR}`);
    return { dir: next, migrated: true, reason: 'migrated' };
  } catch (err) {
    // 旧版还开着（文件被占用）等情况：这次继续用旧目录，下次启动再试，数据不丢
    log(`搬迁失败（${err && err.code}），本次继续使用旧目录`);
    return { dir: old, migrated: false, reason: 'rename-failed' };
  }
}

module.exports = { resolveUserDataDir, LEGACY_DIR, CURRENT_DIR };
