/**
 * 打包脚本（package-app.mjs）的参数解析和暂存 package.json 的拼装，拆成纯函数以便回归脚本测试。
 *
 * 测试包：`--version <x.y.z> --test-user-data-dir <绝对路径>`。
 *   - 只改暂存目录 package.json 的版本，不改仓库根的；
 *   - 把 lyraeTestUserDataDir 写进暂存 package.json，主进程（electron/main.cjs）见到它就固定用该目录当用户数据目录，
 *     覆盖命令行的 --user-data-dir。整包更新后安装器经资源管理器拉起新版，命令行开关和环境变量都会丢，
 *     本机验收更新只能靠写进包里的目录，新进程才不会落到用户的真实资料上。
 *   - 正式构建绝不能带这个字段：没给 --test-user-data-dir 时由 assertTestFieldPolicy 断言它不存在。
 */
import path from 'node:path';

const PLATFORMS = { '--win': 'win', '--mac': 'mac', '--linux': 'linux' };
const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** 取 `--name value` 或 `--name=value` 的值；没有这个参数返回 undefined，给了但没值返回 ''。 */
function optionValue(argv, name) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === name) return argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[i + 1] : '';
    if (a.startsWith(`${name}=`)) return a.slice(name.length + 1);
  }
  return undefined;
}

/**
 * @param {string[]} argv 不含 node 和脚本名
 * @returns {{ platform: 'win'|'mac'|'linux', version?: string, testUserDataDir?: string }}
 * 参数不对时抛 Error（消息是给人看的中文）。
 */
export function parsePackageArgs(argv) {
  const platform = Object.entries(PLATFORMS).find(([flag]) => argv.includes(flag))?.[1];
  if (!platform) throw new Error('用法：node scripts/package-app.mjs --win | --mac | --linux [--version <x.y.z> [--test-user-data-dir <绝对路径>] [--test-native-shell]]');
  const version = optionValue(argv, '--version');
  const testUserDataDir = optionValue(argv, '--test-user-data-dir');
  const testNativeShell = argv.includes('--test-native-shell');
  if (version !== undefined && !VERSION_RE.test(version)) throw new Error(`--version 必须是 x.y.z，收到「${version}」`);
  if (testUserDataDir !== undefined) {
    if (version === undefined) throw new Error('--test-user-data-dir 必须和 --version 同时给');
    if (!testUserDataDir || !path.isAbsolute(testUserDataDir)) throw new Error(`--test-user-data-dir 必须是绝对路径，收到「${testUserDataDir}」`);
  }
  if (testNativeShell && version === undefined) throw new Error('--test-native-shell 必须和 --version 同时给');
  return {
    platform,
    ...(version !== undefined ? { version } : {}),
    ...(testUserDataDir !== undefined ? { testUserDataDir } : {}),
    ...(testNativeShell ? { testNativeShell: true } : {}),
  };
}

/** 暂存目录里最终的 package.json 内容（名字 / 版本 / 入口等取自根 package.json，保留装好的 dependencies）。 */
export function buildStagedPackage({ rootPkg, stagedPkg, version, testUserDataDir, testNativeShell }) {
  const pkg = {
    name: rootPkg.name,
    productName: rootPkg.productName,
    version: version ?? rootPkg.version,
    description: rootPkg.description,
    main: 'electron/main.cjs',
    // 根 package.json 暂时没有 author：不写的话 exe 的「公司名」会留着 Electron 自带的 GitHub, Inc.，安装信息的发布者也是空的
    author: rootPkg.author ?? 'Lyrae',
    license: rootPkg.license,
    dependencies: stagedPkg.dependencies,
    // 只在测试包里出现
    ...(testUserDataDir ? { lyraeTestUserDataDir: testUserDataDir } : {}),
    ...(testNativeShell ? { lyraeTestNativeShell: true } : {}),
  };
  for (const k of Object.keys(pkg)) if (pkg[k] === undefined) delete pkg[k];
  return pkg;
}

/**
 * 断言：没给对应测试开关时，最终 package.json 里不能有 lyraeTestUserDataDir / lyraeTestNativeShell；给了就必须吻合。
 * 违反就抛错——这是「正式包不会带测试字段」的最后一道闸。
 */
export function assertTestFieldPolicy(pkg, testUserDataDir, testNativeShell = false) {
  const has = Object.prototype.hasOwnProperty.call(pkg, 'lyraeTestUserDataDir');
  if (!testUserDataDir && has) throw new Error('正式构建的 package.json 里不能有 lyraeTestUserDataDir');
  if (testUserDataDir && pkg.lyraeTestUserDataDir !== testUserDataDir) throw new Error('测试包的 lyraeTestUserDataDir 与 --test-user-data-dir 不一致');
  const hasShell = Object.prototype.hasOwnProperty.call(pkg, 'lyraeTestNativeShell');
  if (!testNativeShell && hasShell) throw new Error('正式构建的 package.json 里不能有 lyraeTestNativeShell');
  if (testNativeShell && pkg.lyraeTestNativeShell !== true) throw new Error('测试包的 lyraeTestNativeShell 必须为 true');
}
