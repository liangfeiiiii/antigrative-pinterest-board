// Sidecar HTTP + Agent bridge (no MCP required)

const PRESET_TAGS = [
  { zh: '极简海报', en: 'minimalist poster' },
  { zh: '产品摄影', en: 'product photography' },
  { zh: '杂志排版', en: 'editorial layout' },
  { zh: '包装设计', en: 'packaging design' },
  { zh: '界面设计', en: 'UI design' },
  { zh: '咖啡海报', en: 'coffee poster' },
  { zh: '电商主图', en: 'ecommerce product' },
  { zh: '美妆摄影', en: 'cosmetic photography' },
  { zh: '食品摄影', en: 'food photography' },
  { zh: '字体海报', en: 'typography poster' },
  { zh: '品牌视觉', en: 'brand identity' },
  { zh: '3D材质', en: '3d material render' },
  { zh: '国潮插画', en: 'chinese illustration' },
  { zh: '复古海报', en: 'vintage poster' },
  { zh: '极简建筑', en: 'minimalist architecture' },
  { zh: '配色参考', en: 'color palette' },
  { zh: '光影人像', en: 'dramatic lighting portrait' },
  { zh: '室内空间', en: 'interior design' },
];

const DEFAULT_PROMPT = '请先查看这张图，告诉我它的视觉风格与构图要点，然后等我下一步指令。';

const PROMPT_PRESETS = [
  {
    label: '分析排版构图',
    text: '请帮我分析这张图片的排版结构、构图方式、文字层级和视觉重心。',
  },
  {
    label: '拆解设计风格',
    text: '请拆解这张图片的色彩搭配、材质光影和整体设计风格。',
  },
  {
    label: '反推生图提示词',
    text: '请根据这张图片，帮我反推出一套可用于 AI 生图的中英文提示词。',
  },
  {
    label: '照版式做新图',
    text: '请参考这张图的版式、构图和配色，帮我策划一个替换主体的新设计方案。',
  },
  {
    label: '先看图待指令',
    text: '我选了这张参考图，请先查看画面内容，等我下一步指令。',
  },
];

const state = {
  tab: 'search', // search | url | downloads | settings
  searchLang: 'both', // both | en | zh
  chipsExpanded: false,
  query: '',
  urlInput: '',
  pins: [],
  bookmark: '',
  loading: false,
  loadingMore: false,
  error: '',
  searchSummary: '',
  settings: {
    proxyUrl: 'auto',
    effectiveProxy: null,
    downloadDir: '',
    defaultPrompt: DEFAULT_PROMPT,
  },
  recentQueries: [],
  downloads: [],
  selectedRefs: new Map(), // origUrl -> { pin, localPath, fileUrl }
  busyIds: new Set(),
  confirmDeletePath: '',
  lightboxPin: null,
  sendModal: null, // { pin, downloadedItem, prompt, saveAsDefault, sending }
  toast: '',
  capabilities: {
    message: false,
    updateModelContext: false,
    openLinks: false,
  },
};

let toastTimer = null;
function showToast(msg) {
  state.toast = msg;
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = '';
    render();
  }, 2800);
}

function sidecarFetch(url, options) {
  if (window.sidecar && typeof window.sidecar.fetch === 'function') {
    return window.sidecar.fetch(url, options);
  }
  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options && options.headers ? options.headers : {}),
    },
  });
}

async function callBackendTool(name, args = {}) {
  const res = await sidecarFetch('/api/tool', {
    method: 'POST',
    body: JSON.stringify({ name, arguments: args }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.ok === false || payload.error) {
    throw new Error(payload.error || `请求失败 (HTTP ${res.status})`);
  }
  return payload.data !== undefined ? payload.data : payload;
}

const app = {
  async callServerTool({ name, arguments: args = {} }) {
    try {
      const data = await callBackendTool(name, args);
      return { structuredContent: data, isError: false, content: [] };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: err?.message || String(err) }],
      };
    }
  },
  async sendMessage({ content }) {
    const text = (content || [])
      .map((c) => c?.text || '')
      .filter(Boolean)
      .join('\n');
    if (window.sidecar?.agent?.sendMessage && window.sidecar.conversationId) {
      await window.sidecar.agent.sendMessage(text);
      return;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast('当前视图未绑定对话，已复制到剪贴板，粘贴回聊天框即可');
      return;
    }
    throw new Error('当前视图未绑定对话');
  },
  openLink({ url }) {
    if (window.sidecar?.ui?.openExternal) {
      window.sidecar.ui.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  },
  async updateModelContext() {
    // Sync selected reference images as pending composer comment chips in Sidecar host
    if (!window.sidecar?.ui?.addArtifactComment) return;
    const items = Array.from(state.selectedRefs.values());
    if (window.sidecar.ui.removeArtifactComment) {
      window.sidecar.ui.removeArtifactComment('pinterest-selected-refs');
    }
    if (items.length === 0) return;
    const lines = items.map(
      (item, idx) =>
        `${idx + 1}. 标题：${item.pin.title || 'Pinterest 参考图'}\n   本地原图路径：${item.localPath}\n   来源：${item.pin.pinUrl}`,
    );
    window.sidecar.ui.addArtifactComment({
      id: 'pinterest-selected-refs',
      uri: items[0].fileUrl || `file:///${items[0].localPath.replace(/\\/g, '/')}`,
      pageTitle: `Pinterest 参考图 (${items.length} 张)`,
      comment:
        `用户在 Pinterest 灵感库中选中了 ${items.length} 张参考图（已下载到本地，请使用 read_file 读取图片内容后再响应用户）：\n` +
        lines.join('\n'),
    });
  },
};

function applyIncomingPayload(sc) {
  if (!sc || typeof sc !== 'object') return;
  if (sc.settings) state.settings = { ...state.settings, ...sc.settings };
  if (Array.isArray(sc.recentQueries)) state.recentQueries = sc.recentQueries;
  if (Array.isArray(sc.downloads)) state.downloads = sc.downloads;
  if (sc.error) state.error = sc.error;
  else state.error = '';

  if (sc.mode === 'url') {
    state.tab = 'url';
    if (sc.url) state.urlInput = sc.url;
    if (Array.isArray(sc.pins)) state.pins = sc.pins;
    state.bookmark = sc.bookmark || '';
  } else if (sc.mode === 'search') {
    state.tab = 'search';
    if (sc.query) state.query = sc.query;
    if (Array.isArray(sc.pins)) state.pins = sc.pins;
    state.bookmark = sc.bookmark || '';
  } else if (Array.isArray(sc.pins) && sc.pins.length > 0) {
    state.pins = sc.pins;
    state.bookmark = sc.bookmark || '';
  }
  state.loading = false;
  render();
}

function readBootParams() {
  const rawSearch =
    typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' &&
    window.__ANTIGRAVITY_SIDECAR_SEARCH__
      ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
      : window.location.search || '';
  const search = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
  const params = new URLSearchParams(search);
  return {
    query: params.get('query') || '',
    url: params.get('url') || '',
  };
}

async function init() {
  const hasSidecar = Boolean(window.sidecar);
  state.capabilities = {
    message: true,
    updateModelContext: Boolean(window.sidecar?.ui?.addArtifactComment),
    openLinks: true,
  };
  if (hasSidecar && window.sidecar.ui?.onArtifactCommentRemoved) {
    window.sidecar.ui.onArtifactCommentRemoved((id) => {
      if (id === 'pinterest-selected-refs') {
        state.selectedRefs.clear();
        render();
      }
    });
  }
  render();
  try {
    const boot = readBootParams();
    if (boot.url) {
      state.tab = 'url';
      state.urlInput = boot.url;
      state.loading = true;
      render();
    } else if (boot.query) {
      state.tab = 'search';
      state.query = boot.query;
      state.loading = true;
      render();
    }
    const sc = await callBackendTool('open_pinterest', {
      query: boot.query || undefined,
      url: boot.url || undefined,
    });
    applyIncomingPayload(sc);
  } catch (err) {
    state.error = `初始化失败：${err.message}`;
    state.loading = false;
    render();
  }
}

async function runSearch(query, append = false) {
  const q = String(query || state.query || '').trim();
  if (!q) {
    showToast('请输入搜索关键词');
    return;
  }
  // Support manual "中文 + English" dual search from search box
  if (!append && q.includes(' + ')) {
    const parts = q.split(' + ').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return runDualSearch(parts[0], parts[1]);
    }
  }
  state.query = q;
  state.tab = 'search';
  state.error = '';
  if (!append) {
    state.searchSummary = '';
    state.bookmarkQuery = '';
    shouldResetScroll = true;
  }
  if (append) state.loadingMore = true;
  else state.loading = true;
  render();

  try {
    const res = await app.callServerTool({
      name: 'pinterest_search',
      arguments: {
        query: q,
        bookmark: append ? state.bookmark : '',
        pageSize: 24,
      },
    });
    const sc = res?.structuredContent;
    if (res?.isError || !sc) {
      throw new Error(res?.content?.[0]?.text || '搜索失败');
    }
    if (append) {
      const existing = new Set(state.pins.map((p) => p.origUrl));
      const fresh = (sc.pins || []).filter((p) => !existing.has(p.origUrl));
      state.pins = [...state.pins, ...fresh];
    } else {
      state.pins = sc.pins || [];
    }
    state.bookmark = sc.bookmark || '';
    if (Array.isArray(sc.recentQueries)) state.recentQueries = sc.recentQueries;
  } catch (err) {
    state.error = err.message || '搜索失败，请检查代理设置';
  } finally {
    state.loading = false;
    state.loadingMore = false;
    render();
  }
}

async function runFetchUrl(url, append = false) {
  const u = String(url || state.urlInput || '').trim();
  if (!u) {
    showToast('请先粘贴 Pinterest 链接');
    return;
  }
  state.urlInput = u;
  state.tab = 'url';
  state.error = '';
  if (append) state.loadingMore = true;
  else {
    state.loading = true;
    shouldResetScroll = true;
  }
  render();

  try {
    const res = await app.callServerTool({
      name: 'pinterest_fetch_url',
      arguments: {
        url: u,
        bookmark: append ? state.bookmark : '',
      },
    });
    const sc = res?.structuredContent;
    if (res?.isError || !sc) {
      throw new Error(res?.content?.[0]?.text || '抓图失败');
    }
    if (append) {
      const existing = new Set(state.pins.map((p) => p.origUrl));
      const fresh = (sc.pins || []).filter((p) => !existing.has(p.origUrl));
      state.pins = [...state.pins, ...fresh];
    } else {
      state.pins = sc.pins || [];
    }
    state.bookmark = sc.bookmark || '';
    showToast(`已抓取 ${sc.pins?.length || 0} 张图片`);
  } catch (err) {
    state.error = err.message || '链接解析失败';
  } finally {
    state.loading = false;
    state.loadingMore = false;
    render();
  }
}

async function ensureDownloaded(pin) {
  const existing = state.downloads.find((d) => d.origUrl === pin.origUrl);
  if (existing?.localPath) return existing;

  const res = await app.callServerTool({
    name: 'pinterest_download',
    arguments: {
      origUrl: pin.origUrl,
      pinId: pin.id,
      title: pin.title,
      thumbUrl: pin.thumbUrl,
      pinUrl: pin.pinUrl,
    },
  });
  const sc = res?.structuredContent;
  if (res?.isError || !sc?.localPath) {
    throw new Error(res?.content?.[0]?.text || '下载原图失败');
  }
  if (Array.isArray(sc.downloads)) state.downloads = sc.downloads;
  return sc;
}

async function handleDownload(pin) {
  if (state.busyIds.has(pin.origUrl)) return;
  state.busyIds.add(pin.origUrl);
  render();
  try {
    const saved = await ensureDownloaded(pin);
    showToast(`已保存：${saved.filename}`);
  } catch (err) {
    showToast(`下载失败：${err.message}`);
  } finally {
    state.busyIds.delete(pin.origUrl);
    render();
  }
}

async function syncModelContext() {
  if (!state.capabilities.updateModelContext) return;
  const items = Array.from(state.selectedRefs.values());
  if (items.length === 0) {
    await app.updateModelContext({ content: [] });
    return;
  }
  const lines = items.map(
    (item, idx) =>
      `${idx + 1}. 标题：${item.pin.title || 'Pinterest 参考图'}\n   本地原图路径：${item.localPath}\n   来源：${item.pin.pinUrl}`
  );
  await app.updateModelContext({
    content: [
      {
        type: 'text',
        text:
          `用户在 Pinterest 灵感库中选中了 ${items.length} 张参考图（已下载到本地，请使用 read_file 读取图片内容后再响应用户）：\n` +
          lines.join('\n'),
      },
    ],
  });
}

async function handleToggleRef(pin) {
  if (state.selectedRefs.has(pin.origUrl)) {
    state.selectedRefs.delete(pin.origUrl);
    render();
    try {
      await syncModelContext();
      showToast('已移出参考图');
    } catch (err) {
      showToast(`更新参考图失败：${err.message}`);
    }
    return;
  }

  if (state.busyIds.has(pin.origUrl)) return;
  state.busyIds.add(pin.origUrl);
  render();
  try {
    const saved = await ensureDownloaded(pin);
    state.selectedRefs.set(pin.origUrl, {
      pin,
      localPath: saved.localPath,
      fileUrl: saved.fileUrl,
    });
    await syncModelContext();
    showToast('已设为参考图，直接在聊天框发指令即可');
  } catch (err) {
    showToast(`设为参考图失败：${err.message}`);
  } finally {
    state.busyIds.delete(pin.origUrl);
    render();
  }
}

function openSendModal({ pin = null, downloadedItem = null }) {
  state.sendModal = {
    pin,
    downloadedItem,
    prompt: state.settings.defaultPrompt || DEFAULT_PROMPT,
    saveAsDefault: false,
    sending: false,
  };
  render();
  setTimeout(() => {
    const ta = document.getElementById('send-prompt-textarea');
    if (ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  }, 20);
}

async function confirmSendToChat() {
  const modal = state.sendModal;
  if (!modal || modal.sending) return;

  const promptText = String(modal.prompt || '').trim() || DEFAULT_PROMPT;
  modal.sending = true;
  render();

  try {
    if (modal.saveAsDefault) {
      const setRes = await app.callServerTool({
        name: 'pinterest_settings',
        arguments: { action: 'update', defaultPrompt: promptText },
      });
      if (setRes?.structuredContent?.settings) {
        state.settings = { ...state.settings, ...setRes.structuredContent.settings };
      } else {
        state.settings.defaultPrompt = promptText;
      }
    }

    let localPath = modal.downloadedItem?.localPath || '';
    let title = modal.downloadedItem?.title || modal.pin?.title || '无';

    if (!localPath && modal.pin) {
      const saved = await ensureDownloaded(modal.pin);
      localPath = saved.localPath;
    }

    await app.sendMessage({
      role: 'user',
      content: [
        {
          type: 'text',
          text: `我从 Pinterest 挑了这张参考图，已下载到本地：\`${localPath}\`\n标题：${title}\n${promptText}`,
        },
      ],
    });
    state.sendModal = null;
    state.lightboxPin = null;
    showToast('已发送到当前对话');
  } catch (err) {
    modal.sending = false;
    showToast(`发送失败：${err.message}`);
  }
  render();
}

async function handleOpenFileInPane(fileUrl) {
  try {
    if (window.sidecar?.ui?.toggleAuxPane) {
      window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri: fileUrl });
      return;
    }
    showToast('当前视图不支持侧栏打开文件');
  } catch {
    showToast('当前视图不支持侧栏打开文件');
  }
}

async function runDualSearch(zhQuery, enQuery) {
  state.query = `${zhQuery} + ${enQuery}`;
  state.tab = 'search';
  state.error = '';
  state.searchSummary = '';
  state.loading = true;
  shouldResetScroll = true;
  render();

  try {
    const [resZh, resEn] = await Promise.all([
      app.callServerTool({
        name: 'pinterest_search',
        arguments: { query: zhQuery, pageSize: 16 },
      }),
      app.callServerTool({
        name: 'pinterest_search',
        arguments: { query: enQuery, pageSize: 16 },
      }),
    ]);

    const pinsZh = resZh?.structuredContent?.pins || [];
    const pinsEn = resEn?.structuredContent?.pins || [];
    const merged = [];
    const seen = new Set();
    const maxLen = Math.max(pinsZh.length, pinsEn.length);
    for (let i = 0; i < maxLen; i++) {
      if (pinsZh[i] && !seen.has(pinsZh[i].origUrl)) {
        seen.add(pinsZh[i].origUrl);
        merged.push(pinsZh[i]);
      }
      if (pinsEn[i] && !seen.has(pinsEn[i].origUrl)) {
        seen.add(pinsEn[i].origUrl);
        merged.push(pinsEn[i]);
      }
    }
    state.pins = merged;
    state.bookmark = resEn?.structuredContent?.bookmark || resZh?.structuredContent?.bookmark || '';
    state.bookmarkQuery = resEn?.structuredContent?.bookmark ? enQuery : zhQuery;
    state.searchSummary = `双语合并：中文「${zhQuery}」${pinsZh.length} 张 + 英文「${enQuery}」${pinsEn.length} 张，去重后共 ${merged.length} 张`;
    if (Array.isArray(resEn?.structuredContent?.recentQueries)) {
      state.recentQueries = resEn.structuredContent.recentQueries;
    }
    showToast(`中英双语共找到 ${merged.length} 张图`);
  } catch (err) {
    state.error = err.message || '双语搜索失败，请检查代理设置';
  } finally {
    state.loading = false;
    render();
  }
}

async function runPresetTag(preset) {
  if (state.searchLang === 'en') {
    return runSearch(preset.en, false);
  }
  if (state.searchLang === 'zh') {
    return runSearch(preset.zh, false);
  }
  return runDualSearch(preset.zh, preset.en);
}

let confirmDeleteTimer = null;
async function handleDeleteDownload(item) {
  if (state.confirmDeletePath !== item.localPath) {
    state.confirmDeletePath = item.localPath;
    render();
    clearTimeout(confirmDeleteTimer);
    confirmDeleteTimer = setTimeout(() => {
      if (state.confirmDeletePath === item.localPath) {
        state.confirmDeletePath = '';
        render();
      }
    }, 3500);
    return;
  }

  state.confirmDeletePath = '';
  clearTimeout(confirmDeleteTimer);
  try {
    const res = await app.callServerTool({
      name: 'pinterest_settings',
      arguments: {
        action: 'delete_download',
        localPath: item.localPath,
        deleteFile: true,
      },
    });
    if (res?.isError) {
      throw new Error(res?.content?.[0]?.text || '删除失败');
    }
    if (Array.isArray(res?.structuredContent?.downloads)) {
      state.downloads = res.structuredContent.downloads;
    } else {
      state.downloads = state.downloads.filter((d) => d.localPath !== item.localPath);
    }
    if (item.origUrl && state.selectedRefs.has(item.origUrl)) {
      state.selectedRefs.delete(item.origUrl);
      await syncModelContext();
    }
    showToast(`已从本地删除：${item.filename || '图片'}`);
  } catch (err) {
    showToast(`删除失败：${err.message}`);
  }
  render();
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function handleSaveSettings(proxyUrl, downloadDir) {
  try {
    const res = await app.callServerTool({
      name: 'pinterest_settings',
      arguments: { action: 'update', proxyUrl, downloadDir },
    });
    if (res?.structuredContent?.settings) {
      state.settings = res.structuredContent.settings;
    }
    showToast('设置已保存，立即生效');
    render();
  } catch (err) {
    showToast(`保存失败：${err.message}`);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCard(pin) {
  const isSelected = state.selectedRefs.has(pin.origUrl);
  const isBusy = state.busyIds.has(pin.origUrl);
  const hasConvo = state.capabilities.updateModelContext || state.capabilities.message;

  return `
    <div class="card ${isSelected ? 'selected' : ''}" data-orig="${escapeHtml(pin.origUrl)}">
      <div class="card-img-wrap" style="background:${escapeHtml(pin.dominantColor || '#ececec')}" data-action="preview">
        <img src="${escapeHtml(pin.previewUrl || pin.thumbUrl)}" alt="${escapeHtml(pin.title)}" loading="lazy" />
        ${isSelected ? '<span class="card-badge">已选参考图</span>' : ''}
      </div>
      <div class="card-body">
        <div class="card-title">${escapeHtml(pin.title)}</div>
        <div class="card-actions">
          <button class="mini-btn" data-action="download" ${isBusy ? 'disabled' : ''}>${isBusy ? '处理中' : '下载'}</button>
          ${
            state.capabilities.updateModelContext
              ? `<button class="mini-btn ${isSelected ? 'active' : ''}" data-action="ref" ${isBusy ? 'disabled' : ''}>${isSelected ? '已选参考' : '参考图'}</button>`
              : ''
          }
          ${
            state.capabilities.message
              ? `<button class="mini-btn" data-action="send" ${isBusy ? 'disabled' : ''}>发对话</button>`
              : ''
          }
          ${!hasConvo ? `<button class="mini-btn" data-action="open">原页</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

let lastRenderedTab = state.tab;
let shouldResetScroll = false;

function render() {
  const root = document.getElementById('root');
  if (!root) return;

  const prevMain = root.querySelector('.main');
  const prevScrollTop = prevMain ? prevMain.scrollTop : 0;
  const tabChanged = state.tab !== lastRenderedTab;
  lastRenderedTab = state.tab;

  const presetEnSet = new Set(PRESET_TAGS.map((t) => t.en.toLowerCase()));
  const presetZhSet = new Set(PRESET_TAGS.map((t) => t.zh));
  const extraRecent = (state.recentQueries || []).filter(
    (q) => !presetEnSet.has(q.toLowerCase()) && !presetZhSet.has(q)
  ).slice(0, 5);

  let topInputHtml = '';
  if (state.tab === 'search') {
    topInputHtml = `
      <form class="search-row" id="search-form">
        <input class="input" id="search-input" type="text" placeholder="输入中文或英文关键词搜图..." value="${escapeHtml(state.query)}" />
        <button class="btn btn-primary" type="submit" ${state.loading ? 'disabled' : ''}>${state.loading ? '搜索中' : '搜索'}</button>
      </form>
      <div class="chips-section">
        <div class="chips-header">
          <div class="lang-switch" title="点击示例标签时使用的搜索语言">
            <button type="button" class="lang-btn ${state.searchLang === 'both' ? 'active' : ''}" data-lang="both">中+英</button>
            <button type="button" class="lang-btn ${state.searchLang === 'zh' ? 'active' : ''}" data-lang="zh">仅中文</button>
            <button type="button" class="lang-btn ${state.searchLang === 'en' ? 'active' : ''}" data-lang="en">仅英文</button>
          </div>
          <button type="button" class="expand-btn" id="toggle-chips-btn">
            ${state.chipsExpanded ? '收起标签 ▴' : '展开全部标签 ▾'}
          </button>
        </div>
        <div class="chips ${state.chipsExpanded ? '' : 'collapsed'}">
          ${PRESET_TAGS.map(
            (t, idx) =>
              `<button type="button" class="chip" data-preset="${idx}"><span>${escapeHtml(t.zh)}</span><span class="chip-en">${escapeHtml(t.en)}</span></button>`
          ).join('')}
          ${extraRecent
            .map(
              (q) =>
                `<button type="button" class="chip" data-chip="${escapeHtml(q)}">${escapeHtml(q)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  } else if (state.tab === 'url') {
    topInputHtml = `
      <form class="search-row" id="url-form">
        <input class="input" id="url-input" type="text" placeholder="粘贴 Pin 链接、pin.it 短链或公开画板 URL..." value="${escapeHtml(state.urlInput)}" />
        <button class="btn btn-primary" type="submit" ${state.loading ? 'disabled' : ''}>${state.loading ? '抓取中' : '抓图'}</button>
      </form>
    `;
  }

  let mainHtml = '';
  if (state.tab === 'settings') {
    mainHtml = `
      <div class="panel-box">
        <div class="field">
          <label>网络代理地址</label>
          <input class="input" id="set-proxy" type="text" value="${escapeHtml(state.settings.proxyUrl || 'auto')}" placeholder="auto 或 http://127.0.0.1:7890 或 none" />
          <div class="field-hint">填 <code>auto</code> 自动读取系统代理（当前生效：${escapeHtml(state.settings.effectiveProxy || '直连')}）；填 <code>none</code> 强制直连。</div>
        </div>
        <div class="field">
          <label>原图保存目录</label>
          <input class="input" id="set-dir" type="text" value="${escapeHtml(state.settings.downloadDir || '')}" placeholder="例如：C:\\Users\\lym\\Downloads\\Pinterest" />
          <div class="field-hint">点击「下载」「参考图」或「发对话」时，高清原图会保存到这个目录。</div>
        </div>
        <div>
          <button class="btn btn-primary" id="save-settings-btn">保存设置</button>
        </div>
      </div>
    `;
  } else if (state.tab === 'downloads') {
    if (!state.downloads.length) {
      mainHtml = `
        <div class="empty">
          <div class="empty-title">还没有下载记录</div>
          <div>在「搜图」或「粘贴链接」里点击任意图片的「下载」，原图就会出现在这里。</div>
        </div>
      `;
    } else {
      mainHtml = `
        <div class="status-banner">
          <span>已下载 ${state.downloads.length} 张原图</span>
          <button class="btn" id="clear-dl-btn" style="height:26px;padding:0 8px;">清空记录</button>
        </div>
        <div class="dl-list">
          ${state.downloads
            .map((d, idx) => {
              const isConfirming = state.confirmDeletePath === d.localPath;
              const sizeLabel = formatBytes(d.sizeBytes);
              return `
            <div class="dl-item" data-dl-idx="${idx}">
              <img src="${escapeHtml(d.thumbUrl || d.origUrl)}" alt="" loading="lazy" />
              <div class="dl-meta">
                <div class="dl-name">${escapeHtml(d.title || d.filename)}</div>
                <div class="dl-path" title="${escapeHtml(d.localPath)}">${sizeLabel ? `${sizeLabel} · ` : ''}${escapeHtml(d.localPath)}</div>
              </div>
              <button class="btn" data-dl-action="open" style="height:28px;padding:0 8px;">预览</button>
              ${
                state.capabilities.message
                  ? `<button class="btn btn-primary" data-dl-action="send" style="height:28px;padding:0 8px;">发对话</button>`
                  : ''
              }
              <button class="btn btn-danger ${isConfirming ? 'confirming' : ''}" data-dl-action="delete" style="height:28px;padding:0 8px;" title="从本地文件夹彻底删除该图片">${isConfirming ? '确认删?' : '删除'}</button>
            </div>
          `;
            })
            .join('')}
        </div>
      `;
    }
  } else {
    const errHtml = state.error
      ? `<div class="status-banner error"><span>${escapeHtml(state.error)}</span></div>`
      : '';

    if (state.loading) {
      mainHtml = `${errHtml}<div class="empty"><div class="empty-title">正在连接 Pinterest…</div><div>使用代理：${escapeHtml(state.settings.effectiveProxy || '直连')}</div></div>`;
    } else if (!state.pins.length) {
      mainHtml = `
        ${errHtml}
        <div class="empty">
          <div class="empty-title">${state.tab === 'url' ? '粘贴链接一键抓图' : '搜索 Pinterest 高清参考图'}</div>
          <div>${
            state.tab === 'url'
              ? '支持单个 Pin 链接、pin.it 短链，以及任意公开画板链接。'
              : '输入英文或中文关键词，或直接点上方标签开始找图。选中「参考图」后可直接回到聊天框发指令。'
          }</div>
        </div>
      `;
    } else {
      const summaryHtml = state.searchSummary
        ? `<div class="status-banner"><span>${escapeHtml(state.searchSummary)}</span></div>`
        : '';
      mainHtml = `
        ${errHtml}
        ${summaryHtml}
        <div class="masonry">
          ${state.pins.map(renderCard).join('')}
        </div>
        ${
          state.bookmark
            ? `<div class="load-more-wrap"><button class="btn" id="load-more-btn" ${state.loadingMore ? 'disabled' : ''}>${state.loadingMore ? '加载中…' : '加载更多'}</button></div>`
            : ''
        }
      `;
    }
  }

  const refCount = state.selectedRefs.size;
  const refTrayHtml =
    refCount > 0 && state.capabilities.updateModelContext
      ? `
      <div class="ref-tray">
        <div class="ref-thumbs">
          ${Array.from(state.selectedRefs.values())
            .map((r) => `<img class="ref-thumb" src="${escapeHtml(r.pin.thumbUrl)}" title="${escapeHtml(r.pin.title)}" />`)
            .join('')}
          <span class="ref-info">已挂载 ${refCount} 张参考图到下一条消息</span>
        </div>
        <button class="btn" id="clear-refs-btn" style="height:28px;padding:0 9px;">清空</button>
      </div>
    `
      : '';

  const lb = state.lightboxPin;
  const lightboxHtml = lb
    ? `
      <div class="lightbox" id="lightbox-backdrop">
        <div class="lightbox-card">
          <div class="lightbox-img-box">
            <img src="${escapeHtml(lb.origUrl || lb.previewUrl)}" alt="${escapeHtml(lb.title)}" />
          </div>
          <div class="lightbox-footer">
            <div style="font-weight:600;font-size:13px;">${escapeHtml(lb.title)}</div>
            <div style="font-size:11px;color:var(--fg-2);">
              ${lb.width && lb.height ? `${lb.width} × ${lb.height} · ` : ''}高清原图
            </div>
            <div class="lightbox-actions">
              <button class="btn btn-primary" data-lb-action="download">下载原图</button>
              ${state.capabilities.updateModelContext ? `<button class="btn" data-lb-action="ref">${state.selectedRefs.has(lb.origUrl) ? '移出参考图' : '设为参考图'}</button>` : ''}
              ${state.capabilities.message ? `<button class="btn" data-lb-action="send">直接发给对话</button>` : ''}
              ${state.capabilities.openLinks ? `<button class="btn" data-lb-action="open">打开原页</button>` : ''}
              <button class="btn" data-lb-action="close" style="margin-left:auto;">关闭</button>
            </div>
          </div>
        </div>
      </div>
    `
    : '';

  const sm = state.sendModal;
  const smThumb = sm?.pin?.thumbUrl || sm?.downloadedItem?.thumbUrl || sm?.downloadedItem?.origUrl || '';
  const smTitle = sm?.pin?.title || sm?.downloadedItem?.title || sm?.downloadedItem?.filename || 'Pinterest 参考图';
  const sendModalHtml = sm
    ? `
      <div class="lightbox" id="send-modal-backdrop">
        <div class="send-modal-card">
          <div class="send-modal-head">
            <img src="${escapeHtml(smThumb)}" alt="" />
            <div style="min-width:0;flex:1;">
              <div class="send-modal-title">发送到当前对话</div>
              <div class="send-modal-sub">${escapeHtml(smTitle)}</div>
            </div>
          </div>
          <div class="prompt-presets">
            ${PROMPT_PRESETS.map(
              (p, i) =>
                `<button type="button" class="chip" data-prompt-preset="${i}">${escapeHtml(p.label)}</button>`
            ).join('')}
          </div>
          <textarea class="prompt-textarea" id="send-prompt-textarea" placeholder="输入你想让 AI 做什么，例如分析排版、拆解风格或反推提示词...">${escapeHtml(sm.prompt)}</textarea>
          <div class="send-modal-foot">
            <label class="check-label">
              <input type="checkbox" id="save-default-prompt-cb" ${sm.saveAsDefault ? 'checked' : ''} />
              <span>设为下次默认</span>
            </label>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn" id="send-modal-cancel" ${sm.sending ? 'disabled' : ''}>取消</button>
              <button type="button" class="btn btn-primary" id="send-modal-confirm" ${sm.sending ? 'disabled' : ''}>${sm.sending ? '发送中…' : '确认发送'}</button>
            </div>
          </div>
        </div>
      </div>
    `
    : '';

  root.innerHTML = `
    <div class="topbar">
      <div class="brand-row">
        <div class="brand">
          <span class="brand-dot">P</span>
          <span>Pinterest 灵感库</span>
        </div>
        <div class="tabs">
          <button class="tab-btn ${state.tab === 'search' ? 'active' : ''}" data-tab="search">搜图</button>
          <button class="tab-btn ${state.tab === 'url' ? 'active' : ''}" data-tab="url">粘贴链接</button>
          <button class="tab-btn ${state.tab === 'downloads' ? 'active' : ''}" data-tab="downloads">已下载${state.downloads.length ? `(${state.downloads.length})` : ''}</button>
          <button class="tab-btn ${state.tab === 'settings' ? 'active' : ''}" data-tab="settings">设置</button>
        </div>
      </div>
      ${topInputHtml}
    </div>
    <div class="main">${mainHtml}</div>
    ${refTrayHtml}
    ${lightboxHtml}
    ${sendModalHtml}
    ${state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : ''}
  `;

  const nextMain = root.querySelector('.main');
  if (nextMain) {
    if (tabChanged || shouldResetScroll) {
      nextMain.scrollTop = 0;
    } else {
      nextMain.scrollTop = prevScrollTop;
    }
  }
  shouldResetScroll = false;

  bindEvents();
}

function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      state.error = '';
      render();
    });
  });

  const searchForm = document.getElementById('search-form');
  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('search-input')?.value || '';
      runSearch(val, false);
    });
  }

  const urlForm = document.getElementById('url-form');
  if (urlForm) {
    urlForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('url-input')?.value || '';
      runFetchUrl(val, false);
    });
  }

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.searchLang = btn.dataset.lang;
      render();
    });
  });

  const toggleChipsBtn = document.getElementById('toggle-chips-btn');
  if (toggleChipsBtn) {
    toggleChipsBtn.addEventListener('click', () => {
      state.chipsExpanded = !state.chipsExpanded;
      render();
    });
  }

  document.querySelectorAll('[data-preset]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const preset = PRESET_TAGS[Number(chip.dataset.preset)];
      if (preset) runPresetTag(preset);
    });
  });

  document.querySelectorAll('[data-chip]').forEach((chip) => {
    chip.addEventListener('click', () => runSearch(chip.dataset.chip, false));
  });

  const loadMoreBtn = document.getElementById('load-more-btn');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      if (state.tab === 'url') runFetchUrl(state.urlInput, true);
      else runSearch(state.bookmarkQuery || state.query, true);
    });
  }

  document.querySelectorAll('.card').forEach((card) => {
    const origUrl = card.dataset.orig;
    const pin = state.pins.find((p) => p.origUrl === origUrl);
    if (!pin) return;

    card.querySelectorAll('[data-action]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = el.dataset.action;
        if (act === 'preview') {
          state.lightboxPin = pin;
          render();
        } else if (act === 'download') {
          handleDownload(pin);
        } else if (act === 'ref') {
          handleToggleRef(pin);
        } else if (act === 'send') {
          openSendModal({ pin });
        } else if (act === 'open' && state.capabilities.openLinks) {
          app.openLink({ url: pin.pinUrl });
        }
      });
    });
  });

  const clearRefsBtn = document.getElementById('clear-refs-btn');
  if (clearRefsBtn) {
    clearRefsBtn.addEventListener('click', async () => {
      state.selectedRefs.clear();
      render();
      await syncModelContext();
      showToast('已清空参考图');
    });
  }

  const saveSettingsBtn = document.getElementById('save-settings-btn');
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener('click', () => {
      const proxyUrl = document.getElementById('set-proxy')?.value || 'auto';
      const downloadDir = document.getElementById('set-dir')?.value || '';
      handleSaveSettings(proxyUrl, downloadDir);
    });
  }

  const clearDlBtn = document.getElementById('clear-dl-btn');
  if (clearDlBtn) {
    clearDlBtn.addEventListener('click', async () => {
      await app.callServerTool({
        name: 'pinterest_settings',
        arguments: { action: 'clear_downloads' },
      });
      state.downloads = [];
      showToast('已清空下载记录（本地文件保留）');
      render();
    });
  }

  document.querySelectorAll('[data-dl-idx]').forEach((row) => {
    const item = state.downloads[Number(row.dataset.dlIdx)];
    if (!item) return;
    row.querySelectorAll('[data-dl-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.dlAction;
        if (act === 'open') {
          await handleOpenFileInPane(item.fileUrl);
        } else if (act === 'send') {
          openSendModal({ downloadedItem: item });
        } else if (act === 'delete') {
          await handleDeleteDownload(item);
        }
      });
    });
  });

  const backdrop = document.getElementById('lightbox-backdrop');
  if (backdrop && state.lightboxPin) {
    const pin = state.lightboxPin;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        state.lightboxPin = null;
        render();
      }
    });
    backdrop.querySelectorAll('[data-lb-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.lbAction;
        if (act === 'close') {
          state.lightboxPin = null;
          render();
        } else if (act === 'download') {
          handleDownload(pin);
        } else if (act === 'ref') {
          handleToggleRef(pin);
        } else if (act === 'send') {
          openSendModal({ pin });
          state.lightboxPin = null;
          render();
        } else if (act === 'open') {
          app.openLink({ url: pin.pinUrl });
        }
      });
    });
  }
  const sendBackdrop = document.getElementById('send-modal-backdrop');
  if (sendBackdrop && state.sendModal) {
    sendBackdrop.addEventListener('click', (e) => {
      if (e.target === sendBackdrop && !state.sendModal.sending) {
        state.sendModal = null;
        render();
      }
    });
    const ta = document.getElementById('send-prompt-textarea');
    if (ta) {
      ta.addEventListener('input', () => {
        if (state.sendModal) state.sendModal.prompt = ta.value;
      });
      ta.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          confirmSendToChat();
        }
      });
    }
    const cb = document.getElementById('save-default-prompt-cb');
    if (cb) {
      cb.addEventListener('change', () => {
        if (state.sendModal) state.sendModal.saveAsDefault = cb.checked;
      });
    }
    sendBackdrop.querySelectorAll('[data-prompt-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = PROMPT_PRESETS[Number(btn.dataset.promptPreset)];
        if (preset && state.sendModal) {
          state.sendModal.prompt = preset.text;
          const textarea = document.getElementById('send-prompt-textarea');
          if (textarea) {
            textarea.value = preset.text;
            textarea.focus();
          }
        }
      });
    });
    const cancelBtn = document.getElementById('send-modal-cancel');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        state.sendModal = null;
        render();
      });
    }
    const confirmBtn = document.getElementById('send-modal-confirm');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => confirmSendToChat());
    }
  }
}

init();
