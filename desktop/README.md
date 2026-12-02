# DyParse 桌面版

抖音作品解析与下载工具，Windows 桌面版。功能对标 [kd64i/dyparse](https://github.com/kd64i/dyparse)（Android 客户端 + PHP 服务端），但**不需要自建服务器**——解析能力直接内置在桌面应用里。

> **下载现成版本**：[Releases → DyParse-win32-x64.zip](https://github.com/luo173176/dyparse/releases/tag/desktop-v1.0.0)（Windows 便携版，解压后双击 `DyParse.exe`）

## 功能

| 功能 | 说明 |
| --- | --- |
| 单条解析 | 粘贴分享口令 / 分享链接 / 作品 ID，解析视频或图集 |
| 批量解析 | 一次提交多条链接，逐条解析并汇总 |
| 作者主页 | 输入作者主页链接，抓取作品列表后勾选批量下载 |
| 画质选择 | 默认 1080p / 原画质 / 最高画质（按 `bit_rate` 最高档） |
| 图集与实况 | 识别图集与实况照片，分别保存图片与实况视频轨 |
| 解析历史 | 本地记录最近 500 条，可重新下载 |
| 抖音登录 | 扫码登录后作者主页可分页抓取全部作品 |

## 为什么内置一个隐藏浏览器

抖音的 Web 接口对无浏览器环境的请求直接返回：

```
Blocked by ArgusSecurityPlugin Uifid Not Found
```

原项目的解法是「PHP 服务端 + 真人账号 Cookie」。桌面版换了条更稳的路：用一个隐藏的 Chromium 窗口常驻 `douyin.com`，让页面自己的风控 SDK 完成 `__ac_signature` / `UIFID` / `ttwid` 与请求签名，应用只在页面上下文里调用接口。

具体做法（`src/douyin-api.js`）：

1. 隐藏窗口加载 `https://www.douyin.com/`，等 cookie 与 `window.byted_acrawler` 就绪；
2. 用页面里的 `byted_acrawler.frontierSign({ url })` 生成 `X-Bogus`；
3. 在页面内 `fetch` 同源接口（自动带全部 cookie），拿 JSON；
4. 结果交给 `src/parser.js` 拍平成应用结构，画质候选选择逻辑与 PHP 版 `data.php` 等价。

这样签名永远由抖音自己的 SDK 生成，不会随算法版本失效。

## 目录结构

```
dyparse-desktop/
├── main.js                 # Electron 主进程：窗口、IPC、解析调度
├── preload.js              # 主窗口 preload（window.dy）
├── src/
│   ├── browser.js          # 隐藏会话窗口（预热 / 生命周期）
│   ├── douyin-api.js       # 页面内签名 + 接口调用
│   ├── parser.js           # aweme → 应用结构（画质候选、图集、实况）
│   ├── downloader.js       # 视频 / 图集 / 实况下载
│   ├── store.js            # 配置与解析历史（JSON）
│   ├── preload-capture.js  # 页面 hook（备用抓取通道）
│   └── log.js              # 文件日志
├── renderer/               # 界面（原生 HTML/CSS/JS）
└── scripts/
    ├── e2e.js              # 端到端自检：会话 → 解析 → 下载 → 作者列表
    └── build-release.ps1   # 打包便携版
```

## 开发

```bash
npm install          # 安装 Electron
npx electron .       # 启动开发版
node scripts/e2e.js  # 端到端自检（结果写到 .cache/e2e.log）
```

## 打包

```powershell
pwsh -File scripts/build-release.ps1
# 产物：release/DyParse-win32-x64/DyParse.exe
```

## 数据位置

| 内容 | 路径 |
| --- | --- |
| 设置 / 历史 / 日志 | `%APPDATA%\dyparse-desktop\` |
| 抖音登录态 | Electron 分区 `persist:douyin`（同目录） |
| 下载目录 | 默认 `下载\DyParse`，可在设置里改 |

## 与原项目的差异

| 项 | 原项目 | 桌面版 |
| --- | --- | --- |
| 服务端 | 必需，PHP + 抖音 Cookie | 不需要，内置 |
| 签名 | PHP 复刻 `a_bogus` | 页面 SDK 生成 `X-Bogus` |
| 作者分页 | 服务端带 Cookie 抓取 | 未登录仅第一页；登录后可翻页 |
| 存储 | Room 数据库 | JSON 文件 |
| 界面 | Jetpack Compose 液态玻璃 | 深色玻璃拟态（原生 Web） |

## 已知限制

- 未登录时抖音只允许作者主页返回第一页作品（20 条），这是平台限制；在「设置 → 登录抖音」扫码后可翻页。
- 私密作品、好友可见作品、已删除作品无法解析。
- 首次启动需要 5-10 秒建立会话；会话失效时点「重建会话」。
- 仅支持 Windows（打包脚本按 win32-x64 输出）。

## 免责声明

本项目仅用于学习 Electron 开发与网络协议分析。请勿用于商业用途或侵犯他人著作权、违反平台服务条款的行为。解析与下载的内容版权归原作者所有，请自行承担使用后果。
