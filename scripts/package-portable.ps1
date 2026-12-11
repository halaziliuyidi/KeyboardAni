param(
  [string]$OutDir = "release\KeyMouseDesktopSprite"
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
  Get-Process -Name "KeyboardAni", "键鼠桌面精灵", "KeyMouseDesktopSprite" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 350

  if (Test-Path $destDir) {
    Remove-Item -Recurse -Force $destDir
  }
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null

  Write-Host "[2/3] Assembling portable folder at $destDir ..." -ForegroundColor Cyan
  Copy-Item -Path $exeSrc -Destination (Join-Path $destDir "KeyMouseDesktopSprite.exe") -Force
  $licenseSrc = Join-Path $repoRoot "LICENSE"
  if (Test-Path $licenseSrc) {
    Copy-Item -Path $licenseSrc -Destination (Join-Path $destDir "LICENSE") -Force
  }

  $readmeContent = @"
KeyMouse Desktop Sprite - Portable Edition (Windows x64)
========================================================

[Quick Start]
Double-click "KeyMouseDesktopSprite.exe" to launch (no installer, no console window).

[Highlights]
- Global Key & Mouse Sync: Works across desktop apps and borderless fullscreen games.
- Mouse-Hand Lock: While moving/clicking the mouse, the other hand handles all keystrokes.
- Floating Key Popups: Box-free character & Shift-symbol popups above pressed keys.
- Petting & Dragging: Hold head to pet; drag body/desk to move anywhere on screen.
- Settings & Tray: Right-click the widget or click the tray icon to open Settings.
- Bilingual UI: Auto-detects Windows language (English / 简体中文), switchable in System Settings.
- Music Reactivity: 3 Bloom visualizers (3-Ring Halo / Dual-Ear Waves / Floating Notes) + 6 idle dances.
- Click-Through Lock: Hold Alt to temporarily drag or right-click when locked.

[Config Path]
%APPDATA%\KeyboardAni\settings.json

[License]
PolyForm Noncommercial License 1.0.0 (Non-commercial use only)

--------------------------------------------------------

KeyMouse Desktop Sprite（键鼠桌面精灵）绿色便携版 (Windows x64)
========================================================

【启动方式】
直接双击「KeyMouseDesktopSprite.exe」即可运行（免安装、无控制台黑框）。

【基础交互】
- 全局键鼠同步：无需聚焦窗口，在任意软件或无边框游戏中敲键盘、动鼠标、滚滚轮均会实时联动。
- 摸头与拖拽：按住头部触发眯眼开心笑；按住身体或桌面可拖拽到屏幕任意位置。
- 设置与双语：右键挂件或点击右下角托盘图标打开设置；根据系统语言自动切换中/英文，也可在「窗口系统 / System」手动切换。
- 音乐 Bloom 律动：支持三圈液态光圈 / 双耳声波 / 周身五彩音符三种特效，区域大小与响应强度独立调节。
- 锁定鼠标穿透：开启后按住 Alt 键可临时拖拽或右键打开设置。

【配置文件位置】
%APPDATA%\KeyboardAni\settings.json

【开源协议】
PolyForm Noncommercial License 1.0.0（仅供非商业用途使用，禁止商业化）
"@
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText((Join-Path $destDir "README.txt"), $readmeContent, $utf8Bom)

  $exeInfo = Get-Item (Join-Path $destDir "KeyMouseDesktopSprite.exe")
  $sizeMB = [Math]::Round($exeInfo.Length / 1MB, 2)
  Write-Host "[3/3] Done! Portable package ready:" -ForegroundColor Green
  Write-Host "      Folder: $destDir" -ForegroundColor Green
  Write-Host "      Binary: KeyMouseDesktopSprite.exe ($sizeMB MB)" -ForegroundColor Green
} finally {
  Pop-Location
}