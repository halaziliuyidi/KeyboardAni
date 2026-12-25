import * as THREE from "three";
import type { CatCoatId } from "../types/settings";
import type {
  ArmChainRig,
  ExpressionDriver,
  ProceduralAvatarContext,
  RiggedAvatar,
} from "./SkeletonAdapter";

interface CoatPalette {
  id: number; // 0=black, 1=orange, 2=snow, 3=calico, 4=silver, 5=mackerel
  fur: string;
  stripe: string;
  accent: string; // secondary patch (amber for calico)
  cream: string; // soft muzzle/belly/paws for silver & mackerel
  rim: string;
  sticker: string;
  eyeRing: string;
  eyePupil: string | null; // null = iconic hollow golden ring for Black Cat
  lid: string;
  nose: string;
  smile: string;
  whisker: string;
  mouth: string;
  blush: string | null;
  rimStrength: number;
}

// Colors sampled directly from PawCursor's docs/coats.png for 100% authentic hue & saturation!
const COAT_PALETTES: Record<CatCoatId, CoatPalette> = {
  black: {
    id: 0,
    fur: "#060608",
    stripe: "#060608",
    accent: "#060608",
    cream: "#060608",
    rim: "#3B3B42",
    sticker: "#F6F6F3",
    eyeRing: "#EAB73C",
    eyePupil: null,
    lid: "#EAB73C",
    nose: "#E899AD",
    smile: "#EAB73C",
    whisker: "rgba(242, 238, 226, 0.80)",
    mouth: "#A32A38",
    blush: null,
    rimStrength: 0.78,
  },
  orange: {
    id: 1,
    fur: "#EE8E35",
    stripe: "#C45E14",
    accent: "#C45E14",
    cream: "#FDE7C6",
    rim: "#B4520F",
    sticker: "#F6F6F3",
    eyeRing: "#FFF3D6",
    eyePupil: "#1B0D05",
    lid: "#4A1F06",
    nose: "#D96C5E",
    smile: "#5C270D",
    whisker: "rgba(92, 39, 13, 0.72)",
    mouth: "#821D2A",
    blush: "rgba(255, 118, 128, 0.24)",
    rimStrength: 0.28,
  },
  snow: {
    id: 2,
    fur: "#FFFDF8",
    stripe: "#858994",
    accent: "#858994",
    cream: "#FFFDF8",
    rim: "#9897A4",
    sticker: "#807F8C",
    eyeRing: "#55A5A1",
    eyePupil: "#211C26",
    lid: "#3B3740",
    nose: "#F29BB2",
    smile: "#524E5C",
    whisker: "rgba(94, 90, 106, 0.68)",
    mouth: "#A8445A",
    blush: "rgba(255, 152, 174, 0.28)",
    rimStrength: 0.26,
  },
  calico: {
    id: 3,
    fur: "#FFF1D8",
    stripe: "#28232E",
    accent: "#EB8935",
    cream: "#FFF6E6",
    rim: "#947059",
    sticker: "#8B695B",
    eyeRing: "#E8BA4C",
    eyePupil: "#221A20",
    lid: "#382924",
    nose: "#ED92A2",
    smile: "#4E352A",
    whisker: "rgba(78, 53, 42, 0.70)",
    mouth: "#A84256",
    blush: "rgba(255, 142, 162, 0.26)",
    rimStrength: 0.28,
  },
  silver: {
    id: 4,
    fur: "#B8C2CC",
    stripe: "#475160",
    accent: "#475160",
    cream: "#EEF3F4",
    rim: "#586374",
    sticker: "#F6F6F3",
    eyeRing: "#A7CE6B",
    eyePupil: "#201C24",
    lid: "#343942",
    nose: "#EB92A5",
    smile: "#424B59",
    whisker: "rgba(62, 71, 86, 0.72)",
    mouth: "#A64258",
    blush: "rgba(255, 145, 168, 0.26)",
    rimStrength: 0.28,
  },
  mackerel: {
    id: 5,
    fur: "#B58659",
    stripe: "#503129",
    accent: "#503129",
    cream: "#F6D7A8",
    rim: "#694331",
    sticker: "#F6F6F3",
    eyeRing: "#C0DA72",
    eyePupil: "#211614",
    lid: "#3B241B",
    nose: "#DF847E",
    smile: "#46281E",
    whisker: "rgba(70, 40, 30, 0.72)",
    mouth: "#8F2536",
    blush: "rgba(255, 132, 146, 0.24)",
    rimStrength: 0.28,
  },
};

const TAIL_SAMPLES = 24;
const TAIL_RADIAL = 14;
const ARM_SAMPLES = 22;
const ARM_RADIAL = 14;
const NECK_SAMPLES = 14;
const NECK_RADIAL = 20;

function srgbColor(hex: string): THREE.Color {
  const c = new THREE.Color();
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  c.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
  return c;
}

const SOLID_VERT = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec2 vUv;

  void main() {
    vLocalPos = position;
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    vViewNormal = normalize(normalMatrix * normal);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SOLID_FRAG = /* glsl */ `
  precision highp float;

  uniform int uCoatId;
  uniform int uPartId; // 0=body/haunches, 1=head, 2=earL(-X), 3=earR(+X), 4=armL, 5=armR, 6=tail, 7=hindFoot
  uniform vec3 uFurColor;
  uniform vec3 uStripeColor;
  uniform vec3 uAccentColor;
  uniform vec3 uCreamColor;
  uniform vec3 uRimColor;
  uniform float uRimStrength;

  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec2 vUv;

  vec3 evalCoatColor() {
    // 0 = Black Cat (pure jet ink)
    if (uCoatId == 0) {
      return uFurColor;
    }

    // ---------------- HEAD (uPartId == 1) ----------------
    if (uPartId == 1) {
      // Map mochi kitten head local coords to PawCursor skull units [26, 20, 21.5]
      vec3 p = vec3(
        vLocalPos.x * (26.0 / 0.282),
        vLocalPos.y * (20.0 / 0.232),
        vLocalPos.z * (21.5 / 0.236)
      );
      float ax = abs(p.x);

      // 2 = Snow White with crisp iconic grey forehead heart
      if (uCoatId == 2) {
        if (p.z > 2.5 && p.y > 1.0) {
          float u = ax / 7.8;
          if (u < 1.0) {
            float v = 0.72 * p.z - 0.60 * p.y;
            float topCurve = 0.8 - 4.9 * sqrt(max(0.0, 4.0 * u * (1.0 - u)));
            float botCurve = 9.8 - 9.5 * u * sqrt(u);
            if (v >= topCurve && v <= botCurve) {
              return uStripeColor;
            }
          }
        }
        return uFurColor;
      }

      // 3 = Calico organic dual-patch crown (screen-left charcoal, screen-right marmalade orange)
      if (uCoatId == 3) {
        float divide = 2.6 * sin(0.14 * p.z) + 0.12 * p.y;
        if (p.x < divide - 1.5 && p.y > 2.6 + 0.010 * p.z * p.z - 0.28 * ax) {
          return uStripeColor;
        }
        if (p.x > divide + 1.0 && p.y > 3.2 + 0.008 * p.z * p.z - 0.34 * p.x) {
          return uAccentColor;
        }
        return uFurColor;
      }

      // 1 = Orange, 4 = Silver Tabby, 5 = Mackerel Tabby
      vec3 col = uFurColor;
      if (p.z > 5.0) {
        // Delicate tapered 3-stripe forehead M-mark (matches coats.png!)
        if (p.y > 5.4 && p.y < 17.5) {
          float h = (p.y - 5.4) / 11.5;
          float taper = sin(clamp(h, 0.0, 1.0) * 3.14159);
          float centerHalfW = 1.15 * taper + 0.35;
          float sideOffset = 4.4 + 0.16 * (p.y - 5.4);
          float sideHalfW = 1.05 * taper + 0.25;
          if (ax < centerHalfW || (p.y > 6.2 && abs(ax - sideOffset) < sideHalfW)) {
            col = uStripeColor;
          }
        }

        // Cute fluffy W-shaped double-whisker-pad + chin kitten muzzle for Silver & Mackerel
        // Positioned snugly to cradle the dainty nose & ':3' mouth right between the big eyes!
        if ((uCoatId == 4 || uCoatId == 5) && p.z > 9.0) {
          float lp = ((p.x + 4.8) * (p.x + 4.8)) / 42.0 + ((p.y + 5.8) * (p.y + 5.8)) / 24.0;
          float rp = ((p.x - 4.8) * (p.x - 4.8)) / 42.0 + ((p.y + 5.8) * (p.y + 5.8)) / 24.0;
          float ch = (p.x * p.x) / 68.0 + ((p.y + 10.2) * (p.y + 10.2)) / 28.0;
          float dMuzzle = min(min(lp, rp), ch);
          float muzzleMask = 1.0 - smoothstep(0.84, 1.12, dMuzzle);
          col = mix(col, uCreamColor, muzzleMask);
        }
      }
      return col;
    }

    // ---------------- EARS (uPartId == 2 Left/-X, 3 Right/+X) ----------------
    if (uPartId == 2 || uPartId == 3) {
      if (uCoatId == 3) {
        return uPartId == 2 ? uStripeColor : uAccentColor;
      }
      return uFurColor;
    }

    // ---------------- TAIL (uPartId == 6) ----------------
    if (uPartId == 6) {
      float f = clamp(vUv.y, 0.0, 1.0);
      if (uCoatId == 2) return uFurColor;
      if (uCoatId == 3) {
        if (f > 0.68) return uStripeColor;
        if (f > 0.30) return uAccentColor;
        return uFurColor;
      }
      // Crisp tiger rings + dark tail tip
      if (f > 0.86 || fract(f * 5.0 + 0.12) < 0.34) {
        return uStripeColor;
      }
      return uFurColor;
    }

    // ---------------- CHUBBY SEAMLESS ARMS & PAWS (4=Left, 5=Right) ----------------
    if (uPartId == 4 || uPartId == 5) {
      float f = clamp(vUv.y, 0.0, 1.0);
      if (uCoatId == 2) return uFurColor;
      // Cute fluffy bright socks on paws for Silver & Mackerel
      if ((uCoatId == 4 || uCoatId == 5) && f > 0.74) {
        float sock = smoothstep(0.74, 0.80, f);
        return mix(uFurColor, uCreamColor, sock);
      }
      if (uCoatId == 3) {
        if (uPartId == 5 && f > 0.08 && f < 0.34) return uAccentColor;
        return uFurColor;
      }
      // Delicate slender tabby arm cuffs (2 clean narrow bands, NOT heavy zebra stripes!)
      float band = fract(f * 3.4 + 0.12);
      if (f > 0.22 && f < 0.68 && band < 0.22) {
        return uStripeColor;
      }
      return uFurColor;
    }

    // ---------------- TUCKED SITTING HIND PAWS / FEET (uPartId == 7) ----------------
    if (uPartId == 7) {
      if (uCoatId == 4 || uCoatId == 5) {
        return uCreamColor;
      }
      return uFurColor;
    }

    // ---------------- BODY / TORSO & SITTING HAUNCHES (uPartId == 0) ----------------
    if (uCoatId == 2) return uFurColor;
    vec3 bp = vLocalPos * 88.0;
    float u = bp.y;
    float ax = abs(bp.x);

    if (uCoatId == 3) {
      // Calico smooth organic rounded charcoal + orange patches
      float blackPatch = ((bp.x - 16.5) * (bp.x - 16.5)) / 145.0 + ((u - 10.5) * (u - 10.5)) / 145.0;
      if (blackPatch < 1.0 && bp.z < 11.0 + 3.0 * sin(u * 0.2)) {
        return uStripeColor;
      }
      float amberRight = ((bp.x - 15.5) * (bp.x - 15.5)) / 150.0 + ((u - 25.0) * (u - 25.0)) / 120.0;
      if (amberRight < 1.0 && bp.z < 14.0) {
        return uAccentColor;
      }
      float amberLeft = ((bp.x + 16.5) * (bp.x + 16.5)) / 120.0 + ((u - 14.0) * (u - 14.0)) / 90.0;
      if (amberLeft < 1.0 && bp.z > 2.0) {
        return uAccentColor;
      }
      return uFurColor;
    }

    // Silver Tabby (4): clean light chest/belly + flank classic bullseye + delicate side stripes
    if (uCoatId == 4) {
      float bellyOval = (bp.x * bp.x) / 185.0 + ((u - 10.0) * (u - 10.0)) / 175.0;
      float bellyMask = (bp.z > 6.5) ? (1.0 - smoothstep(0.84, 1.08, bellyOval)) : 0.0;
      vec3 col = mix(uFurColor, uCreamColor, bellyMask);

      // Classic American Shorthair bullseye swirl on flanks
      if (ax > 13.0 && u > 4.0 && u < 28.0) {
        float du = u - 14.5;
        float dz = bp.z - 2.0;
        float r2 = du * du + dz * dz;
        if (r2 < 14.0 || (r2 > 46.0 && r2 < 94.0)) {
          return uStripeColor;
        }
      }
      // Delicate tapered side/chest tabby stripes (leaves upper chest & white tummy clean!)
      float wave = (u + 2.4 * sin(bp.x * 0.16) + 1.2) / 9.4;
      float flankFade = smoothstep(7.5, 14.0, ax);
      float halfW = 0.115 * flankFade;
      if (u > 5.0 && u < 36.0 && abs(wave - round(wave)) < halfW && bellyMask < 0.35) {
        col = uStripeColor;
      }
      return col;
    }

    // Mackerel Tabby (5): warm cream tummy + delicate crisp tabby stripes on flanks
    if (uCoatId == 5) {
      float bellyOval = (bp.x * bp.x) / 180.0 + ((u - 10.0) * (u - 10.0)) / 170.0;
      float bellyMask = (bp.z > 6.5) ? (1.0 - smoothstep(0.84, 1.08, bellyOval)) : 0.0;
      vec3 col = mix(uFurColor, uCreamColor, bellyMask);

      float wave = (u + 2.2 * sin(bp.x * 0.18) + 1.0) / 7.8;
      float flankFade = smoothstep(7.0, 13.5, ax);
      float halfW = 0.125 * flankFade;
      if (u > 5.0 && u < 37.0 && abs(wave - round(wave)) < halfW && bellyMask < 0.35) {
        col = uStripeColor;
      }
      return col;
    }

    // Orange Tabby (1): delicate warm curved flank stripes (clean bright chest like coats.png!)
    float wave = (u + 2.6 * sin(bp.x * 0.17) + 1.0) / 8.4;
    float flankFade = smoothstep(8.0, 14.5, ax);
    if (u > 5.0 && u < 36.0 && abs(wave - round(wave)) < 0.125 * flankFade) {
      return uStripeColor;
    }
    return uFurColor;
  }

  void main() {
    vec3 base = evalCoatColor();

    // Clean luminous cel color (minimal shading so colors stay 100% pure & accurate to coats.png!)
    float hemi = clamp(vWorldNormal.y * 0.5 + 0.5, 0.0, 1.0);
    float lightMul = (uCoatId == 0) ? 1.0 : mix(0.975, 1.015, hemi);
    vec3 col = base * lightMul;

    // Subtle PawCursor-style internal depth-crease rim lines on foreground articulating parts
    float ndotv = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);
    float rimWidth = (uPartId == 0) ? 0.0 : (uPartId == 1 ? 0.19 : 0.26);
    if (rimWidth > 0.0) {
      float edgeMask = smoothstep(rimWidth, rimWidth * 0.42, ndotv);
      float neckFade = (uPartId == 1)
        ? 1.0 - 0.78 * smoothstep(-0.05, -0.75, vWorldNormal.y) * smoothstep(0.55, 0.0, abs(vWorldNormal.x))
        : 1.0;
      float chinBias = (uPartId == 1) ? (smoothstep(0.25, -0.45, vWorldNormal.y) * 0.48 + 0.32) * neckFade : 0.80;
      float rimFactor = edgeMask * chinBias * uRimStrength;
      col = mix(col, uRimColor, clamp(rimFactor, 0.0, 0.80));
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const OUTLINE_VERT = /* glsl */ `
  uniform float uOutlineWidth;

  void main() {
    vec3 extruded = position + normalize(normal) * uOutlineWidth;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
  }
`;

const OUTLINE_FRAG = /* glsl */ `
  precision mediump float;
  uniform vec3 uStickerColor;

  void main() {
    gl_FragColor = vec4(uStickerColor, 1.0);
  }
`;

/**
 * Create a chubby, round, mochi-cheeked kawaii kitten head!
 * Gently fuller on the lower cheeks (dumpling silhouette) and cozy-round across the crown.
 */
function createKittenHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 44, 34);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rx = 0.282;
  const ry = 0.232;
  const rz = 0.236;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    // Soft mochi cheek fullness on lower half (uy in [-0.75, 0.15])
    const cheekPuff = 1.0 + 0.075 * Math.exp(-Math.pow((uy + 0.28) / 0.44, 2));
    // Gentle flat-soft cozy crown so ears sit naturally like a cute plush bun
    const crownSoft = uy > 0 ? 1.0 - 0.03 * uy * uy : 1.0;
    pos.setXYZ(i, ux * rx * cheekPuff, uy * ry * crownSoft, uz * rz * (1.0 + 0.02 * (cheekPuff - 1.0)));
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a full plump pear-shaped sitting cat body with complete rounded bottom cushion
 * so the cat has a 100% complete lower body even when raised above the desk!
 */
function createPearBodyGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 32;
  const yMin = -0.155;
  const yMax = 0.40;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = THREE.MathUtils.lerp(yMin, yMax, t);
    let r: number;
    if (t < 0.16) {
      // Smooth full rounded sitting bottom cushion
      const k = t / 0.16;
      r = 0.004 + 0.274 * Math.sin(k * Math.PI * 0.5);
    } else if (t < 0.52) {
      // Plump lower belly & hips
      const k = (t - 0.16) / 0.36;
      r = 0.274 + 0.014 * Math.sin(k * Math.PI);
    } else if (t < 0.86) {
      const k = (t - 0.52) / 0.34;
      const ease = k * k * (3 - 2 * k);
      r = THREE.MathUtils.lerp(0.274, 0.214, ease);
    } else {
      const k = (t - 0.86) / 0.14;
      r = 0.214 * Math.cos(k * Math.PI * 0.5);
    }
    pts.push(new THREE.Vector2(Math.max(0.002, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.scale(1.08, 1.0, 0.95);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create plump, soft, wide-based kitten ears with super round adorable tips (never spiky!).
 */
function createCatEarGeometry(sideSign: -1 | 1): THREE.BufferGeometry {
  const rings = 20;
  const segs = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const earH = 0.178;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = t * earH;
    const cx = sideSign * (0.012 * Math.sin(t * Math.PI) + 0.006 * t);
    const cz = -0.008 * t;
    // Soft plush rounded kitten ear tip
    const tipRound =
      t > 0.72 ? Math.pow(Math.max(0, Math.cos(((t - 0.72) / 0.28) * Math.PI * 0.5)), 0.62) : 1.0;
    const widthCurve = Math.pow(1 - t * 0.74, 0.72) * tipRound;
    const rx = Math.max(0.002, 0.106 * widthCurve);
    const rz = Math.max(0.002, 0.072 * widthCurve);

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const x = cx + Math.cos(a) * rx;
      const z = cz + Math.sin(a) * rz;
      positions.push(x, y, z);
      uvs.push(j / segs, t);
    }
  }

  const cols = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a curved front-face decal patch hugging the exact mochi kitten head surface!
 */
function createFaceDecalGeometry(): THREE.BufferGeometry {
  const segX = 34;
  const segY = 22;
  const azMax = 1.04;
  const elMin = -0.68;
  const elMax = 0.56;
  const rx = 0.286;
  const ry = 0.236;
  const rz = 0.240;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    const el = THREE.MathUtils.lerp(elMin, elMax, v);
    const cel = Math.cos(el);
    const sel = Math.sin(el);
    const cheekPuff = 1.0 + 0.075 * Math.exp(-Math.pow((sel + 0.28) / 0.44, 2));
    const crownSoft = sel > 0 ? 1.0 - 0.03 * sel * sel : 1.0;

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const az = THREE.MathUtils.lerp(-azMax, azMax, u);
      const ux = Math.sin(az) * cel;
      const uy = sel;
      const uz = Math.cos(az) * cel;
      const x = ux * rx * cheekPuff;
      const y = uy * ry * crownSoft;
      const z = uz * rz * (1.0 + 0.02 * (cheekPuff - 1.0));
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const cols = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a closed rounded-end dynamic tube BufferGeometry with verified outward-facing CCW winding.
 */
function createCappedTubeGeometry(samples: number, radialSegs: number): THREE.BufferGeometry {
  const rings = samples + 4;
  const cols = radialSegs + 1;
  const vertCount = rings * cols;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  for (let i = 0; i < rings; i++) {
    const v = THREE.MathUtils.clamp((i - 2) / (samples - 1), 0, 1);
    for (let j = 0; j < cols; j++) {
      const idx = (i * cols + j) * 2;
      uvs[idx] = j / radialSegs;
      uvs[idx + 1] = v;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const _tTan = new THREE.Vector3();
const _tNorm = new THREE.Vector3();
const _tBinorm = new THREE.Vector3();
const _tRef = new THREE.Vector3();

function updateCappedTubeGeometry(
  geo: THREE.BufferGeometry,
  pts: THREE.Vector3[],
  radialSegs: number,
  radiusAt: (t: number) => number
): void {
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
  const samples = pts.length;
  const rings = samples + 4;
  const cols = radialSegs + 1;

  const prevNorm = new THREE.Vector3();
  let hasPrev = false;

  for (let ring = 0; ring < rings; ring++) {
    const pi = THREE.MathUtils.clamp(ring - 2, 0, samples - 1);
    const t = pi / (samples - 1);
    if (pi === 0) {
      _tTan.subVectors(pts[1], pts[0]);
    } else if (pi === samples - 1) {
      _tTan.subVectors(pts[samples - 1], pts[samples - 2]);
    } else {
      _tTan.subVectors(pts[pi + 1], pts[pi - 1]);
    }
    if (_tTan.lengthSq() < 1e-8) _tTan.set(0, -1, 0);
    else _tTan.normalize();

    if (!hasPrev) {
      if (Math.abs(_tTan.y) < 0.9) _tRef.set(0, 1, 0);
      else _tRef.set(0, 0, 1);
      _tNorm.crossVectors(_tTan, _tRef).normalize();
      prevNorm.copy(_tNorm);
      hasPrev = true;
    } else {
      const dot = prevNorm.dot(_tTan);
      _tNorm.copy(prevNorm).addScaledVector(_tTan, -dot);
      if (_tNorm.lengthSq() < 1e-6) {
        _tRef.set(0, 0, 1);
        _tNorm.crossVectors(_tTan, _tRef);
      }
      _tNorm.normalize();
      prevNorm.copy(_tNorm);
    }
    _tBinorm.crossVectors(_tTan, _tNorm).normalize();

    const baseR = radiusAt(t);
    let r = baseR;
    let capShift = 0;
    let tanBias = 0;

    if (ring === 0) {
      r = 0.0015;
      capShift = -baseR * 0.96;
      tanBias = -0.96;
    } else if (ring === 1) {
      r = baseR * 0.72;
      capShift = -baseR * 0.65;
      tanBias = -0.58;
    } else if (ring === rings - 2) {
      r = baseR * 0.72;
      capShift = baseR * 0.65;
      tanBias = 0.58;
    } else if (ring === rings - 1) {
      r = 0.0015;
      capShift = baseR * 0.96;
      tanBias = 0.96;
    }

    const p = pts[pi];
    for (let j = 0; j < cols; j++) {
      const ang = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rx = _tNorm.x * ca + _tBinorm.x * sa;
      const ry = _tNorm.y * ca + _tBinorm.y * sa;
      const rz = _tNorm.z * ca + _tBinorm.z * sa;

      const radWeight = 1 - Math.abs(tanBias);
      let nx = rx * radWeight + _tTan.x * tanBias;
      let ny = ry * radWeight + _tTan.y * tanBias;
      let nz = rz * radWeight + _tTan.z * tanBias;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;

      const idx = (ring * cols + j) * 3;
      posArr[idx] = p.x + _tTan.x * capShift + rx * r;
      posArr[idx + 1] = p.y + _tTan.y * capShift + ry * r;
      posArr[idx + 2] = p.z + _tTan.z * capShift + rz * r;
      normArr[idx] = nx;
      normArr[idx + 1] = ny;
      normArr[idx + 2] = nz;
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

function evalCatmullRom(ctrl: THREE.Vector3[], out: THREE.Vector3[]): void {
  const n = ctrl.length;
  const total = out.length;
  for (let i = 0; i < total; i++) {
    const u = (i / (total - 1)) * (n - 1);
    const seg = Math.min(n - 2, Math.floor(u));
    const t = u - seg;
    const p0 = ctrl[Math.max(0, seg - 1)];
    const p1 = ctrl[seg];
    const p2 = ctrl[Math.min(n - 1, seg + 1)];
    const p3 = ctrl[Math.min(n - 1, seg + 2)];
    const t2 = t * t;
    const t3 = t2 * t;
    out[i].set(
      0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3)
    );
  }
}

/**
 * Native 3D Procedural Kawaii Sticker Cat Avatar inspired by PawCursor.
 * - Soft mochi-cheeked kitten proportions & cozy wide-based rounded kitten ears
 * - Big expressive glossy round eyes, dainty nose + ':3' cat smile & 6 classic whiskers
 * - Exact PawCursor 6-coat color palette sampled directly from docs/coats.png
 * - Stencil-masked unbroken outer sticker outline + dynamic flexible neck & chubby paw tubes
 */
export function createPawStickerCatAvatar(): RiggedAvatar {
  const root = new THREE.Group();
  root.name = "PawStickerCatRoot";

  const disposables: Array<{ dispose(): void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const sharedUniforms = {
    uCoatId: { value: 0 },
    uFurColor: { value: srgbColor(COAT_PALETTES.black.fur) },
    uStripeColor: { value: srgbColor(COAT_PALETTES.black.stripe) },
    uAccentColor: { value: srgbColor(COAT_PALETTES.black.accent) },
    uCreamColor: { value: srgbColor(COAT_PALETTES.black.cream) },
    uRimColor: { value: srgbColor(COAT_PALETTES.black.rim) },
    uStickerColor: { value: srgbColor(COAT_PALETTES.black.sticker) },
    uRimStrength: { value: COAT_PALETTES.black.rimStrength },
  };

  const makeSolidMat = (partId: number): THREE.ShaderMaterial =>
    trackMat(
      new THREE.ShaderMaterial({
        vertexShader: SOLID_VERT,
        fragmentShader: SOLID_FRAG,
        uniforms: {
          ...sharedUniforms,
          uPartId: { value: partId },
        },
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.ReplaceStencilOp,
      })
    );

  const makeOutlineMat = (width: number): THREE.ShaderMaterial =>
    trackMat(
      new THREE.ShaderMaterial({
        vertexShader: OUTLINE_VERT,
        fragmentShader: OUTLINE_FRAG,
        uniforms: {
          uOutlineWidth: { value: width },
          uStickerColor: sharedUniforms.uStickerColor,
        },
        side: THREE.BackSide,
        depthTest: true,
        depthWrite: false,
        stencilWrite: false,
        stencilRef: 1,
        stencilFunc: THREE.NotEqualStencilFunc,
      })
    );

  const addStickerPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    partId: number,
    outlineWidth: number,
    hitZone: "head" | "body"
  ): { solid: THREE.Mesh; outline: THREE.Mesh } => {
    const solid = new THREE.Mesh(geo, makeSolidMat(partId));
    solid.renderOrder = 20;
    solid.castShadow = true;
    solid.receiveShadow = false;
    solid.userData.hitZone = hitZone;
    parent.add(solid);

    const outline = new THREE.Mesh(geo, makeOutlineMat(outlineWidth));
    outline.renderOrder = 21;
    outline.castShadow = false;
    outline.receiveShadow = false;
    outline.raycast = () => {};
    parent.add(outline);

    return { solid, outline };
  };

  // ---------------- COZY COMPACT CHUBBY SKELETON HIERARCHY ----------------
  const hips = new THREE.Bone();
  hips.name = "hips";
  hips.position.set(0, 0.04, 0);
  root.add(hips);

  const spine = new THREE.Bone();
  spine.name = "spine";
  spine.position.set(0, 0.13, 0);
  spine.userData.hitZone = "body";
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = "chest";
  chest.position.set(0, 0.155, 0.015);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = "neck";
  neck.position.set(0, 0.095, 0.014);
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = "head";
  head.position.set(0, 0.045, 0.012);
  head.userData.hitZone = "head";
  neck.add(head);

  // ---------------- PLUMP PEAR BODY + DYNAMIC FLEXIBLE NECK BRIDGE ----------------
  const bodySpaceGroup = new THREE.Group();
  bodySpaceGroup.position.set(0, -0.145, -0.01);
  bodySpaceGroup.userData.hitZone = "body";
  spine.add(bodySpaceGroup);

  const bodyGeo = trackGeo(createPearBodyGeometry());
  addStickerPart(bodySpaceGroup, bodyGeo, 0, 0.021, "body");

  // Complete full-body sitting cat lower half: chubby tucked hind thighs (haunches) + adorable back paws!
  // Pre-bake haunch positions into geometry vertices so vLocalPos stays in bodySpaceGroup coordinates
  // and stripes / bullseyes / calico patches flow seamlessly across hips & thighs!
  for (const side of [-1, 1] as const) {
    const haunchGeo = trackGeo(new THREE.SphereGeometry(1, 24, 20));
    haunchGeo.scale(0.132, 0.142, 0.145);
    haunchGeo.rotateX(0.12);
    haunchGeo.rotateY(side * 0.22);
    haunchGeo.rotateZ(-side * 0.14);
    haunchGeo.translate(side * 0.205, -0.028, 0.015);
    haunchGeo.computeVertexNormals();
    addStickerPart(bodySpaceGroup, haunchGeo, 0, 0.020, "body");
  }

  const hindFootGeo = trackGeo(new THREE.SphereGeometry(1, 22, 18));
  hindFootGeo.scale(0.080, 0.056, 0.108);
  hindFootGeo.computeVertexNormals();
  for (const side of [-1, 1] as const) {
    const foot = addStickerPart(bodySpaceGroup, hindFootGeo, 7, 0.018, "body");
    foot.solid.position.set(side * 0.155, -0.112, 0.168);
    foot.solid.rotation.set(0.04, side * 0.28, 0);
    foot.outline.position.copy(foot.solid.position);
    foot.outline.rotation.copy(foot.solid.rotation);
  }

  const neckTubeGeo = trackGeo(createCappedTubeGeometry(NECK_SAMPLES, NECK_RADIAL));
  addStickerPart(bodySpaceGroup, neckTubeGeo, 0, 0.021, "body");

  const neckCtrlPts = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const neckSamplePts = Array.from({ length: NECK_SAMPLES }, () => new THREE.Vector3());
  const _invBodySpace = new THREE.Matrix4();
  const _nChest = new THREE.Vector3();
  const _nNeck = new THREE.Vector3();
  const _nHead = new THREE.Vector3();

  const neckRadiusAt = (t: number): number => {
    const ease = t * t * (3 - 2 * t);
    return THREE.MathUtils.lerp(0.228, 0.186, ease);
  };

  const updateNeckTube = () => {
    bodySpaceGroup.updateWorldMatrix(true, true);
    _invBodySpace.copy(bodySpaceGroup.matrixWorld).invert();
    chest.getWorldPosition(_nChest);
    neck.getWorldPosition(_nNeck);
    headMeshGroup.getWorldPosition(_nHead);

    _nChest.applyMatrix4(_invBodySpace);
    _nNeck.applyMatrix4(_invBodySpace);
    _nHead.applyMatrix4(_invBodySpace);

    neckCtrlPts[0].set(_nChest.x, _nChest.y - 0.03, _nChest.z - 0.005);
    neckCtrlPts[1].copy(_nChest).lerp(_nNeck, 0.55);
    neckCtrlPts[2].copy(_nNeck).lerp(_nHead, 0.48);
    neckCtrlPts[3].set(_nHead.x, _nHead.y - 0.015, _nHead.z - 0.01);

    evalCatmullRom(neckCtrlPts, neckSamplePts);
    updateCappedTubeGeometry(neckTubeGeo, neckSamplePts, NECK_RADIAL, neckRadiusAt);
  };

  // ---------------- MOCHI KAWAII KITTEN HEAD ----------------
  const headGeo = trackGeo(createKittenHeadGeometry());
  const headMeshGroup = new THREE.Group();
  headMeshGroup.position.set(0, 0.145, 0.012);
  headMeshGroup.userData.hitZone = "head";
  head.add(headMeshGroup);

  addStickerPart(headMeshGroup, headGeo, 1, 0.021, "head");

  // ---------------- COZY ROUNDED ANIMATED KITTEN EARS ----------------
  const leftEarBone = new THREE.Bone();
  leftEarBone.name = "ear_L";
  leftEarBone.position.set(-0.146, 0.145, -0.014);
  leftEarBone.rotation.set(0.05, 0.08, 0.24);
  headMeshGroup.add(leftEarBone);

  const rightEarBone = new THREE.Bone();
  rightEarBone.name = "ear_R";
  rightEarBone.position.set(0.146, 0.145, -0.014);
  rightEarBone.rotation.set(0.05, -0.08, -0.24);
  headMeshGroup.add(rightEarBone);

  const earGeoL = trackGeo(createCatEarGeometry(-1));
  const earGeoR = trackGeo(createCatEarGeometry(1));
  addStickerPart(leftEarBone, earGeoL, 2, 0.019, "head");
  addStickerPart(rightEarBone, earGeoR, 3, 0.019, "head");

  // ---------------- SKULL-HUGGING FACE EXPRESSION DECAL ----------------
  const faceCanvas = document.createElement("canvas");
  faceCanvas.width = 512;
  faceCanvas.height = 256;
  const faceCtx = faceCanvas.getContext("2d")!;
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  faceTex.minFilter = THREE.LinearFilter;
  faceTex.magFilter = THREE.LinearFilter;
  disposables.push(faceTex);

  const faceGeo = trackGeo(createFaceDecalGeometry());
  const faceMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: faceTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.renderOrder = 22;
  faceMesh.userData.hitZone = "head";
  headMeshGroup.add(faceMesh);

  // ---------------- OPTIONAL CEL-SHADED HEADPHONES ----------------
  const hpGroup = new THREE.Group();
  hpGroup.name = "PawCatHeadphones";
  headMeshGroup.add(hpGroup);

  const hpShellMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#1ED760"),
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    })
  );
  const hpPadMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#13883C"),
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    })
  );
  const hpGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#49F287"),
      toneMapped: false,
    })
  );
  const hpOutlineMat = makeOutlineMat(0.016);

  const bandGeo = trackGeo(new THREE.TorusGeometry(0.296, 0.022, 12, 32, Math.PI * 1.04));
  const bandMesh = new THREE.Mesh(bandGeo, hpShellMat);
  bandMesh.position.set(0, -0.01, -0.048);
  bandMesh.rotation.set(-0.22, 0, -0.02);
  bandMesh.renderOrder = 20;
  bandMesh.userData.hitZone = "head";
  hpGroup.add(bandMesh);

  const bandOut = new THREE.Mesh(bandGeo, hpOutlineMat);
  bandOut.position.copy(bandMesh.position);
  bandOut.rotation.copy(bandMesh.rotation);
  bandOut.renderOrder = 21;
  bandOut.raycast = () => {};
  hpGroup.add(bandOut);

  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.088, 0.084, 0.056, 24));
  cupGeo.rotateZ(Math.PI * 0.5);
  const padGeo = trackGeo(new THREE.TorusGeometry(0.072, 0.024, 12, 24));
  padGeo.rotateY(Math.PI * 0.5);
  const glowRingGeo = trackGeo(new THREE.TorusGeometry(0.056, 0.011, 10, 24));
  glowRingGeo.rotateY(Math.PI * 0.5);

  for (const side of [-1, 1] as const) {
    const cup = new THREE.Mesh(cupGeo, hpShellMat);
    cup.position.set(side * 0.292, -0.015, -0.028);
    cup.renderOrder = 20;
    cup.userData.hitZone = "head";
    hpGroup.add(cup);

    const cupOut = new THREE.Mesh(cupGeo, hpOutlineMat);
    cupOut.position.copy(cup.position);
    cupOut.renderOrder = 21;
    cupOut.raycast = () => {};
    hpGroup.add(cupOut);

    const pad = new THREE.Mesh(padGeo, hpPadMat);
    pad.position.set(side * 0.264, -0.015, -0.028);
    pad.renderOrder = 20;
    hpGroup.add(pad);

    const glow = new THREE.Mesh(glowRingGeo, hpGlowMat);
    glow.position.set(side * 0.323, -0.015, -0.028);
    glow.renderOrder = 22;
    hpGroup.add(glow);
  }

  // ---------------- TWO-BONE IK BONES + CHUBBY PLUMP PAW TUBES ----------------
  const upperLength = 0.275;
  const lowerLength = 0.275;

  const createArmBones = (side: -1 | 1, label: string): ArmChainRig => {
    const upperArm = new THREE.Bone();
    upperArm.name = `${label}_upperArm`;
    upperArm.position.set(side * 0.215, 0.025, 0.065);
    chest.add(upperArm);

    const lowerArm = new THREE.Bone();
    lowerArm.name = `${label}_lowerArm`;
    lowerArm.position.set(0, -upperLength, 0);
    upperArm.add(lowerArm);

    const hand = new THREE.Bone();
    hand.name = `${label}_hand`;
    hand.position.set(0, -lowerLength, 0);
    lowerArm.add(hand);

    return {
      upperArm,
      lowerArm,
      hand,
      restUpperQuat: upperArm.quaternion.clone(),
      restLowerQuat: lowerArm.quaternion.clone(),
      restHandQuat: hand.quaternion.clone(),
      restLowerPos: lowerArm.position.clone(),
      restHandPos: hand.position.clone(),
      upperLength,
      lowerLength,
    };
  };

  const screenLeftArm = createArmBones(-1, "screenLeft");
  const screenRightArm = createArmBones(1, "screenRight");

  const leftArmGeo = trackGeo(createCappedTubeGeometry(ARM_SAMPLES, ARM_RADIAL));
  const rightArmGeo = trackGeo(createCappedTubeGeometry(ARM_SAMPLES, ARM_RADIAL));
  addStickerPart(chest, leftArmGeo, 4, 0.018, "body");
  addStickerPart(chest, rightArmGeo, 5, 0.018, "body");

  const armCtrlPts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const armSamplePts = Array.from({ length: ARM_SAMPLES }, () => new THREE.Vector3());
  const _invChest = new THREE.Matrix4();
  const _p0 = new THREE.Vector3();
  const _p1 = new THREE.Vector3();
  const _p2 = new THREE.Vector3();
  const _p3 = new THREE.Vector3();

  // Chubbier, softer cat-arm silhouette with cute rounded plush paw pad!
  const armRadiusAt = (t: number): number => {
    const base = THREE.MathUtils.lerp(0.078, 0.060, Math.pow(t, 0.72));
    const pawBulb = Math.exp(-Math.pow((t - 0.93) / 0.16, 2)) * 0.017;
    return base + pawBulb;
  };

  const updateArmTube = (arm: ArmChainRig, geo: THREE.BufferGeometry, side: -1 | 1) => {
    arm.upperArm.getWorldPosition(_p0);
    arm.lowerArm.getWorldPosition(_p1);
    arm.hand.getWorldPosition(_p2);

    _p0.applyMatrix4(_invChest);
    _p1.applyMatrix4(_invChest);
    _p2.applyMatrix4(_invChest);

    armCtrlPts[0].set(_p0.x - side * 0.042, _p0.y - 0.01, _p0.z - 0.02);
    armCtrlPts[1].copy(_p0).lerp(_p1, 0.55);
    armCtrlPts[2].copy(_p1).lerp(_p2, 0.45);
    _p3.copy(_p2);
    _p3.y -= 0.008;
    _p3.z += 0.014;
    armCtrlPts[3].copy(_p3);

    evalCatmullRom(armCtrlPts, armSamplePts);
    updateCappedTubeGeometry(geo, armSamplePts, ARM_RADIAL, armRadiusAt);
  };

  const updateBothArms = () => {
    chest.updateWorldMatrix(true, true);
    _invChest.copy(chest.matrixWorld).invert();
    updateArmTube(screenLeftArm, leftArmGeo, -1);
    updateArmTube(screenRightArm, rightArmGeo, 1);
  };

  // ---------------- ANIMATED CURLING CAT TAIL ----------------
  const tailBones: Array<{ bone: THREE.Object3D; restQuat: THREE.Quaternion }> = [];
  const tailSegOffsets: Array<[number, number, number]> = [
    [0.185, 0.085, -0.105],
    [0.105, 0.018, -0.025],
    [0.102, 0.042, 0.012],
    [0.088, 0.078, 0.028],
    [0.062, 0.095, 0.024],
    [0.028, 0.092, 0.012],
  ];
  let tailParent: THREE.Object3D = hips;
  for (let i = 0; i < tailSegOffsets.length; i++) {
    const b = new THREE.Bone();
    b.name = `tail_0${i}`;
    b.position.set(...tailSegOffsets[i]);
    tailParent.add(b);
    tailBones.push({ bone: b, restQuat: b.quaternion.clone() });
    tailParent = b;
  }

  const tailTubeGeo = trackGeo(createCappedTubeGeometry(TAIL_SAMPLES, TAIL_RADIAL));
  addStickerPart(hips, tailTubeGeo, 6, 0.018, "body");

  const tailCtrlPts = tailBones.map(() => new THREE.Vector3());
  const tailSamplePts = Array.from({ length: TAIL_SAMPLES }, () => new THREE.Vector3());
  const _invHips = new THREE.Matrix4();
  const _tmpV = new THREE.Vector3();

  const tailRadiusAt = (t: number): number =>
    THREE.MathUtils.lerp(0.048, 0.028, Math.pow(t, 0.85));

  const updateTailMesh = () => {
    hips.updateWorldMatrix(true, true);
    _invHips.copy(hips.matrixWorld).invert();
    for (let i = 0; i < tailBones.length; i++) {
      tailBones[i].bone.getWorldPosition(_tmpV);
      tailCtrlPts[i].copy(_tmpV).applyMatrix4(_invHips);
    }
    evalCatmullRom(tailCtrlPts, tailSamplePts);
    updateCappedTubeGeometry(tailTubeGeo, tailSamplePts, TAIL_RADIAL, tailRadiusAt);
  };

  // ---------------- CALIBRATION (Cozy forward seating right behind keyboard!) ----------------
  const basePosition = new THREE.Vector3(0.14, -0.085, -0.22);
  root.position.copy(basePosition);
  root.updateWorldMatrix(true, true);
  updateNeckTube();
  updateBothArms();
  updateTailMesh();

  // ---------------- EXPRESSION & COAT STATE ----------------
  let currentCoat: CatCoatId = "black";
  let baseHpColor = new THREE.Color("#1ED760");

  let blinkVal = 0;
  let happyVal = 0;
  let frownVal = 0;
  let sleepVal = 0;
  let gazeX = 0;
  let gazeY = 0;
  let musicLevel = 0;
  let musicBass = 0;
  let faceDirty = true;

  const drawFace = () => {
    faceDirty = false;
    const pal = COAT_PALETTES[currentCoat];
    const w = faceCanvas.width;
    const h = faceCanvas.height;
    faceCtx.clearRect(0, 0, w, h);

    // Golden Kawaii / Derpy-Cute proportions: BIG round lower-centered eyes + tiny ':3' nestled right between!
    const eyeSpan = 65;
    const eyeBaseY = h * 0.56;
    const eyeR = 36;
    const lookDx = THREE.MathUtils.clamp(gazeX, -1, 1) * 11;
    const lookDy = THREE.MathUtils.clamp(gazeY, -1, 1) * 8;

    const closedAmount = Math.max(blinkVal, sleepVal);
    const isHappyArc = happyVal > 0.35 && sleepVal < 0.5;
    const isClosedArc = closedAmount > 0.72;

    faceCtx.lineCap = "round";
    faceCtx.lineJoin = "round";

    // 1. Delicate Classic 6 Cat Whiskers (3 slim curved whiskers neatly framing each chubby cheek)
    faceCtx.strokeStyle = pal.whisker;
    faceCtx.lineWidth = 3.0;
    const whiskerAngles = [-0.20, 0.04, 0.26];
    const whiskerLens = [48, 54, 46];
    const whiskerOffsetsY = [-10, 2, 14];
    for (const side of [-1, 1] as const) {
      const rootX = w * 0.5 + side * 106 + lookDx * 0.3;
      const rootBaseY = eyeBaseY + 18 + lookDy * 0.3;
      for (let i = 0; i < 3; i++) {
        const ang = whiskerAngles[i];
        const len = whiskerLens[i];
        const sy = rootBaseY + whiskerOffsetsY[i];
        const ex = rootX + side * Math.cos(ang) * len;
        const ey = sy + Math.sin(ang) * len;
        const ctrlX = (rootX + ex) * 0.5;
        const ctrlY = (sy + ey) * 0.5 - (i === 0 ? 5 : i === 2 ? -4 : 2);
        faceCtx.beginPath();
        faceCtx.moveTo(rootX, sy);
        faceCtx.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
        faceCtx.stroke();
      }
    }

    // 2. Soft Rosy Cheek Blush right under the outer eye corners (adds instant soft kawaii warmth!)
    if (pal.blush) {
      const blushBoost = happyVal > 0.2 ? 0.22 * happyVal : 0;
      faceCtx.save();
      faceCtx.fillStyle = pal.blush;
      faceCtx.globalAlpha = Math.min(1, 1 + blushBoost * 2.5);
      for (const side of [-1, 1] as const) {
        faceCtx.beginPath();
        faceCtx.ellipse(
          w * 0.5 + side * (eyeSpan + 24) + lookDx * 0.65,
          eyeBaseY + 26 + lookDy * 0.5,
          17,
          9.5,
          0,
          0,
          Math.PI * 2
        );
        faceCtx.fill();
      }
      faceCtx.restore();
    }

    // 3. Big Glossy Derpy-Cute Round Eyes!
    for (const side of [-1, 1] as const) {
      const cx = w * 0.5 + side * eyeSpan + lookDx;
      const cy = eyeBaseY + lookDy;

      if (isHappyArc) {
        faceCtx.strokeStyle = pal.lid;
        faceCtx.lineWidth = 8.6;
        faceCtx.beginPath();
        faceCtx.moveTo(cx - 28, cy + 8);
        faceCtx.quadraticCurveTo(cx, cy - 26, cx + 28, cy + 8);
        faceCtx.stroke();
      } else if (isClosedArc) {
        faceCtx.strokeStyle = pal.lid;
        faceCtx.lineWidth = 8.0;
        faceCtx.beginPath();
        faceCtx.moveTo(cx - 27, cy - 2);
        faceCtx.quadraticCurveTo(cx, cy + (sleepVal > 0.4 ? 17 : 9), cx + 27, cy - 2);
        faceCtx.stroke();
      } else {
        const openScaleY = Math.max(0.14, 1 - closedAmount * 0.92);
        const rx = eyeR;
        const ry = eyeR * openScaleY;

        faceCtx.save();
        faceCtx.translate(cx, cy);
        if (frownVal > 0.05) {
          faceCtx.rotate(side * frownVal * 0.14);
        }

        if (pal.eyePupil) {
          // Huge glossy round dark pupil
          faceCtx.fillStyle = pal.eyePupil;
          faceCtx.beginPath();
          faceCtx.ellipse(0, 0, rx - 3.0, Math.max(2, ry - 3.0), 0, 0, Math.PI * 2);
          faceCtx.fill();

          // Kawaii double specular starlight catchlights (big top-left + tiny bottom-right!)
          if (openScaleY > 0.52) {
            faceCtx.fillStyle = "rgba(255, 255, 255, 0.94)";
            faceCtx.beginPath();
            faceCtx.arc(-rx * 0.30, -ry * 0.28, 7.2, 0, Math.PI * 2);
            faceCtx.fill();

            faceCtx.fillStyle = "rgba(255, 255, 255, 0.72)";
            faceCtx.beginPath();
            faceCtx.arc(rx * 0.26, ry * 0.26, 3.0, 0, Math.PI * 2);
            faceCtx.fill();
          }
        } else {
          // Black Cat: iconic luminous big hollow amber-gold ring over pure jet-black!
          faceCtx.fillStyle = "#060608";
          faceCtx.beginPath();
          faceCtx.ellipse(0, 0, rx - 3.2, Math.max(2, ry - 3.2), 0, 0, Math.PI * 2);
          faceCtx.fill();
        }

        // Crisp luminous PawCursor iris ring
        faceCtx.strokeStyle = pal.eyeRing;
        faceCtx.lineWidth = pal.eyePupil ? 6.4 : 7.6;
        faceCtx.beginPath();
        faceCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        faceCtx.stroke();
        faceCtx.restore();
      }
    }

    // 4. Dainty Squishy Kitten Nose + Compact ':3' Smile Nestled Right Between the Eyes!
    const mx = w * 0.5 + lookDx * 0.82;
    const noseY = eyeBaseY + 11 + lookDy * 0.65;
    const mouthOpen = Math.max(
      happyVal * 0.85,
      musicLevel > 0.45 ? (musicLevel - 0.45) * 0.9 + musicBass * 0.45 : 0
    );

    // Open happy/singing meow mouth tucked neatly under the ':3' upper lip
    if (mouthOpen > 0.18 && sleepVal < 0.4) {
      const m = THREE.MathUtils.clamp((mouthOpen - 0.18) / 0.82, 0, 1);
      const mw = 10 + m * 10;
      const mh = 6 + m * 14;
      const openY = noseY + 11 + mh * 0.38;

      faceCtx.fillStyle = pal.mouth;
      faceCtx.beginPath();
      faceCtx.ellipse(mx, openY, mw, mh, 0, 0, Math.PI * 2);
      faceCtx.fill();

      faceCtx.fillStyle = "#F796A0";
      faceCtx.beginPath();
      faceCtx.ellipse(mx, openY + mh * 0.36, mw * 0.60, mh * 0.42, 0, 0, Math.PI * 2);
      faceCtx.fill();

      if (m > 0.48) {
        faceCtx.fillStyle = "#FFFFFF";
        for (const side of [-1, 1] as const) {
          faceCtx.beginPath();
          faceCtx.moveTo(mx + side * mw * 0.54, openY - mh * 0.60);
          faceCtx.lineTo(mx + side * mw * 0.24, openY - mh * 0.52);
          faceCtx.lineTo(mx + side * mw * 0.38, openY - mh * 0.10);
          faceCtx.closePath();
          faceCtx.fill();
        }
      }
    }

    // Compact dainty ':3' (ω) cat mouth
    const smileW = 13.5 + happyVal * 2.5;
    const smileDip = 9.0 + happyVal * 2.0 - sleepVal * 2.5;
    const lipTopY = noseY + 4.0;
    faceCtx.strokeStyle = pal.smile;
    faceCtx.lineWidth = 3.9;
    faceCtx.beginPath();
    faceCtx.moveTo(mx, noseY + 1.8);
    faceCtx.lineTo(mx, lipTopY + 2.8);
    // Left ω arc
    faceCtx.moveTo(mx, lipTopY + 2.8);
    faceCtx.bezierCurveTo(
      mx - smileW * 0.18,
      lipTopY + smileDip + 1.5,
      mx - smileW * 0.86,
      lipTopY + smileDip + 1.0,
      mx - smileW,
      lipTopY + 1.2
    );
    // Right ω arc
    faceCtx.moveTo(mx, lipTopY + 2.8);
    faceCtx.bezierCurveTo(
      mx + smileW * 0.18,
      lipTopY + smileDip + 1.5,
      mx + smileW * 0.86,
      lipTopY + smileDip + 1.0,
      mx + smileW,
      lipTopY + 1.2
    );
    faceCtx.stroke();

    // Tiny adorable rounded button-triangle kitten nose
    faceCtx.fillStyle = pal.nose;
    faceCtx.beginPath();
    faceCtx.moveTo(mx - 6.0, noseY - 2.4);
    faceCtx.quadraticCurveTo(mx, noseY - 4.4, mx + 6.0, noseY - 2.4);
    faceCtx.quadraticCurveTo(mx + 4.6, noseY + 2.6, mx, noseY + 3.6);
    faceCtx.quadraticCurveTo(mx - 4.6, noseY + 2.6, mx - 6.0, noseY - 2.4);
    faceCtx.closePath();
    faceCtx.fill();

    faceTex.needsUpdate = true;
  };

  const applyCoatPalette = (coat: CatCoatId) => {
    currentCoat = coat in COAT_PALETTES ? coat : "black";
    const pal = COAT_PALETTES[currentCoat];
    sharedUniforms.uCoatId.value = pal.id;
    sharedUniforms.uFurColor.value.copy(srgbColor(pal.fur));
    sharedUniforms.uStripeColor.value.copy(srgbColor(pal.stripe));
    sharedUniforms.uAccentColor.value.copy(srgbColor(pal.accent));
    sharedUniforms.uCreamColor.value.copy(srgbColor(pal.cream));
    sharedUniforms.uRimColor.value.copy(srgbColor(pal.rim));
    sharedUniforms.uStickerColor.value.copy(srgbColor(pal.sticker));
    sharedUniforms.uRimStrength.value = pal.rimStrength;
    faceDirty = true;
  };

  applyCoatPalette("black");
  drawFace();

  const expressions: ExpressionDriver = {
    setBlink(amount) {
      const next = THREE.MathUtils.clamp(amount, 0, 1);
      if (Math.abs(next - blinkVal) > 0.015) {
        blinkVal = next;
        faceDirty = true;
      }
    },
    setHappy(amount) {
      const next = THREE.MathUtils.clamp(amount, 0, 1);
      if (Math.abs(next - happyVal) > 0.015) {
        happyVal = next;
        faceDirty = true;
      }
    },
    setFrown(amount) {
      const next = THREE.MathUtils.clamp(amount, 0, 1);
      if (Math.abs(next - frownVal) > 0.02) {
        frownVal = next;
        faceDirty = true;
      }
    },
    setSleep(amount) {
      const next = THREE.MathUtils.clamp(amount, 0, 1);
      if (Math.abs(next - sleepVal) > 0.015) {
        sleepVal = next;
        faceDirty = true;
      }
    },
    setEyeLook(nx, ny) {
      const lx = THREE.MathUtils.clamp(nx, -1, 1);
      const ly = THREE.MathUtils.clamp(ny, -1, 1);
      if (Math.abs(lx - gazeX) > 0.012 || Math.abs(ly - gazeY) > 0.012) {
        gazeX = lx;
        gazeY = ly;
        faceDirty = true;
      }
    },
    setMusicLevel(level, bass) {
      if (Math.abs(level - musicLevel) > 0.03 || Math.abs(bass - musicBass) > 0.03) {
        musicLevel = level;
        musicBass = bass;
        faceDirty = true;
      }
      const pulse = 1.0 + level * 0.25 + bass * 0.25;
      hpGlowMat.color
        .copy(baseHpColor)
        .offsetHSL(0, 0.08, 0.14 * Math.min(1.5, pulse));
    },
  };

  return {
    name: "贴纸小猫（PawCat 风格）",
    source: "dummy",
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    restSpineQuat: spine.quaternion.clone(),
    restChestQuat: chest.quaternion.clone(),
    restNeckQuat: neck.quaternion.clone(),
    restHeadQuat: head.quaternion.clone(),
    screenLeftArm,
    screenRightArm,
    tailBones,
    screenLeftEar: { bone: leftEarBone, restQuat: leftEarBone.quaternion.clone() },
    screenRightEar: { bone: rightEarBone, restQuat: rightEarBone.quaternion.clone() },
    earOffsetLocal: new THREE.Vector3(0.32, 0.135, -0.02),
    pawClearanceY: 0.022,
    maxIkStretch: 1.52,
    torsoRadiusX: 0.285,
    torsoRadiusZ: 0.245,
    torsoCenterOffsetZ: -0.01,
    bellyMinY: 0.0,
    bellyMaxY: 0.45,
    armClearance: 0.062,
    basePosition,
    baseScale: 1.0,
    expressions,
    setCatCoat(coat: string) {
      applyCoatPalette(coat as CatCoatId);
    },
    setHeadphoneColor(hex: string) {
      baseHpColor = new THREE.Color(hex);
      hpShellMat.color.copy(baseHpColor);
      hpPadMat.color.copy(baseHpColor).multiplyScalar(0.62);
      hpGlowMat.color.copy(baseHpColor).offsetHSL(0, 0.08, 0.16);
    },
    setHeadphonesVisible(visible: boolean) {
      hpGroup.visible = visible;
    },
    updateProcedural(_dt: number, _ctx: ProceduralAvatarContext) {
      updateNeckTube();
      updateBothArms();
      updateTailMesh();
      if (faceDirty) {
        drawFace();
      }
    },
    matchedBones: [
      "hips",
      "spine",
      "chest",
      "neck",
      "head",
      "ear_L",
      "ear_R",
      "screenLeftArm(3)",
      "screenRightArm(3)",
      "tail(6)",
    ],
    dispose() {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
