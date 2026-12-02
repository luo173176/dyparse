'use strict';
/** DyParse 桌面版 —— Electron 主进程 */
const { app, BrowserWindow, ipcMain, shell, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');

const { DouyinSession, UA } = require('./src/browser');
const { DouyinApi } = require('./src/douyin-api');
const { buildResult, mapAuthorItem } = require('./src/parser');
const { downloadItem } = require('./src/downloader');
const { Store } = require('./src/store');
const appLog = require('./src/log');

let mainWindow = null;
let store = null;
let douyinSession = null;
let douyinApi = null;

// 隐藏的会话窗口不需要 GPU；关掉可避免部分机器上渲染进程加载失败
app.disableHardwareAcceleration();

// 单实例
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1040,
    minHeight: 700,
    backgroundColor: '#0b0d12',
    title: 'DyParse 桌面版',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  // 外链用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ==================== 解析 ====================

/** 从分享口令 / 链接 / 作品 ID 提取 aweme_id */
async function resolveAwemeId(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('请输入抖音链接或作品 ID');
  if (/^\d{5,}$/.test(text)) return { videoId: text, resolvedUrl: '' };

  const m = text.match(/https?:\/\/[^\s]+/);
  if (!m) throw new Error('没有识别到链接，请粘贴完整的分享内容');

  const target = m[0].replace(/^["'（(]+|["'）)]+$/g, '');
  let finalUrl = '';
  try {
    const res = await fetch(target, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Referer: 'https://www.douyin.com/' },
      signal: AbortSignal.timeout(12000),
    });
    finalUrl = res.url || target;
    try { await res.body?.cancel(); } catch { /* ignore */ }
  } catch (e) {
    throw new Error('无法访问该链接：' + e.message);
  }

  const hit =
    finalUrl.match(/\/(?:video|note|slides)\/(\d{5,})/) ||
    finalUrl.match(/[?&](?:modal_id|aweme_id|item_id)=(\d{5,})/) ||
    finalUrl.match(/(\d{15,})/);
  if (!hit) throw new Error('链接里没有作品 ID，可能是作者主页或直播链接');
  return { videoId: hit[1], resolvedUrl: finalUrl };
}

async function parseOne(input, { quality } = {}) {
  const { videoId, resolvedUrl } = await resolveAwemeId(input);
  const item = await douyinApi.getDetail(videoId);
  const result = buildResult(item, { videoId, resolvedUrl, input });
  if (quality) result.quality = quality;
  return result;
}

/** 从作者主页链接提取 sec_uid */
async function resolveSecUid(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('请输入作者主页链接');
  const direct = text.match(/user\/([\w-]+)/) || text.match(/sec_uid=([\w-]+)/);
  if (direct) return direct[1];

  const m = text.match(/https?:\/\/[^\s]+/);
  if (!m) throw new Error('没有识别到链接');
  let finalUrl = '';
  try {
    const res = await fetch(m[0].replace(/^["'（(]+|["'）)]+$/g, ''), {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Referer: 'https://www.douyin.com/' },
      signal: AbortSignal.timeout(12000),
    });
    finalUrl = res.url || '';
    try { await res.body?.cancel(); } catch { /* ignore */ }
  } catch (e) {
    throw new Error('无法访问该链接：' + e.message);
  }
  const hit = finalUrl.match(/user\/([\w-]+)/) || finalUrl.match(/sec_uid=([\w-]+)/);
  if (!hit) throw new Error('链接里没有作者 ID');
  return hit[1];
}

// ==================== IPC ====================

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    config: store.getConfig(),
    sessionReady: !!(douyinSession && douyinSession.ready),
    electron: process.versions.electron,
  }));

  ipcMain.handle('session:warm', async () => {
    try {
      await douyinSession.warm();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 打开一个可见窗口让用户扫码登录；cookie 与隐藏会话共用同一个 partition
  ipcMain.handle('session:login', async () => {
    const loginWin = new BrowserWindow({
      width: 1080,
      height: 820,
      title: '登录抖音（扫码后可直接关闭本窗口）',
      autoHideMenuBar: true,
      webPreferences: { partition: 'persist:douyin' },
    });
    loginWin.loadURL('https://www.douyin.com/');
    return new Promise((resolve) => {
      loginWin.on('closed', async () => {
        try {
          const cookie = await douyinSession.getCookies();
          const loggedIn = /(?:^|;\s*)(sessionid|sessionid_ss|sid_tt)=/.test(cookie);
          if (loggedIn) douyinSession.ready = false; // 让下次请求重新确认 SDK
          resolve({ ok: true, loggedIn });
        } catch (e) {
          resolve({ ok: false, error: e.message });
        }
      });
    });
  });

  ipcMain.handle('session:loginState', async () => {
    try {
      const cookie = await douyinSession.getCookies();
      return { loggedIn: /(?:^|;\s*)(sessionid|sessionid_ss|sid_tt)=/.test(cookie) };
    } catch {
      return { loggedIn: false };
    }
  });

  ipcMain.handle('parse:one', async (_e, { input }) => {
    try {
      appLog.log('parse:one', input);
      send('event:status', { stage: 'parsing', detail: '正在解析…' });
      const result = await parseOne(input);
      appLog.log('parse:one ok', result.videoId);
      store.addHistory(result);
      send('event:status', { stage: 'idle', detail: '' });
      return { ok: true, result };
    } catch (e) {
      appLog.log('parse:one FAIL', e.message);
      send('event:status', { stage: 'idle', detail: '' });
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('parse:batch', async (_e, { inputs }) => {
    const list = (inputs || []).map((s) => String(s).trim()).filter(Boolean);
    const results = [];
    for (let i = 0; i < list.length; i++) {
      send('event:batch', { phase: 'start', index: i, total: list.length, input: list[i] });
      try {
        const result = await parseOne(list[i]);
        store.addHistory(result);
        results.push({ ok: true, input: list[i], result });
        send('event:batch', { phase: 'done', index: i, total: list.length, ok: true, result });
      } catch (e) {
        results.push({ ok: false, input: list[i], error: e.message });
        send('event:batch', { phase: 'done', index: i, total: list.length, ok: false, error: e.message });
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    return { ok: true, results };
  });

  ipcMain.handle('author:load', async (_e, { input, maxPages = 10 }) => {
    try {
      send('event:status', { stage: 'parsing', detail: '正在读取作者主页…' });
      const secUid = await resolveSecUid(input);
      const pages = await douyinApi.getAuthorPosts(secUid, { maxPages });
      const items = [];
      const seen = new Set();
      for (const page of pages) {
        for (const aw of page.aweme_list || []) {
          const mapped = mapAuthorItem(aw);
          if (!mapped.videoId || seen.has(mapped.videoId)) continue;
          seen.add(mapped.videoId);
          items.push(mapped);
        }
      }
      const profile = pages[0]?.user || (await douyinApi.getAuthorProfile(secUid));
      send('event:status', { stage: 'idle', detail: '' });
      return {
        ok: true,
        author: {
          secUid,
          name: profile?.nickname || items[0]?.author || '未知作者',
          avatar: profile?.avatar_thumb?.url_list?.[0] || null,
          follower: profile?.follower_count ?? null,
          total: pages[0]?.total ?? null,
        },
        items,
        pages: pages.length,
      };
    } catch (e) {
      send('event:status', { stage: 'idle', detail: '' });
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('download:item', async (_e, { item, quality }) => {
    try {
      const cfg = store.getConfig();
      const res = await downloadItem(item, {
        dir: cfg.downloadDir,
        quality: quality || cfg.quality,
        naming: cfg.naming,
        onProgress: (p) => send('event:download', { phase: 'progress', ...p }),
      });
      if (cfg.autoOpenFolder) shell.openPath(res.folder);
      return { ok: true, ...res };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('download:many', async (_e, { items, quality }) => {
    const cfg = store.getConfig();
    const list = items || [];
    const done = [];
    const failed = [];
    for (let i = 0; i < list.length; i++) {
      send('event:download', { phase: 'item-start', index: i, total: list.length, title: list[i].title });
      try {
        const res = await downloadItem(list[i], {
          dir: cfg.downloadDir,
          quality: quality || cfg.quality,
          naming: cfg.naming,
          onProgress: (p) => send('event:download', { phase: 'progress', index: i, total: list.length, ...p }),
        });
        done.push(res);
        send('event:download', { phase: 'item-done', index: i, total: list.length, ok: true, files: res.files.length });
      } catch (e) {
        failed.push({ item: list[i], error: e.message });
        send('event:download', { phase: 'item-done', index: i, total: list.length, ok: false, error: e.message });
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    if (cfg.autoOpenFolder && done.length) shell.openPath(cfg.downloadDir);
    return { ok: true, done, failed };
  });

  ipcMain.handle('config:get', () => store.getConfig());
  ipcMain.handle('config:set', (_e, patch) => store.setConfig(patch || {}));

  ipcMain.handle('config:pickDir', async () => {
    const cfg = store.getConfig();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择下载目录',
      defaultPath: cfg.downloadDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false };
    return { ok: true, config: store.setConfig({ downloadDir: res.filePaths[0] }) };
  });

  ipcMain.handle('history:list', () => store.listHistory());
  ipcMain.handle('history:remove', (_e, videoId) => store.removeHistory(videoId));
  ipcMain.handle('history:clear', () => store.clearHistory());

  ipcMain.handle('shell:openPath', async (_e, target) => {
    const p = target || store.getConfig().downloadDir;
    fs.mkdirSync(p, { recursive: true });
    return shell.openPath(p);
  });

  ipcMain.handle('shell:showItem', (_e, file) => {
    if (file && fs.existsSync(file)) shell.showItemInFolder(file);
    return true;
  });

  ipcMain.handle('clipboard:read', () => clipboard.readText());
}

// ==================== 生命周期 ====================

app.whenReady().then(() => {
  appLog.init(path.join(app.getPath('userData'), 'app.log'));
  appLog.log('app ready');
  store = new Store();
  douyinSession = new DouyinSession({ onStatus: (s) => send('event:status', s) });
  douyinApi = new DouyinApi({ session: douyinSession });

  registerIpc();
  createWindow();

  // 后台预热会话，不阻塞界面
  setTimeout(() => {
    douyinSession.warm().catch((e) => send('event:status', { stage: 'error', detail: e.message }));
  }, 1200);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (douyinSession) douyinSession.destroy();
});
