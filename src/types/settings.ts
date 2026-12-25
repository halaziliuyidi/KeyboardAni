import type { AppLanguage } from "../i18n/translations";

export type KeyboardLayoutId = "104" | "98" | "65";
export type KeyboardThemeId = "retro" | "minimal" | "cyber" | "sakura";
export type MusicEffectStyle = "back_halo" | "ear_waves" | "body_notes";
export type ChromaKeyMode = "none" | "green" | "blue" | "magenta";
export type CharacterId = "plush_buddy" | "plush_plug_cat" | "star_drifter" | "paw_cat";
export type CatCoatId =
  | "black"
  | "orange"
  | "snow"
  | "calico"
  | "silver"
  | "mackerel";
export type { AppLanguage };

export interface AppSettings {
  scale: number;
  opacity: number;
  language: AppLanguage;
  characterId: CharacterId;
  catCoat: CatCoatId;
  alwaysOnTop: boolean;
  autoStart: boolean;
  clickThroughLocked: boolean;
  /** Clamp head pitch so the character never looks below horizontal eye-level */
  preventHeadLookDown: boolean;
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
  /** Audio response intensity / beat sensitivity (does not expand effect area) */
  audioSensitivity: number;
  /** Music rhythm head-sway intensity while actively operating [0..2.5] */
  musicHeadSway: number;
  /** Spatial area scale of the music particle region [0.6..1.6] */
  musicEffectScale: number;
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
  /** Baseline upward head tilt angle in degrees [-15..30] (default +8 = slight upward gaze) */
  avatarHeadPitch: number;
  windowX: number | null;
  windowY: number | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  scale: 1.0,
  opacity: 1.0,
  language: "auto",
  characterId: "plush_buddy",
  catCoat: "black",
  alwaysOnTop: true,
  autoStart: false,
  clickThroughLocked: false,
  preventHeadLookDown: true,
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
  musicHeadSway: 1.0,
  musicEffectScale: 1.0,
  musicEffectStyle: "back_halo",
  musicBloomIntensity: 1.4,
  musicRainbowMode: true,
  showHeadphones: true,
  furColorTop: "#F8F0E3",
  furColorBottom: "#E4C09B",
  headphoneColor: "#1ED760",
  musicParticleColor: "#4CE8FF",
  chromaKey: "none",
  sleepTimeoutSecs: 10,
  avatarOffsetY: 0,
  avatarOffsetZ: 0,
  avatarScale: 1.0,
  avatarHeadPitch: 8,
  windowX: null,
  windowY: null,
};
