<div align="center">

<img src="docs/assets/hero-zh.svg" alt="Opal · 琉音" width="100%" />

<br />
<br />

<img src="src-tauri/icons/icon.png" alt="Opal Icon" width="84" height="84" />

<h3>Opal · 琉音</h3>

<p>
  <strong>把液态玻璃光影、逐字歌词与无损流媒装进不到 5 MB 安装包的跨端音乐播放器</strong>
</p>

<p>
  <a href="README.md"><img src="https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-fb7185?style=for-the-badge" alt="简体中文" /></a>
  <a href="README_EN.md"><img src="https://img.shields.io/badge/Language-English-6366f1?style=for-the-badge" alt="English" /></a>
</p>

<p>
  <a href="https://github.com/pureWeather/Opal/releases/latest">
    <img src="https://img.shields.io/github/v/release/pureWeather/Opal?style=flat-square&logo=github&color=fb7185&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC" alt="Latest Release" />
  </a>
  <a href="https://github.com/pureWeather/Opal/releases">
    <img src="https://img.shields.io/github/downloads/pureWeather/Opal/total?style=flat-square&color=c084fc&label=%E6%80%BB%E4%B8%8B%E8%BD%BD%E9%87%8F" alt="Total Downloads" />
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
  <a href="#-核心亮点">核心亮点</a> •
  <a href="#-界面一览">界面一览</a> •
  <a href="#-下载与安装">下载与安装</a> •
  <a href="#-系统架构">系统架构</a> •
  <a href="#-本地开发与构建">本地开发</a> •
  <a href="#-免责声明">免责声明</a>
</p>

</div>

---

## ✨ 核心亮点

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>🎵 双平台聚合直连</h4>
      原生聚合 <strong>网易云音乐</strong> 与 <strong>QQ 音乐</strong>，支持二维码扫码与 Cookie 登录；每日推荐、大家都在听、精选歌单、排行榜、我的歌单与跨平台聚合搜索一站切换，分片缓存让切换分类跟手顺滑。
    </td>
    <td width="50%" valign="top">
      <h4>🌊 流体封面与景深逐字歌词</h4>
      同源代理提取专辑主色调驱动多层流体光影画布；完整解析 <strong>YRC / QRC</strong> 逐字卡拉 OK 时间轴、双语译文与顶部 <strong>作词 / 作曲 / 编曲 / 制作人</strong> 元信息，支持方图、黑胶与光盘形态切换。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🪄 灰歌智能替补 &amp; 洛雪自定义音源</h4>
      遇到版权灰歌或 30 秒试听片段时，自动按歌名、歌手与时长跨平台打分匹配替补无损源（也支持手动指定并记住映射）；内置 <strong>LX Music（洛雪）</strong> `.js` 自定义音源沙盒解析器。
    </td>
    <td width="50%" valign="top">
      <h4>💬 双平台热评与楼中楼展开</h4>
      桌面端右侧悬浮液态玻璃评论抽屉 + 移动端沉浸评论页，支持最热 / 最新排序、右键单曲直达评论（带评论数提示）、添加到下一首播放，以及双平台 <strong>楼中楼回复展开</strong>。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>⚡ Rust 流式代理与自定义缓存目录</h4>
      本地 Rust HTTP 代理支持 Range 分段拖拽寻址与 LRU 磁盘缓存，完整覆盖标准 / 高品 / 无损 FLAC / Hi-Res 音质档位；桌面端支持原生目录选择、<strong>跨盘自动迁移已有缓存</strong>、一键打开目录与恢复默认。
    </td>
    <td width="50%" valign="top">
      <h4>📱 Windows &amp; Android 原生融合</h4>
      <strong>Windows</strong> 接入 SMTC 系统媒体控制、托盘驻留与全局媒体键，提供 NSIS 安装版与单文件便携版；<strong>Android</strong> 内置 Kotlin <strong>Media3</strong> 原生后台音频服务、锁屏控制与系统返回手势适配。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🔄 内置版本检查与安全更新</h4>
      自动拉取最新 Release 清单并进行 <strong>SHA-256</strong> 完整性校验，支持实时下载进度条；Windows 自动识别安装版 / 便携版，下载校验完成后弹出「稍后重启 / 立即重启」二次确认，安全覆盖不闪退。
    </td>
    <td width="50%" valign="top">
      <h4>🪶 极轻体积与纯本地数据</h4>
      零自建云端服务器，播放队列、歌单状态、缓存索引、替补映射与设置全存本地 SQLite，支持一键 JSON 备份导出与导入；Windows NSIS 安装包仅 <strong>~4.8 MB</strong>。
    </td>
  </tr>
</table>

---

## 🖼️ 界面一览

<div align="center">
  <img src="docs/assets/preview-immersive.png" alt="Opal 沉浸式播放页预览" width="90%" />
  <br />
  <sub>沉浸播放页：动态封面流体光影 · 实时无损音质档位 · 景深逐字歌词与词曲元信息</sub>
</div>

---

## 📥 下载与安装

前往 [**GitHub Releases**](https://github.com/pureWeather/Opal/releases/latest) 获取最新版本：

| 平台 | 产物文件名 | 形式 | 说明 |
| :--- | :--- | :--- | :--- |
| **Windows x64** | `Opal-v*-windows-x64-setup.exe` | NSIS 安装包（推荐） | 安装版支持应用内静默下载校验并确认后覆盖升级 |
| **Windows x64** | `Opal-v*-windows-x64-portable.zip` | 绿色便携包 | 解压即用，内置 `portable` 标记，数据独立不写系统目录 |
| **Windows x64** | `Opal-v*-windows-x64-portable.exe` | 单文件便携版 | 单可执行文件，自动更新时同步支持原地安全替换 |
| **Android ARM64** | `Opal-v*-arm64.apk` | 已签名 APK | 适配主流 64 位安卓手机，内置 Media3 后台播控与锁屏通知栏 |

> 💡 **提示**：打开应用后，在「设置 → 检查更新」即可随时检测并升级到最新 Release。

---

## 🏗️ 系统架构

```mermaid
flowchart LR
  subgraph UI["前端自适应界面 · React 19 + TypeScript + Vite"]
    Desk["桌面端外壳<br/>侧栏 · 悬浮胶囊 · 沉浸页 · 评论抽屉"]
    Mob["移动端外壳<br/>手势沉浸页 · 触控歌词定位 · 底部导航"]
  end

  subgraph Bridge["Tauri v2 IPC & 事件桥"]
    Cmd["Commands / Events"]
  end

  subgraph Core["Rust Cargo Workspace 核心层"]
    Engine["player-engine<br/>SQLite 持久化 · 队列状态机<br/>本地流式代理 · LRU 缓存迁移 · 跨源匹配"]
    Netease["provider-netease<br/>WEAPI / EAPI · YRC 逐字歌词 · 评论"]
    QQ["provider-qqmusic<br/>Sign RPC · QRC 逐字歌词 · 评论"]
    Lx["lx runner<br/>洛雪 .js 音源沙盒与密码原语"]
    Upd["updater<br/>Release 清单 · SHA-256 校验 · 静默覆盖"]
  end

  subgraph Native["系统原生能力"]
    Win["Windows<br/>SMTC · 托盘 · 全局媒体键 · COM 目录选择"]
    And["Android<br/>Kotlin Media3 前台音频服务 · 锁屏通知栏"]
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
<summary>📂 <b>点击展开仓库目录结构</b></summary>

```text
Opal/
├── crates/
│   ├── provider-core/       # 统一音乐模型、Provider Trait 与 LRC/YRC/QRC 歌词/词曲解析
│   ├── provider-netease/    # 网易云音乐协议、加解密、扫码登录、歌单与楼中楼评论
│   ├── provider-qqmusic/    # QQ 音乐 RPC 签名、扫码登录、无损取流与评论
│   └── player-engine/       # SQLite 状态库、播放队列、跨平台灰歌匹配、HTTP 流式缓存代理
├── src/                     # React 19 + TypeScript 桌面/移动自适应前端界面
│   ├── components/          # 沉浸播放页、流体画布、景深歌词、音质菜单、评论抽屉、波浪进度条
│   ├── pages/               # 首页、搜索、排行榜、歌单、每日推荐、最近播放、缓存管理
│   ├── dialogs/             # 账号扫码、设置、更新进度/确认、手动换源
│   ├── services/            # Tauri IPC 封装与洛雪音源桥接
│   └── state/               # 全局状态与原生音频/媒体键事件同步
├── src-tauri/               # Tauri v2 壳层、Windows SMTC/托盘/COM、更新器与 Android Media3 插件
├── scripts/                 # Windows / Android 打包与 Release 清单生成脚本
└── docs/                    # 架构资产与任务记录
```

</details>

---

## 🛠️ 本地开发与构建

<details>
<summary>🔧 <b>环境准备与常用命令（点击展开）</b></summary>

### 前置依赖
- **Node.js 20+** 与 **pnpm**
- **Rust 工具链**（支持 Rust 2024 Edition）与 Windows MSVC Build Tools
- 构建 Android APK 时需额外准备 **JDK 21**、**Android SDK / NDK** 与 Rust `aarch64-linux-android` target

### 常用命令

```bash
# 1. 安装前端依赖
pnpm install

# 2. 启动桌面端开发模式
pnpm tauri dev

# 3. 前端类型检查与构建
pnpm typecheck && pnpm build

# 4. 运行 Rust 全工作区测试
cargo test --workspace

# 5. 一键打包 Windows 安装版/便携版 + Android ARM64 APK 并生成 release/latest.json
pwsh -File scripts/release.ps1 -Version 0.1.5 -Notes "本次更新说明"
```

</details>

---

## 📌 免责声明

- 本项目仅供个人学习与跨端桌面/移动音频客户端技术研究，**不托管、不分发任何受版权保护的音频内容**。
- 所有账号凭据、播放历史与缓存文件仅保存在用户本机，项目不收集任何用户隐私数据。
- 请尊重音乐创作者与版权方权益，支持正版音乐服务。

---

<div align="center">

如果 **Opal · 琉音** 让你的听歌体验更舒服了一点，欢迎点一颗 ⭐ **Star** 支持！

<br />

<img src="docs/assets/footer-wave.svg" alt="Opal Wave" width="100%" />

</div>
