import * as THREE from "three";
import type { RiggedAvatar } from "../avatar/SkeletonAdapter";
import type { AudioLevelEvent } from "../types/input";
import type { MusicEffectStyle } from "../types/settings";

interface BloomRingPair {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  bloomInnerMat: THREE.MeshBasicMaterial;
  bloomOuterMat: THREE.MeshBasicMaterial;
  phase: number;
}

interface BloomBarPair {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  angle: number;
}

interface SparkleParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  phase: number;
  seed: number;
  baseAngle: number;
}

interface EarEmitter {
  sideSign: -1 | 1;
  group: THREE.Group;
  ambientGlow: THREE.Sprite;
  ambientMat: THREE.SpriteMaterial;
  rings: BloomRingPair[];
  bars: BloomBarPair[];
  notes: SparkleParticle[];
}

interface BackHaloRig {
  group: THREE.Group;
  auraSprite: THREE.Sprite;
  auraMat: THREE.SpriteMaterial;
  coreRing: BloomRingPair;
  innerRing: BloomRingPair;
  rippleRingA: BloomRingPair;
  rippleRingB: BloomRingPair;
  barSpinner: THREE.Group;
  bars: BloomBarPair[];
  sparkles: SparkleParticle[];
}

function createSoftGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.28, "rgba(255, 255, 255, 0.55)");
  grad.addColorStop(0.62, "rgba(255, 255, 255, 0.18)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHaloGlowRingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  // Soft luminous ring aura peaking around 65% radius so it radiates outward into transparent desktop
  const grad = ctx.createRadialGradient(128, 128, 36, 128, 128, 126);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
  grad.addColorStop(0.42, "rgba(255, 255, 255, 0.16)");
  grad.addColorStop(0.64, "rgba(255, 255, 255, 0.82)");
  grad.addColorStop(0.80, "rgba(255, 255, 255, 0.30)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWhiteGlyphTexture(glyph: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 96, 96);
  ctx.font = '700 54px "Segoe UI Symbol", "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(255,255,255,1.0)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(glyph, 48, 50);
  // Second pass for crisp hot center
  ctx.shadowBlur = 6;
  ctx.fillText(glyph, 48, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Transparent-Safe Volumetric Bloom 3D Music Visualization System:
 * - Mutually exclusive mode switch: ONLY shows either "back_halo" OR "ear_waves" at a time.
 * - Multi-layer additive volumetric bloom (hot inner core + wide soft neon bloom halo + Gaussian aura sprites)
 *   so particles blaze vibrantly without breaking Windows transparent overlay alpha!
 * - Exaggerated animated neon rainbow spectrum anchored around user's chosen musicParticleColor.
 */
export class MusicEarEffect {
  private readonly leftEar: EarEmitter;
  private readonly rightEar: EarEmitter;
  private readonly backHalo: BackHaloRig;
  private readonly disposables: Array<{ dispose(): void }> = [];

  private attachedParent: THREE.Object3D | null = null;
  private enabled = true;
  private style: MusicEffectStyle = "back_halo";
  private sensitivity = 1.0;
  private bloomIntensity = 1.4;
  private rainbowMode = true;

  private baseHSL = { h: 0.52, s: 0.95, l: 0.62 };
  private readonly tempColor = new THREE.Color();

  private elapsed = 0;
  private smoothLevel = 0;
  private smoothBass = 0;
  private smoothTreble = 0;
  private smoothLeft = 0;
  private smoothRight = 0;
  private targetAudio: AudioLevelEvent = {
    level: 0,
    bass: 0,
    treble: 0,
    left: 0,
    right: 0,
    active: false,
  };

  constructor() {
    const softGlowTex = createSoftGlowTexture();
    const haloAuraTex = createHaloGlowRingTexture();
    const noteTexA = createWhiteGlyphTexture("♪");
    const noteTexB = createWhiteGlyphTexture("♫");
    const starTex = createWhiteGlyphTexture("✦");
    this.disposables.push(softGlowTex, haloAuraTex, noteTexA, noteTexB, starTex);

    this.leftEar = this.buildEarEmitter(-1, softGlowTex, noteTexA, noteTexB, starTex);
    this.rightEar = this.buildEarEmitter(1, softGlowTex, noteTexB, noteTexA, starTex);
    this.backHalo = this.buildBackHalo(haloAuraTex, noteTexA, noteTexB, starTex);
    this.setColor("#4CE8FF");
  }

  private createBloomRing(
    radius: number,
    tube: number,
    rotateToYZ: boolean,
    initialPhase = 0
  ): BloomRingPair {
    const group = new THREE.Group();

    const makeLayer = (tMul: number) => {
      const geo = new THREE.TorusGeometry(radius, tube * tMul, 12, 64);
      if (rotateToYZ) geo.rotateY(Math.PI * 0.5);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.disposables.push(geo, mat);
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      return mat;
    };

    const coreMat = makeLayer(1.0);
    const bloomInnerMat = makeLayer(2.4);
    const bloomOuterMat = makeLayer(4.6);

    return { group, coreMat, bloomInnerMat, bloomOuterMat, phase: initialPhase };
  }

  private createBloomBar(
    w: number,
    h: number,
    d: number,
    angle: number
  ): BloomBarPair {
    const group = new THREE.Group();
    const coreGeo = new THREE.BoxGeometry(w, h, d);
    const glowGeo = new THREE.BoxGeometry(w * 2.5, h * 1.18, d * 2.4);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0x4ce8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.disposables.push(coreGeo, glowGeo, coreMat, glowMat);
    group.add(new THREE.Mesh(coreGeo, coreMat));
    group.add(new THREE.Mesh(glowGeo, glowMat));
    return { group, coreMat, glowMat, angle };
  }

  private buildEarEmitter(
    sideSign: -1 | 1,
    softGlowTex: THREE.CanvasTexture,
    texA: THREE.CanvasTexture,
    texB: THREE.CanvasTexture,
    starTex: THREE.CanvasTexture
  ): EarEmitter {
    const group = new THREE.Group();
    group.name = sideSign < 0 ? "MusicEarLeft" : "MusicEarRight";
    group.visible = false;

    const ambientMat = new THREE.SpriteMaterial({
      map: softGlowTex,
      color: 0x4ce8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.disposables.push(ambientMat);
    const ambientGlow = new THREE.Sprite(ambientMat);
    ambientGlow.position.set(sideSign * 0.06, -0.02, 0.01);
    ambientGlow.scale.setScalar(0.45);
    group.add(ambientGlow);

    const rings: BloomRingPair[] = [];
    for (let i = 0; i < 3; i++) {
      const r = this.createBloomRing(0.068, 0.007, true, i / 3);
      group.add(r.group);
      rings.push(r);
    }

    const bars: BloomBarPair[] = [];
    const barCount = 10;
    for (let i = 0; i < barCount; i++) {
      const angle = (i / barCount) * Math.PI * 2;
      const b = this.createBloomBar(0.009, 0.032, 0.009, angle);
      b.group.rotation.x = angle;
      group.add(b.group);
      bars.push(b);
    }

    const glyphPool = [texA, texB, starTex];
    const notes: SparkleParticle[] = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.SpriteMaterial({
        map: glyphPool[i],
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.disposables.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.scale.setScalar(0.095);
      group.add(sprite);
      notes.push({ sprite, mat, phase: i / 3, seed: sideSign * (i + 1), baseAngle: i * 2.1 });
    }

    return { sideSign, group, ambientGlow, ambientMat, rings, bars, notes };
  }

  private buildBackHalo(
    haloAuraTex: THREE.CanvasTexture,
    texA: THREE.CanvasTexture,
    texB: THREE.CanvasTexture,
    starTex: THREE.CanvasTexture
  ): BackHaloRig {
    const group = new THREE.Group();
    group.name = "MusicBackHalo";
    group.visible = false;

    // Large glowing radial Gaussian bloom aura behind the head
    const auraMat = new THREE.SpriteMaterial({
      map: haloAuraTex,
      color: 0x4ce8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.disposables.push(auraMat);
    const auraSprite = new THREE.Sprite(auraMat);
    auraSprite.position.set(0, 0, -0.02);
    auraSprite.scale.setScalar(1.38);
    group.add(auraSprite);

    // Enlarged primary & secondary glowing bloom halo rings!
    const coreRing = this.createBloomRing(0.43, 0.011, false, 0);
    const innerRing = this.createBloomRing(0.365, 0.007, false, 0);
    const rippleRingA = this.createBloomRing(0.44, 0.0085, false, 0.0);
    const rippleRingB = this.createBloomRing(0.44, 0.0085, false, 0.5);
    group.add(coreRing.group, innerRing.group, rippleRingA.group, rippleRingB.group);

    // 32-bar 360° bloom spectrum crown radiating smoothly around the enlarged halo!
    const barSpinner = new THREE.Group();
    group.add(barSpinner);

    const bars: BloomBarPair[] = [];
    const barCount = 32;
    for (let i = 0; i < barCount; i++) {
      const angle = (i / barCount) * Math.PI * 2;
      const b = this.createBloomBar(0.014, 0.044, 0.01, angle);
      b.group.rotation.z = angle - Math.PI * 0.5;
      barSpinner.add(b.group);
      bars.push(b);
    }

    // 8 glowing musical notes & stars orbiting & bursting gently from the halo!
    const glyphPool = [texA, starTex, texB, starTex];
    const sparkles: SparkleParticle[] = [];
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.SpriteMaterial({
        map: glyphPool[i % glyphPool.length],
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.disposables.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.scale.setScalar(0.09);
      group.add(sprite);
      sparkles.push({
        sprite,
        mat,
        phase: i / 8,
        seed: i * 1.7,
        baseAngle: (i / 8) * Math.PI * 2,
      });
    }

    return {
      group,
      auraSprite,
      auraMat,
      coreRing,
      innerRing,
      rippleRingA,
      rippleRingB,
      barSpinner,
      bars,
      sparkles,
    };
  }

  /** Compute pure 100%-saturated vivid neon color (toneMapped=false avoids white washout!) */
  private sampleNeonColor(hueOffset: number, lightnessBoost = 0, out = this.tempColor): THREE.Color {
    if (this.rainbowMode) {
      const h = (this.baseHSL.h + hueOffset + this.elapsed * 0.16) % 1.0;
      const l = THREE.MathUtils.clamp(0.5 + lightnessBoost, 0.42, 0.68);
      return out.setHSL(h < 0 ? h + 1 : h, 1.0, l);
    }
    const h = (this.baseHSL.h + hueOffset * 0.16) % 1.0;
    const s = Math.min(1.0, Math.max(0.92, this.baseHSL.s));
    const l = THREE.MathUtils.clamp(0.48 + lightnessBoost, 0.4, 0.66);
    return out.setHSL(h < 0 ? h + 1 : h, s, l);
  }

  private applyBloomRingColorAndOpacity(
    ring: BloomRingPair,
    hueOffset: number,
    baseAlpha: number
  ): void {
    const bloom = this.bloomIntensity;
    ring.coreMat.color.copy(this.sampleNeonColor(hueOffset, 0.1));
    ring.coreMat.opacity = Math.min(0.95, baseAlpha * 0.9);
    ring.bloomInnerMat.color.copy(this.sampleNeonColor(hueOffset + 0.04, 0.0));
    ring.bloomInnerMat.opacity = Math.min(0.65, baseAlpha * 0.32 * bloom);
    ring.bloomOuterMat.color.copy(this.sampleNeonColor(hueOffset + 0.1, -0.04));
    ring.bloomOuterMat.opacity = Math.min(0.42, baseAlpha * 0.16 * bloom);
  }

  public setColor(hex: string): void {
    const c = new THREE.Color(hex);
    c.getHSL(this.baseHSL);
  }

  public setOptions(
    enabled: boolean,
    style: MusicEffectStyle,
    sensitivity: number,
    bloomIntensity: number,
    rainbowMode: boolean
  ): void {
    this.enabled = enabled;
    this.style = style;
    this.sensitivity = THREE.MathUtils.clamp(sensitivity, 0.3, 2.5);
    this.bloomIntensity = THREE.MathUtils.clamp(bloomIntensity, 0.4, 2.2);
    this.rainbowMode = rainbowMode;

    if (!enabled) {
      this.leftEar.group.visible = false;
      this.rightEar.group.visible = false;
      this.backHalo.group.visible = false;
    }
  }

  public attachToAvatar(avatar: RiggedAvatar): void {
    if (this.attachedParent) {
      this.attachedParent.remove(this.leftEar.group, this.rightEar.group, this.backHalo.group);
    }

    const parent = avatar.head ?? avatar.root;
    this.attachedParent = parent;
    avatar.root.updateWorldMatrix(true, true);

    const ear = avatar.earOffsetLocal;
    const worldScale = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    parent.getWorldScale(worldScale);
    parent.getWorldQuaternion(worldQuat);

    const invScale = 1 / Math.max(0.01, worldScale.x);
    const invQuat = worldQuat.clone().invert();

    this.leftEar.group.position.set(-ear.x, ear.y, ear.z);
    this.rightEar.group.position.set(ear.x, ear.y, ear.z);
    this.leftEar.group.scale.setScalar(invScale);
    this.rightEar.group.scale.setScalar(invScale);
    this.leftEar.group.quaternion.copy(invQuat);
    this.rightEar.group.quaternion.copy(invQuat);

    // Center the enlarged blooming halo squarely behind the character's head
    const backOffsetLocal = new THREE.Vector3(0, 0.01, -0.25)
      .applyQuaternion(invQuat)
      .multiplyScalar(invScale);
    this.backHalo.group.position.set(
      backOffsetLocal.x,
      ear.y + backOffsetLocal.y,
      ear.z + backOffsetLocal.z
    );
    this.backHalo.group.scale.setScalar(invScale);
    this.backHalo.group.quaternion.copy(invQuat);

    parent.add(this.leftEar.group, this.rightEar.group, this.backHalo.group);
  }

  public onAudioLevel(ev: AudioLevelEvent): void {
    this.targetAudio = ev;
  }

  public getCurrentEnergy(): { level: number; bass: number; active: boolean } {
    return {
      level: this.smoothLevel,
      bass: this.smoothBass,
      active: this.enabled && (this.smoothLevel > 0.02 || this.smoothBass > 0.02),
    };
  }

  public update(dt: number): void {
    this.elapsed += dt;

    const gain = this.enabled ? this.sensitivity : 0;
    const targetL = THREE.MathUtils.clamp(this.targetAudio.left * gain, 0, 1);
    const targetR = THREE.MathUtils.clamp(this.targetAudio.right * gain, 0, 1);
    const targetLevel = THREE.MathUtils.clamp(this.targetAudio.level * gain, 0, 1);
    const targetBass = THREE.MathUtils.clamp(this.targetAudio.bass * gain, 0, 1);
    const targetTreble = THREE.MathUtils.clamp(this.targetAudio.treble * gain, 0, 1);

    const attack = 1 - Math.exp(-22 * dt);
    const release = 1 - Math.exp(-7 * dt);
    const blend = (cur: number, tgt: number) => cur + (tgt - cur) * (tgt > cur ? attack : release);

    this.smoothLevel = blend(this.smoothLevel, targetLevel);
    this.smoothBass = blend(this.smoothBass, targetBass);
    this.smoothTreble = blend(this.smoothTreble, targetTreble);
    this.smoothLeft = blend(this.smoothLeft, targetL);
    this.smoothRight = blend(this.smoothRight, targetR);

    const active = this.enabled && (this.smoothLevel > 0.015 || this.smoothBass > 0.015);
    const showEars = active && this.style === "ear_waves";
    const showHalo = active && this.style === "back_halo";

    this.leftEar.group.visible = showEars;
    this.rightEar.group.visible = showEars;
    this.backHalo.group.visible = showHalo;

    if (showEars) {
      this.updateEmitter(this.leftEar, this.smoothRight, dt);
      this.updateEmitter(this.rightEar, this.smoothLeft, dt);
    } else if (showHalo) {
      this.updateBackHalo(dt);
    }
  }

  private updateEmitter(emitter: EarEmitter, channelLevel: number, dt: number): void {
    const s = emitter.sideSign;
    const energy = Math.max(channelLevel, this.smoothLevel * 0.78);
    const bass = this.smoothBass;
    const treble = this.smoothTreble;
    const bloom = this.bloomIntensity;

    // Soft bloom glow behind ear waves
    emitter.ambientMat.color.copy(this.sampleNeonColor(s * 0.08, 0.06));
    emitter.ambientMat.opacity = Math.min(0.68, (0.16 + energy * 0.42) * bloom);
    emitter.ambientGlow.scale.setScalar(0.36 + bass * 0.24);

    // 3 blooming concentric acoustic rings
    const ringSpeed = 0.85 + bass * 1.45;
    for (let i = 0; i < emitter.rings.length; i++) {
      const r = emitter.rings[i];
      r.phase = (r.phase + dt * ringSpeed) % 1;
      const p = r.phase;
      const jitter = Math.sin(this.elapsed * 42 + p * 12) * 0.005 * (0.3 + treble);
      r.group.position.set(s * (0.02 + p * (0.16 + bass * 0.1)), -0.02 + jitter, 0);
      const radiusScale = 0.8 + p * (1.35 + bass * 0.95);
      r.group.scale.set(1, radiusScale, radiusScale);
      const alpha = Math.sin(p * Math.PI) * Math.min(1.0, 0.35 + energy * 0.85);
      this.applyBloomRingColorAndOpacity(r, i * 0.18 + s * 0.05, alpha);
    }

    // 10 bloom radial EQ bars
    const barRadius = 0.095 + bass * 0.018;
    for (let i = 0; i < emitter.bars.length; i++) {
      const b = emitter.bars[i];
      const wave =
        0.5 + 0.5 * Math.sin(this.elapsed * (11 + (i % 3) * 4) + i * 1.15 + s * 0.8);
      const amp =
        Math.min(1, energy * 0.7 + (i % 2 === 0 ? bass : treble) * 0.6) * (0.35 + wave * 0.65);
      const len = 0.45 + amp * 2.25;
      const rDist = barRadius + len * 0.014;
      b.group.position.set(
        s * (0.028 + amp * 0.022),
        -0.02 + Math.cos(b.angle) * rDist,
        Math.sin(b.angle) * rDist
      );
      b.group.scale.set(1, len, 1);

      const hueOff = (i / emitter.bars.length) * 0.75;
      b.coreMat.color.copy(this.sampleNeonColor(hueOff, 0.1));
      b.coreMat.opacity = Math.min(0.95, 0.35 + amp * 0.75);
      b.glowMat.color.copy(this.sampleNeonColor(hueOff + 0.05, -0.02));
      b.glowMat.opacity = Math.min(0.58, (0.16 + amp * 0.38) * bloom);
    }

    // Vibrant glowing notes & sparkles
    for (let i = 0; i < emitter.notes.length; i++) {
      const n = emitter.notes[i];
      n.phase = (n.phase + dt * (0.48 + energy * 0.55)) % 1;
      const p = n.phase;
      n.sprite.position.set(
        s * (0.1 + p * 0.19 + Math.sin(p * Math.PI * 2 + n.seed) * 0.022),
        -0.07 + p * 0.2,
        0.03 + Math.cos(p * Math.PI * 2) * 0.02
      );
      const noteAlpha =
        energy > 0.14 ? Math.sin(p * Math.PI) * Math.min(1, (energy - 0.1) * 1.6) : 0;
      n.mat.color.copy(this.sampleNeonColor(i * 0.28 + 0.1, 0.14));
      n.mat.opacity = Math.min(1.0, noteAlpha * (0.85 + bloom * 0.25));
      n.sprite.scale.setScalar(0.08 + bass * 0.038);
    }
  }

  private updateBackHalo(dt: number): void {
    const h = this.backHalo;
    const level = this.smoothLevel;
    const bass = this.smoothBass;
    const treble = this.smoothTreble;
    const bloom = this.bloomIntensity;

    // 1. Wide luminous radial Gaussian bloom aura pulsing behind the plush head
    const auraScale = 1.24 + bass * 0.32 + level * 0.14;
    h.auraSprite.scale.setScalar(auraScale);
    h.auraMat.color.copy(this.sampleNeonColor(0.04, 0.04));
    h.auraMat.opacity = Math.min(0.85, (0.24 + level * 0.42 + bass * 0.26) * bloom);

    // 2. Enlarged primary & inner bloom rings pulsing strongly to bass
    const coreScale = 0.96 + bass * 0.18 + level * 0.07;
    h.coreRing.group.scale.setScalar(coreScale);
    this.applyBloomRingColorAndOpacity(
      h.coreRing,
      0.0,
      Math.min(1.0, 0.42 + level * 0.55 + bass * 0.35)
    );

    const innerScale = 0.94 + level * 0.13 + Math.sin(this.elapsed * 9.0) * 0.025 * treble;
    h.innerRing.group.scale.setScalar(innerScale);
    this.applyBloomRingColorAndOpacity(
      h.innerRing,
      0.24,
      Math.min(0.92, 0.32 + level * 0.5 + treble * 0.25)
    );

    // 3. Dual staggered outer beat ripple waves
    for (const [idx, rip] of [h.rippleRingA, h.rippleRingB].entries()) {
      rip.phase = (rip.phase + dt * (0.58 + bass * 1.2)) % 1;
      const rp = rip.phase;
      const rScale = 0.98 + rp * (0.42 + bass * 0.28);
      rip.group.scale.setScalar(rScale);
      const rAlpha = Math.sin(rp * Math.PI) * Math.min(0.9, 0.25 + bass * 0.72);
      this.applyBloomRingColorAndOpacity(rip, idx * 0.36 + 0.12, rAlpha);
    }

    // 4. 32 vibrant glowing rainbow spectrum bars dancing 360° around the enlarged halo!
    h.barSpinner.rotation.z += dt * (0.34 + level * 0.52);
    const baseR = 0.445 * coreScale;
    for (let i = 0; i < h.bars.length; i++) {
      const bar = h.bars[i];
      const symPhase = Math.abs(Math.sin(bar.angle * 3.0 + this.elapsed * 4.8));
      const fineRipple = 0.5 + 0.5 * Math.sin(bar.angle * 7.0 - this.elapsed * 13.0);
      const bandEnergy =
        i % 2 === 0 ? bass * 0.78 + level * 0.42 : treble * 0.74 + level * 0.45;
      const amp = Math.min(1.0, bandEnergy * (0.42 + 0.45 * symPhase + 0.28 * fineRipple));
      const lenScale = 0.52 + amp * 2.75;
      const rPos = baseR + lenScale * 0.022;
      bar.group.position.set(Math.cos(bar.angle) * rPos, Math.sin(bar.angle) * rPos, 0);
      bar.group.scale.set(1, lenScale, 1);

      // Rich full-circle rainbow sweep around the 32 bars
      const hueOff = i / h.bars.length;
      bar.coreMat.color.copy(this.sampleNeonColor(hueOff, 0.1));
      bar.coreMat.opacity = Math.min(0.95, 0.4 + amp * 0.75);
      bar.glowMat.color.copy(this.sampleNeonColor(hueOff + 0.04, -0.02));
      bar.glowMat.opacity = Math.min(0.6, (0.18 + amp * 0.4) * bloom);
    }

    // 5. 8 glowing musical notes & stars radiating around the enlarged halo
    for (let i = 0; i < h.sparkles.length; i++) {
      const sp = h.sparkles[i];
      sp.phase = (sp.phase + dt * (0.38 + level * 0.48)) % 1;
      const p = sp.phase;
      const ang = sp.baseAngle + this.elapsed * 0.42 + Math.sin(p * Math.PI * 2 + sp.seed) * 0.12;
      const r = 0.46 + p * (0.28 + bass * 0.14);
      sp.sprite.position.set(Math.cos(ang) * r, Math.sin(ang) * r, 0.04);
      const alpha =
        level > 0.14 ? Math.sin(p * Math.PI) * Math.min(1.0, (level - 0.08) * 1.65) : 0;
      sp.mat.color.copy(this.sampleNeonColor(i / h.sparkles.length + 0.15, 0.18));
      sp.mat.opacity = Math.min(1.0, alpha * (0.85 + bloom * 0.25));
      sp.sprite.scale.setScalar(0.078 + bass * 0.04);
    }
  }

  public dispose(): void {
    if (this.attachedParent) {
      this.attachedParent.remove(this.leftEar.group, this.rightEar.group, this.backHalo.group);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
