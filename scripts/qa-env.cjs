// QA 依赖（playwright-core / pngjs）已是项目开发依赖（#331，2026-11-29），pnpm install 即可；
// 仍可用 NEBULA_QA_MODULES 指向别处的 node_modules。旧的 Codex 运行时目录已被清掉，不再查找。
const path = require('node:path');
const fs = require('node:fs');
function qaRequire(name) {
  const roots = [process.env.NEBULA_QA_MODULES].filter(Boolean);
  for (const root of roots) {
    const target = path.join(root, name);
    if (fs.existsSync(target)) return require(target);
  }
  try { return require(name); } catch {
    throw new Error(`QA 缺少 ${name}；请设置 NEBULA_QA_MODULES 或安装该测试依赖`);
  }
}
const chrome = process.env.NEBULA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
module.exports = { qaRequire, chrome };
