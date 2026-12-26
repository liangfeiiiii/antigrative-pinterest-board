---
name: pinterest-board
description: Open the Pinterest side pane to search pins, parse Pinterest pin/board URLs, download original high-resolution images locally, and use selected images as conversation references (Sidecar + CLI, no MCP required).
---

# Pinterest 灵感库

本插件采用 **本地 Sidecar 面板 + Node CLI** 运行，支持 macOS 与 Windows，不依赖 MCP 服务。

## 打开右侧面板

当用户想打开 Pinterest 右侧栏搜图、粘贴链接抓图或挑选参考图时，直接在回复中提供 Sidecar 面板链接：

- 直接打开面板：[Pinterest 灵感库](sidecar://pinterest-board/panel/)
- 带关键词搜索打开：`[Pinterest 灵感库](sidecar://pinterest-board/panel/?query=<URL编码后的关键词>)`
- 带链接抓取打开：`[Pinterest 灵感库](sidecar://pinterest-board/panel/?url=<URL编码后的链接>)`

## 命令行工具（需要由 AI 直接执行搜图、解析链接或下载时）

* **macOS / Linux**：`node ~/.gemini/config/plugins/pinterest-board/src/cli.mjs --tool <工具名> --args '<JSON>'`
* **Windows（PowerShell）**：`node "$env:USERPROFILE\.gemini\config\plugins\pinterest-board\src\cli.mjs" --tool <工具名> --args '<JSON>'`

可用工具名：
- `open_pinterest`：`{"query": "...", "url": "..."}`
- `pinterest_search`：`{"query": "minimalist poster", "pageSize": 24, "bookmark": ""}`
- `pinterest_fetch_url`：`{"url": "https://www.pinterest.com/pin/...", "bookmark": ""}`
- `pinterest_download`：`{"origUrl": "...", "pinId": "...", "title": "...", "downloadDir": "..."}`
- `pinterest_settings`：`{"action": "get|update|clear_downloads|delete_download", ...}`

当用户通过面板把图片设为参考图或发送到对话后，用 `read_file` 直接读取对应的本地图片路径查看画面细节。
