# Music Nebula 变更日志

> 维护约定：每次代码/文档改动后，在文件**顶部**（本说明之下）追加一条最新记录；编号 = 当前最大编号 + 1。
> 条目编号：`#N` 按时间递增（最早 `#1`、最新最大）；文件为倒序（最新在顶部），编号自上而下递减；编号跨分支统一（暂缺编号为另一分支独有条目占位）；2026-11-16 起单主线，编号直接递增。
> 条目格式：`#N — YYYY-MM-DD — 摘要`，内容包含：目标 / 改动点 / 验证方式 / 遗留与风险。

---

## #409 — 2026-12-04 — 更新 Worker 部署说明：GitHub Token 改为必需

- 目标：用户首次部署 `update.lyrae.top` 时，`/latest.json` 返回 `GitHub API HTTP 403`。Cloudflare 出口 IP 共用，匿名 API 额度被别人耗尽；配上只读 Token 后恢复正常（返回「没有非草稿 Release」，符合预期）。
- 改动点：`infra/update-worker/README.md` 第 2 步由「可选」改为「必需」，写明 403 现象、fine-grained 只读 Token 的建法、后台添加 Secret 的路径和到期提醒；第 3 步补上「也可以在后台网页部署」的做法。代码未改。
- 验证：纯文档改动；`pnpm build`、`pnpm qa` 全绿。
- 现状：Worker 已由用户在 Cloudflare 后台部署，并绑定 `update.lyrae.top`、配好 `GITHUB_TOKEN`。

## #408 — 2026-12-04 — 修 CI：Windows 打包找不到 Electron 本体

- 目标：#407 之后 CI 走到 Windows 打包，electron-builder 报 `electronDist does not exist: node_modules\electron\dist`。pnpm 11 默认不跑 electron 的安装脚本，于是本体没有下载。本机不报，是因为本机早就装好了。
- 改动点：`pnpm-workspace.yaml` 的 `allowBuilds` 和 `onlyBuiltDependencies` 加上 `electron`。补丁：重跑后仍报同样的错，所以 `scripts/package-app.mjs` 改成只在 `node_modules/electron/dist/electron.exe` 确实存在时才指定本地 Electron，否则由 electron-builder 自己下载（Mac、Linux 本来就是这样）。Windows 打包写死了从 `node_modules/electron/dist` 取本体，Mac 和 Linux 由 electron-builder 自己下载。
- 验证：本机 `pnpm install --frozen-lockfile` 通过；`pnpm build`、`pnpm qa` 全绿；推送后由用户再手动触发一次 CI。

## #407 — 2026-12-04 — 修 CI：pnpm 11 因未批准的构建脚本中止安装

- 目标：#406 修好工作流之后，手动触发的 CI 在 `pnpm install --frozen-lockfile` 处报 `ERR_PNPM_IGNORED_BUILDS`（`electron-winstaller@5.4.0`）退出。本机不报，是因为本机的依赖早就装好了。
- 改动点：`pnpm-workspace.yaml` 的 `allowBuilds` 明确写上 `electron-winstaller: false`。它是 electron-builder 带进来的 Squirrel 安装器依赖，我们打包用 NSIS，用不到它的安装脚本。
- 验证：本机 `pnpm install --frozen-lockfile` 通过；`pnpm build`、`pnpm qa` 全绿；推送后由用户再手动触发一次 CI 确认。

## #406 — 2026-12-04 — 修 CI：工作流文件因 job 级 env 用了 runner 上下文而整体无效

- 目标：用户手动触发 Release 工作流时发现，从 #400 起每次推送都有一条「失败」记录，运行名显示的是文件路径。原因是工作流文件本身无效：`package` 任务在 job 级 `env` 里用了 `${{ runner.temp }}`，而 runner 上下文只能在步骤里用。
- 改动点：`.github/workflows/release.yml` 把 `LYRAE_DIST_DIR`、`LYRAE_CACHE_ROOT` 从 job 级 `env` 挪到「构建桌面安装包」这一步的 `env`。只有 `scripts/package-app.mjs` 读这两个变量，所以只在这一步设就够。
- 验证：`pnpm build`、`pnpm qa` 全绿；推送后由用户手动触发一次工作流确认。
- 遗留：之前那几条失败记录不用管，以后的普通推送不会再触发这个工作流（它只认 `v*` tag 和手动触发）。

## #405 — 2026-12-04 — 自绘窗口栏与托盘验收通过，默认开启

- 目标：用户 2026-12-04 桌面验收 #398 那批原生外壳（U1–U3、U5、E12）全部通过，转为默认体验。
- 改动点：
  - `electron/main.cjs`：`NATIVE_SHELL` 默认开；正式包恒开，开发版可用 `LYRAE_NATIVE_SHELL=0` 临时关掉对照。
  - `docs/design/NEBULA_UI_SYSTEM.md`：新增 §9.10 窗口栏、§9.11 托盘菜单；§5.1 加 `--danger-fill` / `--danger-fill-active`；§12 写明关闭键红底是唯一背景色例外。规格来自 `agent-bridge/msgs/lyrae-titlebar-tray-spec.md`。
  - `CHANGELOG.md`（中英）补上自绘窗口栏、关窗缩托盘、托盘菜单、开机自启。
  - `docs/project/RELEASE_NATIVE.md`：U1–U3、U5、E12 状态改为已验收、默认开启。
- 验证：用户桌面逐项验收（三键悬停与红底、失焦、最大化、拖窗、顶部搜索感应、Dock 避让、关窗缩托盘与首次通知、托盘左右键与菜单、退出、设置「窗口」组），并确认任务栏缩略图按钮和系统媒体控制正常；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- 遗留：已知在很亮的封面背景上，最小化、最大化图标偏淡，用户实看后接受。

## #404 — 2026-12-04 — 门面素材换成用户亲拍版本

- 目标：用户自己录屏、截图，替换 README 的 GIF、三张截图和社交预览图。
- 改动点：
  - `docs/media/hero.gif`：取自用户录屏的 8.0–14.3 秒。片头 NVIDIA 录制提示和片尾录制面板都已剪掉，顶部系统窗口栏已裁掉。880 宽、10 帧/秒、5.4MB。
  - `docs/media/nebula.png`、`space.png`、`lyrics.png`：换成用户截图。播放条上的账号信息用户截图时已经遮住。
  - `docs/media/social-preview.png`：右侧换成新的星云截图（卡片放大），背景光改成和截图一致的粉紫色。源文件在被忽略的 `outputs/social/`。
  - README 中英两版的 GIF 替代文字改为「漫游、拉近看一张封面」。
- 验证：`pnpm build`、`pnpm qa` 全绿；GIF 逐帧查过首尾两帧，没有录屏界面入镜。
- 遗留：社交预览图要用户在仓库 Settings → Social preview 手动重新上传。

## #403 — 2026-12-03 — 发布第 2 步收尾：面向用户的 CHANGELOG、Issue 模板、社交预览图

- 目标：补齐仓库门面剩下的三件；文字由 Claude 起草、neon 审定。
- 改动点：
  - 新增 `CHANGELOG.md`：写给使用者的 0.9.0 版本说明（中文为主，后附英文）。只写默认开启的功能；自绘窗口栏、托盘、关窗缩托盘、开机自启仍挂开关等用户验收，验收后再补。
  - 新增 `.github/ISSUE_TEMPLATE/`：
    - `bug_report.yml`：版本、系统、涉及的平台、现象、复现、日志路径（`<userData>/logs/main.log`），外加两项必勾：已查重、没贴 Cookie / 令牌；
    - `feature_request.yml`：开头写明「绕过会员 / 解灰 / 下载受保护音频」的请求直接关闭，结尾必勾确认；
    - `config.yml`：关闭空白 Issue，首次打开被系统拦下的问题分中英两条引到 README 的下载一节。
  - 新增 `docs/media/social-preview.png`（1280×640）：左侧字标与一句话，右侧星云实拍出血。源文件在被忽略的 `outputs/social/`，需用户在仓库 Settings → Social preview 手动上传。
- 验证：`pnpm build`、`pnpm qa` 全绿；三个模板经 js-yaml 解析通过；预览图逐像素看过，无账号信息。
- 遗留与风险：自绘外壳验收通过后，CHANGELOG 要补「关窗缩到托盘、托盘菜单、开机自启」。

## #402 — 2026-12-03 — 更新转发 Worker `/latest.json` 代理返回正文并开放 CORS

- 目标：让官网（`https://lyrae.top` 等浏览器环境）可直接跨域 `fetch('https://update.lyrae.top/latest.json')` 读取版本与下载链接，避免 302 跳转至无 CORS 头的 GitHub 资产域而被拦截。
- 改动点：
  - `infra/update-worker/index.js`：
    - `/latest.json` 由 302 改为在 Worker 内定位最新非草稿 Release（含 prerelease）后跟随重定向拉取资产正文，经 `JSON.parse` 校验通过再直接返回 `200`（`Content-Type: application/json; charset=utf-8`、`Cache-Control: public, max-age=300`、`Access-Control-Allow-Origin: *`），正文同步写入 `caches.default` 缓存 5 分钟；上游拉取失败或内容非合法 JSON 时返回 `502` 且不缓存正文。
    - `OPTIONS /latest.json` 返回 `204`，附 `Access-Control-Allow-Origin: *` 与 `Access-Control-Allow-Methods: GET, HEAD, OPTIONS`；其它路径的 `OPTIONS` 保持返回 `405`。
    - `/latest.yml`、`/latest-mac.yml`、`/latest-linux.yml` 与带版本号安装包保持 `302` 不变。
  - `infra/update-worker/test.mjs`：保留原有 6 项测试，新增 `latest.json` 200 正文与 CORS/缓存、`OPTIONS` 预检、非 JSON/上游异常回 `502` 不缓存共 3 项测试（合计 9 项）。
  - `infra/update-worker/README.md`、`docs/project/ARCHITECTURE.md`：同步更新 `/latest.json` 路由与「发布与更新链路」描述。
- 验证方式：`node infra/update-worker/test.mjs`（9/9）、`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全部通过。
- 遗留与风险：Worker 仍待用户自行登录 Cloudflare 部署生效；真实 `fetch` 重定向行为与官网实测需在部署且存在公开 Release 资产后验证。

## #401 — 2026-12-03 — 发布第 2 步：仓库门面（中英 README、实拍素材、license 字段）

- 目标：GitHub 门面只叫 Lyrae，中文为主、另配英文版；画面用真实曲库实拍，帐号信息不入镜。
- 改动点：
  - `README.md` 重写（Claude 起草、neon 改定）：一句话定位、封面星云 / 九个平台 / 歌词舞台 / 光与空间、下载与首次打开说明（SmartScreen、Gatekeeper、`xattr -cr`）、四条使用声明、从源码运行、许可证与商标（指向 `TRADEMARKS.md`）。
  - 新增 `README.en.md`（neon 意译，Claude 校订三处：舞台名 Drift / Editorial / Spatial、same-recording fallback、海外平台排前）。
  - 新增 `docs/media/`：`hero.gif`（880×495，13 fps，约 7.9 MB）、`nebula.png`、`lyrics.png`、`space.png`（1760×990）。由 Antigravity hydrogen 用用户资料**副本**拍摄：启动前清空副本里 10 个平台的登录令牌，侧栏与帐号面板不入镜，收尾删除副本；原资料目录修改时间前后一致。
  - `package.json`：补 `"license": "GPL-3.0-only"`；`description` 改成与 GitHub About 同一句（exe 的 FileDescription 取 productName，不受影响）。
- 验证：`pnpm build`、`pnpm qa` 全绿；四张素材逐张看过，无昵称、头像、歌单名与会员提示。
- 遗留与风险：GitHub About / topics 需用户在网页上填（本机无 gh）；`hero.gif` 体积偏大，宣传前洗历史时可再压；许可证写的是 GPL-3.0-only，若想允许「或更新版本」需改成 GPL-3.0-or-later。

## #400 — 2026-12-03 — 发布第 1 步 C：CI 发布流水线（release.yml）与更新转发 Worker（update.lyrae.top）

- 起因：完善公开发布与自动更新服务端闭环（只建流水线与转发器，不打 tag、不建 Release、不部署、不推送）。
- 改动点：
  - **C1 GitHub Actions 发布流水线**：
    - 新增 `.github/workflows/release.yml`：支持 `workflow_dispatch`（可选覆盖 `version`，只打包并上传 Actions artifact）与 `push: tags: ['v*']`（构建四端产物并创建 GitHub Release，`< 1.0.0` 标 prerelease）；固定 Node 24、pnpm 11、缓存 pnpm store 与 `LYRAE_CACHE_ROOT` 下载目录；`preflight` 仅运行不联网纯本地单测（`pnpm build`、`build:main`、`check:arch`、本地回归与 Worker 单测）。
    - 新增 `scripts/ci-guard.mjs` 与 `scripts/make-latest-json.mjs`：tag 与根 `package.json` 版本核对、暂存目录无测试字段（`lyraeTestUserDataDir` / `lyraeTestNativeShell`）与无 `.exe / .dll / .node` 依赖复检、平台资产收集，以及汇总生成带 `https://update.lyrae.top/<文件名>` 链接的 `latest.json`。
    - `build/electron-builder.config.cjs` 与 `scripts/package-app.mjs`：Mac DMG 预留 `build/dmg-background.png`（有文件才启用）与左应用 / 右 `/Applications` 的 `contents` 图标位置。
    - `scripts/updater-regression.cjs` 新增 `make-latest-json`、`ci-guard` 与 Mac DMG 预留配置回归用例（总计 23 项）。
  - **C2 更新转发 Worker**：
    - 新增 `infra/update-worker/`（`index.js`、`wrangler.toml`、`test.mjs`、`README.md`），绑定 `update.lyrae.top`：
      - `/latest.yml`、`/latest-mac.yml`、`/latest-linux.yml`、`/latest.json`：查最新非草稿 Release（包含 `prerelease`）、`caches.default` 缓存 5 分钟，返回 `302` + `Cache-Control: no-cache`（可选环境变量 `GITHUB_TOKEN`，不存密钥）；API 异常返回 `502` 且不写入缓存。
      - 白名单正则表达式匹配带版本 `.exe` / `.dmg` / `.zip` / `.AppImage`（含 `.blockmap`），解析版本号直接 `302` 到 `github.com/violetsnowl/Lyrae/releases/download/v<版本>/<文件名>` 并附长缓存头；其余路径 `404`；只允许 `GET / HEAD`（其余 `405`）。
      - `node infra/update-worker/test.mjs`（6 项）接进 `package.json` 的 `qa:backend`。
  - **文档**：`docs/project/ARCHITECTURE.md` 新增「发布与更新链路」小节，说明 `tag → CI → Release → Worker → 客户端` 五环串联。
- 验证方式：
  - `node infra/update-worker/test.mjs`（6/6）与 `node scripts/updater-regression.cjs`（23/23）通过；`js-yaml` 解析校验 `.github/workflows/release.yml` 通过。
  - 本机按工作流步骤模拟 Windows 构建路径：`ci-guard --check-tag v0.1.0` → `pnpm package:win` → `--check-staging` → `--collect-assets` → `make-latest-json` 全通过，另用四平台产物清单验证完整 `latest.json` 生成与 15 项资产检查通过，模拟产物已全部清理。
  - 提交前 `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- 遗留与风险：
  - Mac / Linux 打包路径与 `.github/workflows/release.yml` 本身未在真实 GitHub Runners 上实际触发（受限不推送、不打 tag）；Worker 仅本地单测，待用户本人登录后用 `wrangler deploy` 上线并测 `curl -I https://update.lyrae.top/latest.json`。

---

## #399 — 2026-12-03 — 发布第 2 步：LICENSE（GPL-3.0 全文）与 TRADEMARKS.md

- 起因：仓库门面第一块。许可证早已定为 GPL-3.0（第 0 步），但仓库里一直没有 LICENSE 文件，GitHub 也识别不出许可证。
- 改动点：
  - `LICENSE`：GPL-3.0 官方全文，取自 gnu.org，674 行，未改一字。
  - `TRADEMARKS.md`：中英双语，由指挥与 neon 合写。依据 GPL-3.0 第 7 条 (e) 款，名称「Lyrae」和图标不在代码授权范围内：fork 发布修改版要换名字和图标；可以如实写明「基于 Lyrae」；各平台商标归各自所有者，Lyrae 与它们没有隶属关系。
- 不在本条：新 README（中文 + `README.en.md`）要等实拍素材到位后一起提交，免得仓库首页出现裂图。根 `package.json` 的 `license` 字段要等 CI 那一步提交后再补，避免和正在改 `package.json` 的执行方撞车。
- 验证：只改文档；`pnpm build`、`pnpm qa` 全绿。

---

## #398 — 2026-12-03 — 原生化第 2 批 · 自绘窗口栏（U1）、托盘与菜单（U3）、关窗缩托盘（U2）、开机自启（U5）与更新文案（E12）

- 起因：#394 清单 U1、U2、U3、U5、E12 与自绘窗口栏 / 托盘设计规格；整批先挂在开关 `LYRAE_NATIVE_SHELL=1`（或测试包 `--test-native-shell`）之后，默认关闭，待指挥看图及用户桌面验收后再打开。
- 改动点：
  - **开关与测试包参数**：
    - `electron/main.cjs` 新增 `NATIVE_SHELL`（非打包时读 `LYRAE_NATIVE_SHELL=1`，打包时读 `package.json` 的 `lyraeTestNativeShell` 测试字段）与 `--hidden` 静默启动；同步 IPC `nebula:shell-config` 暴露给渲染层 `window.nebulaAPI.nativeShell` / `platform`。
    - `electron/userDataLocation.cjs`、`scripts/package-args.mjs`、`scripts/package-app.mjs`、`scripts/updater-regression.cjs` 增加 `--test-native-shell`（需配合 `--version`，避免正式包误带测试字段）。
  - **U1 自绘窗口栏与顶栏搜索触发**：
    - `electron/main.cjs`：`NATIVE_SHELL` 下在 Windows / Linux 使用 `frame: false`（实测与 `titleBarStyle: 'hidden'` 的 Win11 DWM 圆角与 7px 阴影属性一致），Mac 使用 `titleBarStyle: 'hiddenInset'` 与 `setWindowButtonVisibility`。
    - 新增 `src/components/WindowControls.tsx` 与 `src/components/window-controls.css` 并接入 `src/App.tsx`：顶部 `36px` 拖动区（未最大化时顶部留 `4px` 触发区），中央 `140×20` 感应条配 `64×2` 细线（悬停 80ms 拉出 `.edge-top`、键盘 `Ctrl+K` / `Ctrl+F` / 非输入框 `/` 唤醒、`Esc` 收回，听歌模式淡隐）；右上角 `46×36` 三键与 `10px / 1.25px` 矢量图标，最小化/最大化仅图标微放大、关闭键破例用 `--danger-fill` 红色填充（浅色自适应时切换 `--danger-fill: #c83244`）。
    - 交互与顶栏避让：`src/hooks/edgePanels/useEdgePanels.ts` 关闭顶边栏自动划入，左右边缘触发顶部避让 `48px / 36px`；`src/components/dock/SideDock.tsx` 放行 `.wb-btns / .wb-sensor` 避免侧栏吃掉首击；`src/styles.css`、`src/components/listen/listen-space.css`、`src/components/OverlayStack.tsx`、`src/components/TooltipLayer.tsx` 将 `.edge-top`、`.sd-panel`、`.lyric-probe`、`.listen-exit`、`.ls-exit`、右键菜单与提示气泡避开顶部 `44–48px` 控制区。
  - **U2 / U3 / U5 托盘、玻璃托盘菜单、关窗与开机自启**：
    - 新增 `electron/tray.cjs` 与渲染层 `?tray=1` 入口（`src/main.tsx`、`src/components/TrayMenuApp.tsx`、`src/components/tray-menu.css`）：托盘提示随播放态切换 `Lyrae` / `歌名 — 歌手`；启动 10 秒后空闲预建 `256px` 卡片（`288px` 含 `16px` 透明阴影边距）自绘玻璃菜单并随封面 `extractEnvironment` 主色作柔光底色；`computeTrayMenuBounds` 适配下/上/左/右任务栏及多屏工作区，`lastBlurHideAt < 250ms` 防右键失焦瞬间重开，切歌动作保持菜单不关、`显示 Lyrae` / `退出` 执行对应动作与 `160ms / 100ms` 动效。
    - `src/lib/audio/mediaSession.ts`、`electron/preload.cjs`、`src/lib/playlist/ipcClient.ts` 扩展 `nebula:playback-state` 同步 `{ hasSong, playing, title, artist, cover }`。
    - `electron/main.cjs` 实现关窗缩到托盘与首次系统通知（`Lyrae 还在后台播放，可以从托盘图标退出`）、无托盘回退、单实例 `second-instance` 拉起、`--hidden` 下延迟最大化、托盘「退出」彻底退出与 `setLoginItemSettings({ openAtLogin, args: ['--hidden'] })`。
    - `src/components/AccountDock.tsx` 在「设置 › 外观」增加「窗口」分组（`关闭窗口时缩到托盘`、`开机时启动`）。
  - **E12 更新文案配合关窗**：
    - `src/lib/updater.ts`：`nativeShell` 开启时下载就绪提示改为「退出 Lyrae 后自动换上」，`scripts/package-smoke.cjs` 覆盖 `nativeShell` 测试包的开关 UI、关窗缩托盘与托盘页隔离单实例检查。
- 验证方式：
  - 默认开关关闭下运行 `pnpm build && pnpm qa && pnpm qa:backend && pnpm qa:electron`。
  - 开启 `LYRAE_NATIVE_SHELL=1` 跑通交互验证（关窗缩托盘、二次拉起、托盘上一首/播放/下一首不关菜单、无歌紧凑态、`显示 Lyrae`、开机自启与关窗退出切换）并生成 28 张截帧到 `lyrae-dist/review/`。
  - 打 `--test-native-shell` 测试包 `0.9.7` 与 `0.9.8`：静默安装 `0.9.7` 跑通 `pnpm qa:package`；模拟更新验证 `--hidden` 启动、10 秒空闲预建 `?tray=1`、文案切换为「退出 Lyrae 后自动换上」、点托盘「退出」彻底退出并自动完成 `0.9.8` 安装；验收完已卸载并清理全部测试产物。
- 遗留与风险：
  - 默认仍关闭 `LYRAE_NATIVE_SHELL`，待指挥审看 `lyrae-dist/review/` 截帧与用户桌面实测（真托盘右键弹出位置、透明动画、热键/Mac 红黄绿圆点）拍板后再默认开启并决定 `NEBULA_UI_SYSTEM.md` 破例项记法。

---

## #397 — 2026-12-03 — 原生化第 1 批收尾 · 系统媒体控制（E1）、应用身份（E2）、后台自动切歌（E3）与任务栏缩略图按钮（U4）

- 起因：#394 清单 E1、E2、E3、U4。把播放器接到系统媒体会话和任务栏缩略图按钮，补齐 Windows 应用身份、Apple Music 内嵌页面反抢占、以及 `setThumbarButtons` 时机重试和打包冒烟关窗句柄定位。
- 改动点：
  - **E2 应用身份**：`electron/main.cjs` 启动早期仅在 Windows 上调 `app.setAppUserModelId('top.lyrae.app')`，与 `build/electron-builder.config.cjs` 的 `appId` 一致（开发版共用该 ID；仅此一条无其它 `setAppUserModelId` 调用）。
  - **E1 系统媒体控制**：
    - 新增 `src/lib/audio/mediaSession.ts` 并挂在 `src/main.tsx`：统一把 `navigator.mediaSession` 的 `metadata`（歌名 / 歌手 / 专辑 + 512 / 256 封面）、`playbackState`、`setPositionState`（±1.5 秒漂移纠偏）与播放 / 暂停 / 上一首 / 下一首 / 进度条动作全部接到 `audioPlayer` 现有控制路径，并通过 `nebula:playback-state` / `nebula:media-command`（`electron/preload.cjs`、`src/lib/playlist/ipcClient.ts`）与主进程复用同一份播放态。
    - Apple Music 内嵌引擎防抢占：`electron/appleMusicEngine.cjs` 在内嵌视图加 `setAudioMuted(true)`，并在 `dom-ready` 注入 `DISARM_MEDIA_SESSION_CODE` 清空 `metadata` / `playbackState` 与禁用 `setActionHandler`（当前 Phase 1 曲目播放也已走主渲染层 `<audio>`，双保险防止内嵌官网页面抢走系统会话）。
  - **U4 任务栏缩略图按钮**：
    - 新增 `scripts/export-thumbar.mjs` 从 `icons.tsx` 矢量路径导出 `build/thumbar/` 下 16×16（含 `@2x`）白色上一首 / 播放 / 暂停 / 下一首图标；
    - 新增 `electron/thumbar.cjs` 封装三键状态映射（无歌时全部 `disabled`，有歌按 `playing` 切图标与提示文字）；
    - `electron/main.cjs` 暴露 `applyThumbar` 并接 `ready-to-show`、`show`、`did-finish-load`；首次返回 `false` 时在 600ms / 1800ms 补试。
  - **打包与验证工具**：
    - `scripts/package-app.mjs` 拷入 `build/thumbar/*.png`、`package-builder` 收进 `files`；
    - 新增 `scripts/media-session-regression.mjs`（接进 `package.json` 的 `qa:electron` 前置与 `native-regression.cjs` 覆盖 `thumbar`）、`scripts/smtc-probe.ps1`、`scripts/package-media-check.cjs`（修复 `searchSongs` 分组结果取 `.primary` 与 `fetchLyric` 结构化歌词行兜底）；
    - 修复 `scripts/package-smoke.cjs` / `package-media-check.cjs` 中用 `Get-Process.MainWindowHandle` 在本机误命中 `UAC_InputIndicatorOverlayWnd` 的问题，改为 `EnumWindows` 精确找可见 `Chrome_WidgetWin_1` 主窗口再发 `WM_CLOSE`（`0x0010`）。
- 验证：
  - `pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm qa:electron`（含 `native-regression`、`media-session-regression`、`electron-regression`）、`node scripts/applemusic-engine-regression.mjs`（30/30）全部通过。
  - 测试包 0.9.6（`--test-user-data-dir E:\CUFE\vibecoding\lyrae-dist\test-profile-native1-b`）`/S` 安装后 `pnpm qa:package` 全部通过（含 `WM_CLOSE` 588ms 干净退出与安全熔断校验）。
  - 后台切歌实测（`package-media-check.cjs`）：窗口 `SW_HIDE` 隐藏 130 秒期间 `<audio>` 连续 `ended` 自动切歌 6 次；短程 `SW_HIDE` 45 秒 / `SW_MINIMIZE` 25 秒实测 `ended → 换歌` 延迟均为 `-1~0ms`、恢复显示后歌曲名称与进度一致。
- 遗留与风险：
  - 当前自动执行环境位于隔离桌面 `exebox-...`，桌面外无 `Shell_TrayWnd`（`FindWindow('Shell_TrayWnd')=0`），在此环境中 Windows 任务栏 `setThumbarButtons`（包括空数组 `[]`）均返回 `false`，WinRT SMTC（`smtc-probe.ps1`）也观测不到本隔离桌面的窗口会话（渲染层内部 `navigator.mediaSession` 元数据与状态已核实就位）；这两项及任务栏图标实际观感与点击效果留待用户在真实桌面环境运行 `package-media-check.cjs` 实测并目测。
  - Apple Music 仅在渲染隔离引擎与单测（#30）验证了反抢占注入逻辑，未使用用户账号实测真实曲目播放。

---

## #396 — 2026-12-03 — 原生化第 1 批 · Electron 安全熔断（E9），安装后冒烟改用 CDP

- 起因：#394 清单 E9。打包出的 `Lyrae.exe` 默认能当 Node 解释器用（`ELECTRON_RUN_AS_NODE`）、认 `NODE_OPTIONS` 和 `--inspect`，是现成的任意脚本执行器，也更容易被杀软报毒。
- 改动点：
  - `build/electron-builder.config.cjs` 加 `electronFuses`：`runAsNode: false`、`enableNodeOptionsEnvironmentVariable: false`、`enableNodeCliInspectArguments: false`、`onlyLoadAppFromAsar: true`、`enableEmbeddedAsarIntegrityValidation: true`（Electron 43 在 Windows 上支持，打包、安装、启动都正常，没有关掉这一项）。`enableCookieEncryption` 不动（改它会让已有 Cookie 读不出来）；`grantFileProtocolExtraPrivileges` 也不动（界面就是 `file://` 加载）。
  - `scripts/package-smoke.cjs` 改写：Playwright 的 `_electron.launch` 依赖 `--inspect`，熔断后连不上，改成脚本自己 `spawn` 安装后的 `Lyrae.exe`，加 `--remote-debugging-port=<随机空闲端口>`，用 `chromium.connectOverCDP` 连渲染层。原有检查项一个不少，换了办法的几项：
    - 窗口标题：看页面 `<title>`（窗口标题就跟它走）；
    - userData：读 `logs/main.log` 第一行 `[启动] … userData=`（#395 加的）；
    - 汽水签名引擎页面：内嵌视图在 CDP 里是另一个页面目标，直接列页面地址；
    - 单实例：数主窗口页面目标，第二个进程自己退出；
    - kuromoji 罗马音、解灰闸 / 禁用桩：熔断后没法往主进程里塞脚本，新增 `scripts/package-smoke-asar.cjs`，由没打熔断的开发版 `electron.exe`（`ELECTRON_RUN_AS_NODE=1`）去读**安装目录里的** `resources/app.asar`（代码、依赖、字典都是安装后的真文件，只是运行壳不同）；
    - 关窗口：用 `CloseMainWindow()` 给主窗口发 WM_CLOSE（和用户点 × 一样），不再从主进程里 `close()`。
  - 新增检查：熔断状态静态读取（`@electron/fuses` 读安装后 exe）；正式包里真键盘 F5 / Ctrl+R / Ctrl+Shift+R 页面不重载、F12 / Ctrl+Shift+I 不开开发者工具（SendKeys，抢不到前台时这项跳过不算失败）；`logs/main.log` 已写出；`ELECTRON_RUN_AS_NODE=1` 运行安装后的 `Lyrae.exe` 不进 Node 模式（给它一段会写标记文件的 `-e` 脚本，没执行、进程还是正常应用，随后关掉）；带 `--inspect=9229` 启动，9229 没有监听（随后关掉）。
- 验证：
  - 测试包 0.9.5（`--test-user-data-dir` 指到 `lyrae-dist/test-profile-native1`）`/S` 静默安装，`pnpm qa:package` 全部通过（含上面全部新增项）。
  - 对照：没打熔断的开发版 `electron.exe` 同样的 `ELECTRON_RUN_AS_NODE=1 -e` 会写出标记文件、`--inspect=9229` 会监听，说明检查方法本身有效。
  - `pnpm build`、`pnpm qa` 全绿（本提交没动 `electron/`、`src/main`）。
- 遗留与风险：
  - 熔断是打包时写进 exe 的，开发版（`pnpm desktop`）不受影响，Playwright 的 `_electron` 回归脚本（`qa:electron` 等）照常用。
  - 完整性校验失败时 Electron 会直接拒绝启动；只要不手动改 `app.asar` 就不会触发，应用内更新是整包替换，不受影响（#392 的更新链路这次没有重测，留到最终打包验收一并核对启动）。

---

## #395 — 2026-12-03 — 原生化第 1 批 · 安全加固与日志（E4 / E5 / E6 / E7 / E8 / E10 / E11）

- 起因：#394 清单里不涉及新视觉的工程项。这一提交做安全加固和日志，不加任何可见元素。
- 改动点：
  - 新增 `electron/securityPolicy.cjs`（纯函数，可单测）：外链白名单、主窗口允许的导航、快捷键归类、崩溃重载节流、开发地址解析。
  - **E5 拼写检查**：主窗口、酷狗登录窗口、内嵌弹窗视图、Apple Music 引擎视图、汽水签名引擎视图的 `webPreferences` 都加 `spellcheck: false`。
  - **E6 拖文件进窗口**：主窗口 `will-navigate` 只放行 `dist/index.html`（查询串、哈希随意）和开发服务器同源，其余 `preventDefault` 并记日志。网页壁纸 iframe 的 `will-frame-navigate` 规则没动。
  - **E7 外链白名单**：`nebula:open-external` 和主窗口 `setWindowOpenHandler` 只放行 `http:` / `https:` / `mailto:`，其余拒绝并记日志（日志只留协议和主机，不记路径和查询串）。渲染层唯一的外链调用是 YouTube Music 设备码授权页（https），不受影响。
  - **E8 开发开关**：`VITE_DEV_SERVER_URL` 只在 `!app.isPackaged` 时读，正式包忽略。其余开关审计结果见下。
  - **E11 渲染进程崩溃**：主窗口 `render-process-gone`（reason 不是 `clean-exit`）记日志并自动 `reload()` 一次；60 秒内第二次不再重载，只记日志。
  - **E4 默认菜单与快捷键**：Windows / Linux `Menu.setApplicationMenu(null)`；Mac 设最简菜单（appMenu / editMenu / windowMenu）。所有 webContents 的 `before-input-event` 里：正式包吞掉 Ctrl/Cmd+R、Ctrl+Shift+R、F5、Ctrl+Shift+I、Cmd+Alt+I、F12；开发版去掉菜单后由这里直接提供刷新和开发者工具。输入框里的复制粘贴等不受影响，F11 全屏本来就只在菜单里，随菜单一起没有了。
  - **E10 日志**：新增 `electron/logger.cjs`。主进程 `console.log / info / warn / error` 同时写 `<userData>/logs/main.log`：带本地时间戳和级别，单文件 5MB 轮转，共保留 3 份（`main.log`、`.1`、`.2`），写入前统一脱敏（Cookie / Set-Cookie / Authorization 整行、Bearer、JWT、`token` / `password` / `secret` / `sid` / `musickey` 等字段的值），写不进去静默放弃。启动时记一行版本、系统、是否打包、资料目录。主进程未捕获异常经 `uncaughtExceptionMonitor` 记录（不改变原有处理方式）。渲染层只收 `console.warn` / `console.error`（含未捕获异常）转进同一份日志。不引入依赖，没有界面入口。
- E8 开关审计（`electron/`、`src/main`）：
  - `VITE_DEV_SERVER_URL`：正式包忽略（见上）。
  - `NEBULA_DATA_DIR`（`src/main/cookieStore.ts`）：只是 Node 环境（测试脚本）下的默认资料目录，Electron 主进程启动时一律用 `setCookieDataDir(userData)` 覆盖，保留。
  - `SPOTIFY_CLIENT_ID`：Spotify 公开的 PKCE 客户端 ID，不是机密，只能让授权走另一个应用，换不到我们的令牌，保留（想自备 ID 的用户有用）。
  - `NEBULA_HWND` / `NEBULA_X` / `NEBULA_Y` / `NEBULA_WE_EXE`：主进程自己写给子进程（PowerShell）的参数，不读外部值，保留。
  - `ProgramFiles` / `ProgramFiles(x86)`：系统变量，只用来找 Steam 目录，保留。
  - 命令行 `--user-data-dir`：Electron 原生开关，测试和资料副本用，保留（测试包写死目录时它被忽略）。
  - 命令行 `--update-feed=`：#392 已限定只认 `127.0.0.1` / `localhost` 回环地址，保留。
  - Electron / Node 层面的 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`、`--inspect`：留给 E9 的熔断。
- 日志里会打到敏感信息的地方（审计结果）：现有所有 `console.*` 已经是「只写固定文字」，没有任何一处打印请求头、Cookie 或令牌的值（登录相关日志只写「长度」「字段」之类的字样本身，数值都没打）。剩下的风险是 `err.message` 原样透传的几处（各适配器的「搜索失败」「歌单获取失败」、更新、Spotify）：库的错误信息理论上可能带地址。所以日志层统一脱敏兜底，不依赖各处自觉。
- 验证：
  - `scripts/native-regression.cjs`（接进 `qa:backend`）：外链白名单（拒 file / ms-settings / javascript / search-ms / data / 无协议，放行 https / mailto）、导航判断、快捷键归类、崩溃节流、开发地址、日志脱敏 / 轮转 / 写不进去，12 项。
  - 开发版（隔离资料目录）实测：应用菜单为空；`nebula:open-external` 给 file / ms-settings / javascript / search-ms / 无协议全被拒，https 和 mailto 放行；`window.open` 同；脚本 `location.href` 跳 file: 和 https: 都被拦、主窗口不动；用真实的系统鼠标从另一个窗口拖文件、拖链接进主窗口，主窗口不跳走（Electron 本身 `navigateOnDragDrop` 默认就是 false，所以拖放并不会触发导航，`will-navigate` 守卫是兜底，对照实验里摘掉守卫拖放也不跳）；`forcefullyCrashRenderer()` 第一次自动重载、页面恢复，紧接着第二次不再重载；输入框 Ctrl+A / X / V / Z / C 照常；真实键盘按 F5 / Ctrl+R / Ctrl+Shift+R 刷新、F12 / Ctrl+Shift+I 开开发者工具（开发版保留）。
  - `pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm qa:electron` 全绿（两条既有回归里断言 `webPreferences` 全等的地方补了 `spellcheck: false`）。
- 遗留与风险：
  - Mac 的菜单分支只能静态检查，没有 Mac 实测。
  - 正式包里 Ctrl+R 等快捷键被吞这一条，要等安装后冒烟（后续提交）才能在安装版上实测。
  - 渲染层每次加载会有一条 Electron 自己的 `Failed to construct 'URL'`（`renderer_init`）错误，基线版本就有，现在会进日志，不影响功能，没处理。

---

## #394 — 2026-12-03 — 原生软件化清单：打包成正式软件后的差异项一次定下来

- 起因：用户问起「点 × 之后怎样」「Windows 媒体浮窗能不能控制」，并发现主窗口还是系统标题栏。用户要求趁现在把开发版能凑合、做成正式软件就露馅的差异项全部翻出来定下来。
- 改动点：
  - 新增 `docs/project/RELEASE_NATIVE.md`。
  - 用户拍板的体验项：
    - 窗口栏全量自绘；
    - 点 × 缩到托盘继续放歌；
    - 托盘菜单自绘成玻璃样式；
    - 任务栏缩略图放上一首 / 播放 / 下一首；
    - 开机自启做成设置开关，默认关；
    - 自绘安装 / 卸载界面已评估，时机待定。
  - 指挥定的工程与安全项（E1–E12）：系统媒体控制、应用身份、后台播放降速、默认菜单与快捷键、拼写检查、拖文件导航、外链白名单、开发用开关、Electron 安全熔断、日志文件、渲染崩溃恢复、更新文案配合关窗。
  - 「先不做」的几项也记进清单。
  - `docs/README.md` 加索引。
- 验证：只改文档；`pnpm build`、`pnpm qa` 全绿。
- 遗留：清单各项都还是「待做」，按第 1 步后续简报逐项落地，每项做完回填变更编号。

---

## #393 — 2026-12-03 — 软件内对外名字统一为 Lyrae；设置里的「更新」分组改名「检查更新」

- 起因：用户决定软件内所有对外名字不用中文名「天琴」，统一用 Lyrae；同时把 #392 新加的「更新」分组改叫「检查更新」。
- 改动点：
  - 窗口标题（`index.html`）：天琴 → Lyrae。
  - 安装器（`build/electron-builder.config.cjs`）：开始菜单 / 桌面快捷方式名 `shortcutName` 天琴 → Lyrae；卸载列表显示名 `uninstallDisplayName` 天琴 Lyrae → Lyrae。还没发过任何版本，现在改不会留下重复的快捷方式。
  - 设置 › 外观：分组标题「更新」→「检查更新」；那一行的名称「天琴 v<版本>」→「Lyrae v<版本>」。
  - 更新提示（`src/lib/updater.ts`）：「下次打开 Lyrae 时自动换上」「Lyrae v<版本> 发布了，可以在 设置 › 外观 里下载」。
  - Spotify 授权回调页（`electron/main.cjs`）：「回到 Lyrae」。
  - 解灰禁用桩的报错文字（`scripts/package-app.mjs`）：「Lyrae 不支持解灰」。
  - `scripts/package-smoke.cjs`：断言随之改为 Lyrae 和「检查更新」。
- 不改：内部代号 Nebula、代码注释里的历史叫法、设计文档和变更记录里的旧条目。README 和对外文档的叫法留到发布第 2 步统一处理。
- 验证：`pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm qa:electron` 全绿。安装包没有重打，安装后冒烟留到下一次打包时跑。

---

## #392 — 2026-12-03 — 发布第 1 步 B：应用内整包更新（本机模拟服务器验通 0.9.0 → 0.9.1）

- 目标：桌面端能自己发现新版、下好、装上。真实更新地址 `https://update.lyrae.top` 还没上线（第 1 步 C），本步只在本机用模拟服务器验通。
- 改动点：
  - 依赖：`electron-updater@6.8.12`（electron-builder 26 对应的 `v26` 标签）；根 `package.json` 与 `build/app-deps`（含重新生成的锁文件，只新增 15 个包）版本一致。打包脚本的「不许出现 exe / dll / node」硬检查照常通过，没放宽。
  - 新增 `electron/updater.cjs`（纯逻辑可单测）：Windows / Linux 用 electron-updater（`autoDownload`、`autoInstallOnAppQuit`，不写 `publisherName`，库的 `verifySignature` 在没有它时直接跳过校验）；Mac 不加载 electron-updater，`fetch` 读 `<地址>/latest.json`（`AbortSignal.timeout(15000)`），有新版进 `manual`；看门狗 60 秒；应用 ready 后 15 秒首查、每 6 小时一次，同一时刻只跑一个检查；开发版 `disabled`；`--update-feed=<url>` 只认 `http://127.0.0.1:<端口>` / `http://localhost:<端口>`（打包版也认，本地模拟验收入口）；出错只 `console.warn('[更新] …')`、状态 `error`，不弹任何对话框；「去下载」只放行 `https://` 且主机为 `lyrae.top` / `update.lyrae.top` / `github.com`，地址取自主进程状态，渲染层传不进来。
  - `electron/main.cjs` / `preload.cjs`：5 个 IPC（`nebula:update:state` / `check` / `install` / `open-download`，推送通道 `nebula:update:changed`），「现在重启」和「去下载」只认主窗口主框架；`quitAndInstall(true, true)`。
  - 测试包：`scripts/package-app.mjs` 加 `--version <x.y.z>`（只改暂存目录的版本）和 `--test-user-data-dir <绝对路径>`（必须和 `--version` 同给；往暂存 `package.json` 写 `lyraeTestUserDataDir`；产物到 `lyrae-dist/test-builds/<版本>/`；日志醒目打印「这是测试包」）。参数解析和暂存 `package.json` 拼装拆到 `scripts/package-args.mjs`，没给测试目录时断言最终 `package.json` 没有该字段（写前写后各断一次）。`main.cjs` 顶部读应用自己的 `package.json`，有 `lyraeTestUserDataDir` 且是绝对路径就直接当 userData，优先于命令行 `--user-data-dir`、跳过搬迁逻辑（理由写在注释里：更新后安装器经资源管理器拉起新版，命令行开关和环境变量都会丢）。
  - `build/electron-builder.config.cjs` 加 `publish: { provider: 'generic', url: 'https://update.lyrae.top' }`；打包仍用 `publish: 'never'`，实测 `app-update.yml`（指向生产地址）和 `latest.yml` 照样生成。
  - 界面（设置 › 外观，样式全部复用现有类和 Token）：「性能」之后加「更新」分组，一行：名称「天琴 v<版本>」，小字随状态变，行尾按状态放刷新图标按钮（`data-tip="检查更新"`，检查中旋转、此时点击无效，只有手动那次结果是「已是最新」才换勾 1.5 秒）/「现在重启」/「去下载…」/ 什么都不放；页脚只剩「下次打开会回到…」。同一版本的 Toast 只提示一次（版本号记在 localStorage `music-nebula.update-notified`），入口在 `useOverlays` 里，用现有 Toast 计时。浏览器预览里整组不显示。样式只在 `panel-kit.css` 加了一段「行内只有图标可点」的按钮外观清零和悬停规则（仍是自身提亮 + 放大 1.08）。渲染层状态在 `src/lib/updater.ts`。
  - 回归：新增 `scripts/updater-regression.cjs`（21 项，接在 `qa:backend` 末尾）：版本比较、`--update-feed` 只认回环、`latest.json` 解析和按架构选链接、下载地址白名单、`lyraeTestUserDataDir` 只认绝对路径、DEFAULT_FEED 与打包配置一致、打包参数与「正式包没有测试字段」、状态机（假的 electron-updater / fetch：checking → downloading → ready、出错、看门狗、同时只一个检查、Mac 不加载 electron-updater、「去下载」白名单）。
  - `scripts/package-smoke.cjs`：加 `--expect-version` / `--test-user-data-dir`（测试包的版本和 userData 不是仓库根的 / 脚本自建的）；关于页检查改为认「更新」分组里的「天琴 v<版本>」。
- 退出路径审计：`electron/` 和 `src/main` 里没有 `process.exit` / `app.exit` / `will-quit`；`before-quit` 只有 audioProxy / wallpaperLive / qqRenew / appleEngine / updater 的收尾，没有 `preventDefault`、没有等异步；`window-all-closed` 直接 `app.quit()`；窗口 `close` 只存窗口位置；唯一的 `preventDefault` 是网页壁纸 iframe 的导航拦截。所以没有加 `isQuittingForUpdate`。汽水资源服务（`qishuiLogin.ts` 的 assetServer）和 Spotify 回调服务不在退出时显式关闭，但都跑在主进程里，随进程结束；实测关窗口后进程 0.5 秒内退出（退出码 0）、无残留。
- 验证：
  - `pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（含新回归）、`pnpm qa:electron` 全绿。
  - 开发版界面（隔离资料目录、隐藏窗口）：外观页最后是「更新」分组，写着「开发版不检查更新」，行尾无按钮；页脚只剩「下次打开会回到这次的歌单和正在播放的歌」。
  - `lyraeTestUserDataDir` 探针：`--version 0.0.1` 测试包，`/S` 安装，带 `--user-data-dir=<A>` 启动，`userData` 是写进包里的 B，B 有新写入，A 是空的；卸载并删 A、B。
  - 本地模拟整包更新（两个测试包同一个测试目录；模拟服务只听 127.0.0.1，支持单段和多段 Range，限速约 20 MB/s）：`app-update.yml` 指向 `https://update.lyrae.top`，0.9.1 产物有 `latest.yml`；0.9.0 带 `--update-feed` 启动，状态流 `idle → checking → downloading（0、12、23、34、46、57、68、80、91、99）→ ready`，约 9 秒；设置里「v0.9.1 已下好，下次打开天琴时自动换上」+「现在重启」；Toast 出现一次；点「现在重启」后旧进程 0.4 秒退出，静默安装器跑 20.7 秒，1.8 秒后新的 `Lyrae.exe` 自动起来，exe 版本 0.9.1，测试目录有新写入；带参数再启动：版本 0.9.1、数据标记还在、不再弹 Toast。
  - 退出时自动安装：卸载重装 0.9.0 并清缓存后等到 `ready`（这次服务器上有 0.9.0 的 blockmap、本机有旧安装器副本，走的是差分：To download 1,230 KB / 146,365 KB，约 1 秒），直接关窗口，进程 0.5 秒退出，2.4 秒后静默安装器自动启动、跑 13.7 秒，之后 20 秒内没有自动拉起应用，再带参数启动是 0.9.1；上一版已经提示过的 0.9.1 不再弹 Toast。第一轮（整包）因为服务器上没放旧版 blockmap，请求 404 后自动退回整包下载，同样 `ready`。
  - 出错不打扰：停掉模拟服务后手动点「检查更新」，2 秒内进 `error`，小字「这次没查到更新，稍后会再试」，对话框调用 0 次、窗口数 1，主进程日志有 `[更新]` 警告；再点一次仍能发起检查。手动那次「已是最新」换勾 1.5 秒，后台自动检查和出错都不换勾。
  - `qa:package -- <Lyrae.exe> --expect-version 0.9.1 --test-user-data-dir <目录>` 对装好的 0.9.1 全过；静默卸载后等 10 秒，安装目录、快捷方式、卸载登记项都干净，测试目录、模拟服务目录、更新下载缓存已删。
- 遗留与风险：
  - 本机的 Claude 桌面端是 MSIX 打包应用，`%LOCALAPPDATA%` 根下新建的目录被虚拟化，目录内 `rename` 报 `EXDEV`，会让 electron-updater 的下载收尾失败（第一轮验收就这样卡在 `error`）。这是本机环境的问题，用户机器不会有；验收时只给被测的 `Lyrae.exe` 进程设了 `LOCALAPPDATA` 环境变量指到 E 盘，不改代码。
  - Linux 非 AppImage（比如 deb 安装）时 electron-updater 会在下载阶段报错，表现为 `error` 状态，设置里写「这次没查到更新，稍后会再试」；本步没单独处理，AppImage 之外的 Linux 形态要到第 3 步 CI 时再定。
  - 下载进度封顶显示 99%，`ready` 才是 100%。
  - 看门狗超时后 electron-updater 内部那次检查还可能挂着；下次检查会复用它（库的行为），再次超时再报错，状态不会卡住。
  - 验收中 `%APPDATA%\Lyrae` 目录修改时间变过几次，变的只有 `lyric-cache.json`（用户开着的开发版放歌时写的；测试包的资料目录是测试目录，从不取歌词）；其余条目都没变。

---

## #391 — 2026-12-03 — 发布第 1 步 A 追加：解灰引擎不进安装包、music-metadata 版本对齐、安装包冒烟脚本进仓库

- 起因：检查 #390 的 `app.asar.unpacked` 发现里面有 node-windows 的 `sudo.exe`（提权）和 `winsw.exe`（装 Windows 服务）。它们来自网易云库经 `@neteasecloudmusicapienhanced/unblockmusic-utils` 拉进来的整套解灰服务端 `@unblockneteasemusic/server`。这类 exe 是杀软启发式报毒的头号目标，而且解灰引擎本身就不该出现在天琴的安装包里（#389 的闸只是不调用它）。
- 改动点：
  - `scripts/package-app.mjs`：`npm ci` 之后把 `unblockmusic-utils` 换成禁用桩（只有 `package.json` + `index.js`，只导出 `matchID`，调用即抛「天琴不支持解灰」）。库里对它的用法只有 `matchID`（`song_url_match.js`、`song_url_v1.js`、`server.js`）；`song_url_v1.js` 在函数体开头无条件 require 它，直接删掉会让网易云取链挂掉，所以用桩。再删掉 `@unblockneteasemusic`、`node-windows`，并按 Node 的解析规则从依赖根走一遍，清掉因此无人依赖的包（44 个顶层包：pino 全家、chalk 全家、args、readable-stream、safe-buffer、xml、https 等；与按锁文件独立算出的清单逐个一致）。
  - 脚本里的硬检查（命中任何一条就让打包失败）：暂存 `node_modules` 里出现 `.exe` / `.dll` / `.node`；出现 `@unblockneteasemusic` 目录；`unblockmusic-utils` 不是桩（内容必须逐字等于脚本里的桩）。
  - 根 `package.json` 的 `music-metadata` 从 `^11.14.0` 改为 `11.16.1`，与 `build/app-deps` 一致（app-deps 的 `package.json` 与锁文件同步重新生成），开发 / qa 跑的就是发出去的那个版本。
  - `scripts/package-smoke.cjs` + `pnpm qa:package -- <安装后 Lyrae.exe>`（不接进 `qa` 链）：把 #390 验收用的冒烟收进仓库。脚本自己在 `lyrae-dist/tmp-userdata/` 下建一次性资料目录，所有启动都带 `--user-data-dir`，跑完删除；新增两项检查——`app.asar.unpacked` 里没有 exe / dll / node、包里的解灰引擎是桩。文件头注明卸载后要等 8 秒以上再检查。
- 验证：
  - 从零 `pnpm package:win`：安装包 142.68 MB（原 143.92）、`app.asar` 57.01 MB（原 61.1）、`app.asar.unpacked` 16.97 MB（原 17.12），unpacked 里 0 个 exe / dll / node。
  - `/S` 静默安装后 `qa:package` 全过：网易云二维码、不登录搜索、汽水签名引擎、kuromoji、解灰闸与桩、单实例、关窗口无残留；另在安装后的进程里单独调了一次 `song_url_v1`（带 `unblock=true`，一首歌），闸删掉该字段，走官方取链，拿到链接。`/S` 静默卸载后等 10 秒，安装目录、快捷方式、卸载登记项都干净。全程带测试资料目录，没碰 `%APPDATA%\Lyrae`（修改时间前后都是 07:21:43）。
  - `pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm qa:electron` 全绿。
- 遗留与风险：
  - 桩只覆盖库现在用到的 `matchID`；将来升级网易云库、它在别处新用了 `unblockmusic-utils` 的别的导出时，会在调用处报「不是函数」，到时要看一眼并按需往桩里补抛错函数（硬检查会先确认桩没被动过）。
  - 清理无人依赖的包是按 `dependencies` / `optionalDependencies` / `peerDependencies` 走的；库内部若有「没声明就直接 require」的写法，这一步不会替它兜底，安装后冒烟走过网易云（搜索、二维码、取链）、汽水、kuromoji；安装后的本地音乐导入（`music-metadata`）没有专门测。

---

## #390 — 2026-12-03 — 发布第 1 步 A1：本地干净打包（electron-builder，Windows 先过）

- 目标：能从仓库一条命令（`pnpm package:win`）打出 NSIS 安装包；Mac / Linux 配置先写对，留给第 3 步 CI。
- 改动点：
  - 依赖：devDependency 加 `electron-builder@26.18.0`（pnpm 的 node-linker 不动）。
  - 依赖清单：`build/app-deps/package.json` + `package-lock.json`（打包只读，不改写；要升级时单独手动重新生成）。列的是后端 bundle 之外、运行时要按包读的 4 个包：`@neteasecloudmusicapienhanced/api`、`qrcode`、`kuromoji`，外加 `music-metadata`——简报只列了前三个，但 `electron/main.cjs` 本地音乐导入在运行时 `import('music-metadata')`，不带它打出来的包导入本地音乐会报错。版本范围与根 `package.json` 一致；锁文件里 `music-metadata` 解析为 11.16.1（网易云库自己要 ^11.16.1，npm 去重成一份），开发环境（pnpm）里是 11.14.0。
  - `scripts/package-app.mjs`：按顺序——清空 `lyrae-dist/staging` → 拷依赖清单 → `npm ci --omit=dev` → 装完再改写暂存目录的 `package.json`（名字 / 版本 / main / 描述取自根；保留 dependencies）→ 拷运行时文件（`dist/`、`dist-main/`、`electron/*.cjs`、`src/main/login/qishui-sign-engine/`、`build/icon.*`，相对位置与仓库一致）→ 调 electron-builder。下载缓存（`ELECTRON_CACHE` / `ELECTRON_BUILDER_CACHE` / `npm_config_cache`）由脚本在自己的进程里指到 `E:\devtools`，不改系统环境变量；产物与暂存目录在仓库外的同级目录 `lyrae-dist/`（可用 `LYRAE_DIST_DIR`、`LYRAE_CACHE_ROOT` 覆盖）。`electronVersion` 从 `node_modules/electron/package.json` 读出传入；`electronDist` 只在「本机打 Windows」时传，不写进配置。
  - `build/electron-builder.config.cjs`（选 cjs 而不是 yml：electronVersion / 输出目录 / electronDist 都是打包时才知道的值，且要写注释）：appId `top.lyrae.app`、productName `Lyrae`；`files` 显式列出运行时目录；`asarUnpack` 只有 `node_modules/kuromoji/dict/**`；NSIS 一键安装、`perMachine: false`、`deleteAppDataOnUninstall: false`（显式）、快捷方式名「天琴」、卸载显示名「天琴 Lyrae」、不写 `publisherName`；Mac 配 dmg + zip 的 arm64 / x64、ad-hoc 签名（`identity: "-"`）、`hardenedRuntime: false`；Linux 配 AppImage。
  - 根 `package.json`：加 `description`（取自 README 标语）和三个脚本 `package:win` / `package:mac` / `package:linux`。
  - 暂存 `package.json` 的 `author`：根 `package.json` 还没有，脚本暂时兜底为 `Lyrae`，否则 exe 的「公司名」会留着 Electron 自带的 GitHub, Inc.，安装信息的发布者也是空的。要换成正式主体名时，在根 `package.json` 加 `author` 即可。
- 验证：
  - `pnpm package:win` 从零（先删 staging / 产物）跑通；`pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm qa:electron` 全绿（本步没动 `src/` 与 `electron/`，后两项与 #389 同树）。
  - 安装包实测（静默安装到 `%LOCALAPPDATA%\Programs\Lyrae`，全程带 `--user-data-dir=` 测试目录，没碰 `%APPDATA%\Lyrae`）：窗口标题「天琴」、主界面渲染、关于页版本号读真实值、网易云二维码、不登录搜索、汽水签名引擎页面加载、kuromoji 罗马音转写、主进程日志无 `Cannot find module` / `ENOENT`、单实例（第二个进程自己退出、窗口数不变）、关窗口后无进程残留、开始菜单和桌面快捷方式「天琴」、`/S` 静默卸载干净。
  - 网易云接口库不需要 unpack（在 asar 里照常加载模块）；汽水签名引擎不需要 unpack（本地 HTTP 服务在 asar 里读得到）。
- 遗留与风险：
  - 安装目录的实际大小写是 `...\Programs\lyrae`（NSIS 一键安装取 `name` 而不是 `productName`），Windows 不区分大小写，路径等价。
  - NSIS 卸载器是异步自删：目录约 5 秒、快捷方式约 6 秒才消失，卸载后要等 8 秒以上再检查。
  - 打包没签名：Windows 会有 SmartScreen 提示，自动更新的签名校验暂时用不了。
  - 打包过程会在 C 盘系统临时目录里短暂放 electron-builder 的中间文件（`%TEMP%\t-*`），用完即删；没有往 C 盘缓存目录写东西。

---

## #389 — 2026-12-03 — 发布第 1 步 A2：单实例锁、版本号读真实值、网易云「解灰」防护闸

- 目标：打包前的三件小事，各自独立，合成一次提交。
- 改动点：
  - 单实例锁（`electron/main.cjs`）：`app.requestSingleInstanceLock()` 放在 userData 路径确定之后、加载后端和起任何本地服务之前（锁跟 userData 目录绑定，放早了会在默认的 `%APPDATA%\Lyrae` 里建锁、和用户开着的天琴互相锁住）。拿不到锁的第二个实例立刻 `app.quit()` 并停止往下执行，不建窗口、不起服务；第一个实例在 `second-instance` 里把窗口恢复并拉到前面。
  - 版本号（`main.cjs` / `preload.cjs` / `ipcClient.ts` / `AccountDock.tsx`）：新增 IPC `nebula:app-version`（返回 `app.getVersion()`），关于页「天琴 Lyrae v…」读它；没有桌面接口的浏览器预览里不显示版本。以后自动更新认的也是 `app.getVersion()`，壳子和界面只有一个版本来源。
  - 解灰防护闸（`src/main/ncm/ncmApi.ts`）：网易云接口库自带的 `@neteasecloudmusicapienhanced/unblockmusic-utils`（从别的音源找替代链接）违反「不绕过付费权限」红线。我们的代码没调用，现在让它不可能被误触发——`callNcmModule` 入口拒绝名字含 `match` / `unblock` 的模块（不分大小写，不会去加载它），并删掉入参里的 `unblock` 字段（`song_url_v1` 带 `unblock=true` 就会走解灰）。库里 `unblockmusic-utils` 的引用点只有 `module/song_url_match.js`、`module/song_url_v1.js`（顶部无条件 require，`unblock=true` 才调用）、`server.js`（Express 服务，我们不加载），名字不含这两个词的没有漏网。
  - 回归：`backend-smoke.mjs` 新增 3 项（拒绝清单 + 我们用到的模块不误伤、unblock 字段被删且不改原对象、`callNcmSafe('song_url_match')` 返回 null 不发请求）。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`、`pnpm qa:electron`（`isolatedProfile: true`）全绿。单实例在安装后的真实进程里的表现见第 1 步 A 的验收。
- 遗留与风险：被一刀切挡掉的 `audio_match` / `cloud_match` / `search_match` / `search_multimatch` 我们都没用；将来真要用其中某个（比如搜索的多重匹配），要在 `guardNcmCall` 里单开例外。

---

## #388 — 2026-12-03 — 修复数据目录搬迁误判：空的 Lyrae 目录让旧数据没被搬过来

- 现象：用户运行 #386 后打开软件是全新界面，像数据全没了。真实数据其实原样在 `%APPDATA%\music-nebula`（552 MB），一点没丢。
- 原因：启动前已经存在一个空的 `%APPDATA%\Lyrae`（2026-12-03 06:58 建，具体由哪次启动建的没能还原；探针实测 Electron 首次启动不会在脚本运行前自动建它）。#386 的规则是「新旧都在就以新的为准、旧的不动」，于是用了空目录。终端日志「新旧目录同时存在」佐证。
- 改动点：
  - `electron/userDataLocation.cjs`：改用标记文件 `.lyrae-userdata`，只有带标记的 Lyrae 才算正式在用的新目录。
  - 不带标记的 Lyrae 遇上旧目录时，先把它挪到 `Lyrae.unused-<时间戳>`（不删），再把旧目录搬过来并打标记。
  - 挪不开、搬失败时，本次回退用旧目录，并尽量把挪开的目录还原。
  - 全新安装、只有新目录的情况都补打标记。
  - 回归：`userdata-location-regression` 增至 8 项。新增的三项：这次的真实场景、新目录被占用、标记写入。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`、`pnpm qa:electron`（`isolatedProfile: true`）全绿，跑完后真实的两个目录都原样在。
- 遗留：用户下次启动时才真实搬迁；空目录会留在 `Lyrae.unused-*`，确认无误后可删。

---

## #387 — 2026-12-03 — 发布前合规收口：酷我登录后才取链，酷狗按真实会员状态传参

- 目标：发布第 0 步红线是「不绕过付费权限」，核查跨平台兜底后发现两处越线。用户定了折中方案：保留游客兜底（等同用户自己打开那个平台），只修越线的两处；QQ、酷狗的试听识别按用户决定不加，避免平白掉播放成功率。
- 核查结论（只读子代理调研，主对话抽查关键代码）：
  - Apple Music 不播 Apple 音频（`fetchSongUrl` 恒为 null，靠兜底出声），无任何解密或 DRM 代码，官方 Electron 不带 Widevine，令牌只留在官方页面里。没有问题。
  - 酷我取链接口 `convert_url3` 匿名请求，不经过任何账号权益，可能拿到会员曲整曲。越线。
  - 酷狗手机路由有 token 就固定报 `vip=1`，与账号是否会员无关，等于冒充会员。越线。
- 改动点：
  - `kuwoAdapter.fetchSongUrl`：没有酷我登录态（userid + sid）直接返回 null，不发请求。放在适配器入口，本平台直取、自动兜底、预合并来源、手动切换都受影响。
  - `platformRouter`：酷我和波点一样，游客状态不进兜底顺序；`songResolver.listPlayableSources` 手动切换列表同样排除游客酷我。
  - `kugouAdapter`：手机路由先查真实会员状态（`probeVip`，有 5 分钟缓存），按它传 `vip`；探测失败按非会员处理。
  - 回归：`kuwo-regression` 取链用例改用登录态，新增「未登录不取链、0 次请求」；`router-regression` 改为游客酷我不进兜底、登录后照常被选中；`kugou-login-regression` 新增「非会员报 65530、会员报 1」。
  - 文档：`PLATFORM_MATRIX.md`、`ARCHITECTURE.md`。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（酷我 23 项、路由 25 项、酷狗 25 项都在内）全绿。没有用真实账号实测取链，按约定不批量取播放地址。
- 遗留与风险：
  - 没登录酷我的用户，酷我来源的歌只能靠别家兜底，兜底成功率会比以前低。
  - 登录后酷我的取链接口是否按会员权益放行，仍由酷我服务端决定，客户端没有再加判断。
  - QQ、酷狗不识别试听，偶尔可能把试听片段当整曲播（用户接受）。

---

## #386 — 2026-12-03 — 对外品牌改名为天琴 / Lyrae，用户数据目录固定为 Lyrae 并自动搬迁

- 目标：发布第 0 步定的对外品牌落地。只改用户看得到的名字；内部代号 Nebula、`NEBULA_*` 环境变量、`music-nebula.*` 本地存储键、冻结设计文档一律不动。
- 改动点：
  - `package.json`：`name` 改为 `lyrae`，新增 `productName: "Lyrae"`。
  - 界面文字：`index.html` 窗口标题改为「天琴」；关于页（`AccountDock.tsx`）改为「天琴 Lyrae v0.1.0」；Spotify 授权回调页改为「回到天琴」（`electron/main.cjs`）；README 标题改为「天琴 · Lyrae」（正文留到第 2 步重写）。
  - 用户数据目录：新增 `electron/userDataLocation.cjs`，`main.cjs` 启动最前面把 userData 固定为 `<appData>/Lyrae`，从此和产品名脱钩。第一次启动新版时，把旧的 `<appData>/music-nebula` 整个改名搬过去（在 app ready 之前做，这时还没有文件锁；cookie 的 DPAPI 密钥随 Local State 一起走）。规则：新旧目录都在时用新的、旧的不动不合并；搬迁失败（比如旧版还开着）就本次继续用旧目录，下次再试。
  - 显式指定过数据目录时不搬、不改：命令行 `--user-data-dir`，或测试启动器在加载 `main.cjs` 前已经 `setPath('userData')`（`electron-regression`、`perf-launch`）。这一条是复核时补的，否则跑测试会把真实资料搬走。
  - 回归：新增 `scripts/userdata-location-regression.cjs`（5 项，全部在系统临时目录里造假目录），接入 `qa:backend`。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（含新增 5 项）、`pnpm qa:electron`（`isolatedProfile: true`）全绿。跑完后真实的 `%APPDATA%\music-nebula` 原样在、未被搬动。用 Electron 实测「是否显式指定过」的判断：默认时为真，`setPath` 之后为假。
- 遗留与风险：
  - 用户下次 `pnpm desktop` 时会真实搬迁一次。搬迁前已把整个目录完整备份到 `E:\lyrae-backup\music-nebula-20261203`（2745 个文件，546 MB，0 失败）。
  - 开发版任务栏分组和右键菜单名仍属于 Electron 本体，要到打包时设 appId 才换。
  - 关于页的版本号仍是写死的 `v0.1.0`，第 1 步做版本管理时改成从 `package.json` 读取。
  - 汽水请求的 User-Agent `MusicNebula/1.0` 属内部标识，未改。

---

## #385 — 2026-12-03 — 仓库止血：私人文档移出公开仓库、清掉本机绝对路径

- 目标：落实发布第 0 步仓库体检的止血项。仓库一直公开，但用户要求按「从未公开」处理；历史清洗留到对外宣传前一次做完。
- 改动点：
  - `.gitignore`：加入 `.claude/` 和 `docs/meta/`。
  - `docs/meta/` 下的 `USER_PROFILE.md`、`HANDOFF.md`、`CONTEXT_SNAPSHOT.md` 用 `git rm --cached` 移出仓库，本机文件照常读写。`docs/meta/` 里另建了一个独立的本地 git 仓库做版本备份，以后可推到私有远端。`AGENTS.md` 恢复流程加了一句说明：没有这三份文件的机器从第 4 条读起；标题改为「天琴 / Lyrae（内部代号 Nebula）」。
  - 本机绝对路径改成相对写法，涉及 7 个文件：`AGENTS.md`、`PLAYER_IMPL_PLAN.md`、`APPLE_MUSIC_HANDOFF.md`、`CHANGE_LOG.md`、`FOYER.md`、`NOTES.md`、`PROJECT.md`。
    - 规则：`E:\…\nebula` → 「本仓库目录」；同级目录 → `../xxx`；用户目录 → `~`；早已失效的系统临时目录 → 占位说明。
    - 复查命令 `git grep -E 'Users[\\/]+LIU|CUFE'` 已无命中（`docs/meta` 除外，它已不入库）。
- 验证：纯文档与忽略规则改动，与 #386 同一轮 `pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm qa:electron` 全绿。
- 遗留：
  - 这三份文件和旧路径仍在 git 历史里，要等宣传前用 git filter-repo 洗一次（方案见第 0 步交接）。
  - 第三方平台图标搬到 `src/assets/platforms/`，以及配套的 LICENSE / NOTICE，归第 2 步「仓库门面」一起做。

---

## #384 — 2026-12-03 — 应用图标定稿（天琴 / Lyrae「L + 织女晶片」），接入开发版主窗口

- 目标：发布第 0 步要求 1.0 前必须有自己的应用图标。用户要求不由一方单独设计：Claude 与 Antigravity neon（xhigh）讨论交锋七轮后共同出稿，用户在开发版任务栏实看后验收「定了」。
- 设计：
  - 剪影是一个 L，右上悬一片斜晶。L 的竖笔是弦，斜脚是天琴座星图的平行四边形（琴身）；晶片是织女星，同时像星云里浮起的一张斜视角封面。四条斜边共用 1:2 倾角。
  - 颜色按设计系统「颜色来自音乐」处理：全图中性灰阶无固有色，底座近黑、L 中性银灰、晶片最亮；只有晶片切棱带发丝级的红、青紫色散。
  - 淘汰过的方向和原因：光学竖琴（16px 下两根竖弦读成暂停键）；发光的星（像 AI 产品的闪光星标）；缺角四边形（读成文件图标）；厚晶块（撞 Obsidian 晶石）；三棱镜（撞经典专辑封面）；空心框加柄（读成 ♂）。
  - 尺寸分工：≥64px 用 neon 画的 1024 光学母版；16/24/32/48 由 Claude 逐像素重绘，水平边吸附整数像素，16/24 去掉脚跟毛刺，L 统一中性银灰，衔接 64px，避免明暗跳变。
- 改动点：
  - 新增 `build/icon-src/`：`win.svg`、`mac.svg` 两份 1024 母版（Windows 饱满圆角方 / mac 系统圆角方网格）+ `small/` 下 8 份逐像素稿。
  - 新增 `build/icon.ico`（16–256，7 个尺寸）、`build/icon.icns`（16–1024）、`build/icon.png`（1024）。放在 electron-builder 默认的资源目录，打包时直接取用。
  - 新增 `scripts/export-icons.mjs`（`pnpm icons`）：用 playwright-core + 本机 Chrome 从源 SVG 栅格化，自写 ICO、ICNS 封装，不加新依赖。
  - `electron/main.cjs`：主窗口加 `icon`（Windows 读 ico，其余读 png，文件不在就不设）。开发版任务栏按钮即可看到新图标。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）全绿。`pnpm icons` 重新导出的三个文件与审稿时导出的逐字节一致。Electron `nativeImage` 读 ico（256×256）和 png（1024×1024）均非空。用户在开发版任务栏实看后验收。
- 遗留：开发版的任务栏分组、右键菜单名字仍属于 Electron 本体，要等打包时设好 productName、appId 才换成天琴。设计稿和讨论记录在仓库外的 `agent-bridge/work/lyrae-icon/`、`agent-bridge/msgs/lyrae-icon-*`。社交预览图、官网主视觉以后可沿用同一套母版。

---

## #383 — 2026-12-02 — 网易云接口库升到 4.41.1，接网易云风格日推

- 目标：用户定在 #382 之后升级网易云接口库，接上需要 4.41 xeapi 通道的「风格日推」（网易云按账号已选曲风每天另给 30 首）。
- 改动点：
  - 依赖：`@neteasecloudmusicapienhanced/api` 4.40.0 → 4.41.1（`package.json` 精确版本、`pnpm-lock.yaml`）。
  - `src/main/ncm/ncmApi.ts`：启动时跳过库初始化的条件，除 `anonymous_token` 不到 24 小时外，还要求系统临时目录里已有 `xeapi_public_key`；否则新装或清过临时目录的机器调 xeapi 接口会报「xeapi public key is missing」。
  - 新增有界来源 `netease-style`（`recommendationProviders.ts` 的 `mapNeteaseStyleDaily`、`recommendationSnapshots.ts`）：`recommend_category_songs` 读账号已选风格的 30 首，存成一张内联列表，名字带风格（如「风格日推 · 民谣 / R&B」）；只读，不调 `recommend_category_set`。前端 `useRecommendedPlaylists.ts` 把它归「日推类」，排在每日推荐之后。
  - 回归：`recommendation-sources-regression.mjs` 加一项（映射、名字带风格、没歌不出列表），共 12 项。
  - 文档：`PLATFORM_MATRIX.md`、`RECOMMEND_FLOW.md`（§2、来源说明、§7.5）、`NOTES.md`「网易云接口库 4.41 与 xeapi 通道」、`CONTEXT_SNAPSHOT.md`。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend` 全绿。资料副本实测（测完已删，不取播放地址）：风格日推 30 首（账号风格「民谣 / R&B」）；升级回归抽查登录状态、我的歌单、歌单曲目、逐字歌词、评论、歌曲详情、搜索、日推、私人 FM、FM 熟悉模式、风格日推 11 项全部正常。
- 遗留：待用户桌面验收——歌单面板底部出现「风格日推」，网易云日常播放、歌词、评论照旧。

---

## #382 — 2026-12-02 — 星流来源弹层加「模式 / 场景」选择器

- 目标：#380 把星流扩到七家后每家只有一个默认流。用户要求加模式选择（不出样张，由主对话定设计）。网易云私人 FM、汽水私人 FM、酷狗猜你喜欢加模式 / 场景，其余平台不变。参数与中文叫法对照 Folia（AGPL-3.0，只借参数与叫法，代码自写）。由 implementer 子代理实现，主对话定设计并复核。
- 改动点：
  - **设计（规格在 `RECOMMEND_FLOW.md` §7.3「模式 / 场景选择器」）**：只在当前正在放的平台推荐流那一行下面多一行纯文字模式（网易云、汽水：推荐 · 熟悉 · 探索 · 场景；酷狗：推荐 · 小众），选中用 `--acc-l`，hover 只提亮文字；点「场景」在弹层内展开分组场景词（网易云 4 组 42 个；汽水按平台分组，副本 1 组 45 个），限高 + 悬浮滚动条，选完弹层不自动关；来源胶囊带模式名（如「网易云私人 FM · 专注」）。换模式不打断当前曲，待播换成新模式的一批；每个来源记住上次的选择（`music-nebula.flow-modes`）。网易云「拼图」与 aidj、酷狗 30 秒高潮 / 电台 / 歌曲池不接。
  - **后端**：新增前后端共用的 `src/lib/recommendation/flowModes.ts`（模式表、网易云场景清单、选项校验，非法抛 `invalid-mode`）；`FlowProvider.pull(cookie, options?)`，新增 `scenes(source)`；会话按「来源 + 账号 + 模式」区分。网易云熟悉 / 探索 / 场景走 `personal_fm_mode`（默认仍是 `personal_fm`）；汽水走车机 `/feed/song-tab/` 的 preference（familiar / fresh）或 `scene_mode_id`，场景目录读 `/feed/mode/`（按车机账号缓存 10 分钟，读不到只隐藏「场景」）；酷狗 `mode=normal / small`，仍只发 `action=play`。IPC：`flow-open` 透传 options，新增 `flow-scenes`；`electron/preload.cjs`、`src/lib/playlist/ipcClient.ts` 同步。不调任何平台的反馈 / 不喜欢 / 红心接口。
  - **前端**：`RecommendationStage.tsx` + `recommendation.css` 的模式行、场景区、胶囊标签；`useRecommendationFlow.ts` 换模式与偏好读写。主对话复核时补两处：弹层里来源行按空格 = 选中这一行（不再触发全局播放 / 暂停）；换模式后新会话取曲时跳过会话里已有的同一首（避免刚放过的那首又排进来，最多连跳 5 次）。
  - **回归**：新增 `scripts/recommendation-modes-regression.mjs`（9 项，接入 `qa:backend`）；`qa.cjs` 加 A8（网易云模式行、点熟悉带 mode 重开、当前曲不换、胶囊带「· 熟悉」、模式词上空格是选中、场景区几何与选中）。
  - **文档**：`RECOMMEND_FLOW.md`（§6、§7.3 规格、§7.5，并把 #378 / #380 留下的「待编号」补成真实编号）、`PLATFORM_MATRIX.md`、`NOTES.md`、`CONTEXT_SNAPSHOT.md`。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（含新增 9 项）全绿。资料副本实测（测完已删，不取播放地址、无反馈写接口，每端点 1–2 次）：网易云推荐 / 熟悉 / 探索 / 场景·说唱各 3 首起，与默认流第一批无重叠，说唱场景明显偏说唱；汽水推荐 / 熟悉 / 探索 / 场景·图书馆各 8 首，无重叠，图书馆偏轻音乐；酷狗推荐、小众每批 5 首，无重叠。无头 Chrome 几何：1024×700 至 1920×1080 下弹层在画面内、不压退出钮，场景区限高 216px（700 高时 124px）。
- 遗留：熟悉 / 探索 / 小众是否名副其实需用户耳听验收；换模式时新会话的第一次读取要等同平台旧会话在途的读取结束（极端情况等到上游超时 8–12 秒，期间当前曲照放、显示「正在接上星流」）。

---

## #381 — 2026-12-02 — 记录 #380 星流扩展验收（纯文档）

- 目标：记下用户验收结论。只改文档，不改代码。
- 内容：用户桌面验收 #380 全部通过——汽水私人 FM、酷狗猜你喜欢、Spotify 歌曲电台、YouTube Music 歌曲电台都能进星流并播放；Spotify 的 spclient 电台没有因授权范围被拒，不需要扩授权。用户拍板酷狗私人 FM 保留。
- 文档：`CONTEXT_SNAPSHOT.md`、`RECOMMEND_FLOW.md` §7.5。
- 验证：纯文档改动，代码与构建产物不变。
- 遗留：星流「模式 / 场景」选择器、网易云接口库升级（风格日推）仍待定。

---

## #380 — 2026-12-02 — 星流接入汽水、酷狗、Spotify、YouTube Music（对照 Folia）

- 目标：用户要求扩展无界星流。对照 Folia（AGPL-3.0，只借接口思路，代码自写）的私人 FM，把星流平台推荐流从三家（网易云私人 FM、QQ 猜你喜欢、波点推荐）扩到七家。由 implementer 子代理调研与实现，主对话复核。
- 改动点：
  - **新增来源**（`recommendationProviders.ts`、新文件 `recommendationRadio.ts`、`recommendationKugou.ts`）：
    - 汽水私人 FM `qishui-fm`：车机协议 `/feed/song-tab/`（queue fm），公共读取，每批 20 首，`played_media` 为空；登录看 `qishui-car` 车机授权记录。
    - 酷狗猜你喜欢 `kugou-fm`：`/v2/personal_recommend`，只发取下一批的默认 `action=play`，**不带** hash / songid / playtime 等任何播放上报字段，不调 garbage / click_red 等反馈动作；需手机扫码票据。
    - Spotify 歌曲电台 `spotify-radio`：最近 50 首「喜欢的歌」当种子，spclient `inspiredby-mix` 拿电台歌单，再用 pathfinder 读曲目。
    - YouTube Music 歌曲电台 `ytmusic-radio`：电视端令牌读「赞过的视频」当种子（过滤 > 15 分钟），网页端访客 `next` 读 `RDAMVM` 单曲电台，一个电台用完换种子；不新增登录方式。
  - **会话**（`recommendationFlow.ts`）：来源扩到 7 个，`FlowProvider` 新增可选 `reset` / `ready`；汽水 / Spotify / YouTube Music 账号键不随令牌轮换变化；单次补货最多 8 首（会话队列上限 12、低于 3 首才补）。适配器 qishuiCar / kugou / spotify / ytmusic 新增只读方法；`electron/main.cjs` 的 `createFlowProviders` 改传 `{ bodian, qishui, spotify, ytmusic }`。
  - **前端**：来源玻璃弹层「平台推荐流」多四项（沿用已登录优先），汽水、酷狗缺车机授权 / 手机扫码时给对应提示；`App.tsx` 的默认星流改为按弹层顺序取第一个已登录的平台（原来只在网易云 / QQ / 波点里挑，只登了新四家的用户会落到网易云「请先登录」）。每家只接一个默认流，不做模式 / 场景选择。
  - **回归**：新增 `scripts/recommendation-radio-regression.mjs`（11 项，接入 `qa:backend`），覆盖四家映射、请求只读性、账号与令牌轮换、会话重置、缺适配器冷却；`recommendation-regression.mjs` 跟着改调用形式。
  - **文档**：`PLATFORM_MATRIX.md`、`RECOMMEND_FLOW.md`（§2、§6、§7.3、§7.5）、`NOTES.md`、`CONTEXT_SNAPSHOT.md`。
- 验证：`pnpm build`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（含新增 11 项）全绿。资料副本实测（测完已删，没调任何取播放地址或反馈写接口；酷狗、汽水为摸返回格式各调了约 8–9 次，超出每端点 1–2 次的约定）：汽水两批各 20 首无重复；酷狗每批 5 首、连续两批重叠 0，调用前后听歌排行都为空；YouTube Music 种子 7 首、电台 50 首，会话第二批重叠 0（本机 Node 这次能直连 YouTube）。Spotify 未实测。来源弹层未在桌面目视确认。
- 遗留与待拍板：① 酷狗私人 FM 要不要留——请求里没有任何播放上报，但服务端会不会记「取了一批」外部证明不了；② Spotify 的 spclient 电台接口可能嫌我们的授权范围太窄而拒绝（被拒时星流显示「暂不可用」并冷却重试），要不要扩授权让用户重新授权待定；③ YouTube Music 种子来自「赞过的视频」，会混进普通视频（电视端读不到「赞过的音乐」）；④ 汽水的「已登录」靠打开弹层时读一次车机授权，中途被登出不会立刻感知。以后做「模式 / 场景」选择器时可用的模式清单：网易云 DEFAULT / FAMILIAR / EXPLORE / PUZZLE_MODE_RCMD / SCENE_RCMD（约 30 个场景）、汽水 熟悉 / 探索 / 场景、酷狗 normal / small / peak / radio 与三个歌曲池。

---

## #379 — 2026-12-02 — 记录 #377 / #378 验收与推荐歌单拍板（纯文档）

- 目标：记下用户验收结论与拍板，梳理无界星流的后续空间。只改文档，不改代码。
- 内容：
  - 用户验收通过：#377（门厅转正、隐藏开关不挡聆听、空格键）与 #378（Spotify「为你制作」全部出现、酷狗推荐卡可播放，其余来源通过）。
  - 用户拍板：各平台系统推荐歌单不截断；QQ「新发风向」留；波点最热歌单留；Spotify 不登出换号时旧快照最长留到次日 06:00，接受。网易云风格日推（需把 `@neteasecloudmusicapienhanced/api` 从 4.40.0 升到 4.41）待用户听完解释再定。
  - 无界星流仍是网易云私人 FM、QQ 猜你喜欢、波点推荐三家；Folia 对照得到的可扩展方向写进 `RECOMMEND_FLOW.md` §7.5（酷狗私人 FM、汽水车机 FM、Spotify / YouTube Music 单曲电台、网易云 FM 模式），未排期。
  - 文档：`RECOMMEND_FLOW.md` §7.5、`CONTEXT_SNAPSHOT.md`。
- 验证：纯文档改动，代码与构建产物不变。
- 遗留：网易云依赖升级待定；无界扩展等用户决定是否开工。

---

## #378 — 2026-12-02 — 系统推荐歌单对照 Folia 补来源（网易云 / QQ / 酷狗 / 波点 / Spotify）

- 目标：用户用同一 QQ 账号对比开源播放器 Folia（`chthollyphile/folia-major`，AGPL-3.0，只借接口地址、参数与返回形状，代码自写），Folia 拿到的平台推荐歌单多得多；把左侧「系统推荐歌单」分组补到接近它的水平。由 implementer 子代理调研与实现，主对话复核。
- 改动点：
  - **新增来源**（`recommendationProviders.ts`、新文件 `recommendationKugou.ts`）：网易云首页货架歌单 `netease-home`、听歌排行本周 / 全部 `netease-rank`；QQ 歌单广场推荐 `qq-playlists`（一次 60 张）、「新发风向」日更歌单 `qq-foryou`（feed subtype 511，Folia 没收）、听歌排行本周 / 年榜 `qq-rank`；酷狗推荐卡 `kugou-cards`（6 个 card_id）与听歌排行 `kugou-rank`；波点个性化歌单 `bodian-discover`（`discover-N`，点开才取曲目）与发现页最热歌单 `bodian-featured`；Spotify「为你制作」页 `spotify-made`（取前 30 张）。
  - **快照**（`recommendationSnapshots.ts`）：内容新增 `trackLists` 形状，给没有可再打开歌单 id 的排行榜与酷狗推荐卡用，曲目随快照存；波点、Spotify 纳入账号隔离，Spotify 令牌每小时轮换不清快照、登出才清；多请求来源全有或全无，不缓存残缺快照。
  - **适配器**：波点新增 Discover 摘要 / 详情与最热歌单摘要；Spotify 新增 pathfinder `browsePage` 读「为你制作」；酷狗推荐卡曲目映射 `mapKugouCardRecommendation`（歌曲本体在 `audio_info`，顶层 `hash` 不是歌）。`electron/main.cjs` 给推荐读取器多传 bodian、spotify 适配器；`src/main/index.ts` 导出酷狗读取器给回归用。
  - **前端**（`useRecommendedPlaylists.ts`）：分组按「日推 → 个人排行 → 个性化推荐 → 编辑精选」稳定排序，同一张远端歌单出现在几个来源时只留先到的；展示方式不变。
  - **回归**：新增 `scripts/recommendation-sources-regression.mjs`（11 项，接入 `qa:backend`）。
  - **文档**：`PLATFORM_MATRIX.md` 推荐表、`RECOMMEND_FLOW.md`（二期更新表、§6、来源、§7.5）、`NOTES.md`「系统推荐歌单的扩展来源」踩坑、`CONTEXT_SNAPSHOT.md`。
- 验证：`pnpm build`、`pnpm qa`、`pnpm qa:backend`（含新增 11 项）全绿。用户资料副本实测（已删 Spotify 条目，每端点 1–2 次，平台串行，没调任何取播放地址的接口）：QQ 广场 60 张（「欧美｜致幻女嗓·致瘾电子」238 首）、排行本周 100 / 年榜 10、新发风向 30 首；网易云首页货架 24 张、排行 100 + 100；酷狗推荐卡 5–6 张各 30 首；波点 Discover 4 × 30、最热 8 张；酷狗排行请求通但这个账号没有收听记录。
- 遗留与待拍板：Spotify 未实测（`browsePage` 查询哈希取自 Folia，可能过期，失败按暂不可用处理）；酷狗推荐卡曲目能否播放、酷狗排行的真实行字段未验证；网易云风格日推需升级 NCM 到 4.41，未接；YouTube Music 需网页 Cookie 登录，未接。待用户定：各平台条目上限（QQ 60、网易云 24 未截断，Spotify 截 30）、波点最热算不算推荐、「新发风向」留不留、Spotify 不登出换号时旧快照最长留到次日 06:00 是否接受。`scripts/perf-launch.cjs` 的推荐假快照没跟着改，性能场景的推荐行数会变多。

---

## #377 — 2026-12-02 — 门厅转正；隐藏卡片 / 歌词不再挡住聆听；空格键播放 / 暂停

- 目标：用户验收通过 #375、#376 及早先的 #328、#329、#335，并拍板门厅转正；修用户发现的 bug——在「设置 › 外观」里打开「隐藏星云卡片」或「隐藏星云上的歌词」（单开或同开）后，再也进不了聆听；加第一个键盘快捷键：空格 = 播放 / 暂停。
- 改动点：
  - **门厅转正**：`src/lib/space/lab.ts` 去掉 `foyer` 偏好（旧值不再读取），改为默认开启；只留性能脚本用的隐藏字段 `noFoyer` 测「无门厅」冷启动（`scripts/perf-preload.cjs` 同步）。`SpaceLabPanel.tsx` 删掉「门厅」开关，实验室现在只剩排法 / 透镜 / 倾角 / 环境色 / 段落 / 聆听舞台等对比项。
  - **隐藏开关不再关掉聆听**（`src/App.tsx`）：根因是 `listenConfig.enabled` 写成了 `listenHandoff && !uiHideCards && !uiHideLyrics`（最早接入交接时有意停用，现在用户认为是 bug）。改为只看「聆听模式」开关。「隐藏星云上的歌词」改为只管漫游态：`LyricsLayer` 读 `uiHideLyrics`，打开时不留氛围句、不出底部字幕、不显示前奏歌名，聆听时歌词照常接管（漫游 / 版面 / 穿行）；歌词舞台三件套在「隐藏歌词且聆听关闭」时才不挂载（这时没有聆听态，等同旧行为）。
  - **空格键播放 / 暂停**：新增 `src/hooks/playback/usePlaybackShortcuts.ts`（App 接线）。焦点在输入框 / 文本域 / 可编辑区、按着 Ctrl / Alt / Meta、输入法组字、按住连发时不接管；已被元素自己用掉的空格（`role="button"` 的歌单行等 `preventDefault` 过的）不接管；焦点停在原生按钮上时同时拦掉 keyup，避免按钮自己的空格激活再切一次；门厅里不接管（由「继续播放」开播并收起门厅）。
  - **QA**（`scripts/qa.cjs`）：首次启动先见门厅（导入音乐 / 连接音乐平台，空状态不露）；原空状态用例改用 `noFoyer` 跳过门厅后照测；A3 改为实验室里没有「推荐流」「门厅」开关；新增「隐藏卡片 + 隐藏歌词仍能进入聆听」（漫游态歌词与字幕透明度 0、聆听时当前句 > 0.5，测完把播放位置拨回，免得后面按时间点取样的穿行用例错后）；新增空格键用例（焦点在播放键上按两次空格 = 暂停再播放、输入框里打空格不切且字照常输入）。
  - 文档：`FOYER.md`、`ARCHITECTURE.md` hooks 表、`CONTEXT_SNAPSHOT.md`。
- 验证：`pnpm build`、`pnpm qa`（含 `check:arch`，新增三项全 PASS，控制台 0 错误）全绿。未改后端。
- 遗留：待用户桌面验收——外观里分别 / 同时打开两个隐藏开关后静止能进聆听，隐藏歌词时漫游态看不到歌词、聆听时出来；空格键在主舞台、听音空间、星流里都能播放 / 暂停，搜索框里能正常打空格；新装 / 清空配置时先见门厅。

---

## #376 — 2026-12-02 — 聆听场景（听音空间 / 版面 / 穿行 / 星流）取色统一跟本曲

- 目标：用户确认规则「颜色跟着眼前的主角走」——主舞台跟背景（含壁纸），聆听场景的主角是这首歌，场景内取色跟本曲；自定义背景不带进这些场景、也不加场景角落开关。起因是壁纸背景下听音空间出现蓝封面配棕橙歌词（歌词色、身后「封面光」`.ls-light`、版面纸面与印色都读了壁纸取色）。
- 改动点：
  - `src/lib/environment.ts`：`applyCoverStats` 在 #375 的基础上再写 `--cover-e1` / `--cover-e2` / `--cover-ebase`。
  - `src/styles.css`：新增聆听场景统一规则 `.ls-root, .lyric-page, .travel-stage, .flow-stage`，把 `--ly-a` / `--ly-b` / `--acc` / `--e1` / `--e2` / `--ebase` 改指 `--cover-*`；`recommendation.css` 里 #375 的星流单独规则并入这里。一镜到底替身复制的是计算后的颜色，跟着生效。
  - `src/components/lyric-page/bold-e.ts`：「错版套印」的 `plateColors` 与换色检测原来直接读根节点 `--acc` / `--e2`，改读 `--cover-acc` / `--cover-e2`。
  - 冻结规格 `docs/design/NEBULA_UI_SYSTEM.md`（用户确认）：§4.3「自定义图片 / Wallpaper」一行注明只管主舞台、聆听场景跟本曲、自定义背景不带进聆听场景；歌词主色条目补 `--cover-*` 与场景根节点。
  - `scripts/qa.cjs` 新增 A7：模拟壁纸色时 `.ls-root` / `.lyric-page` / `.travel-stage` 的五个颜色变量都解析为封面色，`.app` 仍是壁纸色。
  - 文档：`NOTES.md`、`RECOMMEND_FLOW.md`、`CONTEXT_SNAPSHOT.md`、`USER_PROFILE.md`（稳定审美偏好）。
- 验证：`pnpm build`、`pnpm qa`（含 `check:arch`，B1、A1–A7 全 PASS，控制台 0 错误）全绿。只验证了变量解析，壁纸背景下的实际观感未在桌面端看过。
- 遗留：待用户桌面验收——壁纸 / 自定义图片背景下开听音空间、版面（含套印、色场页）、穿行，歌词与身后光应是封面色，壁纸只剩压暗底纹；环境光背景下应与之前完全一样。

---

## #375 — 2026-12-02 — 推荐流转正移出舞台实验室，星流歌词与强调色改跟本曲

- 目标：用户拍板推荐流（系统推荐歌单 + 星流）转正，不再挂在 `Ctrl+Shift+M` 舞台实验室；修掉用户发现的问题——背景用壁纸 / 自定义图片时，星流歌词沿用了背景取色，可星流用本曲色场盖住了背景，看不见那张壁纸。
- 改动点：
  - **推荐流转正**：`src/hooks/recommendation/useRecommendationGate.ts` 改为有桌面桥就在启动时自动 `recommendSetEnabled(true)`（开门不取数，取数仍只在打开歌单面板、进入星流等显式动作时），无桥保持关闭不露入口；删掉旧本地偏好 `music-nebula.recommendation-enabled`（启动时清掉旧值）。`src/components/SpaceLabPanel.tsx` 删掉「推荐流」开关，实验室只剩门厅等；`src/App.tsx` 同步。主进程推荐服务的门仍默认关（`recommendationIpc.ts` 未改，离线回归照旧）。性能脚本 `perf-preload.cjs` / `perf-desktop.cjs` / `perf-scenarios.cjs` 去掉已失效的 `recommendation` 参数。
  - **星流取色跟本曲**：`src/lib/environment.ts` 的 `applyCoverStats` 另写一组始终按当前封面算的 `--cover-ly-a` / `--cover-ly-b` / `--cover-acc`（算法同 `applyEnvironment`，环境光模式下与 `--ly-a` 等同值）；`src/components/recommendation/recommendation.css` 在 `.flow-stage` 上把 `--ly-a` / `--ly-b` / `--acc` 改指这一组。星流歌词、来源弹层当前项、河流微光都跟正在放的这首；底部播放条在星流舞台外，仍跟背景。主舞台、听音空间、版面、穿行不变（听音空间 / 版面是否也改，待用户拍板）。
  - **QA 覆盖**（`scripts/qa.cjs`）：B1 无桥开局左 Dock 无星流小球；新开上下文用 `addInitScript` 注入桌面桥桩（含全部 recommend* 方法并记录调用），A1 启动未开实验室即自动开门、A2 左 Dock 第 3 颗为星流小球、A3 实验室无「推荐流」开关且「门厅」仍在、A4 演示歌单进星流且未调 `recommendFlowOpen`、A5 模拟壁纸色时 `.flow-stage` 内 `--ly-a` / `--acc` 取封面色而 `.app` 仍是壁纸色、A5b 星流歌词层 `--lc-a` 取封面色、A6 点「回到星云」退回主舞台。
  - **文档**：`RECOMMEND_FLOW.md`（§6、§7.1 改为已转正，§7.5 补 #375）、`FOYER.md`、`ARCHITECTURE.md` 推荐供曲一句、`NOTES.md` 新增「`--ly-a` / `--acc` 不一定是封面色」、`CONTEXT_SNAPSHOT.md`（#375 小节与两项待拍板）。
- 验证：`pnpm build`、`pnpm qa`（含 `check:arch`，新增 B1、A1–A6 全 PASS，控制台 0 错误）全绿。未改后端，未跑 `qa:backend`。
- 遗留与待拍板：① 听音空间、版面在壁纸背景下的歌词色 / 身后封面光 / 版面印色是否也改跟本曲（涉及冻结规格 §4.3 适用范围，须用户确认）；② 自定义背景是否带进星流 / 版面 / 穿行。门厅仍是实验开关。待用户桌面验收：壁纸背景下进星流，歌词跟本曲封面色。

---

## #374 — 2026-12-02 — 记录性能专项验收，修正两处滞后文档

- 目标：记下用户对性能专项 `#357–#367` 的验收结论；修掉新窗口接手时发现的两处文档滞后。只改文档，不改代码。
- 改动点：
  - `docs/meta/CONTEXT_SNAPSHOT.md`：性能专项从「等用户验收」改为「2026-12-02 用户日常使用验收通过」（体感比之前流畅，没遇到明显卡顿；镜头飞行手感按现状保留，四项已知未改转为观察项，用户遇到卡顿再提）；「下一步」划掉验收这一项；11-26 小节「待拍板 ②」里「性能专项留到发布前统一做」标注为已在 `#357–#367` 完成。
  - `docs/project/RECOMMEND_FLOW.md`：文首加「现行状态」说明（§1–§7.4 是实施前设计稿，以 §7.5 修订记录为准）；§7.1「今日星团」入口、§7.3「留下 / 今夜星座」、§7.4 星座与本地歌单上限、F3 小步、§7.5 `#352` 逐处划掉并注明 `#368` / `#369` 已改或已移除。
- 验证：`pnpm check:arch` 通过；纯文档改动，代码与构建产物不变。
- 遗留：无。

---

## #373 — 2026-12-02 — 窗口结项收尾与交接文档刷新（#368–#372 全部验收敲定）

- 目标：在 `#372` 经用户桌面验收敲定后完成本窗口结项收尾，刷新现有交接体系文档供下一窗口无缝接手（纯文档收口，不改业务代码）。
- 改动点：
  - 更新 `docs/meta/CONTEXT_SNAPSHOT.md`：将 `#368–#372` 标记为「已完成并经用户桌面验收敲定」，补全本轮 5 条用户拍板的产品与视觉边界、无做到一半的改动及现存待验/已知项；
  - 更新 `docs/project/RECOMMEND_FLOW.md`：补记 `#372` 星流 3D 歌词场字号与亚像素合成定稿参数；
  - 追加 `docs/project/CHANGE_LOG.md` 本条记录。
- 验证：
  - 核对本轮改动无调试打印、无硬编码本机路径、无凭据泄露；未触碰仓库内既有未跟踪的 `.claude/`；
  - 代码状态与 `#372` 完全一致（已于 `#370–#372` 通过 `pnpm build`、`pnpm check:arch`、`pnpm qa`、`pnpm qa:backend` 与 `pnpm build:desktop` 全绿校验），本次收尾复跑 `pnpm check:arch` 确认架构守卫通过。
- 遗留：无做到一半的改动；历史待验收项（性能专项 `#357–#367` 含镜头飞行手感、`#328` 自动歌词优选、`#329` AMLL 补查与和声对唱、Wallpaper Engine `#335` 顺手验收项）及后续发布工程计划保留在 `docs/meta/CONTEXT_SNAPSHOT.md`。

---

## #372 — 2026-12-02 — 修复星流 3D 歌词逐字波浪像素抖动并适度放大字号

- 目标：响应用户桌面验收反馈，彻底消除星流左上侧 3D 透视歌词场中逐字波浪的像素级跳动（与 `#243` 版面及听音空间曾踩过的同款坑），并将字号适度放大一档以便验收观感。默认关闭实验开关时主界面零变化。
- 改动点：
  - **补齐当前句逐字独立合成层与时钟单调保护**（`src/components/recommendation/recommendation.css`、`src/components/recommendation/FlowLyrics.tsx`）：
    - 为 `.fls-line[data-rel='cur'] .u`、`.u .ch` 与 `.fls-whole .u` 补加 `will-change: transform`，使每个字/字母的波浪浮起走 GPU 亚像素合成而非被对齐到整像素网格；
    - 同步 `LyricColumn.tsx` 的高刷屏单调时钟保护（音频读数回落 `< 0.15s` 时不倒退，避免波浪回抖）；
    - 移除 `.fls-line` 上与 `background-clip: text` 扫光冲突的 `text-shadow`（见 `NOTES.md`），切回与听音空间一致的默认波宽 `waveOf(cur.rts, cur.line.dens, t)`，并补充 `document.fonts.ready` 重测确保衬线字体加载后字宽准确；
    - 缩短 `.fls-line` `filter` 过渡至 `0.28s` 加快当前句脱离模糊进入亚像素合成态。
  - **适度放大星流歌词字号与容器高度**（`src/components/recommendation/recommendation.css`）：`.fls-line` 字号由 `clamp(19px, 1.85vw, 27px)` 调整为 `clamp(22px, 2.35vw, 34px)`（1440px 下约 `33.8px`）、行高 `1.32`，`.flow-lyrics-stage` 高度增至 `clamp(300px, 54vh, 500px)`、宽度放宽至 `min(32vw, calc(50vw - var(--flow-size) / 2 - var(--fls-left) - clamp(26px, 3vw, 52px)))`，仍严格保证与中央封面无重叠。
  - **踩坑沉淀与文档同步**：将「新增逐字歌词视图必挂当前句 `.u / .u .ch` `will-change: transform` 与单调时钟保护」记入 `docs/project/NOTES.md`，更新 `docs/meta/CONTEXT_SNAPSHOT.md` 与 `docs/project/CHANGE_LOG.md`。
- 验证：
  - `pnpm build`、`pnpm check:arch`、`pnpm qa`（控制台 0 错误）、`pnpm build:desktop` 全绿；
  - 无头 Chrome 专项核验（`verify_starflow_v2.cjs`）：1440×900 下当前句字号 `33.84px`、`.u` 计算样式 `willChange === 'transform'`、与中央封面留白 `43px`（1024×768 下 `31px`），0 报错。
- 遗留与待验收：等待用户在桌面版验收放大后的字号与波浪顺滑度。

---

## #371 — 2026-12-02 — 修复 QRC / KRC / YRC / LRCX 逐字歌词独立空白词块丢失导致的英文粘词

- 目标：解决用户实测波点播放 Troye Sivan — *Embarrassingly* 时逐字歌词英文单词丢失空格粘连（如 `Thankfullyit'sonlyinthenight` / `SoatleastIcanbealone`）的缺陷，并一次性收敛跨格式（QQ QRC、酷狗 KRC、网易云 YRC、酷我/波点 LRCX）同类空白词块与词首前置空格边界。
- 根因定位：
  - 核查用户本地缓存（`bodian:656897628`）与原始接口发现：波点该曲酷我 LRCX 因首行含 `(Explicit)` 覆盖率为 `55/56`，在 `#328` 满逐字优先策略下切换至 QQ QRC（`56/56`）；而 QQ QRC、酷狗 KRC 及部分网易云 YRC 会把词间空格编码为独立的空白词块（时长常为 `0` 或小正数，如 ` (40240,0)`、`<470,0,0> `）。
  - `src/main/parsers/timedLyrics.ts` 的 `timedLines()` 原逻辑以 `word.trim() && span > 0` 直接丢弃所有独立空白词块，导致全量本地缓存 222 首中 113 首、576 行英文/中英混排逐字粘词；前端 `parseYrcText()` 与酷我 `parseKuwoLyric()` 也存在独立空白词块、行首/行尾空白及词首前置空格（leading space）边界漏洞。
- 改动点：
  - **后端多格式逐字解析修复**（`src/main/parsers/timedLyrics.ts`、`src/main/parsers/kuwoLyric.ts`）：在 `span > 0` 过滤前拦截 `!word.trim()` 独立空白词块并归并到前一词末尾（不造行首空词、不重复叠加空格）；将合法词块的词首前置空白规整到前一词末尾；对每行最后一词统一 `trimEnd()`。
  - **前端统一解析边界同步收敛**（`src/lib/lyrics.ts`）：`parseYrcText()` 的 JSON-Lines 与 `WORD_GROUP` 两条分支对纯空白词块与词首空白同步标记前一词 `space = true`，行末词强制 `space = false`（未改动冻结的 `words.ts` / `engine.ts`）。
  - **作废旧受损缓存**（`src/main/services/lyricCache.ts`）：`CACHE_SCHEMA` 由 `7` 递增至 `8`，使已缓存的旧粘词记录在下次取词时自动刷新。
  - **离线回归测试与文档同步**（`scripts/kuwo-regression.mjs`、`scripts/lyric-regression.mjs`、`docs/project/PLATFORM_MATRIX.md`、`docs/project/NOTES.md`、`docs/meta/CONTEXT_SNAPSHOT.md`、`docs/project/CHANGE_LOG.md`）：补充酷我 LRCX 与跨格式（QRC / KRC / YRC / LRCX）英文及中英混排端到端回归测试，同步缓存 schema 校验至 `v8`。
- 验证：
  - `pnpm build`、`pnpm check:arch`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（含 `kuwo-regression` 22/22、`lyric-regression` 43/43、`bodian-regression` 21/21 全绿）、`pnpm build:desktop` 全部通过。
- 遗留与待验收：等待用户在桌面版重播波点/QQ/酷狗英文曲（如 *Embarrassingly*）确认粘词彻底消失（v8 缓存生效后自动重拉新词）。

---

## #370 — 2026-12-02 — 星流开放给用户歌单，重做星流左上侧 3D 斜向透视歌词场

- 目标：将星流由远及近的封面河流视图开放给用户自己的已载入歌单（使未登录网易云 / QQ / 波点三家推荐流平台的用户也能进入星流，同时与「听音空间」和播放模式保持克制清晰的分工）；停用星流中与中央封面打架的主舞台漫游歌词与底部字幕，改在左上侧呈现克制的 3D 斜向透视衬线歌词场。默认关闭实验开关时主界面零变化。
- 改动点：
  - **播放器星流队列视图与跨流保活**（`src/lib/audio/AudioPlayer.ts`、`scripts/player-regression.mjs`）：新增 `orderVersion` 变更戳与 O(1) 队列滑窗只读接口 `getFlowQueueView()`（兼容 `adoptQueue` 异曲与 `transientBackup`）、滚轮合并多格步进 `stepFlowPlaylist(delta)` 及跨流无缝恢复 `resumePlaylistFromFlow()`；补充播放器离线回归单测。
  - **星流状态机统一当前歌单与平台推荐流**（`src/hooks/recommendation/useRecommendationFlow.ts`、`src/components/recommendation/FlowRiver.tsx`、`src/components/recommendation/RecommendationStage.tsx`、`src/App.tsx`、`scripts/perf-scenarios.cjs`）：
    - `StarflowChannel` 扩展为 `'playlist' | FlowSource`，解耦 `FlowRiver` 使其同构驱动用户歌单队列与平台推荐流；
    - 入口智能分发：若正在播保活的平台推荐流则无缝回到该流，否则只要当前有已载入歌单即默认进入「当前歌单」星流（主舞台切入零中断），门厅与左 Dock 第 3 球对所有有歌单用户放开；
    - G3 来源玻璃弹层顶部新增「当前歌单」项（显示真实歌单名与「当前 · 顺序/随机/单曲」），细线下方保留「平台推荐流」三项；实时联动 `AudioPlayer` 的顺序/随机/单曲模式与队列变动，在歌单与平台推荐流之间互切时不销毁挂起的平台会话；同步更新 `perf-scenarios.cjs` 保持 `flow` 性能场景兼容。
  - **星流专属左上侧 3D 透视歌词场**（新增 `src/components/recommendation/FlowLyrics.tsx`，更新 `src/components/recommendation/recommendation.css`、`src/App.tsx`）：
    - 星流激活时卸载/隐藏主舞台 `LyricsLayer`、`LyricPage`、`TravelStage` 与 `.lyric-caption`，消除歌词横穿中央封面打架的问题；
    - 左上至中段以 `perspective: 1100px` + `rotateY(17deg)`（左缘 `transform-origin: 0% 50%` 锚定清晰、向右微倾收束朝向封面）呈现约 5 句原文，复用听音空间的 `TYPO` 衬线字体、封面取色 `--ly-a` 与 `lib/listen/words.ts` 逐字扫光/波浪/长音引擎（未修改冻结的 `words.ts` / `engine.ts`）；
    - 克制只展示原文（不放翻译/罗马音/假名注音，无外发光与装饰星轨），`pointer-events: none` 不拦截滚轮切歌，窄屏（≤820px）自动隐藏，遵守减弱动效。
  - **文档同步**：更新 `docs/project/RECOMMEND_FLOW.md`、`docs/project/FOYER.md` 与 `docs/project/CHANGE_LOG.md`。
- 验证：
  - `pnpm build`、`pnpm check:arch`、`pnpm qa`（控制台 0 错误）、`pnpm qa:backend`（全量 31 项离线回归含新增播放器星流队列单测）、`pnpm build:desktop` 全绿；
  - 无头 Chrome 专项交互验收：主舞台活跃歌单切入星流不断播且 0 次远程 FM 请求、`FlowLyrics` 3D 透视矩阵 / 逐字 `.is-grad` / 无翻译罗马音 / 1440×900（46px 间距）与 1024×768（33px 间距）零重叠、歌词区滚轮正常切歌、随机模式实时同步弹层与河流、当前歌单 ↔ 网易云 FM 互切不销毁/不重拉挂起会话、仅登录 Spotify 的纯非推荐流用户门厅直进星流全部通过，控制台 0 错误。
- 遗留与待验收：等待用户在桌面版验收星流用户歌单接入与左上侧 3D 透视歌词场的角度、字号与排版观感。

---

## #369 — 2026-12-02 — 移除「今夜星座」与本地歌单，修复星流切源加载中误出「接续星流」

- 目标：按用户验收决定移除偏离产品定位且视觉冗余的「今夜星座」小部件及其衍生的「本地歌单」入口；修复星流切换来源加载中误渲染重试按钮的缺陷并精简重试文案。默认关闭实验开关时主界面零变化。
- 改动点：
  - **移除「今夜星座」与「本地歌单」**：删除 `src/components/recommendation/TonightConstellation.tsx` 与 `src/hooks/recommendation/useTonightPlaylists.ts`；清理 `src/App.tsx`、`src/components/PlaylistDock.tsx`、`src/components/recommendation/RecommendationStage.tsx` 与 `src/components/recommendation/recommendation.css` 中的相关接线、双击留星热区（`.flow-cover-hit`）与样式，星流右上角回归纯留白。
  - **修复星流切换来源加载中误出「接续星流」**：`src/components/recommendation/RecommendationStage.tsx` 显式区分 `loading = view.alert === 'opening' || view.state?.status === 'loading'` 与 `needsLogin = view.alert === 'login'`，在连接加载中与未登录态彻底隐藏底部重试按钮（并同步禁用下一首键）；真实断供需要手动重拉时，将按钮文案由「接续星流」改为直白的「重试」。
  - **文档同步**：更新 `docs/project/RECOMMEND_FLOW.md`、`docs/meta/CONTEXT_SNAPSHOT.md` 与 `docs/project/CHANGE_LOG.md`。
- 验证：
  - `pnpm build`、`pnpm check:arch`、`pnpm build:desktop`、`pnpm qa`（控制台 0 错误）全绿；
  - 无头 Chrome 专项验证：确认 `.tonight` 与 `.flow-cover-hit` 归零；切源加载（`opening`）与未登录（`login`）时 `.flow-retry` 为 0；真实空队列断供时 `.flow-retry` 文案为「重试」；控制台 0 错误。
- 遗留：等待用户继续讨论星流页面内细节与歌词呈现。

---

## #368 — 2026-12-02 — 推荐歌单归入歌单列表、星流双向切换球、来源玻璃弹层与退出不停播保活

- 目标：响应用户桌面验收反馈，重整实验特性「推荐流」与「门厅」的前端入口与星流生命周期——将有界推荐歌单自然归入歌单列表底部，取消独立「今日星团」；在左侧 Dock 增加星云/星流双向切换球；修掉星流原生下拉框白底白字导致 QQ 猜你喜欢与波点推荐隐身的缺陷；拆分「退回主舞台」与「销毁会话」实现退回主舞台不断播、重进无缝续接上次曲目与今夜星座草稿。默认关闭实验开关时主界面零变化。
- 改动点：
  - **系统推荐歌单并入左侧「歌单」面板**（新增 `src/hooks/recommendation/useRecommendedPlaylists.ts`，更新 `src/components/PlaylistDock.tsx`，删除 `src/components/recommendation/ConstellationShelf.tsx`）：取消独立「今日星团」折叠区与纯文字「进入星流」按钮；在用户歌单下方新增「系统推荐歌单」分组（全平台筛选与单平台筛选逻辑一致，无推荐平台自动不显示），展示层级、封面尺寸、当前项高亮与点击推入详情均与用户歌单一致；打开歌单面板时按需静默拉取并复用当日快照，点右上角「刷新」一并刷新，不进入「整合多歌单」。
  - **左侧 Dock 第 3 颗双向切换小球**（`src/components/dock/SideDock.tsx`、`src/components/PlaylistDock.tsx`、`src/styles.css`）：在「歌单 / 导入」下方以极细分隔线隔出第 3 颗 G2 透镜球；在主舞台显示星流轨迹+领航星图样（提示「进入星流」），在星流内显示立体封面星群图样（提示「回到星云」），双向切换伴随轻旋交叉淡变（遵守减弱动效与 §6 无外发光/无圆形悬停底约定）。
  - **星流来源切换改用 G3 玻璃弹层**（`src/components/recommendation/RecommendationStage.tsx`、`src/components/recommendation/recommendation.css`、`src/styles.css`）：弃用浏览器原生 `<select>`（修复 Windows 浅色原生弹层下浅色文字隐身导致看不到 QQ 猜你喜欢 / 波点推荐的问题），改用与播放条「音质 / 播放来源」同风格的 `.flow-source-pop.glass-g3` 弹层，带平台图标、已登录优先、当前项高亮（`--acc-l`）与「未登录」弱标，按 `Esc` 优先收起弹层而不误退星流。
  - **星流退出不停播、会话与今夜星座草稿保活**（`src/hooks/recommendation/useRecommendationFlow.ts`、`src/hooks/recommendation/useTonightPlaylists.ts`、`src/components/recommendation/TonightConstellation.tsx`、`src/App.tsx`）：拆分 `leave()` 与 `destroy()`——从星流回主舞台时仅收起画面并交回常规播放导航，**不再暂停当前播放曲目、不再关闭前后端星流会话**；再次进入星流无缝恢复上次来源、曲目与队列（沿用「进入星流即播放」策略：若仍在放该曲则零中断续播，若在主舞台切过歌则直接续播上次停住的那首）；同时把「今夜星座」未保存草稿提升至顶层，往返主舞台不丢已留下的星。
  - **门厅、空状态与性能脚本同步**（`src/components/foyer/Foyer.tsx`、`src/components/EmptyNebula.tsx`、`src/App.tsx`、`scripts/perf-scenarios.cjs`、`docs/project/FOYER.md`、`docs/project/RECOMMEND_FLOW.md`）：移除门厅与空状态里的「今日星团」按钮，门厅底部精简为「进入星流 · 进入星云」；同步更新 `perf-scenarios.cjs` 里的星流与推荐歌单选择器。
- 验证：
  - `pnpm build`（tsc + vite 单文件构建）、`pnpm check:arch`、`pnpm build:desktop` 全绿；
  - `pnpm qa` 全部通过（控制台 0 错误）；
  - `pnpm qa:backend` 全量后端离线回归（含 `recommendation-regression`）全部通过；
  - 无头 Chrome 10 项交互专项验证（基于实际构建产物 + 隔离 mock IPC）：门厅去今日星团、左 Dock 第三球双图样切换与交叉淡变、G3 来源弹层三来源可读与 Esc 优先级、退回主舞台不停播且不销毁会话、重进星流保活曲目与今夜星座草稿、主舞台切歌后重进续播、系统推荐歌单位于用户歌单下方且单平台/无推荐平台筛选与点击进详情全过，控制台 0 错误。
- 遗留与待验收：等待用户在桌面版验收上述四处改动；星流页面内细节与歌词呈现留待用户后续单独细扣。

---

## #367 — 2026-12-01 — 性能专项最终收口验收（240 Hz 全量复测与 2.5 小时正式挂机）

- 目标：在 `#366`（`c8e3c3ba`、`dist/index.html` `16b8f46616c6`、`dist-main/index.cjs` `a963347b844f`）单一构建上完成全部性能终验（第 1 轮常规全量 + 第 2 轮 2.5 小时正式挂机），核查按曲目增长缓存的容量上限，沉淀终验报告与状态快照并关闭 `#357–#367` 性能专项（本次仅文档更新，不改业务代码）。
- 第 1 轮常规全量终验（外接屏 2560×1440 @ 240 Hz、窗口 1440×900，`final-signoff\regular\baseline-2026-12-01-Eq7QC4`，34 个会话全部 `wallpaperStub = 2`、`externalDenied = 0`、`rendererErrors = 0`、`invalidWindows = 0`）：
  - **20/22 判定项通过**：`cold-stage` P50 **`1378.8 ms`**（P90 `1399.3 ms`，场景 P50 `1256.3 ms`）、`cold-foyer` P50 **`1105.9 ms`**（P90 `1117.8 ms`）；`stage-*` 5 项全过（`stage-part` P95 **`16.8 ms`**、`>=25 ms` `1.646%`、`0/1` 窗 ≥50；`stage-switch` P95 **`4.3 ms`**、`0/10` 窗；`stage-drag` P95 **`8.4 ms`**、`0.060%`）；`constellation-*` 2 项、`flow-*` 4 项（P95 全 `4.3 ms`、`0` 窗）、`lyrics-*` 3 项（P95 `4.3–8.2 ms`、`lyrics-switch` `0/10` 窗）、`travel-enter`（P95 `8.4 ms`）/ `travel-playing`（P95 `4.3 ms`、`0%`）、`lifecycle-minimized`（`hiddenFrames = 0`）/ `lifecycle-resume`（P95 `4.3 ms`）全部通过。
  - **`lifecycle-cycles`（8 轮往返，`networkRecording = false`）**：合计私有内存 **`644.0 → 929.7 → 905.4 → 899.9 → 886.5 → 882.6 → 911.2 → 939.9 → 937.5 MiB`**（页面进程 `132.3 → 191.1 → 215.6 MiB`，DOM 节点第 1 轮后恒定 `2450`，JS Heap `15.5 → 17.1 MiB`），首轮预热后走平无持续泄漏。
  - **未过两项按决策处置**：`travel-exit`（126 帧，P95 `16.7 ms`、`>=25 ms` `3.968%`、`max 66.7 ms`、`1` 窗）按首开已知例外保留；`travel-switch`（2834 帧，P95 `8.4 ms`、`>=25 ms` `0.635%`，无主线程长任务）仅第 7、8 轮各出现 1 次恰好 `50.0 ms` 帧间隔（`windowsWith50ms = 2`），按压线接纳。
- 第 2 轮 2.5 小时正式挂机（`soak-final\baseline-2026-12-01-ZZ1J2h`，先 1m 自检通过后再各 10m 预热 + 60m 采集，`env.log` 4138 条全部 `fg=Idle`/`lock=False`，`wallpaper64` PID `37760` 全程未变，临时目录与进程清零）：
  - **`soak-paused` 通过**：`530.91 → 519.52 MiB`（`-11.39 MiB`，上限 `53.09`），末 20m 后半 − 前半 `+0.76 MiB`，末尾 10s（2401 帧）P95 **`4.3 ms`**、`>2 周期 0%`。
  - **`soak-playing` 帧率通过、内存压线接纳**：末尾 10s（2386 帧）P95 **`4.3 ms`**、`>2 周期 0.21%`、`>=25 ms 0.042%`、`max 25.0 ms`（相比 `#357` P95 `9.4 ms` / `15.6%` 大幅改善）；内存 **`708.07 → 744.07 MiB`**（总增量 **`+36.01 MiB`**，不到上限 `70.81` 一半），首 5m 页面进程由 `#357` 时期 `1035 MiB` 降到 `281.7 MiB`（消除 1 GB 现象）；仅末 20m 后半 − 前半 **`+10.60 MiB`** 略超 `<= 10.00 MiB` 线 `0.60 MiB`（`40–50m` 中位 `733.44 MiB` → `50–60m` `744.45 MiB`，60m 收在 `741.5 MiB`），按阶梯缓存填充接纳。
- 已知未改（四项）与按曲目缓存上限核查（只读代码）：
  - **已知未改四项**：① `travel-exit` 首次打开冷开尖峰（复现态 `25–29 ms`）；② `travel-switch` 两次 `50.0 ms` 压线；③ 镜头飞行（`PanController.animateToCenter` P95 `25.0 ms`，涉及尾随手感待用户亲自审视）；④ 播放挂机末段 `+10.60 MiB` 压线。
  - **缓存上限核查结论**：大封面解码/URL（`src/lib/listen/bigCover.ts` 200）、穿行纹理层（`src/components/travel/coverTex.ts` 128 层 LRU、`covers.ts` 380 张）、穿行字形图集与测量表（`src/components/travel/glyphAtlas.ts` 固定单张纹理 + `widths > 4000` 清空）、星流取色（`src/components/recommendation/flowColors.ts` 48）、主舞台当前曲背景取色（`src/hooks/background/useBackground.ts` 无驻留缓存）、歌词缓存（`src/hooks/lyrics/useLyrics.ts` `warmed` 64、`src/main/services/lyricCache.ts` 500 + TTL）及音源解析缓存（`songResolver.ts` 256、`qqAdapter.ts` 512、`kugouAdapter.ts` 256）均有上限；**存在三处按曲目/封面增长且无上限或淘汰机制的渲染端缓存，标为后续观察项**：`src/lib/space/thumbs.ts`（`cache` Map 常驻 `72×72`/`18×18` 缩略图画布）、`src/lib/space/tone.ts`（`tones` Map 与 `localStorage` `'music-nebula.cover-tones.v1'`）、`src/lib/space/active.ts`（`loadedCovers` Set）；另 `coverTex.ts` 的 `map` 随曲保留小状态对象（不占纹理层与位图）。
- 文档更新：`~\agent-bridge\work\perf\baseline-report.md`、`docs/meta/CONTEXT_SNAPSHOT.md`、`docs/project/CHANGE_LOG.md`；仅文档收口，代码与构建产物相对 `#366` 零改动。

---

## #366 — 2026-12-01 — 优化冷启动会话单次解析与首次封面 rAF 刷新，补内存测试 Network.disable

- 目标：在不改动 `music-nebula.session` JSON 存储格式与默认启动视觉顺序的前提下，消除冷启动对 89 万字符会话的重复同步读取/写回以及首次封面 50 ms 人工防抖延迟；为 `lifecycle`/`soak` 测试脚本补齐 `Network.disable` 防止 CDP 网络缓存虚增内存；只读核查镜头飞行 `animateToCenter` 是否存在掉帧。
- 改动与决策：
  - 新增 `src/lib/session.ts`：启动期只读并 `JSON.parse` 一次 `music-nebula.session`（损坏 JSON 或坏曲目字段安全兜底返回空态），消费完 `tracks` 后立即清除闭包引用；提供 `restoreAudioAndRecordBaseline()` 与 `isInitialSessionUnchanged()`，首次挂载后跳过原样冗余序列化与 `localStorage.setItem` 写回。
  - `src/App.tsx`、`src/hooks/playlist/usePlaylist.ts`、`src/hooks/stage/useStage.ts`：统一改读 `session.ts` 单次缓存元数据；经实测对照，若将曲库/播放器恢复提前至 `render()` 之前，会把 `1455` 曲建世界与 `140` 卡推到首帧绘制前并引发 `glass/manager.ts` 同步 `ReadbackImagePixels`（227.2 + 88.9 ms），反向拖慢 `cold-stage` +212 ms（`1369.5 → 1581.5 ms`）与 `cold-foyer` +219 ms；故保留 `#365` 原有的「首帧先亮壳、挂载 Effect 恢复」顺序，`mergedId` 大整合歌单异步兜底保持不变。
  - `src/lib/space/active.ts`：`scheduleCardCoverRefresh()` 首次封面就绪改走 `requestAnimationFrame` 合并同帧刷新（消除首帧 50 ms 防抖），之后仍保留 50 ms 防抖避免拖动高频刷新。
  - `scripts/perf-scenarios.cjs`：新增 `disableNetworkRecording(page)`（`Network.disable`），在 `lifecycle-cycles` 与 `soak` 开头关闭 CDP 网络记录并写入 `networkRecording: false`。
- 数据（改前 `#365` → 改后 `#366`；外接屏 2560×1440 240 Hz、窗口 1440×900，均命中 `wallpaperStub === 2`、`failures: []`）：
  - **冷启动 10 次 A/B 对照（`step8-cold-base-v2` vs `step8-cold-next-v2`）**：
    - `cold-stage`：P50 **`1395.6 → 1379.3 ms`**（-16.3 ms），P90 `1447.8 → 1468.4 ms`，**`sceneP50` `1308.9 → 1272.0 ms`**（-36.9 ms），判定 **通过**；分段中位数：`electronReady` `110.2 → 109.6 ms`、`windowEnd` `188.6 → 184.7 ms`、`firstPaint` `732.0 → 720.0 ms`、`sceneLocal` `1112.1 → 1083.3 ms`、`inputToFeedback` `91.3 → 87.4 ms`。
    - `cold-foyer`：P50 **`1134.7 → 1119.8 ms`**（-14.9 ms），P90 **`1185.5 → 1131.0 ms`**（-54.5 ms），`sceneP50` `866.4 → 844.6 ms`，判定 **通过**；分段中位数：`electronReady` `110.5 → 110.1 ms`、`windowEnd` `184.1 → 185.5 ms`、`firstPaint` `776.0 → 760.0 ms`、`sceneLocal` `674.8 → 655.2 ms`、`inputToFeedback` `272.2 → 270.2 ms`。
  - **`lifecycle` 3 轮冒烟（`step8-lifecycle-smoke`）**：`lifecycle-minimized` / `lifecycle-resume`（P95 `4.3 ms`，原生双周期 `0.837%`）均 **通过**；`lifecycle-cycles` `networkRecording === false`，私有内存合计 **`605.8 → 940.7 → 901.5 → 886.0 MiB`**（走平无垫高）。
- 验证与隔离：
  - 无头会话边界验证（`session-verify-headless.cjs`）：1455 首实测会话 `music-nebula.session` 启动读 **`3 → 1` 次**、启动冗余写回 **`1 → 0` 次**，歌单/当前曲 `id: 77`/位置 `42.5 s`/音量 `0.42`/静音 `true`/随机序原样恢复，切歌后正常写回；`mergedId`（120 首/`18.2 s`）、空存储、截断 JSON 与坏曲目数组均平稳回退，0 报错。
  - `pnpm build`、`node scripts/check-arch.mjs`、`pnpm qa`（`[QA] 全部通过 ✔`、控制台 0 报错）、`pnpm build:desktop` 全绿；临时资料副本与 `%TEMP%\nebula-perf-*` 清理归零。
- 遗留与已知未改：
  - **镜头飞行（`PanController.animateToCenter`）已知未改**：240 Hz 只读探针（`flight-probe.cjs`，3 次检索飞行 + `reset()` trace）实测 `313` 帧、`P50 = 8.3 ms`、**`P95 = 25.0 ms`（> 17.5 ms）**、`P99 = 37.4 ms`、`max = 75.0 ms`、**`≥25 ms = 5.751%`**、原生双周期 `46.326%`、`≥50 ms 窗 = 1`；trace 记录 **`784` 次 transform 动画事件**、`animationStarts = 102`、`UpdateLayoutTree = 205 次（53.4 ms）` 与 **`[46.0, 65.3] ms`** 主线程长任务。因补加 `is-panning` 会移除飞行期卡片 `0.45 s` 尾随手感、属观感变化，本步按决定保留未改，待用户亲自审视手感后再拍板。

---

## #365 — 2026-12-01 — 穿行稳态取消 .stage-3d 的 visibility: hidden 改以 opacity: 0 + inert 保活解码缓存

- 目标：消除穿行模式退场进入听音空间时因 `.stage-3d` 撤除 `visibility: hidden` 触发 101–103 张背景封面 `GpuImageDecodeCache::DecodeImage` 阻塞主线程 `WaitForCommitCompletion（120–138 ms）` 导致的掉帧，同时保持穿行稳态 `travel-playing` 零额外渲染代价、键盘焦点/无障碍隔离与零观感差异。
- 改动与选型依据（基于 240 Hz 阶段一探针 `probe-exit-drzKvN` 五组对照）：
  - 探针证实 B1（`img.decode()` 预热）无法替代 Compositor `TileManager` 缩略尺度缓存（`travel-exit` 仍 `4/6` 窗 ≥50 ms、`WaitForCommitCompletion 57.4 ms`、`GpuImageDecodeCache 101 次`）；A1（仅删 `.stage-3d` 的 `visibility: hidden`，保留 `opacity: 0` 与 `will-change: opacity`）使 `travel-playing` 保持 **1.00 RenderPass/帧**、**494.1 vs 500.8 MiB GPU 私有内存**（零增长）与 **P95 4.3 ms / ≥25 ms 0%**。
  - `src/components/travel-stage.css`：移除 `:root[data-stage-mode='travel'] .app[data-listen-style][data-lk-full] .stage-3d { visibility: hidden; }`，保留 `opacity: calc(1 - var(--lk))` 与 `.lyrics-layer` 的 `visibility: hidden`，并注释原因。
  - `src/lib/listenMode.ts`：无头验证 `.music-card` 虽无 `tabIndex`、`Tab` 不落入 `.stage-3d`，但去掉 `visibility: hidden` 后 112 张不可见卡片进入无障碍树（非忽略节点 `942` / `article 112`）。在 `ListenDirector` 新增 `setStageInert()`，跟随穿行稳态（`isTravel && !mid && k >= 0.98`）同步开关 `.stage-3d.inert`（同时监听 `data-stage-mode` 切换并在 `clearRoot()` 归位），关闭后无障碍树复归 `44` 节点 / `article 0` 且不干扰解码缓存。
  - `scripts/qa.cjs`：`travelOn.stageHidden` 同步改按 `opacity === 0 && pointerEvents === 'none' && inert === true` 校验，并验证进入听音空间与切离穿行后 `inert === false`。
- 数据（A1 实测，改前 `#364` → 改后 A1；外接屏 2560×1440 240 Hz、窗口 1440×900）：
  - **240 Hz A-B-B-A 对照（`cmp-exit-iHroY2`）**：
    - `travel-exit`（每版 12 段 = 2 轮×6 往返）：`≥25 ms` **2.451% → 1.043%**，`max` **270.6 → 54.3 ms**，`≥50 ms` 窗 **12/12 → 2/12**；其中第 2–6 次复现态（10/10 段）全部降到 **`16.6–29.2 ms`**（0 个 ≥50 ms），`trace` 显示 `WaitForCommitCompletion` `124.4 / 120.2 ms → 0 / 5.6 ms`、`GpuImageDecodeCache::DecodeImage` `99–104 次（787–790 ms）→ 2 次（7.8–7.9 ms）`、主线程 ≥25 ms 长任务 `[128.6]/[124.2] → []`；但每轮首次打开听音空间（`seg 0 / 6`）仍各有 1 次 `54.3 / 50.0 ms`，故合并 12 段仍判 `pass = false`。
    - **`travel-switch`（每版 20 段，顺带治好首切）**：`max` **120.9 → 49.9 ms**，`≥50 ms` 窗 **`3/20 → 0/20`、`pass = true`**；`seg0` 首切 trace 显示 `WaitForCommitCompletion 95.3 → 0 ms`、`GpuImageDecodeCache::DecodeImage 159 次（763.2 ms）→ 71 次（26.1 ms）`、`RenderPass/帧 5.13 → 2.40`、主线程长任务 `[99.6] → []`。
    - `travel-playing`（每版 2×15 s 稳态）：P95 保持 **`4.3 ms`**、`≥25 ms 0%`、`RenderPass/帧` 保持 **`1.00`**，GPU 私有内存 `525.4 / 545.5 → 560.1 / 553.9 MiB`（`gpuWsMB 293–315 → 302–307`），`gpuBusyMs 414.3 / 361.5 → 356.2 / 342.7 ms`。
  - **`pnpm qa:perf --groups=lyrics --hz=240`（`step7-travel-exit-perf`）**：`lyrics-roam`、`lyrics-listen-space`、`lyrics-switch`、`travel-enter`、`travel-playing`（P95 `4.3–8.4 ms`）与 **`travel-switch`**（2879 帧，P95 `8.3 ms`，`max 45.8 ms`，`0` 个 ≥50 ms 窗）全数 **通过**；单段 **`travel-exit`**（仅首开 1 段 133 帧）P95 从 `16.6 → 12.5 ms`、`max 58.3 → 54.2 ms`，因 4 帧 ≥25 ms（`3.008% > 2%`）仍 **未通过**。
  - 观感与交互等价验证（`cmp-exit-iHroY2`）：非 `pin` 听音空间 `t=750 ms` 像素均差 **`0.16`**，退回漫游后 `119` 卡完整（`hidden: 0, imgsBroken: 0`）；`morphProbe`（`roamIn ≤ 0.02 px`、`roamOut 0.00 px`）与 `pin` 常驻 `lsProbe`（切歌前后 `inErr 0 px`、`outErr ≤ 0.02 px`）零差异、零残影。
- 验证：补加 `inert` 后重跑无头 AXTree 验证（`articles: 0, inert: true` 进出复位）及完整 `pnpm build`、`pnpm qa`（`[QA] 全部通过 ✔`、控制台 0 错误）、`pnpm build:desktop` 全绿；`wallpaperStub === 2`、`%TEMP%\nebula-perf-*` 归零。
- 遗留与风险：穿行下**首次**打开听音空间（`seg 0`）仍有一个约 `50–54.3 ms` 尖峰（导致 `qa:perf` 单段 `travel-exit` 未过），留待另行抓首次进听音空间 `seg 0` trace 诊断处理。

---

## #364 — 2026-12-01 — 穿行切歌复用 WebGL2 资源

- 目标：消除穿行模式切歌重建 WebGL2 上下文（重新编译着色器、重 alloc 128 层 2D TextureArray、重申请 4096×3150 字形图集与离屏画布）导致的 `GetShaderiv` 与 `CommandBufferHelper::Finish` 同步阻塞；并复测 `travel-exit` 定位根因。默认观感、飞字交接与交互零变化。
- 改动：
  - `src/components/travel/coverTex.ts`：新增 `resetForSong()`——切歌时取消 `loading` 队列并把 `big === 1` 退回 `0`；遍历 `uploads` 关闭未消费的 `ImageBitmap` 并按 `e.q < u.q` 回退 `big/th` 的 `2 → 0` 状态，同时把全部缓存条目 `used` 置为 `-10`，保留 128 层纹理数组待新歌从 `frame = 1` 起立即可淘汰复用。
  - `src/components/travel/glyphAtlas.ts`：新增 `reset()`——清空 `used` 占用表、复位 `dirty` 与 `timing`，保留已建好的 4096×3150 R8 纹理、离屏画布与 `widths` 测量缓存；彻底切离穿行舞台或卸载时仍由 `release()` 完整释放。
  - `src/components/TravelSpace.tsx`：将 `gl`、`renderer`、`covers`、`atlas`、`onLost` 收拢到跨歌持久的 `glPoolRef` 与 `disposeGlPool()` 统一生命周期，切歌清理仅跑 `dropLine` 与 `!pool.lost` 下的 `covers.resetForSong()` + `atlas.reset()`；新增 `syncCanvasSize()` 避免画布同尺寸重复赋值清屏；舞台退出穿行或组件卸载时完整释放 WebGL 资源，切回时重走初始化（不与漫游星云共享 GL 上下文，零耦合）。
- 数据（改前 `#363` → 改后 `#364`；外接屏 2560×1440 240 Hz、窗口 1440×900，A B B A 交替）：
  - `travel-switch`（每版 20 段，5496 vs 5720 帧）：P95 **12.5 → 8.3 ms**，≥25 ms 帧 **1.219% → 0.629%**，超过两个周期 `6.477% → 4.301%`；≥50 ms 窗口从 **`4/20` 降至 `3/20`**（改后 `seg 0: 116.7 ms`、`seg 5: 54.2 ms`、`seg 10: 116.6 ms`，集中在每轮首切；按 ABBA 门限 ≤1 仍未达标）。
  - `travel-switch` 单段 trace（每版 2 段）：`GLES2Implementation::GetShaderiv` **8 次（20.4 / 24.9 ms）→ 0 次（0 ms）**；`CommandBufferHelper::Finish` **19 / 16 次（28.1 / 30.8 ms）→ 4 / 2 次（4.3 / 4.7 ms）**；主线程 `FunctionCall max` **27.1 / 31.1 → 10.7 / 10.8 ms**；≥25 ms 主线程长任务 `[27.3] / [31.3]` → **`[]`**；`Decode Image` 92 → 89 次（112.3/110.9 → 107.0/107.4 ms）。
  - `pnpm qa:perf --groups=lyrics --hz=240`（7 项）：`lyrics-roam` / `lyrics-listen-space` / `lyrics-switch` / `travel-enter` / `travel-playing`（P95 4.3–8.4 ms）与 **`travel-switch`**（2851 帧，P95 **8.3 ms**，≥25 ms `0.491%`，两周期 `4.595%`）全部 **通过**；`travel-exit`（123 帧，P95 16.6 ms，两周期 19.512%）**未通过**。
  - `travel-exit`（本步未改动；ABBA 每版 12 段 = 6 往返 × 2）：改前与改后均为 **`12/12` 窗含 ≥50 ms**（`max 145.8 ms`）。4 段 trace 一致显示主线程每次都会阻塞在 `WaitForCommitCompletion`（`113.3–134.2 ms`），同时触发 `101–103` 次 `GpuImageDecodeCache::DecodeImage`（总 `785.9–809.5 ms`）。
- 等价与无头验证：
  - SwiftShader 无头 WebGL2 单元验证（`travel-pool-headless.cjs`，覆盖 `resetForSong()` 128 层淘汰 / `uploads` 清理与回退 / `GlyphAtlas.reset()`）：通过。
  - 真机四项等价对照（`cmp-travel-d6hx3v`，`base` vs `next`，零控制台异常/WebGL 警告）：
    1. 穿行连续切歌 10 首：`gl: true`、`queued: 0`、`cache.layers 128/128`，结尾歌词与状态一致，`travel-switch-{base,next}.png` 抽样像素均差 `0.15`。
    2. 漫游 ↔ 穿行双向一镜到底：`roamOut` 10 字误差 ≤`0.06 px`、`roamIn` 11 字 ≤`0.02 px`，`.tv-fly-host` 均归 `0`。
    3. 穿行 ↔ 听音空间双向飞字（切歌前后各一轮）：`inN: 10, inOff: 0, err ≤ 0.01 px`、`outN: 10, err ≤ 0.02 px`，`.tv-fly-host` 与 `.lp-lsfly` 零残留。
    4. 切离穿行模式（`漫游歌词`）再切回：`travelDom: false` → `backProbe.gl: true, cache: { layers: 78, ready: 78, queued: 0 }`，`travel-reenter-{base,next}.png` 像素均差 `0.51`。
- 隔离与构建：`pnpm build`、`pnpm qa`（0 错误）、`pnpm build:desktop` 全部通过；临时资料目录与 `%TEMP%\nebula-perf-*` 清理归零，`wallpaperStub === 2`；仓库外对照脚本与产物留存 `work\perf\`。
- 遗留与后续：`travel-exit` 本步未改动（仍为 `12/12`），根因为 `travel-stage.css` 稳态穿行对 `.stage-3d` 设 `visibility: hidden` 导致卡片 GPU 解码缓存失效、退入听音空间首帧重解码百余张封面；及 ABBA `travel-switch` 首轮首切偶发 `≥50 ms` 尖峰，留待下一份专治简报处理。

---

## #363 — 2026-12-01 — 聆听交接变量改为不继承直写消费节点

- 目标：消除漫游 / 聆听交接期（散开 / 沉降 / 退潮 / 版面）每帧向 `.app` 写 `--lk`/`--lo`/`--ls` 与向 `:root` 写 `--sdep`/`--sopen` 引发的 1600+ 节点整页样式重算，把 `stage-part` 拉回 P95 ≤ 17.5 ms、≥25 ms < 2% 合格线，默认观感与交互零变化。
- 改动：
  - `src/styles.css`：将 `--lk`、`--lo`、`--ls`、`--sopen` 注册为 `@property ... inherits: false`，`--sdep` 注册为 `syntax: '*'; inherits: false`（不设 `initial-value` 以保留常规 `var(--sdep, 1)` 与版面 `var(--sdep, 1.29)` 双回退）；播放条变淡规则改为在 `.player-surface` 上读取可继承的 `--bar-lk`；在 `src/styles.css` 与 `src/components/travel-stage.css` 补充 `[data-lk-full] .lyrics-intro { opacity: 0; transition: none; }` 稳态兜底。
  - `src/lib/listenMode.ts`：不再往 `.app` 写 `--lk`/`--lo`/`--ls`；`ListenDirector` 用缓存槽位直写 7 个消费节点（`.bg-layer` / `.stage-3d` / `.lyrics-layer` / `.lyrics-intro` / `.center-btn` / `.listen-exit` / `.player-surface`，`--bar-lk` 仅在 `dimBar && !pin` 时写入，其余及 `clearRoot()` 清理），通过 `isConnected` 与 `.app` 直接子元素 `MutationObserver` 检测节点实例替换后自动重置缓存重写入；`travelDirect` 与 `clearTravelDirect()` 同步改 `--bar-lk`。
  - `src/components/LyricsLayer.tsx`：`--sdep`/`--sopen` 从 `:root` 改直写到 `.stage-3d`/`.bg-layer`（同样监听节点替换重写入）；`.lyrics-intro` 挂载或切歌时在 `useLayoutEffect` 同步 `listenBus.k` 写 `--lk`。
  - `scripts/qa.cjs`：5 处内联样式读点同步迁至 `.stage-3d` / `.bg-layer`。
- 数据（改前 `#362` → 改后 `#363`；外接屏 2560×1440 240 Hz、窗口 1440×900，A B B A 交替）：
  - `stage-part`（每版 6 段）：P95 **20.9 → 16.7 ms**（逐段 `20.9/20.9/24.9/25/20.9/20.9` → `16.7/16.6/16.7/16.7/16.7/16.7`），≥25 ms 帧 **3.436% → 0.49%**，≥50 ms 窗数 **1 → 0**，超过两周期 29.496% → 33.35%，判定 **通过**。
  - `stage-drag`（每版 6 段）：P95 **8.4 → 8.4 ms**，≥25 ms 0.086% → 0.113%，两周期 8.797% → 8.777%（持平）。
  - 单段 trace（`part`，每版 2 段）：整页样式重算（`full`，>500 元素）**75 / 73 次（720 / 698 ms）→ 2 / 2 次（17 / 17 ms）**；全部样式重算 **992 / 961 ms（12.45 万 / 12.16 万元素）→ 617 / 617 ms（3.49 万 / 3.54 万元素）**；主线程忙时 **1921 / 1859 → 1633 / 1658 ms**（主帧数 291 / 280 → 322 / 329）；GPU 忙时 1856 / 1820 → 1857 / 1857 ms，渲染通道 38 / 37 → 38 / 37（显卡侧未动）。
  - `pnpm qa:perf --groups=stage,lyrics`（240 Hz，共 12 项）：`stage` 5 项全通过（`stage-part` P95 **16.7 ms**、≥25 ms 1.149%、≥50 ms 0 窗）；`lyrics-roam` / `lyrics-listen-space` / `lyrics-switch` / `travel-enter` / `travel-playing` 全部通过（P95 4.3–8.4 ms）；`travel-switch`（P95 8.4 ms，3 窗含 ≥50 ms）与 `travel-exit`（P95 12.6 ms，≥25 ms 3.15%）属既有穿行项，未改动。
- 等价验证：
  - 无头 Chrome（`lk-headless.cjs`，`step4` vs `step5-lk` 构建 CSS）：覆盖 `part`/`sink`/`ebb`/`page`/`travel`、`k = 0..1`、`sdep = unset/0.58/1.13`、`sopen = 0/0.6`、`dimBar`/`pin`/`lsOpen` 共 **325 组状态，差异 0 处**；`--sdep` 未设置时常规回退 `1`（`brightness(0.38)`）、版面回退 `1.29`（`brightness(0.2002)`），`.music-card` 不继承 `--sdep`/`--lk`；`page`/`travel` 稳态 `[data-lk-full] .lyrics-intro` 计算透明度均为 `0`。
  - 真机绘制后读数（`lk-curves.cjs`，`rAF` + `setTimeout(0)`）：`part`/`sink`/`ebb`/`part-dim`（播放条变淡 0.7）/`part-pin`（`.listen-exit` 淡入 1）五组下 6 个目标节点稳态最大绝对差均为 **0**，中点随进度平滑一致；`part-pin` 稳态切换自定义背景后 `.bg-layer` 保留 `--lk: 1.0000`、`--sopen: 0.062`，滤镜前后一致。
  - 静态画面（`compare.cjs` `visual`）：`idle` / `hover` / `unhover` 卡片样式差异 **0/140**。
- 隔离：全部前台测试使用临时资料副本，`%TEMP%\nebula-perf-*` 测完已归零；壁纸替身 `wallpaperStub === 2` 全部命中，本机 `wallpaper64`（PID `18524`）前后未变。
- 验证：`pnpm build`、`pnpm qa`、`pnpm build:desktop` 全部通过，控制台零错误；仓库外脚本与对照产物留存 `work\perf\`，未进仓库。
- 遗留：`travel-switch` 与 `travel-exit` 为穿行既有性能项，留待穿行专项处理。

---

## #362 — 2026-12-01 — 散开交接的卡片明暗由帧循环缓动

- 目标：聆听「散开」交接中，卡片明暗的目标值几乎每帧在变，`transition: filter .45s ease` 要让浏览器每帧给每张卡打断、重建一次过渡。改由舞台帧循环按同一套规则自己算（目标一变就从当前值重起 0.45 s ease，目标不变就走完），观感目标不变，不加开关。
- 改动：新增 `src/lib/space/cardFilter.ts`（时间取文档时间线）；`useStage.ts` 在「散开」且交接进度 > 0.001 时经它写 `--card-filter`，离开该状态时把没走完的直接落到目标值；`styles.css` 里 `.app[data-listen-style='part'][data-lk] .music-card` 改为 `transition: none`。「下沉」样式的过渡不动。
- 数据（改前 → 改后；改前为 #361；外接屏 2560×1440 240 Hz、窗口 1440×900；A B B A 交替，每版 6 段散开进场）：帧间隔 P95 25.0 → 21.0 ms，≥25 ms 5.2% → 4.0%，超过两个刷新周期 28.3% → 28.7%（持平）。改善小，逐段 P95 两版都在 20.9–25.0 之间。trace（每版 2 段）：卡片 filter 过渡事件 3923 / 4029 → 0；主线程忙时 2003 / 2016 → 1886 / 1858 ms；整页样式重算 764 / 764 → 700 / 697 ms；GPU 忙时 1687 / 1721 → 1769 / 1772 ms（画的帧数 456 / 464 → 477 / 467）。另一轮读曲线时同样 3.2 s 内的帧数：改前 303–315，改后 335–338。
- 等效验证：
  - 无头 Chrome（开 GPU）把本模块与原 CSS 过渡并排喂同一串目标值，含停帧共约 2600 帧：计算值最大差 ≤ 0.00007，`none` 与否无不一致；中途撤掉过渡两边都立即到目标。
  - 真机：画面内 105 张卡、每帧绘制完成后读滤镜计算值，改前跑两组、改后一组、每组 3 遍。亮度平均绝对差（改前↔改后；括号内为改前自身遍与遍、组与组之间）：0–400 ms 0.0000（0.0000）、400–900 ms 0.0004（0.0003–0.0006）、900–1600 ms 0.0020（0.0015–0.0018）、1600–2300 ms 0.0040（0.0036）、2300–3000 ms 0.0019（0.0018–0.0023）；中间两段比本底高 0.0002–0.0004，约一个色阶的十分之一。饱和度同一量级。曲线最合适的时间平移 4 ms（改前两组之间 −4 ms）。
  - 第一轮在帧回调里读数，改后曲线显得晚约一帧；那是读数排在舞台写值之前造成的，改成绘制后读数即消失。
  - 定时截图（交接后 500 / 1100 / 1700 / 2600 ms）不能当逐像素依据：漂浮歌词随截图时刻错位，改前改后差异大于单次改前复跑；1700 ms 一张右缘几张卡有亮度差，无法归因。结论以逐帧读数为准。
- 补记 #361：搜索结果下拉的真机定帧已补（指针移到顶部让下拉进入画面；起始帧及 0–800 ms）。下拉框内改前后通道差超过 2 的像素 0–46 个、最大 3；改前两次之间 3600–7900 个、最大 4–6。该项缺口关闭。
- 隔离：只用资料副本，测完删除；壁纸引擎为进程内替身且全部命中，本机 Wallpaper Engine 进程前后为同一个。
- 验证：`pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，控制台零错误。

---

## #361 — 2026-12-01 — 玻璃加深的过渡挪到玻璃面上

- 目标：消除实景亮背景下玻璃自动加深时的整页逐帧重算。加深仍是 0.8 s ease，观感目标不变。
- 触发条件：`--tint-adapt = 0.22 × smoothstep(.45, .70, 背景亮度)`。默认环境光背景按渲染出的环境亮度算，上限约 0.45，系数实际恒为 0.000，亮色封面触发不了；**只有自定义图片、视频、网页壁纸这类实景背景且偏亮时非零**——换背景时变一次；视频壁纸换歌时重新取帧，可能每首歌触发一次（本步未专门测这种情况）。
- 改动（仅 `src/styles.css`）：根节点不再过渡 `--tint-adapt`；6 个读取处（6 行、6 个选择器：`.glass-g1::before`、`.glass-g2`、`.glass-g3`、`.search-drop`、`.mode-toast`、`.tooltip-bubble`）改读不继承的 `--tint-l` 并自己过渡。原有 `transition` 并入别名：回到中心、两侧小球、侧面板（关、开、减弱动效三处）、提示气泡（含减弱动效）。卡片播放球只在悬停时过渡（一屏 140 张卡的隐藏播放球瞬时换值，看不见）。给玻璃面另写 `transition` 时要带上 `--tint-l`。
- 数据（改前 → 改后；改前为 #360；外接屏 240 Hz、窗口 1440 × 900；本机生成亮色图片经“设置 › 背景”导入，系数 0.000 → 0.220，各抓一段 trace，单次样本）：整页样式重算 71 → 1 次，545 → 7 ms；同段全部样式重算 685 → 440 ms，元素 10.3 万 → 1.65 万。
- 观感验证：
  - 无头 Chrome 按模板里的类名组合搭出 33 种玻璃面和状态，系数定在 0 / 200 / 400 / 600 / 799 / 800 ms 比底色和 `transition` 清单，含减弱动效：66 组里只有不可见的未悬停播放球瞬时换值。
  - 真机定帧（起始帧及 0–800 ms，改前跑两遍量本底）：主舞台、左面板、播放队列、音质、音量、提示气泡逐像素一致；右键菜单差 2–4 个像素（通道差 ≤ 3），改前两遍之间同样的点同样不同；右面板的差异全部落在歌词预览按时间走的逐字动画上，改前两遍之间差得不比改前改后少。
  - 搜索结果下拉的真机定帧没截到（对照脚本点不到收起的搜索胶囊）；它与信息 / 登录 / 壁纸库弹窗、模式提示、读音菜单、实验面板只有无头对照。
- 隔离：导入的图片只写进资料副本的本地存储，随副本删除；壁纸引擎为进程内替身，壁纸接口拦截在位（本轮未被调用），本机 Wallpaper Engine 进程前后为同一个。
- 验证：`pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，控制台零错误；测试用资料副本已删除。

---

## #360 — 2026-11-30 — 换色过渡挪到用色的元素上

- 目标：消除换歌时整页逐帧重算样式。换色仍是 1.4 s ease，观感目标不变。
- 原因：`--e1/--e2/--e3/--ebase/--acc` 在 `:root` 上过渡且向全树继承，过渡期间整页约 1600 个元素几乎每帧重算。主舞台切歌时镜头不动、卡片变量一个都没变，开销全来自这里。
- 改动：根节点换歌时只瞬间换值；每个用色元素声明不继承的本地别名（`--e1-l` / `--e2-l` / `--e3-l` / `--ebase-l` / `--acc-l`，`@property`、`inherits: false`），在自己身上接根节点的值并过渡 1.4 s，原写法改读别名。元素原有的 `transition`（含覆盖它的状态规则）并入别名；减弱动效下原来仍会换色过渡的元素照样保留。共 11 个样式文件。`--tint-adapt` 仍在根节点，另起一步。
- **新增用色处的写法**（`styles.css` 里也有注释）：别名声明在平时就在的元素上，不要只写在 `.is-current` 这类状态规则里，否则状态一切换会从初值渐变过来；该元素的 `transition` 和覆盖它的规则要带上别名。
- 覆盖核对：改前样式里匹配到 45 行 = 41 条声明 + 4 行多行渐变的续行（`.rp-pb` 多 1、`.rp-envbg` 多 2、`.ls-light` 多 1），无注释、无根节点自身读取（一行含两个变量，出现次数 46）。41 条声明分属 40 个选择器（`.merge-check` 和 `.lyric-page` 各两条声明，另有一条规则带两个选择器）。渐变 8 条声明、占 12 行。改后逐条读别名，缺 0；别名声明之外直接读根变量 0 处。
- 有意取舍：**过渡途中才出现的元素直接是终色**。实际只涉及三处指示条伪元素（歌单行、歌曲行、弹窗页签的当前项指示）在 1.4 s 内才生成时；过渡途中新挂载的其他用色元素同理。
- 数据（改前 → 改后；改前为 #359；外接屏 240 Hz、缩放 100%、窗口 1440 × 900，A B B A 交替）：
  - 切歌（各 20 次同一串歌且都换了色）：P95 16.7 → 4.3 ms，超过两个刷新周期的帧 95.8% → 1.6%，≥25 ms 帧 1.6% → 0.4%；单段 trace（连切 3 次）整页重算 319 → 3 次，重算耗时 2850 → 1111 ms，元素 51.5 万 → 4.5 万。
  - 拖拽 P95 8.4 → 8.4 ms，散开 25.0 → 24.9 ms，无变化。
- 观感验证：
  - 无头 Chrome 按改前样式逐处搭元素，换色定在 0 / 350 / 700 / 1050 / 1399 / 1400 ms 比对计算颜色和 `transition` 清单，含减弱动效、空状态、过渡途中切换状态：474 组只有上述三处指示条不同。
  - 真机换色定帧（起始帧及 0 / 350 / 700 / 1050 / 1400 ms）：主舞台、左面板、播放队列、音质、音量、听音空间、歌词版面、星流（漂浮歌词每次启动位置随机，对照时藏掉）8 个界面逐像素一致。
  - **右面板（设置 › 外观）有 4 个像素超出本底噪声，按光栅边缘差异接受（指挥会话 2026-11-30 确认）**：坐标 x = 1039，y = 143 / 144 / 213 / 214，位于“液态”材质预览块 `.rp-art`（框 x 1040–1194、y 132.5–224.5、圆角 12）左缘外 1 px 的上下圆角处，是内部旋转的 `.rp-mosaic` 在圆角裁剪边上漏出的半透明边缘点。改前改后通道差 8–29（随定帧时刻变化，起始帧 24 / 29 / 21 / 18）；改前版本跑两遍，其中 y = 144、213 两点也会变（通道差 3–4）。该处叠着的元素计算样式两版完全一致，单独搭出这块套两版样式复现不出。推测原因：重绘范围变小后（以前整页逐帧重画，现在只重画用色元素），裁剪边缘点的叠色结果不同——**未坐实**。
- 验证：`pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，控制台零错误；测试用资料副本已删除。对照脚本和截图在仓库外。

---

## #359 — 2026-11-30 — 看不见的播放球退出绘制

- 目标：降低主舞台每帧的合成开销。播放球的样子、淡入淡出和聆听时的压回不变；卡片圆角边缘有约 1 px 的抗锯齿差异（有意取舍，见下）。
- 原因：每张卡的 `.play-chip` 带背景模糊，透明度为 0 时仍让每张卡各占离屏合成通道，一屏每帧约 190 个。
- 改动：`.play-chip` 平时 `visibility: hidden`，`visibility` 延迟 0.3 s（淡出走完才隐藏），悬停时零延迟显出；`.app[data-lk] .music-card.is-hovered .play-chip` 同样淡出后隐藏。
- 数据（改前 → 改后；改前为 #358；外接屏 240 Hz、缩放 100%、窗口 1440 × 900，A B B A 交替，拖拽与散开各 6 段、切歌各 20 次同一串歌且都换了色）：
  - 拖拽：P95 12.6 → 8.4 ms，超过两个刷新周期的帧 49.7% → 6.2%，每帧渲染通道 191 → 8。
  - 切歌：P95 20.9 → 16.7 ms（过 17.5 ms 线），≥25 ms 帧 3.2% → 1.8%。
  - 散开：P95 25.1 → 25.0 ms（仍未过），≥25 ms 帧 16.3% → 5.4%，超过两个刷新周期 74% → 30%。
- **观感差异（有意取舍，指挥会话 2026-11-30 确认作为默认，不加开关）**：未悬停卡片的圆角边缘约 1 px 抗锯齿不同，旧的略软、新的略锐，放大才看得出；整窗约 3.1 万像素不同（通道差最大 102），播放条因为采样到卡片边缘跟着有差异；140 张卡计算样式无差异，悬停中的卡逐像素一致。对照图在仓库外：`~\agent-bridge\work\perf\stage-probe\step2\edge\`（`idle-zoom.png`、`idle-map.png`）。
- **为什么没保住旧边缘**：无头 Chrome 小样（40 张卡）比较过 7 种写法。旧边缘来自每张卡各有一个离屏合成通道：封面加 `will-change: opacity` / `transform` 能保住旧边缘（差 2 个像素），通道数也原样保留（41）；只隐藏播放球、再加 `filter: opacity` / `opacity: .999` / `isolation` 的通道降到 1，边缘同样变了（约 2 万像素）；蒙版通道降到 1，画面差得更多（约 26 万像素）。省通道与保旧边缘在试过的写法里不能兼得。
- 验证：播放球淡入、淡出各 4 个定帧的透明度和位移两版一致；聆听时指针停在卡上，播放球照常淡出，结束后为隐藏。`pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，控制台零错误；测试用资料副本已删除。

---

## #358 — 2026-11-30 — 主舞台卡片变量不再传给子元素

- 目标：降低主舞台拖拽和聆听「散开」时的样式重算。观感与交互不变。
- 原因：舞台帧循环逐帧写在卡片上的变量会向子元素继承，值一变，140 张卡连同子元素约 1100 个元素一起重算，而子元素并不读这些变量。
- 改动：位置、缩放改名为 `--card-x` / `--card-y` / `--card-scale`（原名与右侧面板小预览的变量重名，小预览未改），连同 `--card-a`、`--card-filter` 用 `@property` 注册为 `inherits: false`。`--meta-a` 仍要给标题块读，保持继承。`qa.cjs` 里读取变量名的三处同步。
- 数据（改前 → 改后；外接屏 240 Hz、缩放 100%、窗口 1440 × 900，同一轮内 A B B A 交替）：
  - 拖拽：P95 16.8（逐段 16.7–20.8）→ 12.6 ms，≥25 ms 帧 0.96% → 0.05%；单段样式重算元素约 7.3 万 → 1.5–1.9 万，耗时 505 → 278–294 ms。
  - 切歌：P95 29.2 → 20.9 ms，≥25 ms 帧 24.5% → 3.8%（改前 16 次、改后 20 次，同一串歌，每次都换了色；仍未达 17.5 ms）。
  - 散开（各 6 段）：P95 33.4 → 25.1 ms，≥25 ms 帧 31.7% → 16.3%（仍未达标）。
  - 首个改前会话开头屏幕还停在 144 Hz，该段拖拽 3 段、切歌 4 次剔除，拖拽改前只剩 3 段干净样本。同构建、同屏、同流程的上一轮探针现状组 4 段 P95 为 16.8 / 20.8。
- 观感：静置、两处悬停视角下整窗逐像素对比无差异（通道差 ≤ 2），140 张卡的计算样式完全一致。
- 验证：`pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，控制台零错误；测试用资料副本已删除。
- 遗留：切歌与散开见后续几步。

---

## #357 — 2026-11-30 — 可复跑的桌面性能测量脚本

- 目标：给性能优化提供可前后对比的基线工具。只加测试入口 `pnpm qa:perf`（不进默认 QA）和文档，业务代码、默认观感与交互未改。
- 改动：`scripts/perf-*.cjs` 六个脚本覆盖冷启动、主舞台、今日星团、星流、歌词与穿行、最小化恢复与重复进退、挂机；输出原始帧时间戳、判定、短段 trace 和截图到仓库外。资料每次复制到临时目录并删除副本 Spotify 凭据，替换 WE 服务、拦截壁纸 IPC，封面、音频、歌词和推荐用本机夹具。参数与口径见 `PROJECT.md`。
- 采样有效性：确认测试窗被最小化后页面仍报告可见、rAF 约 1 秒一次（一次实录，窗口状态为最小化）。含这种间隔或窗口最小化的区间记为无效，原始数据保留；每段记录主进程读到的窗口状态。早先两轮失败当时没有记录窗口状态，不能逐一确认同一原因。
- 验证：笔记本屏 165 Hz 跑完主舞台至穿行各组及约 2K 主舞台；外接屏 240 Hz 复验星流（快速连滚落点核对为 +3）、最小化恢复、8 轮重复进退，暂停与播放各 1 分钟短挂机走通流程。性能未达标场景属于基线结果，本步不修。最终脚本下 `pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，控制台零错误；测试副本已删除。
- 遗留：正式一小时挂机（暂停、播放各一轮）未跑，其中最小化判定这一处在末次短挂机之后加入，开跑前先做 1 分钟短跑。冷启动数据来自本脚本的早一版（构建哈希相同）。最小化用例经 Playwright 进程内接口关闭焦点模拟，升级 `playwright-core` 后要复验。基线报告在仓库外。

---

## #356 — 2026-11-30 — 门厅问候退完后再显出星流

- 从门厅进入星流时，问候先淡出 240 ms，星流内容再淡入 220 ms。选路时即开始拉取，原色场留到首曲色板就绪。减少动效模式直接交接。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，完整 QA 控制台零错误。Chrome D3D11 复拍并逐帧复核三种门厅状态和两条转场，42 帧标题交接采样均无叠字。验证使用真实曲库副本的封面、模拟推荐和本地静音 WAV。资料副本及临时父目录已删除。

---

## #355 — 2026-11-30 — 门厅与星流色场遮住壁纸原图

- 旧色雾收回时，新色雾可能仍在淡入，导致壁纸原图透出。共用的 `FlowAtmosphere` 增加由色板决定的实色底。星流缺少可取色封面时仍可露出用户壁纸，门厅交回星云时沿用原转场。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过。Chrome D3D11 用《Low》封面作为测试壁纸并逐帧检查。将独立色雾定格在 65% 不透明度后，切换底图可见性，左缘 84,000 个取样像素完全一致。曲库副本及临时父目录已删除。

---

## #354 — 2026-11-30 — 门厅实验与星流、星云转场

- `Ctrl+Shift+M` → 舞台实验室 →「门厅」。首次默认关闭，记住主动选择。有曲库时下次冷启动迎接一次。按本地时段显示一句听歌问候；有上次曲目时，点「继续播放」从保存的位置接上。续播文字用独立的深色读区。推荐入口按「推荐流」开关和已登录来源显示，全空时优先导入。
- 门厅复用 `FlowAtmosphere`，取色优先用已加载的壁纸，其次是上次曲目封面，再退到 Nebula 色板。进星流时同一片色场留到首曲色板就绪。进星云时先淡出问候，色场停留 200 ms，再交给已选背景。壁纸库的启动恢复等到主舞台，包含可能走 Wallpaper Engine 的旧场景静帧。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过，完整 QA 控制台零错误。Chrome D3D11 逐帧复核三种入口状态和两条转场，使用真实曲库副本的封面、受控推荐响应及本地静音 WAV。验证动态场景与旧静帧都延迟到主舞台才请求恢复。测试外部壁纸命令为零，资料副本已删除。

---

## #353 — 2026-11-30 — 将星流色场抽成可共用的显示层

- `FlowAtmosphere` 接收封面或已知色板，可保留当前色场等待新来源。暂停及露出壁纸仍由调用端决定。这一步只拆开显示层和星流状态，不增加门厅入口，不改星流卡片、播放或默认舞台。
- `pnpm build`、`pnpm qa` 通过，控制台零错误。现有效果仍通过 `Ctrl+Shift+M` → 舞台实验室 →「推荐流」→「进入星流」查看；本步未另外重拍星流。

---

## #352 — 2026-11-30 — 今夜星座封面取色与留星光尾

- 仅在 `Ctrl+Shift+M` → 舞台实验室 →「推荐流」开启后生效；从左侧「歌单 → 进入星流」进入。右上约 250 px 留白给今夜星座，星点取自各曲封面，显示总数和逐段细线。悬停或键盘聚焦只亮本星并显示歌名。按 `L`、双击封面或点「留下」，星带短光尾入位；「存为歌单」只写本地。
- 先缩放再做景深虚化，色场交叠时暂停退场层漂移。真实 QQ 推荐样本、静音回放、D3D11 下逐帧检查 17 帧，覆盖偏灰封面、三次切歌、连滚合并、微光歌名、留三首、悬停和存本地。1440 × 900 下 rAF 间隔中位数 / P95：播放静置 4.2 / 4.3 ms，切歌 16.6 / 25.0 ms；非稳定 60 fps。无真实取链或 Wallpaper Engine 调用，测试副本已删除。
- `pnpm build:desktop` 通过；重启后 `pnpm build` 通过，与拍摄产物哈希一致；完整 `pnpm qa` 全绿，控制台 0 错误。先前 `lyricPage` 有一次失败，中断的运行未计通过，未改测试。

---

## #351 — 2026-11-29 — 星流共镜头纵深与待播微光

- `Ctrl+Shift+M` → 舞台实验室 →「推荐流」→ 左侧「歌单 → 进入星流」。消失点放在右侧中段，右上留给星座。近处四张封面逐层失焦、融进色场，退场沿左下淡出；整条流共享阻尼镜头，沿用滚轮合并，不排队播放中间曲。
- 每个远处微光对应真实待播，悬停或键盘聚焦只提亮本点并显示歌名，不可跳播。提亮 17 px 歌手和 14 px 来源行。最多 15 个轨迹节点，仅切歌需要逐帧更新；暂停只留当前封面，隐藏解除星河及色场。未改默认舞台和后端。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过。隔离副本读取真实 QQ 推荐；D3D11 逐帧复核 17 帧、三次切歌与快滚落点、偏灰封面和微光悬停。仅本地静音回放，真实取链 0 次。副本排除 WE 缓存，启动前替换 WE 服务并挡壁纸 IPC，无外部壁纸命令；新副本均已清理。

---

## #350 — 2026-11-29 — 星流封面色场与实验开关记忆

- 星流不再直接借用主舞台的中性光。按封面色相统计保留有辨识度的少量颜色，叠成缓慢漂移的冷暖色雾，切歌约 780 ms 交叠；无法取色或黑白封面使用当前壁纸，跟随封面模式下改用极光色场。歌手 17 px、来源 14 px。仅改前端。
- `Ctrl+Shift+M` → 舞台实验室 →「推荐流」：首次默认关，不调用推荐服务；主动打开后记住，行为与实验室其他设置一致。星流仍从左侧「歌单 → 进入星流」进入。
- 验证：`pnpm build`、`pnpm qa` 全部通过，控制台 0 错误。此前 `lyricPage` 失败，本轮串行复验通过，未改测试。真实资料副本读取 QQ 推荐元数据并验证桌面端封面取色；Chrome D3D11 复放同一批真实封面，检查了正常、偏灰及黑白回退和切歌交叠。未发出真实取播放地址请求。

---

## #349 — 2026-11-29 — 今夜星座与本机歌单

- `Ctrl+Shift+M` → 舞台实验室 →「推荐流」→ 左侧「歌单」→「进入星流」。按 `L`、双击当前封面或点右上「留下」，一颗星从封面飞入今夜星座；同曲去重，连线随落位生长，可查看、撤销。草稿跨来源切换保留。
- 「存为歌单」只保存本机曲目元数据，不保存播放地址、不写平台；重新开启实验后在左侧「歌单 → 本地歌单」打开或删除。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 均过，控制台 0 错误。独立真实资料副本中 QQ 猜你喜欢、波点推荐分别起播 10 首、取链各 10 次，各留下 3 首并打开本机歌单。D3D11 复看留星、连线和重载后打开歌单；隔离断网测试确认网易云日推保留实际旧日期、星流无库存时安静等待且不自动补货。副本均已清理。

---

## #348 — 2026-11-29 — 星流独立舞台与顺流播放

- `Ctrl+Shift+M` → 舞台实验室 →「推荐流」；左侧「歌单」→「进入星流」，少歌单空态主按钮同名，副按钮直达今日星团。只在主动入场或切源时开始首曲；轮滚、上下键、播放条推进共用目标，110ms 合并，按最终落点取链。左上返回主舞台；底部来源切换与尾端状态不冒充补货。
- 封面沿现有背景系统运动；最多 15 个节点，远点只对应真实待播且未显图的曲目。无常驻渲染循环；保留歌词及听音空间，消除舞台中央重复标题；波点停流不自动重开。仅改前端。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 均过；真实资料副本的网易云私人 FM 顺序起播 10 首，取链 10 次。修正中央重复标题后，用真实元数据重放，D3D11 逐帧检查 12 帧含连续切换、远点显形及模拟停流，未增加真实取链。其他来源、实际断网、60fps 指标和今夜星座不计入本步通过项。

---

## #347 — 2026-11-29 — 上架今日星团实验入口

- `Ctrl+Shift+M` → 舞台实验室 →「推荐流」→ 左侧「歌单」→「今日星团与推荐歌单」；开关默认关闭，展开前不取推荐。日推进入普通歌单详情及播放链路；陈旧日期轻标，Apple Music 私人 Mix 不显示日期，酷狗提前标示需换源。
- 按冻结规范 §12 修正 #346：凝聚色点取自本批真实封面，结束即移除；星流远处微光将只对应真实待播歌曲。穿行参考冻结规范 §7.1c，不再引用已删除的交接文档。
- `pnpm build`、`pnpm qa`、`pnpm build:desktop` 通过。真实资料副本验证默认零推荐请求、打开网易云日推并播放；本机无头 Chrome D3D11 逐帧复核凝聚，副本已清理。不含星流、星座及断网验收。

---

## #346 — 2026-11-29 — 推荐流前端设计

- `RECOMMEND_FLOW.md` §7 记录今日星团与独立星流入口、日期与停止状态、动效节拍、输入合并、资源预算和分步验收。仅设计，不改冻结真源或产品代码；计划开启路径为 `Ctrl+Shift+M` → 舞台实验室 →「推荐流」，本步无可打开的界面。
- 验证：`pnpm build`、`pnpm qa` 均通过，UI 回归控制台 0 错误。无后端改动；真实账号播放、断网与视觉验收留到实现步骤。

---

## #345 — 2026-11-29 — 酷狗日推提前标明换源风险

- 副本的本期 3 首中，H5 直取解码 1 首；另 2 首经现有 QQ 同录音换源解码通过。H5 出现业务码 20018，未能判定是版权、地区或权益，不能把此前网页全失败解释成平台全面不可用。酷狗日推快照按统一 ID 返回 `playbackHints`；未逐首保证时标「需换源」，不预取音源，不默认视作不可播。默认关闭，调试入口仍是 `recommendSetEnabled(true)` 后读 `kugou-daily`。

---

## #344 — 2026-11-29 — 星流接入波点推荐

- 波点登录态同样请求按需续取，不发明页游标；空批、全重复及上游错误后不再补货，已有候选可用完，必须退出再进才开启新会话。无远端反馈。默认无 UI、无请求，受控调试 `recommendSetEnabled(true)` 后可开启 `bodian-recommend`。

---

## #343 — 2026-11-29 — 今日星团接入 Apple Music 私人 Mix

- 页面桥只返回推荐组及歌单白名单字段，按 `personal-mix` 识别并复用普通歌单导入；曲目按上游 `next` 翻页，不预取。默认无 UI、无请求；受控调试入口为 `recommendSetEnabled(true)`，再取 `applemusic-mixes`。后端回归覆盖精简列表、翻页和危险续页拒绝。

---

## #342 — 2026-11-29 — 推荐流离线回归与全平台能力矩阵

- 增加按脱敏接口形状构造的离线样本，固定日界、账号切换与迟到响应、离线旧快照、≤3 首预取、重复批与指数退避、最近 200 首持久化、默认关闭和本地反馈；纳入 `pnpm qa:backend`。
- 平台矩阵为九个平台逐一标记「日推/推荐歌单」「推荐流」。本步无 UI；后端实验入口仍为受控渲染进程的 `window.nebulaAPI.recommendSetEnabled(true)`（默认关闭），不开启任何远端反馈。门禁 `pnpm build`、`pnpm qa`、`pnpm qa:backend`。

---

## #341 — 2026-11-29 — 推荐曲目映射与默认关闭的前端接口

- 映射补齐网易云/QQ/酷狗推荐的播放与歌词所需元数据，ISRC 有则保留。主进程桥按需开启；无 UI 入口，前端开发/测试可在受控渲染进程调用 `window.nebulaAPI.recommendSetEnabled(true)` 后显式读取，使用完传 `false`。未来入口为 `Ctrl+Shift+M` →「推荐流」。开关本身不发请求、不预热，也没有远端反馈写回。
- 资料副本：网易云日推/个性歌单/私人 FM 和 QQ 日推/雷达/猜你喜欢每来源 1 首取链并解码出 2 秒非静音。酷狗日推网页路线 3 首取链无源，按每平台三次的硬上限停止；其余路线、整曲及逐首歌词未实测。门禁 `pnpm build`、`pnpm qa`、`pnpm qa:backend`。

---

## #340 — 2026-11-29 — 星流：会话补货、本地历史与反馈

- 资料副本只读实测 QQ 猜你喜欢两批各 5 首、重叠 0，和网易云私人 FM 一并接入。会话内去重、库存 ≤3 补一批元数据、失败和重复批指数退避；已开始播放才记历史，最近 200 首持久化。喜欢、不感兴趣、跳过只写本地，不实现远端写回。
- 本步无 UI、无 IPC 入口；没有可打开的实验项。交付门禁为 `pnpm build`、`pnpm qa`、`pnpm qa:backend`。两批抽样不代表之后永不重复。

---

## #339 — 2026-11-29 — 今日星团：有界推荐与账号隔离快照

- 新增网易云日推/个性歌单目录、QQ 日推/雷达和酷狗日推只读服务。快照按平台、登录身份与北京时间推荐日隔离；暂按 06:00 切日，距真实上游时刻未跨日验收。旧快照只作陈旧回退；不写现行队列，不发启动请求。
- 本步无 UI、无 IPC 入口；没有可打开的实验项。交付门禁为 `pnpm build`、`pnpm qa`、`pnpm qa:backend`；实机取链与完整映射留到后续。

---

## #338 — 2026-11-29 — 推荐流调研：今日星团与独立星流

**方案**　新增 `RECOMMEND_FLOW.md`：九平台能力矩阵、资料副本取证、虚拟歌单快照与连续供曲架构、三个入口候选与实施顺序。建议有界「今日星团」和独立「星流」，保留既有「漫游」语义。只改文档；本次没有可开启的功能。未来实验入口拟为 `Ctrl+Shift+M` →「推荐流」，默认关闭。

**实测**　隔离 Electron 读取：网易云日推 31 首、FM 两批各 3 首且不重叠；QQ 日推 30 首、猜你喜欢 5 首、雷达首页 5 首；酷狗日推 30 首但现有映射未核齐换源字段；Apple Music 19 个推荐组和 10 个电台资源，未取到推荐曲目；酷我旧精选接口未解析出列表；YouTube Music 首页 400 后停止。Spotify 从副本移除，零调用。没有取播放地址、写远端反馈或修改正式用户资料。

**验证范围与遗留**　纯文档执行 `pnpm build` 与 `pnpm qa`；无后端改动，不跑 `pnpm qa:backend`，无视觉变更，不截联络表。刷新边界、目录曲目、后续出声/换源/歌词、QQ 第二批及其他未实测接口互相独立，不以代码或资料证据代替实测。

---

## #337 — 2026-11-29 — 壁纸专项收尾：鼠标视差调研结论（不做）与文档沉淀

**结论**　用户要求把鼠标视差接给 WE。试了两条路，都不成立，用户定「不做也罢」：

- **转发鼠标消息**：给 WE 场景的输入子窗口发 `WM_MOUSEMOVE`。转发助手能正常就绪，但隔离实验里画面整体位移为 0，WE 不认这些消息。代码未提交，已撤回。
- **真实鼠标驱动**：让 WE 窗口待在软件正下方。实验证实，Electron 43 的窗口采集只要鼠标在窗口范围内就会画进去（窗口被完全挡住也一样），`cursor: 'never'` 不生效，必然出现双鼠标。
- 唯一能两全的是 Mineradio 式透明主窗口加 DWM 缩略图层，改动面太大，不做。

**文档**　NOTES 新增「Wallpaper Engine 实时场景」三条坑：WE 不接受负坐标、采集必带鼠标、视差只认真实鼠标。CONTEXT_SNAPSHOT 标注壁纸专项（#330–#337）收尾，列出可顺手验收的点和已知小限制。

**验证**　纯文档，无代码改动。#336 之后工作区干净，桌面版已按撤回后的代码重新打包。

---

## #336 — 2026-11-29 — 修场景实时背景里多出一个延迟鼠标

**问题**　用户实测：某些场景背景里有两个鼠标，第二个比真鼠标慢一拍。

**根因**　WE 的命令行不接受负的 `-x / -y`，#335 想放到屏幕外的窗口实际被放在了 (0, 0)，压在软件下面。鼠标经过时，系统把指针画进了对这个窗口的采集画面。浅色画面上最明显。

**改动**　WE 窗口先开在 (0, 0)，出现后按采集来源里的窗口句柄用 `SetWindowPos`（经 PowerShell 调 user32）挪到所有屏幕的右下角，只留 1 像素在屏幕内，放最底层、不抢焦点。完全移出屏幕的话 WE 可能判定窗口不可见而停渲染，所以留 1 像素；这 1 像素被任务栏盖住。坐标按各屏缩放换算成物理像素。思路同样参考 Mineradio 的「停靠」做法。

**验证**

- `pnpm build`、`pnpm qa`（全部通过，控制台 0 错误）、`pnpm qa:backend`。`wallpaper-live-regression` 新增：先开在 0,0、窗口出来后按句柄挪走。
- 隔离配置真机实测：窗口挪到 (2559, 1439) 后 WE 仍在渲染，约 38 帧/秒、画面在变；最大化不暂停；切走、退出都关窗口。

**待桌面验收**　重新打包后在浅色场景上动鼠标，看第二个鼠标是否消失。正在运行的旧版软件拉起的窗口还在 (0, 0)，重开新版后才生效。

---

## #335 — 2026-11-29 — 场景壁纸交给本机 Wallpaper Engine 实时运行

**目标**　用户在 Mineradio 里实测场景壁纸能「用 Wallpaper Engine 原生引擎实时运行」，要求照这个方向做。这样就不用自己写场景渲染器了（原第 4 步约 6 周以上，还修不完）。

**思路来源**　读了本机 Mineradio 参考副本的 `desktop/wallpaper-engine-runtime.js`（GPL-3.0），只借思路，代码独立实现。

**改动**

- **主进程 `main/services/wallpaperEngineLive.ts`**：
  - 用 WE 官方命令行 `wallpaper64.exe -control openWallpaper -file … -playInWindow <窗口名> -width -height -x -y -borderless`，让 WE 把场景放进一个独立无边框窗口。窗口放在所有屏幕左边之外；大小等于主窗口内容区的物理像素，长边上限 3840。
  - 主进程注入的 `desktopCapturer` 按窗口名找到采集来源。
  - 启动前核对 wallpaper64.exe 的数字签名（签名者 Skutta Software），按大小和修改时间缓存结果。签名不对不启动。
  - **静音副本**：带声音的场景先做一份静音副本。场景里带 sound 的对象改成 `startsilent` 加 `volume 0`；打包的场景把改后的 scene.json 用空格补齐原长度，写回包内同一位置，其他条目不动；未打包的直接改。只留一份副本，按原包大小和修改时间作废。
  - **会话**：同一时间只跑一张，启动新的会先关旧的。停止要核对 id，旧背景卸载不会误关新窗口。
  - **退出与残留**：窗口名带本软件标记，记在 `userData/wallpaper-live/active.json`，下次启动先关掉上次异常退出留下的窗口，清完再启动新的。软件退出时关掉。
- **接入 `WallpaperLibrary`**：
  - 扫描时找本机 wallpaper64.exe。
  - 场景壁纸设为背景时先交给 WE 实时运行，返回 `{ type: 'live', sourceId, … }`。没装 WE、签名不对、启动失败都退回 #333 的高清静帧。
  - 新 IPC `nebula:wallpaper:live-stop`。
- **渲染端**：
  - 背景类型加 `live`。`components/LiveWallpaper.tsx` 用桌面采集把 WE 窗口接进 `<video class="bg-media">`，取色、玻璃折射与普通视频背景一样；采集断了退回预览图；卸载时让主进程关掉 WE 窗口。
  - 按 `welive://<id>` 持久化，重开时重新拉起。
  - 场景卡片标「场景壁纸 · Wallpaper Engine 实时」，载入时提示「正在用 Wallpaper Engine 载入场景…」。

**验证**

- `pnpm build`、`pnpm qa`（全部通过，控制台 0 错误）、`pnpm qa:backend`。新增 `wallpaper-live-regression`，覆盖：
  - 静音改写；包内原位置写回、其他条目字节不变；无声场景用原文件；未打包场景；
  - 签名不对不启动；命令行参数；启动新的先关旧的；旧 id 卸载不误关；
  - 残留清理；窗口不出现时报错。
- 本机真实库：22 个带声音的打包场景改完全部能原长度写回，最大的 75MB。
- 隔离配置启动真实桌面版（你本机正在跑的 WE 主进程全程没受影响）：
  - 「简约利落风 · 甘雨」设为背景后画面在动，2504×1390、约 42–47 帧/秒，取色正常；
  - 把软件窗口最大化后 WE 不暂停；
  - 切回封面、退出软件时 WE 窗口关闭；重开自动恢复；
  - 带声音的「花与剑资料片」走的是静音副本。

**遗留**

- 鼠标视差没转发给 WE（第一版不做）。
- 窗口尺寸按设为背景时的主窗口算，之后改窗口大小不重开 WE，画面等比铺满。
- 多跑一路 WE 渲染和实时采集，显卡占用会上升，待用户在 2K 屏上体感。
- 静音是否真的听不到，要用户桌面上确认。

**待桌面验收**　选几张场景（带粒子、骨骼动画、带声音的各一张），看画面是否和 WE 一致、有没有声音、主舞台拖拽是否变卡。

---

## #334 — 2026-11-29 — 网页壁纸内嵌框架黑屏修复、壁纸自带声音静音、背景遮罩定为 0.18

**目标**　用户实测「阳光与落叶_交互壁纸 [WEB 有声]」背景一片黑；另要求把背景上的黑色遮罩减淡。

**根因**　这张壁纸的入口页再用 iframe 套一层 3D 场景页（`js_webgl/autumn/index.html`）。#332 的内容安全策略写了 `frame-src 'none'`，把壁纸自己的内嵌页面也拦了，只剩外层黑底。

**改动**

- 内容安全策略放行 `frame-src wpweb: blob: data:`：壁纸可以嵌自己的页面，外站仍然不行。
- 替身按原始字节注入：用 latin1 定位 `<head>`，插入纯 ASCII 的脚本（属性值转成 `\uXXXX`）；html 不再强加 UTF-8。这张壁纸的入口页是 GBK 编码，以前按 UTF-8 读写会弄坏非 UTF-8 页面里的文字。
- 壁纸自带的声音一律静音，因为软件本身在放歌：`<audio>/<video>` 开播即静音，WebAudio 不接扬声器，分析器照常可用。入口页注入完整替身，内嵌页面只注入静音。
- 背景遮罩 `.bg-overlay-dark` 从 0.5 减淡：先试 0.3，用户看过要求再淡，定为 `rgba(6, 8, 16, 0.18)`（用户：「现在最舒服」）。壁纸、自定义图片 / 视频背景共用，暗角不变。已同步冻结规格 `NEBULA_UI_SYSTEM.md` §4.3（用户确认）。

**验证**

- `pnpm build`、`pnpm qa`（全部通过）、`pnpm qa:backend`。`wallpaper-regression` 新增：内嵌框架策略、html 不强加编码、GBK 字节原样保留、内嵌页面只注入静音、替身全 ASCII。
- 隔离配置启动真实桌面版：「阳光与落叶」正常渲染 3D 落叶；它自带的 `autumn_loop.ogg` 在播放但已静音；外网仍被拦、跳出仍被拦回。「音域回响」复测频谱正常（2.5 秒 77 帧）。

**待桌面验收**　「阳光与落叶」的画面。遮罩深浅已由用户定下。

---

## #333 — 2026-11-29 — 壁纸全量接入第 3 步：场景壁纸高清静帧

**目标**　Wallpaper Engine 的场景壁纸（占本机库的七成）以原分辨率静帧当背景。用户同意先做静帧；轻量动态（第 4 步）等验收后再定。

**改动**

- **场景包解析**（`main/services/wallpaperScene.ts`，implementer 子代理按主对话的任务书写，主对话抽查合成结果后接入）：
  - 读 `scene.pkg` 目录（只按偏移读需要的条目，不整包进内存），也能读未打包的 WE 自带场景；
  - 解析 scene.json 的图层（坐标从 y 向上换成 y 向下，父子偏移、缩放、旋转、可见性、用户属性绑定值）；
  - 解码 `.tex` 贴图：内嵌 JPEG / PNG 原样给；RGBA8888、DXT1/3/5、R8、RG88 经 LZ4 块解压后转 PNG；精灵图取第一帧。
  - 跳过粒子、3D 模型、声音、文字、全屏特效层和渲染目标贴图。
- **接入**：
  - 主进程按壁纸 id 开包，给出合成配方和每张贴图的地址 `wallpaper://scenetex/<id>?n=`；同一场景的连续请求复用一次开包，60 秒不用就关。
  - 渲染端 `lib/sceneStill.ts` 按场景原尺寸（长边上限 7680）在画布上叠图层：位置、旋转、透明度、加法混合、镜像。输出 JPEG 0.92，存进 `userData/wallpaper-stills/<id>-<版本>.jpg`，以后当图片壁纸用；场景包变了自动重做。
  - 主画面是视频贴图（盖住一半以上）的不做。
- **界面**：场景卡片标「场景壁纸 · 静帧」。第一次点会提示「正在生成高清静帧…」，约 1 秒后设为背景。做不了的给出原因，这次打开期间卡片改标「做不了静帧」。按 `wallpaper://still/<id>` 持久化，重开恢复。设置页方案卡显示预览图。

**验证**

- `pnpm build`、`pnpm qa`（全部通过，控制台 0 错误）、`pnpm qa:backend`：新增 `scene-still-regression`（合成样本覆盖坐标换算、跳过规则、四种贴图格式与 LZ4）；`wallpaper-regression` 新增静帧缓存、版本作废与协议用例。
- 子代理对本机真实库只读统计：77 个场景里 68 个出得了配方，贴图 273 张解码成功 270 张，失败的 3 张都是内嵌视频。主对话抽看了 22 层的合成结果，位置、颜色、透明度正确。
- 隔离空配置启动真实桌面版，对 78 个场景（含 1 个预设）在真实渲染进程里逐个合成：66 个成功；3 个主画面是视频；9 个是 WE 自带、只有 3D 模型或粒子的场景，没有图层。最慢的 4K、24 层场景 2.3 秒。界面选「布吉岛-街头」：0.96 秒生成并设为背景，3840×2160，取色正常，重开恢复。

**遗留**

- 静帧不含特效、粒子、脚本、骨骼动画。用户属性改过颜色的图层按默认值合成。引用 WE 自带资源（如 `util/white`）的图层会缺。
- 旋转方向按坐标系推导，真实库里带旋转的图层很少，没有决定性验证。
- 做不了静帧的那 12 个，只有点了才知道。

**待桌面验收**　挑几张多图层的场景看静帧是否和 WE 里的画面一致。

---

## #332 — 2026-11-29 — 壁纸全量接入第 2 步：网页壁纸当背景（沙箱、断网、跟歌律动、正在播放）

**目标**　把 Wallpaper Engine 的网页壁纸（type = web，含接到网页原壁纸的预设）做成完整动态的背景，并把加分项一起做了：壁纸能跟着正在放的歌律动、能拿到正在播放的信息。用户同意默认断网、用预览图取色。

**改动**

- **隔离运行**：
  - 新协议 `wpweb://<id>/…`，把壁纸目录当成独立来源的小站点。每张壁纸是自己的来源，和软件页面、别的壁纸都不同源。
  - 壁纸跑在沙箱 iframe 里：只许脚本，不许弹窗、顶层跳转、表单、下载；拿不到软件接口，也拿不到 Node。
  - 内容安全策略只许加载壁纸自己的文件，默认断网。
  - 主窗口拦下 iframe 往外部网址的自身跳转。
  - 网页壁纸一律不给权限（摄像头、麦克风、定位、通知等）。其他页面保持原来的放行。
- **WE 接口替身**（`main/services/wallpaperWebShim.ts`）：注入到入口 html 的 `<head>` 最前面，提供音频监听、用户属性（project.json 默认值，预设的参数值覆盖）、正在播放的五类监听（属性 / 缩略图 / 播放状态 / 进度 / 开关）和暂停。和软件之间只走 postMessage。
- **跟歌律动**：播放器是普通 `<audio>`，播放链路已封板，这次没动它。频谱改取 Windows 系统回放（环回）音频，用分析器切成 WE 格式：左右各 64 段、对数分频，约 30 帧 / 秒。只有壁纸注册了音频监听时才开，换走壁纸即关。主进程只给主窗口主框架提供屏幕来源 id。
- **正在播放**：歌名、歌手、专辑、封面缩略图与主色、播放 / 暂停，切歌即推；进度每秒推一次。
- **背景**：背景类型加 `web`。取色用壁纸预览图，壁纸画面本身读不到像素。按壁纸 id 持久化，重开恢复。设置页方案卡显示预览图。网页壁纸卡片标「网页壁纸」，可直接设为背景。

**验证**

- `pnpm build`、`pnpm qa`（全部通过，控制台 0 错误）、`pnpm qa:backend`。`wallpaper-regression` 新增：属性合并、注入位置、`</script>` 转义、入口注入、断网头、越界与未知类型 404、预设取原壁纸目录。
- 隔离空配置启动真实桌面版：
  - 「音域回响」设为背景后正常渲染。壁纸里接口齐全，2.5 秒收到 76 帧频谱，每帧 128 个值，读到了真实系统声音。
  - 外网请求被拦下；本地存储可用；碰不到软件页面、`nebulaAPI` 和 `require`；自行跳出被拦回。
  - 设置面板玻璃透出壁纸画面；重开后恢复同一张。
  - 预设「Perfect Solar System」用原壁纸目录正常渲染。

**遗留**

- 交互壁纸在软件里只看不点（背景不接收鼠标）。
- 引用外网资源的壁纸（本机 1 个）缺那部分内容。
- 频谱取的是系统总输出，别的程序的声音也会算进去；把软件静音后壁纸不再跳。

**待桌面验收**　选「音域回响」边放歌边看律动与歌名显示；看设置面板等玻璃透出网页壁纸的效果。

---

## #331 — 2026-11-29 — 壁纸全量接入第 1 步：预设接原壁纸、扫描 WE 自带壁纸；QA 依赖进项目

**目标**　用户要求把非视频的壁纸尽可能接进来（顺序：预设与自带 → 网页 → 场景静帧）。本步先把条目认全。QA 依赖按用户要求装进项目的开发依赖。

**改动**

- **预设**：预设只带一组参数，指向另一个创意工坊条目。原壁纸在本机时，接到原壁纸上：画面类型和能否播放跟原壁纸，标题和预览图用预设自己的，参数值留给网页壁纸用；卡片标「预设 · 原类型」。原壁纸不在本机的标「预设 · 原壁纸不在本机」。本机 3 个预设全部接上（1 个场景、2 个网页）。
- **WE 自带壁纸**：扫描 `projects/defaultprojects`，未打包的场景（入口是 json）也能识别。没写 type 的按入口扩展名推断（.json 场景、.html 网页、.exe 程序）。本机共 107 条，比之前多 19 条自带的：16 场景、2 网页、1 程序。
- 网页壁纸的入口文件和场景入口已经记进索引，供下两步使用；这两类在界面上仍标「暂不支持」。
- **QA 依赖**：`playwright-core`、`pngjs` 加为 devDependencies；`scripts/qa-env.cjs` 去掉已失效的 Codex 运行时路径，`NEBULA_QA_MODULES` 仍可覆盖。

**验证**　`pnpm build`、`pnpm qa`（不设环境变量，直接用项目依赖，全部通过）、`pnpm qa:backend`（`wallpaper-regression` 新增预设接入断言）。另用本机真实库跑扫描，核对上面的数字。

---

## #330 — 2026-11-29 — 壁纸库体检修复：重开保留壁纸、视频编码识别、网格低清动态预览

**目标**　修掉壁纸库体检查出的缺陷。用户要求网格预览保持真动，但不再拉 4K 原片。

**改动**

- **重开保留壁纸**：以前选的壁纸重开后悄悄回到跟随封面（地址口令每次启动都换，保存逻辑也只存小图片）。现在保存壁纸 id，启动时先按跟随封面显示，再换回所选壁纸；用户这次已换过背景就不覆盖。
- **视频编码识别**：以前只按扩展名判断能不能放。现在扫描时读视频索引，判断编码：
  - MPEG-4 Part 2 等 Chromium 解不了的，卡片标「编码不支持」，点了说明原因；
  - HEVC 按这台电脑的显卡硬解能力判断；
  - 原片播放时解码失败的，也改标不可放。
  本机 19 张视频：15 张 H.264、2 张 HEVC、1 张 VP9、1 张 MPEG-4 Part 2（「塔希提岛波浪雾」），与 ffprobe 一致。
- **网格低清动态预览**：视频卡片改播 640 宽的预览小片。第一次看到某张时，边播原片边录小片：
  - 原片 ≤20 秒整段录，循环不跳；更长的录前 12 秒；
  - 录制中卡片直接显示录制画面，同时最多录 2 张；
  - 小片存进 userData，每个 2–4 MB，以后打开直接播；原片换了自动重录；
  - 只有视野内的卡片挂视频，滚出即卸载。
- **类型标注**：场景、网页壁纸统一标「暂不支持」。只有参数、依附其他壁纸的条目改标「预设 · 需配合原壁纸」，以前被误标成网页壁纸。去掉点场景壁纸时启动 Wallpaper Engine 的行为（它只换桌面，对软件背景没有作用），连带删掉检测是否安装的接口。
- **协议**：按扩展名回真实 MIME，以前视频一律回 mp4、图片一律回 jpeg；补 `bytes=-N` 的 Range；回 CORS 头。背景媒体改以 CORS 方式加载，图片壁纸的取色加载不再因缺 CORS 头失败。视频壁纸的取色实测在旧写法下也正常，不受影响。

**验证**

- `pnpm build`、`pnpm qa`（全部通过，控制台 0 错误）、`pnpm qa:backend`（新增 `wallpaper-regression.mjs`）。
- 隔离空配置启动真实桌面版、读本机真实壁纸库（88 条）：
  - 首次打开边录边显示，40 秒内录好视野内 3 张，640×360 循环正常；
  - 编码不支持、场景壁纸的提示正确；设为背景后取色正常，id 已保存；
  - 重开后自动恢复同一张；第二次打开壁纸库直接播缓存小片，不再录制。

**遗留**

- 背景上那层 50% 黑色遮罩与冻结规格 §4.3「铺满 + 暗角」不一致，去留待用户拍板，本次未动。
- 本机 QA 依赖默认路径已失效，见 NOTES「QA 脚本的本机依赖」。

**待桌面验收**　壁纸库网格滚动的流畅度、预览清晰度；重开后壁纸是否保留。

---

## #329 — 2026-11-29 — AMLL 歌名补查与自动补和声、对唱

**目标**　找回歌曲 ID 未关联的 AMLL 版本，让自动歌词利用 Apple Music 和 AMLL 的和声、对唱数据，并维持切歌时的正文返回速度。

- AMLL 按 ID 未命中时搜歌名，核对歌手与录音版本。专辑对不上时还要求至少八成正文行与当前歌词时间轴配对。右键「歌词版本」也显示通过核验的 AMLL，手动选中后可按记录 ID 重取。
- 自动模式提前并行查 Apple Music 与 AMLL，复用原来用于逐字候选比较的请求。独立按行补和声，并为整首选覆盖较全的一套对唱归属。自动来源摘要分别显示和声、对唱增益。
- 新增的补充查询沿用正文原有返回时机，迟到结果更新原歌词缓存，保留旧缓存的过期时间。完成预取或下次播放时可直接使用。用户改选来源时取消旧任务，微调照常作用于整份歌词。

**验证**　`pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm build:desktop` 均通过。离线回归覆盖迟到缓存、两家和声互补、对唱来源一致和手动重取。实查 YOASOBI《たぶん》的网易云《THE BOOK》专辑版，平台 ID 未命中，版本页补查找回 AMLL，重播补到 61 行逐字及演唱者归属。

**待桌面验收**　使用有订阅的 Apple Music 账号验证两路同时贡献时的显示，并体感比较连续切歌的首次出词速度。

---

## #328 — 2026-11-29 — 自动歌词优先采用满逐字且同长的版本

**目标**　网易云只有整句或已有 83% 逐字时，自动模式也比较「歌词版本」里的候选，让逐字 100%、时长差 0 秒的同一录音版本直接提供正文和时间轴。

**改动**

- `LyricService` 并行查可用歌词来源，沿用 8.5 秒预算和同一录音判定。保留已完整的本平台歌词。存在同长且更完整的候选时选出正文，再用其他来源对齐补齐缺失的逐字、翻译、罗马音和和声。没有满逐字候选时比较补全后的覆盖率，避免用有时长差的候选直接替换本平台时间轴。
- 汽水与 Spotify 的歌词也参与候选收集，已有原曲 ID 时直接取。切源解析把已知的供流时长传给歌词路由。版本页的小数时长差与未满逐字的结果分别保留为非零和低于 100%。
- 歌词缓存升至 v7，在下次取词时重算旧结果。手动选词与时间微调照原来的键保存。同步更新歌词架构、平台矩阵和版本页规格，并记录 #326 已由用户桌面验收通过。

**验证**　`pnpm build`、`pnpm qa:backend`、`pnpm qa`、`pnpm build:desktop` 全部通过。回归覆盖只有整句、83% 逐字、非零时长差、截断歌词、翻译补回和实际供流时长。

**待验收**　桌面版重播截图中的两首歌，检查「自动（推荐）」行显示新的正文来源和逐字效果。

---

## #327 — 2026-11-28 — 会话结项交接文档刷新（后端三批清算与播放收口状态对齐）

**目标**：按结项交接规范将本轮 `#321–#326` 的验收状态、用户拍板决策、YouTube 实测封板与后续付费号实测待办统一刷新至项目交接文档，消除旧的「待验收 / 暂无接口」过期描述。

**改动点**
- **`docs/meta/CONTEXT_SNAPSHOT.md`**：重写「当前状态」区分已完成并确认（`#321–#325`）、已完成待顺手确认（`#326`）、做到一半（无）；沉淀本轮 5 条关键决策与原因；收起已被清算替代的 `#223–#233` 旧待验收表格；刷新「待办与排期」（明确后续付费 VIP 账号逐家专项实测、已封板勿重试项与发布前性能专项）。
- **`docs/project/PLATFORM_MATRIX.md`**：同步更新缺陷清单第 7 / 8 / 10 条（九平台全网搜歌已全齐、Apple Music 验收与歌手/专辑页补齐、YouTube Music 直出音频实测封板、酷狗/酷我/波点付费号高音质转入后续专项实测）。

**验证方式**
- 纯文档收尾；代码现场未再改动（沿用 `#326` 刚刚通过的 `pnpm build` + `pnpm qa:backend` + `pnpm qa` 全绿结果，并复核 `git status` 无调试残留、无被跟踪凭据）。

**遗留与风险**
- 仓库根存在历史未跟踪目录 `.claude/`，非本轮产生，按规则保留不动。

---

## #326 — 2026-11-28 — 汽水音乐加入手动切源候选（车机已授权时可见）+ YouTube Music 直出音频可行性实测封板

**目标**：响应用户需求：① 将已完成车机音频授权的「汽水音乐」加入播放条音质弹层的「播放来源」手动切换候选（不进后台自动兜底，不拖慢自动播放，但为用户扩大有版权可播范围）；② 实测调研 YouTube Music `youtubei/v1/player` 本平台出声可行性并落档结论。

**改动点**
- **汽水入手动切换候选**（`src/main/types.ts`、`src/main/adapters/qishuiAdapter.ts`、`src/main/services/songResolver.ts`、`src/lib/quality.ts`）：
  - `PlatformAdapter` 新增可选 `canPlayDirect()`，`QishuiAdapter.canPlayDirect()` 读取 `car.hasUsableCredential()`；
  - `SongResolver.listPlayableSources` 遍历 `PRIMARY`：汽水仅在已完成有效车机授权时加入手动切换列表（同步读取车机凭据的 `isVip` 标注 `VIP` / 普通）；后台自动兜底 `PLAYABLE` 仍保持 5 家不变；
  - `src/lib/quality.ts` 补齐 `high: '较高'`，避免汽水车机返回 `high` 档位时回落为通用「音质」。
- **YouTube Music 直出音频实测调研封板**（`docs/project/PLATFORM_MATRIX.md`、`docs/project/NOTES.md`、`docs/meta/CONTEXT_SNAPSHOT.md`）：
  - 实网测试 `TVHTML5 + OAuth + real sts`（返回 `UNPLAYABLE`，需 BotGuard / PO Token）、`ANDROID_VR 1.71`（全走 `signatureCipher` 轮换加密签名）、`IOS 20.10.4`（虽返回 5 条直链且前 1MB 范围请求 206，但**满 1,048,576 字节 / 约 60 秒后所有 Range 含文件尾一律 403**）；
  - 遵循不做反爬绕过、不上线 60 秒断流半成品的原则，YouTube Music 保持跨平台兜底，实测结论写入 `PLATFORM_MATRIX.md` 与 `NOTES.md`。
- **回归**（`scripts/router-regression.mjs`）：新增汽水未授权不列、完成车机授权后进入候选且 `resolveOnPlatform('qishui')` 命中整曲回归。

**验证方式**
- `pnpm build` 通过；
- `pnpm qa:backend`（含 `router-regression` 新汽水切源回归）全套离线回归通过；
- `pnpm qa`（架构约束 + UI 播放回归 + 分段回归 + 无头 Chrome 全量验收，0 console error）通过；
- 临时调研副本与脚本已清理。

**遗留与风险**
- 各平台真实付费 VIP 账号逐一验证（酷狗第四路、酷我高音质等）按用户决定留作后续专项实测。

---

## #325 — 2026-11-28 — 验收修补：拦截巡演/演唱会场次 Live 顶替原版 + 音质切不上去时原地标注与居中提示

**目标**：解决桌面验收发现的两个问题：① 播放《孤勇者》切到波点音乐时播成演唱会 Live 版——根因是波点原版需会员（仅试听），第二候选 `孤勇者 (2023 FEAR and DREAMS世界巡回演唱会上海站)` 的括注因以「上海站」而非「演唱会」结尾，绕过了 `recordingMatch` 的 `CJK_VERSION_END` 末尾锚定检查，且恰好同长 256 秒，被误当成录音室原版放行；② 在无会员平台（如酷狗无 VIP）点更高音质（如「高品 320k」）降回原档位时，旧逻辑只在播放条最左侧闪一句弱提示、且无谓重载同一档位音频，右侧弹层直接关闭，观感像「选不了却无提示」。

**改动点**
- **录音版本门禁拦截演出场次**（`src/main/services/recordingMatch.ts`、`scripts/matching-regression.mjs`）：
  - 新增 `CJK_LIVE_EVENT`（`演唱会/巡演/巡回/音乐节/音乐会/联欢晚会/跨年晚会/春晚/现场版/纯享/消音/饭拍/直拍`）与英文 `unplugged`，无论是否位于括注末尾（如「世界巡回演唱会上海站」）都一律判定为非录音室版本，不再顶替原版；保留 `#211` 对「任命友人A为我的伴奏者」等译名括注的放行；
  - `matching-regression.mjs` 新增 4 项回归（世界巡回演唱会上海站 / 跨年晚会 / 音乐节 / Unplugged 均拒绝顶替原版）。
- **音质切换失败/降级统一反馈**（`src/lib/audio/desktopPlayback.ts`、`src/components/player/QualityControl.tsx`、`src/components/player/BottomPlayer.tsx`、`src/App.tsx`、`src/styles.css`）：
  - `selectQuality` 改为返回 `Promise<QualitySwitchResult>` 并接入居中 G3 轻提示（`setModeToast`）；使用弹层真实档位名（如「高品 320k」「标准 128k」）；若目标平台实际返回与当前相同的档位（无权限切不上去），不再无谓中断重载当前音频，直接提示 `无法切换「高品 320k」（可能需要该平台会员），已保持「标准 128k」`；
  - `QualityControl` 音质列表与播放来源统一交互：点击后原地显示 `切换中…`，成功自动收起弹层 + 居中提示；无法切换时保留弹层并在该行右侧弱化标注 `不可用`（切歌或切换播放来源自动清空）。

**验证方式**
- `pnpm build` 通过；
- `pnpm qa:backend`（含 `matching-regression` 新 4 项与 `router-regression`）全套离线回归通过；
- `pnpm qa`（架构约束 + UI 播放回归 + 分段回归 + 无头 Chrome 全量验收，0 console error）通过。

**遗留与风险**
- 搜「起风了」展开「周深」分组不含汽水属正常（汽水收录的是买辣椒也用券原唱版；搜「爱错 - 王力宏」已实测 7 源含汽水 / YouTube Music / Apple Music 全齐）。

---

## #324 — 2026-11-28 — 手动切源超时与交互反馈修补（单平台放宽预算/重搜/绕熔断 + 弹层原地状态与居中提示）

**目标**：解决桌面验收反馈的「音质弹层里手动切换播放来源时，后面三项（QQ / 酷狗 / 波点）点不动」问题。经 Playwright 命中测试与账号副本实测定位，点击事件本身无 CSS 遮挡，问题由三层原因叠加造成：① `SongResolver.resolveOnPlatform` 直接复用了后台 5 平台兜底的紧超时（`searchMs: 1600ms` 且不重搜）与后台熔断器，QQ 搜索（实测常在 1.3–2.5s）频发超时且返回 `NO_SOURCE`；② 酷狗 / 波点无会员号对 VIP 歌按规则仅能拿到试听或无权限（波点 `checkRight status=3` 为 29 秒试听）；③ 点击任意来源后弹层立刻关闭，失败提示只闪在播放条最左侧（远离右侧弹层），观感等同于「点不动」。

**改动点**
- **单平台手动解析可靠性**（`src/main/services/songResolver.ts`）：
  - `resolveOnPlatform` 为生产环境手动切源提供独立预算（`totalMs >= 10s`、`searchMs >= 4s`、`candidateMs >= 4.5s`、`probeMs >= 2.5s`；单测注入 `< 1s` 小预算时沿用注入值不拖慢测试）；
  - 首次搜索返回空或超时时自动重搜一次（对齐 `#205`）；若搜索超时则返回明确 `code: 'TIMEOUT'` 而非笼统的 `NO_SOURCE`；
  - `source()` 新增可选 `skipBreaker`，用户主动指定某平台时绕过后台兜底熔断器，确保每次点击都真实尝试。
- **弹层原地状态反馈与居中轻提示**（`src/lib/audio/desktopPlayback.ts`、`src/components/player/QualityControl.tsx`、`src/components/player/BottomPlayer.tsx`、`src/App.tsx`、`src/styles.css`）：
  - `selectPlaybackSource` 返回 `Promise<PlaybackSourceSwitchResult>`（区分 `switched / trial / timeout / auth_expired / unavailable / cancelled`），并回调触发居中 G3 轻提示（`modeToast`），成功与失败原因都在视线正下方明确告知；
  - `QualityControl` 点击非当前来源时不再盲目立刻关弹层，而是原地显示 `切换中…`；切换成功自动关闭弹层，失败则保留弹层并在该行右侧弱化标注 `无整曲 / 仅试听 / 超时 / 需重登`（切歌自动清空），仍可按 Esc 或点外部关闭。
- **回归与文档**（`scripts/router-regression.mjs`、`docs/project/NOTES.md`、`docs/meta/CONTEXT_SNAPSHOT.md`、`docs/project/CHANGE_LOG.md`）：
  - `router-regression.mjs` 新增 3 项回归：首次空搜索自动重搜命中、搜索超时返回 `TIMEOUT`、后台熔断开启后手动指定平台仍放行。

**验证方式**
- `pnpm build` 通过；
- `pnpm qa:backend`（含 `router-regression` 新 3 项）全套离线回归通过；
- `pnpm qa`（架构约束 + UI 播放回归 + 分段回归 + 无头 Chrome 全量验收，0 console error）通过；
- Playwright 真实渲染验证：点击失败源（`NO_SOURCE`）弹层原地显示 `无整曲` + 居中轻提示，点击可用源（QQ 无损）自动切流关闭弹层 + 居中轻提示；
- 账号副本实测确认「晴天」未出现汽水系因汽水无周杰伦《晴天》版权（搜「孤勇者」「起风了」全网分组均正常带出 `qishui`），副本测试目录已删除。

**遗留与风险**
- 酷狗 / 波点在无会员账号下对 VIP 歌曲仍按平台规则返回无整曲（不破解），现已由弹层原地标注 `无整曲` 与居中提示清晰告知用户。

---

## #323 — 2026-11-28 — 后端清算第三批：音质弹层支持手动切换播放平台（借用本人已登录 VIP 听高音质，按曲记忆）

**目标**：解决单平台歌单（如酷我无 VIP、但用户同时登着 QQ VIP / 网易云 SVIP）被卡死在本平台低音质的问题，在播放条音质弹层里提供「播放来源」手动切换渠道，并记住该曲选择（仅调用用户本人已登录平台的官方接口与合法权益，不破解任何音源/音质）。

**改动点**
- **后端多源列表与单平台严格解析**（`src/main/types.ts`、`src/main/services/songResolver.ts`、`src/main/ipc.ts`、`electron/preload.cjs`）：
  - 新增 `PlaybackSourceOption`、`SongResolver.listPlayableSources(track)`：读取 `platformRouter` 5 分钟内存快照，零额外网络耗时返回可播平台列表（原平台排第一，其余按用户当前 SVIP > VIP > 普通 > 游客排序；波点游客不列，过期平台不列）；
  - 新增 `SongResolver.resolveOnPlatform(track, targetPlatform, quality, options)`：严格在用户指定单一平台上按 `recordingMatch` 查找同一录音并取链，不静默跳回其他平台；失败或仅有试听时明确返回，由前端保持原播放；
  - `SongResolver.resolve` 新增可选 `preferPlatform`：命中整曲直接用指定平台，取不到时无缝回落常规路由，不中断播放；
  - 暴露 `nebula:song-sources` 与 `nebula:resolve-on-platform` 两条 IPC 通道。
- **前端按曲记忆与音质弹层交互**（`src/lib/preferences.ts`、`src/lib/playlist/ipcClient.ts`、`src/lib/audio/desktopPlayback.ts`、`src/components/player/QualityControl.tsx`、`src/components/player/BottomPlayer.tsx`、`src/App.tsx`、`src/styles.css`）：
  - `preferences.ts` 新增 `getPreferredSource / setPreferredSource`（`localStorage` 键 `music-nebula.source-overrides`，上限 500 首，切回原平台清除覆盖）；
  - `desktopPlayback.ts` 在点播时自动携带该曲记忆的 `preferPlatform`；新增 `loadPlaybackSources` 与 `selectPlaybackSource`（保持当前进度无缝切流、自动刷新目标平台音质列表、失败保留原播放并轻提示）；
  - `QualityControl` 弹层打开时按需加载可选平台，超 1 个来源时在细分隔线下展示「播放来源」列表（平台名 + `SVIP / VIP / 原平台` 弱文字标注，复用克制列表样式，零外发光与圆底）。
- **回归与文档**（`scripts/router-regression.mjs`、`docs/project/ARCHITECTURE.md`、`docs/project/PLATFORM_MATRIX.md`、`docs/meta/CONTEXT_SNAPSHOT.md`、`docs/project/NOTES.md`）：
  - 新增回归覆盖 `listPlayableSources` 排序、`resolveOnPlatform` 严格单平台切换/失败不跳回、`preferPlatform` 命中与失败回落；
  - 同步刷新架构持久化表、平台矩阵、上下文快照（`#323`）与踩坑沉淀。

**验证**
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build` + `pnpm qa:backend`（全套通过，含 `router-regression` 新增断言）+ `pnpm qa`（全部通过，0 控制台错误）。

**遗留与风险**：待用户桌面验收三批后端清算（`#321–#323`）；YouTube Music 本平台音频仍维持暂不做，待后续按需决定。

## #322 — 2026-11-28 — 后端清算第二批：Spotify 搜索/专辑/歌手页迁 pathfinder 防 429、YouTube Music 搜歌、Apple Music 歌手/专辑页、酷我搜歌手与账号副本矩阵清零

**目标**：按后端清算第二批计划，横向补齐九大平台在线搜索与内容页（让九平台全网搜歌全部点亮、补齐 Spotify / Apple Music 歌手页与专辑页及酷我搜歌手），并用账号副本核验矩阵中悬而未决的 ☑️/⚠️ 项，收紧专辑兜底对豪华版的误优先。

**改动点**
- **Spotify 迁 pathfinder 绕开公开 Web API 429**（`src/main/adapters/spotifyAdapter.ts`）：
  - 副本只读实测确认 `api.spotify.com/v1/search`（track / album）对桌面客户端令牌返回 `HTTP 429`，而 `api-partner.spotify.com/pathfinder/v2/query` 同令牌稳定返回 `HTTP 200`；
  - 新增 `searchTracks / searchAlbums / searchArtists / getAlbum / queryArtistOverview` 持久化查询；`searchSongs`、`searchAlbums`、`fetchAlbumDetail` 全部优先走 pathfinder（未登录直接返回空，失败降级公开接口）；新增 `searchArtists`、`fetchArtistInfo / Songs / Albums`（带 60 秒进程内总览缓存，打开歌手页并行三请求合并为一次网络请求）。
- **YouTube Music 接入全网搜歌**（`src/main/adapters/ytmusicAdapter.ts`、`src/main/services/lyricService.ts`）：新增 `mapYtmusicLockup` 与 `searchSongs`（复用 TVHTML5 `youtubei/v1/search`，免登录可用，自动清洗标题与跳过合辑及超 15 分钟视频），接入 `LyricService.searchSongs` 后九大平台全网搜歌全部点亮。
- **Apple Music 补搜歌手 / 歌手页 / 本平台专辑页**（`electron/appleMusicEngine.cjs`、`src/main/adapters/applemusicAdapter.ts`、`src/main/services/lyricService.ts`）：
  - 页面引擎 `readInPage` 白名单放行 `results.artists.data / results.albums.data`、`releaseDate`、以及仅限 `artists / albums` 的 `editorialNotes` 与单层 `relationships.tracks.data`（资料库曲目仍严格剥离，不透出任何令牌）；
  - 适配器新增 `searchArtists / searchAlbums / fetchAlbumDetail / fetchArtistInfo / fetchArtistSongs / fetchArtistAlbums`（未登录直接返回空），并接入全网搜歌手与专辑页兜底目标。
- **酷我接入全网搜歌手**（`src/main/adapters/kuwoAdapter.ts`、`src/main/services/lyricService.ts`）：新增匿名 `ft=artist` 搜歌手（`kuwoArtistAvatarUrl` 放大至 300px）并接入 `LyricService.searchArtists`。
- **前端路由与标签补齐**（`src/hooks/overlays/useOverlays.ts`、`src/components/SearchBar.tsx`）：`openArtistFromChip` 与 `openAlbum` 放行 `spotify`、`applemusic` 直接打开本平台歌手/专辑页；`SearchBar` 的 `platformLabel` 补齐 `qishui`（「汽水音乐」）与 `spotify`（「Spotify」）。
- **专辑兜底标准版优先**（`src/main/services/albumMatch.ts`）：`rankAlbumCandidates` 在原专辑名不含 `Deluxe / Expanded / Remaster / Live / 精选 / 豪华` 等版本词时，优先无后缀原版（仅剩豪华版时仍照常兜底）。
- **账号副本矩阵清零与探测结论落档**（`docs/project/PLATFORM_MATRIX.md`）：
  - 副本实测通过：波点真实登录核验（`valid`）与假 token `-101` 过期提示、汽水真实登录核验（`valid`）与假 Cookie `1000016` 过期提示（`#230`）、酷狗《Lemon》KRC 内嵌罗马音真实可用；
  - 汽水登录后本平台评论（`/luna/pc/comments` 带 `pcParams` 仍 `count: 0`）与 `/luna/pc/track_v2` / `/luna/pc/search/track`（无 `a_bogus` 签名回空体）已实测封板，继续走网易云 / QQ 兜底与汽水公开搜歌。
- **回归测试**：扩充 `spotify-auth-regression.mjs`、`ytmusic-regression.mjs`、`applemusic-regression.mjs`、`applemusic-engine-regression.mjs`、`kuwo-regression.mjs`、`album-regression.mjs`、`search-regression.mjs`。

**验证**
- 实网只读抽验：Spotify pathfinder 5 项查询均 `HTTP 200` 无错；YouTube Music `searchSongs('Cruel Summer Taylor Swift')` 返回 5 条清洗曲目；酷我 `searchArtists('周杰伦')` 返回 3 位带 300px 头像歌手。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build` + `pnpm qa:backend`（全套通过）+ `pnpm qa`（全部通过，0 控制台错误）。

**遗留与风险**：Spotify pathfinder 持久化查询哈希随网页端改版可能轮换（遇报错按日志更新 `QUERY_HASH`）；下一步进入第三批（播放条音质弹层内支持手动切换音源平台，让用户用自己已登录的高权限 VIP 播放高音质）。

## #321 — 2026-11-28 — 后端清算第一批：补接汽水全网搜歌、同平台来源去重、酷我档位透传、酷狗专辑真封面、本地搜歌简繁折叠与第三方名残留清理

**目标**：根据 `#223–#233` 桌面验收反馈与源码自查，一次性修复 5 个明确缺陷并清理运行时代码与注释里残留的第三方参考项目名（`Mineradio` / `folia`）。

**改动点**
- **补接汽水进全网搜歌**（`src/main/services/lyricService.ts`）：`#231` 修好汽水公开搜索字段但漏把 `this.adapters.qishui` 加入 `searchSongs` 来源列表，现已补上；未登录走公开搜索、登录后优先 PC 搜索。
- **全网搜歌分组内同平台去重**（`src/main/services/searchGroup.ts`）：`groupSearchResults` 按平台保留每家最靠前的一条，修复展开来源时同一平台重复出现两条（如两个「QQ 音乐」、两个「酷我音乐」）的问题。
- **酷我档位透传修正**（`src/main/services/songResolver.ts`）：将 `LEVELS.kuwo` 从 `['128']` 更正为 `['flac','320','128']`，解决 `#229` 漏改导致高音质请求在进 `kuwoAdapter` 前就被压成 `128` 的问题（无权限时仍由适配器安全降回 `128`）。
- **酷狗歌手页专辑封面修复**（`src/main/adapters/kugouAdapter.ts`）：`fetchArtistAlbums` 改为读取接口真实的 `imgurl`（`{size}` 替换为 `400` 并升 `https`），修复此前硬拼失效地址 `msoft/480/{id}.jpg` 导致专辑封面全为 404 的问题。
- **本地歌单搜索简繁 / 日文汉字归一**（`src/lib/search.ts`）：`norm()` 新增 NFKC 归一化与常用繁体 / 日文新旧字体 → 简体折叠表（`foldCjkVariants`），修复歌单内存 `米津玄師 / 周杰倫 / 桜` 时输入简体 `米津玄师 / 周杰伦 / 樱` 命不中本歌单的问题。
- **代码卫生清理**（`src/main/adapters/qishuiAdapter.ts`、`kugouAdapter.ts`、`spotifyAdapter.ts`、`src/main/login/qishuiLogin.ts`、`qishui-sign-engine/security_host.html`、`scripts/kugou-krcs-verify.mjs`）：将汽水公开目录请求头 `User-Agent` 改为 `MusicNebula/1.0 (Qishui public catalog)`（实测 volcengine 正常返回），并清理源码/脚本中全部残留的第三方参考项目名。
- **回归与文档**（`scripts/search-regression.mjs`、`scripts/kuwo-regression.mjs`、`docs/project/PLATFORM_MATRIX.md`）：补 4 项离线回归（汽水入全网搜索、分组同平台去重、酷狗专辑 `imgurl` 替换、`SongResolver` 酷我 `flac/320` 透传），同步刷新矩阵。

**验证**
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build` + `pnpm qa:backend`（全套通过，含新增 4 项回归）+ `pnpm qa`（全部通过，0 控制台错误）。
- 实网抽验：`MusicNebula/1.0` 调汽水 volcengine 公开搜歌返回 3 条；酷狗 `imge.kugou.com/stdmusic/400/...` 返回 `200 image/jpeg`；`matchSongs('米津玄师', ...)` 命中 `米津玄師`。
- 全仓 `src/ electron/ scripts/` 检索第三方名残留为 0。

**遗留与风险**：下一步按三批计划推进第二批（Spotify 搜索/专辑防 429 核验迁移、汽水登录态评论/详情探测、Apple Music 歌手/专辑补全、YouTube Music 搜歌、酷我/波点/汽水搜歌手与专辑探测、账号副本清零矩阵）。

## #320 — 2026-11-27 — 会话结项交接文档刷新：补齐穿行细打磨用户拍板边界与避坑沉淀

**目标**：本窗口结束前收尾交接，修正 `CONTEXT_SNAPSHOT.md` 残留旧句形/招式计数并固化 `#318–#319` 用户明确拍板的边界与踩坑记录，供新窗口无缝接手。

**改动点**
- `docs/meta/CONTEXT_SNAPSHOT.md`：刷新顶部至 `#320`，修正「核心能力」为六种句形与四种招式，补充本轮用户拍板边界（保留唱完掠过播放条折射、暂不动内环与首句星座、移除穿针、保留全透玻璃播放条与歌词色带联动）。
- `docs/project/NOTES.md`：追加 `#318–#319` 避坑（曲线包络圆替代 AABB、双行气流丝合围、`.bp-haze` 去雾权重与 `.tv-fly-host` 变量重声明、`travelResize` 偶发主机卡顿判据）。

**验证**：纯文档结项；代码现场与 `#319` 一致（`pnpm build` + `pnpm qa` 全绿，0 控制台错误；`git status` 仅本轮文档改动，未触碰既有未跟踪目录 `.claude/`）。

**遗留与风险**：前端无做到一半的任务；后端 `#223–#233` 中依赖真实账号/订阅的条目仍待核验，全软件性能专项（2K 主舞台高密拖拽）留待发布前统一安排。

## #319 — 2026-11-27 — 穿行移除「穿针」招式 + 穿行聆听态全透玻璃播放条 + 穿行歌词色带联动（用户桌面验收通过）

**目标**：`#318` 桌面验收通过后，按用户要求移除半透明封面扫过歌词的「穿针（`needle`）」招式，并经桌面实测确认保留两项体验升级：① 仅在穿行聆听态去掉底部播放条中间雾层，还原全透液态玻璃折射；② 穿行歌词主题色跟随当前路段的 OKLab 颜色旅程动态过渡。

**改动点**
- **移除「穿针（`needle`）」招式**（`src/components/travel/choreo.ts`、`src/components/TravelSpace.tsx`）：不再在副歌入口调度 `needle`（改由 `swirl / ring` 交替承担），移除 `Move` / `BIG` 中的 `needle` 以及 `TravelSpace.tsx` 的 `emitNeedle / needleS / glassUrl` 实现。
- **穿行聆听态全透玻璃播放条**（`src/components/travel-stage.css`）：仅在 `:root[data-stage-mode='travel'] .app[data-lk]:not([data-ls])` 下隐藏 `.player-surface .bp-haze`（关闭 9px 中间雾层），使专辑封面与唱完虚化歌词掠过底部播放条背后时呈现完整通透的 G1 液态玻璃折射；漫游主舞台与听音空间保持原样不变。
- **穿行歌词扫光主题色跟随当前颜色旅程**（`src/components/TravelSpace.tsx`、`src/components/travel-stage.css`）：
  - 新增 `journeyLc(bgHue)`：在默认「封面色」模式下，按当前镜头前方所在路段的 OKLab 色相 `bgHue = baseHue + hueOffsetAt(route, camZ + DREST)`，计算等明度（`L = 0.80`）、sRGB 色域内（`C ≤ 0.125`）的清亮歌词主色（各色相均保持 `Y ≈ 0.50`），实时驱动歌词扫光、气流与光点；副歌处自然汇回本曲封面色，全程场景与歌词色系统一；手动「自定义颜色」仍保持固定不变；
  - 一镜到底替身宿主 `.tv-fly-host` 在起飞前通过 `syncFlyHostColor()` 同步当前路段 `--lc-a`（并重声明 `--tv-ink / --lc-rest` 适配封面色 / 同色系），确保穿行 ↔ 漫游 / 听音空间颜色无缝衔接。
- **文档同步**：更新冻结规格 `docs/design/NEBULA_UI_SYSTEM.md`（§7.1c 与 §9.1）与 `docs/meta/CONTEXT_SNAPSHOT.md`（刷新至 `#319`）。

**验证**
- 用户桌面实测验收通过，确认移除穿针并保留两项实验改动。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelOn: { gl: true, op: 1, quads: 243, seen: 2, out: 0, frame: { avg: 0.23ms, p95: 0.40ms, n: 240 } }`；`travelResize: { rebuilds: 1, out: 0 }`；`travelLsFly: { inErr: 0, outErr: 0.02 }`；`travelRoamMorph: { dir: "out", n: 4, err: 0 }`）。

**遗留与风险**：无；本轮穿行细打磨（`#318–#319`）已全部经桌面验收并收口。

## #318 — 2026-11-27 — 穿行「空间歌词」视觉与几何精修：曲线包络圆、唱完即让位虚化、错落双行、短词静置、中日文曲率与气流丝收柔

**目标**：结合四张真实截图审评与源码核对，并按用户拍板（保留唱完从底部液态玻璃播放条背后滑过的折射效果、暂不动封面内环与首句星座），精准修复穿行舞台的 6 项空间几何与节奏细节。

**改动点**
- **曲线采样包络圆替代单一 AABB**（`src/components/TravelSpace.tsx`）：新增 `sampleCircles` 沿当前句曲线（兼容 `ring / star` 招式与飞入预估）采样 6–10 个屏幕空间圆；后句让位（`useYield`）与字后封面压暗改按到最近采样圆的真实距离计算（保留 AABB 粗判加速），彻底消除斜句/双行矩形外接框误吞远处空旷区文字及挖出硬矩形暗洞的问题；前景封面避让 `frontOp` 改为唱完后 `0.4s` 平滑松开，消除 `done` 翻转单帧突然弹出遮字。
- **唱完「时间 + 距离」双驱动让位与即时前焦散景**（`src/components/TravelSpace.tsx`）：唱完后不再在 `dz ∈ [800, 1000]` 保持 88% 满亮零虚化，停顿时微退、下一句开唱即在 `0.45s` 内平滑降亮至约 46% 并叠加 `0.42` 散景虚化，避免上一句压过新当前句抢戏；同时保留原有下沉与底边规则，唱完后柔和虚化着掠过底部液态玻璃播放条背后。
- **长句拆段改为错落双行 + 极短词静置 + 中日文曲率 + `stand` 基底压平**（`src/components/travel/pathText.ts`、`src/components/TravelSpace.tsx`）：
  - 长句拆两段改为下沉 `1.32 * fs`、上行偏左下行偏右的平行错落双行（`turnOf` 收敛至开唱 `≤ 2.5°` 滚转差），消除旧版接尾半行折角的「断骨感」与跨屏溢出；
  - 新增 `'still'` 句形（`em < 3.5` 自动选用，开唱 `roll: 0 / yaw: 2° / bend: 0`，锚点横向收拢至 `45%` 同时保留上下交替），消除 `Woah` 等单字感叹词的歪贴纸感；
  - `ampAt` 接入 `SegOpts`：非拉丁语（中/日/韩方块字）自动给弯度/滚转乘 `0.70 / 0.72`；`stand` 招式基底自动压平（`bend/depth × 0.32`、`roll × 0.45`），让 62° 躺平→弹起更干脆不互遮。
- **气流丝去「平行轨道感」**（`src/components/TravelSpace.tsx`）：上方丝改作极淡宽光雾（`w: 6.2, a: 0.36`），下方两股下移避开 `y/g/p` 降部（`off: 0.68 / 1.06`），句尾发散收敛（`5 → 2.4`）；错落双行时第一行仅画上方柔雾、第二行仅画下方两股，合围整块而不穿过两行字之间。
- **规格同步**：更新 `docs/design/NEBULA_UI_SYSTEM.md` §7.1c 与 `docs/meta/CONTEXT_SNAPSHOT.md`。

**验证**
- 无头 Chrome（D3D11 硬件渲染）抓拍复现场景与真实中文曲库验证帧（草稿目录，不进仓库）：错落双行、短词静置、曲线圆局部让位、唱完散景滑过播放条背后、柔化气流丝与中文曲率均符合预期。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelOn: { gl: true, op: 1, quads: 242, seen: 2, out: 0, frame: { avg: 0.21ms, p95: 0.30ms, n: 240 }, stageHidden: true, roamHidden: true, smallNotice: true }`；`travelResize: { rebuilds: 1, seen: 2, out: 0 }`；`travelLsFly: { inErr: 0, outErr: 0.01 }`；`travelRoamMorph: { dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 } }`）。

**遗留与风险**：待用户桌面验收本轮穿行精修效果；另注一次 `pnpm qa` 期间因短时帧率抖动（`n=31`）偶现 `travelResize.rebuilds=0`，紧接着正常重跑恢复 `rebuilds=1`（`0.21ms / p95 0.30ms`）。

## #317 — 2026-11-27 — 会话结项交接文档刷新：清理过期待验收条目与沉淀穿行转场避坑

**目标**：本窗口结束前做完整结项交接，清理 `CONTEXT_SNAPSHOT.md` 中残留的穿行实验期过期待验收/代码地图条目，并将本轮 `#311–#315` 排查沉淀的穿行转场性能与 3D 飞字避坑写入 `NOTES.md`。

**改动点**
- `docs/meta/CONTEXT_SNAPSHOT.md`：刷新顶部至 `#317`，将 `#287–#316` 穿行「空间歌词」移入「已验收通过」，清空「等用户桌面验收（前端）」过期项，同步「代码地图」与「待办与排期」指向 `NEBULA_UI_SYSTEM.md` §7.1c。
- `docs/project/NOTES.md`：追加「穿行转场与 3D 飞字性能/视觉避坑」（`!!this.tw` 防全树样式风暴、`.stage-3d` 提前唤醒与稳态 `will-change`、`LyricsLayer` 停写 `:root` 与 `offsetHeight`、`LsFly` 读写分离与 `--cv` 零 DOM 解弯、`emitRibbon` / `KIND_DOT` / 禁用旋转非等比缩放斜切）。

**验证**：纯文档收尾；代码现场与 `#316` 一致（`pnpm build` + `pnpm qa` 全绿，0 控制台错误；`git status` 仅本轮文档改动，未触碰既有未跟踪目录 `.claude/`）。

**遗留与风险**：前端无未完成任务；后端 `#223–#233` 中依赖真实账号/订阅的条目仍待核验，全软件性能专项（2K 主舞台高密拖拽）留待发布前统一安排。

## #316 — 2026-11-27 — 穿行「空间歌词」正式收口：替换设置入口、移除实验开关、规格落档 §7.1c 并删除交接文档

**目标**：用户桌面复验全部效果与流畅度通过并确认收口，完成「穿行」第四步最后两项（4.6 正式替换与清理开关 + 4.7 规格写入冻结真源并删除临时交接文档）。

**改动点**
- **正式替换与回退保留**（`src/components/TravelStage.tsx`）：「设置 › 聆听 › 聆听时的舞台 › 穿行」（及舞台实验室快捷切换）不再受实验开关控制，支持 WebGL2 时直接运行 `TravelSpace` 三维空间歌词，WebGL2 不可用或上下文丢失（`webglcontextlost`）时自动回退至 `#287` 平面画布版（`TravelStageFlat`）。
- **清理实验开关与 QA 更新**（`src/lib/space/lab.ts`、`src/components/SpaceLabPanel.tsx`、`src/App.tsx`、`src/hooks/stage/useStage.ts`、`scripts/qa.cjs`）：移除 `lab.travelGL` 配置项、舞台实验室「穿行 · 空间歌词（实验）」开关以及 `window.__nebula.travelGL` 调试入口；`scripts/qa.cjs` 改为直接验收正式版穿行（WebGL2 渲染、窗口缩放重排、小曲库提示、间奏/取词三点、穿行 ↔ 漫游及穿行 ↔ 听音空间双向一镜到底）。
- **规格落档与文档清理**（`docs/design/NEBULA_UI_SYSTEM.md`、`docs/README.md`、`docs/meta/CONTEXT_SNAPSHOT.md`、`docs/project/NOTES.md`、`docs/project/TRAVEL_HANDOFF.md`）：经用户确认将完整正式规格写入 `docs/design/NEBULA_UI_SYSTEM.md` §7.1c；删除已结项的临时交接文件 `docs/project/TRAVEL_HANDOFF.md`，同步清理 `README.md` / `NOTES.md` / `CONTEXT_SNAPSHOT.md` 过期指引。

**验证**
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelOn: { gl: true, canvas: true, op: 1, quads: 259, seen: 2, out: 0, frame: { avg: 0.23ms, p95: 0.40ms }, stageHidden: true, roamHidden: true, smallNotice: true }`；`travelResize: { rebuilds: 1, seen: 2, out: 0 }`；`travelLsFly: { inErr: 0, outErr: 0.02 }`；`travelRoamMorph: { dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 } }`）。

**遗留与风险**：无；穿行「空间歌词」专项正式结项，默认体验保持「漫游歌词」，在「设置 › 聆听」切至「穿行」即可直接体验完整三维空间歌词。

## #315 — 2026-11-27 — 穿行 → 漫游专项性能优化与一镜到底节奏精修（760ms easeInOut、零全树样式风暴、零重排追踪）

**目标**：解决用户桌面实测反馈的「其他转场已流畅，但穿行 → 漫游依旧掉帧明显，且一镜到底歌词转场几乎看不出来」问题。通过 CDP Timeline 与 DOM 变更追踪定位全部根因并一并根除。

**改动点**
- **穿行 → 漫游节奏与防误判方向**（`src/lib/listenMode.ts`、`src/components/TravelSpace.tsx`）：
  - 原 `EXIT_MS = 380ms` + `easeOut(1-(1-t)³)` 在前 150ms 即走完 78% 位移（有效可见飞行不足 7 帧），改为穿行退场专用 `TRAVEL_EXIT_MS = 760ms` + `easeInOut`（与听音空间回飞的 700ms 齐平，其他舞台仍保持 380ms），让 3D 弧线歌词从容起飞、解弯、落回漫游位；
  - `listenBus` 新增 `target: 0 | 1` 显式方向字段，`startMorph` 不再按 `k < 0.5` 猜方向，彻底杜绝首帧稍慢时方向误判；
  - 退场期 `boxK` 改为 `smooth(k / 0.75)` 柔和释放字后封面暗化，避免首帧背景突然变亮。
- **消除 7 次 1,500+ 节点全树样式重算与 .stage-3d 飞行中段唤醒卡顿**（`src/lib/listenMode.ts`、`src/components/travel-stage.css`、`src/components/LyricsLayer.tsx`）：
  - `listenMode.ts` 将穿行直写通道条件从 `0.001 < k < 0.999` 改为 `!!this.tw`（并在 `t >= 1` 置空 `tw` 后执行终帧写入），并对所有 `dataset` / CSS 变量加值比较守卫；常驻穿行退出时推迟至 `k = 0` 收尾再移除 `data-listen / data-listen-pin`，彻底根除 `easeInOut` 首尾 7 帧落回根 `.app` 触发 7 次 1,491–1,716 节点 `UpdateLayoutTree` 风暴及收起键/播放条首帧闪跳；
  - 退出穿行首帧即解除 `data-lk-full` 并给 `.stage-3d` 设 `0.001` 不可见透明度，让 140 张星云卡片在 `easeInOut` 起步几乎静止的前 60ms 内提前完成 GPU 唤醒（同时 `travel-stage.css` 稳态保留 `will-change: opacity`、并设 `.lyrics-layer { transform: none }` 消除 `--ls: 1.04` 尾帧 4% 缩跳），根除此前飞行中段的 48–54ms 单帧长卡；
  - `LyricsLayer.tsx` 仅在非穿行且处于聆听态写 `:root` `--sdep / --sopen`；穿行模式下漫游歌词固定按漫游态（`lk = 0`）排版，消除每帧改 `blur()` 重绘与 16% 缩放漂移；跳过穿行与漫游态的 `el.offsetHeight` 强制重排。
- **飞字桥启动批量读写分离 + 零重排漫游终点追踪 + `--cv` 零 DOM 解弯**（`src/lib/listen/flyTransition.ts`、`src/components/travel/travelFly.ts`、`src/components/TravelSpace.tsx`）：
  - `LsFly` 构造与 `attachBatch` 改为严格读写分离（先批量读样式 → 批量挂节点 → 单次批量量框，且有 `place` 时跳过 `placeOf`），把起飞首帧 20+ 次交错重排压成 2 次；
  - 穿行 → 漫游的 `roamSide` 提供纯 JS `srcHost.style.transform` 增量追踪 `place(prev)` 回调，飞行全程 0 次漫游词 `getBoundingClientRect / getComputedStyle` 重排；
  - `LsFly` 新增 `setCurveA(k)` 直接改起点侧 `--cv` 解弯，穿行 → 漫游不再每帧重算与拷贝 40+ `.ch` 字母样式。

**验证**
- 真实 2877 首曲库《Telescope》+ 140 挂载星云卡片（165Hz，`scratch/bench-trans.cjs`）五条转场全部 **`over25: 0`（零掉帧）**：
  - 漫游 → 穿行（首次）：`avg 6.19ms / p95 6.2ms / max 24.3ms / over25: 0`（~162 FPS）；
  - 漫游 → 穿行（热切换）：`avg 6.63ms / p95 12.1ms / max 18.2ms / over25: 0`（~151 FPS）；
  - 穿行 → 漫游：**`avg 7.11ms / p95 12.2ms / max 18.2ms / over25: 0`**（~141 FPS，零掉帧；1080p 140 实图卡逐帧追踪中一镜到底飞行由 27 帧/145ms 跳帧提升至 **60+ 帧/650ms 完整丝滑飞行**）；
  - 穿行 → 听音空间：`avg 6.11ms / p95 6.2ms / max 18.2ms / over25: 0`（~164 FPS）；
  - 听音空间 → 穿行：`avg 6.10ms / p95 6.2ms / max 12.2ms / over25: 0`（~164 FPS）。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelRoamMorph: { dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 } }`；`travelLsFly: { inErr: 0, outErr: 0.02 }`；`travelGL` `avg 0.33ms / p95 0.6ms`）。

**遗留与风险**：默认体验不变（实验开关 `lab.travelGL` 仍默认关）。待用户桌面复验「穿行 → 漫游」流畅度与一镜到底观感满意后，执行最终收口（步骤 4.6 & 4.7）。

## #314 — 2026-11-27 — 穿行转场性能优化：消除漫游↔穿行与穿行↔听音空间掉帧（真实 2877 首实测 138–165 FPS）

**目标**：修复用户在视觉验收通过后反馈的「漫游主舞台 ↔ 穿行」与「穿行 ↔ 听音空间」转场掉帧问题（尤其漫游 ↔ 穿行掉帧最重），在不改动视觉效果的前提下彻底清理每帧重排、全屏滤镜与 140 卡星云重算。

**改动点**
- **漫游主舞台退场零重算、零整屏滤镜**（`src/hooks/stage/useStage.ts`、`src/components/LyricsLayer.tsx`、`src/components/travel-stage.css`、`src/lib/listenMode.ts`）：
  - `useStage.ts` 补齐 `stageMode === 'travel'` 分支（与 `page` 一致），穿行过渡期不再每帧重排 140 张星云卡片与重绘 2D 星层画布；
  - `LyricsLayer.tsx` 在穿行过渡期（`travelMode && listenBus.k > 0.001`）冻住 `:root` 的 `--sdep / --sopen` 写入并停止调用 `pokeListenFrame()`；
  - `travel-stage.css` 对穿行过渡期的 `.stage-3d` 与 `.bg-layer` 显式设 `filter: none; will-change: opacity;`，彻底移除漫游遗留的整屏 2K `brightness / saturate / blur` 滤镜重绘；
  - `listenMode.ts` 在穿行过渡中（`0 < k < 1`）改为直接写 `.stage-3d / .lyrics-layer / .lyrics-intro / .center-btn / .listen-exit` 的合成层 `opacity`（不每帧在根 `.app` 上写继承变量 `--lk / --lo / --ls`），消除整棵 140 卡星云 1,500+ 节点每帧全量样式重算。
- **飞字替身零 DOM 重排 + O(1) 脏戳克隆同步**（`src/lib/listen/flyTransition.ts`、`src/components/travel/travelFly.ts`、`src/components/TravelSpace.tsx`）：
  - `FlySide` 新增 `place` 回调，穿行 3D 实时投影直接走 JS 内存坐标传入 `LsFly.render()`，彻底消除此前每帧改写 `.tv-fly-slot` 的 `fontSize / left / top` 再立刻 `getBoundingClientRect()` 触发的同步全页重排（仅 QA 探针通过 `syncSlots()` 写回槽位校验）；
  - `LsFly.render()` 延迟只在存在色场页时才读取 `layer.getBoundingClientRect()`，跳过不可见一侧（`opacity = 0`）的克隆同步，并在 `syncUnitClone` 支持 `__tvRev` 脏戳 O(1) 跳过，避免每帧序列化 40+ `.ch` 的 `cssText`；
  - `travelFly.ts` 量化字母弯曲写入（`0.004em / 0.2°`）、满弯曲锁位期降频、`--f` 建句一次性写入、静止非当前词直接跳过字母循环；`TravelSpace.tsx` 转场期间限制每帧最多新排 1 句字形（优先当前句）平摊首帧上传开销。

**验证**
- 真实 2877 首曲库《Telescope》+ 140 挂载星云卡片（无头 Chrome D3D11 165Hz 实测，`scratch/bench-trans.cjs`）：
  - 漫游 → 穿行（首次）：`avg 57.72ms / p95 42.4ms / max 1636ms` → **`avg 7.27ms / p95 12.2ms / max 30.4ms`**；
  - 漫游 → 穿行（稳态）：`avg 15.21ms / p95 30.4ms / over25: 27` → **`avg 7.23ms / p95 12.2ms / max 18.3ms / over25: 0`**（~138 FPS 零掉帧）；
  - 穿行 → 漫游：`avg 11.83ms / p95 36.3ms` → **`avg 7.58ms / p95 18.2ms`**（~132 FPS）；
  - 穿行 → 听音空间：`avg 6.79ms / max 66.7ms / over25: 2` → **`avg 6.08ms / p95 6.2ms / max 12.1ms / over25: 0`**（165 FPS）；
  - 听音空间 → 穿行：**`avg 6.03ms / p95 6.2ms / max 6.2ms / over25: 0`**（165 FPS 满帧平直）；`TravelSpace` JS 帧耗时 `avg 0.70ms / p95 1.1ms`。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelLsFly: { inErr: 0, outErr: 0.02, outDone: { op: 1, layer: false, hidden: 0 } }`；`travelRoamMorph: { dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 } }`；`travelGL` `avg 0.27ms / p95 0.4ms`）。

**遗留与风险**：默认体验不变（实验开关 `lab.travelGL` 仍默认关）。待用户桌面复验流畅度满意后，即执行第四步第 6/7 项最终收口（正式替换「设置 › 聆听 › 穿行」、删实验开关、规格写进 `NEBULA_UI_SYSTEM.md` §7.1c 并删 `TRAVEL_HANDOFF.md`）。

## #313 — 2026-11-27 — 穿行第二版飞入落地终极打磨：飞行中逐字母弯成 3D 弧线 + 封面暗化遮罩提前平滑就位

**目标**：彻底消除用户二次验收指出的两处落地穿帮：① 英文多字母词在 DOM 中是直排词块、落地给 WebGL2 时瞬间弯成弧线导致的「重新渲染跳一下」感；② 转场期间穿行封面保持全亮，直到歌词落地瞬间才触发字后封面压暗与后句让位导致的最后一帧场景割裂闪暗。

**改动点**
- **飞行中逐字母弯成 3D 弧线（消除直排→弯曲重绘跳感）**（`src/components/travel/travelFly.ts`、`src/components/listen/fly-transition.css`、`src/components/travel-stage.css`）：
  - 在 `travelFly.ts` 中对非长音多字母拉丁词也拆出内部 `.ch` 子节点并按字母宽占比精确映射整词扫光梯度（不改动 `words.ts`）；
  - 改为对称切向投影并去掉会引发旋转斜切的非等比 `scale(sx, sy)`，改由 `applyCharCurve` 在飞行后半程（`25%–90%`）逐字母平滑写入 `--cx / --cy / --cr`，让词在落地前就已逐字母贴齐 WebGL2 3D 弧线与偏航缩短（测量宿主 `.tv-fly-slot` 设 `--cv: 0` 不影响 `placeOf / probe` 测量）；
  - 放宽倾角钳制至 `±85°`；`startMorph / startLsOut` 启动时立刻 `syncPalette()` 对齐颜色；译文跟随 `landingAura` 柔和渐入，锁位交叉淡化延至 `220ms` 消化微弱暗晕差。
- **字后封面压暗与后句让位提前就位（消除落地瞬间背后突暗）**（`src/components/TravelSpace.tsx`）：
  - 新增 `boundOf(d, segs, bd)`，在 WebGL2 字形尚未出字时直接按 3D 曲线估算画面外接框，并在 `Geo` 中独立维护 `boxOp`；
  - 「漫游 → 穿行」飞入首帧即 `boxK = 1`（封面暗化随画布整体淡入同步呈现，落地时刻背景零变化）；「听音空间 → 穿行」在飞行前 `78%`（约 550ms）内提前舒缓推开并压暗落点背后与前方的封面以及重叠后句，歌词抵达时背景已完全就位。

**验证**
- 无头 Chrome 对比抓拍交接前 100% DOM（`scratch/ab-before.png`）与交接后 100% WebGL2（`scratch/ab-after.png`，不进仓库）：弯曲长英文句每一字母的弧度、倾角、字距与扫光梯度在落地前即与 WebGL2 完全一致。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelLsFly: { inErr: 0, outErr: 0.18, outDone: { op: 1, layer: false, hidden: 0 } }`；`travelRoamMorph: { dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 } }`；`travelGL` `avg 0.27ms / p95 0.5ms`）。

**遗留与风险**：默认体验不变（实验开关 `lab.travelGL` 仍默认关）。待用户桌面复验通过后，即执行第四步第 6/7 项（替换「设置 › 聆听 › 穿行」、删实验开关、规格写进 `NEBULA_UI_SYSTEM.md` §7.1c 并删 `TRAVEL_HANDOFF.md`）。

## #312 — 2026-11-27 — 穿行第二版飞入落地精修：DOM-WebGL2 亚像素对齐、140ms 锁位交叉淡化与衬托光带柔和渐显

**目标**：修复用户反馈的「漫游 → 穿行」与「听音空间 → 穿行」两个飞入方向在最后一帧落地时的细微位置瞬跳、闪黑交接以及背后气流光带瞬间弹出问题（穿行 → 漫游、穿行 → 听音空间已验收通过，保持原样不变）。

**改动点**
- **亚像素 DOM-WebGL2 几何对齐**（`src/components/travel/travelFly.ts`、`src/components/travel-stage.css`）：
  - 用行内零高基线探针按词实测 DOM 行框中点到字母基线的偏移 `cyEms[ui]`（替代硬编码 `-0.375em`），消除不同字体 / 中英混排落地时的 5–8px 竖向跳动；
  - 实测各词 DOM 与字形贴图宽比 `wRatios`，并同步投影曲线切向与竖向得到三维透视压扁 `sx / sy`（覆盖斜坡 / 拐角 / 环偏航与「立起」倒伏），通过 `.tv-fly-slot` transform 与 `FlySide.adj` 无缝插值到位；
  - 接入与 `TravelSpace.tsx` 同源的 `waveOf` 逐字波浪，并移除 `.tv-fly-slot .u` 上阻断 `placeOf()` 契约的 `transform: none !important`，让正在唱的词落地时波浪浮起与长音放大零跳变。
- **140ms 抵达后锁位交叉淡化（杜绝落地闪黑与重影）**（`src/lib/listen/flyTransition.ts`、`src/components/TravelSpace.tsx`）：
  - `LsFly` 新增 `setLayerOpacity(op)`；
  - 飞入穿行（`morphDir === 'in'` 与 `lsFlyDir === 'out'`）飞行全程 WebGL2 保持不提前露字（无前方重影），抵达 `100%` 锁齐 3D 曲线后进入 `140ms` 锁位融化交接：DOM 替身继续逐帧跟随移动曲线并 `1 → 0` 淡出，WebGL2 字形、译文与字后封面压暗同步 `0 → 1` 淡入，DOM 归零后再静默卸载，彻底消除 `lsFlyDir === 'out'` 旧实现末帧空一帧闪黑的问题。
- **衬托光带与光源柔和渐显**（`src/components/TravelSpace.tsx`）：新增 `landingLineIdx / landingAura`，飞入前半段不悬空挂出孤立光带，抵达前 35% 开始轻柔苏醒、落地后约 350ms 舒缓绽放至 100%（气流三股、光雾、浮尘、轨道环与演唱光点同步柔和渐显，不再最后一帧瞬间弹出）。

**验证**
- 无头 Chrome 抓拍 60% DOM / 40% WebGL2 锁位叠加帧（`scratch/handoff-blend.png`，不进仓库）：弯曲偏航且正在唱波浪的整句逐词重合、零重影零错位，背后气流丝柔和渐入。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelLsFly: { inErr: 0, outErr: 0.17, outDone: { op: 1, layer: false, hidden: 0 } }`；`travelRoamMorph: { dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 } }`；`travelGL` `avg 0.25ms / p95 0.5ms`）。

**遗留与风险**：默认体验不变（实验开关 `lab.travelGL` 仍默认关）。待用户桌面复验飞入落地手感通过后，即执行第四步第 6/7 项（替换「设置 › 聆听 › 穿行」、删实验开关、规格写进 `NEBULA_UI_SYSTEM.md` §7.1c 并删 `TRAVEL_HANDOFF.md`）。

## #311 — 2026-11-27 — 穿行第二版桌面验收反馈四项精修：3D 清晰圆点、连续无缝气流光带、防拖曳闪烁重排与漫游一镜到底

**目标**：按用户第四步桌面验收反馈与四张截图，逐项修复 3D 间奏/取词三点发糊、气流光带分段如「火柴棍拼接」、拖曳缩放窗口持续闪烁，并在保持漫游 ↔ 穿行淡入淡出与轻纵深推入的基础上，补上当前句双向一镜到底飞字联动。

**改动点**
- **3D 清晰圆点（不再糊成一团）**（`src/components/travel/renderer.ts`、`src/components/TravelSpace.tsx`）：新增着色器图元 `KIND_DOT = 5`（抗锯齿锐利实心珠 `r - 0.52` + 极轻外晕 `exp(-r²·5.5)`）；`emitDots` 改用 `KIND_DOT`、半径收紧为 `11`、间距收紧至 `28`，彻底告别旧 `KIND_LIGHT` 大高斯光斑相互糊成一片的问题。
- **连续无缝气流光带（消除分段火柴棍）**（`src/components/travel/renderer.ts`、`src/components/TravelSpace.tsx`）：`KIND_STROKE` 顶点着色器支持沿段线性插值两端半宽向量（`mix(a_ay, a_uv.xyz, t.x)`），片元着色器沿段线性插值端点透明度（`mix(v_B.x, v_B.y, v_local.x)`）；`TravelSpace.tsx` 新增零分配连续丝带提交器 `emitRibbon`（节点共享平滑切向与法向，相邻段严丝合缝无接缝与重叠加亮），气流三股（`44/24` 段）、轨道环（64 段闭合）、光尾、螺旋光与星座连线全部切换至 `emitRibbon`。
- **窗口缩放防闪烁 + 停手重排**（`src/components/TravelSpace.tsx`、`src/components/TravelStage.tsx`）：`ResizeObserver` 回调中不再同步改写 `canvas.width / height`（杜绝拖曳期间 WebGL2/2D 帧缓冲被反复清黑闪烁），改为在 rAF 绘制前同帧 `applyPendingResize()` 同步尺寸；超 15% 的路线 / 封面槽位重建改为 `220ms` 停手防抖（`commitResizeRebuild`），拖曳全程画面连贯不跳变、松手后平滑重排。
- **漫游 ↔ 穿行当前句双向一镜到底**（`src/components/TravelSpace.tsx`、`src/components/LyricsLayer.tsx`）：保留既有背景淡入淡出与 `-420·(1-k)²` 轻纵深推入，新增 `startMorph / endMorph` 复用 `travelFly.ts` + `LsFly`（线形映射直接受 `listenBus.k` 驱动，支持「淡淡一句」与「底部字幕」，正向进入与反向退出双向对齐移动中的 3D 曲线与纵深推入）；`LyricsLayer.tsx` 在 `travelMode && pageBus.morph` 时同步隐去原句防重影；`window.__nebulaTravel.morphProbe()` 暴露落位校验。
- `scripts/qa.cjs`：新增 `travelRoamMorph` 回归断言（验证穿行 ↔ 漫游飞字命中、落位误差 ≤ 1.5px、落地后 `.lp-lsfly` / `[data-flyhide]` 归零）。

**验证**
- 无头 Chrome 截图自检（`scratch/verify-aura.png` & `scratch/verify-dots.png`，不进仓库）：三股气流丝呈完整丝滑连续渐变丝带、零分段切痕；间奏三点边缘锐利清晰、微光不黏连。
- 真实 2877 首曲库《Telescope》12 点采样：`p95` 中位 `0.4ms`（`avg 0.24ms`，0 错误）。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelGL` `avg 0.21ms / p95 0.4ms`；`travelGLResize` `rebuilds: 1, out: 0`；`travelLsFly` `inErr: 0, outErr: 0`；`travelRoamMorph` `dir: "out", n: 4, err: 0, clean: { layers: 0, hidden: 0 }`）。

**遗留与风险**：默认体验不变（实验开关 `lab.travelGL` 仍默认关）。待用户桌面验收确认后，再执行第四步第 6/7 项（替换设置里的穿行、删实验开关、规格写进 `NEBULA_UI_SYSTEM.md` §7.1c 并删 `TRAVEL_HANDOFF.md`）。

## #310 — 2026-11-27 — 穿行第二版第四步（五）：漫游轻纵深推入、听音空间双向飞字一镜到底与文档刷新

**目标**：`TRAVEL_HANDOFF.md` §9.10 第四步第 5 项（用户选定方案 1A + 2A），完成穿行进出过渡与听音空间一镜到底，并刷新交接文档交付桌面验收（验收通过后再做第 6/7 项：替换设置里的穿行、删实验开关并落档 §7.1c）。

**改动点**
- **漫游 ↔ 穿行轻纵深推入**（`src/components/TravelSpace.tsx`、`src/components/TravelStage.tsx`）：进入穿行时镜头从 `camAt(route, t) - 420·(1-k)²` 顺交接进度平滑滑入隧道（`k = 1` 时斜率归零无缝贴合原轨迹；`prefers-reduced-motion` 下关闭，仅保留淡入淡出）。
- **穿行第二版 ↔ 听音空间双向飞字一镜到底**：
  - 新增 `src/components/travel/travelFly.ts`：按当前句每个词 / 字在 3D 曲线与当前招式变形（环 / 星座 / 立起 / 卷起）下的实时屏幕投影中心、字号与倾角，在隐藏宿主 `.tv-fly-host` 内临时挂载对应 DOM 单元并复用 `words.ts` 逐字状态，交给 `flyTransition.ts`（`launchStageToListenFly` / `LsFly`）与大封面同步飞行；
  - `src/components/TravelSpace.tsx` & `src/components/travel-stage.css`：进入听音空间时当前句 600ms 飞进右栏歌词栏、穿行画布同步柔淡；常驻聆听下收起听音空间时 700ms 从歌词栏回飞并逐帧追踪推进中的 3D 曲线；飞行期间 WebGL2 隐去飞行句防重影，落地立刻清空宿主；听音空间内切歌不叠加露出；`window.__nebulaTravel.lsProbe()` 暴露落位校验；
- `scripts/qa.cjs`：新增穿行第二版 ↔ 听音空间双向一镜到底回归（`travelLsFly`），断言去程与回程均命中飞字、不飞出歌词栏、落位误差 ≤ 1.5px、落地后零残留 `.lp-lsfly` / `[data-flyhide]`。
- 文档同步：`CONTEXT_SNAPSHOT.md`（刷新至 `#310`）、`TRAVEL_HANDOFF.md` §9.10（标记第 1–5 项已完成待桌面验收）、`docs/README.md`（更新 `TRAVEL_HANDOFF.md` 备注）。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelLsFly: { inN: 5, inOff: 0, inErr: 0, inDone: { op: 0, layer: false }, outN: 5, outErr: 0, outDone: { op: 1, layer: false, hidden: 0 } }`；`travelGL` `avg 0.21ms / p95 0.4ms`）。

**遗留与风险**：默认体验不变（实验开关 `lab.travelGL` 仍默认关）。待用户桌面验收第四步第 1–5 项通过后，再执行第 6/7 项（替换设置里的穿行、删实验开关、规格写入 `NEBULA_UI_SYSTEM.md` §7.1c 并删 `TRAVEL_HANDOFF.md`）。

## #309 — 2026-11-27 — 穿行第二版第四步（四）：小曲库实测与进入穿行轻量提示（不强行退出）

**目标**：`TRAVEL_HANDOFF.md` §9.10 第四步第 4 项（用户拍板：小曲库保留放大靠近 + 按段重复的补偿、不强行退回其他舞台，改为进入穿行时弹轻量提示，把选择权留给用户）。

**改动点**
- `src/components/travel/route.ts`：新增 `SMALL_LIBRARY_WARN = 40`、`SMALL_LIBRARY_NOTICE` 与会话级去重函数 `notifySmallLibraryOnce`（同一小曲库仅在首次进入穿行时提醒一次，避免切歌或进出反复打扰）。
- `src/hooks/overlays/useOverlays.ts` & `src/styles.css`：较长说明型 Toast（> 16 字）停留时间延长至 4.2s（短提示保持 2.4s），`.mode-toast` 补齐最大宽度与居中行高。
- `src/App.tsx`、`src/components/TravelStage.tsx`、`src/components/TravelSpace.tsx`：由 `App` 接入 `onNotice={overlays.setModeToast}`，穿行（画布版与 WebGL2 版共用去重）在唯一封面 < 40 且真正进入聆听（`k > 0.35`）时弹出轻量 G3 胶囊提示，穿行画面照常运行不打断。
- `scripts/qa.cjs`：穿行检查新增 `smallNotice` 断言（16 首演示歌单进入穿行时弹出轻量提示且保持在穿行中）。

**验证**
- 真实小曲库副本（15 首、《Way Back Home (Japanese Ver.)》、无头 Chrome D3D11 硬件渲染）：视野 13 张封面（`small = 1`），曲线歌词、气流丝与隧道壁均可正常撑住，帧耗时 `p95` 中位 `0.3ms`，画面比大曲库明显稀疏，与轻量提示定位吻合。
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelOn.smallNotice = true` 且 `op = 1`）。

**遗留与风险**：默认体验不变。接下来做第四步第 5 项：漫游 ↔ 穿行轻纵深推入，以及穿行 ↔ 听音空间当前句飞字一镜到底。

## #308 — 2026-11-27 — 穿行第二版第四步（三）：改窗口大小超 15% 原地重建路线与走廊适配

**目标**：`TRAVEL_HANDOFF.md` §9.10 第四步第 3 项，窗口宽高大幅变化时重新生成路线、封面槽位与隧道壁朝向，避免纵深与走廊宽失配，且不重建封面纹理数组与字形贴图。

**改动点**
- `src/components/travel/route.ts` & `src/components/travel/tunnel.ts`：`slotRadius`、`buildSlots` 与 `tunnelBasis` 支持按窗口宽高适配走廊半径与竖向压缩比（新增 `slotYAspect`；1600×900 基准下数值与原先完全一致，窄屏 / 竖屏自动放开防封面挤出左右边缘）。
- `src/components/TravelSpace.tsx` & `src/components/TravelStage.tsx`：先量初始尺寸再建 `route / slots / basis`；`fit()` 检测到宽或高变化超过 15% 时原地重建路线、槽位与隧道壁（封面纹理与字形贴图保持复用，镜头按当前时间平滑衔接），探针新增 `rebuilds` 计数。
- `scripts/qa.cjs`：穿行第二版项新增 `1600×900 → 1024×640 → 1600×900` 视口缩放回归（`travelGLResize`），断言 `rebuilds ≥ 1` 且未唱完歌词不出画幅。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；`travelGLResize: { rebuilds: 1, seen: 2, out: 0 }`；`travelGL` `avg 0.20ms / p95 0.4ms`）。

**遗留与风险**：默认体验不变。接下来做第四步第 4 项：小曲库实测与进入穿行时的轻量提示。

## #307 — 2026-11-27 — 穿行第二版第四步（二）：3D 柔光三点（长间奏逐个亮起 + 切歌取词波浪呼吸）

**目标**：`TRAVEL_HANDOFF.md` §9.10 第四步第 2 项（用户选定方案 3A），补齐穿行第二版在 ≥ 4 秒长间奏与切歌慢取词时的视觉提示，全部融进 WebGL2 3D 隧道空间。

**改动点**
- `src/App.tsx` & `src/components/TravelStage.tsx`：向 `TravelStage` / `TravelSpace` 透传 `loading={lyricLoading}`（`useLyrics` 已有 250ms 防闪烁延迟）。
- `src/components/TravelSpace.tsx`：
  - 基于 `shape.gaps` 中 `kind === 'interlude'`（≥ 4s）生成间奏窗口 `[g.s + 1.0, g.e - 1.4]`（空白 ≥ 1.2s），在隧道前方中轴 `camZ + DREST` 处用 `KIND_LIGHT` 绘制三颗柔光点（内核 + 柔和外晕，取色 `pal.glow`），随间奏进度逐个亮起、整体轻呼吸、进出平滑淡入淡出；
  - 切歌慢取词（`loading && els.length === 0`）时在隧道前方中轴画出三颗 1.4s 周期、0.18s 相位错开的循环波浪呼吸光点，歌词到达后平滑收拢淡出；
  - `window.__nebulaTravel.probe()` 新增 `dots` 字段（`mode` / `op` / `levels`）。
- `scripts/qa.cjs`：新增穿行第二版长间奏三点（`mode === 'interlude'`）与慢取词三点（`mode === 'loading'`）两项自动化回归断言。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；穿行第二版 `avg 0.21ms / p95 0.4ms`；`travelGapDots` `mode=interlude, op=1`、`travelLoadDots` `mode=loading, op=0.92`）。

**遗留与风险**：默认体验不变（仍在实验开关后）。接下来做第四步第 3 项：改窗口大小时重排路线与封面槽位。

## #306 — 2026-11-27 — 穿行第二版第四步（一）：性能收回（曲线缓存、外接框粗判、气流丝复用与零分配排序）

**目标**：`TRAVEL_HANDOFF.md` §9.10 第四步第 1 项，在后续补齐三点、重排与一镜到底前先把真实数据帧耗时从 #298 的 p95 2.0–2.8ms 收回至 ≤ 1.5ms。

**改动点**
- `src/components/travel/pathText.ts`：导出 `buildSegs`、`headOf`、`placeSegsWithHead` 与零分配采样 `segAtOut`；转正窗口内只积分一次曲线，避免每帧双算开唱姿态。
- `src/components/travel/wordState.ts`：`Rec.set` 写入时直接缓存解析后的数值（`p` / `lift` / `sc` / `glowK`）且未变时跳过，省去每帧每字重复 `parseFloat` 与正则匹配。
- `src/components/TravelSpace.tsx`：
  - 按句缓存开唱姿态（`singSegs`）、句首轴（`singHead`）、远处姿态（`farSegs`）与唱完平移复用段（`passSegs`），稳态演唱、唱完掠过、远处候场与光的飞行均零重复积分（改窗口大小时清空）；
  - 后句让开（`yield_`）新增粗外接框相交判定（`overlapsBox`），与当前句无交集时整句跳过逐字投影；`emitLine` 内联外接框投影并用 `segAtOut` 与直接段索引取代闭包分配；
  - `emitAura` 每采样点一次 `segAtOut` 供三股气流丝共用（减少 2/3 曲线求值），当前句 / 下一句分别用 28 / 16 段并复用缓冲区；
  - `stand` 招式按句预计算每词倾角并单调推进下标；小平面从远到近排序改为原地快排 + 直接 24 浮点拷贝，消除每帧数百次 `subarray` 与比较器回调。

**验证**
- `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（0 控制台错误；QA 穿行第二版项 `avg 0.27ms / p95 0.5ms`，旧 #298 为 `0.9ms`）。
- 真实数据（2877 首曲库副本、《Telescope》5 招式 12 个采样点、无头 Chrome D3D11 硬件渲染）：视野 70 张封面，帧耗时 `avg` 中位 `0.29ms`、`p95` 中位 `0.6ms`（11/12 采样点 `0.4–0.8ms`，跳转首段最高 `1.7ms`），较 #298（中位 `2.0ms`、最高 `2.8ms`）明显回落，0 报错。

**遗留与风险**：默认体验不变（开关仍在舞台实验室默认关）。接下来按第四步顺序做 3D 间奏 / 取词三点。

## #305 — 2026-11-27 — 整合歌单播放链路审计修复（备用源并发与过期隔离、streamTrack 元数据保留、大歌单会话溢出降级）

**背景**：合回 `main` 前对「全可出声 / 混合 / 全不可出声」三类整合歌单播放与持久化链路做全面排查，修掉 5 处隐蔽边界隐患。

**改动点**
- `src/main/services/songResolver.ts`：
  - 新增 `hasLiveAltSource`：当已合并曲目的 `primary` 登录过期（`AUTH_EXPIRED`）但仍持有有效可播 `altSources` 时，跳过过期主源改走备用源直取救援；单平台/无活备用源时保持返回 `AUTH_EXPIRED`；
  - `fallback()` 中 `altList` 过滤已过期平台并按 `${platform}:${sourceId}` 去重后改为**并发竞速 + 有界预算**，避免多个慢备用源串行耗光 `totalMs = 6000`；
  - 加固 `trial` / `localTrial` / `resolvedTrial` 赋值仅接纳 `result?.url` 非空结果，防止 `AUTH_EXPIRED` 失败对象伪装成可用试听或阻断后续搜索。
- `src/lib/playlist/ipcClient.ts`：`streamTrack` 在切换/读取兜底流音质时，从 `altSources` 提取命中来源的 `extra`（`sqHash`/`hqHash`/`mediaMid`/`freeSign`/`albumId` 等）并剥离 `altSources`，防止音质切换丢哈希或跳源。
- `src/main/services/playlistMerge.ts`：`toAltSource` 与 `collectAltSources` 对 `extra` 按适配器播放所需 10 个标量白名单键裁剪瘦身。
- `src/App.tsx` & `src/hooks/stage/useStage.ts`：`localStorage` 满 5MB 配额写失败且当前为整合歌单时，降级存 `{ mergedId, ...meta }` 引用；重开时由 `useStage` 经 `nebulaAPI.mergedGet(mergedId)` 恢复曲库。
- `scripts/playlist-merge-regression.mjs`：新增三类场景播放、并发竞速、`AUTH_EXPIRED` 防污染及 `extra` 白名单裁剪 5 组回归用例。

**验证**：工作树内跑 `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa:backend; pnpm qa` 验证通过；变基到最新 `main`（`#299`）后完成 `#300–#305` 编号定稿与文档同步并复验全绿合入 `main`。

## #304 — 2026-11-27 — 整合页新增未滚到底部时的底边常驻操作条

**背景**：多平台多歌单场景下，整合页底部「生成整合歌单」按钮需滚动到底端才可见，选完歌单后点击不够顺手。

**改动点**
- `src/components/PlaylistDock.tsx` & `src/components/dock/left-panel.css`：
  - 沿用歌单详情页 `topBar + fade-top` 的结构，为整合页添加 `mergeFooterRef` 与 `IntersectionObserver`；
  - 当原位 `.merge-footer` 仍在可视区下方未露面时，在 `SideDock` `overlay` 插槽底部平滑浮出 `.merge-bar`（实时显示已选歌单数、估算首数与「生成整合歌单」主按钮），滚动条对应区域通过 `--sd-fade-b` 渐隐让出空间；滚到底端原位按钮进入视野后 `.merge-bar` 自动滑出收起，不出现重复按钮。

**验证**：工作树内跑 `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 验证通过。

## #303 — 2026-11-27 — 整合歌单 UI 视觉与交互打磨

**背景**：根据桌面实测视觉反馈调整整合歌单入口表现级别、一键勾选开关状态反馈、命名框文案、详情页来源歌单排版及 2×2 拼贴封面网格权重问题。

**改动点**
- `src/components/PlaylistDock.tsx` & `src/components/dock/left-panel.css`：
  - 将原先标题栏内与「刷新」平级的小文字按钮「整合」提升为筛选栏下方的独立操作卡 `.merge-entry`（图标徽章 + 标题「整合多歌单」+ 副标题 + 右箭头），入口层级显著提升且在任意平台筛选下均可直达；
  - 将「勾选各平台『我喜欢』」改为标准 `.tg` 状态开关（兼容识别 Apple Music「喜爱歌曲」），依据当前选中集合实时反映开关态，开启时副标题以 `--acc` 提示「已生效…再次点击取消」，支持再次点击反向取消一键勾选；
  - 命名输入框分组标题与 placeholder 明确改为「为新整合歌单命名（选填）」与「输入整合后的新歌单名（留空将自动按来源命名）」，避免与歌单搜索框混淆；
  - 整合歌单详情页把主要操作栏提前，来源歌单改作可折叠摘要卡片 `.merge-sources-card`（默认收起仅示平台叠标、来源数与平台数，点击展开逐条清晰列明来源歌单名与平台）；同步提升 `.cv.cv-collage` 选择器权重修复列表/详情页 2×2 拼贴封面只显示第一格的问题。

**验证**：工作树内跑 `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 验证通过。

## #302 — 2026-11-27 — 修复 Apple Music 歌单列表偶发全员不显示曲目数并支持导入后即时同步

**问题根因**
- `electron/appleMusicEngine.cjs` 的 `callMany`（`buildBatchCode`）内部没有单项超时，且外层整批共享 15 秒超时；同时 `applemusicAdapter.ts` 的 `fillTrackCounts` 将整批预算卡在 8 秒（与启动时 `storefront`/`socialProfile`/`subscriptionActive`、歌词检查共用页面串行队列）。任一张歌单卡住或整批排队超 8 秒，都会导致所有歌单回落为 `0` 且页面上全部隐藏不显示数字；另外 `readInPage` 只认 `typeof meta.total === 'number'`，且进入歌单实际导入后未同步更新左侧歌单列表的 `trackCount`。

**改动点**
- `electron/appleMusicEngine.cjs`：`buildBatchCode` 为每项请求增加独立的 `8000ms` 超时隔离（超时项回 `{ status: 0, errors: [{ code: 'timeout' }] }`，不拖累同批其他歌单）；外层整批超时按并发波次自适应扩展（最高 35 秒）；`readInPage` 兼容数字字符串 `meta.total` / 顶层 `res.meta.total`，以及空的 `/tracks`（200 无 `next`）计为 `0`。
- `src/main/adapters/applemusicAdapter.ts`：`COUNT_BUDGET_MS` 放宽至 `20000ms`，对 `job` 挂载 `.catch(() => {})` 防超时后遗留未捕获 rejection，并对明确超时的单项在预算前半段内自动重试一次；全量失败时打印不含任何凭据的统计日志。
- `src/hooks/accounts/useAccounts.ts` & `src/App.tsx`：新增 `syncPlaylistTrackCount`，打开/导入单平台歌单后即时回填左侧列表中该歌单的曲目数。
- `scripts/applemusic-engine-regression.mjs` & `scripts/applemusic-regression.mjs`：补齐单项超时隔离、`total` 解析与超时重试回归测试。

**验证**：工作树内跑 `$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa:backend; pnpm qa` 验证通过（结果见提交检查）。

## #301 — 2026-11-27 — 整合歌单前端与文档：多选构建、2×2 拼贴封面、快照刷新删除与小曲库引导

**背景**：完成「整合歌单」前端链路（Phase 3），将跨平台/同平台去重整合融入左侧「歌单」面板，并与曲库、`altSources` 会话持久化及矩阵文档对齐。

**改动点**
- `src/lib/catalog.ts`、`src/lib/playlistTypes.ts`、`src/lib/playlist/ipcClient.ts`：定义 `TrackAltSource`、`MergeSourceRef`、`MergedPlaylistSummary`、`MergedPlaylistStats` 与 `DesktopMergedPlaylistResponse`，并在 `toFrontendTrack` / `toBackendTrack` 全程透传 `altSources`（含会话恢复）。
- `src/hooks/playlist/usePlaylist.ts`：会话恢复保留整合歌单的 `covers`、`sources` 与 `dedupCount`。
- `src/hooks/playlistImport/useMergedPlaylists.ts` & `usePlaylistImport.ts`：在 `playlistImport` 域新增整合歌单列表读取、构建器创建（附带当前已登录平台 VIP 权益快照）、快照刷新、重命名、删除及免重拉直接上舞台提交。
- `src/components/platforms.ts`、`src/components/PlaylistDock.tsx`、`src/components/dock/left-panel.css`、`src/App.tsx`：
  - 新增 `CollageCover`（2×2 封面拼贴）与 `整合歌单` 顶部分组列表、`当前` 标记；
  - 新增「整合」构建视图（可选命名、跨平台「我喜欢」一键勾选、按勾选序号展示、生成后直接切入详情与重合摘要提示）；
  - 详情页针对整合歌单显示来源清单、去重数、「刷新快照」与两步确认「删除」；针对普通小曲库（< 80 首）在详情页底部给出轻量「去整合」引导；遵守零外发光、零圆形背景 hover 规范。
- `docs/project/PLATFORM_MATRIX.md`：补充整合歌单同/跨平台去重、VIP 选主源、`altSources` 优先兜底与手动快照策略说明。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa:backend; pnpm qa` 全绿（`tsc`、`vite build`、`check-arch`、`ui-playback-regression` 6/6、`sections-regression` 12/12、`qa:backend` 27 项含 `playlist-merge-regression`、`qa.cjs` 含 0 控制台错误）。

**遗留与风险**：待合回 `main`（需先确认主工作区 `本仓库目录` 无 Claude 未提交改动后 rebase、取正式编号再并入）。

## #300 — 2026-11-27 — 整合歌单后端：多歌单 $O(N)$ 去重整合、本机持久化与备用源直取兜底

**背景**：实现全局新功能「整合歌单」（Phase 2 后端）：支持同平台或跨平台勾选多个歌单，按同录音规则自动去重整合为一个独立本机快照歌单，既丰富星云与穿行曲库，又提供全局多平台红心/歌单聚合能力。

**改动点**
- `src/main/services/recordingMatch.ts`：补充实测高频中日繁体/日语新字体与简体映射字符（如 `高橋優`/`高桥优`、`折戸伸治`/`折户伸治`、`幾田りら`/`几田りら` 等，不放松歌手与版本门禁）；新增并导出 `titleKeys(track)`，与 `recordingMatch` 标题归一化保持一致，作为 $O(N)$ 分桶索引键。
- `src/main/services/searchGroup.ts` & `src/main/types.ts`：导出 `SOURCE_ORDER`；`Track` 新增可选 `altSources?: AltSource[]`；新增 `MergeSourceRef`、`MergedPlaylistStats`、`MergedPlaylistRecord`、`MergedPlaylistSummary`。
- `src/main/services/playlistMerge.ts`：实现 `sourcePriorityScore`（可播平台 SVIP/VIP > 已登录直连 > 汽水 > 未登录 > 仅元数据平台）、`mergeTrackLists`（按勾选顺序保留首个位置；高优来源在原槽位升级为主源并留存旧来源至 `altSources`，最多 6 个；聚合重复统计文案）与 `collectCollageCovers`（最多 4 张唯一封面）。
- `src/main/services/mergedPlaylistStore.ts`：新增本机 `userData/merged-playlists.json` 原子写入/读取仓库（列表视图剥离曲目列表以减轻传输体积）。
- `src/main/services/songResolver.ts`：`fallback` 阶段在触发全网 `searchSongs` 之前，先按当前 VIP 路由优先级直取曲目已知的 `altSources`（记入 `timings` `stage: 'alt-source'`），命中直接出声不发搜索请求。
- `src/main/index.ts`、`src/main/ipc.ts`、`electron/main.cjs`、`electron/preload.cjs`：注册并暴露 6 个通道（`nebula:merged:list/get/create/refresh/rename/delete`），刷新遇任一源歌单失败时保留原快照不覆盖。
- `scripts/playlist-merge-regression.mjs` & `package.json`：纳入 `qa:backend`，覆盖繁简日语汉字去重、Live 隔离、`titleKeys`、原位 VIP 升级 + `altSources` 保留、2000 首合并耗时、磁盘持久化、`SongResolver` `altSources` 快速通道（0 次搜索）与 IPC 全链路。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm qa:backend` 全 27 项通过（`playlist-merge-regression` 2000 首合并 24ms）；`tsc --noEmit` 通过；真实脱敏数据（YouTube Music + QQ + 酷狗共 3718 首）去重合并为 1838 首耗时 130ms。

**遗留与风险**：前端整合构建器、拼贴封面、歌单分组/刷新/删除及文档更新将在下一步实现。

## #299 — 2026-11-27 — 结项交接：穿行第二版第四步计划写进 TRAVEL_HANDOFF §9.10

**目标**：本窗口结项。用户已看过第三步，结论是「效果不错，暂时通过验收，细扣等后续再做」。第四步收尾交给新窗口，本窗口已经想好的做法写进文档，免得新窗口重新推一遍。

**改动点**（只改文档）
- `TRAVEL_HANDOFF.md`：
  - 新增 §9.10「第四步交接」，包括：
    - 现状和代码地图；
    - 第四步的顺序和具体做法：先把性能收回（已知热点和目标）→ 间奏 / 取词三点 → 改窗口大小时重建路线和封面槽位 → 小曲库 → 进出转场与一镜到底（WebGL 字没有 DOM，可行思路是按投影位置生成替身）→ 验收后替换设置里的穿行、删掉实验开关 → 规格进 §7.1c（冻结文档，先问用户）；
    - 用户说「细扣后续」的点：穿针没有真折射、立起偏含蓄、星座只有两套摆位、螺旋光读成椭圆、招式频率待长时间听；
    - 自检工具怎么重写：按招式截帧，全曲库量分布的语料位置和打包办法。
  - §9.8 第 4 步指向 §9.10。
- `CONTEXT_SNAPSHOT.md`：当前状态刷新到 #299，穿行第二版改写为「第一到三步完成、用户暂时通过，第四步交新窗口」，待办里的前端一条改为指向 §9.10。
- `NOTES.md`：新增三条坑：
  - 「没生效」先查实验开关存没存上（附 Electron 配置副本的查法）；
  - 批量改源码时用 Python 脚本，按原换行符替换，脚本写成文件再跑；
  - 自检构建不要清空仓库外目录。

**验证**：`pnpm build`、`pnpm qa` 全绿（本条只改文档，代码与 #298 相同）。

**遗留与风险**
- 1495 首语料在旧会话的草稿目录（路径写在 §9.10），随时可能被清理；被清理就按 NOTES 的办法从用户曲库重新抓。
- 真实数据帧耗时 p95 2–2.8ms，列为第四步的第 1 项。

## #298 — 2026-11-27 — 穿行第二版第三步（三）：卷起 + 穿针

**目标**：第三步剩下的两个大招：卷起、穿针。做完后五个招式都能看到。

**改动点**
- `TravelSpace.tsx`：
  - **卷起**：这句进场前约 3 秒到唱完后 1 秒，三件事一起发生：
    - 这句前方那段路上的封面，绕走廊中轴转一段（最大 150°，离中段越远转得越少）；
    - 两股淡淡的螺旋光转 1.6 圈、逐渐收进这句，镜头从螺旋里穿过去（`emitHelix`）；
    - 句子从转了 140° 的位置旋回来，开唱时是正的。
  - **穿针**（`emitNeedle`）：
    - 一张半透明的玻璃封面盖在还没唱的后半截上，随演唱往右滑开，字从它背后露出来，唱到的字始终不被挡；
    - 句首左后方另有一张实的封面，两张一起像针眼；
    - 唱完后玻璃封面滑出、淡掉。
- 文档：`TRAVEL_HANDOFF.md` §9.9 新增「第三步（三）」，记取值、螺旋光加宽的原因，以及穿针暂时用半透明加亮边来模拟真折射；`CONTEXT_SNAPSHOT.md` 同步。

**验证**
- `pnpm build`、`pnpm qa` 全绿（新版穿行项 p95 0.9ms）。
- 真实数据帧耗时（《Telescope》《Make A Move》，24 个取样点）：p95 中位 2.0ms、最高 2.8ms，比 #295 的 0.6–1.3ms 高。原因是招式变形与后句让开都是逐字计算；离 QA 门槛 6ms 还有余量，第四步收尾时再看。
- 真实数据截帧：《Telescope》第 8 句卷起、第 4 句穿针，前后每 0.12 秒一帧：
  - 卷起：封面绕着转，螺旋光一圈圈收向句子，句子转正落位；
  - 穿针：玻璃随演唱往右滑开，唱到的字不被挡。

**遗留与风险**
- 穿针没有真折射和色散（要先把背后的场景画进一张贴图），留到第四步收尾时看性能再决定。
- 五个招式的力度和频率，待用户在桌面上听完整首判断：要害处有没有张力、听久了累不累。
- 默认体验不变（开关默认关）。

## #297 — 2026-11-27 — 穿行第二版第三步（二）：星座 + 立起 + 后句让开

**目标**：第三步接着做两个中招：星座和立起。

**改动点**
- `travel/moves.ts`：新增星座的几何。`buildStar` 算 2–3 截各自的落点、倾斜和前后深度；`warpStar` 把字挪到所在那一截。另外新增通用的变形类型 `Warp`。
- `TravelSpace.tsx`：
  - **招式变形改成通用写法**：环、星座、立起各给一个变形函数，出字、光点、光的飞行都走这一个入口，译文另有一个。
  - **星座**：开唱前散开，挂到各自的星上。每截句首前有一颗星，唱到这截时亮。唱到下一截时，一根细线从上一截画过来，之后淡淡留着。每截旁边挂一张很淡的小封面，译文在最低那一截下方，气流丝随星座成形让位。
  - **立起**：句子以基线为轴向后躺 62°，唱到哪个词，那个词带一点弹性立起来。
  - **后句让开**：后面的句子凡是落进当前句画面外接框的字，都压到 10%。远处弯得大的句形偶尔会斜穿当前句，这条就是为它加的。
- 文档：`TRAVEL_HANDOFF.md` §9.9 新增「第三步（二）」，记取值和一次失败的摆位；`CONTEXT_SNAPSHOT.md` 同步。

**验证**
- `pnpm build`、`pnpm qa` 全绿。
- 真实数据截帧（每 0.12 秒一帧）：
  - 《Make A Move》《Telescope》的星座：两截分开挂着，星点和连线随演唱亮起，和下一句不重叠；
  - 《Rise》的立起：已唱的词立着，没唱的躺着；
  - 下一句「ri-ri-ri-rise 'til we fall」斜穿当前句的那一段，确实淡掉了。

**遗留与风险**
- 立起仍偏含蓄，是中招，力度待用户桌面看。
- 卷起、穿针还没画，接下来做。
- 默认体验不变（开关默认关）。

## #296 — 2026-11-27 — 穿行第二版第三步（一）：编舞规划器 + 环

**目标**：`TRAVEL_HANDOFF.md` §9.8 第三步，按顺序先做规划器（先在 1495 首真实歌上量分布），再做招式「环」。

**改动点**
- 新增 `travel/choreo.ts`：`planChoreo` 给每句分配一个招式：穿针 / 环 / 卷起 / 立起 / 星座 / 普通的路。同一首歌每次结果一样。
  - 副歌入口有两个来源：一是段落识别出的副歌开头；二是重复句第一次出现的地方，条件是这句后来出现在副歌里、而且它在句组开头。
  - 大招和中招的分配规则、预算见 §9.9。
  - `constellationCuts` 给星座找切点。
- 新增 `travel/moves.ts`：环的几何。`ringAt` 给出环上的位置和朝向；`warpRing` 把路上的字挪到环上，句首先绕上去，背面朝外的字隐去。
- `TravelSpace.tsx`：
  - 接入规划器，探针报整首招式表和每句的招式；
  - 环那一句：开唱前绕上去，唱完松开、回到路上；
  - 字只占环正面约 140°；
  - 环心放这首歌的封面（主角封面，压暗 30%）；
  - 这句的气流丝换成两圈轨道光；
  - 光点和光的飞行都按环上的位置走（新的 `pointOn`）。
- `pathText.ts`：导出 `estEm`、`normText` 给规划器用。
- 文档：`TRAVEL_HANDOFF.md`
  - §9.4 环一行改了周长规则：设计稿原写「周长约为句长 1.15 倍」，实测短句的环直径只有两三个字宽，读不出来；
  - §9.9 新增「第三步（一）」：量分布的办法、入口与分配规则、全曲库分布、环的取值。
- `CONTEXT_SNAPSHOT.md` 同步。

**验证**
- `pnpm build`、`pnpm qa` 全绿。
- 全曲库（1492 首、79590 句）：
  - 招式占比：穿针 2.8%、环 3.5%、卷起 2.9%、立起 2.6%、星座 8.8%；
  - 每首大招数中位 5；
  - 相邻大招、4 句内两个大招、短句被分到招式，都是 0；
  - 《再见》和 §9.5 的试排基本一致。
- 真实数据截帧：《淘汰》《Make A Move》环那一句前后每 0.12 秒一帧：
  - 字绕在轨道光上，封面在环心，正在唱的字在正前方；
  - 唱完松开、回到路上掠过。

**遗留与风险**
- 穿针、卷起、立起、星座已经分配好，但还没画（这几句暂时走普通的路），接下来几步做。
- 默认体验不变（开关默认关）。

## #295 — 2026-11-27 — 穿行第二版第二步修订三：衬托层（气流丝、光雾、浮尘）

**目标**：用户看过 #294 后反馈句形不错，但「每一句还是孤零零裸漂浮在空间里」。五张 Demo 里的歌词都有光效衬托；不做颁奖带式的宽带和玻璃背板，但可以参考那种衬托：淡淡的气流、光带，加一些不夺睛、不吵闹的层次细节。

**改动点**
- `TravelSpace.tsx` 新增 `emitAura`，三层都取封面色、叠加绘制，不挡字也不挡封面。平时很淡，只有正在唱的位置把它们点亮。当前句满强度，下一句约 0.35，唱完掠过时淡出。
  - **气流丝**：字上一股、字下两股，是虚的气，不是细线（画面半宽 2–6px，横向高斯）。顺着句形走、比句子长，句尾那头继续往前流并散开。线身缓缓起伏，亮暗往阅读方向流动，唱到的字附近滑过一道亮光。
  - **光雾**：沿字中线排一串互相重叠的柔光椭圆，成一条平滑的光床；唱到的位置稍亮。
  - **浮尘**：当前句 26 粒、下一句 10 粒，顺气流漂、各自闪烁，靠近唱到的位置时被照亮。
  - 抽出 `strokePiece`（一小段叠加光，可按画面像素或世界宽度），光的飞行尾巴也改用它。
- 文档：`TRAVEL_HANDOFF.md` §9.3 新增「衬托层」；§9.9 新增「第二步修订三」，记各层取值和两次失败的尝试：
  - 细线又像蛛丝；
  - 宽光段拼接在弯处拼出放射状条纹。
- `CONTEXT_SNAPSHOT.md` 同步。

**验证**
- `pnpm build`、`pnpm qa` 全绿（新版穿行项 p95 0.6ms）。
- 真实数据帧耗时：两首歌 24 个取样点，p95 0.6–1.3ms，跳转后新句子排字那一下最高约 2.4ms；每帧小平面 320–580 个。
- 真实数据自检：用户曲库副本、无头 Chrome，《Telescope》《再见》开唱时截帧并放大看：
  - 字下有一股淡淡的气，从句首绕到句尾继续往前流，唱到的字附近亮一道；
  - 光雾平滑、无条纹；
  - 浮尘零星。

**遗留与风险**
- 气流的流速与亮度只在静帧上调过，动起来的节奏待用户桌面看。
- 默认体验不变（开关默认关）。招式与编舞仍是第三步。

## #294 — 2026-11-27 — 穿行第二版第二步修订二：五种句形（斜坡 / 波 / 扬尾 / 拐角 / 弧）

**目标**：用户看过 #293：动效好多了，但「歌词只有下凹和下拱两样，单调，单看也没设计感，回头看看五张 Demo 图找灵感」。

**原因**：#292 每句只是一条抛物线，拱高按单双句正负交替。开唱时幅度只剩 1/3，几乎是直的。

**改动点**
- `travel/pathText.ts`：
  - 曲线改成「沿弧长积分走向角」：画面内 θ、纵深 φ，每段 33 个采样点，字在弯处也等距。
  - 新增五种句形，都从 Demo 图提炼：
    - 斜坡（Demo 1 / 5 斜着往纵深爬的那句）；
    - 波（Demo 2 的 S）；
    - 扬尾（Demo 2 句尾扬起）；
    - 拐角（Demo 1 往远处拐进去）；
    - 弧（Demo 4 绕走廊的环带）。
  - 方向统一「往画面中心收」。远处幅度大，开唱时保留约一半，有倾角上限。
  - `planShapes`：
    - 按句组轮流用一组句形，副歌用起伏更大的组；
    - 重复句同形；
    - 句末长音 ≥ 1.6 秒用扬尾，不连续两句；
    - 短句退到简单句形；
    - 相邻两句不同形。
- `TravelSpace.tsx`：
  - 接入句形规划；
  - 建句时按唱完那一刻的镜头把开唱姿态投到画面上，伸出边距就把锚点挪回来（`fixOf`）；
  - 探针每句报句形。
- 文档：`TRAVEL_HANDOFF.md` §9.3 新增「句形」，§9.9 新增「第二步修订二」（为什么单调、各句形幅度、分配规则、出画面修正）；`CONTEXT_SNAPSHOT.md`。

**验证**
- `pnpm build`、`pnpm qa` 全绿。
- 真实数据自检：用户曲库副本、无头 Chrome。《Telescope》《再见》《大雾》《Something Just Like This》每首各 12 句开唱时截帧，加换句前后连续帧：
  - 五种句形都出现，相邻句不同形；
  - 开唱前以句首为轴，从大弯慢慢收成开唱的形；
  - 原来被裁掉句首的那句回到画面内。

**遗留与风险**
- 句形比例只在几首歌上看过，没在全曲库上量分布。第三步规划器上线时一起量。
- 默认体验不变（开关默认关）。

## #293 — 2026-11-27 — 穿行第二版第二步修订：句首为轴慢慢转正，光丝改为光的飞行

**目标**：用户在桌面看了 #292 的动态：「歌词从弯拉直的变形配上那根线，像一圈圈隧道里的蛛丝，被线一扯就把歌词拉直了」。进第三步前先把这里的效果和节奏改对。

**原因**：三件事撞在同一刻——转正卡在开唱前 0.75 秒、开唱那一刻才停；光丝的一端钉在下一句句首、跟着句子一起转；句间空档里光点沿光丝走，正好在开唱那一刻到。整句又是绕外接框中心转，句首在最后一刻还在动。

**改动点**
- `travel/pathText.ts`：新增 `placeSegs`，转正以句首（字母中线）为轴：句首不动，句尾像一扇门慢慢合到面前；开唱时的落位仍按开唱姿态的外接框中心对齐锚点。
- `TravelSpace.tsx`：
  - 转正时间窗改为开唱前 2.4 秒到 0.3 秒（约 2 秒，原 0.75 秒），开唱前已经停稳。
  - 取消常驻光丝，改为光的飞行：一句唱完 0.05 秒后，光点从「唱完那一刻」的句尾起飞（不跟着往外滑走的句子），沿平缓贝塞尔飞到下一句句首，用时等于空档，限 0.24–0.9 秒。身后的光尾越靠光点越亮越粗，到了很快收拢消失。光点停在句首（转正的轴）等开唱，亮度降到 55%。两句紧挨着时飞 0.24 秒；空档超过 6 秒不飞。
  - 锚点计算抽成 `anchorOf`；探针新增 `light`（sing / fly / wait / off）。
- 文档：`TRAVEL_HANDOFF.md` §9.3 的「转正」「光丝」两条按新做法改写（旧写法划掉保留），§9.9 新增「第二步修订」，记原因、取值和一次失败的尝试；`CONTEXT_SNAPSHOT.md`。

**验证**
- `pnpm build`、`pnpm qa` 全绿。
- 真实数据自检：用户曲库副本、无头 Chrome 硬件渲染。看了《Telescope》《Something Just Like This》《再见》《大雾》：
  - 换句前 2.9 秒到开唱后 0.7 秒，每约 0.15 秒一帧，转正连续、句首不动；
  - 另在探针报「正在飞」时连拍，光尾是一截短的流星，不再是挂在两句之间的线。
- 一次失败的尝试：先试过让光点在句尾等、开唱前才飞。上一句那时已贴到镜头边，光从画面外斜穿全屏射进来，于是改为唱完即飞。

**遗留与风险**
- 上一句很长、离镜头很近时，句尾在唱完时已出画面，光点从画面边缘划进来（约 0.4 秒、很淡）。
- 默认体验不变（开关默认关）。招式与编舞仍是第三步。

## #292 — 2026-11-27 — 穿行第二版第二步：歌词之路（路径文字、转正、长句拆两段、光丝）

**目标**：`TRAVEL_HANDOFF.md` §9.8 第二步。歌词不再是正对镜头的平面句子：字沿空间曲线逐个摆放，远处侧着、拐向纵深，开唱前转正；长句在停顿处拆成两段拐个弯；句与句之间一根光丝；字放大成主角。

**改动点**
- 新增 `travel/pathText.ts`：一段曲线 = 原点 + 走向 / 向下 / 纵深三个方向 + 画面内拱高与纵深弯，姿态（偏航、滚转、拱高、纵深弯）在远处与开唱之间插值；`splitAt` 选拆句位置；`buildSegs` 排出一两段曲线并按外接框对齐锚点；四拍锚点 `BEATS`。
- `TravelSpace.tsx`：每个字母按曲线上的位置、切向、向下方向出平面（路径文字）；字号上限 84，长句（字号会小于 62）拆两段；开唱前 0.75 秒转正；唱完往外侧推开、下沉并虚化；译文沿最后一段曲线排在原文下方；光丝（当前句句尾 → 下一句句首的贝塞尔，渲染器新图元 `KIND_STROKE`），句间空档里光点沿它走；字前面的封面按真实的画面外接框让开；下一句 / 下下句亮度 .72 / .36、候场色白 46%；探针改为真实的字形外接框，另报排字耗时。
- 性能：`glyphAtlas.ts` 改为显卡 2D 画布黑底白字整块拷进贴图（原 CPU 画字 + 读回每句 3–10ms），字宽量过就缓存，光栅精度 96 → 120 纹素 / em；`coverTex.ts` 改为 createImageBitmap 异步裁缩、每帧最多 2 张、只给新写的一层逐级 blit 生成 mipmap。
- 文档：`TRAVEL_HANDOFF.md` §9.9 落地记录（各参数和为什么是这个数）；`NOTES.md` WebGL 画字 / 上传封面的四个卡帧点；`CONTEXT_SNAPSHOT.md`。

**验证**：`pnpm build`、`pnpm qa` 全绿（新版穿行项 p95 0.6ms、没唱完的句子不出画面、0 控制台错误）。真实数据自检（用户曲库副本、无头 Chrome 硬件渲染、每 0.5 秒截帧）：《3 Strikes》《再见》《Hide》《Way Back Home (Japanese Ver.)》（带中文译文）各 4 段——四拍上下交替后当前句与下一句不再叠字，长句拆两段可读，译文沿曲线跟随；帧耗时 p95 0.3–0.9ms，排字最慢约 6–12ms 只在一首歌最初一两句（字体与后备字体初次加载）。

**遗留与风险**：招式（穿针 / 环 / 卷起 / 立起 / 星座）与编舞是第三步。四拍锚点只在第二版生效，#287 画布版不变。上方的句子顺透视斜向中心、下方的斜上去，这个走向是否满意待用户看动态。默认体验不变（开关默认关）。

## #291 — 2026-11-27 — 穿行第二版第一步：WebGL2 3D 底座（实验开关）

**目标**：按 `TRAVEL_HANDOFF.md` §9.8 第一步，把穿行搬进一张 WebGL2 画布，封面、字、光点在同一个三维空间里、有真实前后关系；观感先与 #287 一致，为第二步「歌词之路」打底。

**改动点**
- 新增 `src/components/TravelSpace.tsx`：沿用 #287 的路线 / 镜头 / 句子摆位 / 颜色旅程 / 按色相挑封面 / 小曲库补偿（`travel/route.ts`，新增 `slotRadius` 导出），每帧把封面、字母、光点写成小平面，按离镜头从远到近排序后一次画完（不用深度缓冲，靠顺序得到真实遮挡）。字前面的封面挡住当前句时自动变淡让开，字后面的封面照旧压暗。
- `travel/renderer.ts`：背景径向渐变（与 #287 同色、加抖动去色带）+ 一个统一的小平面着色器（封面：圆角、柔化、字照亮、细内侧亮边、近处按 mipmap 虚化；字：锐利字形 + 粗 mipmap 层取暗晕 / 长音白光 / 迎面飞出虚化，扫光渐变与 `lyric-words.css` 同一套；光点：柔高斯叠加）。
- `travel/glyphAtlas.ts`：每句按现有歌词字体（`TYPO` 字体栈、字重、字距）画进 4096×2520 单通道贴图，记下每个字母边界，之后可逐字母摆放（第二步的路径文字要用）；译文单独一条。`travel/wordState.ts`：用「记录器」代替 DOM 节点调用 `words.ts` 的 `waveOf` / `unitFrame`（只调用不改），扫光、波浪、长音放大与白光数值与听音空间同源。
- `travel/coverTex.ts`：256×256×128 层纹理数组，先用星云已有的缩略图顶上、约 300px 大图到了再换，按最近使用淘汰，每帧限量上传。`travel/tunnel.ts`：隧道壁——封面朝路的中轴按离路线远近内倾 12–28°，加 ±3° 固定小抖动。`travel/glCore.ts`：着色器编译、CSS 颜色解析、WebGL2 探测。
- 开关：`lab.ts` 新增 `travelGL`（默认关），舞台实验室面板加「穿行 · 空间歌词（实验）」；`TravelStage.tsx` 拆成入口 + `TravelStageFlat`（原 #287），开关开且支持 WebGL2 时用新版，初始化失败或上下文丢失自动回到 #287。`window.__nebula.travelGL(on)` 供 QA 用。
- `scripts/qa.cjs`：穿行一项在同一时刻打开开关，量 WebGL 画布接管、封面与字都画出、没唱完的句子不出画面、帧耗时 p95 < 6ms，关掉后回到 #287。
- `NOTES.md`：穿行第二版真实数据自检的做法（不起 Electron，复制 Local Storage + 歌词缓存，图片跨域与音频跳转两个坑）。

**验证**：`pnpm build`、`pnpm qa` 全绿（新增项 p95 0.2ms）。真实数据自检：用户曲库副本 1454 首、《3 Strikes》《再见》各 4 段每 0.5 秒截帧，新旧两版同一时刻对照——字位置、扫光颜色、译文、唱完飞出虚化一致；新版封面有隧道内倾与内侧亮边；帧耗时 p95 0.2–2.6ms（新句子画进贴图那几帧稍高），0 报错。

**遗留与风险**：第一步观感有意与 #287 基本一致，差别只在封面朝向、亮边、前景让开与光点；字仍是正对镜头的平面句子。路径文字、转正、长句拆两段、光丝（第二步）与招式、编舞（第三步）未做。默认体验不变（开关默认关）。

## #290 — 2026-11-27 — 穿行第二版「空间歌词」设计稿

**背景**：用户画了五张 Demo 图（歌词在星云封面之间穿行、缠绕），先交给 Gemini 在仓库外做 HTML 样张，两版用户都不满意，改由 Claude 在本仓库原生实现。开工前用户要求先把设计做扎实。

**改动点**（只改文档）：`TRAVEL_HANDOFF.md` 新增 §9：v2 样张实播诊断（无头 Chrome 硬件渲染、两首歌四种模式按段落每 0.5 秒截帧）、原则、基本语法（路径文字、转正、长句拆两段、唱完掠过、光点与光丝）、五个招式（穿针 / 环 / 卷起 / 立起 / 星座）与明确不做的、编舞规则（重复句、段落识别会漏时的兜底、预算、短句下限）与两首真实歌的试排、隧道壁封面空间、技术方案（WebGL2、字形贴图、逐字层只调用不改、隐藏开关、回退）、四步验收。`CONTEXT_SNAPSHOT.md` 穿行一节记下第二版与分工（歌单整合交给 Gemini 在短命工作树做）。

**验证**：文档改动，代码未动。

## #289 — 2026-11-26 — 清理 travel-4neon 工作树与分支，「聆听时的舞台」正式搬入设置 › 聆听

**背景**：用户验收后正式确定保留穿行（#287），批准清理遗留的 Gemini 短命工作树 `../travel-4neon/nebula` 与分支 `travel-4neon`，并将「聆听时的舞台（漫游歌词 / 版面 / 穿行）」正式搬进「设置 › 聆听」，作为进入穿行补全与优化阶段前的收口准备。

**改动点**
- 工作区与分支清理：核对 `travel-4neon` 无未提交改动后移除工作树、临时目录及本地分支 `travel-4neon`，`git worktree list` 恢复单一目录单主线 `main`。
- `src/components/AccountDock.tsx` & `src/components/dock/right-panel.css`：在「设置 › 聆听」最上方（在「星云怎么让开」之前）新增「聆听时的舞台」三张动态预览块（`StageScene`：漫游歌词 / 版面 / 穿行，选中或悬停 4.2s 循环示范，`data-stage-tile`）；将「星云怎么让开」包入联动 `dimmable` 容器（`data-listen-away`），选版面或穿行时自动变淡不可点且标题旁提示 `· 仅漫游歌词`。
- `src/lib/space/lab.ts` & `src/components/SpaceLabPanel.tsx`：舞台实验室保留「聆听时的舞台」快捷切换，更新注释与底栏说明为「排法和聆听舞台也可以在「设置」里换」。
- `scripts/qa.cjs`：设置面板检查新增 `[data-stage-tile]` 数量验证及切换穿行 / 版面 / 漫游歌词时 `[data-listen-away]` 联动与还原断言。
- 文档同步：`NEBULA_UI_SYSTEM.md` §7.1b 与 §9.5、`CONTEXT_SNAPSHOT.md`、`TRAVEL_HANDOFF.md` 同步更新入口与单主线状态。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm build; pnpm qa` 全绿（`tsc`、`vite build`、`check-arch`、`ui-playback-regression`、`sections-regression`、`qa.cjs` 含新增设置联动检查，0 控制台错误）。

**遗留与风险**：穿行本身的进出转场、与听音空间双向一镜到底、间奏/加载三点、缩放重排与小曲库/观感微调将在与用户进一步讨论后进入后续步骤实现。

## #288 — 2026-11-26 — 结窗口交接：穿行整合版待验收、快照与索引

**改动点**（只改文档）：`CONTEXT_SNAPSHOT.md` 当前状态改写——穿行（#287）单列一节（来历、用户拍板、验收要看什么、过关 / 不过关各自的下一步、看录屏的方法），待拍板加穿行验收与 Gemini 的 `travel-4neon` 工作树去留，更正 #287 里「两个工作树已清理」的错误（Gemini 那个还在），代码地图补穿行，留意项记 #287 合入后一次未定位的 QA 偶发红；`docs/README.md` 更新 TRAVEL_HANDOFF 的说明。

**验证**：文档改动，代码同 #287（build、qa 全绿）。

## #287 — 2026-11-26 — 穿行（聆听时的舞台第三项）：两份初版比较后的整合版落地

**背景**：用户怀疑穿行是否有必要做，决定先做初版看实物。两个模型从同一个 main（#286）各开短命工作树、按同一套标准（只用淡入淡出进出；验证真实封面下是「星云」还是「屏保」、慢镜头听久了累不累；不改现有舞台代码）各做一份。用户录屏比较（绿色同一首、蓝色两边不是同一首）后指出：A（Claude）镜头「一脚油门一脚刹车」、纵深浅，但颜色氛围更浓；B（Gemini）「快速穿梭」、纵深更深、封面更稀、颜色偏弱。用户要求集两家之长整合为一个版本直接落地 main。比较过程与取舍见 `TRAVEL_HANDOFF.md` §8。

**改动点**
- 新增 `src/components/TravelStage.tsx` + `travel-stage.css` + `travel/route.ts`（路线、镜头、颜色旅程、按色相摆封面，纯计算）+ `travel/covers.ts`（封面大图缓存，载入时一次性柔化）。画布画背景与封面（透视投影、只画视野里的），歌词用 DOM、同一套逐字层（`words.ts` 只调用不改）。
- 镜头重做：目标轨迹（每句从离它 1250 靠近到 1000，换句跨到下一句，有空档在空档里匀速走完）+ σ 0.42s 高斯平滑。1495 首真实时间轴：顿挫（最大加加速度）2.7 万，A 49 万、B 1700 万；一句周期内最低速 / 最高速 0.12（A 0.02、B 0.03，0 = 停下再走）；换句最快速度每首中位 941（A 704、B 4515）。
- 纵深取 B 的方向（句间距 900，下一句约 0.58 倍；A 0.65、B 0.53）；画面中心走廊取 B（中心封面压淡 .24 → 外圈 .76）；颜色取 A（全曲库按色相分桶严格挑封面）；密度取中（.018）；歌词焦点取 B（下一句 .58、下下句 .32，唱完的句子迎面放大着飞出）；摆位、译文、封面去重、字后封面压暗、小曲库补偿取 A。
- 入口：舞台实验室（Ctrl+Shift+M）「聆听时的舞台」加第三项「穿行」（`lab.ts`、`SpaceLabPanel.tsx`）；`App.tsx` 挂载。聆听中星云、漫游歌词、前奏歌名随交接进度淡出、完全进入后不绘制（`travel-stage.css` 新增规则，不改旧规则）。
- `LyricsLayer.tsx` 三行：穿行在聆听中接管时，漫游歌词不再每帧请星云刷新、不做和听音空间的一镜到底（否则会从看不见的漫游歌词起飞一份替身）。漫游、版面行为不变。
- `scripts/qa.cjs` 新增「穿行」一项：聆听中出现、星云与漫游歌词让开、画了封面、没唱完的歌词不出画面、帧耗时 p95 < 6ms；打开听音空间时穿行淡出、漫游歌词不起飞；切回后卸掉。
- 文档：`TRAVEL_HANDOFF.md` §7 / §8（两份初版对比、整合取舍、参数、没做的）；`NOTES.md` 补两条（新工作树缺 Electron 本体与产物目录相撞；穿行镜头调法）；`CONTEXT_SNAPSHOT.md` 刷新。

**验证**：`pnpm build`、`pnpm qa`（全部通过，含新增穿行项）。真实数据（用户曲库副本 1454 首、1495 首真实歌词，草稿目录、不进仓库）：无头渲染视野里约 65–75 张封面、每帧 0.3ms 左右、0 报错；录屏同款两首（aespa《Live My Life》、JVKE《this is what winter feels like》）截图：中心干净、焦点单一、绿 / 蓝氛围保留。

**遗留与风险**：动起来的观感待用户桌面验收（换句提速是否够安静、唱一句时 1.27 倍的靠近是否合适、唱完句飞出是否打扰）；小曲库（几十首）「穿过星云」感明显弱，退不退回别的舞台待用户看实物定；没做从星云长出纵深的进出、和听音空间的一镜到底、间奏 / 加载三点、改窗口大小重排路线；入口仍在舞台实验室。

## #286 — 2026-11-26 — 结窗口交接：#284 / #285 验收通过，快照与踩坑

**改动点**（只改文档）：`CONTEXT_SNAPSHOT.md` 记 #284（版面轮换与切分）、#285（歌词重复 / 粘词）用户验收通过，写明已知限制和下一步（穿行）；`NOTES.md` 补两条歌词合并的坑（yrc 里两份逐字、只差标点的对齐）。

**验证**：文档改动；代码同 #285（build、qa、qa:backend 全绿）。

## #285 — 2026-11-26 — 修复歌词同一句显示两遍、英文逐字丢逗号后粘词

**背景**：用户验收 #284 时在 Hide（Seezyn / Juice WRLD，网易云 + AMLL 补全）发现版面和听音空间里「There's love at my front door」「When it gets dark outside」各显示两遍，「souls, but」「demons, I」显示成「soulsbut」「demonsI」。与 #284 无关，源头在歌词数据合并。

**根因**
- 重复：缓存的 yrc 里同一句有两份逐字（网易云自己的 50.28s、AMLL 补的 50.32s）。后端 `mergeWordsByLine` 判断「本行已有本平台逐字」只认 250ms 内的；这首歌网易云普通行比自己的逐字早 1 秒多，被误判成没有，又补了一份。前端 `mergeWordLyrics` 允许一句正文被两份逐字同时认领，于是显示两遍。用户缓存 500 首里 34 首、114 处。
- 粘词：网易云部分逐字把「, 」整个丢了（`souls(…)but`）。`alignWordsToText` 要求逐字拼起来与正文一字不差才照正文还原空格，差一个逗号就整句放弃。27 首、236 句。

**改动点**
- `src/main/services/lyricAlignment.ts`：`hasOwn` 改为本平台正文行与本平台逐字按 `pairRowsToWords` 顺序配对（窗口 `PAIR_WINDOW_MS` 1.2 秒）。
- `src/lib/lyrics.ts`：`mergeWordLyrics` 一句正文只认一份逐字，留时间离正文最近的那份（已缓存的歌立即生效）；`alignWordsToText` 在字母数字一致、只差标点时走 `alignLoose`，照正文还原标点和空格（只处理含拉丁字母的行，只有标点的逐字照样对得上）。
- `scripts/lyric-regression.mjs`：新增 3 项（两份逐字只显示一遍、丢逗号还原、后端不再补第二份）。
- `PLATFORM_MATRIX.md` 对齐方式一条补充。

**验证**：`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿（歌词回归 42/42）。用户缓存副本 500 首修前 / 修后对比：粘词 236 句 → 0；重复由合并造成的全部消失（剩下的相邻同句都是歌里真的连唱、或来源数据自己列了两次）；没有任何一句正文丢失，所有逐字拼起来与正文字母数字一致，没有空词。Hide 34 句 → 32 句，逐字显示与正文一致。

**遗留**：后端修复只影响以后新取的歌词；已缓存的靠前端去重，显示正确，但缓存里的 yrc 仍有两份，直到这首歌重新取词。

## #284 — 2026-11-26 — 版面第 2 步：轮换按第几次副歌递进（整首统筹分配）＋版面专用切分

**背景**：版面真实数据审查的第 2 步。在用户曲库副本 1495 首（英 1073 / 日 271 / 中 90 / 韩 61）上重跑基线，问题仍在：轮换按「这种段落的第几页」计数，第一次副歌就把大胆版式用光（副歌大胆页占比第一次 / 中间 / 最后 77% / 33% / 52%）；冷门版式少见（断层 9%、镂空 8%、套印 17%、滚筒 24%），按各套 fits 量的上限（套印 77%、断层 72%、滚筒约 50%、镂空约 36%）看，是分配造成的，不是放不下。出样张 P 两版（现行与三个方案的统计 + 整首页序对比），用户选「方案三·加强＋轮休」，并批准长歌复用（放宽「大胆版式一首最多一次」）。

**改动点**
- `src/components/lyric-page/pools.ts`：`pickTpl` / `PLAN` / `LOUD` / `NEW_O` 换成整首统筹分配 `planTpls` + 角色 `pageRoles`：先算每页能放哪几套，再按能量曲线从最后一次副歌往前给每段分格（最后一次副歌镂空 / 色场 + 两格高能 + 中能，中间副歌高能 + 中能，第一次副歌中能或有成段重复时滚筒 / 套印，桥段断层 / 斜线，尾声、预副歌、主歌各有候选）；同格内容契合优先（成段重复 → 滚筒 / 套印，末字长音 → 镂空，3–4 句 → 断层）、再冷门优先；任意两套高能不相邻、每段最多一套高能（最后一次副歌三套）；连续经典 > 2 页插静 / 中能；每首轮休一套中能；长歌 14 套用完后静 / 中能可再用一次（离上次 ≥ 8 页、不同段）；识别不出副歌的歌按时间位置当作主歌 → 第一次 → 中间 → 最后一次副歌。开发强制 `nebula.pageTpl` 保留。
- `src/lib/listen/sections.ts`：`analyzeSong` 新增可选第三参数与 `PAGE_SPLIT`（副歌 / 桥段 / 预副歌每页 ≤ 4 句、主歌 / 尾声 ≤ 6 句；副歌后 2.5s 内紧跟的孤句并进副歌；句间无空档时按靠中间 + 句末标点切）。不传选项时行为不变（漫游歌词、主舞台开合照旧）。
- `src/components/LyricPage.tsx`：先建好全部页再一次分配版式；版面传 `PAGE_SPLIT`。
- `scripts/sections-regression.mjs`：新增 3 项（每页句数上限且默认切分不变、副歌尾句、无空档按标点切并与旧行为对照）。
- 规格：`NEBULA_UI_SYSTEM.md` §7.1b「分页」「轮换」两行改写（能量三档、分配顺序、约束、防平、轮休、长歌复用、无副歌起伏、实测数字），新四套「相邻不连大动作」扩为任意两套高能不相邻，回声滚筒条目注明出场位置；`LYRICS_SYSTEM.md`、`ARCHITECTURE.md` 注明版面专用切分；`NOTES.md` 补 Snappy 压缩的 LevelDB 与「调轮换先用模拟器」两条。
- 删除临时交接 `docs/project/PAGE_ROTATION_HANDOFF.md` 与 `docs/project/page-rotation-kit/`（要用时 `git show 490d45a:docs/project/page-rotation-kit/<文件>` 取回），`docs/README.md`、`CONTEXT_SNAPSHOT.md` 去掉引用并刷新状态。

**验证**：`pnpm build`、`pnpm qa` 全绿（含段落回归 12 项、14 套逐套越界 / 压条 / 压页码全 0、控制台 0 错误）。真实渲染（无头 Chrome 驱动构建产物，1495 首、25880 页、0 报错）与样张用的模拟器逐页 100% 一致；实测副歌大胆占比 45% / 53% / 67%，每次副歌平均大胆页 1.05 → 1.10 → 1.77，连续经典页 p90 3（旧 5）、最长 22（旧 81），断层 / 镂空 / 套印 / 滚筒覆盖 47% / 19% / 52% / 36%，大胆页占比 46.8%（旧 36.6%），一句一页 7.1%（旧 9.8%），页数多 12%（每首中位多 2 页）。

**遗留与风险**：镂空（要末字长音）、滚筒（要成段重复）已接近各自上限，再往上要改版式本身；一句一页约 7%，多为两段间奏之间只唱一句，未硬并；约四分之一的歌（主要是长歌）会出现一次静 / 中能复用；待用户桌面验收。

## #283 — 2026-11-26 — 结窗口交接：版面第 2 步临时交接文档、快照与踩坑

**背景**：用户 2026-11-26 桌面验收 #275–#282 全部通过；第 2 步（轮换重排与段落切分）放到新窗口做，要求把本窗口已想好的做法写成临时文档，免得新窗口重新研究、理解走样。

**改动点**（只改文档）
- 新增 `docs/project/PAGE_ROTATION_HANDOFF.md`（临时）：用户诉求、现行轮换与分页机制、840 首真实数据审查结论与数字、建议方案（按「第几次副歌」配额 + 能量分档、冷门版式放宽、副歌 / 桥段每页 ≤ 4 句、副歌尾句边界）、样张建议、复现工具用法、踩坑、验收口径；注明做完删除。
- 新增 `docs/project/page-rotation-kit/`（临时）：审查用的 10 个脚本（提取曲目、匿名补歌词、esbuild 批量切分、无头渲染 stats / shots / audit、分布统计、封面色系、定向挑歌、单首打印）；不含任何用户数据。
- `docs/meta/CONTEXT_SNAPSHOT.md`：当前状态刷新到 #283，#275–#282 记为验收通过，下一步指向临时交接。
- `docs/README.md`：索引临时交接。
- `docs/project/NOTES.md`：已知坑补 5 条（转场替身与副本版式、QA 量字口径、署名行、CRLF、真实数据批量审查做法）。

**验证**：文档改动，代码同 #282（build + qa 全绿）。

## #282 — 2026-11-26 — 修复色场页转场时当前句「浅字透过色块、露出星云」

**背景**：#281 排查时发现、用户要求即修：色场页正在唱那句写进色块的部分，有时显示成原文的浅色，还透出一块星云。

**根因**：不是层级或合成层问题（#281 里关掉 `will-change` 无效）。逐帧读样式发现，那一刻原文当前句和色块副本都是 `opacity: 0`——画面上的是「漫游 → 版面」转场的替身（约 1.1s，每次进入聆听都有）。替身 B 照版面**原文**克隆，是原文的浅色；而色块里的真字是色块那份副本的深墨。替身飞行时版面（连同色块）正在淡入、半透明，所以看着是浅字压在半透明色块上、透出星云；交接走完换成真字时才「啪」地变深。版面 ↔ 听音空间的一镜到底（`flyTransition.ts`）同样有这个问题。

**改动点**
- `LyricPage.tsx`（漫游 ↔ 版面转场）：色场页的替身层在 B 之上多建一层深墨副本 `ctxF`（类名 `lpm-field`），每个字的克隆与 B 一一对应、变换和透明度照抄 B、逐帧同步状态，按色块边线（每帧读色块实际位置，跟着版面进场位移走）用 `clip-path` 裁成色块那一侧。跨在边线上的词一半浅一半深，和落地后的真字逐像素一致。
- `flyTransition.ts`（版面 ↔ 听音空间）：`FlySide` 新增可选 `ink`（色块元素、横竖排、墨色），引擎为带 `ink` 的一侧（起点或终点）多建一份裁剪过的深墨克隆，跟随那一侧；版面的 `pageSide` 在色场页填上 `ink`。
- `lyric-page-tpl-b.css`：色块副本的深墨规则（`.lp-field-on`）扩到 `.lpm-field`，不另写一套。

**验证**：`pnpm build`、`pnpm qa` 全绿（含两项一镜到底落位检查，0 控制台错误）。真实歌（色场页、暖白纸配色）逐帧截转场：修前当前句在色块上是浅字 + 星云，落地才变深；修后飞行途中色块一侧即为深墨、「j」在边线处一半浅一半深，落地前后两帧一致。版面 → 听音空间放慢 6 倍逐帧截图，版面一侧落在色块里的替身为深墨。

**遗留**：听音空间收起飞回色场页的方向，这次实测落到了下一页，没有截到；代码与起飞方向共用同一段（终点侧在 `attach` 里建深墨克隆）。

## #281 — 2026-11-26 — 桌面验收反馈：去掉染色模式的偏白尾韵、色场按墨量分割并铺满窗口、唱片纹轨道线放到两句之间

**背景**：用户桌面验收 #279：满版齐行满意；唱片纹轨道线动画没问题但位置不对；色场分割「一例太少、一例很多」且上下露黑边；另报「染上颜色」模式唱过的字「先变主题色、再短暂变白、又回主题色」。

**改动点**
- **染上颜色的偏白尾韵**（`src/lib/listen/words.ts` 的 `wordColors`）：不是 #278 / #279 改出来的（本轮未碰逐字层），是 #217 修「变成白色」模式时给封面色模式加的对称尾韵（唱完掺最多 55% 白再褪回封面色）。用户看着就是 bug，去掉：封面色模式唱完直接停在封面色，刚唱完的余光只留发光（tailGlow）。同色系不变。听音空间、漫游歌词、版面共用这一层，一起生效。
- **色场分割线**（`bold-b.ts` 的 `fieldEdge`）：原来取「第 k 长那句右端 − 90」，五句长句时只进去一点、两句（一长一短）时短句把线拉到很左、一大半进去。改按墨量：所有句子的字宽（竖排字高）里约 42% 落进色块，二分求线；不同句长分布下进色块的比例一致。
- **色块铺满**：色块向窗口外铺 1600px（分割线一侧不动），窗口不是 16:9 时上下 / 右边不再露黑边（同负形镂空、断层的做法）。
- **唱片纹轨道线位置**（`bold-c.ts`）：原来固定在当前圈往里 58px，下一句的字从里一圈往外长，线正好搭在它字顶上。改成按每句实测字高放在两句正中（有译文时以译文那一圈为当前句下沿），最后一句往里 30。

规格同步改 `NEBULA_UI_SYSTEM.md` §7.2「尾韵」与 §7.1b「真实数据审查修正」里的唱片纹、色场两条（规格随后补提交）。

**验证**：`pnpm build`、`pnpm qa` 全绿（0 控制台错误）。真实歌重拍：英文五句长句 / 两句、中文竖排暖白纸三例色场进色块的比例一致；日文、中文唱片纹轨道线落在两句之间的空隙里。

**遗留与风险**：排查时发现一个 #279 之前就有的色场问题：正在唱的那句写进色块的部分，偶尔显示成原文的浅色并透出一块星云（色块那份副本里当前句没画出来、底下原文透上来；只有原文和副本同时在时出现，关掉合成层提升无效），根因未定，单独跟进。

## #280 — 2026-11-26 — 刷新上下文快照：版面真实数据审查进度与第 2 步待办

**改动点**：`docs/meta/CONTEXT_SNAPSHOT.md` 记下 #278 / #279 待桌面验收、用户「大字可沉到播放条玻璃后」的决定，以及第 2 步（轮换重排与段落切分）的审查结论和做法，供后续窗口接手。只改文档。

**验证**：文档改动，未改代码（代码状态同 #279，build + qa 全绿）。

## #279 — 2026-11-26 — 版面真实数据审查·第 1 步：14 套大胆版式按审查结论逐套修正

**目标**：#278 的审查里用户逐项确认的版式设计问题，一次修完；QA 的播放条 / 页码判定同时上线。规格见 `NEBULA_UI_SYSTEM.md` §7.1b 新增「2026-11-25 真实数据审查修正」一节。

**改动点**（实现分三组，主对话审截图后收口）
- **稿纸 / 唱片纹**（`bold-c.ts`）：稿纸格子跟句数走、整块居中；唱片纹至少 2 句、圆心上移露出唱片标签，轨道线从「隐藏 + 瞬跳」改成半径缓动 + 淡入淡出（用户点名的动态问题）。
- **一词放大 / 书脊 / 满版齐行 / 脚注 / 出血 / 斜线 / 色场**（`bold-a.ts`、`bold-b.ts`、`kit.ts`、`lyric-page-tpl.css`、`lyric-page-tpl-b.css`）：停用词表从 `pools.ts` 挪到 `kit.ts`；一词放大只挑实词、中文大字列收紧；竖排书脊改成贴左整高 + 竖向细线；满版齐行断行后每行按自己的字号撑满（修了短行不满、竖排列比量的高约 100px 压进播放条的 bug）；脚注少句一栏；色场分割线照顾六成句子、色块改 OKLCH（无彩封面用暖白纸、黄色补明度）；各套守住 810 与页码。
- **新四套**（`bold-d.ts`、`bold-e.ts`、`lyric-page-tpl-e.css`）：套印译文进右栏、印色 B 下限；滚筒非当前行压暗；断层 / 套印 / 镂空收越界；滚筒碰到播放条的行归为筒边行（沉到玻璃后，审计豁免）。
- **钩子词歌名优先**（`pools.ts`、`LyricPage.tsx`、`App.tsx`）：`LyricPage` 新增 `title`，`songHook` 先找歌名里在副歌唱到两次以上的词；中文单字只认歌名里的字。
- **QA**（`scripts/qa.cjs`）：逐套版式检查加上 `bar === 0 && no === 0`。

**验证**：`pnpm build`、`pnpm qa` 全绿（十四套中英文 `out = 0`、`clash = 0`、`bar = 0`、`no = 0`，0 控制台错误）。真实数据审计（每套 25 首真实歌，按页最后一句时刻量）：修正前斜线 14 首压播放条、满版齐行 9、书脊 6 + 压页码 8、色场 6、一词放大 4（另出画 3）、稿纸 3、镂空 1；修正后 14 套全部 `out = 0`、`clash ≤ 2`、`bar = 0`、`no = 0`（各组在各自构建上审计，回声滚筒另逐句扫 14 首）。钩子词在 397 首带歌名的真实歌上对比，225 首来自歌名。

**遗留与风险**：
- 满版齐行横排的短行现在也撑满（符合规格「每行撑满同一宽度」，但和用户之前看过的样子略有不同），桌面验收时看一眼。
- 唱片纹轨道线动画只做了逐帧数值采样，截图看不出，桌面验收时看。
- 负形镂空的窗在无头环境画不出跨域封面，用户桌面确认正常。
- 第 2 步（轮换重排与段落切分）未开始，等用户看完本条效果再定。

## #278 — 2026-11-25 — 版面真实数据审查·第 0 步：署名行过滤扩充、转角撞名、QA 量播放条与页码

**背景**：用户要求拿真实歌单审一遍版面全部 14 套大胆版式。主对话用用户本机歌词缓存副本（840 首）+ 会话曲库（397 首带封面）在无头 Chrome 里驱动构建产物，批量跑段落切分与版式分配、按封面色系定向截了 83 张，逐张审查（脚本与截图在当次会话草稿目录，不进仓库）。审查结论里不涉及设计决策的 bug / 数据问题，用户确认「直接修」，即本条。

**改动点**
- **署名行漏网**（`src/lib/lyrics.ts`）：真实 840 首里约 265 首、近 1500 行制作人员信息混进正文（版面第一页、尾声常整页是名单，《旅行的意义》19 页里 8 页）。原规则只认白名单标签紧跟冒号，漏了「弦乐编写 / 混音师 / 音乐监制 / 出品人 / 制作人 Producer：」这类带后缀、中英双语的标签和「Trumpet :」「Recorded at …」。新增：标签以制作类角色词结尾即判署名（中英双语标签只看中文段）、英文标签补乐器与制作词、「Recorded / Mixed / Mastered at …」、只从全曲末尾往前剥的「… recorded by …」；整行只有声部名（「男：」「合：」「Hook：」）的行丢掉（「他轻轻地说：」这类保留）；QQ 译文里的「TME / QQ音乐享有本翻译作品的著作权」去掉。真实 864 首核对：多丢 1727 行、287 首，逐条人工过目全是署名 / 录音 / 版权声明 / 空声部行，正文零误杀（仅两首纯音乐只剩「纯音乐，请欣赏」）。「童声：」「Rap：」「主唱：」与带歌词的声部标记分不开，保留。
- **版式 id 撞名**（`lyric-page/classic.ts`）：经典「右下斜体」和大胆「转角」都叫 `corner`，上一页是经典 corner 时「相邻两页不重复」会把下一页的转角误跳过，统计和 QA 强制也分不清。经典改名 `cornerR`。
- **QA 量字口径**（`LyricPage.tsx` 的 `bounds()`、`scripts/qa.cjs`）：原来只量 1600 × 900 画幅出画与互压，压进播放条、压住页码量不出来（真实审计：斜线 25 首里 14 首、满版齐行 9 首、书脊 6 首 + 压页码 8 首、色场 6 首……）。新增 `bar`（被播放条盖住的字 / 译文数，按 `.bp-shell` 实际矩形）、`no`（压住本页页码）。出血大字、套印两块版、镂空大字、滚筒筒边行有意沉到播放条玻璃后面（用户 2026-11-25 定：像水面倒影），不计。本条只上线测量并写进日志，判红随下一条（各版式修正）一起上线——旧版式在 QA 演示歌上本来就有 `bar` / `no`。
- 回归：`scripts/lyric-regression.mjs` 新增 4 组用例（58 种漏网写法、尾部署名只在末尾判、声部标记与带冒号正文保留、译文版权声明）。

**验证**：`pnpm build`、`pnpm qa` 全绿（0 控制台错误）；`pnpm qa:backend` 全绿（歌词回归 39/39）。

**遗留与风险**：署名过滤在所有歌词界面生效（听音空间、漫游歌词、版面）。审查得出的版式设计问题与轮换、切分问题见下一条与后续。

## #277 — 2026-11-25 — 版面新四套第二批：错版套印、负形镂空（样张 O），新四套全部落地

**目标**：接 #276，按样张 O 落地 11 错版套印、12 负形镂空，新四套全部进入版面轮换，等用户桌面验收。

**改动点**
- 新增 `src/components/lyric-page/bold-e.ts`（`register` 错版套印、`cut` 负形镂空）+ `src/components/lyric-page-tpl-e.css`；规格见 `NEBULA_UI_SYSTEM.md` §7.1b 新增的「第二批」小节。
- 轮换（`pools.ts`）：副歌第二格加错版套印；全曲最后一个副歌页「末句收在长音上 → 负形镂空，否则色场」；尾声第三格加负形镂空；四套都算「大动作」，不和满版齐行 / 出血大字 / 色场 / 彼此排在相邻两页。
- 引擎（`LyricPage.tsx`）：重排时清掉新加的字级类名；`bounds()` 不把错版套印的第二块版算成压字（两块版本来就印在同一处）。
- 替身（`flyTransition.ts` / `LyricPage` 的漫游 ↔ 版面）：排版环境多带一个 `--lp-pc`（印色），替身飞着时就是印色，落地不跳色。
- `scripts/qa.cjs`：逐套版式检查加 `register`、`cut`；占位歌每句最后一个词唱 1.23s（负形镂空要末句收在 1.2s 以上；句距不变）。

**验证**：`pnpm build`、`pnpm qa` 全绿（十四套版式中英文都用上，`out = 0`、`clash = 0`；一镜到底落位 0px；0 控制台错误）。另用样张 O 的占位歌词在无头浏览器里强制两套版式连拍：英文 `So / burn / slow` 两块版套印、中文「等一束光」竖排方块、英文 `glow` 与中文「光」的镂空和刀线都与样张一致；漫游 ↔ 版面替身落位中心误差 0。中途有一次 `pnpm qa` 的「版面（聆听中取代漫游歌词）」项偶发未过（抓帧时交接进度只有 .16，进入聆听晚了；这一页用的是一词放大，不经过新版式代码），重新构建后再跑全绿，未能复现。

**遗留与风险**：
- 只在演示曲库（灰色占位封面、没有真封面图）上看过：错版套印的两块印色、负形镂空窗里的星云和纸色，都要在真实封面上桌面验收（尤其高饱和、黑白、很亮的封面）。
- 负形镂空的窗是页面出现时拍下的静态画面，不跟着星云实时变（规格本来就是「下层截图」）。
- 样张 O 的设计稿在用户本机 `D:\Chrome download\Nebula_版面新四\`（仓库外），规格已转写进 §7.1b。

## #276 — 2026-11-25 — 版面新四套第一批：断层、回声滚筒（样张 O）

**目标**：按用户认可的样张 O 和《版面新四_设计规格》落地新四套版式；用户最喜欢 13 断层、14 回声滚筒，且这两套的字会动、和转场的配合风险最大，先做。11 错版套印、12 负形镂空下一步做。

**改动点**
- 新增 `src/components/lyric-page/bold-d.ts`（`fault` 断层、`drum` 回声滚筒）+ `src/components/lyric-page-tpl-d.css`；`pools.ts` 轮换：桥段 `diag / fault` 按歌轮流，尾声 `drum → groove`，副歌第五格加 `drum`；新四套和满版齐行 / 出血大字 / 色场不排相邻两页。规格见 `NEBULA_UI_SYSTEM.md` §7.1b 新增小节。
- 版式接口（`lyric-page/types.ts`）：`TCtx` 加全曲句子 `song` 与本页起点 `first`（滚筒数遍数、断层与斜线按歌轮流）；`PageHooks` 加 `fly(u)`——字「看上去的位置」与盒子的差和压扁。
- 转场：`flyTransition.ts` 的 `FlySide` 加 `adj`（位移 + 两向压扁），`LsFly` 起落、`probe` 都按它算；`LyricPage` 的漫游 ↔ 版面替身同样认 `fly`，并把版式压暗的行（`.lp-op`）的透明度带进替身起落。
- `LyricPage`：`bounds()` 量字本身（扣掉上色留白），滚到筒边上的行（`data-edge`）不算出画；重排时清掉新版式加在字上的类名；根上加 `--lp-grain`（版式里的色纸也要颗粒）。
- 踩坑：引擎句子的正文（`EngineLine.text`）是逐字单位直接拼起来的，**词间空格和中文全角停顿都没了**；按空格拆句、数短句遍数要用逐字单位的 `sp`，不能用 `text`。
- `scripts/qa.cjs`：逐套版式检查加 `fault`、`drum`；英文占位歌的尾声多唱一遍 `Paper lanterns`（滚筒要本页两遍、全曲四遍以上）。

**验证**：`pnpm build`、`pnpm qa` 全绿（十二套版式中英文 `out = 0`、`clash = 0`，一镜到底落位 0px，0 控制台错误）。另用样张 O 的占位歌词在无头浏览器里强制两套版式连拍对照样张：断层逐次错开、滚筒逐句转动、中文竖排按停顿拆列与回声列都与样张一致；漫游 ↔ 版面替身落位中心误差 0。

**遗留与风险**：11 错版套印、12 负形镂空未做；只用演示曲库的灰封面看过颜色，真实封面（尤其高饱和、黑白）上的断层色纸和滚筒印色需要桌面验收时看；滚筒当前行的长音白光在 300px 大字上比较重，样张里没有，验收时请看是否要关。

## #275 — 2026-11-25 — 修复常驻聆听背景星云穿透交互，以及版面进听音空间后切歌/空档期触发的叠层错位

**目标**：排查并修复用户反馈的两处常驻聆听 / 版面交互缺陷：① 开启「进入后常驻」时仍能在背景上拖拽星云和点击点歌（经对照 `docs/design/NEBULA_UI_SYSTEM.md` §7.1 确认为 Bug，并非设计预期）；② 版面模式点击播放条封面进听音空间，或在听音空间内切歌后，出现版面纸面与歌词叠加压在听音空间歌词栏之上的错误态。

**根因与改动点**
1. **常驻聆听下背景星云可拖拽、缩放与点击点歌**（`src/styles.css`）：
   - 原规则仅给 `.app[data-listen] .music-card` 置为 `pointer-events: none`，遗漏了宿主 `.stage-3d`；在常驻聆听下鼠标事件穿过透明版面直接落到 `.stage-3d` 上，触发 `PanController` 拖拽/滚轮缩放与 `useStage` 外围画布命中点歌。
   - 补上 `.app[data-listen] .stage-3d` 的 `pointer-events: none`，常驻聆听期间仅两侧面板、顶栏、播放条与收起键可交互。
2. **版面与听音空间叠加显示**（`src/components/LyricPage.tsx`）：
   - 此前仅靠 `useEffect` 局部闭包 `flyingOutToLs` 控制 `.lyric-page` 淡出，且仅在 `startLsIn()` 成功配对单句起飞时置 `true`：听音空间内切歌（或新歌词到达/切翻译/切字体）触发 `useEffect` 重跑后 `flyingOutToLs` 重置为 `false`、`k` 维持 `1`，新版面立即以 `opacity: 1`（`z-index: 11`）盖到听音空间歌词栏上；同时在翻页交叉切换、间奏三点、前奏/加载或交接未过半时进入听音空间，因未启动 `lsFly` 同样漏掉淡出。
   - 改由持久化 ref `enteredFromPageRef` 记忆进入路径，并在 `useEffect` 内引入统一遮罩状态 `lsFadeT0`（`lsPrev` 为真直接同步 `opacity: 0`，从有可见度版面打开时无论是否触发一镜到底均于 `330ms` 内淡出到 `0`）；抽出 `syncPageLines()` 供 `tick` 与 `startLsOut` 共用，保证听音空间内切歌后收起仍能准确同步目标页状态并回飞。
3. **自动化回归补齐**（`scripts/qa.cjs`）：
   - `pinCheck` 补充 `.stage-3d` 计算 `pointer-events: none` 及背景拖拽/滚轮零位移断言；
   - 新增 `pageLsLeakCheck` 验证长间奏空档期进入听音空间、听音空间内切歌时 `.lyric-page` 始终保持 `opacity <= 0.001`，以及切歌后收起干净返回常驻版面。

**验证**：`$env:pnpm_config_verify_deps_before_run='false'; pnpm build`（`tsc --noEmit` + `vite build`，641 模块）与 `pnpm qa`（`check-arch`、`ui-playback-regression` 6/6、`sections-regression` 9/9、`qa.cjs` 含新增两项回归，0 控制台错误）全部通过。

**遗留与风险**：无。

## #274 — 2026-11-25 — 清理文档中与现行代码及记录不一致的过时表述

**目标**：新窗口接手后按事实核对仓库文档，刷新与当前代码和现行记录相矛盾或过时的表述（只改文档，未改任何源码）。

**改动点**
- `docs/README.md`：标注 `TRAVEL_HANDOFF.md` 起草来源分支 `fe/next` 已于 `#264` 合回 `main` 并清理。
- `docs/meta/HANDOFF.md`：将环境速查中的「八平台导入契约」更正为「九平台导入契约」（与 `scripts/import-regression.mjs` 一致）。
- `docs/meta/USER_PROFILE.md`：刷新「领域现状速记」为九平台接入、各平台取链兜底及汽水车机协议已落地的现行状态。
- `docs/meta/CONTEXT_SNAPSHOT.md`：补全 Apple Music 小节里「目录搜索已于 `#232` 接入（待订阅登录态核验）」，消除文档内部矛盾。
- `docs/project/PROJECT.md`：补齐 `adapters/` 与 `login/` 的九平台清单、更新 `qa.cjs` 与九平台登录方式及「4.4 测试约定」里的「九平台导入契约」。
- `docs/project/ARCHITECTURE.md`：按 `lyricService.ts` 现状更新专辑页兜底目标（含 Spotify，`#226`），并将歌词缓存版本号由 `schema 4` 更新为现行 `schema 6`（与 `lyricCache.ts` 一致）。
- `docs/project/PLATFORM_MATRIX.md`：更新 Apple Music 逐字 TTML（`#195`）与目录搜索（`#232`）、汽水公开搜索（`#231`）现状，统一将误标的 `#194` 更正为 `#195`，清理已被 `#197/#201` 取代的旧触发条件、更新 `#196/#214` 对齐方式与 `#206` AMLL 搜索覆盖状态。
- `docs/project/NOTES.md`：刷新汽水登录、待办「平台功能缺口」已完成项（`#180–#232`）与现行歌词缓存 `schema=6`。

**验证**：`pnpm build` + `pnpm qa` 全部通过（0 报错）；`git status` 仅包含上述 9 份文档改动，未触碰代码文件与 `.claude/`。

**遗留与风险**：无；代码未变更。

## #273 — 2026-11-25 — 结窗口收尾：刷新上下文快照与本轮踩坑记录

**目标**：本窗口 `#264–#272` 均已验收并合入单主线 `main`，按交接规范在换窗口前把当前现状、用户拍板决策、踩坑经验与已知风险固化进仓库文档。

**改动点**
- `docs/meta/CONTEXT_SNAPSHOT.md`：刷新「当前状态（#273）」，补齐 `#264–#272` 已验收成果（2K 重影与拖拽抖帧修复、外围交互、悬浮透视、漫游/版面/听音空间转场优化与边界修复、切歌取词波浪加载与零闪跳衔接）、用户关键拍板及发布前性能专项说明，移除已过时的编号提示。
- `docs/project/NOTES.md`：在 `## 已知坑` 沉淀 `#267–#272` 新增的 5 条渲染/动画/布局踩坑，并同步修正「舞台卡片的 DOM 成本」小节的过时互斥策略描述。
- `docs/project/CHANGE_LOG.md`：追加本条 `#273` 收尾记录。

**验证**：代码自 `#272` 起无改动，执行 `pnpm build` + `pnpm qa` 全部通过（0 报错）；确认 `git status` 仅修改以上 3 个文档且未触碰原有的 `.claude/`、`words.ts`、`engine.ts`。

**遗留与风险**：下一步「穿行」（见 `docs/project/TRAVEL_HANDOFF.md`）尚未开工；2K 屏高密拖拽性能负载留待发布前性能专项处理；后端 `#223–#233` 部分依赖真实账号的条目仍待验收。

## #272 — 2026-11-25 — 消除切歌取词加载三点切入新歌词瞬间的 1 帧闪动与跳动

**背景**：`#271` 上线后用户实测确认加载动效整体满意，但拿到歌词、三点消失并切入新歌词的那一瞬间会出现一下闪动与位置跳动。

**根因与改动点**
1. `src/components/listen/ListenSpace.tsx`、`src/components/LyricPage.tsx`：原先在浏览器绘制后才执行的 `useEffect` 里设置 `arriving = true`，导致新歌词到达首帧先按满不透明度画出 1 帧、下一帧突然被拉回 `opacity: 0`（听音空间还向下瞬移 `10px`）再淡入形成闪跳；改为 `useLayoutEffect` 在首帧绘制前同步挂上 `.is-arrive`，配合 `onAnimationEnd` 精确撤类与 `animation-fill-mode: backwards`。
2. `src/components/listen/LyricColumn.tsx`：将歌词/设置同步的 `useEffect` 改为 `useLayoutEffect`，并在 `setLyrics()` 后立即同步调用一次 `eng.frame(audioPlayer.position(), ...)`（不改动 `engine.ts` 与 `words.ts`），使新歌词在绘制前即直接落到当前播放句高度，不再先按第 0 句起位再跳句。

**验证**：Playwright 逐帧 `rAF` 采样验证慢取词到达瞬间听音空间 `.ls-lyrics` 与版面 `.lp-frame` 首帧即带 `.is-arrive`、透明度 `0 → 1` 单调平滑递增、当前句直接落位；`pnpm build`、`pnpm qa`（0 报错）、`pnpm build:desktop` 全绿。

## #271 — 2026-11-25 — 移除遗留「纯音乐 · 暂无歌词」误报提示，并增加切歌取词三点呼吸加载与轻柔显现

**背景**：新歌切歌取词尚未返回的那 1–2 秒空档期内，主舞台前奏因只看 `lines.length === 0` 会误显示「纯音乐 · 暂无歌词」随后又闪灭，而听音空间和版面则呈现一段空白。用户拍板删掉该早期遗留提示，并在取词超过 `250ms` 时于听音空间和版面展示与间奏一脉相承的三点循环呼吸动画。

**改动点**
- `src/components/LyricsLayer.tsx` & `src/styles.css`：删掉 `.li-note`（`纯音乐 · 暂无歌词`）节点与样式，前奏居中只保留干净的歌名与歌手信息。
- `src/hooks/lyrics/useLyrics.ts`：新增精确的 `lyricLoading` 状态及 `250ms` 防闪烁延迟；缓存命中、预取命中及手动换歌词（`keepOld = true`）均不亮加载点；请求返回、失败或被新切歌取消时同步清理。
- `src/App.tsx`、`src/components/OverlayStack.tsx`：透传 `lyricLoading` 至 `<ListenSpace>` 与 `<LyricPage>`。
- `src/components/listen/ListenSpace.tsx` & `src/components/listen/listen-space.css`：听音空间 `.ls-col` 左对齐焦点行增加 `.ls-loading` 三点循环波浪呼吸（周期 `1.4s`、相邻错开 `0.18s`，随封面主色）；仅在已展开并实际展示过加载三点后拿到歌词时，为 `.ls-lyrics` 触发一次 `280ms` 轻浮显现（`.is-arrive`，`320ms` 后移除，不破坏 `plus-lighter` 环境透色）。
- `src/components/LyricPage.tsx` & `src/components/lyric-page.css`：版面中心增加 `.lp-loading` 同款三点循环波浪呼吸，并在加载后成页时对 `.lp-frame` 做 `280ms` 轻柔淡入（`.is-arrive`，只动 `opacity` 不触碰居中缩放 `transform`）。

**验证**：Playwright 验证 `1000ms` 慢取词期间前奏无 `.li-note`、`60ms` 快取词零闪烁、慢取词 `120ms` 未显 / `480ms` 双端三点正常呼吸 / 到词后 `.is-arrive` 轻浮并在稳态清理完毕、`errors = []`；`pnpm build`、`pnpm qa`（0 报错）、`pnpm build:desktop` 全绿。

## #270 — 2026-11-25 — 修复无逐字整句一镜到底巨字闪现，并优化漫游 ↔ 版面双向转场性能

**背景**：用户反馈两部分问题：① 汽水歌单等无逐字时间轴的整句歌词（如 `Nobody / No-****ing-body / Nobody`）在版面 ↔ 听音空间一镜到底时，位置对但中途变巨字、落地瞬间闪回真实大小；② 版面模式下从漫游主舞台进出版面的双向转场存在明显掉帧。

**根因与改动点**
1. **无逐字整句（`.ly-whole` / `.lp-whole`）一镜到底尺寸错算**
   - `src/components/listen/lyric-column.css`：给 `.lc-root .ly-main.ly-whole` 增加 `width: fit-content; max-width: 100%;`（保持块级流不影响译文/罗马音），让单行短整句的测量盒贴合真实文字宽度，避免整栏 `760px` 宽把短词 `placeOf()` 算成 `2.4×–4×` 巨字。
   - `src/lib/listen/flyTransition.ts`：新增 `fitWholeCloneBox()`，对可自动折行的整句宿主沿用其 `whiteSpace` 与实测 `width`，防止绝对定位内层折叠成单词竖排或长短不一致。
   - `src/components/lyric-page.css`：为 `.lp-whole` 补 `display: inline-block;`，对齐替身盒行高（消除了 `roam ↔ page` 整句 12px 盒高差）。
2. **版面模式「漫游 ↔ 版面」双向转场掉帧优化**
   - `src/lib/listenMode.ts` & `src/styles.css`：新增稳态标记 `data-lk-full`（`k ≥ 0.98`），过渡期间 `.stage-3d` 仅做轻量亮度/饱和度调节而不逐帧改变 2K `blur()` 半径，落稳后再挂静态 `blur(2.4px)`。
   - `src/hooks/stage/useStage.ts` & `src/components/LyricsLayer.tsx`：版面模式下停止过渡期间对 140 张星云卡片的沉降/散开/退潮重排与 `pokeListenFrame()` 唤醒，避免后台重绘 2K 星层画布。
   - `src/components/LyricPage.tsx`：`startMorph` 与 `stepMorph` 改为严格「先批量读、后批量写」，将每帧 15–30 次强制同步重排压成 1 次，且非波浪/整句跳过 `getComputedStyle(...).transform`。
   - `src/components/listen/fly-transition.css`：去掉 `.lp-morph` 全屏双层 `drop-shadow` 与替身内层重复 `will-change: transform`。

**验证**：Playwright 2K（`2560×1440`）注入纯 LRC 整句歌（含 `Nobody / No-****ing-body` 及长折行句）验证：`inProbe` 最大误差 `0.43px`、`outProbe` `0px`、`roam ↔ page` 过渡无 `blur` 且落位误差 `0px`；`pnpm build`、`pnpm qa`（0 报错）与 `pnpm build:desktop` 全绿。

## #269 — 2026-11-25 — 修复边缘过渡带拖拽跳跃抖帧，并落地画布外围交互与悬浮透视倍率

**背景**：用户确认 `#268` 已消除静止与悬浮时的重影，但高密度缩放拖拽时原过渡圈存在跳跃与抖帧；同时拍板同意落地两项交互改进：① 外围画布卡片补齐静止态手型光标与右键菜单（保持零拖拽开销）；② 悬浮放大保持中心不变、向边缘柔和收敛形成透视感。

**改动点**
- `src/hooks/stage/useStage.ts`、`src/components/MusicCard.tsx`、`src/lib/glassGlow.ts`（修复拖拽跳跃抖帧）：
  - 在 `boundedFrame` 更新 `visibleIds` 的同一帧，立即同步将跌出 `140` 名额的旧 DOM 节点 `visibility` 置为 `hidden`，消除 React 异步卸载前旧卡片停在上一帧坐标与画布同帧双画产生的跳跃感；
  - `MusicCard` 挂载回调即同步打上 `data-pending`（`visibility: hidden`），等待当帧坐标写入及图片就绪后与画布停画在同一次刷新切换；
  - 为 `MAX_MOUNT = 140` 边界增加双向滞回（已挂卡视口裕量 `1.0×`、排序半径优惠 `0.06`），避免卡片在边界来回挂卸抖动；
  - 拖拽启动前调用 `clearProximity()` 仅归位少量处于邻近上浮态的卡片（`--near-z: 26px`），避免带着透视偏移跨越 140 边界时跳回原位。
- `src/hooks/stage/useStage.ts`、`src/hooks/overlays/useOverlays.ts`、`src/App.tsx`（画布外围卡片全交互）：
  - 为星层画布上的外围小封面补齐 `80ms` 节流的静止态手型光标反馈与右键歌曲菜单（拖拽期间 `is-panning / is-grabbing` 直接跳过，零拖拽开销）。
- `src/hooks/stage/useStage.ts`、`src/styles.css`（悬浮透视倍率）：
  - `handleHoverChange` 仅在悬浮切入时按离屏幕中心距离 `u` 计算一次 `--hover-s` 与 `--hover-z`：中心圈（`u ≤ 0.35`）完全维持原放大与 `130px` Z 轴抬起不变，向屏幕外圈平滑收敛至约 `0.70` 下限 / `1.18×` 倍率与 `75px` 抬起高度。

**验证**：Playwright 2K（`2560×1440`）2800 曲验证拖拽跨 140 边界更换 239 张卡过程 `nearStuck = 0`、`leaked = 0`，外围画布卡片静止可出手型光标与完整右键菜单，悬浮透视中心 `0.984 / 130px` vs 外圈 `0.853 / 109px`；`pnpm build`、`pnpm qa`（0 错误）、`pnpm build:desktop` 全绿。

## #268 — 2026-11-25 — 修复 2K 屏中等与最小缩放下主舞台过渡带卡片的双画重影

**背景**：用户实测 2K 屏幕缩放到中等视角及最小时，在 DOM 卡片与画布缩略图过渡带内出现两类重影：① 鼠标 hover 卡片放大时原位残留一张同图重影；② 鼠标附近触发 `glassGlow` 邻近上浮（`--near-z: 26px` 在透视下产生屏幕位移）后，四周卡片都在原位露出静止重影。

**根因**：
1. **双层透明叠加同帧双画**：`useStage.ts` 与 `active.ts` 对尺寸在 `56–72px` 以及超过 `MAX_MOUNT = 140` 边界圈 `uCut - 0.12 ~ uCut` 内的卡片按比例拆分透明度（`domA` 与 `1 - domA`），令底层星层画布（`stars.ts`）与上层 DOM 卡片同时半透明重绘同一张图；一旦 DOM 卡片因 hover 放大或 `--near-z` 上浮离开原位，底层画布静止的缩略图即刻露底成为重影。
2. **宽屏 `MAX_MOUNT = 140` 名额被屏外预挂卡片挤占**：16:9 宽屏下 `useStage.ts` 纯按归一化半径 `u` 截断 140 张，上下视口外预挂区（`padY`）里的不可见卡片排在左右视口内可见卡片前面，导致中等缩放即触及截断圈并在屏幕内画出一整圈双画过渡带。

**改动点**
- `src/lib/space/active.ts` & `src/hooks/stage/useStage.ts`：取消 `domShare(56–72px)` 与 `uCut` 边界圈的半透明交叉双画，改为单张卡片在 `mountedA` 上严格互斥（画布画时 `0`、DOM 画时 `1`），`--card-a` 直接走 `airAlpha(u)`；候选排序改为视口内优先（`inView`），再按离中心由近到远分配 `MAX_MOUNT = 140` 个 DOM 名额，2K 屏幕不再把名额浪费在上下屏外，同时不增加任何 DOM 上限与拖拽每帧开销。
- `src/components/MusicCard.tsx` & `src/styles.css`：取消卡片 `<img>` 的 `loading="lazy"`；仅在封面尚未解码完成时暂挂 `data-pending`（用 `visibility: hidden` 避开 `opacity` 过渡滞后）并继续由画布兜底，解码就绪（`isCoverLoaded` / `onLoad` / `onError`）后于同一渲染帧内同步去掉 `data-pending` 并停止画布绘制，既无双画重影也不闪空白。
- `docs/design/NEBULA_UI_SYSTEM.md`、`docs/meta/CONTEXT_SNAPSHOT.md`：同步 §8.0 画法说明为「同帧互斥归属 + 视口内优先」。

**验证**：Playwright 2K（`2560×1440`）2800 曲在 `0.55` 与 `0.35`（56–72px 原过渡带）实测外圈挂载卡片 hover 与邻近态下底层画布对应坐标透明零重影；`pnpm build`、`pnpm qa`（0 错误）、`pnpm build:desktop` 全绿。

## #267 — 2026-11-25 — 修复版面「色场（field）」进出听音空间色块内深色字提前露出的问题

**背景**：用户实测版面模式 10 套大胆版式时，发现仅「色场（`field`）」版式从听音空间退回版面时，色块内应由飞行替身落位后再接管的深色字提前在色块内显现（其他 9 套版式正常）。

**根因**：
1. `bold-b.ts` 的 `field.finish` 会将每句 `l.el` 深拷贝一份压成深色墨水盖在色块上（`.lp-field-on` 裁切层），每帧通过 `kit.ts` 的 `syncClone(p.from, p.copy)` 同步状态。
2. `LsFly`（`flyTransition.ts`）通过给起飞 / 落点字元设置 `data-flyhide` 属性来隐藏原位字，而 `kit.ts` 的 `syncClone` 只同步了 `style.cssText` 与 `className`，漏掉了 `data-flyhide` 属性，导致原图层已隐藏、但 `.lp-field-on` 色块深色副本仍可见。
3. 非常驻或 `k = 0` 下进入听音空间与 `LsFly` 启停帧若未同步触发当页 `hooks.frame(t)`，也会出现 `.lp-field-on` 同步延迟或退场清理漏帧。

**改动点**
- `src/components/lyric-page/kit.ts`：`syncClone(from, to)` 同步 `data-flyhide` 属性至克隆节点及子节点（不影响 `LyricPage.tsx` 内部给 `morph` 替身使用的局部 `syncClone`）。
- `src/components/LyricPage.tsx`：记录当前 `LsFly` 关联页面 `lsFlyPage`，新增 `endLsFly(t)`；在 `startLsIn` / `startLsOut` 启动、`k === 0` 飞行期间及 `lsFly` 结束或中断时立即同步一次 `lsFlyPage.hooks?.frame?.(t)`，保证 `.lp-field-on` 隐藏与恢复零漏帧、零残留。

**验证**：Playwright 专项验证 `field` 版式双向一镜到底（入 / 出中段 `.lp-field-on` 漏字数为 `0`，结束后 `[data-flyhide]` 残留为 `0`）；`pnpm build`、`pnpm qa:backend`、`pnpm qa`（0 错误）、`pnpm build:desktop` 全绿。

## #266 — 2026-11-25 — 修复漫游歌词模式聆听 ↔ 听音空间双向转场掉帧

**背景**：用户反馈仅在「漫游歌词模式」下从聆听态进出听音空间时双向都存在明显掉帧，而漫游态及版面模式均流畅。

**根因（四处叠加）**：
1. **遮罩背后整片星云每帧被重绘**：`LyricsLayer` 在 `!pageMode && playingNow` 下每帧调用 `pokeListenFrame()`，在常驻聆听（`k = 1`）进出听音空间期间持续驱动 140 张星云卡片 DOM（含 `brightness/saturate` 滤镜）与星层画布在 `.ls-veil` 全屏 `backdrop-filter: blur(16px)` 背后每帧重绘，同时 `roamFly.step` 在同一帧后紧接调用 `getBoundingClientRect()` 强制同步全页样式重算与布局。
2. **非常驻漫游聆听跑 380ms `--lk` 退场动画**：`listenMode.ts` 仅对 `stageMode === 'page'` 在打开听音空间时直落漫游，漫游模式下仍每帧写根元素 `--lk` 触发千张节点样式重算。
3. **根元素 `--sdep / --sopen` 无缓存每帧写**：`LyricsLayer` 每帧向 `document.documentElement.style` 写入字符串，听音空间开合期间也未停写。
4. **30–50+ 个漫游替身单字逐字挂双层 `drop-shadow` + 嵌套合成层**：漫游聆听下三句（`current / next / nextNext`）同时起飞，`fly-transition.css` 对每个 `.lpm-r .u` 单独施加双层 `drop-shadow`（每帧 60–100 次 GPU 模糊）并嵌套两层 `will-change: transform`。

**改动点**
- `src/components/LyricsLayer.tsx`：听音空间打开、飞行中及收起后 650ms 内（`lsBusy`）暂停 `pokeListenFrame()`、聚光灯 DOM 写与根元素 `--sdep / --sopen` 写入，并为 `--sdep / --sopen` 增加变化判定缓存；起飞首帧对非常驻瞬落保底沿用上一帧 `k` 值，确保候选句完整起飞。
- `src/lib/listenMode.ts`：非常驻聆听因听音空间打开退回漫游时对所有舞台模式统一直落（`instant = true`），不再仅限版面模式。
- `src/components/listen/fly-transition.css`：去掉 `.lpm-r .u / .fl-whole` 逐字 `drop-shadow`（`.lp-morph` 层级外羽化保留，`.lp-lsfly` 在 `.ls-veil` 上与 `.lpm-b / .lpm-c` 一致），`.lp-lsfly` 内层单元取消重复 `will-change: transform`。
- `src/lib/listen/flyTransition.ts`：`placeOf()` 仅对可能带独立浮起/缩放的节点（`.is-grad` / `.fl-whole` / `.ly-whole`）读取 `getComputedStyle(el).transform`，候补句跳过无意义样式读取。
- `src/styles.css`：为「退潮（`ebb`）」在听音空间开启期间补上 `:has(.ls-root)` 冻住星云 `blur` 半径。
- `docs/project/NOTES.md`、`docs/meta/CONTEXT_SNAPSHOT.md`：补充漫游聆听 ↔ 听音空间转场性能踩坑与快照记录。

**验证**：`pnpm build`、`pnpm qa:backend`、`pnpm qa`、`pnpm build:desktop` 全绿，漫游聆听 ↔ 听音空间双向 1000 卡片压测落位误差与替身帧耗时达标。

## #265 — 2026-11-25 — 去掉主舞台进听音空间一镜到底起飞延迟，同步大封面 600ms `easeStd`

**背景**：用户反馈在版面漫游态、版面聆听态以及漫游模式下点击播放条封面进入听音空间时，歌词比大封面慢半拍——听音空间已就位才看到原歌词开始飞向目标位，而收起退出时没有延迟。

**根因（三处叠加）**：
1. `launchStageToListenFly`（`src/lib/listen/flyTransition.ts`）先强制空等 `settleMs = 150`ms 再开始配对，配对上首个字后又调用 `rebase(650)` 重置起点时钟，把总时长拖到约 816ms（而大封面 `.ls-hero` 在 `600ms` `easeStd` 下 300ms 时已到位约 92%）；
2. 进入阶段 `LsFly` 使用 `easeInOutCubic`（前 150ms 位移不足 5%），与大封面 / 遮罩使用的 `easeStd`（`cubic-bezier(0.2, 0, 0, 1)`）曲线严重不同步；
3. `LyricColumn.tsx` 挂载后等到首个 `rAF` 才调用 `eng.frame` 落位到当前播放时间，若去掉 150ms 等待，挂载首帧尚未落到真实 `.is-cur`。

**改动点**
- `src/components/listen/LyricColumn.tsx`：挂载建引擎后立即以当前 `audioPlayer.position()` 调用一次 `eng.frame(pos0, playing, performance.now())`，使 `.ls-col` 首帧绘制前即处于真实当前句和精确行坐标（未改动 `engine.ts` 与 `words.ts`）。
- `src/lib/listen/flyTransition.ts`：新增 `easeStd`（同 `ListenSpace.tsx` 的 `cubic-bezier(0.2, 0, 0, 1)` 求解器）作为 `LsFly` 可选缓动参数；进入方向（`launchStageToListenFly`）去掉 `settleMs` 硬等待、`waitMs` 初值与 `rebase()` 重计时，直接按 `600ms` + `easeStd` 立即起飞；`waitOp` 改为按线性进度 `k / 0.55` 淡出，首帧短时补配（`k ≤ 0.08`）保持起始满不透明度不闪降；退场方向保持既有 `700ms` + `easeInOutCubic` 不变。
- `src/components/LyricPage.tsx`、`src/components/LyricsLayer.tsx`：进入听音空间调用统一传 `{ flightMs: 600 }`，去掉 `waitMs: 1200` 与 `settleMs: 150`。
- `docs/design/NEBULA_UI_SYSTEM.md` §7.1b、`docs/meta/CONTEXT_SNAPSHOT.md`：同步 600ms `easeStd` 同步起飞规格与当前状态。

**验证**：`pnpm build`、`pnpm qa:backend`、`pnpm qa`（含 `pageToListen` 与 `stageFlyExtra`）、`pnpm build:desktop` 全绿。

## #264 — 2026-11-25 — 合并 `fe/next` 回 `main`、正式取号（#235–#263）并收敛回单主线工作流

**目标**：按用户批准，将前端并行分支 `fe/next`（32 个提交：段落引擎、漫游歌词随段落起伏、版面模式与样张 N 十套大胆版式、统一双向一镜到底引擎 `flyTransition.ts`、常驻聆听状态机收敛与扩展回归）合回 `main`，正式取号并清理临时工作树，恢复单目录单主线工作流。

**改动点**
- **合并与冲突消解**：合入 `fe/next`（`a1afe96`）到 `main`（`7ceafb4`），代码文件自动无冲突合并；手工合并 `docs/project/CHANGE_LOG.md`、`docs/meta/CONTEXT_SNAPSHOT.md` 并核验 `docs/project/NOTES.md`。
- **正式取号**：`fe/next-1 ~ fe/next-29` 依次正式取号为 `#235–#263`（保留原编号标注以便追溯），位于 `main` 的 `#234` 之上。
- **恢复单主线文档**：更新 `AGENTS.md`、`docs/meta/HANDOFF.md`、`docs/meta/CONTEXT_SNAPSHOT.md`、`docs/project/TRAVEL_HANDOFF.md`（去除并行工作树警告，保留已完成例外的历史记录）；同步更新 `docs/design/NEBULA_UI_SYSTEM.md` §7.1b 表格中的实现路径为 `lib/listen/flyTransition.ts`。

**验证**：`pnpm build`、`pnpm qa:backend`、`pnpm qa`（含 `check:arch`、`qa:ui-playback`、`stageFlyExtra` 与十套版式）、`pnpm build:desktop` 全绿后提交推送，并删除 `../fe/nebula` 工作树与本地 `fe/next` 分支。

## #263（原 fe/next-29）— 2026-11-25 — 用户桌面验收通过并结窗口：同步上下文快照与穿行接手文档

**目标**：用户确认本轮版面精修、统一双向一镜到底与常驻聆听交接桌面验收通过，暂不进入穿行，完成结窗口交接固化。

**改动（只有文档）**
- `docs/meta/CONTEXT_SNAPSHOT.md`：将 `fe/next` 状态更新为「全部桌面验收通过」，记录本窗口用户拍板的三项核心决策（回退重做、竖排句中词自然拆列、出血钩子词分级无重复跳过）及待拍板项。
- `docs/project/TRAVEL_HANDOFF.md`：同步共用转场引擎路径（`src/lib/listen/flyTransition.ts` + `fly-transition.css`，替代已移除的 `lyric-page/toListen.ts`）、常驻聆听 `k = 1` 原地待命约定及 `#233` 已同步说明，免除下一窗口接手穿行时的过期引用误导。

**验证**：`pnpm build`、`pnpm check:arch`、`pnpm qa`、`pnpm qa:backend` 全绿，工作区无未提交改动与调试残留。

## #262（原 fe/next-28）— 2026-11-24 — 结项交接：刷新快照、架构与踩坑文档并完成桌面构建收尾核验

**目标**：固化 `fe/next-25 ~ 27` 重构成果与经验教训，刷新上下文快照、架构映射与踩坑记录，完成桌面构建与全套回归收尾检查。

**改动（只有文档）**
- `docs/meta/CONTEXT_SNAPSHOT.md`：刷新 `fe/next` 分支现状（版面精修、出血钩子词分级、统一双向一镜到底引擎、常驻聆听状态机收敛与扩展回归）、代码地图与待拍板项。
- `docs/project/ARCHITECTURE.md`：更新 `lib/listen/` 模块清单（`sections.ts`、`stageBus.ts`、`flyTransition.ts`）与 `useListenMode` 接线职责。
- `docs/project/NOTES.md`：补充四条一镜到底与常驻交接踩坑记录（`.ly-rb` 假名注音文本提取与清洗、保留 `.lyric-caption` 测量盒、非扫光节点实色克隆、常驻聆听拆离听音空间轮询）。

**验证**：`pnpm build:desktop`、`pnpm build`、`pnpm check:arch`、`pnpm qa:backend`、`pnpm qa` 全绿，工作区干净。

## #261（原 fe/next-27）— 2026-11-24 — 收敛常驻聆听交接状态机与主舞台一镜到底自动化回归

**目标**：消除常驻聆听进出听音空间的 DOM 轮询竞态与星云误闪，补齐版面漫游态、底部字幕、日语注音与途中切歌的自动化回归断言。

**改动点**
- **常驻聆听与听音空间状态解耦**（`src/lib/listenMode.ts`、`src/hooks/listen/useListenMode.ts`、`src/App.tsx`）：将听音空间开关从硬阻断（右键菜单、信息弹窗、壁纸、登录、导入）中拆出直传 `ListenDirector` 并同步 `notify()`，不再靠 250ms 轮询 `.ls-root` 猜测首帧与收起尾帧；常驻聆听（`pin = true`）下打开听音空间时底层舞台保持 `k = 1` 原地待命，零根变量 `--lk` 重算，收起后直接飞回常驻版面或常驻漫游歌词，彻底杜绝收起闪一下星云与 Esc 误退常驻。
- **版面漫游态滤镜与收起键让位**（`src/styles.css`）：`:has(.ls-root)` 星云虚化冻住规则补上 `[data-lk]` 限定，版面模式漫游态（`k = 0`）进出听音空间不再误压暗虚化星云；听音空间开合期间隐藏主舞台 `.listen-exit`，首次点击稳定交给 `.ls-exit`。
- **扩展自动化回归**（`scripts/qa.cjs`）：新增 `stageFlyExtra` 四项硬断言——① 版面模式漫游态（`k = 0`）进出听音空间不闪版面、星云 `filter: none`、双向飞入飞回落位 `≤ 1.5px`；② 只开「底部字幕」时起点真实落在屏幕底部（`y > 0.72vh` 且横向自然展开）并双向落位；③ 日语假名注音（`.ly-rb` 嵌在 `.u` 内）匹配成功且克隆零残留副行；④ 飞行途中切歌立即清理 `.lp-lsfly` 与 `[data-flyhide]`。

**验证**：`pnpm build`、`pnpm check:arch`、`pnpm qa` 全绿。

## #260（原 fe/next-26）— 2026-11-24 — 统一主舞台 ↔ 听音空间双向一镜到底引擎与克隆保真修复

**目标**：抽离版面、漫游歌词与底部字幕共用的听音空间转场引擎，消除跨组件重复实现、克隆失色、底部字幕起点归零与切歌残留浮层问题，并修复大封面收起左侧闪影。

**改动点**
- **共用转场引擎与样式**（新增 `src/lib/listen/flyTransition.ts`、`src/components/listen/fly-transition.css`，移除 `lyric-page/toListen.ts`）：统一 `isPageStageActive` 接管判定——版面聆听态（`k > 0.5`）归 `LyricPage`（用独立的 `enteredFromPage` 记忆进入路径，漫游态收起绝不误触发版面闪现），其余漫游/漫游聆听态归 `LyricsLayer`；两端消除重复匹配代码与跨组件 CSS 隐式依赖。
- **CJK 注音与克隆色彩保真**：歌词栏行匹配统一用跳过 `.ly-rb` 假名注音的 `TreeWalker` 纯正文（`WeakMap` 缓存），等 `.is-cur` 就绪并留 150ms 开始滚动后再配对可见句，首字接上后 `rebase(650)`；克隆节点剥离 `.ly-rb/.ly-ro/.ly-tr/.ly-bg`，非扫光句（如歌词栏 `.is-past` 已唱句、整句 `.ly-whole/.fl-whole/.lp-whole`）采样原节点精确实色写入 `--lc-rest`，漫游段落起伏当前句保留 2.8 倍长音缩放。
- **底部字幕真实坐标与生命周期清理**（`LyricsLayer.tsx`、`styles.css`、`App.tsx`）：`.app[data-ls]` 下底部字幕改为子元素 `opacity: 0` 而非 `display: none`，保留真实底部布局盒供起落测量（不可测节点在引擎中丢弃，不再兜底堆到屏幕正中心）；转场调度放在本帧漫游句与字幕更新之后，并在 `LyricsLayer` 卸载/切歌清理中补齐 `roamFly.end()`。
- **听音空间大封面收起无残影**（`ListenSpace.tsx`）：收起动画落地时不提前清空 `transform`，保持到组件卸载，消除左侧大封面槽 1 帧闪影。

**验证**：`pnpm build`、`pnpm check:arch`、`pnpm qa` 全绿。

## #259（原 fe/next-25）— 2026-11-24 — 版面精修、钩子词分级与署名行过滤合入

**目标**：按用户确认的版面视觉参数精修五套版式细节，分级筛选出血大字钩子词，并合入主线 `#233` 的无冒号署名行过滤。

**改动点**
- **全局与色彩细节**（`LyricPage.tsx`、`lyric-page.css`、`lyric-page-tpl-b.css`）：未唱字「先印好」由 16%/18% 提亮至 24%（同步 `GHOST` 常量，避免切入当前句变暗）；出血大字描边提至 26%；色场块内墨色加深（封面色 9% + 近黑，未唱 45%）；句首 0.15s 波浪从 0 淡入，扫光 `--P` 起始偏移随进度收缩，防止斜体左伸字勾提前露色；书脊 / 斜线 / 稿纸 / 唱片纹保持原状。
- **中文竖排「一词放大」**（`lyric-page/bold-a.ts`、`lyric-page-tpl.css`）：整页选唱得最久的非虚词（遍历分词候选，不被同句虚词遮挡），在 `.lp-line.is-vert` 内按 `.lp-seg` 自然拆成「前半列（右）→ 大字列（中）→ 后半列（左）」，所有列按实测宽度等距水平居中、从右往左阅读不断裂，直接复用原句扫光与 `resetPage` 自动还原。
- **单拐点「转角」**（`lyric-page/bold-c.ts`、`lyric-page-tpl-c.css`）：严格只拐第 1 句（第 1 句不可断则跳过，不颠倒唱序）；中文左下旁注列按从右往左排，动态计算与竖排尾巴及底部播放条（`1600×810`）的安全间距；内拐角绘制封面色 L 形细线。
- **出血大字钩子词分级**（`lyric-page/pools.ts`、`lyric-page/kit.ts`）：强词（拉丁去撇号 ≥3 字母非虚词/缩写 ≥3 次；中日韩双字实词 ≥3 次；中文实义汉字 ≥4 次）优先，其次相邻两词短语（≥3 次）；无重复钩子时返回 `null` 跳过出血版式，不拿单次词硬凑；显示词面剥除首尾标点括号。
- **署名行过滤**（`src/lib/lyrics.ts`、`scripts/lyric-regression.mjs`）：同步 `main` `#233` 的「标签 + 空格 + 名字」署名行过滤。

**验证**：`pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿（十套版式英 / 中 `out=0`、`clash=0`，`unitOverlap=0`）。

## #258（原 fe/next-24）— 2026-11-23 — 结项交接：版面收敛，穿行交给下一个窗口

**目标**：用户确认版面部分收敛（「现在很完美了」），本窗口上下文过长，结项；穿行在新窗口做。

**改动（只有文档）**
- 新增 `docs/project/TRAVEL_HANDOFF.md`：穿行的设计真源（样张 M 的路线、镜头、颜色旅程、小曲库补偿等参数）、用户的小曲库顾虑与结论、要沿用的现有模块、初步实现判断、已踩过的性能坑、分支与合并待决事项。
- `docs/meta/CONTEXT_SNAPSHOT.md`：fe/next 小节改写成现状（已完成 / 下一步穿行 / 待用户拍板）。
- `docs/project/NOTES.md`：补六条本轮踩的坑（node 脚本吃反斜杠、替身同步隐藏样式、QA 只量位置、歌词栏淡入时机、按交接进度抓帧的阈值、逐帧改根变量）。
- `docs/README.md`：索引里登记临时交接文档。

**验证**：`pnpm build`、`pnpm qa` 全绿（结项前复跑）。

## #257（原 fe/next-23）— 2026-11-22 — 版面进听音空间的转场掉帧

**用户反馈**：一镜到底效果达到了，但转场时肉眼可见地掉帧严重。

**实测**（headed Chrome、演示星云 1000 张卡片，Chrome 性能追踪看点开听音空间后的 0.9 秒）：替身本身每帧约 2ms；主线程大头是样式重算约 250ms——听音空间一打开，聆听用 0.4s 曲线退回漫游，每帧改根元素的 `--lk`，整棵页面（上千张卡片）每帧重算样式；从版面点开听音空间时一定在聆听中，每次都会碰上。另外版面模式下星云的虚化半径随 `--lk` 每帧变化（整片星云每帧带虚化重画）、替身层带一层铺满全屏的外羽化滤镜、版面根的透明度逐帧变化但没单独成层、替身逐帧读写交错（每个字逼一次重排）。

**改动**
- listenMode：版面模式下因听音空间打开（`.ls-root` 在）而退出聆听时，交接直接落到漫游，不跑曲线。
- styles.css：版面模式下听音空间开着时，星云滤镜冻在聆听时的样子（亮度、饱和度、2.4px 虚化不再随 --lk 变）。
- lyric-page.css：替身层 `.lp-lsfly` 去掉整层外羽化；`.lyric-page` 加 `will-change: opacity`。
- toListen：每帧先集中读（补找终点、量终点、整句透明度按句缓存），再集中写；加每帧耗时统计 `window.__nebulaFlyCost`（开发排查）。
- 规格 §7.1b 那一行补性能约定。

**结果**：样式重算 248ms → 115ms，替身每帧 2ms → 0.6ms，主线程超过 30ms 的长任务从 6 个降到 1 个（36ms，听音空间挂载时的一次样式计算）；剩下的长任务在显卡进程（听音空间遮罩的全屏背景模糊等），从漫游打开听音空间时也一样，是听音空间本身的开销。`pnpm build`、`pnpm qa` 全绿。

## #256（原 fe/next-22）— 2026-11-22 — 一镜到底又不飞了：可见判断改按位置、晚接上不跳

**用户反馈**：不乱飞了，但压根不飞了，两个场景像幻灯片切换一样平滑过渡，没有字飞过去落位。

**原因**：真实速度下听音空间的歌词栏打开后要 300–450ms 才把各句淡入；上一版按句子当时的透明度（≥ .25）判断看不看得见，且只在飞行前 35%（约 230ms）里判断，那时各句还几乎全透明，一句都配不上，全部原地淡出。另外终点那份替身全程乘歌词栏句子的当时透明度，就算配上了半路也几乎看不见。QA 里歌词栏比真实情况更早就绪，所以没拦住。

**改动**
- LyricPage `colVisible`：只按位置判断（3/4 落在 `.ls-col` 里），判断窗口放宽到飞行前 60%。
- LsFly：晚接上终点的字记下接上时的进度和起点那份的透明度，从那一刻、当时的位置起按剩下的时间飞（不跳）；还没接上的字原地慢慢淡；终点句子的透明度只在落地前最后 30% 乘上；浮起权重按每个字自己的进度。
- QA：一镜到底的可见性检查改成「透明度 > .3 且字本身可见」的替身数。
- 规格 §7.1b 同步。

**验证**：真实速度逐帧采样（无头浏览器）：整个飞行过程中替身层一直有 29 个字透明度 1，落地后拆除。`pnpm build`、`pnpm qa` 全绿（inVis 32、off 0、两个方向落位偏差 0）。

## #255（原 fe/next-21）— 2026-11-22 — 一镜到底只飞两边都看得见的句子

**用户反馈**：效果看见了，但有几句乱飞。用户的规则：只对两个场景都显示的句子（公共子集）做转场，其余原地淡出——版面这一页的当前句和之后的句子在听音空间里一定看得见；当前句之前唱完的，听音空间里通常只看得见两句半（折行时更少），只让看得见的落回。反方向同理。

**原因**：原来版面这一页的每一句都去歌词栏里找同文字的句子，不管那句在歌词栏里看不看得见（当前句之前的句子可能已经滚出上边缘、被淡出到几乎透明），替身就飞到画面外或看不见的位置；文字对不上时还会在整栏里找同文字的句子，可能找到很远的一句。

**改动**（LyricPage）
- `colVisible`：歌词栏里一句至少 3/4 落在 `.ls-col` 范围里、且透明度 ≥ .25 才算看得见；`colLinesFor` 只返回看得见的对应句，歌词栏去掉间奏行再按当前句偏移对齐，文字对不上只在前后两句里找。
- 飞进听音空间：歌词栏刚打开时各句还在淡入，飞行前 35% 里每帧重新判断，晚配上的字从当时的位置接上；过了 35% 还没配上的句子原地淡出。飞回版面同样只用看得见的句子。
- 探针 `lsProbe` 多返回 `off`（飞到歌词栏范围外的字数）；LsFly 加 `targets()`。
- QA：一镜到底改测这一页最后一句（前面三句唱完），要求 off = 0。实测：每句带译文时当前句之前歌词栏里只看得见一句，只飞当前句和前一句（17 个字），另两句原地淡出，落位偏差 0。
- 规格 §7.1b 那一行补上公共子集规则。

**验证**：`pnpm build`、`pnpm qa` 全绿。

## #254（原 fe/next-20）— 2026-11-22 — 一镜到底的替身全程不可见：修好

**用户反馈**：从版面点播放条封面进入听音空间，没有一镜到底，中间像两幕无关的黑屏转场。

**原因**：飞行期间要把两边的真字藏起来，用的是行内 `visibility: hidden`；替身每帧把原字的行内样式同步过去（为了同步扫光进度、浮起），连这条隐藏也同步了，替身全程不可见。QA 只量了替身落位、没量可见性，所以没发现。

**改动**
- 真字改用属性 `data-flyhide` 藏（替身只同步行内样式和类名，不同步属性），lyric-page.css 加 `[data-flyhide] { visibility: hidden !important }`。
- 飞进听音空间时，版面本身（译文、装饰、纸面）按飞行进度淡出（前 55% 走完），不等交接曲线慢慢降——原来译文停在原处，看着像残影。
- LsFly 加 `progress`；开发排查用 `window.__nebulaFlySlow`（飞行时长倍数）。
- QA「一镜到底」加一项：飞行中替身里的字是可见的（inVis > 0）；隐藏判断改看 data-flyhide。

**验证**：`pnpm build`、`pnpm qa` 全绿（inVis 64、两个方向落位偏差 0）；放慢 6 倍连拍四帧，看到版面上的字一路缩小、飞进歌词栏对应位置，歌词栏其余句子同时淡入。

## #253（原 fe/next-19）— 2026-11-22 — 版面 ↔ 听音空间一镜到底

**用户要求**：加了常驻聆听后，版面里也能点开听音空间；希望像漫游 → 版面那样，点开时当前画面上的歌词就地转进听音空间的歌词栏，一镜到底。

**改动**
- 新增 `lyric-page/toListen.ts`（LsFly）：每个字两份克隆，起点在起飞那一刻量好、终点每帧重新量，中心 / 视觉字号 / 倾斜插值，.2 → .8 交叉渐变；终点那份乘终点句子的透明度、按需 plus-lighter；飞完拆替身、还原真字。替身层挂 body、z-index 300。
- LyricPage：新 prop `lsOpen`（App 传 nowPlayingOpen）。听音空间打开且版面看得见（交接 > .5）时，当前页逐字飞到歌词栏（650ms，歌词栏刚建好时每帧补找终点，按当前句对齐、同文字就近找）；常驻聆听时收起听音空间，按当前时间那一页从歌词栏飞回（700ms），版面在交接曲线追上之前直接满显。两段期间不做漫游 ↔ 版面转场。探针加 `lsProbe`、`lsLog`。
- listenMode：常驻聆听被阻断条件打断（打开听音空间等）后，阻断一解除就直接回到聆听，不重新计静止时间；Esc / 收起键离开时清掉。
- lyric-page.css：`.lp-lsfly` 固定定位、置顶；歌词栏那份克隆（.lpm-c）不带版面的上色留白。
- QA：新增「版面 ↔ 听音空间一镜到底」——打开常驻聆听，聆听中点开听音空间、量落位、等飞完；点收起、量飞回的落位、确认回到常驻聆听、两边没有残留的隐藏字和替身层。版面转场检查里「同一句 / 其余句子」的淡出阈值改成按抓帧时的交接进度算（原来固定 .12 / .25，抓帧时机不同会偶发不过）。
- 规格 §7.1b 加一行。

**验证**：`pnpm build`、`pnpm qa` 全绿；一镜到底两个方向各 32 个字，落位中心偏差都是 0，收起后回到常驻聆听。飞行途中的观感 QA 截图赶不上（截图本身比 650ms 的飞行慢），待用户实机看。

## #252（原 fe/next-18）— 2026-11-22 — 版面模式聆听时前奏歌名不再和第一页叠在一起

**用户验收发现**：歌曲刚开始、进入前奏时，漫游歌词层居中显示歌名 + 歌手；聆听中版面第一页（从开头就印好）和它叠在一起。

**改动**：styles.css——版面模式下 `.lyrics-intro` 随交接淡出（.92 × (1 − --lk)）。规格 §7.1b 加一行。

**验证**：`pnpm build`、`pnpm qa` 全绿。

**附注**：截图里第一页印的是「演唱 飞行雪绒 / 混音MIXING TLK天翔」这类署名行，属于「标签 + 空格 + 名字」型，main 上 #233 已修（fe/next 分叉早于它），合回 main 后会一起生效。

## #251（原 fe/next-17）— 2026-11-22 — 版面单独的波浪参数、稿纸 / 色场 / 满版齐行细节、常驻聆听

**用户反馈 / 要求**：听音空间和漫游的歌词现在完美，保持不动；版面里歌词又长又是唯一重点，宽波浪变成半句一起起伏——版面单独把波宽在现在基础上减 40%。另外：稿纸里字偏上、加上浮起像顶出格子，英文混入后后面的日文不再居中占格；色场分割线固定在右侧，句子都短时一句也碰不到；满版齐行行距紧，下一句浮起会贴上上一句。新功能：进入聆听后常驻，动鼠标不退出，两侧面板和播放条照常可用，Esc 或左上角收起键离开。

**改动**
- lib/listen/words.ts：waveOf 加可选参数 `widthK`（拉丁歌波宽再乘它，中日韩不受影响）；听音空间、漫游歌词不传，行为不变。
- LyricPage：版面传 `widthK: .6`；排完版按每个字的字号写 `--lfk` = min(1, 52 ÷ 字号)（粗大写再乘 .7），lyric-page.css 里版面和替身的浮起都乘它——大字不再按 em 浮起二十来像素，满版齐行不再贴上上一行。
- 稿纸（bold-c.ts）：横格整行下移 5px；拉丁字母两个一格，整个词占满它那几格、居中、挪回半个字距，后面的方块字回到格子中间；格数、正在唱的格子按「格」计。
- 色场（bold-b.ts）：分割线跟着句子走（横排 150 + 最长句宽 × .6、竖排最长那列的 60%，且至少 90 / 70px 写进色块，再夹在合理范围内）；句子都短时字号放大（横排最多 1.5 倍、竖排 1.4 倍）。
- 常驻聆听：设置 › 聆听 › 细节「进入后常驻」（lyricSettings.listenPin，默认关）。listenMode：常驻时指针 / 点击 / 滚轮 / 按键不退出，Esc 和 `exit()` 离开（别的浮层开着时 Esc 让给它们），只认 App 的阻断条件；根元素 `data-listen-pin`。styles.css：常驻时指针照常、两侧边缘入口照常、播放条不变淡；新增左上角收起键 `.listen-exit`（同听音空间 `.ls-exit`）。
- 替身：`.lp-morph .lpm-u > .u` 字号固定 1em——一词放大的大字（4.2 / 5.9em）在替身层里会再放大一次（替身层带着这一行的类名），这次轮换让中文演示歌第一页落到一词放大才暴露。
- QA：新增「常驻聆听」检查（静止进入后动鼠标、滚轮仍在聆听，指针不是 none，收起键可见可点，点了回到漫游）；转场落位检查把中心偏差（≤1px）和盒子宽高差（≤2px，字号相同、字形不动）分开判，并输出最差那个字的偏差。
- 规格：§7.1 加「常驻聆听」行；§7.1b 加「版面单独的波浪」行，稿纸、色场补细节。

**验证**：`pnpm build`、`pnpm qa` 全绿（常驻聆听、十套版式、两种转场：竖排落在一词放大页中心偏差 0、大字盒子高差 1.5px）。截图看了英文满版齐行、英文 / 中文色场、中文稿纸。日文横格稿纸 QA 里没有日文歌，按代码推演，待用户实机确认。

**说明**：这一轮开头发现 bold-b.ts / bold-c.ts 里有未提交改动，是本会话上一次被中断时留下的（内容就是这一轮的稿纸、色场两项），检查后接着用了，并修了其中一处把字母 s 当空白删掉的正则。

## #250（原 fe/next-16）— 2026-11-22 — 逐字波浪宽度收窄 15%

**用户要求**：峰值提回来之后可以了，把波浪宽度收窄 15% 看看效果。

**改动**：lib/listen/words.ts waveOf 的放宽系数再乘 (1 − .15 × min(1, 4L))：拉丁歌两侧波宽收窄 15%，中日韩（L = 0）不变；峰值不动。规格 §7.2 同步。

**验证**：`pnpm build`、`pnpm qa` 全绿。观感待用户确认。

## #249（原 fe/next-15）— 2026-11-22 — 逐字波浪放宽后把峰值提回来

**用户反馈**：fe/next-14 之后「柔」达到了、顿挫消失，但单个词的起伏被稀释得太小，长句上更明显，第一眼以为只有扫光。

**改动**：lib/listen/words.ts waveOf 的峰值乘 (1 + L)（L 同放宽系数里的拉丁程度，0–1）：英文约 1.6–1.8 倍，中日韩 L = 0 不变。规格 §7.2 补一句。

**验证**：数值（44px、每词 0.8s）——英文短句峰值 3.3px → 5.3px、长句 3.3px → 6.0px，单帧最大跳变仍只有最初的约四分之一（0.73px → 0.19px、0.84px → 0.22px）；中文完全不变。`pnpm build`、`pnpm qa` 全绿。观感待用户确认。

## #248（原 fe/next-14）— 2026-11-22 — 逐字波浪加宽：英文歌不再一个词一个词地浮起

**用户反馈**：听音空间那边是看了版面之后的心理作用；但英文歌里「单个单词上浮」带来的停顿感和不连贯客观存在（中日韩一个字一个方块、扫得均匀，不明显），希望把波浪加宽，起伏更柔和、范围更大，减少按词划分的颗粒感。

**原因（实测）**：
- 波宽按字号定（唱过一侧 1.7em、未唱一侧 1.05em），拉丁一个词常有 3–4em，波比一个词还窄：同一时刻基本只有当前这个词浮起（平均 1.4 个），相邻两个词高低差可达峰值的 100%。
- 演唱位置 S 只在词身里走，换词那一刻跨过词后的空格瞬移约 .26em：每个词开头波峰跳一下，单帧浮起变化可达峰值的 22%（中文只有 4.7%）。这是「一顿一顿」的主要来源。

**改动**（lib/listen/words.ts，听音空间、漫游歌词、版面共用这一层，三处一起变）
- waveOf：波宽乘放宽系数 X × (1 + .8L)（X = 字与字平均间距 ÷ 1.1 字号，1–4.5；L = (X − 1) ÷ 1.5），未唱一侧再乘 (1 + .35L)；中日韩 X ≈ 1，不变。
- waveOf：前后两个字之间没有停顿时，S 在前一个字的时长里一路走到下一个字的起点（连空格一起走），不再瞬移。
- unitFrame：宽于 1.6 字号的字取左、中、右三处波高的平均作为整体浮起。
- 规格 §7.2「逐字波浪」补这三条。

**验证**：数值对比（同一句，60fps 逐帧）——英文 "I keep your letters folded in my coat"：单帧最大跳变 22% → 3.6%（峰值占比），相邻两个词最大高低差 100% → 64%，同时浮起的词 1.4 → 3.6 个；中文「晚风把旧信吹到窗前」三项完全不变。`pnpm build`、`pnpm qa` 全绿。观感待用户在桌面版确认。

## #247（原 fe/next-13）— 2026-11-22 — 版面慢歌里「一个单词吞一次气口」：扫光按字本身的范围铺

**用户反馈**：版面设计验收通过；但慢歌里版面的逐字扫字一顿一顿，像每个词吞一次气口，听音空间里同一首正常。另问听音空间是不是也被动了。

**原因**：fe/next-5 为了斜体字尾不被切，版面里每个字四周加了一圈上色留白（横排左右各 .2em）再用负边距抵消。扫光渐变铺在含留白的盒子上，波前从盒子左外侧走到右外侧：每个词开头、结尾都有一段时间波前走在空白留白里，字面上没有变化，然后字身一下子扫过去。短词、大字号时这段「空走」占这个词时长的三分之一以上，慢歌里每个词都停一下。fe/next-10 只把波浪的量字位置扣掉了留白，扫光本身没改。听音空间的字没有这圈留白，所以正常。

**改动**
- lyric-page.css：版面（和转场替身的版面那份）的扫光改写 --P：波前行程、羽化宽度都按字本身的范围换算（横排扣左右 .2em，竖排扣上 .12em 下 .16em）；留白里仍有颜色（左边跟已唱、右边跟未唱），斜体伸出的部分照样上色。羽化需要一个数值比例，LyricPage 建字时写 --fn（中日韩 .42、拉丁 .26，同逐字层的 --f）。
- LyricPage：播放时间加上听音空间那样的单调保持（读数比外推值略小时不倒退）。实测真实 MP3 的 currentTime 约每 16ms 更新、没有倒退，这一条只是和听音空间对齐，不是主因。

**排查听音空间**：本分支没有改过听音空间的任何代码（words.ts、engine.ts、LyricColumn、lyric-words.css 自分叉以来未动；新增样式都限定在 .lyric-page / .lp- / .lt- 之下）；打开听音空间时聆听交接退回漫游，版面不在后台跑；用户歌词缓存里 166 首逐字歌的字间空档中位占比 2%，数据本身没有停顿。

**验证**：`pnpm build`、`pnpm qa` 全绿；实测当前句的渐变按新公式计算（p = 1 时已唱色正好到字身右缘）。

## #246（原 fe/next-12）— 2026-11-22 — 版面·样张 N 第二、三步：出血大字、斜线、色场、唱片纹、稿纸、转角；逐套 QA；规格定稿

**目标**：把样张 N 剩下的六套版式做进软件（横排 / 竖排两种变体），并让十套版式都有自动检查。

**改动点**
- `lyric-page/bold-b.ts` + `lyric-page-tpl-b.css`：出血大字（钩子词放到约 660px、出血，描边 + 封面色填色随演唱扫满、唱完 1.2s 淡回；中文竖着出血在左下）、斜线（整组绕同一点转 −12°，按转后的外接框统一缩字号保证不出画幅，封面色细线同角度贯穿；中文竖列同样倾斜）、色场（中文下方横切、横排语言右侧竖切；句子整份克隆进裁到色块的那一层、颜色压成深色，每帧同步扫光进度）。
- `lyric-page/bold-c.ts` + `lyric-page-tpl-c.css`：唱片纹（每个字包一层外壳沿弧线定位旋转、外壳带 data-rot 给转场替身落位，沟槽静态 SVG + 唱片标签 + 跟着当前句走的轨道线；undo 时完全拆回平排）、稿纸（平排本身就按格距排成一字一格，量字和格子对齐；中文竖格、日韩横格，未写的格子渐隐，正在唱的格子垫极淡封面色）、转角（句子在停顿处断成两段，句眼放大，尾巴转 90° 接着写，┓ / ┗ 两句咬合；横排语言也有一套构图）。
- 钩子词（pools.songHook）：中日韩改按 Intl.Segmenter 分词计数（原来按相邻两字计，会挑出「等一」这种半个词），同样次数时落在乐句末尾（停顿或句尾前）的词优先——「等一束光」挑到「光」。
- 探针 `window.__nebulaLyricPage` 加 `pages()`、`force(id)`（强制某套版式后重新建页）、`bounds()`（当前页跑出画幅的字数、不同句子的字互相压住多少像素）。
- QA 新增「版面·十套大胆版式」：英文占位歌之外加一首中文占位歌（原创歌词、逐字时间），十套逐套强制、跳到用了它的页，要求每套至少在一首歌里用上、用上的页没有字出画幅、不同句子的字压住 ≤ 2px；设了 NEBULA_QA_SHOT 时每套各拍一张（截图时临时藏起前面步骤留着的设置面板）。
- 规格 NEBULA_UI_SYSTEM §7.1b：补纸面、十套大胆版式、轮换三行，竖排行和转场行按「按句读向、替身按目标字倾斜落位」更新。

**验证**：`pnpm build`、`pnpm qa` 全绿；十套版式在英文 / 中文两首歌上 out 0、clash 0（稿纸英文、脚注中文按设计不适用）。逐张看了截图（英文 9 套、中文 9 套），构图与样张一致。

**遗留与风险**：QA 的演示封面是近黑色，正在播放的那张卡片透过九成纸面会显出一块暗方块；真实封面压暗后也可能隐约可见，纸面透明度按用户看过的样张保持 .9，用户若觉得碍眼可调到 .93 左右。转场替身落到旋转 / 弧线版式上的精度只经 QA 的两首占位歌验证过（第一页分别是一词放大和书脊之外的经典版式），斜线、唱片纹上的落位还要在桌面版看一下。

## #245（原 fe/next-11）— 2026-11-22 — 版面·样张 N 第一步：版式引擎改造、纸面、第一批四套大胆版式、字体

**目标**：用户定稿样张 N（10 套更大胆、更有平面设计味的版式，背景改「纸面」，所有语言共用一套轮换、只分横竖排），按样张做进软件。这一步先改引擎、加纸面和字体，并做第一批四套。

**改动点**
- 版式挪出 LyricPage.tsx，放到 `src/components/lyric-page/`：`types.ts`（版式接口）、`classic.ts`（样张 M 的经典版式，原样搬过来）、`kit.ts`（分段、撑满、挑词、挪译文等小工具）、`pools.ts`（轮换与钩子词）、`bold-a.ts`（第一批）。
- 大胆版式分两步：`layout` 平排（不旋转、不弯曲）→ 引擎量字 → `finish` 旋转 / 加装饰，可返回逐帧钩子和撤销函数；重排前引擎把页恢复成刚建好的样子（撤销分段、清 .lp-deco、翻译放回原句）。
- 读向从「整首歌」改成「每句 / 每段」：`.lp-line.is-vert`、`.lp-seg-v`（一句跨横竖两截时的竖排那截）；量字按段累计位置，演唱位置跨行、跨列也只往前走；量的时候页上的旋转临时关掉（.is-measuring）。
- 转场替身：版面那份按目标字自己的读向、字体（一句可混两种字号字体，含大小写转换）和倾斜落位；画幅缩放直接取画幅，不再用整句外接框反推（整句旋转时会算错）。
- 轮换（pools.ts）：每种段落一张计划表，稳和险交替；大胆版式一首歌最多一次、相邻两页不重复；色场只给最后一个副歌页。开发 / QA 可用 `localStorage['nebula.pageTpl']` 强制某套。
- 第一批：一词放大（唱得最久的词放大；中日韩按分词扩到所在的词、用粗宋）、书脊（重复或最短那句转 90° 贴左边；中文直接放大成贴右的一整列）、满版齐行（每行撑满同一宽度；中文满栏）、脚注（只在有翻译时；译文排到页脚，按序号对应、随句子亮起）。
- 纸面（.lp-paper）：封面底色 --ebase 压暗、九成不透明，随版面根的透明度（交接进度）升起，压住用户设的背景和沉下去的星云。
- 字体：Inter / Newsreader 本来就是可变字体，声明放开到 100–900 / 200–800（粗大写用 Inter 800，不另带文件）；新增 Newsreader 真斜体两个文件（拉丁 + 拉丁扩展，约 240KB，Google Fonts，SIL OFL 1.1）。

**验证**：`pnpm build`、`pnpm qa` 全绿（版面两种转场 landEnd 0 / 0.02、unitOverlap 0）；NEBULA_QA_SHOT 截图目测英文占位歌前三页依次是一词放大、书脊、满版齐行，和样张一致。

**遗留**：出血大字、斜线、色场、唱片纹、稿纸、转角在后两步；规格 §7.1b 在最后一步按定稿整体更新。

## #244（原 fe/next-10）— 2026-11-22 — 版面逐字波浪的「诡异抖动」：演唱位置在字的交界处倒退

**用户反馈**：fe/next-9（上合成层）之后不一样了，但和听音空间、漫游歌词的完美版还是不一样，仍有一种诡异的抖动。

**原因**：波浪按「正在唱的位置」移动峰顶，这个位置按每个字量出来的范围算。fe/next-5 为了修斜体被切，版面每个字的盒子左右各加了 0.2em 上色留白、再用负边距抵消，相邻两个字的盒子因此互相重叠 0.4em；量位置时按含留白的盒子量，演唱位置每走到下一个字都会先倒退 0.4 个字宽再往前——波浪峰在每个字的交界处来回跳，慢歌里每个字唱得久，就特别显眼。听音空间和漫游歌词的字没有这圈留白，不受影响。

**改动**（`LyricPage` 的 `measureLine`）：按字本身的范围量（扣掉留白），并沿阅读方向用带小数的外接框量（取整的 offsetLeft / offsetWidth 会留下约 1px 重叠），除以画幅缩放换回未缩放像素。QA「版面」一项新增「相邻两个字量出来的范围最多重叠多少」（要求 ≤ 0.5px，探针 `__nebulaLyricPage.overlap`）：修之前竖排约 20px，只扣留白时 1.03px，现在 0。

**验证**：`pnpm build`、`pnpm qa` 全绿；抖动观感待用户桌面验收。

## #243（原 fe/next-9）— 2026-11-22 — 版面慢歌里逐字波浪附近的抖动

**用户反馈**：克隆替身转场通过。新发现：逐字动效在听音空间和漫游歌词都没问题，但版面里慢速时正在唱的字的波浪附近有明显抖动。

**原因**：听音空间和漫游歌词当初改亚像素动画时，正在唱那句的字都上了合成层（`will-change: transform`），版面漏了这一条——字的浮起位移每帧被对齐到整像素，慢歌浮起小、变化慢，就成了一格一格地跳。

**改动**（`lyric-page.css`）：版面正在唱那句的字（含拉丁长音拆开的字母）和转场克隆都上合成层。规格 §7.1b「字的三种状态」补一句。

**验证**：`pnpm build`、`pnpm qa` 全绿；抖动只能目测，待用户桌面验收。

## #242（原 fe/next-8）— 2026-11-22 — 版面转场「克隆替身」：落回版面那一下不再跳动，真正一镜到底

**用户反馈**：前半段已经很好；但最终落回版面的那一瞬间还看得出跳动，不够连贯丝滑；中文竖排同样是最后一下穿帮。

**原因**：第二版的替身是另外画的普通文字，只是尽量模仿两头——行高和上色留白不同（字形在盒子里的上下位置差一点）、版面斜体页替身是正体、正在唱那个字的扫光是近似的、版面的字带波浪浮起而替身没有——最后交叉淡化时两份不完全重合的字叠在一起就露馅了。

**改动**（`LyricPage`、`lyric-page.css`；规格 `NEBULA_UI_SYSTEM.md` §7.1b「转场」改写）
- 每个字两份克隆：漫游那个字的原样复制 + 版面那个字的原样复制，排版环境照抄原字算出来的值，逐帧状态每帧从原字同步；两份沿同一路线飞、途中渐变。
- 落位按「没浮起时的盒子」算：扣掉字自己的波浪浮起 / 长音放大，盒子尺寸用小数实测；起点的倾斜每帧从原句读（交接途中换句时那句正在转出离场）。
- 两份的字形中心始终重合；克隆自己的浮起只在两端保留，渐变那段两份都是平的，不错位重影。
- 交接走完直接换成真字，不再交叉淡化。
- QA：用测量探针把替身推到交接终点 / 起点，和真字逐字比中心与宽高（终点要求 ≤ 1px、起点 ≤ 2.5px）；实测竖排终点 0.15px、横排 0.07px、起点都是 0。

**验证**：`pnpm build`、`pnpm qa` 全绿；飞行中段截图没有重影。真实交接的观感待用户桌面验收。

## #241（原 fe/next-7）— 2026-11-22 — 版面转场改成逐字飞入：两句之间、交接途中换句都接得上，竖排一个个字落进那一列

**用户反馈**：间奏三点没问题。转场在横排英语、日语时还行，但有时没有融入、还是在放大，看不出规律；中文竖排完全不生效。

**原因**：第一版只在「一句正在唱（唱完 0.3s 内）」时接手，而进入聆听是静止几秒后随时发生的，常落在两句之间——这时没有句子可接，用户看到的就是漫游歌词原来的放大、淡出；交接 1.6s 里换了句，接手的句子会突然换人、跳位。竖排时是把整行横排字缩放后叠到一列上再淡出，看不出融入。

**改动**（`LyricPage`、`lyric-page.css`、`LyricsLayer`、`stageBus.pageBus`；规格 `NEBULA_UI_SYSTEM.md` §7.1b「转场」改写）
- 交接一开始抓住「最近开始唱的那一句」（两句之间也算上一句；只显示字幕时从字幕起飞），每个字一个替身，从漫游里那个字的位置飞到版面上对应那个字的位置：中心、字号、倾斜随交接进度插值；竖排时一个个字落进那一列。替身颜色跟着演唱走。飞行期间两边的原句（含离场那一份）和字幕都藏着，最后 10% 替身与版面那句交叉淡化；离开聆听时原路飞回。
- 版面模式下其余漫游句子淡得更快（交接过半多就看不见），交接途中换句时不会和替身同时出现。
- 删掉第一版的整行变形逻辑。
- QA 新增「版面转场·竖排逐字飞入」「版面转场·横排逐字飞入（两句之间进入聆听）」：在交接进度 .35–.75 之间抓一帧，替身字数等于这句的字数、替身可见、被接手那句藏起、其余漫游句子已很淡。

**验证**：`pnpm build`、`pnpm qa` 全绿；截图目测：竖排时横排的字正斜着一个个落向那一列，英文卡在两句之间进入聆听也接上了。真实交接的观感待用户桌面验收。

## #240（原 fe/next-6）— 2026-11-22 — 版面：间奏三点占位

**背景**：用户桌面验收 fe/next-5：「perfect，我很喜欢现在这个效果」。最后一点：版面模式的间奏里画面完全空白，引入听音空间的三点等待占位。

**改动**（`LyricPage`、`lyric-page.css`；规格 `NEBULA_UI_SYSTEM.md` §7.1b「间奏三点」）：≥4s 的间奏里，从上一页淡出之后（唱完 + 1.6s）到下一页提前 2.2s 出现之间，画面正中三个点，大小、逐个亮起、呼吸、收拢都用听音空间 `engine.ts` 的同一套公式；空白不足 1 秒的不出。

**验证**：`pnpm build`、`pnpm qa` 全绿。QA 里那段英文占位歌改为每次都跑（截图仍只在 `NEBULA_QA_SHOT` 时拍），新增判定「版面·间奏三点」：跳到间奏中段，三点出现、至少一点亮起、这时没有页显示；截图目测正中三点、前两点已亮。

## #239（原 fe/next-5）— 2026-11-22 — 版面按用户验收反馈改：字不再被切、翻译接对开关、版式多套轮换、只留页码、当前句飞入转场、纸面颗粒

**用户反馈**（桌面实拍）：斜体 / 字尾被切（I don't need clothes 的 I、Forget that money 的 y、is 的 s）；左上不要写段落名，只留页码；英文歌翻译没作用；版式多做几种、每段重复率低一点；进入聆听时大歌词放大虚化、版面在后面出现，不好看——两幕之间同样是当前这句，能不能让漫游歌词的当前句自然转成版面里的这句；问样张里的纸面颗粒是随手画的还是设计。

**改动**（规格 `NEBULA_UI_SYSTEM.md` §7.1b 同步改写）
- 字被切：逐字扫色（background-clip: text）只画在每个字的盒子里，斜体伸出去的部分没颜色。版面里每个字的盒子四周留白再用负边距抵消；字的位置改为按实际偏移量量，波浪不受留白影响。
- 翻译：fe/next-4 误接了旧的翻译开关（`music-nebula.lyric-translate`，用户那边是关的），改成和听音空间同一个开关 `listen.translation`。
- 版式：横排 12 套（主歌 5、预副歌 2、副歌 4、桥段 2、尾声 2，有共用）、竖排 8 套，按段落第几次出现轮换，和上一页相同时跳到下一套。
- 页眉只留右上页码。
- 转场（`stageBus.pageBus`）：版面每帧给出当前句的屏幕位置；进入 / 离开聆听时，漫游歌词认出同一句就让它飞过去（位置、缩放、转正随交接进度），交接末段和版面那句交叉淡化。竖排版面只能飞到那一列再淡出。版面模式下漫游歌词层固定在卡片之上，换层时不先淡一下。
- 纸面颗粒：样张里是有意加的（印刷纸面的质感），fe/next-4 实现时被我按「克制」去掉了却没说明；这次按样张加回（256px 灰度噪点，透明度 .05）。
- QA：版面检查改为「有页码、没有段落名、有纸面颗粒」；`NEBULA_QA_SHOT` 调试开关额外用一首带翻译的英文占位歌在版面模式下拍主歌 / 预副歌 / 副歌 / 桥段各一张（不参与判定）。

**验证**：`pnpm build`、`pnpm qa` 全绿；英文占位歌各段截图目测：斜体完整、副歌 / 桥段翻译在原文下、第一次副歌阶梯、第三次副歌首句大字、桥段散点。转场只能在真实交接里看，待用户桌面验收。

## #238（原 fe/next-4）— 2026-11-22 — 版面：聆听时的另一种主舞台（样张 M「版面」落地）

> 前端分支 `fe/next`，合回 main 时取号。用户验收漫游歌词升级后说「开始做版面」。

**改动**（规格 `NEBULA_UI_SYSTEM.md` §7.1b）
- 新组件 `LyricPage`（+ `lyric-page.css`）：一个句组一页，按段落种类排版（主歌左栏 + 翻译旁注、预副歌右下斜体、副歌最大逐行错开、桥段留白、尾声居中），中文歌竖排；整页先以浅灰印好，正在唱的字用全软件同一套逐字层扫光，唱过的印成实色；页眉标段落与页码；1600 × 900 逻辑画幅等比缩放，长句整页统一缩字号。
- 舞台实验室加「聆听时的舞台：漫游歌词 / 版面」（`lab.stageMode`，默认漫游歌词，存进实验室设置）。选版面时根元素带 `data-stage-mode="page"`。
- `LyricsLayer`：版面模式下聆听中漫游歌词淡出；星云沉成纸面（压暗倍数随开合、间奏变化，CSS 加虚化、取消退潮的变淡），没有字照亮空间；为避免带虚化的舞台每帧重绘，只在倍数变化时请舞台刷新。
- QA 新增「版面（聆听中取代漫游歌词）」：聆听中版面出现、有页和页眉、正在唱的那句在扫光、漫游歌词透明、星云带虚化；切回后版面卸掉。另加调试开关 `NEBULA_QA_SHOT=目录` 时拍下版面（只给开发目测，不进仓库）。

**验证**：`pnpm build`、`pnpm qa` 全绿；拍下 QA 里的竖排版面目测（右起一列一句、浅灰先印、页眉正常）。QA 演示歌词是同一句反复，英文横排、翻译旁注和各段落版式要在真实歌曲上看，待用户桌面验收。

**遗留**：入口暂在舞台实验室，验收后再决定是否放进「设置 › 聆听」；穿行是下一项。

## #237（原 fe/next-3）— 2026-11-22 — 字身后的光晕改得更自然

**背景**：用户桌面验收漫游歌词升级（fe/next-2）：「其他没问题，都可以」；只有正在唱的字身后那团光，在浅色封面上隐约能看出一圈圆形光晕跟着字走，要更自然。

**原因**：光是 720px 的圆形径向渐变，主色 34% 线性降到 0，浅色背景上衰减末端的边界看得出来。

**改动**（`styles.css` `.fl-light`、`LyricsLayer`）：改成 980 × 600px 的横向椭圆（和一行字相称）；衰减改成近似高斯的六段缓出，降到零之前已经几乎看不见；中心主色 26%，透明度系数 1.3 → 1.6（上限 1），中心亮度和原来相近。规格同步 `NEBULA_UI_SYSTEM.md` §7.1。

**验证**：`pnpm build`、`pnpm qa` 全绿；观感待用户桌面复看。

## #236（原 fe/next-2）— 2026-11-22 — 漫游歌词随段落起伏（样张 M「漫游歌词 · 升级」落地）

> 前端分支 `fe/next`，合回 main 时取号。用户看样张 M 后说「样张我都挺喜欢的，做吧」：三项按顺序做，本条是第一项；版面、穿行是下两项。

**改动**（规格写进 `LYRICS_SYSTEM.md` §7.5、`NEBULA_UI_SYSTEM.md` §7.1「随段落起伏」）
- `LyricsLayer`：用段落引擎（fe/next-1）给每句定段落与句组。大小对比（候句 .56 / .42、透明度 .5 / .3，当前句随开合变大，长音在舞台上放大约 120%）；同段同向（同一个句组同侧进、对侧出，不再垂直入场）；副歌从下往上升起；间奏里候句退开。
- 新增 `lib/listen/stageBus.ts`：歌词层每帧写开合、间奏让位、沉降倍数、光源位置与强度，并在根元素写 `--sdep` / `--sopen`。
- 星云（`useStage` + `styles.css`）：沉降的压暗与下沉随开合、间奏变化（主歌约 .30，最后一次副歌 .64，间奏几乎回到原样）；散开、退潮同样乘倍数；聆听背景亮度随开合；正在唱的字附近的 DOM 卡片提亮（字照亮空间），字身后一团很淡的主色光。
- `listenMode.pokeListenFrame()`：聆听中由歌词层每帧请舞台刷新（交接曲线跑完后舞台不会自己刷新）。
- 舞台实验室（Ctrl+Shift+M）加「漫游歌词随段落起伏」开关，默认开，关掉回到旧样子（对比用）。

**验证**：`pnpm build`、`pnpm qa` 全绿；QA 新增「漫游歌词随段落起伏（开 / 关）」：聆听中根元素有压暗倍数和开合、光层存在，实验室关掉后变量收回、歌词层不再带升级标记。真实歌曲上的观感待用户桌面验收。

**遗留**：字照亮只作用于 DOM 卡片（远处画布小封面不亮）；光源位置没计入歌词层聆听时 3–4% 的放大，偏差很小。QA 里聆听状态下第一下鼠标按下会被「叫回界面」吃掉，测试里改为直接触发按钮。

## #235（原 fe/next-1）— 2026-11-22 — 段落引擎：从歌词推断主歌 / 副歌 / 桥段、间奏与句组

> 前端分支 `fe/next`（短命工作树 `../fe/nebula`）上的提交，合回 main 时按主线日志顶部取号。

**背景**：用户认为聆听模式下主舞台的表现力全压在歌词上，而漫游歌词是一套「空间字幕」，撑不起来。讨论后定的推进顺序：① 先做所有歌词模式共用的段落引擎（本条）；② 做样张 M，在同一首歌上对比漫游歌词现状、漫游歌词升级（段落开合、间奏让位、字照亮空间）、新模式「穿行」「版面」；③ 用户选定后在分支里实现，新模式挂开发者开关。

**改动**（`src/lib/listen/sections.ts`，新模块，还没有接进任何界面，软件行为不变）
- `analyzeSong(lines, duration?)`：只用歌词文字和时间，不分析音频。正文归一化后，相同或只差少数几个字（编辑距离 ≤ 20%）的句子归为一类；找「连续两句以上整段重复」的片段，按句子对应关系连成组，句子最多的组是副歌；只出现在部分副歌块开头的句子算预副歌；其余：第一次副歌前 = 主歌，第二次副歌之后的非重复段 = 桥段，最后一次副歌之后 = 尾声。一个块里连唱两遍副歌会从第二遍的头切开；同一句反复唱的副歌不会被切成一句一段。
- 开合 `lift`：主歌 .2（第二段起 .3）、预副歌 .45、桥段 .55、尾声 .3；副歌从 .75 开到最后一次的 1。找不到副歌时 `confident = false`，全部 .25。
- 间奏：前奏 / 间奏 / 尾奏 ≥ 4 秒（和听音空间间奏三点同一门槛）。
- 句组：段内按空档（≥ max(1.6s, 句间空档中位数 × 2.5)）切开，最多 6 句（超过在内部最大空档处对半切，不切出单句），段内孤句并进相邻句组。
- `stageAt(shape, lines, t)`：某一时刻的开合（进段落提前 0.8s、1.6s 平滑过渡）、间奏让位（唱完 0.6s 后 1.4s 内让出，下一句前 1.2s 收回）、当前段落与句组。

**验证**：真实歌词缓存副本 170 首（6 句以上）：159 首识别出副歌（英 107/110、日 34/39、中 15/18、韩 3/3），副歌占句子数中位 40%；逐句抽查中文、日英混合、英文各一首，主歌 / 副歌 / 桥段 / 尾声都标对。新增 `scripts/sections-regression.mjs`（9 项，挂进 `pnpm qa`）；`pnpm build`、`pnpm qa` 全绿。

**遗留**：没有成段重复的歌（多为日语长叙事歌）只能按句组起伏；没有逐字时间的歌句尾时间不准，间奏判定会偏短。

## #234 — 2026-11-22 — 结项交接：后端补齐轮收尾；记录并行工作树 `fe/next` 的存在

**本轮（2026-11-21～22）做了什么**：按矩阵缺陷清单补后端，从 #223 到 #233 共十一步，全部独立提交并推送，每步 build + qa + qa:backend 全绿。用户已验收 #227（搜歌合并）与 #228（搜歌手多平台 + 头像）；#229–#233 待验收，明细见 `docs/meta/CONTEXT_SNAPSHOT.md` 的「待用户验收」。

**收尾检查结果**：
- `pnpm build` / `pnpm qa`（控制台错误 0）/ `pnpm qa:backend`（含本轮新增的专辑、搜索、内容页三套回归）全绿。
- `git status`：main 干净、与 `origin/main` 齐平；唯一未跟踪的是 `.claude/launch.json`（VS Code 调试配置，非本轮产生，未处理）。
- 无调试残留：探针脚本全程写在仓库外的草稿目录、用完即删；`grep` 确认 `src/` 与 `electron/` 里没有写死的本机路径。
- 无凭据被跟踪：`.gitignore` 覆盖 `cookies.json` / `.env` / `qq-cookie.txt`；`git ls-files` 里只有源码 `cookieStore.ts`。

**发现并记录的现场事实（没有改动它）**：存在第二个工作树 `../fe/nebula`，分支 `fe/next`，领先 main 约 19 个提交（前端歌词版面 / 段落引擎 / 逐字波浪），工作树自身干净、分支未推送。这与 `AGENTS.md`、`HANDOFF.md` 里「只有一个工作目录、一条主线」的约定冲突。处理方式：在三份文档里**如实注明它的存在与「不要动」**，但没有删、没有合并、也没有改掉原来那条约定——是否合回 main 由用户决定。

**文档改动**（按既有体系，不新建平行文档）：
- `docs/meta/CONTEXT_SNAPSHOT.md`：「当前状态」整段改写为现在的样子（明确区分已验收 / 待验收 / 等账号才能确认）；分支段落写入并行工作树；代码地图补搜索合并、署名行过滤两条；待办按现状重排，并标注性能项「用户明确排除」。
- `AGENTS.md`：分支纪律下加「现场例外」说明与「提交前必读 CHANGE_LOG 取号」。
- `docs/meta/HANDOFF.md` §2：工作区拓扑表改成两行（main + fe/next），并写明不要动那个目录。
- `docs/project/NOTES.md`：新增「歌词署名行过滤」与两条踩坑（`progressSmooth` / `z1Words` 偶发失败的判据；改过滤器必须拿真实语料验证误杀率）。

**遗留 / 风险**：
- `fe/next` 与 main 会持续分叉；两边都改 `docs/project/CHANGE_LOG.md` 和 `NEBULA_UI_SYSTEM.md`，合并时容易冲突，需要按编号协调。
- #229（酷我高音质）、#232（Apple Music 搜索）都需要真实登录账号才能确认最终效果，目前只验证了「不会更差」和「未登录不拖慢搜索」。

## #233 — 2026-11-22 — 「标签 + 空格 + 名字」型署名行不再混进歌词（编曲 n-buna）

**背景**：`CONTEXT_SNAPSHOT` 里记着一条 #218 统计时的遗留——日语歌的制作人员行「编曲 n-buna」没被 `filterCreditLines` 过滤，混进了正文。

**查到的真实范围比报告更大**：这类行**没有冒号、标签后面是空格**，原来的两条规则都拦不住：
- `CREDIT_CN` / `CREDIT_EN` 都要求标签后面跟 `:` 或 `：`；
- `CREDIT_BARE` 要求标签后面**紧贴**韩文 / 假名 / 字母（`编曲정준일` 那种），且只在正文开始前才丢弃。

实测被漏掉的不止一条：`编曲 n-buna`、`編曲 n-buna`、`作曲 米津玄師`、`作词 张三`、`Programming Cirkut`、`ギター n-buna`、`producer Rick Rubin`、`混音 李四` —— 八种写法全部保留在歌词里。

**改动**（`lib/lyrics.ts`）：新增 `CREDIT_SPACED`，判定条件是三个一起满足——
1. 行首是制作标签（中日文标签 + 日文片假名乐器名 + 英文常见职位）；
2. 标签后面**有空格再接非空内容**（可带 `:`/`·`/`/` 分隔符）；
3. 整行很短（标签后至多 26 字）。

不做「像不像人名」的猜测，所以正文首句不会中招：`我爱你 中国`（不以标签开头）、`曲终人散`（标签后没有独立词）都原样保留。

**验证**：
- 构造样例：上述 8 种署名写法全部丢弃；`我爱你 中国`、`曲终人散`、`词不达意`、`我和我的祖国`、`走吧 走吧`、`春风十里 不如你`、`鼓浪屿之波`、`爱 是不能忘记的` 8 条正文全部保留。
- **真实数据**：用本机歌词缓存（175 首、9501 行）整体跑一遍，共丢弃 554 行（5.83%）；人工逐条看抽样的 20 行，全部是 `Lyrics by：…`、`作词: …`、`贝斯: …` 这类真署名行，**没有一行是正文**。
- `scripts/lyric-regression.mjs` 33 → 35 项（署名行命中 + 正文不误杀）。
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：真实缓存里只有中英日为主，韩语 / 小语种署名写法覆盖有限，遇到再补标签。

## #232 — 2026-11-21 — Apple Music 接入全网搜索（矩阵缺陷第 4 项）

**背景**：矩阵里 Apple Music「参与搜歌」是 ❌。页面引擎其实早就有目录搜索能力（#195 查歌词时用过 `searchCatalogSongs`），只是没接进全网搜索。

**改动**：
- `applemusicAdapter.searchSongs`：走 `/v1/catalog/{地区}/search`（`types=songs`），结果复用 `mapAppleTrack` 映射（封面走 1000 模板、带 isrc / catalogId / storefront）。
- **未登录直接返回空**：没有 `applemusic` 登录标记时连页面引擎都不碰，避免全网搜索为一条注定失败的请求白等。构造函数把 `_cookies` 改为真正保存 `cookies`（原来参数被丢弃）。
- `LyricService.searchSongs` 的来源列表加入 Apple（适配器内部自己判断登录态）。

**验证**：`scripts/applemusic-regression.mjs` 22 → 23 项：未登录时 `searchSongs` 返回空且**不调用** bridge；登录后走 `/search`、映射出标题 / 歌手 / 平台 / sourceId、封面为 1000 模板。`pnpm build` / `pnpm qa` / `pnpm qa:backend` 全绿。

**遗留**：需要有效 Apple Music 订阅 + 登录态才能实测真实搜索结果（矩阵标 ⚠️ 而非 ✅）。页面引擎白名单已放行 `results.songs.data`，无需改动。

## #231 — 2026-11-21 — 汽水公开搜索修复（矩阵缺陷第 3 项探测中挖出）；本平台评论 / 详情探测结论

**背景**：第 3 项是「汽水 / 波点 / 酷我本平台评论与详情」。探测过程中先挖出一个真 bug，比原目标更值得说。

**① 汽水公开搜索一直是空的（已修）**
`mapPublicTrack` 读 `item.id`，而 volcengine 公开搜索返回的字段是 **`item_id`**；歌手在 `author_info.name`，封面在 `cover_url`。
字段名全错 → 每条都被判成「没有 id」丢掉 → 汽水公开搜索恒定 0 条。这也解释了矩阵里汽水搜索那格为什么长期是「需登录才有结果」。
修完实测：「晴天」5 条、「周杰伦」5 条，带歌手与封面。

**② 本平台评论 / 详情：三家都没找到可用入口（探测结论，如实记录）**
- 酷我：`comment.kuwo.cn/com.s` → `code:600「评论失败」`；`m.kuwo.cn/newh5/singles/songinfoandlrc` → `status:301「音乐查询失败」`；`www.kuwo.cn/api/comment/comments` → 404。
- 波点：`bd-api.kuwo.cn` 的 `/api/comment/*` → 404；`/api/music/info`、`/api/service/music/info` → **402**（要鉴权 / 付费）。
- 汽水：`/luna/pc/comments` **存在**——参数 `item_id` + `group_id=1` 能通过校验（返回 `count` / `cursor` / `has_more` / `prompts`），但用真实 `item_id` 查询 `count` 恒为 0，未登录读不到内容；详情 `/luna/pc/track` 404，可用的是 `/luna/pc/track_v2`（需登录）。

**改动**：`qishuiAdapter.mapPublicTrack` 改为 `item_id ?? id`、`author_info?.name ?? author/artist`、`cover_url ?? cover`，并兼容旧字段名；`index.ts` 导出 `QishuiAdapter` 供回归使用。

**验证**：`scripts/qishui-car-regression.mjs` 24 → 25 项（公开搜索字段名映射 + 旧字段兼容）；真实网络搜索两个关键词各 5 条带封面；`pnpm build` / `pnpm qa` / `pnpm qa:backend` 全绿。

**遗留**：三家本平台评论 / 详情仍未接，矩阵里保持「→ 网易云/QQ 兜底」并写入上面的探测结论；有账号后再推进（汽水 `/luna/pc/comments` 最接近可用，只差登录态）。

## #230 — 2026-11-21 — 汽水登录态核验与过期提示（矩阵缺陷第 2 项）

**背景**：矩阵里汽水「登录有效性核验」和「登录过期提示」两格都是 ⚠️/空白——`getAccount()` 只要 Cookie 里能找到 `uid_v2 / sessionid / uid` 任一字段就**无条件**返回 `loggedIn: true`，从不核验；票据失效后界面会一直装作登录着，直到用户自己发现放不了歌。

**实测（2026-11-21）**：`GET /luna/pc/me` 在无 Cookie 和假 Cookie 下都是 **HTTP 200**，body 形如
`{status_code: 1000016, status_info: {status_msg: '登录状态已失效，请重新登录'}}`，**没有 `my_info`**。
所以判据是「`status_code === 1000016` 且没有 `my_info`」。

**改动**（`login/qishuiLogin.ts`）：
- 新增常量 `QISHUI_AUTH_INVALID_CODE = 1000016` 与 `QISHUI_AUTH_EXPIRED = '汽水登录已过期，请重新登录'`。
- `fetchMeInfo` 识别该状态并返回 `{ expired: true }`；**没有 `my_info` 的其他情况一律返回 null**（以前会把空 body 当成成功，误判成「核验通过」）。
- `getAccount` 按波点同一套语义：明确失效 → `{ loggedIn: false, authStatus: 'expired', error }`；拿到资料 → `authStatus: 'valid'`；**网络异常 → 保持 `loggedIn: true` + `authStatus: 'unknown'`**，不因断网把用户登出。
- 顺手删掉三处只打印前缀、没有内容的 `console.log`（会让日志看起来像有诊断信息）。

**验证**：
- `scripts/qishui-login-regression.mjs` 9 → 10 项：票据失效 → expired、正常 → valid、有 `my_info` 时不因其他 status_code 误判、断网 → unknown 且仍算登录、返回体为空 → unknown。
- 前端不需要按平台改：`useAccounts` 只看 `authStatus === 'expired' | 'missing'` 就会显示「登录已过期」。
- `pnpm build`、`pnpm qa`（控制台错误 0）、`pnpm qa:backend` 全绿。

**遗留**：真实账号长时间闲置后是否也回 1000016（而不是别的码）需实际观察；目前只按实测到的这一个码判定，其他未知码保守按「未知」处理。

## #229 — 2026-11-21 — 酷我按请求档位逐档取链（矩阵缺陷第 1 项）

**背景**：矩阵里酷我是「⚠️ 只接了 128k（登录后高音质未核验）」。原代码写死 `BR_BY_LEVEL = {'128': '128kmp3'}`，也就是说**即使登录了也不可能拿到更高档位**——不是「没验证」，是「根本没问」。

**实测（匿名）**：拿酷我搜索到的真实歌曲测三档——`128kmp3` 给真音频（506 秒那首 7.73MB），`320kmp3` 与 `2000kflac` 一律返回同一段 0.17MB 提示音。所以高音质是被登录态挡住的，接口本身没坏。

**改动**（`kuwoAdapter`）：
- `fetchSongUrl` 改为**从请求的档位开始逐档往下试**（flac → 320 → 128），每档都校验「是不是提示音 + 文件长度够不够（时长 × 码率）」，不过就降一档。这样登录态下能真拿到 320k / flac，拿不到也绝不会因此让能放的歌变放不了。
- `listQualities` 从只有 128k 改为列出「无损 / 较高 320k / 标准 128k」三档。
- 抽出 `requestLevel`（单档取地址），失败语义保持不变（异常 / 非 200 / 非 http(s) 一律 null）。

**验证**：
- 真实网络：可放样本请求 flac / 320 / 128 三种，全部实际落到 `128`（270–449ms）；受限样本三档都返回 null 交给兜底。
- `scripts/kuwo-regression.mjs` 从 17 项扩到 19 项：请求 320k 只有 128k 可放时自动降档（并断言先试 320k 再退 128k）、flac 确实可用时不降档、高档位全失败时按 flac→320k→128k 逐档退到底。
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：登录后能否真拿到 320k / flac 必须用真实账号核验（矩阵已如实标注）。

## #228 — 2026-11-21 — 修搜歌手只剩酷狗一家、歌手没头像

**背景**：用户验收 #227 时截图指出两点——搜「周杰伦」只出现酷狗的歌手（网易云、QQ 一个都没有），而且歌手都没有头像。

**根因（三处，都实测确认过）**：
1. **搜歌手是「谁先完成谁占位」**：`searchArtists` 用 `Promise.all` 各自往同一个数组 push，酷狗最快、一次给十几条，直接把名额填满，网易云（约 1.2 秒）和 QQ 的条目全被 `slice` 截掉。和 #224 修搜歌被快平台挤掉是同一类问题，当时只修了搜歌、漏了搜歌手。
2. **QQ 的歌手搜索接口早已失效**：`soso/client_search_cp?t=1` 现在恒定返回 0 条（`data.singer.list` 为空对象）。单独调用也是 0 条，不是并发问题。
3. **酷狗搜索接口不带头像**：`search/singer` 的原始返回只有 `singername` / `singerid`，头像在另一个接口 `singer/info` 的 `imgurl` 里（带 `{size}` 占位符）。

**改动**：
- `LyricService.searchArtists`：改成与搜歌一致——各家并行取回，结果**按平台交错**（每轮每家一条），仍按 `平台:id` 去重、不做近似同名合并；首轮顺序是「网易云 → QQ → 酷狗」。
- `qqAdapter.searchArtists`：改用 smartbox 联想接口（`splcloud/fcgi-bin/smartbox_new.fcg`），`data.singer.itemlist` 带 `id` / `mid` / `name` / `pic`，头像直接就有。
- `kugouAdapter`：搜歌手后给前 6 位并发补头像（`fillAvatars`，并发 3，取不到留空）；`singer/info` 的 `imgurl` 把 `{size}` 换成 240。
- 前端：歌手那条结果没头像时显示**名字首字**（和账号面板 `nick.slice(0,1)` 同一做法），不再留一个空洞方块；单次搜索名额从「6 首 + 4 位歌手」提到「8 首 + 6 位歌手」，避免三个平台各两条就把列表占满。

**验证**：
- 真实网络：搜「周杰伦」8 位 = 网易云 3（周杰伦 / 周杰伦. / Jay）、QQ 2（周杰伦 / 周杰伦战队）、酷狗 3（周杰伦 / 十分想见周杰伦 / 情敌周杰伦），耗时 1.09 秒；搜「Adele」同样是 3/2/3。
- 头像：网易云与 QQ 全部有头像；酷狗的「周杰伦」「adele」「阿黛尔adele」有头像，而「十分想见周杰伦」「情敌周杰伦」这类账号在酷狗服务器上**本来就没有头像**（`singer/info` 返回空 `imgurl`，不是请求失败），界面显示名字首字。
- 真实 Electron 里跑 IPC 拿到同样的平台分布（不是只在 Node 里对）。
- `scripts/search-regression.mjs` 扩到 18 项（新增：快平台不能挤掉慢平台、首轮按 网易云→QQ→酷狗 轮转、同平台重复 id 去重）。
- `pnpm build`、`pnpm qa`（控制台错误 0）、`pnpm qa:backend` 全绿。

**遗留**：酷狗里名字带关键词的野号（「十分想见周杰伦」「情敌周杰伦」）仍会出现在结果里——按用户「不做近似同名合并、可能是不同的人」的原则保留，只能靠展开后的平台名和头像区分。

## #227 — 2026-11-21 — 搜歌结果按同一录音合并：同一首歌只显示一条，来源收进条目里

**背景**：用户搜「周杰伦」时，列表里同一首歌出现好几遍（只是来源平台不同），看着噪音大。拍板走方案 A——**合并成一条 + 条目内可展开选来源**；歌手一栏明确**不做**近似同名合并（周杰伦 / 周杰伦. / 周杰伦♚ 可能是不同的人）。

**实测到的重复规模**：搜「周杰伦」12 条里 3 组重复（晴天 ×4 = QQ/酷狗/酷我/波点、发如雪 ×2、青花瓷 ×2），一半名额被重复占满。搜「Adele」有 4 组各 5 个来源。

**改动**：
- 新增 `src/main/services/searchGroup.ts`：`groupSearchResults(tracks, limit?)` 按**同一录音**合并，判定复用播放兜底 / 歌词补全同一个 `recordingMatch`（歌名 + 歌手 + 时长 + 版本），不是字符串相等——Live / Remix / 伴奏版不会被并掉。组内按平台偏好排序（`SOURCE_ORDER`），第一位当 `primary`（点整条时默认播的那家）；组序保持搜索结果原本出现的顺序。
- `types.ts` 新增 `SearchSongGroup { primary, sources }`；`LyricService.searchSongs` 返回它。
- **名额按合并后的组数算**：以前交错取用时按 `pageSize` 提前截断，五个平台同一首歌会被截成「3 条重复」；现在先收集全部候选再合并、最后按组截断。
- 前端（`SearchBar.tsx` + `styles.css`）：一条只渲染一行；单来源显示平台名（和歌手行同一写法），多来源显示「N 个来源」角标 + 行尾小箭头。点箭头在**条目下方缩进展开**各平台来源，每行标「默认」并可直接点播。整行（含箭头）是一块底色，展开用侧栏「更多排版」同一套 `grid-template-rows 0fr → 1fr`（0.26s `--ease-std`），箭头转 90°。
- 点具体来源 = 按那家优先播放（沿用现有解析链路，失败才跨平台兜底；真的兜底了，播放条上会显示实际供流平台）。

**验证**：
- 真实网络：搜「周杰伦」8 组（晴天 4 个来源、发如雪 4、青花瓷 3）；「Adele」5 组里有 4 组各 5 个来源；搜「晴天」时周杰伦版合并成 1 条，而舟子 / 蓝心羽 / 关诗敏 / 周杰伦 Live 各自独立。
- 隔离配置启动真实 Electron 截图核对（不碰用户账号）：条目、角标、展开子行的缩进与对齐；点「酷狗音乐」后播放器拿到的是 `source=kugou` + 酷狗哈希（该隔离配置没登录酷狗，取链失败属预期）。
- `scripts/search-regression.mjs` 扩到 15 项（新增：五平台合并成一条且按平台排序、Live 不并、不同歌手不并、时长差得多不并、pageSize 按组算、纯函数一致、歌手近似同名**不合并**）。
- `pnpm build`、`pnpm qa`（控制台错误 0）、`pnpm qa:backend` 全绿。

**遗留**：
- 歌手一栏按用户决定保持原样（近似同名都留着），所以「周杰伦 / 周杰伦. / 周杰伦♚ / 酷狗周杰伦」仍会并列出现。
- 展开的「来源」目前只影响**优先用哪家**，不是硬性锁定：那家取不到链时仍会跨平台兜底（播放条会显示实际平台）。要「只用这家、失败就报错」需要给解析器加开关，未做。

## #226 — 2026-11-21 — Spotify 接入专辑搜索，专辑兜底多一个可直接打开的目标

**背景**：矩阵专辑页那一行，Spotify 写着「⚠️ 有专辑接口没用」。查代码：`spotifyAdapter.fetchAlbumDetail` 其实一直在（走 `/albums/{id}` + `/albums/{id}/tracks`），缺的是 `searchAlbums` —— 没有搜索就无法按「专辑名 + 歌手」把别家的专辑转译到 Spotify，所以它在兜底链路里等于不存在。

**改动**：
- `spotifyAdapter.searchAlbums`（#226）：`/search?q=…&type=album`，映射 id / 名称 / 封面 / 歌手 / 年份 / 曲目数。需要登录令牌（和 `searchSongs` 同一前提），未登录时返回空。
- `LyricService.alternateAlbum`：候选平台从「网易云、QQ」扩为「网易云、QQ、Spotify」，且要求**同时有 `searchAlbums` 和 `fetchAlbumDetail`** 才算目标——只给 id 却打不开详情页的平台不配当兜底目标。

**验证**：`scripts/album-regression.mjs` 加 2 项（Spotify 能当兜底目标；只有 searchAlbums 没有 fetchAlbumDetail 的平台不被选中）→ 16/16；`tsc --noEmit`、`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：Spotify 未登录时这条依然无效（令牌是前提）；未实测登录态下的真实专辑转译。

## #225 — 2026-11-21 — 内容页兜底落实测：评论与歌曲详情在「本平台没有接口」时确实能转别家

**背景**：矩阵「内容页」里评论 / 歌曲详情有 6 个平台写着「→ 同左」「未实测」。链路本身（#163）是通的，但一直没人验证过「本平台压根没有接口」时的表现，也没有回归守住。

**做法**：不靠猜测，用真实网络 + 假适配器两条路各测一遍。
- 真实数据：拿网易云 / QQ 的真实曲目当种子，把 `platform` 改成酷我 / 波点 / 汽水 / Spotify / YouTube Music / Apple Music（这几个在适配器里根本没有评论或详情接口），走完整链路。
- 离线回归：新增 `scripts/content-regression.mjs`（7 项，假适配器），把行为钉死。

**结论（实测）**：
- 评论：转网易云成功，取到 35–50 条，`source.platform` / `fallback: true` 标注正确，耗时 1.0–1.5 秒。
- 歌曲详情：转网易云成功，专辑名 / 歌手 / 制作人员齐全（晴天 6 项、稻香 3 项），来源标注正确，约 1.0–1.1 秒。
- 顺带确认了一条以前没写进文档的行为：**评论翻页沿用第 0 页定下的来源**，不会一页本平台、一页别家。

**改动**：只加回归 `scripts/content-regression.mjs`（7 项：本平台无接口转别家、本平台返回空也转、本平台有数据不转、翻页不换源、两边都空返回 null、详情带制作人员、本平台详情不转），接进 `pnpm qa:backend`；矩阵里这 6 个平台从「未实测」改成实测结论。

**验证**：`node scripts/content-regression.mjs` 7/7；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：真实数据实测用的是网易云 / QQ 曲目改平台名的仿真，不是真的从酷我 / 波点 / 汽水客户端里点的——但被验证的是「本平台无接口时的兜底分支」，与真实点按走同一段代码。

## #224 — 2026-11-21 — 在线搜索补平台：酷狗歌手页 + 酷我 / 波点 / 酷狗搜歌手（矩阵缺陷清单第 7 条）

**背景**：矩阵「在线搜索」里酷我、波点的搜歌写着 ❌，酷狗搜歌手写着 ❌。查下来不是没做接口——酷我、波点**本来就有** `searchSongs`（#207 做兜底时写的），只是没被 `LyricService.searchSongs` 收进来源列表；酷狗则确实没有 `searchArtists`。

**查到的另一个问题**：`searchSongs` 是「谁先返回谁先占位」，酷狗 / 酷我最快（约 130ms），网易云最慢（约 1.2 秒），所以一接进来就出现「搜『周杰伦』6 条全是酷我 + 酷狗」，网易云和 QQ 一条都没有。

**改动**（纯后端 + 前端跳转的一个白名单）：
- `LyricService.searchSongs`：来源加酷我、波点；结果改为**按平台交错**（每轮每家先出 1 条再进下一轮），慢的平台不会被快的挤掉。
- `LyricService.searchArtists`：来源加酷狗。
- `kugouAdapter` 新增四个方法（走 `mobilecdn.kugou.com` 的 v3 接口，**只有 http 通**）：
  - `searchArtists`：`search/singer` → `singername` / `singerid`；
  - `fetchArtistInfo`：`singer/info` → 名字、简介、头像（`imgurl` 里的 `{size}` 换成 240）、`description`；
  - `fetchArtistSongs`：酷狗**没有**公开的「按歌手列全曲」接口（`singer/songs` 一律 Access Denied、`songlist` 也是），用关键词搜歌手名代替并筛掉歌手对不上的；
  - `fetchArtistAlbums`：`singer/album` → 专辑名 / id / 年份 / 曲目数。
- `useOverlays.openArtistFromChip`：酷狗加入「带 id 直接打开歌手页」的白名单（以前一律转译到网易云 / QQ）。

**验证**：
- 新增 `scripts/search-regression.mjs`（8 项，假适配器、离线）并接进 `pnpm qa:backend`：五平台交错、快的不能挤掉慢的、单家抛错不影响其他家、没有该方法的适配器被跳过、去重、`<em>` 清洗、酷狗参与搜歌手。
- 真实网络实测：搜「周杰伦」6 条 = 网易云 2 / QQ 1 / 酷狗 1 / 酷我 1 / 波点 1（交错前是酷狗 3 + 酷我 3）；搜「Adele」同理五家都有。酷狗歌手页三件套：周杰伦（id 3520）资料含 1455 字简介与头像、20 首歌、20 张专辑。
- 汽水、Spotify 的 `searchSongs` 未登录时返回 0 条（都要登录态），本轮未接进搜索链路，矩阵标「需登录」。
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：
- 汽水 / Spotify 的搜歌要等有登录账号时才能验证，未接入。
- 酷狗歌手页的「歌曲」是搜索结果代用，不是完整曲库（接口封锁，见 NOTES）。
- 酷狗歌手页目前没有「查看全部歌曲」（`fetchArtistAllSongs` 未接）。

## #223 — 2026-11-21 — 专辑页跨平台兜底（矩阵缺陷清单第 2 条）

**背景**：矩阵「内容页」里专辑页除了网易云 / QQ 之外全写着「→ 按专辑名搜网易云」，而网易云 / QQ 本平台取失败时（歌下架、接口异常）是空白。用户本轮要求专做后端、按矩阵缺陷清单逐条补齐，这是第 1 步。

**查到的真问题**（不是「没做」，是「做了但不生效」）：
- `resolveAlbumByTitle` 只有网易云一家参与搜索，且「歌手对不上」时把分数乘 0.4、再用 `> 0.4` 过滤——乘完正好 0.4，被整批丢掉。实测搜《范特西》+ 周杰伦**返回 null**，所以从歌曲详情点专辑到别家时长期提示「未找到专辑」。
- QQ 适配器**根本没有专辑搜索**（`searchAlbums` 不存在），所以 QQ 从未参与专辑转译。
- `fetchAlbumDetail` 只问本平台一次，失败即 null，前端就显示「该平台专辑歌曲暂不可用」——没有任何兜底。
- 歌手页点专辑时 `onOpenAlbum(platform, a.id, a.name)` 漏传歌手名，兜底缺少校验线索。

**改动**（只动后端 + 必要的参数透传，交互语义不变）：
- 新增 `src/main/services/albumMatch.ts`：`albumTitleKey`（去括注 / 标点）、`albumArtistHit`（多写法、合作名单子集、频道名后缀都认；空值不算对上）、`rankAlbumCandidates`（专辑名相似度 + 歌手命中 + 年份 ±1 + 曲目数接近 + 平台偏好打分；名字完全对不上的不进结果）。抽成纯函数是为了能离线回归。
- `qqAdapter.searchAlbums`：用 `client_search_cp` 的 **t=8**（实测 t=2 / t=10 都不返回专辑），字段 albumMID / albumName / singerName / publicTime / song_count。
- `LyricService.resolveAlbumByTitle`：网易云 + QQ 并行搜（QQ 用「专辑名 + 歌手」召回更准），交给 `rankAlbumCandidates` 排序；歌手只降权不排除。
- `LyricService.fetchAlbumDetail(platform, albumId, hint?)`：本平台有曲目就直接用（标 `fallback: false`）；取不到或没有该接口时，用「本平台返回的专辑名/歌手」或前端给的 `hint` 转译到网易云 → QQ，最多试 3 个候选，拿到有曲目的那张为止，返回里用 `source` 标来源；歌手对不上、名字只是包含关系的候选不接受，避免串到别人的同名专辑。
- `AlbumDetail` 加 `source`（平台 / id / fallback）；IPC `nebula:album-detail` 接收 `albumName` / `artistName`；preload、`ipcClient` 类型、`AlbumPanel`、`InfoPaneState.albumArtist`、`useOverlays.openAlbum` 一路透传；专辑页头部 meta 追加「来自 X」小字（复用既有的 `sourceLabel`，和歌曲详情同一写法）。

**验证**：
- 新增 `scripts/album-regression.mjs`（14 项，假适配器、离线）并接进 `pnpm qa:backend`：打分排序、歌手多写法、同名不同歌手降权、无详情接口转译、空专辑转译、两边都没有时不编造、不认别人的同名专辑、QQ 顶上、搜索抛错时另一家仍可用。
- 真实网络实测（本机直连，非会员）：6 张专辑走「本平台无详情接口」路径全部兜底成功——范特西/周杰伦（QQ，10 首）、叶惠美/周杰伦（QQ，11 首）、OK Computer/Radiohead（网易云，12 首）、1989/Taylor Swift（网易云，19 首）、海阔天空/Beyond（网易云，10 首）、Lemon/米津玄師（网易云，3 首），耗时 331–1217ms。`resolveAlbumByTitle('范特西','周杰伦')` 由 null 变为 QQ `000I5jJB3blWeN`。
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：
- 专辑页兜底只走网易云 / QQ（这两家能直接开详情）；酷狗、酷我、波点、汽水、Spotify、YouTube Music、Apple Music 的本平台专辑页仍未接（矩阵里这些格子还是「→ 按专辑名搜网易云」）。
- 本平台详情接口「返回空曲目」与「专辑确实没有曲目」无法区分，目前按「空就算取不到」处理去转译。
- 网易云专辑名带括注时（`1989 (Deluxe)`）会优先匹配同名豪华版，未按原专辑的曲目数进一步收敛。

## #222 — 2026-11-21 — 结项交接；修 #220 让后端回归挂掉的一处

**修复**：结项时跑 `pnpm qa:backend` 发现 `player-regression` 失败——#220 在 `AudioPlayer` 构造函数里调用 `window.addEventListener('pagehide')`，而回归脚本的模拟 window 没有这个方法。改为先判断方法存在。#220 当时只跑了前端 `pnpm qa`，漏跑后端回归（播放器回归在 `qa:backend` 里）；坑写进 NOTES。

**文档**：快照刷新到 #221（前端打磨轮 #217–#221 全部验收通过、没有做到一半的事）；ARCHITECTURE 新增 §8「重开后保留的状态」一览；NOTES 新增前端小坑和「不碰用户登录的截图 / 实测方法」；USER_PROFILE / HANDOFF 写明「用户要截图验收时放草稿目录发给用户、不进仓库」和重视新用户第一印象。

**验证**：`pnpm build`、`pnpm qa`、`pnpm qa:backend`、`pnpm check:arch` 全绿。

## #221 — 2026-11-21 — 九个平台的登录页统一文案与版式

**背景**：用户看了 9 个平台未登录页的截图（隔离空配置、桌面端渲染）后要求：步骤列表统一左对齐；扫码类点了按钮再出二维码；汽水整曲授权说明被截断要修；文案风格不统一（QQ 写「登录后自动回到这里」、网易云没有等），全部统一、排版整洁——这是新用户打开软件后做的第一件事。

**统一的版式**（`AccountDock.tsx`、`right-panel.css`）
- 标题下一句话（`platforms.ts` 的 `LOGIN_HOW`）：只说「用什么、在哪里登录」，不带句号。
- 三步说明（新组件 `LoginSteps`）：每个平台都是三步——①点哪个按钮、会打开什么 ②在那边做什么 ③完成后会怎样，每步一句、句号结尾；左对齐（详情页整体居中，以前 `ol` 继承了居中，YouTube / Apple 的步骤因此错位），序号是 18px 圆形小号数字，文字悬挂缩进，`text-wrap: pretty` 避免末行只剩一个字。
- 主按钮在步骤下面；补充说明（Apple 订阅要求、YouTube「不需要输密码」、QQ Cookie 格式）用小一号弱文字 `rp-note` 放在按钮下。
- 状态文字只在有事要说时出现，去掉每页底部的「未登录 xx」（和列表重复）。
- 扫码类（网易云 / 酷狗 / 波点 / 汽水，共用新组件 `ScanFlow`）：没有二维码时只有三步和「显示二维码」，点了才出二维码（不再先摆一块空灰框），按钮变成次要样式的「刷新二维码」，状态写「打开 xx App，用「扫一扫」扫描上面的二维码」。
- 按钮文案统一：显示二维码 / 打开 QQ 音乐登录页 / 打开酷我音乐登录页 / 打开 Apple Music 登录页 / 在浏览器中授权 / 获取登录代码；等待中一律「等待登录…」。QQ 的「粘贴 Cookie 登录」改为次要的「改用 Cookie 登录」。
- YouTube 拿到代码后：三步 + 「复制代码并打开授权页」，手动打开链接、复制链接、重新获取代码合成按钮下一行小字。
- 汽水整曲播放授权（`QishuiCarAuth`）：和登录分开成独立一块 `rp-extra`，细线分隔、小标题「整曲播放」+ 状态小字（可选 / 已授权 / 授权已过期），说明左对齐占满宽度（以前被 `max-width` 和负边距截掉第一个字、按钮压住说明）。

**验证**：隔离空配置启动桌面端重新截 9 个平台 + 网易云出二维码后的页面逐张核对；`pnpm build`、`pnpm qa` 全绿。登录逻辑和接口没动，只改了文案和版式。

## #220 — 2026-11-21 — 重开保留：音量、静音、播放顺序、播放位置、窗口大小与位置

**背景**：用户反馈重开软件后登录、歌单、当前歌都恢复了，但音量、播放顺序每次要重新调；并请主对话自己找还有哪些该持久化而没做的，一并加上。

**盘点**：已经保存的有登录、歌单与当前歌（`music-nebula.session`）、音质、歌词 / 听音空间 / 星云排法 / 背景 / 材质 / 界面开关等设置、手动换歌词。没保存的、这次补上的：
- **音量、静音、播放顺序**（`AudioPlayer`，`music-nebula.player`）：构造时读回，音量变化（`volumechange`）和 `setMode` 时写。恢复会话时若上次是随机播放，恢复出来的那首放在洗牌序第一位（以前 `restore` 只建顺序序列）。
- **播放位置**（`AudioPlayer`，`music-nebula.position`）：播放中每 2 秒、暂停、关窗（`pagehide`）时记下当前这首和位置；重开恢复到同一首时进度条停在那里，第一次点播放从那里接着放（恢复后先拖了进度就从拖到的位置）。开头 3 秒内、离结尾不到 5 秒的不恢复。
- **主窗口大小、位置、是否最大化**（`electron/main.cjs`，userData `window-state.json`）：移动 / 缩放后 0.4 秒和关窗时写；上次位置已不在任何屏幕上（拔副屏、改分辨率）时只沿用大小、系统居中；最小化 / 全屏时不记。

**没做的**：「下一首播放」插队队列、面板开合等一次性状态不保存（重开回到干净的默认）。

**验证**：`pnpm qa` 新增「播放偏好随重开保留」（设音量 0.37、静音、随机 → 刷新后读回一致）；开发预览里手动验证位置恢复（写入上次位置 42.5 秒 → 恢复同一首进度为 42.5、拖到 60 后点播放从 60 秒加载；恢复别的歌为 0）；`pnpm build`、`pnpm qa` 全绿，`electron/main.cjs` 语法检查通过。窗口状态未在桌面实测，请用户验收。

## #219 — 2026-11-21 — 听音空间：长歌名、长专辑行不再越界压到歌词栏

**背景**：用户反馈《Hayya Hayya (Better Together) (Spanish Version)》的歌名和专辑行太长，没有转行，向右越过封面那一栏压到歌词上。

**原因**：封面下的信息区（`.ls-meta`）是网格，默认的 auto 列会被长文字撑宽，里面按钮的 `max-width: 100%` 跟着失效。

**改动**（`listen-space.css`）：列宽锁成 `minmax(0, 1fr)`（等于封面宽 + 24px）；歌名照旧最多两行，专辑行改成最多两行，再长省略；超长无空格的词允许断开；歌手一行省略不变。

**验证**：开发预览里把歌名和专辑行换成用户这首的文字：歌名两行省略、专辑行两行，右边界都停在信息区内（571px，歌词栏从 644px 起）；`pnpm build`、`pnpm qa` 全绿。

## #218 — 2026-11-21 — 长音判定随歌曲字速；日韩多字单位、所有字母、单字母都能触发；超长误判与每句上限

**背景**：用户问长音判定能否优化，认可四个方向后要求先量。用真实歌词缓存副本（113 首带逐字：英 78、日 28、中 5、韩 2；不联网、不碰真实配置）统计旧规则「中日韩单字或 2–7 字母拉丁词唱满 1 秒」：
- 慢歌每首 20 个、快歌 8 个（每分钟 6.0 对 2.5），快歌有 5 首一个没有；
- 日语 6%、韩语 36% 的逐字单位是多字，永远不触发；但多字单位有不少只是来源按词组粗给时间（「振り払ってい」6 字 1.1 秒），不能直接给最后一个字；
- 长于 7 个字母的词唱满 1 秒的有 230 个（"believes" 2.3 秒等），全被排除；单字母 "I" 13 处；
- 原先怀疑的「句尾拖到下一句」不成立（这类句尾字时长中位 1.28 秒，和正常句尾 1.39 秒差不多，是真唱）；真正的误判是少数离谱时长：14–33 秒的都是来源把间奏并进了一个字，4–10 秒的大多是真长音（用户追问「超过 6 秒不算」会不会误拦间奏前的真长音，逐个核对后上限定为 10 秒）。

**改动**（`src/lib/listen/model.ts`）
- `songPace(lines)`：一首歌每个字的中位时长（多字单位按字数摊开；逐字太少时默认 1/3 秒，门槛即 1 秒）。听音空间（`buildEntries`）、星云歌词（`LyricsLayer`）、设置预览（`AccountDock`）都按整首算后传给 `toEngineLine(l, nextStart, pace)`。
- `markEmph` 取代 `isEmph`：门槛 min(1.3, max(0.8, 3 × 字速))（用户把「一定算」从 1.4 放宽到 1.3）；中日韩多字单位估算最后一个字时长，命中时拆成「前面几个字 + 最后一个字（连同后面的标点）」，只有后者是长音、文字不变；拉丁词按 `\p{L}` 计字母、至少 1 个；超过 10 秒不算；每句最多 2 个，取估算时长最长的。
- 规格 `NEBULA_UI_SYSTEM.md` §7.2 长音一条按新规则改写（用户确认）。

**验证**
- 同一批真实缓存用新代码复核：快 / 中 / 慢每首 18 / 19 / 16 个（每分钟 5.7 / 5.7 / 5.4，即旧规则下慢歌的密度），一个没有的 5 / 1 / 1 → 2 / 0 / 1；合计 1737 → 2066。
- `lyric-regression` 33/33（新增 1：字速门槛、多字拆分、字母 / 单字母、10 秒上限、每句 2 个）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：韩语只有 2 首（每首 21 → 38），带重音字母的语种样本里没有，这两项桌面使用中再看。顺带发现日语歌「编曲 n-buna」制作人员行没被过滤、混进歌词，未处理。

## #217 — 2026-11-21 — 沉降后四周不再露空截断；「变成白色」唱完的字不再先变回主色

**背景**：用户使用中报的两个前端问题。① 聆听「沉降」时整片星云缩小后退，缩完后四周一圈是空的，边上的卡片被一刀切断；② 歌词「变成白色」模式（主舞台和听音空间都是），扫成白色的字唱完后会先变回主题色，再慢慢第二次变白。

**原因与改动**
- 沉降：以前是给整个舞台容器（`.stage-3d`）做 CSS 缩放到 86%。容器自带裁剪，星层画布也只有一屏大，挂卡片也只按一屏判断，所以缩小后可见范围跟着缩，四周露空、边缘切断。现在缩放和下移改在舞台帧循环里按屏幕坐标算（和「散开」「退潮」同一条路）：`lens.applyXf`（投影后再缩放 / 平移，u 不变），`useStage` 挂卡片、查询范围（按 1/f 放大）、星层画布的小封面、命中、歌手名都按变换后的位置判断，屏幕外的卡片自然补进来。CSS 里沉降只剩压暗；交接进行中关掉卡片的位移过渡（同「散开」）。参数不变：缩到 86%、下移 4vh、中心 50% / 45%。
- 白色模式尾韵：`wordColors` 同色系的尾韵写成了「从 58% 主色（即没唱的颜色）褪回 8%」，唱完的字因此跳回主色。改成往更亮走：唱完先到纯白，再褪回 8% 淡染（与封面色模式「唱完偏白再回封面色」对称，符合规格「封面色 / 高光褪去」）。

**验证**：`pnpm build`、`pnpm qa` 全绿；开发预览演示星云里手动置入沉降（k = 1）：卡片压暗缩小，四边铺满到屏幕边缘、没有截断。白色模式的颜色改动未在桌面端实测，请用户在桌面验收。

**遗留**：沉降交接动画期间每帧写卡片位置，开销与「散开」「退潮」相同；以前是纯 GPU 缩放。

## #216 — 2026-11-20 — 汽水歌词改从车机曲目信息取（逐字 + 中文翻译，不需要授权）

**背景**：用户 2026-11-20 验收 #215：《whatever it takes》《Relax》《Sound of Walking Away》都能放了，但都没有歌词。这几首在别家找不到同一录音，只能靠汽水自己的歌词；而汽水本平台歌词接口（网页 SEO `seo_track`）现在只回 `status_info`、没有歌词，等于每首汽水歌都拿不到汽水自己的歌词。

**改动**
- `qishuiCar.fetchCarLyric`：`/media/mget/` 曲目信息里的 `display_info.lyric_info`——原文 `lyric_entity`（实测 type=krc，明文逐字）、翻译 `lang_translations['ZH-HANS-CN']`（type=lrc）。**不需要授权**：有授权用授权的设备和账号，没有就用内存里随机生成的设备 id（匿名实测 3/3 有逐字和翻译）。失败返回 null。
- `qishuiAdapter.fetchLyric`：先取车机歌词（KRC 走现有 `fromTimed`，带翻译），取不到才退回 SEO / PC 接口。
- `lyricService.gatherHits`：原曲是汽水、实际从别的平台出声时，也按汽水 id 取一份汽水自家歌词（同一录音，排在最后），和 Spotify（#210）同一条路。

**验证**
- 用户报的 3 首，匿名走完整歌词服务：正文 103 / 16 / 33 行，逐字和翻译都是 100%，判「够好」，0.4–1.1 秒。
- `qishui-car-regression` 24 项（新增 1）、`lyric-sources-regression` 41/41（新增 1）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：没有罗马音（日语歌照常靠别家 / 本地生成补）。

## #215 — 2026-11-20 — 汽水整曲取音频不带 qishui.com 的 Referer（用户扫码后实测 CDN 403）

**背景**：用户 2026-11-20 在汽水账号详情里用抖音扫码授权了整曲播放，问怎么验收。主对话用真实授权的副本（只拷 `qishui-car` 一条；离过期约 6 小时，不会触发续期；用完删）跑取链：5 首里 4 首拿到地址（2 首整曲、2 首只有试听、1 首无版权），但对地址做音频探测全部 403。

**原因**：车机协议的音频 CDN（`*.365yg.com` 等）见到 `Referer: https://www.qishui.com/` 就回 403；不带头、只带 Origin、只带 UA 都返回 206 音频。app 给汽水的请求默认带这个 Referer，探测和音频代理都用了它。

**改动**：`http.mediaHeaders(platform)`：取音频（`audioProbe`、`audioProxy`）用的请求头，汽水去掉 Referer / Origin，其他平台不变；接口请求的头不动。

**验证**
- 副本走完整解析链路（关掉兜底）：上次实测汽水放不了的 3 首里 2 首在汽水本平台出声（标准音质），1 首只有试听（不播试听，照常转兜底）。
- 偶发：车机取播放信息的 `vod-luna.douyin.com` 有一次连接被重置（5 秒超时），隔一会儿重试正常；失败时返回 null 交给兜底。
- `router-regression` 24/24（新增 1）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

## #214 — 2026-11-20 — 跨平台逐行补逐字再配四种行（网易云逐字过八成 74% → 85%）

**诊断**：#213 复测里网易云逐字不到八成的 74 首（排除纯音乐），逐行看缺逐字的 3516 行：1488 行本来就能配上（原逻辑已补）；剩下的里，对方把一句拆成两行 412、本平台拆成两句 157、正文相同但时间差超过 1.2 秒 203、对方一行里多了词 / 两句写一行（约 25 行 / 6 首抽样）、字不一样或两边歌词版本不同（不补）、对方那段根本没有逐字行（不补）。另外发现：两边有固定偏移的歌走「整份换成对方逐字」那条路，逐行补根本没被试。QQ、酷狗、酷我对这些歌给的是同一份歌词。

**改动**（`lyricAlignment.ts`）
- `mergeWordsByLine` 直接配对之后加 `extraPairs`，对没配上的行依次试：
  - 正文相同、和前后已配上行的局部偏移相差 ≤400ms（最远 8 秒）；
  - 前后两个已配上的行之间对方正文相同的只有这一行、本平台也只有这一行（时间差 ≤3 秒）；
  - 对方相邻两行拼起来是本行 → 合成一行（英文词间补空格）；
  - 对方一行里连续几个字正好是本行 → 取那一段字（时间就是那几个字自己的）；
  - 对方一行是本平台相邻两句拼起来 → 按字拆开。
  新配的对方行时间必须落在前后已配上那两行之间，用过的不再用；局部偏移 / 「中位差 ≤0.6 秒」的整体保险仍只看直接配上的。
- `enrichAligned` 有固定偏移时：「整份换成对方逐字」和「挪好后逐行补」两条都算，补上逐字行多的用哪个（以前整份换只要比现在多就直接用）。

**验证**
- 用户真实账号副本，网易云同 #203 / #213 的 300 首：逐字过八成 74.0% → 85.3%，够好 73.7% → 85.0%，按行平均逐字 81.8% → 87.6%；变好 34 首、变差 0 首；中位用时 0.85 秒。
- `lyric-regression` 32/32（新增 1：四种补配 + 两行正文相同时不硬配）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留（外部原因，不再补）**：两边歌词版本不同 / 个别字不同的行（逐字时间属于不同的字，挂上去会错位）、对方那段没有逐字、约 13 首（74 首里）在别家找不到同一录音。

## #213 — 2026-11-20 — 歌词复测（五个平台各 300 首）；AMLL 查询和主歌词并行

**复测**（用户真实账号副本，同 #203 的种子和同一批 300 首，并发 1，看门狗照旧；代码为 #212；**不带 Apple 来源**，#203 带，所以 Apple / 网易云的逐字不能直接比；比例按全部 300 首算，含找不到同一录音的）：

| 平台 | 找不到同一录音 | 有歌词 | 逐字过八成 | 外语有翻译 | 日语罗马音过八成（首数） |
|---|---|---|---|---|---|
| 网易云 | 0 → 0 | 99.7% → 99.7% | 74.0% → 74.0% | 98.9% → 98.9% | 95.7% → 98.9%（93） |
| 汽水 | 57 → 34 | 79.7% → 87.0% | 63.7% → 68.7% | 94.5% → 96.3% | 81.6% → 94.3%（49 → 53） |
| Spotify | 48 → 12 | 80.3% → 93.0% | 63.0% → 68.7% | 96.4% → 96.9% | 67.5% → 83.0%（40 → 53） |
| Apple Music | 24 → 10 | 92.0% → 96.7% | 77.7% → 70.7%（这轮没有 Apple 来源） | 98.4% → 97.0% | 75%（4） |
| YouTube Music | 132 → 43 | 54.0% → 81.3% | 42.0% → 63.0% | 96.6% → 97.4% | 87.5% → 94.3%（16 → 35） |

- 找不到同一录音的少了 362 → 99 首（#205、#206、#211 的匹配放宽），这些歌现在既能放、也有歌词。
- 日语罗马音：#209 本地生成补上了别家补完仍缺的行。
- 中位用时比 #203 多了约 0.5–1.2 秒：来自 #199「够好时再查一次 AMLL 补和声 / 对唱」（#203 跑的是 #198 的代码）。

**改动**：`lyricService.fetchLyricBase` 把按已知 id 的那一轮 AMLL 和取主歌词同时发；够好时主歌词回来后最多再等 1.2 秒，没收录再按提前搜到的网易云 id 查一次；不够好时补全（`gatherHits`）直接复用这一轮。实测 Apple 60 首同一批中位 1.59 → 1.37 秒；剩下的是 AMLL（约 0.45 秒，首次建连 1.1–1.4 秒）和取主歌词本身的网络时间，平常连续播放有下一首预取（#198）挡住。

**验证**：`lyric-sources-regression` 40/40（两处 AMLL 调用次数按「先已知 id、再网易云 id」改写）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

## #212 — 2026-11-19 — 真实播放成功率实测；汽水车机协议取链（抖音扫码授权）；YouTube Music 歌词结论

**真实播放实测**（用户真实账号 cookies 副本，Spotify 续期令牌已删、不建 QQ 自动续期；和 app 同一条 SongResolver 链路，真取地址、带音频探测；9 平台各随机 30 首，并发 1、每首间隔 3 秒，看门狗盯 QQ 104009；全程没有触发限流）：

| 平台 | 能放 | 本平台出声 | 兜底出声 | 中位用时 |
|---|---|---|---|---|
| 网易云 | 30/30 | 30 | 0 | 0.36 秒 |
| QQ 音乐 | 30/30 | 29 | 1 | 0.18 秒 |
| 酷狗 | 23/30 → 28/30（#211 修歌名后重放） | 11 | 12 → 17 | 0.63 秒 |
| 酷我 | 29/30 | 7 | 22 | 0.56 秒 |
| 波点 | 28/30 | 6 | 22 | 0.51 秒 |
| 汽水 | 27/30 | 0 | 27 | 0.53 秒 |
| Spotify | 28/30 | — | 28 | 0.55 秒 |
| Apple Music | 27/30 | — | 27 | 0.56 秒 |
| YouTube Music | 26/30 | — | 26 | 0.50 秒 |

- 合计 248/270 → 253/270（93.7%）。剩下 17 首逐首查过：对方平台没有这首或只有翻唱（7）、歌手名两边是完全不同的叫法（BOL4 / 脸红的思春期、뎁트 / Dept、Marasi / Consoul Trainin 等，5）、本身是 remix / 现场而对方只有原版（3）、YouTube 歌手是频道名（2）。其中 #211 又修掉的译名括注、QQ 括号原名两类之后能再找回几首，未重测。
- 酷我、波点本平台只出声 7 / 6 首：多数是会员歌或无版权（本平台返回提示音 / 试听，已识别转兜底），兜底主要靠 QQ。

**汽水车机协议取链**（implementer 完成后端，主对话接通播放链路和界面）
- 参考 MIT 许可的 `qishui-music-api` 0.2.2（GSQZ，HEAD 924add3）用 TypeScript 重写：`src/main/adapters/qishuiCar.ts`（抖音开放平台扫码 → access_code → 票据守护证书换 ticket → `/me/info/` 核对；取链 `/media/mget/` 只取未加密项，整曲优先；到期前 1 小时续期；平台明确拒绝时置过期）、`src/main/login/qishuiCarLogin.ts`；票据存 CookieStore 独立条目 `qishui-car`（含签名私钥，`nebula:cookie:get` 不给渲染进程读）。
- IPC：`nebula:login:qishui-car:qr / poll / status / logout`（preload 同名方法）。
- 主对话接通：`SongResolver` 主源加汽水（`PRIMARY`，音质只有 standard；汽水不参与给别的平台兜底）；`qishuiAdapter.fetchSongUrl` 车机取不到就返回 null 交给兜底，不再试按 IP 风控的 PC 接口；音频代理认字节系音频 CDN 域名（只放 CDN，接口域名不进代理），探测和代理对汽水不带 PC Cookie。
- 界面：汽水账号详情加「整曲播放授权」一块（登录前后都显示，复用现有 rp-flow / rp-qr / btn 样式）：未授权时「抖音扫码授权整曲播放」，授权后显示抖音昵称和「取消播放授权」。
- 验证：`qishui-car-regression` 23 项（适配器接线一项按「不再走 PC 接口」改写）、`router-regression` 23 项（新增汽水主源 / 不兜底 / CDN 域名）；匿名取二维码 2 次都是有效 PNG、查状态 1 次为等待扫码。**扫码之后的整条链路（换票据、取链、CDN 是否放行本项目的请求头）没有真实验证，要用户用抖音扫码后验收。**

**YouTube Music 本平台歌词：不接（外部限制）**：电视端身份（唯一能登录的身份）的 `next` 不带歌词页签；网页端匿名对抽查的歌回「Lyrics not available」，有歌词时也是不带时间的纯文本；带时间的只有登录了的安卓 App 身份。YouTube Music 的歌照常从兜底那首补歌词。

**验证**：`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

## #211 — 2026-11-19 — 酷狗歌名去掉「歌手、歌手 - 」前缀；匹配再补四处（真实播放实测发现）

**背景**：#212 的真实播放实测（9 平台各 30 首，真取地址）里酷狗只有 23/30 能放，逐首查原因。

**改动**
- `kugouAdapter.stripKugouFileName`（导出）：歌名「歌手1、歌手2 - 歌名」左边那段拆开后全是这首的歌手就去掉。以前只认「歌手1 / 歌手2」连写，酷狗歌单 1392 首里 477 首（34%）歌名带着歌手，界面显示不对，跨平台按歌名也永远找不到同一首。
- `recordingMatch.ts`：
  - 「Original Mix」不算版本（电子乐原版）；Extended Mix / Radio Edit 仍算。
  - 中日文括注里的版本词要在末尾或括注很短才算（「任命友人A为我的伴奏者」是译名，不是伴奏版；「2014 某某现场」仍是现场版）。
  - QQ 把原名写在歌手括号里（「脸红的思春期 (볼빨간사춘기)」）：括号里的也算这位歌手的写法；拆歌手时保留括号。
  - 另一种文字的标题括注当歌名的另一种写法（「행복 (Happiness)」「ダンスホール（Dance Hall）」「愛が灯る (The Flame of Love)」）。
  - 「不同文字的歌手名」不再要求歌名含中日韩文（Apple 中国区把西方歌手写成中文名：艾薇儿 / Avril Lavigne），但要求两边歌手人数相同：261 首候选里放开后认对 13 首，认错的两首（三位原唱 → 单人翻唱、单人 → 五人）人数都不同，被挡掉。

**验证**
- 真实播放：酷狗失败的 7 首用新代码重放找回 5 首（23 → 28/30）。
- 261 首「找不到同一录音」的候选：141 → 165 首（汽水 24/57、Spotify 36/48、Apple 13/24、YouTube Music 92/132），新增配对逐对人工看过都是同一录音。
- `matching-regression` 197 项（新增 9；「英文歌名不走不同文字规则」按新规则改为认，另加人数不同、时长差 1 秒不认）；`kugou-login-regression` 24 项；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

## #210 — 2026-11-19 — Spotify 自家歌词（逐行）作为最后一个补全来源

**改动**
- `spotifyAdapter.fetchLyric`：Spotify app 同一个 color-lyrics 接口（`spclient.wg.spotify.com/color-lyrics/v2/track/{id}`，带登录令牌，走 `authedRequest` 的续期规则）；`mapSpotifyLyric` 只要 `LINE_SYNCED`，去掉「♪」空行；没登录 / 没收录 / 出错返回 null。
- `lyricService.gatherHits`：原曲或实际出声那首是 Spotify 歌时，按 Spotify id 取一份（同一录音，trusted），固定排在所有来源最后（AMLL → Apple → 网易云 → QQ → 酷狗 → 酷我 → Spotify）；别家都没有时当正文。「歌词版本」里也会列出它。

**验证**
- 副本只留访问令牌、去掉续期令牌（不可能续期，不影响真实登录），探 3 首：都返回 200、逐行同步（来源 syncpower，39 / 64 / 78 行），没有逐字和翻译。
- `lyric-sources-regression` 40/40（新增 1）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：只有逐行，补不了逐字 / 翻译；它主要兜「别家都没有歌词」的 Spotify 歌。

## #209 — 2026-11-19 — 日语罗马音本地生成（别家补完仍缺的行）

**背景**：用户 2026-11-18 定「歌词来源穷尽后仍有缺口再考虑本地读音词典」；#204–#206 接完酷我 / 波点本平台歌词、酷我补全后，用户 2026-11-19 要求把列出的问题都做了。

**改动**
- 新依赖 `kuromoji@0.1.2`（Apache-2.0，IPADIC 词典约 17MB）+ `@types/kuromoji`；`build:main` 把它标为外部依赖（运行时从 node_modules 读词典）。
- 新增 `src/main/parsers/romanizeJapanese.ts`：分词拿读音 → 平文式；助词は / へ / を 读 wa / e / o；促音双写（含词尾促音带到下一个词）、长音重复元音、拗音和外来语组合；助动词、接续助词、接尾、非自立贴前一个词；有汉字查不到读音的行整行放弃。词典第一次用到才加载（实测 0.2 秒，60 行转写 6ms，主进程内存多一百多 MB）。
- `lyricService.withJapaneseRoman`：整首判为日语才做；只补别家补完后仍缺罗马音的行（±250ms 对不上的），平台给了的行不动；署名行不转；补的行数累加到 `romanGenerated`。和韩语本地补一起在输出时做（`withLocalRoman`），缓存命中也走。

**验证**
- `romanize-regression` 新增 6 项（假名表、助词、贴前规则、汉字无读音、真词典三句日常短语、接入歌词流程）；`pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。

**遗留**：读音按词典默认读法，歌词里的特殊读法（当て字、歌唱时的变读）会按字面读；本地生成的罗马音不算「够好」，所以不影响别家补全的触发。

## #208 — 2026-11-19 — 酷狗手机端第四路签名修正；酷狗、汽水会员进登录信息

**改动**（implementer 完成，主对话抽查）
- `kugouAdapter.ts`：第四路（手机网关 `/v5/url`）删掉 `androidSign`（排序后 k=v 用 `&` 拼接、GET 还带请求体），改用和扫码登录同一套的手机端公共参数 + 签名（直接拼接）+ 请求头加 `x-router: trackercdn.kugou.com`；返回的 url 兼容字符串和数组。扫码登录、我的歌单原来就用 `kugouWebSign` / `kugouMobileSign`，没受影响。
- 酷狗会员：旧网页接口 `roleinfo` 对手机端票据返回 20017（一直判非会员），改查 `kugouvip.kugou.com/v1/get_union_vip`（手机端签名，不带 `kg-*` 头，否则断连）；`parseKugouVip` 映射会员 / 超级会员（到期时间按北京时间）；`getAccount` 只对手机端票据查，失败按非会员，不影响登录态。`probeVip` 同走新接口，所以手机端会员账号音质列表会多出无损（超级会员再多 Hi-Res）。
- `qishuiLogin.ts`：`/luna/pc/me` 的 `is_vip` / `vip_stage` 接到 `getAccount`。

**验证**
- `kugou-login-regression` 23/23（新增 6）、`qishui-login-regression` 9/9（新增 1）；全套 `pnpm build`、`pnpm qa`、`pnpm qa:backend` 绿（与 #206、#207 同一工作区一起跑）。
- 用户真实账号 cookies 副本（Spotify 已删），取链共 6 次：改前 2 次都是 HTTP 502；改后 4 次（3 首）都是正常业务响应 `status:2`（需付费），没拿到地址。会员查询各 1 次：酷狗、汽水都是非会员。副本已删。

**遗留**：第四路在会员账号、可播歌曲上能否取到地址未验证；会员 / 超级会员的真实返回样本没见过。

## #207 — 2026-11-19 — 酷我、波点接搜歌并参与跨平台兜底；酷我会员

**改动**（implementer 完成，主对话抽查并补了一处）
- `kuwoAdapter.searchSongs`：匿名网页搜索 `https://www.kuwo.cn/search/searchMusicBykeyWord`（http 会 301；`search.kuwo.cn/r.s` 是单引号伪 JSON，不用），结果整理成歌单字段后走同一个 `mapKuwoTrack`；标题用带「(Live)」等后缀的 `SONGNAME`；失败返回 []。
- `bodianAdapter.searchSongs`：波点自家 `bd-api.kuwo.cn/api/search/music/list`（匿名），走 `mapBodianTrack`。实测「晴天 周杰伦」前 10 条两家 9 条 id 相同。
- `platformRouter.ts`：兜底顺序加酷我、波点。主对话补：波点没登录取不到整曲（`fetchSongUrl` 未登录直接返回 null），游客状态下不进兜底，免得每次白搜一次。
- `kuwoLogin.ts`：`getAccount` 查会员接口（`vip1.kuwo.cn/vip/v2/user/vip`，1.5 秒），各档到期时间晚于服务器时间才算；`electron/main.cjs` 构造时传入 http。
- 登录过期提示没做：酷我歌单、会员接口用假 sid 照常返回，找不到失效信号；按字段猜会把没歌单的新账号误判过期。

**验证**
- `kuwo-regression` 17/17、`bodian-regression` 21/21、`router-regression` 22/22；全套 `pnpm build`、`pnpm qa`、`pnpm qa:backend` 绿。
- 匿名实测：两家各搜两个词，各 10 条、都带时长；乱码词 0 条不报错。波点匿名 `checkRight` 认搜到的 id（仅试听）。酷我匿名取地址 3 首都返回 null（原因未查）。

**遗留**：酷我登录后能否出声、波点登录后整曲，以真实播放实测为准；酷我会员各字段对应哪档未用会员账号核对。

## #206 — 2026-11-19 — 歌手名的几种写法；QQ 等平台出声的歌也补和声 / 对唱；酷我加入歌词补全

**改动**
- `recordingMatch.ts`：
  - `identityText` 去掉拉丁字母重音（Sofía / Sofia、JAŸ-Z / JAY-Z；只删 U+0300–036F，日文浊点不动），歌词逐行配对也受益。
  - 歌手写法 `artistForms`：归一化名、去频道前后缀（Official / Music / VEVO / Topic / Channel / 公式）、中英文写在一起的按文字拆成各段（「Kenshi Yonezu 米津玄師」「星野源 Gen Hoshino」「볼빨간사춘기 BOL4」）。
  - 「子集」和「开头相同」合成一条 loose：宽松写法下一方是另一方的子集，且写得全那边的主唱在另一边（修掉 #205 开头规则只看候选一边的漏洞）。
- `lyricService.ts`：
  - 不是网易云出声、没有网易云 id、注入了 AMLL 时，一开始并行搜一次网易云同一首（1.5 秒）；主歌词够好时用它的 id 查 AMLL 补和声 / 对唱，不够好时补全复用这次搜索（网易云只搜一次）。
  - 补全来源加酷我（排在酷狗后；本平台是酷我 / 波点时不搜）；挑同一首按 #205 排位（以前只按分数，放宽认上的可能排到完全一致的前面）。
- `LyricSourceProbe.tsx`（开发者面板）补酷我、波点名字。

**验证**
- `matching-regression` 188 项（新增 9）、`lyric-sources-regression` 39/39（新增 3；4 处「够好时不搜别家」改为「只为拿网易云 id 搜一次」）；全套 `pnpm build`、`pnpm qa`、`pnpm qa:backend` 绿。
- 261 首候选上找回 127 → 141 首（汽水 19、Spotify 27、Apple 11、YouTube Music 84），新增 10 对逐对人工看过都是同一录音。

**遗留**：QQ 等平台出声的歌每首多一次网易云搜索；够好时最多多等约 1.5 秒（和主歌词并行，通常远小于此）。

## #205 — 2026-11-19 — 跨平台找同一录音放宽一档，搜索空结果重试一次

**背景**：#203 抽样里汽水 57、Spotify 48、Apple Music 24、YouTube Music 132 首在网易云 / QQ 找不到同一录音，这些歌在 app 里多半直接放不了。用户 2026-11-19 要求单独排查；看过量化结果后定「按推荐改，放开，但排在完全一致的候选后面」。

**量化**（用户真实账号配置副本，Spotify 令牌已去掉；只调搜索，不取播放地址，并发 1，约 700 次搜索；候选存下后离线模拟，模拟副本与线上判定逐对核对 6994 对一致）：
- 现规则重搜一次就找回 14 首（当时搜索偶尔返回空 / 超时）。
- 各条放宽单独多找回：original ver. 1、「 - 副标题」/ 出处 8、拆 `\` 和 `;` 1、频道名开头相同 31、歌手子集 64、不同文字歌手名 25；原样的「中日韩歌名 + 时长 ≤1 秒」会认错 5–7 首（翻唱、卡拉 OK），没用。

**改动**
- `recordingMatch.ts`：
  - 版本：`original ver.` / `Album Version` / 原版不算版本（`Single Version` 仍算）；出处说明不算版本（带 Live / Remix / 伴奏等仍算）；「 - 副标题」不是版本就当说明去掉；「カラオケ / 翻自 / 歌ってみた / 原曲歌手」算版本（以前这类中日文括注被当译名）。
  - 歌手 `artistFit`：exact / loose（子集且写得全那边的主唱在另一边；或两边歌手名互为开头）/ script（中日韩歌名、时长相同、两边歌手名不同文字）；`\`、`;`、`；` 也拆。
  - `rank`：歌手 exact 0 / loose 2 / script 4，不同专辑 +1。取链兜底、歌词补全、Apple 歌词搜索都按 rank 挑，放宽的排在后面。
- `songResolver.ts`：兜底搜索第一次空 / 超时，隔 min(250ms, 搜索预算 / 4) 再搜一次（阶段 `search-retry`）。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- `matching-regression`：179 项（新增 20 项放宽规则用例 + 排位断言 + 空结果重试）。「合作歌手缺失」改为认、排后；新增「主唱不在」仍拒绝。`lyric-sources-regression` 里「目标两位歌手、候选只有一位」改为主唱不在候选的情况。
- 改后的真实代码在 261 首候选上找回 127 首：汽水 17、Spotify 27、Apple 8、YouTube Music 75；配对全部人工看过，按歌名歌手时长看没有发现认错。实现中按核对结果收紧了三处：不同文字规则要求时长相同（挡掉一首差 1 秒的翻唱）、子集要求写得全那边的主唱在另一边、频道名开头规则要求两边互相覆盖。
- 用完删掉了配置副本和临时后端包。

**遗留与风险**
- 「宁缺毋滥」放宽了一档：同名、时长差 ≤2 秒的单人版 / 合唱版之间可能放错；不同文字歌手名的规则可能把时长恰好相同的翻唱当原曲。都排在完全一致的后面，只在找不到完全一致时才用。
- 只按匹配推断，没实际取播放地址；实际能不能播以 app 为准，需要用户日常播放时留意。
- 剩下约 130 首的原因见 `PLATFORM_MATRIX.md` 缺陷 0b。

## #204 — 2026-11-19 — 酷我、波点接本平台歌词（逐字 + 翻译）

**背景**：#203 抽样里酷我 / 波点歌词最差（逐字过八成 66.7% / 67.8%，中位用时 2.2 / 1.6 秒），原因是本平台歌词没接，全靠按歌名搜别家。用户同意先接这两家。

**改动**
- 新增 `src/main/parsers/kuwoLyric.ts`：
  - `kuwoLyricUrl`：匿名接口 `newlyric.kuwo.cn`，参数用 "yeelion" 异或后 base64。
  - `decodeKuwoLyric`：文本头 + zlib 正文；`lrcx=1` 时再 base64 + 异或；GB18030 解码。格式不对返回 null。
  - `parseKuwoLyric`：解析 LRCX 逐字（`[kuwo:N]` 八进制系数）和翻译行，输出带 yrc 的 `Lyric`，来源 `kuwo`。时长 0 的字按 1ms 保留、空白字并到前一个字。
- `http.ts` 加 `requestBytes`（取原始字节，非 2xx 抛错）。
- `kuwoAdapter.fetchKuwoLyric`：只认纯数字 id，不带 Cookie，3 秒超时，失败返回 null；酷我、波点的 `fetchLyric` 都走它（两家 id 相同）。
- 罗马音酷我没有，日语歌照常由补全从网易云 / QQ / 酷狗补。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- `kuwo-regression` 14/14（新增 3 项：LRCX 解析、GB18030 字节解码、两家共用匿名取词），`bodian-regression` 18/18。测试歌词都是编的。
- 用户真实账号配置副本复测，同 #203 的种子和同一批 300 首，并发 1，看门狗照旧（波点那轮网易云搜索探测不通停过一次 10 分钟，之后恢复跑完），不带 Apple 来源：
  - 逐字过八成：酷我 66.7% → 93.0%，波点 67.8% → 93.3%；「够好」62.2% → 90.0%、64.4% → 91.0%。
  - 外语有翻译 98.2% / 98.5%；日语罗马音过八成 82.9%（41 首）/ 80.8%（52 首），同一批旧值 30 / 38 首 → 34 / 42 首。
  - 中位用时 2.2 / 1.6 秒 → 0.03 / 0.04 秒；278 / 281 首首选本平台。
  - 逐字由差变好 85 / 84 首，由好变差 0 首。没歌词的几首是纯音乐。
- 用完删掉了配置副本和临时后端包。

**遗留**
- 个别日语歌别家罗马音和酷我的行对不上，罗马音比以前少（酷我 1 首 0.87 → 0.36、波点 1 首 1 → 0.78）。
- 文档：`PLATFORM_MATRIX.md` 歌词节酷我 / 波点列、缺陷第 0 条划掉、复测表；`ARCHITECTURE.md` 加接口格式；`CONTEXT_SNAPSHOT.md` 刷新到 #204，下一步记为播放匹配排查。

## #203 — 2026-11-19 — 九个平台歌词抽样实测；完成度表、踩坑、快照更新

**背景**（用户 2026-11-19）：要求把非网易云平台出声的歌也像网易云那样用真实歌单测一遍。第一次按 app 真实流程全量跑（先取播放地址），QQ 那轮约 600 次后被 QQ 限流（取链 104009，搜索和歌词补丁也停了），用户的 app 一起受影响，约 45 分钟后恢复。之后用户定：每个平台抽 300 首、温和地测，不理想再加一批。

**做法**：用户真实账号配置副本（Spotify 只留访问令牌、去掉续期令牌；Apple 分区等用户关掉 app 后补拷）。不取播放地址，实际出声那首按兜底的同一套匹配推断；并发 1；看门狗每 40 首探一次网易云和 QQ，不通停 10 分钟。代码为 #198（实测期间冻结了一份后端包）。用完删掉了配置副本和临时包。

**结果**（详表见 `PLATFORM_MATRIX.md`「实测数据」）：
- 有歌词：各平台 95.6%–100%。
- 逐字过八成：
  - 酷狗 99.7%、QQ 93.9%、Apple 84.4%；
  - 汽水 79.9%、Spotify 78.4%、YouTube Music 77.8%；
  - 网易云 74.2%；
  - 酷我 66.7%、波点 67.8%。
- 外语歌有翻译：87%–99%。
- 日语罗马音过八成：网易云 95.7%；其余 68%–87%。
- 中位用时：0.1–1.0 秒；酷我 2.2 秒、波点 1.6 秒。
- 跨平台找不到同一录音：YouTube Music 44%、汽水 19%、Spotify 16%、Apple 8%。

**文档**
- `PLATFORM_MATRIX.md`：歌词节补上 #197–#202 的规则；缺陷清单新增两条（酷我 / 波点本平台歌词没接、跨平台找不到同一录音）；更新日语罗马音那条；「实测数据」加抽样表。
- `NOTES.md`：批量实测会触发真实账号限流，以及温和实测的做法。
- `CONTEXT_SNAPSHOT.md`：刷新到 #203，记下一步建议和待验收的歌。

**遗留**
- 抽样跑的是 #198 的代码，不含 #199–#202（够好的歌也查 AMLL、截断判定、补括号）。这几项只会让数字略好。

---

## #202 — 2026-11-19 — 只有左括号的歌词句补上右括号

**背景**（用户 2026-11-19）：QQ《小半 (Live)》里有两句和声只有「（」没有「）」。查明是 QQ 原始歌词本身就缺：普通歌词、逐字里都没有右括号；同一首歌网易云那份是成对的。用户选择「补上右括号」。

**改动**
- `lyricAlignment.closeBrackets`（新）：以左括号开头、全句没有对应右括号的行，句尾补上同款右括号（全角配全角、半角配半角）。同一时间、正文相同的逐字行，在最后一个字后面也补上，词时间不变。成对的、括号在句中的、普通句都不动。
- 在 `fetchOne`（每份取回的歌词）里先补括号，再做行时间校准，所以合并、显示用的都是补好的。
- 歌词缓存 schema 5 → 6。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- 歌词回归 31/31，新增：补正文和逐字、成对 / 句中 / 普通句不动、词时间不变。
- 用真实配置副本复测 QQ《小半 (Live)》：两句经前端处理后显示为成对括号，逐字单元也带上了右括号。

---

## #201 — 2026-11-19 — 修：截断的歌词被当成「够好」（后半段空白）；对唱的主唱按唱得最多的那位

**背景**（用户 2026-11-19 验收反馈）：《As I Am》从 QQ 出声时，歌词后半段全是空白；在「歌词版本」里手动换成 Apple 就完整。
- 查明：QQ 这份原文只有前 39 秒的 9 句，后面 39 行只剩翻译、原文是空的，而歌长 174 秒。这 9 句逐字、翻译都齐，被判成「够好」，没去别家补。就算去补，合并也只往已有的句子上补层，补不出缺的后半段。网易云（41 句）、酷狗（42 句）都有整首。
- 另外在给用户挑验收歌时发现：YOASOBI《たぶん》的 AMLL 歌词里，第一个出场的歌手只唱 3 句，按「先出场 = 主唱」的规则，整首 58 句都会被换成第二色。

**改动**
- `lyricAlignment.lyricTruncated`（新），满足任一条就算截断：
  - 最后一句原文在歌长六成以前就结束（歌长 1 分钟以上才判）；
  - 「只有翻译、原文空」的行比原文行还多。
- 截断的歌词不算够好，也标不完整（缓存 6 小时）。
- `fetchLyric`：主歌词截断、而别家有一份明显更全的（句数多一半以上、往后多出 20 秒以上），就改用它做正文，其余来源照常补；手动选的版本不换。
- TTML 对唱：主唱 = 唱得最多的那位，一样多时按出场先后。
- 歌词缓存 schema 4 → 5，之前缓存成「完整」的截断歌词作废。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- 歌词新来源回归 36/36，新增一条，覆盖三种情况：截断时换用更全的；别家不更全时保留原样并标不完整；只有翻译的行比原文多、歌长未知时也算截断。
- TTML 23/23，新增：主唱是唱得最多的那位。
- 歌词回归 30/30（缓存作废那条覆盖到 v4）。
- 用真实配置副本复测《As I Am》：41 句，逐字、翻译齐，一直到 167 秒。

**遗留**
- 抽样实测用的是本条之前的代码；完成度表里的数字会注明这一点。

---

## #200 — 2026-11-19 — 手动换歌词：听音空间右栏「歌词版本」，可选一份来源、可整体微调时间

**背景**（用户 2026-11-19）：歌词明显不对时，用户没有任何办法自己换一份。用户同意做，看样张 L 后选了「换歌词 A · 右栏歌词版本」（含时间微调）。规范写进 `NEBULA_UI_SYSTEM.md` §9.9。

**改动**
- 后端：
  - `lyricOverrides.ts`（新）：按实际供流那首记「选中的来源 + 微调」。最多 2000 条，原子写，文件损坏当空。
  - `lyricOffset.ts`（新）：微调在输出时整体平移，包括行、逐字、翻译和罗马音文本、和声词。
  - `LyricService`：
    - `listLyricVersions` 列出本平台和 AMLL / Apple / 网易云 / QQ / 酷狗各一份，带覆盖率和时长差，整体 9 秒；取到的候选在内存缓存 30 分钟。
    - `chooseLyric` 换来源时删掉这首的缓存、作废进行中的任务；只改微调不删缓存。
    - `fetchLyric` 有选择时用选中的那份做正文（provenance 记 `manual`），别家照常补缺的，补丁里跳过它；取不到就退回自动，**这次不写缓存**（review 时补上：否则自动结果会盖住选择最长 30 天）。
    - 补全与列版本共用抽出来的 `gatherHits`，`fetchLyric` 的行为和原有测试不变。
  - `enrichAligned`：每条补全记 `gain`（补了逐字 / 翻译 / 罗马音 / 和声），界面据此写「QQ 补逐字」。
  - `LyricCache.delete`；IPC `nebula:lyric-versions`（可取消）、`nebula:lyric-choose`（参数校验、微调夹到 ±5 秒）。
- 前端：
  - 右栏新页 `LyricVersionsPanel`：
    - 内容：「自动（推荐）」+ 各来源一行，底部 ± 微调，0.1 秒一档、300ms 防抖、离开页面立即提交。
    - 加载中：显示「正在找其他版本…」。
    - 选过但这次没列出的来源：补一行「当前选择，这次没有取到」。
    - 切歌：按新歌重载列表。
  - 入口：右栏「关于这首歌」加「歌词」一行（只在右栏里有）；听音空间歌词栏右键直接打开。
  - `lib/lyricVersions.ts`：来源说明、版本行说明、微调格式化的纯函数。
  - 改完派发 `nebula:lyric-reload`，`useLyrics` 保留旧歌词直到新的到，不闪空白。
  - 开发者面板显示「手动选择：X」。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- 歌词新来源回归 35/35，新增 9 条：
  - 列版本（各来源都在、一个出错不影响其余、AMLL 第二轮）；
  - 选择后正文来自选中那份、别家补缺、改回自动；
  - 取不到退回自动且不写缓存；
  - 内存缓存、只改微调不重取；
  - 作废进行中任务；
  - 微调各层平移、缓存没平移；
  - `LyricOverrides` 存取 / 损坏 / 上限 / 删除；
  - IPC 参数校验与取消。
- 歌词回归 30/30，新增 4 条前端纯函数。
- QA 新增「歌词版本」流程：右键歌词栏 → 右栏页 → 选一份 / 微调 → Esc 返回，控制台无错。

**遗留与风险**
- 还没在真实窗口里目测样式，也没用真实的 AMLL / Apple 重取验证。
- 「关于这首歌」里那一行 QA 没点开，只有类型检查和纯函数测试覆盖。
- 选择按实际供流那首记住：同一首歌改从别的平台兜底出声时，选择不跟过去。

---

## #199 — 2026-11-19 — 听音空间显示和声（背景人声），对唱的第二位歌手换色

**背景**（用户 2026-11-19）：AMLL、Apple 的逐字歌词带了和声和「谁唱哪句」，#195 第一版解析时丢掉了。用户同意做，看样张 L（<https://claude.ai/artifact/4vTLqrjYAAY3rWRVvD3TPv>）后选了「和声 A · 随行小字」「对唱 C · 换色」。规范写进 `NEBULA_UI_SYSTEM.md` §7.2、`LYRICS_SYSTEM.md` §6（星云穿梭歌词不显示）。

**改动**
- **数据**：
  - `LyricLine` 加 `bg`（和声文字 + 绝对时间的词）和 `agent`（v1 / v2 / both）。
  - `parsers/ttml.ts` 解析 `x-bg`：
    - 首尾括号去掉；
    - 和声里的翻译、罗马音忽略；
    - 一句里有多段和声就按顺序拼起来，拉丁之间补空格，中日韩直接接上。
  - `parsers/ttml.ts` 解析 `ttm:agent`：
    - p 上没有就向上找 div；
    - head 里声明为 group 的，或 v1000 这类 id，算合唱；
    - 其余按出场顺序，第一位 = v1、之后 = v2；
    - 整首只有一位歌手时不标。
  - `lyricCache.valid()` 宽松校验这两个字段。缓存 schema 3 → 4，让已缓存的「完整」歌词重取一次、补上和声和对唱信息。
- **合并**：
  - `fillTextLayers` 把和声和 agent 按正文配对补到主歌词上：和声词时间随配上的行平移，固定偏移那条路加 offset；对方整首至少两种归属才补 agent。
  - `enrichAligned` 把这两样也算增益；固定偏移那条路改成总会再逐行补一遍。
  - `lyricCoverage` 多 `bgLines`、`agentLines`。
- **够好的歌也查一次 AMLL**：主歌词已经够好时以前直接返回，这两样就拿不到。现在按 id 再查一次 AMLL（预算 1.2 秒），不查 Apple、不搜别的平台。没命中、失败、超时都照旧返回。
- **前端**：
  - `normalizeLyricLines` 从 `useLyrics` 挪到 `lib/lyrics.ts`，好单测。它防御性读入 `bg` / `agent`；`mergeWordLyrics` 一路带着这两个字段。
  - `lib/listen/model.ts`：引擎条目带 `bg`（同一套 `buildUnits`，关掉长音）和 `agent`。和声晚于主唱唱完时，间奏从和声唱完算起，免得和声扫到一半，这一句就被挤下当前句。
  - `engine.ts`：原文后面加 `.ly-bg`。当前句里和声用 `bgUnitFrame`，只写扫光进度 `--p`，不浮起、不放大、不出白光。`agent = v2` 的句子加 `is-v2`。
  - `lyric-column.css`：和声的字号、两种视觉模式下各状态的颜色。`.is-v2` 把 `--lc-a` 换成 `--ly-b`；同色系模式下，`--lc-rest` / `--lc-tr` / `--lc-ro` 在句子上重写一遍（写在根上的值已经按主色算死了）。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- TTML 回归 22/22，新增：
  - 和声括号与时间；
  - 和声里的翻译不混入、多段拼接（中文不加空格、拉丁补空格）；
  - 对唱 v1 / v2 / both；
  - 只有一位歌手时不标；
  - agent 写在 div 上。
- 歌词回归 26/26，新增：
  - `bgLines` / `agentLines`；
  - 逐行路补和声与 agent，已有的不覆盖；
  - 对方只有一种归属时不补 agent；
  - 固定偏移路加 offset；
  - 行时间校准时和声跟着行走、词时间不挪；
  - 缓存校验；
  - 前端链路到引擎条目、间奏起点；
  - v2、v3 缓存作废。
- 歌词新来源回归 26/26，新增：
  - 够好时只查一次 AMLL，补上和声和 agent；
  - AMLL 没命中、抛错、卡住时照旧返回，卡住时总耗时低于 2.5 秒。
- implementer 在 headless Chrome 里用真实引擎看过两种视觉模式：和声字号是原文的 0.62 倍，扫光、换色正确，控制台没有报错。

**遗留与风险**
- 还没在你的 app 里看真实的歌：要找 AMLL 或 Apple 有和声、对唱的歌来看。
- 网易云、QQ 有少数对唱歌词用「男：」「女：」开头标出谁唱，还没解析成 agent。后端目前把这类句子当署名行，不计入覆盖率。
- TTML 里 `type=other` 的 agent 按普通歌手算。和声 span 自己带时间、里面没有子 span 的写法，只留文字、没有词时间。

---

## #198 — 2026-11-19 — 预取下一首的歌词：切歌时歌词直接出来

**背景**（用户 2026-11-19）：音频已经会提前缓冲下一首，歌词没有，切歌后要等后端现取（中位约 0.7–2 秒，不够好的歌要等别家补丁）。用户认为值得做。

**改动**
- `AudioPlayer`：`peekUpcoming()` 只读查看队列里的下一首（不触发解析）；`onUpcomingResolved(fn)` 在临近结尾预缓冲的音源解析好时通知，带出兜底供流那首（`via`）。
- `useLyrics`：两个时机预取，同一首只取一次（最多记 64 首）。
  - 当前这首歌词出来 8 秒后：下一首通常在本平台出声（网易云、QQ、酷狗、酷我、波点）或已经知道供流那首，就按它取。手动切下一首也能用上。
  - 播放器解析好下一首音源时：按实际供流那首再取。兜底播放的歌这时才知道是哪首。
- 预取不带 requestId，切歌不会取消它。后端取完写缓存；切过去时命中缓存，还在取就并到同一个任务里。`fetchLyric` 的 `requestId` 改为可选。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。
- 播放回归 26/26，新增一条：离结尾远时不通知；解析好时通知一次并带出供流信息；退订后不再通知。

**遗留与风险**
- 第一个时机按平台猜「本平台出声」。猜错时（会员歌改走兜底）白取一份，第二个时机会补上正确的那份。
- 随机播放、频繁手动切歌时会多取一些用不上的歌词。每首最多多一次歌词请求（含补丁搜索）。

---

## #197 — 2026-11-19 — 歌词「够好」按语种判定；日语歌缺罗马音也去补；逐行补翻译 / 罗马音

**背景**（用户 2026-11-19）：问歌词是否已经做到极致。核对后同意先做两件后端小事：中文歌的判定不合理（本来没有翻译，也被当成「不够好」每首都去搜）；日语歌逐字、翻译齐了就不再找罗马音（QQ 日语罗马音只有 79%，完成度表缺陷第 6 条）。

**改动**
- `lyricAlignment.lyricComplete`（新）：逐字过八成；外语还要翻译过八成；日语还要罗马音过八成，只算含假名 / 汉字的行（日语歌里夹的英文句本来没有罗马音，试跑时发现按全部行算会永远判不够好）；韩语罗马音本地补，不要求。语种 `lyricScript` 和前端 `detectScript` 同一套规则。`LyricService` 的「够好就不补」和缓存的完整 / 不完整都改用它。
- `lyricCoverage` 多一项 `romanLines`（罗马音挂在 300ms 内的正文行数，和前端 `attachRoman` 一致）。
- `fillTextLayers`（新）：逐行补翻译 / 罗马音，不要求对方有逐字；按正文配对（正文相同、≤1.2 秒、顺序一致、至少 3 对、中位差 ≤0.6 秒），本行缺而对方有才挂，行时间不动。`enrichAligned` 两条路都用它：固定偏移对不上时接在逐行补逐字之后；固定偏移那条路里本平台已有一部分罗马音时补缺的行（以前只在一行都没有时整份照搬）。增益判定改为「逐字 / 翻译 / 罗马音任一行数变多」。
- 「只配一个来源」换掉依次合并的结果后，其余来源再按顺序补一遍（以前换来源会把别家补上的翻译 / 罗马音丢掉）。
- 歌词缓存 schema 2 → 3：旧缓存按旧判定标了完整（30 天），不作废的话日语歌一个月内都补不上罗马音。

**验证**
- `pnpm build`、`pnpm qa`、`pnpm qa:backend` 全绿。歌词回归 19/19（新增：按语种判定、日语夹英文句、逐行补罗马音两条路、v2 缓存作废），歌词新来源回归 24/24（新增：日语只缺罗马音会去补、中文逐字齐了不搜也不查新来源），TTML 17/17。
- 网易云「我喜欢」540 首真实对比（配置副本；改前 = #196 的代码；两边都不带 Apple，条件一致）：

  | 指标 | 改前 | 改后 |
  |---|---|---|
  | 逐字过八成 | 71% | 73% |
  | 日语歌罗马音过八成（163 首） | 85.3% | 89.6% |
  | 外语歌有翻译过八成 | 98.4% | 98.4% |
  | 中位耗时 | 1.03 秒 | 0.67 秒 |
  | 中文歌中位耗时（216 首） | 1.13 秒 | 0.83 秒 |

**遗留与风险**
- 约一成日语歌罗马音仍不到八成，本地读音词典做不做等各平台全量实测（#199）后再定。
- Apple 是最慢的一路：#196 带 Apple 时中位 2.0 秒，这次不带 1.0 秒。不够好的歌都要等它（预算 4.2 秒）。
- 后端把「男：」「女：」「合：」开头的句子当署名行（短标签 + 冒号），不计入覆盖率、也不参与跨源配对；用户缓存 213 首里 3 首有。做对唱时一起处理（这类前缀本身就是「谁唱」的信息）。

---

## #196 — 2026-11-19 — 逐字歌词：修「自己的逐字被自己的规则丢掉」——行时间校准 + 跨平台逐行补

**背景**（用户 2026-11-19）：#195 后网易云歌仍有一半没逐字。用户让排查：「歌词我们是有的，是被自己的机制掐掉」。用户要求改完用他网易云 540 首的真实歌单对比。

**排查**（真实配置副本，只记计数）
- 网易云 120 首里 108 首主歌词不够好，补完后仍有 60 首没过八成；其中只有 8 首是任何来源都没逐字，52 首「有逐字来源但被合并拒掉」，绝大多数卡在「整首八成的行正文要完全对上」（实测只对上 55%～75%）。
- 更大的问题在网易云自己身上：44 首自带整首逐字却被判成没有——2471 行里 1330 行逐字和普通行正文一样、只是开头差超过 250ms（中位 430ms，九成在 1.1 秒内）。前端挂逐字也是同一条 250ms 规则，所以用户确实看不到。

**改动**（`lyricAlignment.ts`、`lyricService.ts`，前端不改）
- `pairRowsToWords`：普通行 ↔ 逐字行配对，正文相同、时间差 ≤1.2 秒、顺序一致。
- `snapLinesToWords`：每份取回的歌词先把普通行（连同翻译、罗马音）挪到逐字时间；前端原有的 250ms 规则就都能挂上。
- `mergeWordsByLine`：跨平台逐行补，取代「整首八成对上才整份采用」；保留至少 3 行、中位差 ≤0.6 秒两道保险。固定偏移对齐那条路也先校准对方，整份换逐字没更多时再逐行补。
- `LyricService`：依次合并完后再比「主歌词只配一个来源」的结果，逐字行更多就换（实测有一首被先合并的 AMLL 占住，QQ 补不进去：0.43 → 修后 33/35 行）。
- 测试：`lyric-regression` 改两处前后不一致的旧样例（只改了对方普通行、没改逐字行），新增 2 项（行时间校准、逐行补），共 17 项。
- 提交说明：代码与 ARCHITECTURE 先随 51a5fc5 提交（当时文档脚本中途失败，提交命令没串在它后面），NOTES / 完成度表 / 快照 / 本条随下一个提交补上。

**验证**
- `pnpm build`、`pnpm qa:backend`（全绿）、`pnpm qa`（控制台错误 0）、`pnpm build:desktop`。
- 网易云「我喜欢的音乐」540 首全量，改动前（#195）/ 改动后各在独立进程里跑完整歌词链（含 AMLL、Apple），同一把尺子（和前端挂逐字的规则一致）：逐字过八成 286 → 400（53% → 74%）；按行算 61.2% → 82.6%；翻译过八成 314 → 314；取歌词用时中位 4.2 → 2.0 秒、95% 4.7 → 4.2 秒（网易云自带逐字的歌直接够好，不再去别家找）。
- 逐首对比：268 首变好、267 首不变、5 首变差——1 首是自带逐字校准后 0.83 已过八成、按规则不再补（改动前是借 QQ 到满分）；1 首两平台歌词版本不同（网易云 62 行只有 24 行在 QQ 里），改动前是网易云那次超时直接用了 QQ；3 首是跑的过程中网易云偶发取不到。

**遗留**：约一成歌任何来源都没逐字；两平台歌词版本不同时只能补正文相同的行。

---

## #195 — 2026-11-19 — 歌词新来源：AMLL 社区逐字歌词库与 Apple 逐字歌词；后端链路总览

**背景**（用户 2026-11-19）
- 第二阶段按功能横向补全，用户定先做歌词来源；方案（两个新来源并进现有补全流程、只补缺口、第一版不显示背景人声和对唱）经用户确认。
- 用户说自己对后端机制「有点失控、理不清路径」：画了播放 / 歌词 / 评论详情三条链路的总图，写进 ARCHITECTURE。

**调研实测**（用户真实配置副本，只记计数）
- AMLL（`api.amll.dev`）：按网易云 / QQ 数字 / Apple / Spotify id 或 isrc 都能查；QQ songmid 查不到。用户网易云 150 首命中 24 首，全是逐字。
- Apple `syllable-lyrics`：用户资料库 60 首 59 首有歌词（37 逐字）；带 `l=zh-Hans-CN&extend=ttmlLocalizations` 附中文翻译；网易云的歌去 Apple 目录搜，40 首配上 33 首、21 首逐字。
- 参考项目的 TTML 解析库是 AGPL，自写解析器。

**改动**（代码由 implementer 子代理写，中途网络断开一次后续上；主对话审查、收紧一条规则、真实文件与真实账号验证）
- 新增 `parsers/ttml.ts`（TTML 子集解析 + `fromTtml`）、`services/amllLyrics.ts`、`services/appleMusicLyrics.ts`、`services/lyricSourceIds.ts`。
- `LyricService.fetchLyric(track, signal, origin?)`：主歌词不够好时，AMLL / Apple 与网易云 / QQ / 酷狗搜索并行，按 AMLL → Apple → 网易云 → QQ → 酷狗合并；各自有预算，失败不影响其余。
- 主对话收紧：AMLL 第二轮用的是按歌名搜到的那首的 id，命中后不算「按 id 确认的同一录音」，没有主歌词时仍按那首时长核对（差 >2 秒只给整句）；补了对应回归。
- 页面引擎白名单放行 `ttml` / `ttmlLocalizations`（≤2MB）和搜索结果；`AppleMusicClient` 加 `syllableLyrics` / `searchCatalogSongs`。
- 前端：兜底播放时歌词请求多带原曲（`origin`），缓存键不变；开发者面板显示「AMLL 社区库」「Apple Music」和合并链。
- 测试：`ttml-regression`（17）、`lyric-sources-regression`（23）、引擎回归 +3，接入 `qa:backend`。fixture 全是编的句子。
- 文档：ARCHITECTURE 新增「后端链路总览」（两张图）与「歌词新来源」，HANDOFF / AGENTS 恢复路径指向总览；NOTES、完成度表（逐字 / 跨平台补全两行、缺陷清单第 1 条）、快照。

**验证**
- `pnpm build`、`pnpm qa:backend`（全绿）、`pnpm qa`（控制台错误 0）、`pnpm build:desktop`。
- 真实 AMLL 文件：日文歌翻译 + 罗马音 54/54、英文歌翻译 85/85，背景人声里的翻译随背景人声丢掉；逐字行全部识别。
- 前后对比（真实配置副本，去掉 Spotify 令牌、不带歌词缓存）：网易云「我喜欢的音乐」抽 120 首——逐字过八成 现有 53 → 加 AMLL 60 → 再加 Apple 60；翻译过八成 67 / 68 / 67；用时中位 1.5 → 2.2 秒、95% 3.1 → 4.7 秒（只有主歌词不够好的歌才多等）。AMLL 在 8 首、Apple 在 10 首里参与了合并。Apple 资料库 26 首（实际经 QQ 出声）本来就 26/26 完整。
- 第一次对比时网易云接口大面积超时（用户确认是网络波动），结果作废后重跑。

**遗留**
- 瓶颈在合并对不上：剩下一半没逐字的网易云歌，QQ / Apple 大多有逐字，但时间轴或分句对不上被拒。下一步先统计卡在哪条规则。
- 背景人声、对唱信息第一版丢掉；要显示需先出样张。

---

## #194 — 2026-11-19 — 平台 logo：恢复彩色；QQ / Spotify / Apple Music 换新图；清理不用的 logo

**背景**（用户 2026-11-19）：各家平台图标全是黑白，看着奇怪，要恢复彩色；用户在 `docs/logo/` 放了 QQ、Spotify、Apple Music 的新 logo，要换上看效果。桌面验收两轮后满意。

**改动**
- `components/dock/left-panel.css`（歌单筛选小图标）、`right-panel.css`（账号列表图标）：去掉 `grayscale(1) brightness(1.2)`，显示品牌原色；选中 / 未选的透明度区分不变。这个单色处理来自设计审查记录第 14 条，冻结的 `NEBULA_UI_SYSTEM.md` 里没写；本次在 §9 两侧 Dock 表格下补一条「平台图标用品牌原色」，记为用户确认的规范。
- `components/platforms.ts`：QQ → `QQmusic logo.png`、Spotify → `spotify logo.png`、Apple Music → `apple music.jpg`。
- 素材处理（原图已备份在草稿目录）：Spotify 原图四周有约 8px 白边，裁掉并往绿色圆内多收 3px，圆形显示时没有浅色描边；文件名 `soptify` 笔误改正。Apple Music 原图是 576×432 横图、图标在中间带浅灰底，裁成只含红色方块的 266×266 方图（圆形裁切只切掉方块圆角，看不到灰底，图标也放大了）。
- 删除不再引用的 logo：`QQ_Music2023.svg.webp`、`spotify-logo.webp`、`bodian.png`、`Apple_Music_icon.svg.webp`（Apple 交接文档里的路径同步改）。`docs/logo/` 现在只剩九家在用的 logo 和壁纸库用的 `wallpaper-engine.webp`。
- 补记：`QQmusic logo.png` 的第一版在 #192 被误带进了提交（当时用了「全部加入」），本条是它的正式接入。

**验证**：`pnpm build`、`pnpm qa`（控制台错误 0）、`pnpm build:desktop`；用户桌面看过两轮效果后确认。

---

## #193 — 2026-11-19 — QA 播放用例不再依赖外网；记下用真实账号副本测试的做法

**背景**（用户 2026-11-19）
- `pnpm qa` 的「重新播放成功后置灰恢复」11-18～19 连续多次失败：演示曲目的音频取自外网 soundhelix.com，网慢时 15 秒内播不起来。#191 收尾时用改动前的代码对照也是同样失败，确认与代码无关。用户让顺手根治。
- 用户定：以后开发直接用他当前登录着的账号（真实配置的副本）测试；Apple Music 实验时单独登录的两份实验配置删掉（在草稿目录，不在仓库，已删）。

**改动**
- `scripts/qa.cjs`：用 Playwright 的 `page.route` 把发往 soundhelix.com 的请求就地拦下，返回本地生成的 4 分钟静音 WAV（8kHz 8 位单声道，约 1.9MB）；用例代码和演示曲目的地址都不变。原来空域歌词那一项用的 20 秒 data URL 改为同一个生成函数。新增断言：本地 WAV 至少被用到一次（防止以后改了演示地址、拦截悄悄失效）。
- 文档：HANDOFF 环境速查、快照待办、PROJECT 测试说明去掉「偶发失败重跑即过」；NOTES「真实数据测试的做法」补上 Apple Music 的登录在 `Partitionsapplemusic-login`、测 Apple 要连分区一起复制，以及用户「直接用当前登录的账号测试」的约定。

**验证**：`pnpm build` 后 `pnpm qa` 连跑 3 次全部通过（置灰恢复 3/3，本地 WAV 每次被用 12 次，控制台错误 0）；进度条跳转按 240 秒时长断言正常。

---

## #192 — 2026-11-19 — Apple Music 歌单列表补上曲目数

**背景**（用户 2026-11-19 桌面验收）：Apple Music 登录、导入、播放验收通过；歌单列表里每张歌单后面没有「N 首」。原因是 Apple 的资料库歌单列表接口不给曲目数，#191 把 0 藏掉了。用户要求补上。

**改动**
- `electron/appleMusicEngine.cjs`：新增 `callMany(reqs)`：一批请求只占队列里一个位置，在页面里用同一个读取函数限并发（6）并行跑，结果按顺序返回（最多 60 个）；校验、精简、令牌不出页面与单个请求相同。
- `applemusicAdapter.ts`：`libraryPlaylistTrackCounts` 批量读每张歌单 `tracks?limit=1` 的 `meta.total`；`fetchMyPlaylists` 用它补曲目数，缓存 5 分钟（用户可能在手机上改歌单），导入歌单时顺手记下实际数量；最多等 8 秒，超时、页面没就绪、单张失败都不影响歌单列表，读不到的仍不显示数量（结果晚到也写缓存，下次刷新就有）。
- 回归：适配器 +3（批量读与排序、缓存与重试、失败降级），页面引擎 +3（一次执行与并发上限、校验与 notReady、与单个请求共用队列）。
- 文档：完成度表、ARCHITECTURE、NOTES；快照与完成度表记 #191 用户验收通过（补记在本条）。

**验证**
- `pnpm build`、`pnpm qa:backend`（Apple Music 适配器 22/22、页面引擎 24/24，全绿）、`pnpm build:desktop`。
- `pnpm qa`：控制台错误 0；只有「重新播放成功后置灰恢复」没过——外网测试音频（soundhelix）这会儿很慢，#191 收尾时用改动前的代码对照跑过也是同样失败，与改动无关（本条只改后端）。
- 日常账号配置副本实测：12 张歌单曲目数全部取到（286、2、128、34、646、39、57、60、49、48、124、241，与导入数量一致；646 那张导入后去重为 644），歌单列表接口总耗时 1.7 → 2.1 秒。

**遗留**：Apple 的数量含重复的歌，个别歌单列表数比打开后多一两首。

**验收**：2026-11-19 用户桌面验收通过（曲目数都显示）。

---

## #191 — 2026-11-19 — 接入 Apple Music：官方网页内登录、我的歌单、歌单导入、跨平台播放

**背景**（用户 2026-11-19）
- 平台扩展最后一家。用户拍板令牌路线 A：在官方网页播放器里读，令牌不出页面（免费、不抓令牌）。
- 开工实验（交接文档第五节）全部通过：Electron 43 没有 Widevine，但 music.apple.com 能加载、MusicKit 能初始化；未登录能读公开歌单；Apple ID 在页面里直接登录，不弹新窗口；重启后仍登录。
- 用户第一个测试号没有订阅：资料库接口一律 400 / 40015，订阅状态 `active:false`。换用户有订阅的日常账号（12 张歌单、1165 首）补测资料库，发现三处与交接文档假设不同（资料库曲目没有 isrc、id 有 `i.` / `a.` 两种开头、歌单不给曲目数），按实测改了实现。

**改动**（代码与测试由 implementer 子代理按主对话定的设计写，主对话审查、按实测修正、真实账号实测）
- 新增 `electron/appleMusicEngine.cjs`：从不挂载的页面视图（分区 `persist:applemusic-login`），懒加载；在页面里串行执行固定的读取函数，按白名单精简结果，令牌不出页面；登录时把视图交给内嵌弹窗，登上自动收起；退出时取消授权并清空分区；导航只放行 `*.apple.com`。
- 新增 `src/main/adapters/applemusicAdapter.ts`（客户端、错误分类、我的歌单、资料库 / 公开歌单、首歌封面）与 `src/main/login/applemusicLogin.ts`（不含凭据的登录标记，没有标记不唤起页面）。
- 接入：`types.ts`、`adapters/index.ts`（链接识别 `music.apple.com/{地区}/playlist/…/pl.…`）、`index.ts`、`cookieStore.ts`、`http.ts`、`coverService.ts`（mzstatic 1000 图）、`login/index.ts`、`ipc.ts`（登录通道、导入提示文字）、`electron/main.cjs`（引擎注入、登录、退出清理、封面跨域放行）、`preload.cjs`。
- 前端：logo、平台顺序（YouTube Music 之后）、`AccountDock` 的 Apple Music 登录（三步说明 + 需要有效订阅）；拉歌单失败的原因只对 Apple Music 显示（子代理原本对所有平台生效，主对话收窄：其他平台的失败消息不一定是写给用户看的中文）；歌单列表 / 详情头对 Apple Music 的 0 首不显示数量；各处平台名列表。
- 测试：新增 `applemusic-regression`（19 项）、`applemusic-engine-regression`（21 项，读取函数在假页面里真跑，断言令牌带不出来），接入 `qa:backend`；`import-regression` 加 Apple Music 样例（九平台）。
- 文档：完成度表加 Apple Music 列、缺陷清单更新；ARCHITECTURE、NOTES、README、PROJECT（平台名单补全）、快照、交接文档顶部写明实测结论。

**验证**
- `pnpm build:desktop`、`pnpm build`、`pnpm qa:backend`（全绿）、`pnpm qa`（控制台错误 0）。
- 真实账号实测（用实验时日常账号登录过的独立配置启动正式版 `main.cjs`，不碰用户真实配置；只记计数）：
  - 登录前 `getAccount` 为空且没有加载 Apple 页面；页面已登录时点登录直接成功、不弹窗（3.5 秒）；账号 valid、会员 true，昵称回退「Apple Music 用户」（没有社交资料）。
  - 我的歌单 12 张，封面 12/12（1 张靠首歌补）；12 张全部导入，最大 644 首约 10 秒；有目录 ID 的歌 isrc 基本齐全（如 286 首里 282）。
  - 两张歌单（49、48 首）是自己上传、匹配不上目录的歌：只有歌名，没有歌手、封面、isrc。
  - 跨平台播放抽查 15 首（游客兜底，这份配置没登其他平台）命中 12 首（网易云 11、酷狗 1）；歌词 5/5。
  - 公开歌单链接导入 50 首，isrc 50/50。
  - 重启后启动核验即 valid。

**遗留**
- 待用户桌面验收（登录弹窗的样子、换号、没订阅号的提示文字）。
- 本平台逐字歌词（`syllable-lyrics`）、本平台出声（DRM）、搜索归第二阶段；自己上传的歌跨平台基本找不到。

---

## #190 — 2026-11-19 — 用户画像沟通口径统一

**背景**（用户 2026-11-19）：新窗口接手时发现 `USER_PROFILE.md` 还写着「按新手水平解释」，与 #189 后的 HANDOFF 矛盾。用户定：按「用户是开发者，不要讲得太浅」，但不要太技术性。

**改动**（只改文档）
- `USER_PROFILE.md` §1：改为讲到功能和效果层面（做了什么、影响什么、怎么验），少堆实现细节和术语；git 操作可多说一句。
- `HANDOFF.md` §1 第 8 条同步补上「也不要太技术性」。

**验证**：新窗口基线 `pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿（控制台错误 0）；本条只改文档。

---

## #189 — 2026-11-18 — 结项收尾：快照改写为现状，HANDOFF 约定更新

**背景**：本窗口结项，换新窗口（可能换 Agent 或模型）继续 Apple Music。

**改动**（只改文档）
- `CONTEXT_SNAPSHOT.md`「当前状态」改写为现在的样子：8 个平台的现状、平台扩展只剩 Apple Music（未开工、令牌路线等用户拍板、第一步是需要用户登录的实验）、本轮经用户拍板的关键决策、待验收为无、待办补上 YouTube 本平台音频（可选）和 QA 偶发失败；删去已过时的「待用户确认」「内嵌窗口待验收」条目。
- `HANDOFF.md`：沟通语言改为「回复和过程说明一律简体中文、用户是开发者不要讲得太浅」（替换旧的「按新手水平解释」）；产品原则加「全平台开发者视角」「登录体验」；环境速查更新 `qa:backend` 覆盖范围，记下 QA「置灰恢复」偶发失败。
- `APPLE_MUSIC_HANDOFF.md`：模板提交改为按编号用 `git log --grep` 查，不写死哈希。

**验证**：收尾时 `pnpm build`、`pnpm qa:backend`（15 组全绿）、`pnpm qa`（控制台错误 0）全部通过；本条只改文档。

---

## #188 — 2026-11-18 — Apple Music 接入交接文档；YouTube Music 验收与可选优化记档

**背景**（用户 2026-11-18）
- YouTube Music 登录成功、资料拉取正常，重启掉登录已由 #187 修好；「赞过的视频」里的非歌曲视频播不了，用户定：接 YouTube 本平台音频记为可选的下一项优化，暂不调研，YouTube Music 做到这里停手。
- 用户要结项换新窗口，要求把 Apple Music 的调研结果落到文档，保证新窗口能接着做、不必重新调研。

**改动**（只改文档）
- 新增 `docs/project/APPLE_MUSIC_HANDOFF.md`：已定的事（顺序、用户有订阅账号、令牌路线未定、界面偏好）、协议事实（开发者令牌 + 用户令牌、页面内 MusicKit 调用方式、接口路径与字段、isrc、中国大陆地区重定向、DRM 与 Electron 无 Widevine）、三条令牌路线对比与推荐（官方页面里读，令牌不出页面）、按现有结构的落地方案、开工第一个实验与失败后的分支、folia 参考文件位置、测试规矩。
- 快照：YouTube Music 改为验收通过并记下可选优化；下一步指向 Apple 交接文档。
- 完成度表：YouTube Music 登录方式改 ✅；待办里记「接 YouTube 本平台音频」为可选的下一项优化；Apple Music 指向交接文档。
- 文档索引加交接文档。

**验证**：只改文档，不涉及代码。

---

## #187 — 2026-11-18 — 修 YouTube Music 重启后显示未登录

**背景**（用户 2026-11-18）
- YouTube Music 登录成功、资料正常，但关掉软件再打开，登录状态就没了。

**原因**
- 令牌其实已经存下（配置里有 ytmusic 记录，后端启动核验也是 valid）。问题在前端：启动时 `useAccounts` 只对登录方式是 qr / oauth / window 的平台探活，#185 新加的 device 不在白名单里，所以启动后从没查过 YouTube Music。

**改动**
- `hooks/accounts/useAccounts.ts`：启动探活改为「除了暂不可用（unavailable）都查」，以后新增登录方式不会再漏。

**验证**
- 用户配置副本（已去掉 Spotify 令牌）：后端 `getAccount` 启动即 valid；Electron 启动后不做任何操作，页面里已有 YouTube Music 的「赞过的视频」歌单，未登录平台只剩副本里本来就没有的 Spotify、酷我。
- `pnpm build`、`pnpm qa`。

---

## #186 — 2026-11-18 — YouTube Music 设备码登录界面：可点击链接、点击复制代码、步骤说明

**背景**（用户 2026-11-18）
- 设备码登录对多数人是陌生的：要获取代码、再去浏览器打开网址。希望网址做成可点击的链接（默认浏览器打开，同时保留可复制），代码点一下就复制，步骤写详细一点。

**改动**（`AccountDock.tsx` 的 `YtmusicLogin`、`dock/right-panel.css`）
- 获取代码前：三步说明（获取代码 → 浏览器里粘贴并允许 → 自动登录，用浏览器里已登录的 Google 账号、不在软件里输密码）。
- 获取代码后：
  - 代码整块是按钮，点击复制，下方提示「点击复制代码」/「已复制」（1.6 秒后恢复）。
  - 三步说明里给出授权页链接：点击用默认浏览器打开（同时复制代码），文字可选中；旁边「复制链接」。
  - 主按钮改为「复制代码并打开授权页」，次按钮「代码过期了？重新获取」。
- 样式只用现有变量；hover 只让文字变亮 / 链接加下划线，没有背景、外框、发光。

**验证**
- `pnpm build`、`pnpm qa`。
- Electron 冒烟（隔离空配置，不截图，没点打开以免拉起浏览器）：点代码后剪贴板内容与代码一致、提示变「已复制」后恢复；「复制链接」复制完整地址；链接 href 正确、可选中；步骤 3 条；控制台错误 0。

---

## #185 — 2026-11-18 — 接入 YouTube Music：设备码登录、我的歌单、歌单导入、跨平台播放

**背景**（用户 2026-11-18）
- 平台扩展第三家。用户希望拉起浏览器的登录用默认浏览器、复用浏览器里已有的登录，不开空白浏览器实例。
- 调研与实测：Google 现在只认 YouTube 电视端身份签的 OAuth 令牌，YouTube Music 网页端接口带它一律 400。用户授权一次实测：电视端能读资料库、赞过的视频（175 个，12 页）、歌单；读不出「赞过的音乐」。给出两条路线（设备码 / folia 式独立浏览器窗口），用户选设备码。

**改动**（适配器、登录、前端、测试由 implementer 子代理写，主对话审查、真实账号实测并补 LL 过滤）
- 新增 `src/main/adapters/ytmusicAdapter.ts`：`YtmusicClient`（客户端身份运行时从 youtube.com/tv 脚本抓取、设备码、换令牌、续期单飞、youtubei 调用、未登录匿名读）与 `YtmusicAdapter`（我的歌单合并两处资料库、LL 第一并叫「赞过的视频」、跳过 WL / LM / RD；歌单翻页；曲目映射：Topic 频道去尾、「歌手 - 歌名」拆分、去掉 (Official Video) 之类括注、时长、缩略图）。「赞过的视频」丢掉超过 15 分钟的视频（实测混着播客和几小时的游戏实况）；同页重复的 videoId 只收一次。
- 新增 `src/main/login/ytmusicLogin.ts`：`kind: 'device'`，沿用 createQr / pollLogin 通道；device_code 不下发前端；轮询频率按 Google 的 interval 控制；成功后先读昵称再存令牌；账号信息读 accounts_list（昵称、头像、Premium 标记）。
- 接入：`types.ts`（Platform 加 ytmusic）、`adapters/index.ts`（注册、链接识别 music.youtube.com / youtube.com / youtu.be 带 list）、`cookieStore.ts`、`http.ts`、`ipc.ts`（`onCookieClear` 多传清除前的记录，用于退出时撤销令牌）、`electron/main.cjs`、`coverService.ts`（ytimg / ggpht / googleusercontent，候选 maxresdefault → hqdefault）。
- 前端：logo、平台顺序（Spotify 之后）、登录说明；`AccountDock` 新增设备码登录（大号代码、「在浏览器中打开」并复制代码、「重新获取」）；各处平台名列表。
- 测试：新增 `scripts/ytmusic-regression.mjs`（23 项）并接入 `qa:backend`；`import-regression` 加 ytmusic 样例（八平台）。
- 文档：完成度表加 YouTube Music 列；ARCHITECTURE、NOTES、快照、README。

**验证**
- `pnpm build`、`pnpm qa:backend`（ytmusic 23/23、import 12/12 等全绿）、`pnpm qa`（控制台错误 0）。
- 用户配置副本（已去掉 Spotify 令牌）注入实测授权：过期令牌自动续一次；账号 valid、昵称和头像取到；我的歌单 4 张，四张都能拉全，曲目都有歌手、时长、封面；封面原图 1280×720；公开歌单匿名导入 182 首；合辑链接报中文错误；日志不含令牌。
- 跨平台播放抽查 22 首命中 8 首（都走 QQ）：没命中的除了翻唱、现场、罗马音歌名的歌，其余是播客和游戏实况——因此加了 LL 的 15 分钟过滤。
- Electron 冒烟（隔离空配置，不截图）：账号页 YouTube Music 详情能拿到代码，显示「在浏览器中打开」「重新获取」，控制台错误 0。

**遗留**
- 「赞过的音乐」（LM）读不出，用「赞过的视频」代替；要补需加独立浏览器窗口登录作为第二种方式。
- 没接 YouTube 本平台音频与歌词；罗马音标题的日文歌跨平台找不到。
- 依赖 YouTube 电视端身份这条未公开的路，Google 再改规则可能失效。

---

## #184 — 2026-11-18 — 酷我 / 波点头像；空封面歌单用首歌封面补；内嵌登录页按宽度自动缩放

**背景**（用户 2026-11-18 验收反馈）
- 汽水、Spotify、壁纸库内嵌、波点全链路验收通过；登录弹窗样式通过。
- 酷我、波点都没有用户头像；酷我「我喜欢听」歌单没有封面，显示空白，要求用歌单第一首歌的封面补。
- 登录弹窗尺寸固定，官网页面只显示左上角，登录按钮在右侧的网站要拖横向滚动条。

**改动**
- 酷我账号：头像 Cookie `pic3` 外面带一层双引号，以前被判成无效地址；去引号后读出。昵称改读 `uname3`（原来读的 `username` 不存在）。微信 / QQ 第三方头像 `/132` 换原图 `/0` 并升 https，酷我图床保持 http。
- 波点账号：资料接口 `users/login` 的 GET 实测一律 HTTP 500，头像从来没取到过；改从核验时本来就请求的 `playlist/userCreate` 读作者字段（`author.icon / name / isVip` 或平铺的 `creatorIcon / creatorName`），只认作者是本人的歌单。不再调用 `users/login`，原来随它的换发 token 写回也一并去掉（该接口从未成功过）。
- 空封面歌单：`PlatformAdapter` 新增可选的 `fetchPlaylistFirstCover`；`nebula:login:playlists` 对空封面的歌单（最多 8 张）补第一首的封面，进程内缓存；没实现快捷接口的平台退回整份 `fetchPlaylist`。歌单导入 / 详情的封面同样用 `firstTrackCover` 兜底。酷我实现快捷接口（只取 5 首）。
- 内嵌登录页：`embeddedSheet.cjs` 新增 `createWidthFitter`——页面加载完、弹窗宽度变化（停下 200ms）时回到 100% 量 `scrollWidth`，比可视宽度大就整页缩小到刚好放下（下限 0.5）；接管来的视图关闭时恢复原缩放。登录弹窗宽度 900 → 1100（与壁纸库一致），高 700 → 760。

**验证**
- `pnpm build`、`pnpm qa:backend`（酷我 11/11、波点 18/18、内嵌页面宿主 15/15 等全绿）、`pnpm qa`（控制台错误 0）。
- 用户配置副本（已去掉 Spotify 令牌）：酷我头像（微信原图）、昵称、「我喜欢听」补上的首歌封面都能取到（HTTP 206 image/jpeg）；波点核验 valid，头像（QQ 头像）、昵称取到。
- Electron 冒烟（隔离空配置，不截图）：QQ、酷我登录页在 1440×900 下 100% 无横向溢出；窗口缩到最小（1024）约 0.87 无溢出；再放大回到 100%。第一版沿用「记下的最大宽度」时酷我放大后停在 0.867，改为每次回到 100% 重量后通过。

**遗留**
- 波点没有自建歌单的账号拿不到头像（昵称回退到登录时存的）。
- 适配只按宽度；页面高度不够时仍是竖向滚动（正常）。

---

## #183 — 2026-11-18 — 登录页、壁纸库改为软件内弹窗；Spotify 改默认浏览器授权；修汽水封面空白

**背景**（用户 2026-11-18）
- 登录时弹出的窗口、壁纸库都是带系统标题栏和菜单栏（File Edit View Window）的独立窗口，要求改成软件内的设计、风格一致。
- Spotify 在授权窗口里用 Google 登录，提示「此浏览器或应用不安全」，登录失败。
- 希望拉起浏览器授权的登录改用默认浏览器，复用浏览器里已有的登录。
- 汽水登录成功、歌单也读到了，但歌单封面部分空白，歌曲全部没有封面。

**改动**（内嵌与 Spotify 由 implementer 子代理写、主对话审；汽水封面主对话改）
- 内嵌页面弹窗：
  - 新增 `electron/embeddedSheet.cjs`（弹窗宿主，同一时间一个，第三方页面是主窗口里的 `WebContentsView`，圆角 14）和渲染端外壳 `components/LoginSheet.tsx`。外壳同信息弹窗：G3、22px、遮罩是同级一层、右上角关闭、Esc / 点遮罩关闭，进出 0.28s。样式加在 `modals.css`，只用现有变量。
  - QQ、酷我的官方登录页改走弹窗宿主，Cookie 轮询与成功判定不变。
  - 汽水改为扫码类登录，二维码显示在账号面板；签名引擎从隐藏窗口改为不挂载的 `WebContentsView`，二次验证（2046）时显示在同一个弹窗里，弹窗被关就取消验证。删除 `createQishuiLoginWindow`。
  - 壁纸库：桌面版也用应用内的 `WallpaperPicker`，外壳改为信息弹窗规格（宽 1100、高 84vh，网格是唯一滚动容器、悬浮滚动条）；删除独立窗口 `view=wallpaper` 和 `nebula:wallpaper:open` / `applied` 等 IPC，旧样式从 `styles.css` 删除。
- Spotify：授权页改用 `shell.openExternal` 在默认浏览器打开（PKCE、本机回环 5588、换令牌不变），回调页显示「Spotify 已授权，可以回到 Music Nebula 了。」或失败提示；10 分钟超时；账号面板等待时显示「已在浏览器打开 Spotify 授权页，完成后会自动回到这里」。
- 汽水封面：
  - 实测（用户配置副本，已去掉 Spotify 令牌）图床 `p3-luna.douyinpic.com/img/<uri>` 不带尺寸后缀一律 400；`~c5_宽x高.jpg` 正常（超过原图时给原图，这张 1417 像素）；`~tplv-obj.image` 给原图。
  - `qishuiCoverUrl` 默认补 500 像素后缀（歌单仍 300）；公开搜索结果的封面也走它；`coverService` 的汽水原图候选改为 `~tplv-obj.image`，不再整个去掉后缀。
  - 图床不带跨域头，星云小封面和取色会加载失败：主进程给 `*.douyinpic.com` 的响应补跨域头。
- 测试：新增 `embedded-sheet-regression.mjs`（12 项）；`qishui-login-regression` 改写为 8 项（扫码适配器、轮询映射、单飞、验证页经弹窗显示与取消）；`qq-session-regression` 改用假的弹窗宿主（22 项）；`metadata-regression` 加汽水封面用例。
- 文档：完成度表 QQ / 酷我 / 汽水 / Spotify 的登录方式与汽水封面、我的歌单几格；ARCHITECTURE 新增「内嵌页面弹窗」并更新加平台清单；NOTES 记汽水封面；快照记 YouTube Music 登录的可选路线。

**验证**
- `pnpm build`、`pnpm qa:backend`（内嵌宿主 12/12、汽水扫码 8/8、QQ 会话 22/22、封面 6/6 等全过）、`pnpm qa` 全绿，控制台错误 0。
- 隔离配置的 Electron 冒烟：QQ 登录弹窗里恰好一个内嵌视图，位置与外壳正文区一致，窗口缩放后跟随；点叉后视图移除、返回「登录窗口已关闭」；酷我弹窗打开时再开 QQ 会顶替；壁纸库在应用内打开（86 张卡片），全程只有一个窗口。
- 汽水签名引擎在不挂载的视图里取二维码、真实查询一次都正常；挂到弹窗、收起后页面保留。
- 汽水封面（用户配置副本）：4 张歌单封面、抽查歌曲封面全部 200 / 206 图片。
- Spotify 新流程用假浏览器跑了成功、拒绝、超时三条路径；浏览器里的 Google 登录待用户实测。

**遗留**
- 真实的汽水 2046 验证页、Spotify 用 Google 账号授权，都要用户实测。
- 主窗口自己的默认菜单栏（File Edit View Window）还在，用户没提，未动。

---

## #182 — 2026-11-18 — 接入波点音乐：扫码登录、我的歌单、分享链接导入、播放

**背景**：平台扩展第二家。用户给了一条真实的波点歌单分享链接和 logo。

**协议来源**：PyBodian（MIT，github.com/MoeclubM/PyBodian）的请求参数与签名规则，代码自写。folia 用的 `bodian-music-api` 是 AGPL，未引用其代码。

**改动**（implementer 子代理写，主对话审）
- 新增 `adapters/bodianAdapter.ts`：
  - 主站 `bd-api.kuwo.cn`，桌面客户端请求头，设备号登录后持久化；签名 `md5("kuwotest" + 排序后的查询字母数字 + 请求体摘要 + 路径)`。
  - 播放接口是「带请求体的 GET」，全局 fetch 发不了，改用 `node:https` 自建传输（gzip、超时、8 MB 上限、跟随取消，保留证书校验）。
  - 读歌单：歌单 id 记成 `<歌单id>:<source>`（自建 / 红心 5，公开收藏 4，读错 source 会读不到）；按页读全。
  - 我的歌单：红心歌单排第一，加自建歌单和收藏的歌单（收藏专辑先不放进来）；收藏列表过滤后空页仍继续翻。
  - 取链：先查播放权限，只有整首才取地址，试听、缺权益、地区限制（407）一律返回空交给跨平台兜底；音质 无损 → 320k → 128k 自动降档。
- 新增 `login/bodianLogin.ts`：二维码（波点 App 扫码）、轮询、确认后换取凭证；账号核验用自建歌单接口（实测假令牌只有它明确返回 -101「登录失效」），网络异常不判登出。
- 注册与规则：`Platform` 加 `bodian`；`PLAYABLE` 加 bodian；分享链接 `h5app.kuwo.cn/m/bodian/collection.html?playlistId=…&source=…` 识别为波点（排在酷我规则前）；封面保持原协议（歌单封面域名 https 证书不匹配）。
- 界面（复用现有组件）：账号页加「波点音乐」（扫码组件同酷狗），放在酷我后面；logo 用 `bodian.webp`；导入框提示、首页平台文字、搜索平台名加波点。
- 测试：新增 `scripts/bodian-regression.mjs`（18 项，离线，含 3 条签名固定向量）接入 `qa:backend`；导入契约扩到七平台。
- 文档：完成度表加「波点」列；README、快照更新。

**验证**
- `pnpm build`、`pnpm qa:backend`（波点 18/18、七平台导入 11/11 等全过）、`pnpm qa` 全绿，控制台错误 0。
- 联网实测（未登录）：二维码能生成；公开歌单（177 首）经链接识别和读取全部拿到，封面、时长齐全；未登录时播放权限只给试听、取地址返回「没有解锁付费歌曲」，签名被服务器接受。

**遗留（需要用户扫码后核对）**
- 整首的音频域名：试听在 `*.kuwo.cn`（已放行），整首若在别的域名会播不出来，需要补进音频代理。
- 播放权限里代表「可以放整首」的状态值、账号信息里昵称 / 头像 / 会员字段名、红心歌单的结构、扫码确认后是否直接带凭证。
- 本平台歌词（波点有逐字歌词接口）、搜索、兜底源、会员识别进路由都没做。

---

## #181 — 2026-11-18 — 修 Spotify 显示登录已过期、汽水二次验证页一直闪；酷我 logo 与验收

**背景**：用户验收酷我（#180）全部通过，并给了四个平台的 logo；同时报两个登录问题：
- Spotify 昨天真实登录过，今天显示「登录已过期」；
- 汽水扫码后的二次验证页只出现一瞬间，一直自己关自己开，无法完成登录（老问题）。

**Spotify 根因**（用户配置副本实测）
- 续期接口返回 `400 invalid_grant / Refresh token revoked`：用户配置里的续期令牌在第一次续期之前就被作废了。
- Spotify 的 refresh_token 是一次性的，续一次换一张新的、旧的作废。2026-11-18 主对话做 QQ 续期桌面实测（#178）时，用的整份配置副本里带着 Spotify 令牌，副本里的软件启动时续了期，用户那张随之作废。这是测试方法的问题。
- 代码也有同类缺陷：启动时账号页和兜底排序会同时查 Spotify，令牌过期时并发的几个请求各自续期，第二个拿已作废的旧令牌去续会失败，可能把整组登录吊销。

**汽水根因**
- 扫码窗口每 2 秒轮询一次，不等上一轮结束。服务器返回 2046 时，`checkQrConnect` 弹出验证页等用户操作；下一轮照样发查询、再次触发 2046、重新弹验证页，上一轮收尾又把窗口藏起来，所以验证页一直闪。

**改动**
- `spotifyAdapter.ts`：续期同一时间只发一次，并发调用共用结果；401 时若令牌已被别的请求换掉就直接重试；令牌写入超过 55 分钟就在请求前先续（`SPOTIFY_RENEW_AFTER_MS`）；续期不再跟随某个调用方的取消；失败只记状态码和错误码。
- `electron/main.cjs` 汽水扫码窗口：轮询同一时间只跑一个；`qishuiLogin.ts`：`checkQrConnect` 单飞，并发调用共用同一次查询。
- `components/platforms.ts`：接上酷我 logo；`docs/logo/` 收下四个平台的 logo，波点那张原图 238 KB，另存 256 像素的 `bodian.webp`（6 KB）供以后打包。
- 测试：`spotify-auth-regression` 新增 3 项（并发只续一次、提前续、吊销判过期）；新增 `qishui-login-regression.mjs`（3 项）接入 `qa:backend`。两组新用例在旧代码上都会失败。
- 文档：完成度表酷我列按验收改为 ✅（登录、我的歌单、链接导入、播放），汽水登录与 Spotify 续期两格更新；NOTES 新增「Spotify 续期」一节，「真实数据测试的做法」加一条：复制配置后先删掉 Spotify 令牌。

**验证**
- `pnpm build`、`pnpm qa:backend`（汽水扫码 3/3、Spotify 7/7 等全过）、`pnpm qa` 全绿，控制台错误 0。
- 真实复测需要用户操作：Spotify 重新授权一次（之后过一小时以上再看是否仍为已登录）；汽水重新扫码，看二次验证页能否正常完成。

---

## #180 — 2026-11-18 — 接入酷我音乐：登录、我的歌单、歌单播放

**背景**：用户定下平台扩展的顺序（酷我 → 波点 → YouTube Music → Apple Music），第一优先级是「能登录、能看到自己的歌单、歌单里的歌能放」，歌从哪取、歌词从哪来不限。酷我排第一。

**探路**（匿名，2026-11-18）
- 官网前端只有账号密码、短信、第三方登录，登录后写 `userid` / `sid` / `websid` 等 Cookie；没有「我的歌单」页面，也没有会话核验接口。
- 歌单服务 `nplserver.kuwo.cn/pl.svc`：`op=getlistinfo` 读歌单详情（不用登录），`op=getuserlist&uid=…` 读某个用户的歌单。
- 取链 `antiserver.kuwo.cn/anti.s?type=convert_url3` 匿名只给 128k；无版权 / 会员歌返回 200 加一段约 11 秒的提示音。

**改动**（implementer 子代理写，主对话审）
- 后端：
  - 新增 `adapters/kuwoAdapter.ts`：读歌单（分页拼全，封面换 500 图）、我的歌单（过滤系统占位项）、取链（识别提示音、按时长核对文件大小，不完整就返回空交给跨平台兜底），歌词首版不接，走现有跨平台补全。
  - 新增 `login/kuwoLogin.ts`：从 Cookie 读账号、昵称、头像；`validatePlatformCookie` 要求 userid 和 sid / websid。
  - `Platform` 加 `kuwo`；`songResolver` 的 `PLAYABLE` 加 kuwo（档位只有 128）；音频代理、请求头、封面服务放行 `kuwo.cn`；歌单链接识别 `kuwo.cn/playlist_detail/<id>` 和带 `pid=` 的链接。
  - 酷我不进兜底候选（暂不给别的平台兜底），也不参与搜索。
- 登录：`electron/main.cjs` 新增 `createKuwoLoginWindow`：独立分区 `persist:kuwo-login`，打开 `www.kuwo.cn/?login=open`（自动弹登录框），Cookie 齐全即保存并关窗；退出登录时清空该分区。IPC、preload、前端类型一并接好。
- 界面（只复用现有组件和样式）：账号页加「酷我音乐」，登录方式「在酷我官网登录：账号密码、短信或 QQ / 微信」；平台顺序放在酷狗后面；logo 素材未到，图标位先显示「酷」字或不显示；导入框提示、首页平台文字、搜索平台名、分享链接加酷我。
- 测试：新增 `scripts/kuwo-regression.mjs`（10 项，离线）接入 `qa:backend`；`import-regression` 扩到六平台。
- 文档：完成度表加「酷我」列（第四版）；ARCHITECTURE 新增「加一个平台要改的地方」；NOTES 记酷我的坑；README 平台表加酷我；快照记平台扩展的进度。

**验证**
- `pnpm build`、`pnpm qa:backend`（酷我 10/10、六平台导入 10/10、路由 20/20 等全过）、`pnpm qa` 全绿，控制台错误 0。
- 联网实测（匿名）：导入公开歌单 104 首（分页拼全），封面 12/12 可取；前 12 首里 4 首酷我直出可播（Range 206，确认是 mp3），8 首是提示音、被识别后交给兜底；经音频代理播放正常。

**遗留**
- 待用户用真实账号验收：登录窗口 → 我的歌单 → 播放。
- 登录后能否拿到 320k / 无损和会员歌、带 sid 能否读到私密歌单、「我喜欢听」能否读出歌曲，都要真实账号核验。
- 登录核验和过期提示没有（官网没有核验接口）；本平台歌词、搜索、兜底源都没做；logo 待补。

---

## #179 — 2026-11-18 — 完成度表按实测证据校正；记下全平台开发原则

**背景**：用户要求完成度表按现状改正错误，以后每次后端变更都同步更新；并纠正排优先级的视角：按全平台 × 全功能，不按开发者自己登录了哪些账号。

**改动**（纯文档）
- `docs/project/PLATFORM_MATRIX.md`：
  - 加第三版说明和维护约定；
  - 酷狗歌词：逐行、逐字、翻译注明是 #145 单曲实测；罗马音、跨平台补全改为 ☑️（只写了代码，没测过）；
  - 汽水歌词：逐行、逐字、翻译、跨平台补全从 ✅ 改为 ☑️（后端整修后没有实测）；汽水登录注明 2026-08 实测可用、整修后未复测；
  - 缺陷第 9 条（日语读音本地生成）记下用户决定：暂缓，先把歌词来源扩展到极致。
- `docs/meta/USER_PROFILE.md`：新增「开发者视角排优先级」。
- `docs/meta/CONTEXT_SNAPSHOT.md`：日语读音词典一条改为用户的决定。

**验证**：纯文档。依据 `BACKEND_OVERHAUL.md` 的实测记录和 `qishuiAdapter.ts` / `timedLyrics.ts` 代码逐格核对。

---

## #178 — 2026-11-18 — QQ 号登录自动续期

**背景**：
- QQ 登录票据几周后会过期。用户曲库 1442 首全是 QQ 歌，过期后整库停在「请重新登录」。
- 整修报告 §13.5 评估过可行，但没有用真实账号验证过，所以没启用。用户这次同意用配置副本实测。

**排查与实测**（用户配置副本，不碰真实目录）
- 官方网页不给 QQ 号登录续期：y.qq.com 前端脚本里只有读 Cookie、过期就登出，以及微信换 access_token 的接口。「后台开官方网页让它自己续」走不通。
- 直接调 `music.login.LoginServer/Login`（loginMode=2，tmeLoginType=2，参数参照 QQMusicApi 的 refresh_credential，代码自写）：
  - 网页登录没有 refresh_key 也能续，拿到新 musickey；
  - keyExpiresIn=259200（3 天），授权到期 expired_at 不变；
  - 新票据核验有效、超级会员识别正常；**旧票据续完后仍然有效**，用户真实配置里的登录不受影响。

**改动**
- 新增 `src/main/services/qqRenew.ts`：
  - `canRenewQq`：只认 QQ 号网页登录；微信登录（参数不同、没实测）和原生 musicid/musickey 对不续。
  - `buildQqRenewRequest` / `applyQqRenewal`：返回成功、有新票据、账号和 openid 对得上才合并；只改票据、创建时间和服务器发回的新授权令牌，其余字段与顺序原样。服务器发回 refresh_key 时存下，下次带上。
  - `QqRenewService`：
    - 同一时间只续一次；失败后 30 分钟内不自动重试；
    - 新票据用独立的会话实例核验有效才写入（原子写）；
    - 续期期间换号或退出登录就丢弃结果；
    - 日志只写事件和返回码。
- `qqSession.ts`：`QqSessionService.onExpired`，确认过期时通知。
- `qqLogin.ts`：`getAccount` 发现过期时先等续期，续上了就按新票据重查；续不上照旧提示「QQ 登录已过期」。
- `electron/main.cjs`：`qqRenew.start()`：启动 20 秒后检查一次，之后每 6 小时；票据用满 2 天就提前续，确认过期时也续一次。退出时停止。
- 新增 `scripts/qq-renew-regression.mjs`（15 项，离线），已接入 `qa:backend`。

**验证**
- `pnpm build`、`pnpm qa:backend`（含新增 15/15）、`pnpm qa` 全绿，控制台错误 0。
- 真实数据（用户配置副本，桌面版）：
  - 把副本里的票据创建时间改成 3 天前，启动桌面版：20 秒后日志「[QQ续期] 成功（age）」，副本里的票据换新、创建时间更新为当下；
  - 新票据：登录核验有效，会员识别正常；读歌单 7 张，取第一张前 3 首的播放地址，3 首都是 320k 完整播放、非试听；
  - 用户真实配置里的旧票据（另取一份副本核验）仍然有效。

**遗留与风险**
- 微信登录续期没做（没有账号实测）。
- QQ 授权本身（登录后 60 天，用户这次是 2027-01-16）到期后，服务器会不会顺带续上未知；续不上就退回提示重新登录。
- `qqComm` 把 Cookie 的 login_type 原样当 tmeLoginType 发（QQ 号发成 1，正确编号是 2），现有接口都正常，没改，记在 NOTES。
- 待用户在日常使用中确认：几周后不再出现「QQ 登录已过期」。

---

## #177 — 2026-11-18 — 新窗口接手：刷新过时文档

**背景**：新窗口接手时核对文档，发现几份文档还停在播放器重构、全局 UI 重构进行中的阶段，和快照（#176）对不上。用户要求刷新。

**改动**（纯文档，只改过时的状态描述，不改任何规范数值或交互语义）
- `README.md`：
  - 星云描述、当前状态表、歌词、背景、界面与设置、平台支持表、界面层级、技术架构、质量保障、已知限制、路线图，按现状改写；
  - 去掉鱼眼、「主舞台重做进行中」「队列未合入」「Spotify 需配 Client ID」等过时说法；
  - 平台表改用「↪ 兜底」，细节指向 `PLATFORM_MATRIX.md`。
- `docs/project/PROJECT.md`：§1 定位、§2 目录、§4.1 布局改为现在的星云（`lib/space/`），删去 `fisheye.ts`（#139 已删除）；§4.2 登录写明 QQ 官方登录页、酷狗手机扫码、Spotify 桌面客户端身份。
- `docs/project/NOTES.md` 待办：Player 重构、液态玻璃、全局 UI 重构、待用户实测酷狗 / Spotify 四项勾掉，写明处置。
- `docs/project/PLATFORM_MATRIX.md`：Spotify 登录、我的歌单、链接导入三格改为 ✅（与缺陷清单里 2026-11-18 的验收结论一致）。
- `docs/design/NEBULA_UI_SYSTEM.md` §13：P0–P4 的「待桌面验收」改为「桌面验收通过」（只改批次状态，不改规范内容）。
- `docs/meta/HANDOFF.md` §4：不再记进度，统一指向快照。
- `docs/meta/USER_PROFILE.md` §5：平台现状更新，活跃任务改为看快照。
- `docs/meta/CONTEXT_SNAPSHOT.md` 恢复路径第 6 条：播放器三份母稿已在 `docs/design/`。

**验证**：纯文档。改前在当前主线跑了 `pnpm build`、`pnpm qa:backend`、`pnpm qa`，全绿，控制台错误 0。另用用户配置副本跑 `pnpm qa:qq-session`（只读）：QQ 登录有效，超级会员已识别。

---

## #176 — 2026-11-18 — 结项整理：上下文快照重写为现状，完成度表更新

**背景**：用户准备结束这个窗口（上下文已多次压缩），换新窗口继续，要求先把进度理清楚。

**改动**（纯文档）
- `docs/meta/CONTEXT_SNAPSHOT.md`：「当前状态」一节从 10 月以来的逐日流水账，重写为四块：
  - 现状：截至 #175 全部收敛并验收；
  - 代码地图：区域 → 代码 → 真源；
  - 待办与排期：后端按完成度表、界面、工程三类；
  - 协作要点：样张链接也收在这里。
  - 删掉 2026-10 窗口小结和已过时的「下一步」。历史细节都在本日志和 git 里。194 行 → 114 行。
- `docs/project/PLATFORM_MATRIX.md`：Spotify 登录、资料与歌单记为 2026-11-18 用户验收通过。

**验证**：纯文档；对照 git 提交和本日志 #118–#175 核对了快照里的编号与结论。

---

## #175 — 2026-11-18 — 听音空间歌词不再整句左右抖一下

**背景**：用户反馈听音空间的歌词会整句左右抖一下，肉眼可见，而不是只在正在唱的字那里有波浪。英语歌、日语歌都会，时机不固定：有时在句首一两个字，有时到句子中段。

**排查**（用户资料副本，桌面版，逐帧测量）
- 正在唱的那句到位之后，缩放、位置、字宽、字体都没有变化：40 秒、9 句里没有一次跳变；45 秒内没有任何字体分片加载或宽度变化。所以不是重排，也不是字体替换。
- 抖动来自每句成为当前句时的「上场轻弹」。缩放弹簧刚度 300、阻尼 15，阻尼比只有 0.43，会冲到约 100.9%（实测 100.75%）再回落；离场缩回 96% 时同样会冲过头。
- 缩放以句首为原点，回弹全变成右侧文字的横向往返。650 像素宽的一句，右端先往右约 29 像素、再往回约 5 像素，看着就是整句左右抖一下。
- 回弹持续约 1 秒：慢句落在开头一两个字，短句、快句落在中段，和用户描述的时机一致。

**改动**（`lib/listen/engine.ts`）
- 缩放弹簧改为临界阻尼（阻尼比 1），并用临界阻尼的精确解逐帧更新。任何帧间隔下都不越过目标；原来的逐帧近似在掉帧时也会冲过头。
- 新的当前句起点不再先压到 95.5%，从其他句一样的 96% 起放大，开唱瞬间不会先往回缩一下。
- 96% → 100% 的上场放大、逐字波浪、长音放大、退场落回都保留。
- 规范 §7.2「上场轻弹」改为不回弹。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
- 真实数据（用户资料副本，桌面版），三首日语歌连续 30 秒逐帧测每句的整句缩放：
  - 最大值都是 1.0000，最小值 0.9600，不再超过 100%，也不再低于 96%；
  - 每句只有一次往返：上场放大到位，离场缩回；
  - 控制台无错误。
- 曲库里多是日语歌，没测到英文歌；修的是所有语言共用的同一个缩放弹簧。

---

## #174 — 2026-11-18 — 假名注音跟着所属汉字一起动

**背景**：用户验收 #173 时指出，汉字头顶的平假名是单独一层、保持不动。下面的汉字在扫字时浮起、落下，注音不动，看着割裂。要求注音和所属汉字一起动。

**改动**（`lib/listen/engine.ts`、`lyric-column.css`）
- 注音节点不再统一挂在正文上，改为挂进这段汉字开头所在的逐字单元（`rubyHosts`）。逐字单元的浮起、长音放大、退场落回会带着注音一起动。
- 注音自带颜色，不会被扫光的渐变染掉。
- 没有逐字时间的整句条目仍挂在正文上，正文整体浮起时注音一起动。单元里的汉字段数和注音个数对不上时，也退回挂在正文上。
- `measureRuby` 改为相对注音所挂的节点（逐字单元或正文）定位，并去掉该节点的缩放。
- 有注音的句子里，逐字单元设 `position: relative`：减少动效时单元没有 transform，注音仍以它为定位基准。
- 规范 §7.2「假名注音」一条改写。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔（QA「听音空间读音」照常通过：读音内容、居中位置、面板）。
- 真实数据（用户资料副本，桌面版）：《10月無口な君を忘れる》用 QQ 逐字歌词。
  - 87 个注音全部挂在逐字单元里。
  - 正在唱的句子连续采样 1290 帧：汉字浮起在 0–0.059 个字高之间变化，注音底边到汉字顶边的间距始终是 −4.70 到 −4.93 像素，波动不到 0.3 像素，说明注音跟着字一起动。
  - 控制台无错误。

---

## #173 — 2026-11-18 — 日语读音：罗马音和汉字注音可同时显示；读音按钮加悬停 / 右键小面板

**背景**：用户验收 #172 后要求：
- 日语歌把罗马音加回来，原文底下显示罗马音的同时，汉字上方也显示注音；
- 日语歌的读音按钮做一个悬停小面板，右键也能打开，在面板里分别选「罗马音」「汉字注音」，可单独开也可一起开。

**改动**
- **设置**：`ListenSettings.jaReading`（二选一）改为 `jaRoman` + `jaKana` 两个开关，默认都开。`setListenSettings` 拒绝两个都关的修改。
- **引擎与样式**：宿主 `data-jr` / `data-jk` 分别控制日语句的罗马音行和汉字注音，两者可以同时显示。
- **听音空间**：读音按钮抽成 `ReadingButton`，日语歌带「日语读音」小面板。
  - 悬停 0.25 秒或右键打开，材质同音质面板，在按钮正上方、右边对齐。
  - 两行：「汉字注音（汉字上方标平假名）」「罗马音（原文下面一行）」，各带右侧勾。最后一项勾不掉，在面板里勾选时顺便打开读音。
  - 悬停打开的移开就收；右键打开的点别处或 Esc 收。Esc 只收面板，不退出听音空间。
  - 韩语歌没有面板，按钮只做开关。
- **设置 › 歌词 › 听音空间**：「日语读音」分段控件换成「日语罗马音」「日语汉字注音」两个开关，附说明。
- **规范**：`NEBULA_UI_SYSTEM` §7.2 和 §9.9 随之改写。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。QA「听音空间读音」新增：
  - 打开读音后日语句的注音和罗马音都显示；
  - 悬停弹出两项面板，勾掉罗马音后只剩注音，最后一项勾不掉，再勾回两者都显示；
  - 移开鼠标面板收起；
  - 右键打开的面板移开鼠标不收，Esc 收起后听音空间仍在。
- 真实数据（用户资料副本，桌面版）：あたらよ《10月無口な君を忘れる》两种读音同时显示，排版正常；悬停面板位置、材质正常；控制台无错误。

---

## #172 — 2026-11-18 — 日语歌在汉字上方标假名注音

**背景**：用户想要和 QQ 音乐电脑版一样的汉字注音（只给汉字标平假名），问能不能做、要不要单独加开关。方案经用户同意：读音合进现有的 ā 按钮，日语默认是假名注音，设置里可改回罗马音。

**改动**
- 新增 `src/lib/furigana.ts`：用平台给的罗马音反推读音，不需要读音词典。
  - `romajiToKana` 把罗马音逐段转回平假名。兼容两种写法：
    - QQ 按音节写，`'t` 是促音；
    - 网易云按词写，双写辅音是促音。
  - `alignFurigana` 把原文拆成假名、汉字段、拉丁词三类。假名和拉丁词当定位点逐个对上，夹在中间的汉字段分到剩下的读音。
  - 先严格对齐；对不上时，才允许原文的促音、长音符、拖长的小元音在罗马音里没有对应。
  - 「ウェ＝e、ディ＝di」这类外来语、助词 は／へ／を 读作 わ／え／お、片假名长音 ー 都能对上。
  - 数字和汉字一样标读音（「1人」＝ひとり）。
  - 整句对不上就不标，宁可不标也不标错。
- `attachRoman`：
  - 判定日语歌：两成以上的句子有假名。
  - 每句在挂罗马音的同时，算出每段汉字的读音（`LyricLineUI.ruby`）。
  - 给日语句打上 `ja` 标记。
- 听音空间引擎：
  - 注音是正文上的独立一层小字，不放进逐字单元，免得跟着扫光和波浪走。
  - 每段汉字的位置在 `measure` 里按实际字形量，相对正文节点，去掉整句缩放。
  - 汉字段数和注音对不上的句子不标。
- 设置：
  - `ListenSettings.jaReading`（kana / roman，默认 kana）。
  - 设置 › 歌词 › 听音空间：「罗马音」改为「读音」，新增「日语读音：假名注音 / 罗马音」。
  - 听音空间的 ā 按钮提示改为「读音：开 / 关」，有注音的歌也会出现这个按钮。
- 样式：
  - 注音字号是原文的 0.4 倍，白 56%，居中在汉字正上方；有注音的句子上方让出 0.42em。
  - 选假名注音时，日语句不显示罗马音行；韩语照常显示罗马音。
- 规范：`NEBULA_UI_SYSTEM` §7.2 加「假名注音」，§9.9 读音开关与设置；`LYRICS_SYSTEM` 写明 Z1 不显示注音。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
  - QA「听音空间读音」：打开读音后，日语句的注音是「きみ / なまえ / よ」，落在「君」正上方，罗马音行隐藏。
  - 韩语句仍显示罗马音，并排在原文和翻译之间。
- 离线单测 16/16，取自用户截图和歌词缓存里的真实句子：
  - 話＝はな、練習＝れんしゅう、意地＝いじ、嘘泣＝うそな、蕾＝つぼみ；
  - 1人2人＝ひとりふたり、ウェンディ、ねぇ、la-la-la-；
  - 对不上的句子返回空。
- 真实数据（用户资料副本，桌面版）：
  - 歌词缓存里 13 首带罗马音的日语歌，486 句有汉字的句子标上了 476 句（97.9%）。没标上的都是作词作曲署名行和标题行，这些行本来就会被过滤掉。
  - あたらよ《10月無口な君を忘れる》64 句里 55 句有注音（其余是纯假名句），朝／昼／私／時間／行／今／楽 的读音都对，位置居中；控制台无错误。

**遗留**：没有平台罗马音的日语歌（约两成）标不了，需要本地读音词典，以后再说。

---

## #171 — 2026-11-18 — Spotify 账号信息和歌单改走 Spotify 自家查询服务；酷狗显示头像

**背景**：用户复测 #170：Spotify 能登上，但头像、昵称全无，「歌单 0 个」（账号里其实有歌单）；酷狗缺头像，显示首字母占位。

**根因**
- **Spotify**：
  - 用用户的令牌副本实测，公开 Web API 的 `/v1/me`、`/v1/me/playlists` 都返回 **429「请求频率超限」**。
  - 我们借用的桌面客户端身份是全世界开源播放器共用的，它在公开接口上的额度总是满的；folia 2026-10-08 记录了同样的现象。
  - 代码把失败回退成默认值，所以显示「Spotify 用户 · 歌单 0 个」。
- **酷狗**：头像只在「昵称缺失」时才顺带从歌单数据里取；扫码登录已存了昵称，这段从不执行。歌单数据里其实带着本人头像 `create_user_pic`。

**改动**
- `spotifyAdapter.ts`：账号、我的歌单、歌单曲目改走 Spotify 自家 App 用的查询服务（pathfinder，固定名字的持久化查询，用同一个登录令牌）。
  - 查询名和哈希来自 folia 2026-10 的实测记录，代码自写。
  - `fetchMe`：昵称、头像；是否 Premium 这里读不到，按否处理。
  - `getMyPlaylists`：资料库歌单 + 每张歌单的曲目数，并新增「已点赞的歌曲」放在最前。
  - `fetchPlaylist`：分页读全，上限 5000 首；`liked` 读点赞歌曲；查询服务失败才退回公开接口。
  - 新增 `mapPathfinderTrack`，兼容歌单曲目（trackDuration）和点赞曲目（duration）两种时长字段。
  - 请求选项可带 method / headers / body，401 时续期重试的逻辑不变。
- `kugouLogin.ts`：没有头像时，从本人创建的歌单取 `create_user_pic`，改用 https（已实测可访问）。
- 测试：
  - `import-regression.mjs` 的 Spotify 公开接口用例改为跳过查询服务，新增「查询服务分页导入」，导入契约 9/9；
  - `spotify-auth-regression.mjs` 新增曲目解析用例，4/4。

**验证**
- `pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿。
- 用户本机登录信息的副本实测：
  - Spotify 读到昵称和头像；歌单 4 张：已点赞 1012 首，另三张 1018 / 5 / 4 首，都有封面；
  - 导入一张歌单和全部 1012 首点赞歌曲都成功；
  - 酷狗读到头像。

**遗留**
- 查询服务是 Spotify 的内部接口，可能随改版换查询哈希，到时日志会写出失败原因。
- Spotify 是否 Premium 目前读不到。
- 这几项在桌面版里还要用户再看一次。

---

## #170 — 2026-11-17 — 修 Spotify 授权后软件里没反应

**背景**：用户验收 #165：授权页点「继续使用应用」后窗口关闭，软件停在「使用 Spotify 授权登录」，状态行写「授权未完成（需配置 SPOTIFY_CLIENT_ID）」。同一次验收里酷狗（#164）通过。

**根因**（两处，用户本机配置印证：Spotify 那条记录在授权时写入过，但访问令牌字段是空的）
1. **令牌被洗成空串**：`CookieStore.set` 会先把内容按 Cookie 头格式（`名=值;`）清洗，Spotify 存的是访问令牌，不含等号，于是整串被洗掉，只剩续期令牌。软件因此一直判「未登录」，请求也带不上令牌。这是旧代码就有的问题，以前登不上，所以从没暴露。
2. **关窗先于换令牌**：回调页里有一句 `window.close()`，窗口一关就触发「关闭即失败」，界面先收到失败；令牌换回来时界面已经停在「未完成」。

**改动**
- `src/main/cookieStore.ts`：spotify 的内容原样保存，只去首尾空白；其他平台照旧清洗。
- `src/main/http.ts`：请求 Spotify 只带 `Authorization: Bearer`，不再把令牌塞进 Cookie 头。
- `electron/main.cjs` 授权流程：
  - 回调页只显示「正在完成 Spotify 登录…」，不自己关窗；
  - 令牌换回并保存后，由软件关窗并返回成功；
  - 换令牌期间窗口被关不再判失败；
  - 失败原因写进日志（错误码 / 端口被占），不含令牌。
- `AccountDock.tsx`：只改 SpotifyLogin 的失败文案，改为「授权未完成，请重试」（不再提环境变量）。
- 新增 `scripts/spotify-auth-regression.mjs`（3 项，离线），已接入 `qa:backend`。

**验证**：`pnpm build`、`pnpm qa:backend`（含新增 3 项）、`pnpm qa` 全绿，控制台错误 0。

**遗留**：
- 需要用户再授权一次。之前那次留下的记录没有访问令牌，软件会显示未登录，重新授权即可。
- 授权成功后歌单读取尚待用户验收。

---

## #169 — 2026-11-17 — 日语罗马音不再被拼成一串

**背景**：用户验收罗马音时发现，脸红的思春期《You(=I)》（RED PLANET JAPAN EDITION）里「Baby 私ちょっと意地っ張りだった」一句的罗马音连成了 `watashicho'ttoiji'hharida'tta`。

**原因**：
- QQ 日语罗马音在英文词前后也空两格（`Baby  wa ta shi cho 't to …`）。
- 这首这样的行有 12/35（34%），超过了 #161 为 QQ 韩语「音节一格、词两格」设的三成门槛，日语音节被当成韩语拼了起来。
- 其他日语歌英文词少，达不到这个比例，所以只在这首出现。

**改动**：`attachRoman` 里双空格拼词只用于原文含韩文的行。韩语主要靠 #167 的按原文分组，这条只是兜底；日语行一律只把多余空白收成一个。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。QA「听音空间罗马音」加两句：日语 `Baby  wa ta shi cho 't to`，以及和原文相同的英文行。双空格行凑到三成以上时，日语那句仍显示为 `Baby wa ta shi cho 't to`。
- 用用户资料副本取这首的 QQ 罗马音，确认原始数据就是上面的写法。

---

## #168 — 2026-11-17 — 后端分叉会话结项：交接文档固化

**背景**：后端分叉会话告一段落，项目要迁到新会话接手，把本轮产生的状态、决策和踩坑写进文档。

**改动**
- `docs/meta/CONTEXT_SNAPSHOT.md`：
  - 新增后端状态一节：两轮整修合入、实测结果、完成度表、本轮补上的缺口、歌词覆盖率；
  - 「下一步」改为：等用户实测酷狗和 Spotify → 按完成度表继续（汽水取链、新平台、逐字歌词源等）；
  - 汽水取链从「废弃」改为「有新路线待做」。
- `docs/meta/HANDOFF.md`：
  - 协作规则加两条：多会话并行时的取号和只提交自己的文件，真实账号测试只用副本；
  - 环境速查更新 QA 依赖找法（`qa-env.cjs`）和 `qa:backend` 的范围。
- `docs/project/ARCHITECTURE.md`：新增「后端合入主线后的补充」，包括：
  - 同一录音门禁、逐行对齐、韩语罗马音、评论和详情兜底；
  - 酷狗手机端签名、Spotify 客户端身份。
- `docs/project/NOTES.md`：
  - 新增「跨平台歌词与内容」和「真实数据测试的做法」两节；
  - 改正 Spotify、酷狗、汽水、QA 路径四处过时说明；
  - 待办加平台缺口和待用户实测两项。
- `docs/README.md`：project 目录列出完成度表、后端整修报告、任务书和证据目录。

**验证**：纯文档。结项前对当前主线（含主对话 #167）跑了 `pnpm build`、`pnpm qa:backend`、`pnpm qa`，全绿，控制台错误 0。

**遗留**：见 CONTEXT_SNAPSHOT「下一步」和 PLATFORM_MATRIX 缺陷清单。

---

## #167 — 2026-11-17 — 韩语罗马音按原文的词分组；去掉歌词开头没有冒号的署名行

**背景**：
- 后端 #163 给缺罗马音的韩语歌本地补全，写法是按词（`apateu apateu`）。QQ 原生的是一个音节一段（`geu ddae  ggum man`）。同一首会两种混着来。
- 前端 #161 靠「整首三成以上的行有双空格」判断要不要拼词，有两处拼不对：
  - 本地补全占多数时，QQ 原生那几行会退回成一个个音节；
  - QQ 只有一个词的行（`sa rang hae`）没有双空格，本来就拼不了。
- 用数据副本复测韩语歌时还看到，歌词开头有没带冒号的署名行（「词정준일」「编曲정준일/권영찬」）和带中文译名的标题行，现在下面多了罗马音，更显眼。

**改动**
- `lib/lyrics.ts` 新增 `regroupByHangul`：韩文一个字对应罗马音一段，拉丁词一个对应一段。段数正好对上时，按原文的词把段拼起来。对不上（日语、按词写的行）才退回 `tidyRoman`。
- `filterCreditLines` 只在正文开始前多认两种开头行：
  - 「词 / 曲 / 编曲」后面紧跟韩文、假名或字母、没有冒号的署名行；
  - 去掉歌名后面括号里的译名后，以「原名 - 」开头的标题行。
  - 「曲终人散」这类中文正文第一句不受影响。
- QA「听音空间罗马音」加一句韩语（QQ 写法、没有双空格），要拼成 `geuddae ggumman gatatdeon`。
- 规范 §7.2 罗马音一条改写分组规则。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
- 离线单测 7/7：
  - QQ 写法、单词行、拉丁词和韩文混排都拼对；
  - 按词写的行和日语原样不动；
  - 混写的整首里 QQ 单词行拼成 `saranghae`，补全的 `bogo sipeo` 不变；
  - 中文正文第一句没被当成署名。
- 真实数据（用户资料副本，桌面版，含另一会话 #163–#166 的最新主线）：
  - 「잘 알지도 못하면서」（QQ 原生 57 行加本地补全 3 行）全部按词显示，开头的标题行和三行署名不再出现；
  - APT.、チーム友達 整首本地补全，正常显示；
  - Seattle Alone 不变；
  - 控制台无错误。

---

## #166 — 2026-11-17 — 内容来源小字按约定改为「来自网易云」「来自 QQ 音乐」

**背景**：主对话约定，#163 的来源小字只写「来自网易云」「来自 QQ 音乐」，用现有弱文字，不加图标、品牌色或底色。

**改动**：`InfoModals.tsx` 新增 `sourceLabel`。评论头部、详情信息行、制作团队标题三处统一用它：
- 网易云写简称；
- 拉丁字母开头的平台名前加空格。

样式不变，仍是 --fg-3s、12–13px 的现有元素。

**验证**：`pnpm build`、`pnpm qa` 全绿。

**遗留**：无。

---

## #165 — 2026-11-17 — Spotify 改用桌面客户端身份登录；完成度表第二版

**背景**：
- Spotify 登录要求配一个开发者 Client ID，一直没配，点登录直接失败，连 Spotify 歌单导入也不能用。
- 用户选择像 folia 那样用 Spotify 桌面客户端的身份登录。

**改动**
- `spotifyAdapter.ts`：
  - 新增 `SPOTIFY_CLIENT_ID`：默认用 Spotify 桌面客户端的公开 ID（librespot 等开源播放器都用它）；设了环境变量就用自己的。
  - 续期改用同一个 ID。原来续期读的是一个从没配过的环境变量，即使登上了，一小时后也必失效。
  - 新增 `fetchMe()` 读昵称、头像、是否 Premium：
    - 401 返回 'expired'；
    - 网络异常返回 null，不当作登出。
- `electron/main.cjs`：
  - 授权回调改为该 ID 登记过的 `http://127.0.0.1:5588/login`（参数来自 folia 2026-10 实测，代码自写），只监听本机。
  - 权限范围加上读取账号信息。
  - `getAccount` 用真实账号信息：过期提示「Spotify 登录已过期，请重新授权」；暂时查不到时不判登出。
- `docs/project/PLATFORM_MATRIX.md` 第二版：更新 #163–#165 补上的格子、网易云统计和剩余缺陷清单。

**验证**：
- `pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿。
- 授权页接受该客户端 ID（跳转到 Spotify 登录页）。
- Spotify 要等用户登录后才检查回调地址，所以登录、歌单读取需要用户实际授权一次才能验证。

**遗留**：Spotify 歌曲本身没有音源，仍走跨平台路由，不接 librespot。

---

## #164 — 2026-11-17 — 酷狗改为手机端扫码登录，修「已登录但歌单一直空」

**背景**：用户反馈酷狗显示已登录，但歌单列表一直是空的（老问题）。

**根因**
- 酷狗原来用网页登录窗口拿 Cookie，是网页版票据。
- 「我的歌单」接口（`gateway.kugou.com/v7/get_all_list`）只认手机端票据，网页票据返回 20017。
  - 实测签名本身没问题：签名错了返回的是 20006。
- 代码把错误吞掉返回空列表；登录状态又只看本地有没有 Cookie，所以界面显示「已登录」却一张歌单也没有。

**改动**（实现子代理写，主对话审）
- `kugouLogin.ts`：
  - 新增手机端扫码登录（`createQr` / `pollLogin`），二维码由项目已有的 qrcode 依赖生成。
  - 登录成功后存入手机端票据，并带 `kg_client=mobile` 标记。
  - `getAccount` 实际请求一次歌单接口核验：
    - 20017：判为「酷狗登录已过期，请重新登录」；
    - 网络异常、其他错误码：不判登出。
- `kugouAdapter.ts`：
  - 新增网页、手机端两种签名工具。
  - 手机端票据下，我的歌单、歌单歌曲改走手机端参数、签名和请求头。
  - 网页票据保持原逻辑。
  - 失败时记录错误码，区分「没有歌单」和「票据失效」。
- `electron/main.cjs`：酷狗登录改为扫码类（`kind:'qr'`）。网页登录窗口代码保留，暂不删。
- `AccountDock.tsx`：只改 `KugouLogin` 组件，照网易云扫码组件的做法，文案「用酷狗音乐 App 扫码登录」。
- 新增 `scripts/kugou-login-regression.mjs`（17 项，不联网），已接入 `qa:backend`。
- 协议参数参考 MakcRe/KuGouMusicApi（MIT），代码自写。

**验证**
- `pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿。
- 联网实测：取二维码、查扫码状态的签名都被服务器接受。
- 用户旧的网页票据现在会正确显示「登录已过期」，不再是假的已登录。

**遗留**
- 扫码成功之后的几步要用户用酷狗 App 扫一次才能验证：返回字段、手机端票据取歌单、歌单歌曲两个接口的响应结构。
- 如果歌单接口仍拒绝，大概率要补「设备注册」。
- 取链第四路的旧手机端签名（用 & 拼接）大概率一直失败，没改，另行处理。

---

## #163 — 2026-11-17 — 评论和详情跨平台兜底；网易云歌曲逐字从 15% 提到约一半；韩语罗马音本地补全

**背景**
- 完成度表（#159）里，评论和歌曲详情在酷狗、汽水、Spotify 完全空白；网易云、QQ 本平台取失败时也是空的。
- 网易云 540 首统计：有逐字只有 15%（QQ 曲库是 99%）。
- QQ 韩语歌只有 22% 有完整罗马音。

**改动**
- `lyricService.ts`：
  - **评论**：本平台没有评论接口、取失败或为空时，按「同一录音」（`recordingMatch`）去网易云 → QQ 取。第 0 页决定来源，翻页沿用同一来源。
  - **歌曲详情**：本平台取不到时用同一录音在网易云 / QQ 的详情，歌手、专辑链接随之指向该平台。
    - 新参数 `withCredits`：详情页才去别的平台补制作团队，上限 3 秒。
    - 只为找歌手 id 的调用不传这个参数，不多花时间。
  - **歌词补全**：
    - 搜索词改用 `searchKeyword`，和取链一致。
    - 本平台没有正文时，兜底歌词如果来自同一录音、时长差 ≤2 秒，保留它的逐字时间轴。之前一律只给整句，Spotify 歌因此逐字为 0。
  - **韩语罗马音**：新增 `withKoreanRoman`：平台没给罗马音的韩文行用本地转写补上，平台给的保留，署名行不转写；缓存读出时也补。
- `lyricAlignment.ts`：
  - **根因**：固定偏移对齐要求每行误差 ≤0.18 秒。网易云和 QQ 是两套人工时间轴，每行差几百毫秒且不固定，所以 QQ 的逐字一行也并不进来。
  - **新增 `retimeByText`，按正文逐行配对**，同时满足以下条件才改用对方的行时间和逐字时间轴：
    - 顺序一致、正文相同；
    - 单行时间差 ≤1.2 秒；
    - 配上的至少占八成；
    - 时间差中位数 ≤0.6 秒。
  - 系统性漂移和不同正文仍然拦下。
  - 正文行改为排除所有「短标签 + 冒号」的署名行，如「制作人:」「音乐设计/监制:」，两平台写法不同，不算正文。
- 新增 `src/main/parsers/romanizeKorean.ts`（实现子代理写，主对话审）：
  - 按发音转写的韩文罗马字表记法，处理连音、鼻音化、流音化、ㅎ 相关、腭化、双收音；
  - 不加依赖，约 100 行。
- 界面 `InfoModals.tsx`：评论头部、详情信息行、制作团队标题，在内容来自别的平台时标「来自 X」。只用现有元素，不加新外观。
- IPC：`songDetail(track, { withCredits })`；`CommentResult` / `SongDetail` 带 `source`。

**验证**
- `pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿。
  - 歌词回归 15/15，新增 2 条：时间轴抖动能对齐；漂移和不同正文仍拒绝。
  - 新增韩语罗马音回归 66 + 2 条。
- 真实账号副本：
  - 酷狗的《晴天》：评论取自 QQ（23 万条，翻页同源），详情取自 QQ，带 6 条制作人员；
  - 酷狗的《Lemon》：评论和详情取自网易云。
  - 网易云歌单前 40 首有逐字：从约 15% 到 20/40。
    - 《于是》0 → 30/36；
    - 《A Necessary Message》0 → 42/42；
    - 《Avid》0 → 32/38。

**遗留**
- 两平台分句方式不同的歌（一边一句、一边拆两句）仍对不上逐字。
- 网易云和 QQ 歌手名写法不同的歌（如 F.I.R.）匹配不到。
- 日语罗马音没做本地生成（QQ 日语 79% 已基本够用）。
- 本条的统计脚本只在会话草稿目录。

---

## #162 — 2026-11-17 — 登录过期时详情页不再同时写「未登录」；三项界面活的真实数据复测

> 编号说明：提交 076bc03 的信息写的是 #160，与另一会话的「完成度表补上全库歌词覆盖率」撞号，日志里改为 #162。

**改动**：QQ 登录详情在登录已过期时，登录流程底部空闲的「未登录 QQ 音乐」不再显示，免得和上面黄色的「登录已过期」说法打架。登录过程中的状态（等待扫码、Cookie 无效等）照常显示。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
- 真实数据（用户资料副本，桌面版）：另复制一份副本，把 QQ 的音乐票据改坏来模拟过期，用户的真实目录不动。
  - 启动后账号列表 QQ 一行是黄点加「登录已过期」，网易云、酷狗照常显示账号；歌单面板提示「QQ 音乐登录已过期 · 重新登录」。
  - 点一首 QQ 歌，0.2 秒后播放条显示黄色可点的「QQ 登录已过期，请重新登录」；点它打开 QQ 登录详情，名称下是黄色说明，底部不再有「未登录」。
  - 控制台无错误。
- #158 大封面、#161 罗马音的真实数据结果见各自条目。

---

## #161 — 2026-11-17 — 听音空间显示罗马音

> 编号说明：提交 b6aecc4 的信息写的是 #159，与另一会话同时提交的「平台 × 功能完成度表」撞号，日志里改为 #161；代码和规范里的引用一并改为 #161。

**背景**：
- 后端（#141–#155）会把网易云 romalrc、QQ roma 的罗马音原样保留成 `romalrc`，前端没有读。
- 用户要求补上（另一会话交接的界面活之一）。

**改动**
- **数据**：
  - 新增 `lib/lyrics.ts` 的 `attachRoman`：歌词解析时，在逐字合并之后把罗马音按时间挂到最近的原文行上（300ms 以内），记在 `LyricLineUI.roman`。
  - 和原文去掉空格标点后一样的（英文行）不挂。
  - QQ 韩语罗马音是「音节空一格、词空两格」，整首三成以上的行是这种写法时拼回成词（`tidyRoman`）。只有音节的（QQ 日语）原样显示；网易云偶尔多一个空格的不会被误拼。
- **显示**：
  - 只在听音空间的歌词栏：原文正下方一行 15px 拉丁无衬线，跟着整句亮暗，翻译排在它下面。
  - 星云上的漫游歌词照旧只显示原文，和翻译的规矩一致。
  - 引擎条目新增 `ro`，宿主 `data-ro` 控制显隐，切换时重新量高度。
- **开关**：
  - 有罗马音的歌，翻译按钮左边多一个罗马音按钮（ā 图标），规格与翻译按钮相同；
  - 设置 › 歌词 › 听音空间加「罗马音」开关；
  - `ListenSettings.roman`，默认关。
- **顺带修正的歌词过滤**：带音译的 QQ 歌词开头会多出两行，现在都过滤掉，星云歌词同样受益：
  - 歌名和歌手挤在一起的标题行，如「SeattleAlone-脸红的思春期볼빨간사춘기」；
  - 「以下音译标注由AI工具生产」说明行。
- **规范**：`NEBULA_UI_SYSTEM` §7.2 加罗马音一行，§9.9 加罗马音开关和设置；`LYRICS_SYSTEM` 写明罗马音同翻译，Z1 不显示。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
- QA 新增「听音空间罗马音」：模拟带罗马音的日语歌，检查四点：
  - 默认不显示、按钮存在；
  - 点开后罗马音在原文和翻译之间；
  - 英文行不重复挂；
  - 最后关回默认。
- 离线单测：
  - 韩语按词拼回；
  - 日语音节原样；
  - 网易云偶尔的双空格不误拼；
  - 两种开头行被过滤。
- 真实数据（用户资料副本，桌面版）：
  - 10 首日语 / 韩语歌里 8 首带罗马音，aespa 两首没有。
  - 脸红的思春期《Seattle Alone》拼回成词（`geuddae ggumman gatatdeon geu dosieseo na`），开头两行多余文字消失。
  - ReoNa《SACRA》按音节显示。
  - 两个按钮并排在右下角；控制台无错误。

**遗留**：QQ 日语罗马音只有音节没有词界（`ho ko ro bu ha na mo`），拼成词要分词，暂不做。

---

## #160 — 2026-11-17 — 完成度表补上全库歌词覆盖率

**背景**：用户要求用真实曲库统计逐字歌词覆盖率，看歌词来源链是否完善。

**改动**：`docs/project/PLATFORM_MATRIX.md` 的「实测数据」补上全库统计。
- 1442 首（全是 QQ 歌）中，有逐字 98.8%，外语歌有翻译 99.1%。
- 罗马音：日语 79.1%，韩语 21.7%。
- 98% 只靠 QQ 本身就达标，跨平台补全只救回 2 首。

**验证**：
- 统计脚本由 Haiku 子代理编写、运行，原始结果在会话草稿目录，不进仓库（是用户隐私）。
- 主对话抽查了逐首记录与汇总，一致。

**遗留**：韩语、日语罗马音覆盖低，补全不会因为缺罗马音而触发；网易云、酷狗、汽水来源的歌未统计。

---

## #159 — 2026-11-17 — 新增平台 × 功能完成度表

**背景**：用户要求把五个平台和所有依赖后端的功能交叉列成一张表，每格都必须有内容（优先本平台，否则由其他平台兜底），空白就是缺陷。

**改动**
- 新增 `docs/project/PLATFORM_MATRIX.md`。
- 五大块：账号、播放、歌词、内容页、在线搜索；每格写「本平台 → 兜底」。
- 附缺陷清单（10 项，按影响排）和实测数据。

**验证**：纯文档。依据代码逐项核对，加上用户真实账号副本实测：
- 80 首 QQ 歌取链；
- 评论、详情、歌手、专辑。

**遗留**：表中的缺陷待逐项补；全库 1442 首歌词覆盖率统计中，出来后补进表。

---

## #158 — 2026-11-17 — 听音空间大封面按需要的尺寸取清楚的图

**背景**：
- 后端 #146 起每首歌带 `coverInfo`（原图地址、实测像素），另有 coverInfo IPC 能当场读图片文件头，前端都还没用。
- 听音空间的大封面靠前端按平台改地址猜大图（网易云 1000、QQ 800、酷狗 480）。猜错时有两种结果：
  - 小图被放大，发糊；
  - 地址不存在，封面变空。
- 用户要求补上（另一会话交接的界面活之一）。

**改动**
- 新增 `src/lib/listen/bigCover.ts`（`useBigCover`），听音空间大封面改用它：
  - **要多大**：大封面边长 × 设备像素比。小封面地址写明的边长够用就不换（中等窗口下 500 就够）。
  - **先问实际像素**：用歌曲自带的或现查的原图实际像素，查尺寸最多等 1.5 秒。原图大于需要的 1.5 倍时，先用服务端缩好的尺寸（QQ 800、网易云按需要、酷狗 1000），不去下几兆的原图；缩好的打不开再用原图。
  - **退路**：读不出实际像素才按原来的平台规则猜。
  - **不出空白**：每张都要后台解码成功才换上，失败就保持小图。
  - **换歌时机**：听音空间开着时换歌，先留着上一张，大图好了一次换上，最多等 1.2 秒；没开时停 1.5 秒预取。
  - **记住结果**：按歌曲记住，连同取图时的尺寸；窗口放大或在听音空间里放大窗口，不够用就重新取。
- `coverUrl.ts` 的 `hiResCover` 降为退路；其他地方的封面都不动。
- 规范 §9.9 新增「封面清晰度」一条。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
  - QA 新增「听音空间大封面换原图」：模拟后端实测 900 像素原图，换上了。
  - 听音空间开着时换到一首读不出尺寸的歌，直接落在它自己的小图上，没有连换两次。
- 真实数据（用户资料副本，桌面版，QQ 曲库 1442 首）：
  - 1424×835 窗口下封面 351 像素：保持 500 像素小图，不多下载。
  - 2544×1375 窗口下封面 578 像素：连切 8 首，8 首都换成 800 像素图，多数在切歌后 0.3 秒内完成。实测原图 1000–3000 像素，都没有去下原图。
  - 控制台无错误。
- 实测中发现并修正：启动时恢复的那首歌按小窗口尺寸预取、记成「小图够用」，放大到 2K 后不再换。现在缓存记着取图时的尺寸。

---

## #157 — 2026-11-17 — 账号区、歌单面板和播放条显示「登录已过期」

**背景**：后端 #153 起 `getAccount` 会返回 `authStatus` / `error`，前端没用：QQ 登录过期后账号区只是悄悄变回「未登录」，播放时那句「QQ 登录已过期，请重新登录」也点不了。用户要求补上（另一会话交接的界面活之一）。

**改动**
- **账号状态**：
  - `AccountState` 新增 `auth?: 'expired' | 'missing'`。
  - `useAccounts` 在平台确认登录过期或票据缺失时记下它。没有登录、核验超时（unknown）都不算。
- **账号页**：
  - 列表那一行的状态点用 `--warn`，文字改为「登录已过期」（票据缺失为「需要重新登录」）。
  - 平台详情在名称下多一句警告色说明，下面照常是扫码登录。
- **歌单面板**：提示行优先说「QQ 音乐登录已过期」，按钮「重新登录」直接打开 QQ 的登录详情。
- **播放条**：
  - 错误里带「登录已过期」时，歌手行的提示改用警告色，整句是按钮，点了去重新登录。
  - 同时马上重查这个平台的账号，账号区不用等下次启动。
- **配套**：
  - `--warn`（`#ffd166`，规范 §5 已有）补进 CSS 变量；
  - 规范 §9.5 账号页加「登录已过期」一条，§9.1 歌手行补一句。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
- QA 新增「QQ 登录过期提示」：桌面接口模拟 QQ 返回已过期后，检查三点：
  - 播放条提示是按钮；
  - 点击后打开 QQ 详情并显示过期说明；
  - 账号列表那一行是警告色的点加「登录已过期」。

---

## #156 — 2026-11-17 — 置灰卡片在之后播放成功时恢复；QQ 重新登录后复测

**背景**：用户反馈 QQ 登录过期时取链失败的歌，卡片会变灰；重新登录、再点这首、已经正常播放了，卡片还是灰的。

**改动**
- `src/hooks/stage/useStage.ts`：
  - 原来只在失败时把卡片加入置灰，之后从不移除（只有换歌单时才整体清空）。
  - 改为：同一首之后真正播起来（`playing` 且未失败），就移除置灰，并重置「上一次失败的歌」记录，下次再失败仍会置灰。
- `scripts/qa.cjs`：
  - 新增「重新播放成功后置灰恢复」：坏链接置灰后换回好链接再点同一首，卡片必须恢复。
  - 失败时额外输出播放器状态和置灰卡片，方便区分演示音频慢和真问题。

**验证**
- `pnpm build`、`pnpm qa` 全绿，连跑 4 次，3 次通过。第 1 次这条新检查超时，当时还没有诊断输出，原因没查实；推测是在线演示音频 15 秒内没播起来。
- 用户重新登录 QQ 后的账号副本：
  - 登录有效，绿钻和超级会员都识别出来了。
  - 80 首可播 78 首：QQ 直取 77，兜底 1 首，经人工核对是原录音。
  - 取链中位数 0.46 秒，p95 0.63 秒；逐字歌词 74/80。
  - 放不了的 2 首都是 Remix，超级会员也没有版权，别的平台也没有同一录音。
- 真实软件里，之前失败的会员歌 1 秒内出声，音质为无损（flac）。

**遗留**：无。

---

## #155 — 2026-11-17 — 合并复核修正：版本门禁收紧、兜底搜索词去别名、QQ 状态未知不判登出

**背景**：合入 #154 前复核时发现三处问题：
- 版本门禁太松，会放过伴奏和别的版本；
- 兜底搜索词带着译名和读音别名，搜不到同一录音；
- QQ 登录核验一失败，QQ 就整个显示成未登录。

**改动**
- `src/main/services/recordingMatch.ts`：
  - 把「版」和伴奏、语种、器乐、剪辑、倍速类词补回版本词（Off Vocal / Inst. / TV Size / Extended / Clean / 钢琴 / 女声 / 片段 / 抖音 / 0.8x 等）。
  - 括注规则：
    - 中日韩文括注当译名；
    - 英文标题后认不出的英文括注保守地算版本（拦下酷狗「kwinst」这类伴奏）。
  - 新增 `searchKeyword`：兜底搜索去掉译名、Explicit 和歌手末尾读音别名。
- `src/main/services/songResolver.ts`：兜底搜索改用 `searchKeyword`。
- `src/main/login/qqLogin.ts`：只有确认过期或票据缺失才返回未登录；核验超时或异常时保持登录，歌单不消失。
- `src/main/index.ts`：导出 `searchKeyword`。
- `scripts/matching-regression.mjs`：补正反例和搜索词断言，共 159 条。
- `docs/project/BACKEND_OVERHAUL.md`：新增第 14 节「合并复核」。

**验证**
- `pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿。
- 真实账号副本 80 首对照（去掉 QQ 登录以单独测兜底）：可播 34 → 43 首。
- 兜底的 27 首逐首人工核对：标题、歌手一致，时长差不超过 3 秒，没有错版本。

**遗留与风险**
- 用户的 QQ 登录已过期。现在点 QQ 歌会停在「QQ 登录已过期，请重新登录」，不兜底、不跳歌（第二轮任务书的要求）。用户重新登录后，要用新登录的副本复测会员歌。
- QQ 票据自动续期（refresh token）未做：Codex 评估过，没有实账号验证，未启用。
- 账号区还没有显示「QQ 登录已过期」，目前只表现为 QQ 回到未登录。属于界面，归主对话。

---

## #154 — 2026-11-17 — 合入后端重构分支（两轮，#141–#153）

**背景**：后端排期（播放取链、兜底匹配、歌词、QQ 登录）由另一台电脑上的 Codex 按任务书在 `backend/playback-overhaul` 上分两轮完成，以 bundle 交回（第二轮最终提交 45c81a2）。本机复核代码、用用户真实账号的副本实测后合入主线。

**改动**
- 合并提交；只有本文件冲突（两边都在顶部加条目）。
- 分支条目 #B1–#B13 按时间改编为 #141–#153，标题后注原编号；提交信息里仍是 #Bn。
- 根因、改法、证据见 `docs/project/BACKEND_OVERHAUL.md`（第二轮从第 13 节起）。

**验证**（试合并后的树）
- `pnpm build`、`pnpm build:desktop`、`pnpm qa:backend`、`pnpm qa` 全绿，控制台错误 0。
- 真实软件 + 账号副本：点歌到出声 0.61–1.04 秒；1 秒内连点 5 首，界面和声音都停在最后一首；播放 135 秒后拖动、暂停 10 秒再继续，都没有断音和重新取链；切歌不再整屏崩溃。
- 用户的 QQ 登录确实已过期（登录核验接口返回 1000），这就是上一轮 35 首会员歌被判「没有权限」的原因。新版点 QQ 歌 0.5 秒内提示「QQ 登录已过期，请重新登录」，不自动跳歌，曲库 1442 首仍在。

**遗留**：见 #155。

---

## #153 — 2026-11-17 — 分离QQ登录核验、会员识别与歌曲授权失败（后端分支 #B13）

**目标**：不再把有uin当已登录、把空purl一律说成没权限；明确过期时停在原歌并显示既有提示。

**改动**：统一QQ/微信音乐身份及票据选择，优先qm_keyst并支持成对musicid/musickey；p_skey/OAuth不算播放票据。补登录探针和按凭据隔离的状态缓存，取链批次携带待核验登录请求。会员接口补comm/authst/uin_list与当前infoMap/uin_map解析，普通账号false、未知null、过期权益不保留；换号/更新票据/退出清缓存。AUTH_EXPIRED贯穿路由、IPC到播放器，禁止静默兜底和自动跳歌。官方窗口先确认成功再关闭，修复closed覆盖成功的竞态。新增只读凭据副本的脱敏诊断工具；报告附续期协议评估，不在未验证账号上自动写回票据。

**验证**：QQ会话/权益21项、播放器终止错误1项、真实React/Chrome现有位置提示1项新增；完整build、qa:backend（275项）、qa（新增组件回归6项及原有界面检查）通过。真实Electron本地导入、播放、seek和IPC取消复核。并发取消回归改用明确释放的Promise，消除20ms延迟在30ms预算下受Windows计时粒度影响；所有原断言保留，未修改qa.cjs。

**遗留**：本机没有用户新登录后的凭据副本，诊断明确记为not-run-missing-credential。已确认旧代码的身份/票据顺序、会员请求、状态误分类问题；不能据此宣称用户35首QQ失败已恢复，也不能凭OAuth到期日期证明音乐票据仍有效。第二轮bundle与报告保留这条验收边界。

---

## #152 — 2026-11-17 — 播放按钮按用户意图显示暂停或播放（后端分支 #B12）

**目标**：点歌取链、waiting缓冲时按钮仍能明确表示可暂停，避免实际出流事件导致图标反复跳动。

**改动**：AudioPlayerState新增playIntent，由已有wantsPlay直接生成，playing继续只表示媒体实际出流。BottomPlayer仅两处按钮条件使用playIntent，无样式或布局调整；toggle主动发布状态，不等待浏览器事件。

**验证**：新增2项状态机回归及3项真实Chrome/React按钮回归，覆盖取源、真实音频后的waiting、主动暂停、失败停止与浏览器拒绝播放。build、qa:backend、qa全绿：后端253项，新增界面回归累计5项。进度条仍依实际playing推进。

**遗留**：QQ票据有效性、会员识别与过期提示在下一提交集中处理，不把按钮状态变化当作取链成功。

---

## #151 — 2026-11-17 — 分离解析缓存与音频有效期，按曲目保留取源时间（后端分支 #B11）

**目标**：有效地址暂停续播、拖动时不因两分钟缓存或上一首加载时间被无谓刷新。

**改动**：SongResolver/Kugou 缓存单独存 cachedUntil，不再截短返回的 expiresAt；网易云读取 expi，QQ读取 expiration，未提供期限时使用明示的平台保守策略。AudioPlayer 去掉全局 loadedAt，按曲目与地址记录 resolvedAt/expiresAt；预取、切源保留对应时间。

**验证**：新增7项后端期限契约、4项播放器跨缓存/切歌/真过期/音质切源回归。真实Chrome同时运行第一轮与修后版本，连续播放125秒后暂停、续播、拖至170秒：旧版取源2次且换URL，修后只取源1次且原URL保留。build、qa:backend、qa全绿（后端251项、歌词界面2项）。

**补充**：全量检查暴露子预算到期而父计时器尚未执行的竞态；请求作用域增加绝对截止检查并避免提前唤醒误判，新增1项确定性回归。保留原超时断言。

**遗留**：本地真实媒体对照证明状态机不再过早刷新；未声称量出了平台CDN的真实失效时间。缺期限时网易云/酷狗15分钟、QQ30分钟为客户端策略，仍在实际错误后强制刷新。

---

## #150 — 2026-11-17 — 修正同录音高亮、译名和歌手别名的误拦截（后端分支 #B10）

**目标**：恢复被显示格式误伤的正确跨平台录音，同时维持严格歌手和版本门禁。

**改动**：共享元数据清理在歌手拆分前去高亮/实体；网易云、QQ、酷狗映射层同步清理标题、歌手数组、专辑。歌名括注仅在明确版本词时约束，译名/Explicit不算版本；歌手末尾括注别名可忽略，feat合作仍参与集合。移除椎名林檎单曲特例，通用规则处理；补DJ、网友改编、纯音乐、THE FIRST TAKE、Ver.等版本词。

**验证**：新增27个反馈正反例，第一轮代码17/27，修后27/27；累计严格录音匹配143/143（30正例、113反例），搜索适配器→路由2/2。旧翻唱、Live、伴奏、同名不同歌及Lie/Lies仍拒绝。build、qa:backend、qa全绿，后端239项，界面切歌词回归2项通过。

**遗留**：这些是公开录音元数据与受控路由验证，不把规则通过写成用户80首曲库的真实成功率；本机尚无重新登录的凭据副本。

---

## #149 — 2026-11-17 — 防止歌词切换时旧句号使整个界面崩溃（后端分支 #B9）

**目标**：按第二轮反馈，在 41c1404 之后原分支修复 LyricPreview 的空数组竞态，不合并 main。

**改动**：只在 AccountDock 的 LyricPreview 内对当前歌词行加存在性防护；不改样式或预览策略。新增真实 React/Chrome 组件回归并纳入 qa：歌词播放到第4句后清空再换新歌、第6句直接换短数组，均不得卸载预览或抛错。第二轮任务书归档，报告末尾开始追加第二轮说明。

**验证**：同一回归在 41c1404 稳定复现 undefined.translation，修复后两种切换通过；build、qa:backend、qa 全绿，未改 qa.cjs 的 z1Words/idleInPanel。排查 LyricsLayer、currentLyricIndex 等数组访问：本次只发现 LyricPreview 在 render 中使用跨数组保留的无保护下标；其余已在同一数组计算或显式判空。

**遗留**：匹配归一化、缓存与有效期、播放意图按钮和QQ会员诊断按第二轮后续提交处理。

---

## #148 — 2026-11-17 — 最终失败原因、完整审计报告与可复算证据（后端分支 #B8）

**目标**：补齐最后的失败语义和场景证据，交付主对话可以直接复核的分支与完整报告。

**改动**：解析失败的安全可读原因通过 desktopPlayback/AudioPlayer 到达现有错误栏。增加连续五次 next、同曲重复点播、试听停止、完整源优先与权限失败回归。补充公开不可用歌曲案例、脱敏前后数据、可重算聚合脚本，修正联网工具文档的默认数据集。报告逐条覆盖任务书 §4/§5 A–N/§6、接口、预算、缓存、场景、参考许可、UI 对接和真实账号复测。

**验证**：build、qa:backend、qa 全绿，后端 210 项，架构检查通过、现有 UI QA 控制台错误 0。最终真实 Chrome 回归及 Electron 43.3 本地文件播放/seek/IPC 取消再次通过。报告公开样本共 209 条、202 个平台 ID；主要前后组 100+108，额外不可用案例另列，避免改变主要分母。最终曲单完整可播 7→6、挑战 3→3，未把失败缩短或模拟测试写成真实可播率提高。主源中位1秒、兜底4秒和真实声卡无缝目标尚未验收。

**遗留与交付**：QQ会员三档、五平台真实账号歌单、国内正常网络和真实CDN/声卡仍需用户本机复测，步骤见 `BACKEND_OVERHAUL.md`。收尾 origin/main 仍为 c0e4424，无冲突；逐步推送均遇GitHub 403，使用自包含bundle交付，不改main。原任务书与冻结界面文件未修改。

---

## #147 — 2026-11-17 — 真实媒体验证、探测连接复用与导入兼容（后端分支 #B7）

**目标**：用真实浏览器、Electron 与公开样本复核前六步，修正严格预算引出的丢结果问题。

**改动**：完整短 Range 探测等待 end 后回收连接，不再逐首销毁可复用 socket；总预算仍 6 秒，主源/取链/探测阶段调为 3.5/2.3/1.6 秒，避免探测被主源阶段提前截断。总预算退出和缓存命中均保留 traceId/阶段；登录失败返回具体原因。网易云两个歌词接口并发、各 2.8 秒，一方超时不丢另一方结果。酷狗补 special/single 和 specialid 链接。Spotify 兼容官方 items/item 和旧 tracks/track，翻页并防循环，无条目权限明确失败（不冒充空歌单）。新增公开榜单 100 首与跨平台挑战 108 首数据、联网统计、真实媒体、长暂停和隔离 Electron 工具。

**验证**：build、qa、qa:backend 全绿，后端 204 项、控制台错误 0。原生媒体本地受控自然切歌事件间隔原版 411.6–418.4ms，整修后 0.2–0.6ms；这是媒体事件，不是声卡采样。未缓冲位置从 16 秒缓冲区跳到 130 秒通过，观察到新 Range。真实等待 31 分钟后重新取链和 seek 通过。Electron 43.3 隐藏窗口/隔离 profile 下本地 WAV 导入、播放、拖动与 IPC 取消通过。100 首公开榜单与 108 首挑战集最终联网统计由报告记录，不以模拟测试代替实际成功率。

**遗留**：真实会员音质、CDN 声卡出声时延、五平台账号歌单仍需用户本机复测；网络波动和匿名授权限制不能通过放松匹配、伪造音质/逐字规避。Spotify 官方新接口仅允许本人拥有或可协作歌单，本次只按文档兼容和离线契约验证。

---

## #146 — 2026-11-17 — 封面原图像素、日志清理与线上复核修正（后端分支 #B6）

**目标**：给前端可靠的封面尺寸，去掉凭据日志，并复核真实样本暴露的恢复问题。

**改动**：新增 CoverService/coverInfo IPC，优先原图并从图像文件头读取实际像素，保留小图回退；Spotify 选 API 最大图，酷狗保留图片字段，网易云/QQ 去固定 500 限制。移除登录、Cookie、平台响应的动态日志和汽水调试页面抓取；QQ 未知表情码明确占位。主源不受平台熔断阻挡，单曲超时不计作平台故障；网易云复用 24 小时内匿名初始化文件并在桌面启动预热。

**验证**：build、qa:backend、qa 全绿，原有断言保留、控制台错误 0；新增封面/日志回归 5 项，增加连续超时后恢复用例。匿名复测确认酷狗原先成功样本在原版也会失败；网易云的主源误熔断属于本次实测找出的代码问题，已修正。完整前后统计见最终报告。

**遗留**：coverInfo.verified=false 时尺寸未实测，不可当高清原图使用；听音空间接字段由主对话处理。匿名网络不能确认真实会员取流。公共测试数据与媒体测量工具随验证提交交付。

---

## #145 — 2026-11-17 — 真实 QRC/KRC、翻译对齐与歌词缓存升级（后端分支 #B5）

**目标**：歌词跟随实际供流身份，补齐可靠逐字和翻译，绝不凭文字长度生成时间。

**改动**：网易云混合 JSON/LRC 保留普通正文；QQ 增补 songID/qrc/trans/roma 参数并接入 MIT qrc-decoder 1.0.2；酷狗从误用 fmt=lrc 改为真实 KRC 解码，带内嵌翻译。QRC/KRC 规范化为绝对毫秒 YRC，同源 80ms 内对齐精度误差。歌词路由 8.5 秒总预算，三平台安全候选并行补全，至少三个唯一正文锚点验证常数偏移，不同版本/时间漂移拒绝合并；单句翻译继续补。跨源无主时间轴时只给整句并标记 incomplete。缓存 v2，完整 30 天、不完整 6 小时、500 项、异步原子保存。切歌清空旧行并取消底层歌词请求；前端去掉字符比例重分配时间及近邻硬贴词块。

**验证**：构建、浏览器 QA、后端全绿；新增 12 项歌词回归，含真实协议合成样本、混合格式、毫秒截断、版本对齐、损坏/旧缓存、取消与不伪造时间。真实指定歌曲验证 QQ 逐字 29 行、酷狗逐字 29 行/翻译 28 行；整体覆盖在收尾实测中统计。

**遗留**：未知译名保守拒绝，明确核对的椎名林檎/本曲译名和 BTS 别名例外归一。原生罗马音字段返回时保留；前端没有新增显示。新增依赖及来源许可证见 NOTES。

---

## #144 — 2026-11-17 — 严格录音匹配、QQ 批量取链与适配器更新（后端分支 #B4）

**目标**：不把同名翻唱或不同录音版本当作原曲，消除 QQ 已失效接口的串行等待。

**改动**：共用 recordingMatch 门禁，标题、全部歌手、版本、时长均通过后评分，支持 NFKC、假名、小范围繁简/明确艺名与多歌手集合，缺证据拒绝。QQ musicu 批量 filename，补 media_mid、登录 comm/authst，实际文件前缀决定音质，只向下降级，返回登录/权益/网络分类。网易云歌曲搜索迁移成熟库 cloudsearch；酷狗按指定档位选择 hash，四路有界并发、赢家取消其他请求，修正比特率单位和档位名称。

**验证**：构建、原有 QA、后端回归全绿。115 个构造匹配案例（17 正、98 负）全部符合预期；同一拒绝集原版错接 98/98，整修后 0/98（这是刻意构造的挑战集，不是线上误配率）。QQ 请求契约 5 项通过，覆盖 authst/media_mid/批量/降级/匿名分类；公开接口小样本在本机仍受到授权与接口可用性限制。

**遗留**：无真实 QQ 账号，不能宣称绿钻 FLAC/320/128 全链路验收；需用户本机复测。未知艺名/标题译名、未知括号版本保守拒绝；不同平台没有充分元数据时可能降低可播率。

---

## #143 — 2026-11-17 — 有界解析、取消、缓存预取与音频连接回收（后端分支 #B3）

**目标**：取链有总时限，切歌回收后台请求；改善重复点播与自然切歌，避免代理断流挂起。

**改动**：统一 RequestScope 截止时间与 AbortSignal；HttpClient 和网易云库 Axios 请求接入取消。解析主源优先、其余可供流平台并发，6 秒总预算；已验证地址 2 分钟缓存、匹配 24 小时缓存、合并并发请求、强制刷新和账号变更失效。权益后台 5 分钟刷新，不阻塞播放；Spotify/汽水退出供流兜底。剩余 45 秒预取一首并缓冲独立媒体元素，开始播放时接管，单曲循环复用媒体。代理每跳校验域名、重新生成凭证头，Range/HEAD、有限 keep-alive、断流和客户端中止回收；探测最多 512 字节且验证签名，不信任伪 audio MIME。上游库原始敏感错误日志在调用上下文内静默。

**验证**：`pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿；保留原 26 项断言，播放回归扩展到 14 项，路由/代理新增 14 项，涵盖有界退出、共享取消、缓存/强刷、平台排除、Range、重定向、断流和连接回收。

**遗留**：随机队列整轮结束后才洗牌，该边界不预取；真实 CDN 无缝程度与会员权益需要整修后实测及有账号的本机复测。31 分钟真实等待验证另行运行。

---

## #142 — 2026-11-17 — 播放代次、失败出口与会话地址修复（后端分支 #B2）

**目标**：切歌时立即停止旧音频，最后一次操作生效，失败有确定出口。

**改动**：AudioPlayer 将请求、计时器与媒体绑定到播放代次；暂停、停止、切歌取消旧任务；等待取链也计时，断流重取保留进度，长暂停刷新地址，处理 play 拒绝与重复插播。播放状态以 playing 事件为准。App 的取链和音质操作收进 `lib/audio/desktopPlayback.ts`，删除重复兜底，音质响应核对代次和操作序号。IPC 映射保留 artists/extra，远程地址不写会话，旧代理地址恢复时丢弃。

**验证**：原版 12 项播放回归仅 3 项通过，修复后 12/12；`pnpm build`、`pnpm qa:backend`、`pnpm qa` 全绿。QA 的点击播放检查增加等待真实 playing 状态，原有断言保留。100 首中日英韩公开候选基线用冻结原版独立运行。

**遗留**：这一提交只隔离迟到结果；跨 IPC 的底层请求取消、统一总时限与预取将在 #B3 接通。无推送权限，继续本地提交并交付 bundle。

---

## #141 — 2026-11-17 — 后端任务书归档与跨机器 QA 入口（后端分支 #B1）

**目标**：按本次用户授权在 `backend/playback-overhaul` 独立整修，不向 main 写入。

**改动**：原文归档到 `BACKEND_OVERHAUL_BRIEF.md`，后续不改；新增 `scripts/qa-env.cjs`，支持 `NEBULA_QA_MODULES` / `NEBULA_CHROME`，保留原机器路径作为默认值，未改断言或业务行为。

**验证**：Node 24.21.0、pnpm 12.21.0；`pnpm build`、`pnpm qa:backend`（26 项）、联网环境 `pnpm qa` 全绿、控制台错误 0。受限网络首次 QA 无法加载 SoundHelix 演示音频，已在相同代码的联网运行中通过；后续均使用同一联网条件。

**遗留**：本机无 `%APPDATA%/music-nebula/cookies.json`；公开歌曲实测与播放竞态基线继续进行。会员能力不以匿名测试冒充验证。

---

## #140 — 2026-11-17 — 设计规范：新星云写进 NEBULA_UI_SYSTEM（§8.0）

**背景**：#133–#139 的主舞台星云经用户逐条验收，按约定写进冻结真源。

**改动**
- `docs/design/NEBULA_UI_SYSTEM.md`：
  - 文件头加修订说明。
  - 新增 §8.0「空间」：首尾相接的画布与疏密、三种排法（默认按颜色）的规则、歌手名的位置与空地、镜头与透镜（公式、强度、拖动换算、缩放上下限、不提供看全貌）、画法（DOM 与画布的分工和交叉淡化、外圈略暗、边缘不淡出、屏幕外一圈挂好、列表按序号排）、搜索与回到正在播放、开发者面板。
  - 改写旧卡片墙的条款：§7.1 散开（只改位置不改大小）；§8.1 标题显示条件（u < .3 且缩放 > .55）；§8.2 景深（滤镜曲线删除，只靠透镜大小和外圈略暗）；§8.3 悬停（卡片本来就不旋转、不模糊）。
  - §11 签名时刻第 1 条；§12 禁止清单加两条（随机撒一片作默认、随机旋转、有边界 / 中心 / 看全貌；到边上才淡入闪现、按远近给列表排序）；§13 实施批次加「主舞台星云」一行。
- `docs/project/ARCHITECTURE.md`：新增 `lib/space/` 模块说明；`useSearchCluster` 改为「卡片不动，镜头飞到命中」。

**验证**：纯文档；对照 `world.ts` / `lens.ts` / `useStage.ts` / `stars.ts` 核对了数值。

---

## #139 — 2026-11-17 — 删除旧卡片墙；QA 主套件改测星云

**背景**：用户验收 #136–#138 后说「开始收尾」。新星云是唯一的主舞台，旧卡片墙（验收期间留在开发者面板里的退路）删除；QA 主套件原来固定旧墙跑，改成测星云。

**改动**（执行交给 implementer 子代理，我审查、复测）
- **删除的旧卡片墙代码**：
  - 周期平铺回绕：`layout.ts` 的 `computeTileSize`、`generateCards`、`cardScreenPos` 等，`panEngine` 的平铺分支和 `animateTo`；
  - 每张卡随机旋转：`CardSpec.rotateZ`；
  - 径向鱼眼：`fisheye.ts`；
  - 空间索引：`spatial.ts`；
  - 搜索聚簇：`search.ts` 的 `buildClusterPositions`、`panForCentering`；
  - `useStage` 里旧墙的整条帧循环、`MusicCard` 的旧位置算法、`StageCanvas` 的旧分支；
  - 设置里的 `classic` 标记和开发者面板的「旧墙」。
  - `src scripts` 共 +327 / −976 行。
- **接口收紧**：
  - `PanController` 的星云参数改为必填；
  - `boundedCardStyle` 不再返回 null；
  - `useSearchCluster` 只接 `controllerRef`、`worldRef`；
  - `StageMode` 并入 `StageLayout`，`setSpaceLab({ mode })` 和 `space().mode` 照旧可用；
  - 设置键仍是 `stage-space.v3`，读取时忽略旧的 `classic`。
- **QA 主套件**（`scripts/qa.cjs`）不再固定旧墙，在默认的按颜色排法、1000 首演示曲库上测：
  - 挂载数 ≤ 140，屏幕内数量在合理范围；
  - 舞台和星层画布存在；
  - 透镜：中心卡片比外圈大，层级更高，没有模糊滤镜；
  - 悬停：转正、去模糊、置顶、放大；
  - 缩放停在下限（≥ 0.279）不再变小；
  - 首尾相接：飞到很远、长距离拖动后，平移量都收在一个周期内。
- **「主舞台星云」一节**（16 首曲库，原「主舞台方向原型」）：
  - 三种排法检查舞台、画布、卡片数、周期、缩放下限、没有重复的歌；按歌手时检查歌手名列表；
  - 新增 #137 回归：换排法后等过整片淡入，放大到 1 倍、四个方向拖动，挂载淡入动画重放次数和卡片 DOM 节点挪动次数都必须是 0。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔、`pnpm build:desktop` ✔。
  - QA 实测：挂载 117、屏幕内 68；透镜中心卡缩放 .872，外圈 .492；缩放下限 .341；回归计数全是 0。
  - 「空域歌词逐字层」一项原来要从 soundhelix.com 加载真实音频，网慢时 10 秒内播不到第一句歌词，偶发失败（子代理和我各遇到过，同一份构建一次过一次不过）。改成用 QA 自己生成的 20 秒本地静音 WAV（data URL）播放，之后连跑两遍全绿。
- 真实数据（用户资料副本，桌面版）：
  - 打开默认按颜色；按歌手时搜「Imagine Dragons」，镜头飞到这团中间，22 首亮、其余变暗；开发者面板只剩三种排法；
  - 中等窗口 / 2K、三档缩放、四个方向拖动：动画重放和节点挪动都是 0，新挂上的卡片都在屏幕外（2K 0.57 倍撞上 140 张上限时除外，第一帧透明度 ≤ .19）；
  - 控制台无错误。

**遗留**
- #137 回归跑在 16 首曲库上，卡片少，灵敏度不如 1000 首；需要时可以在主套件的拖动环节再加一份。
- QA 里其余播放类用例仍用 soundhelix.com 的音频，网很慢时也可能偶发失败，需要时同样换成本地音频。

---

## #138 — 2026-11-17 — 按歌手：歌手名随机放在星团上方、下方或中间，并给名字留出空地

**背景**：用户验收 #136、#137 后提出最后一处修改：按歌手排列时，歌手名一律写在星团上方。希望位置带一点随机性，可以在上方、下方，也可以在星团中间被这位歌手的歌围住；名字在星团中间时不能被封面挡住，要给它腾出完整的地方。

**改动**（`world.ts` 的 `buildCluster` / `blobPoints`，`stars.ts` 画名字）
- **位置按歌手固定随机**（同一位歌手每次打开都一样）：
  - 约 42% 放在星团中间，29% 上方，29% 下方；
  - 歌不够围住名字时（名字长、歌少），改放上方或下方；
  - 大星团（14 首以上）中间的名字不一定在正中，会稍微偏一点。
- **名字有自己的空地**：
  - 空地按缩得最远时（0.28 倍）名字的大小留，以卡片盒（封面 + 标题区）计，再近都放得下；
  - 星团中间的名字：排点时挖掉这块空地，歌围着它排，再加一点余量，抵消透镜在径向上把卡片挤近一些；
  - 上方 / 下方的名字：放在最高 / 最低那张卡片盒外 10 单位处；摆星团时把名字算进半径（`rPlace`），单曲歌手也绕开名字，别的星团、单曲都压不到它。
- **字号随缩放变**：
  - 比封面长得慢——封面放大到 2 倍时，字放大到约 1.5 倍，最大 3.2 倍；
  - 缩远时名字清楚，放近时名字也跟着长，空地不显得空；
  - 画的时候再量一次字宽，比留的地方宽就缩字，保证不出空地。
- 名字只给 6 首以上的星团，这点不变。调试口 `__nebula.space()` 增加 `labels`，新增 `__nebula.lookAt(x, y, zoom)`。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
- 离线（用户真实歌单 1441 首，另取前 200 首、前 60 首）：
  - 37 个名字，上方 13 / 下方 11 / 中间 13；
  - 所有卡片盒都不压名字（首尾相接取最近一份，按最远缩放时名字的大小算）；
  - 中间的 13 个四个方向都有这位歌手的歌围着；
  - 最小间距仍为 186；周期 12893 → 13531（大约 5%）；生成约 100ms。
- 真实数据（用户资料副本，桌面版，1424×835）：
  - 星团中间：Imagine Dragons、RADWIMPS；上方：Taylor Swift；下方：Justin Bieber；
  - 在 0.28 / 0.62 / 1.0 倍下实拍，名字都在空地里、没有封面压住，控制台无错误。

**遗留**：用户已验收 #136、#137；接下来删旧卡片墙、改写 QA 主套件、写进 NEBULA_UI_SYSTEM。

---

## #137 — 2026-11-17 — 默认改为按颜色；修拖动时满屏卡片闪烁；边缘卡片不再闪现

**背景**：用户看过三种排法后认为按颜色纯视觉上最好看，第一眼印象最重要，要求默认改成按颜色。同时报告两个问题：放大到中等偏大时拖动，所有卡片跟着拖动疯狂闪烁（缩远时没有）；边缘卡片进入时是闪现出来的，希望它「原本就在那个地方」，拖过去自然看见。

**原因**
- **闪烁**：交给 React 的卡片列表按离镜头远近排序，这个顺序每帧都在变。每次有卡片进出（放大时很频繁），React 按新顺序在 DOM 里挪动一大批卡片节点；节点被挪动会让 CSS 挂载淡入动画（`space-card-in`，0.4s 从 0 淡入）从头再放一遍，于是满屏闪。缩远时卡片都画在画布上，所以不闪。
  - 实测（用户数据副本，中等窗口 0.87 倍拖一轮）：动画重放 1327 次、节点挪动 1292 次。
- **闪现**：卡片在离屏幕边缘只有约 10–30px 时才挂上，挂上后用 0.4s 从透明淡入；另外屏幕边缘本身有一圈按位置的淡出。拖动时卡片到了边上才浮现。

**改动**
- **默认排法改为按颜色**（`lab.ts`）：
  - 设置换新键 `stage-space.v3`，#134–#136 比较三种排法时存下的选择不带过来，打开就是按颜色；
  - 设置里「按颜色」排第一，三种排法的说明按首尾相接的画布重写。
- **卡片列表按 id 排**（`useStage.ts`）：已挂着的卡片相对顺序不变，进出只插入 / 删除，不再挪动节点；层叠一直靠 z-index，不靠 DOM 顺序。
- **挂载淡入只在打开 / 换排法时**（`styles.css`）：舞台挂 `data-arriving` 约 0.9s。用 data 属性而不是 class，因为 className 归 React 管。拖动时进来的卡片不淡入。
- **边缘像一扇窗**：
  - 去掉 DOM 卡片和画布缩略图按屏幕边缘的淡出，卡片被窗口边缘直接截断；透镜外圈略暗保留。
  - 挂载范围放大到屏幕外 1.5 张卡 + 60px（滞回 2.3 张），候选查询范围相应放大（`QUERY_PAD`）。拖进来时卡片早已挂好，就在那里。
- **卡片初始样式带上正确透明度**（`active.ts`）：用舞台帧循环这一帧算好的值，没有就按同一条公式算，不再从 0 淡入或从 1 闪一下。透明度公式（`domShare` × `airAlpha`）抽成共用函数，DOM 卡片和画布共用。
- **超过 140 张挂载上限时**（2K 屏幕缩到中等远近）：交界处按离中心的远近交叉淡化一段，卡片往里走时从画布缩略图慢慢换成 DOM 卡片，而不是到某一圈突然一换。
- **`queryRect`**：查询范围跨过的格子超过一圈时只走一圈，小歌单 + 大余量时不会重复返回同一首歌（原来部分跨圈时会重复）。
- **空歌单修复**：按颜色排法遇到空歌单时会报错，首次启动默认按颜色时会碰到，已修。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔（QA 固定旧墙的键改为 v3）。
- 真实数据（用户资料副本，桌面版）：中等窗口 1424×835 和 2K，按颜色 / 按歌手，缩放 0.57 / 0.87 / 1.44，四个方向各拖一轮。
  - 改动前：动画重放每轮 116–3001 次，节点挪动 94–6450 次。
  - 改动后：两项都是 0。
  - 新挂上的卡片全部在屏幕外，离边缘最近 100–220px。唯一例外是 2K 缩到 0.57 倍时撞到 140 张上限，那时在屏幕上挂上的卡片第一帧透明度 ≤ 0.15，其余由画布画。
  - 帧时间不比改动前差（中位数 4–12ms）。
  - 打开时默认是按颜色，控制台无错误。

**遗留**：删旧卡片墙、改写 QA 主套件、写进 NEBULA_UI_SYSTEM 仍等 #136 验收。

---

## #136 — 2026-11-16 — 星云改成首尾相接、没有尽头的平铺画布（去掉边界和中心密四周稀）

**背景**：用户提议把星云边界去掉，做成同一个方向拖下去没有尽头的画布，永远看不见边界；去掉全局分布本身的「中心密、四周稀」，变成平的分布，只保留镜头的透镜。讨论后确认：旧版平庸的病根是位置没有意义，不是无限画布；默认用有含义的排法（按歌手）就不是回到旧版。用户「开始改」。

**改动**（`world.ts` 重写，`lens.ts`、`panEngine.ts`、`useStage.ts`、`stars.ts`、`active.ts`）
- **首尾相接的画布**：
  - 世界是边长 period 的正方形，四边首尾相接，往一个方向一直拖会从另一边接回来。
  - 点的分布直接在首尾相接的画布上做蓝噪声（泊松圆盘，距离按首尾相接算），接缝两边同样随机不挤，没有一条线。
  - 投影取每首歌离镜头最近的那一份。
  - 平移每帧收回一个周期内（世界是周期的，看不出变化）。
  - 搜索、回到正在播放走最近的那条路。
- **疏密处处一样**：最小间距 190px（按歌手团内 186px），去掉了中心 186 → 边缘 280px 的放宽。唯一的焦点是镜头的透镜。
- **三种排法**：
  - 随机：均匀撒满，每次打开换种子。
  - 按颜色：横向 = 色相，绕一圈正好一个周期（色相本来首尾相接）；纵向 = 深度（近中性的按深到浅、有颜色的按淡到浓），上下两半镜像，上下接缝也连续。往右拖颜色沿彩虹走，往下拖由暗到鲜艳再回到暗。
  - 按歌手：星团从大到小，放在画布上均匀分布的候选位置（R2 低差异序列）中第一个放得下的地方，没有中心，大星团散在各处。单曲歌手填在团与团之间，按同一套色带规则排。
- **缩放下限**（`zoomFloor`）：最远也要认得出封面（0.28 倍）；同时一屏不超过周期的一部分（大歌单 60%，小歌单最多 92%），同一首歌不会在同一屏里出现两次。小歌单周期至少 1800px。
- **歌手名**：按歌手时，6 首以上的星团在正常缩放下也淡淡写出名字（像地图上的地名），拉远时清楚一些。
- 删掉镜头不出边缘的限制（`clampRadius`），类型 `BoundedWorld` 改名 `SpaceWorld`，字段 `radius` 改为 `period`。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔（「主舞台方向原型」一节改读 period）。
- 布局离线验证（用户真实歌单 1441 首，另取前 200 首、前 16 首）：
  - 最小间距 186–190px（含接缝），坐标都在一个周期内；
  - 生成 ≤ 80ms；
  - 周期：按颜色 / 随机约 9350，按歌手 12893；
  - 缩放下限：1441 首在中等窗口 0.28、2K 下 0.33–0.45。
- 真实数据（用户资料副本，桌面版），1424×835 和 2K，三种排法：
  - 一路往一个方向拖过一整圈，镜头中心正常回绕，屏幕上没有重复的歌，看不出接缝；
  - 按颜色往右拖时颜色沿彩虹变；按歌手缩到最远是一片均匀散开的专辑墙群岛，歌手名淡淡标着；
  - 控制台无错误。

**遗留**
- 2K 下按颜色 / 随机缩到最远时（0.45 倍），卡片约 77px，仍是 DOM 卡片（上限 140 张），拖动比中等窗口重。删旧墙时把卡片位置改为直接写 transform，一起降成本。
- 验收后删旧卡片墙、改写 QA 主套件、写进 NEBULA_UI_SYSTEM。

---

## #135 — 2026-11-16 — 不再允许缩到看见整片星云（缩放下限 + 镜头不出边缘），去掉看全貌

**背景**：用户在同一首歌、同一份歌单下看了三种排法的真实截图：放大进星云里、歌曲散落铺满屏幕时好看；一旦缩到露出全貌就「一言难尽」。用户提议设一个缩放下限，不让人缩到全局视角，问这能不能解决问题。

**判断**：能，而且是对的方向。全貌的问题不是画法，而是尺度：1441 张封面缩到 6–12px，单张认不出，又没小到融成一片质感，卡在两头都不是的中间；整团的轮廓本身也没有含义。这个软件的好看发生在「人在星云里」的尺度上，看不见边界反而更像一片无尽的星云。

**改动**
- **缩放下限**（`useStage.ts` → `PanController` 的 `bounded.zoomMin`，随窗口变）：
  - 最远也要认得出封面：卡片在屏幕上约 48px（0.28 倍，正好是一面小封面拼成的墙）；
  - 大屏幕视野更大，再收一点：视野半径不超过星云半径的 60%（2K 全屏下按歌手 0.33、按颜色 / 随机约 0.29）；
  - 小歌单一屏装得下，就停在默认缩放 0.62。
  - 窗口变大后下限变高时，下一帧按屏幕中心为锚收回来。
- **镜头不出边缘**（`bounded.clampRadius`）：镜头中心离星云中心最远 = 星云半径 × 0.96 − 0.68 × 视野半径。走到边上时，视野里星云外的空处不超过约三分之一，边缘只是变稀，看不到整团的轮廓。
- **去掉看全貌**：实验室的「看全貌」按钮和命令、色雾都删了。按歌手的歌手名只给 6 首以上的星团，只在拉远时（0.46 → 0.3）淡入。
- 没有封面的歌画成小封面时，用和卡片占位一样的深色（原来是浅灰方块，太显眼）。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。「主舞台方向原型」一节改为检查：滚轮一直往外缩会停在下限（≥ 0.28，小歌单停在 0.62）。
- 真实数据（用户资料副本，桌面版），1424×835 和 2K 全屏，三种排法：
  - 缩到最远：中等窗口都停在 0.28，2K 下 0.29–0.33，封面都认得出，看不到整团轮廓；
  - 一路拖到边上：视野基本铺满，只在角落变稀；
  - 控制台无错误。

---

## #134 — 2026-11-16 — 星云排法做成设置项（按歌手 / 按颜色 / 随机），看全貌重做，新星云成为默认

**背景**：用户看过 #133 的原型后定了：两种模式视觉同源，只是聚类方式不同，做成设置项，再加一种「真随机」；聚焦单首和缩放看一大片时都不错，但看全貌像万花筒、LED 点阵（向日葵点阵的螺旋 + 一样的发光点），单看和这个软件没有关系。用户确认方案「开始改」。

**改动**
- **设置项**：设置 › 外观 新增「星云 · 星云怎么排」：按歌手（默认）/ 按颜色 / 随机，下面一行说明随选项变。
  - 随机 = 不按歌手也不按颜色，每次打开换一个种子重撒，这次用完之前位置不变。
  - 按颜色 / 按歌手用固定种子，同一份歌单每次排出来一样，方便记住位置。
- **新星云成为默认**：存储换新键 `music-nebula.stage-space.v2`，原型阶段在旧键里存的选择不带过来。舞台实验室（Ctrl+Shift+M）保留：「旧墙」是验收期间的退路（只在实验室里），另可调透镜和倾角。
- **点的分布换成蓝噪声**（`world.ts`）：变间距泊松圆盘采样（Bridson），取代向日葵点阵。
  - 最小间距中心 186px、往外到 280px，卡片不重叠；
  - 轮廓按「带起伏的半径」取点，外缘像一团云，不再是正圆；
  - 被星团隔开的空隙会补种子长满。
  - 按颜色仍是「方位 = 色相、半径 = 深 → 浅 → 淡彩 → 浓彩」，但点是蓝噪声，圈与圈之间没有可见界线。
  - 按歌手的团内也换成蓝噪声（种子按歌手名，形状每次一样），单曲歌手填空位同样用蓝噪声。
- **看全貌重做**（`stars.ts`、`thumbs.ts`）：
  - 不再画发光点：屏幕上 72px 以下一直画真封面，最远处约 6–12px，用另做的 18px 小图（分两步缩，不发花）。缩略图没到时先画一块封面代表色的小方块。
  - 缩小时底下铺一层很淡的色雾：每首歌的封面色在世界坐标里晕开、叠加后模糊（一张 384px 的小图，世界或色调变了才重画，每帧只画一次）。
  - 正在播放的那张有一圈细框；按歌手时的歌手名带暗影，压在封面上也读得清。
- **邻近反馈去掉布局抖动**（`glassGlow.ts`）：原来对每张卡「读位置 → 写变量」交替，每张都强制重算一次样式；改成先全部读完再统一写，状态没变就不写。行为不变。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
  - 主套件在验收期间固定跑旧卡片墙（断言是按旧墙写的：鱼眼、周期回绕、搜索聚簇）；
  - 「主舞台方向原型」一节检查按歌手 / 按颜色 / 随机三种都能排布、缩到全貌时 DOM 卡片全部卸掉、能切回；
  - 空曲库首次启动在新默认值下正常。
- 布局离线验证（用户真实歌单 1441 首）：最小中心距 188 / 186 / 190px，无 NaN；生成耗时按颜色 45ms、按歌手 109ms、随机 41ms。
- 真实数据（用户资料副本，桌面版）：
  - 三种排法的默认视图、逐级缩小、全貌都截图核对；
  - 设置面板的新选项能切换舞台；
  - 控制台无错误。
- 拖动帧耗时：干净条件下默认视图约 7ms，全貌（1441 张小封面）约 12ms；同一场景不同轮次波动大（7–47ms），疑似机器上同时有别的渲染在抢资源。主要开销仍是 DOM 卡片的样式重算（每张约 50µs）。

**遗留**
- 用户验收后：删旧卡片墙（周期回绕、旧鱼眼、搜索聚簇、classic 分支）和实验室的「旧墙」，改写 QA 主套件，把新星云写进 NEBULA_UI_SYSTEM。
- 卡片位置改为直接写 transform（不经 CSS 变量），进一步降样式重算，可在删旧墙时一起做。

---

## #133 — 2026-11-16 — 主舞台方向原型：A 色彩星图 / B 星团（开发者面板切换，默认不变）

**背景**：用户对比 Folia 的密铺墙后认定「随机撒一片悬浮卡片」本身是平庸方案，要大胆推翻；不做墙，做两个方向的原型，直接做在软件里、用真实封面比较。审计结论见 CONTEXT_SNAPSHOT。

**怎么看**：`Ctrl+Shift+M` 打开「舞台实验室」。可以：
- 在「现有 / A 色彩星图 / B 星团」之间切换；
- 调透镜强度（中心放大 1–2.5 倍）、镜头倾角（0–20°）；
- 开关「环境色跟随镜头」；
- 一键「看全貌」「回到正在播放」。

默认是现有卡片墙，平时用的样子不变。

**两个方向**
- **共同的空间**（`src/lib/space/`）：
  - **有边界：** 一整片星云，不再周期回绕；镜头中心限制在星云内，缩小能看到全貌和它的形状。
  - **真正的中心密、四周稀：** 向日葵点阵，间距从中心 196px 往外放宽到 300px。面积系数 1.1 时最近邻间距约等于设定间距，实测最小中心距 179px，卡片（172px）不重叠。
  - **真鱼眼透镜：** 位置和大小一起变，中心放大 1 + 透镜倍，屏幕角落不动，大卡不再压住邻居（`lens.ts`）。透镜只在放大时生效（缩放 0.3 → 0.8 渐入），缩小看全貌时是不变形的平面地图。
  - **开场镜头：** 对准正在播放的那首，缩放 0.62，不再固定在画布中心（原来每次首屏都是同样几首）。
  - **每张卡不再随机旋转：** 倾角作用于整片平面。
  - **边缘淡入淡出：** 卡片在屏幕边缘、透镜外圈淡出，挂上时淡入。
  - **拖动按透镜换算：** 按手下那一点的局部放大率换算，手下的卡片跟着手走；滚轮以屏幕中心为锚。
- **A 色彩星图：**
  - 每张封面一个代表色（OKLab 加权平均，彩色像素权重更高）。
  - 方位角 = 色相（红在正上方）。
  - 半径：近中性的封面（彩度 < 0.035，用户曲库里约一半）按明暗从深到浅排在内圈，有颜色的按彩度从淡到浓排在外圈。半径方向是一条连续过渡：深 → 浅灰 → 粉彩 → 鲜艳。
  - 每一圈找一个整体旋转，让方位尽量贴近真实色相角。
- **B 星团：**
  - 同一歌手（按 / 、 & , feat. 拆开取第一个）聚成一团，团内 196px 向日葵点阵，同专辑落在同一扇区。
  - 两首以上的星团由大到小贪心放在离中心最近的空位（网格加速，23ms），星团间距 56 + 0.32 × 较小半径，留出空气。
  - 只有一首歌的歌手（484 位）填进星团之间和外围的空位，按 A 的色彩顺序排，读起来是一圈色带，不再随机散落。
  - 缩小时标出星团名（4 首以上），大的先占位，重叠的不写。
  - 搜歌手 → 镜头飞到星团、缩放到正好装下。
- **星层画布**（`stars.ts`、`thumbs.ts`）：
  - 屏幕上 56px 以下的卡片不挂 DOM，改在画布上画圆角缩略图（就是取色时下载的 90px 小图），56–72px 之间和 DOM 卡片交叉淡化。
  - 再小就化成一颗封面颜色的星（叠加混合，越密越亮）。
  - 画布上的小封面也能点播（命中检测，拖动后的松手不算点击）。
- **搜索：** 有边界星云里卡片不挪，命中的亮、其余降到 16%（星层同步）；回车 / 点选后镜头飞过去。现有卡片墙的搜索不变。
- **环境色跟随：** 镜头附近卡片的封面色调，每 220ms 更新，CSS 过渡 1.4s。

**性能**
- 实测：DOM 卡片同时变动时样式重算每张约 50µs/帧。原型初版在 0.3 倍缩放下挂 190 张卡，拖动每帧 40–54ms。CSS 对照实验（阴影、will-change、透明度、3D 上下文、z-index）都不是原因。
- 改成小卡交给画布后，用户资料副本、桌面版、1424×835 下拖动每帧：
  - 0.3 倍：A / B 都是 4.2ms；
  - 只剩星时：4.1ms；
  - 默认视图：A 10ms（约 50 张 DOM 卡）、B 5ms。
- 卡片组件在有边界星云里不因 pan / zoom 变化重渲染（位置全由帧循环写）；初始样式不写透明度（原来写 0，导致每次重渲染都闪一下）。

**改动文件**
- 新增：`src/lib/space/{lab,tone,lens,world,stars,thumbs,active}.ts`、`src/components/SpaceLabPanel.tsx`、`space-lab.css`。
- 修改：
  - `panEngine.ts`：有边界选项、整体飞行 `animateToCenter`；
  - `useStage.ts`：有边界的帧循环、星层、环境色、画布点播、开场镜头；
  - `useSearchCluster.ts`：有边界时飞行而不挪卡片；
  - `StageCanvas.tsx` / `MusicCard.tsx`；
  - `App.tsx`：接线、调试口 `stageMode` / `space`；
  - `styles.css`：`.is-bounded` 规则。
- 现有卡片墙的代码路径行为不变。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。新增断言「主舞台方向原型」：两种模式都能排布（位置都是有限数）、有星层画布、缩到全貌时 DOM 卡片全部卸掉、切回现有后一切照旧。
- 布局离线验证（用户真实歌单 1441 首）：
  - A 6ms、B 16ms；
  - 最小中心距 179px，无 NaN；
  - B 670 个星团，零重叠。
- 真实数据（用户资料副本，桌面版）：
  - 默认视图、拖动、逐级缩小、看全貌、搜「Taylor」、倾角 12° 都截图核对；
  - 1441 张封面取色完成并缓存；
  - 控制台无错误。

**遗留**
- 默认视图拖动 A 偶有 20ms 以上的帧（挂卸卡片时）。
- 画布上的小封面没有悬停效果。
- 「选中就地展开」放到第二版。
- 等用户比较两个方向后再定。

---

## #132 — 2026-11-16 — 项目卫生：UI 分支合入 main，回到单主线

**背景**：前端收尾（#131）验收通过。主舞台要大胆重做（方向原型），开工前用户要求整理分支：UI 分支合入 main，`ui/nebula-design` 整理后删除，回到 main；具体怎么管理交给 agent 判断。

**做了什么**
- `ui/nebula-design-deepseek-codex` 快进合入 `main`：68 个提交，main 没有自己的新提交，零冲突，已推送。
- main 工作区里有 3 处 2026-11-08 迁目录时留下、一直没提交的改动（`vite.config.ts`、`scripts/qa.cjs`、`scripts/desktop-play-smoke.mjs` 里的产物路径）。它们和 UI 分支里已提交的版本完全一样，所以先丢弃再合并，没有丢内容。
- `ui/nebula-design` 并不是空的，有 2 个提交，共约 6300 行：
  - mimo-hermes 的独立 HTML 原型 `prototype/`；
  - 旧 Dock 原型 `dock-prototype-v3.html`；
  - 两份播放器母稿的副本，是 `docs/design/` 里同名文档的旧版本。

  原型不作为实现真源，所以打成带说明的标签 `archive/ui-nebula-design`（已推送）后，删除了分支（本地 + 远端）。要取回：`git checkout archive/ui-nebula-design -- prototype/`。
- 工作目录收成一个：`本仓库目录`（main），会话搬到这里；`nebula-ui` 工作树和已合入的 UI 分支，在会话搬过去后删除。
- main 工作区的 Electron 依赖里缺程序本体：pnpm 安装时跳过了 Electron 的下载脚本，`pnpm desktop` 会起不来。从旧工作区的同版本（43.3.0）本地复制补齐，没有重新下载。
- 文档：
  - `AGENTS.md` 的分支纪律改为单主线；
  - HANDOFF、CONTEXT_SNAPSHOT、USER_PROFILE、PROJECT、NOTES、README、docs/README 去掉双工作区和 UI 分支的说法，README 进度表更新；
  - CONTEXT_SNAPSHOT 记下主舞台空间系统的审计结论，以及用户定的方向：做方向原型 A 色彩星图 / B 星团，不做墙。

**以后的规则**
- 新功能直接在 main 上小步提交，每步 build + qa 全绿。
- 实验性改动挂在默认隐藏的开发者开关后面，默认体验不变。
- 确需分支时用短命分支，合并后即删。
- 不再开长期分支或第二个工作树。

**验证**
- main 上 `pnpm build` ✔、`pnpm qa` ✔、`pnpm qa:backend` ✔、`pnpm build:desktop` ✔。
- 用用户资料副本从新位置启动桌面版：1441 首歌单和上次播放的歌都恢复（本地存储和目录位置无关），控制台无错误。

---

## #131 — 2026-11-16 — 前端收尾：切歌大封面交叉淡化、听音空间窄窗口版式

**背景**：用户决定先完成前端收尾（#118 遗留两项），再审主舞台卡片空间结构。

**改动**
- `ListenSpace.tsx`：新增 `useArtCrossfade`。新封面用 `Image.decode()` 后台解码完再换上，旧封面作为 `.ls-art-prev` 盖在大封面和发光副本上 0.7s 淡出；解码完成前一直显示旧封面；连续切歌时取消前一次。无封面的占位渐变走同一条路。
- `listen-space.css`：`.ls-art-prev` 与淡出动画；减少动效时不显示旧封面层。
- `lib/listen/layout.ts`：
  - 间距下限 0.24×封面边长（1024×700 原来 45px → 71px；1280×1380 原来 40px → 92px），差额从歌词块宽里让，整组宽度和左右边距不变；16:10 及更宽的窗口不受影响。
  - 封面按中心定位（37.7% 高处），新增 `--ls-y`；16:9 下与原来一致，竖长窗口里封面不再钉在上部、下半屏空着。
- 文档：真源 §9.9 加窄窗口与切歌两条。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。「听音空间整组居中」断言加两个尺寸：1024×700 间距 71 ≥ 0.24×294；1280×1380 间距 92、封面中心在 37.7%。
- 真实数据（用户资料副本，桌面版）：
  - 切下一首后旧封面层透明度按 100ms 采样 1 → .86 → .37 → .17 → .07 → 移除，控制台无错误。
  - 1024×700、1280×1380、1024×1100 三个尺寸截图核对。

---

## #130 — 2026-11-16 — 快照刷新：#124–#129 全部验收通过

- `CONTEXT_SNAPSHOT.md`：标记 #124–#129 验收通过、当前无待验收改动；「下一步」去掉已完成的星云漫游歌词重设计，改为前端收尾 → 后端批次 → UI 分支并回 main，等用户选。只改文档。

---

## #129 — 2026-11-16 — 听音空间宽窗口整组居中、占位封面去糖果色

**背景**：用户验收 #128 通过。另提两处：2K 窗口下听音空间歌词快居中、右边空一大块（中等窗口反而合适），而且长句已经在 908px 处折行，说明右边空白并不归歌词用；后端没拿到封面的歌，占位封面还是高饱和糖果色。

**原因**
- 封面左边距 10.6vw、歌词栏 43.75vw 起，全按窗口比例；歌词一行最宽 760px×k，而 #125 之后 k 只随高度阻尼增长。窗口宽过约 1600px 后歌词块不再变宽，多出的宽度全堆在右边：2544×1375 下封面左边 270、右边留白 523，整组中心偏左 127px。
- 之前去掉的是没有封面时的**背景**兜底；卡片本身的占位渐变（70% 饱和）在 5 处还在用。

**改动**
- 新增 `src/lib/listen/layout.ts`：「封面 + 间距 + 歌词块」整组摆放，间距最多 0.4×封面，剩余宽度左 54% / 右 46%；歌词栏宽收成「一行最宽 + 40k」。`ListenSpace` 挂载时和窗口变化时写 `:root` 变量；`listen-space.css` 里歌词栏、右栏详情改读变量，`.ls-root` / `.ls-hero` 不再各自定义（兜底放 `:root`）。
- 新增 `src/lib/coverPlaceholder.ts`：低饱和深色渐变 `placeholderBg` / 纯色 `placeholderFill`；`MusicCard`（卡片与发光）、`BottomPlayer`、`ListenSpace`、`SearchBar` 改用它；黑胶中心标签 70% → 22% 饱和。
- 文档：真源 §9.9 加水平布局、无封面占位改写。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。新增断言「听音空间整组居中」：1600×900 下封面左边距仍 ≈10.6vw（实测 168）；2544×1375 下右 / 左留白比在 0.65–1 之间（实测 471 / 356，按栏右边量）。
- 真实数据（用户资料副本，桌面版，「As I Am」）：
  - 1408×809：封面 148–488、歌词栏 615–1319，和改前差 1px。
  - 2544×1375：封面 471–1049、最长一行到 2143，右边留白 401（改前封面 270–847、歌词 1113–2021、右边 523）。
  - 无封面的「FANTASTIC BABY」：听音空间大封面、星云卡片都是安静的深色占位。
  - 控制台无错误。

---

## #128 — 2026-11-16 — 设置面板重排落地（样张 L）

**背景**：用户确认样张 L：四个分页、新叫法、「更多排版」默认收起、预览手动切换，切换按钮选 A（标题切换），「开始落地」。

**改动**
- `AccountDock.tsx` 设置页重写：
  - 页签加「聆听」（`DockSettingsPage` 加 `'listen'`）。
  - 歌词页：一张预览 `SettingsPreview`（手动切「星云上 / 听音空间」，原两张预览合一）；分组改成两处通用 / 星云上 / 听音空间；「更多排版」默认收起，歌词层次改成开关「歌词浮在卡片上面」。
  - 新取色区 `ColorPick`：封面采样（`sampleCover`）+ 常用色 + 色相 / 浓淡，替换 `input[type=color]`。
  - 聆听页：说明段 + 总开关；三张小场景方案卡 `MiniScene`；关掉时变暗、不能点。
  - 背景页：改名；Wallpaper Engine 卡显示标志图 / 当前壁纸预览（`WallpaperArt`）；自己的视频也显示画面；说明文案。
  - 外观页：改名、性能优先说明、页脚。
  - 新增 `useSegAlign`：同一页里段数相同的分段控件，取同一段宽对齐。
- `right-panel.css`：新增预览切换、取色区、更多排版、聆听页、小场景动画、标志图等样式；减少动效时全部静止。
- 新资源 `docs/logo/wallpaper-engine.webp`（用户提供的官方图，裁成 326×200，约 4.8KB）。
- 文档：真源 §9.5 加重排块。
- 设置项的数据和默认值都没变，只改了界面。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。
  - 改了原有流程：「3 秒」挪到聆听页。
  - 新增断言「设置面板重排」：聆听页 3 张方案卡和说明段；歌词页 1 张预览、2 个切换按钮、没有旧的第二张预览；可见的两段控件左右对齐；更多排版默认收起；没有系统取色器。
- 真实数据（用户资料副本，桌面版）：
  - 四个页签齐全，各页截图核对。
  - 取色区展开后「封面里的颜色」取到 6 个，常用 8 个，两根滑杆正常。
  - 更多排版展开正常（高 99px）。
  - 预览切到听音空间后，用同一个引擎唱当前歌。
  - Wallpaper Engine 卡显示标志图。
  - 控制台无错误。
- 测试中发现资料副本的本地存储损坏（只剩一项、歌单记忆丢失），已从用户资料重新复制本地存储，原副本留作 `Local Storage.broken-*`；真实资料没动。

---

## #127 — 2026-11-16 — 样张 L 第 2–6 版：取色区、分段对齐、背景方案卡、预览切换三种样式（只出样张）

**背景**：用户在样张 L 上留了评论，又在会话里定了四个待定问题：四个分页、新叫法都满意，「更多排版」默认收起，预览改成手动切，切换按钮重新设计。

**样张改动**（<https://claude.ai/artifact/JC3mxeaZpovAVX6EykGm2K>）
- **第 2 版，自定义颜色**：不再用系统取色器（RGB / 十六进制）。点色块或选「自定义」，在这一行下面展开取色区：封面里的颜色一排、常用 8 色一排，再加「色相」「浓淡」两根细滑杆，全程不出现数值；选中的圆点里打勾。
- **第 3 版，分段控件对齐**：同一页里段数相同的分段控件，取同一个段宽（按最宽的那段撑开），左右边缘对齐。软件里原来只靠「每段至少 56px」，新叫法变长后不够用，落地时要把这条规则改成按页对齐。「Aa 衬线」的字号把控件撑高了 2px，已改成同高。
- **第 4–5 版，背景方案卡**：
  - Wallpaper Engine 卡没选时，显示官方蓝色标志图（用户提供的 `E:\wallpaper-engine-og-cover.png`，裁成卡片比例，约 10KB）；选了壁纸后换成那张壁纸的缩略图，标「当前壁纸」。缩略图用壁纸库已有的 previewUrl。
  - 自定义图片卡同理：没选时保持「+ 选择图片或视频」，选了显示图片，标「我的图片」。
- **第 6 版，预览手动切换**：去掉全部自动切换，切换按钮出三种样式，样张上方可以换着看：
  - A 标题切换（推荐）：预览上方一行「星云上 · 听音空间」，字和分组标题同一套，选中的那个下面有一条 2px 细线滑过去，右侧写「实时预览」。不压在歌词上。
  - B 翻页圆点：预览底部两个点，当前页拉长成短条，两页左右滑动，点预览本身也能翻页；左下角写当前页名。最省地方，但不容易被发现。
  - C 内嵌分段：预览右下角一个小号分段控件（同面板里的滑块和果冻缓动）。最统一，但会压住预览右下角。B、C 的听音空间那页少显示上一句，免得被切换控件压住。

**验证**：每版都在 Chrome 里 1280 宽和 390 宽截图自查，无横向滚动、无控制台错误。脚本另外确认了两件事：三种样式下改字体都不会自动切换预览；点切换按钮（B 是点预览本身）能切过去。

---

## #126 — 2026-11-16 — 设置面板新用户视角审查与样张 L（只出样张，未改代码）

**背景**：用户觉得设置面板「塞了太多东西，第一眼一脸懵」，要求派 Haiku 以新用户视角审查信息密度和排版，审查后说「做样张 L」。

**审查结论**（Haiku，xhigh）：程度「中偏重」，集中在默认打开的「歌词」页（3 屏、14 项、5 个分组标题、2 张预览卡）；「背景」「外观」两页轻。主要问题：两个颜色设置名字几乎一样（「歌词颜色 跟随封面 / 自定义」与「歌词着色 封面色 / 同色系」）；字号和字体拆在两组；听音空间预览把设置切成两段；「静止时 / 漫游 / 聆听 / 沉降 / 散开 / 退潮」无解释，「静止」没说是鼠标不动；提示行指向不存在的「逐字效果」控件；「星云 / 歌曲卡片」两种叫法；「环境光、雾化、折射、会话记忆」等术语外露。审查里有一处不准（翻译是否作用于星云歌词）：星云上只显示原文，翻译开关只管听音空间。

**样张 L**：<https://claude.ai/artifact/JC3mxeaZpovAVX6EykGm2K>（私有）。左边是现在的面板（真实界面的静态拷贝，歌词换成原创占位），右边是可交互的新面板，控件全部用软件里原样的 CSS（`panel-kit.css`、`right-panel.css`、G3 液态）。
- 分页：歌词 / **聆听** / 背景 / 外观，「静止时」整组单独一页；歌词页 14 项 → 8 项，3 屏 → 约 1.3 屏。
- 歌词页：一张预览（右上角切「星云 / 听音空间」，改哪边的设置自动切到哪边）；分组按影响范围：两处通用（字体、唱过的字）· 星云上（字号、正在唱的一句放大、加粗、颜色 + 行内色块）· 听音空间（翻译）；三句布局与歌词层次收进「更多排版」，层次改成开关「歌词浮在卡片上面」。
- 聆听页：开头一段说明（音乐播放时鼠标停住几秒……侧栏和设置开着也一样）；让开方式改成三张会动的小图（沉降 · 暗下去 / 散开 · 让出中间 / 退潮 · 淡成薄雾）；「鼠标停多久」；「平时的歌词」淡淡一句 / 底部字幕 / 都要，下面一行随选项解释；关掉时下面变暗不可点，不再消失。
- 背景 / 外观：封面色调 / 封面虚影 / Wallpaper Engine；2.5MB 说明写清超限后果；隐藏星云卡片 / 隐藏星云上的歌词；性能优先说明区分开关状态；页脚去掉「会话记忆」一词。
- 待用户定：四个分页 vs 留在歌词页底部收起；新叫法；「更多排版」是否收起；预览是否自动切换。

**验证**：Chrome 1280 宽与 390 宽截图自查，无横向滚动、无控制台错误；产物里没有封面外链与真实歌词。

---

## #125 — 2026-11-16 — #124 验收反馈：字幕暗晕只压亮处、听音空间字号阻尼缩放、侧栏里静止也进入聆听

**背景**：#124 验收基本通过，用户提了三处：①字幕身后的暗晕在空背景上太浓、太显眼（压在封面上时恰好有用）；②听音空间的歌词字号跟着窗口等比放大，2K 全屏下大将近一倍，希望字号基本不变、多显示几句；③鼠标停在卡片上、设置面板里时一直不进入聆听，希望除听音空间和全屏覆盖页以外，侧栏、设置、歌单 / 歌词弹层里静止也算静止。另：派 Haiku 以新用户视角审查设置面板的信息密度（结论单独汇报，不在本条改动）。

**改动**
- 字幕暗晕（`LyricsLayer.tsx`、`styles.css`）：
  - 不再叠半透明黑（`::before` 径向渐变），改为 `.lc-haze` 元素做 `backdrop-filter: url(#lc-cap-tone) blur(8px)`，色调曲线 0 / .25 / .5 / .75 / 1 → 0 / .25 / .42 / .55 / .62（暗部原样、只压亮部），椭圆遮罩羽化。
  - 字幕根上去掉 opacity 和 filter（会成为 backdrop 根，暗晕只看得到自己）；透明度改写变量 `--cap-o`，分给字（带原来的外羽化）和暗晕。
- 听音空间字号（`lib/listen/engine.ts`）：新增 `columnScale(H)`，k = (H / 760) 的 0.6 次方（矮）/ 0.3 次方（高），夹在 .5–1.35；原来是 H / 760 夹在 .4–2。
- 静止判定（`lib/listenMode.ts`、`App.tsx`）：
  - 阻断条件去掉 Dock / 顶部面板（`edge.*`）和队列 / 音质 / 音量小弹层，只剩右键菜单、信息弹窗、听音空间、壁纸窗口、导入中。
  - 「正在打字」只认文字输入框（text / search / email / url / tel / password / number、textarea、contenteditable）。以前 `input[type=range]` 拖过后一直留着焦点，在设置面板里永远不进入聆听——这是「在设置面板里一直保持现状」的主要原因。
- 文档：真源 §7（字幕暗晕）、§7.1（不进入的条件）、§7.2（字号缩放）。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。新增两条断言：「字幕暗晕只压亮处」（字幕根 opacity 1、filter none，暗晕 backdrop 带 url 滤镜）；「设置面板里静止也进入聆听」（右侧设置面板开着、焦点在滑杆上，3 秒后进入聆听且面板仍在）。「进度填充逐帧推进」在第一轮 QA 里偶发一次不过（无头浏览器帧时序），重跑通过，与本次改动无关。
- 先在 Chrome 里对比三种暗晕（旧的半透明黑 / 色调曲线两档）× 六种背景（深绿、中灰、浅米、近白、强纹理、分块），选了较轻的一档。
- 真实数据（用户资料副本，桌面版）：
  - 字幕在六个位置截图：紫色空背景上看不出暗晕；压在白色唱片封面、人像照片上字被托出来。
  - 听音空间：1424×835 字号 36.3px、可见 9 句；窗口拉到 2544×1375 字号 43.2px、可见 13 句（旧算法约 58px）。
  - 右侧设置面板开着、刚拖过「字号」滑杆、鼠标停在面板里：3.1 秒后进入聆听（用户设置 3 秒），面板保持打开。
  - 控制台无错误。

---

## #124 — 2026-11-16 — 星云漫游歌词落地：听音空间逐字层上主舞台、漫游氛围 / 字幕、退潮重做、倾斜收小

**背景**：用户确认样张 K 第 2 版，「可以，落地」。覆盖审查第 10、11、12、24 条。

**改动**
- 逐字层抽成共用模块：
  - `lib/listen/words.ts`：`TYPO`、`Vars`、`renderUnits`、`measureUnits`、`waveOf`、`wholeLift`、`wordColors`、`unitFrame`、`restUnit`。
  - `components/listen/lyric-words.css`：作用于 `.lw` 根的 `.u` / `.ch` 扫光、浮起、白光、退场落回。
  - `model.ts` 新增 `toEngineLine`（单句转换）。
  - 听音空间引擎改为调用共用模块，行为不变。
- 主舞台 `LyricsLayer` 重写（三身份飞行系统保留）：
  - 字换成共用逐字层；没有逐字时间的歌整句亮起。
  - 着色与字体跟随听音空间设置；自定义颜色作为主舞台的歌词主色。
  - 时钟改为每帧读音频位置并外推（同听音空间）。
  - 倾斜：当前句 0–3°，候句 5–9°（下下句 +3°），进场 16–24°，离场转出 10–16°。
  - 长句自动收窄：当前句 ≤ 屏宽 66%，候句 ≤ 58%。
  - 当前句身后加暗晕。
  - 漫游时按设置退成「氛围」，和 / 或显示「字幕」（播放条上方一行）；交接停用时常显完整三句。
- 设置 › 歌词：
  - 删掉「高亮风格」和「逐字上浮」；「当前句放大」并入「文字」组，加一行说明着色与字体在「听音空间」里调。
  - 「静止时」组新增「漫游时歌词」：氛围 / 字幕 / 都显示，默认氛围。
  - 「星云上的歌词」实时预览重写，用同一套逐字层。
  - 设置类型删掉 `highlightStyle`、`wordRise`，新增 `roamLyrics`。
- 让开方式：
  - 沉降加下沉 4vh（暗）；
  - 退潮重做（淡）：卡片向外、略向下漂散（`useStage` 帧循环），星云不透明度 .32、虚化 2.2px，背景不提亮，歌词换到卡片之上。
  - `listenMode`：漫游时歌词层不再压到 82%；`listenBus.enabled`；退潮也换层。
- 播放条变淡从 50% 改为 70%。
- 文档：
  - 真源 §7（#124 更新块）、§7.1 表格（沉降、退潮、歌词、环境光、播放条）；
  - LYRICS_SYSTEM §5 标注被取代、§6 角度修订；
  - ARCHITECTURE 登记 `words.ts` / `lyric-words.css` / `toEngineLine`。

**验证**
- `pnpm build` ✔、`pnpm qa` ✔。新增「空域歌词逐字层」断言：用 YRC 假歌词播放，当前句 9 个逐字单位、有扫光进度、倾斜 1.94°（≤3°）、漫游时透明度 0.46（氛围生效）、旧扫字节点为 0、字幕节点存在。
- 真实数据（用户资料副本，桌面版）：
  - 漫游时只剩当前句（透明度 .5、模糊 .9px），候句为 0。
  - 静止 3 秒进入聆听后三句完整，当前句 0.19°，候句 5.6° / 9.8°；三种让开截图核对：沉降暗、散开让、退潮淡。
  - 字幕模式在播放条上方显示当前句；听音空间里字幕隐藏，听音空间歌词无退化。
  - 设置页旧选项已删，「漫游时歌词」出现，预览正常。
  - 逐字歌曲（All About It / Deep Chills，网易云 YRC）：主舞台逐词扫光、波浪浮起、白光，英文用 Newsreader，自定义蓝作主色。
  - 控制台无错误。
- 字幕身后暗晕一度被 `overflow: hidden` 裁成方块，已修。

---

## #123 — 2026-11-16 — 样张 K 第 2 版：主舞台歌词换用听音空间的逐字效果，三种让开各有情绪，漫游三选一

**背景**：用户看第 1 版后提出三点：
- 退潮和沉降几乎一样；
- 不再要「扫光 / 上浮」两种模式，改用听音空间的逐字效果，移植范围与是否跟随听音空间由我推荐；
- 字幕也想要，和氛围都做，设置里切换。

**推荐与决定（待用户看样张确认）**
- 只移植「每个字」这一层（扫光、跟着演唱位置的波浪、长音放大和白光、尾韵、快歌自适应、无逐字时间时整句亮起）。不移植「整列」这一层（弹簧滚动、景深、环境透色）：飞行系统已经管着句子怎么动，环境透色也做不到，因为它要求祖先不建隔离组，飞在卡片上的字做不到。
- 着色（封面色 / 同色系）与字体（衬线 / 无衬线）跟随「设置 › 歌词 › 听音空间」，两处是同一套字。主舞台保留自己的字号、加粗、图层、三句布局、当前句放大，自定义颜色作为主舞台的取色来源保留；删掉「扫光 / 上浮」与上浮幅度。
- 落地时把 `lib/listen/engine.ts` 的逐字部分（拆字、量宽、`waveOf`、`colors`、`unitFrame`）抽成两边共用的模块。
- 三种让开各有情绪：
  - 沉降是暗：整片星云下沉 4vh、缩小、压暗；
  - 散开是让：不变；
  - 退潮是淡：卡片向外、略向下漂散，化成薄雾（透明度 .32、虚化 2.2px），不压暗，背景不提亮，歌词浮到卡片之上。
- 漫游时歌词三选一：氛围 / 字幕 / 都显示。字幕身后加深暗晕并加外羽化，压在白封面上也读得清。

**验证**
- 无头 Chrome 1600×900，控制台无错误。
- 长音「到」放大到 1.064、带白光，波浪峰在正在唱的位置；三种让开、同色系、都显示均截图核对。

---

## #122 — 2026-11-16 — 星云漫游歌词审计与样张 K（审查第 10、11、12、24 条）

**背景**：#121 验收通过；用户要求开始前端最后一块大活——星云漫游歌词（Z1 空域歌词层）的审核与审美重设计。

**审计（真实数据副本，桌面版）**
- 第 10 条复现：歌词默认在卡片之下，大字只从卡片缝隙里露出几个字，成了噪点。
- 第 11 条复现：「卡片之上」时当前句压在白底封面上几乎读不出，还会和卡片标题叠在一起。
- 第 12 条复现：「退潮」把整片星云不透明度降到 .14，同时背景提亮 12%，整屏发灰，像界面被禁用。
- 第 24 条复现：实测三句的角度分别为 −13°、17°、23°，没有稳定的阅读基线。
- 另发现：
  - 当前句固定在画面中心，正好压在焦点卡片上；
  - 长句放大后几乎横跨整屏（日文 17 字约 1140px）；
  - 「退潮」时歌词仍在卡片之下。

**样张 K**（私有）：<https://claude.ai/artifact/6F2PnRcE6fcacYfUAvLtPv>
- 整屏模拟主界面（星云、空域歌词、播放条），飞行引擎移植自 `LyricsLayer`。
- 可切换的维度：现状 / 新方案、漫游 / 自动 / 聆听、图层、三种让开方式、扫光 / 上浮、两种字色。
- 新方案：
  - 漫游时只留当前句，缩到 84%、半透明 50%、微虚 0.9px，退成氛围；聆听时下一句、下下句才飞进来。另提供「字幕」做法：漫游时播放条上方一行小字。
  - 当前句身后加一层很淡的暗晕。
  - 退潮改为往深处退：卡片压暗、虚化 3px、略缩、略淡，背景不提亮，歌词换到卡片之上。
  - 播放条变淡从 50% 改为 70%。
  - 当前句倾斜 0–3°，候句 5–12°；进场带大角度并收向等候角，离场时转出 10–16°。
  - 长句自动收窄：当前句不超过屏宽 66%，候句不超过 58%。
- 封面复用样张 E / F 的 8 张，另生成两张白封面，专门测第 11 条；歌词为原创占位文本。

**验证**
- 无头 Chrome 1600×900：控制台无错误；现状 / 新方案、三种让开方式、字幕都截图核对过。
- 420px 宽无横向滚动。

---

## #121 — 2026-11-16 — 播放条进度填充改为逐帧亚像素推进

**背景**：#120 桌面验收通过；用户指出底部进度条是「像素级」一格一格地移动，要丝滑的亚像素连贯移动。

**改动**
- 原因：填充按 `state.currentTime`（timeupdate 约 4Hz）改 `width`，宽度被取整到整像素，慢歌里每隔几百毫秒跳 1px。
- `ProgressLine`：播放时用 requestAnimationFrame 每帧读 `audioPlayer.position()`，读数未更新的帧按时间外推（最多 0.25s），并保持单调、跳转时直接跟上（与歌词阅读栏同一套时钟）。填充改为满宽、右端圆角，按进度 `translate3d` 平移，被轨道裁掉左侧；单独上合成层（`will-change: transform`），不触发布局。transform 全部命令式写，不交给 React（避免 4Hz 渲染把逐帧值拉回、切换时空一帧）；暂停时按 current 定位。
- 真源 §9.1 进度一条补上说明。

**验证**
- `pnpm build` ✔；`pnpm qa` ✔（新增「进度填充逐帧推进」：40 帧里 37 帧在动、全部是小数像素、无回退）。
- 真实数据桌面版：143fps 下连续 119 帧每帧都前进，步长 0.020–0.024px 均匀，无回退；暂停后静止，恢复播放无跳变（0.26px，即一帧的正常推进量级）；控制台无错误。

---

## #120 — 2026-11-16 — P2 验收六条：预览居中、聆听时回到中心退场、段控件对齐、音量细胶囊与微动效、音质以实际供流为准

**背景**：用户桌面验收 Player P2 后提出六条：设置预览歌词偏左；聆听时隐藏「回到中心」；「让开方式 / 静止多久」两组三段按钮对不齐；翻译开关看起来没用；音量弹层太粗，要更细、更精致、加小动效；首次进入歌曲时专辑行写着奇怪的「高清臻音」，菜单里却只有标准 / HQ / 无损。

**改动**
- 设置 › 歌词 › 听音空间的预览：句子居中排，左右留等宽的边，放大与间奏点以中线为原点（`lyric-column.css` 的 `[data-compact]`）。
- 聆听时「回到中心」跟着交接曲线淡到 0，聆听中不接收点击；不再随「播放条变淡」只降一半。
- 分段控件每段至少 56px：段数相同的上下两行左右边缘对齐。
- 音量：原生 range 换成自绘滑杆，放进 32px 高的 G3 细胶囊。
  - 3px 轨道，填充用封面强调色，白点 8 / 10 / 12px 三档；右侧显示数值。
  - 动效：胶囊升起、填充从 0 画到当前音量、收起先淡出；图标声波随音量增减，静音时描出叉。
  - 支持滚轮、方向键、Home / End。
- 音质：
  - 「高清臻音」是真实档位（网易云 jyeffect，正确名称是「高清环绕声」，一种环绕声效果版），但来路不对：
    - QQ 取链全部失败后兜底到网易云；
    - 请求最高档时网易云给了效果版；
    - 菜单却列 QQ 的档位。
  - 后端：
    - 网易云取链遇到非本意的效果版就跳过，往下取原声档；默认顺序不含沉浸环绕声；偏好档位取不到时先往低档走。
    - 新增 `src/main/quality.ts` 跨平台档位阶梯，兜底到别的平台时偏好换成同级档位（QQ flac ↔ 网易云 lossless）。
    - 修复 IPC `nebula:song-qualities` 拆开调用丢失 `this`：网易云的音质列表此前一直是空的。
  - 前端：
    - Track 记录实际供流平台 `via`，音质菜单列这个平台的档位，标题后注明「某某音源」。
    - 选档按实际供流平台重新取链，且不带当前地址。此前带着地址，后端原样返回，等于只改了标签。
    - 标签按平台实际给的档位写；没有所选档位时，歌手行临时提示 3 秒。
    - 档位名统一到 `lib/quality.ts`（网易云 jymaster 改称超清母带）；播放条兜底不再显示「音质」。
- 翻译：摸底确认是数据问题，不是开关问题。例：「丸ノ内サディスティック」的 QQ 歌词 0 行翻译，网易云同曲有 29 行。已记入后端排期（CONTEXT_SNAPSHOT 第 4–6 条），连同 QQ 取链修复、兜底匹配核查。
- 文档：真源 §6 分段控件、§7.1 播放条变淡、§9.1 音质与音量、§9.9 预览居中。

**验证**
- `pnpm build` ✔；`pnpm qa` ✔：新增「音量细滑杆」断言，拖到 25% 时音量、读数、声波档位同步，胶囊高 32px，无原生 range。
- `pnpm qa:backend` ✔：新增跨平台档位换算、网易云不自动落到效果版两条；IPC 音质列表测试改成依赖 `this` 的写法。
- 真实数据（用户资料副本，桌面版）：
  - QQ 歌兜底到网易云后，菜单列「超清母带 … 标准」六档，标题注明「网易云音乐音源」，当前档「极高」标对；
  - 切到「超清母带」后音频地址真的变了，标签按实际给的「极高」写；
  - 预览歌词左右各留 17px；两组段控件左右边缘都在 1154 / 1328；
  - 静止 4 秒进入聆听后「回到中心」不透明度为 0、不接收点击；控制台无错误。

**遗留**
- 翻译补源、QQ 取链、兜底匹配（疑似放成翻唱）进后端批次。

---

## #119 — 2026-11-16 — 打包 Newsreader / Inter / 思源宋体 KR；补英文制作人员行过滤

**背景**：用户同意下载并随软件打包字体（#118 遗留）。

**改动**
- 从 Google Fonts 下载三套 SIL OFL 1.1 字体：
  - Newsreader（500–700，拉丁 + 拉丁扩展）；
  - Inter（500–700，同上）；
  - 思源宋体 KR（600–700，按 Google 的 unicode-range 切成 120 块）。
- 共 124 个 woff2，约 6.2MB；同时从 google/fonts 仓库取了三份 OFL 授权文件。全部放在 `public/fonts/`。
- 生成 `public/fonts/fonts.css`（124 个 @font-face，带 unicode-range）；新增 `lib/fonts.ts`，由 `main.tsx` 在渲染前插入样式表链接。Vite 把 public 原样复制到网页版和桌面版输出目录，不会内联进 index.html（体积不变）。韩文只在用到时按块加载。
- 歌词制作人员行过滤：新增通用规则，「英文标签 + 冒号」且标签含制作类关键词（programming、recording engineers、mixing…）的行视为制作人员信息，星云歌词与听音空间都生效；正文里带冒号的句子不受影响。
- 文档：真源 §7.2 字体说明更新；ARCHITECTURE 登记 `public/fonts` 与 `lib/fonts.ts`；NOTES 记录单文件构建与字体放置、Python 补丁里 `（单词边界）` 变退格符的坑。

**验证**
- `pnpm build` ✔（index.html 体积不变，`fonts/` 128 个文件复制到输出）；`pnpm qa` ✔。
- 桌面端：`fonts.css` 按 file:// 地址加载；Newsreader、Inter 各加载 1 套，思源宋体 KR 按需加载 4–5 块。韩文与系统黑体对比，确认字形为衬线；英文歌词已是 Newsreader；日文歌用思源宋体 JP，排版正确；控制台无错误。
- 过滤规则样例测试：两条制作人员行被去掉，三条带冒号的正文保留。

---

## #118 — 2026-11-16 — Player P2 落地：新播放条、整屏听音空间、歌词阅读栏、设置与实时预览、评论头像、分段控件等宽

**背景**：样张 I（播放条）与样张 J 第 1–6 版（听音空间与歌词）用户确认后开工；另带三处小改：评论头像拿不到就不显示、设置预览要带全部动效、分段控件等宽。设计依据见 #117 写入的真源 §9.1 / §9.9 / §7.2。播放条与歌词引擎交给两个 implementer 并行，主对话做听音空间外壳、右栏、设置组和整合。

**改动**
- 播放条（§9.1，implementer）：
  - 几何：高 72、宽 `clamp(560px, 56vw, 920px)`、圆角 22；中间加 9px 雾层（`.bp-haze`，与 G1 材质为兄弟层）。
  - 播放键无底放大（方案 B）；图标重画（播放控制为实心圆角形，工具为 1.7 线宽描边）。
  - 时间平时不显示，悬停播放条时显示；悬停细线时出现时间点气泡；音质改写代号（SQ / HQ…）；去掉来源平台文字。
  - 封面加 `data-np-cover`，供听音空间量位置；`.app[data-ls]` 时缩成 640px 胶囊，左侧显示时间。
- 歌词阅读栏（§7.2，implementer）：新增 `lib/listen/`（`engine` 纯 DOM 引擎、`model` 数据转换、`settings`、`palette`）与 `components/listen/LyricColumn`。按样张第 6 版移植：
  - 整列：每句独立弹簧 + 波浪跟随、景深逐帧插值乘上下边缘淡出、环境透色、预备亮起、间奏三点、滚轮浏览与回到当前、点句跳转；
  - 每个字：逐字波浪（非对称高斯，按实际字宽）、扫光、长音放大 + 白光、尾韵、上场轻弹、快歌自适应；
  - 两种视觉模式：封面色 / 同色系；
  - 没有逐字时间的歌整句亮起，不伪造时间；
  - 其他：`environment.ts` 同步写 `--ly-a/--ly-b`；`AudioPlayer.position()` 每帧读音频位置。
- 听音空间（§9.9）：新增 `components/listen/ListenSpace`，取代并删除 `NowPlayingPanel`。
  - 大封面一镜到底：逐帧插值，收起时落点每帧跟随播放条，全程在玻璃之上，落地同帧交接。
  - 星云后退：舞台缩到 94%，加遮罩模糊压暗；漫游歌词隐藏、聆听模式暂停。
  - 左侧歌名、歌手、专辑可点；右栏原地显示详情：`InfoModals` 新增 pane 呈现方式与 `InfoPane`。听音空间打开时，`useOverlays` 把歌曲详情、歌手、专辑、评论都路由到右栏。
  - 翻译开关在歌词栏右下角；大封面按平台规则换高清地址（`lib/listen/coverUrl.ts`）。
  - 在听音空间里换歌、或在歌手页点播时，听音空间不再关闭。
- 设置 › 歌词：首组标题改为「星云上的歌词」，新增「听音空间」组：实时预览（同一引擎紧凑模式，正在播放带歌词的歌时跟随真实播放，否则用原创占位歌词循环演示）、歌词着色、字体、翻译默认值。
- 评论头像：拿到就显示，拿不到或加载失败就不显示，不放占位圆；QQ / 网易云头像地址统一走 https。
- 分段控件各段等宽（`inline-grid` + 等宽列）。
- 修正：
  - 英文逐字歌词空格丢失：`LyricWordUI.space` 保留原文空格，合并与对齐时一并使用；
  - 字体栈拉丁回退加入 Georgia / Segoe UI，弯引号不再变成全角；
  - 听音空间根层改为不自成层叠上下文，修复遮罩不模糊的问题（见 NOTES）。
- 清理：删除旧二级播放页的样式（33 条规则），以及 `listenMode`、`SideDock`、`glassGlow` 里的旧选择器。
- QA：新增听音空间进出断言（进入、大封面落位、胶囊、Esc 收起后封面复原）；播放条新规格断言（implementer）。
- 文档：ARCHITECTURE 登记新模块；NOTES 记录混合模式与背景模糊的层叠坑、字体回退与英文空格。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔；`pnpm qa` ✔（含听音空间与播放条新断言，控制台错误 0）；`pnpm qa:backend` ✔。
- 真实数据副本在 Electron 里验证：
  - 当前句顶边在 28%；环境透色生效；歌词主色按封面算出；
  - 正在唱的一句有扫光，波浪峰值在演唱位置，英文空格和「I’m」正确；
  - 评论在右栏，50 条都有头像，Esc 先回歌词；
  - 收起时大封面最后几帧与播放条封面完全重合（48px），下一帧直接交接；
  - 设置预览跟随当前歌曲；控制台无错误。

**遗留**
- 字体打包未做：Newsreader、Inter、思源宋体 KR 需要下载，等用户同意。目前拉丁回退到 Georgia / Segoe UI。
- 窄窗口版式未单独设计。
- 切歌时大封面没有交叉淡化。
- 后端排期：逐字歌词覆盖、封面清晰度；节奏光是加分项。

---

## #117 — 2026-11-16 — Player P2 开工：设计写入真源，播放器母稿标注取代范围

**背景**：用户在样张 J 第 6 版后拍板开工，另提三处小改直接落地：评论头像拿得到就显示、拿不到就不显示（不放占位）；设置里的听音空间预览要「满血版」（带全部动效）；分段控件（衬线 / 无衬线）各段等宽。

**改动（只改文档）**
- `NEBULA_UI_SYSTEM.md`：
  - 重写 §9.1 底部播放条；
  - 新增 §7.2 听音空间的歌词阅读栏：整列、每一句、每一个字、快歌自适应、两种视觉模式的配色表、取色规则、四种文字的字体与字号；
  - 新增 §9.9 听音空间：进入 / 收起的一镜到底、左侧信息、右栏原地详情、翻译开关、设置组与实时预览、不做的项；
  - §6 增加「分段控件等宽」；§13 增加 Player P2 批次。
- `NEBULA_PLAYER_DESIGN_SPEC.md` 顶部标注重审结论：哪些章节保留、哪些被 §9.1 / §9.9 / §7.2 取代，「空间歌词」交给漫游 / 聆听模式，能量氛围暂缓。

---

## #116 — 2026-11-16 — 样张 J 第 6 版：按样张评论改（同色系润色、设置项与实时预览、评论进右栏、翻译开关），补后端排期

**背景**：用户确定环境透色，其余意见留在样张评论里（5 条）：评论按右栏方案做；长音光用白光；倾向封面色与同色系，要做成用户可选的设置（带实时预览，字体同样），并润色同色系（当前句单独变色、在白句中突兀）；翻译开关放哪；后端再排一项封面清晰度。

**改动（样张 J，同一链接 https://claude.ai/artifact/PHVmyDCvqnVn7R3JhnFQUa ，第 6 版）**
- 同色系润色：与封面色互为反色。当前句之后待唱的整列都带封面色（叠着环境透色，越远越淡），唱过的变白；当前句未唱 = 与下方同色、半透明，正在唱由封面色过渡到白。一句轮到时只变亮、色相不变，不再突兀。
- 歌词视觉模式（封面色 / 同色系）与字体（衬线 / 无衬线）做成「设置 › 歌词 › 听音空间」里的设置项，与星云歌词的设置分组；带实时预览：当前封面模糊作底，三句歌词按所选模式实时唱，换封面、换歌跟着变；与舞台双向同步。
- 长音光定为白光，环境透色常开（去掉两个开关）；双色渐变、柔光白不再保留。
- 评论进右栏：底部胶囊的评论按钮在听音空间里打开评论页（原创占位评论）。
- 翻译开关：歌词栏右下角的图标（开 = 亮 + 下方小点，关 = 暗），只在有翻译的外文歌出现，与设置里的默认值同步。
- 后端排期补充「封面清晰度」：听音空间封面 380px，高分屏需 760px 以上原图；取各平台最大尺寸、记录实际分辨率；只有小图时不硬放大。

**遗留**：样张评论线程未发送给 Claude，无法在样张里回复或标记解决，需用户在样张页手动解决。等用户确认第 6 版后开工。只改了文档，没有代码改动。

---

## #115 — 2026-11-14 — 样张 J 第 5 版：拆解 Apple Music / QQ 音乐录屏，加入环境透色与长音白光

**背景**：用户暂不选着色方案，提供两段真实录屏（Apple Music、QQ 音乐的歌词滚动，用户本机文件，未入库），要求从中学习思路。

**做法**：用 ffmpeg 按 30–40 帧每秒逐帧拆解，分别看了换句、扫字、长音、光点四类片段。

**结论与改动（样张 J，同一链接 https://claude.ai/artifact/PHVmyDCvqnVn7R3JhnFQUa ，第 5 版）**
- Apple：不在唱的字是半透明白，以「叠加变亮」与背景混合，透出背景色，整列从不发灰。新增「环境透色」开关：不在唱的句子用 `mix-blend-mode: plus-lighter`。为了让混合生效，去掉听音空间容器的 z-index 和歌词栏的遮罩（二者都会把歌词隔离成单独一层）；上下边缘淡出改为每帧按句子位置算透明度，景深透明度也改为逐帧插值。
- Apple：长音逐个字母柔和点亮，同时放大、浮起，身后亮起暖白光晕。新增「长音光：封面色 / 白光」对照。
- Apple：换句约 0.5 秒、无回弹，下方句子错峰跟随；远处更虚。与现有弹簧加波浪跟随一致，不改。景深比 Apple 轻一档，先不改。
- QQ：扫光是深色已唱 + 前方一道亮金光带 + 浅色未唱，与「封面色」方案同一思路（深色主题下改用亮色）；一句唱完保持颜色、下一句开唱才褪色，与现有一致。
- QQ：满屏飘落的金色四角星属于装饰粒子，不采用（真源禁止装饰性粒子，且与演唱位置无关）。
- 说明页新增「从两段录屏里学到的」对照表。

**遗留**：等用户选定着色方案、透色和长音光；之后改写母稿、写入真源，落地 Player P2。只改了文档，没有代码改动。

---

## #114 — 2026-11-14 — 样张 J 第 4 版：五套歌词着色方案与取色规则

**背景**：用户对快歌与快歌自适应满意，动效体系基本定了。提出唱过的字是白色、只有正在唱的位置露一点主题色，暖黄这类接近白的封面下几乎看不出颜色，整列显得素；要求只动颜色、设计几套着色方案对比。

**改动（样张 J，同一链接 https://claude.ai/artifact/PHVmyDCvqnVn7R3JhnFQUa ，第 4 版）**
- 「歌词着色」五选一：
  - 白（第 3 版，对照）；
  - 封面色（推荐）：唱过 = 封面主色，正在唱 = 发白的高光；唱完的句子保留颜色，整栏上彩下白；
  - 双色渐变：唱过的部分从句首到句尾由主色渐变到第二色；
  - 同色系：整列连同翻译都带封面色相，没唱的是半透明封面色；
  - 柔光白：唱过的字微染封面色，身后留淡柔光。这一套放宽了「只有正在唱的字发光」。
- 「封面」八选一：换封面的同时，环境光和歌词颜色一起重算，用来检验方案在暖色、冷色、浅色、灰色封面上是否都成立。
- 歌词取色规则：色相取封面主色；饱和度 72–90%（第二色 62–84%）；亮度按色相二分查找，使相对亮度约为 0.5，黄色不发白、蓝色不发暗；第二色限定在主色 ±32° 的邻近色，不撞色；灰色和黑白封面退成近白。第一稿固定亮度 74%，暖色封面出来偏米色，所以改为按色相查找。

**遗留**：等用户选定着色方案；之后改写母稿、把听音空间与歌词阅读栏写进真源，落地 Player P2。只改了文档，没有代码改动。

---

## #113 — 2026-11-14 — 样张 J 第 3 版：快歌（说唱）压测与快歌自适应

**背景**：用户看第 2 版没发现问题，开工前要求用快节奏、甚至说唱级别的歌，看这套歌词动效在快速滚过大量歌词时的感觉。

**改动（样张 J，同一链接 https://claude.ai/artifact/PHVmyDCvqnVn7R3JhnFQUa ，第 3 版）**
- 新增「歌曲：慢歌 / 快歌（说唱）」：中英日韩各一首原创说唱占位，包括主歌（一句约 2 秒、每秒 6–7 字）、放慢的旋律副歌（含长音）、双倍速段（约每秒 8.5 字）、句尾 ad-lib 和声；时间轴按每首歌的节奏参数生成（字 / 词时长、句间空隙、和声位置）。
- 快歌自适应（可开关对比）：每句按时长算密度（3.6 秒以上为 0，1.8 秒以内为 1，旋律副歌恒为 0），随密度收敛：
  - 尾韵按每个字的时长缩放（0.22–0.7 秒），同时拖尾的只有两三个字；
  - 波浪变窄、变低，进出更快；
  - 上场轻弹从 98% 起，幅度减半；
  - 整列弹簧变紧、阻尼比不变；波浪跟随间隔 40→24ms，最多延迟 6 句；亮暗过渡 0.5→0.28 秒；
  - 正在唱的光、预备亮起相应减弱、提前。
- 压测：快歌主歌 8 秒，帧耗时中位 4.2ms、p95 8.3ms，控制台无错误。

**遗留**：等用户看第 3 版后拍板开工（改写母稿、写入真源、落地 Player P2）。只改了文档，没有代码改动。

---

## #112 — 2026-11-14 — 样张 J 第 2 版：逐字波浪、当前句上移；记录用户决定与后续排期

**背景**：用户看过样张 J：播放键选 B，字体衬线（韩文字体随软件打包），右栏原地进详情采用，节奏光模拟不好看暂缓。要求改两处：逐字上浮在慢歌里像低帧率、一格一格；当前句再往上一点，上方只露两句。另要求把节奏光写进后续加分项，把逐字歌词覆盖列为后端排期。

**改动（样张 J，同一链接 https://claude.ai/artifact/PHVmyDCvqnVn7R3JhnFQUa ，第 2 版）**
- 「一格一格」的原因：文字位移被对齐到整像素，2px 的上浮分两三步跳完。当前句的字改走合成层，位移按亚像素走；逐帧核对长音字的抬升，每帧变化不超过 0.0007em。
- 上浮改成波浪：沿一句的阅读顺序算每个字的位置，在正在唱的位置隆起一道非对称的柔和波（唱过一侧宽 1.7 倍字号，所以慢慢落回；未唱一侧宽 1.05 倍，快唱到时才升起；峰值 0.075em），字间停顿里平滑挪动，句首淡入、句尾 0.7 秒内落回。长音的放大、辉光叠在波浪之上。
- 当前句改为顶边对齐在歌词栏 28%（原为中心在 36%）：中文上方露两句，英文长句折行时露出的量不变。
- 去掉节奏光控件和播放键四选一；说明改为「已定」和「歌词数据从哪来」（长音按逐字时长识别；无逐字的歌不伪造时间）。
- 文档：CONTEXT_SNAPSHOT 记下用户决定，以及后续排期（节奏光加分项、逐字歌词覆盖攻坚）。

**遗留**：等用户看第 2 版；之后改写母稿、写入真源并落地 Player P2。只改了文档，没有代码改动。

---

## #111 — 2026-11-14 — 样张 J：听音空间的歌词动效（四种文字）、播放键四选一、一镜到底收起

**背景**：用户看过样张 I：播放条几乎全部赞同（中间雾层开），播放键小透镜持保留意见；听音空间认可，但收起动画不够一气呵成；要求把听音空间里的歌词做到极致，覆盖中英日韩四种文字和两套字体，并询问歌名、歌手能否点进详情。

**样张 J（https://claude.ai/artifact/PHVmyDCvqnVn7R3JhnFQUa ）**
- 调研：Apple Music（弹簧滚动、远处虚化、长音辉光）、开源复刻 AMLL（长音判定：字或 2–7 字母的词唱满 1000ms；每句独立弹簧）、QQ 音乐新版（上场抖动、尾韵、扫光、上下波动）。
- 歌词设计：每句独立弹簧 + 波浪跟随（按距离 40ms 递进，最多 0.34s）；当前句在 36%；远近景深；预备亮起；间奏三点；滚轮浏览、回到当前、点句跳转；上场轻弹（96%→100%）；封面色扫光；逐字上浮；长音放大 + 辉光（英文按字母波浪）；尾韵；和声与翻译小字。每一层都可以单独开关对比。
- 四种文字 × 衬线 / 无衬线：英文放大一档、日韩缩小一档；韩文衬线需随软件打包思源宋体 KR。
- 播放键四选一：小透镜 / 无底放大（推荐）/ 白色实心圆 / 封面色实心圆。
- 歌名、歌手、专辑可点：右栏原地换成「关于这首歌」或歌手页，不叠弹窗；Esc 先回歌词，再收起。
- 收起动画根因与修正：上一版封面飞回时在播放条下层、被中间雾层糊住，缩放时阴影成雾，落地时小封面 0.12s 淡入留下空档。改为逐帧插值、落点跟随播放条真实位置、封面全程在玻璃之上、阴影与圆角按真实尺寸过渡、落地同帧交接（逐帧数据核对：末帧与小封面位置尺寸完全重合）。
- 节奏光：可行（主进程给音频响应补跨域头 + 分析器取低频能量），待单独验证。

**遗留**：等用户选定播放键、字体和各项效果后改写母稿、落地 Player P2。只改了文档，没有代码改动。

---

## #110 — 2026-11-14 — 播放器母稿重审，样张 I 发布

**背景**：批次 B 验收通过后，按计划在 Player P2 之前重审 ChatGPT 起草的播放器母稿（`NEBULA_PLAYER_DESIGN_SPEC.md`），重新设计底部播放条与听音空间。

**结论（样张 I：https://claude.ai/artifact/SBNmfHR725ds1nE6H7PDDH ）**
- 保留：控件分三层与渐进展开、暂停静止 / 播放唤醒、切歌交叉淡化不飞走、内置歌词的读法（左对齐、整列滚动、远淡近清、滚轮浏览、点句跳转、回到当前、逐字扫色）。
- 推翻：听音空间是居中大框（就是弹窗的几何）、圆形旋转唱片与圆形进度、框上框下重复显示的「空间歌词」、整条播放条变形成框。改为整屏听音空间：封面从播放条飞上去成为方形大封面，右侧歌词阅读栏，星云退到深处，播放条缩成控制胶囊。
- 并入 / 暂缓：「空间歌词」交给星云上的聆听模式；自动隐藏并入聆听模式的「播放条变淡」；按音乐能量律动暂缓（平台音频跨域，浏览器拿不到波形，需主进程转流验证）。
- 新播放条：高 72px、播放键常驻 G2 小透镜、时间悬停才出、音质写代号（SQ / HQ / Hi-Res）、来源平台移到歌曲详情、图标统一、中间文字区加 9px 雾层（审查第 4、16 条）。

**遗留**：等用户在样张上选择（听音空间里的控制胶囊、播放键透镜、窄窗口版式）；选定后改写母稿被推翻的章节，再落地 Player P2。只改了文档（CONTEXT_SNAPSHOT），没有代码改动。

---

## #109 — 2026-11-14 — 行尾图标语义：刷新按钮不再用箭头；远端改到新仓库地址

**背景**：用户验收批次 B 通过。指出账号详情里「刷新账号信息」行尾的箭头会被读成「点了进入新页面」，而它只是原地刷新。另：推送时 GitHub 提示仓库已改名为 `violetsnowl/Nebula`，用户确认后要求记录并改过去。

**改动**
- 规则（真源 §6 新增一行）：行尾箭头 › 只给进入下一页的行；原地动作画动作本身，打开系统窗口画目的地，打开独立窗口画新窗口图标；动作图标悬停只提亮 + 放大 1.08，不往右挪。
- 「刷新账号信息」改为 `RefreshRow`：行尾刷新图标；点击后图标旋转、说明换成「正在刷新…」（至少转 0.6 秒），完成后换勾和「已更新」，2.4 秒后复原；刷新中再点无效。
- 按同一规则全面排查：「本地文件夹…」→ 文件夹图标；「选择图片或视频…」→ 图片图标；「打开壁纸库…」→ 新窗口图标。其余箭头行（平台详情、歌单详情、已登录平台的歌单、弹窗里的评论 / 歌手 / 专辑 / 全部歌曲、搜索里的歌手）都是进入下一页，保留。
- 图标集新增 `IconRefresh` / `IconFolder` / `IconImage` / `IconExternal`；`panel-kit.css` 新增 `.act`。
- 远端：`origin` 改为 `https://github.com/violetsnowl/Nebula.git`（两个工作树共用，`git ls-remote` 确认三条分支都在）；CONTEXT_SNAPSHOT、HANDOFF、NOTES、PROJECT 里的地址同步。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔。
- 真实数据副本在 Electron 里：网易云账号详情点刷新，说明变「正在刷新…」、图标旋转，完成后「已更新」，2.4 秒后复原；控制台无错误。

---

## #108 — 2026-11-14 — 批次 B（样张 H）：首次启动空状态、弹窗重做、悬浮滚动条、面板高度随内容

**背景**：用户看过样张 H：首次启动、弹窗重排都通过，面板高度赞同「随内容」。唯一不满是滚动条：弹窗和面板里的系统滚动条太抢眼、和玻璃割裂；而且切换面板页（歌单↔导入、账号↔设置）时滚动条出现 / 消失，整块内容左右跳一下。主对话做滚动条、面板高度和接线；弹窗、首次启动按样张写清后交两个 implementer 并行，主对话审查、补接线、整合。

**改动**
- 悬浮滚动条（新增 `lib/overlayScrollbar.ts`，真源 §9.7）：
  - 隐藏原生滚动条（不再占宽度，切页不再左右跳），在滚动容器的定位祖先上叠一根 4px 细条；滚动或指针在滚动区里时淡入，停下 900ms 淡出；悬停变 6px，可拖动；
  - 两端按容器圆角算留白，不被圆角切掉；滚动容器自己有位移（播放队列 translateX(-50%)）时改量矩形定位；
  - 接入侧面板、弹窗、播放队列、搜索结果；其余滚动区用 6px 透明轨道的兜底样式。
- 面板高度随内容（§9.2）：`SideDock` 量出这一页内容的自然高度写入 `--sd-h`，`.sd-panel` 高度取它与原上限的较小值，切页 0.32s 过渡。
- 弹窗重做（`InfoModals.tsx` 重写 + 新增 `components/modals.css`，§9.4）：
  - 外壳 G3（24px / .3），宽度按类型 600 / 580 / 660 / 640，高度随内容（上限 84vh），右上角关闭图标；
  - 歌曲 / 歌手 / 专辑共用页头大标题区（模糊封面铺底 + 132px 封面 + 30px 衬线标题）；
  - 歌曲详情：制作团队、更多（评论 / 歌手 / 专辑）分组卡；评论：热门 / 最新分组卡 + 次级「加载更多」；歌手：文字页签 + 4 列专辑方格；专辑：曲目分组卡；
  - 「更多 › 评论」接线：`useOverlays.openCommentsFor(track)` → `OverlayStack.onOpenComments`；
  - styles.css 删掉旧弹窗内部样式（`.info-head` 到 `.ar-album-year` 整段），`.info-overlay` / `.info-veil` 保留。
- 首次启动空状态（新增 `components/EmptyNebula.tsx` + `empty-nebula.css`，§9.8）：
  - 不再预置 1000 首演示歌；曲库为空且没有可恢复的会话时显示空卡轮廓、标题「把你的歌，放进星云」和三个入口，中性环境光；
  - 有会话时同步嗅探 localStorage，空状态一帧都不出现；导入后 0.6s 淡出；
  - 还没有当前歌时播放条和回到中心不出现，第一首歌开始后浮上来；
  - 入口接线：「登录音乐平台」→ `AccountDock.accountListNonce`（打开账号页、停在平台列表，不替用户选平台）；「粘贴歌单链接」→ `PlaylistDock.openRequest`（打开导入页并聚焦输入框，替换了临时的 DOM 桥接）；「本地文件夹…」→ 与顶栏 ♪ 同一入口；
  - `SideDock.KEEP_OPEN` 加入空状态按钮：面板开着时第一下点击不再被「点外面关面板」吞掉；
  - 开发 / QA 用 `?demo=1` 或 `localStorage['music-nebula.dev.demo-nebula']='1'` 打开演示星云（`catalog.isDemoNebulaEnabled`）。
- QA：主流程改用 `?demo=1`；新增第 0 步首次启动断言（标题、轮廓数 35–45、无卡片、播放条与回到中心不显示）；「回到中心」改为 DOM 点击（无歌时按钮隐藏）。
- 文档：真源 §9.2、§9.4（重写）、§9.7、§9.8（新增）、§13；ARCHITECTURE 登记新文件；CONTEXT_SNAPSHOT。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（含首次启动 4 条新断言，控制台错误 0）。
- 用户真实数据副本在 Electron 里：
  - 左右面板四页滚动区 `offsetWidth − clientWidth = 0`，切页时内容起点 x 不变（左 84、右 1024），面板高度随内容（歌单页封顶 703，导入页 312，账号页 355）；
  - 设置页、歌单页、播放队列、搜索结果滚动后细条出现，静止 1.4s 后已淡出；细条在容器内、离右边 3px；
  - 歌曲详情「更多」三行，点「评论」切到评论弹窗（共 4,980 条）。
- 全新空配置在 Electron 里：空状态出现、播放条隐藏；「登录音乐平台」打开账号列表；右侧面板开着时点「粘贴歌单链接」，第一下就打开左侧导入页并聚焦输入框。

**遗留**
- 歌手页歌曲行仍是「双击播放、单击无反应」，没有提示；是否改单击播放留到播放条 / 听音空间重设计时一起定。
- 歌曲详情「评论」行不显示评论数（不为它额外发请求）。

---

## #107 — 2026-11-14 — 设计审查批次 A：图标、对比度、卡片标题防压盖、右键菜单、回到中心等

**背景**：用户认可审查报告的 24 条意见。批次 A 是规则清楚、可以直接改的那些；第 11 条（歌词在卡片之上的可读性）并入歌词系统重设计，第 16 条（播放条主次）并入播放条重设计。设计值由主对话定好，两个 implementer 按文件分组并行落地，主对话审查、补齐并整合。

**改动**
- 第 7 条 统一图标：
  - 新增 `components/icons.tsx`（关闭、左右箭头、播放、爱心、勾、准星、音符）；
  - 面板、队列、搜索、评论、弹窗、壁纸窗口、顶栏里的字符图标（× ‹ › → ▶ ♥ ✓ ♪）全部换掉；
  - 旧版听音空间不动，随 Player P2 重做。
- 第 8 条 小号文字对比度：新增 `--fg-3s`（.58，约 4.5:1），13px 以下的次要文字改用它；说明文字统一 12px。
- 第 14 条 平台品牌色：账号列表和歌单筛选里的平台图标改单色（已连接用状态点），品牌原色只留在平台详情的大图标上。
- 第 18 条：
  - 小球：「歌单」「导入」图标重画；名称提示改为横向往画面内侧出（`TooltipLayer` 支持 `data-tip-side`）；
  - 回到中心：换准星图标，挪到播放条右端外侧 14px、垂直居中，窄窗口放在播放条上方。
- 第 20 条 搜索结果：去掉「点播 / 歌曲」标签，只留「歌手」；行尾统一，歌曲行用播放图标，歌手行用箭头。
- 第 21 条 账号头像占位：封面色渐变加衬线首字。
- 第 22 条 提示文案：精简为一行加文字按钮（「还有 N 个平台未登录 · 去登录」等）。
- 第 23 条 动效：回弹曲线只留给分段滑块和开关；悬停和按下一律 0.18s 标准曲线（面板、小球、队列、搜索、播放条、本地导入、回到中心、弹窗关闭）。
- 第 2 条 卡片标题防压盖：
  - 新增 `lib/metaOverlap.ts`；
  - 每帧按卡片的真实四边形（含旋转）判断：标题区压到别的封面超过 15%，或压到更靠前、仍显示的标题超过 5%，就隐藏；正在播放和悬停的卡片不受影响；
  - 300 首测试歌单在 5 个位置：压到封面从 8 处降到 1 处（恰在阈值边缘），两两叠在一起从 1 对降到 0；帧耗时没有可测的变化。
- 第 17 条 右键菜单：
  - 菜单项改为立即播放 / 下一首播放 / 查看歌手 / 查看专辑 / 复制链接，去掉「取消」，加两条分隔线；
  - 贴边时翻转；
  - 复制链接走新增的 `lib/shareLink.ts`（网易云 / QQ / 酷狗），复制后弹出 Toast 提示。
- 第 19 条 顶栏：去掉歌曲计数。
- 文档：真源 §5.1（`--fg-3s`）、§5.4（回弹只给状态切换）、§6、§8.1（标题防压盖）、§9.6（右键菜单、提示、顶栏、回到中心、图标规则）；ARCHITECTURE 登记新文件。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（空闲帧 4.12ms，平移 4.39ms，控制台错误 0）。
- 用户真实数据在 Electron 里截图核对：舞台标题不再压盖；右键菜单五项和分隔线；回到中心距播放条 14px、垂直居中误差 0；顶栏两颗球；小球提示横向出；左右面板单色平台图标与状态点；队列当前行和移除图标。

## #106 — 2026-11-14 — 用户确认的功能问题 + 真实数据测试发现的问题

**背景**：用户看完审查报告后确认了几项功能决定，又报了几个新问题，并允许今后用真实数据测试（复制用户数据目录到临时目录，包装脚本 `app.setPath('userData', 副本)` 启动 Electron，不碰真实目录）。

**改动**
- 载入新歌单不再打断正在播放的歌（用户确认）：
  - `useStage.resetImportState` 不再 `audioPlayer.stop()`；`beginImport` 调用新的 `AudioPlayer.adoptQueue(tracks)`。
  - 新歌单成为队列，位置停在第一首之前（pos = -1）。当前歌继续播；它播完、出错跳过或点「下一首」时，从新歌单第一首接上，等同「播放全部」（随机模式按随机顺序；单曲循环下这首也会接上）。
  - 当前歌换成 `FOREIGN_SONG_ID`，避免和新曲库同下标的歌撞 id；如果它也在新歌单里，就对上它的位置。
  - `setMode` / `prev` / `getQueueSnapshot` / `onEnded` / `toggle` 都处理了 pos = -1；拆出 `loadTrack`。
- 指针静止在卡片上也能进入让开（用户确认）：`App.listenBlocked` 去掉 `hoveredId`。聆听中用 CSS 把悬停态压回普通态（`.app[data-lk] .music-card.is-hovered`），唤醒后自然恢复。
- 自定义歌词色以所选为准（用户确认）：`paletteFromBaseColor` 不再走封面的「高冲击」推导。正在唱 = 所选颜色（太暗时托到可读线），已唱 = 它与白 38:62 混合；设置里的预览用同一套。
- 会话恢复插播歌：
  - 当前歌不在歌单里（搜索 / 专辑 / 歌手页点播、换歌单后留下的那首）时，会话保存 `currentTrack` 和 `resumeAfter`；
  - 重开时 `AudioPlayer.restoreTransient` 按插播还原，播完从原位置接着放。
- 会话里的当前歌每次启动都被抹掉（真实数据测试发现，早已存在）：`PlaybackProvider` 在 useEffect 里才订阅播放器，会话恢复发出的通知在订阅之前就丢了。改为订阅后立即同步一次；`useAudioPlayer` 同样处理。
- 队列弹层顶部的「独立胶囊」（用户报告）：根因是 `--glass-filter` 自定义属性继承，嵌在播放条里的 G3 弹层用上了播放条的折射贴图（#102 给 G3 加入 `var(--glass-filter)` 后出现）。`.glass-g2` / `.glass-g3` 默认重置为不折射。
- 阅读型 G3（审查第 3 条）：队列、音质、搜索结果、信息弹窗两种主题下都用 18px / .28 / 1.4。
- 播放条：
  - 「正在解析音源」红字临时插成一行，把播放条顶高（用户报告）：状态提示改为临时占用歌手行，进行中用中性灰，只有失败才用警示色，文案改为「正在获取音源…」（审查第 15 条）；
  - 时间文字压在进度条尾端（用户报告）：轨道与时间并排，点击按轨道宽度换算。
- 搜索结果歌名带 `<em>` 高亮标签（真实数据测试发现）：`lyricService.searchSongs / searchArtists` 汇总时清洗标签和 HTML 实体。
- QA 新增「状态提示不改变播放条高度、弹层不继承折射贴图」断言。
- 文档：真源 §3.3（阅读型 G3、折射不继承）、§7.1（悬停不再阻断聆听）、§9.1（时间、状态提示）；NOTES 新增 4 条；CONTEXT_SNAPSHOT。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔；`pnpm qa:backend` ✔。
- 真实数据（用户账号、68 个歌单、1441 首）在 Electron 里验证：
  - 点另一个歌单时当前歌继续播，播完接上新歌单第一首；
  - 点当前歌单不重新导入；
  - 指针静止在卡片上进入让开，一动唤醒；
  - 选 `#ff3300` 时画面和预览都是 `rgb(255, 51, 0)`；
  - 连续两次启动，当前歌都保持；
  - 插播「晴天」后重开，恢复出这首，下一首接回原位置；
  - 队列弹层不再有胶囊，搜索结果标签已清洗，时间不再压轨道。
- 「缓存启动后歌单不标已导入」：用户真实会话里已有歌单身份字段（#105 起保存），列表正确标出「当前」。之前没标出，是因为那份会话由旧版写入，没有这个字段。

## #105 — 2026-11-13 — 全功能回归测试：修复 23 个问题，QA 补上真断言

**背景**：用户要求在继续 Player P2 之前，把最近几轮大改后的功能和操作全部测一遍，并对设计做一次严格复核。设计复核见审查报告（artifact「Nebula 设计审查」，本条不含设计改动）；本条只记功能问题的修复。

**测试方式**：
- implementer 子代理用 Playwright 驱动构建版，覆盖 13 个范围：星云、播放条、搜索、左右 Dock、让开、歌词、弹窗、键盘、窗口尺寸、持久化、组合边界、报错收集。
- 窗口尺寸 1024×700 / 1440×900 / 1600×900 / 1920×1080。
- 测试替身模拟已登录账号、歌单、逐字歌词，音频为本地合成 60 秒 WAV；另跑一遍纯网页模式。
- 共报 23 个问题。主对话抽查了 P0 和插队两条，均属实。

**修复**（主对话 + 三个 implementer 按文件分组并行，互不重叠）：
- P0 底部进度条点击、拖动不跳转：`ProgressLine.tsx` 声明了 ref 却从没挂到元素上。
- P1：
  - 刷新后第一次点播放卡在「播放中 + 加载中」：`AudioPlayer.toggle()` 在没有音源时改走 `loadAtOrder`。
  - 「下一首播放」插队位置错：`insertNext` 误用 `order.indexOf(pos)`，改为 `pos` 本身；删除旧位置在当前曲之前时 `pos` 前移；对当前曲自己插队则忽略。
  - 音量 / 队列 / 音质弹层被进度条热区（z-index 2）盖住：三个弹层加 `z-index: 60`（§5.5 L5）。
  - 专辑弹窗不能滚动：`AlbumPanel` 包进 `.info-scroll`。
  - 关闭右键菜单后卡片卡在悬停、让开进不去：`useStage` 在菜单从开到关时按最后的指针位置清理 hover。
  - 快速切歌歌词被旧结果覆盖：`useLyrics` 加请求序号。
- P2：
  - 右键菜单 Esc（`useOverlays`）；
  - 小球停在边缘自己缩回（`useEdgePanels`：收起计时到点时指针仍在热区或小球上就不收）；
  - 本地文件夹取消 / 空文件夹无提示（`usePlaylistImport.flashWarn` + 导入页提示）；
  - 背景高亮残留（`AccountDock` 去掉 `bgScheme` 状态，改由 `bgSetting` 推导）；
  - 超长歌名前奏溢出（`.lyrics-intro` 限宽、两行）；
  - 网页模式弹窗永远「加载中」（评论 / 详情 / 歌手页直接说明需要桌面版）；
  - 暂停时调放大和布局不更新（`LyricsLayer` 设置变化时暂停中也重排）；
  - 一次 Esc 关多层（`SideDock` 只在没有更高浮层、焦点不在面板外输入框时响应）；
  - 刷新后当前歌单丢失（会话保存歌单身份，`usePlaylist` 恢复；本地文件夹导入清掉旧身份）；
  - ≤1180px 播放条宽度（删除旧媒体查询）；
  - 空歌单空态；
  - 弹层打开时不出按钮提示气泡；
  - 无歌时音质显示英文；
  - Tab 聚焦屏外小球（键盘焦点时小球列浮出）；
  - 搜索方向键后回车选中高亮项；
  - 超长歌单名最多 3 行；
  - 自定义歌词色分量钳到 0–255（`coverColors.rgbCss`）；
  - 网页模式下歌手页也直接说明需要桌面版（与评论、详情一致）。
- 复验时新发现并修复的回归：删掉旧媒体查询后，1024 宽下播放条按规范是 635px，左侧歌名区挤进了中间的播放按钮（重叠约 6px）。改法是 `.bp-now` 加 `max-width: 100%`，歌名和歌手改为 `min(230px / 170px, 100%)`，随列宽收缩省略。没有把覆盖规范宽度的旧规则加回去。

**QA（`scripts/qa.cjs`）**：
- 进度条那一步原来只打印不断言。现在记录 `seek` 的调用参数，断言「点 60% 处 → 请求跳到 55–65%」。QA 用的是网络 MP3，刚缓冲时浏览器不允许远距离跳转，所以不看 currentTime。
- 新增「下一首播放插队」：随机、顺序、被插歌在当前曲之前、对当前曲自己插队四种情况。
- 新增「恢复后首次播放」。

**验证**：
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` 连跑 3 遍全部通过（控制台错误 0）。
- 用测试员的整套脚本对最终构建重跑：
  - t0、t1、t5、t7、t9（1024 / 1440 / 1920）、t11–t14、d4–d7、d9（修正空白点后）、d10、d11，以及各组自己的验证脚本，全部通过。
  - 剩下的 FAIL 逐条核实，都是测试预期写错了，不是应用问题：
    - t2-E2：跳播后「即将播放」本来就会少掉跳过的几首；
    - t3：替身的导入名和列表名不一致，详情一直用列表名；
    - t4：磨砂 G1 按规范保留 6px 折射；`--ly-now` 在样式表里默认就是 `var(--acc)`；
    - t8：旧检查量的是 `.info-modal` 外框，滚动区检查已通过；
    - t10：那条检查本来是用来复现 bug 的。
  - 为排除回归，把修复前的 f5a7d42 单独构建一份对比：
    - t6 的「唤回后再次进入」「右键菜单打开时不进入」新旧版本完全一样，不是回归。前者经探针确认是滚轮挪动星云后指针落在了卡片上，按 §7.1 本就不进入；
    - 旧版 t4 多出的 4 条失败，正是本轮修好的问题。
- 最终 `pnpm qa` 全部通过，空闲帧 3.99ms。

**未做 / 待定**：
- 进度条和卡片的键盘入口、空格 / 方向键全局快捷键：新功能，记入待办。
- 方向键到全网搜索结果：未做。
- 需要用户判断的：自定义歌词色推导、点歌单会停掉当前播放、停在卡片上不进入让开（规范如此）。
- 会话恢复的当前歌不在歌单里时会落到第一首：记入待办。

## #104 — 2026-11-13 — 两处小修复：QQ 评论表情显示、播放模式循环顺序

**改动**
- QQ 音乐评论表情（`InfoModals.tsx` 新增 `CommentText`，`styles.css` 新增 `.cmt-emoji`）：
  - 评论正文里的 `[em]e400835[/em]` 原来原样显示；现在换成 QQ 图床上的 24px 表情图，地址为 `https://y.gtimg.cn/mediastyle/global/emoji/img/<代码>.png`；
  - 行内显示，1.35em，压在基线上；
  - 图取不到时整个隐藏，不露代码也不露破图标。
- 播放模式循环顺序按用户拍板改为 **顺序 → 随机 → 单曲**（`AudioPlayer.cycleMode`），与播放器母稿一致；`scripts/qa.cjs` 断言同步。
- 文档：真源 §10、PLAYER_IMPL_PLAN、CONTEXT_SNAPSHOT、NOTES 中的挂起决策标为已定。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（播放模式循环：random → repeat-one → sequential；控制台错误 0）。
- 无头渲染带表情代码的评论：表情图正常加载；不存在的代码被隐藏。

## #103 — 2026-11-13 — 修复：打开评论弹窗整窗黑屏（撤掉弹窗的边缘折射）

**背景**：用户验收 #101、#102 全部通过，唯一问题是在桌面版点「评论」后整个窗口变黑，重开软件依旧。

**排查**（都在本机、用同一份构建）：
- 无头 Chrome（软件渲染、以及 RTX 4070 硬件加速）打开评论弹窗：正常，无报错；
- 用 Playwright 驱动真实 Electron，`userData` 指到临时目录，不碰用户的真实数据：
  - 演示歌单、网易云公开歌单的真实评论、150% 缩放加最大化窗口：都正常；
  - 只复制用户的 `Local Storage`（不含 Cookie 和登录信息），会话恢复出同一首 QQ 歌，拉到真实评论，鼠标悬停出现提示气泡后再点击：仍正常；
  - 系统级屏幕截图（不是页面截图）也正常；渲染进程和 GPU 进程都没有退出记录。
- 结论：没能复现。#102 对弹窗唯一的渲染改动是挂上 G3 边缘折射滤镜，它要叠在全窗口遮罩的背景滤镜（blur + brightness）之上，这是弹窗和侧面板唯一不同的地方。

**改动**
- `InfoModals.tsx`：`ModalShell` 不再注册 `useGlass`，弹窗不挂折射滤镜。液态底色、散射和受光高光保留。遮罩下面的折射本来就几乎看不见。
- `lib/glass` 注释、`styles.css` 注释同步。
- 文档：
  - 真源 §3.3（弹窗不折射及原因）、§3.6、§13；
  - ARCHITECTURE；
  - NOTES 记录这次没能复现的黑屏和处理方式；
  - CONTEXT_SNAPSHOT。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0）；`pnpm build:desktop` ✔。
- Electron 中打开评论弹窗：`--glass-filter` 为空，`backdrop-filter: blur(14px) blur(0px) saturate(1.6) brightness(1.05)`，受光高光不透明度 1，真实评论正常显示。

**遗留**：
- 本机没能复现；**用户 2026-11-13 桌面复验：全部正常，不再黑屏**。
- 另外发现：QQ 音乐评论里的表情显示成 `[em]e400835[/em]` 这样的原始代码，待处理。

## #102 — 2026-11-13 — 材质主题全局化（样张 G）：G3 随液态 / 磨砂切换

**目标**：用户希望「液态 / 磨砂」切换影响全局，而不只是播放条和小球。做了样张 G（两侧面板、弹层、菜单在三种背景下对照，含一档「更通透」作反例），用户选「按推荐落地」。

**改动**
- `lib/glass/materials.ts`：
  - 新增液态 G3：散射 14px、底色 .22、亮边 .55、透色 1.6、折射 16、色散 .03、受光高光 `spec: 1`；磨砂 G3 不变（`spec: 0`）；
  - `tierBezel()`：G3 折射带固定 24px，G1 / G2 仍按高度；
  - 性能降级第 1 档起 G3 整体退回磨砂参数（面板折射面积最大，最先关）；
  - 写出 `--g3-spec`。
- `lib/glass/displacement.ts`：`displacementTiles` 接受 bezel；缓存键改为 角块边长 × 圆角 × bezel，面板 / 弹窗高度变化不重画贴图。
- `lib/glass/manager.ts`：允许注册 G3；按缓存对象是否变化决定换图。
- 注册折射的 G3 大面：`SideDock` 面板（打开时注册，收起动画结束 320ms 后注销）、`InfoModals` 的弹窗。小弹层（队列 / 音量 / 音质、右键菜单、搜索结果、Toast、提示气泡）不注册，只跟随档位变量。
- `styles.css`：
  - `.glass-g3` 的 backdrop-filter 加入 `--glass-filter`；亮边按 `--g3-spec` 调整，加顶边高光；
  - 新增液态受光高光：`::after` 1px 渐变描边（光从左上来），作用于 `.glass-g3`、提示气泡、Toast；播放队列弹层自己会滚动，不画；
  - 所有 G3 同款材质（面板、弹层、搜索结果、Toast、提示气泡）的亮背景加深由一半改为全额；
  - 根节点 G3 默认值改为液态。
- 设置 → 外观：材质预览下方加一行「播放条、两侧小球、面板、弹窗和菜单一起切换」。
- 文档：
  - 真源 §3.3（G3 两组参数、「新界面只选档位」规则、可读性底线）、§3.4（G3 加深改全额）、§3.5（受光高光作为常显渐变描边的唯一例外）、§3.6（G3 注册与 bezel）、§3.7（降级顺序）、§12、§13；
  - ARCHITECTURE、NOTES、CONTEXT_SNAPSHOT 同步。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0）。
- 无头自查：
  - 液态时右侧面板 `backdrop-filter: blur(14px) url(#…) saturate(1.6)`、底色 .22、受光高光不透明度 1；
  - 切到磨砂后为 `blur(18px) blur(0px) saturate(1.4)`、底色 .28、受光高光 0；
  - 面板收起后滤镜注销；
  - 面板打开时液态 / 磨砂的帧间隔均约 4.2ms（无头环境测不出 GPU 开销差异，真实机器上由自动降级兜底）；
  - 截图核对左右面板在液态下的边缘和受光高光。

**遗留**：待桌面验收，重点看浅色壁纸下面板小字、面板边缘折射和机器流畅度。弹窗的折射在测试环境里打不开（需要真实平台数据），请在桌面上点一次歌曲详情或评论看看。

## #101 — 2026-11-13 — 两侧面板验收反馈：歌单紧凑栏、分段滑块动效回归、歌词预览唱当前歌曲

**目标**：用户对 #100 操作层面验收通过，另提 4 条意见。本条处理其中 3 条；第 4 条（液态 / 磨砂能否影响全局）是设计讨论，另行决定。

**改动**
- 歌单详情「回到顶部」看不见的漏洞（`PlaylistDock.tsx`、`left-panel.css`、`dock/SideDock.tsx`）：
  - 原来「播放全部」「回到顶部」都在页头下面，往下滚就一起滚走了；
  - 现在页头里的「播放全部」那一行滚到顶部后，面板顶边浮出紧凑栏：返回 · 小封面 · 歌单名 · 播放 · 回到顶部（用 IntersectionObserver 判断）；
  - 栏放在滚动区外面（`SideDock` 新增 `overlay`、`panelClass` 两个属性），直接落在面板玻璃上，栏下面的列表用遮罩淡出（`@property --sd-fade` 过渡）；
  - 页头里原来的「回到顶部」去掉了（在顶部时它没用）。
- 分段控件动效回归（`AccountDock.tsx` 的 `Seg`、`panel-kit.css`）：
  - 选中段恢复成一块会滑的滑块（P4 那版的动效），0.36s `--ease-jelly`；
  - 位置和宽度量自选中的那一段（ResizeObserver），各段按文字自然宽度排开，长短不一也对得齐；第一次量到之前不显示，避免从左边滑进来；
  - 配色按新面板微调：选中段 `.1` 白底 + 内描边 + 顶部一丝高光 + 很淡的投影；按下时文字缩到 .96；
  - 页签（歌词 · 背景 · 外观）同样有滑块。
- 开关保持 `--acc` 填充（理由写进真源 §9.5），只加了按下时圆钮横向拉长 4px 的果冻反馈。
- 歌词实时预览唱当前歌曲（`AccountDock.tsx` 的 `LyricPreview`，`App.tsx` 传入 `lyricLines`）：
  - 唱的是当前歌曲正在唱的那一句，上方是下一句；
  - 播放中直接读播放器进度（`audioPlayer.getState()`，帧间补平），跟画面里的歌词同步；暂停或前奏时在这一句上循环示范；没有歌词时用原来的示例句；
  - 有逐字时间就用逐字时间；英文词之间按空域歌词层同一规则补空格；
  - 句子比预览窗宽时保持真实字号，跟着唱到的位置横向平移，两端淡出；换句时新句轻轻浮上来。
- 文档：真源 §9.2 表格（左侧紧凑栏）、§9.5（预览、分段滑块、开关）；NOTES 新增「G3 面板里再套毛玻璃不生效」「带内边距的滚动区里 sticky 停在内边距以内」两条；CONTEXT_SNAPSHOT 同步。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0）。
- 无头自查（测试替身：已登录平台 + 40 首歌单 + 合成逐字歌词，含一句英文长句）：
  - 紧凑栏：顶部时隐藏；滚到 900px 时出现，贴住面板顶边，宽度与面板一致，右端命中「回到顶部」；点了以后回到 0，栏收起；
  - 分段滑块：点第二项后 110ms 在途、600ms 到位，位置和宽度与选中段一致（误差 0px）；页签滑块对齐；
  - 预览：播放到第 4 句时预览唱第 4 句，扫字进度与播放进度一致；英文长句开始时左对齐，唱到后半句平移到 -161px；暂停后切到循环示范。
- 中途发现并改掉：紧凑栏起初做成滚动区里的 sticky 毛玻璃条，结果 sticky 停在内边距以内，且毛玻璃不生效（见 NOTES），改为滚动区外的浮层 + 遮罩淡出。

**遗留**：待桌面复验。液态 / 磨砂全局化等用户决定。

## #100 — 2026-11-12 — 两侧面板内容重做（样张 E / F）+ 删除旧 Dock 样式

**目标**：在 #99 的新机制里换上用户已确认的内容：左「歌单 / 导入」，右「账号 / 设置」。左侧第一页按用户要求从「资料库」改名「歌单」。

**分工**
- 主对话：面板共用基础件 `components/dock/panel-kit.css`（#99 之后单独提交 d5729ab），以及整合、修正、验证。
- 左右两侧内容由两个 implementer 子代理并行实现，各自只改一侧的文件。主对话审查后整合。

**改动**
- 左侧 `src/components/PlaylistDock.tsx` + `components/dock/left-panel.css`：
  - 「歌单」页：
    - 所有已登录平台的歌单合在一起，顶部用平台图标筛选；
    - 当前歌单：强调色文字 + 左侧 2px 指示条 +「当前」；
    - 点非当前歌单会先载入星云（与以前一致），再推入详情；
    - 详情：大封面、衬线标题、播放全部、回到顶部、歌曲列表（双击或回车播放，右键菜单，标出正在播放的歌，长列表用 `content-visibility` 优化）；
    - 有未登录平台时给出提示；什么都没登录时显示空状态，并可跳到「导入」。
  - 「导入」页：粘贴链接（回车导入，留空导入演示歌单，与以前一致）、本地文件夹、跳回「歌单」。
- 右侧 `src/components/AccountDock.tsx` + `components/dock/right-panel.css`：
  - 「账号」：平台列表 → 平台详情。登录流程的逻辑和 IPC 调用不变，只换外观；已登录时显示头像、账号、会员信息、刷新、退出。外部「去登录」会直接打开对应平台的详情。
  - 「设置」：三页签 歌词 · 背景 · 外观：
    - 歌词页顶部有实时预览；
    - 背景页是四个预览块（环境光、雾中封面、自定义、Wallpaper）；
    - 外观页是液态 / 磨砂对比，加上画面开关和性能优先。
  - 删除旧的 `Toggle`、`GlassRadioGroup`、四页设置结构；右侧专用类名加 `rp-` 前缀。
- 整合时的修正：歌单详情原来要等导入状态结束才显示歌曲（要等星云 4 秒的卡片揭示）。改为当前歌单一切换就显示（见 NOTES）。
- 清理：
  - `src/styles.css` 删除旧 Dock 原型块（971 行）和更早的旧 Dock 样式（1089 行），约 6700 行减到 4665 行；
  - 仍在使用的搜索分隔线 / 全网结果样式搬出并改用 token；
  - 删除不再使用的 `components/dock/GlassPill.tsx`。
- `scripts/qa.cjs`：背景测试改为点「背景」页签和环境光预览块（`[data-bg="env"]`）。
- 文档：
  - 真源 §9.5 写入新的设置与账号结构；
  - ARCHITECTURE 登记 `components/dock/`；
  - NOTES 新增"新组件样式限定作用域""导入完成 ≠ 歌已能看"两条；
  - CONTEXT_SNAPSHOT 同步。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0，空闲帧 4.2ms）。
- 无头截图，测试替身模拟一个已登录平台和 4 个歌单，逐页核对，均与样张一致，控制台错误 0：
  - 歌单列表（4 行）、详情（40 首）、导入；
  - 账号列表（5 行）、已登录详情、未登录平台的登录流程；
  - 设置三页。
- 清理旧样式后重新跑 QA 与逐页截图，没有误伤。

**遗留**：待用户桌面验收。测试环境没有真实登录，扫码和 Cookie 流程的外观请在桌面版重点看一眼。

## #99 — 2026-11-12 — 两侧 Dock 新机制（样张 F）：玻璃小球 + 固定侧面板

**背景**：用户对整套 Dock 机制提出质疑，要求做设计层面的审查。我的审查结论：
- 边缘浮出和玻璃小球值得保留；
- "拉成胶囊"这一步只多给一行说明；
- 窗口位置随所点的球变化，开窗时整列小球上下跳；
- 点开的窗口在鼠标离开后会自己收起，调设置时没法回到画面看效果；
- 容器装不下歌单与整页设置；
- 左侧按平台分球。

做了样张 F（<https://claude.ai/artifact/5eZiwYjki5HoqBQnDbguxE>），用户确认，只把左侧第一页的名字从「资料库」改成「歌单」。本条是第一步：机制。面板里暂时沿用旧内容，下一步换成样张 E / F 的内容。

**改动**
- `src/components/dock/SideDock.tsx`（新）：
  - 提示光痕、小球列（G2，浮出时才注册折射）、固定侧面板（G3）；
  - 点外面关闭：落在星云上时这一下只用来关闭，不穿透；点播放条、顶栏、弹窗等不关闭；
  - Esc 关闭，再点当前小球关闭；
  - 面板关闭的淡出期间保留上一次的内容。
- `src/hooks/edgePanels/useEdgePanels.ts`：
  - 新增"钉住"：面板打开时这一侧不随鼠标离开而收起；
  - 新增 `near`（鼠标进入边缘 120px 内）；
  - 左右收起延迟改为 600ms，顶部仍为 300ms。
- `src/components/PlaylistDock.tsx` / `AccountDock.tsx`：
  - 外层换成 `SideDock`，去掉 FLIP 上移和逐行胶囊；
  - 左侧小球为「歌单」「导入」，右侧为「账号」（有头像时显示头像）「设置」；
  - 左侧「导入」新增"本地文件夹…"，与顶栏 ♪ 同一入口。
- `src/App.tsx`：传入 `near` / `pinLeft` / `pinRight` / `onOpenLocal`。
- `src/styles.css`：新增 SideDock 一节（光痕、小球、点亮态、侧面板几何与进出动画、减少动态效果）。
- `scripts/qa.cjs`：
  - 改用新入口（设置小球、导入小球）；
  - "移出自动收回"的检查改为新规则：鼠标移开后面板保持打开，Esc 关闭后左侧收回。
- 真源 §9.2 重写为新机制。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔。
- `pnpm qa` ✔：控制台错误 0，空闲帧 4.6ms；新增两项「左侧面板移开后保持打开」「Esc 关闭后左侧收回」都通过。
- 无头截图：两侧小球浮出，面板停在播放条上方，两侧可同时打开，鼠标移回画面中央后面板仍在。

**遗留**：面板内容（左：歌单 / 导入；右：账号 / 设置）按样张 E / F 重做；旧 Dock 样式在内容换完后统一清理。

## #98 — 2026-11-12 — P4 验收修正：壁纸背景下的封面光、Dock 胶囊展开时的折射跳变

**背景**：用户 P4 桌面验收基本通过，提出两处问题。
1. 自定义壁纸背景下，正在播放卡片的封面光"怪怪的"：白色封面周围一大团白雾；彩色封面的光大面积铺开，染到旁边卡片上。
2. 左右 Dock 小球展开成胶囊时，透过玻璃能看到"从原球里拉出一个独立的球头，到最大位置后猛地一变才成为胶囊"，材质有跳变。原来不透明的塑料材质看不出这个问题，换成清透玻璃后露了出来。

**原因**
1. 封面光的参数是 P2 时在深色环境光上调的（`brightness(1.95)`、大范围外扩），没有区分背景，也没有区分封面颜色。
2. 折射贴图按元素整块尺寸生成，尺寸变化后防抖 120ms 才重建。宽度动画期间贴图停在 44×44 的小球尺寸，并贴着元素一端移动，看起来就像"拉出一个球头"；动画结束后重建，造成"猛地一变"。

**改动**
- `src/lib/glass/displacement.ts`：新增 `displacementTiles`，生成九宫格位移贴图：
  - 4 个角块 + 4 条 1 像素边条，在 (2R+1)² 的虚拟圆角矩形上逐像素计算后切块，与整张贴图逐像素一致；
  - 只取决于高度和圆角，按此缓存。
- `src/lib/glass/manager.ts`：
  - 滤镜改为 feFlood 中性底 + 8 个 feImage 块，经 feMerge 合成位移图；
  - ResizeObserver 不再防抖，每一帧只改各块位置；高度或圆角变了才换图。
  - 这对所有会变宽的玻璃都生效：Dock 胶囊、搜索胶囊。
- `src/lib/environment.ts`：新增 `applyCoverStats`，写 `--cover-lum` / `--cover-sat`。
- `src/hooks/background/useBackground.ts`：
  - 按当前封面单独取样写这两个变量（壁纸模式下取色来源是壁纸，原来拿不到封面数据）；
  - 根节点写 `data-bg-kind`（env / media）。
- `src/styles.css` 封面光：
  - 不透明度随封面饱和度变化，亮度随封面亮度回落；
  - 实景背景上收紧成贴着封面的一圈，更淡、更暗；
  - 淡入动画只写起点，避免 `fill-mode: both` 把不透明度锁成 1。
- 真源 §3.6 / §8.4 记录修正。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0，空闲帧 6.7ms）。
- 无头自查，壁纸为稻田照片（data URL 持久化）：
  - 白色封面（饱和度 .055）的光不透明度 0.1，不再有白雾；
  - 深蓝封面（饱和度 .77）只在封面边缘留一圈淡蓝。
- 右侧 Dock「设置」小球 hover 展开：90 / 180 / 300 / 700ms 四帧中，右侧角块位置始终等于"当前宽度 − 22"，贴图全程与形状对齐。
- 播放条边缘折射与改动前一致。

**遗留**：待用户桌面复验这两处。

## #97 — 2026-11-12 — 全局 UI 重构 P4（四）：性能自动降级 + 自绘提示气泡（P4 完成）

**目标**：§3.7 性能降级（P1 起推迟到 P4）与 §9.6 Tooltip，完成 P4 全部内容。

**改动**
- `src/lib/perf.ts`（新）：帧监测。
  - 每 10 秒采样一次、每次 2 秒，只在窗口可见时进行；两次采样之间不占用帧。
  - 平均帧耗时 > 20ms 且过半的帧 > 20ms 记为"慢"，连续两次都慢才降一级。
  - 本次运行内只降不升。
  - `applyPerfLevel` 写根节点 `data-perf`。
- `src/lib/glass/materials.ts` / `manager.ts`：
  - 新增降级档位 `PerfLevel`（0 完整 → 1 关色散 → 2 关 G2 折射 → 3 关 G1 折射并退回磨砂参数 → 4 停环境光漂移）；
  - `effectiveTierParams` 计算各档实际参数；
  - `setGlassPerfLevel` 与主题切换共用 `applyAll`；
  - 折射关掉时 `--glass-filter` 直接换成 `blur(0px)`，不再挂 SVG 滤镜。
- `src/hooks/interfaceSettings/useInterfaceSettings.ts`：「性能优先」开关（持久化），以及帧监测得到的自动档位。
- `src/components/AccountDock.tsx`：设置 → 系统设置新增「性能优先」开关；自动降级后，说明文字显示已降几级。
- `src/styles.css`：第 4 级停掉环境光漂移和雾中封面的呼吸。
- 提示气泡（由 implementer 子代理实现，主对话抽查并补上 Dock 登录小点的提示）：
  - `src/components/TooltipLayer.tsx`（新）：全局委托，元素用 `data-tip` 声明文字；悬停 400ms 出现，G3，圆角 10px，12px 文字；默认在元素上方，放不下时翻到下方，贴边时收进视口；按下、滚轮、按键、失焦或元素被移除时收起；不响应触摸。
  - 13 处原生 `title` 全部换成 `data-tip`；只靠 title 提供可访问名称的两处补了 `aria-label`。
- 真源 §3.7 写入实现细节，§9.6 标注 Tooltip 已实现，§13 P4 行更新状态；ARCHITECTURE 登记 `lib/perf.ts`；CONTEXT_SNAPSHOT 同步。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0，空闲帧 6.8ms）。
- 无头自查：
  - 打开「性能优先」后：`data-perf=4`，`--g1-blur` 2.25px → 16px（退回磨砂），播放条 `--glass-filter` 变为 `blur(0px)`，环境光动画停止；
  - 关掉后完全恢复；
  - 悬停「回到中心」约 0.6s 后，提示气泡出现在按钮上方。
- 已知小问题：在两个都有提示的相邻元素之间移动时，会重新等 400ms，没有做到"已显示时直接切换"。不影响使用。

**遗留**：P4 整批待用户桌面验收。

## #96 — 2026-11-12 — 全局 UI 重构 P4（三）：搜索、弹窗、右键菜单、Toast 换装 + 清理发光与兜底

**目标**：§9.3 / §9.4 / §9.6，同时完成 P0 遗留的两项清理：删除全局提亮兜底，合并重复的 `.glass-btn`。

**改动**
- 搜索（§9.3）：
  - 胶囊 = G1（`SearchBar` 注册折射），展开后的放大镜小球 = G2；
  - 结果下拉 = G3，圆角 20px；
  - 结果行按 §6 列表行规则；
  - 匹配类型标签去掉写死的蓝 / 橙底色，改为中性；
  - 清空按钮改为图形按钮。
- 顶栏：本地导入改为 G2 透镜圆按钮；歌曲计数改为弱文字，不再是胶囊。
- 回到中心：G2 透镜圆按钮（44px，只留 ⌖ 图形，文字放进提示）。
- 弹窗（§9.4）：
  - 遮罩改为面板的兄弟层：`blur(6px) brightness(.6)`，280ms；
  - 面板 = G3，圆角 20px，进出 = 透明度 + 8px 位移；
  - 歌名 / 歌手名改用 Display 衬线字体 28px；
  - 补上 Esc 关闭，关闭后焦点回到打开它的元素；
  - 去掉专辑链接、「更多」的文字发光；芯片、返回按钮按 §6 改。
- 右键菜单（§9.6）：G3，圆角 14px，行高 34px，出现 = 透明度 + 4px 位移（160ms）；行按 §6。
- Toast（§9.6）：
  - G3 胶囊，位于播放条上方 24px；
  - 停留 2.4s，由 `useOverlays` 统一计时。以前只有播放模式提示会消失，「未找到歌手」等提示会一直留着。
- 清理：
  - 删除 P0 留下的全局按钮提亮兜底（`button:hover { filter: brightness(1.12) }`）；
  - 删除已无引用的 `fx-*` 动效类（含 hover 发光）；
  - `.glass-btn` 三份定义合并为一份中性次级按钮（浅底 + 1px 内描边，hover 文字提亮，按下缩放，不发光），`is-ghost` 为纯文字按钮；
  - 删除跟随光标的局部柔光（`::after` 径向光晕），属于 §6 禁止的通用发光；`glassGlow.ts` 只保留卡片邻近上浮，触发条件与 P2 验收时一致；
  - 二级页 / 壁纸关闭按钮、Cookie 输入框按 §6 / §9.5 改。
- 真源 §9.2 / §9.4 / §9.6 记录 P4 修正与实现约定（小球与胶囊统一 G2、Dock 窗口 G3、遮罩做兄弟层等）。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0，空闲帧 6.8ms）。
- 无头截图核对：
  - 搜索胶囊、下拉、顶栏、详情弹窗（遮罩 + G3 面板 + 衬线标题）、右键菜单、Toast、回到中心；
  - 弹窗按 Esc 后关闭；Toast 2.6s 后已消失。
- 截图时页面报过一次 `null.map`：测试替身对全网搜索返回 `{ok:true, data:null}` 引起，真实后端成功时返回数组，与本次改动无关。

**遗留**：§3.7 性能自动降级、自绘提示气泡（Tooltip）放到 P4 最后一步；随 P4 整批做桌面验收。

## #95 — 2026-11-12 — 全局 UI 重构 P4（二）：Dock 与设置窗口换装

**目标**：按 `NEBULA_UI_SYSTEM.md` §9.2 / §9.5 去掉 Dock 和设置窗口的塑料感（蓝紫渐变底、品牌色外圈底盘、白色渐变滑块、蓝色选中描边）。动作、几何、时序保持原型不变。

**改动**
- `src/styles.css`（Dock 原型块，逐块替换材质）：
  - 原型块头注释改为：动作、几何、时序以原型为准；材质与颜色以 §9.2 / §9.5 为准。
  - 小球与展开的胶囊 = G2 透镜：球径 42 → 44px。图标去掉外圈底盘，hover 时图标自身提亮并缩放 1.07。浮在胶囊上方的"已登录"小标签改为 G3。
  - 窗口 = G3 浓玻璃（不折射），去掉品牌色渐变底和渐变描边。
  - 歌单行按 §6 列表行规则：
    - hover：极淡底色，文字提亮；
    - 当前歌单：`--acc` 文字 + 左侧 2px `--acc` 指示条；
    - 去掉蓝色 hover 条和写死的蓝色标签色。
  - 歌曲行 hover 去掉描边和光晕。
  - 登录卡片、账号详情：去边框，改为极淡底色；选中态改为中性分段选中样式。
  - 页签与封面模式 = 分段控件（槽 + 1px 内描边，段圆角 9px）。
  - 单选组 = 分段控件：选中滑块按选项个数定宽（修正三选项时第三项没有滑块），去掉银色渐变和发光。
  - 分组卡、界面行、背景方案卡：去边框，`rgba(255,255,255,.04)` + 圆角 10px。
  - 开关：关闭时浅灰半透明轨道，开启时轨道用 `--acc`。
  - 滑杆：2px 轨道，已走过部分用 `--acc`，白色圆钮 14px，去掉发光。
  - 手动导入输入框：槽 + 内描边，焦点不再发光。
  - 新增 token：`--hair`、`--fg-row`。
- `src/components/dock/GlassPill.tsx`（新）：Dock 小球组件，Dock 可见时才注册 G2 折射滤镜。
- `src/lib/glass/useGlass.ts`：新增 `active` 参数，用于按需注册。
- `src/components/AccountDock.tsx` / `PlaylistDock.tsx`：
  - 小球改用 `GlassPill`；
  - 单选组写入 `--n` / `--i`，滑杆写入 `--p`；
  - 去掉登录图标的行内渐变，以及背景方案卡的 `fx-medium` 发光类。
- 修正：「界面主题」分段控件被旁边说明文字压窄，导致两个标签重叠。

**验证**
- `tsc` ✔；check-arch ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0，空闲帧 6.8ms）。
- 无头截图核对：
  - 设置窗口歌词 / 界面 / 背景 / 系统四页：材质中性，选中态统一，无发光；
  - 右侧 Dock 小球为透镜圆环。
- 左侧 Dock 的歌单行没有截到：测试环境未登录平台。它与右侧共用窗口样式，桌面验收时请重点看。

**遗留**：搜索、弹窗、右键菜单、Toast、提亮兜底与 `.glass-btn` 合并在下一步；随 P4 整批做桌面验收。

## #94 — 2026-11-12 — 全局 UI 重构 P4（一）：封面背景只留「环境光」和「雾中封面」

**目标**：P1 时旧封面模式暂时保留、留到 P4 决定去留。P3 注意力交接已于同日验收通过，进入 P4。

**决定过程**
- 在新材质下给 6 种模式拍了深色、浅色封面两组对照图，按 §2 原则逐个判断：只有环境光通过。
- 用户同意删除原图直铺、磨砂暗化、纯色纹理、仅取色（连同界面上选不到的棱镜）。
- 「混合层」用户喜欢"背后隐约留一丝原图"的感觉，要求重做后保留。

**改动**
- `src/lib/backgrounds.ts`：`CoverBgMode` 收窄为 `'nebula' | 'blend'`。
- `src/hooks/background/useBackground.ts`：存储里的旧值迁移到 `nebula`；两种模式都以环境光为底（`envMode` 只看是否跟随封面）。
- `src/components/BackgroundLayer.tsx`：雾中封面 = 环境光 + 两层封面原图；旧模式的分支全部删除；自定义图片只保留"铺满 + 压暗 + 暗角"。
- `src/styles.css`：
  - 删除旧封面模式的样式（约 200 行，含已无引用的 `.bg-cover` / `.bg-mode-btn`）；
  - 新增雾中封面：远层放大、重雾化、亮度混合（只留明暗结构，颜色由环境光染）；近层略清楚、保留一丝原色、16s 缓慢呼吸；边缘径向遮罩，没有方形边框。
- `src/lib/environment.ts`：新增 `--cover-lum`（封面本身亮度）。浅色封面据此把残影压暗、调淡。
- 设置 → 背景设置：封面模式只剩「环境光 / 雾中封面」，原「混合层」改名为「雾中封面」。
- 真源 §4.3 写入定稿与参数。

**验证**
- `tsc` ✔；`pnpm build` ✔；`pnpm qa` ✔（控制台错误 0，空闲帧 6.8ms）。
- 真实封面无头自查：
  - 深色封面（左转灯）能隐约看出路灯、红绿灯的轮廓；
  - 浅色封面（如果呢）的人影在雾中浮现，整体亮度与纯环境光一致。
- 自查中发现并修正：第一版在浅色封面下整片空间被提成中灰。原因是亮度混合会用残影的明暗替换环境光的明暗，已改为按封面亮度先压暗。

**遗留**：随 P4 整批做桌面验收。

## #93 — 2026-11-12 — P3 续：漫游 / 聆听注意力交接（三种让开方式做成设置项，默认沉降）

**目标**：解决默认「卡片之下」歌词图层里歌词常被卡片挡住的问题。音乐在播放、用户静止一段时间后，星云让开，歌词成为主角；一动就回来。

**决定过程**
- P3 字体部分同日验收通过。
- 做了样张 D（<https://claude.ai/artifact/WCKeDcwXUmL99bLnKfBWLB>），提供三种让开方式：
  - 散开：卡片向外让出歌词区；
  - 沉降：星云后退压暗，歌词到卡片前面；
  - 退潮：卡片整体变淡。
- 用户决定不三选一：三种都做进设置，由用户自由选择，默认「沉降」。
- 规则写入真源 §7.1；§10 对应条目标为已定。

**改动**
- `src/lib/listenMode.ts`（新）：交接引擎。
  - 静止检测：鼠标在 400ms 内累计移动超过 6px、滚轮、按键、按下鼠标，都算"动了"。
  - 阻断条件：
    - 应用层传入：悬停卡片、右键菜单、弹窗、二级播放页、壁纸、Dock / 顶部面板、导入中；
    - 引擎自查：播放条弹层打开、可见输入框有焦点、暂停。
  - 交接曲线：一个 0→1 的 `--lk`；进入 1.6s 缓入缓出，回来 0.38s 缓出；中途反向时，时长按剩余距离缩短。
  - 写到根元素：`--lk / --lo / --ls` 三个变量和 `data-listen-*` 属性。
  - 「沉降」换层时，歌词先淡到 22%，在最暗处换层，再亮起来。
  - `partOffset()`：「散开」的位移映射，单调，卡片不会交换前后顺序。
- `src/hooks/listen/useListenMode.ts`（新）：只做接线。播放状态读 `audioPlayer`，阻断条件由 App 汇总后传入。
- `src/hooks/stage/useStage.ts`：
  - 帧循环读 `listenBus`，「散开」时把卡片中心向外推，景深按推开后的位置重新计算，被推开的卡片再压暗；
  - 交接进行中，引擎每帧通知舞台刷新。
- `src/styles.css`：
  - 三种方式的星云变化；
  - 歌词层：漫游 82%，聆听 100%，略微放大；「沉降」时换到 z 11；
  - 环境光提亮；
  - 播放条变淡：只降 `::before` 和子元素，避免玻璃失效。「回到中心」按钮同步变淡；
  - 聆听中隐藏指针，卡片不响应悬停；
  - 末尾加右 Dock 窗口高度上限：设置页变高后，900px 高的窗口里会超出屏幕。
- `src/lib/lyricSettings.ts` / `src/hooks/lyrics/useLyrics.ts`：
  - 新增 `listenHandoff`（默认开）、`listenDelay`（3 / 6 / 10，默认 6）、`listenStyle`（默认 sink）、`listenDimBar`（默认开）；
  - 新增 `handleListenSettings`。
- `src/components/AccountDock.tsx`：歌词设置页新增「静止时」一组，包括开关、方式（三选一）、时长、播放条变淡。
- `src/App.tsx`：根元素加 ref，汇总阻断条件，接入 `useListenMode`。「隐藏卡片」或「隐藏歌词层」打开时，交接停用。

**验证**
- `tsc --noEmit` ✔；`pnpm build` ✔；`pnpm qa` ✔（check-arch 通过，控制台错误 0；空闲帧约 9ms，与本机负载有关，见 #92）。
- 真实网易云数据 + 原创占位歌词，时长设为 3 秒，三种方式各跑一遍无头自查：
  - 漫游时 `--lo` = .82；静止后进入聆听（`--lk` = 1）；
  - 「沉降」：星云 `scale(.86) brightness(.38)`，歌词层 z 11；
  - 「散开」：中心让出完整歌词区；
  - 「退潮」：星云不透明度 .14；
  - 移动鼠标后 160ms 已在回程，660ms 回到漫游；
  - 歌词图层是「卡片之上」时，「沉降」不换层、不淡；
  - 控制台错误 0。
- 自查中发现并修正了三处：
  - 收起面板里残留焦点的输入框挡住了静止检测；
  - 真实焦点卡片比样张大，「散开」的让开区域取大了（`rx`/`ry`/幅度都上调，真源已同步）；
  - 设置页三选一的标签被挤成两行，改短为「方式」「时长」。
- 设置页：切换方式、时长后立即写入 localStorage，根元素的 `data-listen-style` 同步变化。

**遗留**
- 待用户桌面验收（三种方式、换层时的淡入淡出、播放条变淡、回来的速度）。

## #92 — 2026-11-12 — 全局 UI 重构 P3：歌词字体（衬线 + 三段扫字 + 外羽化）

**目标**：按 `NEBULA_UI_SYSTEM.md` §7 改 Z1 歌词的字体层，运动逻辑不动（LYRICS_SYSTEM 不改）。P2 第 5 项复验已于同日通过。

**改动**

- `src/styles.css`（歌词段）：
  - 新增变量：`--lyric-font`（`Noto Serif SC → Songti SC → STSong → SimSun`）、`--ly-sung`（白 .96）、`--ly-now`（`--acc`）、`--ly-unsung`（白 .34）。
  - `.flow-lyric` 用衬线字体，字距 .05em；字重随「歌词加粗」设置（600 / 700）。
  - `.fl-word` 改为三段扫字：每个字的强调系数 `--now-k = 4·wp·(1−wp)`，已唱颜色按它混入强调色；只有正在唱的字带强调色柔光，唱完回到白色。整句（无逐字时间轴）的行关闭强调（`--acc-k: 0`）。
  - 中性外羽化改为 `.fl-text` 上的 `drop-shadow`。最初写在 `text-shadow` 里，截图发现它在渐变填字上会画在字形上面、让字发灰，已改。
  - 候句未唱部分用亮白 .92，层级仍由飞行透明度表达；`hl-float` 模式同步新配色；前奏歌名改为衬线、不发光。
- `src/components/LyricsLayer.tsx`：「自定义颜色」时，主色映射到已唱、高亮色映射到正在唱。
- `src/hooks/lyrics/useLyrics.ts`：歌词字号默认 24 → 44。存储里等于旧默认 24 的值视为"从没调过"，自动迁移；用户调过的值保留。
- 文档：
  - 真源 §5.2 / §7 / §13 修正，字体不打包、字号规则、外羽化实现都写明了原因；
  - NOTES 新增"渐变填字时 text-shadow 在字上面"和"QA 帧耗时受本机负载影响"两条；
  - CONTEXT_SNAPSHOT 同步。

**两处对冻结真源的修正（实施中发现，待用户验收确认）**

1. **字体不打包**：Windows 11 本机已装 `NotoSerifSC-VF.ttf`，就是样张 C 用的那款字体。不需要下载第三方文件，安装体积也不增加。
2. **字号不按 `clamp(34px, 5.4vw, 78px)`**：那是样张里短句的取值，放进真实穿梭系统，长句会超出屏幕。改为沿用可调的「字体大小」设置，默认 44。

**验证**

- `pnpm build` ✔；`pnpm qa` ✔（check-arch 通过）。
  - 空闲帧耗时约 9ms，比 P2 结束时的 4.4ms 高。为排查原因，在同一时间段把三个改动文件临时还原成上一版构建对比，上一版同样约 9ms，说明是本机负载变化，不是 P3 造成的。对比后已原样恢复 P3 文件，并核对了内容。
- 真实网易云数据 + 原创占位歌词（按 YRC 逐字格式合成时间轴）无头自查：
  - 字体解析为 Noto Serif SC，字号 44px；
  - 连续 4 帧截图确认：已唱的字为白色，正在唱的字（如"盏"）为封面强调色并带柔光，未唱的字为淡白；
  - 外羽化改到 drop-shadow 后，字形干净、不发灰；控制台错误 0。

**遗留**

- 待用户桌面验收。
- 默认"卡片之下"模式里歌词常被卡片挡住，要靠"漫游 / 聆听注意力交接"解决，下一步先做样张。

## #91 — 2026-11-12 — P2 验收修正：正在播放卡片的封面光加强

**背景**：用户桌面验收 P2，前 4 项通过；第 5 项反馈"正在播放的卡片下方有光，但很淡很淡"，并附了 Ed Sheeran《Galway Girl》蓝色封面在蓝绿色环境中的截图。

**排查**

- 用真实数据把当前卡片居中后截图复现：「左转灯」（蓝色封面）在蓝色环境里几乎看不到光。
- 原因有两个：
  1. 原来的光是单色 `--acc` 投影，和封面同色系的环境几乎一样；
  2. 投影大部分被封面自己挡住。
- 改用封面图做发光副本后，第一版仍然很淡。调试时把这层强制放到最上面，又把它挪出卡片，确认没有被任何祖先元素裁剪；真正的原因是封面模糊之后边缘偏暗，与同色环境几乎一样。于是并排试了三组更大、更亮的参数，取最强的一组，再把位置调回以封面为中心。

**改动**

- `src/components/MusicCard.tsx`：当前卡片多渲染一层 `.cover-glow`，背景是封面图；无封面时用占位渐变。
- `src/styles.css`：
  - `.cover-glow`：比封面宽 16%，`blur(46px) saturate(2.2) brightness(1.95)`，`translateY(5%) scale(1.1)`，放在封面之下，0.9s 淡入；
  - 当前卡片投影收轻；当前卡片标题阴影加深；
  - 删除原来的 `--acc` 投影写法。
- `docs/design/NEBULA_UI_SYSTEM.md` §8.4：记录修订及原因（用户反馈驱动）。`CONTEXT_SNAPSHOT.md` 同步。

**验证**

- 真实网易云数据无头前后对比：
  - 蓝色封面四周出现青色光晕；
  - 白色封面四周出现白色泛光，红色封面四周出现红色泛光；
  - 标题仍然清楚；光会轻微照到相邻卡片上，符合"封面把光投在空间里"。
- `pnpm build` + `pnpm qa` 全绿。

**遗留**：待用户桌面复验第 5 项。

## #90 — 2026-11-10 — 全局 UI 重构 P2：星云卡片（封面即卡片、空气透视景深、hover 换材质、正在播放的封面光）

**目标**：按 `NEBULA_UI_SYSTEM.md` §8 改造星云卡片。P1 已于同日通过用户桌面验收，用户同时认可了浅色封面底色保持近黑的修正。

**改动**

- `src/styles.css`（卡片段）：
  - 去掉相框：删除 10px 内边距、渐变边框、底板、`backdrop-filter`、背面基座（`::before`）、柔光遮罩（`::after`）和多层投影。卡片宽度不变，原相框占的位置给了封面。
  - 封面圆角 14px，阴影 `0 16px 38px rgba(0,0,0,.5)`。
  - 标题和歌手放在封面下方，不加底板：13/500 和 12，带极轻的文字阴影保证浅色背景上可读；透明度由 `--meta-a` 控制，hover 时总是显示。
  - hover 沿用原语义（原地转正 + 放大 ×1.3 + 拉近 + 置顶），滤镜改为 none，去掉白边、白色光晕和 `brightness(1.18)`，阴影加深。
  - 正在播放：封面下方 `--acc` 环境光，删除白色光晕。
  - 播放球改为 36px 的 `.glass-g2` 透镜玻璃加 SVG 播放图形。
  - 新增 `.glass-g2` 材质。
- `src/lib/fisheye.ts`：景深曲线按 §8.2 重写。
  - 焦点圈 t < 0.32 无滤镜；
  - 中圈亮度 `1 − .5 × far`、饱和度 `1 − .35 × far`；
  - 外圈 t > 0.82 叠加 `(t − .82) × 6px` 模糊，最大约 1.1px；
  - 中心亮度不再超过 1；
  - 新增 `fisheyeSaturate`、`fisheyeMetaAlpha`；缩放曲线不变。
- `src/hooks/stage/useStage.ts`、`src/components/MusicCard.tsx`：
  - 每帧写 `--card-filter` 和 `--meta-a`，不再写多余的 `--blur` / `--brightness`；
  - MusicCard 只在 hover 时为播放球注册 G2 折射滤镜（`registerGlass`），离开即注销，不会让每张卡常驻一个滤镜。
- `scripts/qa.cjs`：景深断言对齐新曲线，改为"中心卡片模糊 = 0、边缘卡片模糊 ≥ 0.5px"。原来的"边缘 ≥ 1.5px"是旧曲线（边缘约 3.5px）的阈值，按冻结真源，外圈最大约 1.1px。
- 文档：真源 §8.3 补充实现说明（单条 transform、位移在缩放之前，等价于三者分开写），§13 的 P2 标为完成；NOTES 加一条"舞台卡片不要带 backdrop-filter"；CONTEXT_SNAPSHOT 同步。

**验证**

- `pnpm build` ✔；`pnpm qa` ✔（check-arch 通过）。
  - 中心卡片模糊 0.00px，边缘卡片 1.03px；hover 无模糊、转正、z-index 10000。
  - 空闲帧耗时 6.6 → 4.4ms，平移 7.6 → 6.0ms：去掉每张卡的 backdrop-filter 后明显变轻。
- 真实网易云数据无头自查（`p2-shoot`）：深色（「左转灯」）和浅色（「如果呢」）封面下，卡片都无框、焦点清晰、标题只在中心附近显示；hover 卡片的播放球 backdrop-filter 为 `blur(1px) url(#nebula-glass-2) saturate(1.65) brightness(1.05)`；控制台错误 0。

**遗留**：待用户桌面端验收。

## #89 — 2026-11-10 — 全局 UI 重构 P1：光学材质系统（液态 / 磨砂）+ 环境光 + 底部播放条换装

**目标**：按 `NEBULA_UI_SYSTEM.md` §13 的 P1：建立材质与环境两个底层系统，让底部播放条成为第一个用上新材质的组件。P0 已于同日通过用户桌面验收。

**改动（代码）**

- 新增 `src/lib/glass/`：
  - `materials.ts`：液态 / 磨砂两组主题参数（液态为用户选定的中间值），G1 / G2 / G3 三个档位，主题持久化，默认液态；
  - `displacement.ts`：convex squircle 表面 + 斯涅尔折射查找表，生成圆角矩形的位移贴图，按尺寸缓存；
  - `manager.ts`：GlassManager。每个 G1 / G2 玻璃面一个 SVG 滤镜（三通道色散 + screen 合成），ResizeObserver 防抖 120ms 重建贴图，贴图就绪前折射 scale 保持 0。`applyGlassTheme` 写根节点档位变量并更新所有滤镜；
  - `useGlass.ts`。
- 新增 `src/lib/environment.ts`：k-means（K = 6）取色，产出三团环境光、底色、强调色、亮度。`applyEnvironment` 写根节点 `--e1 / --e2 / --e3 / --ebase / --acc / --env-lum / --tint-adapt`。
- `src/styles.css`：
  - 新增 `@property` 颜色变量注册（换歌 1.4s 换色，自适应加深 0.8s 过渡）、`.glass-g1`（材质画在 `::before` 上）、`.glass-g3`、`.bg-env` 环境光背景；
  - 底部播放条按 §9.1 换装：高 80、圆角 26、封面 46、歌名 14/500、播放键无圆底（旧的灰色实心圆其实是 `<button>` 没写 background 露出的浏览器默认灰底）、图形 hover（提亮 + 图形放大 1.07，无容器底）、只在键盘焦点时显示描边、音质改为纯文字标签、进度条用封面强调色；
  - 三个弹层（队列 / 音质 / 音量）换成 G3，列表行按 §6 规则；
  - 删除旧底部条时代遗留的 `.quality-pop / .quality-item / .quality-badge / .quality-menu` 重复定义（它们排在后面，悄悄覆盖新样式，把 hover 方框加了回来）；
  - 去掉硬编码蓝 `rgba(150,205,255,…)`。
- `PlayerSurface.tsx`：注册 G1 玻璃。
- `QualityControl.tsx`：音质标签不再截断；当前项颜色改用 `--acc`。`QueueControl.tsx` 同样改用 `--acc`。三个弹层加 `glass-g3`。
- `useBackground.ts`：封面模式新增「环境光」（`nebula`）并设为默认（新存储键 `bg-cover-mode.v2`；旧模式仍可在设置里选）；所有背景模式都会取色写 `--acc`；环境光模式下由取色结果写旧的 ambient 变量。
- `BackgroundLayer.tsx`：环境光模式渲染底色、三团光、颗粒和暗角。
- `AccountDock.tsx`：封面模式列表加「环境光」；界面主题开放液态 / 磨砂切换。
- `useInterfaceSettings.ts`、`App.tsx`：材质主题状态接线。
- `scripts/qa.cjs`：无封面时的背景检查改为接受环境光的中性兜底（只影响日志，不是断言）。

**实施中发现并修正的两个问题**

1. **弹层模糊失效**：玻璃材质直接画在播放条元素上时，播放条成了弹层的"背景采样边界"，弹层伸出播放条的部分采不到背后画面，几乎透明。改为画在 `::before` 上，已写入真源 §3.6 和 NOTES。
2. **定稿的一处取值错误（待用户确认）**：§4.1 原写的浅色封面底色 `mix(主色, #282a2e, 45%)` 会把整个空间铺成浅灰，而这正是审查时列出的旧问题。改为底色保持近黑、三团光变淡；明暗判断改用渲染出来的环境亮度，避免白色封面让深色空间里的歌词变成深色字。真源 §4.1 / §4.2 已标注"P1 修正，待用户桌面验收确认"。

**验证**

- `pnpm build` ✔；`pnpm qa` ✔（check-arch 通过）。空闲帧耗时 6.6ms、平移 7.6ms，比 P0 略高，属于新增玻璃滤镜和环境光的开销。
- 真实网易云数据无头自查（`p1-shoot`），以下均成立：
  - 「左转灯」（蓝色封面）取到蓝色环境光，强调色为浅蓝；「如果呢」（白色封面）修正后底色保持深色，`--tint-adapt` 为 0；
  - 播放条 `::before` 的 backdrop-filter 为 `blur(2.25px) url(#nebula-glass-1) saturate(1.65) brightness(1.05)`；
  - 播放键背景透明；hover 下一首无底色、无阴影；
  - 队列弹层背后被正常模糊、文字清楚；
  - 切换到磨砂主题后 `data-glass=frost`；控制台错误 0。

**遗留**

- 待用户桌面端验收，并确认浅色封面的修正。
- §3.7 性能自动降级移到 P4。
- 旧封面模式的去留在 P4 决定。
- 星云卡片的相框和设置窗口的外观仍是旧样式（属于 P2 / P4）。

## #88 — 2026-11-09 — 全局 UI 重构 P0 清障：去全局光晕、焦点卡片清晰、点卡片只播放、调试面板改为开发者工具

**目标**：按 `NEBULA_UI_SYSTEM.md` §13 先清掉污染源，不换新外观。

**改动**

- `src/styles.css`：
  - 删除两条全局 `button / .glass-btn / [role=button]:hover` 光晕规则（外发光 + 内描边），这是"乱发光"的来源。临时保留 `filter: brightness(1.12)` 作兜底，避免没有自己 hover 样式的旧按钮完全失去反馈，P4 删除。
  - 删除播放器 `:has(...)` 把 z-index 提到 10100 的补丁。舞台 `.stage-3d` 本身就是层叠上下文，hover 卡片盖不住播放条，已用实测验证。
  - 卡片滤镜改为 `filter: var(--card-filter, …)`。
  - 新增 `.lyric-probe` 样式。
- `src/lib/fisheye.ts`：新增焦点圈 `FISHEYE_FOCUS_T = 0.32`、`fisheyeFocal`、`fisheyeFilter`。焦点圈内的滤镜是 `none`；模糊曲线从焦点圈边缘起算，整体外移、连续，上限仍为 4px。
- `src/hooks/stage/useStage.ts`、`src/components/MusicCard.tsx`：每帧写入整条 `--card-filter`。一开始用的是 `is-focal` class，发现 React 重新渲染会用过期的计算结果覆盖 className，改成了 CSS 变量。
- `src/hooks/stage/useStage.ts`、`src/App.tsx`：卡片点播不再 `setNowPlayingOpen(true)`；`useStage` 去掉 `setNowPlayingOpen` 参数。二级页仍可从播放条封面进入。
- 新增 `src/components/LyricSourceProbe.tsx`：按用户要求，原右下角的绿色调试面板改为开发者工具。
  - 默认隐藏，`Ctrl+Shift+L` 开关，开关状态记在 localStorage；
  - 位置在左上角，不拦截鼠标；
  - 多了一行"级别：逐字 / 行级（LRC）"。
  - `App.tsx` 里原来的内联面板删除。
- 文档：
  - `NEBULA_UI_SYSTEM.md` §5.5 加开发者工具例外（用户确认），§13 的 P0 行改为实际做法：重复的 `.glass-btn` 合并移到 P4，因为单独合并会改变现有外观；
  - `NOTES.md` 新增"前端样式与舞台渲染"四条踩坑；
  - `ARCHITECTURE.md` 视图区块加 Dev 行；
  - `CONTEXT_SNAPSHOT.md` 同步。

**验证**

- `pnpm build` ✔；`pnpm qa` ✔（check-arch 通过）。
  - 中心卡片模糊 0.00px（之前 0.25），边缘卡片 2.37px（QA 要求 ≥1.5）。
  - 空闲帧耗时 6.8 → 4.6ms，平移帧耗时 13.2 → 5.8ms。
- 真实网易云数据无头验证（`p0-verify`），以下全部为真：
  - 默认不显示调试面板；点卡片不弹二级页；
  - 焦点圈内卡片无滤镜，外圈 26 张都有模糊；
  - hover 音质、下一首的 box-shadow 为 none；
  - hover 底部卡片时，音质弹层仍在最上层；
  - `Ctrl+Shift+L` 能打开面板，刷新后保持，再按一次关闭；控制台错误 0。

**遗留**：待用户桌面端验收（`pnpm build:desktop` + `pnpm desktop`）。

## #87 — 2026-11-09 — 全局 UI 系统 v1.0 冻结：真源切换 + 各文档指向同步

**目标**：用户确认冻结 `NEBULA_UI_SYSTEM.md`，同意 P0 取消"点卡片自动弹旧二级页"，同意删除 main 工作树里的母稿旧副本。

**改动**

- `docs/design/NEBULA_UI_SYSTEM.md`：
  - 状态改为"🔒 已冻结 v1.0"；
  - §10"点卡片自动弹旧二级页"标为已定（点击卡片只播放，从播放条封面进入二级页）；
  - §13 的 P0 去掉"经确认后"；§14 标为已完成。
- `AGENTS.md`：真源清单里的 UI_SPEC 换成 NEBULA_UI_SYSTEM，并写明 UI_SPEC、审查稿、`archive/` 都不是开工依据。hover 规则原文不变（与真源 §6 一致）。
- `docs/design/UI_SPEC.md`：文件头加"已被取代"说明。
- `docs/design/NEBULA_PLAYER_DESIGN_SPEC.md`：§19（材质）、§19.11（hover，播放键不再加圆形底）、§21（液态不再仅限未来）各加一行指向真源的说明，其余正文不动。
- `docs/design/LYRICS_SYSTEM.md` §6：加一行指向真源 §7（字体、字色、强调方式）。
- `docs/meta/HANDOFF.md`：
  - 必读顺序第 6 项改为 NEBULA_UI_SYSTEM；
  - 协作规则第 3 条从"UI 以现有实现为唯一真源"改为"以冻结真源为准，真源没写到的以现有实现为准；样张只用于做决定"；
  - 文档同步规则跟着改。
- `docs/README.md`、`docs/project/PROJECT.md`、`docs/project/NOTES.md`、`docs/meta/CONTEXT_SNAPSHOT.md`：引用和状态同步，下一步改为 P0 清障。
- main 工作树：删除未跟踪的 `docs/design/NEBULA_GLOBAL_UI_MASTER.md`（删除前已比对，与归档正文逐字节一致）。

**验证**

- `pnpm build` + `pnpm qa` 全绿（只改了文档）。

**遗留**

- main 工作树里仍有未提交的路径适配改动（`vite.config.ts`、`scripts/qa.cjs`、`scripts/desktop-play-smoke.mjs`）。它们和 UI 分支 `#83` 已提交的内容相同，将来把 UI 分支合并进 main 前，需要先丢弃 main 里的这几处本地改动，否则合并会被挡住。

## #86 — 2026-11-09 — 全局 UI 系统定稿 v1.0（待冻结）+ GPT 母稿归档

**目标**：样张 A、B、C 都经用户目测通过后，把设计写成执行用的定稿真源（审查流程第 ④ 步）。

**改动**

- 新增 `docs/design/NEBULA_UI_SYSTEM.md`（定稿 v1.0，待用户确认冻结）。全文写具体数值，不写"视情况而定"，内容包括：
  - 与其他文档的关系：取代 UI_SPEC 和 GPT 母稿；播放器母稿保留结构，但材质与 hover 由本文接管；LYRICS_SYSTEM 保留运动逻辑。
  - 产品理念与六条原则。
  - 光学材质系统：一个模型、两个主题（液态为默认，参数取用户选定的中间值）；三个材质档位（G1 主玻璃 / G2 透镜球 / G3 浓玻璃）；亮背景自适应加深；GlassManager 实现约定；性能降级顺序；双背景验收清单。
  - 环境光与取色算法；颜色、字体、几何、动效、层级 token（舞台独立层叠上下文，删除播放器 z-index 补丁）。
  - 全局交互状态语言与发光授权（只允许"正在唱的字"和"正在播放卡片的封面光"发光）。
  - 歌词字体层、星云卡片、各组件外观；尚未定稿的三项、签名时刻、禁止清单、P0–P4 实施批次，以及冻结后要同步的硬性约定。
- GPT 母稿从未跟踪的 `docs/design/NEBULA_GLOBAL_UI_MASTER.md` 移到 `docs/design/archive/NEBULA_GLOBAL_UI_MASTER_GPT.md` 并入库；文件头加了三行归档说明，正文逐字节未改（已比对）。
- 同步：`docs/README.md` 索引、`NEBULA_DESIGN_REVIEW.md`（转为历史记录，并更正"音质标签截断"一条：勘察时的 "stand…" 是测试数据缺少中文标签造成的）、`CONTEXT_SNAPSHOT.md`、`NOTES.md`。

**验证**

- `pnpm build` + `pnpm qa` 全绿（只改了文档）。

**遗留 / 风险**

- 定稿待用户确认冻结；冻结后才改 `AGENTS.md` 真源清单和 UI_SPEC 等文档的指向（定稿 §14）。
- main 工作树里还有一份未跟踪的旧母稿副本（`docs/design/NEBULA_GLOBAL_UI_MASTER.md`），和这次的归档路径不同，不会挡合并；可以删除。
- 打包 Noto Serif SC 大约增加 8MB 安装体积（P3 时实施）。

## #85 — 2026-11-09 — 液态玻璃参数：取「清透」与「均衡」的中间值（样张 v3）

**目标**：用户看完 v2 的四选一后，倾向"介于清透和均衡之间"。由 Claude 取中间值作为液态默认参数，并给出并排确认。

**改动**

- 样张 v3（私有页面 <https://claude.ai/artifact/AhZ4KCpq1J8JXHjfaEaT6H>）：
  - 液态默认值改为中间值：折射 26px · 色散 5% · 散射 2.25px · 亮边 .52 · 着色 10% · 饱和 1.65。
  - 并排对比从四块改为「清透 / 中间值 / 均衡」三块。小画面加高，只保留播放键，保证歌名在玻璃上完整显示。
  - 散射、亮边滑杆步进调细。
- `docs/design/NEBULA_DESIGN_REVIEW.md`：参数表和用户反馈同步更新；`docs/meta/CONTEXT_SNAPSHOT.md`：A 的参数状态和下一步同步更新。

**验证**

- 样张在本地无头 Chrome 自查：1440 / 390 宽度下控制台错误 0、没有横向溢出。
- `pnpm build` + `pnpm qa` 全绿（只改了文档）。

**遗留**：待用户目测确认 v3 的中间值后，进入定稿（第 ④ 步）。

## #84 — 2026-11-09 — 全局 UI 设计审查：诊断文档 + 视觉样张（A 材质 / B 星云 / C 歌词）+ 用户反馈

**目标**

用户决定不直接以 GPT 全局母稿开工，而由 Claude 以独立设计师身份重新审视。本条记录审查流程的第 ①② 步（勘察、诊断 + 样张）和第 ③ 步的反馈。

**勘察（不改代码）**

- 用网易云热歌榜真实数据（40 首，真封面 / 真歌词）注入构建产物，无头 Chrome 拍摄 30+ 张界面与状态截图，加上 2× hover 细节和对照实验（截图只留在临时目录，不交付）。
- 实测定位了几处病根："乱发光"来自 `styles.css:3733 / 4035` 两条全局 `button:hover` 光晕规则；焦点卡片发虚来自景深滤镜（正中卡片也有 `blur(0.66px)`，去掉后明显清晰）；调试面板一直开着（`App.tsx:550`）；点卡片会自动弹出旧二级页（`useStage.ts:374`）。
- 参照：读了 Mineradio 的玻璃文档、网页版，Folia 的仓库和 9 张主题预览，以及 kube.io 的 Liquid Glass 文章。两个参照项目都是 GPL / AGPL，只借思路，不搬代码；克隆的仓库已删除。

**改动（文档）**

- 新增 `docs/design/NEBULA_DESIGN_REVIEW.md`（审查稿 v0.1，非真源）：项目理念与三种状态、现状诊断、参照分析、GPT 母稿逐项处置（保留 / 修改 / 删除）、播放器母稿审查、六条方向原则、一个材质模型两个预设（磨砂 / 液态）的参数表、样张计划与反馈、后续流程（P0 清障先行）。
- `docs/README.md`：索引里补充审查稿说明，并写明 GPT 母稿未入库、不作开工依据。
- `docs/meta/CONTEXT_SNAPSHOT.md`：记录审查流程、进度、样张链接和下一步。
- `docs/meta/USER_PROFILE.md`：新增两条稳定偏好。一条是"设计决策靠看实物"（参数选择给策展候选并排对比 + 推荐，不只给一排滑杆）；另一条是已确认的视觉方向。

**视觉样张**（私有页面 <https://claude.ai/artifact/AhZ4KCpq1J8JXHjfaEaT6H>）

- v1：
  - A 材质：同一条播放条在三种材质间切换（现状 P1 / 磨砂 / 液态），可拖动、可调 6 个光学参数；液态玻璃用 SVG 位移贴图做边缘折射，加 RGB 色散。
  - B 星云：带相框的卡片 vs 无框卡片，加上跟着封面变色的环境光。
  - C 歌词：无衬线粗体 vs 衬线 Display + 单字强调。
- v2：修正 B 区 hover 位移（属于样张 bug，原设计没有这个动作）；A 区新增「恢复默认」和「四选一」（清透 / 均衡 / 浓郁 / 柔雾）并排对比。

**用户反馈**

- A：方向通过（"这就是我要的效果"），参数待定，Claude 推荐「均衡」。
- B：通过。
- C：通过。

**验证**

- `pnpm build` + `pnpm qa` 全绿（只改了文档，代码零变化）。
- 样张在本地无头 Chrome 自查：1440 和 390 宽度下控制台错误 0、没有横向溢出；hover 中心点位移实测为 0。

**遗留**

- A 的参数待用户确认（或采纳推荐）后，进入第 ④ 步写定稿真源。
- `NEBULA_GLOBAL_UI_MASTER.md` 仍未入库。

## #83 — 2026-11-09 — 工作区迁移路径同步（<工作区>/）+ 快照刷新：全局 UI 重构进入设计审查

**目标**

1. 用户把两个工作区从 `~\Documents\Codex\2026-08-10\wo\work\` 迁到 `<工作区>/`（`nebula` = main，`nebula-ui` = UI 分支），构建产物迁到同级 `nebula-outputs`。迁移时的构建 / QA 路径适配一直没有提交，文档里的路径索引也随之失效。
2. 把本窗口用户确认的新阶段固化进交接文档。

**改动**

- 代码（迁移时已在工作区改好，本次提交）：`vite.config.ts` 的 `outDir` 改为 `../nebula-outputs`；`scripts/qa.cjs`、`scripts/desktop-play-smoke.mjs` 的产物路径由写死的绝对路径改为相对仓库的 `../nebula-outputs`，后者头注释同步。
- 路径索引：`AGENTS.md`、`README.md`、`docs/meta/{HANDOFF,USER_PROFILE,CONTEXT_SNAPSHOT}.md`、`docs/project/{PROJECT,NOTES}.md`、`docs/design/PLAYER_IMPL_PLAN.md`（R1-Q2 只改了路径，决策语义不变）改为新目录；QA 脚本的"三处硬编码路径"更正为两处（Chrome、Codex runtime）。CHANGE_LOG 历史条目里的旧路径按约定不动。
- 快照刷新：`CONTEXT_SNAPSHOT` 写入新状态——P1 验收时发现旧 UI 遗留问题严重污染新组件，因此停手；主线改为全局 UI 重构。GPT 母稿 `docs/design/NEBULA_GLOBAL_UI_MASTER.md` 已交付，但**不是真源、未入库**；由 Claude 以独立设计师身份重新审视 / 重新设计，用户确认后再定真源。`NOTES` 的待办同步更新。

**验证**

- UI 工作树：`pnpm build` ✔（产物 `../nebula-outputs/index.html`）、`pnpm qa` ✔（含 check-arch，全部通过，控制台错误 0）。

**遗留 / 风险**

- main 工作树（`本仓库目录`）里有同样未提交的三处路径适配，外加一份未跟踪的母稿副本，本次没动。等将来 branch → main 合并时，需要先清理 main 的这些本地改动，否则合并会被挡住。
- `NEBULA_GLOBAL_UI_MASTER.md` 继续保持未跟踪，等设计审查结论出来后再决定是否入库、以什么身份入库。

## #82 — 2026-10-14 — 交接口径刷新（mimo-hermes 归档表述）+ CHANGE_LOG 条目编号体系

**目标**

1. 消除交接文档中仍指向已删除工作树的过时表述（`AGENTS.md` / `USER_PROFILE.md` 的「`music-nebula-ui Created by mimo-hermes` 不碰」）。
2. 为 CHANGE_LOG 全部条目建立稳定编号，便于跨会话 / 跨 agent 精确引用。

**改动**

- `AGENTS.md` / `docs/meta/USER_PROFILE.md`：分支纪律一条刷新为「旧 mimo-hermes 工作树已于 2026-10-13 删除归档（内容存于远端分支 `ui/nebula-design`，不参与迭代）——勿重建、勿改动」，与 `docs/meta/CONTEXT_SNAPSHOT.md`、CHANGE_LOG 既有记录对齐。
- `docs/project/CHANGE_LOG.md`：全部条目加编号 `#N`——按时间递增（最早 `#1`、最新最大）；本文件为倒序（最新在顶部），编号自上而下递减。编号**跨分支统一**：main 与 UI 分支共用同一编号体系，缺号（main 侧 `#73–#75`）为 UI 分支独有条目（Player P1 三条）占位，branch → main 合并后补齐。头部维护约定同步补编号规则。
- 本条目为编号启用后的第一条：`#82`（两分支同号）。

**验证**

- 两树提交前门禁复跑：main 树 `pnpm build` + `pnpm qa` 全绿；UI 工作树 `pnpm build` + `pnpm qa` 全绿（含 check-arch，控制台错误均为 0）；本次仅文档改动，代码零变化。

**遗留 / 风险**

- 无（main 侧编号空号属设计预留，branch → main 合并后自然补齐）。

## #81 — 2026-10-14 — 本窗口结项收尾：全量验证 + 交接文档固化

**目标**：巨型上下文窗口结项，为跨 agent / 跨模型接手固化上下文，不依赖线程记忆。

**验证（本轮实跑）**

- main：`pnpm build` ✔、`pnpm qa` ✔（含 `check-arch`，全部通过、控制台错误 0）、`pnpm qa:backend` ✔（26 项后端冒烟全绿）。
- UI 工作树：`pnpm build` ✔、`pnpm qa` ✔（全部通过）。
- 卫生检查：两个工作区 `git status` 干净、无未提交改动；无 `debugger` / DEBUG 残留；被跟踪文件无凭证（唯一匹配是源码文件名 `cookieStore.ts`）；`qq-cookie.txt` / `.env` 均未入库；`scripts/` 无临时调试脚本。

**文档固化**

- `docs/meta/CONTEXT_SNAPSHOT.md`：整篇重写「恢复路径 + 当前状态」——工作区拓扑表、远端三分支、预合并基线、Player P1/P2 状态、已废弃项、本窗口小结、产物路径、文档边界。
- `docs/meta/HANDOFF.md`：新增 §2「工作区拓扑与接手流程」（两目录 / 三分支、共享 `.git` 的坑、五步接手流程）；必读顺序加入 `AGENTS.md` 与「UI 分支另有播放器母稿」；§5 环境速查补产物路径、QA 硬编码路径、Windows 长路径与凭证说明。
- `docs/project/NOTES.md`：新增「工作区 / 多工作树」「QA 脚本的本机依赖」两节（共享 `.git`、`worktree repair`、长路径删除、删除前确认远端备份、QA 三处硬编码路径）；待办补「等全局 UI 母稿（唯一阻塞项）」与 README 定稿。
- `docs/project/PROJECT.md`：目录结构补 `docs/`、`AGENTS.md`、`README.md` 与三个验证脚本；命令补 `check:arch` / `qa:live-new` / `qa:qq-live`；新增产物路径与远程仓库说明。
- `docs/meta/USER_PROFILE.md`：新增「收尾 / 交接固定清单」与「跨 agent 跨模型迁移质量优先」两条稳定偏好。

**遗留 / 风险**

- **唯一阻塞**：等用户的全局 UI 底层重构母稿；之后先做全局底层 UI 重构（验收合格），再回到 Player P2–P8。
- **挂起决策**：播放模式循环顺序（现「顺序→单曲→随机」vs 母稿「顺序→随机→单曲」）。
- UI 分支当前是 main 的超集，将来合并零冲突；合并前勿在 main 单方面改 UI 分支同名文档，否则会重新制造分叉。

## #80 — 2026-10-14 — 工作区清理（散落物归档/删除）+ main 文档并入 UI 分支（预合并）

**目标**

1. 清理搁置期留下的散落物，把工作区收敛到两个工作目录。
2. 消除 UI 分支与 main 之间的文档分叉，使将来合并只剩一次干净合并。

**清理项**

- `wo/prototype/dock-prototype-v3.html`（2026-08-16 的旧 Dock 独立原型）→ 归档到 `ui/nebula-design` 分支的 `prototype/dock-prototype-v3.html`（提交 `59ebd9d`，已推送），本地删除；同提交新增 `prototype/README.md`，说明两份原型的来源与"独立原型路线已被否定"。
- `wo/outputs/`（QA / 预览构建产物，628KB）→ 删除（可再生；下次跑 `pnpm qa` 前先 `pnpm build`，本就如此）。
- `music-nebula/qq-cookie.txt`（2026-08-13 的真实 QQ 账号 Cookie；`.gitignore` 已排除，从未入库）→ 删除；需要实账号链路验证时重新导出。
- `music-nebula/.opencode/`（另一 harness 留下的空目录）→ 删除。
- 废弃工作树 `music-nebula-ui Created by mimo-hermes` 已于 2026-10-13 移除，内容保存在 `ui/nebula-design`。

**预合并**

- 将 main 的文档提交并入 `ui/nebula-design-deepseek-codex`（merge，不重写历史）；冲突仅 `docs/project/CHANGE_LOG.md` 一处（双方均在顶部追加条目），按"两条线条目都保留、按日期倒序排列"解决。合并后 UI 分支为 main 的超集。

**结果**

- 预合并完成：合并提交 `dc8d3b2`（实际冲突为 `CHANGE_LOG.md` 与 `CONTEXT_SNAPSHOT.md` 两处，后者按 main 超集版解决）。
- `git merge-tree main ui/nebula-design-deepseek-codex` 预演返回 0 —— **后续 branch → main 合并已无冲突**，只差一次合并动作。

**验证**

- 两个工作区均无未提交改动；`git worktree list` 只剩 `music-nebula`(main) 与 UI 工作树；远端三条分支（`main` / `ui/nebula-design-deepseek-codex` / `ui/nebula-design`）与本地一致；UI 工作树 `pnpm build` 通过。

## #79 — 2026-10-13 — 接管 mimo-hermes 停滞工作窗并推送归档分支

**目标**：另一 agent 的工作窗已废弃，其产物需留档；用户确认后由其接管并推送。

**现状核查（与预期不同，需记录）**

- 该工作树（`music-nebula-ui Created by mimo-hermes`，分支 `ui/nebula-design`）**没有任何本地提交**——HEAD 停在 `f60c82c`，相对 main 的独有提交数为 0；工作树里只有未跟踪文件。
- 未跟踪内容为：`prototype/`（独立 HTML 原型：`index.html` + `css/{tokens,base,bottom-player}.css` + `js/{app,state,mock-data}.js`，约 78KB）与两份设计母稿 `docs/NEBULA_PLAYER_DESIGN_SPEC.md`、`docs/PLAYER_AGENT_BRIEF.md`。
- 两份母稿与 `ui/nebula-design-deepseek-codex` 中已提交的 `docs/design/` 版本**逐字节一致**（SHA256 相同），属重复副本，仅作来源留档。

**改动**

- 在原工作树内提交上述产物（`c6add1c`），推送为远端分支 `origin/ui/nebula-design`（本地已建立跟踪关系）。
- 远端现有三条分支：`main`（主线）、`ui/nebula-design-deepseek-codex`（活跃 UI 分支）、`ui/nebula-design`（本次归档，不参与迭代）。
- 本地 `origin` 地址更新为迁移后的 `https://github.com/violetsnowl/nebula.git`。

**验证**

- `git ls-remote --heads origin` 确认三条分支均在远端；归档提交 `c6add1c` 与本地一致。

**备注**

- `prototype/` 为独立 HTML 原型（即后来被否定的"先做独立原型再搬代码"路线），**不作为实现真源**；播放器实现的真源仍是 `docs/design/` 下三份母稿。若未来要参考其中某些视觉细节，需先与用户确认。

## #78 — 2026-10-13 — UI 分支推送远端备份 + 记录仓库迁移

**目标**：Player P1 与播放器设计母稿此前只存在于本机分支，存在单点丢失风险；用户确认后推送远端备份。

**改动**

- 推送 `ui/nebula-design-deepseek-codex` → `origin/ui/nebula-design-deepseek-codex`（`fed8735`，包含 Player P1 三个提交 + docs 二级分类 / AGENTS.md / 快照刷新三个文档提交）。本地分支已建立跟踪关系；远端仍只有该分支与 `main`，主分支未受影响。
- 记录仓库迁移：远端由 `github.com/a161858970-ux/nebula` 迁移至 `github.com/violetsnowl/nebula`（旧地址自动重定向）；同步更新 `HANDOFF.md` 中的远端地址引用。

**验证**

- `git ls-remote --heads origin` 确认远端存在 `refs/heads/main`（`c4727ea`）与 `refs/heads/ui/nebula-design-deepseek-codex`（`fed8735`）；推送前工作树干净。

**备注**

- 另一 agent 的分支 `ui/nebula-design` 相对 main 无独有提交，未推送；其工作树内仍有未提交文件（属该 agent 职责范围）。

## #77 — 2026-09-13 — 新增项目 GitHub README（开发期版）+ 冷启动预热刷新

**目标**

1. GitHub 仓库此前只有源码、没有项目 README；先补一份开发期展示 README，后续随进度更新，最终版在 CI/CD 阶段定稿。
2. 换模型后按 `docs/meta/CONTEXT_SNAPSHOT.md` 协议完成冷启动预热（全量 docs 精读）。

**改动**

- 新增仓库根 `README.md`：项目定位与理念、当前状态表、功能一览（播放与队列 / 歌词系统 / 内容浏览 / 背景氛围 / 界面设置）、**平台支持矩阵**（登录 / 歌单 / 取链 / 歌词 / 评论 / 歌手页 / 专辑页）、Z0–Z4 界面层级、技术架构与目录结构、快速开始（含 `SPOTIFY_CLIENT_ID`、`pnpm build` 产物在仓库外等注意事项）、质量保障命令、文档索引、已知限制、路线图、免责声明、License 待定。
  - 准确性校正：队列面板与「下一首播放 FIFO」属 UI 分支 P1 成果，README 中标注"开发中、未合入 main"，避免与 main 现状不符。
- `docs/project/NOTES.md`：修正 4 处过时项（酷狗/汽水登录已实现、收藏功能已废弃、播放队列 UI 已完成）。
- `docs/meta/CONTEXT_SNAPSHOT.md`：刷新当前状态（两仓库 HEAD、P1 待复验、P2 目标、挂起决策），新增「模型迭代与连续性」小节记录本次模型更替与冷启动协议。
- 新增仓库根 `AGENTS.md`：Codex 自动加载的上下文恢复入口 + 硬性约定（QA 门禁、冻结文档真源、hover 规范、分支纪律）。

**验证**

- 文档类改动，不涉及构建 / QA；已核对 README 中的命令、路径、平台能力矩阵与代码实现一致（各适配器方法清单、`.gitignore` 已排除 `qq-cookie.txt` / `.env`）。

**备注**

- 播放器重构（Player P1 已实现、P2–P8 待开发）与全局 UI 底层重构均未在本条目范围内；P1 结果在分支 `ui/nebula-design-deepseek-codex`。

## #76 — 2026-08-30 — 文档体系重构：docs 二级分类 + 用户画像/上下文快照

**目标**

1. docs 内 md 增多，按二级目录分类。
2. 补齐长期用户记忆画像与上下文压缩继承机制（此前仅有一次性 HANDOFF，无持续维护机制）。

**改动**

- 分类：`docs/{project,design,meta}` 三个二级目录（入口 `docs/README.md`）；`git mv` 保留历史。
- UI 分支侧：播放器三份母稿（NEBULA_PLAYER_DESIGN_SPEC / PLAYER_AGENT_BRIEF / PLAYER_IMPL_PLAN）归入 `docs/design/`。
- 新增 `docs/meta/USER_PROFILE.md`（用户画像：沟通/工作流/审美/反模式）与 `docs/meta/CONTEXT_SNAPSHOT.md`（当前状态，供新会话最小 token 恢复上下文）。
- 更新 HANDOFF / PROJECT / NOTES 内部引用与代码注释中的 docs 路径；HANDOFF 中的远端地址后续同步为迁移后的仓库地址。
- 维护约定：用户新稳定偏好 → `USER_PROFILE.md`；里程碑 / 会话结束 → 刷新 `CONTEXT_SNAPSHOT.md`。

**验证**

- 全库 grep `docs/` 引用已核对更新；文档 + 注释改动，不涉及构建 / QA。

**遗留**

- CHANGE_LOG 历史条目中的旧路径保持原样（历史记录，不重写）。

## #75 — 2026-08-29 — Player P1 二轮打磨：音质弹窗重设计、模式图标重绘、系统取色、去方框/圆hover、玻璃通透、时间常显

**目标**：按用户桌面端验收反馈的 7 点重做。

**改动**

1. 音质弹窗重设计：与队列弹窗同一套容器/标题样式（`queue-pop-title`），选项 hover 仅文字变亮 + 微右移（无方框）；当前档位用系统取色（`palette.primary`）。
2. 模式图标三件套按参考图重绘（vision 识别）：顺序 = 两箭头围圈（经典 repeat 线条图标）；单曲循环 = 同图 + 居中小数字 1；随机 = 两箭头交叉（经典 shuffle）。统一 18px 线条风格。
3. 队列"正在播放"改为系统取色（封面/背景采样 primary，未采样回退原色）；删除按钮 × hover 由圆形背景改为 × 变亮 + 微微上浮。
4. 歌名/歌手/音质等所有播放器按钮：清除默认焦点方框（`outline:none`），hover 反馈由文字/图标自身呈现。
5. 进度时间：改为**常显**，位于进度线最右端紧贴下方，小字号、绝对定位不占空间、`pointer-events:none`。
6. 玻璃通透度：材料变量调亮（背景 alpha 0.52→0.34、顶部 0.44→0.24、blur 24→28、饱和 160→170%），消除"黑色塑料"感。
7. 所有按键 hover 去圆形背景：改为图标/文字变亮 + 轻微 scale（1.06–1.07），按下仍 0.96 下压；播放键同规则（亮度+scale，无圆）。

**验证**：`tsc` + `pnpm qa` 全绿；DOM 测距确认时间标签与工具按钮无重叠。

## #74 — 2026-08-29 — Player P1 打磨：弹层开关/居中、进度条修复、模式图标三件套、音量悬停连续、播放器高度微调

**目标**：修复用户桌面端验收发现的 6 个问题。

**改动**

1. 音质弹窗：由 CSS hover 弹窗改为**点击开关 + 外部点击/Escape 关闭**（`QualityControl`），从根上解决"常显关不掉"与悬停间隙导致的"音质"标题抽搐。
2. 进度条：`ProgressLine` 指针处理加固——`onLostPointerCapture` 复位拖动态、指针抬起/取消统一收尾，修复"切歌后鼠标悬浮划过就跳转"（拖动态卡死）；点击/拖动 seek 保持。
3. 模式图标三件套：顺序 = 两个围成一圈箭头；单曲循环 = 顺序图标 + 小数字 1；随机 = 箭头交叉（经典播放器图标语义）。
4. 音量：hover 改为 JS 开关 + 160ms 关闭延迟，鼠标从图标移到滑杆不再消失；滑杆支持点击/拖动/滚轮。
5. 音质、播放列表弹窗**水平居中于对应按键**（`translateX(-50%)`），音量弹窗本就居中。
6. 播放器高度微调：上内边距加倍（24px），进度线在「播放器顶边↔封面顶边」之间垂直居中，两段距离相等。

**验证**：`tsc` + `pnpm qa` 全绿（含音质点击开关/切换、音量悬停、seek）。

## #73 — 2026-08-28 — Player P1：Bottom Player 结构重构（分支 ui/nebula-design-deepseek-codex）

**目标**：按 NEBULA_PLAYER_DESIGN_SPEC + PLAYER_AGENT_BRIEF 重做底部播放条（Phase 1），建立 PlayerSurface 单一身份架构。

**改动**

- 新 `src/components/player/`：`PlayerSurface`（compact/expanded 单一 DOM 身份，Phase 2 加入 expanded）、`BottomPlayer`（左 Now Playing / 中 Playback Core / 右 Utility Cluster，视觉权重而非等宽）、`ProgressLine`（极细常显、hover 显示时间）、`VolumeControl`（图标常显 + 滑杆恒在图标上方）、`QueueControl`（常显入口 + 面板：当前项/即将播放、仅即将可移除、点击跳播）、`icons`（统一线性图标）。
- `AudioPlayer`：`insertNext` 改为 FIFO（viaNext 段标记，先添加先播）；新增 `getQueueSnapshot` / `removeUpcoming` / `playQueueItem`。
- `App.tsx`：BottomBar 替换为 PlayerSurface(compact) + BottomPlayer；删除旧 `BottomBar.tsx`。
- `styles.css`：Balanced Frost 材料变量（`--mat-*`，Liquid 未来只换变量）；播放器从「液态玻璃 V2 渐变边框」组移除（禁止常显边框）；工具弹层触发时播放器 z-index 提到 hover 卡片之上（修复弹层被舞台卡片遮挡）。
- `scripts/qa.cjs`：选择器同步到新组件；音量/音质/播放/seek 用例适配。
- 新增 `docs/design/PLAYER_IMPL_PLAN.md`：grill 决策固化 + 8 阶段跟踪。

**验证**：`tsc` + `pnpm qa`（含 check-arch）全绿；音质切换/音量展开/队列逻辑通过自动化用例。

**遗留/待确认**：播放模式循环顺序——文档写 sequential→shuffle→repeat，现有实现为 sequential→repeat-one→random，Phase 1 保持现状，待用户拍板是否改语义。

## #72 — 2026-08-27 — 跨平台歌手/专辑转译路由 + 专辑点播 VIP 路由 + 评论/歌手全曲/详情跳转/头像修复

**目标**

1. 酷狗/汽水/Spotify（及 id 缺失场景）的歌手名、专辑名点击 → 转译路由到网易云/QQ 对应歌手页/专辑页。
2. 专辑内歌曲点播走多平台 VIP 路由，避免无完整播放。
3. 评论：仅网易云可用的现状 → QQ 修复 + 全平台分页「加载更多」；无评论平台不再卡加载中。
4. 歌手页新增「查看全部歌曲」（分页拉全，纯歌曲列表）。
5. 歌曲详情页专辑名可点击跳转专辑页（与专辑策略联动），歌手/专辑 hover 发光。
6. 网易云歌手头像不加载修复。

**改动（后端）**

- `NeteaseAdapter`：
  - `searchAlbums`（type=10 专辑搜索，供专辑转译）；
  - `fetchArtistAllSongs`（artist_songs 分页拉全，实测周杰伦 566 首）；
  - `fetchComments(songId, page)` 分页（`more` 字段判断 hasMore，实测晴天 total 197 万、逐页 20 条）；
  - `fetchArtistInfo` 头像字段修正为 `avatar || img1v1Url || picUrl || cover`（artist_detail 实际返回 avatar/cover）。
- `QqAdapter`：
  - `fetchComments(songmid, page)` 重写：`topid` 需数字 songid（先经 get_song_detail_yqq 解析），cmd=6 热门 / cmd=8 全部分页（25/页），字段映射修正（rootcommentnick/praisenum）；
  - `fetchArtistAllSongs`（GetSingerSongList 单页上限 30，按 totalNum 分页拉全，实测周杰伦 1013 首）。
- `LyricService`：`resolveArtistByName`（网易云+QQ 搜歌手，标题相似度取最佳）、`resolveAlbumByTitle`（网易云搜专辑 + 歌手名双重校验，歌手不一致降权）、`fetchArtistAllSongs`、`fetchComments` 透传 page。
- `types.ts`：`CommentResult` 加 `latestTotal/hasMoreLatest`；`PlatformAdapter` 加 `searchAlbums/fetchArtistAllSongs`，`fetchComments` 支持 page；`AlbumSummary` 加可选 `artist`。
- IPC/preload：`nebula:comments` 支持 page；新增 `artist-songs-all`、`resolve-artist-by-name`、`resolve-album-by-title`。

**改动（前端）**

- `useOverlays`：`openArtistFromChip`/`openArtistByName`/`openAlbum` 全部接入名字转译路由（netease/qq 带 id 直开，其他平台按名搜索，未命中 toast 提示）。
- `InfoModals`：
  - `CommentsPanel`：null 结果显示「该平台暂无评论」（不再无限加载中）；分页加载更多 + 总数显示；
  - `SongDetailPanel`：详情缺失时用曲目本身兜底渲染（歌手/专辑仍可点，走名字路由）；专辑名可点击跳专辑页；
  - `ArtistPanel`：歌曲区新增「查看全部」→ 全量歌曲纯列表视图（返回按钮回歌手主页）。
- `styles.css`：专辑名/「查看全部」hover 发光、评论加载更多按钮、返回按钮、区块标题行。
- 新增 `scripts/live-check-new.mjs`（`pnpm qa:live-new`）：12 项在线链路验证全绿。

**验证**

- `tsc`、`qa:backend`（26/26）、前端 `qa` 全绿；`pnpm qa:live-new` 12/12（专辑搜索/歌手全曲/评论分页/头像/双平台名字转译）。

**遗留**

- 酷狗/汽水/Spotify 评论接口未实现（显示「该平台暂无评论」，不再卡加载）；如需可后续按平台接入。
- Spotify 歌手接口仍未实现；其歌曲详情/专辑点击均走名字转译路由。

## #71 — 2026-08-27 — 黑屏修复 + QQ 专辑接口攻破（legacy fcg_v8_album_info_cp.fcg）

**目标**

1. 点击歌手页专辑后全软件黑屏、无法操作。
2. 攻破 QQ 专辑详情最新可用接口，补齐 QQ 专辑歌曲列表。

**黑屏根因**

- `electron/preload.cjs` 漏暴露 `albumDetail` IPC（`nebula:album-detail` 已在主进程注册），渲染进程 `window.nebulaAPI.albumDetail` 为 undefined → 点击专辑调用抛错 → React 无错误边界 → 整页黑屏。

**改动**

- `preload.cjs`：补 `albumDetail(platform, albumId)` 暴露。
- `InfoModals.tsx`：`AlbumPanel` 增加 `!window.nebulaAPI?.albumDetail` 防御降级；失败提示改为通用文案（不再特指 QQ）。
- `QqAdapter.fetchAlbumDetail`：攻破 legacy `c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg?albummid=...`（需 `platform=yqq.json&needNewCode=1&g_tk=5381`），返回基本信息 + 完整曲目列表（字段与 `mapQQTrack` 直接兼容）。
  - 排查过程：新版 musicu 专辑模块（AlbumInfoServer/AlbumDetailServer/AlbumListServer/AlbumSongListServer × GetAlbumDetail/GetAlbumInfo/GetAlbumSongList + 各参数形态）全部失败（104400/40000/500003）；网页端无头抓包停在「加载中」不发专辑请求；最终 legacy v8 fcg 接口可用（此前 1101 系参数不全：缺 `platform`/`g_tk`）。
- `types.ts`：`fetchAlbumDetail` 注释更新（netease/spotify/qq 已实现；kugou/qishui 未接入返回 null）。

**验证**

- 实测 QQ 专辑 `000MkMni19ClKG`（叶惠美）返回 11 首完整曲目；`tsc`、`qa:backend`（26/26）、前端 `qa` 全绿。

**遗留**

- 酷狗/汽水专辑详情仍未接入（返回 null → 前端提示不可用）。是否将其他平台专辑点击路由到网易云/QQ 专辑（标题+歌手双重校验），待用户拍板。

## #70 — 2026-08-27 — 歌手页专辑详情：重叠修复 + 专辑可点击进入/点播

**目标**

1. 歌手页专辑区「专辑名与发行日期」重叠。
2. 专辑区从纯显示升级为可点击：进入专辑详情（信息 + 歌曲列表 + 点播）。

**改动**

- `styles.css`：`.ar-album-meta` 补 flex column（此前无定义导致 span 并排/重叠）；`.ar-album` 按钮化（reset + hover 上浮）。
- 后端：`PlatformAdapter.fetchAlbumDetail` + `AlbumDetail` 类型；网易云（`/api/v1/album/{id}`）、Spotify（官方 `/albums/{id}` + `/tracks`）实现；QQ 专辑 musicu 模块（AlbumInfoServer/AlbumDetailServer/AlbumListServer × GetAlbumDetail/GetAlbumInfo/GetAlbumSongList 共 8 组合）均返回 104400/500003/40000/para error，暂返回 null 降级；IPC `nebula:album-detail` + `LyricService.fetchAlbumDetail`。
- 前端：`InfoModals` 新增 `AlbumPanel`（信息 + 歌曲列表 + 点播走歌手页同款链路）；`ArtistPanel` 专辑卡片可点击；`useOverlays.openAlbum`；OverlayStack/App 接线。

**验证**

- 实测网易云 `/api/v1/album/32311` 返回专辑+9 首；Spotify 官方接口；QQ 接口确认不可用。tsc / qa:backend（26/26）/ 前端 qa 全绿。

**遗留**

- QQ 专辑详情接口暂不可用（前端显示专辑信息 + 提示）；若要支持 QQ 专辑歌曲，需逆向其新版专辑接口（另行排期）。

## #69 — 2026-08-26 — 酷狗大歌单卡死真正根因：千行 DOM 同步渲染 → content-visibility 优化

**目标**

此前误判为渲染逻辑问题并加了增量渲染；用户反馈其它平台 1000+ 首全量渲染正常、仅酷狗 1370 首卡死，且要求恢复全量列表体验。用真实酷狗 1370 首数据在 Playwright 复现并定位。

**排查与结论**

- 真实数据校验：1370 首无重复 id/坏时长/异常字段，封面 1347 个在快速 CDN（imge.kugou.com）；后端拉取 2s 正常。
- Playwright 复现：全量渲染 1370 行在无头环境 3s 内完成、主线程恢复 8ms——但渲染期间 React 同步 commit 阻塞主线程；用户真实环境（GPU + 千张封面解码）阻塞放大，酷狗 1370 首越过 Windows 5s「未响应」阈值，而其它平台 1000-1100 首在临界以下。
- **根因：浏览器对千行 DOM 的同步布局/绘制，非数据或渲染逻辑问题。**

**修复**

- `styles.css`：`.pl-song` 加 `content-visibility: auto; contain-intrinsic-size: auto 44px`——DOM 全量保留（滚动条/查找/体验不变），浏览器只渲染视口内行、滚动按需渲染。
- 回滚增量渲染，恢复全量列表。
- 实测：1370 行渲染 42ms（此前秒级阻塞）、主线程 rAF 27ms。

**验证**

- tsc / build / 前端 qa 全绿；Playwright 复现脚本（真实 1370 首）渲染 42ms。

## #68 — 2026-08-26 — 酷狗大歌单导入卡死修复 + 兜底候选防翻唱保护

**目标**

1. 酷狗歌单（可达 1300+ 首）点击导入后 Electron 无响应——根因是 PlaylistDock 展开歌曲列表时一次性渲染全部歌曲行，渲染进程主线程阻塞。
2. 兜底搜索可能命中翻唱/Remix：无严格对照保护。

**改动**

- `PlaylistDock.tsx`：歌曲列表改为增量渲染（默认 60 行，滚动到底每次 +120），`songs` 变化自动重置；大歌单不再卡死。
- `SongResolver`：新增 `filterCandidate` 防翻唱保护——标题归一化完全相等优先；时长差 >8s 且 >10% 直接剔除；时长 ≤2s 视为严格匹配；歌手包含校验加分；候选排序按（精确命中 > 歌手+时长命中 > 相似）再按分数。

**验证**

- tsc / build / qa:backend（26/26）/ 前端 qa 全绿；酷狗歌单列表与详情接口实测（7 歌单 / 313ms）。

**遗留**

- 酷狗「收藏型歌单」（`collection_*` id）H5 分页拉取为空后回退 mobile 也失败——属正常报错路径；若用户常用收藏歌单可后续补专用接口。

## #67 — 2026-08-25 — 汽水取链战略调整：放弃直取，多平台 VIP 路由兜底

**目标**

track_v2 空响应经系统性排查（Node/浏览器/签名/acrawler/msToken/多域名/换出口 IP）确认无法在当前环境取得汽水音源；汽水仅保留歌单导入/识别能力，播放全部路由到其它平台，并按用户已登录账号的 VIP 状态自动择优。

**改动**

- 新增 `src/main/services/platformRouter.ts`：`createFallbackPriorityProvider`——按各平台 `getAccount()` 的 SVIP/VIP/已登录状态排序兜底平台（qishui 默认排除），60 秒缓存。
- `SongResolver`：可注入 fallback 路由（`setFallbackTargets`）；`resolveFallback` 改为按路由顺序遍历（含 QQ/Spotify 等全部平台），VIP/SVIP 平台按用户请求音质取链、免费/未登录平台用默认音质提高可用性；无注入时保持旧固定顺序（netease → kugou）。
- `electron/main.cjs`：loginAdapters 就绪后注入 `createFallbackPriorityProvider(loginAdapters)`。

**验证**

- tsc / qa:backend（26/26）全绿。

**遗留与风险**

- 各平台 VIP 上报质量不一：酷狗 `getAccount` 目前硬编码 isVip:false（probeVip 在 adapter 内），后续可把 VIP 状态接入路由；网易云/QQ 若 getAccount 未上报 VIP 需补。
- 汽水 `#auth=` 解密、x-bogus 逆向等不再排期（取链放弃）；若未来汽水开放或网络环境变化可重新评估。

## #66 — 2026-08-25 — 汽水取链排查结论（IP 风控）+ 自定义封面兜底

**目标**

1. track_v2 持续空响应（HTTP 200 空 body）——系统性排查客户端侧全部因素。
2. 用户自定义封面 / 「抖音收藏的音乐」歌单封面空白。

**排查结论（track_v2）**

- 已排除：Node 直连、真实浏览器（Electron 渲染进程 + session 种 cookie）、BDMS `a_bogus` 签名（paths 扩展 `/luna/pc` 后签名 URL 正常但响应仍空）、acrawler 全套风控 cookie（`__ac_nonce/__ac_signature/ttwid/s_v_web_id`，douyin.com 导航生成后种入 qishui 会话）、msToken query、多 API base（api5-lq）、POST/GET、版本/UA 变体。
- 结论：**服务端对取链接口按网络出口 IP 风控**（me/playlist/detail 等非敏感接口放行）。Mineradio 依赖同一接口，同环境下同样失败。
- 建议用户换网络出口（手机热点等）复测确认；现状由 SongResolver 跨平台兜底（QQ/网易云）维持播放。

**封面兜底**

- 用户上传图（`tos-cn-i-` 前缀 uri）无法无签名拼接（403/400），默认封面（`tos-cn-v-`）正常。
- `qishuiCoverUrl` 对 `tos-cn-i-` 视为不可用；歌单列表对封面无效的歌单异步拉详情取第一首歌封面（≤8 个）；歌单详情页同样 fallback。

**验证**

- curl 实测：默认封面拼接 200 image/jpeg；自定义封面各域名/模板组合 403/400。tsc / qa:backend 全绿。

**遗留**

- 若换网络后 track_v2 可通，需把取链/歌词的 track_v2 路径继续完善（player_info_url 二次请求 + `#auth=` 解密为待办）。

## #65 — 2026-08-25 — 汽水登录成功 + 昵称/歌单数据映射修复

**目标**

登录链路已通（无二次验证直接成功，14 个凭证字段落盘），但账号昵称为空、歌单显示零首。用真实登录 cookie 直连接口核对数据结构后修复映射。

**改动**

- `qishuiLogin.ts`：`fetchMeInfo` 改为解析实测结构 `my_info.nickname / my_info.larger_avatar_url.urls[0]`；`getAccount` 用 `my_info.id` 作为 userId（cookie 无 uid_v2/uid 时不再返回空昵称）。
- `qishuiAdapter.ts`：
  - `fetchMyPlaylists` 改用实测可用的 `/luna/pc/me/playlist`（顶层 `playlists`），字段 `title / url_cover.urls[0] / count_tracks`；收藏歌单兜底同步兼容。
  - `fetchPlaylist` 改为顶层 `playlist` + `media_resources[].entity.track_wrapper.track` 映射（此前解析 `data.playlist.tracks` 恒为空）。
  - `mapTrack` 适配真实歌曲结构（artists[].name / album.url_cover.urls / duration 毫秒兼容）。

**验证**

- 真实 cookie 直连：`/luna/pc/me` 返回 `my_info`（昵称 Violet Snow）；`/luna/pc/me/playlist` 返回 3 个歌单（含"我喜欢的音乐"54 首）；playlist/detail 返回 `media_resources`。tsc / qa:backend 全绿。

**遗留与风险**

- `track_v2` 与 `search/track` 在当前网络/账号下返回 HTTP 200 空 body（Mineradio 同参数亦如此，疑似账号权限或风控）；取链与搜索待专项排查（搜索暂走 volcengine 公开兜底）。
- 播放音源待接入（`#auth=` 加密流解密为已确认待办，方案 C）。

## #64 — 2026-08-25 — 汽水登录第四轮回修：mcs 埋点 TLS 指纹风控绕过

**目标**

验证窗口已能渲染官方 UI，但组件初始化时对 `mcs.zijieapi.com`（抖音埋点，`aid=1661`）的请求在 Chromium 内 SSL 握手失败（`net_error -100`，curl / Node 均正常），组件回调 `mulit_verify_exist`。

**改动**

- `qishuiLogin.ts`：本地资源服务器新增 `/mcs-proxy` 端点——接收 mcs 请求体，用 **Node TLS 栈**转发到真实 `mcs.zijieapi.com` 并原样返回（状态码/响应头/体）。
- `security_host.html`：`fetch` 与 `XMLHttpRequest` 双重写——URL 含 `mcs.zijieapi.com` 时改发本地 `/mcs-proxy`（同源，保留方法/头/体），验证组件加载前生效。

**验证**

- pnpm exec tsc --noEmit / build:main 通过；curl 与 Node https 实测 `mcs.zijieapi.com/webid` 返回 HTTP 200（确认 Node 转发链路可用）。

**遗留与风险**

- 若验证组件还依赖其它被风控的域名，需按同样模式扩展；`mulit_verify_exist` 若仍出现，下一步排查服务端残留验证会话。

## #63 — 2026-08-25 — 汽水登录第三轮回修：2046 二次验证组件修复

**目标**

实测已能走到扫码确认，但手机确认后触发 2046 二次验证时窗口一闪即关，日志报 `官方二次验证组件未导出 ucWebSecondVerify`。

**改动**

- `qishui-sign-engine/` 补齐 Mineradio 同源资源：`react.js`、`react-dom.js`、`bdms.js`；`security_host.html` 整体替换为 Mineradio 完整版（挂载 `ucSecondVerifyReact/Dom`、`expandVerifyCenterDecision`（verify_center 先调 `pack_verify_ways_data` 展开决策）、`event_params`/`verify_reason`/`verify_scene`、`reportAppLog`、增强浏览器指纹、mfa-status 提示）。
- `qishuiLogin.ts`：官方 BDMS URL（`lf-headquarters-speed.../bdms.js`）重定向到本地资源；`waitForBdms` 对齐 Mineradio（校验 `bdmsVersion` 存在）；本地资源服务加 `Cache-Control: no-store`。

**验证**

- pnpm exec tsc --noEmit / build:main 通过；待用户实测完成二次验证。

**遗留与风险**

- 二次验证窗口为隐藏签名窗口 show() 而来（与二维码窗口分离）；若仍失败，检查 `decision.url` 是否有效（已含 expandVerifyCenterDecision 兜底）。

## #62 — 2026-08-25 — 汽水登录第二轮回修：对齐 Mineradio 官方扫码流程

**目标**

实测日志显示手机确认后 PC 一直停在 `scanned`，随后 `error_code 2156`（真实语义为"系统繁忙，请重启应用或刷新页面后重试"，并非此前注释理解的"token 已消费"）。对照 Mineradio `qishui-auth-v6.js` 发现四类确定性差异，全部对齐修复。

**改动（src/main/login/qishuiLogin.ts）**

- 扫码 URL：`client_id=<deviceId>` → `os=Windows&computer_name=<主机名>`（手机确认回绑 PC 会话的关键参数）。
- 版本对齐：`APP_VERSION 3.3.0 → 3.5.2`；UA `SodaMusic/3.1.0 → 3.2.1`（服务端对版本敏感，裸探测曾返回 4031"版本过低"）。
- CORS 放行：`onHeadersReceived` 注入 `Access-Control-Allow-Origin/Credentials/Expose-Headers`（跨域 XHR 的 Set-Cookie 才能写入 session，解决 `capturedFields` 一直为空的问题）；与 Set-Cookie 捕获合并为单一 handler。
- 设备身份格式对齐 Mineradio：`deviceId` 16 位数字、`installId` 15 位数字、`verifyPortraitId = UUID + '.login'`、`computerName = os.hostname()`。
- 诊断：签名后 msToken 与本地不一致时打警告（SDK 篡改场景尽早暴露）。

**验证**

- pnpm exec tsc --noEmit / qa:backend（26/26）通过；待用户实测扫码确认。

**遗留与风险**

- 若仍 2156，下一步排查：check_qrconnect 请求是否带上 csrf（CORS 修复后应能写入）、msToken 有效性、以及 2046 二次验证的 biz_params 合并（Mineradio 有，我们暂未做）。

## #61 — 2026-08-25 — 汽水音乐登录链路修复 + 酷狗修复系列补录

**目标**

1. 补录 2026-08-20 至 08-22 期间酷狗后端 11 个修复提交（上一阶段未同步本日志）。
2. 汽水音乐登录半成品接入（签名引擎 + 扫码 + 适配器 + 前端入口）。
3. 修复"登录显示成功但无账号/歌单、重开变未登录"问题。

**补录：酷狗修复系列（b6ddb25..ef63215）**

- 登录检测与 cookie 导入引导、双通道检测、cookie 字段名对齐（`KugooID`/`t`/`UserName`）、`spread` 实例丢失 `getAccount` 回归、扫码登录回归、请求方式对齐 mineradio 酷狗 H5 网关、登录持久化修复；`ef63215` 收尾，酷狗后端完整打通（阶段 0-2）。

**汽水登录链路（工作区半成品，本次一并提交）**

- `src/main/login/qishuiLogin.ts`：签名引擎登录（本地 HTTP server 托管 BDMS SDK `sdk-glue.js` + `security_host.html`；msToken + 浏览器指纹 + `a_bogus` 签名验证；getQrCode / checkQrConnect / 2046 二次验证 / cookie 持久化）。
- `src/main/login/qishui-sign-engine/`：BDMS 签名引擎资源（sdk-glue.js / security_seed.html / security_host.html）。
- `src/main/adapters/qishuiAdapter.ts`：PC 搜索 + volcengine 公开兜底、歌单详情/我的歌单（创建+收藏）、track_v2 取链（多音质）、歌词三源（SEO / track_v2 / volcengine）。
- IPC `nebula:login:qishui:window`、preload `qishuiLoginWindow`、electron `createQishuiLoginWindow`（扫码窗口 + 轮询）、AccountDock `QishuiLogin` 组件、`createQishuiLoginAdapter` 替换占位符。

**本次修复（登录成功但无账号/歌单、重开未登录）**

- 成功判定单一真源：`checkQrConnect` 内部判定并持久化后置 `_loginOk`，electron 轮询只认该标志（此前两端判定不一致，可能"界面成功但未持久化"）。
- `error_code 2156`（token 已消费）不再裸判成功：必须同时拿到会话凭证（body `session_cookie` 或捕获的 Set-Cookie）才算成功，避免中间态误报。
- `request()` 补捕获 XHR 响应头 Set-Cookie（onHeadersReceived 可能因 URL 模式漏匹配），双保险并入 `capturedCookies`。
- `persistSessionCookies` 增加 envelope 深层字段扫描（凭证可能在 data 其它字段）、收集后清空拦截缓存；authSession 收集过滤放宽为"会话凭证类"（csrf/anonymous/reg-store 排除）。
- `getAccount` 字段扩展：`uid_v2 / sessionid / uid / sid_guard（取 \`|\` 前）/ uid_tt`。
- 日志增强：轮询返回、envelope 结构、Set-Cookie 捕获、authSession 字段、判定依据均打印，便于实测定位。

**验证**

- pnpm exec tsc --noEmit / build:main / qa:backend（26/26）/ qa 全绿。

**遗留与风险**

- 登录凭证的真实下发字段需实测扫码确认（日志已备）；若成功响应凭证在其它位置，依日志继续调整。

## #60 — 2026-08-20 — 阶段 2：酷狗登录 + 用户歌单

**目标**

1. 酷狗 Electron BrowserWindow 网页登录 + cookie 自动提取。
2. 酷狗用户歌单获取（get_all_list + get_list_all_file）。
3. 前端 AccountDock 支持酷狗登录入口。

**改动**

- src/main/login/kugouLogin.ts（新建）：KugouLogin 类，getAccount 从 cookie 提取登录态。
- src/main/login/index.ts：LoginAdapter kind 增加 window；createKugouLoginAdapter 替换占位符。
- electron/main.cjs：createKugouLoginWindow（BrowserWindow + partition 轮询 + warmup 导航）。
- src/main/ipc.ts：nebula:login:kugou-window IPC handler + kugou-playlists/playlist-tracks。
- src/lib/playlist/ipcClient.ts：kugouLoginWindow 类型 + 实现。
- src/components/AccountDock.tsx：KugouLogin 组件（官方登录页 + 粘贴 Cookie）。
- src/main/adapters/kugouAdapter.ts：fetchMyPlaylists + fetchPlaylistTracks（H5 签名 + gateway API）。

**验证**

- pnpm build（tsc + vite）通过。
- pnpm qa:backend 全部通过（24/24）。


## #59 — 2026-08-20 — 阶段 1：酷狗四路取链 + VIP 探测

**目标**

1. 酷狗取链从单一 web getdata 升级为四路（H5 -> Mobile -> Web -> Gateway）质量链回退。
2. VIP 探测（登录后缓存 5 分钟），驱动音质选项和取链决策。
3. PlatformAdapter.fetchSongUrl 签名扩展 extra 参数，SongResolver 自动传递 Track.extra。

**改动**

- src/main/types.ts：PlatformAdapter.fetchSongUrl 增加可选 extra 参数。
- src/main/adapters/mappers.ts：mapKugouTrack 增加 hqHash/sqHash/resHash/mixSongId/privilege 到 extra。
- src/main/services/songResolver.ts：调用 fetchSongUrl 时传递 track.extra。
- src/main/adapters/kugouAdapter.ts：全面重写
  - 构造函数接受 CookieStore；
  - probeVip()：调用 vip.kugou.com/recharge/roleinfo，缓存 5 分钟；
  - fetchSongUrl：外层 hash 质量链（Res->SQ->HQ->File）+ 内层四路（H5->Mobile->Web->Gateway）；
  - H5/Gateway 需登录（userid+token），Mobile 免登录，Web 不强制；
  - 结果按 userid+token+hash 分桶缓存（10 分钟 TTL）；
  - listQualities() 根据 VIP 状态动态返回可用品质。
- src/main/adapters/index.ts：KugouAdapter 构造传入 cookies。
- 其他适配器（netease/qq/spotify/qishui）：fetchSongUrl 签名同步更新（no-op）。

**验证**

- pnpm build（tsc + vite）通过。
- pnpm qa:backend 全部通过（24/24）。


## #58 — 2026-08-20 — 阶段 0：酷狗歌词链升级 + 汽水适配器骨架

**目标**

1. 酷狗歌词链从 krc.php 升级为 krcs 双接口（search -> download），支持逐字 LRC。
2. 新增汽水音乐适配器骨架，实现免登录歌词（SEO + volcengine 双源兜底）。
3. Platform 类型扩展 'qishui'，前端已有平台元数据预留。

**改动**

- src/main/types.ts：Platform 增加 'qishui'。
- src/main/http.ts：PLATFORM_HEADERS 增加 qishui（Referer + LunaPC UA）。
- src/main/adapters/kugouAdapter.ts：fetchLyric 改为 krcs 双接口为主、krc.php 为兜底，支持 base64 content 解码。
- src/main/adapters/qishuiAdapter.ts（新建）：骨架适配器，fetchLyric 实现 SEO seo_track + volcengine 两源兜底。
- src/main/adapters/index.ts：注册 QishuiAdapter，resolveAdapterByUrl 增加 qishui/douyin URL 识别。
- src/main/services/lyricService.ts：fallbackLyric 增加 qishui 源。
- src/main/login/index.ts：更新酷狗/汽水登录占位说明。
- scripts/kugou-krcs-verify.mjs（新建）：酷狗 krcs + 汽水 SEO/volcengine 歌词验证脚本。

**验证**

- pnpm build（tsc + vite）通过。


## #57 — 2026-08-19 — seek 歌词消失修复 + 英文歌词空格丢失修复

**目标**

1. 修复 seek（拖动进度条）后部分歌词行永久消失的 bug。
2. 修复 YRC/QRC 英文歌词偶尔变成无空格连续字母（如 wearetheworld）的 bug。

**改动**

1. **Bug1 - consumedRef seek 清理**（src/components/LyricsLayer.tsx）：
   - 原逻辑仅在回退 >1.5s 时清空 consumedRef，导致小幅 seek 后已飞出的句无法重新入场。
   - 新逻辑：任意方向 seek >200ms 即清除时间戳在新位置之后的 consumed 条目；回退 >1.5s 仍做完全清空。
   - 向前 seek 时不受影响（未来句本就不会在 consumed 中）。

2. **Bug2 - 英文歌词空格对齐**（src/lib/lyrics.ts + src/hooks/lyrics/useLyrics.ts）：
   - 新增 alignWordsToText()：在 mergeWordLyrics 之后调用，逐行检查 YRC word 拼接文本与 LRC text 是否一致（忽略空格）。
   - 不一致时（如 word 被拼为连续字符串而 LRC text 含空格），按 LRC text 的空格位置拆分 words，并按字符比例分配 YRC 时间戳。
   - 仅在拼接一致但空格位置不同时生效，CJK 逐字和正常 Latin 分词不受影响。
   - 架构预留：函数为纯转换层，后续新增歌词来源（酷狗/汽水/Spotify 等）只需在 mergeWordLyrics 后继续调用即可。

**验证**

- pnpm build（tsc + vite）通过。


## #56 — 2026-08-19 — float 模式 LRC 伪逐字拆分

**目标**

float 模式 + LRC 行级歌词时，上浮发光特效整行一起变、看不出逐字推进。修复后 float 模式为 LRC 行生成伪逐字拆分，sweep 模式和 YRC/QRC 完全不受影响。

**改动**

- `src/components/LyricsLayer.tsx`：
  - 新增 `pseudoWordsMap`（useMemo），仅 `highlightStyle === 'float'` 时生成；sweep 模式返回空 Map → 走原有 whole-line 回退路径，行为零变化。
  - 分词策略：CJK 逐字、Latin 按空格分词（空格不作独立 token），行时长由下一行 timeMs 差值推算。
  - 渲染区根据 `pseudoWordsMap` 决定创建逐字 span 或整行 span。
  - 动画帧 per-word 路径优先取 `line.words`（真实 YRC/QRC），其次取 `pseudoWordsMap`（伪逐字），`--wp`/`--feather` 逻辑不变。

**验证**

- `pnpm build`（tsc + vite）通过。
- `pnpm check:arch` 通过。
- `pnpm qa:backend` 全部通过。
- 四种组合行为：sweep+LRC / sweep+YRC / float+LRC / float+YRC 互不影响。


## #55 — 2026-08-19 — 迁移交接文档：HANDOFF + LYRICS_SYSTEM + 待办更新

**目标**

为跨模型 / 跨 agent harness 接手做准备：把散落在会话上下文中的协作偏好、歌词系统设计参数、已废弃决策沉淀为可独立交接的文档。

**改动**

- 新增 `docs/HANDOFF.md`：新接手者必读顺序、与用户协作的基本规则（重大改动先沟通 / 行为零变化 / UI 以现有实现为唯一真源 / git 提交+推送 / 不输出截图 png / 文档同步约定）、产品原则与当前状态速览。
- 新增 `docs/LYRICS_SYSTEM.md`：Z1 三身份带状系统设计规格（空间带参数、生命周期、逐字高亮、赋色层级、安全区与朝向、已废弃决策）；参数与 `LyricsLayer.tsx` 常量核对一致。
- `docs/NOTES.md`：勾掉已完成待办（歌词面板上下分区、左右 Dock 重构），新增液态玻璃主题待办；**明确废弃 Z1 大字号左→右长句提前入场方案（旧第 9/10 点，用户确认不需要）**，不再排期。
- `docs/PROJECT.md`：文档体系引用加入 HANDOFF / LYRICS_SYSTEM。

**验证**

- 纯文档改动，无代码构建；文档与代码常量交叉核对（LyricsLayer.tsx 的 MARGIN/MAIN_Y/NEXT_MAG/NEXTNEXT_MAG/X_OFF/VERTICAL_P/入场/离场参数）。

**遗留与风险**

- HANDOFF.md 中的协作规则为用户原话归纳，若后续协作方式变化需同步更新；歌词规格中"已废弃"条目请勿重新实现。

## #54 — 2026-08-18 — 架构收敛第 9 步收尾：StageCanvas 区块化

**改动**

- 新增 `src/components/StageCanvas.tsx`（Z2 区块）：stage-3d + 卡片虚拟化渲染收纯 props（memo 化），同层区块互不依赖。
- App.tsx：597 → 587 行，stage-3d JSX 收敛为 `<StageCanvas />` 组合接线。

**验证**

- pnpm build / check:arch / qa 全绿（虚拟化 / 拖拽 / 悬浮 / 导入链路不变）。

## #53 — 2026-08-18 — 架构收敛第 9 步：useStage（舞台领域收尾）

**改动**

- 新增 `src/hooks/stage/useStage.ts`：收敛 hoveredId / visibleIds / failedIds / likedIds / importing、卡片注册（registerEl + glassGlow）、悬浮态（右键菜单防抢占）、PanController 生命周期 + `__nebula` 调试口、虚拟化渲染数据（cards/metrics/effectiveCards/spatial）、渐进揭示（beginImport/resetImportState）、卡片点播、回到中心、喜欢切换、会话记忆恢复。
- 新增 `src/lib/stage.ts`（FrameBus + CULL_BUFFER 下沉，LyricsLayer 改为从 lib 取类型）与 `src/lib/preferences.ts`（preferredQuality 下沉，App 与 useStage 共用）。
- App.tsx：906 → 597 行；删除全部 stage 状态/refs/派生 memo/回调/effect，改为 `useStage({...})` 组合接线；searchCluster 与 useStage 共享 controllerRef/metricsRef/effectiveCardsRef（App 声明，useStage 渲染时写入）。
- useStage 只依赖 lib（audioPlayer / LibraryService / 布局 / 空间索引 / 搜索 / 玻璃发光），不依赖其他 hook；高频播放状态经 `currentSongId` 参数注入，避免跨领域 import。

**验证**

- pnpm build / check:arch / qa 全绿（虚拟化、拖拽、滚轮、渐进导入、卡片点播、失败置灰、音质菜单、本地导入全部通过）。

**遗留与风险**

- useStage 是大领域（Q6 确认后期可再拆：虚拟化 / 揭示 / 交互），目前保持单 hook 收敛。

## #52 — 2026-08-18 — 架构收敛第 8 步：三 Context 落地 + 区块化 + 叶子高频订阅

**改动**

- 新增 `src/hooks/playback/PlaybackContext.tsx`：`PlaybackProvider` 订阅 audioPlayer 单例，`same()` 引用对比只广播低频字段（song/playing/mode/quality/loading/failed/error/qualities），不含 currentTime/duration；挂载于 `main.tsx`（App 自身也消费，Provider 必须在 App 之上）。
- 新增 `src/hooks/interfaceSettings/InterfaceSettingsContext.tsx` 与 `src/hooks/background/VisualAtmosphereContext.tsx`：值由 App 组合层 `useMemo` 生成并下传。
- `LyricsLayer`：删 props（currentTime/playing/settings），内部 `useAudioPlayer()` 叶子订阅 + 两个 context；自行从 custom/atmosphere 推导色板并写 `--lyric-*` 变量（原 App「歌词配色桥」effect 移除，`--cover-*` 变量本就无消费方）。
- `NowPlayingPanel` / `OverlayStack`：删 song/playing/loading/currentTime/duration props，NowPlayingPanel 内部叶子订阅。
- `check-arch.mjs`：修 resolveTarget 扩展名解析（此前 BLOCKS 规则对无扩展名导入失效）；BLOCKS 移除 NowPlayingPanel/InfoModals（它们是 OverlayStack 组成面板）；AccountDock 类型导入改走 `lib/backgrounds` / `lib/lyricSettings`，删除组件内冗余 re-export。
- App.tsx：`useAudioPlayer()` → `usePlayback()`（低频）；删除歌词配色桥 effect 与 coverColors 相关 import；LyricsLayer/OverlayStack JSX props 收敛。

**验证**

- pnpm build / check:arch / qa 全绿（音质菜单链路经 QA 10g 验证，修复了 Provider 位置导致 songQualities 不触发的回归）。

**遗留与风险**

- App 仍持有 stage 领域状态（hovered/visible/failed/liked/渐进揭示/PanController），第 9 步 useStage 迁移。

## #51 — 2026-08-18 — 架构收敛第 7 步：useSearchCluster + useEdgePanels

**改动**

- 新增 `src/hooks/searchCluster/useSearchCluster.ts`：searchMatches + 聚簇定位 handlers；经组合层接收 stage refs（controllerRef/effectiveCardsRef/metricsRef），不依赖 usePlaylist。
- 新增 `src/hooks/edgePanels/useEdgePanels.ts`：edge 状态、热点触发、移出防抖、onMove 监听；经组合层接收 contextMenuRef（右键菜单打开时暂停隐藏）。
- App：移除 searchMatches 状态、applySearch/3 个搜索 handler、edge 状态/4 个 handler/onMove effect 与稳定回调；布局 refs 提前声明（null! 早期声明），搜索 hook 在其后调用，memo 保持依赖 searchMatches。

**验证**

- pnpm build / check:arch / qa 全绿（含搜索/边缘面板链路）。

## #50 — 2026-08-18 — 架构收敛第 6 步：useBackground（VisualAtmosphere 中间层）+ useInterfaceSettings

**改动**

- 新增 `src/lib/atmosphere.ts`：`VisualAtmosphere` 中间层类型（palette/sample），useBackground 只产出数据、不直接修改歌词/玻璃。
- 新增 `src/hooks/background/useBackground.ts`：拥有 bgSetting/bgCoverMode、壁纸应用订阅、环境光 CSS 变量（背景自有输出）与歌词色板采样（产出 atmosphere）；`CoverBgMode` 类型下沉 `lib/backgrounds.ts`。
- 新增 `src/hooks/interfaceSettings/useInterfaceSettings.ts`：沉浸开关（隐藏卡片/歌词层）+ 持久化。
- App：移除 bgSetting/bgCoverMode/uiHide* 四个状态、5 个 handler、三个采样/订阅 effect；新增「歌词配色桥」组合层 effect（从 atmosphere + custom 设置推导歌词 CSS 变量），行为等价。

**验证**

- pnpm build / check:arch / qa 全绿。

## #49 — 2026-08-18 — 架构收敛第 5 步：useLyrics

**改动**

- 新增 `src/hooks/lyrics/useLyrics.ts`：歌词运行态（lyricLines 拉取/归一化，低频订阅 audioPlayer 随切歌触发）+ 设置（lyricSettings 持久化 + 全部 handler）+ 翻译开关（更名 `lyricTranslationEnabled`）。
- `src/lib/lyricSettings.ts`：`LyricVisualSettings` 共享类型下沉，LyricsLayer 改为从 lib 取（hooks 不 import 组件）。
- App：lyricLines/lyricSettings/lyricTranslate 三个状态、歌词拉取 effect、翻译开关与 9 个歌词设置 handler、normalizeLyricLines 全部迁出；JSX 改用 hook 返回值。

**验证**

- pnpm build / check:arch / qa 全绿。

## #48 — 2026-08-18 — 架构收敛第 4 步：OverlayStack 抽取 + HUD memo 化

**改动**

- 新增 `src/components/OverlayStack.tsx`（Z4 浮层区块）：二级播放窗 / 壁纸窗口 / 信息弹层 / 模式 toast / 右键菜单合并为单一 memo 区块，App 的浮层 JSX 收敛为一行组件调用。
- TopBar / AccountDock / PlaylistDock / BottomBar 全部 `React.memo` 化；App 提供稳定回调（enter/leave 三面板、播放器 toggle/prev/next/seek、壁纸开关、弹层开关），`searchSlot` 用 `useMemo` 稳定化，消除内联箭头对 memo 的破坏。
- usePlaylistImport 的 onSessionStart/onImported 改为稳定 useCallback（组合层转发 ref），保证 importer 方法身份稳定。

**验证**

- pnpm build / check:arch / qa 全绿。

## #47 — 2026-08-18 — 架构收敛第 3 步：useOverlays

**改动**

- 新增 `src/hooks/overlays/useOverlays.ts`：右键菜单（含 contextMenuRef）/ 信息弹层（评论·详情·歌手）/ 二级播放窗 / 模式 toast 的状态与 handlers 全部迁出；只依赖 audioPlayer / LibraryService / IPC 服务。
- App：nowPlayingOpen / modeToast / contextMenu / infoModal 四个状态与 openContextMenu…playArtistTrack 六个 handler 移除；歌手页点播由组合层 `handlePlayArtistTrack = playArtistTrack + handleReset` 接线。

**验证**

- pnpm build / check:arch / qa 全绿。

## #46 — 2026-08-18 — 架构收敛第 2 步：LibraryService + useLibrary + usePlaylist + usePlaylistImport

**改动**

- 新增 `src/lib/library.ts`（LibraryService 单例：仅 track/catalog 数据，不持有 currentPlaylist；`applyImported` 唯一导入入口）+ `src/hooks/library/useLibrary.ts`（纯订阅适配层）。
- 新增 `src/hooks/playlist/usePlaylist.ts`（当前歌单身份 + 队列播放入口）与 `src/hooks/playlistImport/usePlaylistImport.ts`（手动/平台/本地三入口，只负责解析与状态）。
- `src/lib/playlistTypes.ts`：`ImportStatus` / `PlaylistMeta` 共享类型下沉，ImportBar 改为从 lib 取类型（满足 hooks 不得 import 组件、hooks 不得跨领域 import）。
- App：songs/currentPlaylist/importStatus/importMessage/localBusy 状态移除；曲库初始化用演示数据填充 LibraryService；导入走组合层接线（sessionStartRef/commitRef 打破 TDZ）；beginImport 改经 library.applyImported + importer.complete；会话记忆效果暂留 App（随 Stage 步迁移）。

**验证**

- pnpm build / check:arch / qa 全绿（含演示导入、本地导入、播放链路零回归）。

## #45 — 2026-08-18 — 架构收敛第 1 步：ARCHITECTURE.md + check-arch + useAccounts

**改动**

- 新增 `docs/ARCHITECTURE.md`（App.tsx 领域化收敛唯一真源）：领域清单（11 hooks + LibraryService/audioPlayer）、依赖 DAG、3 个 Context 形状、视图区块、Dependency Rules 7 条、插花式迁移路线 9 步。
- 新增 `scripts/check-arch.mjs`（机制化依赖守卫，接入 `pnpm check:arch` 并随 `pnpm qa` 运行）：lib→hooks/components、hooks 跨领域（白名单）、同层区块互依等规则。
- 迁移第 1 步：账号域抽出 `src/hooks/accounts/useAccounts.ts`（platforms/accounts/loginNonce/drawerPlatform + 探活/refresh/requestLogin）；App 只保留组合层 `handleGoLogin = requestLogin + showPanel`。

**验证**

- pnpm build / check:arch / qa 全绿（行为零变化）；后续步骤按 ARCHITECTURE.md 路线继续。

## #44 — 2026-08-17 — 顶部搜索全网搜索/点播 + 歌手卡片 + 查询保留

**改动**

- 后端：网易云/QQ 新增 `searchArtists`（网易云 type=100、QQ t=1）；LyricService 新增 `searchSongs`（网易云+QQ+酷狗并发、去重裁剪）与 `searchArtists`；IPC `nebula:search-songs` / `nebula:search-artists`；preload 暴露；ipcClient 补类型。
- 前端 SearchBar：输入防抖 350ms 发起全网搜索；结果排序 = 本歌单匹配优先 → 全网歌手卡（与歌曲卡同款，点击打开与底部条歌手名同款同逻辑的歌手页）→ 全网歌曲（点击点播）；网络结果带分隔线与计数。
- 点播语义：新增 AudioPlayer `playTransient`——仅播放该曲、不替换当前队列、不影响 Z2 卡片；该曲播放结束（或用户切下一首）时自动接回原歌单队列继续；单曲循环模式下临时曲不循环。
- 查询保留：收起/重开搜索框不再清空输入，仅点 × 或手动清除；Esc 只关闭不清理。

**验证**

- 无头 Chrome：下拉排序（本歌单→歌手→网络歌曲）正确、歌手卡打开歌手主页、点播后 next 接回歌单（id 1）、Esc 后重展开输入保留、× 清空生效；pnpm build / qa / qa:backend / build:desktop 全绿、零控制台错误。

## #43 — 2026-08-16 — 修复：回顶按钮被透明胶囊拦截 / Z1 歌词左出句尾早消与出场角度

**改动**

- 回到顶部会收起窗口：根因是开窗后胶囊透明化但仍保留 button 命中区（z-index 3 盖住吸顶头顶部一条），点击 ⬆ 实际命中胶囊触发收起。修复：开窗时胶囊本体 `pointer-events:none`（穿透到窗口内容），仅球头图标与箭头保留可点（用于关闭）；实测 `elementFromPoint` 命中按钮本身、真实点击后窗口保持打开且 scrollTop→0。
- Z1 歌词左出句尾早消：根因是回收判定用句首坐标 `sx < -MARGIN` 判越界，左出时句尾还在屏内即被删除。修复：按出场方向判整句越界（右出看句首、左出看句尾 `sx + 句宽 < -MARGIN`），且左出目标改为让句尾越过左边界（`exitX = -2*MARGIN - 句宽`），`exitT` 到时句尾也已完全出屏。
- Z1 当前句出场角度：出场向量整体旋转 ±1.5°–5° 随机小角度（左右概率判定不变，仍各 50%），不再是纯水平左右出。

**验证**

- 无头 Chrome：回顶 elementFromPoint 命中按钮、点击后窗口不收起且回顶生效；pnpm build / qa / build:desktop 全绿、零控制台错误。

## #42 — 2026-08-16 — 修复：歌词取色 radio 对齐 / 歌单吸顶与回顶 / 搜索折叠态文字渗出

**改动**

- 歌词取色 radio 整组右移：根因是「自定义」选项内容比四字选项窄，`width:fit-content` 使整组变窄、`margin-left:auto` 推右。修复：radio label 统一 `min-width: 71px`（四字宽），五组 radio 左缘全部对齐（实测 1415=1415）。
- 歌单展开吸顶偏下：根因是滚动容器（win-inner）的 `padding-top: calc(ball+12)` 参与 sticky 偏移（实测间隙 55px）。修复：胶囊占位区改为内容首部可滚动的 `win-pad` 垫片、滚动容器 `padding-top:0`，吸顶头真正贴顶（实测 gap 1px）。
- 回到顶部无效：原 ref 挂在非滚动容器 pl-detail 上。修复：ref 改挂真正的滚动容器 win-inner（当前打开行），点击后平滑回顶（实测 scrollTop→0）。
- 搜索折叠态文字渗出：根因是 motion 给 input 内联 `opacity:1` 盖过 CSS 的 `opacity:0`。修复：折叠态 input 加 `visibility:hidden`（不受内联 opacity 影响），未点击时纯净搜索图标。

**验证**

- 无头 Chrome 冒烟：radio 五组左缘一致、吸顶 gap 1px、回顶 scrollTop=0、折叠 input visibility=hidden；pnpm build / qa / build:desktop 全绿、零控制台错误。

## #41 — 2026-08-16 — 设置单选玻璃化 + 手动导入输入框 + 右 Dock 图标原位修复

**改动**

- 设置单选：歌词高亮风格 / 歌词布局 / 歌词取色 / 悬浮层次 / 界面主题 5 组改为 slimy-chipmunk-97 复刻的玻璃滑轨单选（双栏、`input ~ .glass-glider` 位移动画）；双银色（亮银 `#c0c0c0→#e0e0e0` / 冷钢银 `#a9b8d9→#cdd9f5`，同色系有差异）；「自定义」label 用 4ch 占位居中对齐（修掉位移歪斜）。
- 手动导入：改为 tidy-pig-67 复刻输入框（placeholder「歌单链接」，回车导入，无导入按钮）；无效链接在输入框下方小字提示「歌单链接无效」；移除手动球虚线边框。
- 右 Dock 修复：登录/设置图标在球态与胶囊态保持原位（球心=右端，padding-right 恒定不再清零）；球态隐藏 dots/badge（消除 Spotify 图标映射到头像上的问题）；登录窗口五家卡片整体居中（去掉 27px 左偏移）。

**验证**

- 无头 Chrome 冒烟：头像/设置图标球↔胶囊零位移、球态 dots 透明、登录卡片容器中心=窗口中心、radio 5 组双栏双银滑轨位移正确、手动输入框 placeholder/无按钮/无效提示生效；pnpm build / qa / build:desktop 全绿、零控制台错误。

## #40 — 2026-08-16 — Dock 代码级迁移：Prototype 即视觉真源（重做）

**背景**

- 上一版「参考原型改造」整合出错（旧 CSS/组件结构与原型冲突导致变形爆炸），已 `git revert` 回退。
- 本次改为**代码级迁移**：把用户已验证定稿的 `prototype/dock-prototype-v3.html` 作为唯一视觉真源，CSS 原样搬入、React 组件按原型 DOM 结构逐行移植，不重新设计。

**改动**

- 原型 `<style>` 整段原样追加至 styles.css 末尾（标注「Prototype v3 视觉真源，勿改」）；仅移除会污染全局的 `body` 规则与会被主项目歌单 hover 覆盖的 `.pl-song:hover`（歌曲列表 hover 按用户要求保持主项目原实现）。
- 运行环境差异适配（仅功能层面，不改视觉）：z-index 10→80（保证在画布之上）；边缘感应隐藏态（`:not(.is-open)` 隐藏/移出，应用内为边缘触发，原型常驻）；中和主项目全局 button 高光避免污染原型视觉；平台 logo/头像图片尺寸规则（原型用字母占位，应用用真实 logo，填充色效果保留）。
- PlaylistDock / AccountDock 按原型 DOM 重写：`.dock > .row > .pill + .win > .win-inner`，纯 CSS 单元素自膨胀（球=胶囊）、窗口覆盖胶囊无接缝、四角=胶囊边缘圆四分之一、箭头 ›→⌄→⌃、左 Dock 开窗垂直居中、登录五球各自膨胀成垂直胶囊、set-tabs/set-page 分页、silent-otter 开关；FLIP 置顶用原生 DOM（无 motion/JumpText）。
- 手动导入输入框放在手动球展开的窗口内（原型标注「输入框示意」的位置），导入按钮/状态复用 ImportBar。

**验证**

- 无头 Chrome 逐项对比原型 vs 主项目：closed/hover/open/loginDots/settingsArrow 全部一致（球 42px、胶囊 300px、开窗顶距=底距 81/819、圆角 21px、登录点列位、设置箭头贴左），零控制台错误；开关为同一 CSS 的大小号变体（比例一致、勾号独立动感一致）。
- pnpm build / qa / build:desktop 全绿；已提交并推送 GitHub。

## #39 — 2026-08-16 — Dock 细节优化：一体化变形 + 比例化 + 设置排版精修

**改动**

- 左右 Dock 上移：默认首球落点约视口 18vh（上部），窗口打开时整体上移至 8vh 为展开让位。
- 球/胶囊/窗口全部比例化（球 clamp(34px,4.4vh,48px)，胶囊/窗口约 21vw，220–330px，随窗口尺寸缩放）。
- 胶囊改为「从球本身单向展开」：球成为胶囊起点（左端/右端），文本从球右缘（左 Dock）开始出现，点击整个胶囊即可开窗；窗口改为紧贴胶囊下方同宽展开（顶部直角融入胶囊，底圆角），实现「点动成线、线动成面」。
- 修复歌单展开：与窗口同级滚动（去掉嵌套滚动与 overflow 裁剪），吸顶头部恢复、背景层不再断开、无歌曲重叠；窗口高度下限随视口比例，卡片底端不越过底部 25% 线。
- 登录胶囊五平台图标改为等距网格，位置与展开窗口内垂直小胶囊一一对应；窗口内五卡 `minmax(0,1fr)` 强制等宽。
- 设置页切换改为仅从卡片下部延展/收缩（AnimatedHeight + 顶部固定）。
- 开关复刻 uiverse light-lion：blur+contrast 液态圆点 + 主题色填充（去绿色），作为全局 toggle 样式。
- 歌词设置改为三张分组卡片（基础文字 / 高亮与动效 / 布局与层级），分段按钮 Pill 化、滑块细轨发光。
- 背景方案卡 hover 放大减轻至 1.012。

**验证**

- pnpm build / qa / build:desktop 全绿；无头 Chrome 专项冒烟（位置上移/比例化/球-胶囊-窗口一体化/等宽登录卡/设置底部延展/液态开关非绿/歌词分组卡片/歌单同级滚动吸顶）全通过、零控制台错误。

## #38 — 2026-08-16 — 左右 Dock 重构（小球→胶囊→窗口）+ 全局 Hover 分级基座

**改动**

- 左侧歌单导入改为 Dock：网易云/QQ/酷狗/汽水/Spotify/手动导入 6 球，触左边缘依次果冻弹出；悬浮向右单向展开胶囊（已登录显示歌单数 / 未登录显示「去登录」）；点击已登录平台上移并向下展开歌单窗口（其余小球下移让位），窗口内错峰入场歌单列表、已导入歌单继续展开歌曲队列；手动球胶囊内嵌导入输入框。收回为逆序动画。
- 右侧改为 2 球 Dock：登录球胶囊内 5 平台图标（已登录亮/未登录暗），点击展开后 5 图标原地变为垂直小胶囊 + 下方切换各平台登录/退出；设置球胶囊显示功能说明，点击展开设置窗口（歌词/界面/背景/系统四页，默认系统页）。
- 设置新增：歌词加粗开关；「三句布局」改名「歌词布局」；界面设置新增隐藏 Z2 歌曲卡片、隐藏 Z1 歌词层（沉浸模式，localStorage 持久化）；背景设置改为三大玻璃方案卡（自定义/Wallpaper/跟随封面在底部），选封面时卡片间隙收缩上移并在下方弹出 5 种封面模式，切回其他方案逆动画收回；系统设置含主题切换（液态置灰开发中）、会话记忆说明、关于。
- 全局 Hover 分级基座：`--ui-*` 变量 + `.fx-soft/.fx-medium/.fx-strong`（对应列表/图标卡/主按钮三级），:focus-visible、active 下压；材质参数全部走变量，为未来液态玻璃主题预留。
- 平台 logo 素材（docs/logo 官方五家）统一圆形裁切 + 品牌色低透明底衬。
- 底部条与二级窗口按约定未做任何 hover 更新。

**验证**

- pnpm build / qa / build:desktop 全绿；无头 Chrome Dock 专项冒烟（小球/胶囊/窗口/歌单/登录状态/设置四页/背景方案/沉浸开关）全通过、零控制台错误；已提交并推送 GitHub。

## #37 — 2026-08-16 — 新增全局 UI 设计规范文档 + 修正 NOTES/PROJECT 过期条目

**改动**

- 新增 `docs/UI_SPEC.md`：全局设计语言、Z 轴层级、动画语言、全局 Hover 规范（Soft/Medium/Strong 三级 + 按组件分类）、组件分类清单（Taxonomy）、状态机约定、`--ui-*` 变量体系（为未来液态玻璃主题预留）、Hover 强度落地类（`.fx-*`）。
- 轻量修正 `NOTES.md` / `PROJECT.md` 过期内容（git 状态、评论功能状态、导入入口描述、文档清单）。

**验证**

- 文档改动无需构建；左右 Dock 重构实现待用户确认后开工。

## #36 — 2026-08-16 — 歌曲详情/歌手主页/评论链路 + 底部条重设计 + 壁纸子窗口 + 面板悬浮化

**改动**

- 后端：网易云 + QQ 打通 song detail / artist info / artist songs / artist albums（QQ 使用 musicu + comm：pf_song_detail_yqq、SingerInfoInter/GetSingerDetail、song_list_server/GetSingerSongList、AlbumListServer/GetAlbumList）；LRC 制作团队解析支持中文与英文（Lyrics by 等）；IPC：song-detail / artist-info / artist-songs / artist-albums。
- 前端弹层（居中、无叉叉、点外部关闭）：底部条评论按钮 → 评论页（热门/最新）；歌曲名 → 歌曲详情（专辑/发行/时长/制作团队/歌手 chip）；歌手名 → 歌手主页（头像/简介/歌曲/专辑，多歌手按名字匹配进入）。
- 底部条重设计：顶部通栏独立进度条；播放模式用图标（循环/循环1/交叉）并全局 toast 提示；音量滚轮调节；删除收藏爱心；音质/翻译/音量改为悬停向上展开面板；默认音质取最高可用并持久化。
- Wallpaper：改为原生子窗口（带系统边框，尺寸随主窗口比例），独立 view=wallpaper 页面；预览视频 IntersectionObserver 按需播放（降低卡顿）；卡片 hover 改为上浮。
- 面板：歌单导入/设置悬浮化（左右等距、窗口比例、低透明玻璃分层）；歌单展开与列表同级滚动、头部吸顶；右键菜单不触发面板/卡片收回；搜索栏去背景层 + 聚焦不收回；全局按钮高光柔和化。

**验证**

- QQ/网易云详情与歌手链路实机测试通过（Baby 详情+Justin Bieber 主页 30 歌/30 专辑）；pnpm build / qa:backend / pnpm qa / desktop-check 全绿；已提交并推送 GitHub。

## #35 — 2026-08-15 — 壁纸窗口化/视频预览、WE 启动、逐字模块修复、赋色全局化、会话记忆、歌单展开、全局交互

**改动**

- Wallpaper 菜单改为适中小窗口（右上角叉叉关闭，磨砂玻璃）；视频壁纸直接播放媒体（mediaUrl），图片走 preview；场景/网页壁纸点击提示，检测到 Wallpaper Engine 时启动 WE（steam://rungameid/431960）。完整“场景注入”为独立子系统，另行评估。
- 逐字模块修复：--feather 随 --wp 无条件写入；切换扫光/上浮模式时清空写入缓存强制全量重写；移除“逐字高亮”开关——YRC/QRC 歌曲默认逐字，LRC 自然整句。
- 歌词赋色全局化：改从当前背景媒体（封面/自定义上传/Wallpaper）实时采样取色，不再固定按歌曲封面。
- 删除全部预设背景选项；默认背景=封面混合层；无歌单时隐藏回退午夜星空。
- 会话记忆：退出重开自动恢复上次导入歌单与当前播放歌曲（不自动播放），背景自动回到该歌曲。
- 左侧歌单：已导入歌单点击向下展开歌曲队列（吸顶头部 + ▶播放歌单 + ⬆平滑回顶）；歌曲卡片双击播放并“回到中心”，右键弹出“下一首播放”；主界面卡片同样支持右键“下一首播放”。
- 全局深色半透明滚动条；全局按钮 hover 顶层高光（含新增控件）。

**验证**

- 壁纸库扫描/协议/启动信息通过；pnpm build / qa:backend / pnpm qa / desktop-check 全绿；桌面版已重新打包。

## #34 — 2026-08-15 — 封面背景多模式 + Wallpaper 壁纸库 + 歌词赋色系统（含软羽化扫字）

**改动**

- 封面背景 5 种模式（设置可切换）：原图直铺（高度顶格+两侧封面色模糊填充）/ 磨砂暗化 / 纯色纹理（主色渐变+低透明封面+噪声）/ 仅取色（1~3 主色渐变）/ 混合层（底层强模糊暗化+中层低透明原图+上层深色遮罩）。
- Wallpaper 壁纸库：后端自动发现 Steam 库（注册表+libraryfolders.vdf+常见路径）→ 扫描创意工坊 431960 与本地项目 → 解析 project.json（标题/类型/媒体/预览）→ wallpaper:// 自定义协议媒体服务（预览+视频，支持 Range）。前端磨砂玻璃页面 4 列网格展示，视频壁纸直接播放、静态图预览、场景/网页壁纸标注不可播放；可播放的点击即设为背景。实测本机识别 67 个（17 可播 / 45 场景 / 5 仅预览）。
- 歌词赋色系统：按规格实现封面采样（每 8px、跳过透明、得分/冷暖/亮暗/强调/面积桶/彩色占比）、近单色银蓝兜底、高冲击文字色三色生成（primary/secondary/highlight）、最低亮度保护；设置页可切「封面取色 / 自定义基色」（自定义走同一套三色生成）。普通句用 primary，当前句与逐字用 highlight，光晕跟随 secondary。
- 软羽化扫字：逐字/整句渐变改为多段 smoothstep 近似柔边（--feather 可配：逐字 0.03 / 整句 0.055），去掉硬刀口。

**验证**

- 壁纸库实机扫描与协议 Range 测试通过；调色板蓝/红/单色兜底验证通过；pnpm build / qa:backend / pnpm qa 全绿；桌面版已重新打包。

## #33 — 2026-08-15 — 修复候选句“视觉偏右”：xOff 改为作用于文字中心

**改动**

- 根因：xOff 此前作用在句子左边缘，而文字总是向右延伸——负偏移被半宽抵消、正偏移被半宽放大（实测左偏移句文字中心 654、右偏移句 1086，离中心 66 vs 366），导致候选句肉眼几乎全在右侧。
- 修复：目标位置改为“文字中心对齐 cw/2 + xOff”（x = cw/2 − 半宽 + xOff），再套水平安全区；晋升当前句收窄到 ±3% 的逻辑不变。
- 时序模拟验证：按文字中心统计，next 左 140 / 右 147，nextNext 左 143 / 右 142，完全对称。

**验证**

- 完整时序模拟对称；pnpm build / pnpm qa 全绿；桌面版已重新打包。

## #32 — 2026-08-15 — 候选“偏右”错觉修正 + 上浮模式恢复独立效果

**改动**

- 候选左右分布实测均衡（右 122 / 左 124），无系统性偏差；真实偏差来源是当前句被不对称安全区（右 12% / 左 6%）推到中心偏左（均值 693 vs 720），使右侧候选视觉上更突出。
- 修复：水平安全区改为左右对称（当前句 8%、候选 10%），宽句被夹到中心而非偏向一侧；晋升当前句时水平偏移收窄到 ±3%，视觉重心回到中心。
- 上浮模式重做：单层化后改为“已唱字整体亮起（透明度 0.3→1）+ 上浮（用 wordRise 设置）+ 光晕”，与扫光的“字内渐变扫光”明确区分。

**验证**

- 分布模拟：候选右/左对称；pnpm build / pnpm qa 全绿；桌面版已重新打包。

## #31 — 2026-08-15 — 修复扫光歌词消失 / 上浮模糊：--wp 渐变单位错误

**改动**

- 根因：JS 把 `--wp` 写成无单位数字（如 0.500），渐变停靠位置 `var(--wp, 0%)` 直接引用导致整条 background 声明失效；配合 `color: transparent` 文字隐形（扫光），上浮模式只剩 text-shadow 光晕（模糊）。
- 修复：渐变位置改为 `calc(var(--wp, 0) * 100%)`，把无单位数字合法转换为百分比；扫光/上浮两种模式文字恢复可见。

**验证**

- pnpm build / pnpm qa 全绿；桌面版已重新打包。

## #30 — 2026-08-15 — Z1 体验优化：水平偏移平衡 + 动态水平安全区 + 单层渲染去重影

**改动**

- 候选句偏移平衡：新增水平偏移平衡器，连续同侧超过 2 次即强制换边（实测 200 次生成左右各 100、最长同侧连击 4），避免半首歌扎堆一侧。
- 动态水平安全区：按当前字号 + 实际 DOM 宽度（未渲染时用字符估算）实时计算句子像素宽度，入场目标/晋升放大后都会把句子右缘收敛到不触碰右边缘（当前句右缘 ≤88% 视口、候选 ≤90%），左缘同样收拢；超长句保左侧安全、右侧自然溢出。
- 重影修复：逐字高亮从“双层文本叠加（底色+clip 高亮层）”改回“单层文本 + 渐变 background-clip”，从根上消除双文本 subpixel 错位重影；平滑时间（rAF 外推）保证 60fps，不再复现此前的低帧率问题。

**验证**

- 平衡器/安全区纯逻辑模拟通过；pnpm build / pnpm qa 全绿；桌面版已重新打包。

## #29 — 2026-08-15 — Z1 重大重构：三身份带状系统（替换纯随机穿梭）

**改动**

- 身份系统：全局固定 current / next / nextNext 三句，随播放时间实时推进；开头/结尾优雅降级；跳过翻译独行等不可用行。
- 带状布局：当前句主带 = 垂直中心 ±12%；next 等候带偏移 18%–28%；nextNext 再向外（堆叠布局）或一上一下（错落布局，上/下随机分配）；水平错位 8%–18% 视口宽，每次落点随机；窗口缩放按比例实时重算。
- 循环链路：稳定期（当前句保护性微调 + 两等候句呼吸漂浮）→ 当前句最后 30% 冻结微调并预偏 → 离开（左右 50% 斜向飞出 1.0–1.4s，轻微减速，不淡化）→ next 晋升（0.6–0.9s 短距滑入主带，与离开重叠约 0.3s）→ 补位（原 nextNext 升 next，新 nextNext 从外侧 1.1–1.7s 缓入）。
- 进入：主要左右两侧斜向，12% 垂直进入（文字保持水平）；透明度 0→目标、角度从大收到等候角。
- 视觉层级：当前（最大/最亮/角度 ±8–14°）> 下一（0.82×/0.62）> 下下（0.68×/0.42）。
- 前奏/纯音乐：正文（可用行）未开始时居中展示歌曲信息；修复了“部分歌曲前奏无内容”（此前前奏判定会命中不可用的翻译独行）。
- 设置新增“三句布局”切换（上下堆叠 / 上下错落），持久化。
- 保留：逐字高亮（YRC/LRC）、字号/放大/上浮 DIY、悬浮层次、--wp 按需写、切歌/暂停/Seek 处理。

**验证**

- 三身份整曲模拟（真实 QQ 歌单）：0 帧缺失当前句，最大并发 4（3 身份 + 1 离场重叠）；pnpm build / pnpm qa 全绿。

## #28 — 2026-08-14 — Z1 歌词：换字阻尼/出口接管/垂直朝向/安全区/预补偿/前奏展示

**改动**

- 换字阻尼：当前句中心补偿目标加低通滤波，并按字进度 15%–85% 加权（两端放松），长句换字不再被拽。
- 过去句出口：跟踪真实位移速度，变成 past 瞬间用真实速度接管；被钉在中心时从 0 缓加速离场（0.7s ease-out）。
- 垂直入场：限制水平位移 ≥0.45 视口宽（不再近乎垂直的大斜率）；文字保持水平不旋转，按左右半区定位使文字朝向画面中心；补偿强度减半。
- --wp 按需写入：值变化才 setProperty（过去/未来句只写一次），减少高频 DOM 写。
- 翻译只用于二级页面：Z1 穿梭层只显示原文，翻译独行不再在穿梭层渲染。
- 双层字重影：base/fill 强制 translateZ(0) 独立合成层。
- 底部安全区：仅左右水平小倾角句子收敛到播放条上方（-112px）；大斜率/垂直句可正常穿过播放条。
- 下一句预补偿：未来句在距自己开始前 1.8s 缓向中心（含第一字偏移与随机偏置），轮到时无需被往回拽。
- 可调项：歌词设置新增“当前句放大”（默认 1.22×，范围 1–1.6）与“逐字上浮”（默认 4px，范围 0–12px）。
- 前奏/纯音乐：正文未开始时居中展示歌名+歌手，纯音乐额外显示“纯音乐 · 暂无歌词”，正文开始后自然淡出。
- 第 9/10 点（左侧入场提前量/过长句判定）按用户要求暂时搁置。

**验证**

- pnpm build / pnpm qa 全绿；桌面版已重新打包。

## #27 — 2026-08-14 — 修复歌词彻底不显示：时间单位双重换算 + 切歌残留

**改动**

- 根因：App 已把 currentTime 换算成毫秒传入，而歌词层内部又按“秒”再乘 1000，导致时间被放大 1000 倍，所有行瞬间判定为“已唱完”，歌词全部被消耗不显示。统一为：App 传秒、歌词层内部换算毫秒。
- 切歌残留：新增 songKey 传入，切歌瞬间立即清空飞行对象并暂停渲染，等新歌歌词就绪后再开始，不再有“旧歌中部句子划过”。
- 音符清理：后端 parseLrc 与前端 parseYrcText 在解析层剥离 ♪♫ 等符号；二级播放页移除空行 `♪` 兜底；开头的翻译独行（正文开始前的）丢弃。

**验证**

- 状态机镜像模拟整首歌（真实 QQ 歌单 124 行）：0 帧缺失当前句；pnpm build / qa:backend / pnpm qa 全绿。

## #26 — 2026-08-14 — 修复歌词层“切歌闪词后消失” + 翻译被放大飞过

**改动**

- 当前句误回收：逐字居中补偿时整句原点可能移出视口，旧逻辑把它当“飞出视口”销毁并标记为已播放，导致当前句消失、后续未来句占满槽位后无新歌词。现在当前句不再按原点位置回收，只在变为过去句后正常飞出回收；未来句飞出视口即回收，避免占槽。
- 切歌闪词：换歌时同步清空飞行对象/引用，并用 useLayoutEffect 在绘制前清空渲染列表，杜绝旧歌句子残留一帧“混乱时间词”。
- 翻译放大：mergeWordLyrics 的逐字只挂到有正文的行，翻译独行（text 为空）不再接收逐字，中文翻译保持小字号在下方，不再以主歌词尺寸飞过。
- 当前句 y 轴夹取：大斜率（上下边缘入场）时当前句仍在可见域内。
- 超限回收只消耗已唱完的 past 句，未来句被挤出后可重新生成。

**验证**

- 实测 QQ《Baby》：粘连词 0、翻译独行带逐字 0、逐字行 64、翻译 64；pnpm build / qa:backend / pnpm qa 全绿。

## #25 — 2026-08-14 — Z1 歌词 12 项精细优化

**改动**

- 逐字特效帧率：currentTime 改为 rAF 平滑外推（audio timeupdate 仅 ~4Hz），扫光/上浮 60fps 顺滑。
- 当前句居中改位置补偿：正在唱的字直接对齐画面水平中心，y 沿轨迹取值，不再用速度控制。
- 缩放稳定：baseScale 生成时一次定死，状态切换只套固定区间（当前 1.3 / 未来 0.66 / 过去 0.7），不再每次 rand 跳变。
- 路径随机：12% 概率上下边缘入场；rot 加 ±3° 扰动；当前/将到句飞行带靠垂直中心（38%–62%），过去/未来句更边缘（18%–82%）。
- 回拉进度条：检测到 >1.5s 的后跳时清空“一句只飞一次”标记，画面恢复正常。
- 吐字感：扫光风格已唱字按 --wp 上浮 2px；整句高亮时长收窄到 2–4.8s，长句后半段不再拖。
- 动态 lead：提前量 = 下一句间隔×25%，夹在 350–1200ms；快歌提前少。
- 动态并发：慢歌（间隔 >5.2s）临时 4 句，快歌 3 句。
- 翻译：默认开启；翻译独行（原文为空仅有翻译）不再被过滤；小字号固定位于主歌词下方居中，动效只作用于主歌词。
- 粘连词修复：跨源 yrc 时间/文本配不上时就近挂到最近正文行，无正文行直接丢弃；实测《Baby》粘连行 0。
- 新增“悬浮层次”设置：卡片之下（默认）/ 卡片之上（z-index 11），歌词设置页可切换。
- 歌词脱离鼠标缩放：改为屏幕坐标定位，与背景层一样固定，缩放只影响卡片。

**验证**

- 实测 QQ《Baby》：粘连词 0、逐字 64 行、翻译 64 行；pnpm build / qa:backend / pnpm qa 全绿。

## #24 — 2026-08-14 — Z1 歌词优化：中部带路径 + 逐字中心同步控速

**改动**

- 路径收拢：歌词起止点从全视口随机改为落在画面中部带（出口 y 在 30%–70% 高度，入口 y 收敛在中带内并夹在 12%–88%），只有一两句时也在画面中部出现，不再从上下边缘冒出来难找。
- 逐字中心同步控速：当前句有逐字数据时，每帧按“正在唱的字”计算该字应到达画面中心的位置，反推本帧速度（目标位置 − 当前位置 / 剩余时间），并在路径斜率上保持直线；词间空白时自动减速、词密集时加速，解决“跟不上/过快”。无逐字数据的整句仍按行时长匀速直线。
- 过去/未来句始终使用入场时的恒定速度，只有当前句启用中心同步，状态切换平滑。

**验证**

- pnpm build / pnpm qa 全绿；桌面版已重新打包。

## #23 — 2026-08-14 — Z1 歌词修复三：翻转/闪烁/一句一次/配色/逐字补全

**改动**

- 翻转修复：路径角映射到 [-90°, 90°]，右→左飞行时文字不再 180° 倒置，所有歌词始终正向。
- 闪烁修复：逐字高亮从 background-clip 渐变 + drop-shadow 改为“双层字”（底色 + clip-path 裁剪高亮层），去掉每帧 filter 重绘与 CSS transition；高亮颜色改为 color-mix 由当前句色推导，当前句永远是最可读的那个（浅色背景下其他句不再反超）。
- 一句只飞一次：新增 consumed 集合，唱完/飞完/被回收的句不再重新生成；拖进度条也不补飞过去句。
- 并发句数 5 → 3，当前句缩放提升到 1.26–1.36，弱化句降到 0.6–0.72，保证当前句中心可读性。
- 配料表过滤扩展：支持日文“曲：/词：/作詞/作曲/歌詞/訳詞”及英文 “Lyrics: / Composed:” 等不带 by 的形式。
- 逐字补全：非网易源（QQ）无 qrc 时，自动去网易云搜同名歌补 yrc/ytlrc（翻译同时补）；实测 QQ《Baby》从 0 → 9603 字符 yrc，逐字高亮可用了。
- 浅色背景分支阈值 0.5 → 0.45，更多中亮背景自动切深色字。

**验证**

- 实测 QQ《Baby》：qrc 0 → yrc 9603 字符（含字级时间戳）；pnpm build / qa:backend / pnpm qa 全绿。

## #22 — 2026-08-14 — Z1 歌词修复二：抖动/音符/朝向/配料表过滤

**改动**

- 抖动修复：此前目标旋转/缩放每帧用随机数重算导致画面抖动；现在旋转在生成时按路径方向一次定死，缩放/透明度目标只在 future→current→past 状态切换时重算一次。
- 朝向对齐：歌词文本基线角度 = 运动路径起点→终点方向角（atan2），左→右统一向上斜、右→左统一向下斜，歌词与路径同向斜移，不再“文字斜一边、路径斜另一边”。
- 音符清理：删除空行回退的 ♪ 占位；过滤纯音符行并剥离行内音符字符。
- 配料表过滤：新增 filterCreditLines()，过滤“作词/作曲/编曲/演唱/Lyrics by/Composed by/Produced by/OP/SP”等信用行、空行，以及开头“歌名 - 歌手”标题行；实测《Peaches》157 行 → 87 行，正文直接从 “I got my peaches out in Georgia” 开始。

**验证**

- 真实 QQ《Peaches》歌词过滤实测通过；pnpm build / qa:backend / pnpm qa 全绿。

## #21 — 2026-08-14 — Z1 歌词修复：时间单位错位（秒/毫秒）+ 左右侧直线穿越 + 视觉修正

**改动**

- 根因修复：playerState.currentTime 是秒、歌词 timeMs 是毫秒，前端此前直接混用，导致“当前句”永远命中第 0 行（QQ LRC 第 0 行恰好是“歌名-歌手”标题行），整首歌只有这一行在飞。LyricsLayer 传参改为 currentTime×1000，NowPlayingPanel 同步换算。
- 删除“合成歌词”兜底：无真实歌词时 Z1 保持空层，不再拿歌名/歌手冒充歌词。
- 入场改为只从左右两侧视口外生成，沿直线穿过到对面（允许轻微上下斜度）；删除“当前句在屏幕中心突然生成”的逻辑，拖进度条跳句也走侧边入场。
- 视觉：默认字号 15→24px，设置滑条上限放大到窗口高度 1/4（min 14px）；当前句不透明、过去/未来句微透明（0.6–0.72）；去掉 62vw 宽度截断以支持大字号。
- 删除自定义歌词覆盖功能（UI/App 状态/后端 IPC/preload/缓存 override 全部移除）。

**验证**

- 实测 QQ《Peaches》后端返回 157 行真实歌词（非空）；pnpm build / qa:backend / pnpm qa 全绿。

## #20 — 2026-08-14 — Z1 歌词重构：字级歌词（YRC/QRC）+ 斜向穿梭飞词层

**改动**

- 后端字级歌词：
  - 网易云 fetchLyric 改为优先 lyric_new（返回 yrc/ytlrc 逐字，lrc 新版 JSON-Lines 自动归一为普通 LRC），不足再补 lyric。
  - QQ fetchLyric 改为 music.musichallSong.PlayLyricInfo/GetPlayLyricInfo（lyric/trans/roma/qrc，base64 解码），qrc 原样返回，前端映射进 yrc。
  - LyricService 增加 LyricCache 磁盘缓存（userData/lyric-cache.json，30 天）、非网易源翻译补全（去网易搜同名歌补 tlyric/ytlrc）、自定义 LRC 覆盖（IPC nebula:lyric:set/clear-override，存 lyric-overrides.json）。
- 前端：
  - src/lib/lyrics.ts 新增 parseYrcText()（YRC 绝对毫秒 / QRC 相对偏移 / JSON-Lines 三种格式兼容）与 mergeWordLyrics()（以逐字行为骨架，LRC 补文本翻译）。
  - LyricsLayer 重做为状态机飞词层：当前句身份由 currentTime 实时决定；提前 1.2s 入场、按行时长定速、硬限 5 句、飞完回收；当前句 12–18° 倾斜 + 1.18–1.28 缩放 + 逐字高亮（扫光填充 / 上浮发光两种风格），无字级数据退化为整句高亮；暂停冻结、拖进度条实时重判状态。
  - 右侧抽屉新增“歌词”页：字号滑条、高亮风格切换、逐字高亮开关、自定义 LRC 覆盖当前歌曲。

**验证**

- 实测网易云 33894312 返回 yrc（6755 字符，含 [ms,dur](字时间戳) 结构）；QQ GetPlayLyricInfo 返回 base64 LRC；缓存命中、覆盖/清除均生效；pnpm build / qa:backend / pnpm qa 全绿。

## #19 — 2026-08-13 — QQ 头像/VIP 修复 + 卡片来源标签与刷新交互调整

**改动**

- QQ 头像：getAccount 直接返回 qlogo 头像地址（q1.qlogo.cn/g?b=qq&nk=uin&s=640），无需额外接口。
- QQ VIP：QqRightsService 增加主路径 VipLogin.VipLoginInter/vip_login_base（实测可拿到 svip=1、identity.HugeVip/LMFlag、过期时间）；SVIP_FLAG_KEYS 增加 hugevip/lmflag，EXPIRY_KEYS 增加 overdate。
- 卡片：歌手行去掉 “· qq/netease” 来源后缀。
- 登录面板：账号卡去掉“歌单 X 个（可在左侧面板导入）”与“刷新歌单”按钮；刷新入口移到左侧歌单栏“歌单导入”行右侧，只保留“刷新”两字，一键刷新所有已登录平台歌单。

**验证**

- 真实 cookie 实测 getAccount：昵称 Violet Snow、头像 URL 有效、isVip/isSvip 均为 true；pnpm build / qa:backend / pnpm qa 全绿。

## #18 — 2026-08-13 — 修复 QQ“我的歌单”为空 + 退出登录自动登回旧账号

**改动**

- QQ 歌单根因：旧接口 fcg_user_created_diss 登录态下已失效（返回 code=0 但 disslist 为空）。改用官方 web 同款 musicu.fcg POST：主路径 music.musicasset.PlaylistBaseRead/GetPlaylistByUin，备用 music.songlist.UserSonglistService/GetUserSonglist；g_tk 按 p_skey/skey/music_key/qm_keyst 以种子 5381 计算（hash33 增加 seed 参数），封面 http→https。
- 退出登录修复：nebula:cookie:clear 新增 onCookieClear 钩子，QQ 退出时同时清空 persist:qq-music-login 分区（cookies+localstorage）；createQqLoginWindow 每次打开前也先清分区，避免旧账号 Cookie 残留导致“自动登回旧账号”无法换号。

**验证**

- 实网 cookie 实测 getMyPlaylists 返回 7 个歌单（含封面/曲目数）；pnpm qa:qq-live 9/9 通过；pnpm qa:backend / pnpm qa 全绿。

## #17 — 2026-08-13 — 多平台登录状态重构 / 边缘感应 HUD / 本地音乐导入 / 播放模式

**改动**

- 多账号并行：App 全局 accounts 字典（netease/qq/kugou/spotify 可同时登录），启动并行探活；登录管理与歌单导入解耦——右侧账号抽屉（平台列表 + 登录/退出/刷新），左侧歌单侧栏（平台歌单 + 手动链接）。
- 沉浸式边缘感应：顶部搜索栏、右侧账号/背景抽屉、左侧歌单侧栏默认隐藏在视口外，鼠标触碰 16px 边缘热点滑入，移出 300ms 防抖收回；搜索放大镜垂直对齐修正；新增本地音乐圆形按钮（IPC nebula:open-local-directory → 原生文件夹选择器 → music-metadata 解析 ID3/封面 → 星云卡片）。
- 底部播放条：新增播放模式（顺序 → 单曲循环 → 随机，Fisher-Yates 全歌单洗牌，整轮内不重复）；音量滑条改为悬浮展开。
- 移除旧 Hud / LoginPanel 组件。

**验证**

- pnpm build / qa:backend / pnpm qa 全绿；QA 新增：左面板移出收回、播放模式循环、随机 12 次切歌不重复、音量悬浮 0→68px、本地导入卡片生成；electron 语法检查 + music-metadata 动态加载验证通过。

**遗留**

- QQ 歌单拉取需真实账号跑 pnpm qa:qq-live 确认（c.y.qq.com rsc 接口）；酷狗/汽水登录仍不可用。

## #16 — 2026-08-12 — 修复 QQ 音乐登录：旧二维码接口 403 封禁 → 官方登录页 + 粘贴 Cookie

**改动**

- 根因：QQ 音乐旧版 ptqrshow 二维码接口（appid=716027609）已被官方 403 封禁；实测同接口换 QQ 空间 appid 返回 200，确认是 QQ 音乐侧停用该接口而非参数问题；Mineradio 对 QQ 也仅提供 Cookie 粘贴。
- LoginPanel QQ 页签改为两条路径：打开官方登录页（独立 partition 窗口扫码，自动读取 Cookie，校验 uin + 播放票据后落库并关闭窗口）+ 粘贴 Cookie 导入；网易云二维码流程不受影响。
- 新增 IPC nebula:login:qq:window（preload / ipcClient / ipc.ts 对齐）。

**验证**

- 实网复现 ptqrshow 403（带/不带 Referer 均 403）；pnpm build / qa:backend / pnpm qa 全绿；electron main/preload 语法检查通过。

**遗留**

- 官方页扫码回填链路需真机确认；酷狗/汽水登录仍不可用。

## #15 — 2026-08-12 — 音源探测 / 前端音质选择 / QQ 取链加固与会员权益解析

**改动**

- 音源探测：新增 audioProbe（按平台注入 Referer/UA/Cookie，抓前 64 字节校验音频 magic/类型）；SongResolver 取链后先探测，403/死链/HTML 错误页自动换源，同一 URL 10 分钟内不重复探测。
- 音质选择：netease/qq/kugou 适配器新增 listQualities + fetchSongUrl(quality) 偏好透传；新增 IPC nebula:song-qualities；底部播放条新增音质菜单（点击外部自动关闭），切换不中断播放、保留进度，选择持久化到 localStorage。
- QQ 加固：取链按 flac/320k/128k 分级 + 登录 uin 注入 + 明确错误码；getAccount 尝试真实昵称与权益。
- QQ 权益：新增 qqRights（字段白名单解析 + 10 分钟缓存 + 有效保底），接入 QqLogin.getAccount。
- 新增 scripts/qq-live-check.mjs（pnpm qa:qq-live，需真实 QQ Cookie）。

**验证**

- pnpm qa:backend 全绿（新增探测 magic、权益解析、quality 透传、探测过滤、IPC 音质列表断言）；pnpm build + pnpm qa 全绿（含音质菜单交互断言）。

**遗留**

- QQ 真实账号联调需用户跑 pnpm qa:qq-live（粘贴 Cookie）；酷狗/汽水登录仍不可用；Cookie 明文存储待 DPAPI 加密。

## #14 — 2026-08-12 — 修复试听循环 / 优化 seek 与切歌延迟 / 菜单交互小改

**改动**

- 试听循环根因：匿名/权益不足歌曲拿到的是截断试听文件，播到 30s/50s 边界触发 error → 重试同一 URL → 从头循环。修复：
  - 后端透出 `trialEndTime`（freeTrialInfo.endTime），前端在试听边界干净暂停并提示「试听片段已结束」，不再触发 error 循环；
  - 重试解析器统一走 `resolveSong`（主平台取链，内部含兜底）且**同一 URL 不重试**，彻底切断循环。
- 切歌延迟：`next/prev/ended` 遇未解析歌曲时新增 `emptyResolver` 快路径（主平台取链），不再直接走跨平台搜索兜底（实测切歌 39ms）。
- seek 延迟：进度条拖拽节流（~80ms 合并一次）+ 音频代理改用 keep-alive Agent、仅客户端断连才中止上游（Range 请求实测 ~100ms）。
- 交互：导入/背景/登录面板点击外部自动关闭；移除左上角 logo 与小字。

**验证**

- 试听边界实测：3.0s 暂停、提示正确、resolve 仅 1 次无循环；`pnpm qa` / `qa:backend` 全通过。

---

## #13 — 2026-08-12 — 修复重启后 UI 未保持登录态

**改动**

- 渲染进程启动时探测登录态（App 挂载 `loginAccount('netease')`），HUD 直接显示「已登录 xxx」。
- 登录面板打开时先探测当前平台登录态：已登录直接展示账号/歌单/退出登录（不再显示二维码），未登录才走扫码。

**验证**

- `pnpm qa` 通过；headless 模拟「启动即已登录」：HUD 已登录、面板无二维码、歌单与退出按钮就绪。

---

## #12 — 2026-08-12 — 后端成熟化（成熟库 / 多音质 / 音频代理 / Cookie 校验）

**改动**

- 网易云改用 `@neteasecloudmusicapienhanced/api`（登录/取链/歌词/账号全部走库，不再自研加密主路径；`ncmCrypto` 保留为降级）。
- CookieStore：`normalizeCookieHeader` 归一化 + 按平台校验（netease 需 MUSIC_U；qq 需 uin+播放票据）；`setCookie` IPC 非法即拒绝且不落盘。
- NeteaseLogin：QR 返回 qrimg、poll 校验 MUSIC_U、getAccount 返回 VIP 信息、启动探活 `probeLogin`。
- 取链：`song_url_v1` 按权益过滤 level（jymaster/sky→SVIP，hires/lossless→VIP）→ `song_url` br 降级 → freeTrialInfo 试听标记 → 明确 error；SongResolver 10s 超时 + 失败明确错误。
- 新增 `AudioProxy`（主进程本地 HTTP）：Range 透传、按域名注入 Referer/UA/Cookie、回写响应头 + ACAO；前端音频统一走代理地址。
- QQ/酷狗取链失败返回明确 error；QQ 补 searchSongs 供兜底；LyricService 主源失败跨平台搜索兜底（返回 lrc/tlyric/romalrc/source）。

**验证**

- 后端冒烟全通过（新增 cookie 归一化/校验断言）；P0 真实接口：QR+轮询 801、匿名取链 standard 试听、歌词 49 行、代理 206 Range（bytes 0-1023/721023）、白名单 403。
- `pnpm build:desktop` + `pnpm qa` 通过；`desktop-play-smoke`（真实歌单导入→播放推进→登录面板）通过。

**遗留**

- 扫码确认需真机验证（cookie 持久化 + 重启探活已就绪）；前端 Cookie 粘贴 UI 未加（IPC 已支持）。

---

## #11 — 2026-08-12 — UI 体系重建 V2（液态玻璃 / 歌词层 / 缩放 / 二级播放窗口）

**改动**

- 玻璃基底：卡片/按钮/面板统一为渐变细边框 + 双层内外阴影；hover 不改模糊与底色；新增 `lib/glassGlow.ts` 全局动态高光遮罩（鼠标跟随径向柔光、指数惯性、两级反馈：邻近 CSS 变量上浮 + 进入柔光）。
- Z 轴分层：Z0 背景（固定）/ Z1 流动歌词（`LyricsLayer` 粒子式斜向穿梭、跟随平移、被卡片遮挡、背景采样自适应配色）/ Z2 卡片 / Z3 底部条 / Z4 弹窗。
- 背景采样 `lib/bgSampler.ts`：计算明度/饱和度/色相 → 写入 `--glow-rgb`、歌词配色（亮/暗分支），玻璃高光与歌词随底色微调。
- 滚轮缩放：`PanController` 支持 zoom（0.45~2.6，光标锚点），Z1+Z2 同步缩放、Z0 静止；卡片与弹窗增加厚度（`::before` 错层基座）。
- 封面背景：新增预设自动跟随播放歌曲封面，3 种预处理模式（磨砂模糊/暗调融合/流光粒子），可选并持久化。
- 二级播放窗口 `NowPlayingPanel`：旋转封面、信息控制、歌词上下分区（当前行双高亮）、视差字号、翻译开关；Esc/点击空白关闭。
- 底部条：封面可点击打开二级窗口；新增翻译开关（与 Z1 歌词联动）。
- 回到中心：改为定位当前播放歌曲卡片（含缩放精确居中）。

**验证**

- `pnpm qa` 全通过（QA 同步适配二级窗口弹出后的操作）；Playwright 实测高光/邻近/缩放/歌词/二级窗口/回到中心（误差 <20px）。

---

## #10 — 2026-08-12 — 修复导入初期与多结果搜索的中心扎堆/压盖

**改动**

- 布局 tile 增加最小尺寸（1920×1080）：小歌单自动放大 cellSize 铺满全屏，避免周期回绕造成同批卡片重复堆在视口中心。
- 渐进揭示入场：新卡片首帧从视口中心散开（`spawnFromCenterRef`），利用既有 transition 滑向终点，告别揭示初期扎堆。
- 搜索聚簇：间距动态放宽（260+3n，上限 420）、上限 60→42，多结果簇团不再互相压盖。

**验证**

- `pnpm qa` 全通过；实测 16 首歌单导入 16 张全屏分布（中心区仅 1 张）；"waves/echo" 聚簇最小间距 363px、中心区 1 张。

---

## #9 — 2026-08-12 — 新增搜索功能（实时匹配 + 聚簇 + 视角定位）

**改动**

- 顶部新增搜索框（Hud 中央）：输入实时匹配歌曲名/歌手（子串、不区分大小写），下拉展示结果（可点击、键盘 ↑/↓/Enter/Esc）。
- 回车（多结果）：命中卡片重排成围绕画布中心的紧凑簇团，其余卡片原位不动形成“让位包围”，视角平滑定位到簇团中心。
- 点选单条结果：保留全部命中聚簇，视角定位到该卡片（居中误差实测 ~140px）。
- 清空输入恢复原始随机布局。`PanController` 新增 `animateTo` 平滑定位；新增 `src/lib/search.ts`（匹配+聚簇）。

**验证**

- `pnpm qa` 全通过；构建通过；Playwright 实测“waves”119 命中聚簇居中、点选定位、清空恢复。

---

## #8 — 2026-08-12 — 建立项目文档与变更日志体系

**目标**

为长线协作建立可追溯、可续写的项目文档：帮助回忆上下文、保证长线质量、提高缓存命中率、便于项目管理。

**改动**

- 新增 `docs/PROJECT.md`：项目定位、技术栈与目录结构、常用命令、关键架构决策（布局/登录/音源/测试）、文档维护约定。
- 新增 `docs/CHANGE_LOG.md`：按日期回溯全部历史阶段（3D 星云 → 无限画布 → 密度/鱼眼 → 播放条与导入 → 后端架构 → 多平台登录 → eapi 修复），并约定此后每次改动追加条目。
- 新增 `docs/NOTES.md`：平台接口踩坑（明文扫码废弃、eapi 设备 Cookie、歌单分页、VIP 占位地址等）、构建注意事项、待办清单。

**验证**

- 三份文档与当前代码结构、构建脚本、QA 脚本核对一致。

**遗留**

- 文档为手动维护；建议后续将项目纳入 git 以便自动 diff 追踪。

---

## #7 — 2026-08-12 — 修复网易云扫码登录（eapi 加密接口）

**目标**

网易云手机扫码并确认授权后，面板报「请切换其他登录方式或升级新版本再试」，无法登录。

**根因**

登录走的是网易云已废弃的明文接口（`music.163.com/api/login/qrcode/unikey?type=1` + `client/login?type=1`）。该接口仍能返回二维码，但扫码确认后服务端按旧客户端拒绝，返回上述错误。

**改动**

- 新增 `src/main/encrypt/ncmCrypto.ts`：完整实现网易云 weapi/eapi 加密（AES-128-CBC/ECB、RSA 无填充、MD5 签名、设备 ID/WNMCID/随机 NUID 生成），并提供 `buildEapiRequest`（含设备 Cookie 与客户端 UA）。
- 重写 `src/main/login/neteaseLogin.ts`：
  - `createQr()` 改用 eapi：POST `interface.music.163.com/eapi/login/qrcode/unikey`（`type=3`）。
  - `pollLogin()` 改用 eapi：POST `/eapi/login/qrcode/client/login`（`key` + `type=3`）；803 成功时合并响应头 Set-Cookie 与 body `cookie` 字段存入 CookieStore。
  - 保留 `{ unikey, payload }` / `{ ok, message }` 返回契约，前端零改动。
- `src/main/http.ts`：`RequestOptions` 增加 `form`（application/x-www-form-urlencoded）支持，供加密接口使用。
- `src/main/index.ts`：导出 `encrypt/ncmCrypto`。
- `scripts/backend-smoke.mjs`：新增 eapi 签名、weapi 256 位 encSecKey、buildEapiRequest 结构、eapi 响应解密四项断言。

**验证**

- `pnpm qa:backend` 全部通过。
- 真实接口联调：eapi 与 weapi 均能获取有效 unikey；eapi `pollLogin` 返回「等待扫码…」（801）。
- `pnpm build` / `pnpm build:desktop` 构建通过。
- 用户真机确认：扫码登录成功（2026-08-12）。

**遗留**

- 未实现 weapi 自动降级（eapi 为主通道；weapi 通道已实测可用，若 eapi 未来被风控可切换）。
- 登录 Cookie 明文存储在 userData（计划中可换 keytar/DPAPI）。

---

## #6 — 2026-08-12（早） — 多平台登录与“我的歌单”自动识别

**目标**

支持与导入歌单平台匹配的多平台登录；登录后直接识别并列出用户歌单；手动导入降级为备用入口；修复歌单封面缺失。

**改动**

- 登录面板支持网易云 / QQ / Spotify / 酷狗 / 汽水五个 Tab（酷狗、汽水标注接口未开放）。
- 登录成功自动拉取“我的歌单”并支持点击导入；顶部中心手动导入入口移至右上角「导入 ▾」下拉。
- 卡片与播放条展示真实封面（此前仅歌手歌名）。
- 修复扫码轮询失败：`preload.cjs` 中 `loginPoll` 缺传 unikey 已补齐；轮询 3s + 3 次自动重试。

**验证**

- 导入后卡片封面 6/6 显示正常；桌面版登录与歌单导入链路可用。

**遗留**

- QQ 扫码为实验性；Spotify 需配置 `SPOTIFY_CLIENT_ID`。

---

## #5 — 2026-08-11 — 桌面版后端 API 架构（Adapter / 防盗链 / 音源兜底 / 歌词评论）

**目标**

将模拟歌单解析升级为真实分布式多平台 API 后端架构。

**改动**

- `src/main/adapters/`：统一 `Track / Lyric / Comment` 数据模型；netease / qq / kugou 适配器实现 `fetchPlaylist / fetchSongUrl / fetchLyric / fetchComments`；`mappers.ts` 做字段归一（`al.picUrl`、`ar`、`album.pmid`、`singer` 等）。
- `electron/main.cjs`：`webRequest.onBeforeSendHeaders` 全局注入 Referer/Origin/UA 解决 `<audio>` 403；放开跨域响应头。
- `services/songResolver.ts`：主平台取流失败 → 按歌名+歌手跨平台搜索 → 时长/名称匹配度打分 → 填充 `fallbackUrl`。
- `parsers/lyricParser.ts`：LRC 时间轴正则提取 + 双语（lrc/tlyric）按 timeMs 归并。
- 歌单链接/ID 导入与热门评论解析接入 IPC。

**验证**

- `pnpm qa:backend` 通过（含兜底命中与全失败容错用例）。

---

## #4 — 2026-08-10 — 底部播放条 + 真实歌单解析与在线播放

**目标**

补全底部播放控制条 UI，接入真实歌单解析与在线播放。

**改动**

- 底部悬浮播放条：封面微缩图、歌名/歌手、进度条与时间、上一首/播放暂停/下一首/收藏/音量。
- 歌单适配器模式：输入网易云/QQ 链接或 ID 解析出含封面元数据的歌曲列表；导入后以 100ms 渐进动画生成 3D 卡片，继承既有布局/鱼眼/Z-index 逻辑。
- 全局 AudioPlayer 单例：点击卡片或控制条驱动播放；实时同步播放状态/时间/进度；封面歌名歌手同步。
- 音源失败自动 skipNext，卡片置灰（opacity 0.5）。

**验证**

- 前端 QA（`pnpm qa`）覆盖导入、播放、暂停、上下曲、seek、坏链跳过的断言通过。

---

## #3 — 2026-08-10（早） — 3D 星云卡片墙：密度 / 鱼眼 / 重叠专项调整

**目标**

向目标视觉靠拢：提高布局密度、增强中心鱼眼放大对比、加入层级重叠。

**改动**

- 减小卡片基础间距，提高视口内可见卡片数量（消除大面积留白）。
- 鱼眼映射曲线调整：中心 scale 提升至 ~2.2x，边缘快速衰减至 ~0.5x，边缘卡片带轻微模糊。
- 新增 z-index 逻辑：越靠近中心层级越高，允许边缘卡片在微小间距下自然重叠。

**验证**

- `pnpm qa` 的密度 / 鱼眼 / z-index 断言通过（中心 scale ≥1.7、边缘 ≤0.7、中心 z > 边缘 z）。

---

## #2 — 2026-08-10（前序） — 无限画布星云墙：视口裁剪 + 鱼眼 + 平移重构

**目标**

修正“数百张卡片堆叠在视口中央”的问题，改为 Google Earth 式无限画布。

**改动**

- 单屏可见卡片严控 15~25 张且不重叠（网格 + 随机扰动分布，安全间距）。
- 无限大坐标系（4000×4000 起）上分布卡片；拖拽/滚轮无限平移（周期回绕）。
- 视口虚拟化/裁剪：只渲染当前视口 + 缓冲区内的卡片，视口外销毁。
- 中心 1~3 张卡片最大最清晰，边缘按距离缩小 + `blur()` 景深；悬浮转正放大置顶。

**验证**

- `pnpm qa` 无头 Chrome 断言（挂载数 ≤60、屏内 8~30、平移/回绕、悬浮）通过。

---

## #1 — 2026-08-10（首轮） — 第一阶段：3D 音乐星云基础布局与无限平移

**目标**

全屏 3D 舞台容器（perspective 2000px），伪随机散落卡片形成“音乐星云”，支持无限平移。

**改动**

- 舞台容器 + 伪随机卡片生成（仿 replica_music_player_v3.html 算法）。
- 布局：中心密四周稀；每张卡片独立轻微 rotateZ（-10°~+10°）与自然层叠。
- 距离映射：中心卡片 scale ≥1.2 且最亮，边缘缩小变暗；悬浮顺滑放大、拉近、转正。
- 空白处长按拖拽或滚轮无限平移舞台层（translate3d）。

**验证**

- 浏览器预览确认基础交互可用；后续由自动化 QA 接管。
