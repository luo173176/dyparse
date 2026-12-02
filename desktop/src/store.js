'use strict';
/** 配置与解析历史（JSON 落盘，放在 Electron userData 目录） */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  downloadDir: '',
  quality: 'highest',
  naming: 'title',
  maxAuthorPages: 10,
  autoOpenFolder: false,
};

class Store {
  constructor() {
    this.dir = app.getPath('userData');
    this.configFile = path.join(this.dir, 'config.json');
    this.historyFile = path.join(this.dir, 'history.json');
    fs.mkdirSync(this.dir, { recursive: true });
    this.config = this.read(this.configFile, { ...DEFAULTS });
    this.history = this.read(this.historyFile, []);
  }

  read(file, fallback) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      return raw && typeof raw === 'object' ? raw : fallback;
    } catch {
      return fallback;
    }
  }

  write(file, data) {
    try {
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('写入失败', file, e.message);
    }
  }

  getConfig() {
    const cfg = { ...DEFAULTS, ...this.config };
    if (!cfg.downloadDir) cfg.downloadDir = path.join(app.getPath('downloads'), 'DyParse');
    return cfg;
  }

  setConfig(patch) {
    this.config = { ...this.getConfig(), ...patch };
    this.write(this.configFile, this.config);
    return this.getConfig();
  }

  listHistory() {
    return this.history;
  }

  addHistory(entry) {
    const item = { ...entry, savedAt: Date.now() };
    this.history = [item, ...this.history.filter((h) => h.videoId !== entry.videoId)].slice(0, 500);
    this.write(this.historyFile, this.history);
    return this.history;
  }

  removeHistory(videoId) {
    this.history = this.history.filter((h) => h.videoId !== videoId);
    this.write(this.historyFile, this.history);
    return this.history;
  }

  clearHistory() {
    this.history = [];
    this.write(this.historyFile, this.history);
    return this.history;
  }
}

module.exports = { Store };
