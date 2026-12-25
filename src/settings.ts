import "./settings.css";
import { installWebviewLockdown } from "./utils/lockdown";
import {
  DEFAULT_SETTINGS,
  type AppLanguage,
  type AppSettings,
  type CatCoatId,
  type CharacterId,
  type ChromaKeyMode,
  type KeyboardLayoutId,
  type KeyboardThemeId,
  type MusicEffectStyle,
} from "./types/settings";
import {
  formatIdleDuration,
  resolveLanguage,
  TRANSLATIONS,
  type ResolvedLanguage,
  type TranslationBundle,
} from "./i18n/translations";
import {
  commitSettings,
  fetchSettings,
  getAppVersion,
  getSystemLanguage,
  isTauriEnv,
  openExternalUrl,
  previewWindowScale,
  quitApp,
  resetWindowPosition,
  subscribeSettingsChanged,
} from "./bridge/tauriBridge";

const tabsEl = document.getElementById("settings-tabs") as HTMLElement;
const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".tab-btn"));
const tabPanels = Array.from(document.querySelectorAll<HTMLDivElement>(".tab-panel"));

const btnResetColors = document.getElementById("btn-reset-colors") as HTMLButtonElement;
const btnResetPos = document.getElementById("btn-reset-pos") as HTMLButtonElement;
const btnQuitApp = document.getElementById("btn-quit-app") as HTMLButtonElement;
const furPresetsEl = document.getElementById("fur-presets") as HTMLDivElement;
const deskPresetsEl = document.getElementById("desk-presets") as HTMLDivElement;
const idlePresetsEl = document.getElementById("idle-presets") as HTMLDivElement;

const optCharacter = document.getElementById("opt-character") as HTMLSelectElement;
const catCoatGroupEl = document.getElementById("cat-coat-group") as HTMLDivElement;
const catCoatPresetsEl = document.getElementById("cat-coat-presets") as HTMLDivElement;
const catCoatButtons = Array.from(
  catCoatPresetsEl.querySelectorAll<HTMLButtonElement>(".swatch-btn[data-coat]")
);
const optFurTop = document.getElementById("opt-fur-top") as HTMLInputElement;
const optFurBottom = document.getElementById("opt-fur-bottom") as HTMLInputElement;
const itemFurTop = document.getElementById("item-fur-top") as HTMLLabelElement;
const itemFurBottom = document.getElementById("item-fur-bottom") as HTMLLabelElement;
const optHeadphoneColor = document.getElementById("opt-headphone-color") as HTMLInputElement;
const optMusicColor = document.getElementById("opt-music-color") as HTMLInputElement;
const optShowHeadphones = document.getElementById("opt-show-headphones") as HTMLInputElement;

const optDeskColor = document.getElementById("opt-desk-color") as HTMLInputElement;
const optDeskMatColor = document.getElementById("opt-desk-mat-color") as HTMLInputElement;
const optMouseColor = document.getElementById("opt-mouse-color") as HTMLInputElement;
const optKbTheme = document.getElementById("opt-kb-theme") as HTMLSelectElement;

const optAvatarY = document.getElementById("opt-avatar-y") as HTMLInputElement;
const optAvatarZ = document.getElementById("opt-avatar-z") as HTMLInputElement;
const optAvatarScale = document.getElementById("opt-avatar-scale") as HTMLInputElement;
const optAvatarPitch = document.getElementById("opt-avatar-pitch") as HTMLInputElement;
const valAvatarY = document.getElementById("val-avatar-y") as HTMLOutputElement;
const valAvatarZ = document.getElementById("val-avatar-z") as HTMLOutputElement;
const valAvatarScale = document.getElementById("val-avatar-scale") as HTMLOutputElement;
const valAvatarPitch = document.getElementById("val-avatar-pitch") as HTMLOutputElement;

const optLayout = document.getElementById("opt-layout") as HTMLSelectElement;
const optMirrorDesk = document.getElementById("opt-mirror-desk") as HTMLInputElement;
const optKeyLabels = document.getElementById("opt-key-labels") as HTMLInputElement;
const optFloatingChars = document.getElementById("opt-floating-chars") as HTMLInputElement;
const optPreventLookDown = document.getElementById("opt-prevent-look-down") as HTMLInputElement;
const optPrivacy = document.getElementById("opt-privacy") as HTMLInputElement;
const optSleep = document.getElementById("opt-sleep") as HTMLInputElement;
const valSleep = document.getElementById("val-sleep") as HTMLOutputElement;

const optAudioReactive = document.getElementById("opt-audio-reactive") as HTMLInputElement;
const optMusicStyle = document.getElementById("opt-music-style") as HTMLSelectElement;
const optMusicRainbow = document.getElementById("opt-music-rainbow") as HTMLInputElement;
const optMusicScale = document.getElementById("opt-music-scale") as HTMLInputElement;
const valMusicScale = document.getElementById("val-music-scale") as HTMLOutputElement;
const optMusicBloom = document.getElementById("opt-music-bloom") as HTMLInputElement;
const valBloom = document.getElementById("val-bloom") as HTMLOutputElement;
const optAudioSens = document.getElementById("opt-audio-sens") as HTMLInputElement;
const valAudioSens = document.getElementById("val-audio-sens") as HTMLOutputElement;
const optHeadSway = document.getElementById("opt-head-sway") as HTMLInputElement;
const valHeadSway = document.getElementById("val-head-sway") as HTMLOutputElement;

const optLanguage = document.getElementById("opt-language") as HTMLSelectElement;
const optScale = document.getElementById("opt-scale") as HTMLInputElement;
const valScale = document.getElementById("val-scale") as HTMLOutputElement;
const optOpacity = document.getElementById("opt-opacity") as HTMLInputElement;
const valOpacity = document.getElementById("val-opacity") as HTMLOutputElement;
const optChroma = document.getElementById("opt-chroma") as HTMLSelectElement;
const optTopmost = document.getElementById("opt-topmost") as HTMLInputElement;
const optAutoStart = document.getElementById("opt-autostart") as HTMLInputElement;
const optLock = document.getElementById("opt-lock") as HTMLInputElement;

const helpAppVersion = document.getElementById("help-app-version") as HTMLSpanElement;
const btnOpenRepo = document.getElementById("btn-open-repo") as HTMLButtonElement;
const btnCopyRepo = document.getElementById("btn-copy-repo") as HTMLButtonElement;

let current: AppSettings = { ...DEFAULT_SETTINGS };
let systemLang: ResolvedLanguage = "en";
let activeLang: ResolvedLanguage = "en";
let liveScaleInFlight = false;
let pendingLiveScale: number | null = null;
let copyResetTimer: number | null = null;

function applyTranslations(pref: AppLanguage): void {
  activeLang = resolveLanguage(pref, systemLang);
  const t = TRANSLATIONS[activeLang];
  document.documentElement.lang = t.htmlLang;
  document.title = t.settingsTitle;

  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = el.dataset.i18n as keyof TranslationBundle | undefined;
    if (key && key in t) {
      el.textContent = t[key];
    }
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-html]")) {
    const key = el.dataset.i18nHtml as keyof TranslationBundle | undefined;
    if (key && key in t) {
      el.innerHTML = t[key];
    }
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    const key = el.dataset.i18nTitle as keyof TranslationBundle | undefined;
    if (key && key in t) {
      el.title = t[key];
    }
  }
  valSleep.textContent = formatIdleDuration(current.sleepTimeoutSecs, activeLang);
}

async function flushLiveScale(): Promise<void> {
  if (liveScaleInFlight) return;
  liveScaleInFlight = true;
  try {
    while (pendingLiveScale !== null) {
      const target = pendingLiveScale;
      pendingLiveScale = null;
      await previewWindowScale(target);
    }
  } finally {
    liveScaleInFlight = false;
  }
}

function queueLiveScale(scale: number): void {
  pendingLiveScale = scale;
  void flushLiveScale();
}

function activateTab(tabId: string): void {
  for (const btn of tabButtons) {
    const isActive = btn.dataset.tab === tabId;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  }
  for (const panel of tabPanels) {
    panel.classList.toggle("active", panel.dataset.panel === tabId);
  }
}

function syncUI(s: AppSettings): void {
  current = { ...DEFAULT_SETTINGS, ...s };
  applyTranslations(current.language);

  optCharacter.value = current.characterId;
  const isPawCat = current.characterId === "paw_cat";
  catCoatGroupEl.classList.toggle("hidden", !isPawCat);
  furPresetsEl.classList.toggle("hidden", isPawCat);
  itemFurTop.classList.toggle("hidden", isPawCat);
  itemFurBottom.classList.toggle("hidden", isPawCat);
  optFurTop.disabled = isPawCat;
  optFurBottom.disabled = isPawCat;
  for (const btn of catCoatButtons) {
    btn.classList.toggle("active", btn.dataset.coat === current.catCoat);
  }
  optFurTop.value = current.furColorTop;
  optFurBottom.value = current.furColorBottom;
  optHeadphoneColor.value = current.headphoneColor;
  optMusicColor.value = current.musicParticleColor;
  optShowHeadphones.checked = current.showHeadphones;

  optDeskColor.value = current.deskColor;
  optDeskMatColor.value = current.deskMatColor;
  optMouseColor.value = current.mouseColor;
  optKbTheme.value = current.keyboardTheme;

  optAvatarY.value = String(current.avatarOffsetY);
  valAvatarY.textContent = current.avatarOffsetY.toFixed(2);

  optAvatarZ.value = String(current.avatarOffsetZ);
  valAvatarZ.textContent = current.avatarOffsetZ.toFixed(2);

  optAvatarScale.value = String(current.avatarScale);
  valAvatarScale.textContent = `${Math.round(current.avatarScale * 100)}%`;

  const pitchVal = Math.round(current.avatarHeadPitch);
  optAvatarPitch.value = String(pitchVal);
  valAvatarPitch.textContent = `${pitchVal > 0 ? "+" : ""}${pitchVal}°`;

  optLayout.value = current.keyboardLayout;
  optMirrorDesk.checked = current.mirrorDesk;
  optKeyLabels.checked = current.showKeyLabels;
  optFloatingChars.checked = current.showFloatingKeyChars;
  optPreventLookDown.checked = current.preventHeadLookDown;
  optPrivacy.checked = current.privacyMode;

  optSleep.value = String(Math.min(300, Math.max(3, current.sleepTimeoutSecs)));
  valSleep.textContent = formatIdleDuration(current.sleepTimeoutSecs, activeLang);

  optAudioReactive.checked = current.audioReactive;
  optMusicStyle.value = current.musicEffectStyle;
  optMusicRainbow.checked = current.musicRainbowMode;
  optMusicScale.value = String(current.musicEffectScale);
  valMusicScale.textContent = `${Math.round(current.musicEffectScale * 100)}%`;
  optMusicBloom.value = String(current.musicBloomIntensity);
  valBloom.textContent = `${Math.round(current.musicBloomIntensity * 100)}%`;
  optAudioSens.value = String(current.audioSensitivity);
  valAudioSens.textContent = `${Math.round(current.audioSensitivity * 100)}%`;
  optHeadSway.value = String(current.musicHeadSway);
  valHeadSway.textContent = `${Math.round(current.musicHeadSway * 100)}%`;

  optLanguage.value = current.language;
  optScale.value = String(current.scale);
  valScale.textContent = `${Math.round(current.scale * 100)}%`;

  optOpacity.value = String(current.opacity);
  valOpacity.textContent = `${Math.round(current.opacity * 100)}%`;

  optChroma.value = current.chromaKey;
  optTopmost.checked = current.alwaysOnTop;
  optAutoStart.checked = current.autoStart;
  optLock.checked = current.clickThroughLocked;
}

async function patch(partial: Partial<AppSettings>): Promise<void> {
  const next: AppSettings = { ...current, ...partial };
  current = next;
  syncUI(next);
  try {
    const saved = await commitSettings(next);
    syncUI(saved);
  } catch (err) {
    console.error("Failed to save settings:", err);
  }
}

async function init(): Promise<void> {
  installWebviewLockdown({ blockContextMenu: true });
  systemLang = await getSystemLanguage();
  syncUI(await fetchSettings());
  const ver = await getAppVersion();
  helpAppVersion.textContent = ver.startsWith("v") ? ver : `v${ver}`;

  await subscribeSettingsChanged((next) => {
    syncUI(next);
  });

  tabsEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".tab-btn");
    if (btn?.dataset.tab) {
      activateTab(btn.dataset.tab);
    }
  });

  furPresetsEl.addEventListener("click", (e) => {
    if (current.characterId === "paw_cat") return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".swatch-btn");
    if (!btn) return;
    const top = btn.dataset.top;
    const bottom = btn.dataset.bottom;
    if (top && bottom) {
      void patch({ furColorTop: top, furColorBottom: bottom });
    }
  });

  catCoatPresetsEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".swatch-btn");
    const coat = btn?.dataset.coat as CatCoatId | undefined;
    if (coat) {
      void patch({ catCoat: coat });
    }
  });

  deskPresetsEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".swatch-btn");
    if (!btn) return;
    const desk = btn.dataset.desk;
    const mat = btn.dataset.mat;
    const mouse = btn.dataset.mouse;
    const kb = btn.dataset.kb as KeyboardThemeId | undefined;
    if (desk && mat && mouse && kb) {
      void patch({
        deskColor: desk,
        deskMatColor: mat,
        mouseColor: mouse,
        keyboardTheme: kb,
      });
    }
  });

  idlePresetsEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".chip-btn");
    if (!btn?.dataset.secs) return;
    const secs = Number(btn.dataset.secs);
    if (Number.isFinite(secs)) {
      void patch({ sleepTimeoutSecs: secs });
    }
  });

  const CHAR_DEFAULT_FUR: Record<CharacterId, { top: string; bottom: string }> = {
    plush_buddy: { top: DEFAULT_SETTINGS.furColorTop, bottom: DEFAULT_SETTINGS.furColorBottom },
    plush_plug_cat: { top: "#FCFBF9", bottom: "#ECEAE6" },
    star_drifter: { top: "#F3D9A6", bottom: "#7B8CA8" },
    paw_cat: { top: DEFAULT_SETTINGS.furColorTop, bottom: DEFAULT_SETTINGS.furColorBottom },
  };

  optCharacter.addEventListener("change", () => {
    const nextChar = optCharacter.value as CharacterId;
    const partial: Partial<AppSettings> = { characterId: nextChar };
    // Auto-pair natural fur default when switching characters if user is still on any character's default fur
    const curTop = current.furColorTop.toUpperCase();
    const curBot = current.furColorBottom.toUpperCase();
    const onAnyDefaultFur = Object.values(CHAR_DEFAULT_FUR).some(
      (p) => p.top === curTop && p.bottom === curBot
    );
    if (onAnyDefaultFur && CHAR_DEFAULT_FUR[nextChar]) {
      partial.furColorTop = CHAR_DEFAULT_FUR[nextChar].top;
      partial.furColorBottom = CHAR_DEFAULT_FUR[nextChar].bottom;
    }
    void patch(partial);
  });

  optFurTop.addEventListener("input", () => {
    if (current.characterId === "paw_cat") return;
    void patch({ furColorTop: optFurTop.value.toUpperCase() });
  });

  optFurBottom.addEventListener("input", () => {
    if (current.characterId === "paw_cat") return;
    void patch({ furColorBottom: optFurBottom.value.toUpperCase() });
  });

  optHeadphoneColor.addEventListener("input", () => {
    void patch({ headphoneColor: optHeadphoneColor.value.toUpperCase() });
  });

  optMusicColor.addEventListener("input", () => {
    void patch({ musicParticleColor: optMusicColor.value.toUpperCase() });
  });

  optShowHeadphones.addEventListener("change", () => {
    void patch({ showHeadphones: optShowHeadphones.checked });
  });

  optDeskColor.addEventListener("input", () => {
    void patch({ deskColor: optDeskColor.value.toUpperCase() });
  });

  optDeskMatColor.addEventListener("input", () => {
    void patch({ deskMatColor: optDeskMatColor.value.toUpperCase() });
  });

  optMouseColor.addEventListener("input", () => {
    void patch({ mouseColor: optMouseColor.value.toUpperCase() });
  });

  optKbTheme.addEventListener("change", () => {
    void patch({ keyboardTheme: optKbTheme.value as KeyboardThemeId });
  });

  btnResetColors.addEventListener("click", () => {
    const furDef = CHAR_DEFAULT_FUR[current.characterId] ?? CHAR_DEFAULT_FUR.plush_buddy;
    void patch({
      catCoat: DEFAULT_SETTINGS.catCoat,
      furColorTop: furDef.top,
      furColorBottom: furDef.bottom,
      headphoneColor: DEFAULT_SETTINGS.headphoneColor,
      musicParticleColor: DEFAULT_SETTINGS.musicParticleColor,
      deskColor: DEFAULT_SETTINGS.deskColor,
      deskMatColor: DEFAULT_SETTINGS.deskMatColor,
      mouseColor: DEFAULT_SETTINGS.mouseColor,
      keyboardTheme: DEFAULT_SETTINGS.keyboardTheme,
      musicBloomIntensity: DEFAULT_SETTINGS.musicBloomIntensity,
      musicRainbowMode: DEFAULT_SETTINGS.musicRainbowMode,
    });
  });

  btnResetPos.addEventListener("click", () => {
    void resetWindowPosition();
  });

  btnQuitApp.addEventListener("click", () => {
    void quitApp();
  });

  optAvatarY.addEventListener("input", () => {
    valAvatarY.textContent = Number(optAvatarY.value).toFixed(2);
    void patch({ avatarOffsetY: Number(optAvatarY.value) });
  });

  optAvatarZ.addEventListener("input", () => {
    valAvatarZ.textContent = Number(optAvatarZ.value).toFixed(2);
    void patch({ avatarOffsetZ: Number(optAvatarZ.value) });
  });

  optAvatarScale.addEventListener("input", () => {
    const v = Number(optAvatarScale.value);
    valAvatarScale.textContent = `${Math.round(v * 100)}%`;
    void patch({ avatarScale: v });
  });

  optAvatarPitch.addEventListener("input", () => {
    const v = Number(optAvatarPitch.value);
    valAvatarPitch.textContent = `${v > 0 ? "+" : ""}${v}°`;
    void patch({ avatarHeadPitch: v });
  });

  optLayout.addEventListener("change", () => {
    void patch({ keyboardLayout: optLayout.value as KeyboardLayoutId });
  });

  optMirrorDesk.addEventListener("change", () => {
    void patch({ mirrorDesk: optMirrorDesk.checked });
  });

  optKeyLabels.addEventListener("change", () => {
    void patch({ showKeyLabels: optKeyLabels.checked });
  });

  optFloatingChars.addEventListener("change", () => {
    void patch({ showFloatingKeyChars: optFloatingChars.checked });
  });

  optPreventLookDown.addEventListener("change", () => {
    void patch({ preventHeadLookDown: optPreventLookDown.checked });
  });

  optPrivacy.addEventListener("change", () => {
    void patch({ privacyMode: optPrivacy.checked });
  });

  optSleep.addEventListener("input", () => {
    const secs = Number(optSleep.value);
    valSleep.textContent = formatIdleDuration(secs, activeLang);
    void patch({ sleepTimeoutSecs: secs });
  });

  optAudioReactive.addEventListener("change", () => {
    void patch({ audioReactive: optAudioReactive.checked });
  });

  optMusicStyle.addEventListener("change", () => {
    void patch({ musicEffectStyle: optMusicStyle.value as MusicEffectStyle });
  });

  optMusicRainbow.addEventListener("change", () => {
    void patch({ musicRainbowMode: optMusicRainbow.checked });
  });

  optMusicScale.addEventListener("input", () => {
    const v = Number(optMusicScale.value);
    valMusicScale.textContent = `${Math.round(v * 100)}%`;
    void patch({ musicEffectScale: v });
  });

  optMusicBloom.addEventListener("input", () => {
    const v = Number(optMusicBloom.value);
    valBloom.textContent = `${Math.round(v * 100)}%`;
    void patch({ musicBloomIntensity: v });
  });

  optAudioSens.addEventListener("input", () => {
    const v = Number(optAudioSens.value);
    valAudioSens.textContent = `${Math.round(v * 100)}%`;
    void patch({ audioSensitivity: v });
  });

  optHeadSway.addEventListener("input", () => {
    const v = Number(optHeadSway.value);
    valHeadSway.textContent = `${Math.round(v * 100)}%`;
    void patch({ musicHeadSway: v });
  });

  optLanguage.addEventListener("change", () => {
    void patch({ language: optLanguage.value as AppLanguage });
  });

  optScale.addEventListener("input", () => {
    const v = Number(optScale.value);
    valScale.textContent = `${Math.round(v * 100)}%`;
    current.scale = v;
    queueLiveScale(v);
  });
  optScale.addEventListener("change", () => {
    const v = Number(optScale.value);
    valScale.textContent = `${Math.round(v * 100)}%`;
    void patch({ scale: v });
  });

  btnOpenRepo.addEventListener("click", () => {
    const url = btnOpenRepo.dataset.url;
    if (url) {
      void openExternalUrl(url);
    }
  });

  btnCopyRepo.addEventListener("click", async () => {
    const url = btnCopyRepo.dataset.url;
    if (!url) return;
    if (copyResetTimer !== null) {
      window.clearTimeout(copyResetTimer);
    }
    try {
      await navigator.clipboard.writeText(url);
      btnCopyRepo.textContent = TRANSLATIONS[activeLang].btnCopied;
    } catch {
      btnCopyRepo.textContent = TRANSLATIONS[activeLang].btnCopyFailed;
    }
    copyResetTimer = window.setTimeout(() => {
      btnCopyRepo.textContent = TRANSLATIONS[activeLang].btnCopy;
      copyResetTimer = null;
    }, 1400);
  });

  optOpacity.addEventListener("input", () => {
    const v = Number(optOpacity.value);
    valOpacity.textContent = `${Math.round(v * 100)}%`;
    void patch({ opacity: v });
  });

  optChroma.addEventListener("change", () => {
    void patch({ chromaKey: optChroma.value as ChromaKeyMode });
  });

  optTopmost.addEventListener("change", () => {
    void patch({ alwaysOnTop: optTopmost.checked });
  });

  optAutoStart.addEventListener("change", () => {
    void patch({ autoStart: optAutoStart.checked });
  });

  optLock.addEventListener("change", () => {
    void patch({ clickThroughLocked: optLock.checked });
  });

  window.addEventListener("focus", () => {
    void fetchSettings().then(syncUI);
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (isTauriEnv()) {
        import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
          void getCurrentWindow().hide();
        });
      } else {
        window.close();
      }
    }
  });
}

void init();
