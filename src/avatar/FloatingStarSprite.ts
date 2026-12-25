import * as THREE from "three";
import { getFurStrandTexture } from "./PlushFurShells";
import type {
  ExpressionDriver,
  ProceduralAvatarContext,
  RiggedAvatar,
} from "./SkeletonAdapter";

const OP_SAMPLES = 24;
const OP_RADIAL = 8;
const AMB_SAMPLES = 16;
const AMB_RADIAL = 6;
const AMB_NODES = 11;

interface VerletTendril {
  nodes: THREE.Vector3[];
  prevNodes: THREE.Vector3[];
  segLen: number;
  anchorLocal: THREE.Vector3;
  archControlDir: THREE.Vector3;
  restEndDir: THREE.Vector3;
  phaseOffset: number;
  hasPom: boolean;
  baseRadius: number;
  tipRadius: number;
  tubeGeo: THREE.BufferGeometry;
  tubeMesh: THREE.Mesh;
  pomGroup: THREE.Group | null;
  pomGlowUniform: { value: number } | null;
  pomVel: THREE.Vector3;
  pomOffset: THREE.Vector3;
}

interface OperatingTentacle {
  role: "kbd0" | "kbd1" | "kbd2" | "mouse";
  anchorLocal: THREE.Vector3;
  midPos: THREE.Vector3;
  midVel: THREE.Vector3;
  tipPos: THREE.Vector3;
  ctrlPts: THREE.Vector3[];
  samplePts: THREE.Vector3[];
  tubeGeo: THREE.BufferGeometry;
  tubeMesh: THREE.Mesh;
  pomGroup: THREE.Group;
  pomGlowUniform: { value: number };
  flareEnergy: number;
}

function createTubeBufferGeometry(samples: number, radialSegs: number): THREE.BufferGeometry {
  const rings = samples;
  const cols = radialSegs + 1;
  const vertCount = rings * cols;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  for (let i = 0; i < rings; i++) {
    const v = i / (rings - 1);
    for (let j = 0; j < cols; j++) {
      const u = j / radialSegs;
      const idx = (i * cols + j) * 2;
      uvs[idx] = u;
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
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const _tan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _ref = new THREE.Vector3();

function updateTubeGeometryAlongPoints(
  geo: THREE.BufferGeometry,
  pts: THREE.Vector3[],
  radialSegs: number,
  baseRadius: number,
  tipRadius: number
): void {
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
  const rings = pts.length;
  const cols = radialSegs + 1;

  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    if (i === 0) {
      _tan.subVectors(pts[1], pts[0]);
    } else if (i === rings - 1) {
      _tan.subVectors(pts[rings - 1], pts[rings - 2]);
    } else {
      _tan.subVectors(pts[i + 1], pts[i - 1]);
    }
    if (_tan.lengthSq() < 1e-8) {
      _tan.set(0, -1, 0);
    } else {
      _tan.normalize();
    }

    if (Math.abs(_tan.y) < 0.92) {
      _ref.set(0, 1, 0);
    } else {
      _ref.set(1, 0, 0);
    }
    _norm.crossVectors(_tan, _ref).normalize();
    _binorm.crossVectors(_tan, _norm).normalize();

    // Smooth silky taper (pow(t, 0.7) directly from The Fallen Star's ribbon arm taper)
    const r = THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow(t, 0.7));
    const p = pts[i];
    for (let j = 0; j < cols; j++) {
      const ang = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const nx = _norm.x * ca + _binorm.x * sa;
      const ny = _norm.y * ca + _binorm.y * sa;
      const nz = _norm.z * ca + _binorm.z * sa;

      const idx = (i * cols + j) * 3;
      posArr[idx] = p.x + nx * r;
      posArr[idx + 1] = p.y + ny * r;
      posArr[idx + 2] = p.z + nz * r;
      normArr[idx] = nx;
      normArr[idx + 1] = ny;
      normArr[idx + 2] = nz;
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

function evalCatmullRomChain(ctrl: THREE.Vector3[], out: THREE.Vector3[]): void {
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
 * Generates a single batched BufferGeometry of thousands of real 3D curved, tapered dandelion hair strands
 * radiating organically from a sphere/ellipsoid — matching "The Fallen Star"'s signature wispy-spiky
 * dandelion puffball silhouette at 60+ FPS in ONE draw call!
 */
function buildDandelionHairStrandsGeometry(opts: {
  strandCount: number;
  segments: number;
  baseRadiusX: number;
  baseRadiusY: number;
  baseRadiusZ: number;
  minLen: number;
  maxLen: number;
  baseWidth: number;
  seed: number;
  clearFaceWindow: boolean;
}): THREE.BufferGeometry {
  const {
    strandCount,
    segments,
    baseRadiusX,
    baseRadiusY,
    baseRadiusZ,
    minLen,
    maxLen,
    baseWidth,
    seed: initialSeed,
    clearFaceWindow,
  } = opts;

  let s = initialSeed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const vertsPerStrand = (segments + 1) * 2;
  const totalVerts = strandCount * vertsPerStrand;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  // aStrandData: x = lengthwise t (0=root..1=tip), y = frontness (1=front center face..0=back rim), z = random tint/phase
  const strandData = new Float32Array(totalVerts * 3);
  const indices: number[] = [];

  const dir = new THREE.Vector3();
  const rootPos = new THREE.Vector3();
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();
  const upRef = new THREE.Vector3();
  const curlAxis = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < strandCount; i++) {
    // Fibonacci sphere distribution + organic jitter for lush uniform coverage with zero bald spots
    const y = 1 - ((i + 0.5) / strandCount) * 2;
    const rRing = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + (rand() - 0.5) * 0.25;
    dir.set(Math.cos(theta) * rRing, y, Math.sin(theta) * rRing).normalize();

    // Slightly jitter direction for spiky natural tufts (clump-like dandelion burst)
    dir.x += (rand() - 0.5) * 0.16;
    dir.y += (rand() - 0.5) * 0.16;
    dir.z += (rand() - 0.5) * 0.16;
    dir.normalize();

    rootPos.set(dir.x * baseRadiusX, dir.y * baseRadiusY, dir.z * baseRadiusZ);

    // Frontness: 1.0 right around the warm golden-cream face (+Z), 0.0 on the cool slate-blue outer rim & back!
    const frontness = THREE.MathUtils.clamp((dir.z + 0.35) / 1.35, 0, 1);

    // Longer wispy guard hairs on the outer rim/back silhouette, softer shorter golden plush around the face!
    let len = THREE.MathUtils.lerp(maxLen, minLen, Math.pow(frontness, 1.35)) * (0.76 + rand() * 0.52);

    // Gently part & shorten hairs directly covering the tiny eyes & dot nose so the cute face peeks out cleanly!
    if (clearFaceWindow && dir.z > 0.72) {
      const dEyeL = Math.hypot((rootPos.x + 0.055) / 0.037, (rootPos.y - 0.012) / 0.033);
      const dEyeR = Math.hypot((rootPos.x - 0.055) / 0.037, (rootPos.y - 0.012) / 0.033);
      const dNose = Math.hypot(rootPos.x / 0.027, (rootPos.y + 0.021) / 0.027);
      const minD = Math.min(dEyeL, dEyeR, dNose);
      if (minD < 1.28) {
        const part = THREE.MathUtils.smoothstep(minD, 0.45, 1.28);
        len *= 0.14 + 0.86 * part;
      }
    }

    // Orthonormal ribbon basis (randomly twisted around strand axis so hair reads plush from EVERY angle!)
    if (Math.abs(dir.y) < 0.9) upRef.set(0, 1, 0);
    else upRef.set(1, 0, 0);
    sideA.crossVectors(dir, upRef).normalize();
    sideB.crossVectors(dir, sideA).normalize();

    const twist = rand() * Math.PI * 2;
    const ct = Math.cos(twist);
    const st = Math.sin(twist);
    const ribbonSideX = sideA.x * ct + sideB.x * st;
    const ribbonSideY = sideA.y * ct + sideB.y * st;
    const ribbonSideZ = sideA.z * ct + sideB.z * st;

    // Gentle organic droop + random wild dandelion bend
    const bendAmt = (0.12 + rand() * 0.24) * len;
    const bendAng = rand() * Math.PI * 2;
    curlAxis
      .set(
        sideA.x * Math.cos(bendAng) + sideB.x * Math.sin(bendAng),
        sideA.y * Math.cos(bendAng) + sideB.y * Math.sin(bendAng) - 0.35,
        sideA.z * Math.cos(bendAng) + sideB.z * Math.sin(bendAng)
      )
      .normalize();

    const strandSeed = rand();
    const baseVert = i * vertsPerStrand;

    for (let k = 0; k <= segments; k++) {
      const t = k / segments;
      // Taper cleanly to a crisp fine hair tip!
      const halfW = baseWidth * (1.0 - Math.pow(t, 0.85) * 0.92);
      const bend = t * t * bendAmt;
      pt.set(
        rootPos.x + dir.x * (t * len) + curlAxis.x * bend,
        rootPos.y + dir.y * (t * len) + curlAxis.y * bend,
        rootPos.z + dir.z * (t * len) + curlAxis.z * bend
      );

      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? -1 : 1;
        const vIdx = baseVert + k * 2 + side;
        positions[vIdx * 3] = pt.x + ribbonSideX * halfW * sgn;
        positions[vIdx * 3 + 1] = pt.y + ribbonSideY * halfW * sgn;
        positions[vIdx * 3 + 2] = pt.z + ribbonSideZ * halfW * sgn;
        // Outward spherical normal keeps lighting super soft & fluffy (no harsh flat-card lighting!)
        normals[vIdx * 3] = dir.x;
        normals[vIdx * 3 + 1] = dir.y;
        normals[vIdx * 3 + 2] = dir.z;
        strandData[vIdx * 3] = t;
        strandData[vIdx * 3 + 1] = frontness;
        strandData[vIdx * 3 + 2] = strandSeed;
      }

      if (k < segments) {
        const a = baseVert + k * 2;
        const b = baseVert + k * 2 + 1;
        const c = baseVert + (k + 1) * 2;
        const d = baseVert + (k + 1) * 2 + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("aStrand", new THREE.BufferAttribute(strandData, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds the 3rd desktop sprite character: "Fallen Star Drifter" (浮空星灵 · 毛绒触手款)
 * Faithfully inspired by "The Fallen Star" floating dandelion puffball sprite (`drifter` / `driftling`):
 * - Plump warm honey-cream center transitioning to long spiky-soft misty slate-blue dandelion hair strands!
 * - Tiny, closely-set glossy black bead eyes + tiny dot nose peeking adorably from the golden center fluff!
 * - Graceful 360° radiating slender silky cream tendrils tipped with miniature matching dandelion pompoms!
 * - 2 primary keyboard & mouse operating tentacles whose fluffy glowing dandelion pompoms directly tap every key & mouse!
 * - 6 long fine curly bare silk wisps trailing dreamily in gentle air currents!
 */
export function createFloatingStarSpriteAvatar(): RiggedAvatar {
  const root = new THREE.Group();
  root.name = "FloatingStarSpriteRoot";

  const disposables: Array<{ dispose(): void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const furTex = getFurStrandTexture();

  // Exact Fallen Star screenshot palette: warm honey-cream inner fluff -> misty winter slate-blue outer halo!
  // Both remain 100% live-dyeable from Settings ("毛发顶部色" = inner warm core, "毛发底部色" = outer cool rim halo)!
  const colorInnerUniform = { value: new THREE.Color("#F3D9A6") };
  const colorOuterUniform = { value: new THREE.Color("#7B8CA8") };
  const trailUniform = { value: new THREE.Vector3(0, 0, 0) };
  const timeUniform = { value: 0 };
  const rimGlowUniform = { value: 1.0 };

  const hoverGroup = new THREE.Group();
  hoverGroup.name = "StarHoverGroup";
  hoverGroup.position.set(0, 0.72, 0.0);
  root.add(hoverGroup);

  const headAnchor = new THREE.Group();
  headAnchor.name = "head";
  hoverGroup.add(headAnchor);

  const tentacleRoot = new THREE.Group();
  tentacleRoot.name = "StarTentacleRoot";
  root.add(tentacleRoot);

  // -------------------------------------------------------------------------
  // 1. DENSE PLUSH INNER PUFFBALL CORE + 4,000 REAL 3D DANDELION HAIR STRANDS!
  //    Plump, commanding ~1.52x base body size for lush adorable desktop presence!
  // -------------------------------------------------------------------------
  const CORE_RX = 0.252;
  const CORE_RY = 0.24;
  const CORE_RZ = 0.24;

  const coreGeo = trackGeo(new THREE.SphereGeometry(1.0, 40, 30));
  coreGeo.scale(CORE_RX, CORE_RY, CORE_RZ);

  const coreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  coreMat.onBeforeCompile = (shader) => {
    shader.uniforms.uColorInner = colorInnerUniform;
    shader.uniforms.uColorOuter = colorOuterUniform;
    shader.uniforms.uFurMap = { value: furTex };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vObjN;
        varying vec2 vCoreUv;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vObjN = normalize(normal);
        vCoreUv = uv;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        uniform sampler2D uFurMap;
        varying vec3 vObjN;
        varying vec2 vCoreUv;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float front = clamp((vObjN.z + 0.25) / 1.15, 0.0, 1.0);
        vec4 fTex = texture2D(uFurMap, vCoreUv * 7.5);
        vec3 baseCol = mix(uColorOuter * 0.72, uColorInner * 0.88, smoothstep(0.15, 0.85, front));
        diffuseColor.rgb = baseCol * mix(0.82, 1.08, fTex.g);`
      );
  };
  coreMat.customProgramCacheKey = () => "star_dandelion_core_v2";

  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  coreMesh.userData.hitZone = "head";
  coreMesh.userData.headThresholdY = 0.56;
  headAnchor.add(coreMesh);

  // 4,000 real 3D curved tapered dandelion hair strands (SINGLE draw call!)
  const bodyStrandsGeo = trackGeo(
    buildDandelionHairStrandsGeometry({
      strandCount: 4000,
      segments: 4,
      baseRadiusX: CORE_RX * 0.95,
      baseRadiusY: CORE_RY * 0.95,
      baseRadiusZ: CORE_RZ * 0.95,
      minLen: 0.075,
      maxLen: 0.196,
      baseWidth: 0.0165,
      seed: 421907,
      clearFaceWindow: true,
    })
  );

  const bodyStrandsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  bodyStrandsMat.onBeforeCompile = (shader) => {
    shader.uniforms.uColorInner = colorInnerUniform;
    shader.uniforms.uColorOuter = colorOuterUniform;
    shader.uniforms.uTrail = trailUniform;
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uRimGlow = rimGlowUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec3 aStrand;
        uniform vec3 uTrail;
        uniform float uTime;
        varying vec3 vStrand;
        varying vec3 vViewN;
        varying vec3 vViewP;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vStrand = aStrand;
        float t = aStrand.x;
        float ph = aStrand.z * 6.2831;
        // Soft floating dandelion wind flutter + velocity trailing lag along outer wisps
        float flutter = sin(uTime * 1.9 + ph - t * 2.6) * 0.0085 * t * t;
        float flutter2 = cos(uTime * 1.35 + ph * 1.7 - t * 2.0) * 0.0065 * t * t;
        transformed += uTrail * (t * t) * 0.065 + vec3(flutter, flutter2 * 0.7, flutter * 0.5);`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vViewN = normalize(normalMatrix * objectNormal);
        vViewP = -mvPosition.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        uniform float uRimGlow;
        varying vec3 vStrand;
        varying vec3 vViewN;
        varying vec3 vViewP;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float t = vStrand.x;
        float front = vStrand.y;
        float rnd = vStrand.z;
        // Signature Fallen Star radial dandelion palette:
        // Warm golden-cream inner face fluff -> misty slate-blue outer guard-hair halo!
        float blueMix = clamp((1.0 - smoothstep(0.32, 0.86, front)) * 0.85 + smoothstep(0.45, 1.0, t) * (1.0 - front * 0.72) * 0.65, 0.0, 1.0);
        vec3 hairCol = mix(uColorInner, uColorOuter, blueMix);
        // Deep cozy root shading -> bright airy frosted hair tips!
        float rootAo = mix(0.62, 1.18, pow(t, 0.62));
        float strandVar = mix(0.86, 1.14, rnd);
        vec3 viewDir = normalize(vViewP);
        float rim = pow(clamp(1.0 - abs(dot(normalize(vViewN), viewDir)), 0.0, 1.0), 1.9) * (0.14 + 0.22 * t) * uRimGlow;
        vec3 rimTint = mix(uColorOuter * 1.35, vec3(1.0, 0.96, 0.88), front * 0.65);
        diffuseColor.rgb = hairCol * rootAo * strandVar + rimTint * rim;`
      );
  };
  bodyStrandsMat.customProgramCacheKey = () => "star_dandelion_strands_v2";

  const bodyStrandsMesh = new THREE.Mesh(bodyStrandsGeo, bodyStrandsMat);
  bodyStrandsMesh.castShadow = false;
  bodyStrandsMesh.receiveShadow = false;
  bodyStrandsMesh.raycast = () => {};
  headAnchor.add(bodyStrandsMesh);

  // -------------------------------------------------------------------------
  // 2. TINY, CLOSELY-SET, SHY FOREST-SPIRIT FACE (exact media_1797479230003_e8e92fda.jpg!)
  // -------------------------------------------------------------------------
  const eyeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x090b16,
      roughness: 0.05,
      metalness: 0.12,
    })
  );
  const glintMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    })
  );
  const noseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x261a1c,
      roughness: 0.32,
      metalness: 0.04,
    })
  );

  // Tiny adorable slightly-horizontal oval glossy black bead eyes peeking through golden fluff!
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.022, 20, 16));
  eyeGeo.scale(1.16, 0.86, 0.72);
  const glintGeo = trackGeo(new THREE.SphereGeometry(0.0054, 10, 10));
  const happyArcGeo = trackGeo(new THREE.TorusGeometry(0.022, 0.0056, 10, 16, Math.PI));

  const eyeSockets: THREE.Group[] = [];
  const openEyes: THREE.Group[] = [];
  const happyArcs: THREE.Mesh[] = [];

  for (const sx of [-1, 1]) {
    const socket = new THREE.Group();
    socket.position.set(sx * 0.055, 0.012, CORE_RZ + 0.032);
    headAnchor.add(socket);
    eyeSockets.push(socket);

    const openG = new THREE.Group();
    const eyeMesh = new THREE.Mesh(eyeGeo, eyeMat);
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(-0.0062, 0.0064, 0.014);
    openG.add(eyeMesh, glint);
    socket.add(openG);
    openEyes.push(openG);

    const arc = new THREE.Mesh(happyArcGeo, eyeMat);
    arc.position.set(0, -0.0045, 0.0095);
    arc.visible = false;
    socket.add(arc);
    happyArcs.push(arc);
  }

  // Tiny precious button dot nose nestled right between the lower inner eye corners
  const noseGeo = trackGeo(new THREE.SphereGeometry(0.0112, 16, 12));
  noseGeo.scale(1.08, 0.82, 0.72);
  const noseMesh = new THREE.Mesh(noseGeo, noseMat);
  noseMesh.position.set(0, -0.02, CORE_RZ + 0.04);
  headAnchor.add(noseMesh);

  // -------------------------------------------------------------------------
  // 3. MINIATURE DANDELION POMPOM FACTORY (matching warm-core -> cool-slate-halo pom!)
  // -------------------------------------------------------------------------
  const sharedPomCoreGeo = trackGeo(new THREE.SphereGeometry(1.0, 16, 12));
  const sharedPomStrandsGeo = trackGeo(
    buildDandelionHairStrandsGeometry({
      strandCount: 165,
      segments: 3,
      baseRadiusX: 0.92,
      baseRadiusY: 0.92,
      baseRadiusZ: 0.92,
      minLen: 0.48,
      maxLen: 0.92,
      baseWidth: 0.145,
      seed: 91321,
      clearFaceWindow: false,
    })
  );

  function createDandelionPom(coreRadius: number): {
    group: THREE.Group;
    glowUniform: { value: number };
  } {
    const group = new THREE.Group();
    const glowUniform = { value: 1.0 };

    const pomCoreMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color("#FFB558"),
        emissiveIntensity: 0.35,
        roughness: 0.88,
        metalness: 0.0,
      })
    );
    pomCoreMat.onBeforeCompile = (shader) => {
      shader.uniforms.uColorInner = colorInnerUniform;
      shader.uniforms.uGlow = glowUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 uColorInner;
          uniform float uGlow;`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          vec3 cold = uColorInner * vec3(0.48, 0.58, 0.82);
          vec3 lit = mix(cold, uColorInner, clamp(uGlow, 0.0, 1.0));
          diffuseColor.rgb = lit * 0.9 + vec3(1.3, 0.82, 0.32) * max(0.0, uGlow - 0.95) * 0.45;`
        );
    };
    pomCoreMat.customProgramCacheKey = () => "star_pom_core_v2";

    const core = new THREE.Mesh(sharedPomCoreGeo, pomCoreMat);
    core.scale.setScalar(coreRadius);
    core.castShadow = true;
    group.add(core);

    const pomStrandMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.0,
        side: THREE.DoubleSide,
      })
    );
    pomStrandMat.onBeforeCompile = (shader) => {
      shader.uniforms.uColorInner = colorInnerUniform;
      shader.uniforms.uColorOuter = colorOuterUniform;
      shader.uniforms.uGlow = glowUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec3 aStrand;
          varying vec3 vStrand;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vStrand = aStrand;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 uColorInner;
          uniform vec3 uColorOuter;
          uniform float uGlow;
          varying vec3 vStrand;`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float t = vStrand.x;
          float front = vStrand.y;
          float rnd = vStrand.z;
          // Exact miniature dandelion pom look: warm honey-cream center + cool slate-blue wispy outer rim!
          float rimBlue = clamp((1.0 - smoothstep(0.28, 0.82, front)) * 0.82 + smoothstep(0.42, 1.0, t) * 0.58, 0.0, 1.0);
          vec3 baseCol = mix(uColorInner, uColorOuter, rimBlue);
          vec3 coldCol = baseCol * vec3(0.55, 0.65, 0.9);
          vec3 lit = mix(coldCol, baseCol, clamp(uGlow, 0.0, 1.0));
          vec3 warmFlare = vec3(1.45, 0.88, 0.36) * max(0.0, uGlow - 0.92) * (1.0 - rimBlue * 0.55);
          diffuseColor.rgb = lit * mix(0.7, 1.18, t) * mix(0.88, 1.12, rnd) + warmFlare * 0.5;`
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(1.0, 0.72, 0.34) * max(0.0, uGlow - 0.68) * (0.22 + 0.32 * vStrand.x);`
        );
    };
    pomStrandMat.customProgramCacheKey = () => "star_pom_strands_v2";

    const strands = new THREE.Mesh(sharedPomStrandsGeo, pomStrandMat);
    strands.scale.setScalar(coreRadius);
    strands.raycast = () => {};
    group.add(strands);

    return { group, glowUniform };
  }

  // Live-dyeable silky tentacle filament materials (react seamlessly to Settings fur color gradient!)
  const silkTentacleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color("#F3D9A6"),
      emissiveIntensity: 0.16,
      roughness: 0.34,
      metalness: 0.04,
    })
  );
  silkTentacleMat.onBeforeCompile = (shader) => {
    shader.uniforms.uColorInner = colorInnerUniform;
    shader.uniforms.uColorOuter = colorOuterUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vTentU;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vTentU = uv.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        varying float vTentU;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Smooth luminous gradient along each tentacle: soft outer-rim hue at root -> warm inner-core hue toward pompom tip!
        vec3 rootTint = mix(uColorOuter, uColorInner, 0.42);
        vec3 tipTint = mix(uColorInner, vec3(1.0), 0.18);
        diffuseColor.rgb = mix(rootTint, tipTint, smoothstep(0.0, 0.92, vTentU));`
      );
  };
  silkTentacleMat.customProgramCacheKey = () => "star_silk_tentacle_dyed_v1";

  const bareWhiskerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color("#F3D9A6"),
      emissiveIntensity: 0.22,
      roughness: 0.28,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
    })
  );
  bareWhiskerMat.onBeforeCompile = (shader) => {
    shader.uniforms.uColorInner = colorInnerUniform;
    shader.uniforms.uColorOuter = colorOuterUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vWhiskerU;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vWhiskerU = uv.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        varying float vWhiskerU;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 rootTint = mix(uColorOuter, uColorInner, 0.35);
        vec3 tipTint = mix(uColorInner, vec3(1.0), 0.28);
        diffuseColor.rgb = mix(rootTint, tipTint, smoothstep(0.0, 1.0, vWhiskerU));`
      );
  };
  bareWhiskerMat.customProgramCacheKey = () => "star_bare_whisker_dyed_v1";

  // -------------------------------------------------------------------------
  // 4. FOUR BALANCED OPERATING SILKY POMPOM TENTACLES:
  //    - 1 dedicated mouse tentacle (`mouse`, auto-mirrors with mirrorDesk!)
  //    - 3 evenly-distributed keyboard zone tentacles (`kbd0` left 1/3, `kbd1` center 1/3, `kbd2` right 1/3)
  // -------------------------------------------------------------------------
  const opTentacles: OperatingTentacle[] = [];
  const opSpecs: Array<{
    role: "kbd0" | "kbd1" | "kbd2" | "mouse";
    anchorLocal: THREE.Vector3;
    initMid: THREE.Vector3;
    initTip: THREE.Vector3;
    pomRadius: number;
  }> = [
    {
      role: "mouse",
      anchorLocal: new THREE.Vector3(-0.242, -0.055, 0.025),
      initMid: new THREE.Vector3(-0.56, 0.48, 0.08),
      initTip: new THREE.Vector3(-0.66, 0.16, 0.24),
      pomRadius: 0.04,
    },
    {
      role: "kbd0",
      anchorLocal: new THREE.Vector3(-0.112, -0.19, 0.06),
      initMid: new THREE.Vector3(-0.26, 0.44, 0.14),
      initTip: new THREE.Vector3(-0.32, 0.16, 0.24),
      pomRadius: 0.039,
    },
    {
      role: "kbd1",
      anchorLocal: new THREE.Vector3(0.102, -0.19, 0.06),
      initMid: new THREE.Vector3(0.06, 0.43, 0.16),
      initTip: new THREE.Vector3(0.08, 0.16, 0.24),
      pomRadius: 0.039,
    },
    {
      role: "kbd2",
      anchorLocal: new THREE.Vector3(0.242, -0.055, 0.025),
      initMid: new THREE.Vector3(0.46, 0.46, 0.12),
      initTip: new THREE.Vector3(0.48, 0.16, 0.24),
      pomRadius: 0.039,
    },
  ];

  for (const spec of opSpecs) {
    const tubeGeo = trackGeo(createTubeBufferGeometry(OP_SAMPLES, OP_RADIAL));
    const tubeMesh = new THREE.Mesh(tubeGeo, silkTentacleMat);
    tubeMesh.castShadow = true;
    tubeMesh.frustumCulled = false;
    tubeMesh.userData.hitZone = "body";
    tentacleRoot.add(tubeMesh);

    const pom = createDandelionPom(spec.pomRadius);
    tentacleRoot.add(pom.group);

    opTentacles.push({
      role: spec.role,
      anchorLocal: spec.anchorLocal,
      midPos: spec.initMid.clone(),
      midVel: new THREE.Vector3(),
      tipPos: spec.initTip.clone(),
      ctrlPts: [
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      ],
      samplePts: Array.from({ length: OP_SAMPLES }, () => new THREE.Vector3()),
      tubeGeo,
      tubeMesh,
      pomGroup: pom.group,
      pomGlowUniform: pom.glowUniform,
      flareEnergy: 0,
    });
  }

  // -------------------------------------------------------------------------
  // 5. LONGER, LUSH 360° ARCHING DECORATIVE POMPOM TENDRILS + FLOWING SILKY WHISKERS
  // -------------------------------------------------------------------------
  const ambientTentacles: VerletTendril[] = [];
  const ambientSpecs: Array<{
    anchor: [number, number, number];
    archDir: [number, number, number];
    endDir: [number, number, number];
    length: number;
    hasPom: boolean;
    pomRadius: number;
    baseR: number;
    tipR: number;
  }> = [
    // 2 graceful upward antennae pompom tendrils rising from the larger crown!
    {
      anchor: [-0.085, 0.212, -0.02],
      archDir: [-0.48, 0.85, 0.05],
      endDir: [-0.36, 0.92, 0.04],
      length: 0.31,
      hasPom: true,
      pomRadius: 0.029,
      baseR: 0.006,
      tipR: 0.004,
    },
    {
      anchor: [0.074, 0.214, -0.015],
      archDir: [0.28, 0.94, 0.04],
      endDir: [0.22, 0.97, 0.02],
      length: 0.3,
      hasPom: true,
      pomRadius: 0.029,
      baseR: 0.006,
      tipR: 0.004,
    },
    // Longer sweeping left-upper & left-mid arching pompom tendrils
    {
      anchor: [-0.22, 0.115, -0.02],
      archDir: [-0.88, 0.45, 0.05],
      endDir: [-0.75, 0.65, 0.04],
      length: 0.48,
      hasPom: true,
      pomRadius: 0.035,
      baseR: 0.0064,
      tipR: 0.0042,
    },
    {
      anchor: [-0.232, -0.01, -0.025],
      archDir: [-0.96, 0.08, 0.04],
      endDir: [-0.94, -0.26, 0.06],
      length: 0.52,
      hasPom: true,
      pomRadius: 0.036,
      baseR: 0.0066,
      tipR: 0.0042,
    },
    // Longer sweeping right-upper & right-mid arching pompom tendrils
    {
      anchor: [0.22, 0.106, -0.02],
      archDir: [0.9, 0.34, 0.05],
      endDir: [0.81, 0.57, 0.04],
      length: 0.49,
      hasPom: true,
      pomRadius: 0.034,
      baseR: 0.0064,
      tipR: 0.0042,
    },
    {
      anchor: [0.232, -0.025, -0.025],
      archDir: [0.95, -0.14, 0.04],
      endDir: [0.89, -0.4, 0.06],
      length: 0.53,
      hasPom: true,
      pomRadius: 0.036,
      baseR: 0.0066,
      tipR: 0.0042,
    },
    // 6 long, flowing, ethereal bare silky whiskers trailing sideways & softly underneath!
    {
      anchor: [-0.205, -0.07, -0.02],
      archDir: [-0.94, -0.28, 0.02],
      endDir: [-0.78, -0.62, 0.03],
      length: 0.62,
      hasPom: false,
      pomRadius: 0,
      baseR: 0.0044,
      tipR: 0.0017,
    },
    {
      anchor: [-0.14, -0.175, -0.03],
      archDir: [-0.62, -0.76, 0.0],
      endDir: [-0.46, -0.88, 0.0],
      length: 0.54,
      hasPom: false,
      pomRadius: 0,
      baseR: 0.0042,
      tipR: 0.0016,
    },
    {
      anchor: [-0.04, -0.205, -0.035],
      archDir: [-0.22, -0.94, 0.0],
      endDir: [-0.34, -0.92, 0.0],
      length: 0.5,
      hasPom: false,
      pomRadius: 0,
      baseR: 0.004,
      tipR: 0.0016,
    },
    {
      anchor: [0.05, -0.205, -0.035],
      archDir: [0.24, -0.94, 0.0],
      endDir: [0.36, -0.92, 0.0],
      length: 0.5,
      hasPom: false,
      pomRadius: 0,
      baseR: 0.004,
      tipR: 0.0016,
    },
    {
      anchor: [0.205, -0.065, -0.02],
      archDir: [0.95, -0.18, 0.02],
      endDir: [0.86, -0.48, 0.03],
      length: 0.64,
      hasPom: false,
      pomRadius: 0,
      baseR: 0.0044,
      tipR: 0.0017,
    },
    {
      anchor: [0.145, -0.17, -0.03],
      archDir: [0.66, -0.72, 0.0],
      endDir: [0.5, -0.86, 0.0],
      length: 0.55,
      hasPom: false,
      pomRadius: 0,
      baseR: 0.0042,
      tipR: 0.0016,
    },
  ];

  for (let idx = 0; idx < ambientSpecs.length; idx++) {
    const spec = ambientSpecs[idx];
    const anchorLocal = new THREE.Vector3(...spec.anchor);
    const archControlDir = new THREE.Vector3(...spec.archDir).normalize();
    const restEndDir = new THREE.Vector3(...spec.endDir).normalize();
    const segLen = spec.length / (AMB_NODES - 1);

    const nodes: THREE.Vector3[] = [];
    const prevNodes: THREE.Vector3[] = [];
    for (let k = 0; k < AMB_NODES; k++) {
      const f = k / (AMB_NODES - 1);
      const dirX = THREE.MathUtils.lerp(archControlDir.x, restEndDir.x, f);
      const dirY = THREE.MathUtils.lerp(archControlDir.y, restEndDir.y, f);
      const dirZ = THREE.MathUtils.lerp(archControlDir.z, restEndDir.z, f);
      const p = new THREE.Vector3(
        anchorLocal.x + dirX * segLen * k,
        0.72 + anchorLocal.y + dirY * segLen * k,
        anchorLocal.z + dirZ * segLen * k
      );
      nodes.push(p);
      prevNodes.push(p.clone());
    }

    const tubeGeo = trackGeo(createTubeBufferGeometry(AMB_SAMPLES, AMB_RADIAL));
    const tubeMesh = new THREE.Mesh(tubeGeo, spec.hasPom ? silkTentacleMat : bareWhiskerMat);
    tubeMesh.frustumCulled = false;
    tubeMesh.userData.hitZone = "body";
    tentacleRoot.add(tubeMesh);

    let pomGroup: THREE.Group | null = null;
    let pomGlowUniform: { value: number } | null = null;
    if (spec.hasPom) {
      const pom = createDandelionPom(spec.pomRadius);
      tentacleRoot.add(pom.group);
      pomGroup = pom.group;
      pomGlowUniform = pom.glowUniform;
    }

    ambientTentacles.push({
      nodes,
      prevNodes,
      segLen,
      anchorLocal,
      archControlDir,
      restEndDir,
      phaseOffset: idx * 1.13,
      hasPom: spec.hasPom,
      baseRadius: spec.baseR,
      tipRadius: spec.tipR,
      tubeGeo,
      tubeMesh,
      pomGroup,
      pomGlowUniform,
      pomVel: new THREE.Vector3(),
      pomOffset: new THREE.Vector3(),
    });
  }

  // -------------------------------------------------------------------------
  // 6. EXPRESSION DRIVER (Blinking, Happy Squint ^ ^, Sleep, Eye Look)
  // -------------------------------------------------------------------------
  let blinkVal = 0;
  let happyVal = 0;
  let frownVal = 0;
  let sleepVal = 0;

  const updateFace = () => {
    const showHappy = happyVal > 0.45 && sleepVal < 0.5;
    for (let i = 0; i < 2; i++) {
      openEyes[i].visible = !showHappy;
      happyArcs[i].visible = showHappy;
      const closeAmt = Math.max(blinkVal, sleepVal * 0.94);
      openEyes[i].scale.y = Math.max(0.1, 1 - closeAmt * 0.9);
      openEyes[i].scale.x = 1 + closeAmt * 0.14 + frownVal * 0.08;
    }
  };

  const expressions: ExpressionDriver = {
    setBlink(amount) {
      blinkVal = THREE.MathUtils.clamp(amount, 0, 1);
      updateFace();
    },
    setHappy(amount) {
      happyVal = THREE.MathUtils.clamp(amount, 0, 1);
      updateFace();
    },
    setFrown(amount) {
      frownVal = THREE.MathUtils.clamp(amount, 0, 1);
      updateFace();
    },
    setSleep(amount) {
      sleepVal = THREE.MathUtils.clamp(amount, 0, 1);
      updateFace();
    },
    setEyeLook(nx, ny) {
      const ox = THREE.MathUtils.clamp(nx, -1, 1) * 0.017;
      const oy = THREE.MathUtils.clamp(-ny, -1, 1) * 0.012;
      eyeSockets[0].position.set(-0.055 + ox, 0.012 + oy, CORE_RZ + 0.032);
      eyeSockets[1].position.set(0.055 + ox, 0.012 + oy, CORE_RZ + 0.032);
    },
    setMusicLevel(level, bass) {
      rimGlowUniform.value = 1.0 + level * 0.45 + bass * 0.55;
    },
  };

  // -------------------------------------------------------------------------
  // 7. REAL-TIME 3D WANDERING (SLERP RETURN), TRAILING FUR & MUSICAL TENTACLES
  // -------------------------------------------------------------------------
  let elapsed = 0;
  let prevDt = 1 / 60;
  let wanderClock = 0;
  let activeClock = 0;
  // 1.0 = full free idle wandering, 0.0 = compact active operating zone (smoothly interpolated!)
  let wanderBlend = 1.0;
  const hoverPos = new THREE.Vector3(0, 0.76, 0);
  const prevHoverPos = new THREE.Vector3(0, 0.76, 0);
  const smoothHoverVel = new THREE.Vector3();
  const hoverQuat = new THREE.Quaternion();
  const targetQuat = new THREE.Quaternion();
  const desiredPos = new THREE.Vector3();
  const wanderTargetPos = new THREE.Vector3();
  const activeTargetPos = new THREE.Vector3();
  const tempEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const prevHoverWorld = new THREE.Vector3();
  const smoothTrail = new THREE.Vector3();
  let initialized = false;
  const invRootMat = new THREE.Matrix4();
  const tmpWorld = new THREE.Vector3();
  const tmpLocal = new THREE.Vector3();
  const tmpAnchor = new THREE.Vector3();
  const tmpDelta = new THREE.Vector3();
  const ambSamplesScratch = Array.from({ length: AMB_SAMPLES }, () => new THREE.Vector3());

  const updateProcedural = (dt: number, ctx: ProceduralAvatarContext) => {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.045);
    const dtRatio = THREE.MathUtils.clamp(safeDt / Math.max(0.004, prevDt), 0.5, 1.8);
    prevDt = safeDt;
    elapsed += safeDt;
    timeUniform.value = elapsed;

    const isOperating =
      ctx.state === "TYPING" || ctx.state === "MOUSING" || ctx.state === "PETTING";
    const isFreeWander = ctx.state === "IDLE" || ctx.state === "LISTENING";

    // Smoothly blend between free 3D idle wandering (1) and compact active operating hover (0)
    const targetWanderBlend = isFreeWander ? 1.0 : 0.0;
    const blendRate = isOperating ? 4.4 : 1.35;
    wanderBlend = THREE.MathUtils.lerp(
      wanderBlend,
      targetWanderBlend,
      1 - Math.exp(-blendRate * safeDt)
    );
    // Smoothstep S-curve for graceful ease-in/out when swooping back to operate!
    const smoothWander = wanderBlend * wanderBlend * (3 - 2 * wanderBlend);

    // Advance wander clock smoothly without snaps
    wanderClock += safeDt * (0.25 + 0.75 * wanderBlend);
    activeClock += safeDt;

    // A1. Generous, wide dreamy 3D idle wandering (sweeping left/right X, deep forward/back Z, buoyant Y)
    const wanderX =
      Math.sin(wanderClock * 0.48) * 0.38 + Math.sin(wanderClock * 0.81 + 1.15) * 0.14;
    const wanderZ =
      Math.sin(wanderClock * 0.37 + 0.7) * 0.22 + Math.cos(wanderClock * 0.65) * 0.07;
    const wanderY =
      0.76 + Math.sin(wanderClock * 0.86) * 0.055 + Math.cos(wanderClock * 0.45 + 0.5) * 0.028;
    wanderTargetPos.set(wanderX, wanderY, wanderZ);

    // A2. Compact active operating hover (gentle small-range drift while typing/mousing!)
    const activeX =
      Math.sin(activeClock * 0.92) * 0.062 + Math.cos(activeClock * 1.38 + 0.6) * 0.024;
    const activeZ =
      Math.sin(activeClock * 0.76 + 0.9) * 0.044 + Math.cos(activeClock * 1.15) * 0.016;
    const activeY =
      ctx.state === "SLEEPING"
        ? 0.62 + Math.sin(elapsed * 1.05) * 0.016
        : ctx.state === "PETTING"
          ? 0.79 + Math.sin(elapsed * 3.0) * 0.022
          : 0.75 + Math.sin(activeClock * 1.2) * 0.024 + ctx.typingEnergy * 0.012;
    activeTargetPos.set(activeX, activeY, activeZ);

    // Frame-rate-independent ultra-silky exponential glide (zero spring ringing, zero idle stutter!)
    desiredPos.copy(activeTargetPos).lerp(wanderTargetPos, smoothWander);
    const posFollowRate = THREE.MathUtils.lerp(6.8, 3.6, smoothWander);
    prevHoverPos.copy(hoverPos);
    hoverPos.lerp(desiredPos, 1 - Math.exp(-posFollowRate * safeDt));
    hoverGroup.position.copy(hoverPos);

    // Compute smoothly filtered velocity for silky banking into 3D wander turns
    tmpDelta.subVectors(hoverPos, prevHoverPos).divideScalar(safeDt);
    smoothHoverVel.lerp(tmpDelta, 1 - Math.exp(-8.0 * safeDt));

    // Gentle breathing pulse (NO left-right music rocking — music lives in the tentacles!)
    const breathPulse =
      1.0 +
      Math.sin(elapsed * 2.1) * 0.016 +
      (ctx.musicActive ? ctx.musicBass * 0.028 * ctx.musicSwayEnv : 0);
    hoverGroup.scale.set(breathPulse, 1.0 / Math.sqrt(breathPulse), breathPulse);

    // A3. Smooth Quaternion SLERP orientation!
    //     When wandering, subtly banks/pitches into its 3D travel velocity; when operating, SLERPs cleanly back to focused pose!
    const velPitch = THREE.MathUtils.clamp(smoothHoverVel.z * 0.24, -0.18, 0.18);
    const velYaw = THREE.MathUtils.clamp(smoothHoverVel.x * 0.34, -0.26, 0.26);
    const velRoll = THREE.MathUtils.clamp(-smoothHoverVel.x * 0.16, -0.15, 0.15);
    const petTiltZ = ctx.state === "PETTING" ? Math.sin(elapsed * 3.4) * 0.1 : 0;
    const sleepTiltZ = ctx.state === "SLEEPING" ? 0.1 : 0;

    const desiredPitch =
      ctx.headPitchBaseRad +
      THREE.MathUtils.lerp(
        ctx.torsoLean * 0.28 + Math.sin(activeClock * 0.9) * 0.024,
        velPitch + Math.sin(wanderClock * 0.82) * 0.042,
        smoothWander
      );
    const desiredYaw = THREE.MathUtils.lerp(
      ctx.torsoYaw * 0.25 + ctx.gazeX * 0.1,
      velYaw + Math.sin(wanderClock * 0.48) * 0.16,
      smoothWander
    );
    // ZERO musicGroove body roll! Music is expressed exclusively by the tentacles!
    const desiredRoll = THREE.MathUtils.lerp(
      Math.sin(activeClock * 0.65) * 0.028 + petTiltZ + sleepTiltZ,
      velRoll + Math.sin(wanderClock * 0.58) * 0.045,
      smoothWander
    );

    tempEuler.set(desiredPitch, desiredYaw, desiredRoll);
    targetQuat.setFromEuler(tempEuler);
    const slerpRate = isOperating ? 6.5 : 3.4;
    hoverQuat.slerp(targetQuat, 1 - Math.exp(-slerpRate * safeDt));
    hoverGroup.quaternion.copy(hoverQuat);

    root.updateWorldMatrix(true, true);
    invRootMat.copy(root.matrixWorld).invert();

    // B. Trailing outer dandelion wisps velocity lag
    hoverGroup.getWorldPosition(tmpWorld);
    if (!initialized) {
      prevHoverWorld.copy(tmpWorld);
      initialized = true;
    }
    tmpDelta.subVectors(prevHoverWorld, tmpWorld).divideScalar(Math.max(0.008, safeDt));
    prevHoverWorld.copy(tmpWorld);
    tmpDelta.clampLength(0, 1.6);
    smoothTrail.lerp(tmpDelta, 1 - Math.exp(-6.5 * safeDt));
    trailUniform.value.copy(smoothTrail);

    // C. Solve 4 Harmoniously Fanning Operating Silky Pompom Tentacles (1 Mouse + 3 Even Keyboard Zones!)
    const mouseOnLeft = ctx.mouseSide === "screenLeft";
    // Symmetrical fan layout ordered left -> right across screen:
    //   Default (mouseOnLeft):  [mouse, kbd0, kbd1, kbd2] -> anchors [-0.205, -0.115, +0.035, +0.185]
    //   Mirrored (!mouseOnLeft): [kbd0, kbd1, kbd2, mouse] -> anchors [-0.185, -0.035, +0.115, +0.205]
    for (const op of opTentacles) {
      let worldTarget: THREE.Vector3;
      let strikeAmt: number;
      let act: number;
      let fanSlot: number; // 0 = far-left, 1 = mid-left, 2 = mid-right, 3 = far-right

      if (op.role === "mouse") {
        worldTarget = ctx.mouseTarget;
        strikeAmt = ctx.mouseStrike;
        act = ctx.mouseActive ? 0.65 : 0.1;
        fanSlot = mouseOnLeft ? 0 : 3;
      } else {
        const zIdx = op.role === "kbd0" ? 0 : op.role === "kbd1" ? 1 : 2;
        const zs = ctx.keyboardZones[zIdx];
        worldTarget = zs.target;
        strikeAmt = zs.strike;
        act = zs.activity;
        fanSlot = mouseOnLeft ? zIdx + 1 : zIdx;
      }

      // Smoothly position each tentacle root evenly around the larger puffball's lower arc in fan order (0..3)
      const fanAnchors: Array<[number, number, number]> = [
        [-0.242, -0.06, 0.028],
        [-0.112, -0.19, 0.062],
        [0.102, -0.19, 0.062],
        [0.242, -0.06, 0.028],
      ];
      const [ax, ay, az] = fanAnchors[fanSlot];
      op.anchorLocal.set(ax, ay, az);

      tmpAnchor.copy(op.anchorLocal).applyMatrix4(hoverGroup.matrixWorld).applyMatrix4(invRootMat);
      tmpLocal.copy(worldTarget).applyMatrix4(invRootMat);

      // During wide free IDLE wandering (when not listening-dancing & not typing/mousing),
      // let the 4 operating tentacle tips buoyantly skim & drift cleanly with the wide-roaming sprite,
      // then swoop seamlessly back onto exact keycaps & mouse as wanderBlend -> 0!
      const idleSkimWeight = smoothWander * (1 - ctx.listeningBlend);
      if (idleSkimWeight > 0.005) {
        const skimWave = Math.sin(elapsed * 1.7 + fanSlot * 1.35) * 0.038;
        tmpLocal.x += hoverPos.x * 0.58 * idleSkimWeight;
        tmpLocal.y += (0.11 + skimWave) * idleSkimWeight;
        tmpLocal.z += hoverPos.z * 0.52 * idleSkimWeight;
      }
      op.tipPos.copy(tmpLocal);

      // Symmetrical outward bow per fan slot + expressive musical tentacle wave-ripple!
      const fanSign = fanSlot === 0 ? -1 : fanSlot === 1 ? -0.45 : fanSlot === 2 ? 0.45 : 1;
      const isOuter = fanSlot === 0 || fanSlot === 3;
      const dist = tmpAnchor.distanceTo(tmpLocal);
      const musicTentacleWaveX = ctx.musicActive
        ? Math.sin(ctx.musicBeatPhase * 0.5 + fanSlot * 0.85) * 0.11 * ctx.musicSwayEnv
        : 0;
      const musicTentacleWaveY = ctx.musicActive
        ? Math.cos(ctx.musicBeatPhase + fanSlot * 0.95) * (0.065 + ctx.musicBass * 0.055) * ctx.musicSwayEnv
        : 0;
      const musicTentacleWaveZ = ctx.musicActive
        ? Math.sin(ctx.musicBeatPhase * 0.5 + fanSlot * 1.15 + 0.7) * 0.065 * ctx.musicSwayEnv
        : 0;
      const waveOff = Math.sin(elapsed * 2.15 + fanSlot * 1.35) * (0.022 + act * 0.014);

      const bowOut = (isOuter ? 0.16 : 0.085) + dist * (isOuter ? 0.14 : 0.09);
      const desiredMid = new THREE.Vector3(
        THREE.MathUtils.lerp(tmpAnchor.x, tmpLocal.x, 0.46) +
          fanSign * bowOut +
          waveOff +
          musicTentacleWaveX,
        THREE.MathUtils.lerp(tmpAnchor.y, tmpLocal.y, isOuter ? 0.45 : 0.52) +
          (isOuter ? 0.035 : -0.015) +
          strikeAmt * 0.042 +
          musicTentacleWaveY,
        THREE.MathUtils.lerp(tmpAnchor.z, tmpLocal.z, 0.44) +
          (isOuter ? 0.03 : 0.075) +
          musicTentacleWaveZ
      );
      desiredMid.y = Math.max(0.18, desiredMid.y);

      const springK = 44.0;
      const springD = 10.2;
      op.midVel.x += ((desiredMid.x - op.midPos.x) * springK - op.midVel.x * springD) * safeDt;
      op.midVel.y += ((desiredMid.y - op.midPos.y) * springK - op.midVel.y * springD) * safeDt;
      op.midVel.z += ((desiredMid.z - op.midPos.z) * springK - op.midVel.z * springD) * safeDt;
      op.midPos.addScaledVector(op.midVel, safeDt);

      op.ctrlPts[0].copy(tmpAnchor);
      op.ctrlPts[1].set(
        tmpAnchor.x + fanSign * (isOuter ? 0.14 : 0.065),
        tmpAnchor.y - (isOuter ? 0.06 : 0.105),
        tmpAnchor.z + (isOuter ? 0.02 : 0.045)
      );
      op.ctrlPts[2].copy(op.midPos);
      op.ctrlPts[3].copy(op.tipPos);

      evalCatmullRomChain(op.ctrlPts, op.samplePts);
      updateTubeGeometryAlongPoints(op.tubeGeo, op.samplePts, OP_RADIAL, 0.0082, 0.005);

      // Fluffy dandelion pompom right on the keycap/mouse tip — flares warm golden-amber when tapping/clicking!
      op.flareEnergy = Math.max(op.flareEnergy - safeDt * 3.8, strikeAmt);
      const targetGlow =
        ctx.state === "SLEEPING"
          ? 0.25
          : ctx.state === "PETTING"
            ? 1.5 + Math.sin(elapsed * 4.8 + fanSlot * 0.5) * 0.15
            : 0.96 +
              op.flareEnergy * 0.8 +
              (ctx.musicActive ? (0.3 + ctx.musicBass * 0.5) * ctx.musicSwayEnv : 0);
      op.pomGlowUniform.value = THREE.MathUtils.lerp(
        op.pomGlowUniform.value,
        targetGlow,
        1 - Math.exp(-12 * safeDt)
      );
      op.pomGroup.position.copy(op.tipPos);
      const pomScale =
        1.0 + op.flareEnergy * 0.18 + (ctx.musicActive ? ctx.musicBass * 0.1 * ctx.musicSwayEnv : 0);
      op.pomGroup.scale.setScalar(pomScale);
    }

    // D. Simulate 360° Arching Pompom Tendrils + 6 Curly Bare Silk Whiskers via Verlet Physics!
    const drag = Math.exp(-3.1 * safeDt);
    const petFlare = ctx.state === "PETTING" ? 1.0 : 0.0;
    const musicWave = ctx.musicActive ? ctx.musicSwayEnv : 0.0;

    for (let idx = 0; idx < ambientTentacles.length; idx++) {
      const t = ambientTentacles[idx];
      tmpAnchor.copy(t.anchorLocal).applyMatrix4(hoverGroup.matrixWorld).applyMatrix4(invRootMat);

      t.nodes[0].copy(tmpAnchor);
      t.prevNodes[0].copy(tmpAnchor);

      for (let k = 1; k < AMB_NODES; k++) {
        const cur = t.nodes[k];
        const prev = t.prevNodes[k];
        const frac = k / (AMB_NODES - 1);

        // Time-normalized Verlet velocity (eliminates frame-delta micro-stutter completely!)
        const vx = (cur.x - prev.x) * drag * dtRatio;
        const vy = (cur.y - prev.y) * drag * dtRatio;
        const vz = (cur.z - prev.z) * drag * dtRatio;
        prev.copy(cur);

        // Smooth 360° arch target: roots hold their graceful radial arch while tips drift freely in air currents!
        const dirX = THREE.MathUtils.lerp(t.archControlDir.x, t.restEndDir.x, frac);
        const dirY = THREE.MathUtils.lerp(t.archControlDir.y, t.restEndDir.y, frac);
        const dirZ = THREE.MathUtils.lerp(t.archControlDir.z, t.restEndDir.z, frac);
        const sleepDrop = ctx.state === "SLEEPING" ? -0.14 * frac : 0;
        const petLift = petFlare * 0.08 * frac;

        const targetX = tmpAnchor.x + dirX * (t.segLen * k) * (1.0 + petFlare * 0.14);
        const targetY = tmpAnchor.y + dirY * (t.segLen * k) + sleepDrop + petLift;
        const targetZ = tmpAnchor.z + dirZ * (t.segLen * k);

        // Pompom tendrils hold their cute upward/sideways arch cleanly; bare whiskers float looser & curlier!
        // When music plays, drive rich traveling jellyfish-conductor waves along EVERY ambient tentacle!
        const holdK = t.hasPom ? 9.5 - frac * 5.2 : 4.2 - frac * 3.1;
        const ph = elapsed * 1.45 + t.phaseOffset - frac * 2.2;
        const mBeatWave =
          musicWave > 0.02
            ? Math.sin(ctx.musicBeatPhase - frac * 2.1 + idx * 0.78) *
              (2.8 + ctx.musicBass * 2.4) *
              musicWave
            : 0;
        const mHalfWave =
          musicWave > 0.02
            ? Math.sin(ctx.musicBeatPhase * 0.5 - frac * 1.6 + idx * 0.92) * 3.8 * musicWave
            : 0;
        const mDepthWave =
          musicWave > 0.02
            ? Math.cos(ctx.musicBeatPhase * 0.5 - frac * 1.8 + idx * 0.85) * 2.2 * musicWave
            : 0;

        const airX = Math.sin(ph) * 0.72 + Math.cos(ph * 1.65 + 0.9) * 0.38 + mHalfWave;
        const airY = Math.cos(ph * 0.95 + 0.4) * 0.45 + (t.hasPom ? 0 : -0.55) + mBeatWave;
        const airZ = Math.sin(ph * 0.8 + 1.5) * 0.42 + mDepthWave;

        const airScale = (t.hasPom ? 0.55 : 0.95) * (0.25 + frac * 1.05);
        const ax = (targetX - cur.x) * holdK + airX * airScale;
        const ay = (targetY - cur.y) * holdK + airY * airScale;
        const az = (targetZ - cur.z) * holdK + airZ * airScale;

        cur.x += vx + ax * safeDt * safeDt;
        cur.y += vy + ay * safeDt * safeDt;
        cur.z += vz + az * safeDt * safeDt;

        // Keep tendrils softly above wooden desk top
        if (cur.y < 0.14) cur.y = 0.14;
      }

      // 3 inextensible length-constraint passes
      for (let iter = 0; iter < 3; iter++) {
        t.nodes[0].copy(tmpAnchor);
        for (let k = 0; k < AMB_NODES - 1; k++) {
          const a = t.nodes[k];
          const b = t.nodes[k + 1];
          tmpDelta.subVectors(b, a);
          const d = tmpDelta.length();
          if (d > 1e-6) {
            const diff = (d - t.segLen) / d;
            if (k === 0) {
              b.addScaledVector(tmpDelta, -diff);
            } else {
              a.addScaledVector(tmpDelta, diff * 0.42);
              b.addScaledVector(tmpDelta, -diff * 0.58);
            }
          }
        }
      }

      evalCatmullRomChain(t.nodes, ambSamplesScratch);
      updateTubeGeometryAlongPoints(
        t.tubeGeo,
        ambSamplesScratch,
        AMB_RADIAL,
        t.baseRadius,
        t.tipRadius
      );

      if (t.pomGroup && t.pomGlowUniform) {
        const tip = t.nodes[AMB_NODES - 1];
        const targetOffX = Math.sin(elapsed * 2.5 + t.phaseOffset) * 0.005;
        const targetOffY = Math.cos(elapsed * 2.0 + t.phaseOffset) * 0.005;
        t.pomVel.x += ((targetOffX - t.pomOffset.x) * 30 - t.pomVel.x * 6.5) * safeDt;
        t.pomVel.y += ((targetOffY - t.pomOffset.y) * 30 - t.pomVel.y * 6.5) * safeDt;
        t.pomOffset.addScaledVector(t.pomVel, safeDt);
        t.pomGroup.position.set(tip.x + t.pomOffset.x, tip.y + t.pomOffset.y, tip.z);

        const chime = 0.5 + 0.5 * Math.sin(elapsed * 2.1 - idx * 0.85);
        const ambGlow =
          ctx.state === "SLEEPING"
            ? 0.24
            : ctx.state === "PETTING"
              ? 1.45 + chime * 0.24
              : 0.92 +
                chime * 0.18 +
                ctx.typingEnergy * 0.28 +
                (musicWave > 0.02
                  ? (0.28 + ctx.musicBass * 0.52) * musicWave * (0.65 + 0.35 * chime)
                  : 0);
        t.pomGlowUniform.value = THREE.MathUtils.lerp(
          t.pomGlowUniform.value,
          ambGlow,
          1 - Math.exp(-8 * safeDt)
        );
      }
    }
  };

  const basePosition = new THREE.Vector3(0.14, 0.0, -0.34);
  root.position.copy(basePosition);
  root.updateWorldMatrix(true, true);

  return {
    name: "浮空星灵（毛绒触手）",
    source: "dummy",
    root,
    hips: null,
    spine: null,
    chest: null,
    neck: null,
    head: headAnchor,
    restSpineQuat: new THREE.Quaternion(),
    restChestQuat: new THREE.Quaternion(),
    restNeckQuat: new THREE.Quaternion(),
    restHeadQuat: headAnchor.quaternion.clone(),
    screenLeftArm: null,
    screenRightArm: null,
    tailBones: [],
    screenLeftEar: null,
    screenRightEar: null,
    earOffsetLocal: new THREE.Vector3(0.41, 0.04, 0.0),
    pawClearanceY: 0.034,
    maxIkStretch: 1.46,
    torsoRadiusX: 0.32,
    torsoRadiusZ: 0.28,
    torsoCenterOffsetZ: 0.0,
    bellyMinY: 0.46,
    bellyMaxY: 1.06,
    armClearance: 0.05,
    basePosition,
    baseScale: 1.0,
    expressions,
    setFurGradient(topHex: string, bottomHex: string) {
      colorInnerUniform.value.set(topHex);
      colorOuterUniform.value.set(bottomHex);
      silkTentacleMat.emissive.set(topHex);
      bareWhiskerMat.emissive.set(topHex);
    },
    dedicatedMouseLimb: true,
    keyboardZoneCount: 3,
    customMusicMotion: true,
    updateProcedural,
    matchedBones: [
      "dandelion_puffball",
      "tentacle_mouse",
      "tentacle_kbd_0",
      "tentacle_kbd_1",
      "tentacle_kbd_2",
      "verlet_tendrils(11)",
    ],
    dispose() {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
