# 推荐流设计稿：今日星团与星流

> 2026-11-29 · 调研草案，不是冻结规范，也不是已上线功能。范围：`PLATFORM_MATRIX.md` 的九个平台。首次实施先接网易云日推和私人 FM；QQ、酷狗日推有证据可跟进，不把其余平台的未知能力写成已支持。

## 1. 两个入口，两种播放规则

- **有界推荐**是快照：日推、周期更新的私人歌单、平台精选歌单可以用同一套曲目列表/星云舞台承载，但要标出平台、快照日期、个性化或编辑精选。不是所有推荐歌单都叫「今日星团」。
- **无界推荐**是会话：下一批来自有续拉能力的平台，不能靠循环一张歌单制造「无限」；上游暂时没货、断网或限流时明确停在边界。有限种子、榜单与歌单不拿来冒充私人 FM。
- **「漫游」已是现有舞台及歌词语义**（`NEBULA_UI_SYSTEM.md` §7.1）。新模式用工作名 **「星流」**；它选择歌曲顺序，不是替换「漫游 / 版面 / 穿行」的歌词布局。

## 2. 九平台能力矩阵

本节是 #338 的调研记录。后端第一期交付契约与最新取链抽验见 §6；当前接入状态见 `PLATFORM_MATRIX.md` 的推荐表。

### 二期更新（#343–#345）

| 平台 | 日推/推荐歌单 | 推荐流 |
|---|---|---|
| 网易云 | 日推和个性歌单摘要保持接入。 | 私人 FM 保持接入。 |
| QQ | 当日动态歌单和雷达保持接入。 | 猜你喜欢保持接入。 |
| 酷狗 | 日推保留；网页 0/3，二期 H5 直取 1 首、QQ 换源 2 首。返回「需换源」。 | 不接：私人 FM 的 `play` 动作未证无副作用，不用于预取。 |
| 酷我 | 不接：旧公开精选 200 但无列表样本。 | 不接：无续拉样本。 |
| 波点 | 不接：短批次不是日推。 | 已接入「波点推荐」；同请求可续拉，每批实测 6 首，未证私人化或固定批大小。 |
| 汽水 | 不接：当前 PC 路径 404。 | 不接：App 路径未验，PC 404 后未发更多请求。 |
| Spotify | 不接：Web API 的算法、编辑歌单权限受限。 | 不接：Web API 推荐受限；未来可只用 Nebula 自有数据或用户手选种子，本期不做。 |
| YouTube Music | 不接：电视端、借现有 OAuth 令牌的网页形状均 400。 | 不接：未实测 `next`；不能把文献游标当现成接口。 |
| Apple Music | 已接入私人 Mix：19 个组有关系，副本取到 5 张私人 Mix；抽一张 25 首，均有 ISRC。 | 不接：电台引用不是待播曲目。 |

**证据口径：**「实测」只指本次真实账号资料副本的读取或字段映射，不包括是否能出声、是否能换源、歌词质量、跨日刷新或反馈写入。第三方项目的历史结果单独标「资料」；未知不等于下线。日推首数是本账号样本，不是固定契约。

| 平台 | 有界推荐：接口、数量、更新、登录 | 无界流：续拉、反馈 | 曲目接入与本次实测 |
|---|---|---|---|
| 网易云 | `recommend_songs` → `/api/v3/discovery/recommend/songs`：登录日推，实测 **31 首**。`recommend_resource` → `/api/v1/discovery/recommend/resource`：登录推荐歌单，实测 **13 张**，每张曲目数和实际更新时间未测。公开 `/api/personalized/playlist` 不带个人 Cookie 请求 `limit=3` 返回 **3 张**。仅日推按天；未跨日核验边界。 | `/api/v1/radio/get` 私人 FM，登录；两次各 **3 首**，重叠 **0**，未传游标。库里另有 `personal_fm_mode`，未测。`/api/radio/trash/add`、日推 `/api/v2/discovery/recommend/dislike` 为不同动作；库另有 `like`、`scrobble`，非已证实的 FM 跳过回执，均不调用。 | 日推 **31/31**、FM **6/6** 通过现有 `mapNeteaseTrack`，标题、歌手、时长、ID 齐；曲目形状可直接送现有解析/换源/歌词入口，推荐样本的后续网络链未测。公开与个性化歌单只计卡片，不当曲目。 |
| QQ 音乐 | `musicu.fcg` 的 `music.recommend.RecommendFeed/get_recommend_feed` → `subtype:510` 当日动态 ID → `music.srfDissInfo.DissInfo/CgiGetDiss`；登录实测 **30 首**、时间戳落在上海当天。货架匹配到 **9 个**带 ID/标题/subtype 的候选卡，不都是日推。`music.recommend.TrackRelationServer/GetRadarSong` 首页 **5 首**、`HasMore=true`，资料称可用 `Page` 翻页；总量与雷达/精选的更新周期未测，不标日推。 | `music.radioProxy.MbTrackRadioSvr/get_radio_track` 猜你喜欢；带副本票据一次设置 `num=10` 返回 **5 首**。资料提出同电台再取一批、按 MID 去重；此轮没测第二批，未确认游标。红心资料是「我喜欢」加删；回包 `tjreport` 不能证明存在可用的跳过/不感兴趣回传。 | 日推 **30/30**、猜你喜欢 **5/5**、雷达 **5/5** 通过 `mapQQTrack`（雷达拆 `Track`）；该映射保留 MID、时长、`mediaMid` 等字段。仍需小样本验证换源/词；不用推荐空回包触发登录刷新，也不调用 vkey。 |
| 酷狗 | `gateway.kugou.com/everyday_song_recommend`（`everydayrec.service.kugou.com` 路由）：日推使用仓库现有手机签名与副本票据；实测成功，确认 **30 首**、有 `creation_date`。匿名能否返回及日界未测。资料有官方推荐歌单 `/top/playlist` 代理线索，其上游稳定性、单张首数/更新周期未测。 | 资料：`/v2/personal_recommend`（`persnfm.service.kugou.com`），按 `mode`、池 ID、本队列余量、当前 hash/播放时间等上下文续取，资料称余量大于 4 可不返回；批大小、匿名与登录必需性未测。`play` 是动作，另有 `garbage`、`click_red` 等；未证实纯读、反馈语义或重试安全，未请求。 | 日推 **30/30** 能产出带 hash 的 Track，但 **0/30** 通过现有探针的正时长等匹配字段检查；还要核对歌手、时长单位、各档 hash、专辑 ID 与 `mixSongId`，不能把能映射等同于能无损换源。 |
| 酷我 | 社区旧版公开精选入口 `/api/www/rcm/index/playlist?id=rec`；副本用匿名请求未解析出列表，不能判接口下线，也未确认有个人日推。资料里的「每日最新单曲推荐」是公开歌单名，非个人日推。单张首数、刷新未知。 | 没找到与现有网页登录兼容、可返回个人流的稳定接口；主播/主题电台列表不等于续拉个性单曲。数量、游标、反馈、登录要求未确认。 | 歌单/曲目若有酷我 `rid/MUSICRID`、标题、歌手、时长可复用酷我解析和歌词，缺字段先补；没有推荐曲样本。 |
| 波点 | 有 App 推荐入口，但未找到与当前扫码票据兼容、可复现的个人日推或推荐歌单发现接口；已经支持公开分享歌单导入，不等于能发现推荐，首数、刷新、登录边界未知。 | App 有上下滑动的个性化单曲流；未找到可用桌面端协议。批大小、续拉、反馈未知。不可把酷我目录接口当作波点个人算法。 | 现有入口可接真实波点 ID/酷我映射及同一录音兜底；没有推荐端点可安全请求，本次未实测。 |
| 汽水 | 社区代码：App `POST /luna/discover/mix` 推荐歌单（包装缺省 10，`next_cursor`/`session_id`）；`/luna/feed/song-tab` 为日推候选，资料提示缺 App 上下文可能返回 `1000006`，日推首数/周期未知。现有 Nebula PC 歌单读取并非 App 发现协议。 | App `/luna/discover` 出电台，`/luna/feed/radio/tracks` 用 `radio_id` + `cursor` + `count`（社区包装默认 10），`has_more`；`/luna/feed/mode` 是模式线索，不等于有可用主推荐流。反馈和登录/签名要求待核验。 | PC 登录副本不等于已具 App 上下文；没请求这组 App 端点。若取得 track ID、元数据，可接现有车机授权或换源、车机歌词；不接 `/luna/media-player` 作探针。 |
| Spotify | Daily Mix、Discover Weekly（周更）、Release Radar（周更）是个性化歌单，不是流；首数、地区与账号资格本次未知。公开 Web API 已限制新应用访问推荐及算法/编辑歌单，2026 开发模式另限制读取歌单项；自有 `pathfinder` 首页发现候选未核验。 | App 的 Song/Artist Radio、Autoplay 不等于有可接的续拉端点；种子 `/recommendations` 即使在有权限的旧 App 可用也不等于个人电台会话。批量、游标、隐藏/跳过反馈未知。 | **按要求从副本删除 Spotify 条目，全程零调用**，不借现有账号刷新。若后续取到 `track` ID/ISRC 与元数据，可走换源，逐行歌词仍需有效票据；无本平台出声。政策与授权是独立上线门槛。 |
| YouTube Music | 资料：网页 `youtubei/v1/browse` 的 `FEmusic_home` 有个性 Mix/精选，普通 `VL` 歌单可读；自动 Mix 不可等同普通歌单，也没有已确认日界或首数。用现有 TVHTML5 登录副本首次请求该首页 **400**，当场结束该平台探测。 | 资料：网页 `youtubei/v1/next`，以 `RDAMVM` + `videoId` 等开启种子电台，通过返回的 continuation 续；`ytmusicapi` 默认上限 25 是客户端参数，不是实测批量。可评分 `rateSong` 不等于负反馈/跳过回传。网页身份、续拉和登录边界未验；本次没调 `next`。 | 有 `videoId`＋准确标题/歌手/时长才可走同一录音兜底；短视频/非歌曲要过滤，当前无本平台取音频与歌词。电视端 400 只否定本次请求形状。 |
| Apple Music | 官方 `/v1/me/recommendations` 要用户令牌；用已登录页面分区实测 200、**19 个推荐结果组**。接口的推荐资源关系可指向 Favorites/New Music 等 Mix（再读目录歌单）；现有页面桥未返回 `relationships`，没有拿到 Mix 项或曲目，计划从页面白名单只透出关系的类型与 ID。目录精选另走 `catalog`。单张首数/更新周期未测；不统称日推。 | Apple 的 Station 可在 MusicKit 里播放；`/v1/me/recent/radio-stations` 实测 200、**10 个电台资源**，不是即将播放的曲目。公开 API 查到的是电台资源/评分，不是可导出下一批歌曲的游标；星流不接，保留跳官方的可能。 | 拿到目录歌曲 ID/ISRC 才能走换源、订阅 TTML 及已有歌词补全。当前本平台出声未接；没有本次推荐曲样本。 |

**取证约束。** 每轮重复制 `%APPDATA%\music-nebula`（含 `Partitions\applemusic-login`，跳过缓存与锁文件），清掉副本 Spotify 条目后由包装脚本先设 Electron `userData`，再加载 `electron/main.cjs`，Playwright `_electron` 驱动；空白渲染页并关闭探针进程内的启动探活、QQ 自动续期和壁纸清理。按平台串行；单端点 1–2 次；不调取链、不写回、不中途登录或切换正式实例。Apple 初次在本地被桥拒绝（探针入参错误），修正后用新副本才得到上述响应；酷狗首次计数路径错误，第二次从 `song_list` 确认数量。资料不能证明刷新、连续性或许可时保留未知。

**可复核来源：** [QQ 接口与实报](https://github.com/Yyyangshenghao/simple-music/blob/master/docs/qq-music-api.md) · [酷狗模块/接口文档](https://github.com/MakcRe/KuGouMusicApi/tree/main/module) · [酷我精选旧路由](https://github.com/qyhqiu/kuwoMusicApi/blob/master/app/service/recGedan.ts) · [波点产品报道](https://www.geekpark.net/news/293875) · [汽水 App 线索](https://github.com/guowenye/qishui-api/blob/main/src/qishuiClient.js) · [Spotify 2024 接口调整](https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api) / [2026 开发模式](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide) / [平台政策](https://developer.spotify.com/policy) · [YouTube Music 电台资料](https://ytmusicapi.readthedocs.io/en/stable/faq.html) · Apple [推荐](https://developer.apple.com/documentation/applemusicapi/get-multiple-recommendations) / [最近电台](https://developer.apple.com/documentation/applemusicapi/get-recently-played-stations)。网易云以锁定依赖 `@neteasecloudmusicapienhanced/api@4.40.0` 的 `module/` 源码为准。

## 3. 接入架构

### 3.1 有界：复用导入后的消费路径，不假造平台歌单 ID

1. 新建主进程推荐服务和独立只读 IPC：按平台声明 `daily`、`personalCollection`、`editorial`、`radio` 和 `feedback` 能力，分别返回 `notSupported`、`notLoggedIn`、`empty`、`temporary` 或可读结果；不把网络错误标成登出。启用实验入口前不自动拉数据。`platformRouter` 仍只解析真实分享链接，普通 `nebula:import-playlist-id` 与 `MergedPlaylistStore` 不改语义。
2. `recommendation` 来源携带 `platform`、`collectionKind`、`collectionKey`、`snapshotKey`、`observedAt`、`validUntil`。真实歌单候选可复用 adapter 的 `fetchPlaylist(realId)`，直接曲目型日推走推荐 mapper。扩 `PlaylistMeta` 来源联合类型，虚拟键不冒充平台 ID，不混入「我的歌单」、合并歌单来源或普通导入历史。`usePlaylistImport` 的分发/确认与 `App` 中装载曲库的提交点可共用；`libraryService`、`useStage`、`StageCanvas`、有限队列规则继续用。
3. 先读官方日期/版本；QQ 校验上海日键，网易云日界未证实前按 `Asia/Shanghai` 作为待验证的刷新策略，酷狗优先 `creation_date`。日界到了标记「上一期」而非清空；激活面板/前台恢复/用户点刷新时单飞拉取，旧请求不得覆盖新日键或新账号。非日推用上游更新戳；没有时只显示「获取于」，建议私人 Mix 6 小时、公开精选 24 小时 TTL（缓存策略，不是上游周期）。断网可看旧快照，绝不贴成「今日」。
4. 缓存隔离按 `平台＋本地账号代号＋地区＋类型/集合＋版本`，只存正则化曲目和必要日期，不存 Cookie、音源 URL 或后台游标；账号变更/退出清掉对应私有缓存。跨日新星团入场、旧星团轻退场；不打断当前曲，不在后台替换当前队列，用户点击才切快照。`App` / `useStage` 的会话序列化按来源分支恢复旧快照，不能对虚拟 ID 调普通导入；恢复不自动开播。

### 3.2 无界：新增供曲会话，继续复用一个音频播放器

- **控制边界。** 主进程用 provider 会话保存 opaque cursor、seed、限流和来源回执；通过 `open/fill/close` IPC 传标准 `Track + recommendationContext`，不让渲染进程带任意 URL 或票据。前端播放会话区分「普通列表」和「星流」；只在星流接管 `next/prev/ended/失败前进`，不修改普通队列的顺序/随机环回逻辑。队列的「下一首」继续是显式插队，星流候选和历史是分区而不是伪歌单。退出恢复原列表、模式与定位。换平台、窗口关闭、快速切歌用会话代际和取消令牌忽略迟到结果。
- **预取仅限元数据。** 首批有 1 首可播候选即允许显式开始；当前曲之后未播候选 ≤3 时启动单飞补货，目标约 6–9 首、上限 12；不无限追满目标。全局推荐请求并发 ≤2、同平台 ≤1；每次触发每平台至多一页。连续空批或重复批达到 2 次就停补、提示没取到新歌，不忙等。选中曲目才走现有解析，不新增元数据批量取链；一次前进仅允许有限候选失败后停，避免自动扫队列烧接口。
- **混流不混音。** 首发单平台；后续只混合有续拉验证且用户选择的平台，用轮转加软上限避免单平台长期占满，慢平台不阻塞别家。先按 `platform:sourceId` 去重，跨平台按 ISRC 并核版本，或保守复用 `recordingMatch` 的标题、主唱、版本与时长校验；Live/录音室不同版本不合并，信息不足不硬并。比较当前曲、候选与近期历史，保留最初推荐上下文及其他等价 ID。音乐来源的授权与政策不过关则不可参与混流。
- **复用播放和歌词。** 仍走 `toBackendTrack` → `SongResolver` / `platformRouter` → `AudioPlayer` 到 `streamTrack` / `LyricService`；「平台推荐给你」和「实际音源来自」分开显示，无须改歌词算法。不能从别家推荐替代当前条目后假造反馈，不能因 UPC/名相近就跨版切源。QQ 权限/过期仍按原规则提示；未授权 Spotify/Apple/YT 没有本平台出声承诺。
- **离线与限流。** 有元数据仍不等于离线可播；网络恢复后继续、没可用音源时停住留当前歌/历史，显式「重试」或转回列表。429/平台风控尊重 `Retry-After`，无提示给逐步延长的冷却，不自动紧密重试；401 区分票据过期与暂时不可用，不循环续期。一个来源停供时不清其他平台或重复当前曲；所有来源停供时显示边界。
- **历史与反馈。** 「上一首」走会话已经实际开始播放的历史，往返不重拉、不写重复访问反馈；没有上一首时禁用，不回绕。建议默认只保会话内最近 50 项，让用户能清除；后续若做重启恢复，先明确历史范围并能关闭，退出账号清掉关联历史。首发只有本地「留下」与「本会话少推荐这首」，跳过只是导航；显式反馈且验证过的接口后加，使用推荐来源和原始上下文、区别不感兴趣与红心，默认不上传跳过/播放历史，不自动重放写操作。另有待确认的历史产品决定：`NOTES.md` 记录删除过收藏；因此「留下」是新会话能力，不复活旧全局收藏，更不自动改平台点赞。
- **导出独立验收。** 「留下」允许撤销、整理，保存前先预览目标平台可配对曲目和未匹配项，仅对用户选定账户显式确认后创建私有歌单；不能静默丢歌、重试重建或写错录音。没有稳定写接口或合规依据的平台可提供本地清单，不宣称能跨平台一键写；用专用测试账号验收写入，不用用户现有账号资料副本写真实服务。

## 4. 前端候选与取舍

| 方案 | 入口和行为 | 优点 | 不选 / 保留理由 |
|---|---|---|---|
| A. 推荐都进歌单栏 | 日推和精选放歌单 Dock，电台显示成队列列表 | 复用最多、无动效风险，键盘和低性能友好 | 听歌不整理歌单的人仍要找歌单；容易把实时流误认成固定列表。保留为低动效展示/错误退路。 |
| **B. 今日星团＋独立星流（推荐）** | 今日星团用星云熟悉的卡片表达有界快照；Dock/空状态另有星流，一眼区分「选一组歌」和「一直听」 | 刷新有日期语义，连续切歌有明确作用域；对已有用户无侵入，视觉与播放逻辑都可分步验收 | 多一个入口与状态机；需要防冲突。先平面候选/历史，再加空间运动。 |
| C. 扩展现在的漫游舞台 | 把电台融进星云，让滚轮直接切歌 | 少一层切换，星流叙事连贯 | 现有空间导航和「漫游歌词」语义会被挤掉，滚轮误换歌，视觉和队列需要同时上线。不开此路线。 |

- **星团。** 舞台有曲库时不混入普通曲目索引：先给入口/快照卡，用户展开后曲目才进入现有舞台。日期与平台用弱文字；跨日只淡出上一期入口，正在播的歌与队列不位移。精选/私人 Mix 显示自己的类型，不为凑齐「今天」假冒日推。
- **星流。** 当前曲最清晰，少量候选由远处靠近，已播从后方淡出；视窗只画有身份的邻近项（例如过去 2 首、未来最多 3 首），不做虚假无限远队列。滚轮在专用可聚焦舞台内才切歌，跨过一次阈值只走一首；上下方向键同理，输入框、Dock 滚动、歌词/弹层、全局原快捷键不被劫持。始终有明确上一首/下一首按钮和可读的当前项；降低动态效果、空间不足或 GPU 降级时用平面布局。留歌凝星可做一次短过渡，不用作 hover 或持续发光。
- **视觉边界。** 沿用 `NEBULA_UI_SYSTEM.md` §3/§4/§5/§6/§7/§8/§9.8：现有材质层级、歌词安全区、封面采样，无硬编码蓝；元素自身变亮/轻缩放，无 hover 底盘、外框或通用光晕。借穿行的景深/遮让，不把两套重动效叠着跑；歌词和播放条保留原职责。
- **空库默认。** 开关关闭一切不变。开关内，零歌单或零导入记录且有可用星流时，让「进入星流」成为首要按钮，仍由用户点才播放；不自动改首屏、不按「歌单少」猜用户意图。允许以后显式选择「启动时打开上次入口」，但不自动开始播放。无登录时保留现有空态/导入和公开精选入口，并标明个性化需要登录。

## 5. 全部都可独立提交的实施顺序

下表是估算（单工程师净工时，不含外部协议失效或政策核查等待）。每步保持实验关闭的默认体验，`pnpm build`＋`pnpm qa` 全绿才单独提交推送；动后端再加 `pnpm qa:backend` 并在同一提交更新 `PLATFORM_MATRIX.md`。开关实现时走既有默认隐藏的舞台实验室（`Ctrl+Shift+M` →「推荐流」），每个可体验的提交写清开启路径；不改 `docs/design/*`。

| 步骤 | 独立交付与验收 | 估算 / 依赖和风险 |
|---|---|---|
| B1 有界契约与网易云 | 只读适配器、快照缓存与 IPC，单测日期、账号隔离、断网旧快照、缺时长；不更改播放器。 | 1–2 天；网易云日界需跨日证据。 |
| B2 QQ 日推 | 动态 ID/上海日键、30 曲解析，货架没有当日卡则明确空；不转猜你喜欢。 | 1 天；依赖 B1、私人货架字段。 |
| B3 酷狗日推 | 独立 mapper/日期，验证歌手/秒毫秒/各档 hash；若字段不足单曲补资料，不在入列时取链。 | 1–2 天；依赖 B1、签名和字段确认。 |
| B4 私人 FM 会话 | 网易云 3 首续取、去重、会话关闭和冷却；假数据覆盖失败、迟到、断开、无库存。无反馈写入。 | 1–2 天；依赖 B1 类型；确认匿名/授权边界。 |
| B5 扩平台验证后逐家接 | 独立提交 QQ 第二批/节流、酷狗纯读证据、Apple 关系白名单；酷我、波点、汽水、Spotify、YT 按安全协议可用性逐项进入，不阻塞首发。 | 单家 1–3 天起；有界与无界分开，不能用平台热度排优先级。 |
| F1 推荐有界入口 | 开关内先复用 Dock 选歌单/空态，再把日推快照表现为星团；覆盖跨日、退出、恢复与默认关闭。 | 2–3 天；依赖 B1，B2/B3 接好后可见对应平台。 |
| F2 星流最小可用 | 首个单平台、按钮＋键盘、候选/历史分离、播放源不变；验证 `next/prev/ended`、失败上限、快切与退回。 | 2–3 天；依赖 B4；与普通队列交接是高风险点。 |
| F3 空间表现与滚轮 | 在 F2 之上加星流/凝星过渡、减少动态和窄屏；用真实资料副本、无头 Chrome 本机 GPU `--use-angle=d3d11` 每 0.5 秒截帧，逐张检查联络表，不进仓库。 | 2–4 天；动效预算、歌词遮挡、焦点与滚动冲突。 |
| F4 混流与留下 | 两家续拉通过后再开多平台选择；本地留下/撤销、可清历史。远端明确反馈与歌单导出各开独立提交，专用账号验收。 | 2–4 天（本地）；远端按平台另估，依赖合规、写接口和同一录音映射。 |

## 6. 一期接口（已实现，供前端接入）

入口名确认：有界「今日星团」、无界「星流」。`window.nebulaAPI` 下的方法使用现有 `{ok:true,data}` / `{ok:false,error}` 约定；对应 `nebula:recommend:*` 通道。启动默认关闭，关闭态除开关读取/变更外均返回 `recommendation-disabled`。未来舞台实验室只在用户显式启用时传 `true`；持久化偏好由前端负责。开关本身不读取推荐或预热，只有 `recommendConstellation` / `recommendFlowOpen` 等显式调用按需取数。关闭会丢弃当前会话及尚未返回的推荐答复；关闭不清播放队列/已存本地记录，不发反馈。

| 方法 | 参数与结果 | 前端接法 |
|---|---|---|
| `recommendEnabled` / `recommendSetEnabled` | 无参 / `enabled:boolean` → `boolean` | 舞台实验室开关；当前无 UI。 |
| `recommendConstellation` | `netease-daily`、`netease-playlists`、`qq-daily`、`qq-radar`、`kugou-daily`、`applemusic-mixes` → `ready` 带快照，或 `notLoggedIn` / `accountChanged` / `empty` / `unavailable` | `snapshot` 带 `platform/source/date/fetchedAt/refreshAt/stale`；`kind:'tracks'` 带 `tracks`，`kind:'playlists'` 只带摘要 `playlists`，点开用 `importPlaylistId(snapshot.platform,id)`。刷新只更新卡，不替换正在播放的队列。 |
| `recommendFlowOpen` | `netease-fm` / `qq-radio` / `bodian-recommend` → `{status:'open',state}`，或 `notLoggedIn` / `closed` | 同来源同登录复用活动会话，换来源结束旧会话；单来源，不混流。波点入口只叫「波点推荐」。 |
| `recommendFlowPeek` / `recommendFlowFill` | `id` → `FlowState` 或 `null` | `Peek` 读状态不发请求；`Fill` 在 ≤3 首且退避到期时尝试补一批。非强刷；按 `retryAt` 等待，不做逐帧轮询。 |
| `recommendFlowTake` | `id` → `{track,state}` 或 `null` | 取下一首；缺货时 `track:null`，已关闭时整个结果为 `null`。返回的候选通过现有 `resolveSong` 和播放/歌词链路处理；不为候选预取播放地址。 |
| `recommendFlowPlayed` / `recommendFlowFeedback` | `id,trackId` / `id,trackId,action` → `boolean` | 只认 `Take` 返回的统一 `track.id`；确认播放开始才 `Played`。`action` 是 `like/dislike/skip`，只本地记录，未实现远端写回。 |
| `recommendFlowClose` / `recommendFlowRecent` | `id` → `boolean` / 无参 → 当前登录可见的最近历史（新到旧） | 历史映射为 `{source,track,playedAt}`；后退用历史，不再向上游取同一首。 |

- `FlowState` 包含 `id/source/queue/history/status/retryAt?`。状态为 `ready/loading/waiting/empty/unavailable`；有候选时优先返回 `ready`。仅供曲库存补充，不接管现有播放器；以 `queue` 与 `retryAt` 渲染缺货或重试提示。失败或无新歌使用 2 秒起、上限 120 秒的指数退避；没有后台定时器、不回卷已播。`playedAt`、`retryAt` 等时间戳均为 Unix 毫秒。
- 刷新暂统一使用服务侧时区 `Asia/Shanghai` 06:00：未验证网易云、QQ 日推/雷达及酷狗各自的准确上游切点。QQ/酷狗有可读的上游日期时以其标记快照；酷狗曾在当地约 02:11 返回当天标记，不能把 06:00 当作上游事实。旧快照过期后按需刷新，同日复用，失败时只向相同凭据返回最近快照（`stale:true`，下一次最早约 60 秒后）；退出/切换或已有票据发生变化会失效，宁可少一次离线命中，也不串账号。两类记录只保存在本地应用资料，含身份指纹而非登录票据。每个来源保留最近一份快照；星流持久化上限 200 条已播和 200 条本地反馈。
- 曲目是现有后端 `Track`：保留平台原 ID、时长（秒）、专辑、封面与已有音质信息；规范 ISRC（如果上游给出）用 `extra.isrc`。空字段不捏造；没有给出 URL 之前 `originalUrl/fallbackUrl` 为空。推荐服务不改 `SongResolver`、旧歌单或歌词服务的行为。
- 资料副本抽验（取链每平台硬限 3 次）：网易云日推、普通方式打开第一份个性歌单、私人 FM；QQ 日推、雷达、猜你喜欢，各 1 首取链并解码出 2 秒非静音 PCM。酷狗日推 30 首具备基本元数据，限定现有网页取链一路的 3 首均 `NO_SOURCE`，未出声；未验证酷狗其他取链路线和跨平台换源。所有样本的推荐元数据均未见 ISRC。短段解码不等于整曲、物理扬声器或逐首歌词验收。

**第二期接口与实测补充。**

- Apple 私人 Mix 的快照日期是 Nebula 缓存日，不是每张 Mix 的更新日期；未验证上游周期，不标「每日更新」。目录按关系读 `personal-mix`，不提前加载曲目。点开沿原歌单轨道读 ID、专辑、封面、时长、ISRC；按同一资源的 `next` 分页，拒绝外域、错歌单、重复或倒退 offset。5 张中打开 1 张得到 25 首、25/25 有 ISRC；抽 3 首经网易云换源均解码通过。Apple 本平台没有直接取链，未尝试绕开 DRM。
- 波点低库存只串行发一个请求，不递增页码、不把返回的音频描述当 URL。`FlowState.endReason` 是 `empty`、`duplicate` 或 `upstream` 时，不再补货；已有曲目仍为 `ready`，耗尽后为 `status:'ended'`。显示停止原因，不自动重试；手动重开必须先 `Close` 再 `Open`。副本读到 6 首，抽 3 首均本平台解码通过。
- 酷狗 `snapshot.playbackHints[track.id]` 返回 `needs-fallback` 表示「需准备换源，原平台未保证」，不是永久不可播；`unplayable` 保留给有逐首证据的情形，本期不生成。前端入口提交前应显示该提示并允许使用现有换源；不能没有经过解析就标可播。新鲜与离线旧快照均带提示。本轮酷狗取链 2 次走 H5（一次 20018、一次返回可解码音频），随后另 2 首经 QQ 换源解码；未能确认地区、版权、权益中的具体拒绝原因，未验证其余路线。实测为每首约 2 秒非静音，不是整曲或逐首保证。
