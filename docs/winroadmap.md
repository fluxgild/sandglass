# Windows x64 适配路线图

本轮以 Windows 11 x64 为目标。沿用 [桌面平台适配约定](../DESIGN.md#桌面平台适配)，共享工作台、四套主题、计时逻辑、SQLite 快照、交付记录和 MCP 工具。只在平台接口和构建配置里处理系统差异。

## 版本和进度

- **Preview 2 已通过**　[`8e21d08` 的 Windows 验收](https://github.com/Zhong0118/sandglass/actions/runs/49535272559)覆盖 712 项前端、57 项 Rust 测试。Node 22 和 24.15 的安装版均通过设置页自测、授权与离线检查、从计时数字快慢拖和单击展开。已修复引导页换主题重复入场，调整 Windows 默认字体回退。
- **Preview 3 已通过**　[`c07b4a6` 构建与安装验收](https://github.com/Zhong0118/sandglass/actions/runs/49548951189)覆盖 741 项前端、69 项 Windows Rust、Node 22 和 24.15 双版本安装测试。复用设置与启动检查，只接受匹配的 Windows 包并验证签名。无对应包时明确说明渠道状态。未签名预览包不用于自动安装。
- **3.7 两端共用**　已合入文件和目录的绑定名称、重复目标与交付选择、本机字体设置和按助手登记与断开。测试 MCP 桥与客户端实际授权分开验收。已有手动配置继续可用。
- **3.8 本地资料与预览**　与 macOS 共用 Office 只读预览和「检查本地资料」。Windows 安装测试在 WebView2 中绑定带中文和空格的目录，验证 DOCX 表格、分页、重复页眉图片，以及分节 PPTX 的逐页绘图与切换纯文本。实机复测关注文件占用、共享盘离线、云盘权限、同名换绑、缩放、留存副本与切回窗口复查。

## 正式版与预览版

3.7.0 起，macOS Apple Silicon 和 Windows 11 x64 共用 `main`，推送版本标签后分别打包，合并更新清单并生成一个 GitHub Release 草稿。Windows 在 [Releases](https://github.com/Zhong0118/sandglass/releases/latest) 下载 `Sandglass_<版本>_x64-setup.exe`。应用更新包使用流沙的更新密钥签名，Windows 发布者证书另行处理。

### 如何拿到测试包

在 [Windows preview 构建记录](https://github.com/Zhong0118/sandglass/actions/workflows/windows-preview.yml?query=branch%3Awindows%2Fpreview) 选择 `windows/preview` 最新通过的提交，登录 GitHub，在 Artifacts 下载 `Sandglass-Windows-x64`，解压后运行 NSIS 安装器。下载前核对提交及全部步骤。产物在测试前上传，失败运行也可能有安装器。

测试包沿用项目版本号，按当前账户安装，未签名，Windows 可能提示未知发布者。Preview 2 需要手动安装。Preview 3 的应用内更新仅面向正式签名包，测试包不进入更新清单。验证使用全新测试账户和合成数据，不要覆盖已有工作台。数据库在 `%APPDATA%\com.sandglass.workbench\sandglass.db`。切换电脑时分别迁移 JSON 和 `Sandglass-Copies`，原件路径需要在目标机器重新指定。

## 验收方式

- Windows 构建环境使用 Node 22、Rust stable MSVC、C++ Build Tools、Windows SDK 和 WebView2。在仓库根目录依次运行 `npm ci`、`npm run dist:win`、`cargo test --release --locked --target x86_64-pc-windows-msvc --manifest-path src-tauri/Cargo.toml`、`npm test`。安装器位于 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。
- [测试工作流](../.github/workflows/windows-preview.yml) 仅由测试分支推送触发。安装检查脚本只在干净的 Windows CI 账户运行，拒绝已有数据目录。它安装到含中文和空格的路径，等待主窗口标题、数据库与授权标记，检查重复启动、默认拒绝和令牌文件权限。脚本只改临时账户的授权标记，通过安装包内置桥创建合成项目和任务，强制结束进程，重启后查询，再检查离线只读与撤销授权。同时检查字体枚举、字号切换、恢复主题字体及快慢拖动。日志不输出令牌、字体列表或快照。
- Preview 3 本地已通过 741 项前端及 65 项 macOS Rust 测试。退出前重新检查主窗与托盘草稿、暂停与运行中的计时、配置登记、交付副本和数据库写入。安装器交接期间冻结输入，启动失败可重试。正式签名升级和 Windows 真机交互仍需单独验收。
- macOS 回归使用 `npm run check`、`cargo test --locked --manifest-path src-tauri/Cargo.toml`。用独立临时构建目录执行 `CARGO_TARGET_DIR="$(mktemp -d)" npm run build:desktop -- --no-sign`，避免覆盖之前的构建包。不启动个人工作台。
- 只针对对应提交的绿色运行认定自动化验收通过。托管运行器上的安装和进程检查不能代替 Windows 11 交互验收。

## 适配进度与下一步

| 范围 | 首轮实现及自动化覆盖 | 待 Windows 11 真机核对 |
| --- | --- | --- |
| 托盘和专注条 | 复用 Rust 计时，Windows 用悬停提示。按工作区摆放快捷面板，测试 100%、125%、150%、200% 缩放与负坐标。专注条在本次运行中记住拖动位置，展开时先显示工作台 | 上下及侧边任务栏、隐藏图标区、混合 DPI 跨屏、拔掉显示器、置顶和右键操作、休眠恢复 |
| 材料和交付 | 保留绑定原文，支持盘符、共享路径、主目录和中文。检查目录下钻、越界、目录联接、大小写不同的文件与副本摘要。用默认程序打开、在资源管理器定位 | 网络盘断开、云占位符、超长路径、占用文件、真实跨机导入及副本恢复 |
| 文件预览 | 图片与文本共用读取逻辑。PDF 使用 Windows.Data.Pdf，复用单页 PNG 和页数协议。视频用临时标识、WebView2 协议 URL 和按偏移量读取，测试并发 Range | 复杂及加密 PDF、视频编码支持、拖动进度条、默认应用和资源管理器选择行为 |
| 本地助手 | 仅本机回环监听，默认关闭。Windows 识别 node.exe，可逐个或批量登记七类助手，并断开未改写的自建项。OpenCode 和 WorkBuddy 保留手动配置。配置并发写入、跨实例目录与撤销登记已加入临时目录测试。离线读取使用 Node 内置只读 SQLite，建议使用 22.13 以上的 LTS 版本。在线写入由工作台确认保存 | 在设置里实际切换授权，接入真实客户端，核对商店安装路径、命令行包装器和受限账户 |
| 绑定资料 | 同一项目的文件、目录共用名称提示，重复目标保留原记录。同名目标展示来源，支持手填、改选、编辑及交付物选择 | 大量同名材料、长网址、网络共享路径、窄屏选择器 |
| 正式更新 | 启动或手动检查，只认可对应版本和平台的官方 NSIS 包。显式下载、原生验签，再次点击退出安装前检查编辑、计时、保存及助手请求 | 已模拟清单及交接保护，正式签名包跨版安装、系统拒绝启动和失败恢复待验 |
| 界面字体 | macOS 与 Windows 共用字体选择和四档字号。系统字族按需读取，偏好仅存本机。已补充安装版的字体枚举和还原检查 | 核对中文字体、跨屏缩放和缺少字体时的回退 |
| 窗口和输入 | Windows 原生标题栏，Ctrl+K、Ctrl+N、Ctrl+Enter 和 Ctrl+B。停用 Dock 角标 | 中文输入法、系统通知、开机启动、不同分辨率、标准用户卸载 |

## 真机与后续验收

1. 使用真实 Windows 11 x64 标准账户完成上述操作，记录系统版本、WebView2 版本、缩放、复现步骤和结果。
2. 用合成数据验证异常退出、备份轮换、恢复失败、跨版本升级和回退。安装更新前先处理编辑、运行中的专注、交付写入和 MCP 退出。
3. 后续验证 Windows 发布者证书与真实跨版本更新。当前 Windows 仅提供 x64 NSIS，不提供 MSI、ARM64 或商店渠道。
