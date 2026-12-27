<div align="center">

# KeyMouse Desktop Sprite

**English** | [简体中文](./README.zh-CN.md)

A 3D plush desktop companion for **Windows 10/11** featuring a **104/98/65 mechanical keyboard**, **Blender-sculpted ergonomic wireless mouse**, **28-layer real-time volumetric plush fur**, **Two-Bone IK keyboard & mouse sync**, and **local Windows WASAPI audio-reactive Bloom effects**.

</div>

---

## Key Features

### Real-Time Keyboard & Mouse Synchronization
- **Hardware-Level Global Capture**: Built in Rust with Windows `Raw Input API (RIDEV_INPUTSINK)` so it responds smoothly even when unfocused or inside borderless fullscreen games — without blocking input, logging keystrokes, or uploading data.
- **3D Mechanical Peripherals**: Full-size 104-key mechanical keyboard (with F-row, navigation cluster, and numpad; switchable to 98-key or 65% layouts) paired with a sculpted 3D wireless mouse (left/right/side clicks and scroll wheel); supports left/right peripheral mirroring.
- **Pinpoint Keycap Accuracy & Zero Belly-Clipping IK**: Full-arm swivel-angle Two-Bone IK with real SkinnedMesh torso ellipsoid clearance, soft reach extension, and natural torso shift/yaw lets both paws land accurately on every key (including `G/H`, `Space`, `ESC`, `Enter`, and `Numpad`) while bowing cleanly around the plush belly.
- **Smart Mouse-Hand Lock & Speed-Coupled Typing Motion**: While the mouse is moving or held, the mouse hand stays locked on the mouse and all keyboard strokes switch to the other hand; typing hand bounce, alternating sway, elbow IK swing, and wrist motion dynamically adapt to your live typing speed (KPS).
- **Box-Free Floating Key Popups**: Displays crisp, transparent floating characters above pressed keycaps — including `Shift` symbol combinations (`! @ # $ % ^ & * ?`, etc.) — while automatically filtering out modifier/function keys (`Ctrl/Alt/Win/Esc/Enter/F1–F12`). Toggleable in settings and auto-hidden in Privacy Mode.

### 3D Characters & Full Appearance Customization
- **Built-in Cat & Sprite Characters**: Features **Sticker Cat (PawCat Style, default)** with **6 cat coat patterns** (Black Cat / Orange Tabby / Snow Heart / Calico / Silver Tabby / Mackerel Tabby) and **Fallen Star Drifter (Tentacles)** with customizable **top-to-bottom fur gradient dyeing** (built-in presets + free color pickers).
- **Rich Visual Personalization**: Customize **headphones color & visibility**, **desk wood finish** (5 presets), **desk mat color**, **mouse shell color**, and **4 mechanical keyboard themes** (Classic Retro / Milk Minimal / Cyber Neon / Sakura Sweet).
- **Interactive Expressions & Posture**: Hold the character's head to pet it for a happy squinting smile; drag the body or desk to position anywhere on screen; optional **Keep Head Level** clamp prevents looking down.

### Local Music Reactivity & 6 Listening Dances
- **Windows WASAPI Loopback Monitoring**: Analyzes local default audio output energy (overall level, bass, treble) directly in memory — no microphone permission, zero recording, seamless playback device switching.
- **3 Transparent-Safe Bloom Visualizers** (mutually exclusive):
  - **3-Ring Liquid Sound Halo**: Three nested 96-segment undulating wave rings responding independently to bass, mid, and treble with a beat shockwave.
  - **Dual-Ear Sound Waves**: Concentric acoustic ripples, radial EQ bars, and notes radiating from both ears.
  - **Floating Colorful Notes**: Rainbow neon musical notes (`♪ ♫ ♬ ♩ ✦`) drifting upward around the character on every beat.
- **Decoupled Controls & Tempo-Locked Head Sway**: Independent sliders for **Particle Region Size**, **Response Intensity**, **Music Head Sway Intensity** (real-time beat/BPM tempo tracking while actively typing or mousing), **Bloom Glow Intensity**, **Neon Rainbow Flow**, and custom accent color.
- **Unified Idle Timer (6 Dances / Sleep)**: After the configured idle timeout, the companion automatically cycles through **6 listening dances** when audio is playing (Hands-Up Cheer / DJ Scratch / Desk Drumming / Clap Beat / Conductor / Arm Sway) or drifts into a cozy **`Zzz` sleep** when silent — returning immediately on any key or mouse input.

### Windows Desktop Experience & Bilingual UI
- **Transparent Always-on-Top & Pixel Click-Through**: Transparent areas click straight through to the desktop; hovering the character or desk restores interaction. When Click-Through Lock is enabled, hold **`Alt`** to temporarily drag or right-click.
- **Auto-Detected Bilingual UI (English / 简体中文)**: Automatically selects English or Simplified Chinese based on Windows system language, with instant live switching in Settings (including the system tray menu and window titles).
- **Live Window Resize, Startup & Streaming**: Real-time widget window resizing while dragging the slider, Windows `HKCU\...\Run` startup toggle (no UAC required), OBS Chroma Key backdrops (Green / Blue / Magenta), and a dedicated Help tab.

---

## Quick Start (Portable)

1. Download the latest portable archive (e.g. `KeyMouseDesktopSprite-win64-portable.zip`) from **Releases**.
2. Extract to any folder and double-click **`KeyMouseDesktopSprite.exe`** (no installer, no console window, all 3D assets embedded).
3. **Right-click the widget** or click the system tray icon to open Settings.
4. User configuration is saved locally at: `%APPDATA%\KeyboardAni\settings.json`.

---

## Tech Stack

- **Desktop Shell & Win32 Native**: `Tauri v2` + `Rust` (Win32 `Raw Input API`, `WASAPI Loopback`, `GetUserDefaultUILanguage`, `HKCU` auto-start, click-through & topmost guard)
- **3D Rendering & Animation**: `TypeScript` + `Vite` + `Three.js` (`GLTFLoader`, analytical `Two-Bone IK` with torso anti-clip guard, procedural cat & star sprite rigs, transparent-safe additive Bloom)
- **3D Asset Pipeline**: `Blender 5.3` (ergonomic 3D mouse model)

---

## Project Structure

```text
KeyboardAni/
├─ index.html                     # Main transparent desktop overlay entry
├─ settings.html                  # Light-mode tabbed settings window entry
├─ src/
│  ├─ main.ts / settings.ts       # Main overlay & settings window logic
│  ├─ i18n/translations.ts        # English & Simplified Chinese bilingual dictionary
│  ├─ scene/                      # 3D stage, 104/98/65 keyboard & ergonomic mouse rig
│  ├─ avatar/                     # Sticker Cat, Floating Star Sprite & shared rig types
│  ├─ rig/                        # Two-Bone IK, avatar controller & Bloom music effects
│  ├─ state/                      # Input, petting, sleep & 6-dance state machine
│  └─ bridge/                     # Tauri IPC & browser preview bridge
├─ src-tauri/                     # Rust backend (Raw Input, WASAPI, tray, overlay, auto-start)
├─ public/models/                 # Embedded runtime 3D mouse model (.glb)
├─ assets/blender/                # Blender 5.3 source file for the desk mouse
└─ scripts/package-portable.ps1   # One-command Windows x64 portable builder
```

---

## Development & Building

### Prerequisites
- Windows 10 / 11 (x64)
- Node.js 20+ & `pnpm`
- Rust toolchain & Visual Studio C++ Build Tools (MSVC)

### Commands

```powershell
# Install frontend dependencies
pnpm install

# Run Windows desktop app in development mode
pnpm tauri:dev

# Fast browser-only 3D & UI preview
pnpm dev

# Build standalone Windows x64 portable folder (outputs to release/KeyMouseDesktopSprite/)
pnpm package:portable
```

---

## Privacy

All keyboard, mouse, and system audio signals are processed **strictly in local memory** to drive real-time 3D animations. **No keystrokes are logged, no audio is recorded, and zero telemetry or network data is ever sent.**

---

## License

This project is licensed under the **[PolyForm Noncommercial License 1.0.0](./LICENSE)** (`PolyForm-Noncommercial-1.0.0`).

- **Permitted**: Personal, educational, research, and other non-commercial use, modification, and redistribution with attribution.
- **Not Permitted**: Any commercial use (including selling, commercial bundling, paid distribution, or use in commercial products/services) without separate written permission from the author.
