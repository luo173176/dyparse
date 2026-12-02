# DyParse 桌面版 —— 便携版打包
# 用法：pwsh -File scripts/build-release.ps1
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'node_modules\electron\dist'
$release = Join-Path $root 'release'
$appDir = Join-Path $release 'DyParse-win32-x64'
$resApp = Join-Path $appDir 'resources\app'

if (-not (Test-Path $dist)) { throw "找不到 Electron 运行时：$dist" }

Write-Host "清理旧的 release…"
if (Test-Path $release) { Remove-Item $release -Recurse -Force }
New-Item -ItemType Directory -Path $appDir -Force | Out-Null

Write-Host "复制 Electron 运行时…"
Copy-Item "$dist\*" $appDir -Recurse -Force

Write-Host "写入应用代码…"
New-Item -ItemType Directory -Path $resApp -Force | Out-Null
Copy-Item (Join-Path $root 'main.js') $resApp
Copy-Item (Join-Path $root 'preload.js') $resApp
Copy-Item (Join-Path $root 'package.json') $resApp
Copy-Item (Join-Path $root 'src') $resApp -Recurse
Copy-Item (Join-Path $root 'renderer') $resApp -Recurse
Copy-Item (Join-Path $root 'README.md') $resApp -ErrorAction SilentlyContinue

# 去掉默认示例应用
Remove-Item (Join-Path $appDir 'resources\default_app.asar') -ErrorAction SilentlyContinue

# 改可执行文件名
$exe = Join-Path $appDir 'electron.exe'
$target = Join-Path $appDir 'DyParse.exe'
if (Test-Path $exe) { Rename-Item $exe 'DyParse.exe' }

# 生成一个便捷启动说明
@'
DyParse 桌面版（便携版）
========================

双击 DyParse.exe 启动。

首次启动会自动建立抖音会话（隐藏窗口），大约 5-10 秒。
解析记录、设置、抖音登录态保存在：
  %APPDATA%\dyparse-desktop\

下载目录默认在「下载\DyParse」，可在设置里修改。
'@ | Set-Content -Path (Join-Path $release '使用说明.txt') -Encoding utf8

$size = (Get-ChildItem $appDir -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("完成：{0}" -f $target)
Write-Host ("体积：{0:N1} MB" -f ($size / 1MB))
