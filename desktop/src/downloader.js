'use strict';
/** 媒体下载：视频 / 图集 / 实况照片 */
const fs = require('fs');
const path = require('path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

function sanitize(name, maxLen = 60) {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const sliced = cleaned.slice(0, maxLen).trim();
  return sliced || 'untitled';
}

function baseName(item, naming = 'title') {
  const id = item.videoId || 'unknown';
  if (naming === 'id') return id;
  return `${sanitize(item.author, 20)}-${sanitize(item.title, 40)}-${id}`;
}

function guessExt(url, fallback) {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/\.(mp4|jpe?g|png|webp|gif|mov)$/i);
    if (m) return '.' + m[1].toLowerCase().replace('jpeg', 'jpg');
  } catch { /* ignore */ }
  return fallback;
}

/** 下载单个文件，返回 { file, bytes } */
async function downloadFile(url, destPath, { onProgress, timeout = 60000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Referer: 'https://www.douyin.com/' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const out = fs.createWriteStream(destPath);
    let received = 0;
    if (res.body) {
      for await (const chunk of res.body) {
        received += chunk.length;
        if (!out.write(chunk)) {
          await new Promise((r) => out.once('drain', r));
        }
        if (typeof onProgress === 'function') onProgress(received, total);
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
    return { file: destPath, bytes: received };
  } finally {
    clearTimeout(timer);
  }
}

/** 下载一个作品（视频或图集），返回已写入的文件列表 */
async function downloadItem(item, { dir, quality = 'highest', naming = 'title', onProgress } = {}) {
  const targetDir = dir || process.cwd();
  const base = baseName(item, naming);
  const files = [];

  const pickUrl = () => {
    if (quality === 'original') return item.playOriginal || item.playDefault;
    if (quality === 'default') return item.playDefault || item.playOriginal;
    return item.playHighest || item.playOriginal || item.playDefault;
  };

  if (item.type === 'image') {
    const folder = path.join(targetDir, base);
    const media = item.galleryMedia && item.galleryMedia.length
      ? item.galleryMedia
      : (item.images || []).map((url, index) => ({ index, image_url: url }));

    for (let i = 0; i < media.length; i++) {
      const m = media[i];
      const prefix = String(i + 1).padStart(2, '0');
      if (m.image_url) {
        const dest = path.join(folder, `${prefix}${guessExt(m.image_url, '.jpg')}`);
        await downloadFile(m.image_url, dest, {
          onProgress: (r, t) => onProgress && onProgress({ file: dest, received: r, total: t, index: i, count: media.length }),
        });
        files.push(dest);
      }
      if (m.live_photo_raw_url) {
        const dest = path.join(folder, `${prefix}_live.mp4`);
        await downloadFile(m.live_photo_raw_url, dest, {
          onProgress: (r, t) => onProgress && onProgress({ file: dest, received: r, total: t, index: i, count: media.length }),
        });
        files.push(dest);
      }
    }
    return { files, folder };
  }

  const url = pickUrl();
  if (!url) throw new Error('没有可用的视频地址');
  const dest = path.join(targetDir, `${base}.mp4`);
  await downloadFile(url, dest, {
    onProgress: (r, t) => onProgress && onProgress({ file: dest, received: r, total: t }),
  });
  files.push(dest);
  return { files, folder: targetDir };
}

module.exports = { downloadItem, downloadFile, sanitize, baseName };
