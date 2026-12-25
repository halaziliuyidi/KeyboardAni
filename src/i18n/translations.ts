export type AppLanguage = "auto" | "zh" | "en";
export type ResolvedLanguage = "zh" | "en";

export const APP_NAME = "KeyMouse Desktop Sprite";

export function detectBrowserLanguage(): ResolvedLanguage {
  if (typeof navigator !== "undefined") {
    const lang = (navigator.language || "").toLowerCase();
    if (lang.startsWith("zh")) return "zh";
  }
  return "en";
}

export function resolveLanguage(
  pref: AppLanguage | string | undefined,
  systemLang: ResolvedLanguage
): ResolvedLanguage {
  if (pref === "zh") return "zh";
  if (pref === "en") return "en";
  return systemLang;
}

export interface TranslationBundle {
  htmlLang: string;
  settingsTitle: string;
  mainTitle: string;
  // Preview bar
  previewMode: string;
  previewMusicStart: string;
  previewMusicStop: string;
  previewSettings: string;
  // Header
  headerSubtitle: string;
  // Tabs
  tabAppearance: string;
  tabMusic: string;
  tabInput: string;
  tabSystem: string;
  tabHelp: string;
  // Tab 1: Appearance
  secFurTitle: string;
  lblCharacter: string;
  charPlushBuddy: string;
  charPlugCat: string;
  charStarDrifter: string;
  charPawCat: string;
  lblCatCoat: string;
  coatBlack: string;
  coatOrange: string;
  coatSnow: string;
  coatCalico: string;
  coatSilver: string;
  coatMackerel: string;
  btnResetColors: string;
  presetFurCream: string;
  presetFurSnow: string;
  presetFurStarlight: string;
  presetFurSakura: string;
  presetFurMint: string;
  presetFurTaro: string;
  presetFurSky: string;
  lblFurTop: string;
  lblFurBottom: string;
  lblHeadphoneColor: string;
  lblMusicColor: string;
  lblShowHeadphones: string;
  secDeskTitle: string;
  presetDeskOak: string;
  presetDeskWalnut: string;
  presetDeskSakura: string;
  presetDeskMinimal: string;
  presetDeskCyber: string;
  lblDeskColor: string;
  lblDeskMatColor: string;
  lblMouseColor: string;
  lblKbTheme: string;
  kbThemeRetro: string;
  kbThemeMinimal: string;
  kbThemeCyber: string;
  kbThemeSakura: string;
  secCalibrationTitle: string;
  lblAvatarY: string;
  lblAvatarZ: string;
  lblAvatarScale: string;
  lblAvatarHeadPitch: string;
  // Tab 2: Music
  secMusicTitle: string;
  lblAudioReactive: string;
  lblMusicStyle: string;
  musicStyleBackHalo: string;
  musicStyleEarWaves: string;
  musicStyleBodyNotes: string;
  lblMusicRainbow: string;
  lblMusicScale: string;
  lblAudioSens: string;
  lblMusicHeadSway: string;
  lblBloom: string;
  // Tab 3: Input
  secInputTitle: string;
  lblKbLayout: string;
  layout104: string;
  layout98: string;
  layout65: string;
  lblMirrorDesk: string;
  lblKeyLabels: string;
  lblFloatingChars: string;
  lblPrivacy: string;
  secPoseTitle: string;
  lblPreventLookDown: string;
  lblSleepTimeout: string;
  chip3s: string;
  chip5s: string;
  chip10s: string;
  chip30s: string;
  chip3m: string;
  // Tab 4: System
  secSystemTitle: string;
  lblLanguage: string;
  langAuto: string;
  langZh: string;
  langEn: string;
  lblWindowScale: string;
  lblOpacity: string;
  lblChroma: string;
  chromaNone: string;
  chromaGreen: string;
  chromaBlue: string;
  chromaMagenta: string;
  lblTopmost: string;
  lblAutoStart: string;
  lblClickThrough: string;
  // Tab 5: Help
  aboutSubtitle: string;
  lblVersion: string;
  lblRepo: string;
  repoOpenTooltip: string;
  btnCopy: string;
  btnCopied: string;
  btnCopyFailed: string;
  secTipsTitle: string;
  tipPetHeadHtml: string;
  tipDragHtml: string;
  tipRightClickHtml: string;
  tipClickThroughHtml: string;
  // Footer
  btnResetPos: string;
  btnQuit: string;
}

export const TRANSLATIONS: Record<ResolvedLanguage, TranslationBundle> = {
  zh: {
    htmlLang: "zh-CN",
    settingsTitle: `${APP_NAME} 设置`,
    mainTitle: APP_NAME,
    previewMode: "浏览器预览模式",
    previewMusicStart: "模拟音乐",
    previewMusicStop: "停止音乐",
    previewSettings: "设置",
    headerSubtitle: "3D 毛绒音乐互动桌面伴侣",
    tabAppearance: "外观配色",
    tabMusic: "音乐律动",
    tabInput: "键鼠交互",
    tabSystem: "窗口系统",
    tabHelp: "帮助",
    secFurTitle: "角色与毛发渐变",
    lblCharacter: "桌面精灵角色",
    charPlushBuddy: "毛绒音乐小人（默认）",
    charPlugCat: "插头小猫（毛绒款）",
    charStarDrifter: "浮空星灵（毛绒触手）",
    charPawCat: "贴纸小猫（PawCat 风格）",
    lblCatCoat: "贴纸小猫花色",
    coatBlack: "黑猫",
    coatOrange: "橘猫",
    coatSnow: "灰心白猫",
    coatCalico: "三花",
    coatSilver: "美短·银虎斑",
    coatMackerel: "狸花",
    btnResetColors: "恢复默认配色",
    presetFurCream: "奶白焦糖",
    presetFurSnow: "纯雪绒白",
    presetFurStarlight: "星光奶油",
    presetFurSakura: "樱花粉白",
    presetFurMint: "薄荷奶绿",
    presetFurTaro: "香芋淡紫",
    presetFurSky: "晴空云蓝",
    lblFurTop: "毛发顶部色",
    lblFurBottom: "毛发底部色",
    lblHeadphoneColor: "耳机颜色",
    lblMusicColor: "音乐粒子主色",
    lblShowHeadphones: "显示头戴耳机",
    secDeskTitle: "桌面与外设主题",
    presetDeskOak: "暖橡原木",
    presetDeskWalnut: "深胡桃木",
    presetDeskSakura: "樱花奶木",
    presetDeskMinimal: "极简纯白",
    presetDeskCyber: "赛博碳灰",
    lblDeskColor: "桌面木色",
    lblDeskMatColor: "桌垫颜色",
    lblMouseColor: "鼠标外壳色",
    lblKbTheme: "键盘主题",
    kbThemeRetro: "经典复古",
    kbThemeMinimal: "奶白极简",
    kbThemeCyber: "赛博霓虹",
    kbThemeSakura: "樱花粉甜",
    secCalibrationTitle: "角色站位微调",
    lblAvatarY: "高度微调 (Y)",
    lblAvatarZ: "前后微调 (Z)",
    lblAvatarScale: "角色体型缩放",
    lblAvatarHeadPitch: "头部仰角基准",
    secMusicTitle: "音频监听与 Bloom 粒子",
    lblAudioReactive: "监听系统播放音频",
    lblMusicStyle: "音乐特效样式（单选）",
    musicStyleBackHalo: "脑后音乐律动光圈",
    musicStyleEarWaves: "双耳声波扩散粒子",
    musicStyleBodyNotes: "周身五彩漂浮音符",
    lblMusicRainbow: "霓虹多彩流光模式",
    lblMusicScale: "粒子区域大小",
    lblAudioSens: "响应强度（灵敏度）",
    lblMusicHeadSway: "音乐摇头幅度（操作时）",
    lblBloom: "Bloom 霓虹辉光强度",
    secInputTitle: "键盘与鼠标同步",
    lblKbLayout: "机械键盘布局",
    layout104: "104 键全尺寸 (含小键盘，默认)",
    layout98: "98 键紧凑小键盘",
    layout65: "65% 迷你布局",
    lblMirrorDesk: "外设左右镜像（鼠标放画面右侧）",
    lblKeyLabels: "显示键帽字符",
    lblFloatingChars: "按键飘出字符提示（含 Shift 符号，无背景）",
    lblPrivacy: "隐私模式（隐藏具体按键、亮灯与飘字）",
    secPoseTitle: "姿态与无操作等待时间",
    lblPreventLookDown: "头部最低平视（禁止低头）",
    lblSleepTimeout: "无操作触发时间（听歌律动 / 休眠共用）",
    chip3s: "3 秒",
    chip5s: "5 秒",
    chip10s: "10 秒",
    chip30s: "30 秒",
    chip3m: "3 分钟",
    secSystemTitle: "窗口与系统设置",
    lblLanguage: "界面语言 / Language",
    langAuto: "跟随系统 (Auto)",
    langZh: "简体中文",
    langEn: "English",
    lblWindowScale: "挂件窗口大小",
    lblOpacity: "挂件不透明度",
    lblChroma: "直播抠像幕布",
    chromaNone: "透明桌面（默认）",
    chromaGreen: "绿幕 (#00FF00)",
    chromaBlue: "蓝幕 (#0000FF)",
    chromaMagenta: "品红幕 (#FF00FF)",
    lblTopmost: "始终置顶（含无边框全屏守卫）",
    lblAutoStart: "开机自启动（登录 Windows 时自动运行）",
    lblClickThrough: "锁定鼠标穿透（按住 Alt 临时操作）",
    aboutSubtitle: "Windows 3D 毛绒键鼠联动与音乐律动桌面伴侣",
    lblVersion: "程序版本",
    lblRepo: "项目仓库",
    repoOpenTooltip: "在浏览器中打开仓库",
    btnCopy: "复制",
    btnCopied: "已复制",
    btnCopyFailed: "复制失败",
    secTipsTitle: "快捷交互提示",
    tipPetHeadHtml: "<strong>按住头部</strong>：摸头互动（触发眯眼开心笑）",
    tipDragHtml: "<strong>按住身体或桌面</strong>：拖拽挂件到屏幕任意位置",
    tipRightClickHtml: "<strong>右键挂件</strong>：快速打开本设置窗口",
    tipClickThroughHtml:
      "<strong>锁定穿透后</strong>：按住 <code>Alt</code> 键可临时拖拽或右键打开设置",
    btnResetPos: "重置窗口位置",
    btnQuit: "退出程序",
  },
  en: {
    htmlLang: "en",
    settingsTitle: `${APP_NAME} - Settings`,
    mainTitle: APP_NAME,
    previewMode: "Browser Preview",
    previewMusicStart: "Simulate Music",
    previewMusicStop: "Stop Music",
    previewSettings: "Settings",
    headerSubtitle: "3D Plush Music & Input Desktop Companion",
    tabAppearance: "Appearance",
    tabMusic: "Music",
    tabInput: "Input",
    tabSystem: "System",
    tabHelp: "Help",
    secFurTitle: "Character & Fur Gradient",
    lblCharacter: "Desktop Sprite Character",
    charPlushBuddy: "Plush Music Buddy (Default)",
    charPlugCat: "Plug Plush Cat",
    charStarDrifter: "Fallen Star Drifter (Tentacles)",
    charPawCat: "Sticker Cat (PawCat Style)",
    lblCatCoat: "Sticker Cat Coat",
    coatBlack: "Black Cat",
    coatOrange: "Orange Tabby",
    coatSnow: "Snow Heart",
    coatCalico: "Calico",
    coatSilver: "Silver Tabby",
    coatMackerel: "Mackerel Tabby",
    btnResetColors: "Reset Colors",
    presetFurCream: "Cream Caramel",
    presetFurSnow: "Snow White",
    presetFurStarlight: "Starlight Cream",
    presetFurSakura: "Sakura Blush",
    presetFurMint: "Mint Milk",
    presetFurTaro: "Taro Lavender",
    presetFurSky: "Sky Cloud",
    lblFurTop: "Top Fur Color",
    lblFurBottom: "Bottom Fur Color",
    lblHeadphoneColor: "Headphones Color",
    lblMusicColor: "Music Accent Color",
    lblShowHeadphones: "Show Headphones",
    secDeskTitle: "Desk & Peripherals",
    presetDeskOak: "Warm Oak",
    presetDeskWalnut: "Dark Walnut",
    presetDeskSakura: "Sakura Wood",
    presetDeskMinimal: "Pure Minimal",
    presetDeskCyber: "Cyber Carbon",
    lblDeskColor: "Desk Wood",
    lblDeskMatColor: "Desk Mat",
    lblMouseColor: "Mouse Shell",
    lblKbTheme: "Keyboard Theme",
    kbThemeRetro: "Classic Retro",
    kbThemeMinimal: "Milk Minimal",
    kbThemeCyber: "Cyber Neon",
    kbThemeSakura: "Sakura Sweet",
    secCalibrationTitle: "Avatar Position Fine-Tune",
    lblAvatarY: "Vertical Offset (Y)",
    lblAvatarZ: "Depth Offset (Z)",
    lblAvatarScale: "Avatar Body Scale",
    lblAvatarHeadPitch: "Baseline Head Tilt Up",
    secMusicTitle: "System Audio & Bloom Particles",
    lblAudioReactive: "Listen to System Audio",
    lblMusicStyle: "Effect Style",
    musicStyleBackHalo: "3-Ring Liquid Sound Halo",
    musicStyleEarWaves: "Dual-Ear Sound Waves",
    musicStyleBodyNotes: "Floating Colorful Notes",
    lblMusicRainbow: "Neon Rainbow Flow",
    lblMusicScale: "Particle Region Size",
    lblAudioSens: "Response Intensity",
    lblMusicHeadSway: "Music Head Sway Intensity",
    lblBloom: "Bloom Glow Intensity",
    secInputTitle: "Keyboard & Mouse Sync",
    lblKbLayout: "Mechanical Keyboard Layout",
    layout104: "104-Key Full Size (Default)",
    layout98: "98-Key Compact Numpad",
    layout65: "65% Mini Layout",
    lblMirrorDesk: "Mirror Peripherals (Mouse on Right)",
    lblKeyLabels: "Show Keycap Legends",
    lblFloatingChars: "Floating Key Popups (Shift Symbols, Box-Free)",
    lblPrivacy: "Privacy Mode (Hide Keys, Glow & Popups)",
    secPoseTitle: "Posture & Idle Timeout",
    lblPreventLookDown: "Keep Head Level (Prevent Looking Down)",
    lblSleepTimeout: "Idle Timeout (Music Dance / Sleep)",
    chip3s: "3s",
    chip5s: "5s",
    chip10s: "10s",
    chip30s: "30s",
    chip3m: "3 min",
    secSystemTitle: "Window & System",
    lblLanguage: "Language / 语言",
    langAuto: "Follow System (Auto)",
    langZh: "简体中文",
    langEn: "English",
    lblWindowScale: "Widget Window Size",
    lblOpacity: "Widget Opacity",
    lblChroma: "Stream Chroma Key",
    chromaNone: "Transparent Desktop (Default)",
    chromaGreen: "Green Screen (#00FF00)",
    chromaBlue: "Blue Screen (#0000FF)",
    chromaMagenta: "Magenta Screen (#FF00FF)",
    lblTopmost: "Always on Top (Borderless Fullscreen Guard)",
    lblAutoStart: "Launch at Windows Startup",
    lblClickThrough: "Lock Click-Through (Hold Alt to Interact)",
    aboutSubtitle: "Windows 3D Plush Key-Mouse & Music Desktop Companion",
    lblVersion: "Version",
    lblRepo: "Repository",
    repoOpenTooltip: "Open repository in browser",
    btnCopy: "Copy",
    btnCopied: "Copied",
    btnCopyFailed: "Failed",
    secTipsTitle: "Quick Tips",
    tipPetHeadHtml: "<strong>Hold Head</strong>: Pet the character for a happy squinting smile",
    tipDragHtml: "<strong>Drag Body or Desk</strong>: Move the widget anywhere on screen",
    tipRightClickHtml: "<strong>Right-Click Widget</strong>: Open this settings window",
    tipClickThroughHtml:
      "<strong>Click-Through Locked</strong>: Hold <code>Alt</code> to drag or right-click",
    btnResetPos: "Reset Position",
    btnQuit: "Quit App",
  },
};

export function formatIdleDuration(secs: number, lang: ResolvedLanguage): string {
  if (secs >= 60 && secs % 60 === 0) {
    const mins = secs / 60;
    return lang === "zh" ? `${mins} 分钟 (${secs}s)` : `${mins} min (${secs}s)`;
  }
  return `${secs}s`;
}
