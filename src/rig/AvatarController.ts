import * as THREE from "three";
import type { RiggedAvatar } from "../avatar/SkeletonAdapter";
import type { DeskRig, ScreenSide } from "../scene/DeskRig";
import type { AudioLevelEvent, MouseButtonName } from "../types/input";
import type { MusicEffectStyle } from "../types/settings";
import { solveTwoBoneIK, type TorsoGuard } from "./TwoBoneIK";
import { PetStateMachine, type ListeningMove } from "../state/PetStateMachine";
import { MusicEarEffect } from "./MusicEarEffect";

interface HandStrikeState {
  currentPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  strikeTimer: number;
  strikeDuration: number;
  activeHold: boolean;
  lastKeyAt: number;
  typingActivity: number;
  recentPresses: number[];
}

export class AvatarController {
  private avatar: RiggedAvatar;
  private desk: DeskRig;
  public readonly stateMachine = new PetStateMachine();
  public readonly musicEarEffect = new MusicEarEffect();

  private elapsed = 0;
  private privacyMode = false;
  private preventHeadLookDown = true;
  private musicHeadSway = 1.0;
  private privacyToggleSide: ScreenSide = "screenLeft";
  private pressedKeySide = new Map<string, ScreenSide>();

  // Cursor gaze target in [-1, 1]
  private cursorNX = 0;
  private cursorNY = 0;
  private smoothGazeX = 0;
  private smoothGazeY = 0;

  // Blinking scheduler
  private blinkCooldown = 2.6;
  private blinkPhase = -1;

  // Rhythm bounce & typing-speed-coupled hand swing tracking
  private typingEnergy = 0;
  private recentKeyTimes: number[] = [];
  private lastKeyDownAt = -10;
  private smoothTypingKps = 0;
  private typingSpeedNorm = 0;
  private typingSwingPhase = 0;

  private listeningBlend = 0;
  private smoothListenTargetL = new THREE.Vector3();
  private smoothListenTargetR = new THREE.Vector3();
  private listenTargetsInitialized = false;

  // Hand strike tracking by screen side (-X = screenLeft, +X = screenRight)
  private screenLeftHand: HandStrikeState;
  private screenRightHand: HandStrikeState;

  // Calibration offsets & smooth ergonomic reach assist (shift/yaw/lean)
  private offsetY = 0;
  private offsetZ = 0;
  private userScale = 1.0;
  private calibratedBaseX = 0;
  private smoothTorsoShiftX = 0;
  private smoothTorsoYaw = 0;
  private smoothTorsoLean = 0;

  // Reusable scratch objects
  private readonly poleLeft = new THREE.Vector3();
  private readonly poleRight = new THREE.Vector3();
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempEuler = new THREE.Euler(0, 0, 0, "YXZ");

  // Sleep Zzz sprites
  private readonly sleepGroup = new THREE.Group();
  private readonly sleepSprites: THREE.Sprite[] = [];
  private sleepTexture: THREE.CanvasTexture;

  constructor(avatar: RiggedAvatar, desk: DeskRig, scene: THREE.Scene) {
    this.avatar = avatar;
    this.desk = desk;

    const homeL = desk.getHomeHandWorldPosition("screenLeft");
    const homeR = desk.getHomeHandWorldPosition("screenRight");

    this.screenLeftHand = {
      currentPos: homeL.clone(),
      targetPos: homeL.clone(),
      strikeTimer: 0,
      strikeDuration: 0.14,
      activeHold: false,
      lastKeyAt: -10,
      typingActivity: 0,
      recentPresses: [],
    };
    this.screenRightHand = {
      currentPos: homeR.clone(),
      targetPos: homeR.clone(),
      strikeTimer: 0,
      strikeDuration: 0.14,
      activeHold: false,
      lastKeyAt: -10,
      typingActivity: 0,
      recentPresses: [],
    };

    this.musicEarEffect.attachToAvatar(avatar);

    this.sleepTexture = this.createZzzTexture();
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.sleepTexture,
        transparent: true,
        opacity: 0,
        depthTest: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar(0.14 + i * 0.03);
      this.sleepGroup.add(sp);
      this.sleepSprites.push(sp);
    }
    scene.add(this.sleepGroup);
  }

  private createZzzTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 96, 96);
    ctx.font = '800 58px "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 8;
    ctx.strokeStyle = "rgba(30, 36, 56, 0.85)";
    ctx.strokeText("Z", 48, 52);
    ctx.fillStyle = "#b8c7ff";
    ctx.fillText("Z", 48, 52);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private getHandState(side: ScreenSide): HandStrikeState {
    return side === "screenLeft" ? this.screenLeftHand : this.screenRightHand;
  }

  public setAvatar(next: RiggedAvatar): void {
    this.avatar = next;
    this.applyCalibration();
    this.musicEarEffect.attachToAvatar(next);
  }

  public getAvatar(): RiggedAvatar {
    return this.avatar;
  }

  public setCalibration(offsetY: number, offsetZ: number, userScale: number): void {
    this.offsetY = offsetY;
    this.offsetZ = offsetZ;
    this.userScale = userScale;
    this.applyCalibration();
  }

  public setPrivacyMode(privacy: boolean): void {
    this.privacyMode = privacy;
  }

  public setPreventHeadLookDown(prevent: boolean): void {
    this.preventHeadLookDown = prevent;
  }

  public setMusicHeadSway(intensity: number): void {
    this.musicHeadSway = THREE.MathUtils.clamp(intensity, 0, 2.5);
  }

  public setSleepTimeout(secs: number): void {
    this.stateMachine.sleepTimeoutSecs = secs;
  }

  public setAudioOptions(
    enabled: boolean,
    style: MusicEffectStyle,
    sensitivity: number,
    effectScale: number,
    bloomIntensity: number,
    rainbowMode: boolean
  ): void {
    this.musicEarEffect.setOptions(
      enabled,
      style,
      sensitivity,
      effectScale,
      bloomIntensity,
      rainbowMode
    );
  }

  public setHeadphonesVisible(visible: boolean): void {
    this.avatar.setHeadphonesVisible?.(visible);
  }

  public setAppearanceColors(
    furTopHex: string,
    furBottomHex: string,
    headphoneHex: string,
    musicParticleHex: string
  ): void {
    this.avatar.setFurGradient?.(furTopHex, furBottomHex);
    this.avatar.setHeadphoneColor?.(headphoneHex);
    this.musicEarEffect.setColor(musicParticleHex);
  }

  public onAudioLevel(ev: AudioLevelEvent): void {
    this.musicEarEffect.onAudioLevel(ev);
  }

  private applyCalibration(): void {
    // Align avatar X ergonomically to the active keyboard layout's alpha typing center
    const recommendedX = this.desk.getRecommendedAvatarX();
    // Preserve any model-specific shoulder centering offset encoded in basePosition.x relative to default 0.14
    const mirrorSign = this.desk.getMouseScreenSide() === "screenRight" ? -1 : 1;
    const modelDeltaX = (this.avatar.basePosition.x - 0.14) * mirrorSign;
    this.calibratedBaseX = recommendedX + modelDeltaX;
    this.avatar.root.position.set(
      this.calibratedBaseX + this.smoothTorsoShiftX,
      this.avatar.basePosition.y + this.offsetY,
      this.avatar.basePosition.z + this.offsetZ
    );
    this.avatar.root.scale.setScalar(this.avatar.baseScale * this.userScale);
    this.avatar.root.updateWorldMatrix(true, true);
  }

  /**
   * Resolve exact keycap target world position with zero artificial compression!
   * Belly-detour swivel IK + upper-body yaw/shift keep the entire arm clear of the belly while landing
   * pinpoint-accurately on the pressed keycap. Only extreme cross-desk single-hand keys are softly clamped.
   */
  private resolveTypingTarget(
    rawPos: THREE.Vector3,
    side: ScreenSide,
    singleHandMode: boolean
  ): THREE.Vector3 {
    const out = rawPos.clone();
    if (singleHandMode) {
      // Prevent one single arm from twisting across the entire far half of the desk (e.g., left arm hitting Numpad while right arm holds mouse)
      const torsoX = this.calibratedBaseX;
      if (side === "screenLeft") {
        out.x = Math.min(out.x, torsoX + 0.24);
      } else {
        out.x = Math.max(out.x, torsoX - 0.24);
      }
    }
    return out;
  }

  public onKey(code: string, pressed: boolean): void {
    this.stateMachine.onKey(code, pressed);
    this.desk.setKeyPressed(code, pressed, this.privacyMode);

    if (!pressed) {
      const assigned = this.pressedKeySide.get(code) ?? this.desk.getKeyScreenSide(code);
      this.pressedKeySide.delete(code);
      this.getHandState(assigned).activeHold = false;
      return;
    }

    const isAutoRepeat = this.pressedKeySide.has(code);
    if (isAutoRepeat) {
      return;
    }

    this.typingEnergy = Math.min(1.0, this.typingEnergy + 0.38);

    // Track real-time typing speed (sliding window + instant inter-key burst)
    const iki = this.elapsed - this.lastKeyDownAt;
    this.lastKeyDownAt = this.elapsed;
    this.recentKeyTimes.push(this.elapsed);
    while (this.recentKeyTimes.length > 0 && this.elapsed - this.recentKeyTimes[0] > 1.6) {
      this.recentKeyTimes.shift();
    }
    if (iki > 0.025 && iki < 1.5) {
      const instKps = Math.min(16, 1 / iki);
      this.smoothTypingKps = Math.max(this.smoothTypingKps, instKps * 0.55);
    }

    const mouseSide = this.desk.getMouseScreenSide();
    const keyboardOnlySide: ScreenSide = mouseSide === "screenLeft" ? "screenRight" : "screenLeft";
    const mouseLocked = this.stateMachine.isMouseHandLocked();

    let side: ScreenSide;
    let targetPos: THREE.Vector3;

    if (mouseLocked) {
      // STRICT RULE: While mouse is moving/active, mouse hand stays on mouse and ONLY the other hand operates the keyboard!
      side = keyboardOnlySide;
      if (this.privacyMode) {
        targetPos = this.desk.getHomeHandWorldPosition(side);
        targetPos.x += (Math.random() - 0.5) * 0.08;
        targetPos.z += (Math.random() - 0.5) * 0.04;
      } else {
        const raw =
          this.desk.getKeyWorldPositionForHand(code, side) ??
          this.desk.getHomeHandWorldPosition(side);
        targetPos = this.resolveTypingTarget(raw, side, true);
      }
    } else if (this.privacyMode) {
      side = this.privacyToggleSide;
      this.privacyToggleSide = side === "screenLeft" ? "screenRight" : "screenLeft";
      targetPos = this.desk.getHomeHandWorldPosition(side);
      targetPos.x += (Math.random() - 0.5) * 0.07;
      targetPos.z += (Math.random() - 0.5) * 0.04;
    } else {
      side = this.desk.getKeyScreenSide(code);
      const raw =
        this.desk.getKeyWorldPositionForHand(code, side) ??
        this.desk.getHomeHandWorldPosition(side);
      targetPos = this.resolveTypingTarget(raw, side, false);
    }

    this.pressedKeySide.set(code, side);
    const handState = this.getHandState(side);
    targetPos.y += this.avatar.pawClearanceY;
    handState.targetPos.copy(targetPos);
    const strikeDur = THREE.MathUtils.lerp(0.145, 0.068, this.typingSpeedNorm);
    handState.strikeDuration = strikeDur;
    handState.strikeTimer = strikeDur;
    handState.activeHold = true;
    handState.lastKeyAt = this.elapsed;
    handState.typingActivity = 1.0;
    handState.recentPresses.push(this.elapsed);
    while (handState.recentPresses.length > 0 && this.elapsed - handState.recentPresses[0] > 1.4) {
      handState.recentPresses.shift();
    }
  }

  public onMouseMove(dx: number, dy: number, nx: number, ny: number, wheel: number): void {
    this.cursorNX = nx;
    this.cursorNY = ny;
    this.desk.applyMouseMotion(dx, dy, nx, ny, wheel);
    this.stateMachine.onMouseMove();
  }

  public onMouseButton(button: MouseButtonName, pressed: boolean): void {
    this.desk.setMouseButton(button, pressed);
    this.stateMachine.onMouseButton(button, pressed);
    if (pressed) {
      const mouseSide = this.desk.getMouseScreenSide();
      const hand = this.getHandState(mouseSide);
      hand.strikeDuration = 0.09;
      hand.strikeTimer = 0.09;
    }
  }

  public setPetting(active: boolean): void {
    this.stateMachine.setPetting(active);
  }

  public update(dt: number): void {
    this.elapsed += dt;

    // Update dual-ear music vibration effect & audio energy
    this.musicEarEffect.update(dt);
    const music = this.musicEarEffect.getCurrentEnergy();
    this.stateMachine.setAudioActive(music.active);
    this.avatar.expressions.setMusicLevel?.(music.level, music.bass);

    const state = this.stateMachine.update(dt);
    this.typingEnergy = Math.max(0, this.typingEnergy - dt * 1.8);

    // Update live typing speed (KPS) & speed-coupled hand oscillation phase
    while (this.recentKeyTimes.length > 0 && this.elapsed - this.recentKeyTimes[0] > 1.6) {
      this.recentKeyTimes.shift();
    }
    const sinceLastKey = this.elapsed - this.lastKeyDownAt;
    const windowKps = this.recentKeyTimes.length / 1.6;
    const targetKps = sinceLastKey > 0.75 ? 0 : sinceLastKey < 0.35 ? windowKps * 1.25 : windowKps;
    const kpsRate = targetKps > this.smoothTypingKps ? 12.0 : 3.4;
    this.smoothTypingKps = THREE.MathUtils.lerp(
      this.smoothTypingKps,
      targetKps,
      1 - Math.exp(-kpsRate * dt)
    );
    this.typingSpeedNorm = THREE.MathUtils.clamp(this.smoothTypingKps / 10.5, 0, 1);
    const swingAngularVel = Math.min(34.0, 5.2 + this.smoothTypingKps * 2.55);
    this.typingSwingPhase += dt * swingAngularVel;

    for (const hand of [this.screenLeftHand, this.screenRightHand]) {
      while (hand.recentPresses.length > 0 && this.elapsed - hand.recentPresses[0] > 1.4) {
        hand.recentPresses.shift();
      }
      if (state === "SLEEPING" || state === "LISTENING") {
        hand.typingActivity = Math.max(0, hand.typingActivity - dt * 5.0);
      } else if (this.elapsed - hand.lastKeyAt < 0.32) {
        hand.typingActivity = THREE.MathUtils.lerp(hand.typingActivity, 1.0, 1 - Math.exp(-16 * dt));
      } else {
        hand.typingActivity = Math.max(0, hand.typingActivity - dt * 2.8);
      }
    }

    // Smooth blend into/out of listening choreography pose
    const targetListening = state === "LISTENING" ? 1.0 : 0.0;
    const listenRate = targetListening > this.listeningBlend ? 4.8 : 13.0;
    this.listeningBlend = THREE.MathUtils.lerp(
      this.listeningBlend,
      targetListening,
      1 - Math.exp(-listenRate * dt)
    );

    // 0. Smooth ergonomic upper-body reach assist (gentle torso shift, yaw & forward lean toward active keys/mouse)
    // Swinging the chest toward a reaching hand brings that shoulder forward in front of the belly, shortening reach and preventing clipping!
    const mouseSide = this.desk.getMouseScreenSide();
    const mouseLocked = this.stateMachine.isMouseHandLocked();
    let desiredShiftX = 0;
    let desiredTorsoYaw = 0;
    let desiredTorsoLean = 0;

    if (state === "TYPING" || state === "MOUSING") {
      const leftRecency = Math.max(0, 1 - (this.elapsed - this.screenLeftHand.lastKeyAt) / 0.85);
      const rightRecency = Math.max(0, 1 - (this.elapsed - this.screenRightHand.lastKeyAt) / 0.85);
      const wL = mouseSide === "screenLeft" && mouseLocked ? Math.max(0.65, leftRecency) : leftRecency;
      const wR = mouseSide === "screenRight" && mouseLocked ? Math.max(0.65, rightRecency) : rightRecency;
      const wSum = wL + wR;
      if (wSum > 0.01) {
        const focusX =
          (this.screenLeftHand.targetPos.x * wL + this.screenRightHand.targetPos.x * wR) / wSum;
        const focusZ = Math.max(
          wL > 0.1 ? this.screenLeftHand.targetPos.z : 0,
          wR > 0.1 ? this.screenRightHand.targetPos.z : 0
        );
        const relX = focusX - this.calibratedBaseX;
        desiredShiftX = THREE.MathUtils.clamp(relX * 0.22, -0.11, 0.11);
        desiredTorsoYaw = THREE.MathUtils.clamp(relX * 0.34, -0.24, 0.24);
        desiredTorsoLean = THREE.MathUtils.clamp((focusZ - 0.14) * 0.3, 0, 0.11);
      }
    }

    const reachAssistLerp = 1 - Math.exp(-7.5 * dt);
    this.smoothTorsoShiftX = THREE.MathUtils.lerp(
      this.smoothTorsoShiftX,
      desiredShiftX,
      reachAssistLerp
    );
    this.smoothTorsoYaw = THREE.MathUtils.lerp(
      this.smoothTorsoYaw,
      desiredTorsoYaw,
      reachAssistLerp
    );
    this.smoothTorsoLean = THREE.MathUtils.lerp(
      this.smoothTorsoLean,
      desiredTorsoLean,
      reachAssistLerp
    );
    this.avatar.root.position.x = this.calibratedBaseX + this.smoothTorsoShiftX;

    // 1. Breathing + speed-coupled typing bounce + beat-tempo-driven music head/body sway
    const breath = Math.sin(this.elapsed * 2.3) * 0.025;
    const typingBob =
      Math.sin(this.typingSwingPhase) *
      (0.012 + this.typingSpeedNorm * 0.026) *
      this.typingEnergy;

    const hasMusicMotion = music.active && state !== "SLEEPING";
    const swayGain = this.musicHeadSway;
    const activeGrooveMul =
      state === "LISTENING"
        ? (0.45 + swayGain * 0.95) * (1.0 + this.listeningBlend * 0.55)
        : state === "PETTING"
          ? swayGain * 0.25
          : swayGain;

    // Head-sway frequency tracks detected music beat tempo (music.beatPhase); amplitude scales with musicHeadSway
    const rhythmSwayWave = Math.sin(music.beatPhase * 0.5);
    const rhythmNodWave = Math.abs(Math.sin(music.beatPhase));
    const beatAccent = music.beatPulse * 0.045;
    const musicEnergyAmp = 0.038 + music.bass * 0.072 + music.level * 0.025 + beatAccent;

    const musicGroove = hasMusicMotion
      ? THREE.MathUtils.clamp(rhythmSwayWave * musicEnergyAmp * activeGrooveMul, -0.34, 0.34)
      : 0;
    const musicYawSway =
      hasMusicMotion && state !== "PETTING"
        ? THREE.MathUtils.clamp(
            Math.sin(music.beatPhase * 0.5 + 0.35) *
              (0.022 + music.level * 0.048 + beatAccent * 0.5) *
              activeGrooveMul,
            -0.28,
            0.28
          )
        : 0;
    const sleepDroop = state === "SLEEPING" && !this.preventHeadLookDown ? 0.22 : 0;
    const sleepSideTilt = state === "SLEEPING" && this.preventHeadLookDown ? 0.14 : 0;

    if (this.avatar.spine) {
      this.tempEuler.set(
        breath + sleepDroop * 0.65 + this.smoothTorsoLean * 0.55,
        this.smoothTorsoYaw * 0.45,
        Math.sin(this.elapsed * 1.1) * 0.015 + musicGroove * 0.55 + sleepSideTilt * 0.25
      );
      this.tempQuat.setFromEuler(this.tempEuler);
      this.avatar.spine.quaternion.copy(this.avatar.restSpineQuat).multiply(this.tempQuat);
    }

    // 2. Layered cursor tracking (chest subtle -> neck -> head -> eyes)
    let targetGazeX = this.cursorNX;
    let targetGazeY = this.cursorNY;

    if (state === "LISTENING") {
      // Gently sway head left-right enjoying the music at detected tempo (keep chin slightly lifted)
      targetGazeX = Math.sin(music.beatPhase * 0.5) * 0.36;
      targetGazeY = -0.18 + Math.sin(music.beatPhase) * 0.08;
    } else if (state === "IDLE") {
      targetGazeX = Math.sin(this.elapsed * 0.55) * 0.35;
      targetGazeY = -0.06 + Math.sin(this.elapsed * 0.38) * 0.08;
    } else if (state === "SLEEPING") {
      targetGazeX = 0;
      targetGazeY = this.preventHeadLookDown ? 0.0 : 0.65;
    }

    // Enforce minimum horizontal eye-level when "preventHeadLookDown" is enabled
    if (this.preventHeadLookDown) {
      targetGazeY = Math.min(0, targetGazeY);
    }

    const gazeLerp = 1 - Math.exp(-8.5 * dt);
    this.smoothGazeX = THREE.MathUtils.lerp(this.smoothGazeX, targetGazeX, gazeLerp);
    this.smoothGazeY = THREE.MathUtils.lerp(this.smoothGazeY, targetGazeY, gazeLerp);

    const pitchGazeY = this.preventHeadLookDown ? Math.min(0, this.smoothGazeY) : this.smoothGazeY;

    if (this.avatar.chest) {
      const chestPitch =
        typingBob + sleepDroop * 0.4 + Math.abs(musicGroove) * 0.22 + this.smoothTorsoLean * 0.45;
      this.tempEuler.set(
        this.preventHeadLookDown ? Math.min(0.08, chestPitch) : chestPitch,
        this.smoothGazeX * 0.12 + musicYawSway * 0.2 + this.smoothTorsoYaw * 0.55,
        state === "PETTING"
          ? Math.sin(this.elapsed * 4.5) * 0.04
          : musicGroove * 0.52 + sleepSideTilt * 0.3
      );
      this.tempQuat.setFromEuler(this.tempEuler);
      this.avatar.chest.quaternion.copy(this.avatar.restChestQuat).multiply(this.tempQuat);
    }

    if (this.avatar.neck) {
      const neckPitch = pitchGazeY * 0.12 + sleepDroop * 0.45 - this.smoothTorsoLean * 0.35;
      this.tempEuler.set(
        this.preventHeadLookDown ? Math.min(0, neckPitch) : neckPitch,
        this.smoothGazeX * 0.16 + musicYawSway * 0.35 - this.smoothTorsoYaw * 0.35,
        musicGroove * 0.45 + sleepSideTilt * 0.35
      );
      this.tempQuat.setFromEuler(this.tempEuler);
      this.avatar.neck.quaternion.copy(this.avatar.restNeckQuat).multiply(this.tempQuat);
    }

    if (this.avatar.head) {
      const petNod = state === "PETTING" ? Math.sin(this.elapsed * 6.0) * 0.06 : 0;
      const petTilt = state === "PETTING" ? Math.sin(this.elapsed * 3.0) * 0.12 : 0;
      const happyNod =
        this.stateMachine.happyBoost > 0.3 && state !== "PETTING"
          ? -Math.abs(Math.sin(this.elapsed * 14)) * 0.05 * this.stateMachine.happyBoost
          : 0;
      const musicNod =
        hasMusicMotion && state !== "PETTING"
          ? -THREE.MathUtils.clamp(
              (rhythmNodWave * (0.04 + music.bass * 0.075) + beatAccent * 0.85) * activeGrooveMul,
              0,
              0.34
            )
          : 0;
      // Counter-pitch gently when spine leans forward so head stays level when preventHeadLookDown is enabled
      let headPitch =
        pitchGazeY * 0.22 +
        sleepDroop * 0.55 +
        petNod +
        happyNod +
        musicNod -
        this.smoothTorsoLean * 0.65;
      if (this.preventHeadLookDown) {
        headPitch = Math.min(-this.smoothTorsoLean * 0.65, headPitch);
      }
      this.tempEuler.set(
        headPitch,
        this.smoothGazeX * 0.32 + musicYawSway - this.smoothTorsoYaw * 0.35,
        THREE.MathUtils.clamp(petTilt + musicGroove * 1.08 + sleepSideTilt, -0.46, 0.46)
      );
      this.tempQuat.setFromEuler(this.tempEuler);
      this.avatar.head.quaternion.copy(this.avatar.restHeadQuat).multiply(this.tempQuat);
    }

    // 3. Expressions & blinking (blissful happy eyes/smile while cupping headphones listening to music!)
    this.updateBlink(dt, state === "SLEEPING");
    this.avatar.expressions.setEyeLook(this.smoothGazeX, this.smoothGazeY);
    const listeningHappy = this.listeningBlend * 0.78;
    this.avatar.expressions.setHappy(
      state === "PETTING" ? 1.0 : Math.max(this.stateMachine.happyBoost, listeningHappy)
    );
    this.avatar.expressions.setFrown(this.stateMachine.frownBoost);
    this.avatar.expressions.setSleep(state === "SLEEPING" ? 1.0 : 0.0);

    // 4. Compute desired Screen-Left & Screen-Right hand world targets
    const pawClear = this.avatar.pawClearanceY;
    const homeL = this.desk.getHomeHandWorldPosition("screenLeft");
    const homeR = this.desk.getHomeHandWorldPosition("screenRight");
    homeL.y += pawClear;
    homeR.y += pawClear;

    const mouseGrip = this.desk.getMouseGripWorldPosition();
    mouseGrip.y += pawClear * 0.65;

    const updateHandTarget = (side: ScreenSide, homePos: THREE.Vector3) => {
      const hand = this.getHandState(side);
      if (side === mouseSide && mouseLocked) {
        hand.targetPos.copy(mouseGrip);
        return;
      }
      if (this.elapsed - hand.lastKeyAt > 1.35) {
        if (side === mouseSide) {
          hand.targetPos.copy(mouseGrip);
        } else {
          hand.targetPos.copy(homePos);
        }
        if (state === "SLEEPING") {
          hand.targetPos.y -= 0.025;
        }
      }
    };

    updateHandTarget("screenLeft", homeL);
    updateHandTarget("screenRight", homeR);

    // Interpolate desk hand positions (responsiveness & rhythmic swing scale with live typing speed!)
    const handLerp = 1 - Math.exp(-(24 + this.typingSpeedNorm * 22) * dt);
    const leftIsMouseGrip = mouseSide === "screenLeft" && mouseLocked;
    const rightIsMouseGrip = mouseSide === "screenRight" && mouseLocked;
    this.stepHand(this.screenLeftHand, dt, handLerp, leftIsMouseGrip, 0);
    this.stepHand(this.screenRightHand, dt, handLerp, rightIsMouseGrip, Math.PI);

    // 5. Solve Two-Bone IK (with hands-on-headphones listening pose blend + anti-clipping guard)
    this.avatar.root.updateWorldMatrix(true, true);

    const torsoCenter = new THREE.Vector3(this.avatar.root.position.x, 0.3, this.avatar.root.position.z);
    if (this.avatar.chest) {
      this.avatar.chest.getWorldPosition(torsoCenter);
    }
    const scaleMul = this.avatar.baseScale * this.userScale;
    const torsoGuard: TorsoGuard = {
      centerX: torsoCenter.x,
      centerZ: torsoCenter.z + this.avatar.torsoCenterOffsetZ * scaleMul,
      radiusX: this.avatar.torsoRadiusX * scaleMul,
      radiusZ: this.avatar.torsoRadiusZ * scaleMul,
      armClearance: this.avatar.armClearance * scaleMul,
      bellyMinY: this.avatar.bellyMinY + this.offsetY,
      bellyMaxY: this.avatar.bellyMaxY + this.offsetY,
      minElbowY: 0.14,
      maxStretch: 1.46,
    };

    // Compute live choreography targets for all 5 auto-switching music listening moves!
    const rawListenL = new THREE.Vector3();
    const rawListenR = new THREE.Vector3();
    let poleOffsetYL = -0.16;
    let poleOffsetYR = -0.16;
    let poleOffsetZL = 0.24;
    let poleOffsetZR = 0.24;

    if (this.listeningBlend > 0.005) {
      const earParent = this.avatar.head ?? this.avatar.root;
      const earOff = this.avatar.earOffsetLocal;
      const earWorldL = new THREE.Vector3(-earOff.x, earOff.y, earOff.z).applyMatrix4(
        earParent.matrixWorld
      );
      const earWorldR = new THREE.Vector3(earOff.x, earOff.y, earOff.z).applyMatrix4(
        earParent.matrixWorld
      );
      const beat = Math.sin(music.beatPhase);
      const beatCos = Math.cos(music.beatPhase);
      const bassAmp = 0.55 + music.bass * 0.9;
      const move: ListeningMove = this.stateMachine.listeningMove;

      if (move === "cheer_wave") {
        // Move 1: Both paws raised high waving cheerfully like at a concert!
        const wave = Math.sin(this.elapsed * 5.2) * 0.12 * bassAmp;
        const bounce = Math.abs(beat) * 0.055 * bassAmp;
        rawListenL.set(earWorldL.x - 0.09 + wave, earWorldL.y + 0.14 + bounce, earWorldL.z + 0.08);
        rawListenR.set(earWorldR.x + 0.09 + wave, earWorldR.y + 0.14 + bounce, earWorldR.z + 0.08);
        poleOffsetYL = -0.22;
        poleOffsetYR = -0.22;
      } else if (move === "dj_scratch") {
        // Move 2: One paw raised near ear like a DJ while the other scratches over the desk/mouse!
        rawListenR.set(
          earWorldR.x + 0.03,
          earWorldR.y - 0.01 + beat * 0.018 * bassAmp,
          earWorldR.z + 0.06
        );
        rawListenL.set(
          mouseGrip.x + 0.06 + beat * 0.08 * bassAmp,
          mouseGrip.y + 0.045 + Math.abs(beatCos) * 0.04,
          mouseGrip.z + beatCos * 0.06 * bassAmp
        );
        poleOffsetYL = -0.05;
        poleOffsetZL = 0.34;
      } else if (move === "desk_drum") {
        // Move 3: Playful alternating drum bops above the keyboard synced to the beat!
        const liftL = Math.max(0, beat) * 0.13 * bassAmp;
        const liftR = Math.max(0, -beat) * 0.13 * bassAmp;
        rawListenL.set(
          torsoGuard.centerX - 0.36 + beatCos * 0.04,
          0.14 + pawClear + liftL,
          0.14 + beat * 0.03
        );
        rawListenR.set(
          torsoGuard.centerX + 0.36 - beatCos * 0.04,
          0.14 + pawClear + liftR,
          0.14 - beat * 0.03
        );
        poleOffsetYL = -0.04;
        poleOffsetYR = -0.04;
        poleOffsetZL = 0.36;
        poleOffsetZR = 0.36;
      } else if (move === "sway_clap") {
        // Move 4: Bouncy rhythmic clap/sway in front of the desk, safely clear of belly!
        const clapIn = (0.5 + 0.5 * Math.sin(this.elapsed * 7.2)) * 0.14 * bassAmp;
        const swayY = Math.sin(this.elapsed * 3.6) * 0.05;
        const frontSafeZ = torsoGuard.centerZ + torsoGuard.radiusZ * 1.45;
        rawListenL.set(torsoGuard.centerX - 0.34 + clapIn, 0.34 + swayY, frontSafeZ + 0.05);
        rawListenR.set(torsoGuard.centerX + 0.34 - clapIn, 0.34 - swayY, frontSafeZ + 0.05);
        poleOffsetYL = -0.14;
        poleOffsetYR = -0.14;
        poleOffsetZL = 0.32;
        poleOffsetZR = 0.32;
      } else if (move === "conductor_sway") {
        // Move 5 (NEW): Graceful music conductor — right paw sweeps a smooth figure-8, left rises & falls!
        const ph = this.elapsed * 3.4;
        const figX = Math.sin(ph) * 0.14 * bassAmp;
        const figY = Math.sin(ph * 2.0) * 0.09 * bassAmp;
        const frontSafeZ = torsoGuard.centerZ + torsoGuard.radiusZ * 1.42;
        rawListenR.set(
          torsoGuard.centerX + 0.36 + figX,
          0.52 + figY,
          frontSafeZ + 0.08 + Math.cos(ph) * 0.04
        );
        rawListenL.set(
          torsoGuard.centerX - 0.38 - Math.sin(ph * 0.5) * 0.06,
          0.36 + Math.cos(ph) * 0.08 * bassAmp,
          frontSafeZ + 0.06
        );
        poleOffsetYL = -0.14;
        poleOffsetYR = -0.16;
        poleOffsetZL = 0.3;
        poleOffsetZR = 0.28;
      } else {
        // Move 6 (NEW): "side_groovin" — alternating joyful pump-up bounce left & right on every beat!
        const pump = Math.sin(this.elapsed * 5.8);
        const upL = Math.max(0, pump) * 0.24 * bassAmp;
        const upR = Math.max(0, -pump) * 0.24 * bassAmp;
        const frontSafeZ = torsoGuard.centerZ + torsoGuard.radiusZ * 1.38;
        rawListenL.set(
          torsoGuard.centerX - 0.42 - upL * 0.18,
          0.26 + upL,
          frontSafeZ + 0.05
        );
        rawListenR.set(
          torsoGuard.centerX + 0.42 + upR * 0.18,
          0.26 + upR,
          frontSafeZ + 0.05
        );
        poleOffsetYL = -0.18;
        poleOffsetYR = -0.18;
        poleOffsetZL = 0.28;
        poleOffsetZR = 0.28;
      }

      if (!this.listenTargetsInitialized) {
        this.smoothListenTargetL.copy(rawListenL);
        this.smoothListenTargetR.copy(rawListenR);
        this.listenTargetsInitialized = true;
      } else {
        // Smooth transition between the 5 choreography moves!
        const moveLerp = 1 - Math.exp(-8.5 * dt);
        this.smoothListenTargetL.lerp(rawListenL, moveLerp);
        this.smoothListenTargetR.lerp(rawListenR, moveLerp);
      }
    } else {
      this.listenTargetsInitialized = false;
    }

    const clampHandSafe = (pos: THREE.Vector3) => {
      const safe = pos.clone();
      safe.y = Math.max(safe.y, 0.08 + pawClear * 0.7);
      // Keep hand cleanly in front of the actual belly surface if user pulls avatar forward with offsetZ
      const frontBellyZ =
        torsoGuard.centerZ + torsoGuard.radiusZ + torsoGuard.armClearance * 0.35;
      const inBellyWidth = Math.abs(safe.x - torsoGuard.centerX) < torsoGuard.radiusX * 0.92;
      if (inBellyWidth && safe.z < frontBellyZ) {
        safe.z = frontBellyZ;
      }
      return safe;
    };

    const deskWeight = 1 - this.listeningBlend;

    if (this.avatar.screenLeftArm) {
      const shoulderL = new THREE.Vector3();
      this.avatar.screenLeftArm.upperArm.getWorldPosition(shoulderL);
      const deskTargetL = clampHandSafe(this.screenLeftHand.currentPos);
      const finalTargetL =
        this.listeningBlend > 0.005
          ? deskTargetL.lerp(this.smoothListenTargetL, this.listeningBlend)
          : deskTargetL;
      const actL = leftIsMouseGrip ? 0 : this.screenLeftHand.typingActivity * deskWeight;
      const phaseL = this.typingSwingPhase;
      const elbowSwingYL = Math.sin(phaseL) * (0.035 + this.typingSpeedNorm * 0.13) * actL;
      const elbowSwingXL = -Math.abs(Math.cos(phaseL)) * (0.02 + this.typingSpeedNorm * 0.07) * actL;
      const poleY =
        THREE.MathUtils.lerp(shoulderL.y + 0.06, shoulderL.y + poleOffsetYL, this.listeningBlend) +
        elbowSwingYL;
      const poleZ = THREE.MathUtils.lerp(
        shoulderL.z + 0.48,
        shoulderL.z + poleOffsetZL,
        this.listeningBlend
      );
      this.poleLeft.set(shoulderL.x - 0.92 + elbowSwingXL, poleY, poleZ);
      solveTwoBoneIK(this.avatar.screenLeftArm, finalTargetL, this.poleLeft, torsoGuard);

      if (actL > 0.01) {
        const wristRock = (0.04 + this.typingSpeedNorm * 0.15) * actL;
        this.tempEuler.set(
          Math.sin(phaseL * 2) * wristRock * 0.65,
          0,
          Math.cos(phaseL) * wristRock
        );
        this.tempQuat.setFromEuler(this.tempEuler);
        this.avatar.screenLeftArm.hand.quaternion.multiply(this.tempQuat);
      }
    }

    if (this.avatar.screenRightArm) {
      const shoulderR = new THREE.Vector3();
      this.avatar.screenRightArm.upperArm.getWorldPosition(shoulderR);
      const deskTargetR = clampHandSafe(this.screenRightHand.currentPos);
      const finalTargetR =
        this.listeningBlend > 0.005
          ? deskTargetR.lerp(this.smoothListenTargetR, this.listeningBlend)
          : deskTargetR;
      const actR = rightIsMouseGrip ? 0 : this.screenRightHand.typingActivity * deskWeight;
      const phaseR = this.typingSwingPhase + Math.PI;
      const elbowSwingYR = Math.sin(phaseR) * (0.035 + this.typingSpeedNorm * 0.13) * actR;
      const elbowSwingXR = Math.abs(Math.cos(phaseR)) * (0.02 + this.typingSpeedNorm * 0.07) * actR;
      const poleY =
        THREE.MathUtils.lerp(shoulderR.y + 0.06, shoulderR.y + poleOffsetYR, this.listeningBlend) +
        elbowSwingYR;
      const poleZ = THREE.MathUtils.lerp(
        shoulderR.z + 0.48,
        shoulderR.z + poleOffsetZR,
        this.listeningBlend
      );
      this.poleRight.set(shoulderR.x + 0.92 + elbowSwingXR, poleY, poleZ);
      solveTwoBoneIK(this.avatar.screenRightArm, finalTargetR, this.poleRight, torsoGuard);

      if (actR > 0.01) {
        const wristRock = (0.04 + this.typingSpeedNorm * 0.15) * actR;
        this.tempEuler.set(
          Math.sin(phaseR * 2) * wristRock * 0.65,
          0,
          Math.cos(phaseR) * wristRock
        );
        this.tempQuat.setFromEuler(this.tempEuler);
        this.avatar.screenRightArm.hand.quaternion.multiply(this.tempQuat);
      }
    }

    // 6. Floating Zzz particles when sleeping
    this.updateSleepParticles(state === "SLEEPING");
  }

  private stepHand(
    hand: HandStrikeState,
    dt: number,
    lerpFactor: number,
    isMouseGrip: boolean,
    phaseOffset: number
  ): void {
    hand.strikeTimer = Math.max(0, hand.strikeTimer - dt);
    const dur = Math.max(0.04, hand.strikeDuration);
    const arcLift = isMouseGrip
      ? hand.strikeTimer > 0
        ? -Math.sin((hand.strikeTimer / dur) * Math.PI) * 0.012
        : 0
      : hand.strikeTimer > 0
        ? Math.sin((hand.strikeTimer / dur) * Math.PI) * (0.048 + this.typingSpeedNorm * 0.022)
        : 0;
    const pressDip = !isMouseGrip && hand.activeHold && hand.strikeTimer <= 0.03 ? -0.014 : 0;

    // Speed-coupled rhythmic hand sway while typing (compact X/Z keeps paw squarely over the pressed keycap!)
    let swayX = 0;
    let swayY = 0;
    let swayZ = 0;
    if (!isMouseGrip && hand.typingActivity > 0.005) {
      const handPhase = this.typingSwingPhase + phaseOffset;
      const handKpsNorm = THREE.MathUtils.clamp(hand.recentPresses.length / 7.5, 0, 1);
      const speed = Math.max(this.typingSpeedNorm, handKpsNorm * 0.85);
      const act = hand.typingActivity;
      swayY = Math.abs(Math.sin(handPhase)) * (0.014 + speed * 0.046) * act;
      swayX = Math.sin(handPhase) * (0.004 + speed * 0.014) * act;
      swayZ = Math.cos(handPhase) * (0.003 + speed * 0.011) * act;
    }

    hand.currentPos.x = THREE.MathUtils.lerp(
      hand.currentPos.x,
      hand.targetPos.x + swayX,
      lerpFactor
    );
    hand.currentPos.z = THREE.MathUtils.lerp(
      hand.currentPos.z,
      hand.targetPos.z + swayZ,
      lerpFactor
    );
    const desiredY = hand.targetPos.y + arcLift + swayY + pressDip;
    hand.currentPos.y = THREE.MathUtils.lerp(hand.currentPos.y, desiredY, lerpFactor);
  }

  private updateBlink(dt: number, sleeping: boolean): void {
    if (sleeping) {
      this.avatar.expressions.setBlink(1);
      return;
    }

    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt * 7.5;
      if (this.blinkPhase >= 1) {
        this.blinkPhase = -1;
        this.avatar.expressions.setBlink(0);
      } else {
        this.avatar.expressions.setBlink(Math.sin(this.blinkPhase * Math.PI));
      }
      return;
    }

    this.blinkCooldown -= dt;
    if (this.blinkCooldown <= 0) {
      this.blinkPhase = 0;
      this.blinkCooldown = 2.4 + Math.random() * 3.2;
    }
  }

  private updateSleepParticles(sleeping: boolean): void {
    const headPos = new THREE.Vector3(0.24, 0.92, -0.25);
    if (this.avatar.head) {
      this.avatar.head.getWorldPosition(headPos);
      headPos.x += 0.22;
      headPos.y += 0.25;
    }
    this.sleepGroup.position.copy(headPos);

    for (let i = 0; i < this.sleepSprites.length; i++) {
      const sp = this.sleepSprites[i];
      const mat = sp.material as THREE.SpriteMaterial;
      if (!sleeping) {
        mat.opacity = 0;
        continue;
      }
      const cycle = (this.elapsed * 0.45 + i * 0.33) % 1;
      sp.position.set(
        Math.sin(cycle * Math.PI * 2) * 0.06 + cycle * 0.14,
        cycle * 0.36,
        0.05
      );
      mat.opacity = Math.sin(cycle * Math.PI) * 0.9;
    }
  }

  public dispose(): void {
    this.musicEarEffect.dispose();
    this.sleepTexture.dispose();
    for (const sp of this.sleepSprites) {
      (sp.material as THREE.SpriteMaterial).dispose();
    }
  }
}
