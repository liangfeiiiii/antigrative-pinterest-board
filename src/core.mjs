import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  searchPins,
  fetchFromUrl,
  downloadPin,
  getDefaultDownloadDir,
  resolveEffectiveProxy,
} from './pinterest.mjs';

export const DEFAULT_PROMPT = '请先查看这张图，告诉我它的视觉风格与构图要点，然后等我下一步指令。';

function resolveDataDir() {
  if (process.env.PINTEREST_DATA_DIR) return process.env.PINTEREST_DATA_DIR;
  const pluginData = path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'pinterest-board');
  return pluginData;
}

const DATA_DIR = resolveDataDir();
const STATE_PATH = path.join(DATA_DIR, 'state.json');

const DEFAULT_STATE = {
  proxyUrl: 'auto',
  downloadDir: getDefaultDownloadDir(),
  defaultPrompt: DEFAULT_PROMPT,
  recentQueries: [],
  downloads: [],
};

export async function readState() {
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

export async function writeState(next) {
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

function buildSettingsPayload(state) {
  return {
    proxyUrl: state.proxyUrl,
    effectiveProxy: resolveEffectiveProxy(state.proxyUrl),
    downloadDir: state.downloadDir,
    defaultPrompt: state.defaultPrompt || DEFAULT_PROMPT,
  };
}

export async function dispatchTool(name, args = {}) {
  switch (name) {
    case 'open_pinterest': {
      const { query, url } = args;
      const state = await readState();

      if (url && String(url).trim()) {
        const result = await fetchFromUrl({ url: String(url).trim(), proxyUrl: state.proxyUrl });
        return {
          mode: 'url',
          url: String(url).trim(),
          ...result,
          settings: buildSettingsPayload(state),
          recentQueries: state.recentQueries,
          downloads: state.downloads,
        };
      }

      if (query && String(query).trim()) {
        await recordQuery(String(query).trim());
        const updatedState = await readState();
        const result = await searchPins({
          query: String(query).trim(),
          pageSize: 24,
          proxyUrl: updatedState.proxyUrl,
        });
        return {
          mode: 'search',
          ...result,
          settings: buildSettingsPayload(updatedState),
          recentQueries: updatedState.recentQueries,
          downloads: updatedState.downloads,
        };
      }

      return {
        mode: 'home',
        pins: [],
        settings: buildSettingsPayload(state),
        recentQueries: state.recentQueries,
        downloads: state.downloads,
      };
    }

    case 'pinterest_search': {
      const { query, bookmark, pageSize } = args;
      if (!query || !String(query).trim()) throw new Error('缺少搜索关键词 query');
      await recordQuery(String(query).trim());
      const updatedState = await readState();
      const result = await searchPins({
        query: String(query).trim(),
        bookmark: bookmark || '',
        pageSize: Number(pageSize) || 24,
        proxyUrl: updatedState.proxyUrl,
      });
      return {
        ...result,
        recentQueries: updatedState.recentQueries,
      };
    }

    case 'pinterest_fetch_url': {
      const { url, bookmark } = args;
      if (!url || !String(url).trim()) throw new Error('缺少链接 url');
      const state = await readState();
      return await fetchFromUrl({
        url: String(url).trim(),
        bookmark: bookmark || '',
        proxyUrl: state.proxyUrl,
      });
    }

    case 'pinterest_download': {
      const { origUrl, pinId, title, thumbUrl, pinUrl, downloadDir } = args;
      if (!origUrl) throw new Error('缺少原图地址 origUrl');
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
        ...record,
        downloads: updatedState.downloads,
      };
    }

    case 'pinterest_settings': {
      const { action = 'get', proxyUrl, downloadDir, defaultPrompt, localPath, deleteFile } = args;
      let state = await readState();
      let deletedFile = false;

      if (action === 'update') {
        state = await writeState({
          ...state,
          proxyUrl: proxyUrl !== undefined ? String(proxyUrl).trim() || 'auto' : state.proxyUrl,
          downloadDir:
            downloadDir !== undefined
              ? String(downloadDir).trim() || getDefaultDownloadDir()
              : state.downloadDir,
          defaultPrompt:
            defaultPrompt !== undefined
              ? String(defaultPrompt).trim() || DEFAULT_PROMPT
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

      return {
        deletedFile,
        settings: buildSettingsPayload(state),
        recentQueries: state.recentQueries,
        downloads: state.downloads,
      };
    }

    default:
      throw new Error(`未知工具：${name}`);
  }
}
