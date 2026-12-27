import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DEFAULT_SETTINGS, type AppSettings } from "../types/settings";
import { detectBrowserLanguage, type ResolvedLanguage } from "../i18n/translations";
import type {
  AudioLevelEvent,
  KeyInputEvent,
  MouseButtonEvent,
  MouseMoveEvent,
} from "../types/input";

const STORAGE_KEY = "keyboard-ani-preview-settings-v2";

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function sanitizePreviewSettings(raw: Partial<AppSettings>): AppSettings {
  const merged: AppSettings = { ...DEFAULT_SETTINGS, ...raw };
  if (merged.characterId !== "paw_cat" && merged.characterId !== "star_drifter") {
    merged.characterId = DEFAULT_SETTINGS.characterId;
  }
  return merged;
}

export async function fetchSettings(): Promise<AppSettings> {
  if (isTauriEnv()) {
    return await invoke<AppSettings>("get_settings");
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizePreviewSettings(JSON.parse(raw) as Partial<AppSettings>);
    }
  } catch {
    // ignore storage errors in preview
  }
  return { ...DEFAULT_SETTINGS };
}

export async function commitSettings(next: AppSettings): Promise<AppSettings> {
  if (isTauriEnv()) {
    return await invoke<AppSettings>("update_settings", { next });
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent("preview-settings-changed", { detail: next }));
  return next;
}

export function setHoverInteractive(interactive: boolean): void {
  if (!isTauriEnv()) return;
  void invoke("set_window_hover_interactive", { interactive });
}

export async function openSettingsWindow(): Promise<void> {
  if (isTauriEnv()) {
    await invoke("open_settings");
  } else {
    window.open("/settings.html", "keyboard-ani-settings", "width=440,height=660");
  }
}

export async function startWindowDragAndPersist(): Promise<void> {
  if (!isTauriEnv()) return;
  const win = getCurrentWindow();
  await win.startDragging();
  setTimeout(async () => {
    try {
      const pos = await win.outerPosition();
      await invoke("save_window_position", { x: pos.x, y: pos.y });
    } catch {
      // ignore if window closed
    }
  }, 250);
}

export async function resetWindowPosition(): Promise<void> {
  if (!isTauriEnv()) return;
  await invoke("reset_window_position");
}

export async function quitApp(): Promise<void> {
  if (isTauriEnv()) {
    await invoke("quit_app");
  } else {
    window.close();
  }
}

export async function previewWindowScale(scale: number): Promise<void> {
  if (isTauriEnv()) {
    await invoke("preview_window_scale", { scale });
  }
}

export async function getAppVersion(): Promise<string> {
  if (isTauriEnv()) {
    try {
      return await invoke<string>("get_app_version");
    } catch {
      return "1.0.9";
    }
  }
  return "1.0.9";
}

export async function getSystemLanguage(): Promise<ResolvedLanguage> {
  if (isTauriEnv()) {
    try {
      const lang = await invoke<string>("get_system_language");
      return lang === "zh" ? "zh" : "en";
    } catch {
      return detectBrowserLanguage();
    }
  }
  return detectBrowserLanguage();
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriEnv()) {
    await invoke("open_external_url", { url });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export async function subscribeSettingsChanged(
  cb: (settings: AppSettings) => void
): Promise<UnlistenFn> {
  if (isTauriEnv()) {
    return await listen<AppSettings>("settings-changed", (e) => cb(e.payload));
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        cb(sanitizePreviewSettings(JSON.parse(e.newValue) as Partial<AppSettings>));
      } catch {
        // ignore
      }
    }
  };
  const onLocal = (e: Event) => {
    const detail = (e as CustomEvent<AppSettings>).detail;
    if (detail) cb(detail);
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("preview-settings-changed", onLocal);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("preview-settings-changed", onLocal);
  };
}

export async function subscribeRawInputs(handlers: {
  onKey: (ev: KeyInputEvent) => void;
  onMouseButton: (ev: MouseButtonEvent) => void;
  onMouseMove: (ev: MouseMoveEvent) => void;
}): Promise<UnlistenFn> {
  if (isTauriEnv()) {
    const un1 = await listen<KeyInputEvent>("raw-key", (e) => handlers.onKey(e.payload));
    const un2 = await listen<MouseButtonEvent>("raw-mouse-button", (e) =>
      handlers.onMouseButton(e.payload)
    );
    const un3 = await listen<MouseMoveEvent>("raw-mouse-move", (e) =>
      handlers.onMouseMove(e.payload)
    );
    return () => {
      un1();
      un2();
      un3();
    };
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    handlers.onKey({ code: e.code, pressed: true });
  };
  const onKeyUp = (e: KeyboardEvent) => {
    handlers.onKey({ code: e.code, pressed: false });
  };
  const onMouseDown = (e: MouseEvent) => {
    const btn = e.button === 0 ? "left" : e.button === 2 ? "right" : "middle";
    handlers.onMouseButton({ button: btn, pressed: true });
  };
  const onMouseUp = (e: MouseEvent) => {
    const btn = e.button === 0 ? "left" : e.button === 2 ? "right" : "middle";
    handlers.onMouseButton({ button: btn, pressed: false });
  };
  const onMouseMove = (e: MouseEvent) => {
    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    handlers.onMouseMove({
      dx: e.movementX,
      dy: e.movementY,
      nx,
      ny,
      wheel: 0,
      inWindow: true,
      winX: e.clientX / Math.max(1, window.innerWidth),
      winY: e.clientY / Math.max(1, window.innerHeight),
    });
  };
  const onWheel = (e: WheelEvent) => {
    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    handlers.onMouseMove({
      dx: 0,
      dy: 0,
      nx,
      ny,
      wheel: -Math.sign(e.deltaY) * 120,
      inWindow: true,
      winX: e.clientX / Math.max(1, window.innerWidth),
      winY: e.clientY / Math.max(1, window.innerHeight),
    });
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("mousedown", onMouseDown);
  window.addEventListener("mouseup", onMouseUp);
  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("wheel", onWheel, { passive: true });

  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("mousedown", onMouseDown);
    window.removeEventListener("mouseup", onMouseUp);
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("wheel", onWheel);
  };
}

export async function subscribeAudioLevel(
  cb: (ev: AudioLevelEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return () => {};
  }
  return await listen<AudioLevelEvent>("audio-level", (e) => cb(e.payload));
}
