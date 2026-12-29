//! 洛雪（LX Music）自定义源兼容层。
//!
//! - `store`：导入的源脚本与启用状态，保存在应用数据目录 `lx_sources/` 并内存缓存脚本文本。
//! - `host`：本地 HTTP 宿主，为隔离 iframe 提供 runner 页面、源脚本及 `lx.request` 代理。
//! - `crypto`：`lx.utils.crypto` / `zlib` 能力实现。
//!
//! 源脚本只在 iframe 里运行，拿不到 Tauri IPC 与主窗口上下文；宿主对脚本
//! 发起的 HTTP 请求做了协议、内网地址与响应大小限制。

mod crypto;
mod host;
mod store;

pub use host::LxHost;
pub use store::{LxPlatformCaps, LxSourceMeta, LxStore};
