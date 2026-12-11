param(
  [string]$OutDir = "release\键鼠桌面精灵"
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
  Write-Host "[1/3] Building production frontend and Tauri release binary..." -ForegroundColor Cyan
  pnpm tauri build --no-bundle
  if ($LASTEXITCODE -ne 0) {
    throw "tauri build failed with exit code $LASTEXITCODE"
  }

  $exeSrc = Join-Path $repoRoot "src-tauri\target\release\keyboard-ani.exe"
  if (-not (Test-Path $exeSrc)) {
    throw "Release executable not found at $exeSrc"
  }

  $destDir = Join-Path $repoRoot $OutDir
  Get-Process -Name "KeyboardAni", "键鼠桌面精灵" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 350

  if (Test-Path $destDir) {
    Remove-Item -Recurse -Force $destDir
  }
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null

  Write-Host "[2/3] Assembling portable folder at $destDir ..." -ForegroundColor Cyan
  Copy-Item -Path $exeSrc -Destination (Join-Path $destDir "键鼠桌面精灵.exe") -Force

  $readmeContent = @"
键鼠桌面精灵 绿色便携版 (Windows x64)
====================================

【启动方式】
直接双击本文件夹中的「键鼠桌面精灵.exe」即可运行（无需安装，无控制台黑框）。

【基础交互】
- 全局键鼠同步：无需聚焦窗口，在任意软件或无边框游戏中敲键盘、动鼠标、滚滚轮均会实时联动。
- 鼠标运动时：握鼠手自动锁定在 3D 鼠标上，键盘操作自动切换为单手模式。
- 按键字符飘字：按下字符键及 Shift 组合符号（如 ! @ # ? 等）时在键帽上方无背景飘出字符，自动过滤功能键，可在设置中开关。
- 摸头互动：按住角色头部可触发眯眼开心笑表情。
- 移动位置：按住角色身体或桌面即可拖拽到屏幕任意角落，并自动记忆位置。
- 打开设置：右键点击挂件，或点击任务栏右下角托盘图标打开浅色现代设置窗口。
- 锁定鼠标穿透：开启后整窗穿透不挡操作；按住 Alt 键可临时拖拽或右键打开设置。
- 外观个性化：设置窗口支持自定义毛发渐变色、耳机颜色/显隐、原木桌面色、桌垫色、鼠标色与 4 套键盘主题。
- 音乐 Bloom 律动：播放系统音乐时自动监听本地音频，可单选脑后 32 柱炫彩光圈或双耳声波粒子；无操作达到设定时长后自动在 6 种听歌动作间轮换。
- 开机自启动与退出：设置窗口支持一键开启登录自启动及「退出程序」按钮。

【配置文件位置】
%APPDATA%\KeyboardAni\settings.json
"@
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText((Join-Path $destDir "使用说明.txt"), $readmeContent, $utf8Bom)

  $exeInfo = Get-Item (Join-Path $destDir "键鼠桌面精灵.exe")
  $sizeMB = [Math]::Round($exeInfo.Length / 1MB, 2)
  Write-Host "[3/3] Done! Portable package ready:" -ForegroundColor Green
  Write-Host "      Folder: $destDir" -ForegroundColor Green
  Write-Host "      Binary: 键鼠桌面精灵.exe ($sizeMB MB)" -ForegroundColor Green
} finally {
  Pop-Location
}