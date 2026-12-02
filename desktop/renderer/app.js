'use strict';
/* DyParse 桌面版 —— 渲染层 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  config: null,
  quality: 'highest',
  current: null,
  batch: [],
  author: { items: [], selected: new Set(), meta: null },
  downloads: new Map(),
};

/* ---------------- 工具 ---------------- */

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toast(message, kind = '') {
  const wrap = $('#toastWrap');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(16px)';
    el.style.transition = '0.25s';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function fmtCount(n) {
  if (n == null) return '—';
  if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
  return String(n);
}

function fmtDuration(sec) {
  if (!sec) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtDate(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const QUALITY_LABEL = { highest: '最高画质', original: '原画质', default: '默认 1080p' };

/* ---------------- 导航 ---------------- */

function switchPage(name) {
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.page === name));
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + name));
  if (name === 'history') loadHistory();
}

$$('.nav-item').forEach((btn) => btn.addEventListener('click', () => switchPage(btn.dataset.page)));

/* ---------------- 会话状态 ---------------- */

function setSession(kind, text) {
  const dot = $('#sessionDot');
  dot.className = 'dot ' + kind;
  $('#sessionText').textContent = text;
  const cfgSession = $('#cfgSession');
  if (cfgSession) cfgSession.textContent = text;
}

/* ---------------- 单条解析 ---------------- */

function renderResult(result) {
  const area = $('#singleResult');
  state.current = result;

  const isImage = result.type === 'image';
  const gallery = result.galleryMedia || [];

  area.innerHTML = `
    <div class="result-card">
      <div>
        <div class="cover-box">
          ${result.cover ? `<img src="${esc(result.cover)}" alt="" />` : ''}
          <span class="badge">${isImage ? `图集 · ${gallery.length} 张` : '视频 · ' + fmtDuration(result.duration)}</span>
        </div>
        ${isImage ? `
          <div class="gallery-grid" style="margin-top:10px">
            ${gallery.slice(0, 12).map((g) => `
              <div class="gallery-cell">
                ${g.image_url ? `<img src="${esc(g.image_url)}" alt="" />` : ''}
                ${g.has_live_photo ? '<span class="live-tag">实况</span>' : ''}
              </div>`).join('')}
          </div>` : ''}
      </div>

      <div class="result-body">
        <div class="result-title">${esc(result.title)}</div>
        <div class="result-meta">
          <span>作者 <b>${esc(result.author)}</b></span>
          <span>点赞 <b>${fmtCount(result.stats && result.stats.digg)}</b></span>
          <span>评论 <b>${fmtCount(result.stats && result.stats.comment)}</b></span>
          <span>发布 <b>${fmtDate(result.timestamp)}</b></span>
          <span>ID <b>${esc(result.videoId)}</b></span>
        </div>

        <div class="quality-row">
          <span class="label">下载画质</span>
          ${Object.entries(QUALITY_LABEL).map(([k, label]) => `
            <button class="chip ${state.quality === k ? 'active' : ''}" data-quality="${k}">${label}</button>
          `).join('')}
        </div>

        <div class="result-actions">
          <button class="primary-btn" id="btnDownloadCurrent">下载${isImage ? '图集' : '视频'}</button>
          <button class="ghost-btn" id="btnCopyLink">复制直链</button>
          <button class="ghost-btn" id="btnOpenFolder">打开下载目录</button>
        </div>
      </div>
    </div>
  `;

  $$('.chip', area).forEach((chip) => {
    chip.addEventListener('click', () => {
      state.quality = chip.dataset.quality;
      $$('.chip', area).forEach((c) => c.classList.toggle('active', c === chip));
    });
  });

  $('#btnDownloadCurrent').addEventListener('click', async () => {
    const btn = $('#btnDownloadCurrent');
    btn.disabled = true;
    btn.textContent = '下载中…';
    const res = await window.dy.downloadItem(result, state.quality);
    btn.disabled = false;
    if (res.ok) {
      btn.textContent = '下载完成';
      toast(`已保存 ${res.files.length} 个文件`, 'ok');
      setTimeout(() => { btn.textContent = '下载' + (isImage ? '图集' : '视频'); }, 2600);
    } else {
      btn.textContent = '重试下载';
      toast('下载失败：' + res.error, 'err');
    }
  });

  $('#btnCopyLink').addEventListener('click', async () => {
    const url = result.playHighest || result.playDefault || (result.images && result.images[0]) || '';
    await navigator.clipboard.writeText(url);
    toast('直链已复制', 'ok');
  });

  $('#btnOpenFolder').addEventListener('click', () => window.dy.openPath());
}

async function doParse() {
  const input = $('#singleInput').value.trim();
  if (!input) return toast('先粘贴链接或作品 ID', 'err');
  const btn = $('#btnParse');
  btn.disabled = true;
  btn.textContent = '解析中…';
  const res = await window.dy.parseOne(input);
  btn.disabled = false;
  btn.textContent = '开始解析';
  if (res.ok) {
    renderResult(res.result);
  } else {
    $('#singleResult').innerHTML = `<div class="empty">解析失败：${esc(res.error)}</div>`;
    toast(res.error, 'err');
  }
}

$('#btnParse').addEventListener('click', doParse);
$('#singleInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doParse();
});
$('#btnPaste').addEventListener('click', async () => {
  const text = await window.dy.readClipboard();
  if (text) {
    $('#singleInput').value = text.trim();
    toast('已粘贴剪贴板内容');
  } else {
    toast('剪贴板为空', 'err');
  }
});

/* ---------------- 批量解析 ---------------- */

function batchInputs() {
  return $('#batchInput').value.split('\n').map((s) => s.trim()).filter(Boolean);
}

$('#batchInput').addEventListener('input', () => {
  $('#batchCount').textContent = batchInputs().length + ' 条';
});

$('#btnBatchParse').addEventListener('click', async () => {
  const inputs = batchInputs();
  if (!inputs.length) return toast('每行粘贴一条链接', 'err');
  const btn = $('#btnBatchParse');
  btn.disabled = true;
  state.batch = [];
  $('#batchResults').innerHTML = '';
  $('#batchProgress').hidden = false;
  $('#batchProgressFill').style.width = '0%';

  const res = await window.dy.parseBatch(inputs);
  btn.disabled = false;
  $('#batchProgressFill').style.width = '100%';
  setTimeout(() => { $('#batchProgress').hidden = true; }, 900);

  const ok = res.results.filter((r) => r.ok).length;
  toast(`完成：成功 ${ok} / 共 ${res.results.length}`, ok ? 'ok' : 'err');
  state.batch = res.results.filter((r) => r.ok).map((r) => r.result);
  renderBatchResults(res.results);
});

function renderBatchResults(results) {
  const wrap = $('#batchResults');
  wrap.innerHTML = results.map((r, i) => {
    if (r.ok) {
      const item = r.result;
      return `
        <div class="batch-item" data-index="${i}">
          ${item.cover ? `<img src="${esc(item.cover)}" alt="" />` : '<div></div>'}
          <div>
            <div class="bi-title">${esc(item.title)}</div>
            <div class="bi-sub">${esc(item.author)} · ${item.type === 'image' ? '图集' : fmtDuration(item.duration)} · ${fmtCount(item.stats && item.stats.digg)} 赞</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="status-pill ok">成功</span>
            <button class="ghost-btn" data-dl="${i}">下载</button>
          </div>
        </div>`;
    }
    return `
      <div class="batch-item err">
        <div></div>
        <div>
          <div class="bi-title">${esc(r.input)}</div>
          <div class="bi-sub">${esc(r.error)}</div>
        </div>
        <span class="status-pill err">失败</span>
      </div>`;
  }).join('');

  $$('[data-dl]', wrap).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = results[Number(btn.dataset.dl)].result;
      btn.disabled = true;
      btn.textContent = '下载中…';
      const res = await window.dy.downloadItem(item, state.quality);
      btn.disabled = false;
      if (res.ok) {
        btn.textContent = '已下载';
        toast('已保存到下载目录', 'ok');
      } else {
        btn.textContent = '重试';
        toast('下载失败：' + res.error, 'err');
      }
    });
  });
}

/* ---------------- 作者主页 ---------------- */

$('#btnAuthorLoad').addEventListener('click', async () => {
  const input = $('#authorInput').value.trim();
  if (!input) return toast('请输入作者主页链接', 'err');
  const btn = $('#btnAuthorLoad');
  btn.disabled = true;
  btn.textContent = '加载中…';
  const pages = Number($('#authorPages').value) || 3;
  const res = await window.dy.authorLoad(input, pages);
  btn.disabled = false;
  btn.textContent = '加载作品';
  if (!res.ok) return toast(res.error, 'err');

  state.author.items = res.items;
  state.author.selected = new Set();
  state.author.meta = res.author;
  renderAuthor();
  toast(`已加载 ${res.items.length} 个作品（${res.pages} 页）`, 'ok');
  if (res.items.length <= 20) {
    setTimeout(() => toast('未登录时只能取到第一页；设置里登录抖音后可翻页抓取全部作品'), 900);
  }
});

function renderAuthor() {
  const { items, meta } = state.author;
  const head = $('#authorHead');
  if (meta) {
    head.innerHTML = `
      <div class="author-head">
        ${meta.avatar ? `<img src="${esc(meta.avatar)}" alt="" />` : ''}
        <div>
          <div class="name">${esc(meta.name)}</div>
          <div class="sub">作品 ${items.length} 个${meta.follower != null ? ' · 粉丝 ' + fmtCount(meta.follower) : ''}</div>
        </div>
      </div>`;
  }

  $('#authorActions').hidden = items.length === 0;
  $('#authorSelected').textContent = `已选 ${state.author.selected.size}`;

  const grid = $('#authorGrid');
  grid.innerHTML = items.map((it, i) => `
    <div class="media-card">
      <div class="thumb">
        ${it.cover ? `<img src="${esc(it.cover)}" alt="" />` : ''}
        <input type="checkbox" class="pick" data-pick="${i}" ${state.author.selected.has(it.videoId) ? 'checked' : ''} />
        <span class="kind">${it.type === 'image' ? '图集' : fmtDuration(it.duration)}</span>
      </div>
      <div class="info">
        <div class="t">${esc(it.title)}</div>
        <div class="row">
          <button class="ghost-btn" data-one="${i}" style="flex:1">下载</button>
        </div>
      </div>
    </div>
  `).join('');

  $$('[data-pick]', grid).forEach((cb) => {
    cb.addEventListener('change', () => {
      const item = items[Number(cb.dataset.pick)];
      if (cb.checked) state.author.selected.add(item.videoId);
      else state.author.selected.delete(item.videoId);
      $('#authorSelected').textContent = `已选 ${state.author.selected.size}`;
    });
  });

  $$('[data-one]', grid).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = items[Number(btn.dataset.one)];
      btn.disabled = true;
      btn.textContent = '下载中…';
      const res = await window.dy.downloadItem(item, state.quality);
      btn.disabled = false;
      btn.textContent = res.ok ? '已下载' : '重试';
      toast(res.ok ? '已保存' : '下载失败：' + res.error, res.ok ? 'ok' : 'err');
    });
  });
}

$('#authorSelectAll').addEventListener('change', (e) => {
  const on = e.target.checked;
  state.author.selected = on ? new Set(state.author.items.map((i) => i.videoId)) : new Set();
  renderAuthor();
});

$('#btnAuthorDownload').addEventListener('click', async () => {
  const list = state.author.items.filter((i) => state.author.selected.has(i.videoId));
  if (!list.length) return toast('先勾选作品', 'err');
  const btn = $('#btnAuthorDownload');
  btn.disabled = true;
  btn.textContent = '下载中…';
  const res = await window.dy.downloadMany(list, state.quality);
  btn.disabled = false;
  btn.textContent = '下载选中';
  toast(`完成：成功 ${res.done.length} / 失败 ${res.failed.length}`, res.failed.length ? 'err' : 'ok');
});

/* ---------------- 历史 ---------------- */

async function loadHistory() {
  const list = await window.dy.historyList();
  const wrap = $('#historyList');
  if (!list.length) {
    wrap.innerHTML = '<div class="empty">还没有解析记录</div>';
    return;
  }
  wrap.innerHTML = list.map((it) => `
    <div class="batch-item">
      ${it.cover ? `<img src="${esc(it.cover)}" alt="" />` : '<div></div>'}
      <div>
        <div class="bi-title">${esc(it.title)}</div>
        <div class="bi-sub">${esc(it.author)} · ${it.type === 'image' ? '图集' : fmtDuration(it.duration)} · ${fmtDate(Math.floor(it.savedAt / 1000))}</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="ghost-btn" data-hist-dl="${esc(it.videoId)}">下载</button>
        <button class="ghost-btn" data-hist-rm="${esc(it.videoId)}">删除</button>
      </div>
    </div>
  `).join('');

  const byId = new Map(list.map((i) => [i.videoId, i]));
  $$('[data-hist-dl]', wrap).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = byId.get(btn.dataset.histDl);
      btn.disabled = true;
      btn.textContent = '下载中…';
      const res = await window.dy.downloadItem(item, state.quality);
      btn.disabled = false;
      btn.textContent = res.ok ? '已下载' : '重试';
      toast(res.ok ? '已保存' : '下载失败：' + res.error, res.ok ? 'ok' : 'err');
    });
  });
  $$('[data-hist-rm]', wrap).forEach((btn) => {
    btn.addEventListener('click', async () => {
      await window.dy.historyRemove(btn.dataset.histRm);
      loadHistory();
    });
  });
}

$('#btnClearHistory').addEventListener('click', async () => {
  await window.dy.historyClear();
  loadHistory();
  toast('历史已清空');
});

/* ---------------- 设置 ---------------- */

async function openSettings() {
  const cfg = await window.dy.getConfig();
  state.config = cfg;
  $('#cfgDir').value = cfg.downloadDir;
  $('#cfgQuality').value = cfg.quality;
  $('#cfgNaming').value = cfg.naming;
  $('#cfgAutoOpen').checked = !!cfg.autoOpenFolder;
  state.quality = cfg.quality;
  $('#settingsModal').hidden = false;
  refreshLoginState();
}

async function refreshLoginState() {
  const st = await window.dy.loginState();
  $('#cfgLogin').textContent = st.loggedIn ? '已登录' : '未登录（匿名模式）';
}

$('#btnLogin').addEventListener('click', async () => {
  toast('已打开登录窗口，扫码后关闭该窗口即可');
  const res = await window.dy.login();
  if (res.ok && res.loggedIn) {
    toast('登录成功，作者主页可分页抓取', 'ok');
  } else if (res.ok) {
    toast('未检测到登录态', 'err');
  } else {
    toast('登录失败：' + res.error, 'err');
  }
  refreshLoginState();
});

$('#btnSettings').addEventListener('click', openSettings);
$('#btnCloseSettings').addEventListener('click', () => { $('#settingsModal').hidden = true; });

$('#btnPickDir').addEventListener('click', async () => {
  const res = await window.dy.pickDir();
  if (res.ok) {
    state.config = res.config;
    $('#cfgDir').value = res.config.downloadDir;
    toast('下载目录已更新', 'ok');
  }
});

$('#cfgQuality').addEventListener('change', async (e) => {
  state.quality = e.target.value;
  await window.dy.setConfig({ quality: e.target.value });
});

$('#cfgNaming').addEventListener('change', async (e) => {
  await window.dy.setConfig({ naming: e.target.value });
});

$('#cfgAutoOpen').addEventListener('change', async (e) => {
  await window.dy.setConfig({ autoOpenFolder: e.target.checked });
});

$('#btnRewarm').addEventListener('click', async () => {
  setSession('busy', '正在重建会话…');
  const res = await window.dy.warm();
  if (res.ok) toast('会话已就绪', 'ok');
  else toast('重建失败：' + res.error, 'err');
});

$('#btnOpenFolder').addEventListener('click', () => window.dy.openPath());

/* ---------------- 事件 ---------------- */

window.dy.on('event:status', (s) => {
  if (s.stage === 'warming') setSession('busy', '正在建立会话…');
  else if (s.stage === 'ready') setSession('ok', s.detail || '会话就绪');
  else if (s.stage === 'parsing') setSession('busy', s.detail || '解析中…');
  else if (s.stage === 'error' || s.stage === 'session-crashed') setSession('err', s.detail || '会话异常');
  else if (s.stage === 'idle') setSession('ok', '会话就绪');
});

window.dy.on('event:batch', (e) => {
  if (e.phase === 'start') {
    $('#batchProgressFill').style.width = Math.round((e.index / e.total) * 100) + '%';
  }
});

window.dy.on('event:download', (e) => {
  if (e.phase === 'progress' && e.total) {
    const pct = Math.round((e.received / e.total) * 100);
    if (pct % 25 === 0) {
      // 低频提示，避免刷屏
    }
  }
});

/* ---------------- 启动 ---------------- */

(async function init() {
  const info = await window.dy.info();
  state.config = info.config;
  state.quality = info.config.quality || 'highest';
  setSession(info.sessionReady ? 'ok' : 'busy', info.sessionReady ? '会话就绪' : '正在建立会话…');
  $('#cfgSession').textContent = info.sessionReady ? '会话就绪' : '正在建立会话…';
})();
