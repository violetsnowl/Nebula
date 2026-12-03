<p align="center">
  <img src="build/icon.png" width="112" alt="Lyrae">
</p>

<h1 align="center">Lyrae</h1>

<p align="center">A desktop music player that unfolds your cross-platform library into an endless nebula of album covers.</p>

<p align="center">
  0.9.0 Pre-release · Windows · macOS · Linux (Experimental) · GPL-3.0 · <a href="README.md">中文</a>
</p>

<p align="center">
  <img src="docs/media/hero.gif" width="880" alt="Drifting through the cover nebula and opening a track in the Listening Space">
</p>

Your music lives scattered across services, locked inside endless vertical lists. Lyrae gathers it into a single borderless space where every track is a cover—roam freely, pause on a record, and let its color light the room.

It sets out to do one thing well: let you listen to a complete track, without distraction.

## The Cover Nebula

<img src="docs/media/nebula.png" width="880" alt="Cover Nebula">

All of your playlists unfold into a seamless, wrap-around nebula. By default, tracks arrange themselves by cover color, or you can reorganize them by artist or at random. Drag to drift, scroll to zoom; as you move in, a central optical lens gently magnifies the record beneath it. Search for a song and the camera glides straight to its cluster.

## Nine Services, One Library

Sign in with your own accounts on **Spotify**, **Apple Music**, and **YouTube Music**, alongside six major Chinese streaming services (**NetEase Cloud Music**, **QQ Music**, **Kugou**, **Kuwo**, **Bodian**, and **Qishui**). Playlists from every service flow into one unified library, and multiple playlists can be merged into a single collection.

When a track is unavailable on its original service, Lyrae uses **same-recording fallback** to locate the exact recording on another service you are signed into, clearly labeling the source. If no full track is accessible under your accounts, it moves on quietly—Lyrae plays complete songs only, never substituting previews or bypassing paywalls.

## Lyrics Take the Stage

<img src="docs/media/lyrics.png" width="880" alt="Lyrics stage in Listening Mode">

Word-by-word synced lyrics light up in time with the vocals, with translations, romanization, and furigana for Japanese. Whenever a service lacks word-level timing or translations, Lyrae fills in the missing layers from the same recording on your other signed-in services.

Leave the cursor still for a few seconds to enter Listening Mode: the nebula recedes and the lyrics step forward across three distinct stages:

- **Drift**: lines surface and flow softly among the covers;
- **Editorial**: each screen composes a fresh typographic spread, like turning the pages of a magazine;
- **Spatial**: lyrics suspend in depth as the camera moves through them.

## Light & Space

<img src="docs/media/space.png" width="880" alt="Listening Space">

Open the player bar to step into the full-screen Listening Space: the cover sits large on the left, synced lyrics read cleanly on the right, and track metadata, artist profiles, and comments open in place without breaking flow.

The backdrop responds to whatever is playing—ambient light sampled from the cover, a diffused cover silhouette, or your own image, video, or Wallpaper Engine scene. The interface comes in two materials, liquid glass and frosted glass; liquid glass refracts whatever sits behind its edges.

Lyrae also supports local music imports and daily recommendation feeds from your connected services.

## Download

The first public pre-release (`0.9.0`) is coming soon to [Releases](https://github.com/violetsnowl/Lyrae/releases).

- **Windows**: Download `Lyrae-Setup-<version>.exe` and run the installer. Because the installer is not yet code-signed, Windows SmartScreen may show "Windows protected your PC"—select **More info** → **Run anyway**. Future updates download automatically inside the app and apply on exit.
- **macOS**: Download the `.dmg` matching your architecture (`arm64` for Apple Silicon, `x64` for Intel) and drag Lyrae into **Applications**. Because the build is not yet notarized, if Gatekeeper blocks the first launch, open **System Settings → Privacy & Security** and click **Open Anyway**; if macOS reports the app as damaged, run `xattr -cr /Applications/Lyrae.app` in Terminal and launch again. When a newer version is available, the app will prompt you to download it.
- **Linux** *(Experimental)*: Download the `.AppImage`, mark it executable, and run it directly.

## Notice

- Lyrae is a local desktop client. It does not host, store, or distribute audio; all streaming content is requested directly by your machine from the original platforms. Lyrics and cover art are cached locally only.
- Lyrae respects platform licensing and paid tiers: it does not bypass subscriptions, decrypt protected streams, circumvent anti-scraping measures, or substitute preview clips for full tracks.
- Lyrae is an independent open-source project unaffiliated with any of the music services listed above. All service names and trademarks belong to their respective owners.
- Use Lyrae in accordance with each platform's terms of service and applicable local laws.

## Build from Source

Requires Node.js 24 and pnpm 11.

```bash
pnpm install
pnpm build:desktop
pnpm desktop
```

Packaging, architecture, and design system documentation live in [`docs/`](docs/README.md). Bug reports and feedback are welcome in [Issues](https://github.com/violetsnowl/Lyrae/issues).

## License

The source code is licensed under [GPL-3.0](LICENSE). Under Section 7(e) of the GPL-3.0, the name **Lyrae** and the Lyrae icon are excluded from the code license—see [TRADEMARKS.md](TRADEMARKS.md) for details. You are free to use, modify, and redistribute the code, provided modified builds use a distinct name and icon.

## Acknowledgments

Lyrae is built on the work of many open-source projects, including [Electron](https://www.electronjs.org/), [React](https://react.dev/), [Vite](https://vite.dev/), [NeteaseCloudMusicApi Enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced), [kuromoji.js](https://github.com/takuyaa/kuromoji.js), and [music-metadata](https://github.com/Borewit/music-metadata).
