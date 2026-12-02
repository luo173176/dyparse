'use strict';
/** 主窗口 preload：把主进程能力以 window.dy 暴露给渲染层 */
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['event:status', 'event:batch', 'event:download'];

contextBridge.exposeInMainWorld('dy', {
  info: () => ipcRenderer.invoke('app:info'),
  warm: () => ipcRenderer.invoke('session:warm'),
  login: () => ipcRenderer.invoke('session:login'),
  loginState: () => ipcRenderer.invoke('session:loginState'),

  parseOne: (input) => ipcRenderer.invoke('parse:one', { input }),
  parseBatch: (inputs) => ipcRenderer.invoke('parse:batch', { inputs }),
  authorLoad: (input, maxPages) => ipcRenderer.invoke('author:load', { input, maxPages }),

  downloadItem: (item, quality) => ipcRenderer.invoke('download:item', { item, quality }),
  downloadMany: (items, quality) => ipcRenderer.invoke('download:many', { items, quality }),

  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  pickDir: () => ipcRenderer.invoke('config:pickDir'),

  historyList: () => ipcRenderer.invoke('history:list'),
  historyRemove: (videoId) => ipcRenderer.invoke('history:remove', videoId),
  historyClear: () => ipcRenderer.invoke('history:clear'),

  openPath: (target) => ipcRenderer.invoke('shell:openPath', target),
  showItem: (file) => ipcRenderer.invoke('shell:showItem', file),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),

  on: (channel, handler) => {
    if (!EVENTS.includes(channel)) return () => {};
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
