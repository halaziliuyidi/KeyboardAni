import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  getKeyboardLayout,
  type KeyDef,
  type KeyboardLayoutSpec,
} from "./KeyboardLayout";
import type { MouseButtonName } from "../types/input";
import type { KeyboardLayoutId, KeyboardThemeId } from "../types/settings";

export type ScreenSide = "screenLeft" | "screenRight";

interface KeycapRuntime {
  def: KeyDef;
  mesh: THREE.Mesh;
  topMaterial: THREE.MeshStandardMaterial;
  restY: number;
  currentPress: number;
  targetPress: number;
  glow: number;
  baseColor: THREE.Color;
  labelTexture: THREE.CanvasTexture | null;
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rad = Math.min(r, hw, hh);
  s.moveTo(-hw + rad, -hh);
  s.lineTo(hw - rad, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
  s.lineTo(hw, hh - rad);
  s.quadraticCurveTo(hw, hh, hw - rad, hh);
  s.lineTo(-hw + rad, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
  s.lineTo(-hw, -hh + rad);
  s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
  return s;
}

/**
 * Neutral high-key wood grain texture so deskMat.color can dye it cleanly into
 * honey oak, dark walnut, sakura birch, minimalist white, or carbon slate!
 */
function createNeutralWoodGrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  const baseGrad = ctx.createLinearGradient(0, 0, 0, 256);
  baseGrad.addColorStop(0, "#ffffff");
  baseGrad.addColorStop(0.5, "#f6f5f2");
  baseGrad.addColorStop(1, "#eceae5");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 256);

  for (let y = 0; y < 256; y++) {
    const wave =
      Math.sin(y * 0.22) * 0.45 +
      Math.sin(y * 0.67 + 1.4) * 0.35 +
      Math.cos(y * 1.45) * 0.2;
    const alpha = 0.035 + Math.abs(wave) * 0.06;
    ctx.fillStyle = wave > 0 ? `rgba(72, 58, 44, ${alpha})` : `rgba(255, 255, 255, ${alpha * 0.7})`;
    ctx.fillRect(0, y, 512, 1);
  }

  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 68; i++) {
    const y = rand() * 256;
    const x = rand() * 440;
    const len = 60 + rand() * 220;
    ctx.strokeStyle =
      i % 3 === 0 ? "rgba(255, 255, 255, 0.18)" : "rgba(64, 52, 40, 0.14)";
    ctx.lineWidth = 1 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + len * 0.33,
      y + (rand() - 0.5) * 6,
      x + len * 0.66,
      y + (rand() - 0.5) * 6,
      x + len,
      y + (rand() - 0.5) * 3
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.65, 1.25);
  tex.anisotropy = 4;
  return tex;
}

interface KeyboardPalette {
  caseHex: number;
  plateHex: number;
  glowHex: number;
  tones: Record<KeyDef["tone"], { bg: string; fg: string; hex: number }>;
}

const KEYBOARD_THEMES: Record<KeyboardThemeId, KeyboardPalette> = {
  retro: {
    caseHex: 0x3b4259,
    plateHex: 0x1d2130,
    glowHex: 0x6e86ff,
    tones: {
      alpha: { bg: "#f6f3ee", fg: "#33394a", hex: 0xf6f3ee },
      mod: { bg: "#d9e0ef", fg: "#39425a", hex: 0xd9e0ef },
      accent: { bg: "#ff8c7a", fg: "#ffffff", hex: 0xff8c7a },
    },
  },
  minimal: {
    caseHex: 0xe9ecf2,
    plateHex: 0xcbd2de,
    glowHex: 0x34d399,
    tones: {
      alpha: { bg: "#ffffff", fg: "#2f3645", hex: 0xffffff },
      mod: { bg: "#e2e7f0", fg: "#465066", hex: 0xe2e7f0 },
      accent: { bg: "#5fd9a8", fg: "#ffffff", hex: 0x5fd9a8 },
    },
  },
  cyber: {
    caseHex: 0x1c202e,
    plateHex: 0x10131d,
    glowHex: 0x22d3ee,
    tones: {
      alpha: { bg: "#2c3347", fg: "#7ef9ff", hex: 0x2c3347 },
      mod: { bg: "#22283a", fg: "#c4b5fd", hex: 0x22283a },
      accent: { bg: "#e11d90", fg: "#ffffff", hex: 0xe11d90 },
    },
  },
  sakura: {
    caseHex: 0xf4c6d4,
    plateHex: 0xde9eb2,
    glowHex: 0xf472b6,
    tones: {
      alpha: { bg: "#fff8fa", fg: "#6e4254", hex: 0xfff8fa },
      mod: { bg: "#fbd6e2", fg: "#753f56", hex: 0xfbd6e2 },
      accent: { bg: "#f4729e", fg: "#ffffff", hex: 0xf4729e },
    },
  },
};

function createKeyLabelTexture(label: string, bgHex: string, fgHex: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 54, 8, 64, 64, 68);
  grad.addColorStop(0, "rgba(255,255,255,0.22)");
  grad.addColorStop(1, "rgba(0,0,0,0.08)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  if (label) {
    ctx.fillStyle = fgHex;
    const fontSize = label.length <= 1 ? 54 : label.length <= 3 ? 34 : 26;
    ctx.font = `700 ${fontSize}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 64, 66);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 3D Desk + Full-Size Mechanical Keyboard + Ergonomic Mouse oriented facing the virtual character (-Z).
 * - Spacebar faces the character (-Z); F-row / number row faces outward (+Z).
 * - Mouse palm rest faces the character (-Z); two mouse buttons & scroll wheel face outward (+Z).
 * - Default (mirrorDesk = false): true 180° physical character perspective — mouse & numpad sit on
 *   the character's right side (screen-left, -X), main left keys on screen-right (+X).
 * - Optional (mirrorDesk = true): flips X so mouse & numpad sit on screen-right (+X) while still keeping
 *   spacebar toward the character (-Z) and mouse buttons facing outward (+Z).
 */
export class DeskRig {
  public readonly root = new THREE.Group();
  public readonly deskMeshes: THREE.Object3D[] = [];

  private readonly deskSurfaceGroup = new THREE.Group();
  private readonly keyboardGroup = new THREE.Group();
  private readonly mousePadGroup = new THREE.Group();
  private readonly mouseGroup = new THREE.Group();

  private layout: KeyboardLayoutSpec;
  private keycaps = new Map<string, KeycapRuntime>();
  private keycapDisposables: Array<{ dispose(): void }> = [];

  private showLabels = true;
  private showFloatingChars = true;
  private privacyMode = false;
  private mirrorDesk = false;
  private keyboardTheme: KeyboardThemeId = "retro";

  // Live modifier key states so shifted symbols (Shift+1 -> "!", Shift+/ -> "?", etc.) render accurately
  private shiftLeftHeld = false;
  private shiftRightHeld = false;
  private ctrlLeftHeld = false;
  private ctrlRightHeld = false;
  private altLeftHeld = false;
  private altRightHeld = false;
  private metaLeftHeld = false;
  private metaRightHeld = false;

  // Floating pressed character popups (strictly printable character keys, no functional keys!)
  private readonly floatingCharGroup = new THREE.Group();
  private floatingCharTextures = new Map<string, THREE.CanvasTexture>();
  private activeFloatingChars: Array<{
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    age: number;
    duration: number;
    startPos: THREE.Vector3;
    driftX: number;
  }> = [];

  // Customizable desk & mat materials
  private deskMaterial!: THREE.MeshStandardMaterial;
  private deskMatMaterial!: THREE.MeshStandardMaterial;
  private mouseShellMats: THREE.MeshStandardMaterial[] = [];
  private mouseColorHex = "#F5F3EE";

  // Mouse runtime parts (loaded from Blender GLB with lightweight fallback)
  private mouseModelContainer = new THREE.Group();
  private mouseLeftBtn: THREE.Object3D | null = null;
  private mouseRightBtn: THREE.Object3D | null = null;
  private mouseSideBtn1: THREE.Object3D | null = null;
  private mouseSideBtn2: THREE.Object3D | null = null;
  private mouseWheel: THREE.Object3D | null = null;
  private mouseLeftBaseY = 0;
  private mouseRightBaseY = 0;
  private mouseSide1BaseX = 0;
  private mouseSide2BaseX = 0;
  private mouseLeftMats: THREE.MeshStandardMaterial[] = [];
  private mouseRightMats: THREE.MeshStandardMaterial[] = [];
  private mouseGlowMats: THREE.MeshStandardMaterial[] = [];
  private mouseBasePos = new THREE.Vector3(-0.74, 0.012, 0.16);
  private mouseTargetOffset = new THREE.Vector2(0, 0);
  private mouseCurrentOffset = new THREE.Vector2(0, 0);
  private mouseLeftPress = 0;
  private mouseLeftTarget = 0;
  private mouseRightPress = 0;
  private mouseRightTarget = 0;
  private mouseSide1Press = 0;
  private mouseSide1Target = 0;
  private mouseSide2Press = 0;
  private mouseSide2Target = 0;
  private mouseWheelGlow = 0;
  private mouseWheelSpin = 0;

  private readonly tempVec = new THREE.Vector3();

  constructor(
    layoutId: KeyboardLayoutId = "104",
    showLabels = true,
    mirrorDesk = false,
    keyboardTheme: KeyboardThemeId = "retro"
  ) {
    this.root.name = "DeskRig";
    this.showLabels = showLabels;
    this.mirrorDesk = mirrorDesk;
    this.keyboardTheme = keyboardTheme;
    this.layout = getKeyboardLayout(layoutId);

    this.root.add(this.deskSurfaceGroup);
    this.root.add(this.keyboardGroup);
    this.root.add(this.mousePadGroup);
    this.root.add(this.floatingCharGroup);
    this.mousePadGroup.add(this.mouseGroup);

    this.buildDeskSurface();
    this.buildMouse();
    this.rebuildLayout(layoutId, showLabels, mirrorDesk, keyboardTheme);
  }

  private buildDeskSurface(): void {
    // Dyeable natural wood grain tabletop (default warm honey oak #D4A36E)
    const woodTex = createNeutralWoodGrainTexture();
    const deskShape = createRoundedRectShape(2.14, 0.84, 0.12);
    const deskGeo = new THREE.ExtrudeGeometry(deskShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 3,
    });
    deskGeo.rotateX(Math.PI * 0.5);
    this.deskMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#D4A36E"),
      map: woodTex,
      roughness: 0.54,
      metalness: 0.03,
    });
    const deskMesh = new THREE.Mesh(deskGeo, this.deskMaterial);
    deskMesh.position.set(0.0, -0.012, 0.19);
    deskMesh.receiveShadow = true;
    deskMesh.userData.hitZone = "desk";
    this.deskSurfaceGroup.add(deskMesh);
    this.deskMeshes.push(deskMesh);

    // Customizable desk mat
    const matShape = createRoundedRectShape(1.94, 0.68, 0.07);
    const matGeo = new THREE.ExtrudeGeometry(matShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    matGeo.rotateX(Math.PI * 0.5);
    this.deskMatMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#3B435A"),
      roughness: 0.88,
      metalness: 0.02,
    });
    const matMesh = new THREE.Mesh(matGeo, this.deskMatMaterial);
    matMesh.position.set(0.0, 0.008, 0.19);
    matMesh.receiveShadow = true;
    matMesh.userData.hitZone = "desk";
    this.deskSurfaceGroup.add(matMesh);
    this.deskMeshes.push(matMesh);
  }

  private buildMouse(): void {
    this.mouseGroup.position.copy(this.mouseBasePos);
    this.mouseModelContainer.name = "MouseModelContainer";
    this.mouseGroup.add(this.mouseModelContainer);

    // Load the sculpted Blender 5.3 ergonomic wireless mouse GLB
    const loader = new GLTFLoader();
    loader.load(
      "/models/desk_mouse.glb",
      (gltf) => {
        const model = gltf.scene;
        model.scale.setScalar(1.06);

        const leftMats: THREE.MeshStandardMaterial[] = [];
        const rightMats: THREE.MeshStandardMaterial[] = [];
        const glowMats: THREE.MeshStandardMaterial[] = [];
        const shellMats: THREE.MeshStandardMaterial[] = [];

        model.traverse((obj) => {
          obj.userData.hitZone = "desk";
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;

          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const cloned = mats.map((m) => {
            if (!m) return m;
            const c = m.clone() as THREE.MeshStandardMaterial;
            if (c.isMeshStandardMaterial) {
              if (/greenglow/i.test(c.name)) {
                glowMats.push(c);
              } else if (/shell|paddle/i.test(c.name)) {
                shellMats.push(c);
              }
            }
            return c;
          });
          mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];

          const n = obj.name;
          if (n === "Mouse_BtnInner") {
            this.mouseLeftBtn = obj;
            this.mouseLeftBaseY = obj.position.y;
            for (const m of cloned) {
              if (m?.isMeshStandardMaterial) leftMats.push(m);
            }
          } else if (n === "Mouse_BtnOuter") {
            this.mouseRightBtn = obj;
            this.mouseRightBaseY = obj.position.y;
            for (const m of cloned) {
              if (m?.isMeshStandardMaterial) rightMats.push(m);
            }
          } else if (n === "Mouse_Wheel") {
            this.mouseWheel = obj;
          } else if (n === "Mouse_SideBtn1") {
            this.mouseSideBtn1 = obj;
            this.mouseSide1BaseX = obj.position.x;
          } else if (n === "Mouse_SideBtn2") {
            this.mouseSideBtn2 = obj;
            this.mouseSide2BaseX = obj.position.x;
          }
        });

        this.mouseLeftMats = leftMats;
        this.mouseRightMats = rightMats;
        this.mouseGlowMats = glowMats;
        this.mouseShellMats = shellMats;

        this.mouseModelContainer.clear();
        this.mouseModelContainer.add(model);
        this.applyMouseColor();
        this.syncMouseMirror();
      },
      undefined,
      (err) => {
        console.warn("Failed to load /models/desk_mouse.glb:", err);
      }
    );

    this.syncMouseMirror();
  }

  private syncMouseMirror(): void {
    // Default (mirrorDesk=false): right-handed mouse at screen-left (-X), thumb & LMB on inner (+X).
    // Mirrored (mirrorDesk=true): mirror X cleanly so thumb & LMB stay on inner (-X) facing keyboard.
    this.mouseModelContainer.scale.x = this.mirrorDesk ? -1 : 1;
  }

  private applyMouseColor(): void {
    const base = new THREE.Color(this.mouseColorHex);
    const paddle = base.clone().offsetHSL(0, 0, 0.03);
    for (const m of this.mouseShellMats) {
      m.color.copy(/paddle/i.test(m.name) ? paddle : base);
    }
  }

  public setDeskAppearance(
    deskColor: string,
    deskMatColor: string,
    mouseColor: string,
    accentGlowHex?: string
  ): void {
    this.deskMaterial.color.set(deskColor);
    this.deskMatMaterial.color.set(deskMatColor);
    this.mouseColorHex = mouseColor;
    this.applyMouseColor();
    if (accentGlowHex) {
      const g = new THREE.Color(accentGlowHex);
      for (const m of this.mouseGlowMats) {
        m.color.copy(g);
        m.emissive.copy(g);
      }
    }
  }

  public rebuildLayout(
    layoutId: KeyboardLayoutId,
    showLabels: boolean,
    mirrorDesk = this.mirrorDesk,
    keyboardTheme: KeyboardThemeId = this.keyboardTheme
  ): void {
    this.showLabels = showLabels;
    this.mirrorDesk = mirrorDesk;
    this.keyboardTheme = keyboardTheme;
    this.layout = getKeyboardLayout(layoutId);
    const theme = KEYBOARD_THEMES[keyboardTheme] ?? KEYBOARD_THEMES.retro;

    while (this.keyboardGroup.children.length > 0) {
      this.keyboardGroup.remove(this.keyboardGroup.children[0]);
    }
    for (const d of this.keycapDisposables) {
      d.dispose();
    }
    this.keycapDisposables = [];
    this.keycaps.clear();

    const targetKbWidth = layoutId === "104" ? 1.18 : layoutId === "98" ? 1.08 : 0.96;
    const unit = targetKbWidth / this.layout.cols;
    const gap = unit * 0.09;
    const keyH = 0.03;
    const kbWidth = this.layout.cols * unit + 0.065;
    const kbDepth = this.layout.rows * unit + 0.065;

    // Ergonomic desk placement with clean belly-to-spacebar gap (z = 0.21) and balanced alpha/mouse reach:
    // Default (mirrorDesk=false): true 180° character view -> mouse on character's right (screen-left -X), keyboard shifted +X.
    // Mirrored (mirrorDesk=true): mouse on screen-right (+X), keyboard shifted -X.
    const sideSign = mirrorDesk ? -1 : 1;
    const kbOffsetX = layoutId === "104" ? 0.08 : layoutId === "98" ? 0.1 : 0.08;
    this.keyboardGroup.position.set(sideSign * kbOffsetX, 0.012, 0.21);

    // Spacebar faces the character (-Z), F-row faces outward (+Z)!
    // Subtle slope slightly higher at F-row (+Z) and lower at spacebar (-Z)
    this.keyboardGroup.rotation.order = "YXZ";
    this.keyboardGroup.rotation.set(0.035, mirrorDesk ? 0 : Math.PI, 0);

    // Outer anodized case
    const caseShape = createRoundedRectShape(kbWidth, kbDepth, 0.035);
    const caseGeo = new THREE.ExtrudeGeometry(caseShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    caseGeo.rotateX(Math.PI * 0.5);
    const caseMat = new THREE.MeshStandardMaterial({
      color: theme.caseHex,
      roughness: 0.45,
      metalness: 0.22,
    });
    const caseMesh = new THREE.Mesh(caseGeo, caseMat);
    caseMesh.position.set(0, 0.034, 0);
    caseMesh.castShadow = true;
    caseMesh.receiveShadow = true;
    caseMesh.userData.hitZone = "desk";
    this.keyboardGroup.add(caseMesh);
    this.keycapDisposables.push(caseGeo, caseMat);

    // Recessed switch plate
    const plateGeo = new THREE.BoxGeometry(kbWidth - 0.032, 0.012, kbDepth - 0.032);
    const plateMat = new THREE.MeshStandardMaterial({ color: theme.plateHex, roughness: 0.8 });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.set(0, 0.036, 0);
    this.keyboardGroup.add(plateMesh);
    this.keycapDisposables.push(plateGeo, plateMat);

    const palette = theme.tones;

    const startX = -((this.layout.cols * unit) * 0.5);
    const startZ = -((this.layout.rows * unit) * 0.5);

    for (const def of this.layout.keys) {
      const hUnits = def.height ?? 1;
      const kw = def.width * unit - gap;
      const kd = hUnits * unit - gap;
      const geo = new THREE.BoxGeometry(kw, keyH, kd);
      const colors = palette[def.tone];
      const baseColor = new THREE.Color(colors.hex);

      const labelTex =
        this.showLabels && !this.privacyMode && def.label
          ? createKeyLabelTexture(def.label, colors.bg, colors.fg)
          : null;

      const sideMat = new THREE.MeshStandardMaterial({
        color: baseColor.clone().multiplyScalar(0.92),
        roughness: 0.55,
        metalness: 0.05,
      });

      const topMat = new THREE.MeshStandardMaterial({
        color: labelTex ? 0xffffff : baseColor.clone(),
        map: labelTex,
        roughness: 0.45,
        metalness: 0.04,
        emissive: new THREE.Color(theme.glowHex),
        emissiveIntensity: 0,
      });

      const materials = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat];
      const mesh = new THREE.Mesh(geo, materials);

      // In local coordinates before keyboardGroup rotation:
      // - When !mirrorDesk: keyboardGroup.rotation.y = PI flips BOTH X and Z:
      //     local row 0 (F-row, -Z) -> world +Z (outward); local row 5 (Space, +Z) -> world -Z (facing character)!
      //     local col 0 (ESC, -X) -> world +X (character's left); local col 22 (Numpad, +X) -> world -X (character's right)!
      // - When mirrorDesk: keyboardGroup.rotation.y = 0, so we invert row Z directly so Space STILL faces character (-Z)
      //     and F-row STILL faces outward (+Z), while X stays ESC-left / Numpad-right.
      const cx = startX + (def.col + def.width * 0.5) * unit;
      const cz = mirrorDesk
        ? -startZ - (def.row + hUnits * 0.5) * unit
        : startZ + (def.row + hUnits * 0.5) * unit;
      const restY = 0.052;
      mesh.position.set(cx, restY, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.hitZone = "desk";
      this.keyboardGroup.add(mesh);

      this.keycapDisposables.push(geo, sideMat, topMat);
      if (labelTex) this.keycapDisposables.push(labelTex);

      this.keycaps.set(def.code, {
        def,
        mesh,
        topMaterial: topMat,
        restY,
        currentPress: 0,
        targetPress: 0,
        glow: 0,
        baseColor,
        labelTexture: labelTex,
      });
    }

    // Position 3D mouse right beside the numpad side with clean ergonomic reach
    const mouseX = layoutId === "104" ? 0.68 : layoutId === "98" ? 0.62 : 0.56;
    this.mouseBasePos.set(-sideSign * mouseX, 0.012, 0.21);
    this.syncMouseMirror();
  }

  public setShowLabels(show: boolean): void {
    if (this.showLabels === show) return;
    this.rebuildLayout(this.layout.id, show, this.mirrorDesk);
  }

  public setShowFloatingChars(show: boolean): void {
    this.showFloatingChars = show;
    if (!show) {
      for (const item of this.activeFloatingChars) {
        this.floatingCharGroup.remove(item.sprite);
        item.mat.dispose();
      }
      this.activeFloatingChars = [];
    }
  }

  /**
   * Maps Web KeyboardEvent.code + live Shift state strictly to printable characters ONLY.
   * Supports all shifted combination characters (! @ # $ % ^ & * ( ) ~ _ + { } | : " < > ? and A-Z).
   * Returns null for all functional/modifier/shortcut combos (Ctrl/Alt/Win, Enter, Space, Esc, F1-F12, Arrows, etc.).
   */
  private getPrintableChar(code: string): string | null {
    // Ignore shortcut combinations like Ctrl+C / Alt+F4 / Win+D
    if (
      this.ctrlLeftHeld ||
      this.ctrlRightHeld ||
      this.altLeftHeld ||
      this.altRightHeld ||
      this.metaLeftHeld ||
      this.metaRightHeld
    ) {
      return null;
    }

    const shifted = this.shiftLeftHeld || this.shiftRightHeld;

    if (code.startsWith("Key") && code.length === 4) {
      return shifted ? code[3].toUpperCase() : code[3].toLowerCase();
    }

    if (code.startsWith("Digit") && code.length === 6) {
      const digit = code[5];
      if (!shifted) return digit;
      const shiftedDigits: Record<string, string> = {
        "1": "!",
        "2": "@",
        "3": "#",
        "4": "$",
        "5": "%",
        "6": "^",
        "7": "&",
        "8": "*",
        "9": "(",
        "0": ")",
      };
      return shiftedDigits[digit] ?? digit;
    }

    if (code.startsWith("Numpad") && code.length === 7 && code[6] >= "0" && code[6] <= "9") {
      return code[6];
    }

    switch (code) {
      case "Backquote":
        return shifted ? "~" : "`";
      case "Minus":
        return shifted ? "_" : "-";
      case "NumpadSubtract":
        return "-";
      case "Equal":
        return shifted ? "+" : "=";
      case "BracketLeft":
        return shifted ? "{" : "[";
      case "BracketRight":
        return shifted ? "}" : "]";
      case "Backslash":
        return shifted ? "|" : "\\";
      case "Semicolon":
        return shifted ? ":" : ";";
      case "Quote":
        return shifted ? '"' : "'";
      case "Comma":
        return shifted ? "<" : ",";
      case "Period":
        return shifted ? ">" : ".";
      case "NumpadDecimal":
        return ".";
      case "Slash":
        return shifted ? "?" : "/";
      case "NumpadDivide":
        return "/";
      case "NumpadMultiply":
        return "*";
      case "NumpadAdd":
        return "+";
      default:
        return null;
    }
  }

  private getFloatingCharTexture(charText: string): THREE.CanvasTexture {
    const existing = this.floatingCharTextures.get(charText);
    if (existing) return existing;

    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 128, 128);

    // Pure background-free floating glyph: soft outer glow + crisp dark contour + bright pure-white fill
    ctx.font = '800 78px "Segoe UI", "Microsoft YaHei UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";

    ctx.save();
    ctx.shadowColor = "rgba(88, 130, 255, 0.75)";
    ctx.shadowBlur = 12;
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(22, 28, 46, 0.92)";
    ctx.strokeText(charText, 64, 68);
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.fillText(charText, 64, 68);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.floatingCharTextures.set(charText, tex);
    return tex;
  }

  private spawnFloatingCharAtKey(code: string): void {
    if (!this.showFloatingChars || this.privacyMode) return;
    const ch = this.getPrintableChar(code);
    if (!ch) return;

    const pos = this.getKeyWorldPosition(code);
    if (!pos) return;

    // Keep pool capped cleanly for 60fps even during ultra-fast typing
    if (this.activeFloatingChars.length >= 20) {
      const oldest = this.activeFloatingChars.shift()!;
      this.floatingCharGroup.remove(oldest.sprite);
      oldest.mat.dispose();
    }

    const tex = this.getFloatingCharTexture(ch);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    const startPos = pos.clone();
    startPos.y += 0.055;
    sprite.position.copy(startPos);
    sprite.scale.setScalar(0.08);
    sprite.renderOrder = 30;
    this.floatingCharGroup.add(sprite);

    this.activeFloatingChars.push({
      sprite,
      mat,
      age: 0,
      duration: 1.05,
      startPos,
      driftX: (Math.random() - 0.5) * 0.06,
    });
  }

  public setPrivacyMode(privacy: boolean): void {
    if (this.privacyMode === privacy) return;
    this.privacyMode = privacy;
    this.rebuildLayout(this.layout.id, this.showLabels, this.mirrorDesk);
  }

  public setMirrorDesk(mirror: boolean): void {
    if (this.mirrorDesk === mirror) return;
    this.rebuildLayout(this.layout.id, this.showLabels, mirror);
  }

  /** Recommended ergonomic character center X aligned to the active layout's alpha typing block */
  public getRecommendedAvatarX(): number {
    const sideSign = this.mirrorDesk ? -1 : 1;
    const base = this.layout.id === "104" ? 0.16 : this.layout.id === "98" ? 0.12 : 0.06;
    return sideSign * base;
  }

  /** Which arm (in screen X) owns the mouse: screenLeft (-X) in true character view, screenRight (+X) if mirrored */
  public getMouseScreenSide(): ScreenSide {
    return this.mirrorDesk ? "screenRight" : "screenLeft";
  }

  /** Which arm (in screen X) owns the given key in two-handed typing */
  public getKeyScreenSide(code: string): ScreenSide {
    const typingHand = this.keycaps.get(code)?.def.hand ?? "left";
    if (this.mirrorDesk) {
      return typingHand === "left" ? "screenLeft" : "screenRight";
    }
    // True 180° character perspective: character's left hand is screen-right (+X), right hand is screen-left (-X)
    return typingHand === "left" ? "screenRight" : "screenLeft";
  }

  public setKeyPressed(code: string, pressed: boolean, privacyMode: boolean): void {
    // Always track live modifier states (even if keycap doesn't exist in compact 65% layout)
    switch (code) {
      case "ShiftLeft":
        this.shiftLeftHeld = pressed;
        break;
      case "ShiftRight":
        this.shiftRightHeld = pressed;
        break;
      case "ControlLeft":
        this.ctrlLeftHeld = pressed;
        break;
      case "ControlRight":
        this.ctrlRightHeld = pressed;
        break;
      case "AltLeft":
        this.altLeftHeld = pressed;
        break;
      case "AltRight":
        this.altRightHeld = pressed;
        break;
      case "MetaLeft":
        this.metaLeftHeld = pressed;
        break;
      case "MetaRight":
        this.metaRightHeld = pressed;
        break;
    }

    const cap = this.keycaps.get(code);
    if (!cap) return;
    if (privacyMode) return;
    const wasPressed = cap.targetPress > 0.5;
    cap.targetPress = pressed ? 1 : 0;
    if (pressed) {
      cap.glow = 1;
      if (!wasPressed) {
        this.spawnFloatingCharAtKey(code);
      }
    }
  }

  public getKeyWorldPosition(code: string): THREE.Vector3 | null {
    const cap = this.keycaps.get(code);
    if (!cap) return null;
    this.root.updateWorldMatrix(true, true);
    cap.mesh.getWorldPosition(this.tempVec);
    this.tempVec.y += 0.026;
    return this.tempVec.clone();
  }

  /**
   * Exact keycap world position for the specified arm.
   * For the wide 6.25u Spacebar, picks the pressing hand's natural side of the bar so neither arm crosses unnecessarily.
   */
  public getKeyWorldPositionForHand(code: string, screenSide: ScreenSide): THREE.Vector3 | null {
    const pos = this.getKeyWorldPosition(code);
    if (!pos) return null;
    if (code === "Space") {
      pos.x += screenSide === "screenLeft" ? -0.075 : 0.075;
    }
    return pos;
  }

  public getHomeHandWorldPosition(screenSide: ScreenSide): THREE.Vector3 {
    const isTypistLeft = this.mirrorDesk
      ? screenSide === "screenLeft"
      : screenSide === "screenRight";
    const homeCode = isTypistLeft ? "KeyF" : "KeyJ";
    const pos = this.getKeyWorldPosition(homeCode);
    if (pos) {
      pos.y += 0.036;
      return pos;
    }
    return new THREE.Vector3(screenSide === "screenLeft" ? -0.25 : 0.25, 0.1, 0.14);
  }

  /** Compute exact world-space horizontal span and middle row of all active keycaps */
  private getKeyboardSpanBounds(): { minX: number; maxX: number; midY: number; midZ: number } {
    this.root.updateWorldMatrix(true, true);
    let minX = Infinity;
    let maxX = -Infinity;
    let sumY = 0;
    let sumZ = 0;
    let count = 0;
    for (const cap of this.keycaps.values()) {
      cap.mesh.getWorldPosition(this.tempVec);
      if (this.tempVec.x < minX) minX = this.tempVec.x;
      if (this.tempVec.x > maxX) maxX = this.tempVec.x;
      sumY += this.tempVec.y;
      sumZ += this.tempVec.z;
      count++;
    }
    if (count === 0) {
      return { minX: -0.45, maxX: 0.6, midY: 0.065, midZ: 0.21 };
    }
    return {
      minX,
      maxX,
      midY: sumY / count + 0.026,
      midZ: sumZ / count,
    };
  }

  /** Evenly split the entire active keyboard width into 3 visual zones (0=left, 1=center, 2=right) */
  public getKeyboardZoneHomePosition(zoneIndex: 0 | 1 | 2): THREE.Vector3 {
    const { minX, maxX, midY, midZ } = this.getKeyboardSpanBounds();
    const frac = (zoneIndex * 2 + 1) / 6; // 1/6, 3/6, 5/6
    return new THREE.Vector3(THREE.MathUtils.lerp(minX, maxX, frac), midY + 0.034, midZ);
  }

  /** Map any pressed keycap to one of the 3 evenly divided horizontal keyboard zones (0=left, 1=center, 2=right) */
  public getKeyThirdZone(code: string): 0 | 1 | 2 {
    const pos = this.getKeyWorldPosition(code);
    const { minX, maxX } = this.getKeyboardSpanBounds();
    if (!pos) return 1;
    const span = Math.max(0.05, maxX - minX);
    const normX = THREE.MathUtils.clamp((pos.x - minX) / span, 0, 1);
    if (normX < 1 / 3) return 0;
    if (normX < 2 / 3) return 1;
    return 2;
  }

  public getMouseGripWorldPosition(): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    this.mouseGroup.getWorldPosition(this.tempVec);
    // Rest palm on back/center of mouse shell while fingers reach toward outward (+Z) buttons
    this.tempVec.y += 0.086;
    this.tempVec.z += 0.005;
    return this.tempVec.clone();
  }

  public setMouseButton(button: MouseButtonName, pressed: boolean): void {
    if (button === "left") {
      this.mouseLeftTarget = pressed ? 1 : 0;
    } else if (button === "right") {
      this.mouseRightTarget = pressed ? 1 : 0;
    } else if (button === "middle" && pressed) {
      this.mouseWheelGlow = 1.0;
    } else if (button === "x1") {
      this.mouseSide1Target = pressed ? 1 : 0;
    } else if (button === "x2") {
      this.mouseSide2Target = pressed ? 1 : 0;
    }
  }

  public applyMouseMotion(dx: number, dy: number, nx: number, ny: number, wheel: number): void {
    // Character faces +Z: gentle compact mouse glide so the arm stays comfortable and clip-free
    const xDir = this.mirrorDesk ? 1 : -1;
    const padX = THREE.MathUtils.clamp((nx * 0.065 + dx * 0.00028) * xDir, -0.07, 0.07);
    const padZ = THREE.MathUtils.clamp(-(ny * 0.065 + dy * 0.00028), -0.07, 0.07);
    this.mouseTargetOffset.set(padX, padZ);

    if (wheel !== 0) {
      this.mouseWheelSpin += Math.sign(wheel) * 1.4;
      this.mouseWheelGlow = 1.0;
    }
  }

  public update(dt: number): void {
    const pressLerp = 1 - Math.exp(-32 * dt);
    const glowDecay = 1 - Math.exp(-7 * dt);

    for (const cap of this.keycaps.values()) {
      cap.currentPress = THREE.MathUtils.lerp(cap.currentPress, cap.targetPress, pressLerp);
      cap.mesh.position.y = cap.restY - cap.currentPress * 0.016;

      if (cap.targetPress === 0 && cap.glow > 0.001) {
        cap.glow = THREE.MathUtils.lerp(cap.glow, 0, glowDecay);
      }
      cap.topMaterial.emissiveIntensity = cap.glow * 0.65;
    }

    const mouseLerp = 1 - Math.exp(-16 * dt);
    this.mouseCurrentOffset.lerp(this.mouseTargetOffset, mouseLerp);
    this.mouseGroup.position.set(
      this.mouseBasePos.x + this.mouseCurrentOffset.x,
      this.mouseBasePos.y,
      this.mouseBasePos.z + this.mouseCurrentOffset.y
    );

    this.mouseLeftPress = THREE.MathUtils.lerp(this.mouseLeftPress, this.mouseLeftTarget, pressLerp);
    this.mouseRightPress = THREE.MathUtils.lerp(this.mouseRightPress, this.mouseRightTarget, pressLerp);
    this.mouseSide1Press = THREE.MathUtils.lerp(this.mouseSide1Press, this.mouseSide1Target, pressLerp);
    this.mouseSide2Press = THREE.MathUtils.lerp(this.mouseSide2Press, this.mouseSide2Target, pressLerp);

    if (this.mouseLeftBtn) {
      this.mouseLeftBtn.position.y = this.mouseLeftBaseY - this.mouseLeftPress * 0.008;
      this.mouseLeftBtn.rotation.x = this.mouseLeftPress * 0.045;
    }
    if (this.mouseRightBtn) {
      this.mouseRightBtn.position.y = this.mouseRightBaseY - this.mouseRightPress * 0.008;
      this.mouseRightBtn.rotation.x = this.mouseRightPress * 0.045;
    }
    if (this.mouseSideBtn1) {
      this.mouseSideBtn1.position.x = this.mouseSide1BaseX - this.mouseSide1Press * 0.004;
    }
    if (this.mouseSideBtn2) {
      this.mouseSideBtn2.position.x = this.mouseSide2BaseX - this.mouseSide2Press * 0.004;
    }

    for (const m of this.mouseLeftMats) {
      m.emissive.setHex(0x1fd468);
      m.emissiveIntensity = this.mouseLeftPress * 0.42;
    }
    for (const m of this.mouseRightMats) {
      m.emissive.setHex(0x6e86ff);
      m.emissiveIntensity = this.mouseRightPress * 0.42;
    }

    if (Math.abs(this.mouseWheelSpin) > 0.001) {
      const step = this.mouseWheelSpin * Math.min(1, dt * 10);
      if (this.mouseWheel) {
        this.mouseWheel.rotation.x += step;
      }
      this.mouseWheelSpin -= step;
    }
    this.mouseWheelGlow = THREE.MathUtils.lerp(this.mouseWheelGlow, 0, glowDecay);
    for (const m of this.mouseGlowMats) {
      m.emissiveIntensity = 0.45 + this.mouseWheelGlow * 1.4;
    }

    // Animate floating character popups rising cleanly from pressed keycaps
    for (let i = this.activeFloatingChars.length - 1; i >= 0; i--) {
      const item = this.activeFloatingChars[i];
      item.age += dt;
      const t = item.age / item.duration;
      if (t >= 1) {
        this.floatingCharGroup.remove(item.sprite);
        item.mat.dispose();
        this.activeFloatingChars.splice(i, 1);
        continue;
      }
      // Smooth ease-out rise + gentle pop-in scale + smooth fade-out
      const easeOut = 1 - (1 - t) * (1 - t);
      item.sprite.position.set(
        item.startPos.x + item.driftX * easeOut,
        item.startPos.y + easeOut * 0.32,
        item.startPos.z + 0.03
      );
      const popScale =
        t < 0.14
          ? THREE.MathUtils.lerp(0.08, 0.21, t / 0.14)
          : THREE.MathUtils.lerp(0.21, 0.165, (t - 0.14) / 0.86);
      item.sprite.scale.setScalar(popScale);
      item.mat.opacity = t < 0.62 ? 1.0 : Math.max(0, 1 - (t - 0.62) / 0.38);
    }
  }
}
