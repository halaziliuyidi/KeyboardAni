import * as THREE from "three";
import type { CatCoatId } from "../types/settings";
import type {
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
    rim: "#43434C",
    sticker: "#F6F6F3",
    eyeRing: "#EAB73C",
    eyePupil: null,
    lid: "#EAB73C",
    nose: "#E899AD",
    smile: "#EAB73C",
    whisker: "rgba(242, 238, 226, 0.80)",
    mouth: "#A32A38",
    blush: null,
    rimStrength: 0.82,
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
    rimStrength: 0.34,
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
    rimStrength: 0.32,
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
    rimStrength: 0.32,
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
    rimStrength: 0.34,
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
    rimStrength: 0.34,
  },
};

const TAIL_SAMPLES = 26;
const TAIL_RADIAL = 14;
const ARM_SAMPLES = 22;
const ARM_RADIAL = 14;
const NECK_SAMPLES = 14;
const NECK_RADIAL = 20;

interface SpringScalar {
  value: number;
  vel: number;
}

interface SpringVec3 {
  value: THREE.Vector3;
  vel: THREE.Vector3;
}

/**
 * Second-order damped harmonic oscillator (semi-implicit Euler with 240Hz substeps),
 * inspired by brocketdesign/cat-cursor's Pose.spring for silky, frame-rate-independent motion.
 */
function stepSpringScalar(
  s: SpringScalar,
  goal: number,
  rate: number,
  damping: number,
  dt: number
): void {
  const safeDt = Math.min(dt, 0.05);
  const steps = Math.max(1, Math.ceil(safeDt * 240));
  const h = safeDt / steps;
  const w2 = rate * rate;
  const denom = 1 + 2 * damping * rate * h;
  for (let i = 0; i < steps; i++) {
    s.vel = (s.vel + w2 * h * (goal - s.value)) / denom;
    s.value += s.vel * h;
  }
}

function stepSpringVec3(
  s: SpringVec3,
  goal: THREE.Vector3,
  rate: number,
  damping: number,
  dt: number
): void {
  const safeDt = Math.min(dt, 0.05);
  const steps = Math.max(1, Math.ceil(safeDt * 240));
  const h = safeDt / steps;
  const w2 = rate * rate;
  const denom = 1 + 2 * damping * rate * h;
  for (let i = 0; i < steps; i++) {
    s.vel.x = (s.vel.x + w2 * h * (goal.x - s.value.x)) / denom;
    s.vel.y = (s.vel.y + w2 * h * (goal.y - s.value.y)) / denom;
    s.vel.z = (s.vel.z + w2 * h * (goal.z - s.value.z)) / denom;
    s.value.x += s.vel.x * h;
    s.value.y += s.vel.y * h;
    s.value.z += s.vel.z * h;
  }
}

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
  // 0=body/neck, 1=head, 2=earL(-X), 3=earR(+X), 4=armL, 5=armR, 6=tail, 7=hindFoot, 8=foldedHaunch
  uniform int uPartId;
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
        vLocalPos.x * (26.0 / 0.276),
        vLocalPos.y * (20.0 / 0.228),
        vLocalPos.z * (21.5 / 0.232)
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
        // Delicate tapered 3-stripe forehead M-mark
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
      if (f > 0.86 || fract(f * 5.2 + 0.12) < 0.34) {
        return uStripeColor;
      }
      return uFurColor;
    }

    // ---------------- CHUBBY SEAMLESS FORELEG ARMS & PAWS (4=Left, 5=Right) ----------------
    if (uPartId == 4 || uPartId == 5) {
      float f = clamp(vUv.y, 0.0, 1.0);
      if (uCoatId == 2) return uFurColor;
      // Cute fluffy bright socks on paws for Silver & Mackerel
      if ((uCoatId == 4 || uCoatId == 5) && f > 0.72) {
        float sock = smoothstep(0.72, 0.79, f);
        return mix(uFurColor, uCreamColor, sock);
      }
      if (uCoatId == 3) {
        if (uPartId == 5 && f > 0.10 && f < 0.36) return uAccentColor;
        return uFurColor;
      }
      // Delicate slender tabby foreleg cuffs
      float band = fract(f * 3.2 + 0.14);
      if (f > 0.22 && f < 0.66 && band < 0.22) {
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

    // ---------------- SEATED BODY & FOLDED HAUNCHES (uPartId == 0 or 8) ----------------
    if (uCoatId == 2) return uFurColor;
    // Seated body lives in y in [0.0, 0.38]; scale cleanly into classic pattern coordinates
    vec3 bp = vec3(vLocalPos.x * 96.0, vLocalPos.y * 102.0, vLocalPos.z * 96.0);
    float u = bp.y;
    float ax = abs(bp.x);

    if (uCoatId == 3) {
      // Calico smooth organic rounded charcoal + orange patches
      float blackPatch = ((bp.x - 15.0) * (bp.x - 15.0)) / 145.0 + ((u - 11.5) * (u - 11.5)) / 135.0;
      if (blackPatch < 1.0 && bp.z < 11.5 + 3.0 * sin(u * 0.2)) {
        return uStripeColor;
      }
      float amberRight = ((bp.x - 14.0) * (bp.x - 14.0)) / 140.0 + ((u - 25.0) * (u - 25.0)) / 115.0;
      if (amberRight < 1.0 && bp.z < 14.0) {
        return uAccentColor;
      }
      float amberLeft = ((bp.x + 15.5) * (bp.x + 15.5)) / 125.0 + ((u - 14.0) * (u - 14.0)) / 95.0;
      if (amberLeft < 1.0 && bp.z > 1.0) {
        return uAccentColor;
      }
      return uFurColor;
    }

    // Silver Tabby (4): clean light chest/belly + flank classic bullseye + delicate side stripes
    if (uCoatId == 4) {
      float bellyOval = (bp.x * bp.x) / 140.0 + ((u - 15.5) * (u - 15.5)) / 175.0;
      float bellyMask = (bp.z > 4.5 && uPartId == 0) ? (1.0 - smoothstep(0.82, 1.08, bellyOval)) : 0.0;
      vec3 col = mix(uFurColor, uCreamColor, bellyMask);

      // Classic American Shorthair bullseye swirl on seated flanks & haunches
      if (ax > 11.5 && u > 3.0 && u < 26.0) {
        float du = u - 12.5;
        float dz = bp.z + 1.0;
        float r2 = du * du + dz * dz;
        if (r2 < 13.0 || (r2 > 42.0 && r2 < 86.0)) {
          return uStripeColor;
        }
      }
      float wave = (u + 2.3 * sin(bp.x * 0.16) + 1.2) / 8.8;
      float flankFade = smoothstep(7.0, 13.5, ax);
      float halfW = 0.115 * flankFade;
      if (u > 4.0 && u < 35.0 && abs(wave - round(wave)) < halfW && bellyMask < 0.35) {
        col = uStripeColor;
      }
      return col;
    }

    // Mackerel Tabby (5): warm cream tummy + delicate crisp tabby stripes on flanks & haunches
    if (uCoatId == 5) {
      float bellyOval = (bp.x * bp.x) / 138.0 + ((u - 15.5) * (u - 15.5)) / 170.0;
      float bellyMask = (bp.z > 4.5 && uPartId == 0) ? (1.0 - smoothstep(0.82, 1.08, bellyOval)) : 0.0;
      vec3 col = mix(uFurColor, uCreamColor, bellyMask);

      float wave = (u + 2.1 * sin(bp.x * 0.18) + 1.0) / 7.5;
      float flankFade = smoothstep(6.5, 13.0, ax);
      float halfW = 0.125 * flankFade;
      if (u > 4.0 && u < 36.0 && abs(wave - round(wave)) < halfW && bellyMask < 0.35) {
        col = uStripeColor;
      }
      return col;
    }

    // Orange Tabby (1): delicate warm curved flank stripes (clean bright chest!)
    float wave = (u + 2.4 * sin(bp.x * 0.17) + 1.0) / 8.0;
    float flankFade = smoothstep(7.5, 13.8, ax);
    if (u > 4.0 && u < 35.0 && abs(wave - round(wave)) < 0.125 * flankFade) {
      return uStripeColor;
    }
    return uFurColor;
  }

  void main() {
    vec3 base = evalCoatColor();

    // Clean luminous cel color with cat-cursor-style gentle grounding gradient near the floor
    float hemi = clamp(vWorldNormal.y * 0.5 + 0.5, 0.0, 1.0);
    float groundShade = (uPartId == 0 || uPartId == 8 || uPartId == 7)
      ? mix(0.955, 1.0, smoothstep(0.0, 0.22, vLocalPos.y))
      : 1.0;
    float lightMul = (uCoatId == 0) ? 1.0 : mix(0.975, 1.015, hemi) * groundShade;
    vec3 col = base * lightMul;

    // Crisp PawCursor / cat-cursor style internal depth-crease rim lines on overlapping parts
    float ndotv = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);
    float rimWidth = 0.0;
    float rimBias = 0.80;
    if (uPartId == 1) {
      rimWidth = 0.19;
      float neckFade = 1.0 - 0.78 * smoothstep(-0.05, -0.75, vWorldNormal.y) * smoothstep(0.55, 0.0, abs(vWorldNormal.x));
      rimBias = (smoothstep(0.25, -0.45, vWorldNormal.y) * 0.48 + 0.32) * neckFade;
    } else if (uPartId == 8) {
      // Soft seated-haunch crease so folded sitting thighs clearly read against the belly even on Black Cat!
      rimWidth = 0.24;
      rimBias = 0.76 * smoothstep(-0.35, 0.25, vWorldNormal.z);
    } else if (uPartId == 7) {
      // Crisp rim on resting hind paws
      rimWidth = 0.28;
      rimBias = 0.86;
    } else if (uPartId == 4 || uPartId == 5) {
      // Crisp rim on foreground front paws & forelegs
      rimWidth = 0.27;
      rimBias = 0.86;
    } else if (uPartId != 0) {
      rimWidth = 0.24;
      rimBias = 0.78;
    }

    if (rimWidth > 0.0) {
      float edgeMask = smoothstep(rimWidth, rimWidth * 0.40, ndotv);
      float rimFactor = edgeMask * rimBias * uRimStrength;
      col = mix(col, uRimColor, clamp(rimFactor, 0.0, 0.82));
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
  const rx = 0.276;
  const ry = 0.228;
  const rz = 0.232;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    // Soft mochi cheek fullness on lower half (uy in [-0.75, 0.15])
    const cheekPuff = 1.0 + 0.075 * Math.exp(-Math.pow((uy + 0.28) / 0.44, 2));
    // Gentle flat-soft cozy crown so ears sit naturally like a cute plush bun
    const crownSoft = uy > 0 ? 1.0 - 0.03 * uy * uy : 1.0;
    pos.setXYZ(
      i,
      ux * rx * cheekPuff,
      uy * ry * crownSoft,
      uz * rz * (1.0 + 0.02 * (cheekPuff - 1.0))
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a classic upright-seated ("端坐") feline body inspired by brocketdesign/cat-cursor's `sit()`:
 * - Flat-cushioned grounded rump resting solidly on the invisible seat plane (y = 0.0)
 * - Deeper, curvier lower back & plump seated rump (-Z) so the 3/4 oblique silhouette reads unmistakably as a sitting cat
 * - Graceful diagonal taper upward and forward (+Z) into a slender, proud kitten chest!
 */
function createSeatedCatBodyGeometry(): THREE.BufferGeometry {
  const rings = 34;
  const segs = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yMin = 0.0;
  const yMax = 0.37;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = THREE.MathUtils.lerp(yMin, yMax, t);

    let rx: number;
    let rz: number;
    if (t < 0.12) {
      // Soft flat-bottomed sitting cushion resting cleanly on the invisible seat plane
      const k = t / 0.12;
      const s = Math.pow(Math.sin(k * Math.PI * 0.5), 0.70);
      rx = 0.003 + 0.205 * s;
      rz = 0.003 + 0.228 * s;
    } else if (t < 0.42) {
      // Plump, rounded seated rump & curved feline lower back (prominent in 3/4 oblique view!)
      const k = (t - 0.12) / 0.30;
      const swell = Math.sin(k * Math.PI);
      rx = 0.205 + 0.012 * swell;
      rz = 0.228 + 0.016 * swell;
    } else if (t < 0.88) {
      // Graceful feline sitting taper into narrower upright chest
      const k = (t - 0.42) / 0.46;
      const ease = k * k * (3 - 2 * k);
      rx = THREE.MathUtils.lerp(0.205, 0.146, ease);
      rz = THREE.MathUtils.lerp(0.228, 0.144, ease);
    } else {
      // Smooth rounded upper chest dome meeting the flexible neck
      const k = (t - 0.88) / 0.12;
      const c = Math.cos(k * Math.PI * 0.5);
      rx = Math.max(0.003, 0.146 * c);
      rz = Math.max(0.003, 0.144 * c);
    }

    // Classic cat-cursor diagonal sit spine: rump tucked back (-0.072 Z), chest upright & forward (+0.048 Z)
    const spineEase = t * t * (3 - 2 * t);
    const zCenter = THREE.MathUtils.lerp(-0.072, 0.048, spineEase);

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Graceful C-curve feline back arch (-Z) & gentle soft chest puff (+Z)
      const backBulge = sa < 0 ? 1.0 + 0.11 * Math.sin((1 - t) * Math.PI * 0.85) * (-sa) : 1.0;
      const chestPuff = sa > 0 ? 1.0 + 0.05 * Math.sin(t * Math.PI) * sa : 1.0;
      const x = ca * rx;
      const z = zCenter + sa * rz * backBulge * chestPuff;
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
 * Create a plump folded sitting cat hind thigh (haunch) resting solidly on y = 0.
 * Sculpted with a clear curved thigh-to-knee profile so it shines in 3/4 oblique view!
 */
function createSeatedHaunchGeometry(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 26, 22);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    // Sculpted folded feline thigh: fuller toward lower-back rump, tapering softly forward toward bent knee
    const lowerFull = uy < 0 ? 1.0 + 0.16 * (-uy) : 1.0 - 0.15 * uy;
    const kneeShape = uz > 0 ? 1.0 - 0.14 * uz : 1.0 + 0.08 * (-uz);
    const x = ux * 0.104 * lowerFull * kneeShape;
    let y = uy * 0.122;
    const z = uz * 0.154 * (uy < 0 ? 1.08 : 0.94);

    // Flatten bottom gently so the folded thigh rests cleanly on the invisible seat plane
    if (y < -0.090) {
      y = -0.090 + (y + 0.090) * 0.22;
    }

    // Subtle organic slant: thigh hugs rump and angles forward toward the tucked hind paw
    const rotY = side * 0.24;
    const cy = Math.cos(rotY);
    const sy = Math.sin(rotY);
    const rx = x * cy + z * sy;
    const rz = -x * sy + z * cy;

    const rotZ = -side * 0.14;
    const cz = Math.cos(rotZ);
    const sz = Math.sin(rotZ);
    const fx = rx * cz - y * sz;
    const fy = rx * sz + y * cz;

    pos.setXYZ(i, fx + side * 0.156, Math.max(0.002, fy + 0.108), rz - 0.036);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a cute grounded resting hind cat paw (flat sole on y = 0, plump rounded toes in front).
 */
function createSeatedHindPawGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 22, 18);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const toeFull = uz > 0 ? 1.0 + 0.12 * uz : 1.0 - 0.08 * (-uz);
    const x = ux * 0.068 * toeFull;
    let y = uy * 0.046;
    const z = uz * 0.098;
    if (y < -0.034) {
      y = -0.034 + (y + 0.034) * 0.2;
    }
    pos.setXYZ(i, x, y + 0.038, z);
  }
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

  const earH = 0.174;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = t * earH;
    const cx = sideSign * (0.012 * Math.sin(t * Math.PI) + 0.006 * t);
    const cz = -0.008 * t;
    const tipRound =
      t > 0.72
        ? Math.pow(Math.max(0, Math.cos(((t - 0.72) / 0.28) * Math.PI * 0.5)), 0.62)
        : 1.0;
    const widthCurve = Math.pow(1 - t * 0.74, 0.72) * tipRound;
    const rx = Math.max(0.002, 0.104 * widthCurve);
    const rz = Math.max(0.002, 0.070 * widthCurve);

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
  const rx = 0.280;
  const ry = 0.232;
  const rz = 0.236;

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
 * Native 3D Procedural Kawaii Seated Sticker Cat Avatar inspired by PawCursor & brocketdesign/cat-cursor:
 * - Grounded neat upright-seated ("端坐") feline silhouette: plump wide haunches, resting hind paws & ground-curled tail
 * - Silky 240Hz second-order damped spring physics & elastic squash-and-stretch on every paw tap and pose shift
 * - Compact cute feline forepaws reaching smoothly from the front chest to pat the keyboard & mouse
 * - Stencil-masked unbroken outer sticker outline + soft overlap crease lines across all 6 authentic cat coats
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
        stencilWrite: true,
        stencilWriteMask: 0x00,
        stencilRef: 1,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp,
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

  // ---------------- VOID-SEATED OBLIQUE CAT RIG HIERARCHY (y = 0 IS INVISIBLE CHAIR SEAT!) ----------------
  // Squash-and-stretch rig root anchored right at invisible seat plane y = 0 (no tabletop shadow!)
  const squashGroup = new THREE.Group();
  squashGroup.name = "SeatedSquashGroup";
  root.add(squashGroup);

  // Classic 3/4 oblique cat-sit turn (like Tuxedo in brocketdesign/cat-cursor):
  // Body sits at -26° showing curved feline back, plump rump, folded hind leg & sweeping tail,
  // while neck & head gently counter-turn toward the viewer and keyboard!
  const OBLIQUE_YAW = -0.46;

  const hips = new THREE.Bone();
  hips.name = "hips";
  hips.position.set(0, 0.0, 0);
  hips.rotation.y = OBLIQUE_YAW;
  squashGroup.add(hips);

  const spine = new THREE.Bone();
  spine.name = "spine";
  spine.position.set(0, 0.145, -0.022);
  spine.userData.hitZone = "body";
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = "chest";
  chest.position.set(0, 0.145, 0.058);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = "neck";
  neck.position.set(0, 0.075, 0.020);
  neck.rotation.y = 0.14;
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = "head";
  head.position.set(0, 0.036, 0.014);
  head.rotation.y = 0.24;
  head.userData.hitZone = "head";
  neck.add(head);

  // ---------------- SEATED TEARDROP BODY + FOLDED HAUNCHES + RESTING HIND PAWS ----------------
  // Attached to grounded `hips` so the seated bottom, folded thighs, and resting hind feet
  // STAY FIRMLY SEATED on the invisible chair plane while the upper chest, neck, head, and front paws sway & tap!
  const bodySpaceGroup = new THREE.Group();
  bodySpaceGroup.position.set(0, 0, 0);
  bodySpaceGroup.userData.hitZone = "body";
  hips.add(bodySpaceGroup);

  const bodyGeo = trackGeo(createSeatedCatBodyGeometry());
  addStickerPart(bodySpaceGroup, bodyGeo, 0, 0.020, "body");

  // Two plump folded hind thighs (haunches) hugging the lower left & right flanks of the seated rump
  for (const side of [-1, 1] as const) {
    const haunchGeo = trackGeo(createSeatedHaunchGeometry(side));
    addStickerPart(bodySpaceGroup, haunchGeo, 8, 0.019, "body");
  }

  // Two adorable resting hind paws tucked right beside the front-lower sides of the seated body
  const hindFootGeo = trackGeo(createSeatedHindPawGeometry());
  for (const side of [-1, 1] as const) {
    const foot = addStickerPart(bodySpaceGroup, hindFootGeo, 7, 0.017, "body");
    foot.solid.position.set(side * 0.148, 0.002, 0.118);
    foot.solid.rotation.set(0.0, side * 0.30, 0);
    foot.outline.position.copy(foot.solid.position);
    foot.outline.rotation.copy(foot.solid.rotation);
  }

  // Dynamic smooth neck/upper-chest bridge connecting grounded body cleanly to the swaying head
  const neckTubeGeo = trackGeo(createCappedTubeGeometry(NECK_SAMPLES, NECK_RADIAL));
  addStickerPart(bodySpaceGroup, neckTubeGeo, 0, 0.020, "body");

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
    return THREE.MathUtils.lerp(0.158, 0.132, ease);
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

    neckCtrlPts[0].set(_nChest.x * 0.45, Math.max(0.22, _nChest.y - 0.03), _nChest.z - 0.008);
    neckCtrlPts[1].copy(_nChest).lerp(_nNeck, 0.55);
    neckCtrlPts[2].copy(_nNeck).lerp(_nHead, 0.48);
    neckCtrlPts[3].set(_nHead.x, _nHead.y - 0.02, _nHead.z - 0.01);

    evalCatmullRom(neckCtrlPts, neckSamplePts);
    updateCappedTubeGeometry(neckTubeGeo, neckSamplePts, NECK_RADIAL, neckRadiusAt);
  };

  // ---------------- MOCHI KAWAII KITTEN HEAD ----------------
  const headGeo = trackGeo(createKittenHeadGeometry());
  const headMeshGroup = new THREE.Group();
  headMeshGroup.position.set(0, 0.132, 0.010);
  headMeshGroup.userData.hitZone = "head";
  head.add(headMeshGroup);

  addStickerPart(headMeshGroup, headGeo, 1, 0.020, "head");

  // ---------------- COZY ROUNDED ANIMATED KITTEN EARS ----------------
  const leftEarBone = new THREE.Bone();
  leftEarBone.name = "ear_L";
  leftEarBone.position.set(-0.142, 0.142, -0.014);
  leftEarBone.rotation.set(0.05, 0.08, 0.24);
  headMeshGroup.add(leftEarBone);

  const rightEarBone = new THREE.Bone();
  rightEarBone.name = "ear_R";
  rightEarBone.position.set(0.142, 0.142, -0.014);
  rightEarBone.rotation.set(0.05, -0.08, -0.24);
  headMeshGroup.add(rightEarBone);

  const earGeoL = trackGeo(createCatEarGeometry(-1));
  const earGeoR = trackGeo(createCatEarGeometry(1));
  addStickerPart(leftEarBone, earGeoL, 2, 0.018, "head");
  addStickerPart(rightEarBone, earGeoR, 3, 0.018, "head");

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
  const hpOutlineMat = makeOutlineMat(0.015);

  const bandGeo = trackGeo(new THREE.TorusGeometry(0.290, 0.021, 12, 32, Math.PI * 1.04));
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

  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.081, 0.054, 24));
  cupGeo.rotateZ(Math.PI * 0.5);
  const padGeo = trackGeo(new THREE.TorusGeometry(0.070, 0.023, 12, 24));
  padGeo.rotateY(Math.PI * 0.5);
  const glowRingGeo = trackGeo(new THREE.TorusGeometry(0.054, 0.011, 10, 24));
  glowRingGeo.rotateY(Math.PI * 0.5);

  for (const side of [-1, 1] as const) {
    const cup = new THREE.Mesh(cupGeo, hpShellMat);
    cup.position.set(side * 0.286, -0.015, -0.028);
    cup.renderOrder = 20;
    cup.userData.hitZone = "head";
    hpGroup.add(cup);

    const cupOut = new THREE.Mesh(cupGeo, hpOutlineMat);
    cupOut.position.copy(cup.position);
    cupOut.renderOrder = 21;
    cupOut.raycast = () => {};
    hpGroup.add(cupOut);

    const pad = new THREE.Mesh(padGeo, hpPadMat);
    pad.position.set(side * 0.258, -0.015, -0.028);
    pad.renderOrder = 20;
    hpGroup.add(pad);

    const glow = new THREE.Mesh(glowRingGeo, hpGlowMat);
    glow.position.set(side * 0.316, -0.015, -0.028);
    glow.renderOrder = 22;
    hpGroup.add(glow);
  }

  // ---------------- SILKY SPRING-DRIVEN SEATED CAT FOREPAWS (2 FRONT PAWS) ----------------
  // Attached in `bodySpaceGroup` so the two compact kitten forepaws emerge seamlessly from the narrow
  // front chest and tap the keyboard/mouse with cat-cursor-style 240Hz spring physics!
  const leftArmGeo = trackGeo(createCappedTubeGeometry(ARM_SAMPLES, ARM_RADIAL));
  const rightArmGeo = trackGeo(createCappedTubeGeometry(ARM_SAMPLES, ARM_RADIAL));
  addStickerPart(bodySpaceGroup, leftArmGeo, 4, 0.017, "body");
  addStickerPart(bodySpaceGroup, rightArmGeo, 5, 0.017, "body");

  const leftShoulderAnchor = new THREE.Object3D();
  leftShoulderAnchor.position.set(-0.106, -0.020, 0.094);
  chest.add(leftShoulderAnchor);

  const rightShoulderAnchor = new THREE.Object3D();
  rightShoulderAnchor.position.set(0.106, -0.020, 0.094);
  chest.add(rightShoulderAnchor);

  // Cute chubby seated cat foreleg & rounded mitten paw profile (compact & soft, never noodly!)
  const armRadiusAt = (t: number): number => {
    const base = THREE.MathUtils.lerp(0.062, 0.047, Math.pow(t, 0.72));
    const pawBulb = Math.exp(-Math.pow((t - 0.92) / 0.16, 2)) * 0.015;
    return base + pawBulb;
  };

  // Neat seated cat front-paw resting spots right in front of the oblique chest on the invisible seat plane!
  const REST_PAW_L = new THREE.Vector3(-0.076, 0.048, 0.194);
  const REST_PAW_R = new THREE.Vector3(0.076, 0.048, 0.194);

  const leftPawSpring: SpringVec3 = {
    value: REST_PAW_L.clone(),
    vel: new THREE.Vector3(),
  };
  const rightPawSpring: SpringVec3 = {
    value: REST_PAW_R.clone(),
    vel: new THREE.Vector3(),
  };
  const squashSpring: SpringScalar = { value: 0, vel: 0 };
  const loafSpring: SpringScalar = { value: 0, vel: 0 };
  const tailSideSpring: SpringScalar = { value: 0.88, vel: 0 };
  const tailCurlSpring: SpringScalar = { value: 0.15, vel: 0 };
  const tailUpSpring: SpringScalar = { value: -0.04, vel: 0 };

  let animTime = 0;
  let tailWavePhase = 0;
  let prevState: ProceduralAvatarContext["state"] = "IDLE";
  let prevLeftStrike = 0;
  let prevRightStrike = 0;
  let prevMouseStrike = 0;

  const armCtrlPts = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const armSamplePts = Array.from({ length: ARM_SAMPLES }, () => new THREE.Vector3());
  const _shLocal = new THREE.Vector3();
  const _goalL = new THREE.Vector3();
  const _goalR = new THREE.Vector3();
  const _tmpTarget = new THREE.Vector3();
  const _invRoot = new THREE.Matrix4();

  const updateForelegTube = (
    shoulderAnchor: THREE.Object3D,
    pawLocal: THREE.Vector3,
    geo: THREE.BufferGeometry,
    side: -1 | 1,
    liftRatio: number
  ) => {
    shoulderAnchor.getWorldPosition(_shLocal);
    _shLocal.applyMatrix4(_invBodySpace);

    const dx = pawLocal.x - _shLocal.x;
    const dy = pawLocal.y - _shLocal.y;
    const dz = pawLocal.z - _shLocal.z;
    const reachDist = Math.hypot(dx, dy, dz);

    // Subtle organic outward flare only when reaching wide across the desk (e.g. mouse or far keys)
    const wideReach = THREE.MathUtils.clamp((reachDist - 0.36) / 0.50, 0, 1);
    const sideFlare = side * (0.015 + wideReach * 0.028);

    // Root tucked seamlessly into the front chest
    armCtrlPts[0].set(_shLocal.x - side * 0.030, _shLocal.y + 0.008, _shLocal.z - 0.032);

    // Upper foreleg curves gently forward & downward from the void-seated chest onto the desk
    const mid1Y = Math.max(
      0.048,
      THREE.MathUtils.lerp(_shLocal.y, pawLocal.y, 0.44 + wideReach * 0.12) +
        0.014 -
        wideReach * 0.018 +
        liftRatio * 0.024
    );
    armCtrlPts[1].set(
      THREE.MathUtils.lerp(_shLocal.x, pawLocal.x, 0.36) + sideFlare,
      mid1Y,
      THREE.MathUtils.lerp(_shLocal.z, pawLocal.z, 0.42) + 0.024 + wideReach * 0.028
    );

    // Wrist curves smoothly forward right above the keycaps before planting the rounded mitten paw
    const wristY = Math.max(
      0.028,
      THREE.MathUtils.lerp(_shLocal.y, pawLocal.y, 0.78 + wideReach * 0.06) +
        0.008 +
        liftRatio * 0.018
    );
    armCtrlPts[2].set(
      THREE.MathUtils.lerp(_shLocal.x, pawLocal.x, 0.78) + sideFlare * 0.32,
      wristY,
      THREE.MathUtils.lerp(_shLocal.z, pawLocal.z, 0.80) + 0.016 + wideReach * 0.016
    );

    // Plump kitten paw pad resting cleanly on target (allows reaching down to desk keycaps from elevated seat!)
    armCtrlPts[3].set(pawLocal.x, Math.max(0.014, pawLocal.y), pawLocal.z + 0.014);

    evalCatmullRom(armCtrlPts, armSamplePts);
    updateCappedTubeGeometry(geo, armSamplePts, ARM_RADIAL, armRadiusAt);
  };

  // ---------------- GROUND-SWEEPING CURLED SEATED CAT TAIL (cat-cursor sit() style!) ----------------
  const tailTubeGeo = trackGeo(createCappedTubeGeometry(TAIL_SAMPLES, TAIL_RADIAL));
  addStickerPart(bodySpaceGroup, tailTubeGeo, 6, 0.017, "body");

  const tailPts = Array.from({ length: TAIL_SAMPLES }, () => new THREE.Vector3());
  const tailRadiusAt = (t: number): number =>
    THREE.MathUtils.lerp(0.046, 0.026, Math.pow(t, 0.82));

  const updateSeatedTail = (dt: number, ctx?: ProceduralAvatarContext) => {
    const state = ctx?.state ?? "IDLE";
    const speedNorm = ctx?.typingSpeedNorm ?? 0;
    const musicBeat = ctx?.musicBeatPhase ?? 0;
    const musicActive = ctx?.musicActive ?? false;

    const rate =
      state === "SLEEPING"
        ? 0.85
        : state === "PETTING"
          ? 4.4
          : state === "LISTENING"
            ? 2.8
            : 1.55 + speedNorm * 2.1;
    tailWavePhase += Math.min(dt, 0.05) * rate;

    // Target tail pose (inspired by cat-cursor sit() & loaf(): sweeps out along invisible seat and curls gently up!)
    let targetUp = -0.04 + Math.max(0, Math.sin(animTime * 1.1)) * 0.07;
    let targetCurl = 0.135 + Math.max(0, Math.sin(animTime * 1.3)) * 0.065;
    let targetSide = 0.88 + Math.sin(animTime * 0.95) * 0.12;
    let waveAmp = 0.08;

    if (state === "SLEEPING") {
      targetUp = -0.09;
      targetCurl = 0.05;
      targetSide = 1.08;
      waveAmp = 0.025;
    } else if (state === "PETTING") {
      targetUp = 0.22;
      targetCurl = 0.20;
      targetSide = 0.78 + Math.sin(tailWavePhase) * 0.20;
      waveAmp = 0.15;
    } else if (state === "LISTENING") {
      targetUp = 0.10 + Math.sin(musicBeat) * 0.12;
      targetCurl = 0.18;
      targetSide = 0.82 + Math.sin(musicBeat * 0.5) * 0.22;
      waveAmp = 0.14;
    } else if (state === "TYPING" || state === "MOUSING") {
      targetUp = 0.02 + speedNorm * 0.10;
      targetCurl = 0.15 + speedNorm * 0.05;
      targetSide = 0.86 + Math.sin(tailWavePhase * 0.65) * (0.12 + speedNorm * 0.10);
      waveAmp = 0.10 + speedNorm * 0.08;
    } else if (musicActive) {
      targetSide += Math.sin(musicBeat * 0.5) * 0.14;
    }

    stepSpringScalar(tailUpSpring, targetUp, 9.5, 0.68, dt);
    stepSpringScalar(tailCurlSpring, targetCurl, 8.5, 0.68, dt);
    stepSpringScalar(tailSideSpring, targetSide, 9.5, 0.58, dt);

    // Integrate chain outward from low seated rump base (y ≈ 0.052) in 3/4 oblique cat space
    const segLen = 0.50 / (TAIL_SAMPLES - 1);
    let px = 0.088;
    let py = 0.050;
    let pz = -0.185;
    let el = tailUpSpring.value;
    let sd = tailSideSpring.value;
    const baseSideCurl = 0.14 + Math.sin(animTime * 0.9 - 0.8) * 0.06;

    tailPts[0].set(px, py, pz);
    for (let i = 1; i < TAIL_SAMPLES; i++) {
      const u = i / (TAIL_SAMPLES - 1);
      const dx = Math.cos(el) * Math.sin(sd);
      const dy = Math.sin(el);
      const dz = -Math.cos(el) * Math.cos(sd);
      px += dx * segLen;
      py = Math.max(0.036, py + dy * segLen);
      pz += dz * segLen;
      tailPts[i].set(px, py, pz);

      const share = (7.2 / (TAIL_SAMPLES - 1)) * (0.48 + 0.95 * u);
      el += tailCurlSpring.value * share;
      sd += (baseSideCurl + waveAmp * Math.sin(tailWavePhase * 1.4 - u * 3.2)) * share;
    }

    updateCappedTubeGeometry(tailTubeGeo, tailPts, TAIL_RADIAL, tailRadiusAt);
  };

  // ---------------- CALIBRATION (Seated obliquely in open void behind desk, full body & hind legs visible!) ----------------
  const basePosition = new THREE.Vector3(0.16, 0.06, -0.37);
  root.position.copy(basePosition);
  root.updateWorldMatrix(true, true);
  _invBodySpace.copy(bodySpaceGroup.matrixWorld).invert();
  updateNeckTube();
  updateForelegTube(leftShoulderAnchor, leftPawSpring.value, leftArmGeo, -1, 0);
  updateForelegTube(rightShoulderAnchor, rightPawSpring.value, rightArmGeo, 1, 0);
  updateSeatedTail(0.016);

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

    // 1. Delicate Classic 6 Cat Whiskers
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

    // 2. Soft Rosy Cheek Blush right under outer eye corners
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

    // 3. Big Glossy Derpy-Cute Round Eyes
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
          faceCtx.fillStyle = pal.eyePupil;
          faceCtx.beginPath();
          faceCtx.ellipse(0, 0, rx - 3.0, Math.max(2, ry - 3.0), 0, 0, Math.PI * 2);
          faceCtx.fill();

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
          faceCtx.fillStyle = "#060608";
          faceCtx.beginPath();
          faceCtx.ellipse(0, 0, rx - 3.2, Math.max(2, ry - 3.2), 0, 0, Math.PI * 2);
          faceCtx.fill();
        }

        faceCtx.strokeStyle = pal.eyeRing;
        faceCtx.lineWidth = pal.eyePupil ? 6.4 : 7.6;
        faceCtx.beginPath();
        faceCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        faceCtx.stroke();
        faceCtx.restore();
      }
    }

    // 4. Dainty Squishy Kitten Nose + Compact ':3' Smile
    const mx = w * 0.5 + lookDx * 0.82;
    const noseY = eyeBaseY + 11 + lookDy * 0.65;
    const mouthOpen = Math.max(
      happyVal * 0.85,
      musicLevel > 0.45 ? (musicLevel - 0.45) * 0.9 + musicBass * 0.45 : 0
    );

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

    const smileW = 13.5 + happyVal * 2.5;
    const smileDip = 9.0 + happyVal * 2.0 - sleepVal * 2.5;
    const lipTopY = noseY + 4.0;
    faceCtx.strokeStyle = pal.smile;
    faceCtx.lineWidth = 3.9;
    faceCtx.beginPath();
    faceCtx.moveTo(mx, noseY + 1.8);
    faceCtx.lineTo(mx, lipTopY + 2.8);
    faceCtx.moveTo(mx, lipTopY + 2.8);
    faceCtx.bezierCurveTo(
      mx - smileW * 0.18,
      lipTopY + smileDip + 1.5,
      mx - smileW * 0.86,
      lipTopY + smileDip + 1.0,
      mx - smileW,
      lipTopY + 1.2
    );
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

  // ---------------- PER-FRAME SILKY SPRING & SEATED CAT ANIMATION UPDATE ----------------
  const updateProcedural = (dt: number, ctx: ProceduralAvatarContext) => {
    const safeDt = Math.min(dt, 0.05);
    animTime += safeDt;

    // 1. State transition & paw-tap squash-and-stretch kicks (cat-cursor Pose.swift style!)
    if (ctx.state !== prevState) {
      if (ctx.state === "SLEEPING") {
        squashSpring.vel -= 0.75;
      } else if (ctx.state === "PETTING" || ctx.state === "LISTENING") {
        squashSpring.vel += 0.65;
      } else if (prevState === "SLEEPING") {
        squashSpring.vel += 0.7;
      }
      prevState = ctx.state;
    }

    if (ctx.leftStrike > 0.5 && prevLeftStrike <= 0.5) {
      squashSpring.vel -= 0.42;
    }
    if (ctx.rightStrike > 0.5 && prevRightStrike <= 0.5) {
      squashSpring.vel -= 0.42;
    }
    if (ctx.mouseStrike > 0.5 && prevMouseStrike <= 0.5) {
      squashSpring.vel -= 0.35;
    }
    prevLeftStrike = ctx.leftStrike;
    prevRightStrike = ctx.rightStrike;
    prevMouseStrike = ctx.mouseStrike;

    const breathe = Math.sin(animTime * 2.2);
    const listeningBounce =
      ctx.listeningBlend > 0.05
        ? Math.sin(ctx.musicBeatPhase) * 0.028 * ctx.listeningBlend * (0.6 + ctx.musicSwayEnv * 0.4)
        : 0;
    const isSleeping = ctx.state === "SLEEPING";
    const targetLoaf = isSleeping ? 1.0 : 0.0;
    stepSpringScalar(loafSpring, targetLoaf, 7.5, 0.84, safeDt);

    const targetSquash =
      breathe * 0.012 +
      listeningBounce -
      loafSpring.value * 0.075 +
      (ctx.state === "PETTING" ? Math.sin(animTime * 5.2) * 0.018 : 0);
    stepSpringScalar(squashSpring, targetSquash, 18.0, 0.44, safeDt);

    const sq = THREE.MathUtils.clamp(squashSpring.value, -0.14, 0.14);
    squashGroup.scale.set(1 - sq * 0.46, 1 + sq, 1 - sq * 0.46);

    // Subtle cozy loaf settle when sleeping (chest & head tuck down closer to seated paws!)
    const loaf = loafSpring.value;
    spine.position.set(0, 0.145 - loaf * 0.036, -0.022 + loaf * 0.018);
    chest.position.set(0, 0.145 - loaf * 0.032, 0.058 + loaf * 0.016);
    headMeshGroup.position.set(0, 0.132 - loaf * 0.022, 0.010 + loaf * 0.012);

    // Refresh matrices after spine/chest/squash adjustments
    root.updateWorldMatrix(true, true);
    _invRoot.copy(root.matrixWorld).invert();
    _invBodySpace.copy(bodySpaceGroup.matrixWorld).invert();

    // 2. Compute smooth silky targets for both front paws in bodySpaceGroup local space
    const leftIsMouse = ctx.mouseActive && ctx.mouseSide === "screenLeft";
    const rightIsMouse = ctx.mouseActive && ctx.mouseSide === "screenRight";
    const leftTyping =
      ctx.state === "TYPING" && !leftIsMouse && (ctx.leftActivity > 0.04 || ctx.leftStrike > 0.01);
    const rightTyping =
      ctx.state === "TYPING" && !rightIsMouse && (ctx.rightActivity > 0.04 || ctx.rightStrike > 0.01);
    const anyTyping = leftTyping || rightTyping;

    const computePawGoal = (
      side: -1 | 1,
      restPos: THREE.Vector3,
      worldDeskTarget: THREE.Vector3,
      isMouse: boolean,
      isTyping: boolean,
      strike: number,
      out: THREE.Vector3
    ): { rate: number; damping: number } => {
      // Base neat seated rest position right in front of the oblique chest on the invisible chair plane
      out.copy(restPos);
      out.y += breathe * 0.004;

      if (ctx.state === "SLEEPING") {
        // Tuck paws snugly together under sleepy chin (cat-cursor loaf style)
        out.set(side * 0.062, 0.040, 0.172);
      } else if (ctx.state === "PETTING") {
        // Adorable gentle alternating biscuit-kneading right in front of the chest!
        const knead = Math.max(0, Math.sin(animTime * 6.2 + (side < 0 ? 0 : Math.PI)));
        out.set(side * 0.078, 0.050 + knead * 0.032, 0.194 + knead * 0.016);
      } else if (isMouse) {
        // Smoothly glide paw forward & down onto the 3D mouse with crisp click dip
        _tmpTarget.copy(ctx.mouseTarget).applyMatrix4(_invBodySpace);
        out.copy(_tmpTarget);
        out.y = Math.max(0.014, out.y - ctx.mouseStrike * 0.014);
      } else if (isTyping) {
        // Crisp cat-cursor pat-pat arc directly onto the pressed keycap!
        _tmpTarget.copy(worldDeskTarget).applyMatrix4(_invBodySpace);
        out.copy(_tmpTarget);
        out.y = Math.max(0.020, out.y + strike * 0.034);
      } else if (anyTyping) {
        // Companion paw hovers playfully ready right over its side of the keyboard
        out.set(side * 0.105, 0.062 + Math.sin(animTime * 4.5 + side) * 0.008, 0.29);
      }

      // Blend cleanly into the 6 music listening dances whenever listening
      if (ctx.listeningBlend > 0.005) {
        _tmpTarget.copy(worldDeskTarget).applyMatrix4(_invBodySpace);
        out.lerp(_tmpTarget, ctx.listeningBlend);
      }

      // Adaptive spring rate & damping (snappy when tapping keys, silky smooth when resting/dancing!)
      if (isTyping) {
        return { rate: 42 + ctx.typingSpeedNorm * 14, damping: 0.86 };
      }
      if (isMouse) {
        return { rate: 34, damping: 0.88 };
      }
      if (ctx.listeningBlend > 0.1) {
        return { rate: 26, damping: 0.78 };
      }
      return { rate: 15, damping: 0.84 };
    };

    const tuneL = computePawGoal(
      -1,
      REST_PAW_L,
      ctx.leftTarget,
      leftIsMouse,
      leftTyping,
      ctx.leftStrike,
      _goalL
    );
    const tuneR = computePawGoal(
      1,
      REST_PAW_R,
      ctx.rightTarget,
      rightIsMouse,
      rightTyping,
      ctx.rightStrike,
      _goalR
    );

    stepSpringVec3(leftPawSpring, _goalL, tuneL.rate, tuneL.damping, safeDt);
    stepSpringVec3(rightPawSpring, _goalR, tuneR.rate, tuneR.damping, safeDt);

    // 3. Rebuild smooth procedural tubes (neck, both seated forepaws, ground-curled tail) & face
    updateNeckTube();
    updateForelegTube(
      leftShoulderAnchor,
      leftPawSpring.value,
      leftArmGeo,
      -1,
      Math.max(ctx.leftStrike, ctx.listeningBlend * 0.6)
    );
    updateForelegTube(
      rightShoulderAnchor,
      rightPawSpring.value,
      rightArmGeo,
      1,
      Math.max(ctx.rightStrike, ctx.listeningBlend * 0.6)
    );
    updateSeatedTail(safeDt, ctx);

    if (faceDirty) {
      drawFace();
    }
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
    // Front paws & tail are driven by our silky 240Hz spring solver in updateProcedural
    screenLeftArm: null,
    screenRightArm: null,
    tailBones: [],
    screenLeftEar: { bone: leftEarBone, restQuat: leftEarBone.quaternion.clone() },
    screenRightEar: { bone: rightEarBone, restQuat: rightEarBone.quaternion.clone() },
    earOffsetLocal: new THREE.Vector3(0.31, 0.13, -0.02),
    pawClearanceY: 0.022,
    maxIkStretch: 1.52,
    torsoRadiusX: 0.225,
    torsoRadiusZ: 0.195,
    torsoCenterOffsetZ: -0.02,
    bellyMinY: 0.02,
    bellyMaxY: 0.36,
    armClearance: 0.052,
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
    updateProcedural,
    matchedBones: [
      "hips",
      "spine",
      "chest",
      "neck",
      "head",
      "ear_L",
      "ear_R",
      "seatedForepaw_L(spring)",
      "seatedForepaw_R(spring)",
      "seatedTail(spring)",
    ],
    dispose() {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
