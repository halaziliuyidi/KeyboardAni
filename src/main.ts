import "./style.css";
import { installWebviewLockdown } from "./utils/lockdown";
import { DeskScene, type HitZone } from "./scene/DeskScene";
import { DeskRig } from "./scene/DeskRig";
import { loadCharacterById } from "./avatar/CharacterLoader";
import type { RiggedAvatar } from "./avatar/SkeletonAdapter";
import { AvatarController } from "./rig/AvatarController";
import { DEFAULT_SETTINGS, type AppSettings, type CharacterId } from "./types/settings";
import {
  resolveLanguage,
  TRANSLATIONS,
  type ResolvedLanguage,
} from "./i18n/translations";
import {
  fetchSettings,
  getSystemLanguage,
  isTauriEnv,
  openSettingsWindow,
  setHoverInteractive,
  startWindowDragAndPersist,
  subscribeAudioLevel,
  subscribeRawInputs,
  subscribeSettingsChanged,
} from "./bridge/tauriBridge";

const canvas = document.getElementById("stage") as HTMLCanvasElement;
const previewBarEl = document.getElementById("preview-bar") as HTMLDivElement;
const previewLabelEl = document.getElementById("preview-label") as HTMLSpanElement;
const previewMusicBtn = document.getElementById("preview-music-btn") as HTMLButtonElement;
const previewSettingsBtn = document.getElementById("preview-settings-btn") as HTMLButtonElement;

async function bootstrap(): Promise<void> {
  // Block browser hotkeys (F3/F5/Ctrl+F/Ctrl+R/DevTools/Zoom); main window handles contextmenu to open Settings
  installWebviewLockdown({ blockContextMenu: false });
  const deskScene = new DeskScene(canvas);
  const systemLang: ResolvedLanguage = await getSystemLanguage();
  let settings: AppSettings = await fetchSettings();

  const deskRig = new DeskRig(
    settings.keyboardLayout,
    settings.showKeyLabels,
    settings.mirrorDesk,
    settings.keyboardTheme
  );
  deskScene.scene.add(deskRig.root);

  let activeCharacterId: CharacterId = settings.characterId;
  let characterLoadSeq = 0;
  let currentAvatar: RiggedAvatar = await loadCharacterById(activeCharacterId);
  deskScene.scene.add(currentAvatar.root);

  const controller = new AvatarController(currentAvatar, deskRig, deskScene.scene);
  let previewMusicOn = false;

  const swapCharacter = async (nextId: CharacterId) => {
    const seq = ++characterLoadSeq;
    activeCharacterId = nextId;
    const loaded = await loadCharacterById(nextId);
    if (seq !== characterLoadSeq) {
      loaded.dispose();
      return;
    }
    deskScene.scene.remove(currentAvatar.root);
    currentAvatar.dispose();
    currentAvatar = loaded;
    deskScene.scene.add(currentAvatar.root);
    controller.setAvatar(currentAvatar);
    applyAllVisualSettings(settings);
  };

  const applyLanguageUI = (s: AppSettings) => {
    const lang = resolveLanguage(s.language, systemLang);
    const t = TRANSLATIONS[lang];
    document.documentElement.lang = t.htmlLang;
    document.title = t.mainTitle;
    previewLabelEl.textContent = t.previewMode;
    previewMusicBtn.textContent = previewMusicOn ? t.previewMusicStop : t.previewMusicStart;
    previewSettingsBtn.textContent = t.previewSettings;
  };

  const applyAllVisualSettings = (s: AppSettings) => {
    applyLanguageUI(s);
    deskRig.setShowFloatingChars(s.showFloatingKeyChars);
    deskRig.setDeskAppearance(
      s.deskColor,
      s.deskMatColor,
      s.mouseColor,
      s.headphoneColor
    );
    deskScene.setChromaKey(s.chromaKey);
    deskScene.setOpacity(s.opacity);
    controller.setPrivacyMode(s.privacyMode);
    controller.setPreventHeadLookDown(s.preventHeadLookDown);
    controller.setSleepTimeout(s.sleepTimeoutSecs);
    controller.setAudioOptions(
      s.audioReactive,
      s.musicEffectStyle,
      s.audioSensitivity,
      s.musicEffectScale,
      s.musicBloomIntensity,
      s.musicRainbowMode
    );
    controller.setMusicHeadSway(s.musicHeadSway);
    controller.setHeadphonesVisible(s.showHeadphones);
    controller.setCatCoat(s.catCoat);
    controller.setAppearanceColors(
      s.furColorTop,
      s.furColorBottom,
      s.headphoneColor,
      s.musicParticleColor
    );
    controller.setCalibration(
      s.avatarOffsetY,
      s.avatarOffsetZ,
      s.avatarScale,
      s.avatarHeadPitch
    );
  };

  const applySettings = (next: AppSettings) => {
    const layoutChanged = next.keyboardLayout !== settings.keyboardLayout;
    const themeChanged = next.keyboardTheme !== settings.keyboardTheme;
    const labelsChanged = next.showKeyLabels !== settings.showKeyLabels;
    const privacyChanged = next.privacyMode !== settings.privacyMode;
    const mirrorChanged = next.mirrorDesk !== settings.mirrorDesk;
    const characterChanged = next.characterId !== activeCharacterId;

    settings = { ...DEFAULT_SETTINGS, ...next };

    if (layoutChanged || mirrorChanged || themeChanged) {
      deskRig.rebuildLayout(
        settings.keyboardLayout,
        settings.showKeyLabels,
        settings.mirrorDesk,
        settings.keyboardTheme
      );
    } else if (labelsChanged) {
      deskRig.setShowLabels(settings.showKeyLabels);
    }
    if (privacyChanged) {
      deskRig.setPrivacyMode(settings.privacyMode);
    }

    applyAllVisualSettings(settings);

    if (characterChanged) {
      void swapCharacter(settings.characterId);
    }
  };

  deskRig.setPrivacyMode(settings.privacyMode);
  applyAllVisualSettings(settings);

  // Show minimal toolbar only when previewing outside Tauri
  if (!isTauriEnv()) {
    document.body.style.background =
      "radial-gradient(circle at 50% 45%, #2c3452 0%, #1a1f32 72%)";
    previewBarEl.classList.remove("hidden");
    previewMusicBtn.addEventListener("click", () => {
      previewMusicOn = !previewMusicOn;
      applyLanguageUI(settings);
      if (!previewMusicOn) {
        controller.onAudioLevel({
          level: 0,
          bass: 0,
          treble: 0,
          left: 0,
          right: 0,
          active: false,
        });
      }
    });
    previewSettingsBtn.addEventListener("click", () => {
      void openSettingsWindow();
    });
  }

  const getHitTargets = () => [currentAvatar.root, deskRig.root];

  let lastInteractive = true;
  const updateDynamicClickThrough = (inWindow: boolean, winX: number, winY: number) => {
    if (settings.clickThroughLocked) return;
    let interactive = false;
    if (inWindow) {
      const zone = deskScene.hitTestNormalized(winX, winY, getHitTargets());
      interactive = zone !== "none";
    }
    if (interactive !== lastInteractive) {
      lastInteractive = interactive;
      setHoverInteractive(interactive);
    }
  };

  await subscribeRawInputs({
    onKey: (ev) => {
      controller.onKey(ev.code, ev.pressed);
    },
    onMouseButton: (ev) => {
      controller.onMouseButton(ev.button, ev.pressed);
    },
    onMouseMove: (ev) => {
      controller.onMouseMove(ev.dx, ev.dy, ev.nx, ev.ny, ev.wheel);
      updateDynamicClickThrough(ev.inWindow, ev.winX, ev.winY);
    },
  });

  await subscribeAudioLevel((ev) => {
    controller.onAudioLevel(ev);
  });

  await subscribeSettingsChanged((next) => {
    applySettings(next);
  });

  // Expose preview hooks for automated verification in browser mode only
  if (!isTauriEnv()) {
    (window as unknown as Record<string, unknown>).__kaController = controller;
    (window as unknown as Record<string, unknown>).__kaApplySettings = (partial: Partial<AppSettings>) =>
      applySettings({ ...settings, ...partial });
  }

  // Pointer interactions: head = pet, body/desk = drag window, right-click = settings
  let activePetting = false;

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button === 2) {
      e.preventDefault();
      void openSettingsWindow();
      return;
    }
    if (e.button !== 0) return;

    const u = e.clientX / Math.max(1, window.innerWidth);
    const v = e.clientY / Math.max(1, window.innerHeight);
    const zone: HitZone = deskScene.hitTestNormalized(u, v, getHitTargets());

    if (zone === "head") {
      activePetting = true;
      controller.setPetting(true);
      canvas.style.cursor = "grabbing";
    } else if (zone === "body" || zone === "desk") {
      void startWindowDragAndPersist();
    }
  });

  const endPetting = () => {
    if (!activePetting) return;
    activePetting = false;
    controller.setPetting(false);
    canvas.style.cursor = "default";
  };

  window.addEventListener("pointerup", endPetting);
  window.addEventListener("pointercancel", endPetting);
  window.addEventListener("blur", endPetting);
  window.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });

  window.addEventListener("resize", () => {
    deskScene.resize();
  });

  let lastFrameMs = performance.now();
  let lastRenderMs = lastFrameMs;

  const tick = (nowMs: number) => {
    requestAnimationFrame(tick);
    if (document.hidden) {
      lastFrameMs = nowMs;
      return;
    }

    if (previewMusicOn) {
      const t = nowMs * 0.001;
      const beat = Math.pow(0.5 + 0.5 * Math.sin(t * 7.8), 2.0);
      const treble = 0.4 + 0.55 * Math.abs(Math.sin(t * 13.4));
      controller.onAudioLevel({
        level: 0.52 + beat * 0.46,
        bass: 0.34 + beat * 0.66,
        treble,
        left: 0.45 + 0.5 * Math.abs(Math.sin(t * 5.2)),
        right: 0.45 + 0.5 * Math.abs(Math.cos(t * 5.2)),
        active: true,
      });
    }

    // Run at full native refresh rate whenever awake (typing, idle wandering, listening, petting);
    // only step down to power-saving 24 FPS when truly sleeping.
    const sleeping = controller.stateMachine.state === "SLEEPING";
    const minInterval = sleeping ? 1000 / 24 : 0;
    if (nowMs - lastRenderMs < minInterval) {
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    lastRenderMs = nowMs;

    deskRig.update(dt);
    controller.update(dt);
    deskScene.render();
  };

  requestAnimationFrame(tick);
}

void bootstrap();
