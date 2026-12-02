'use strict';
// 端到端：会话 → detail → 结果 → 下载，验证核心链路
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { DouyinSession } = require('../src/browser');
const { DouyinApi } = require('../src/douyin-api');
const { buildResult, mapAuthorItem } = require('../src/parser');
const { downloadItem } = require('../src/downloader');
const appLog = require('../src/log');

const CACHE = path.join(__dirname, '..', '.cache');
fs.mkdirSync(CACHE, { recursive: true });
const TRACE = path.join(CACHE, 'e2e.log');
fs.writeFileSync(TRACE, '');
const trace = (...a) => fs.appendFileSync(TRACE, a.join(' ') + '\n');

const AWEME_ID = process.argv[2] || '7069979868804418851';
const SEC_UID = process.argv[3] || 'MS4wLjABAAAAUpIowEL3ygUAahQB47vy8sbYMB1eIr40qtlDwxhxFGw';

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  appLog.init(path.join(CACHE, 'e2e-app.log'));
  const session = new DouyinSession({ onStatus: (s) => trace('status:', s.stage, s.detail || '') });
  const api = new DouyinApi({ session });
  try {
    await session.warm();
    trace('warm ok');

    // 1) 单条
    const item = await api.getDetail(AWEME_ID);
    const result = buildResult(item, { videoId: AWEME_ID });
    trace('detail:', result.author, '|', result.type, '|', (result.title || '').slice(0, 30));
    trace('  playHighest:', String(result.playHighest).slice(0, 100));
    fs.writeFileSync(path.join(CACHE, 'e2e-result.json'), JSON.stringify(result, null, 2));

    // 2) 下载
    const dl = await downloadItem(result, {
      dir: path.join(CACHE, 'dl'),
      quality: 'highest',
      naming: 'title',
      onProgress: (p) => { /* noop */ },
    });
    for (const f of dl.files) {
      const st = fs.statSync(f);
      trace('downloaded:', path.basename(f), st.size, 'bytes');
    }

    // 3) 作者列表
    const pages = await api.getAuthorPosts(SEC_UID, { maxPages: 2, count: 20 });
    let count = 0;
    for (const p of pages) count += (p.aweme_list || []).length;
    trace('author pages:', pages.length, 'items:', count);
    if (pages[0] && pages[0].aweme_list && pages[0].aweme_list[0]) {
      const first = mapAuthorItem(pages[0].aweme_list[0]);
      trace('  first item:', first.videoId, '|', first.type, '|', (first.title || '').slice(0, 30));
    }
    trace('E2E OK');
  } catch (e) {
    trace('E2E FAIL:', e.message, '\n', e.stack || '');
  }
  session.destroy();
  app.quit();
});
