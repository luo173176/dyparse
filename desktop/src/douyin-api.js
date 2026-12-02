'use strict';
/**
 * 抖音 Web API 调用层：所有请求都在隐藏窗口的页面上下文里发起。
 *
 * 原因：抖音的 Web 接口要求 X-Bogus / a_bogus 签名 + 完整风控 cookie，
 * 而签名函数就在页面的 byted_acrawler 里。页面内 fetch 天然同源、带 cookie，
 * 签名由页面 SDK 生成 —— 比在 Node 侧复刻算法可靠得多。
 */

const { log } = require('./log');

const COMMON =
  '&update_version_code=170400&pc_client_type=1&pc_libra_divert=Windows' +
  '&support_h265=1&support_dash=1&version_code=290100&version_name=29.1.0' +
  '&cookie_enabled=true&screen_width=1920&screen_height=1080' +
  '&browser_language=zh-CN&browser_platform=Win32&browser_name=Chrome' +
  '&browser_version=130.0.0.0&browser_online=true&engine_name=Blink' +
  '&engine_version=130.0.0.0&os_name=Windows&os_version=10' +
  '&cpu_core_num=12&device_memory=8&platform=PC&downlink=10' +
  '&effective_type=4g&round_trip_time=100';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class DouyinApi {
  /** @param {{session: import('./browser').DouyinSession}} opts */
  constructor({ session }) {
    this.session = session;
  }

  /** 在页面上下文里带 X-Bogus 签名请求一个抖音接口，返回解析后的 JSON */
  async apiJson(urlPath, query, { retries = 2, timeout = 20000 } = {}) {
    log('apiJson: warm start', urlPath);
    await this.session.warm();
    log('apiJson: warm done');
    const win = await this.session.ensure();
    const full = `https://www.douyin.com${urlPath}?${query}`;
    const code = `(async () => {
      const full = ${JSON.stringify(full)};
      try {
        const signer = window.byted_acrawler;
        if (!signer || typeof signer.frontierSign !== 'function') {
          return { ok: false, error: 'signer-not-ready' };
        }
        const xb = signer.frontierSign({ url: full })['X-Bogus'];
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ${Math.max(3000, timeout - 2000)});
        let r;
        try {
          r = await fetch(full + '&X-Bogus=' + encodeURIComponent(xb), {
            credentials: 'include',
            signal: ctrl.signal,
            headers: { 'Accept': 'application/json, text/plain, */*' },
          });
        } finally {
          clearTimeout(timer);
        }
        const t = await r.text();
        return { ok: r.ok, status: r.status, body: t };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    })()`;

    let lastError = '';
    for (let attempt = 0; attempt <= retries; attempt++) {
      log('apiJson: exec attempt', attempt);
      const res = await Promise.race([
        win.webContents.executeJavaScript(code).catch((e) => ({ ok: false, error: e.message })),
        sleep(timeout + 3000).then(() => ({ ok: false, error: 'exec-timeout' })),
      ]);
      log('apiJson: exec result ok=', res && res.ok, 'err=', (res && res.error) || '', 'len=', res && res.body ? res.body.length : 0);
      if (res && res.ok && res.body) {
        if (res.body.startsWith('Blocked by')) {
          lastError = res.body.slice(0, 120);
        } else {
          try {
            const json = JSON.parse(res.body);
            if (json && (json.status_code === 0 || json.status_code === undefined || json.aweme_detail)) {
              return json;
            }
            lastError = `接口返回 status_code=${json && json.status_code}`;
          } catch {
            lastError = '响应不是 JSON：' + res.body.slice(0, 80);
          }
        }
      } else {
        lastError = (res && (res.error || `HTTP ${res.status}`)) || '未知错误';
      }
      if (attempt < retries) await sleep(1200 + attempt * 800);
    }
    throw new Error(lastError || '请求失败');
  }

  /** 作品详情 */
  async getDetail(awemeId) {
    const query =
      'device_platform=webapp&aid=6383&channel=channel_pc_web&aweme_id=' + awemeId + COMMON;
    const json = await this.apiJson('/aweme/v1/web/aweme/detail/', query);
    if (!json.aweme_detail) throw new Error('接口未返回作品数据（可能已删除或仅粉丝可见）');
    return json.aweme_detail;
  }

  /** 作者作品列表（一页） */
  async getAuthorPage(secUid, cursor = 0, count = 20) {
    const query =
      'device_platform=webapp&aid=6383&channel=channel_pc_web&sec_user_id=' + secUid +
      '&max_cursor=' + cursor +
      '&locate_query=false&show_live_replay_strategy=1&need_time_list=1&time_list_query=0' +
      '&publish_video_strategy_type=2&from_user_page=1&count=' + count + COMMON;
    return this.apiJson('/aweme/v1/web/aweme/post/', query);
  }

  /** 作者作品列表（自动翻页） */
  async getAuthorPosts(secUid, { maxPages = 10, count = 20, onPage } = {}) {
    const pages = [];
    let cursor = 0;
    for (let i = 0; i < maxPages; i++) {
      let json;
      try {
        json = await this.getAuthorPage(secUid, cursor, count);
      } catch (e) {
        if (pages.length === 0) throw e;
        break;
      }
      const list = Array.isArray(json.aweme_list) ? json.aweme_list : [];
      pages.push(json);
      if (typeof onPage === 'function') onPage(json, i);
      if (!list.length || !json.has_more) break;
      const next = Number(json.max_cursor) || 0;
      if (next === cursor) break;
      cursor = next;
      await sleep(900);
    }
    return pages;
  }

  /** 作者信息（user/profile 接口，拿昵称/头像/粉丝数） */
  async getAuthorProfile(secUid) {
    const query = 'device_platform=webapp&aid=6383&channel=channel_pc_web&sec_user_id=' + secUid + COMMON;
    try {
      const json = await this.apiJson('/aweme/v1/web/user/profile/other/', query, { retries: 1 });
      return json.user || null;
    } catch {
      return null;
    }
  }
}

module.exports = { DouyinApi, COMMON };
