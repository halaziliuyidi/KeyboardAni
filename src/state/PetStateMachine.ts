import type { MouseButtonName } from "../types/input";

export type PetState = "TYPING" | "MOUSING" | "LISTENING" | "IDLE" | "PETTING" | "SLEEPING";

export type ListeningMove =
  | "cheer_wave"
  | "dj_scratch"
  | "desk_drum"
  | "sway_clap"
  | "conductor_sway"
  | "side_groovin";

const ALL_LISTENING_MOVES: ListeningMove[] = [
  "cheer_wave",
  "dj_scratch",
  "desk_drum",
  "sway_clap",
  "conductor_sway",
  "side_groovin",
];

export class PetStateMachine {
  public state: PetState = "IDLE";
  public idleSeconds = 0;
  public petting = false;
  public sleepTimeoutSecs = 180;

  /** Current auto-cycling listening dance move (6 distinct moves) */
  public listeningMove: ListeningMove = "cheer_wave";
  public listeningMoveElapsed = 0;
  private listeningMoveDuration = 5.6;

  /** Short-lived reaction emotions */
  public happyBoost = 0;
  public frownBoost = 0;

  private lastKeyTime = -10;
  private lastMouseTime = -10;
  private elapsed = 0;
  private recentBackspaces: number[] = [];
  private ctrlHeld = false;
  private mouseButtonsDown = new Set<MouseButtonName>();
  private audioActive = false;

  public onKey(code: string, pressed: boolean): void {
    if (code === "ControlLeft" || code === "ControlRight") {
      this.ctrlHeld = pressed;
    }
    if (!pressed) return;

    this.idleSeconds = 0;
    this.lastKeyTime = this.elapsed;

    if (code === "Backspace") {
      this.recentBackspaces.push(this.elapsed);
      this.recentBackspaces = this.recentBackspaces.filter((t) => this.elapsed - t < 1.8);
      if (this.recentBackspaces.length >= 4) {
        this.frownBoost = 1.0;
      }
    } else if (this.ctrlHeld && code === "KeyS") {
      this.happyBoost = 0.85;
    }
  }

  public onMouseMove(): void {
    this.idleSeconds = 0;
    this.lastMouseTime = this.elapsed;
  }

  public onMouseButton(button: MouseButtonName, pressed: boolean): void {
    if (pressed) {
      this.mouseButtonsDown.add(button);
    } else {
      this.mouseButtonsDown.delete(button);
    }
    this.idleSeconds = 0;
    this.lastMouseTime = this.elapsed;
  }

  public setPetting(active: boolean): void {
    this.petting = active;
    if (active) {
      this.idleSeconds = 0;
      this.happyBoost = 1.0;
    }
  }

  public setAudioActive(active: boolean): void {
    this.audioActive = active;
    if (active) {
      this.idleSeconds = 0;
    }
  }

  public isMouseHandLocked(): boolean {
    return this.mouseButtonsDown.size > 0 || this.elapsed - this.lastMouseTime < 1.6;
  }

  public isActiveRecently(windowSec = 2.0): boolean {
    return (
      this.petting ||
      this.audioActive ||
      this.mouseButtonsDown.size > 0 ||
      this.elapsed - this.lastKeyTime < windowSec ||
      this.elapsed - this.lastMouseTime < windowSec
    );
  }

  private pickNextListeningMove(): void {
    const others = ALL_LISTENING_MOVES.filter((m) => m !== this.listeningMove);
    const idx = Math.floor(Math.random() * others.length);
    this.listeningMove = others[idx];
    this.listeningMoveElapsed = 0;
    this.listeningMoveDuration = 5.0 + Math.random() * 2.5;
  }

  public update(dt: number): PetState {
    this.elapsed += dt;

    if (!this.petting && !this.audioActive) {
      this.idleSeconds += dt;
    }

    const decay = 1 - Math.exp(-2.2 * dt);
    if (!this.petting) {
      this.happyBoost = Math.max(0, this.happyBoost - dt * 0.65);
    }
    this.frownBoost = Math.max(0, this.frownBoost - dt * 0.75 * (1 + decay));

    const noUserInputForListening =
      this.mouseButtonsDown.size === 0 &&
      this.elapsed - this.lastKeyTime >= 2.2 &&
      this.elapsed - this.lastMouseTime >= 2.2;

    const prevState = this.state;

    if (this.petting) {
      this.state = "PETTING";
    } else if (this.elapsed - this.lastKeyTime < 0.9) {
      this.state = "TYPING";
    } else if (this.isMouseHandLocked()) {
      this.state = "MOUSING";
    } else if (this.audioActive && noUserInputForListening) {
      this.state = "LISTENING";
    } else if (this.idleSeconds >= this.sleepTimeoutSecs) {
      this.state = "SLEEPING";
    } else {
      this.state = "IDLE";
    }

    if (this.state === "LISTENING") {
      if (prevState !== "LISTENING") {
        this.listeningMoveElapsed = 0;
      } else {
        this.listeningMoveElapsed += dt;
        if (this.listeningMoveElapsed >= this.listeningMoveDuration) {
          this.pickNextListeningMove();
        }
      }
    }

    return this.state;
  }
}
