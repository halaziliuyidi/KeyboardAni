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
    cream: "#FFFBF4",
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
    fur: "#FFAC58",
    stripe: "#E3732B",
    accent: "#E3732B",
    cream: "#FFF4DE",
    rim: "#D96F2E",
    sticker: "#FFFDF9",
    eyeRing: "#FFD678",
    eyePupil: "#241410",
    lid: "#5E2F18",
    nose: "#FF8696",
    smile: "#6E381E",
    whisker: "rgba(116, 62, 34, 0.72)",
    mouth: "#C94B63",
    blush: "rgba(255, 118, 142, 0.56)",
    rimStrength: 0.24,
  },
  snow: {
    id: 2,
    fur: "#FFFBF6",
    stripe: "#F7A2BE",
    accent: "#F7A2BE",
    cream: "#FFF5F7",
    rim: "#E6BCC8",
    sticker: "#F5D6DF",
    eyeRing: "#7BE2DC",
    eyePupil: "#2A2233",
    lid: "#5C495E",
    nose: "#FF8FAE",
    smile: "#6E5469",
    whisker: "rgba(128, 98, 120, 0.68)",
    mouth: "#D96280",
    blush: "rgba(255, 134, 168, 0.58)",
    rimStrength: 0.26,
  },
  calico: {
    id: 3,
    fur: "#FFF7EA",
    stripe: "#44394E",
    accent: "#FF9A4A",
    cream: "#FFFBF3",
    rim: "#D99E7A",
    sticker: "#FFFDF9",
    eyeRing: "#FFD066",
    eyePupil: "#291D26",
    lid: "#523632",
    nose: "#FF8DA2",
    smile: "#6B463C",
    whisker: "rgba(104, 68, 56, 0.70)",
    mouth: "#C9526B",
    blush: "rgba(255, 126, 152, 0.54)",
    rimStrength: 0.24,
  },
  silver: {
    id: 4,
    fur: "#D6E1EF",
    stripe: "#6E7F9E",
    accent: "#6E7F9E",
    cream: "#FBFDFE",
    rim: "#8D9EBA",
    sticker: "#FFFDF9",
    eyeRing: "#9EF07A",
    eyePupil: "#242333",
    lid: "#454E63",
    nose: "#FF92B0",
    smile: "#56617A",
    whisker: "rgba(88, 98, 122, 0.70)",
    mouth: "#C95575",
    blush: "rgba(255, 136, 168, 0.56)",
    rimStrength: 0.24,
  },
  mackerel: {
    id: 5,
    fur: "#DFB17E",
    stripe: "#7A4E36",
    accent: "#7A4E36",
    cream: "#FFF3DB",
    rim: "#A6724C",
    sticker: "#FFFDF9",
    eyeRing: "#CEF274",
    eyePupil: "#261A16",
    lid: "#573828",
    nose: "#FF8D92",
    smile: "#66412E",
    whisker: "rgba(102, 65, 46, 0.70)",
    mouth: "#C44D64",
    blush: "rgba(255, 128, 148, 0.54)",
    rimStrength: 0.24,
  },
};

const TAIL_SAMPLES = 26;
const TAIL_RADIAL = 14;
const ARM_SAMPLES = 22;
const ARM_RADIAL = 14;
const HIND_LEG_SAMPLES = 20;
const HIND_LEG_RADIAL = 14;
const NECK_SAMPLES = 14;
const NECK_RADIAL = 20;

type SelfPlayActivity =
  | "none"
  | "lick_paw"
  | "bat_yarn"
  | "chase_sparkle"
  | "play_tail"
  | "stretch_yawn";

const SELF_PLAY_POOL: Exclude<SelfPlayActivity, "none">[] = [
  "bat_yarn",
  "lick_paw",
  "chase_sparkle",
  "play_tail",
  "stretch_yawn",
];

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
  // 0=slouched body/neck, 1=head, 2=earL(-X), 3=earR(+X), 4=armL, 5=armR, 6=tail, 7=danglingHindLeg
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
    // 0 = Black Cat ("踏雪寻梅" tuxedo black cat: pure jet-black coat + crisp snowy-white paws so every gesture pops!)
    if (uCoatId == 0) {
      if (uPartId == 4 || uPartId == 5) {
        float f = clamp(vUv.y, 0.0, 1.0);
        float mitten = smoothstep(0.56, 0.65, f);
        return mix(uFurColor, uCreamColor, mitten);
      }
      if (uPartId == 8) {
        return uCreamColor;
      }
      return uFurColor;
    }

    // ---------------- HEAD (uPartId == 1) ----------------
    if (uPartId == 1) {
      vec3 p = vec3(
        vLocalPos.x * (26.0 / 0.298),
        vLocalPos.y * (20.0 / 0.236),
        vLocalPos.z * (21.5 / 0.244)
      );
      float ax = abs(p.x);

      // 2 = Strawberry-Milk Snow White with cute pastel-pink forehead heart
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

      // 3 = Calico organic dual-patch crown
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
        // Classic cute tabby forehead stripes ("川" / "M" kitten brow markings!)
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

        // Adorable classic tabby cheek-whisker stripes (unmistakably feline — zero monkey muzzle mask!)
        if (ax > 14.5 && ax < 24.5 && p.z > 2.5) {
          float cheekT = (ax - 14.5) / 10.0;
          float taperC = sin(clamp(cheekT, 0.0, 1.0) * 3.14159);
          float stripe1Y = -1.2 - cheekT * 1.6;
          float stripe2Y = -5.4 - cheekT * 1.4;
          if (abs(p.y - stripe1Y) < 0.95 * taperC + 0.20 || abs(p.y - stripe2Y) < 0.88 * taperC + 0.18) {
            col = uStripeColor;
          }
        }
      }
      return col;
    }

    // ---------------- EARS (uPartId == 2 Left/-X, 3 Right/+X) ----------------
    if (uPartId == 2 || uPartId == 3) {
      vec3 earBase = uFurColor;
      if (uCoatId == 3) {
        earBase = uPartId == 2 ? uStripeColor : uAccentColor;
      }
      // Delicate, slender triangular sakura-pink kitten inner ear (front +Z centered at vUv.x = 0.25)
      float du = abs(vUv.x - 0.25);
      float ty = (vUv.y - 0.14) / 0.62;
      float halfW = mix(0.088, 0.008, clamp(ty, 0.0, 1.0));
      if (ty > 0.0 && ty < 1.0 && du < halfW) {
        float edgeU = 1.0 - smoothstep(halfW * 0.58, halfW, du);
        float edgeY = smoothstep(0.0, 0.16, ty) * (1.0 - smoothstep(0.76, 1.0, ty));
        vec3 innerPink = vec3(1.0, 0.72, 0.80);
        return mix(earBase, innerPink, edgeU * edgeY * 0.70);
      }
      return earBase;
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
      if (f > 0.86 || fract(f * 5.2 + 0.12) < 0.34) {
        return uStripeColor;
      }
      return uFurColor;
    }

    // ---------------- FORELEG ARMS & PAWS (4=Left, 5=Right) ----------------
    if (uPartId == 4 || uPartId == 5) {
      float f = clamp(vUv.y, 0.0, 1.0);
      if (uCoatId == 2) return uFurColor;
      if ((uCoatId == 4 || uCoatId == 5) && f > 0.78) {
        float sock = smoothstep(0.78, 0.87, f) * 0.82;
        return mix(uFurColor, uCreamColor, sock);
      }
      if (uCoatId == 3) {
        if (uPartId == 5 && f > 0.10 && f < 0.36) return uAccentColor;
        return uFurColor;
      }
      float band = fract(f * 3.2 + 0.14);
      if (f > 0.22 && f < 0.68 && band < 0.22) {
        return uStripeColor;
      }
      return uFurColor;
    }

    // ---------------- DANGLING HIND LEGS & SCULPTED KITTEN PAWS UNDER DESK (uPartId == 7, 8) ----------------
    if (uPartId == 7) {
      float f = clamp(vUv.y, 0.0, 1.0);
      if (uCoatId == 2) return uFurColor;
      if (uCoatId == 3) {
        if (f > 0.52 && f < 0.80) return uAccentColor;
        return uFurColor;
      }
      if ((uCoatId == 4 || uCoatId == 5) && f > 0.84) {
        return mix(uFurColor, uCreamColor, smoothstep(0.84, 0.96, f));
      }
      float band = fract(f * 3.8 + 0.15);
      if (f > 0.34 && f < 0.78 && band < 0.24) {
        return uStripeColor;
      }
      return uFurColor;
    }

    if (uPartId == 8) {
      // Sculpted "mangosteen" kitten hind paw with soft plush coat sock tinting
      if (uCoatId == 0 || uCoatId == 2) return uFurColor;
      if (uCoatId == 3) return uFurColor;
      if (uCoatId == 1) {
        // Warm creamy-peach kitten footies for Orange Tabby (never blown-out flat white!)
        return mix(uFurColor, uCreamColor, 0.58);
      }
      // Soft snowy socks for Silver & Mackerel Tabby
      return mix(uFurColor, uCreamColor, 0.78);
    }

    // ---------------- SLOUCHED CHAIR-LOUNGING BODY (uPartId == 0) ----------------
    if (uCoatId == 2) return uFurColor;
    vec3 bp = vec3(vLocalPos.x * 68.0, (vLocalPos.y + 0.02) * 76.0, vLocalPos.z * 68.0);
    float u = bp.y;
    float ax = abs(bp.x);

    if (uCoatId == 3) {
      float blackPatch = ((bp.x - 14.5) * (bp.x - 14.5)) / 145.0 + ((u - 13.0) * (u - 13.0)) / 140.0;
      if (blackPatch < 1.0 && bp.z < 12.0 + 3.0 * sin(u * 0.2)) {
        return uStripeColor;
      }
      float amberRight = ((bp.x - 14.0) * (bp.x - 14.0)) / 145.0 + ((u - 27.0) * (u - 27.0)) / 120.0;
      if (amberRight < 1.0 && bp.z < 14.5) {
        return uAccentColor;
      }
      float amberLeft = ((bp.x + 15.0) * (bp.x + 15.0)) / 125.0 + ((u - 17.0) * (u - 17.0)) / 105.0;
      if (amberLeft < 1.0 && bp.z > 1.0) {
        return uAccentColor;
      }
      return uFurColor;
    }

    // Silver Tabby (4): plush cream belly + flank classic bullseye + delicate side stripes
    if (uCoatId == 4) {
      float bellyOval = (bp.x * bp.x) / 145.0 + ((u - 17.5) * (u - 17.5)) / 190.0;
      float bellyMask = (bp.z > 4.5) ? (1.0 - smoothstep(0.82, 1.08, bellyOval)) : 0.0;
      vec3 col = mix(uFurColor, uCreamColor, bellyMask);

      if (ax > 11.5 && u > 4.0 && u < 29.0) {
        float du = u - 14.5;
        float dz = bp.z + 1.0;
        float r2 = du * du + dz * dz;
        if (r2 < 13.0 || (r2 > 42.0 && r2 < 86.0)) {
          return uStripeColor;
        }
      }
      float wave = (u + 2.3 * sin(bp.x * 0.16) + 1.2) / 8.8;
      float flankFade = smoothstep(7.0, 13.5, ax);
      float halfW = 0.115 * flankFade;
      if (u > 4.0 && u < 36.0 && abs(wave - round(wave)) < halfW && bellyMask < 0.35) {
        col = uStripeColor;
      }
      return col;
    }

    // Mackerel Tabby (5): warm cream tummy + crisp tabby flank stripes
    if (uCoatId == 5) {
      float bellyOval = (bp.x * bp.x) / 142.0 + ((u - 17.5) * (u - 17.5)) / 185.0;
      float bellyMask = (bp.z > 4.5) ? (1.0 - smoothstep(0.82, 1.08, bellyOval)) : 0.0;
      vec3 col = mix(uFurColor, uCreamColor, bellyMask);

      float wave = (u + 2.1 * sin(bp.x * 0.18) + 1.0) / 7.6;
      float flankFade = smoothstep(6.5, 13.0, ax);
      float halfW = 0.125 * flankFade;
      if (u > 4.0 && u < 37.0 && abs(wave - round(wave)) < halfW && bellyMask < 0.35) {
        col = uStripeColor;
      }
      return col;
    }

    // Orange Tabby (1): soft warm creamy belly highlight + delicate curved flank stripes
    float bellyOval = (bp.x * bp.x) / 138.0 + ((u - 16.0) * (u - 16.0)) / 165.0;
    float bellyMask = (bp.z > 5.5) ? (1.0 - smoothstep(0.75, 1.10, bellyOval)) * 0.62 : 0.0;
    vec3 col = mix(uFurColor, uCreamColor, bellyMask);
    float wave = (u + 2.4 * sin(bp.x * 0.17) + 1.0) / 8.2;
    float flankFade = smoothstep(7.5, 13.8, ax);
    if (u > 4.0 && u < 36.0 && abs(wave - round(wave)) < 0.125 * flankFade && bellyMask < 0.25) {
      return uStripeColor;
    }
    return col;
  }

  void main() {
    vec3 base = evalCoatColor();

    vec3 col = base;
    if (uCoatId != 0) {
      // Warm pastel plush cel-shading: soft sunny crown highlight + gentle warm shadow (never muddy!)
      float sun = clamp(dot(normalize(vWorldNormal), normalize(vec3(0.22, 0.84, 0.50))) * 0.5 + 0.5, 0.0, 1.0);
      float plushLight = mix(0.935, 1.035, smoothstep(0.15, 0.88, sun));
      col = base * plushLight;
      // Soft creamy plush sheen on upper crown/cheeks for lively illustration feel
      float sheen = smoothstep(0.76, 0.98, sun) * 0.055;
      col = mix(col, vec3(1.0, 0.985, 0.96), sheen);
    }

    // Crisp cel-shaded internal depth-crease rim lines on overlapping parts
    float ndotv = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);
    float rimWidth = 0.0;
    float rimBias = 0.80;
    if (uPartId == 1) {
      rimWidth = 0.19;
      float neckFade = 1.0 - 0.78 * smoothstep(-0.05, -0.75, vWorldNormal.y) * smoothstep(0.55, 0.0, abs(vWorldNormal.x));
      rimBias = (smoothstep(0.25, -0.45, vWorldNormal.y) * 0.48 + 0.32) * neckFade;
    } else if (uPartId == 7 || uPartId == 8) {
      rimWidth = 0.25;
      rimBias = 0.70;
    } else if (uPartId == 4 || uPartId == 5) {
      rimWidth = 0.26;
      rimBias = 0.78;
    } else if (uPartId != 0) {
      rimWidth = 0.24;
      rimBias = 0.72;
    }

    if (rimWidth > 0.0) {
      float edgeMask = smoothstep(rimWidth, rimWidth * 0.40, ndotv);
      float rimFactor = edgeMask * rimBias * uRimStrength;
      if (uCoatId == 0 && (uPartId == 8 || ((uPartId == 4 || uPartId == 5) && vUv.y > 0.58))) {
        // Keep Black Cat's white mittens & socks bright, clean, and softly contoured
        float sunW = clamp(dot(normalize(vWorldNormal), normalize(vec3(0.22, 0.84, 0.50))) * 0.5 + 0.5, 0.0, 1.0);
        col = base * mix(0.94, 1.02, sunW);
        col = mix(col, vec3(0.76, 0.78, 0.84), clamp(rimFactor * 0.45, 0.0, 0.42));
      } else {
        col = mix(col, uRimColor, clamp(rimFactor, 0.0, 0.82));
      }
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
 */
function createKittenHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 44, 34);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rx = 0.298;
  const ry = 0.236;
  const rz = 0.244;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    // Extra plush chubby cheeks ("发腮") for maximum squishiness!
    const cheekPuff = 1.0 + 0.115 * Math.exp(-Math.pow((uy + 0.30) / 0.44, 2));
    const crownSoft = uy > 0 ? 1.0 - 0.03 * uy * uy : 1.0;
    pos.setXYZ(
      i,
      ux * rx * cheekPuff,
      uy * ry * crownSoft,
      uz * rz * (1.0 + 0.025 * (cheekPuff - 1.0))
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a cozy, plump chonky human-like "office-chair slouch" (办公椅瘫坐) cat body:
 * - Extra-chubby plush seated rump resting comfortably on an invisible office chair behind the desk
 * - Big round mochi tummy curving cozily forward (+Z) right behind the keyboard
 * - Soft plump shoulders gently reclining backward (-Z) into a relaxed, adorable lounging posture!
 */
function createChairSlouchBodyGeometry(): THREE.BufferGeometry {
  const rings = 34;
  const segs = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yMin = -0.04;
  const yMax = 0.49;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = THREE.MathUtils.lerp(yMin, yMax, t);

    let rx: number;
    let rz: number;
    if (t < 0.14) {
      // Wide soft plush cushion seated comfortably on an invisible office chair
      const k = t / 0.14;
      const s = Math.pow(Math.sin(k * Math.PI * 0.5), 0.70);
      rx = 0.004 + 0.312 * s;
      rz = 0.004 + 0.278 * s;
    } else if (t < 0.48) {
      // Big plump chonky slouching cat tummy & cozy hips
      const k = (t - 0.14) / 0.34;
      const swell = Math.sin(k * Math.PI);
      rx = 0.312 + 0.032 * swell;
      rz = 0.278 + 0.034 * swell;
    } else if (t < 0.88) {
      // Soft chubby taper up into plush round shoulders
      const k = (t - 0.48) / 0.40;
      const ease = k * k * (3 - 2 * k);
      rx = THREE.MathUtils.lerp(0.312, 0.214, ease);
      rz = THREE.MathUtils.lerp(0.278, 0.194, ease);
    } else {
      // Soft shoulder dome meeting the plump flexible neck
      const k = (t - 0.88) / 0.12;
      const c = Math.cos(k * Math.PI * 0.5);
      rx = Math.max(0.004, 0.214 * c);
      rz = Math.max(0.004, 0.194 * c);
    }

    // Slouched-in-office-chair spine S-curve:
    // Hips settled lazily, big chubby belly pushing forward (+0.064), upper back reclining comfortably (-0.044)!
    const bellyPush = Math.sin(t * Math.PI) * 0.064;
    const recline = Math.pow(t, 1.48) * -0.044;
    const zCenter = bellyPush + recline;

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Extra adorable plump tummy puff in front (+Z) around mid-belly height
      const tummyPuff = sa > 0 ? 1.0 + 0.175 * Math.exp(-Math.pow((t - 0.34) / 0.24, 2)) * sa : 1.0;
      const x = ca * rx;
      const z = zCenter + sa * rz * tummyPuff;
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
 * Create plump, soft, wide-based kitten ears with super round adorable tips (never spiky!).
 */
function createCatEarGeometry(sideSign: -1 | 1): THREE.BufferGeometry {
  const rings = 20;
  const segs = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const earH = 0.194;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = t * earH;
    const cx = sideSign * (0.015 * Math.sin(t * Math.PI) + 0.010 * t);
    const cz = -0.008 * t;
    const tipRound =
      t > 0.78
        ? Math.pow(Math.max(0, Math.cos(((t - 0.78) / 0.22) * Math.PI * 0.5)), 0.58)
        : 1.0;
    const widthCurve = Math.pow(1 - t * 0.80, 0.76) * tipRound;
    const rx = Math.max(0.002, 0.104 * widthCurve);
    const rz = Math.max(0.002, 0.068 * widthCurve);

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
  const rx = 0.302;
  const ry = 0.240;
  const rz = 0.248;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    const el = THREE.MathUtils.lerp(elMin, elMax, v);
    const cel = Math.cos(el);
    const sel = Math.sin(el);
    const cheekPuff = 1.0 + 0.115 * Math.exp(-Math.pow((sel + 0.30) / 0.44, 2));
    const crownSoft = sel > 0 ? 1.0 - 0.03 * sel * sel : 1.0;

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const az = THREE.MathUtils.lerp(-azMax, azMax, u);
      const ux = Math.sin(az) * cel;
      const uy = sel;
      const uz = Math.cos(az) * cel;
      const x = ux * rx * cheekPuff;
      const y = uy * ry * crownSoft;
      const z = uz * rz * (1.0 + 0.025 * (cheekPuff - 1.0));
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
 * Create a compact, adorable sculpted "mangosteen" (小山竹) kitten hind paw:
 * - Soft rounded oval cushion (slightly wider across the 3 toe knuckles, dainty heel)
 * - Subtle 3-lobe scalloped kitten toes along the upper crest
 * - Slightly flattened front pad face so the pink clover paw-pad & toe beans sit flush and centered!
 */
function createKittenHindPawGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 36, 26);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rx = 0.064;
  const ry = 0.066;
  const rz = 0.044;

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    // Wider across cute toe knuckles (upper half), soft plush round heel (bottom half)
    const widthProfile = 1.0 + 0.11 * Math.tanh(uy * 2.0) - 0.03 * Math.max(0, -uy);

    // 3 soft scalloped kitten toe puffs along the upper front/crest ("小山竹" toe silhouette!)
    const toeBand = Math.exp(-Math.pow((uy - 0.62) / 0.34, 2));
    const toeL = Math.exp(-Math.pow((ux + 0.56) / 0.28, 2));
    const toeM = Math.exp(-Math.pow(ux / 0.28, 2));
    const toeR = Math.exp(-Math.pow((ux - 0.56) / 0.28, 2));
    const toePuff = (toeL * 0.85 + toeM * 1.0 + toeR * 0.85) * toeBand;

    // Gentle cushion flattening on the front pad face (+Z) so pink toe-beans sit flush & neat
    const frontFlat = uz > 0 ? 1.0 - 0.14 * uz * uz : 1.0;

    const x = ux * rx * widthProfile * (1.0 + 0.05 * toePuff);
    const y = uy * ry + toePuff * 0.011;
    const z = uz * rz * frontFlat + (uz > 0 ? toePuff * 0.005 : 0);

    pos.setXYZ(i, x, y, z);
  }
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
 * Native 3D Procedural Kawaii Office-Chair-Slouching Sticker Cat Avatar:
 * - Cozy human-like lounge/slouch in an invisible office chair behind the desk, with two adorable
 *   dangling cat hind legs & pink toe-bean paws peeking out and swinging playfully below the desk!
 * - Silky 240Hz second-order damped spring physics & elastic squash-and-stretch on every motion.
 * - 6 cat-native music listening grooves (paw-licking/face-wash, Bongo-Cat drumming, kneading,
 *   Maneki-neko beckon wave, musical yarn-ball batting, and chair-slouch leg-swing chill).
 * - 5 lively autonomous self-play & feline instinct behaviors during idle (paw-licking & face-wash,
 *   batting a 3D sticker yarn ball, chasing a glowing fluttering sparkle, batting its own tail,
 *   and big feline stretch + yawn).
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

  // ---------------- OFFICE-CHAIR SLOUCH RIG HIERARCHY ----------------
  const squashGroup = new THREE.Group();
  squashGroup.name = "ChairSlouchSquashGroup";
  root.add(squashGroup);

  // Subtle relaxed slouch yaw (-6°) so the lounging cat feels cozy & natural in its invisible chair
  const hips = new THREE.Bone();
  hips.name = "hips";
  hips.position.set(0, 0.0, 0);
  hips.rotation.y = -0.10;
  squashGroup.add(hips);

  const spine = new THREE.Bone();
  spine.name = "spine";
  spine.position.set(0, 0.19, 0.015);
  spine.userData.hitZone = "body";
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = "chest";
  chest.position.set(0, 0.20, -0.018);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = "neck";
  neck.position.set(0, 0.105, 0.006);
  neck.rotation.y = 0.04;
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = "head";
  head.position.set(0, 0.045, 0.012);
  head.rotation.y = 0.06;
  head.userData.hitZone = "head";
  neck.add(head);

  // ---------------- PLUMP SLOUCHED BODY + DANGLING UNDER-DESK HIND LEGS ----------------
  const bodySpaceGroup = new THREE.Group();
  bodySpaceGroup.position.set(0, 0, 0);
  bodySpaceGroup.userData.hitZone = "body";
  hips.add(bodySpaceGroup);

  const bodyGeo = trackGeo(createChairSlouchBodyGeometry());
  addStickerPart(bodySpaceGroup, bodyGeo, 0, 0.020, "body");

  // Dynamic smooth neck bridge connecting slouched shoulders cleanly to the head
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
    return THREE.MathUtils.lerp(0.214, 0.174, ease);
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

    neckCtrlPts[0].set(_nChest.x * 0.5, Math.max(0.30, _nChest.y - 0.03), _nChest.z - 0.008);
    neckCtrlPts[1].copy(_nChest).lerp(_nNeck, 0.55);
    neckCtrlPts[2].copy(_nNeck).lerp(_nHead, 0.48);
    neckCtrlPts[3].set(_nHead.x, _nHead.y - 0.02, _nHead.z - 0.01);

    evalCatmullRom(neckCtrlPts, neckSamplePts);
    updateCappedTubeGeometry(neckTubeGeo, neckSamplePts, NECK_RADIAL, neckRadiusAt);
  };

  // Two cute short ankles under the desk + sculpted "mangosteen" (小山竹) kitten hind paws peeking out below!
  const leftHindLegGeo = trackGeo(createCappedTubeGeometry(HIND_LEG_SAMPLES, HIND_LEG_RADIAL));
  const rightHindLegGeo = trackGeo(createCappedTubeGeometry(HIND_LEG_SAMPLES, HIND_LEG_RADIAL));
  addStickerPart(bodySpaceGroup, leftHindLegGeo, 7, 0.018, "body");
  addStickerPart(bodySpaceGroup, rightHindLegGeo, 7, 0.018, "body");

  const hindPawGeo = trackGeo(createKittenHindPawGeometry());

  // Soft rose-pink kitten paw pads (肉垫): classic clover/heart main pad + 3 dainty oval toe beans!
  const pawPadMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#F49DB6"),
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    })
  );
  const mainPadCenterGeo = trackGeo(new THREE.SphereGeometry(0.020, 14, 12));
  mainPadCenterGeo.scale(1.12, 0.92, 0.36);
  const mainPadLobeGeo = trackGeo(new THREE.SphereGeometry(0.015, 12, 10));
  mainPadLobeGeo.scale(1.0, 0.88, 0.36);
  const toeBeanGeo = trackGeo(new THREE.SphereGeometry(0.0115, 12, 10));
  toeBeanGeo.scale(0.86, 1.12, 0.38);

  const createSculptedHindPaw = (): THREE.Group => {
    const g = new THREE.Group();
    // Sculpted 3-toe kitten paw body with matching die-cut white sticker outline
    addStickerPart(g, hindPawGeo, 8, 0.018, "body");

    // Centered cute clover/heart main paw pad (3 softly merged cushions)
    const padTop = new THREE.Mesh(mainPadCenterGeo, pawPadMat);
    padTop.position.set(0, -0.006, 0.039);
    padTop.renderOrder = 22;
    g.add(padTop);

    const padLeft = new THREE.Mesh(mainPadLobeGeo, pawPadMat);
    padLeft.position.set(-0.014, -0.017, 0.038);
    padLeft.renderOrder = 22;
    g.add(padLeft);

    const padRight = new THREE.Mesh(mainPadLobeGeo, pawPadMat);
    padRight.position.set(0.014, -0.017, 0.038);
    padRight.renderOrder = 22;
    g.add(padRight);

    // 3 dainty pink toe beans neatly inset below each sculpted toe lobe
    const toeSpecs: Array<[number, number, number, number]> = [
      [-0.029, 0.022, 0.038, 0.28],
      [0.0, 0.031, 0.040, 0.0],
      [0.029, 0.022, 0.038, -0.28],
    ];
    for (const [tx, ty, tz, rotZ] of toeSpecs) {
      const toe = new THREE.Mesh(toeBeanGeo, pawPadMat);
      toe.position.set(tx, ty, tz);
      toe.rotation.z = rotZ;
      toe.renderOrder = 22;
      g.add(toe);
    }

    bodySpaceGroup.add(g);
    return g;
  };
  const leftFootBeans = createSculptedHindPaw();
  const rightFootBeans = createSculptedHindPaw();

  const hindLegCtrlPts = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const hindLegSamplePts = Array.from({ length: HIND_LEG_SAMPLES }, () => new THREE.Vector3());

  const hindLegRadiusAt = (t: number): number =>
    THREE.MathUtils.lerp(0.088, 0.044, Math.pow(t, 0.68));

  const updateDanglingHindLeg = (
    side: -1 | 1,
    swingX: number,
    liftY: number,
    kickZ: number,
    geo: THREE.BufferGeometry,
    pawGroup: THREE.Group
  ) => {
    // Compact stubby thigh & ankle tucked under desk -> cute mangosteen kitten paw just peeking out below!
    hindLegCtrlPts[0].set(side * 0.145, 0.020, 0.06);
    hindLegCtrlPts[1].set(side * 0.158 + swingX * 0.15, -0.022, 0.34);
    hindLegCtrlPts[2].set(
      side * 0.156 + swingX * 0.45,
      -0.062 + liftY * 0.35,
      0.56 + kickZ * 0.45
    );
    const ankleX = side * 0.146 + swingX;
    const ankleY = -0.106 + liftY;
    const ankleZ = 0.695 + kickZ;
    hindLegCtrlPts[3].set(ankleX, ankleY, ankleZ);

    evalCatmullRom(hindLegCtrlPts, hindLegSamplePts);
    updateCappedTubeGeometry(geo, hindLegSamplePts, HIND_LEG_RADIAL, hindLegRadiusAt);

    // Attach sculpted mangosteen kitten paw seamlessly onto the ankle, angled gently toward the viewer!
    pawGroup.position.set(ankleX, ankleY - 0.024, ankleZ + 0.022);
    pawGroup.rotation.set(-0.28 - liftY * 1.4, -side * 0.12 + swingX * 0.7, side * 0.13);
  };

  // ---------------- MOCHI KAWAII KITTEN HEAD ----------------
  const headGeo = trackGeo(createKittenHeadGeometry());
  const headMeshGroup = new THREE.Group();
  headMeshGroup.position.set(0, 0.134, 0.010);
  headMeshGroup.userData.hitZone = "head";
  head.add(headMeshGroup);

  addStickerPart(headMeshGroup, headGeo, 1, 0.020, "head");

  // ---------------- COZY ROUNDED ANIMATED KITTEN EARS ----------------
  const leftEarBone = new THREE.Bone();
  leftEarBone.name = "ear_L";
  leftEarBone.position.set(-0.154, 0.146, -0.014);
  leftEarBone.rotation.set(0.05, 0.08, 0.25);
  headMeshGroup.add(leftEarBone);

  const rightEarBone = new THREE.Bone();
  rightEarBone.name = "ear_R";
  rightEarBone.position.set(0.154, 0.146, -0.014);
  rightEarBone.rotation.set(0.05, -0.08, -0.25);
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

  const bandGeo = trackGeo(new THREE.TorusGeometry(0.312, 0.022, 12, 32, Math.PI * 1.04));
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
    cup.position.set(side * 0.312, -0.015, -0.028);
    cup.renderOrder = 20;
    cup.userData.hitZone = "head";
    hpGroup.add(cup);

    const cupOut = new THREE.Mesh(cupGeo, hpOutlineMat);
    cupOut.position.copy(cup.position);
    cupOut.renderOrder = 21;
    cupOut.raycast = () => {};
    hpGroup.add(cupOut);

    const pad = new THREE.Mesh(padGeo, hpPadMat);
    pad.position.set(side * 0.284, -0.015, -0.028);
    pad.renderOrder = 20;
    hpGroup.add(pad);

    const glow = new THREE.Mesh(glowRingGeo, hpGlowMat);
    glow.position.set(side * 0.342, -0.015, -0.028);
    glow.renderOrder = 22;
    hpGroup.add(glow);
  }

  // ---------------- CUTE 3D STICKER SELF-PLAY TOYS (YARN BALL & FLOATING SPARKLE MOTH) ----------------
  // 1. Coral-Pink Cel-Shaded Sticker Yarn Ball (毛线球)
  const yarnGroup = new THREE.Group();
  yarnGroup.name = "CatYarnBallToy";
  yarnGroup.visible = false;
  root.add(yarnGroup);

  const yarnMainMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#FF7A96"),
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    })
  );
  const yarnRibbonMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#DC4F72"),
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    })
  );
  const yarnOutlineMat = makeOutlineMat(0.016);

  const yarnBallGeo = trackGeo(new THREE.SphereGeometry(0.086, 22, 18));
  const yarnBallMesh = new THREE.Mesh(yarnBallGeo, yarnMainMat);
  yarnBallMesh.renderOrder = 20;
  yarnGroup.add(yarnBallMesh);

  const yarnBallOut = new THREE.Mesh(yarnBallGeo, yarnOutlineMat);
  yarnBallOut.renderOrder = 21;
  yarnBallOut.raycast = () => {};
  yarnGroup.add(yarnBallOut);

  const yarnBandGeo = trackGeo(new THREE.TorusGeometry(0.085, 0.0085, 8, 28));
  const bandRots: Array<[number, number, number]> = [
    [0.5, 0.2, 0.3],
    [-0.6, 1.1, -0.4],
    [1.2, -0.5, 0.8],
  ];
  for (const [rx, ry, rz] of bandRots) {
    const band = new THREE.Mesh(yarnBandGeo, yarnRibbonMat);
    band.rotation.set(rx, ry, rz);
    band.renderOrder = 20;
    yarnGroup.add(band);
  }
  // Cute loose curly yarn thread trailing off the ball so it reads unmistakably as a yarn ball!
  const yarnTailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.068, -0.025, 0.03),
    new THREE.Vector3(0.115, -0.045, 0.015),
    new THREE.Vector3(0.145, -0.010, -0.015),
    new THREE.Vector3(0.180, -0.042, 0.022),
  ]);
  const yarnTailGeo = trackGeo(new THREE.TubeGeometry(yarnTailCurve, 18, 0.0095, 8, false));
  const yarnTailMesh = new THREE.Mesh(yarnTailGeo, yarnRibbonMat);
  yarnTailMesh.renderOrder = 20;
  yarnGroup.add(yarnTailMesh);

  // 2. Cute Floating Golden-Mint Sparkle Butterfly / Fairy Mote (小光点/小蝴蝶)
  const sparkleGroup = new THREE.Group();
  sparkleGroup.name = "CatSparkleToy";
  sparkleGroup.visible = false;
  root.add(sparkleGroup);

  const sparkleCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#FFF078"),
      toneMapped: false,
    })
  );
  const sparkleWingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#7AFCE0"),
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
  );
  const sparkleHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#FFE985"),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
  );
  const sparkleCoreGeo = trackGeo(new THREE.OctahedronGeometry(0.036, 0));
  const sparkleCore = new THREE.Mesh(sparkleCoreGeo, sparkleCoreMat);
  sparkleCore.renderOrder = 24;
  sparkleGroup.add(sparkleCore);

  const sparkleHaloGeo = trackGeo(new THREE.RingGeometry(0.052, 0.070, 20));
  const sparkleHalo = new THREE.Mesh(sparkleHaloGeo, sparkleHaloMat);
  sparkleHalo.renderOrder = 23;
  sparkleGroup.add(sparkleHalo);

  const wingGeo = trackGeo(new THREE.CircleGeometry(0.056, 14));
  wingGeo.scale(1.18, 0.78, 1);
  const leftSparkleWing = new THREE.Mesh(wingGeo, sparkleWingMat);
  leftSparkleWing.position.set(-0.046, 0.012, 0);
  leftSparkleWing.renderOrder = 24;
  sparkleGroup.add(leftSparkleWing);

  const rightSparkleWing = new THREE.Mesh(wingGeo, sparkleWingMat);
  rightSparkleWing.position.set(0.046, 0.012, 0);
  rightSparkleWing.renderOrder = 24;
  sparkleGroup.add(rightSparkleWing);

  // ---------------- SILKY SPRING-DRIVEN CAT FOREPAWS (2 FRONT PAWS) ----------------
  const leftArmGeo = trackGeo(createCappedTubeGeometry(ARM_SAMPLES, ARM_RADIAL));
  const rightArmGeo = trackGeo(createCappedTubeGeometry(ARM_SAMPLES, ARM_RADIAL));
  addStickerPart(bodySpaceGroup, leftArmGeo, 4, 0.017, "body");
  addStickerPart(bodySpaceGroup, rightArmGeo, 5, 0.017, "body");

  const leftShoulderAnchor = new THREE.Object3D();
  leftShoulderAnchor.position.set(-0.186, -0.026, 0.116);
  chest.add(leftShoulderAnchor);

  const rightShoulderAnchor = new THREE.Object3D();
  rightShoulderAnchor.position.set(0.186, -0.026, 0.116);
  chest.add(rightShoulderAnchor);

  const armRadiusAt = (t: number): number => {
    const base = THREE.MathUtils.lerp(0.068, 0.050, Math.pow(t, 0.72));
    const pawBulb = Math.exp(-Math.pow((t - 0.92) / 0.16, 2)) * 0.014;
    return base + pawBulb;
  };

  // Cozy chair-slouching front paw rest positions: both cute paws resting visibly ON TOP of the desk edge!
  const REST_PAW_L = new THREE.Vector3(-0.195, 0.282, 0.375);
  const REST_PAW_R = new THREE.Vector3(0.195, 0.282, 0.375);

  const leftPawSpring: SpringVec3 = {
    value: REST_PAW_L.clone(),
    vel: new THREE.Vector3(),
  };
  const rightPawSpring: SpringVec3 = {
    value: REST_PAW_R.clone(),
    vel: new THREE.Vector3(),
  };
  const squashSpring: SpringScalar = { value: 0, vel: 0 };
  const sleepSlouchSpring: SpringScalar = { value: 0, vel: 0 };
  const tailSideSpring: SpringScalar = { value: 0.78, vel: 0 };
  const tailCurlSpring: SpringScalar = { value: 0.18, vel: 0 };
  const tailUpSpring: SpringScalar = { value: 0.22, vel: 0 };
  const yarnShowSpring: SpringScalar = { value: 0, vel: 0 };
  const sparkleShowSpring: SpringScalar = { value: 0, vel: 0 };
  const leftLegSpring: SpringVec3 = { value: new THREE.Vector3(), vel: new THREE.Vector3() };
  const rightLegSpring: SpringVec3 = { value: new THREE.Vector3(), vel: new THREE.Vector3() };

  // Yarn ball physics in root-local coordinates (bounces cleanly above keyboard/desktop!)
  const yarnPos = new THREE.Vector3(0.0, 0.34, 0.38);
  const yarnVel = new THREE.Vector3(0, 0, 0);
  let yarnSpinX = 0;
  let yarnSpinZ = 0;
  let lastYarnBatSide: -1 | 1 = 1;
  let yarnBatCooldown = 0;

  // Autonomous lively self-play scheduler (active during IDLE!)
  let selfPlay: SelfPlayActivity = "none";
  let selfPlayElapsed = 0;
  let selfPlayDuration = 4.2;
  let selfPlayCooldown = 1.4;
  let lastSelfPlay: SelfPlayActivity = "none";
  let groomSide: -1 | 1 = 1;
  let forcedPreviewAction: SelfPlayActivity | null = null;
  let forcedPreviewMusicMove: string | null = null;

  let animTime = 0;
  let tailWavePhase = 0;
  let legSwingPhase = 0;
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
  const _legGoalL = new THREE.Vector3();
  const _legGoalR = new THREE.Vector3();
  const _tmpTarget = new THREE.Vector3();
  const _tmpWorld = new THREE.Vector3();
  const _tmpQuat = new THREE.Quaternion();
  const _tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");

  /**
   * Guarantee that any front-paw / forearm point in bodySpaceGroup-local coordinates stays strictly
   * ABOVE the wooden desk surface (y = 0.0) & keyboard tops (y ≈ 0.075) in world space — in EVERY state!
   */
  const clampPointAboveDesk = (localPt: THREE.Vector3, extraClearance = 0): void => {
    _tmpWorld.copy(localPt).applyMatrix4(bodySpaceGroup.matrixWorld);
    const overKeyboard =
      _tmpWorld.z > -0.08 &&
      _tmpWorld.z < 0.48 &&
      _tmpWorld.x > -0.58 &&
      _tmpWorld.x < 0.78;
    // Center height needed so the cute kitten paw bottom (radius ~0.064) rests cleanly ON TOP of keyboard or desk mat
    const minWorldY = (overKeyboard ? 0.114 : 0.084) + extraClearance;
    if (_tmpWorld.y < minWorldY) {
      _tmpWorld.y = minWorldY;
      localPt.copy(_tmpWorld).applyMatrix4(_invBodySpace);
    }
  };

  // Cute plum-blossom pink front paw pads (前爪粉色梅花肉垫 — 踏雪寻梅点睛之笔!)
  const createFrontPawPads = (): THREE.Group => {
    const g = new THREE.Group();
    g.scale.setScalar(0.84);

    const padTop = new THREE.Mesh(mainPadCenterGeo, pawPadMat);
    padTop.position.set(0, -0.006, 0.068);
    padTop.renderOrder = 22;
    g.add(padTop);

    const padLeft = new THREE.Mesh(mainPadLobeGeo, pawPadMat);
    padLeft.position.set(-0.014, -0.017, 0.066);
    padLeft.renderOrder = 22;
    g.add(padLeft);

    const padRight = new THREE.Mesh(mainPadLobeGeo, pawPadMat);
    padRight.position.set(0.014, -0.017, 0.066);
    padRight.renderOrder = 22;
    g.add(padRight);

    const toeSpecs: Array<[number, number, number, number]> = [
      [-0.028, 0.021, 0.065, 0.28],
      [0.0, 0.030, 0.068, 0.0],
      [0.028, 0.021, 0.065, -0.28],
    ];
    for (const [tx, ty, tz, rotZ] of toeSpecs) {
      const toe = new THREE.Mesh(toeBeanGeo, pawPadMat);
      toe.position.set(tx, ty, tz);
      toe.rotation.z = rotZ;
      toe.renderOrder = 22;
      g.add(toe);
    }

    bodySpaceGroup.add(g);
    return g;
  };
  const leftFrontPawPads = createFrontPawPads();
  const rightFrontPawPads = createFrontPawPads();
  const _pawEndDir = new THREE.Vector3();

  const updateForelegTube = (
    shoulderAnchor: THREE.Object3D,
    pawLocal: THREE.Vector3,
    geo: THREE.BufferGeometry,
    pawPadsGroup: THREE.Group,
    side: -1 | 1,
    liftRatio: number,
    isGroomingThisPaw: boolean
  ) => {
    shoulderAnchor.getWorldPosition(_shLocal);
    _shLocal.applyMatrix4(_invBodySpace);

    const dx = pawLocal.x - _shLocal.x;
    const dy = pawLocal.y - _shLocal.y;
    const dz = pawLocal.z - _shLocal.z;
    const reachDist = Math.hypot(dx, dy, dz);

    const wideReach = THREE.MathUtils.clamp((reachDist - 0.34) / 0.50, 0, 1);
    const sideFlare = side * (isGroomingThisPaw ? 0.068 : 0.022 + wideReach * 0.032);

    // Root tucked smoothly into the slouched front shoulder
    armCtrlPts[0].set(_shLocal.x - side * 0.036, _shLocal.y + 0.010, _shLocal.z - 0.028);

    // Natural curved feline elbow (always clears the desk surface cleanly!)
    const mid1Y = isGroomingThisPaw
      ? THREE.MathUtils.lerp(_shLocal.y, pawLocal.y, 0.38) - 0.024
      : Math.max(
          0.295,
          THREE.MathUtils.lerp(_shLocal.y, pawLocal.y, 0.44 + wideReach * 0.12) +
            0.018 -
            wideReach * 0.014 +
            liftRatio * 0.026
        );
    armCtrlPts[1].set(
      THREE.MathUtils.lerp(_shLocal.x, pawLocal.x, 0.38) + sideFlare,
      mid1Y,
      THREE.MathUtils.lerp(_shLocal.z, pawLocal.z, 0.44) + 0.048 + wideReach * 0.026
    );

    const wristY = isGroomingThisPaw
      ? THREE.MathUtils.lerp(_shLocal.y, pawLocal.y, 0.78) - 0.010
      : Math.max(
          0.292,
          THREE.MathUtils.lerp(_shLocal.y, pawLocal.y, 0.78 + wideReach * 0.06) +
            0.012 +
            liftRatio * 0.020
        );
    armCtrlPts[2].set(
      THREE.MathUtils.lerp(_shLocal.x, pawLocal.x, 0.78) + sideFlare * 0.36,
      wristY,
      THREE.MathUtils.lerp(_shLocal.z, pawLocal.z, 0.80) + 0.028 + wideReach * 0.016
    );

    armCtrlPts[3].set(pawLocal.x, pawLocal.y, pawLocal.z + (isGroomingThisPaw ? 0.0 : 0.014));

    // Hard world-space guarantee: elbow, wrist, and paw tip NEVER dip below desk/keyboard surface!
    clampPointAboveDesk(armCtrlPts[1], 0.008);
    clampPointAboveDesk(armCtrlPts[2], 0.004);
    clampPointAboveDesk(armCtrlPts[3], 0.0);

    evalCatmullRom(armCtrlPts, armSamplePts);
    for (let i = 1; i < armSamplePts.length; i++) {
      clampPointAboveDesk(armSamplePts[i], 0.0);
    }
    updateCappedTubeGeometry(geo, armSamplePts, ARM_RADIAL, armRadiusAt);

    // Seat the cute pink plum-blossom paw pads flush on the rounded front paw tip!
    const tip = armSamplePts[ARM_SAMPLES - 1];
    const prev = armSamplePts[ARM_SAMPLES - 2];
    _pawEndDir.subVectors(tip, prev);
    if (_pawEndDir.lengthSq() > 1e-6) {
      _pawEndDir.normalize();
    } else {
      _pawEndDir.set(0, 0, 1);
    }
    const liftAmt = THREE.MathUtils.clamp((tip.y - 0.29) / 0.14, 0, 1);
    pawPadsGroup.position.set(
      tip.x + _pawEndDir.x * 0.004,
      tip.y + _pawEndDir.y * 0.004,
      tip.z + _pawEndDir.z * 0.004
    );
    if (isGroomingThisPaw) {
      pawPadsGroup.rotation.set(-0.18, -side * 0.30, side * 0.12);
    } else {
      pawPadsGroup.rotation.set(-0.16 - liftAmt * 0.12, -side * 0.10, side * (0.06 + liftAmt * 0.10));
    }
  };

  // ---------------- EXPRESSIVE CURLED CAT TAIL PEEKING FROM CHAIR SIDE ----------------
  const tailTubeGeo = trackGeo(createCappedTubeGeometry(TAIL_SAMPLES, TAIL_RADIAL));
  addStickerPart(bodySpaceGroup, tailTubeGeo, 6, 0.017, "body");

  const tailPts = Array.from({ length: TAIL_SAMPLES }, () => new THREE.Vector3());
  const tailTipLocal = new THREE.Vector3(0.32, 0.36, 0.08);
  const tailRadiusAt = (t: number): number =>
    THREE.MathUtils.lerp(0.058, 0.036, Math.pow(t, 0.82));

  const updateSlouchedTail = (
    dt: number,
    ctx: ProceduralAvatarContext | undefined,
    isPlayingTail: boolean
  ) => {
    const state = ctx?.state ?? "IDLE";
    const speedNorm = ctx?.typingSpeedNorm ?? 0;
    const musicBeat = ctx?.musicBeatPhase ?? 0;
    const musicActive = ctx?.musicActive ?? false;

    const rate =
      state === "SLEEPING"
        ? 0.85
        : state === "PETTING"
          ? 4.6
          : isPlayingTail
            ? 3.8
            : state === "LISTENING"
              ? 3.0
              : 1.7 + speedNorm * 2.2;
    tailWavePhase += Math.min(dt, 0.05) * rate;

    // Starts low at the slouched chair rump & curves cheerfully up past the right side of the chair!
    let targetUp = 0.24 + Math.max(0, Math.sin(animTime * 1.2)) * 0.12;
    let targetCurl = 0.18 + Math.max(0, Math.sin(animTime * 1.4)) * 0.06;
    let targetSide = 0.88 + Math.sin(animTime * 1.0) * 0.14;
    let waveAmp = 0.11;

    if (isPlayingTail) {
      // Curl tail forward right into the cat's peripheral view so it can bat its own tail!
      targetUp = 0.36 + Math.sin(tailWavePhase * 1.3) * 0.14;
      targetCurl = 0.26;
      targetSide = 1.48 + Math.sin(tailWavePhase * 1.6) * 0.24;
      waveAmp = 0.22;
    } else if (state === "SLEEPING") {
      targetUp = 0.06;
      targetCurl = 0.10;
      targetSide = 1.02;
      waveAmp = 0.03;
    } else if (state === "PETTING") {
      targetUp = 0.42;
      targetCurl = 0.24;
      targetSide = 0.78 + Math.sin(tailWavePhase) * 0.22;
      waveAmp = 0.18;
    } else if (state === "LISTENING") {
      targetUp = 0.34 + Math.sin(musicBeat) * 0.16;
      targetCurl = 0.22;
      targetSide = 0.82 + Math.sin(musicBeat * 0.5) * 0.26;
      waveAmp = 0.16;
    } else if (state === "TYPING" || state === "MOUSING") {
      targetUp = 0.28 + speedNorm * 0.14;
      targetCurl = 0.19 + speedNorm * 0.06;
      targetSide = 0.86 + Math.sin(tailWavePhase * 0.7) * (0.14 + speedNorm * 0.12);
      waveAmp = 0.12 + speedNorm * 0.10;
    } else if (musicActive) {
      targetSide += Math.sin(musicBeat * 0.5) * 0.14;
    }

    stepSpringScalar(tailUpSpring, targetUp, 9.5, 0.65, dt);
    stepSpringScalar(tailCurlSpring, targetCurl, 8.5, 0.65, dt);
    stepSpringScalar(tailSideSpring, targetSide, 9.5, 0.56, dt);

    const segLen = 0.58 / (TAIL_SAMPLES - 1);
    let px = 0.205;
    let py = 0.105;
    let pz = -0.155;
    let el = tailUpSpring.value;
    let sd = tailSideSpring.value;
    const baseSideCurl = isPlayingTail ? 0.36 : 0.14 + Math.sin(animTime * 0.9 - 0.8) * 0.06;

    tailPts[0].set(px, py, pz);
    for (let i = 1; i < TAIL_SAMPLES; i++) {
      const u = i / (TAIL_SAMPLES - 1);
      const dx = Math.cos(el) * Math.sin(sd);
      const dy = Math.sin(el);
      const dz = -Math.cos(el) * Math.cos(sd);
      px += dx * segLen;
      py = Math.max(0.08, py + dy * segLen);
      pz += dz * segLen;
      tailPts[i].set(px, py, pz);

      const share = (7.2 / (TAIL_SAMPLES - 1)) * (0.48 + 0.95 * u);
      el += tailCurlSpring.value * share;
      sd += (baseSideCurl + waveAmp * Math.sin(tailWavePhase * 1.4 - u * 3.2)) * share;
    }

    tailTipLocal.copy(tailPts[TAIL_SAMPLES - 1]);
    updateCappedTubeGeometry(tailTubeGeo, tailPts, TAIL_RADIAL, tailRadiusAt);
  };

  // ---------------- CALIBRATION (Cozy office-chair slouch behind desk + dangling hind feet below!) ----------------
  const basePosition = new THREE.Vector3(0.14, -0.165, -0.325);
  root.position.copy(basePosition);
  root.updateWorldMatrix(true, true);
  _invBodySpace.copy(bodySpaceGroup.matrixWorld).invert();
  updateNeckTube();
  updateDanglingHindLeg(-1, 0, 0, 0, leftHindLegGeo, leftFootBeans);
  updateDanglingHindLeg(1, 0, 0, 0, rightHindLegGeo, rightFootBeans);
  updateForelegTube(leftShoulderAnchor, leftPawSpring.value, leftArmGeo, leftFrontPawPads, -1, 0, false);
  updateForelegTube(rightShoulderAnchor, rightPawSpring.value, rightArmGeo, rightFrontPawPads, 1, 0, false);
  updateSlouchedTail(0.016, undefined, false);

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
  let lickAmount = 0;
  let lickCycle = 0;
  let yawnAmount = 0;
  let playFocus = 0;
  let faceDirty = true;

  const drawFace = () => {
    faceDirty = false;
    const pal = COAT_PALETTES[currentCoat];
    const w = faceCanvas.width;
    const h = faceCanvas.height;
    faceCtx.clearRect(0, 0, w, h);

    const eyeSpan = 65;
    const eyeBaseY = h * 0.56;
    const eyeR = 36 * (1 + playFocus * 0.08);
    const lookDx = THREE.MathUtils.clamp(gazeX, -1, 1) * 12;
    const lookDy = THREE.MathUtils.clamp(gazeY, -1, 1) * 9;

    const closedAmount = Math.max(blinkVal, sleepVal);
    const isYawnSquint = yawnAmount > 0.28;
    const isLickBliss = lickAmount > 0.25 && sleepVal < 0.5;
    const isHappyArc = (happyVal > 0.35 || isLickBliss) && sleepVal < 0.5 && !isYawnSquint;
    const isClosedArc = closedAmount > 0.72 && !isYawnSquint;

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

    // 2. Soft Glowing Radial Rosy Cheek Blush (lively kawaii warmth for all non-black coats!)
    if (pal.blush) {
      const blushAlpha = Math.min(1, 0.82 + (happyVal > 0.2 || isLickBliss ? 0.18 : 0));
      faceCtx.save();
      faceCtx.globalAlpha = blushAlpha;
      for (const side of [-1, 1] as const) {
        const bx = w * 0.5 + side * (eyeSpan + 24) + lookDx * 0.65;
        const by = eyeBaseY + 25 + lookDy * 0.5;
        faceCtx.save();
        faceCtx.translate(bx, by);
        faceCtx.scale(1.65, 1.0);
        const grad = faceCtx.createRadialGradient(0, 0, 1.5, 0, 0, 16);
        grad.addColorStop(0, pal.blush);
        grad.addColorStop(1, "rgba(255, 140, 165, 0)");
        faceCtx.fillStyle = grad;
        faceCtx.beginPath();
        faceCtx.arc(0, 0, 16, 0, Math.PI * 2);
        faceCtx.fill();
        faceCtx.restore();
      }
      faceCtx.restore();
    }

    // 3. Big Glossy Derpy-Cute Round Eyes (with Yawn `> <`, Happy/Lick `^ ^`, Sleep `u u`, and Playful Wide-Eye!)
    for (const side of [-1, 1] as const) {
      const cx = w * 0.5 + side * eyeSpan + lookDx;
      const cy = eyeBaseY + lookDy;

      if (isYawnSquint) {
        // Cute squeezed cat-yawn eyes (`> <`)
        faceCtx.strokeStyle = pal.lid;
        faceCtx.lineWidth = 8.4;
        faceCtx.beginPath();
        if (side < 0) {
          faceCtx.moveTo(cx - 22, cy - 14);
          faceCtx.lineTo(cx + 16, cy);
          faceCtx.lineTo(cx - 22, cy + 14);
        } else {
          faceCtx.moveTo(cx + 22, cy - 14);
          faceCtx.lineTo(cx - 16, cy);
          faceCtx.lineTo(cx + 22, cy + 14);
        }
        faceCtx.stroke();
      } else if (isHappyArc) {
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
          // Deep glossy jewel eye with luminous lower iris crescent & twin starlight catchlights!
          faceCtx.fillStyle = pal.eyePupil;
          faceCtx.beginPath();
          faceCtx.ellipse(0, 0, rx - 2.6, Math.max(2, ry - 2.6), 0, 0, Math.PI * 2);
          faceCtx.fill();

          if (openScaleY > 0.46) {
            // Soft luminous gemstone lower iris glow (gives instant anime sparkle & life!)
            faceCtx.save();
            faceCtx.beginPath();
            faceCtx.ellipse(0, 0, rx - 4.2, Math.max(2, ry - 4.2), 0, 0, Math.PI * 2);
            faceCtx.clip();
            faceCtx.fillStyle = pal.eyeRing;
            faceCtx.globalAlpha = 0.56;
            faceCtx.beginPath();
            faceCtx.ellipse(0, ry * 0.52, rx * 0.72, ry * 0.48, 0, 0, Math.PI * 2);
            faceCtx.fill();
            faceCtx.restore();

            // Big glossy upper-left starlight catchlight
            faceCtx.fillStyle = "rgba(255, 255, 255, 0.98)";
            faceCtx.beginPath();
            faceCtx.arc(-rx * 0.28, -ry * 0.28, 8.2 + playFocus * 1.6, 0, Math.PI * 2);
            faceCtx.fill();

            // Tiny bright lower-right twinkle sparkle
            faceCtx.fillStyle = "rgba(255, 255, 255, 0.88)";
            faceCtx.beginPath();
            faceCtx.arc(rx * 0.27, ry * 0.26, 3.6 + playFocus * 0.9, 0, Math.PI * 2);
            faceCtx.fill();
          }
        } else {
          // Iconic Black Cat hollow golden ring eyes (100% preserved!)
          faceCtx.fillStyle = "#060608";
          faceCtx.beginPath();
          faceCtx.ellipse(0, 0, rx - 3.2, Math.max(2, ry - 3.2), 0, 0, Math.PI * 2);
          faceCtx.fill();
          if (playFocus > 0.35) {
            faceCtx.fillStyle = "rgba(255, 240, 185, 0.85)";
            faceCtx.beginPath();
            faceCtx.arc(-rx * 0.28, -ry * 0.26, 5.2 * playFocus, 0, Math.PI * 2);
            faceCtx.fill();
          }
        }

        faceCtx.strokeStyle = pal.eyeRing;
        faceCtx.lineWidth = pal.eyePupil ? 5.6 : 7.6;
        faceCtx.beginPath();
        faceCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        faceCtx.stroke();
        faceCtx.restore();
      }
    }

    // 4. Dainty Kitten Nose + ':3' Smile + Open Meow/Yawn Mouth + Animated Paw-Licking Pink Tongue!
    const mx = w * 0.5 + lookDx * 0.82;
    const noseY = eyeBaseY + 11 + lookDy * 0.65;
    const mouthOpen = Math.max(
      yawnAmount * 1.25,
      happyVal * 0.82,
      musicLevel > 0.45 ? (musicLevel - 0.45) * 0.9 + musicBass * 0.45 : 0
    );

    if (mouthOpen > 0.18 && sleepVal < 0.4) {
      const m = THREE.MathUtils.clamp((mouthOpen - 0.18) / 0.82, 0, 1.3);
      const mw = 11 + m * 12;
      const mh = 7 + m * 18;
      const openY = noseY + 12 + mh * 0.38;

      faceCtx.fillStyle = pal.mouth;
      faceCtx.beginPath();
      faceCtx.ellipse(mx, openY, mw, mh, 0, 0, Math.PI * 2);
      faceCtx.fill();

      faceCtx.fillStyle = "#F796A0";
      faceCtx.beginPath();
      faceCtx.ellipse(mx, openY + mh * 0.34, mw * 0.62, mh * 0.44, 0, 0, Math.PI * 2);
      faceCtx.fill();

      if (m > 0.45) {
        faceCtx.fillStyle = "#FFFFFF";
        for (const side of [-1, 1] as const) {
          faceCtx.beginPath();
          faceCtx.moveTo(mx + side * mw * 0.54, openY - mh * 0.62);
          faceCtx.lineTo(mx + side * mw * 0.24, openY - mh * 0.52);
          faceCtx.lineTo(mx + side * mw * 0.38, openY - mh * 0.08);
          faceCtx.closePath();
          faceCtx.fill();
        }
      }
    }

    // Cute animated pink licking tongue when grooming paw (`lickAmount > 0.12`)!
    if (lickAmount > 0.12 && yawnAmount < 0.25 && sleepVal < 0.4) {
      const ext = Math.max(0.24, 0.52 + 0.48 * Math.sin(lickCycle)) * lickAmount;
      const tw = 13.5;
      const th = 12 + ext * 17;
      const ty = noseY + 14 + th * 0.34;

      faceCtx.fillStyle = "#FF88A8";
      faceCtx.beginPath();
      faceCtx.ellipse(mx, ty, tw, th, 0, 0, Math.PI * 2);
      faceCtx.fill();

      faceCtx.strokeStyle = "#DC587C";
      faceCtx.lineWidth = 2.6;
      faceCtx.beginPath();
      faceCtx.moveTo(mx, ty - th * 0.45);
      faceCtx.lineTo(mx, ty + th * 0.40);
      faceCtx.stroke();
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

  const pickNextSelfPlay = () => {
    const candidates = SELF_PLAY_POOL.filter((a) => a !== lastSelfPlay);
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    selfPlay = picked;
    lastSelfPlay = picked;
    selfPlayElapsed = 0;
    groomSide = Math.random() < 0.5 ? -1 : 1;
    if (picked === "stretch_yawn") {
      selfPlayDuration = 3.2;
    } else if (picked === "lick_paw") {
      selfPlayDuration = 4.4;
    } else if (picked === "bat_yarn") {
      selfPlayDuration = 5.0;
      yarnPos.set(0.0, 0.26, 0.34);
      yarnVel.set((Math.random() < 0.5 ? -1 : 1) * 0.45, 0.35, 0);
      yarnBatCooldown = 0.25;
    } else if (picked === "chase_sparkle") {
      selfPlayDuration = 4.8;
    } else {
      selfPlayDuration = 4.2;
    }
    squashSpring.vel += 0.48;
  };

  const triggerPreviewAction = (action: string) => {
    forcedPreviewMusicMove = null;
    if (action === "clear" || action === "slouch_idle") {
      forcedPreviewAction = null;
      selfPlay = "none";
      selfPlayCooldown = 8.0;
      return;
    }
    if (action.startsWith("music:")) {
      forcedPreviewAction = null;
      forcedPreviewMusicMove = action.slice("music:".length);
      return;
    }
    if (
      action === "lick_paw" ||
      action === "bat_yarn" ||
      action === "chase_sparkle" ||
      action === "play_tail" ||
      action === "stretch_yawn"
    ) {
      forcedPreviewAction = action;
      selfPlay = action;
      selfPlayElapsed = action === "stretch_yawn" ? 1.55 : 0.45;
      selfPlayDuration = action === "stretch_yawn" ? 3.8 : 999;
      groomSide = 1;
      if (action === "bat_yarn") {
        yarnPos.set(0.10, 0.30, 0.35);
        yarnVel.set(-0.35, 0.32, 0);
        yarnShowSpring.value = 1.0;
      }
      if (action === "chase_sparkle") {
        sparkleShowSpring.value = 1.0;
      }
    }
  };

  // ---------------- PER-FRAME SILKY SPRING, DANGLING LEGS, SELF-PLAY & FELINE MUSIC UPDATE ----------------
  const updateProcedural = (dt: number, ctx: ProceduralAvatarContext) => {
    const safeDt = Math.min(Number.isFinite(dt) ? dt : 0.016, 0.05);
    animTime += safeDt;

    // 1. Autonomous Self-Play Scheduler (runs whenever IDLE so the cat actively plays & grooms!)
    if (ctx.state === "IDLE") {
      if (forcedPreviewAction) {
        selfPlay = forcedPreviewAction;
        selfPlayElapsed += safeDt;
        if (forcedPreviewAction === "stretch_yawn" && selfPlayElapsed >= selfPlayDuration) {
          selfPlayElapsed = 0.2;
        }
      } else if (selfPlay === "none") {
        selfPlayCooldown -= safeDt;
        if (selfPlayCooldown <= 0) {
          pickNextSelfPlay();
        }
      } else {
        selfPlayElapsed += safeDt;
        if (selfPlayElapsed >= selfPlayDuration) {
          selfPlay = "none";
          selfPlayCooldown = 1.2 + Math.random() * 1.0;
        }
      }
    } else if (forcedPreviewAction && ctx.state === "SLEEPING") {
      // Allow forced preview inspection even if idle timeout ticks
      selfPlay = forcedPreviewAction;
      selfPlayElapsed += safeDt;
      if (forcedPreviewAction === "stretch_yawn" && selfPlayElapsed >= selfPlayDuration) {
        selfPlayElapsed = 0.2;
      }
    } else {
      if (selfPlay !== "none") {
        selfPlay = "none";
        selfPlayCooldown = 1.4;
      }
    }

    const activeListenMove = forcedPreviewMusicMove ?? ctx.listeningMove ?? "cheer_wave";
    const safeListenBlend = Number.isFinite(ctx.listeningBlend) ? ctx.listeningBlend : 0;
    const safeBeatPhase = Number.isFinite(ctx.musicBeatPhase) ? ctx.musicBeatPhase : 0;
    const safeSwayEnv = Number.isFinite(ctx.musicSwayEnv) ? ctx.musicSwayEnv : 0;

    const inListening = safeListenBlend > 0.08;
    const isMusicGroom = inListening && activeListenMove === "dj_scratch";
    const isMusicYarn = inListening && activeListenMove === "conductor_sway";
    const isMusicBongo = inListening && activeListenMove === "desk_drum";
    const isMusicKnead = inListening && activeListenMove === "sway_clap";
    const isMusicBeckon = inListening && activeListenMove === "cheer_wave";
    const isMusicChill = inListening && activeListenMove === "side_groovin";

    const idleOrPreview = ctx.state === "IDLE" || forcedPreviewAction !== null;
    const isIdleLick = idleOrPreview && selfPlay === "lick_paw";
    const isIdleYarn = idleOrPreview && selfPlay === "bat_yarn";
    const isIdleSparkle = idleOrPreview && selfPlay === "chase_sparkle";
    const isIdleTail = idleOrPreview && selfPlay === "play_tail";
    const isIdleStretch = idleOrPreview && selfPlay === "stretch_yawn";

    const showYarn = isIdleYarn || isMusicYarn;
    const showSparkle = isIdleSparkle;
    const isGrooming = isIdleLick || isMusicGroom;

    // 2. State transition & paw-tap squash-and-stretch kicks
    if (ctx.state !== prevState) {
      if (ctx.state === "SLEEPING") {
        squashSpring.vel -= 0.72;
      } else if (ctx.state === "PETTING" || ctx.state === "LISTENING") {
        squashSpring.vel += 0.62;
      } else if (prevState === "SLEEPING") {
        squashSpring.vel += 0.68;
      }
      prevState = ctx.state;
    }

    if (ctx.leftStrike > 0.5 && prevLeftStrike <= 0.5) squashSpring.vel -= 0.38;
    if (ctx.rightStrike > 0.5 && prevRightStrike <= 0.5) squashSpring.vel -= 0.38;
    if (ctx.mouseStrike > 0.5 && prevMouseStrike <= 0.5) squashSpring.vel -= 0.32;
    prevLeftStrike = ctx.leftStrike;
    prevRightStrike = ctx.rightStrike;
    prevMouseStrike = ctx.mouseStrike;

    const breathe = Math.sin(animTime * 2.2);
    const beat = Math.sin(safeBeatPhase);
    const halfBeat = Math.sin(safeBeatPhase * 0.5);
    const beatAmp = 0.55 + safeSwayEnv * 0.45;

    const isSleeping = ctx.state === "SLEEPING" && !forcedPreviewAction;
    stepSpringScalar(sleepSlouchSpring, isSleeping ? 1.0 : 0.0, 6.5, 0.84, safeDt);

    const stretchProgress = isIdleStretch
      ? THREE.MathUtils.clamp(selfPlayElapsed / Math.max(0.1, selfPlayDuration), 0, 1)
      : 0;
    const stretchArc = Math.sin(stretchProgress * Math.PI);

    let extraSquash = 0;
    if (isIdleStretch) {
      extraSquash = stretchArc * 0.095;
    } else if (inListening) {
      extraSquash = beat * 0.026 * safeListenBlend * beatAmp;
    } else if (ctx.state === "PETTING") {
      extraSquash = Math.sin(animTime * 5.2) * 0.018;
    }

    const targetSquash =
      breathe * 0.012 + extraSquash - sleepSlouchSpring.value * 0.065;
    stepSpringScalar(squashSpring, targetSquash, 18.0, 0.44, safeDt);

    const sq = THREE.MathUtils.clamp(squashSpring.value, -0.14, 0.14);
    squashGroup.scale.set(1 - sq * 0.44, 1 + sq, 1 - sq * 0.44);

    // Natural human-like office-chair slouch: reclines lazily in idle/chill/sleep, perks slightly when typing/playing
    const idleRelax =
      ctx.state === "TYPING" || ctx.state === "MOUSING" || showYarn || showSparkle
        ? 0.18
        : isIdleStretch
          ? 0.0
          : 0.55;
    const chillSlouch =
      idleRelax + sleepSlouchSpring.value * 0.65 + (isMusicChill ? 0.38 * safeListenBlend : 0);
    spine.position.set(0, 0.19 - chillSlouch * 0.028, 0.015 + chillSlouch * 0.010);
    chest.position.set(0, 0.20 - chillSlouch * 0.024, -0.018 - chillSlouch * 0.014);
    headMeshGroup.position.set(0, 0.134 - chillSlouch * 0.014, 0.010 + chillSlouch * 0.012);

    // 3. Update Toys (Yarn Ball with curly thread & Floating Golden-Mint Sparkle Butterfly)
    stepSpringScalar(yarnShowSpring, showYarn ? 1.0 : 0.0, 14.0, 0.65, safeDt);
    stepSpringScalar(sparkleShowSpring, showSparkle ? 1.0 : 0.0, 14.0, 0.68, safeDt);

    if (yarnShowSpring.value > 0.01) {
      yarnGroup.visible = true;
      yarnGroup.scale.setScalar(Math.max(0.001, yarnShowSpring.value));

      if (showYarn) {
        yarnBatCooldown -= safeDt;
        // Gravity + bouncy playful floor at root-local y = 0.335 (cleanly above keyboard keycaps!)
        yarnVel.y -= 3.6 * safeDt;
        yarnPos.addScaledVector(yarnVel, safeDt);

        if (yarnPos.y < 0.335) {
          yarnPos.y = 0.335;
          yarnVel.y = Math.abs(yarnVel.y) * 0.64;
          if (yarnVel.y < 0.12) yarnVel.y = 0;
        }
        if (yarnPos.x < -0.26) {
          yarnPos.x = -0.26;
          yarnVel.x = Math.abs(yarnVel.x) * 0.78;
        } else if (yarnPos.x > 0.26) {
          yarnPos.x = 0.26;
          yarnVel.x = -Math.abs(yarnVel.x) * 0.78;
        }
        yarnPos.z = THREE.MathUtils.lerp(yarnPos.z, 0.39, 4.0 * safeDt);
        yarnVel.x *= Math.exp(-0.85 * safeDt);

        // Cat bats the yarn ball back and forth rhythmically!
        if (yarnBatCooldown <= 0) {
          const hitSide: -1 | 1 = yarnPos.x < 0 ? -1 : 1;
          lastYarnBatSide = hitSide;
          yarnVel.x = -hitSide * (0.58 + Math.random() * 0.26);
          yarnVel.y = 0.44 + Math.random() * 0.20;
          yarnBatCooldown = isMusicYarn ? 0.46 : 0.58;
          squashSpring.vel -= 0.30;
        }

        yarnSpinZ -= yarnVel.x * safeDt * 9.5;
        yarnSpinX += Math.abs(yarnVel.y) * safeDt * 4.2;
      }
      yarnGroup.position.copy(yarnPos);
      yarnGroup.rotation.set(yarnSpinX, animTime * 0.8, yarnSpinZ);
    } else {
      yarnGroup.visible = false;
    }

    let sparkleX = 0;
    let sparkleY = 0.58;
    let sparkleZ = 0.32;
    if (sparkleShowSpring.value > 0.01) {
      sparkleGroup.visible = true;
      sparkleGroup.scale.setScalar(Math.max(0.001, sparkleShowSpring.value));
      const tSp = animTime * 2.1;
      sparkleX = Math.sin(tSp) * 0.31 + Math.cos(tSp * 1.7) * 0.05;
      sparkleY = 0.57 + Math.sin(tSp * 2.0) * 0.11 + Math.cos(tSp * 0.8) * 0.04;
      sparkleZ = 0.32 + Math.cos(tSp * 1.3) * 0.06;
      sparkleGroup.position.set(sparkleX, sparkleY, sparkleZ);
      const wingFlap = Math.sin(animTime * 30) * 0.65;
      leftSparkleWing.rotation.y = wingFlap;
      rightSparkleWing.rotation.y = -wingFlap;
      sparkleCore.rotation.y = animTime * 3.5;
    } else {
      sparkleGroup.visible = false;
    }

    // 4. Update Feline Expressions (Licking Tongue, Big Yawn, Curious Toy Gaze!) & Subtle Head Tilt Overlay
    let targetLick = 0;
    let targetYawn = 0;
    let targetPlayFocus = 0;
    let headExtraPitch = 0;
    let headExtraYaw = 0;
    let headExtraRoll = 0;

    if (isGrooming) {
      const cycleT = isMusicGroom ? (safeBeatPhase * 0.22) % 1.0 : (selfPlayElapsed % 2.2) / 2.2;
      const gSide = isMusicGroom ? 1 : groomSide;
      if (cycleT < 0.62) {
        // Phase A: Lick-lick-lick the raised paw!
        targetLick = 1.0;
        lickCycle = animTime * 12.5;
        headExtraPitch = 0.16 + Math.sin(lickCycle) * 0.05;
        headExtraYaw = gSide * 0.12;
        headExtraRoll = -gSide * 0.15;
      } else {
        // Phase B: Rub the paw across cheek & ear (classic cat face-wash!)
        targetLick = 0.18;
        const rubPhase = (cycleT - 0.62) / 0.38;
        headExtraPitch = 0.08 + Math.sin(rubPhase * Math.PI * 2) * 0.08;
        headExtraYaw = gSide * 0.10;
        headExtraRoll = -gSide * (0.22 + Math.sin(rubPhase * Math.PI) * 0.12);
      }
    } else if (isIdleStretch) {
      targetYawn = Math.sin(THREE.MathUtils.clamp((stretchProgress - 0.10) / 0.78, 0, 1) * Math.PI);
      headExtraPitch = -0.24 * targetYawn;
      headExtraRoll = stretchArc * 0.12;
    } else if (showYarn) {
      targetPlayFocus = 1.0;
      const gx = THREE.MathUtils.clamp(yarnPos.x * 2.8, -1, 1);
      const gy = THREE.MathUtils.clamp((0.52 - yarnPos.y) * 1.4, -0.5, 0.7);
      if (Math.abs(gx - gazeX) > 0.015 || Math.abs(gy - gazeY) > 0.015) {
        gazeX = gx;
        gazeY = gy;
        faceDirty = true;
      }
      headExtraYaw = gx * 0.24;
      headExtraPitch = 0.12;
      headExtraRoll = -gx * 0.10;
    } else if (showSparkle) {
      targetPlayFocus = 1.0;
      const gx = THREE.MathUtils.clamp(sparkleX * 2.6, -1, 1);
      const gy = THREE.MathUtils.clamp((0.58 - sparkleY) * 2.2, -0.8, 0.6);
      if (Math.abs(gx - gazeX) > 0.015 || Math.abs(gy - gazeY) > 0.015) {
        gazeX = gx;
        gazeY = gy;
        faceDirty = true;
      }
      headExtraYaw = gx * 0.28;
      headExtraPitch = gy * 0.16 - 0.10;
      headExtraRoll = -gx * 0.14;
    } else if (isIdleTail) {
      targetPlayFocus = 0.9;
      gazeX = 0.82;
      gazeY = 0.28;
      faceDirty = true;
      headExtraYaw = 0.34;
      headExtraPitch = 0.12;
      headExtraRoll = -0.18;
    }

    if (
      Math.abs(targetLick - lickAmount) > 0.02 ||
      (targetLick > 0.1 && Math.floor(animTime * 24) !== Math.floor((animTime - safeDt) * 24))
    ) {
      lickAmount = THREE.MathUtils.lerp(lickAmount, targetLick, 1 - Math.exp(-14 * safeDt));
      faceDirty = true;
    } else if (targetLick === 0 && lickAmount > 0.005) {
      lickAmount = THREE.MathUtils.lerp(lickAmount, 0, 1 - Math.exp(-14 * safeDt));
      faceDirty = true;
    }

    if (Math.abs(targetYawn - yawnAmount) > 0.015) {
      yawnAmount = THREE.MathUtils.lerp(yawnAmount, targetYawn, 1 - Math.exp(-12 * safeDt));
      faceDirty = true;
    }

    if (Math.abs(targetPlayFocus - playFocus) > 0.02) {
      playFocus = THREE.MathUtils.lerp(playFocus, targetPlayFocus, 1 - Math.exp(-10 * safeDt));
      faceDirty = true;
    }

    // Layer playful/grooming head tilt cleanly on top of AvatarController's gaze quaternion
    if (
      Math.abs(headExtraPitch) > 0.002 ||
      Math.abs(headExtraYaw) > 0.002 ||
      Math.abs(headExtraRoll) > 0.002
    ) {
      _tmpEuler.set(headExtraPitch, headExtraYaw, headExtraRoll);
      _tmpQuat.setFromEuler(_tmpEuler);
      head.quaternion.multiply(_tmpQuat);
    }

    // Refresh matrices after spine/chest/head/squash adjustments
    root.updateWorldMatrix(true, true);
    _invBodySpace.copy(bodySpaceGroup.matrixWorld).invert();

    // 5. Animate Dangling Hind Legs Swinging Playfully Below the Bottom Edge of the Wooden Desk!
    const legRate =
      isSleeping
        ? 0.9
        : inListening
          ? 0.0 // phase-locked to musicBeatPhase below
          : showYarn || showSparkle || isIdleTail
            ? 5.2
            : ctx.state === "TYPING"
              ? 3.6 + ctx.typingSpeedNorm * 3.2
              : ctx.state === "PETTING"
                ? 4.4
                : 2.1;
    legSwingPhase += safeDt * legRate;

    if (isIdleStretch) {
      // Stretch BOTH dangling hind legs happily straight forward during big cat stretch & yawn!
      _legGoalL.set(-0.032 * stretchArc, 0.030 * stretchArc, 0.110 * stretchArc);
      _legGoalR.set(0.032 * stretchArc, 0.030 * stretchArc, 0.110 * stretchArc);
    } else if (isSleeping) {
      // Relaxed, droopy dangling feet softly breathing under the desk
      _legGoalL.set(0.012, -0.014 + breathe * 0.005, -0.02);
      _legGoalR.set(-0.012, -0.014 + breathe * 0.005, -0.02);
    } else if (inListening) {
      // Music rhythm alternating leg kicks under the desk!
      const kickAmp = (isMusicChill || isMusicBongo ? 0.068 : 0.048) * beatAmp;
      const pL = Math.sin(safeBeatPhase);
      const pR = Math.sin(safeBeatPhase + Math.PI);
      _legGoalL.set(halfBeat * 0.024, Math.max(0, pL) * kickAmp * 0.65, pL * kickAmp);
      _legGoalR.set(halfBeat * 0.024, Math.max(0, pR) * kickAmp * 0.65, pR * kickAmp);
    } else if (showYarn || showSparkle || isIdleTail) {
      // Excited playful alternating leg kicks!
      const pL = Math.sin(legSwingPhase);
      const pR = Math.sin(legSwingPhase + Math.PI);
      _legGoalL.set(pL * 0.018, Math.max(0, pL) * 0.036, pL * 0.056);
      _legGoalR.set(pR * 0.018, Math.max(0, pR) * 0.036, pR * 0.056);
    } else if (ctx.state === "TYPING") {
      // Playful little leg swing matching typing speed!
      const amp = 0.028 + ctx.typingSpeedNorm * 0.034;
      const pL = Math.sin(legSwingPhase);
      const pR = Math.sin(legSwingPhase + Math.PI);
      _legGoalL.set(0, Math.max(0, pL) * amp * 0.5, pL * amp);
      _legGoalR.set(0, Math.max(0, pR) * amp * 0.5, pR * amp);
    } else {
      // Cozy relaxed alternating office-chair dangling foot swing!
      const pL = Math.sin(legSwingPhase);
      const pR = Math.sin(legSwingPhase + Math.PI * 0.85);
      _legGoalL.set(0, Math.max(0, pL) * 0.022, pL * 0.038);
      _legGoalR.set(0, Math.max(0, pR) * 0.022, pR * 0.038);
    }

    stepSpringVec3(leftLegSpring, _legGoalL, 16.0, 0.72, safeDt);
    stepSpringVec3(rightLegSpring, _legGoalR, 16.0, 0.72, safeDt);

    // 6. Compute Silky Front Paw Targets (Typing, Mousing, 5 Self-Play Modes, 6 Feline Music Grooves!)
    const leftIsMouse = ctx.mouseActive && ctx.mouseSide === "screenLeft";
    const rightIsMouse = ctx.mouseActive && ctx.mouseSide === "screenRight";
    const leftTyping =
      ctx.state === "TYPING" && !leftIsMouse && (ctx.leftActivity > 0.04 || ctx.leftStrike > 0.01);
    const rightTyping =
      ctx.state === "TYPING" && !rightIsMouse && (ctx.rightActivity > 0.04 || ctx.rightStrike > 0.01);
    const anyTyping = leftTyping || rightTyping;

    let groomingLeft = false;
    let groomingRight = false;

    const computePawGoal = (
      side: -1 | 1,
      restPos: THREE.Vector3,
      worldDeskTarget: THREE.Vector3,
      isMouse: boolean,
      isTyping: boolean,
      strike: number,
      out: THREE.Vector3
    ): { rate: number; damping: number } => {
      // Default cozy chair-slouching rest: both paws resting visibly ON TOP of the desk edge!
      out.copy(restPos);
      out.y += breathe * 0.005;

      if (isSleeping) {
        // Cozy desk-nap posture: both chubby paws resting right ON TOP of the desk under its sleepy chin!
        out.set(side * 0.165, 0.304 + breathe * 0.005, 0.385);
        return { rate: 10, damping: 0.88 };
      }

      if (ctx.state === "PETTING") {
        // Blissful alternating cat-kneading (踩奶) right on top of the desk!
        const knead = Math.max(0, Math.sin(animTime * 6.4 + (side < 0 ? 0 : Math.PI)));
        out.set(side * 0.175, 0.312 + knead * 0.060, 0.390 + knead * 0.026);
        return { rate: 24, damping: 0.78 };
      }

      if (isMouse) {
        _tmpTarget.copy(ctx.mouseTarget).applyMatrix4(_invBodySpace);
        out.copy(_tmpTarget);
        out.y = Math.max(0.265, out.y - ctx.mouseStrike * 0.014);
        return { rate: 34, damping: 0.88 };
      }

      if (isTyping) {
        _tmpTarget.copy(worldDeskTarget).applyMatrix4(_invBodySpace);
        out.copy(_tmpTarget);
        out.y = Math.max(0.295, out.y + strike * 0.036);
        return { rate: 44 + ctx.typingSpeedNorm * 14, damping: 0.86 };
      }

      if (anyTyping) {
        // Companion paw hovers playfully ready right above its side of the keyboard
        out.set(side * 0.205, 0.312 + Math.sin(animTime * 4.5 + side) * 0.010, 0.40);
        return { rate: 20, damping: 0.84 };
      }

      // --- 6 Cat-Native Feline Music Listening Grooves (ALL paws strictly above the desk!) ---
      if (inListening) {
        if (isMusicGroom) {
          if (side === 1) {
            groomingRight = true;
            const cycleT = (safeBeatPhase * 0.22) % 1.0;
            if (cycleT < 0.62) {
              // Paw held right next to mouth & unobstructed pink licking tongue!
              const lickBob = Math.sin(animTime * 12.5) * 0.016;
              out.set(0.105, 0.525 + lickBob, 0.272);
            } else {
              // Smooth circular face-wash sweep across chubby right cheek & ear!
              const rub = ((cycleT - 0.62) / 0.38) * Math.PI * 2;
              out.set(0.175 + Math.cos(rub) * 0.045, 0.615 + Math.sin(rub) * 0.068, 0.238);
            }
            return { rate: 22, damping: 0.78 };
          }
          // Support paw planted visibly ON TOP of the desk tapping gently to the beat!
          out.set(-0.195, 0.304 + Math.max(0, beat) * 0.022 * beatAmp, 0.385);
          return { rate: 16, damping: 0.84 };
        }

        if (isMusicBongo) {
          // Hyper-cute Bongo Cat alternating desk drum taps cleanly ON TOP of the desk!
          const phase = side < 0 ? safeBeatPhase : safeBeatPhase + Math.PI;
          const lift = Math.max(0, Math.sin(phase)) * 0.125 * beatAmp;
          out.set(side * 0.215, 0.300 + lift, 0.415);
          return { rate: 36, damping: 0.76 };
        }

        if (isMusicKnead) {
          // Blissful rhythmic kneading (踩奶) cleanly above the desk to the music!
          const phase = side < 0 ? safeBeatPhase : safeBeatPhase + Math.PI;
          const knead = (0.5 + 0.5 * Math.sin(phase)) * 0.076 * beatAmp;
          out.set(side * 0.185, 0.312 + knead, 0.390 + knead * 0.35);
          return { rate: 24, damping: 0.78 };
        }

        if (isMusicBeckon) {
          // Classic Maneki-Neko (招财猫) curved rhythmic beckon wave high above the desk!
          const phase = side < 0 ? safeBeatPhase * 0.5 : safeBeatPhase * 0.5 + 0.5;
          const waveY = Math.sin(phase * 2) * 0.076 * beatAmp;
          const waveZ = Math.cos(phase * 2) * 0.050 * beatAmp;
          out.set(side * 0.245, 0.465 + waveY, 0.295 + waveZ);
          return { rate: 22, damping: 0.74 };
        }

        if (isMusicYarn) {
          // Bat the bouncing sticker yarn ball back and forth cleanly above the keyboard!
          const active = lastYarnBatSide === side;
          if (active) {
            out.set(yarnPos.x * 0.85 + side * 0.03, Math.max(0.32, yarnPos.y + 0.025), yarnPos.z - 0.01);
            return { rate: 32, damping: 0.78 };
          }
          out.set(side * 0.210, 0.315 + Math.abs(beat) * 0.032, 0.390);
          return { rate: 20, damping: 0.82 };
        }

        // isMusicChill: Both paws planted cozily ON TOP of the desk rhythmically tapping the beat!
        const tap = Math.max(0, Math.sin(safeBeatPhase + (side < 0 ? 0 : Math.PI))) * 0.042 * beatAmp;
        out.set(side * 0.195, 0.302 + tap, 0.395);
        return { rate: 18, damping: 0.82 };
      }

      // --- 5 Lively Autonomous Self-Play / Cat-Instinct Routines (IDLE — ALL paws above desk!) ---
      if (isIdleLick) {
        if (side === groomSide) {
          if (side < 0) groomingLeft = true;
          else groomingRight = true;
          const cycleT = (selfPlayElapsed % 2.2) / 2.2;
          if (cycleT < 0.62) {
            const lickBob = Math.sin(animTime * 12.5) * 0.016;
            out.set(side * 0.105, 0.525 + lickBob, 0.272);
          } else {
            const rub = ((cycleT - 0.62) / 0.38) * Math.PI * 2;
            out.set(side * (0.175 + Math.cos(rub) * 0.042), 0.615 + Math.sin(rub) * 0.068, 0.238);
          }
          return { rate: 22, damping: 0.78 };
        }
        // Support paw planted visibly ON TOP of the desk!
        out.set(side * 0.195, 0.302 + breathe * 0.006, 0.385);
        return { rate: 15, damping: 0.84 };
      }

      if (isIdleYarn) {
        const active = lastYarnBatSide === side;
        if (active) {
          out.set(yarnPos.x * 0.88 + side * 0.025, Math.max(0.32, yarnPos.y + 0.022), yarnPos.z - 0.01);
          return { rate: 34, damping: 0.78 };
        }
        out.set(side * 0.210, 0.315 + Math.sin(animTime * 5.0 + side) * 0.018, 0.390);
        return { rate: 20, damping: 0.82 };
      }

      if (isIdleSparkle) {
        // Playful alternating air-swipes trying to catch the fluttering sparkle butterfly!
        const closerSide: -1 | 1 = sparkleX < 0 ? -1 : 1;
        if (side === closerSide) {
          const swipe = Math.max(0, Math.sin(animTime * 6.8));
          out.set(
            THREE.MathUtils.clamp(sparkleX * 0.88, -0.35, 0.35),
            THREE.MathUtils.clamp(sparkleY - 0.03 + swipe * 0.055, 0.32, 0.68),
            sparkleZ - 0.01 + swipe * 0.04
          );
          return { rate: 28, damping: 0.72 };
        }
        out.set(side * 0.205, 0.335 + Math.sin(animTime * 4.5) * 0.025, 0.375);
        return { rate: 18, damping: 0.80 };
      }

      if (isIdleTail) {
        if (side === 1) {
          // Right paw reaches playfully to pat its own wagging tail tip cleanly above the desk!
          const pat = Math.sin(animTime * 7.2) * 0.032;
          out.set(
            THREE.MathUtils.clamp(tailTipLocal.x * 0.86, 0.18, 0.42),
            THREE.MathUtils.clamp(tailTipLocal.y * 0.92 + pat, 0.31, 0.50),
            THREE.MathUtils.clamp(tailTipLocal.z + 0.18, 0.18, 0.38)
          );
          return { rate: 26, damping: 0.76 };
        }
        // Left support paw planted visibly ON TOP of the desk!
        out.set(-0.195, 0.302, 0.385);
        return { rate: 15, damping: 0.84 };
      }

      if (isIdleStretch) {
        // Big happy cat stretch: both chubby paws lift cleanly from desk top high & wide while yawning!
        out.set(side * (0.20 + stretchArc * 0.15), 0.302 + stretchArc * 0.34, 0.365 - stretchArc * 0.03);
        return { rate: 16, damping: 0.76 };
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

    clampPointAboveDesk(_goalL, 0);
    clampPointAboveDesk(_goalR, 0);

    stepSpringVec3(leftPawSpring, _goalL, tuneL.rate, tuneL.damping, safeDt);
    stepSpringVec3(rightPawSpring, _goalR, tuneR.rate, tuneR.damping, safeDt);

    clampPointAboveDesk(leftPawSpring.value, 0);
    clampPointAboveDesk(rightPawSpring.value, 0);

    // 7. Rebuild smooth procedural tubes (neck, dangling hind legs, front paws, playful tail) & face
    updateNeckTube();
    updateDanglingHindLeg(
      -1,
      leftLegSpring.value.x,
      leftLegSpring.value.y,
      leftLegSpring.value.z,
      leftHindLegGeo,
      leftFootBeans
    );
    updateDanglingHindLeg(
      1,
      rightLegSpring.value.x,
      rightLegSpring.value.y,
      rightLegSpring.value.z,
      rightHindLegGeo,
      rightFootBeans
    );
    updateForelegTube(
      leftShoulderAnchor,
      leftPawSpring.value,
      leftArmGeo,
      leftFrontPawPads,
      -1,
      Math.max(ctx.leftStrike, ctx.listeningBlend * 0.5),
      groomingLeft
    );
    updateForelegTube(
      rightShoulderAnchor,
      rightPawSpring.value,
      rightArmGeo,
      rightFrontPawPads,
      1,
      Math.max(ctx.rightStrike, ctx.listeningBlend * 0.5),
      groomingRight
    );
    updateSlouchedTail(safeDt, ctx, isIdleTail);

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
    // Front paws, dangling hind legs & tail are driven by our 240Hz spring solver in updateProcedural
    screenLeftArm: null,
    screenRightArm: null,
    tailBones: [],
    screenLeftEar: { bone: leftEarBone, restQuat: leftEarBone.quaternion.clone() },
    screenRightEar: { bone: rightEarBone, restQuat: rightEarBone.quaternion.clone() },
    earOffsetLocal: new THREE.Vector3(0.338, 0.13, -0.02),
    pawClearanceY: 0.022,
    maxIkStretch: 1.52,
    torsoRadiusX: 0.31,
    torsoRadiusZ: 0.27,
    torsoCenterOffsetZ: 0.01,
    bellyMinY: -0.14,
    bellyMaxY: 0.35,
    armClearance: 0.056,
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
    triggerPreviewAction,
    matchedBones: [
      "hips",
      "spine",
      "chest",
      "neck",
      "head",
      "ear_L",
      "ear_R",
      "slouchForepaw_L(spring)",
      "slouchForepaw_R(spring)",
      "danglingHindLeg_L(spring)",
      "danglingHindLeg_R(spring)",
      "slouchTail(spring)",
    ],
    dispose() {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
