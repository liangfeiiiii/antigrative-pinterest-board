import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  searchPins,
  fetchFromUrl,
  downloadPin,
  getDefaultDownloadDir,
  resolveEffectiveProxy,
} from './pinterest.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_HTML_PATH =
  process.env.PINTEREST_APP_HTML || path.join(PLUGIN_ROOT, 'dist', 'app.html');

const APP_URI = 'ui://pinterest-board/app.html';

function parseDataDir() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) {
      return arg.slice('--data-dir='.length);
    }
  }
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', 'pinterest-board', 'data');
}

const DATA_DIR = parseDataDir();
const STATE_PATH = path.join(DATA_DIR, 'state.json');

const DEFAULT_PROMPT = '请先查看这张图，告诉我它的视觉风格与构图要点，然后等我下一步指令。';

const DEFAULT_STATE = {
  proxyUrl: 'auto',
  downloadDir: getDefaultDownloadDir(),
  defaultPrompt: DEFAULT_PROMPT,
  recentQueries: [],
  downloads: [],
};

async function readState() {
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      recentQueries: Array.isArray(parsed.recentQueries)
        ? parsed.recentQueries.slice(0, 12)
        : DEFAULT_STATE.recentQueries,
      downloads: Array.isArray(parsed.downloads)
        ? parsed.downloads.slice(0, 80)
        : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

async function writeState(next) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(STATE_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

async function recordQuery(query) {
  const clean = String(query || '').trim();
  if (!clean) return;
  const state = await readState();
  const recent = [clean, ...state.recentQueries.filter((q) => q !== clean)].slice(0, 12);
  await writeState({ ...state, recentQueries: recent });
}

async function recordDownload(item) {
  const state = await readState();
  const filtered = state.downloads.filter((d) => d.localPath !== item.localPath);
  const downloads = [{ ...item, downloadedAt: new Date().toISOString() }, ...filtered].slice(0, 80);
  await writeState({ ...state, downloads });
}

const server = new McpServer({
  name: 'pinterest-board',
  version: '1.0.0',
});

// Register the self-contained MCP App HTML resource
server.resource(
  'pinterest-board-app',
  APP_URI,
  {
    description: 'Pinterest 灵感库交互面板（支持搜图、链接抓图、一键下载和设为参考图）',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
        csp: {
          resourceDomains: ['https://i.pinimg.com', 'https://*.pinimg.com'],
        },
      },
    },
  },
  async () => {
    const html = await fs.readFile(APP_HTML_PATH, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                resourceDomains: ['https://i.pinimg.com', 'https://*.pinimg.com'],
              },
            },
          },
        },
      ],
    };
  }
);

// Main entrypoint tool: opens in right side pane (aux_pane) and left sidebar (global)
server.registerTool(
  'open_pinterest',
  {
    title: 'Pinterest 灵感库',
    description:
      '打开 Pinterest 右侧栏面板。可不传参数直接打开，也可传入 query（关键词搜图）或 url（粘贴单个 Pin 或公开画板链接抓图）。',
    inputSchema: {
      query: z.string().optional().describe('可选：要搜索的关键词，例如 "minimalist poster" 或 "电商摄影"'),
      url: z.string().optional().describe('可选：要抓取的 Pinterest Pin 或公开画板链接'),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Pinterest' },
          { type: 'global', title: 'Pinterest' },
        ],
      },
    },
  },
  async ({ query, url }) => {
    const state = await readState();
    const effectiveProxy = resolveEffectiveProxy(state.proxyUrl);

    if (url && url.trim()) {
      try {
        const result = await fetchFromUrl({ url: url.trim(), proxyUrl: state.proxyUrl });
        return {
          content: [
            {
              type: 'text',
              text: `已在 Pinterest 面板打开链接并抓取到 ${result.pins.length} 张图片。`,
            },
          ],
          structuredContent: {
            mode: 'url',
            url: url.trim(),
            ...result,
            settings: {
              proxyUrl: state.proxyUrl,
              effectiveProxy,
              downloadDir: state.downloadDir,
              defaultPrompt: state.defaultPrompt || DEFAULT_PROMPT,
            },
            recentQueries: state.recentQueries,
            downloads: state.downloads,
          },
        };
      } catch (err) {
        return {
          content: [{ type: 'text', text: `抓取链接失败：${err.message}` }],
          structuredContent: {
            mode: 'url',
            url: url.trim(),
            error: err.message,
            pins: [],
            settings: {
              proxyUrl: state.proxyUrl,
              effectiveProxy,
              downloadDir: state.downloadDir,
              defaultPrompt: state.defaultPrompt || DEFAULT_PROMPT,
            },
            recentQueries: state.recentQueries,
            downloads: state.downloads,
          },
        };
      }
    }

    if (query && query.trim()) {
      try {
        await recordQuery(query.trim());
        const updatedState = await readState();
        const result = await searchPins({
          query: query.trim(),
          pageSize: 24,
          proxyUrl: updatedState.proxyUrl,
        });
        return {
          content: [
            {
              type: 'text',
              text: `已在 Pinterest 右侧栏搜索「${query.trim()}」，找到 ${result.pins.length} 张图片。`,
            },
          ],
          structuredContent: {
            mode: 'search',
            ...result,
            settings: {
              proxyUrl: updatedState.proxyUrl,
              effectiveProxy,
              downloadDir: updatedState.downloadDir,
              defaultPrompt: updatedState.defaultPrompt || DEFAULT_PROMPT,
            },
            recentQueries: updatedState.recentQueries,
            downloads: updatedState.downloads,
          },
        };
      } catch (err) {
        return {
          content: [{ type: 'text', text: `搜索 Pinterest 失败：${err.message}` }],
          structuredContent: {
            mode: 'search',
            query: query.trim(),
            error: err.message,
            pins: [],
            settings: {
              proxyUrl: state.proxyUrl,
              effectiveProxy,
              downloadDir: state.downloadDir,
              defaultPrompt: state.defaultPrompt || DEFAULT_PROMPT,
            },
            recentQueries: state.recentQueries,
            downloads: state.downloads,
          },
        };
      }
    }

    return {
      content: [
        {
          type: 'text',
          text: '已打开 Pinterest 灵感库面板，可直接搜索图片、粘贴 Pin/画板链接抓图，并一键下载或设为对话参考图。',
        },
      ],
      structuredContent: {
        mode: 'home',
        pins: [],
        settings: {
          proxyUrl: state.proxyUrl,
          effectiveProxy,
          downloadDir: state.downloadDir,
          defaultPrompt: state.defaultPrompt || DEFAULT_PROMPT,
        },
        recentQueries: state.recentQueries,
        downloads: state.downloads,
      },
    };
  }
);

// App + Model search tool
server.registerTool(
  'pinterest_search',
  {
    title: '搜索 Pinterest 图片',
    description: '按关键词搜索 Pinterest 图片，支持通过 bookmark 翻页。',
    inputSchema: {
      query: z.string().describe('搜索关键词'),
      bookmark: z.string().optional().describe('翻页游标'),
      pageSize: z.number().optional().describe('每页数量，默认 24'),
    },
    _meta: {
      ui: { visibility: ['app', 'model'] },
    },
  },
  async ({ query, bookmark, pageSize }) => {
    const state = await readState();
    await recordQuery(query);
    const updatedState = await readState();
    const result = await searchPins({
      query,
      bookmark,
      pageSize: pageSize || 24,
      proxyUrl: updatedState.proxyUrl,
    });
    return {
      content: [
        {
          type: 'text',
          text: `搜索「${query}」返回 ${result.pins.length} 张图片。`,
        },
      ],
      structuredContent: {
        ...result,
        recentQueries: updatedState.recentQueries,
      },
    };
  }
);

// App + Model URL fetch tool
server.registerTool(
  'pinterest_fetch_url',
  {
    title: '解析 Pinterest 链接',
    description: '抓取单个 Pin 链接（含 pin.it 短链）、公开画板链接或 pinimg 原图链接。',
    inputSchema: {
      url: z.string().describe('Pinterest 链接'),
      bookmark: z.string().optional().describe('画板翻页游标'),
    },
    _meta: {
      ui: { visibility: ['app', 'model'] },
    },
  },
  async ({ url, bookmark }) => {
    const state = await readState();
    const result = await fetchFromUrl({
      url,
      bookmark,
      proxyUrl: state.proxyUrl,
    });
    return {
      content: [
        {
          type: 'text',
          text: `从链接抓取到 ${result.pins.length} 张图片。`,
        },
      ],
      structuredContent: result,
    };
  }
);

// App + Model download tool
server.registerTool(
  'pinterest_download',
  {
    title: '下载 Pinterest 原图',
    description: '将指定 Pinterest 图片的高清原图下载到本地目录。',
    inputSchema: {
      origUrl: z.string().describe('图片原图 URL'),
      pinId: z.string().optional().describe('Pin ID'),
      title: z.string().optional().describe('图片标题'),
      thumbUrl: z.string().optional().describe('缩略图 URL'),
      pinUrl: z.string().optional().describe('Pin 页面链接'),
      downloadDir: z.string().optional().describe('自定义保存目录'),
    },
    _meta: {
      ui: { visibility: ['app', 'model'] },
    },
  },
  async ({ origUrl, pinId, title, thumbUrl, pinUrl, downloadDir }) => {
    const state = await readState();
    const saved = await downloadPin({
      origUrl,
      pinId,
      title,
      downloadDir: downloadDir || state.downloadDir,
      proxyUrl: state.proxyUrl,
    });
    const record = {
      ...saved,
      pinId: pinId || '',
      title: title || saved.filename,
      thumbUrl: thumbUrl || origUrl,
      pinUrl: pinUrl || origUrl,
    };
    await recordDownload(record);
    const updatedState = await readState();
    return {
      content: [
        {
          type: 'text',
          text: `已下载原图到：${saved.localPath}`,
        },
      ],
      structuredContent: {
        ...record,
        downloads: updatedState.downloads,
      },
    };
  }
);

// App-only settings & state persistence tool
server.registerTool(
  'pinterest_settings',
  {
    title: 'Pinterest 插件设置',
    description: '读取或更新代理地址、下载目录，或删除已下载的本地图片文件。',
    inputSchema: {
      action: z
        .enum(['get', 'update', 'clear_downloads', 'delete_download'])
        .default('get'),
      proxyUrl: z.string().optional(),
      downloadDir: z.string().optional(),
      defaultPrompt: z.string().optional(),
      localPath: z.string().optional(),
      deleteFile: z.boolean().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async ({ action, proxyUrl, downloadDir, defaultPrompt, localPath, deleteFile }) => {
    let state = await readState();
    let deletedFile = false;

    if (action === 'update') {
      state = await writeState({
        ...state,
        proxyUrl: proxyUrl !== undefined ? proxyUrl.trim() || 'auto' : state.proxyUrl,
        downloadDir:
          downloadDir !== undefined
            ? downloadDir.trim() || getDefaultDownloadDir()
            : state.downloadDir,
        defaultPrompt:
          defaultPrompt !== undefined
            ? defaultPrompt.trim() || DEFAULT_PROMPT
            : state.defaultPrompt || DEFAULT_PROMPT,
      });
    } else if (action === 'clear_downloads') {
      state = await writeState({ ...state, downloads: [] });
    } else if (action === 'delete_download' && localPath) {
      const existsInRecords = state.downloads.some((d) => d.localPath === localPath);
      if (existsInRecords && deleteFile !== false) {
        try {
          await fs.unlink(localPath);
          deletedFile = true;
        } catch (err) {
          if (err?.code === 'ENOENT') {
            deletedFile = true;
          } else {
            throw new Error(`删除本地文件失败：${err.message}`);
          }
        }
      }
      state = await writeState({
        ...state,
        downloads: state.downloads.filter((d) => d.localPath !== localPath),
      });
    }

    const effectiveProxy = resolveEffectiveProxy(state.proxyUrl);
    return {
      content: [
        {
          type: 'text',
          text:
            action === 'delete_download'
              ? deletedFile
                ? '已从本地删除文件并移除记录'
                : '已移除记录'
              : '设置已更新',
        },
      ],
      structuredContent: {
        deletedFile,
        settings: {
          proxyUrl: state.proxyUrl,
          effectiveProxy,
          downloadDir: state.downloadDir,
          defaultPrompt: state.defaultPrompt || DEFAULT_PROMPT,
        },
        recentQueries: state.recentQueries,
        downloads: state.downloads,
      },
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
