import * as THREE from "three";
import type { RiggedAvatar } from "../avatar/SkeletonAdapter";
import type { AudioLevelEvent } from "../types/input";
import type { MusicEffectStyle } from "../types/settings";

export interface MusicEnergySnapshot {
  level: number;
  bass: number;
  treble: number;
  active: boolean;
  /** Estimated music tempo in beats per second (Hz), clamped to [0.9, 3.4] (~54-204 BPM) */
  beatHz: number;
  /** Continuous phase in radians advancing locked to the detected beat tempo */
  beatPhase: number;
  /** Decaying [0..1] onset punch triggered on rhythmic hits */
  beatPulse: number;
}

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

interface WaveRingLayer {
  mat: THREE.MeshBasicMaterial;
  uniforms: {
    uTime: { value: number };
    uWaveAmp: { value: number };
    uWaveFreqA: { value: number };
    uWaveFreqB: { value: number };
    uWaveSpeed: { value: number };
    uPhase: { value: number };
  };
}

interface WaveBloomRing {
  group: THREE.Group;
  core: WaveRingLayer;
  bloomInner: WaveRingLayer;
  bloomOuter: WaveRingLayer;
  phase: number;
}

interface BackHaloRig {
  group: THREE.Group;
  auraSprite: THREE.Sprite;
  auraMat: THREE.SpriteMaterial;
  ringInner: WaveBloomRing;
  ringMid: WaveBloomRing;
  ringOuter: WaveBloomRing;
  shockwave: BloomRingPair;
}

interface FloatingBodyNote {
  active: boolean;
  group: THREE.Group;
  glyphSprite: THREE.Sprite;
  glyphMat: THREE.SpriteMaterial;
  glowSprite: THREE.Sprite;
  glowMat: THREE.SpriteMaterial;
  age: number;
  life: number;
  startPos: THREE.Vector3;
  riseSpeed: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  baseScale: number;
  hueOffset: number;
  rotAmp: number;
}

interface BodyNotesRig {
  group: THREE.Group;
  pool: FloatingBodyNote[];
  spawnCarry: number;
  prevBass: number;
  noteTextures: THREE.CanvasTexture[];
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
  private readonly bodyNotes: BodyNotesRig;
  private readonly disposables: Array<{ dispose(): void }> = [];

  private attachedParent: THREE.Object3D | null = null;
  private attachedRoot: THREE.Object3D | null = null;
  private baseHeadInvScale = 1.0;
  private baseRootInvScale = 1.0;
  private enabled = true;
  private style: MusicEffectStyle = "back_halo";
  /** Controls particle intensity, vibration vigor & brightness only */
  private sensitivity = 1.0;
  /** Dedicated spatial area multiplier for the particle region */
  private effectScale = 1.0;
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

  // Real-time smooth tempo tracker (onset + median IBI, strictly continuous phase with zero jumps)
  private fastEnergyEnv = 0;
  private slowEnergyEnv = 0;
  private prevOnsetFlux = 0;
  private sinceLastBeat = 0;
  private beatIntervals: number[] = [];
  private targetBeatHz = 1.45;
  private estimatedBeatHz = 1.45;
  private beatPhase = 0;
  private beatPulse = 0;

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
    const noteTexC = createWhiteGlyphTexture("♬");
    const noteTexD = createWhiteGlyphTexture("♩");
    const starTex = createWhiteGlyphTexture("✦");
    this.disposables.push(
      softGlowTex,
      haloAuraTex,
      noteTexA,
      noteTexB,
      noteTexC,
      noteTexD,
      starTex
    );

    this.leftEar = this.buildEarEmitter(-1, softGlowTex, noteTexA, noteTexB, starTex);
    this.rightEar = this.buildEarEmitter(1, softGlowTex, noteTexB, noteTexA, starTex);
    this.backHalo = this.buildBackHalo(haloAuraTex);
    this.bodyNotes = this.buildBodyNotes(softGlowTex, [noteTexA, noteTexB, noteTexC, noteTexD, starTex]);
    this.setColor("#4CE8FF");
  }

  /**
   * Builds a 96-segment liquid-light audio wave ring with 3 stacked Bloom layers.
   * Vertex shader deforms the ring radially and slightly in Z with traveling dual-harmonic waves
   * so the ring visibly vibrates like a resonant sound wave!
   */
  private createWaveBloomRing(
    radius: number,
    tube: number,
    freqA: number,
    freqB: number,
    speed: number,
    phaseOffset: number
  ): WaveBloomRing {
    const group = new THREE.Group();

    const makeWaveLayer = (tMul: number, keyTag: string): WaveRingLayer => {
      const geo = new THREE.TorusGeometry(radius, tube * tMul, 14, 96);
      const uniforms = {
        uTime: { value: 0 },
        uWaveAmp: { value: 0 },
        uWaveFreqA: { value: freqA },
        uWaveFreqB: { value: freqB },
        uWaveSpeed: { value: speed },
        uPhase: { value: phaseOffset },
      };
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uniforms.uTime;
        shader.uniforms.uWaveAmp = uniforms.uWaveAmp;
        shader.uniforms.uWaveFreqA = uniforms.uWaveFreqA;
        shader.uniforms.uWaveFreqB = uniforms.uWaveFreqB;
        shader.uniforms.uWaveSpeed = uniforms.uWaveSpeed;
        shader.uniforms.uPhase = uniforms.uPhase;

        shader.vertexShader = shader.vertexShader
          .replace(
            "#include <common>",
            `#include <common>
            uniform float uTime;
            uniform float uWaveAmp;
            uniform float uWaveFreqA;
            uniform float uWaveFreqB;
            uniform float uWaveSpeed;
            uniform float uPhase;`
          )
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            float ringAng = atan(position.y, position.x);
            float w1 = sin(ringAng * uWaveFreqA + uTime * uWaveSpeed + uPhase);
            float w2 = cos(ringAng * uWaveFreqB - uTime * (uWaveSpeed * 1.35) - uPhase * 0.7);
            float radialWave = (w1 * 0.62 + w2 * 0.38) * uWaveAmp;
            vec2 radialDir = normalize(position.xy + vec2(1e-5, 0.0));
            transformed.xy += radialDir * radialWave;
            transformed.z += (w1 - w2) * uWaveAmp * 0.45;`
          );
      };
      mat.customProgramCacheKey = () => `music_wave_ring_${keyTag}`;
      this.disposables.push(geo, mat);
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      return { mat, uniforms };
    };

    const core = makeWaveLayer(1.0, "core");
    const bloomInner = makeWaveLayer(2.5, "mid");
    const bloomOuter = makeWaveLayer(5.2, "outer");

    return { group, core, bloomInner, bloomOuter, phase: phaseOffset };
  }

  private applyWaveRingStyle(
    ring: WaveBloomRing,
    hueOffset: number,
    baseAlpha: number,
    waveAmp: number
  ): void {
    const bloom = this.bloomIntensity;
    const layers = [ring.core, ring.bloomInner, ring.bloomOuter];
    for (const l of layers) {
      l.uniforms.uTime.value = this.elapsed;
      l.uniforms.uWaveAmp.value = waveAmp;
    }

    ring.core.mat.color.copy(this.sampleNeonColor(hueOffset, 0.14));
    ring.core.mat.opacity = Math.min(0.98, baseAlpha * 0.96);

    ring.bloomInner.mat.color.copy(this.sampleNeonColor(hueOffset + 0.04, 0.0));
    ring.bloomInner.mat.opacity = Math.min(0.72, baseAlpha * 0.36 * bloom);

    ring.bloomOuter.mat.color.copy(this.sampleNeonColor(hueOffset + 0.1, -0.04));
    ring.bloomOuter.mat.opacity = Math.min(0.46, baseAlpha * 0.18 * bloom);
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

  private buildBackHalo(haloAuraTex: THREE.CanvasTexture): BackHaloRig {
    const group = new THREE.Group();
    group.name = "MusicBackHalo";
    group.visible = false;

    // Wide dreamy radial Gaussian Bloom aura behind the 3 nested rings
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
    auraSprite.position.set(0, 0, -0.04);
    auraSprite.scale.setScalar(1.55);
    group.add(auraSprite);

    // Three nested liquid-light vibrating audio rings (no spiky equalizer bars!)
    const ringInner = this.createWaveBloomRing(0.37, 0.0085, 3.0, 5.0, 5.4, 0.0);
    const ringMid = this.createWaveBloomRing(0.455, 0.0105, 4.0, 7.0, -4.6, 2.1);
    const ringOuter = this.createWaveBloomRing(0.54, 0.008, 6.0, 9.0, 6.2, 4.2);

    // Subtle expanding outer beat shockwave ripple echoing out from Ring 3
    const shockwave = this.createBloomRing(0.54, 0.0065, false, 0.0);

    group.add(ringInner.group, ringMid.group, ringOuter.group, shockwave.group);

    return {
      group,
      auraSprite,
      auraMat,
      ringInner,
      ringMid,
      ringOuter,
      shockwave,
    };
  }

  private buildBodyNotes(
    softGlowTex: THREE.CanvasTexture,
    noteTextures: THREE.CanvasTexture[]
  ): BodyNotesRig {
    const group = new THREE.Group();
    group.name = "MusicBodyNotes";
    group.visible = false;

    const pool: FloatingBodyNote[] = [];
    const poolSize = 26;
    for (let i = 0; i < poolSize; i++) {
      const noteGroup = new THREE.Group();
      noteGroup.visible = false;

      const glowMat = new THREE.SpriteMaterial({
        map: softGlowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const glowSprite = new THREE.Sprite(glowMat);
      glowSprite.scale.setScalar(0.24);
      noteGroup.add(glowSprite);

      const glyphMat = new THREE.SpriteMaterial({
        map: noteTextures[i % noteTextures.length],
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const glyphSprite = new THREE.Sprite(glyphMat);
      glyphSprite.scale.setScalar(0.115);
      glyphSprite.position.z = 0.01;
      noteGroup.add(glyphSprite);

      this.disposables.push(glowMat, glyphMat);
      group.add(noteGroup);

      pool.push({
        active: false,
        group: noteGroup,
        glyphSprite,
        glyphMat,
        glowSprite,
        glowMat,
        age: 0,
        life: 1.6,
        startPos: new THREE.Vector3(),
        riseSpeed: 0.48,
        swayAmp: 0.07,
        swayFreq: 3.2,
        phase: 0,
        baseScale: 0.11,
        hueOffset: 0,
        rotAmp: 0.22,
      });
    }

    return {
      group,
      pool,
      spawnCarry: 0,
      prevBass: 0,
      noteTextures,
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

  private applyEffectScale(): void {
    const headScale = this.baseHeadInvScale * this.effectScale;
    const rootScale = this.baseRootInvScale * this.effectScale;
    this.leftEar.group.scale.setScalar(headScale);
    this.rightEar.group.scale.setScalar(headScale);
    this.backHalo.group.scale.setScalar(headScale);
    this.bodyNotes.group.scale.setScalar(rootScale);
  }

  public setOptions(
    enabled: boolean,
    style: MusicEffectStyle,
    sensitivity: number,
    effectScale: number,
    bloomIntensity: number,
    rainbowMode: boolean
  ): void {
    this.enabled = enabled;
    this.style = style;
    this.sensitivity = THREE.MathUtils.clamp(sensitivity, 0.3, 2.5);
    this.effectScale = THREE.MathUtils.clamp(effectScale, 0.6, 1.6);
    this.bloomIntensity = THREE.MathUtils.clamp(bloomIntensity, 0.4, 2.2);
    this.rainbowMode = rainbowMode;
    this.applyEffectScale();

    if (!enabled) {
      this.leftEar.group.visible = false;
      this.rightEar.group.visible = false;
      this.backHalo.group.visible = false;
      this.bodyNotes.group.visible = false;
    }
  }

  public attachToAvatar(avatar: RiggedAvatar): void {
    if (this.attachedParent) {
      this.attachedParent.remove(this.leftEar.group, this.rightEar.group, this.backHalo.group);
    }
    if (this.attachedRoot) {
      this.attachedRoot.remove(this.bodyNotes.group);
    }

    const parent = avatar.head ?? avatar.root;
    this.attachedParent = parent;
    this.attachedRoot = avatar.root;
    avatar.root.updateWorldMatrix(true, true);

    const ear = avatar.earOffsetLocal;
    const worldScale = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    parent.getWorldScale(worldScale);
    parent.getWorldQuaternion(worldQuat);

    const invScale = 1 / Math.max(0.01, worldScale.x);
    const invQuat = worldQuat.clone().invert();
    this.baseHeadInvScale = invScale;

    this.leftEar.group.position.set(-ear.x, ear.y, ear.z);
    this.rightEar.group.position.set(ear.x, ear.y, ear.z);
    this.leftEar.group.quaternion.copy(invQuat);
    this.rightEar.group.quaternion.copy(invQuat);

    // Center the 3 nested liquid-wave rings squarely behind the character's head
    const backOffsetLocal = new THREE.Vector3(0, 0.01, -0.25)
      .applyQuaternion(invQuat)
      .multiplyScalar(invScale);
    this.backHalo.group.position.set(
      backOffsetLocal.x,
      ear.y + backOffsetLocal.y,
      ear.z + backOffsetLocal.z
    );
    this.backHalo.group.quaternion.copy(invQuat);

    parent.add(this.leftEar.group, this.rightEar.group, this.backHalo.group);

    // Attach body-surrounding colorful floating notes centered around torso so effectScale expands symmetrically!
    const rootScale = new THREE.Vector3();
    avatar.root.getWorldScale(rootScale);
    this.baseRootInvScale = 1 / Math.max(0.01, rootScale.x);
    this.bodyNotes.group.position.set(0, 0.38 * this.baseRootInvScale, 0);
    avatar.root.add(this.bodyNotes.group);

    this.applyEffectScale();
  }

  public onAudioLevel(ev: AudioLevelEvent): void {
    this.targetAudio = ev;
  }

  public getCurrentEnergy(): MusicEnergySnapshot {
    return {
      level: this.smoothLevel,
      bass: this.smoothBass,
      treble: this.smoothTreble,
      active: this.enabled && (this.smoothLevel > 0.02 || this.smoothBass > 0.02),
      beatHz: this.estimatedBeatHz,
      beatPhase: this.beatPhase,
      beatPulse: this.beatPulse,
    };
  }

  public update(dt: number): void {
    this.elapsed += dt;

    // Keep raw audio normalized in [0, 1] for geometry bounds; sensitivity controls intensity & vigor cleanly!
    const targetL = THREE.MathUtils.clamp(this.targetAudio.left, 0, 1);
    const targetR = THREE.MathUtils.clamp(this.targetAudio.right, 0, 1);
    const targetLevel = THREE.MathUtils.clamp(this.targetAudio.level, 0, 1);
    const targetBass = THREE.MathUtils.clamp(this.targetAudio.bass, 0, 1);
    const targetTreble = THREE.MathUtils.clamp(this.targetAudio.treble, 0, 1);

    const attack = 1 - Math.exp(-22 * dt);
    const release = 1 - Math.exp(-7 * dt);
    const blend = (cur: number, tgt: number) => cur + (tgt - cur) * (tgt > cur ? attack : release);

    this.smoothLevel = blend(this.smoothLevel, targetLevel);
    this.smoothBass = blend(this.smoothBass, targetBass);
    this.smoothTreble = blend(this.smoothTreble, targetTreble);
    this.smoothLeft = blend(this.smoothLeft, targetL);
    this.smoothRight = blend(this.smoothRight, targetR);

    const active = this.enabled && (this.smoothLevel > 0.015 || this.smoothBass > 0.015);

    // Real-time smooth tempo estimation (strictly monotonic phase — zero phase jumps or stutter!)
    const instantRhythm = targetBass * 0.72 + targetLevel * 0.28;
    this.fastEnergyEnv += (instantRhythm - this.fastEnergyEnv) * (1 - Math.exp(-16 * dt));
    this.slowEnergyEnv += (instantRhythm - this.slowEnergyEnv) * (1 - Math.exp(-2.2 * dt));
    const onsetFlux = this.fastEnergyEnv - this.slowEnergyEnv;

    if (active) {
      this.sinceLastBeat += dt;
      this.beatPulse = Math.max(0, this.beatPulse - dt * 3.2);

      const threshold = 0.04 + this.slowEnergyEnv * 0.16;
      if (
        onsetFlux > threshold &&
        this.fastEnergyEnv > 0.13 &&
        onsetFlux >= this.prevOnsetFlux &&
        this.sinceLastBeat >= 0.32
      ) {
        const ibi = this.sinceLastBeat;
        this.sinceLastBeat = 0;
        this.beatPulse = Math.min(1.0, Math.max(this.beatPulse, 0.4 + targetBass * 0.5));

        if (ibi <= 1.5) {
          // Fold half/double-time into natural head-sway beat range [0.42s, 1.05s] (~57–143 BPM)
          let folded = ibi;
          while (folded < 0.42) folded *= 2;
          while (folded > 1.05) folded *= 0.5;
          this.beatIntervals.push(folded);
          if (this.beatIntervals.length > 9) {
            this.beatIntervals.shift();
          }
          const sorted = [...this.beatIntervals].sort((a, b) => a - b);
          const medianIbi = sorted[Math.floor(sorted.length / 2)];
          const instHz = THREE.MathUtils.clamp(1 / medianIbi, 0.95, 2.38);
          this.targetBeatHz = THREE.MathUtils.lerp(this.targetBeatHz, instHz, 0.22);
        }
      } else if (this.sinceLastBeat > 1.8) {
        // Fallback for smooth/ambient passages without crisp percussive onsets
        const energyTempoHz = THREE.MathUtils.clamp(
          1.05 + this.smoothLevel * 0.55 + this.smoothTreble * 0.4,
          0.95,
          2.0
        );
        this.targetBeatHz = THREE.MathUtils.lerp(
          this.targetBeatHz,
          energyTempoHz,
          1 - Math.exp(-1.0 * dt)
        );
      }

      // Smoothly glide estimatedBeatHz toward targetBeatHz and advance phase monotonically
      this.estimatedBeatHz = THREE.MathUtils.lerp(
        this.estimatedBeatHz,
        this.targetBeatHz,
        1 - Math.exp(-1.6 * dt)
      );
      this.beatPhase += dt * Math.PI * 2 * this.estimatedBeatHz;
    } else {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 4.0);
      this.sinceLastBeat = Math.min(2.0, this.sinceLastBeat + dt);
    }
    this.prevOnsetFlux = onsetFlux;

    const showEars = active && this.style === "ear_waves";
    const showHalo = active && this.style === "back_halo";
    const showBodyNotes = this.enabled && this.style === "body_notes";

    this.leftEar.group.visible = showEars;
    this.rightEar.group.visible = showEars;
    this.backHalo.group.visible = showHalo;

    if (showEars) {
      this.updateEmitter(this.leftEar, this.smoothRight, dt);
      this.updateEmitter(this.rightEar, this.smoothLeft, dt);
    } else if (showHalo) {
      this.updateBackHalo(dt);
    }

    if (showBodyNotes) {
      this.updateBodyNotes(dt, active);
    } else {
      this.bodyNotes.group.visible = false;
    }
  }

  private updateEmitter(emitter: EarEmitter, channelLevel: number, dt: number): void {
    const s = emitter.sideSign;
    const energy = Math.max(channelLevel, this.smoothLevel * 0.78);
    const bass = this.smoothBass;
    const treble = this.smoothTreble;
    // sensitivity drives intensity/brightness/vigor ONLY; spatial reach is controlled by effectScale!
    const sens = this.sensitivity;
    const intensity = Math.min(1.8, energy * sens);
    const bloom = this.bloomIntensity;

    emitter.ambientMat.color.copy(this.sampleNeonColor(s * 0.08, 0.06));
    emitter.ambientMat.opacity = Math.min(0.75, (0.14 + intensity * 0.42) * bloom);
    emitter.ambientGlow.scale.setScalar(0.36 + bass * 0.14);

    // 3 blooming concentric acoustic rings (fixed spatial envelope, intensity scales brightness & jitter)
    const ringSpeed = 0.9 + bass * 1.1;
    for (let i = 0; i < emitter.rings.length; i++) {
      const r = emitter.rings[i];
      r.phase = (r.phase + dt * ringSpeed) % 1;
      const p = r.phase;
      const jitter = Math.sin(this.elapsed * 42 + p * 12) * 0.0045 * (0.3 + treble * sens);
      r.group.position.set(s * (0.02 + p * 0.2), -0.02 + jitter, 0);
      const radiusScale = 0.8 + p * 1.45;
      r.group.scale.set(1, radiusScale, radiusScale);
      const alpha = Math.sin(p * Math.PI) * Math.min(1.0, 0.28 + intensity * 0.82);
      this.applyBloomRingColorAndOpacity(r, i * 0.18 + s * 0.05, alpha);
    }

    // 10 bloom radial EQ bars (bounded bar length, sensitivity amplifies brightness & responsiveness)
    const barRadius = 0.095 + bass * 0.012;
    for (let i = 0; i < emitter.bars.length; i++) {
      const b = emitter.bars[i];
      const wave =
        0.5 + 0.5 * Math.sin(this.elapsed * (11 + (i % 3) * 4) + i * 1.15 + s * 0.8);
      const rawBand = energy * 0.65 + (i % 2 === 0 ? bass : treble) * 0.55;
      const ampLen = Math.min(1.0, rawBand * (0.35 + wave * 0.65));
      const ampBright = Math.min(1.25, rawBand * sens * (0.4 + wave * 0.6));
      const len = 0.45 + ampLen * 1.85;
      const rDist = barRadius + len * 0.013;
      b.group.position.set(
        s * (0.028 + ampLen * 0.016),
        -0.02 + Math.cos(b.angle) * rDist,
        Math.sin(b.angle) * rDist
      );
      b.group.scale.set(1, len, 1);

      const hueOff = (i / emitter.bars.length) * 0.75;
      b.coreMat.color.copy(this.sampleNeonColor(hueOff, 0.1));
      b.coreMat.opacity = Math.min(1.0, 0.26 + ampBright * 0.78);
      b.glowMat.color.copy(this.sampleNeonColor(hueOff + 0.05, -0.02));
      b.glowMat.opacity = Math.min(0.68, (0.14 + ampBright * 0.42) * bloom);
    }

    // Vibrant glowing notes & sparkles
    for (let i = 0; i < emitter.notes.length; i++) {
      const n = emitter.notes[i];
      n.phase = (n.phase + dt * (0.48 + energy * 0.48)) % 1;
      const p = n.phase;
      n.sprite.position.set(
        s * (0.1 + p * 0.19 + Math.sin(p * Math.PI * 2 + n.seed) * 0.02),
        -0.07 + p * 0.2,
        0.03 + Math.cos(p * Math.PI * 2) * 0.018
      );
      const noteAlpha =
        intensity > 0.12 ? Math.sin(p * Math.PI) * Math.min(1.0, (intensity - 0.08) * 1.45) : 0;
      n.mat.color.copy(this.sampleNeonColor(i * 0.28 + 0.1, 0.14));
      n.mat.opacity = Math.min(1.0, noteAlpha * (0.85 + bloom * 0.25));
      n.sprite.scale.setScalar(0.085 + bass * 0.025);
    }
  }

  private updateBackHalo(dt: number): void {
    const h = this.backHalo;
    const level = this.smoothLevel;
    const bass = this.smoothBass;
    const treble = this.smoothTreble;
    // Decoupled: effectScale controls spatial size; sensitivity controls intensity, opacity & wave vigor!
    const sens = this.sensitivity;
    const levelI = Math.min(1.8, level * sens);
    const bassI = Math.min(1.8, bass * sens);
    const trebleI = Math.min(1.8, treble * sens);
    const bloom = this.bloomIntensity;

    // 1. Wide luminous radial Gaussian bloom aura (fixed spatial envelope, sensitivity boosts glow intensity)
    const auraScale = 1.38 + bass * 0.22 + level * 0.08;
    h.auraSprite.scale.setScalar(auraScale);
    h.auraMat.color.copy(this.sampleNeonColor(0.06, 0.02));
    h.auraMat.opacity = Math.min(0.88, (0.18 + levelI * 0.36 + bassI * 0.26) * bloom);

    // 2. Ring 1 (Inner): bounded rhythmic expansion + sensitivity-driven wave intensity & brightness
    const innerScale = 0.96 + bass * 0.14 + level * 0.04;
    h.ringInner.group.scale.setScalar(innerScale);
    h.ringInner.group.rotation.set(
      Math.sin(this.elapsed * 2.1) * (0.1 + bass * 0.14),
      Math.cos(this.elapsed * 1.7) * (0.1 + bass * 0.12),
      this.elapsed * 0.35
    );
    this.applyWaveRingStyle(
      h.ringInner,
      0.0,
      Math.min(1.0, 0.32 + levelI * 0.44 + bassI * 0.4),
      Math.min(0.072, 0.01 + bassI * 0.042)
    );

    // 3. Ring 2 (Middle): flowing mid-frequency wave + counter-rotation
    const midScale = 0.97 + level * 0.12 + bass * 0.09;
    h.ringMid.group.scale.setScalar(midScale);
    h.ringMid.group.rotation.set(
      -Math.cos(this.elapsed * 1.9) * (0.12 + level * 0.14),
      Math.sin(this.elapsed * 2.3) * (0.12 + level * 0.13),
      -this.elapsed * 0.48
    );
    this.applyWaveRingStyle(
      h.ringMid,
      0.32,
      Math.min(1.0, 0.28 + levelI * 0.5 + trebleI * 0.24),
      Math.min(0.075, 0.014 + levelI * 0.036 + bassI * 0.024)
    );

    // 4. Ring 3 (Outer): wide dramatic liquid vibration inside chosen effectScale region
    const outerScale = 0.98 + bass * 0.16 + treble * 0.07;
    h.ringOuter.group.scale.setScalar(outerScale);
    h.ringOuter.group.rotation.set(
      Math.sin(this.elapsed * 2.6 + 1.2) * (0.09 + treble * 0.14),
      -Math.cos(this.elapsed * 2.0 + 0.8) * (0.09 + bass * 0.12),
      this.elapsed * 0.28
    );
    this.applyWaveRingStyle(
      h.ringOuter,
      0.64,
      Math.min(1.0, 0.24 + levelI * 0.46 + trebleI * 0.34),
      Math.min(0.082, 0.016 + trebleI * 0.042 + bassI * 0.034)
    );

    // 5. Expanding outer beat shockwave echoing cleanly within bounds
    h.shockwave.phase = (h.shockwave.phase + dt * (0.55 + bass * 0.95)) % 1;
    const sp = h.shockwave.phase;
    const shockScale = 0.98 + sp * 0.34;
    h.shockwave.group.scale.setScalar(shockScale);
    const shockAlpha = Math.sin(sp * Math.PI) * Math.min(0.88, 0.14 + bassI * 0.65);
    this.applyBloomRingColorAndOpacity(h.shockwave, 0.18, shockAlpha);
  }

  private spawnBodyNote(strongBeat: boolean): void {
    const slot = this.bodyNotes.pool.find((n) => !n.active);
    if (!slot) return;

    // Spawn around both flanks of the plush body & shoulders so notes rise visibly all around the character without blocking the face!
    const side = Math.random() < 0.5 ? -1 : 1;
    const isOuterHalo = Math.random() < 0.78;
    const startX = isOuterHalo
      ? side * (0.44 + Math.random() * 0.44)
      : (Math.random() - 0.5) * 0.65;
    const startZ = isOuterHalo ? 0.02 + Math.random() * 0.2 : -0.18 - Math.random() * 0.12;
    const startY = -0.22 + Math.random() * 0.36;

    const texPool = this.bodyNotes.noteTextures;
    const texIdx = Math.floor(Math.random() * texPool.length);
    slot.glyphMat.map = texPool[texIdx];
    slot.glyphMat.needsUpdate = true;

    slot.active = true;
    slot.age = 0;
    slot.life = 1.45 + Math.random() * 0.75;
    slot.startPos.set(startX, startY, startZ);
    slot.riseSpeed = (strongBeat ? 0.46 : 0.34) + Math.random() * 0.18;
    slot.swayAmp = 0.065 + Math.random() * 0.075;
    slot.swayFreq = 2.8 + Math.random() * 2.2;
    slot.phase = Math.random() * Math.PI * 2;
    slot.baseScale = (strongBeat ? 0.155 : 0.115) + Math.random() * 0.045;
    slot.hueOffset = Math.random();
    slot.rotAmp = (0.18 + Math.random() * 0.2) * (Math.random() < 0.5 ? 1 : -1);

    slot.group.position.copy(slot.startPos);
    slot.group.visible = true;
  }

  private updateBodyNotes(dt: number, audioActive: boolean): void {
    const rig = this.bodyNotes;
    const level = this.smoothLevel;
    const bass = this.smoothBass;
    const sens = this.sensitivity;
    const bloom = this.bloomIntensity;

    // Sensitivity controls note density, beat burst vigor & glow brightness; effectScale controls spatial region!
    if (audioActive) {
      const bassRise = bass - rig.prevBass;
      const isBeatHit = bassRise > 0.045 && bass * sens > 0.22;
      const rate = (3.8 + level * 8.5 + bass * 4.5) * sens;
      rig.spawnCarry += dt * rate;

      if (isBeatHit) {
        this.spawnBodyNote(true);
        if (bass * sens > 0.5) this.spawnBodyNote(true);
      }
      while (rig.spawnCarry >= 1.0) {
        rig.spawnCarry -= 1.0;
        this.spawnBodyNote(bass * sens > 0.42);
      }
    }
    rig.prevBass = bass;

    let anyAlive = false;
    const rhythmSurge = 1.0 + Math.min(0.9, bass * 0.75);

    for (const n of rig.pool) {
      if (!n.active) continue;
      n.age += dt;
      const t = n.age / n.life;
      if (t >= 1.0) {
        n.active = false;
        n.group.visible = false;
        continue;
      }
      anyAlive = true;

      const yPos = n.group.position.y + n.riseSpeed * rhythmSurge * dt;
      const xPos = n.startPos.x + Math.sin(n.age * n.swayFreq + n.phase) * n.swayAmp;
      const zPos = n.startPos.z + Math.cos(n.age * (n.swayFreq * 0.7) + n.phase) * 0.03;
      n.group.position.set(xPos, yPos, zPos);

      const popIn = t < 0.14 ? t / 0.14 : 1.0;
      const beatBounce = 1.0 + Math.min(0.32, bass * 0.24);
      const s = n.baseScale * popIn * beatBounce;
      n.glyphSprite.scale.setScalar(s);
      n.glowSprite.scale.setScalar(s * (2.2 + bloom * 0.45));
      n.glyphMat.rotation = Math.sin(n.age * n.swayFreq + n.phase) * n.rotAmp;

      const fadeIn = Math.min(1.0, t / 0.14);
      const fadeOut = t > 0.62 ? Math.max(0.0, 1.0 - (t - 0.62) / 0.38) : 1.0;
      const alpha = fadeIn * fadeOut * Math.min(1.25, 0.7 + sens * 0.35);

      const col = this.sampleNeonColor(n.hueOffset, 0.12);
      n.glyphMat.color.copy(col);
      n.glyphMat.opacity = Math.min(1.0, alpha * 0.96);

      const glowCol = this.sampleNeonColor(n.hueOffset + 0.04, 0.0);
      n.glowMat.color.copy(glowCol);
      n.glowMat.opacity = Math.min(0.82, alpha * 0.42 * bloom);
    }

    rig.group.visible = anyAlive || audioActive;
  }

  public dispose(): void {
    if (this.attachedParent) {
      this.attachedParent.remove(this.leftEar.group, this.rightEar.group, this.backHalo.group);
    }
    if (this.attachedRoot) {
      this.attachedRoot.remove(this.bodyNotes.group);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
