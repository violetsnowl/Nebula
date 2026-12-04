# 更新记录

写给使用者的版本说明。[English](#english)

## 0.9.0 — 即将发布（预发布）

第一个公开版本。

### 曲库

- 支持九个平台：网易云音乐、QQ 音乐、酷狗音乐、酷我音乐、波点音乐、汽水音乐、Spotify、YouTube Music、Apple Music。用你自己的账号登录，各平台的歌单汇进同一个曲库，也可以把几张歌单合成一张。
- 某首歌在当前平台放不了，会去你已登录的其他平台寻找同一录音，并标明来源。找不到有权限的完整版本就跳过，不拿试听片段充数。
- 可以导入本地音乐，也可以浏览各平台的每日推荐。

### 封面星云

- 所有歌单铺成一片首尾相接的封面星云，按封面颜色、歌手或随机排列。
- 拖动漫游，滚轮缩放；拉近时，镜头中心的透镜会放大经过正中的封面。
- 搜索一首歌，镜头会飞到它所在的星团。

### 歌词

- 逐字歌词，可以显示翻译、罗马音和日语汉字注音。某个平台缺了逐字时间轴或翻译，就从同一录音的其他平台补齐。
- 鼠标停住几秒进入聆听模式，歌词有三种舞台：漫游、版面、穿行。

### 听音空间

- 整屏的听音空间：大封面在左，逐字歌词在右，歌曲详情、歌手页和评论在原地展开。
- 背景可以是封面取色的环境光、封面的虚影，也可以换成你自己的图片、视频或 Wallpaper Engine 壁纸（Windows）。界面有液态玻璃和磨砂两种材质。

### 桌面

- Windows 版新版本会在应用内自动下载，退出时安装；macOS 版有新版本时会提示你去下载；Linux 版是 AppImage（实验性）。
- 接入系统媒体控制：键盘媒体键、Windows 的媒体浮窗和锁屏、macOS 的控制中心，都能看到并控制正在播放的歌。
- Windows 任务栏缩略图下方有上一首、播放 / 暂停、下一首三个按钮。
- 窗口栏由 Lyrae 自己绘制，星云铺满到窗口顶边。点关闭会缩到系统托盘继续播放，从托盘图标重新打开；托盘菜单可以切歌、显示窗口或退出。设置里可以改成点关闭直接退出，也可以打开「开机时启动」（默认关）。

### 已知限制

- 安装包暂未签名，也没有经过苹果公证，第一次打开会被系统拦下。处理办法见 README 的[下载](README.md#下载)一节。
- Linux 版还没有充分测试。

---

## English

Release notes for people who use Lyrae.

### 0.9.0 — coming soon (pre-release)

The first public version.

**Library**

- Nine services: Spotify, Apple Music, YouTube Music, NetEase Cloud Music, QQ Music, Kugou, Kuwo, Bodian and Qishui. Sign in with your own accounts and their playlists flow into one library; you can also merge several playlists into one.
- When a song won't play on its own service, Lyrae looks for the same recording on your other signed-in services and labels the source. If no full version is available, it skips the song. It never plays a preview clip in its place.
- Import local files, and browse each service's daily recommendations.

**Cover nebula**

- Every playlist unfolds into one seamless, wrap-around nebula of covers, laid out by cover color, by artist or at random.
- Drag to drift and scroll to zoom; zoom in and the lens at the center magnifies the cover passing beneath it.
- Search for a song and the camera flies to its cluster.

**Lyrics**

- Word-by-word lyrics with translations, romanization and furigana for Japanese. Missing timing or translations are filled in from the same recording on another service.
- Leave the cursor still for a few seconds to enter Listening Mode, with three lyric stages: Drift, Editorial and Spatial.

**Listening Space**

- A full-screen Listening Space: the cover on the left, word-by-word lyrics on the right, with track details, artist pages and comments opening in place.
- The backdrop can be ambient light sampled from the cover, a soft ghost of it, or your own image, video or Wallpaper Engine scene (Windows). The interface comes in liquid glass or frosted glass.

**Desktop**

- On Windows, new versions download inside the app and install when you quit; on macOS, the app tells you when a new version is out; Linux gets an AppImage (experimental).
- System media controls: media keys, the Windows media flyout and lock screen, and macOS Control Center all show and control the current song.
- Previous, play / pause and next buttons under the Windows taskbar thumbnail.
- Lyrae draws its own window controls, so the nebula reaches the very top of the window. Closing the window tucks Lyrae into the system tray and keeps the music playing; the tray menu skips tracks, reopens the window or quits. Settings let you make close quit instead, and turn on launch at startup (off by default).

**Known limitations**

- The installers are not code-signed or notarized yet, so the first launch is blocked by the system. See [Download](README.en.md#download) in the README for what to do.
- The Linux build has not been tested much yet.
