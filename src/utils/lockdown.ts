/**
 * Defense-in-depth browser shortcut & context-menu lockdown for desktop WebView windows.
 * Complements the native WebView2 COM settings in Rust.
 */
export function installWebviewLockdown(options: { blockContextMenu: boolean }): void {
  if (options.blockContextMenu) {
    window.addEventListener(
      "contextmenu",
      (e) => {
        e.preventDefault();
      },
      true
    );
  }

  // Prevent browser drag-and-drop navigation or image dragging
  window.addEventListener(
    "dragstart",
    (e) => {
      e.preventDefault();
    },
    true
  );

  // Prevent Ctrl+Wheel page zoom
  window.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    },
    { passive: false, capture: true }
  );

  // Intercept browser refresh, find, print, save, view-source, zoom, history & devtools hotkeys
  window.addEventListener(
    "keydown",
    (e) => {
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;

      const blockedFunctionKey =
        e.key === "F1" ||
        e.key === "F3" ||
        e.key === "F5" ||
        e.key === "F7" ||
        e.key === "F12";

      const blockedCtrlKey =
        ctrl &&
        (key === "f" ||
          key === "g" ||
          key === "r" ||
          key === "p" ||
          key === "s" ||
          key === "u" ||
          key === "+" ||
          key === "-" ||
          key === "=" ||
          key === "0");

      const blockedDevtoolsCombo =
        ctrl && e.shiftKey && (key === "i" || key === "j" || key === "c" || key === "r");

      const blockedHistoryNav =
        e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight");

      if (blockedFunctionKey || blockedCtrlKey || blockedDevtoolsCombo || blockedHistoryNav) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );
}
