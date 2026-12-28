<div align="center">

<img src="docs/assets/hero-en.svg" alt="Opal · Cross-Platform Music Player" width="100%" />

<br />
<br />

<img src="src-tauri/icons/icon.png" alt="Opal Icon" width="84" height="84" />

<h3>Opal · 琉音</h3>

<p>
  <strong>Liquid-glass aesthetics, fluid cover ambience, word-level karaoke lyrics, and Hi-Res dual-platform playback — packed into a ~4.8 MB installer.</strong>
</p>

<p>
  <a href="README.md"><img src="https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-fb7185?style=for-the-badge" alt="简体中文" /></a>
  <a href="README_EN.md"><img src="https://img.shields.io/badge/Language-English-6366f1?style=for-the-badge" alt="English" /></a>
</p>

<p>
  <a href="https://github.com/pureWeather/Opal/releases/latest">
    <img src="https://img.shields.io/github/v/release/pureWeather/Opal?style=flat-square&logo=github&color=fb7185&label=Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/pureWeather/Opal/releases">
    <img src="https://img.shields.io/github/downloads/pureWeather/Opal/total?style=flat-square&color=c084fc&label=Downloads" alt="Total Downloads" />
  </a>
  <a href="https://github.com/pureWeather/Opal/stargazers">
    <img src="https://img.shields.io/github/stars/pureWeather/Opal?style=flat-square&color=f59e0b&label=Stars" alt="GitHub Stars" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20Android%20ARM64-38bdf8?style=flat-square" alt="Platform" />
</p>

<p>
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-2024%20Edition-DEA584?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111827" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Android-Kotlin%20Media3-3DDC84?style=flat-square&logo=android&logoColor=111827" alt="Android Media3" />
</p>

<p>
  <a href="#-highlights">Highlights</a> •
  <a href="#-preview">Preview</a> •
  <a href="#-downloads">Downloads</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-development--build">Development</a> •
  <a href="#-disclaimer">Disclaimer</a>
</p>

</div>

---

## ✨ Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>🎵 Unified Dual-Platform Library</h4>
      Native support for <strong>NetEase Cloud Music</strong> and <strong>QQ Music</strong> with QR &amp; cookie login. Daily mixes, trending picks, curated playlists, charts, personal playlists, and unified search live seamlessly under one roof with instant cached tab switching.
    </td>
    <td width="50%" valign="top">
      <h4>🌊 Fluid Cover Canvas &amp; Word-by-Word Lyrics</h4>
      Same-origin palette extraction drives a multi-layer animated cover glow. Full <strong>YRC / QRC</strong> syllable-timed karaoke highlighting, bilingual translations, top-mounted <strong>songwriter / producer credits</strong>, plus Square, Vinyl, and Disc artwork modes.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🪄 Smart Grey-Track Fallback &amp; LX Sources</h4>
      Automatically scores and substitutes unavailable or 30s-trial tracks across platforms using title, artist, and duration matching (with saved manual overrides), alongside a sandboxed runner for custom <strong>LX Music</strong> `.js` sources.
    </td>
    <td width="50%" valign="top">
      <h4>💬 Dual-Platform Comments &amp; Nested Replies</h4>
      Desktop floating liquid-glass comments drawer and mobile full-screen sheet supporting Hot / Latest sorting, right-click track context menus with comment counts, Play Next insertion, and expandable <strong>nested floor replies</strong>.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>⚡ Rust Streaming Proxy &amp; Custom Cache Directory</h4>
      Local Rust HTTP proxy with Range seeking and disk LRU caching across Standard, High, Lossless FLAC, and Hi-Res tiers. Desktop supports native folder picking, <strong>automatic cross-drive cache migration</strong>, open-in-Explorer, and reset-to-default.
    </td>
    <td width="50%" valign="top">
      <h4>📱 Native Windows &amp; Android Integration</h4>
      <strong>Windows</strong> features SMTC media controls, tray residency, global media hotkeys, NSIS installer, and portable builds. <strong>Android</strong> bundles a Kotlin <strong>Media3</strong> foreground audio service with lock-screen media controls and system back handling.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🔄 Built-In Verified Self-Updater</h4>
      Fetches the latest Release manifest with strict <strong>SHA-256</strong> verification and a live download progress bar. Automatically detects Windows Installer vs. Portable mode and prompts for explicit restart confirmation after verification.
    </td>
    <td width="50%" valign="top">
      <h4>🪶 Ultra-Light &amp; Local-First</h4>
      Zero cloud backend required. Queue state, preferences, cache index, fallback mappings, and JSON backup import/export all run locally on SQLite — with a Windows NSIS installer under <strong>~4.8 MB</strong>.
    </td>
  </tr>
</table>

---

## 🖼️ Preview

<div align="center">
  <img src="docs/assets/preview-immersive.png" alt="Opal Immersive Player Preview" width="90%" />
  <br />
  <sub>Immersive Player: dynamic fluid cover ambience · real playback quality indicator · depth karaoke lyrics &amp; song credits</sub>
</div>

---

## 📥 Downloads

Grab the latest builds from [**GitHub Releases**](https://github.com/pureWeather/Opal/releases/latest):

| Platform | Artifact | Format | Notes |
| :--- | :--- | :--- | :--- |
| **Windows x64** | `Opal-v*-windows-x64-setup.exe` | NSIS Installer (Recommended) | Supports verified in-app updates with restart confirmation |
| **Windows x64** | `Opal-v*-windows-x64-portable.zip` | Portable Archive | Extract and run with bundled `portable` marker |
| **Windows x64** | `Opal-v*-windows-x64-portable.exe` | Single-File Portable | Standalone binary with automatic in-place update replacement |
| **Android ARM64** | `Opal-v*-arm64.apk` | Signed APK | Built for 64-bit Android devices with Media3 background playback |

> 💡 **Tip**: Open **Settings → Check for Updates** inside Opal anytime to pull the newest release automatically.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph UI["Adaptive Frontend · React 19 + TypeScript + Vite"]
    Desk["Desktop Shell<br/>Sidebar · Floating Capsule · Immersive View · Comments Drawer"]
    Mob["Mobile Shell<br/>Gesture Immersive View · Scrubbable Lyrics · Bottom Nav"]
  end

  subgraph Bridge["Tauri v2 IPC & Event Bridge"]
    Cmd["Commands / Events"]
  end

  subgraph Core["Rust Cargo Workspace Core"]
    Engine["player-engine<br/>SQLite Store · Queue FSM<br/>HTTP Stream Proxy · Cache Migration · Cross-Source Matcher"]
    Netease["provider-netease<br/>WEAPI / EAPI · YRC Lyrics · Comments"]
    QQ["provider-qqmusic<br/>Sign RPC · QRC Lyrics · Comments"]
    Lx["lx runner<br/>Sandboxed LX Music .js Source Host"]
    Upd["updater<br/>Manifest · SHA-256 Verification · Silent Upgrade"]
  end

  subgraph Native["OS Native Bridges"]
    Win["Windows<br/>SMTC · Tray · Global Hotkeys · COM Folder Picker"]
    And["Android<br/>Kotlin Media3 Foreground Service · Lock-Screen Controls"]
  end

  UI <--> Bridge
  Bridge <--> Core
  Engine --> Netease
  Engine --> QQ
  Core <--> Native

  classDef ui fill:#1e1b4b,stroke:#818cf8,color:#e0e7ff,stroke-width:1.5px;
  classDef bridge fill:#3b0764,stroke:#c084fc,color:#f3e8ff,stroke-width:1.5px;
  classDef core fill:#3f0d1f,stroke:#fb7185,color:#ffe4e6,stroke-width:1.5px;
  classDef native fill:#0c4a6e,stroke:#38bdf8,color:#e0f2fe,stroke-width:1.5px;
  class Desk,Mob ui;
  class Cmd bridge;
  class Engine,Netease,QQ,Lx,Upd core;
  class Win,And native;
```

<details>
<summary>📂 <b>Click to view Repository Structure</b></summary>

```text
Opal/
├── crates/
│   ├── provider-core/       # Unified track/lyric models, Provider trait, LRC/YRC/QRC & credits parser
│   ├── provider-netease/    # NetEase protocol, crypto, QR auth, playlists, nested comments
│   ├── provider-qqmusic/    # QQ Music signed RPC, QR auth, lossless streams, comments
│   └── player-engine/       # SQLite persistence, queue engine, fallback matcher, streaming cache proxy
├── src/                     # React 19 + TypeScript adaptive desktop/mobile UI
│   ├── components/          # Immersive player, fluid canvas, depth lyrics, quality menu, comments drawer
│   ├── pages/               # Home, Search, Charts, Playlists, Daily Mix, Recent, Cache Manager
│   ├── dialogs/             # QR Auth, Settings, Updater progress & confirmation, Manual Fallback
│   ├── services/            # Tauri IPC wrappers & LX Music source bridge
│   └── state/               # Central store & native media/hotkey event synchronization
├── src-tauri/               # Tauri v2 host, Windows SMTC/Tray/COM, self-updater, Android Media3 plugin
├── scripts/                 # Windows & Android release build + manifest scripts
└── docs/                    # Visual assets and milestone notes
```

</details>

---

## 🛠️ Development & Build

<details>
<summary>🔧 <b>Prerequisites & Common Commands (Click to expand)</b></summary>

### Prerequisites
- **Node.js 20+** and **pnpm**
- **Rust toolchain** (Rust 2024 Edition) and Windows MSVC Build Tools
- For Android builds: **JDK 21**, **Android SDK / NDK**, and the `aarch64-linux-android` Rust target

### Commands

```bash
# 1. Install frontend dependencies
pnpm install

# 2. Run desktop app in development mode
pnpm tauri dev

# 3. Typecheck and build frontend bundle
pnpm typecheck && pnpm build

# 4. Run all Rust workspace tests
cargo test --workspace

# 5. Build Windows Installer/Portable + Android ARM64 APK and generate release/latest.json
pwsh -File scripts/release.ps1 -Version 0.1.5 -Notes "Release notes"
```

</details>

---

## 📌 Disclaimer

- This project is intended solely for personal learning and cross-platform audio client research. It **does not host or distribute any copyrighted audio content**.
- All credentials, playback history, and cached files remain strictly on the user's local device.
- Please respect artists and copyright holders and support official music services.

---

<div align="center">

If **Opal** makes listening to music feel a little smoother, consider dropping a ⭐ **Star**!

<br />

<img src="docs/assets/footer-wave.svg" alt="Opal Wave" width="100%" />

</div>
