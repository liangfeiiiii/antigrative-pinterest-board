<div align="center">

<img src="assets/logo.svg" alt="Pinterest 灵感库 Logo" width="76" />

# Pinterest 灵感库 · antigrative-pinterest-board

> *把 Pinterest 装进 Antigravity 右侧栏：边聊边搜图、一键下原图、选好直接发进当前对话*

[![Antigravity Plugin](https://img.shields.io/badge/Antigravity-Sidecar%20%2B%20CLI%20Plugin-E60023)](#交给-ai-agent推荐)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933)](#手动安装)
[![Version](https://img.shields.io/badge/版本-1.0.0-1D1D1F)](#界面演示)
[![License](https://img.shields.io/badge/License-MIT-FF8C00)](LICENSE)

<br>

**不用切浏览器、不用注册 Pinterest 开发者 Token、不用反复找下载文件夹。**

在 Antigravity 右侧栏常驻一个双语 Pinterest 瀑布流面板：支持中英双语合并搜图、粘贴 Pin/画板链接抓图、高清原图一键保存与本地删除，选中参考图后还能自定义提示词直接发进对话让 AI 看图分析、反推提示词或照版式改图。

[界面演示](#界面演示) · [为什么做这个](#为什么做这个) · [核心功能与优势](#核心功能与优势) · [交给 AI Agent（推荐）](#交给-ai-agent推荐) · [手动安装](#手动安装) · [使用指南](#使用指南) · [项目结构](#项目结构) · [开源协议](#开源协议)

</div>

---

## 界面演示

<table>
  <tr>
    <th width="33.3%">① 中英双语搜图与参考图挂载</th>
    <th width="33.3%">② 发对话前自定义提示词弹窗</th>
    <th width="33.3%">③ 已下载原图预览与本地删除</th>
  </tr>
  <tr>
    <td align="center"><img src="assets/screenshot-search.png" alt="双语搜图与瀑布流参考图选择" width="100%" /></td>
    <td align="center"><img src="assets/screenshot-send-modal.png" alt="发送对话自定义提示词弹窗" width="100%" /></td>
    <td align="center"><img src="assets/screenshot-downloads.png" alt="已下载原图管理与一键删除本地文件" width="100%" /></td>
  </tr>
  <tr>
    <td><sub>内置 18 个中英对照常用标签（3 行自动换行可展开），支持「中+英 / 仅中文 / 仅英文」切换；点「参考图」即可把多张图挂载到下一条消息。</sub></td>
    <td><sub>点「发对话」弹出小框，内置 5 个常用快捷指令，支持自由改写提示词，勾选「设为下次默认」即可记住你的专属提问模板。</sub></td>
    <td><sub>所有下载原图按时间排列并显示体积，支持在侧栏直接预览大图、再次发进对话，或二次确认直接从本机文件夹彻底删除。</sub></td>
  </tr>
</table>

---

## 为什么做这个

平时用 AI 做海报、电商主图、封面排版或反推生图提示词时，最耗时间的一段往往不是写指令，而是反复在窗口之间来回切：打开浏览器去 Pinterest 搜图 → 右键另存为 → 切回文件夹找原图路径 → 拖进对话框 → 再敲一遍重复的分析指令；用完以后下载目录里还堆满了一堆临时参考图懒得清理。

这个插件把整条找图到用图的动作收进了 Antigravity 的右侧栏：

- **一直在手边**：点右侧栏 `+` 号就能常驻打开，左边写要求、右边翻参考图，不打断思路。
- **免 Token 开箱即用**：直接搜全站公开图片或粘贴单个 Pin / 公开画板链接抓图，不需要申请 Pinterest 开发者账号。
- **搜图到发给 AI 一气呵成**：挑中图片点一下，原图自动落盘并把路径带给当前对话，你只需要在弹窗里挑一个快捷指令或改几句提示词就能发出去。

---

## 核心功能与优势

| 功能模块 | 具体能做什么 |
|---|---|
| **右侧栏常驻面板（无需 MCP）** | 基于 Antigravity 原生 Sidecar 面板（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）与本地 Node CLI，兼容 macOS 与 Windows，在管理员禁用 MCP 的团队账号下同样可用。 |
| **中英双语搜图 + 18 个常用标签** | 内置极简海报、产品摄影、杂志排版、包装设计、界面设计、咖啡海报、电商主图、美妆摄影、食品摄影等 18 个双语标签，默认 3 行自动换行、支持「展开全部标签」；切换 `中+英` 会同时拉取中文与英文结果并交叉合并去重。 |
| **粘贴链接一键抓图** | 支持单个 Pin 链接、`pin.it` 短链、公开画板 URL 以及 `i.pinimg.com` 图片直链，自动提取高清 `originals` 原图并支持画板翻页。 |
| **发对话自定义提示词弹窗** | 点「发对话」先弹出编辑框：自带默认提示词和 5 个一键切换指令（`分析排版构图`、`拆解设计风格`、`反推生图提示词`、`照版式做新图`、`先看图待指令`），支持自由编辑、`Ctrl + Enter` 发送，并可勾选「设为下次默认」持久保存。 |
| **多图参考上下文挂载** | 点卡片上的「参考图」自动下载原图并挂载到你下一条消息的上下文中（支持多选，底部显示已选缩略图条），选完直接回到聊天框发任意指令即可。 |
| **原图管理与一键删除本地文件** | 「已下载」页展示全部已存原图与文件大小，支持在侧栏直接打开预览；点「删除 → 确认删?」可直接从本机磁盘删除文件并同步移出记录，不用手动翻文件夹清理。 |
| **本机代理自动识别** | 默认 `auto` 模式自动读取 Windows 系统代理（如 Clash / v2ray 的 `127.0.0.1:7890`）与 `HTTPS_PROXY` 环境变量；也可在面板「设置」里随时手填代理地址或切换直连，保存后立即生效。 |

---

## 交给 AI Agent（推荐）

不用自己记目录路径。打开 Antigravity 对话框，把下面这段话直接发给 Agent 就行：

```text
帮我克隆 https://github.com/liangfeiiiii/antigrative-pinterest-board 到 ~/.gemini/config/plugins/pinterest-board，进入目录执行 npm install && npm run build:ui，完成后刷新插件并告诉我怎么在右侧栏打开。
```

装好后，你可以直接点右侧栏顶部的 **`+` → Pinterest** 打开面板，或者直接在对话里对 Agent 说：

```text
打开 Pinterest 右侧栏，帮我搜一下极简海报设计参考图
```

---

## 手动安装

### 环境要求

- **Antigravity**（支持 Sidecar 本地 UI 插件，无需开启 MCP）
- **Node.js 20+**（推荐 Node.js 22 / 24）

### 安装步骤

```bash
# 1. 克隆到 Antigravity 全局插件目录
git clone https://github.com/liangfeiiiii/antigrative-pinterest-board.git ~/.gemini/config/plugins/pinterest-board

# 2. 安装依赖并打包单文件 UI
cd ~/.gemini/config/plugins/pinterest-board
npm install
npm run build:ui
```

> Windows PowerShell 用户可直接克隆到 `$HOME\.gemini\config\plugins\pinterest-board`。

安装完成后 Antigravity 会自动发现该插件（无需手改 `config.json`）：
1. 在对话右侧面板顶部点 **`+`**，选择 **Pinterest** 即可常驻右侧栏；
2. 也可以从左侧边栏直接点 **Pinterest** 全屏浏览。

---

## 使用指南

### 1. 中英双语搜图

- **选 `中+英`（默认）**：点任意双语示例标签（例如 `极简海报 minimalist poster`），搜索框会显示 `极简海报 + minimalist poster`，后台同时搜中文和英文图库并交叉合并去重；你也可以在搜索框手动输入 `关键词A + 关键词B` 触发双语合并搜索。
- **选 `仅中文` / `仅英文`**：点标签时只搜对应语言的图库（英文图库通常结果更丰富）。
- 点右上角 **「展开全部标签 ▾」** 查看全部 18 个预设标签。

### 2. 选图发给当前对话

每张图片都提供两种联动方式：

- **「发对话」**：弹出提示词编辑框，可直接点上方的快捷指令（如 `分析排版构图`、`反推生图提示词`），也可以自由修改文字；勾选左下角 **「设为下次默认」** 后，下次打开会直接沿用你的自定义提示词。
- **「参考图」**：适合一次挑多张图。点选后会下载原图并在底部出现参考图条，选好后回到聊天输入框直接打字提问，Agent 会自动读取你选中的全部本地原图。

### 3. 代理与保存路径设置

点击面板右上角 **「设置」**：

- **网络代理地址**：默认填 `auto` 自动读取系统代理或环境变量；如果需要指定端口，可填 `http://127.0.0.1:7890`；可直连环境填 `none`。
- **原图保存目录**：默认保存在系统下载目录下的 `Pinterest` 文件夹（如 `C:\Users\<用户名>\Downloads\Pinterest`），可随时改成自己的素材库路径。

---

## 技术栈

- **Sidecar 后端与 CLI**：基于 Antigravity 官方 `sidecar_sdk` + Node.js ESM（`sidecars/panel/main.mjs`、`src/core.mjs`、`src/cli.mjs`），提供搜图、链接抓取、原图下载与设置持久化接口，不依赖 MCP 服务。
- **单文件前端**：使用 `esbuild` 将 `src/ui/app.js` 与 `src/ui/template.html` 打包为单个自包含 HTML 文件（`dist/app.html`），自动适配 Antigravity 明暗主题 CSS 变量，通过 `window.sidecar.fetch`、`window.sidecar.agent.sendMessage`、`window.sidecar.ui.addArtifactComment` 与 `window.sidecar.ui.toggleAuxPane` 实现与对话区和侧栏预览的原生联动。
- **网络与代理**：使用 `undici` `ProxyAgent` 按需切换代理，改完设置无需重启服务。

---

## 项目结构

```text
antigrative-pinterest-board/
├── plugin.json                    # Antigravity 插件清单与元信息
├── package.json                   # 依赖与 UI 打包脚本
├── sidecars/
│   └── panel/
│       ├── sidecar.json           # Antigravity Sidecar 面板清单（无需 MCP）
│       └── main.mjs               # Sidecar HTTP 服务入口
├── assets/
│   ├── logo.svg                   # 插件图标
│   ├── screenshot-search.png      # 搜图瀑布流实机截图
│   ├── screenshot-send-modal.png  # 自定义提示词弹窗截图
│   └── screenshot-downloads.png   # 已下载原图管理截图
├── skills/
│   └── pinterest-board/
│       └── SKILL.md               # Agent 调用指引
├── src/
│   ├── core.mjs                   # 业务分发与状态持久化
│   ├── cli.mjs                    # 本地 CLI 入口
│   ├── pinterest.mjs              # Pinterest 搜图、链接解析、原图下载与代理探测
│   └── ui/
│       ├── template.html          # 面板样式与 HTML 模板
│       └── app.js                 # Sidecar 面板交互逻辑
├── scripts/
│   └── build-ui.mjs               # 单文件 HTML 打包脚本
├── dist/
│   └── app.html                   # 构建产物（自包含单文件 UI）
├── README.md
└── LICENSE
```

---

## 开源协议与版权

本项目基于 [MIT License](LICENSE) 开源，允许自由使用、修改和分发（包括商业用途），前提是保留原始版权声明与许可声明。完整条款请参阅 [LICENSE](LICENSE) 文件。

---

<div align="center">

**Copyright © 2026 FEIS DESIGN（非叔的AIGC）** · All Rights Reserved.

</div>

