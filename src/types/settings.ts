export type KeyboardLayoutId = "104" | "98" | "65";
export type KeyboardThemeId = "retro" | "minimal" | "cyber" | "sakura";
export type MusicEffectStyle = "back_halo" | "ear_waves";
export type ChromaKeyMode = "none" | "green" | "blue" | "magenta";

export interface AppSettings {
  scale: number;
  opacity: number;
  alwaysOnTop: boolean;
  autoStart: boolean;
  clickThroughLocked: boolean;
  privacyMode: boolean;
  showKeyLabels: boolean;
  showFloatingKeyChars: boolean;
  keyboardLayout: KeyboardLayoutId;
  keyboardTheme: KeyboardThemeId;
  /** false = true physical 180° character-facing layout (mouse on character's right = screen left) */
  mirrorDesk: boolean;
  deskColor: string;
  deskMatColor: string;
  mouseColor: string;
  audioReactive: boolean;
  audioSensitivity: number;
  musicEffectStyle: MusicEffectStyle;
  musicBloomIntensity: number;
  musicRainbowMode: boolean;
  showHeadphones: boolean;
  /** Top gradient color for the plush fur (#RRGGBB) */
  furColorTop: string;
  /** Bottom gradient color for the plush fur (#RRGGBB) */
  furColorBottom: string;
  /** Headphone shell / cushion / glow color (#RRGGBB) */
  headphoneColor: string;
  /** Primary music particle / halo color (#RRGGBB) */
  musicParticleColor: string;
  chromaKey: ChromaKeyMode;
  sleepTimeoutSecs: number;
  avatarOffsetY: number;
  avatarOffsetZ: number;
  avatarScale: number;
  windowX: number | null;
  windowY: number | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  scale: 1.0,
  opacity: 1.0,
  alwaysOnTop: true,
  autoStart: false,
  clickThroughLocked: false,
  privacyMode: false,
  showKeyLabels: true,
  showFloatingKeyChars: true,
  keyboardLayout: "104",
  keyboardTheme: "retro",
  mirrorDesk: false,
  deskColor: "#D4A36E",
  deskMatColor: "#3B435A",
  mouseColor: "#F5F3EE",
  audioReactive: true,
  audioSensitivity: 1.0,
  musicEffectStyle: "back_halo",
  musicBloomIntensity: 1.4,
  musicRainbowMode: true,
  showHeadphones: true,
  furColorTop: "#F8F0E3",
  furColorBottom: "#E4C09B",
  headphoneColor: "#1ED760",
  musicParticleColor: "#4CE8FF",
  chromaKey: "none",
  sleepTimeoutSecs: 180,
  avatarOffsetY: 0,
  avatarOffsetZ: 0,
  avatarScale: 1.0,
  windowX: null,
  windowY: null,
};
