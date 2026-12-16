<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="流沙 Sandglass：本地优先的 macOS 与 Windows 多项目推进工作台，把专注计时、阶段推进、交付验收与每日复盘放在一张桌上">
</p>

<p align="center">
  <a href="https://github.com/Zhong0118/sandglass/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/Zhong0118/sandglass?display_name=tag&style=flat-square&color=b0602a&label=release"></a>
  <img alt="macOS · Apple Silicon" src="https://img.shields.io/badge/macOS-Apple%20Silicon-2a2219?style=flat-square&logo=apple&logoColor=white">
  <img alt="Windows 11 · x64" src="https://img.shields.io/badge/Windows%2011-x64-2057a5?style=flat-square">
  <img alt="数据只存在本机" src="https://img.shields.io/badge/data-local--first-605241?style=flat-square">
  <a href="./LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-13807d?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://github.com/Zhong0118/sandglass/releases/latest"><b>下载 macOS / Windows 版</b></a> ·
  <a href="https://sandglass.moclab.top/">项目主页</a> ·
  <a href="./docs/guide.md">使用指南</a> ·
  <a href="./CHANGELOG.md">更新日志</a> ·
  <a href="#本地开发">本地开发</a>
</p>

<p align="center">
  <img src="./assets/readme/themes.webp" width="100%" alt="流沙、潮汐和星轨的首页主视觉示例">
</p>

## 这是什么

流沙是给**同时推进好几个长期项目**的人用的桌面应用——一篇论文、一次客户交付、一门课。每个项目拆成阶段，阶段里有任务和要交出去的交付物。

每天打开它，先看今天要做什么，开一轮专注，做完勾掉；晚上花一分钟写复盘；周末一键生成周报。不需要账号，不用联网，所有数据都在本机的 SQLite 里。

## 几样东西的关系

```text
项目            一个长期目标：论文、客户交付、课程……
 └ 阶段         有起止日期的一段，甘特图上的一条横条
    ├ 任务      阶段里具体要做的一件事，可拆子步骤、开专注
    └ 交付物    阶段要交出去的成果，有验收状态

今天要做        不是另一种东西：设了截止或排期的任务，到那天自动出现在首页
笔记            挂在项目上，还可以关联到具体的阶段、任务或交付物
```

## 功能一览

### 首页：今天先做哪件

<img src="./site/img/shots/today-sandglass.webp" width="100%" alt="首页推进视图中的专注计时、需要注意和今天要做">

- **两种形态**：安静的「意境态」只留主视觉和一个计时，点「开始专注」直接进入全屏专注；往下滚切到「推进态」，查看需要注意的项目、今天要做的任务和临近交付。
- **专注计时**：番茄钟或正计时，计时由系统层负责，窗口收起、合盖再打开都不会丢；可选溪流、雨声、海浪三段真实录音做白噪音，音量可调；「全屏专注」只留计时和一个按钮。
- 切回项目时，从**上次停在**查看关联交付的返工和助手改过的日期。等待解除后，点**现在可继续**，自己决定哪件事排到今天。
- **临时待办**：想起的零碎事先记一句，出现在「今天要做」里，空了再一键归入项目和阶段。
- **计划外产出**：临时做完的事随手补记，同样算进当天的投入。
- **整理逾期**：逾期任务一多，点「整理逾期 N」一次理清：每项改到今天、明天、下周一或某天，去掉截止日，或者直接勾掉；顺延三次以上会提示拆小。
- **界面语言**：设置里可选繁體中文、简体中文或 English，主窗口和悬浮计时条一起切换。
- 最多可以标记 3 个**重点项目**，其中推进中或阻塞的项目会出现在「需要注意」底部。
- 完成任务会落下一阵小彩带。

### 项目工作台

<img src="./site/img/shots/panorama-forest.webp" width="100%" alt="松林主题的阶段全景，同时查看待验收的两版封面与主片等待的交付物">

- **阶段全景**默认用向下导图。点数字展开分支，也能切到侧向树、大纲或横排。点「受阻」「待验收」或「返工」只展开相关分支。查找后按回车可以定位已收起的任务和材料。
- 在工作台顶部点**项目总览**并排比较项目。在**项目关系图**点「追查」，沿着等待关系找来源，点「谁在等它」反查影响。按 Esc 逐层回到原来的位置。共用资料单独列出。
- **阶段与交付**优先显示当前阶段的卡点和待验收项。宽窗口从左侧切换阶段，窄窗口用顶部阶段选择器。点「影响 N 项」直接查看返工原因和等待中的任务。
- **确认交付**时，可以在列表或全景里预览图片，按目录辨认同名文件，选好定稿再确认。点**查看定稿**，可核对当时的验收条件、原件和留存副本，也能复制 Markdown 清单。
- **对比上次**可以查看条件、说明、材料和留存情况的变化。点**交付追溯**，可查看退回原因、等待解除的任务，以及这些任务曾等待的上游交付。
- 在交付卡点**历程**，可以逐次核对退回原因、修改说明和最终采用的文件。点「整个项目」，可按阶段、对象、类型和来源查看记录。
- 在任务板点**交付**数字，按交付物展开任务、查看受阻原因或发起验收。普通等待用时钟表示，明确等返工的任务会标出受阻。
- 新建任务时沿用当前项目和阶段。排期与截止日期分开填写，安排明天做也可以不设期限。
- 项目可以横排或在侧栏切换。任务板四种状态各自滚动，独立任务表还能按截止日、优先级、创建时间或预计耗时排序。
- 「阶段与交付」里写阶段结论、维护交付物的验收状态，一键复制结构化的**阶段汇报 Markdown**（自动带上相关笔记）。
- 项目有四种状态：规划中（不上首页）、推进中、阻塞（要写一句原因，首页和周报里标红）、已完成（记下完成日期，收进「已归档」）。
- 在「阶段与交付」点「项目概况」可查看阶段收尾、任务完成和交付验收数。重复任务不计入完成比例，阶段和项目由你手动收尾。名称、颜色、日期、阶段和交付物建好后都能改。
- 项目支持按类型区分外链，能直接浏览文件夹，预览 Word 文档（DOCX）、PowerPoint 幻灯片（PPTX）、XLSX、CSV、TSV、PDF、图片、Markdown、文本和视频。Word 和 PowerPoint 支持缩放和切换纯文本。
- 点**检查本地资料**，可以查看本项目或全部项目中有变化、找不到或暂时无法访问的原件。重新定位前会列出受影响的交付物，历史验收记录保持不变。
- 分类和阶段模板都可以自定义（「设置 › 项目分类与模板」），也能把现成项目的阶段「存为模板」，下次新建直接套用。

### 甘特时间轴

<img src="./assets/readme/gantt-meridian.webp" width="100%" alt="甘特时间轴：每个项目一种颜色，阶段条、计划与实际投入点阵">

每个项目一种颜色：项目条、阶段条和每天的投入点阵都跟着项目色走；未完成的阶段是虚线框。点开阶段可以直接写总结、复制汇报；拖动阶段条可以改日期。阶段超期时会标出来，可以延期（后面的阶段一起顺延）或收尾（剩下的任务移到下一阶段）。

### 复盘与档案

<img src="./assets/readme/telemetry-sandglass.webp" width="100%" alt="复盘与档案：24 小时专注分布、14 天投入与产出、13 周热力图、今日沉淀卡与周报">

- 24 小时专注分布、近 14 天投入与产出、近 13 周热力图，悬停能看到当天每个项目花了多少时间。
- **今日沉淀卡**：导出 PNG 或 Markdown 日报；晚上花一分钟写「最有进展的事、卡点、明天第一步」。
- **周报**：按自然周汇总投入、完成的任务、各项目的阶段与交付物变化、本周笔记和复盘摘录，复制成 Markdown 就能发。
- 阶段性总结与交付档案按项目筛选、分页翻看。

### 笔记

<img src="./assets/readme/notes-tide.webp" width="100%" alt="笔记：分屏 Markdown 编辑与预览，标题下是关联的阶段、交付物与任务">

笔记默认边写边排版，也能切到 Markdown 源码、分屏或阅读。支持随手记、会议纪要、实验记录、文献摘录四种模板。笔记可以关联到阶段、任务或交付物，任务弹窗、阶段页和阶段汇报里都能反向看到它。输入 `@` 快速关联，直接把待办行转成任务，完成后原文会自动打勾。

项目说明、阶段目标与结论、任务描述和复盘也能直接写 Markdown。拖动输入框底边可调高，双击恢复自动高度。

### 状态栏、提醒与主题

- **菜单栏与系统托盘**：显示什么由你挑（专注倒计时、今日进度、置顶项目截止倒计时……）；左键弹出快捷面板，能开始专注、勾掉任务、记临时待办并归入项目；右键可以直接「记一条临时待办」。
- **提醒**：每天早上汇总今天、明天到期和已逾期的交付物；晚上复盘还没写会提醒一次。窗口收进菜单栏后照样准点。
- **本地 Agent（MCP）**：在设置里打开后，Claude Code、Codex、OpenCode、Antigravity、WorkBuddy、Pi 等本机 AI 助手可以读写你的项目、阶段、任务、交付物、笔记和专注计时。设置页会检测本机路径、助手及登记状态，七类助手可逐个或批量登记，OpenCode 与 WorkBuddy 仍需手动配置。登记后按助手提示完成授权。接入后直接说「今天先做什么」「这个任务帮我拆一下」就能用。接口只对本机开放，默认关闭，关着时什么也读不到。
- **助手改动**保存在本机，打开「设置 › 本地 Agent › 最近改动」即可查看。点「后续改动」可核对自己后来调整的截止日期和子步骤。
- **四套主题**可选流沙、潮汐、星轨和松林，各有浅色和深色，菜单栏图标随主题切换。松林里有风吹过的树梢和落叶，太阳随专注进度升起。可搜索本机字体并选择四档正文字号。
- **到期事项**可以按未来两周的日期、待处理或自动续费筛选，逾期事项会单独置顶。

## 下载与安装

### Windows 11 x64

从 [Releases](https://github.com/Zhong0118/sandglass/releases/latest) 下载 `Sandglass_<版本>_x64-setup.exe`，按当前用户安装。安装器未做 Windows 发布者签名，系统可能提示未知发布者。请核对下载来源。

在「设置 › 关于与更新」点「检查更新」。有新版时，下载并通过更新签名校验后，先保存当前工作，再点「退出并安装」。

### macOS · Apple Silicon

1. 在 [Releases](https://github.com/Zhong0118/sandglass/releases/latest) 下载 `Sandglass_<版本>_aarch64.dmg`，把流沙拖进「应用程序」。
2. 安装包没有经过 Apple 公证，第一次打开会被拦下。任选一种方式放行：
   - 在「应用程序」里**右键流沙 › 打开**，再点一次「打开」；
   - 或在终端执行：

     ```bash
     xattr -dr com.apple.quarantine /Applications/Sandglass.app
     ```

3. 第一次启动可以选「先看看示例项目」，四个示例项目带着两周的专注记录，用来熟悉界面；之后在「设置 › 恢复演示数据 / 清空数据」里换成自己的。

4. 怎么用：应用里侧栏底部的「使用指南」，或者在线读 [使用指南](./docs/guide.md)。
5. 在「设置 › 关于与更新」点「检查并更新」，或在新版提示里点「立即更新」。安装后可稍后重启。3.0.0 及更早版本需先手动覆盖安装一次。

系统要求：Apple Silicon（M 系列芯片），macOS 12 或更新。Intel Mac 可以按下面的步骤自己构建。

## 数据与隐私

- 不需要账号，应用不上传工作数据。检查版本和下载更新时会连接 GitHub，自动检查可以在设置里关掉。本地 Agent 接口只监听 127.0.0.1，默认关闭。工作台数据存放在本机的 SQLite 数据库中。

  ```text
  macOS    ~/Library/Application Support/com.sandglass.workbench/sandglass.db
  Windows  %APPDATA%\com.sandglass.workbench\sandglass.db
  ```

- **自动备份**：每天第一次打开时在同目录的 `backups/` 里存一份 JSON，保留最近 7 天；恢复备份、清空数据、换成演示数据之前也会先存一份。在「设置 › 桌面与数据 › 自动备份」里可以一键恢复。
- **交付副本**默认不留存，验收时可逐个文件开启。普通备份和 JSON 导出包含项目历程、交付清单与核对信息。迁移到另一台电脑时，需在设置里单独备份和恢复留存的文件。
- 还可导出 `.ics` 日历、PNG 沉淀卡和 Markdown 日报、周报、阶段汇报。

## 本地开发

需要 Node.js 20.19+ 和 Rust 工具链。macOS 使用 Xcode Command Line Tools，Windows 使用 MSVC、Windows SDK 与 WebView2。

```bash
npm install
npm run dev            # 浏览器预览（http://localhost:1430，没有菜单栏与通知）
npm run dev:desktop    # 启动 Tauri 桌面端，含菜单栏、通知与自动备份
npm run check          # ESLint + Vitest + TypeScript + 构建
npm run dist:mac       # 打包 .app 与 .dmg
npm run dist:win       # 在 Windows 打包 x64 NSIS 安装器
```

macOS 产物位于 `src-tauri/target/release/bundle/`，Windows 产物位于 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。技术栈：Tauri 2、React 19、TypeScript、Tailwind CSS v4、Framer Motion、Zustand、SQLite。设计规范与取舍记录在 [DESIGN.md](./DESIGN.md)。

## 致谢

流沙由 [Layman-art/Research-Workbench](https://github.com/Layman-art/Research-Workbench)（科研工作台，Windows / Electron）发展而来，在其基础上重写为 macOS 与 Windows 共用的 Tauri 应用。感谢原作者的开源工作。

白噪音录音来自 [BigSoundBank](https://bigsoundbank.com/)（Joseph Sardin，CC0）：Small Stream、Rain on plastic tarpaulin、Sea Waves。

## License

[MIT](./LICENSE)
