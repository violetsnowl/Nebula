// #385 用户数据目录搬迁回归：只在系统临时目录里造假目录，不碰真实的 %APPDATA%
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveUserDataDir, LEGACY_DIR, CURRENT_DIR } = require('../electron/userDataLocation.cjs');

function sandbox() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lyrae-userdata-'));
}
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('全新安装：两个目录都没有 → 用 Lyrae，不搬', () => {
  const root = sandbox();
  const r = resolveUserDataDir(root);
  assert.equal(r.dir, path.join(root, CURRENT_DIR));
  assert.equal(r.reason, 'fresh');
});

test('老用户：只有 music-nebula → 整体改名搬过去，内容（含子目录）都在', () => {
  const root = sandbox();
  const old = path.join(root, LEGACY_DIR);
  fs.mkdirSync(path.join(old, 'Partitions', 'applemusic-login'), { recursive: true });
  fs.writeFileSync(path.join(old, 'Local State'), '{"os_crypt":{"encrypted_key":"x"}}');
  fs.writeFileSync(path.join(old, 'Partitions', 'applemusic-login', 'Cookies'), 'c');
  const r = resolveUserDataDir(root);
  assert.equal(r.reason, 'migrated');
  assert.equal(r.dir, path.join(root, CURRENT_DIR));
  assert.ok(!fs.existsSync(old));
  assert.equal(fs.readFileSync(path.join(r.dir, 'Local State'), 'utf8'), '{"os_crypt":{"encrypted_key":"x"}}');
  assert.ok(fs.existsSync(path.join(r.dir, 'Partitions', 'applemusic-login', 'Cookies')));
});

test('已经搬过：只有 Lyrae → 直接用，不动', () => {
  const root = sandbox();
  fs.mkdirSync(path.join(root, CURRENT_DIR));
  const r = resolveUserDataDir(root);
  assert.equal(r.reason, 'current');
});

test('新旧都在 → 用 Lyrae，旧目录原样保留、不合并', () => {
  const root = sandbox();
  fs.mkdirSync(path.join(root, CURRENT_DIR));
  fs.mkdirSync(path.join(root, LEGACY_DIR));
  fs.writeFileSync(path.join(root, LEGACY_DIR, 'keep'), '1');
  const logs = [];
  const r = resolveUserDataDir(root, (m) => logs.push(m));
  assert.equal(r.reason, 'both-exist');
  assert.equal(r.dir, path.join(root, CURRENT_DIR));
  assert.ok(fs.existsSync(path.join(root, LEGACY_DIR, 'keep')));
  assert.equal(logs.length, 1);
});

test('搬迁失败（模拟旧版占用）→ 本次继续用旧目录，数据不丢', () => {
  const root = sandbox();
  fs.mkdirSync(path.join(root, LEGACY_DIR));
  const real = fs.renameSync;
  fs.renameSync = () => { const e = new Error('busy'); e.code = 'EBUSY'; throw e; };
  try {
    const r = resolveUserDataDir(root);
    assert.equal(r.reason, 'rename-failed');
    assert.equal(r.dir, path.join(root, LEGACY_DIR));
  } finally {
    fs.renameSync = real;
  }
});

let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log(`  ✔ ${name}`); } catch (err) { failed++; console.error(`  ✘ ${name}\n    ${err.message}`); }
}
console.log(failed ? `[用户数据目录] ${failed} 项失败` : `[用户数据目录] ${cases.length} 项全部通过`);
process.exit(failed ? 1 : 0);
