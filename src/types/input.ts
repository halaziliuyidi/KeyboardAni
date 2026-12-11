export interface KeyInputEvent {
  code: string;
  pressed: boolean;
}

export type MouseButtonName = "left" | "right" | "middle" | "x1" | "x2";

export interface MouseButtonEvent {
  button: MouseButtonName;
  pressed: boolean;
}

export interface MouseMoveEvent {
  dx: number;
  dy: number;
  /** Normalized virtual desktop X in [-1, 1] */
  nx: number;
  /** Normalized virtual desktop Y in [-1, 1] */
  ny: number;
  wheel: number;
  /** Whether the cursor currently lies inside the main overlay window rect */
  inWindow: boolean;
  /** Normalized X inside main overlay window [0, 1] */
  winX: number;
  /** Normalized Y inside main overlay window [0, 1] */
  winY: number;
}

export interface AudioLevelEvent {
  level: number;
  bass: number;
  treble: number;
  left: number;
  right: number;
  active: boolean;
}
