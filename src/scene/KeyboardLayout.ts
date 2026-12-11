import type { KeyboardLayoutId } from "../types/settings";

/** Anatomical typing hand side on a standard keyboard: left (ESC/QWER/ASDF) vs right (UIOP/Enter/Numpad) */
export type TypingHand = "left" | "right";
export type KeyTone = "alpha" | "mod" | "accent";

export interface KeyDef {
  code: string;
  label: string;
  /** Column start in key-unit coordinates (0 = left edge of keyboard from typist's view) */
  col: number;
  /** Row start in key-unit coordinates (0 = top F/number row from typist's view) */
  row: number;
  /** Key width in key units (1u = standard alpha key) */
  width: number;
  /** Key height in key units (default 1; NumpadAdd & NumpadEnter = 2) */
  height?: number;
  tone: KeyTone;
  /** Anatomical typist hand: left = left side of keyboard, right = right side + numpad */
  hand: TypingHand;
}

export interface KeyboardLayoutSpec {
  id: KeyboardLayoutId;
  cols: number;
  rows: number;
  keys: KeyDef[];
}

function rowBuilder(
  row: number,
  defs: Array<
    [
      code: string,
      label: string,
      width?: number,
      tone?: KeyTone,
      hand?: TypingHand,
      height?: number,
      gapBefore?: number,
    ]
  >,
  startCol = 0,
  splitCol = 6.2
): KeyDef[] {
  const out: KeyDef[] = [];
  let col = startCol;
  for (const [code, label, width = 1, tone = "alpha", explicitHand, height = 1, gapBefore = 0] of defs) {
    col += gapBefore;
    const centerCol = col + width * 0.5;
    const hand: TypingHand = explicitHand ?? (centerCol < splitCol ? "left" : "right");
    out.push({ code, label, col, row, width, height, tone, hand });
    col += width;
  }
  return out;
}

function build104Layout(): KeyboardLayoutSpec {
  const navStart = 15.45;
  const numStart = 18.9;
  const r0 = 0;
  const r1 = 1.35;
  const r2 = 2.35;
  const r3 = 3.35;
  const r4 = 4.35;
  const r5 = 5.35;

  const keys: KeyDef[] = [
    // Row 0: Function row + Print/Scroll/Pause
    ...rowBuilder(r0, [
      ["Escape", "ESC", 1, "accent", "left"],
      ["F1", "F1", 1, "mod", "left", 1, 1.0],
      ["F2", "F2", 1, "mod", "left"],
      ["F3", "F3", 1, "mod", "left"],
      ["F4", "F4", 1, "mod", "left"],
      ["F5", "F5", 1, "mod", "left", 1, 0.5],
      ["F6", "F6", 1, "mod", "left"],
      ["F7", "F7", 1, "mod", "right"],
      ["F8", "F8", 1, "mod", "right"],
      ["F9", "F9", 1, "mod", "right", 1, 0.5],
      ["F10", "F10", 1, "mod", "right"],
      ["F11", "F11", 1, "mod", "right"],
      ["F12", "F12", 1, "mod", "right"],
    ]),
    ...rowBuilder(
      r0,
      [
        ["PrintScreen", "PRT", 1, "mod", "right"],
        ["ScrollLock", "SCR", 1, "mod", "right"],
        ["Pause", "PAU", 1, "mod", "right"],
      ],
      navStart
    ),

    // Row 1: Number row + Ins/Home/PgUp + Numpad top
    ...rowBuilder(r1, [
      ["Backquote", "`", 1, "mod", "left"],
      ["Digit1", "1", 1, "alpha", "left"],
      ["Digit2", "2", 1, "alpha", "left"],
      ["Digit3", "3", 1, "alpha", "left"],
      ["Digit4", "4", 1, "alpha", "left"],
      ["Digit5", "5", 1, "alpha", "left"],
      ["Digit6", "6", 1, "alpha", "left"],
      ["Digit7", "7", 1, "alpha", "right"],
      ["Digit8", "8", 1, "alpha", "right"],
      ["Digit9", "9", 1, "alpha", "right"],
      ["Digit0", "0", 1, "alpha", "right"],
      ["Minus", "-", 1, "alpha", "right"],
      ["Equal", "=", 1, "alpha", "right"],
      ["Backspace", "BKSP", 2, "mod", "right"],
    ]),
    ...rowBuilder(
      r1,
      [
        ["Insert", "INS", 1, "mod", "right"],
        ["Home", "HM", 1, "mod", "right"],
        ["PageUp", "PU", 1, "mod", "right"],
      ],
      navStart
    ),
    ...rowBuilder(
      r1,
      [
        ["NumLock", "NUM", 1, "mod", "right"],
        ["NumpadDivide", "/", 1, "mod", "right"],
        ["NumpadMultiply", "*", 1, "mod", "right"],
        ["NumpadSubtract", "-", 1, "mod", "right"],
      ],
      numStart
    ),

    // Row 2: QWERTY + Del/End/PgDn + Numpad 7-9 & 2u tall +
    ...rowBuilder(r2, [
      ["Tab", "TAB", 1.5, "mod", "left"],
      ["KeyQ", "Q", 1, "alpha", "left"],
      ["KeyW", "W", 1, "alpha", "left"],
      ["KeyE", "E", 1, "alpha", "left"],
      ["KeyR", "R", 1, "alpha", "left"],
      ["KeyT", "T", 1, "alpha", "left"],
      ["KeyY", "Y", 1, "alpha", "right"],
      ["KeyU", "U", 1, "alpha", "right"],
      ["KeyI", "I", 1, "alpha", "right"],
      ["KeyO", "O", 1, "alpha", "right"],
      ["KeyP", "P", 1, "alpha", "right"],
      ["BracketLeft", "[", 1, "alpha", "right"],
      ["BracketRight", "]", 1, "alpha", "right"],
      ["Backslash", "\\", 1.5, "mod", "right"],
    ]),
    ...rowBuilder(
      r2,
      [
        ["Delete", "DEL", 1, "mod", "right"],
        ["End", "END", 1, "mod", "right"],
        ["PageDown", "PD", 1, "mod", "right"],
      ],
      navStart
    ),
    ...rowBuilder(
      r2,
      [
        ["Numpad7", "7", 1, "alpha", "right"],
        ["Numpad8", "8", 1, "alpha", "right"],
        ["Numpad9", "9", 1, "alpha", "right"],
        ["NumpadAdd", "+", 1, "mod", "right", 2],
      ],
      numStart
    ),

    // Row 3: ASDF + Numpad 4-6
    ...rowBuilder(r3, [
      ["CapsLock", "CAPS", 1.75, "mod", "left"],
      ["KeyA", "A", 1, "alpha", "left"],
      ["KeyS", "S", 1, "alpha", "left"],
      ["KeyD", "D", 1, "alpha", "left"],
      ["KeyF", "F", 1, "alpha", "left"],
      ["KeyG", "G", 1, "alpha", "left"],
      ["KeyH", "H", 1, "alpha", "right"],
      ["KeyJ", "J", 1, "alpha", "right"],
      ["KeyK", "K", 1, "alpha", "right"],
      ["KeyL", "L", 1, "alpha", "right"],
      ["Semicolon", ";", 1, "alpha", "right"],
      ["Quote", "'", 1, "alpha", "right"],
      ["Enter", "ENTER", 2.25, "accent", "right"],
    ]),
    ...rowBuilder(
      r3,
      [
        ["Numpad4", "4", 1, "alpha", "right"],
        ["Numpad5", "5", 1, "alpha", "right"],
        ["Numpad6", "6", 1, "alpha", "right"],
      ],
      numStart
    ),

    // Row 4: ZXCV + ArrowUp + Numpad 1-3 & 2u tall Enter
    ...rowBuilder(r4, [
      ["ShiftLeft", "SHIFT", 2.25, "mod", "left"],
      ["KeyZ", "Z", 1, "alpha", "left"],
      ["KeyX", "X", 1, "alpha", "left"],
      ["KeyC", "C", 1, "alpha", "left"],
      ["KeyV", "V", 1, "alpha", "left"],
      ["KeyB", "B", 1, "alpha", "left"],
      ["KeyN", "N", 1, "alpha", "right"],
      ["KeyM", "M", 1, "alpha", "right"],
      ["Comma", ",", 1, "alpha", "right"],
      ["Period", ".", 1, "alpha", "right"],
      ["Slash", "/", 1, "alpha", "right"],
      ["ShiftRight", "SHIFT", 2.75, "mod", "right"],
    ]),
    ...rowBuilder(r4, [["ArrowUp", "↑", 1, "mod", "right"]], navStart + 1),
    ...rowBuilder(
      r4,
      [
        ["Numpad1", "1", 1, "alpha", "right"],
        ["Numpad2", "2", 1, "alpha", "right"],
        ["Numpad3", "3", 1, "alpha", "right"],
        ["NumpadEnter", "ENT", 1, "accent", "right", 2],
      ],
      numStart
    ),

    // Row 5: Bottom row + Left/Down/Right Arrows + Numpad 0 (2u) & .
    ...rowBuilder(r5, [
      ["ControlLeft", "CTRL", 1.25, "mod", "left"],
      ["MetaLeft", "WIN", 1.25, "mod", "left"],
      ["AltLeft", "ALT", 1.25, "mod", "left"],
      ["Space", "", 6.25, "alpha", "left"],
      ["AltRight", "ALT", 1.25, "mod", "right"],
      ["MetaRight", "FN", 1.25, "mod", "right"],
      ["ContextMenu", "MENU", 1.25, "mod", "right"],
      ["ControlRight", "CTRL", 1.25, "mod", "right"],
    ]),
    ...rowBuilder(
      r5,
      [
        ["ArrowLeft", "←", 1, "mod", "right"],
        ["ArrowDown", "↓", 1, "mod", "right"],
        ["ArrowRight", "→", 1, "mod", "right"],
      ],
      navStart
    ),
    ...rowBuilder(
      r5,
      [
        ["Numpad0", "0", 2, "alpha", "right"],
        ["NumpadDecimal", ".", 1, "alpha", "right"],
      ],
      numStart
    ),
  ];

  return { id: "104", cols: 22.9, rows: 6.35, keys };
}

function build98Layout(): KeyboardLayoutSpec {
  const keys: KeyDef[] = [
    ...rowBuilder(0, [
      ["Escape", "ESC", 1, "accent", "left"],
      ["F1", "F1", 1, "mod", "left"],
      ["F2", "F2", 1, "mod", "left"],
      ["F3", "F3", 1, "mod", "left"],
      ["F4", "F4", 1, "mod", "left"],
      ["F5", "F5", 1, "mod", "left"],
      ["F6", "F6", 1, "mod", "left"],
      ["F7", "F7", 1, "mod", "right"],
      ["F8", "F8", 1, "mod", "right"],
      ["F9", "F9", 1, "mod", "right"],
      ["F10", "F10", 1, "mod", "right"],
      ["F11", "F11", 1, "mod", "right"],
      ["F12", "F12", 1, "mod", "right"],
      ["Delete", "DEL", 1, "mod", "right"],
      ["Home", "HM", 1, "mod", "right"],
      ["PageUp", "PU", 1, "mod", "right"],
      ["PageDown", "PD", 1, "mod", "right"],
      ["End", "END", 1, "mod", "right"],
    ]),
    ...rowBuilder(1, [
      ["Backquote", "`", 1, "mod", "left"],
      ["Digit1", "1", 1, "alpha", "left"],
      ["Digit2", "2", 1, "alpha", "left"],
      ["Digit3", "3", 1, "alpha", "left"],
      ["Digit4", "4", 1, "alpha", "left"],
      ["Digit5", "5", 1, "alpha", "left"],
      ["Digit6", "6", 1, "alpha", "left"],
      ["Digit7", "7", 1, "alpha", "right"],
      ["Digit8", "8", 1, "alpha", "right"],
      ["Digit9", "9", 1, "alpha", "right"],
      ["Digit0", "0", 1, "alpha", "right"],
      ["Minus", "-", 1, "alpha", "right"],
      ["Equal", "=", 1, "alpha", "right"],
      ["Backspace", "BKSP", 2, "mod", "right"],
      ["NumLock", "NUM", 1, "mod", "right"],
      ["NumpadDivide", "/", 1, "mod", "right"],
      ["NumpadMultiply", "*", 1, "mod", "right"],
      ["NumpadSubtract", "-", 1, "mod", "right"],
    ]),
    ...rowBuilder(2, [
      ["Tab", "TAB", 1.5, "mod", "left"],
      ["KeyQ", "Q", 1, "alpha", "left"],
      ["KeyW", "W", 1, "alpha", "left"],
      ["KeyE", "E", 1, "alpha", "left"],
      ["KeyR", "R", 1, "alpha", "left"],
      ["KeyT", "T", 1, "alpha", "left"],
      ["KeyY", "Y", 1, "alpha", "right"],
      ["KeyU", "U", 1, "alpha", "right"],
      ["KeyI", "I", 1, "alpha", "right"],
      ["KeyO", "O", 1, "alpha", "right"],
      ["KeyP", "P", 1, "alpha", "right"],
      ["BracketLeft", "[", 1, "alpha", "right"],
      ["BracketRight", "]", 1, "alpha", "right"],
      ["Backslash", "\\", 1.5, "mod", "right"],
      ["Numpad7", "7", 1, "alpha", "right"],
      ["Numpad8", "8", 1, "alpha", "right"],
      ["Numpad9", "9", 1, "alpha", "right"],
      ["NumpadAdd", "+", 1, "mod", "right", 2],
    ]),
    ...rowBuilder(3, [
      ["CapsLock", "CAPS", 1.75, "mod", "left"],
      ["KeyA", "A", 1, "alpha", "left"],
      ["KeyS", "S", 1, "alpha", "left"],
      ["KeyD", "D", 1, "alpha", "left"],
      ["KeyF", "F", 1, "alpha", "left"],
      ["KeyG", "G", 1, "alpha", "left"],
      ["KeyH", "H", 1, "alpha", "right"],
      ["KeyJ", "J", 1, "alpha", "right"],
      ["KeyK", "K", 1, "alpha", "right"],
      ["KeyL", "L", 1, "alpha", "right"],
      ["Semicolon", ";", 1, "alpha", "right"],
      ["Quote", "'", 1, "alpha", "right"],
      ["Enter", "ENTER", 2.25, "accent", "right"],
      ["Numpad4", "4", 1, "alpha", "right"],
      ["Numpad5", "5", 1, "alpha", "right"],
      ["Numpad6", "6", 1, "alpha", "right"],
    ]),
    ...rowBuilder(4, [
      ["ShiftLeft", "SHIFT", 2.25, "mod", "left"],
      ["KeyZ", "Z", 1, "alpha", "left"],
      ["KeyX", "X", 1, "alpha", "left"],
      ["KeyC", "C", 1, "alpha", "left"],
      ["KeyV", "V", 1, "alpha", "left"],
      ["KeyB", "B", 1, "alpha", "left"],
      ["KeyN", "N", 1, "alpha", "right"],
      ["KeyM", "M", 1, "alpha", "right"],
      ["Comma", ",", 1, "alpha", "right"],
      ["Period", ".", 1, "alpha", "right"],
      ["Slash", "/", 1, "alpha", "right"],
      ["ShiftRight", "SHFT", 1.75, "mod", "right"],
      ["ArrowUp", "↑", 1, "mod", "right"],
      ["Numpad1", "1", 1, "alpha", "right"],
      ["Numpad2", "2", 1, "alpha", "right"],
      ["Numpad3", "3", 1, "alpha", "right"],
      ["NumpadEnter", "ENT", 1, "accent", "right", 2],
    ]),
    ...rowBuilder(5, [
      ["ControlLeft", "CTRL", 1.25, "mod", "left"],
      ["MetaLeft", "WIN", 1.25, "mod", "left"],
      ["AltLeft", "ALT", 1.25, "mod", "left"],
      ["Space", "", 6.25, "alpha", "left"],
      ["AltRight", "ALT", 1, "mod", "right"],
      ["ControlRight", "CTRL", 1, "mod", "right"],
      ["ArrowLeft", "←", 1, "mod", "right"],
      ["ArrowDown", "↓", 1, "mod", "right"],
      ["ArrowRight", "→", 1, "mod", "right"],
      ["Numpad0", "0", 2, "alpha", "right"],
      ["NumpadDecimal", ".", 1, "alpha", "right"],
    ]),
  ];

  return { id: "98", cols: 19, rows: 6, keys };
}

function build65Layout(): KeyboardLayoutSpec {
  const keys: KeyDef[] = [
    ...rowBuilder(0, [
      ["Escape", "ESC", 1, "accent", "left"],
      ["Digit1", "1", 1, "alpha", "left"],
      ["Digit2", "2", 1, "alpha", "left"],
      ["Digit3", "3", 1, "alpha", "left"],
      ["Digit4", "4", 1, "alpha", "left"],
      ["Digit5", "5", 1, "alpha", "left"],
      ["Digit6", "6", 1, "alpha", "left"],
      ["Digit7", "7", 1, "alpha", "right"],
      ["Digit8", "8", 1, "alpha", "right"],
      ["Digit9", "9", 1, "alpha", "right"],
      ["Digit0", "0", 1, "alpha", "right"],
      ["Minus", "-", 1, "alpha", "right"],
      ["Equal", "=", 1, "alpha", "right"],
      ["Backspace", "BKSP", 2, "mod", "right"],
      ["Delete", "DEL", 1, "mod", "right"],
    ]),
    ...rowBuilder(1, [
      ["Tab", "TAB", 1.5, "mod", "left"],
      ["KeyQ", "Q", 1, "alpha", "left"],
      ["KeyW", "W", 1, "alpha", "left"],
      ["KeyE", "E", 1, "alpha", "left"],
      ["KeyR", "R", 1, "alpha", "left"],
      ["KeyT", "T", 1, "alpha", "left"],
      ["KeyY", "Y", 1, "alpha", "right"],
      ["KeyU", "U", 1, "alpha", "right"],
      ["KeyI", "I", 1, "alpha", "right"],
      ["KeyO", "O", 1, "alpha", "right"],
      ["KeyP", "P", 1, "alpha", "right"],
      ["BracketLeft", "[", 1, "alpha", "right"],
      ["BracketRight", "]", 1, "alpha", "right"],
      ["Backslash", "\\", 1.5, "mod", "right"],
      ["PageUp", "PU", 1, "mod", "right"],
    ]),
    ...rowBuilder(2, [
      ["CapsLock", "CAPS", 1.75, "mod", "left"],
      ["KeyA", "A", 1, "alpha", "left"],
      ["KeyS", "S", 1, "alpha", "left"],
      ["KeyD", "D", 1, "alpha", "left"],
      ["KeyF", "F", 1, "alpha", "left"],
      ["KeyG", "G", 1, "alpha", "left"],
      ["KeyH", "H", 1, "alpha", "right"],
      ["KeyJ", "J", 1, "alpha", "right"],
      ["KeyK", "K", 1, "alpha", "right"],
      ["KeyL", "L", 1, "alpha", "right"],
      ["Semicolon", ";", 1, "alpha", "right"],
      ["Quote", "'", 1, "alpha", "right"],
      ["Enter", "ENTER", 2.25, "accent", "right"],
      ["PageDown", "PD", 1, "mod", "right"],
    ]),
    ...rowBuilder(3, [
      ["ShiftLeft", "SHIFT", 2.25, "mod", "left"],
      ["KeyZ", "Z", 1, "alpha", "left"],
      ["KeyX", "X", 1, "alpha", "left"],
      ["KeyC", "C", 1, "alpha", "left"],
      ["KeyV", "V", 1, "alpha", "left"],
      ["KeyB", "B", 1, "alpha", "left"],
      ["KeyN", "N", 1, "alpha", "right"],
      ["KeyM", "M", 1, "alpha", "right"],
      ["Comma", ",", 1, "alpha", "right"],
      ["Period", ".", 1, "alpha", "right"],
      ["Slash", "/", 1, "alpha", "right"],
      ["ShiftRight", "SHFT", 1.75, "mod", "right"],
      ["ArrowUp", "↑", 1, "mod", "right"],
      ["End", "END", 1, "mod", "right"],
    ]),
    ...rowBuilder(4, [
      ["ControlLeft", "CTRL", 1.25, "mod", "left"],
      ["MetaLeft", "WIN", 1.25, "mod", "left"],
      ["AltLeft", "ALT", 1.25, "mod", "left"],
      ["Space", "", 6.25, "alpha", "left"],
      ["AltRight", "ALT", 1, "mod", "right"],
      ["ControlRight", "CTRL", 1, "mod", "right"],
      ["ArrowLeft", "←", 1, "mod", "right"],
      ["ArrowDown", "↓", 1, "mod", "right"],
      ["ArrowRight", "→", 1, "mod", "right"],
    ]),
  ];

  return { id: "65", cols: 16, rows: 5, keys };
}

const LAYOUT_CACHE: Record<KeyboardLayoutId, KeyboardLayoutSpec> = {
  "104": build104Layout(),
  "98": build98Layout(),
  "65": build65Layout(),
};

export function getKeyboardLayout(id: KeyboardLayoutId): KeyboardLayoutSpec {
  return LAYOUT_CACHE[id] ?? LAYOUT_CACHE["104"];
}
