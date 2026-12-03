<p align="center">
  <img src="build/icon.png" width="112" alt="Lyrae">
</p>

<h1 align="center">Lyrae</h1>

<p align="center">把散落在各个平台的歌，铺成一片可以漫游的封面星云。</p>

<p align="center">
  0.9.0 预发布 · Windows · macOS · Linux（实验性） · GPL-3.0 · <a href="README.en.md">English</a>
</p>

<p align="center">
  <img src="docs/media/hero.gif" width="880" alt="在封面星云里漫游，点开一首歌进入听音空间">
</p>

你的歌分散在好几个平台，各自锁在一张张列表里。Lyrae 把它们收进同一片没有边界的空间：每一首歌是一张封面。你在里面漫游、停下、放一首歌，整片空间随它的封面换色。

它只做一件事，并且认真对待：好好听完一首完整的歌。

## 封面星云

<img src="docs/media/nebula.png" width="880" alt="封面星云">

所有歌单汇成一片首尾相接的星云，默认按封面颜色铺开，也可以按歌手或随机排列。拖动就能漫游，滚轮缩放；拉近时，镜头中心的透镜会放大经过正中的封面。搜索一首歌，镜头会直接飞到它所在的星团。

## 九个平台，一个曲库

网易云音乐、QQ 音乐、酷狗音乐、酷我音乐、波点音乐、汽水音乐、Spotify、YouTube Music、Apple Music。用你自己的账号登录，各平台的歌单会汇进同一个曲库，也可以把几张歌单整合成一张。

某首歌在当前平台放不了，Lyrae 会去你已登录的其他平台寻找同一录音，并标明来源。找不到有权限的完整版本，就安静地跳过——它只播完整的一首歌，不拿试听片段充数，也不绕过任何平台的会员权限。

## 歌词是主角

<img src="docs/media/lyrics.png" width="880" alt="聆听模式下的歌词舞台">

歌词逐字随歌声点亮，可以显示翻译、罗马音和日语汉字注音。哪个平台缺了逐字时间轴或翻译，就从同一录音的其他平台补齐。

鼠标停住几秒，星云退后，歌词走上前台。歌词有三种舞台：

- **漫游**：歌词在星云之间浮现、流动；
- **版面**：一页一种排版，像翻一本杂志；
- **穿行**：歌词悬在纵深里，镜头从中穿过。

## 光与空间

<img src="docs/media/space.png" width="880" alt="听音空间">

点开播放条，进入整屏的听音空间：大封面在左，逐字歌词在右，歌曲详情、歌手页和评论都在同一处原地展开。

背景跟着正在播放的歌：可以是封面取色的环境光、封面的虚影，也可以换成你自己的图片、视频或 Wallpaper Engine 壁纸。界面有液态玻璃和磨砂两种材质；液态玻璃的边缘会折射身后的画面。

也支持导入本地音乐，以及浏览各平台的每日推荐。

## 下载

第一个公开版本 0.9.0 即将在 [Releases](https://github.com/violetsnowl/Lyrae/releases) 发布，目前处于预发布阶段。

- **Windows**：下载 `Lyrae-Setup-<版本>.exe`，双击安装。安装包暂未签名，Windows 可能提示「已保护你的电脑」，点「更多信息」→「仍要运行」。之后的新版本会在应用内自动下载，退出时安装。
- **macOS**：按芯片下载 `arm64`（Apple 芯片）或 `x64`（Intel）的 `.dmg`，把 Lyrae 拖进「应用程序」。应用未经苹果公证，第一次打开如果被系统拦下，请到「系统设置 → 隐私与安全性」里点「仍要打开」；如果提示「已损坏」，在终端执行 `xattr -cr /Applications/Lyrae.app` 后再打开。有新版本时，应用会提示你去下载。
- **Linux**（实验性）：下载 `.AppImage`，加上可执行权限后运行。

## 使用声明

- Lyrae 是运行在你电脑上的客户端。它不提供、不托管、不分发任何音频；所有在线内容都由你的电脑直接向原平台请求，歌词和封面只在本机缓存。
- Lyrae 尊重各平台的版权与付费权限：不绕过会员限制，不做加密破解或反爬绕过，不以试听片段冒充完整曲目。
- Lyrae 是独立的开源项目，与上述任何音乐平台都没有隶属或合作关系。各平台名称与商标归各自所有者所有。
- 请在遵守各平台服务条款和当地法律法规的前提下使用。

## 从源码运行

需要 Node.js 24 与 pnpm 11。

```bash
pnpm install
pnpm build:desktop
pnpm desktop
```

打包、架构和设计规范在 [`docs/`](docs/README.md)。欢迎在 [Issues](https://github.com/violetsnowl/Lyrae/issues) 里反馈问题。

## 许可证

代码以 [GPL-3.0](LICENSE) 授权。依据 GPL-3.0 第 7 条 (e) 款，名称「Lyrae」与 Lyrae 图标不在代码授权范围内，详见 [TRADEMARKS.md](TRADEMARKS.md)：你可以自由使用、修改和分发代码，但发布修改版时请换一个名字和图标。

## 致谢

Lyrae 站在许多开源项目的肩膀上，其中包括 [Electron](https://www.electronjs.org/)、[React](https://react.dev/)、[Vite](https://vite.dev/)、[NeteaseCloudMusicApi Enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced)、[kuromoji.js](https://github.com/takuyaa/kuromoji.js) 和 [music-metadata](https://github.com/Borewit/music-metadata)。
