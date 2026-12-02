'use strict';
/**
 * 抖音会话：一个隐藏的 Chromium 窗口承载 douyin.com 页面。
 *
 * 抖音的 Web 接口在纯 HTTP 环境下会返回 "Blocked by ArgusSecurityPlugin"，
 * 只有真实浏览器上下文（__ac_signature / UIFID / ttwid + 页面签名 SDK）才放行。
 * 所以会话窗口常驻在首页，所有接口请求都通过 runInPage 在页面上下文里发起。
 */
const { BrowserWindow, session } = require('electron');
const { log } = require('./log');

const PARTITION = 'persist:douyin';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** executeJavaScript 在页面忙于风控挑战时可能永不返回，这里兜底超时 */
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise.catch(() => fallback),
    sleep(ms).then(() => fallback),
  ]);
}

class DouyinSession {
  constructor({ onStatus } = {}) {
    this.win = null;
    this.onStatus = onStatus || (() => {});
    this.ready = false;
    this._warming = null;
  }

  status(stage, detail) {
    try { this.onStatus({ stage, detail, at: Date.now() }); } catch { /* ignore */ }
  }

  async ensure() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        partition: PARTITION,
        backgroundThrottling: false,
        contextIsolation: false,
        nodeIntegration: false,
      },
    });
    this.win.webContents.setUserAgent(UA);
    this.win.webContents.setAudioMuted(true);
    this.win.webContents.on('did-fail-load', (_e, code, desc, url) => log('did-fail-load', code, desc, url));
    this.win.webContents.on('render-process-gone', () => {
      this.status('session-crashed', '浏览器会话已崩溃，将自动重建');
      this.win = null;
      this.ready = false;
    });
    return this.win;
  }

  /** 建立会话：打开首页，等待风控 cookie 与签名 SDK 就绪 */
  async warm() {
    if (this.ready) return true;
    if (this._warming) return this._warming;
    this._warming = (async () => {
      const win = await this.ensure();
      log('warm: window ready');
      this.status('warming', '正在建立抖音会话…');

      // 不阻塞：导航可能失败或被挑战页接管，但页面往往已经注入 SDK
      const loadOnce = (attempt) =>
        win.loadURL('https://www.douyin.com/')
          .then(() => log('warm: loadURL ok attempt', attempt))
          .catch((e) => {
            log('warm: loadURL err', e.message, 'attempt', attempt);
            if (attempt < 2) setTimeout(() => loadOnce(attempt + 1), 1500);
          });
      loadOnce(0);

      const deadline = Date.now() + 60000;
      let cookieCount = 0;
      let hasRisk = false;
      while (Date.now() < deadline) {
        await sleep(900);
        const cookies = await session.fromPartition(PARTITION).cookies.get({ domain: '.douyin.com' });
        cookieCount = cookies.length;
        const names = new Set(cookies.map((c) => c.name));
        hasRisk = names.has('ttwid') && (names.has('UIFID') || names.has('UIFID_TEMP'));
        const sdk = await withTimeout(
          win.webContents.executeJavaScript(
            "!!(window.byted_acrawler && typeof window.byted_acrawler.frontierSign === 'function')"
          ),
          3000,
          false
        );
        log('warm poll cookies=', cookieCount, 'risk=', hasRisk, 'sdk=', sdk);
        if (hasRisk && sdk) {
          this.ready = true;
          this.status('ready', `会话就绪（${cookieCount} 个 cookie）`);
          return true;
        }
      }
      // 超时兜底：cookie 已就绪时先放行，SDK 交给 apiJson 重试
      if (hasRisk) {
        this.ready = true;
        this.status('ready', `会话可用（${cookieCount} 个 cookie，签名 SDK 延迟就绪）`);
        return true;
      }
      throw new Error('抖音会话初始化超时，请检查网络后重试');
    })();
    try {
      return await this._warming;
    } finally {
      this._warming = null;
    }
  }

  /** 在页面上下文执行一段表达式，返回其结果 */
  async runInPage(expression) {
    await this.warm();
    const win = await this.ensure();
    return win.webContents.executeJavaScript(expression);
  }

  /** 会话 cookie（给需要直连的场景用） */
  async getCookies() {
    const list = await session.fromPartition(PARTITION).cookies.get({ domain: '.douyin.com' });
    return list.map((c) => `${c.name}=${c.value}`).join('; ');
  }

  destroy() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    this.ready = false;
  }
}

module.exports = { DouyinSession, PARTITION, UA };
