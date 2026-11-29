import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { ProxyAgent, fetch as undiciFetch } from 'undici';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let cachedSystemProxy = { value: null, checkedAt: 0 };

export function detectSystemProxy() {
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy;
  if (envProxy) return normalizeProxyUrl(envProxy);

  const now = Date.now();
  if (now - cachedSystemProxy.checkedAt < 30_000) {
    return cachedSystemProxy.value;
  }

  let detected = null;
  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'reg',
        [
          'query',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
          '/v',
          'ProxyEnable',
        ],
        { encoding: 'utf8', timeout: 2000 }
      );
      if (/ProxyEnable\s+REG_DWORD\s+0x1/i.test(out)) {
        const srvOut = execFileSync(
          'reg',
          [
            'query',
            'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
            '/v',
            'ProxyServer',
          ],
          { encoding: 'utf8', timeout: 2000 }
        );
        const m = srvOut.match(/ProxyServer\s+REG_SZ\s+(.+)/i);
        if (m && m[1]) {
          let raw = m[1].trim();
          if (raw.includes('=')) {
            const httpsPart = raw
              .split(';')
              .find((p) => p.toLowerCase().startsWith('https='));
            const httpPart = raw
              .split(';')
              .find((p) => p.toLowerCase().startsWith('http='));
            raw = (httpsPart || httpPart || raw.split(';')[0]).replace(
              /^https?=/i,
              ''
            );
          }
          detected = normalizeProxyUrl(raw);
        }
      }
    } catch {
      detected = null;
    }
  }

  cachedSystemProxy = { value: detected, checkedAt: now };
  return detected;
}

export function normalizeProxyUrl(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'direct') return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function resolveEffectiveProxy(proxySetting) {
  if (!proxySetting || proxySetting === 'auto') {
    return detectSystemProxy();
  }
  return normalizeProxyUrl(proxySetting);
}

const agentCache = new Map();
function getDispatcher(proxySetting) {
  const effective = resolveEffectiveProxy(proxySetting);
  if (!effective) return undefined;
  if (!agentCache.has(effective)) {
    agentCache.set(effective, new ProxyAgent(effective));
  }
  return agentCache.get(effective);
}

async function pFetch(url, options = {}, proxySetting = 'auto') {
  const dispatcher = getDispatcher(proxySetting);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 20_000);
  try {
    return await undiciFetch(url, {
      ...options,
      dispatcher,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

function normalizePin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const images = raw.images || {};
  const orig = images.orig || images['736x'] || images['564x'] || images['474x'];
  const preview = images['474x'] || images['736x'] || images['236x'] || orig;
  const thumb = images['236x'] || images['474x'] || orig;
  if (!orig?.url) return null;

  const id = String(raw.id || '').trim() || Buffer.from(orig.url).toString('base64url').slice(0, 16);
  const title = (raw.title || raw.grid_title || raw.auto_alt_text || '').trim();
  const description = (raw.description || '').trim();

  return {
    id,
    title: title || description.slice(0, 60) || 'Pinterest Pin',
    description: description.slice(0, 240),
    thumbUrl: thumb.url,
    previewUrl: preview.url,
    origUrl: orig.url,
    width: orig.width || preview.width || 0,
    height: orig.height || preview.height || 0,
    dominantColor: raw.dominant_color || '#e5e5e5',
    pinUrl: /^\d+$/.test(id)
      ? `https://www.pinterest.com/pin/${id}/`
      : `https://www.pinterest.com/pin/${id}/`,
  };
}

export async function searchPins({
  query,
  bookmark = '',
  pageSize = 24,
  proxyUrl = 'auto',
}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    throw new Error('请输入搜索关键词');
  }

  const options = {
    query: cleanQuery,
    scope: 'pins',
    page_size: Math.min(Math.max(Number(pageSize) || 24, 5), 50),
  };
  if (bookmark) {
    options.bookmarks = [bookmark];
  }

  const sourceUrl = `/search/pins/?q=${encodeURIComponent(cleanQuery)}`;
  const apiUrl =
    `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(sourceUrl)}&data=` +
    encodeURIComponent(JSON.stringify({ options, context: {} }));

  const res = await pFetch(
    apiUrl,
    {
      headers: {
        'User-Agent': UA,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Referer: `https://www.pinterest.com${sourceUrl}`,
        'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
      },
    },
    proxyUrl
  );

  if (!res.ok) {
    throw new Error(`Pinterest 搜索请求失败（HTTP ${res.status}），请检查代理或稍后重试`);
  }

  const json = await res.json();
  const results = json?.resource_response?.data?.results || [];
  const nextBookmark = json?.resource_response?.bookmark || '';

  const seen = new Set();
  const pins = [];
  for (const item of results) {
    const pin = normalizePin(item);
    if (pin && !seen.has(pin.origUrl)) {
      seen.add(pin.origUrl);
      pins.push(pin);
    }
  }

  return {
    query: cleanQuery,
    pins,
    bookmark: nextBookmark && nextBookmark !== '-end-' ? nextBookmark : '',
    effectiveProxy: resolveEffectiveProxy(proxyUrl),
  };
}

export async function fetchFromUrl({ url, bookmark = '', proxyUrl = 'auto' }) {
  const rawUrl = String(url || '').trim();
  if (!rawUrl) throw new Error('请粘贴有效的 Pinterest 链接');

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('链接格式不正确，请输入完整的 https://... 链接');
  }

  // Case 1: Direct pinimg image URL
  if (parsed.hostname.endsWith('pinimg.com')) {
    const origUrl = rawUrl.replace(/\/(170x|236x|474x|564x|736x)\//, '/originals/');
    return {
      sourceType: 'image',
      url: rawUrl,
      pins: [
        {
          id: Buffer.from(origUrl).toString('base64url').slice(0, 14),
          title: path.basename(parsed.pathname),
          description: '',
          thumbUrl: rawUrl,
          previewUrl: rawUrl,
          origUrl,
          width: 0,
          height: 0,
          dominantColor: '#e5e5e5',
          pinUrl: rawUrl,
        },
      ],
      bookmark: '',
    };
  }

  // Resolve pin.it short link if needed
  let targetUrl = rawUrl;
  if (parsed.hostname === 'pin.it' || parsed.hostname.endsWith('.pin.it')) {
    const headRes = await pFetch(
      rawUrl,
      {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': UA, Accept: 'text/html' },
      },
      proxyUrl
    );
    targetUrl = headRes.url || rawUrl;
    parsed = new URL(targetUrl);
  }

  // Case 2: Single Pin URL (/pin/<id>/)
  const pinMatch = parsed.pathname.match(/\/pin\/([^/]+)/);
  if (pinMatch) {
    const pinId = pinMatch[1];
    const pin = await fetchSinglePin(pinId, targetUrl, proxyUrl);
    return {
      sourceType: 'pin',
      url: targetUrl,
      pins: pin ? [pin] : [],
      bookmark: '',
    };
  }

  // Case 3: Public Board URL (/<username>/<board>/)
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length >= 2 && !['search', 'ideas', 'today', 'explore'].includes(segments[0])) {
    const username = segments[0];
    const slug = segments[1];
    return await fetchBoardPins({ username, slug, url: targetUrl, bookmark, proxyUrl });
  }

  // Fallback: Scrape pinimg images from any Pinterest page
  return await scrapePinterestPage(targetUrl, proxyUrl);
}

async function fetchSinglePin(pinId, targetUrl, proxyUrl) {
  // Try PinResource API first
  try {
    const apiUrl =
      `https://www.pinterest.com/resource/PinResource/get/?source_url=${encodeURIComponent(`/pin/${pinId}/`)}&data=` +
      encodeURIComponent(
        JSON.stringify({
          options: { id: pinId, field_set_key: 'detailed' },
          context: {},
        })
      );
    const res = await pFetch(
      apiUrl,
      {
        headers: {
          'User-Agent': UA,
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
          Referer: targetUrl,
        },
      },
      proxyUrl
    );
    if (res.ok) {
      const json = await res.json();
      const pin = normalizePin(json?.resource_response?.data);
      if (pin) return pin;
    }
  } catch {
    // fall through to HTML parsing
  }

  const res = await pFetch(
    targetUrl,
    {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
    },
    proxyUrl
  );
  if (!res.ok) {
    throw new Error(`无法打开该 Pin 页面（HTTP ${res.status}）`);
  }
  const html = await res.text();
  const origMatch = html.match(
    /https:\/\/i\.pinimg\.com\/originals\/[a-zA-Z0-9/_-]+\.(?:jpg|jpeg|png|webp|gif)/i
  );
  const ogImg =
    html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i)?.[1];
  const ogTitle =
    html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i)?.[1] ||
    `Pin ${pinId}`;

  const origUrl = origMatch?.[0] || ogImg;
  if (!origUrl) {
    throw new Error('未能从该链接提取到图片，可能是私密内容或链接无效');
  }

  return {
    id: pinId,
    title: decodeHtmlEntities(ogTitle),
    description: '',
    thumbUrl: ogImg || origUrl,
    previewUrl: ogImg || origUrl,
    origUrl,
    width: 0,
    height: 0,
    dominantColor: '#e5e5e5',
    pinUrl: targetUrl,
  };
}

async function fetchBoardPins({ username, slug, url, bookmark, proxyUrl }) {
  // First get board metadata (id) via BoardResource
  const boardUrlPath = `/${username}/${slug}/`;
  let boardId = null;
  let boardName = `${username}/${slug}`;

  try {
    const metaUrl =
      `https://www.pinterest.com/resource/BoardResource/get/?source_url=${encodeURIComponent(boardUrlPath)}&data=` +
      encodeURIComponent(
        JSON.stringify({
          options: { username, slug, field_set_key: 'detailed' },
          context: {},
        })
      );
    const metaRes = await pFetch(
      metaUrl,
      {
        headers: {
          'User-Agent': UA,
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
          Referer: url,
        },
      },
      proxyUrl
    );
    if (metaRes.ok) {
      const metaJson = await metaRes.json();
      boardId = metaJson?.resource_response?.data?.id || null;
      boardName = metaJson?.resource_response?.data?.name || boardName;
    }
  } catch {
    // ignore and fallback
  }

  if (boardId) {
    const feedOptions = {
      board_id: boardId,
      board_url: boardUrlPath,
      page_size: 25,
      field_set_key: 'react_grid_pin',
    };
    if (bookmark) feedOptions.bookmarks = [bookmark];

    const feedUrl =
      `https://www.pinterest.com/resource/BoardFeedResource/get/?source_url=${encodeURIComponent(boardUrlPath)}&data=` +
      encodeURIComponent(JSON.stringify({ options: feedOptions, context: {} }));

    const feedRes = await pFetch(
      feedUrl,
      {
        headers: {
          'User-Agent': UA,
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
          Referer: url,
        },
      },
      proxyUrl
    );

    if (feedRes.ok) {
      const feedJson = await feedRes.json();
      const items = feedJson?.resource_response?.data || [];
      const nextBookmark = feedJson?.resource_response?.bookmark || '';
      const pins = [];
      const seen = new Set();
      for (const item of items) {
        const pin = normalizePin(item);
        if (pin && !seen.has(pin.origUrl)) {
          seen.add(pin.origUrl);
          pins.push(pin);
        }
      }
      if (pins.length > 0) {
        return {
          sourceType: 'board',
          boardName,
          url,
          pins,
          bookmark: nextBookmark && nextBookmark !== '-end-' ? nextBookmark : '',
        };
      }
    }
  }

  return await scrapePinterestPage(url, proxyUrl);
}

async function scrapePinterestPage(url, proxyUrl) {
  const res = await pFetch(
    url,
    {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
    },
    proxyUrl
  );
  if (!res.ok) {
    throw new Error(`无法抓取该页面（HTTP ${res.status}）`);
  }
  const html = await res.text();
  const matches = html.matchAll(
    /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x|474x)\/[a-zA-Z0-9/_-]+\.(?:jpg|jpeg|png|webp|gif)/gi
  );
  const seen = new Set();
  const pins = [];
  for (const m of matches) {
    const found = m[0];
    const origUrl = found.replace(/\/(736x|564x|474x)\//, '/originals/');
    if (seen.has(origUrl)) continue;
    seen.add(origUrl);
    const id = Buffer.from(origUrl).toString('base64url').slice(0, 14);
    pins.push({
      id,
      title: `Pinterest Image ${pins.length + 1}`,
      description: '',
      thumbUrl: found,
      previewUrl: found,
      origUrl,
      width: 0,
      height: 0,
      dominantColor: '#e5e5e5',
      pinUrl: url,
    });
    if (pins.length >= 40) break;
  }

  if (pins.length === 0) {
    throw new Error('未能在该页面找到公开图片，可能是私密画板或需要登录');
  }

  return {
    sourceType: 'page',
    url,
    pins,
    bookmark: '',
  };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function getDefaultDownloadDir() {
  return path.join(os.homedir(), 'Downloads', 'Pinterest');
}

function sanitizeFilename(name) {
  return String(name || 'pin')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'pin';
}

export async function downloadPin({
  origUrl,
  pinId = '',
  title = '',
  downloadDir,
  proxyUrl = 'auto',
}) {
  if (!origUrl) throw new Error('缺少图片原图地址');

  const targetDir = downloadDir || getDefaultDownloadDir();
  await fs.mkdir(targetDir, { recursive: true });

  const res = await pFetch(
    origUrl,
    {
      headers: {
        'User-Agent': UA,
        Referer: 'https://www.pinterest.com/',
      },
      timeoutMs: 30_000,
    },
    proxyUrl
  );

  if (!res.ok) {
    throw new Error(`下载图片失败（HTTP ${res.status}）`);
  }

  const contentType = res.headers.get('content-type') || '';
  const urlExt = path.extname(new URL(origUrl).pathname).toLowerCase();
  let ext = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(urlExt)
    ? urlExt
    : '.jpg';
  if (contentType.includes('png')) ext = '.png';
  else if (contentType.includes('webp')) ext = '.webp';
  else if (contentType.includes('gif')) ext = '.gif';

  const shortId = String(pinId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '').slice(-10);
  const baseName = `${sanitizeFilename(title)}_${shortId}${ext}`;
  const localPath = path.join(targetDir, baseName);

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  await fs.writeFile(localPath, buffer);

  const normalizedPosix = localPath.replace(/\\/g, '/');
  const fileUrl = normalizedPosix.startsWith('/')
    ? `file://${normalizedPosix}`
    : `file:///${normalizedPosix}`;

  return {
    localPath,
    fileUrl,
    filename: baseName,
    sizeBytes: buffer.length,
    origUrl,
  };
}
