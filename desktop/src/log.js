'use strict';
/** 极简文件日志（GUI 模式下 stdout 不可靠） */
const fs = require('fs');

let target = null;

function init(file) {
  target = file;
  try { fs.writeFileSync(file, ''); } catch { /* ignore */ }
}

function log(...args) {
  if (!target) return;
  try {
    fs.appendFileSync(target, new Date().toISOString().slice(11, 23) + ' ' + args.map(String).join(' ') + '\n');
  } catch { /* ignore */ }
}

module.exports = { init, log };
