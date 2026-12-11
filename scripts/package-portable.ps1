param(
  [string]$OutDir = "release\KeyboardAni-Portable"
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
  # Gracefully stop any running KeyboardAni.exe locking the portable directory
  Get-Process -Name "KeyboardAni" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 300
  if (Test-Path $destDir) {
    Remove-Item -Recurse -Force $destDir
  }
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null

  Write-Host "[2/3] Assembling portable folder at $destDir ..." -ForegroundColor Cyan
  Copy-Item -Path $exeSrc -Destination (Join-Path $destDir "KeyboardAni.exe") -Force

  # Include standalone exported models for easy reference / backup
  $modelsSrc = Join-Path $repoRoot "assets\models"
  if (Test-Path $modelsSrc) {
    $modelsDest = Join-Path $destDir "models"
    New-Item -ItemType Directory -Force -Path $modelsDest | Out-Null
    Copy-Item -Path (Join-Path $modelsSrc "*") -Destination $modelsDest -Recurse -Force
  }

  $readmeContent = @"
KeyboardAni 绿色便携版 (Windows x64)
====================================

【启动方式】
直接双击本文件夹中的 KeyboardAni.exe 即可运行（无需安装，无控制台黑框）。

【基础交互】
- 全局键鼠同步：无需聚焦窗口，在任意软件或无边框游戏中敲键盘、动鼠标、滚滚轮均会实时联动。
- 鼠标运动时：握鼠手自动锁定在 3D 鼠标上，键盘操作自动切换为单手模式。
- 摸头互动：按住角色头部可触发开心微笑表情。
- 移动位置：按住角色身体或桌面即可拖拽到屏幕任意角落，并自动记忆位置。
- 打开设置：右键点击挂件，或点击任务栏右下角托盘图标打开设置窗口。
- 锁定鼠标穿透：开启后整窗穿透不挡操作；按住 Alt 键可临时拖拽或右键打开设置。
- 外观个性化：设置窗口支持自定义毛发渐变色（内置 5 套预设 + 顶部/底部双色自由搭配）、耳机颜色与音乐粒子颜色。
- 听歌与捂耳机动画：播放系统音乐/视频时双耳自动生成声波震动特效；无键鼠操作超过 2 秒时小人会自动举起双爪捂住耳机随节拍摇摆听歌，一有操作即刻恢复工作姿态。

【配置文件位置】
%APPDATA%\KeyboardAni\settings.json
"@
  Set-Content -Path (Join-Path $destDir "使用说明.txt") -Value $readmeContent -Encoding UTF8

  $exeInfo = Get-Item (Join-Path $destDir "KeyboardAni.exe")
  $sizeMB = [Math]::Round($exeInfo.Length / 1MB, 2)
  Write-Host "[3/3] Done! Portable package ready:" -ForegroundColor Green
  Write-Host "      Folder: $destDir" -ForegroundColor Green
  Write-Host "      Binary: KeyboardAni.exe ($sizeMB MB)" -ForegroundColor Green
} finally {
  Pop-Location
}
