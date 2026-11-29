---
name: pinterest-board
description: Open the Pinterest side pane to search pins, parse Pinterest pin/board URLs, download original high-resolution images locally, and use selected images as conversation references.
---

# Pinterest 灵感库

当用户想找 Pinterest 图片参考、打开 Pinterest 右侧面板、从 Pinterest 链接下载原图时，直接调用 `pinterest-board_pinterest` MCP 服务器提供的 `open_pinterest` 工具：

- 如果用户提供了搜索词（例如「帮我搜极简海报」），调用 `open_pinterest` 并传入 `query`。
- 如果用户粘贴了 Pinterest 链接（单个 Pin 链接或公开画板链接），调用 `open_pinterest` 并传入 `url`。
- 如果用户只是想打开面板自己浏览，调用 `open_pinterest`（不传参数），面板会在右侧打开。
- 当用户通过面板把图片设为参考图或发送到对话后，用 `read_file` 直接读取对应的本地图片路径查看画面细节。
