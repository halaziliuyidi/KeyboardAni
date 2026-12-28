import * as THREE from "three";
import type { RiggedAvatar } from "../avatar/SkeletonAdapter";
import type { DeskRig, ScreenSide } from "../scene/DeskRig";
import type { AudioLevelEvent, MouseButtonName } from "../types/input";
import type { CatCoatId, MusicEffectStyle } from "../types/settings";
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

  // Rhythm bounce, silky music sway envelope & typing-speed-coupled hand swing tracking
  private typingEnergy = 0;
  private smoothMusicSwayEnv = 0;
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
  // 3 evenly divided keyboard zone hands (0=left, 1=center, 2=right) for 4-tentacle avatars
  private keyboardZoneHands: [HandStrikeState, HandStrikeState, HandStrikeState];
  private pressedKeyZone = new Map<string, 0 | 1 | 2>();
  private privacyZoneIndex: 0 | 1 | 2 = 0;
  private mouseLimbStrikeTimer = 0;
  private readonly mouseLimbStrikeDuration = 0.11;
  private smoothMouseLimbPos = new THREE.Vector3();
  private mouseLimbInitialized = false;

  // Calibration offsets & smooth ergonomic reach assist (shift/yaw/lean)
  private offsetY = 0;
  private offsetZ = 0;
  private userScale = 1.0;
  private headPitchDeg = 8;
  private calibratedBaseX = 0;
  private smoothTorsoShiftX = 0;
  private smoothTorsoYaw = 0;
  private smoothTorsoLean = 0;

  // Smooth spring-damper + phase-integrated S-wave tail animation (lively & zero jitter!)
  private prevTorsoShiftX = 0;
  private prevTorsoYaw = 0;
  private tailWavePhase = 0;
  private smoothTailRate = 1.65;
  private smoothTailAmp = 0.085;
  private tailInertiaPos = 0;
  private tailInertiaVel = 0;
  private tailPitchPos = 0;
  private tailPitchVel = 0;

  // Expressive cat-ear animation state (twitches, per-hand key bounces, music groove, petting fold, sleep droop)
  private earTwitchCooldown = 2.0;
  private earTwitchProgress = -1;
  private earTwitchSide: "left" | "right" = "right";
  private earTapImpulseL = 0;
  private earTapImpulseR = 0;
  private smoothEarPet = 0;
  private smoothEarSleep = 0;
  private smoothEarAlert = 0;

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

    const makeHandState = (pos: THREE.Vector3): HandStrikeState => ({
      currentPos: pos.clone(),
      targetPos: pos.clone(),
      strikeTimer: 0,
      strikeDuration: 0.14,
      activeHold: false,
      lastKeyAt: -10,
      typingActivity: 0,
      recentPresses: [],
    });

    this.screenLeftHand = makeHandState(homeL);
    this.screenRightHand = makeHandState(homeR);
    this.keyboardZoneHands = [
      makeHandState(desk.getKeyboardZoneHomePosition(0)),
      makeHandState(desk.getKeyboardZoneHomePosition(1)),
      makeHandState(desk.getKeyboardZoneHomePosition(2)),
    ];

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
    this.listenTargetsInitialized = false;
    this.mouseLimbInitialized = false;
    this.mouseLimbStrikeTimer = 0;
    this.smoothTorsoShiftX = 0;
    this.smoothTorsoYaw = 0;
    this.smoothTorsoLean = 0;
    this.prevTorsoShiftX = 0;
    this.prevTorsoYaw = 0;
    this.tailWavePhase = 0;
    this.smoothTailRate = 1.65;
    this.smoothTailAmp = 0.085;
    this.tailInertiaPos = 0;
    this.tailInertiaVel = 0;
    this.tailPitchPos = 0;
    this.tailPitchVel = 0;
    this.earTwitchProgress = -1;
    this.earTapImpulseL = 0;
    this.earTapImpulseR = 0;
    this.smoothEarPet = 0;
    this.smoothEarSleep = 0;
    this.smoothEarAlert = 0;
    this.applyCalibration();
    this.musicEarEffect.attachToAvatar(next);

    const homeL = this.desk.getHomeHandWorldPosition("screenLeft");
    const homeR = this.desk.getHomeHandWorldPosition("screenRight");
    homeL.y += next.pawClearanceY;
    homeR.y += next.pawClearanceY;
    this.screenLeftHand.currentPos.copy(homeL);
    this.screenLeftHand.targetPos.copy(homeL);
    this.screenRightHand.currentPos.copy(homeR);
    this.screenRightHand.targetPos.copy(homeR);
    for (let z = 0; z < 3; z++) {
      const zp = this.desk.getKeyboardZoneHomePosition(z as 0 | 1 | 2);
      zp.y += next.pawClearanceY;
      this.keyboardZoneHands[z].currentPos.copy(zp);
      this.keyboardZoneHands[z].targetPos.copy(zp);
    }
    this.pressedKeyZone.clear();
  }

  public getAvatar(): RiggedAvatar {
    return this.avatar;
  }

  public setCalibration(
    offsetY: number,
    offsetZ: number,
    userScale: number,
    headPitchDeg = 8
  ): void {
    this.offsetY = offsetY;
    this.offsetZ = offsetZ;
    this.userScale = userScale;
    this.headPitchDeg = THREE.MathUtils.clamp(headPitchDeg, -15, 30);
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

  public setCatCoat(coat: CatCoatId): void {
    this.avatar.setCatCoat?.(coat);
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
    const safeNum = (v: number): number => (Number.isFinite(v) ? v : 0);
    this.musicEarEffect.onAudioLevel({
      level: safeNum(ev.level),
      bass: safeNum(ev.bass),
      treble: safeNum(ev.treble),
      left: safeNum(ev.left),
      right: safeNum(ev.right),
      active: Boolean(ev.active),
    });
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
      const zIdx = this.pressedKeyZone.get(code);
      if (zIdx !== undefined) {
        this.pressedKeyZone.delete(code);
        this.keyboardZoneHands[zIdx].activeHold = false;
      }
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
    const hasDedicatedMouse = Boolean(this.avatar.dedicatedMouseLimb);

    let side: ScreenSide;
    let targetPos: THREE.Vector3;

    if (mouseLocked && !hasDedicatedMouse) {
      // STRICT RULE (2-handed avatars): While mouse is moving/active, mouse hand stays on mouse and ONLY the other hand operates the keyboard!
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
    // Playful per-side ear bounce impulse on every keystroke!
    if (side === "screenLeft") {
      this.earTapImpulseL = Math.min(1.0, this.earTapImpulseL + 0.65);
    } else {
      this.earTapImpulseR = Math.min(1.0, this.earTapImpulseR + 0.65);
    }

    // Also drive the evenly-partitioned 3-zone keyboard limbs (for 4-tentacle avatars)
    if (this.avatar.keyboardZoneCount === 3) {
      let zoneIdx: 0 | 1 | 2;
      let zTarget: THREE.Vector3;
      if (this.privacyMode) {
        zoneIdx = this.privacyZoneIndex;
        this.privacyZoneIndex = ((this.privacyZoneIndex + 1) % 3) as 0 | 1 | 2;
        zTarget = this.desk.getKeyboardZoneHomePosition(zoneIdx);
        zTarget.x += (Math.random() - 0.5) * 0.08;
        zTarget.z += (Math.random() - 0.5) * 0.04;
      } else {
        zoneIdx = this.desk.getKeyThirdZone(code);
        zTarget =
          this.desk.getKeyWorldPosition(code) ?? this.desk.getKeyboardZoneHomePosition(zoneIdx);
      }
      this.pressedKeyZone.set(code, zoneIdx);
      const zHand = this.keyboardZoneHands[zoneIdx];
      zTarget.y += this.avatar.pawClearanceY;
      zHand.targetPos.copy(zTarget);
      zHand.strikeDuration = strikeDur;
      zHand.strikeTimer = strikeDur;
      zHand.activeHold = true;
      zHand.lastKeyAt = this.elapsed;
      zHand.typingActivity = 1.0;
      zHand.recentPresses.push(this.elapsed);
      while (zHand.recentPresses.length > 0 && this.elapsed - zHand.recentPresses[0] > 1.4) {
        zHand.recentPresses.shift();
      }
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
      this.mouseLimbStrikeTimer = this.mouseLimbStrikeDuration;
      if (!this.avatar.dedicatedMouseLimb) {
        const mouseSide = this.desk.getMouseScreenSide();
        const hand = this.getHandState(mouseSide);
        hand.strikeDuration = 0.09;
        hand.strikeTimer = 0.09;
        if (mouseSide === "screenLeft") {
          this.earTapImpulseL = Math.min(1.0, this.earTapImpulseL + 0.55);
        } else {
          this.earTapImpulseR = Math.min(1.0, this.earTapImpulseR + 0.55);
        }
      }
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

    for (const hand of [
      this.screenLeftHand,
      this.screenRightHand,
      this.keyboardZoneHands[0],
      this.keyboardZoneHands[1],
      this.keyboardZoneHands[2],
    ]) {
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

    // 1. Breathing + speed-coupled typing bounce + silky left-right music sway (no jerky nodding or phase spikes!)
    const breath = Math.sin(this.elapsed * 2.3) * 0.025;
    const typingBob =
      Math.sin(this.typingSwingPhase) *
      (0.012 + this.typingSpeedNorm * 0.026) *
      this.typingEnergy;

    const hasMusicMotion = music.active && state !== "SLEEPING";
    const targetSwayEnv = hasMusicMotion
      ? THREE.MathUtils.clamp(0.45 + music.level * 0.35 + music.bass * 0.35, 0, 1.15)
      : 0;
    const envRate = targetSwayEnv > this.smoothMusicSwayEnv ? 3.2 : 1.9;
    this.smoothMusicSwayEnv = THREE.MathUtils.lerp(
      this.smoothMusicSwayEnv,
      targetSwayEnv,
      1 - Math.exp(-envRate * dt)
    );

    const swayGain = this.musicHeadSway;
    const activeGrooveMul =
      state === "LISTENING"
        ? (0.5 + swayGain * 0.85) * (1.0 + this.listeningBlend * 0.35)
        : state === "PETTING"
          ? swayGain * 0.22
          : swayGain;

    // Pure smooth sinusoidal left-right sway locked to detected music tempo (1 full cycle per 2 beats)
    const swayWave = Math.sin(music.beatPhase * 0.5);
    const musicGroove = THREE.MathUtils.clamp(
      swayWave * 0.095 * this.smoothMusicSwayEnv * activeGrooveMul,
      -0.34,
      0.34
    );
    const sleepDroop = state === "SLEEPING" && !this.preventHeadLookDown ? 0.22 : 0;
    const sleepSideTilt = state === "SLEEPING" && this.preventHeadLookDown ? 0.14 : 0;

    if (this.avatar.spine) {
      this.tempEuler.set(
        breath + sleepDroop * 0.65 + this.smoothTorsoLean * 0.55,
        this.smoothTorsoYaw * 0.45,
        Math.sin(this.elapsed * 1.1) * 0.015 + musicGroove * 0.34 + sleepSideTilt * 0.25
      );
      this.tempQuat.setFromEuler(this.tempEuler);
      this.avatar.spine.quaternion.copy(this.avatar.restSpineQuat).multiply(this.tempQuat);
    }

    // 2. Layered cursor tracking (chest subtle -> neck -> head -> eyes)
    let targetGazeX = this.cursorNX;
    let targetGazeY = this.cursorNY;

    if (state === "LISTENING") {
      // Smooth gentle horizontal sway while enjoying music (customMusicMotion sprites stay serene & express rhythm via tentacles!)
      targetGazeX = this.avatar.customMusicMotion ? Math.sin(this.elapsed * 0.45) * 0.16 : swayWave * 0.28;
      targetGazeY = -0.14;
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
    // User-calibrated baseline head pitch (positive degrees = upward tilt = negative X rotation in Three.js)
    const headPitchBaseRad = -THREE.MathUtils.degToRad(this.headPitchDeg);
    const neckBasePitch = this.avatar.neck ? headPitchBaseRad * 0.25 : 0;
    const headBasePitch = this.avatar.neck ? headPitchBaseRad * 0.75 : headPitchBaseRad;

    if (this.avatar.chest) {
      const chestPitch = typingBob + sleepDroop * 0.4 + this.smoothTorsoLean * 0.45;
      this.tempEuler.set(
        this.preventHeadLookDown ? Math.min(0.08, chestPitch) : chestPitch,
        this.smoothGazeX * 0.12 + this.smoothTorsoYaw * 0.55,
        state === "PETTING"
          ? Math.sin(this.elapsed * 4.5) * 0.04
          : musicGroove * 0.38 + sleepSideTilt * 0.3
      );
      this.tempQuat.setFromEuler(this.tempEuler);
      this.avatar.chest.quaternion.copy(this.avatar.restChestQuat).multiply(this.tempQuat);
    }

    if (this.avatar.neck) {
      const neckPitch =
        neckBasePitch + pitchGazeY * 0.12 + sleepDroop * 0.45 - this.smoothTorsoLean * 0.35;
      this.tempEuler.set(
        this.preventHeadLookDown ? Math.min(neckBasePitch, neckPitch) : neckPitch,
        this.smoothGazeX * 0.16 - this.smoothTorsoYaw * 0.35,
        musicGroove * 0.36 + sleepSideTilt * 0.35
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
      // All head motions layer directly on top of headBasePitch; when preventHeadLookDown is enabled,
      // headBasePitch acts as the lowest allowed tilt so characters stay gently looking upward!
      let headPitch =
        headBasePitch +
        pitchGazeY * 0.22 +
        sleepDroop * 0.55 +
        petNod +
        happyNod -
        this.smoothTorsoLean * 0.65;
      if (this.preventHeadLookDown) {
        headPitch = Math.min(headBasePitch - this.smoothTorsoLean * 0.65, headPitch);
      }
      const headMusicRoll = this.avatar.customMusicMotion ? 0 : musicGroove * 1.02;
      this.tempEuler.set(
        headPitch,
        this.smoothGazeX * 0.32 - this.smoothTorsoYaw * 0.35,
        THREE.MathUtils.clamp(petTilt + headMusicRoll + sleepSideTilt, -0.44, 0.44)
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

    const hasDedicatedMouse = Boolean(this.avatar.dedicatedMouseLimb);

    const updateHandTarget = (side: ScreenSide, homePos: THREE.Vector3) => {
      const hand = this.getHandState(side);
      if (!hasDedicatedMouse && side === mouseSide && mouseLocked) {
        hand.targetPos.copy(mouseGrip);
        return;
      }
      if (this.elapsed - hand.lastKeyAt > 1.35) {
        if (!hasDedicatedMouse && side === mouseSide) {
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
    const leftIsMouseGrip = !hasDedicatedMouse && mouseSide === "screenLeft" && mouseLocked;
    const rightIsMouseGrip = !hasDedicatedMouse && mouseSide === "screenRight" && mouseLocked;
    this.stepHand(this.screenLeftHand, dt, handLerp, leftIsMouseGrip, 0);
    this.stepHand(this.screenRightHand, dt, handLerp, rightIsMouseGrip, Math.PI);

    // Update evenly-partitioned 3-zone keyboard hands (for 4-tentacle avatars)
    if (this.avatar.keyboardZoneCount === 3) {
      for (let z = 0; z < 3; z++) {
        const zHand = this.keyboardZoneHands[z];
        if (this.elapsed - zHand.lastKeyAt > 1.35) {
          const zHome = this.desk.getKeyboardZoneHomePosition(z as 0 | 1 | 2);
          zHome.y += pawClear;
          if (state === "SLEEPING") zHome.y -= 0.022;
          zHand.targetPos.copy(zHome);
        }
        this.stepHand(zHand, dt, handLerp, false, z * ((Math.PI * 2) / 3));
      }
    }

    // Track dedicated 3rd-limb mouse position & click bounce smoothly
    this.mouseLimbStrikeTimer = Math.max(0, this.mouseLimbStrikeTimer - dt);
    const mouseClickDip =
      this.mouseLimbStrikeTimer > 0
        ? -Math.sin((this.mouseLimbStrikeTimer / this.mouseLimbStrikeDuration) * Math.PI) * 0.016
        : 0;
    const desiredMouseLimb = mouseGrip.clone();
    desiredMouseLimb.y += mouseClickDip;
    if (state === "SLEEPING") {
      desiredMouseLimb.y -= 0.018;
    }
    if (!this.mouseLimbInitialized) {
      this.smoothMouseLimbPos.copy(desiredMouseLimb);
      this.mouseLimbInitialized = true;
    } else {
      this.smoothMouseLimbPos.lerp(desiredMouseLimb, 1 - Math.exp(-28 * dt));
    }

    // 5. Solve Two-Bone IK (with hands-on-headphones listening pose blend + anti-clipping guard)
    this.avatar.root.updateWorldMatrix(true, true);

    const torsoCenter = new THREE.Vector3(this.avatar.root.position.x, 0.3, this.avatar.root.position.z);
    if (this.avatar.chest) {
      this.avatar.chest.getWorldPosition(torsoCenter);
    }
    const scaleMul = this.avatar.baseScale * this.userScale;
    // Extend body guard upward through head+headphones during listening choreography so raised arms never clip the head!
    const bodyTopY =
      this.listeningBlend > 0.01
        ? Math.max(this.avatar.bellyMaxY, 1.08) + this.offsetY
        : this.avatar.bellyMaxY + this.offsetY;
    const torsoGuard: TorsoGuard = {
      centerX: torsoCenter.x,
      centerZ: torsoCenter.z + this.avatar.torsoCenterOffsetZ * scaleMul,
      radiusX: this.avatar.torsoRadiusX * scaleMul,
      radiusZ: this.avatar.torsoRadiusZ * scaleMul,
      armClearance: this.avatar.armClearance * scaleMul,
      bellyMinY: this.avatar.bellyMinY + this.offsetY,
      bellyMaxY: bodyTopY,
      minElbowY: 0.16,
      maxStretch: this.avatar.maxIkStretch,
    };

    // Compute clip-free live choreography targets for all 6 auto-switching music listening moves!
    const rawListenL = new THREE.Vector3();
    const rawListenR = new THREE.Vector3();
    let poleOffsetYL = -0.06;
    let poleOffsetYR = -0.06;
    let poleOffsetZL = 0.44;
    let poleOffsetZR = 0.44;

    if (this.listeningBlend > 0.005) {
      const earParent = this.avatar.head ?? this.avatar.root;
      const earOff = this.avatar.earOffsetLocal;
      const earWorldL = new THREE.Vector3(-earOff.x, earOff.y, earOff.z).applyMatrix4(
        earParent.matrixWorld
      );
      const earWorldR = new THREE.Vector3(earOff.x, earOff.y, earOff.z).applyMatrix4(
        earParent.matrixWorld
      );
      const cx = torsoGuard.centerX;
      const bodyOutX = torsoGuard.radiusX + torsoGuard.armClearance;
      // Guaranteed front plane safely clear of belly surface + fur + plush paw thickness
      const frontSafeZ = torsoGuard.centerZ + torsoGuard.radiusZ + torsoGuard.armClearance + 0.12;
      const beat = Math.sin(music.beatPhase);
      const beatCos = Math.cos(music.beatPhase);
      const halfBeat = Math.sin(music.beatPhase * 0.5);
      const halfBeatCos = Math.cos(music.beatPhase * 0.5);
      const smoothAmp = 0.55 + this.smoothMusicSwayEnv * 0.55;
      const move: ListeningMove = this.stateMachine.listeningMove;

      if (move === "cheer_wave") {
        // Move 1: Both paws raised high & wide outside the headphones waving smoothly in unison!
        const wave = halfBeat * 0.075 * smoothAmp;
        const bounce = (0.5 + 0.5 * beat) * 0.06 * smoothAmp;
        const cheerZ = Math.max(earWorldL.z + 0.24, frontSafeZ - 0.1);
        rawListenL.set(
          Math.min(earWorldL.x - 0.16, cx - bodyOutX - 0.08) + Math.min(0.03, wave),
          earWorldL.y + 0.16 + bounce,
          cheerZ
        );
        rawListenR.set(
          Math.max(earWorldR.x + 0.16, cx + bodyOutX + 0.08) + Math.max(-0.03, wave),
          earWorldR.y + 0.16 + bounce,
          cheerZ
        );
        poleOffsetYL = -0.14;
        poleOffsetYR = -0.14;
        poleOffsetZL = 0.42;
        poleOffsetZR = 0.42;
      } else if (move === "dj_scratch") {
        // Move 2 (mirror-safe): One paw hovers cleanly beside the headphone cup, the mouse hand scratches over the mouse!
        const scratchX = mouseGrip.x + beat * 0.055 * smoothAmp;
        const scratchY = mouseGrip.y + 0.065 + (0.5 + 0.5 * beatCos) * 0.035;
        const scratchZ = Math.max(frontSafeZ + 0.02, mouseGrip.z + beatCos * 0.045 * smoothAmp);

        if (mouseSide === "screenLeft") {
          rawListenL.set(scratchX, scratchY, scratchZ);
          rawListenR.set(
            Math.max(earWorldR.x + 0.15, cx + bodyOutX + 0.06),
            earWorldR.y + 0.04 + halfBeat * 0.03 * smoothAmp,
            Math.max(earWorldR.z + 0.24, frontSafeZ - 0.08)
          );
          poleOffsetYL = 0.02;
          poleOffsetZL = 0.48;
          poleOffsetYR = -0.1;
          poleOffsetZR = 0.44;
        } else {
          rawListenR.set(scratchX, scratchY, scratchZ);
          rawListenL.set(
            Math.min(earWorldL.x - 0.15, cx - bodyOutX - 0.06),
            earWorldL.y + 0.04 + halfBeat * 0.03 * smoothAmp,
            Math.max(earWorldL.z + 0.24, frontSafeZ - 0.08)
          );
          poleOffsetYR = 0.02;
          poleOffsetZR = 0.48;
          poleOffsetYL = -0.1;
          poleOffsetZL = 0.44;
        }
      } else if (move === "desk_drum") {
        // Move 3: Playful alternating drum bops cleanly above the keyboard and clear of the belly flanks!
        const liftL = (0.5 + 0.5 * beat) * 0.13 * smoothAmp;
        const liftR = (0.5 - 0.5 * beat) * 0.13 * smoothAmp;
        const drumZ = Math.max(frontSafeZ + 0.08, 0.2);
        rawListenL.set(cx - 0.44 + beatCos * 0.03, 0.19 + pawClear + liftL, drumZ + beat * 0.02);
        rawListenR.set(cx + 0.44 - beatCos * 0.03, 0.19 + pawClear + liftR, drumZ - beat * 0.02);
        poleOffsetYL = 0.05;
        poleOffsetYR = 0.05;
        poleOffsetZL = 0.5;
        poleOffsetZR = 0.5;
      } else if (move === "sway_clap") {
        // Move 4: Rhythmic clap cleanly in front of the belly with non-overlapping paw separation!
        const clapPhase = 0.5 + 0.5 * beat;
        const halfGap = THREE.MathUtils.lerp(0.38, 0.18, clapPhase * Math.min(1, smoothAmp));
        const swayY = halfBeat * 0.045 * smoothAmp;
        const clapZ = frontSafeZ + 0.15;
        rawListenL.set(cx - halfGap, 0.36 + swayY, clapZ);
        rawListenR.set(cx + halfGap, 0.36 - swayY, clapZ);
        poleOffsetYL = -0.04;
        poleOffsetYR = -0.04;
        poleOffsetZL = 0.52;
        poleOffsetZR = 0.52;
      } else if (move === "conductor_sway") {
        // Move 5: Graceful music conductor — both paws sweep cleanly outside the torso & forward of the belly!
        const figX = halfBeat * 0.095 * smoothAmp;
        const figY = beat * 0.085 * smoothAmp;
        const condZ = frontSafeZ + 0.13;
        rawListenR.set(
          cx + Math.max(0.42, bodyOutX * 0.88) + Math.max(-0.04, figX),
          0.5 + figY,
          condZ + 0.02 + halfBeatCos * 0.03
        );
        rawListenL.set(
          cx - Math.max(0.44, bodyOutX * 0.9) - Math.max(-0.03, halfBeat * 0.05),
          0.38 + halfBeatCos * 0.075 * smoothAmp,
          condZ
        );
        poleOffsetYL = -0.06;
        poleOffsetYR = -0.06;
        poleOffsetZL = 0.48;
        poleOffsetZR = 0.48;
      } else {
        // Move 6: "side_groovin" — alternating joyful pump-up bounce cleanly outside both flanks!
        const upL = (0.5 + 0.5 * beat) * 0.22 * smoothAmp;
        const upR = (0.5 - 0.5 * beat) * 0.22 * smoothAmp;
        const sideX = Math.max(0.48, bodyOutX + 0.03);
        const sideZ = frontSafeZ + 0.08;
        rawListenL.set(cx - sideX - upL * 0.12, 0.28 + upL, sideZ);
        rawListenR.set(cx + sideX + upR * 0.12, 0.28 + upR, sideZ);
        poleOffsetYL = -0.08;
        poleOffsetYR = -0.08;
        poleOffsetZL = 0.46;
        poleOffsetZR = 0.46;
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
    const deskTargetL = clampHandSafe(this.screenLeftHand.currentPos);
    const finalTargetL =
      this.listeningBlend > 0.005
        ? deskTargetL.clone().lerp(this.smoothListenTargetL, this.listeningBlend)
        : deskTargetL;
    const deskTargetR = clampHandSafe(this.screenRightHand.currentPos);
    const finalTargetR =
      this.listeningBlend > 0.005
        ? deskTargetR.clone().lerp(this.smoothListenTargetR, this.listeningBlend)
        : deskTargetR;

    if (this.avatar.screenLeftArm) {
      const shoulderL = new THREE.Vector3();
      this.avatar.screenLeftArm.upperArm.getWorldPosition(shoulderL);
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

    // 5b. Procedural/soft-body character update hook (e.g. Floating Star Sprite 3-tentacle keyboard+mouse & hover)
    if (this.avatar.updateProcedural) {
      const leftStrike =
        this.screenLeftHand.strikeTimer > 0
          ? Math.sin(
              (this.screenLeftHand.strikeTimer / Math.max(0.04, this.screenLeftHand.strikeDuration)) *
                Math.PI
            )
          : 0;
      const rightStrike =
        this.screenRightHand.strikeTimer > 0
          ? Math.sin(
              (this.screenRightHand.strikeTimer /
                Math.max(0.04, this.screenRightHand.strikeDuration)) *
                Math.PI
            )
          : 0;
      const mouseStrike =
        this.mouseLimbStrikeTimer > 0
          ? Math.sin((this.mouseLimbStrikeTimer / this.mouseLimbStrikeDuration) * Math.PI)
          : 0;
      // During listening choreography, lift the dedicated mouse tentacle smoothly into a rhythmic figure-8 wave!
      const finalMouseTarget = this.smoothMouseLimbPos.clone();
      if (this.listeningBlend > 0.005) {
        const mSign = mouseSide === "screenLeft" ? -1 : 1;
        const mBeat = music.beatPhase;
        const mHalf = music.beatPhase * 0.5;
        const amp = 0.65 + this.smoothMusicSwayEnv * 0.55;
        const listenMouse = new THREE.Vector3(
          mouseGrip.x + mSign * 0.05 + Math.sin(mHalf) * 0.13 * amp,
          mouseGrip.y + 0.25 + (0.5 + 0.5 * Math.sin(mBeat)) * 0.16 * amp,
          mouseGrip.z + Math.cos(mHalf) * 0.06 * amp
        );
        finalMouseTarget.lerp(listenMouse, this.listeningBlend);
      }
      // Compute evenly-spaced 3-zone keyboard limb targets (expressive 4-tentacle musical wave choreography!)
      const zoneStates = ([0, 1, 2] as const).map((zIdx) => {
        const zh = this.keyboardZoneHands[zIdx];
        const zStrike =
          zh.strikeTimer > 0
            ? Math.sin((zh.strikeTimer / Math.max(0.04, zh.strikeDuration)) * Math.PI)
            : 0;
        const zTarget = zh.currentPos.clone();
        if (this.listeningBlend > 0.005) {
          const zHome = this.desk.getKeyboardZoneHomePosition(zIdx);
          const phaseOff = (zIdx + 1) * 0.9;
          const amp = 0.65 + this.smoothMusicSwayEnv * 0.55;
          const dancePos = new THREE.Vector3(
            zHome.x + Math.sin(music.beatPhase * 0.5 + phaseOff) * 0.12 * amp,
            zHome.y +
              0.24 +
              (0.5 + 0.5 * Math.sin(music.beatPhase + phaseOff)) * 0.18 * amp,
            zHome.z + Math.cos(music.beatPhase * 0.5 + phaseOff) * 0.065 * amp
          );
          zTarget.lerp(dancePos, this.listeningBlend);
        }
        return {
          target: zTarget,
          strike: zStrike,
          activity: zh.typingActivity,
        };
      }) as [
        { target: THREE.Vector3; strike: number; activity: number },
        { target: THREE.Vector3; strike: number; activity: number },
        { target: THREE.Vector3; strike: number; activity: number },
      ];

      this.avatar.updateProcedural(dt, {
        state,
        leftTarget: finalTargetL,
        rightTarget: finalTargetR,
        leftStrike,
        rightStrike,
        leftActivity: this.screenLeftHand.typingActivity,
        rightActivity: this.screenRightHand.typingActivity,
        keyboardZones: zoneStates,
        mouseTarget: finalMouseTarget,
        mouseStrike,
        mouseActive: mouseLocked,
        mouseSide,
        musicActive: hasMusicMotion,
        musicLevel: music.level,
        musicBass: music.bass,
        musicBeatPhase: music.beatPhase,
        musicSwayEnv: this.smoothMusicSwayEnv,
        musicGroove,
        typingEnergy: this.typingEnergy,
        typingSpeedNorm: this.typingSpeedNorm,
        gazeX: this.smoothGazeX,
        gazeY: this.smoothGazeY,
        torsoShiftX: this.smoothTorsoShiftX,
        torsoYaw: this.smoothTorsoYaw,
        torsoLean: this.smoothTorsoLean,
        listeningBlend: this.listeningBlend,
        headPitchBaseRad,
        listeningMove: this.stateMachine.listeningMove,
        idleSeconds: this.stateMachine.idleSeconds,
      });
    }

    // 6. Agile, silky traveling S-wave tail animation (phase-integrated + torso-inertia coupled -> lively & zero jitter!)
    const safeDt = Math.min(dt, 0.05);
    const torsoVelX = safeDt > 1e-4 ? (this.smoothTorsoShiftX - this.prevTorsoShiftX) / safeDt : 0;
    const torsoYawVel = safeDt > 1e-4 ? (this.smoothTorsoYaw - this.prevTorsoYaw) / safeDt : 0;
    this.prevTorsoShiftX = this.smoothTorsoShiftX;
    this.prevTorsoYaw = this.smoothTorsoYaw;

    // Smoothly ramp wag frequency & amplitude, then integrate phase continuously so frequency shifts NEVER jump!
    const targetTailRate =
      state === "SLEEPING"
        ? 0.9
        : state === "PETTING"
          ? 5.4
          : state === "LISTENING"
            ? 2.8
            : 1.7 + this.typingSpeedNorm * 2.5 + this.typingEnergy * 0.7;
    const targetTailAmp =
      state === "SLEEPING"
        ? 0.032
        : state === "PETTING"
          ? 0.25
          : state === "LISTENING"
            ? 0.06
            : 0.088 + this.typingEnergy * 0.105 + this.typingSpeedNorm * 0.045;
    const tailBlend = 1 - Math.exp(-4.5 * safeDt);
    this.smoothTailRate = THREE.MathUtils.lerp(this.smoothTailRate, targetTailRate, tailBlend);
    this.smoothTailAmp = THREE.MathUtils.lerp(this.smoothTailAmp, targetTailAmp, tailBlend);
    this.tailWavePhase += safeDt * this.smoothTailRate;

    if (this.avatar.tailBones.length > 0) {
      // Follow-through inertia from torso lean/shift & typing bounce
      const targetInertia = THREE.MathUtils.clamp(
        -this.smoothTorsoYaw * 0.42 - torsoVelX * 0.32 - torsoYawVel * 0.18,
        -0.22,
        0.22
      );
      const targetPitch =
        state === "SLEEPING"
          ? 0.085 + breath * 0.5
          : state === "PETTING"
            ? -0.075
            : typingBob * 1.9 + this.smoothTorsoLean * 0.45 + breath * 0.45;

      const stiffness = 24.0;
      const damping = 8.4;
      this.tailInertiaVel +=
        ((targetInertia - this.tailInertiaPos) * stiffness - this.tailInertiaVel * damping) *
        safeDt;
      this.tailInertiaPos += this.tailInertiaVel * safeDt;
      this.tailPitchVel +=
        ((targetPitch - this.tailPitchPos) * stiffness - this.tailPitchVel * damping) * safeDt;
      this.tailPitchPos += this.tailPitchVel * safeDt;

      // Phase-locked music groove contribution (zero jitter, agile traveling S-wave!)
      const musicTailWeight = hasMusicMotion
        ? (state === "LISTENING" ? 0.24 : 0.16) * this.smoothMusicSwayEnv
        : 0;

      const count = this.avatar.tailBones.length;
      for (let i = 0; i < count; i++) {
        const entry = this.avatar.tailBones[i];
        const frac = count > 1 ? i / (count - 1) : 1;
        // Progressive flexibility: base sways gently while upper cord & plug tip whip gracefully in an S-curve!
        const segWeight = 0.36 + frac * 0.54;
        const lagPhase = this.tailWavePhase - i * 0.78;
        const organicSway =
          (Math.sin(lagPhase) + 0.24 * Math.sin(lagPhase * 0.5 + 0.9)) * this.smoothTailAmp;
        const musicSway =
          musicTailWeight > 0.002
            ? Math.sin(music.beatPhase * 0.5 - 0.45 - i * 0.68) * musicTailWeight
            : 0;
        const musicBounce =
          musicTailWeight > 0.002
            ? Math.cos(music.beatPhase - i * 0.55) * musicTailWeight * 0.32
            : 0;
        const petBob =
          state === "PETTING" ? Math.cos(lagPhase * 1.0) * 0.075 * segWeight : 0;

        const pitchAngle =
          (this.tailPitchPos - this.tailPitchVel * 0.014 * frac) * (0.4 + frac * 0.45) +
          Math.cos(lagPhase * 0.85) * this.smoothTailAmp * 0.34 * segWeight +
          musicBounce * segWeight +
          petBob;
        const swayAngle =
          (organicSway + musicSway) * segWeight +
          (this.tailInertiaPos - this.tailInertiaVel * 0.018 * frac) * (0.35 + frac * 0.45);
        const twistAngle = (organicSway + musicSway) * 0.22 * frac;

        this.tempEuler.set(pitchAngle, twistAngle, swayAngle);
        this.tempQuat.setFromEuler(this.tempEuler);
        entry.bone.quaternion.copy(entry.restQuat).multiply(this.tempQuat);
      }
    }

    // 7. Expressive, clearly visible cat-ear animations (frequent twitches, key-tap bounces, music groove, happy fold & sleep droop)
    if (this.avatar.screenLeftEar || this.avatar.screenRightEar) {
      const earLerp = 1 - Math.exp(-8.5 * safeDt);
      this.smoothEarPet = THREE.MathUtils.lerp(
        this.smoothEarPet,
        state === "PETTING" ? 1 : 0,
        earLerp
      );
      this.smoothEarSleep = THREE.MathUtils.lerp(
        this.smoothEarSleep,
        state === "SLEEPING" ? 1 : 0,
        1 - Math.exp(-3.5 * safeDt)
      );
      this.smoothEarAlert = THREE.MathUtils.lerp(
        this.smoothEarAlert,
        state === "TYPING" || state === "MOUSING" ? 0.55 + this.typingSpeedNorm * 0.45 : 0,
        earLerp
      );
      this.earTapImpulseL = Math.max(0, this.earTapImpulseL - safeDt * 5.2);
      this.earTapImpulseR = Math.max(0, this.earTapImpulseR - safeDt * 5.2);

      // Frequent adorable single-ear flick every 1.8~4.0 seconds when awake
      let twitchL = 0;
      let twitchR = 0;
      if (state === "SLEEPING" || state === "PETTING") {
        this.earTwitchProgress = -1;
      } else if (this.earTwitchProgress >= 0) {
        this.earTwitchProgress += safeDt / 0.38;
        if (this.earTwitchProgress >= 1) {
          this.earTwitchProgress = -1;
        } else {
          const env = Math.sin(this.earTwitchProgress * Math.PI);
          const flick = env * Math.sin(this.earTwitchProgress * Math.PI * 2.0) * 0.34;
          if (this.earTwitchSide === "left") twitchL = flick;
          else twitchR = flick;
        }
      } else {
        this.earTwitchCooldown -= safeDt;
        if (this.earTwitchCooldown <= 0) {
          this.earTwitchProgress = 0;
          this.earTwitchSide = Math.random() < 0.5 ? "left" : "right";
          this.earTwitchCooldown = 1.8 + Math.random() * 2.3;
        }
      }

      const musicEarSway = hasMusicMotion
        ? Math.sin(music.beatPhase * 0.5 - 0.32) * 0.24 * this.smoothMusicSwayEnv
        : 0;
      const musicEarBounce = hasMusicMotion
        ? (0.5 + 0.5 * Math.sin(music.beatPhase)) * 0.14 * this.smoothMusicSwayEnv +
          music.bass * 0.16 * this.smoothMusicSwayEnv
        : 0;
      const petEarWiggle = this.smoothEarPet * Math.sin(this.tailWavePhase * 1.1) * 0.11;
      const idleEarL = Math.sin(this.elapsed * 2.15) * 0.055;
      const idleEarR = Math.sin(this.elapsed * 2.15 + 0.75) * 0.055;

      // screenLeftEar is on -X (outward roll = +Z), screenRightEar is on +X (outward roll = -Z)
      const applyEar = (
        ear: { bone: THREE.Object3D; restQuat: THREE.Quaternion } | null,
        outwardSign: 1 | -1,
        twitch: number,
        tapImpulse: number,
        idleWave: number
      ) => {
        if (!ear) return;
        const tapBounce = Math.sin(tapImpulse * Math.PI) * 0.13;
        const gazeTilt = -outwardSign * this.smoothGazeX * 0.055;
        const outwardFold =
          this.smoothEarPet * 0.34 +
          this.smoothEarSleep * 0.32 -
          this.smoothEarAlert * 0.06 +
          musicEarBounce * 0.8 +
          tapBounce +
          Math.abs(twitch) * 0.6;
        const pitch = THREE.MathUtils.clamp(
          -this.smoothEarPet * 0.16 -
            this.smoothEarSleep * 0.12 +
            this.smoothEarAlert * 0.06 -
            typingBob * 1.8 -
            tapBounce * 0.5 -
            twitch * 0.7,
          -0.28,
          0.22
        );
        const roll = THREE.MathUtils.clamp(
          outwardSign * (outwardFold + idleWave) +
            musicEarSway * 0.75 +
            gazeTilt +
            outwardSign * petEarWiggle * 0.85,
          -0.38,
          0.38
        );
        this.tempEuler.set(pitch, gazeTilt * 0.3, roll);
        this.tempQuat.setFromEuler(this.tempEuler);
        ear.bone.quaternion.copy(ear.restQuat).multiply(this.tempQuat);
      };

      applyEar(this.avatar.screenLeftEar, 1, twitchL, this.earTapImpulseL, idleEarL);
      applyEar(this.avatar.screenRightEar, -1, twitchR, this.earTapImpulseR, idleEarR);
    }

    // 8. Floating Zzz particles when sleeping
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
