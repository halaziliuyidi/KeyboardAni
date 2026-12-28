import * as THREE from "three";
import { attachPlushFurShells } from "./PlushFurShells";

export interface ArmChainRig {
  upperArm: THREE.Object3D;
  lowerArm: THREE.Object3D;
  hand: THREE.Object3D;
  restUpperQuat: THREE.Quaternion;
  restLowerQuat: THREE.Quaternion;
  restHandQuat: THREE.Quaternion;
  restLowerPos: THREE.Vector3;
  restHandPos: THREE.Vector3;
  upperLength: number;
  lowerLength: number;
}

export interface ExpressionDriver {
  setBlink(amount: number): void;
  setHappy(amount: number): void;
  setFrown(amount: number): void;
  setSleep(amount: number): void;
  setEyeLook(nx: number, ny: number): void;
  setMusicLevel?(level: number, bass: number): void;
}

export interface ProceduralLimbState {
  target: THREE.Vector3;
  strike: number;
  activity: number;
}

export interface ProceduralAvatarContext {
  state: "IDLE" | "TYPING" | "MOUSING" | "LISTENING" | "PETTING" | "SLEEPING";
  leftTarget: THREE.Vector3;
  rightTarget: THREE.Vector3;
  leftStrike: number;
  rightStrike: number;
  leftActivity: number;
  rightActivity: number;
  /** Evenly partitioned 3-zone keyboard limbs (0=left, 1=center, 2=right) for 4-tentacle avatars */
  keyboardZones: [ProceduralLimbState, ProceduralLimbState, ProceduralLimbState];
  /** Dedicated mouse limb target (for multi-tentacle avatars like FloatingStarSprite) */
  mouseTarget: THREE.Vector3;
  mouseStrike: number;
  mouseActive: boolean;
  mouseSide: "screenLeft" | "screenRight";
  musicActive: boolean;
  musicLevel: number;
  musicBass: number;
  musicBeatPhase: number;
  musicSwayEnv: number;
  musicGroove: number;
  typingEnergy: number;
  typingSpeedNorm: number;
  gazeX: number;
  gazeY: number;
  torsoShiftX: number;
  torsoYaw: number;
  torsoLean: number;
  listeningBlend: number;
  /** User-calibrated baseline head pitch in radians (negative = tilted upward) */
  headPitchBaseRad: number;
  /** Current auto-cycling listening dance move ID */
  listeningMove?: string;
  /** Seconds elapsed since last user input */
  idleSeconds?: number;
}

export interface RiggedAvatar {
  name: string;
  source: "dummy" | "fbx" | "glb";
  root: THREE.Group;
  hips: THREE.Object3D | null;
  spine: THREE.Object3D | null;
  chest: THREE.Object3D | null;
  neck: THREE.Object3D | null;
  head: THREE.Object3D | null;
  restSpineQuat: THREE.Quaternion;
  restChestQuat: THREE.Quaternion;
  restNeckQuat: THREE.Quaternion;
  restHeadQuat: THREE.Quaternion;
  /** Arm physically positioned on screen-left (-X) when facing camera (+Z) */
  screenLeftArm: ArmChainRig | null;
  /** Arm physically positioned on screen-right (+X) when facing camera (+Z) */
  screenRightArm: ArmChainRig | null;
  /** Optional animated tail bone chain (sorted base -> tip) */
  tailBones: Array<{ bone: THREE.Object3D; restQuat: THREE.Quaternion }>;
  /** Optional animated ear bones sorted by screen side (-X = screenLeft, +X = screenRight) */
  screenLeftEar: { bone: THREE.Object3D; restQuat: THREE.Quaternion } | null;
  screenRightEar: { bone: THREE.Object3D; restQuat: THREE.Quaternion } | null;
  /** Ear anchor offset in head-local space (+X = right ear, -X = left ear) */
  earOffsetLocal: THREE.Vector3;
  /** Extra vertical clearance for thick/plush paws above keycaps & mouse */
  pawClearanceY: number;
  /** Maximum soft-IK stretch ratio (adapts higher for stubby-armed mascots) */
  maxIkStretch: number;
  /** Torso collision radii in world space (unscaled) for anti-clipping IK */
  torsoRadiusX: number;
  torsoRadiusZ: number;
  /** Offset from chest world position to belly ellipsoid center Z (usually slight back offset) */
  torsoCenterOffsetZ: number;
  /** World-space Y range of the chubby belly relative to root base position */
  bellyMinY: number;
  bellyMaxY: number;
  /** Arm + fur shell clearance radius kept outside torso surface */
  armClearance: number;
  /** Base calibrated root position & uniform scale before user offsets */
  basePosition: THREE.Vector3;
  baseScale: number;
  expressions: ExpressionDriver;
  setFurGradient?(topHex: string, bottomHex: string): void;
  setCatCoat?(coat: string): void;
  setHeadphoneColor?(hex: string): void;
  setHeadphonesVisible?(visible: boolean): void;
  /** True when avatar has a dedicated limb for the mouse so keyboard limbs never switch to mouse */
  dedicatedMouseLimb?: boolean;
  /** Number of keyboard operating zones (2 for standard two-handed avatars, 3 for 4-tentacle sprite) */
  keyboardZoneCount?: 2 | 3;
  /** True when avatar expresses music rhythm via limbs/tentacles instead of left-right head rocking */
  customMusicMotion?: boolean;
  /** Optional per-frame hook for procedural/soft-body avatars (e.g. Floating Star Sprite tentacles & hover) */
  updateProcedural?(dt: number, ctx: ProceduralAvatarContext): void;
  /** Optional hook to trigger a specific idle/playful action in browser preview verification */
  triggerPreviewAction?(action: string): void;
  matchedBones: string[];
  dispose(): void;
}

const BONE_PATTERNS: Record<string, RegExp[]> = {
  hips: [/mixamorig:?hips/i, /^hips$/i, /pelvis/i, /root.*hip/i],
  spine: [/mixamorig:?spine$/i, /^spine$/i, /^spine[_.\-]?0?1$/i, /^torso$/i],
  chest: [/mixamorig:?spine[12]/i, /^chest$/i, /upper[_.\-]?chest/i, /^spine[_.\-]?0?[23]$/i],
  neck: [/mixamorig:?neck/i, /^neck$/i, /neck[_.\-]?0?1/i],
  head: [/mixamorig:?head$/i, /^head$/i, /head[_.\-]?0?1/i],

  leftUpperArm: [
    /mixamorig:?leftarm$/i,
    /left[_.\-]?upper[_.\-]?arm/i,
    /upper[_.\-]?arm[_.\-]?l$/i,
    /^l[_.\-]?upper[_.\-]?arm/i,
    /^arm[_.\-]?l$/i,
    /leftarm/i,
  ],
  leftLowerArm: [
    /mixamorig:?leftforearm$/i,
    /left[_.\-]?lower[_.\-]?arm/i,
    /left[_.\-]?fore[_.\-]?arm/i,
    /fore[_.\-]?arm[_.\-]?l$/i,
    /lower[_.\-]?arm[_.\-]?l$/i,
    /^l[_.\-]?fore[_.\-]?arm/i,
    /leftforearm/i,
  ],
  leftHand: [
    /mixamorig:?lefthand$/i,
    /left[_.\-]?hand$/i,
    /^hand[_.\-]?l$/i,
    /^l[_.\-]?hand$/i,
    /left[_.\-]?wrist/i,
    /wrist[_.\-]?l$/i,
  ],

  rightUpperArm: [
    /mixamorig:?rightarm$/i,
    /right[_.\-]?upper[_.\-]?arm/i,
    /upper[_.\-]?arm[_.\-]?r$/i,
    /^r[_.\-]?upper[_.\-]?arm/i,
    /^arm[_.\-]?r$/i,
    /rightarm/i,
  ],
  rightLowerArm: [
    /mixamorig:?rightforearm$/i,
    /right[_.\-]?lower[_.\-]?arm/i,
    /right[_.\-]?fore[_.\-]?arm/i,
    /fore[_.\-]?arm[_.\-]?r$/i,
    /lower[_.\-]?arm[_.\-]?r$/i,
    /^r[_.\-]?fore[_.\-]?arm/i,
    /rightforearm/i,
  ],
  rightHand: [
    /mixamorig:?righthand$/i,
    /right[_.\-]?hand$/i,
    /^hand[_.\-]?r$/i,
    /^r[_.\-]?hand$/i,
    /right[_.\-]?wrist/i,
    /wrist[_.\-]?r$/i,
  ],
};

function findBestNode(candidates: THREE.Object3D[], patterns: RegExp[]): THREE.Object3D | null {
  for (const rx of patterns) {
    const boneHit = candidates.find((n) => (n as THREE.Bone).isBone && rx.test(n.name));
    if (boneHit) return boneHit;
    const anyHit = candidates.find((n) => rx.test(n.name));
    if (anyHit) return anyHit;
  }
  return null;
}

function buildArmChain(
  upper: THREE.Object3D | null,
  lower: THREE.Object3D | null,
  hand: THREE.Object3D | null
): ArmChainRig | null {
  if (!upper || !lower || !hand) return null;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  upper.getWorldPosition(a);
  lower.getWorldPosition(b);
  hand.getWorldPosition(c);

  const upperLength = Math.max(0.01, a.distanceTo(b));
  const lowerLength = Math.max(0.01, b.distanceTo(c));

  return {
    upperArm: upper,
    lowerArm: lower,
    hand,
    restUpperQuat: upper.quaternion.clone(),
    restLowerQuat: lower.quaternion.clone(),
    restHandQuat: hand.quaternion.clone(),
    restLowerPos: lower.position.clone(),
    restHandPos: hand.position.clone(),
    upperLength,
    lowerLength,
  };
}

interface MorphBinding {
  mesh: THREE.Mesh;
  index: number;
}

function buildMorphExpressionDriver(root: THREE.Object3D): ExpressionDriver {
  const blinkTargets: MorphBinding[] = [];
  const happyTargets: MorphBinding[] = [];
  const frownTargets: MorphBinding[] = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    for (const [key, index] of Object.entries(mesh.morphTargetDictionary)) {
      const k = key.toLowerCase();
      if (k.includes("blink") || k.includes("eye_close") || k.includes("close_eye")) {
        blinkTargets.push({ mesh, index });
      } else if (k.includes("smile") || k.includes("happy") || k.includes("joy")) {
        happyTargets.push({ mesh, index });
      } else if (k.includes("frown") || k.includes("angry") || k.includes("sad") || k.includes("sorrow")) {
        frownTargets.push({ mesh, index });
      }
    }
  });

  const apply = (list: MorphBinding[], value: number) => {
    const v = THREE.MathUtils.clamp(value, 0, 1);
    for (const item of list) {
      if (item.mesh.morphTargetInfluences) {
        item.mesh.morphTargetInfluences[item.index] = v;
      }
    }
  };

  let sleepLevel = 0;
  let blinkLevel = 0;

  return {
    setBlink(amount) {
      blinkLevel = amount;
      apply(blinkTargets, Math.max(blinkLevel, sleepLevel));
    },
    setHappy(amount) {
      apply(happyTargets, amount);
    },
    setFrown(amount) {
      apply(frownTargets, amount);
    },
    setSleep(amount) {
      sleepLevel = amount;
      apply(blinkTargets, Math.max(blinkLevel, sleepLevel));
    },
    setEyeLook() {
      // Morph-only fallback relies on head/neck lookAt in AvatarController
    },
  };
}

export function adaptExternalModel(
  modelObject: THREE.Object3D,
  name: string,
  source: "fbx" | "glb"
): RiggedAvatar {
  const root = new THREE.Group();
  root.name = `AvatarRoot_${name}`;
  root.add(modelObject);

  const nodes: THREE.Object3D[] = [];
  modelObject.traverse((obj) => {
    nodes.push(obj);
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    }
  });

  // 1. Find canonical bones
  const hips = findBestNode(nodes, BONE_PATTERNS.hips);
  const spine = findBestNode(nodes, BONE_PATTERNS.spine);
  const chest = findBestNode(nodes, BONE_PATTERNS.chest) ?? spine;
  const neck = findBestNode(nodes, BONE_PATTERNS.neck);
  const head = findBestNode(nodes, BONE_PATTERNS.head);

  const leftUpper = findBestNode(nodes, BONE_PATTERNS.leftUpperArm);
  const leftLower = findBestNode(nodes, BONE_PATTERNS.leftLowerArm);
  const leftHand = findBestNode(nodes, BONE_PATTERNS.leftHand);

  const rightUpper = findBestNode(nodes, BONE_PATTERNS.rightUpperArm);
  const rightLower = findBestNode(nodes, BONE_PATTERNS.rightLowerArm);
  const rightHand = findBestNode(nodes, BONE_PATTERNS.rightHand);

  const matchedBones: string[] = [];
  const track = (label: string, n: THREE.Object3D | null) => {
    if (n) matchedBones.push(`${label}:${n.name}`);
  };
  track("hips", hips);
  track("spine", spine);
  track("chest", chest);
  track("neck", neck);
  track("head", head);
  track("L_arm", leftUpper);
  track("L_forearm", leftLower);
  track("L_hand", leftHand);
  track("R_arm", rightUpper);
  track("R_forearm", rightLower);
  track("R_hand", rightHand);

  // 2. Auto-normalize scale (handles FBX 100x cm vs m differences AND keeps chibi/plush bodies nicely framed!)
  root.updateWorldMatrix(true, true);
  const rawBox = new THREE.Box3().setFromObject(modelObject);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const rawHeight = Math.max(rawSize.y, 0.001);
  const heightScale = 1.24 / rawHeight;

  let targetScale = heightScale;
  if (leftUpper && leftLower && leftHand) {
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pC = new THREE.Vector3();
    leftUpper.getWorldPosition(pA);
    leftLower.getWorldPosition(pB);
    leftHand.getWorldPosition(pC);
    const armReach = pA.distanceTo(pB) + pB.distanceTo(pC);
    if (armReach > 1e-4) {
      const armScale = 0.96 / armReach;
      // Balance arm reach with body height so chubby/plush mascots aren't oversized while humanoids still reach 104 keys
      targetScale = Math.min(armScale, heightScale * 1.12);
    }
  }

  modelObject.scale.multiplyScalar(targetScale);
  root.updateWorldMatrix(true, true);

  // 3. Auto-fit position behind the desk with clean belly-to-spacebar clearance
  const basePosition = new THREE.Vector3(0.14, 0.0, -0.36);
  let torsoRadiusX = 0.28;
  let torsoRadiusZ = 0.24;
  let torsoCenterOffsetZ = 0.0;
  let bellyMinY = 0.0;
  let bellyMaxY = 0.48;
  const armClearance = 0.085;
  if (leftUpper && rightUpper) {
    const sl = new THREE.Vector3();
    const sr = new THREE.Vector3();
    leftUpper.getWorldPosition(sl);
    rightUpper.getWorldPosition(sr);
    const shoulderSpan = sl.distanceTo(sr);
    const midShoulder = sl.add(sr).multiplyScalar(0.5);
    basePosition.set(0.14 - midShoulder.x, 0.42 - midShoulder.y, -0.36 - midShoulder.z);
    torsoRadiusX = Math.max(0.24, shoulderSpan * 0.56);
    torsoRadiusZ = Math.max(0.22, shoulderSpan * 0.48);
  } else {
    const box = new THREE.Box3().setFromObject(modelObject);
    const center = new THREE.Vector3();
    box.getCenter(center);
    basePosition.set(-center.x, -box.min.y - 0.5, -0.36 - center.z);
  }

  root.position.copy(basePosition);
  root.updateWorldMatrix(true, true);

  // Measure actual torso/belly mesh ellipsoid directly from SkinnedMesh torso vertices for zero-clipping IK
  const measuredTorsoBox = new THREE.Box3();
  const sampleV = new THREE.Vector3();
  modelObject.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.skeleton) return;
    const posAttr = sm.geometry.attributes.position;
    const skinIdx = sm.geometry.attributes.skinIndex;
    const skinW = sm.geometry.attributes.skinWeight;
    if (!posAttr || !skinIdx || !skinW) return;
    const bones = sm.skeleton.bones;
    const step = Math.max(1, Math.floor(posAttr.count / 4000));
    for (let i = 0; i < posAttr.count; i += step) {
      let bestB = 0;
      let bestW = -1;
      for (let k = 0; k < 4; k++) {
        const w = skinW.getComponent(i, k);
        if (w > bestW) {
          bestW = w;
          bestB = skinIdx.getComponent(i, k);
        }
      }
      const bName = bones[bestB]?.name ?? "";
      if (/hips|spine|chest|torso/i.test(bName)) {
        sampleV.fromBufferAttribute(posAttr, i).applyMatrix4(sm.matrixWorld);
        if (sampleV.y >= 0.0 && sampleV.y <= 0.52) {
          measuredTorsoBox.expandByPoint(sampleV);
        }
      }
    }
  });
  if (!measuredTorsoBox.isEmpty()) {
    const tSize = new THREE.Vector3();
    const tCenter = new THREE.Vector3();
    measuredTorsoBox.getSize(tSize);
    measuredTorsoBox.getCenter(tCenter);
    torsoRadiusX = Math.max(torsoRadiusX, tSize.x * 0.5);
    torsoRadiusZ = Math.max(torsoRadiusZ, tSize.z * 0.5);
    bellyMinY = Math.max(-0.05, measuredTorsoBox.min.y);
    bellyMaxY = Math.min(0.55, measuredTorsoBox.max.y);
    if (chest) {
      const chestW = new THREE.Vector3();
      chest.getWorldPosition(chestW);
      torsoCenterOffsetZ = tCenter.z - chestW.z;
    }
  }

  // 4. Build arm chains AFTER scaling so upperLength/lowerLength are in final world scale
  const chainA = buildArmChain(leftUpper, leftLower, leftHand);
  const chainB = buildArmChain(rightUpper, rightLower, rightHand);

  let screenLeftArm: ArmChainRig | null = null;
  let screenRightArm: ArmChainRig | null = null;

  if (chainA && chainB) {
    const posA = new THREE.Vector3();
    const posB = new THREE.Vector3();
    chainA.upperArm.getWorldPosition(posA);
    chainB.upperArm.getWorldPosition(posB);
    if (posA.x <= posB.x) {
      screenLeftArm = chainA;
      screenRightArm = chainB;
    } else {
      screenLeftArm = chainB;
      screenRightArm = chainA;
    }
  } else if (chainA) {
    const posA = new THREE.Vector3();
    chainA.upperArm.getWorldPosition(posA);
    if (posA.x <= 0) screenLeftArm = chainA;
    else screenRightArm = chainA;
  } else if (chainB) {
    const posB = new THREE.Vector3();
    chainB.upperArm.getWorldPosition(posB);
    if (posB.x <= 0) screenLeftArm = chainB;
    else screenRightArm = chainB;
  }

  // Collect optional tail chain (tail_01..tail_04) sorted base -> tip
  const tailBones = nodes
    .filter((n) => (n as THREE.Bone).isBone && /tail/i.test(n.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((bone) => ({ bone, restQuat: bone.quaternion.clone() }));

  // Collect optional animated ear bones (earL / earR) sorted by screen-space X (-X = screenLeft, +X = screenRight)
  const earCandidates = nodes.filter(
    (n) => (n as THREE.Bone).isBone && /(?:^|[_.\-])ear(?:[_.\-]?[lr]|\d|$)/i.test(n.name)
  );
  let screenLeftEar: { bone: THREE.Object3D; restQuat: THREE.Quaternion } | null = null;
  let screenRightEar: { bone: THREE.Object3D; restQuat: THREE.Quaternion } | null = null;
  if (earCandidates.length >= 2) {
    const posA = new THREE.Vector3();
    const posB = new THREE.Vector3();
    earCandidates[0].getWorldPosition(posA);
    earCandidates[1].getWorldPosition(posB);
    const [leftB, rightB] =
      posA.x <= posB.x
        ? [earCandidates[0], earCandidates[1]]
        : [earCandidates[1], earCandidates[0]];
    screenLeftEar = { bone: leftB, restQuat: leftB.quaternion.clone() };
    screenRightEar = { bone: rightB, restQuat: rightB.quaternion.clone() };
    track("ear_screenL", leftB);
    track("ear_screenR", rightB);
  }

  // Adapt soft-IK stretch ceiling gracefully for cute stubby-armed mascots (e.g. Plug Cat)
  const finalArmReach = chainA
    ? chainA.upperLength + chainA.lowerLength
    : chainB
      ? chainB.upperLength + chainB.lowerLength
      : 0.6;
  const maxIkStretch =
    finalArmReach < 0.55
      ? THREE.MathUtils.clamp(0.88 / Math.max(0.25, finalArmReach), 1.46, 2.25)
      : 1.46;

  // 5. Tag meshes for head petting vs body dragging raycasts
  const headY = head ? new THREE.Vector3().setFromMatrixPosition(head.matrixWorld).y - 0.06 : 0.62;
  modelObject.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const isHeadMesh =
      /head|hair|face|eye|ear|nose|mouth|tongue/i.test(mesh.name) ||
      (head !== null && mesh.parent === head);
    mesh.userData.hitZone = isHeadMesh ? "head" : "body";
    mesh.userData.headThresholdY = headY;
  });

  const expressions = buildMorphExpressionDriver(modelObject);
  const hpShellMats: THREE.MeshStandardMaterial[] = [];
  const hpPadMats: THREE.MeshStandardMaterial[] = [];
  const accentMats: THREE.MeshStandardMaterial[] = [];
  modelObject.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std?.isMeshStandardMaterial) continue;
      if (/accent|glow|ring/i.test(std.name)) {
        accentMats.push(std);
      } else if (/cushion|pad/i.test(std.name)) {
        hpPadMats.push(std);
      } else if (/green|spotify|headphone/i.test(std.name)) {
        hpShellMats.push(std);
      }
    }
  });
  expressions.setMusicLevel = (level, bass) => {
    for (const m of accentMats) {
      m.emissiveIntensity = 0.4 + level * 1.45 + bass * 1.25;
    }
  };

  const setHeadphoneColor = (hex: string) => {
    const mainCol = new THREE.Color(hex);
    const padCol = mainCol.clone().multiplyScalar(0.62);
    const glowCol = mainCol.clone().offsetHSL(0.0, 0.06, 0.14);
    for (const m of hpShellMats) {
      m.color.copy(mainCol);
    }
    for (const m of hpPadMats) {
      m.color.copy(padCol);
    }
    for (const m of accentMats) {
      m.color.copy(glowCol);
      m.emissive.copy(glowCol);
    }
  };

  const setHeadphonesVisible = (visible: boolean) => {
    for (const m of hpShellMats) m.visible = visible;
    for (const m of hpPadMats) m.visible = visible;
    for (const m of accentMats) m.visible = visible;
  };

  // Estimate ear anchor offset in head-local space positioned squarely at ear-cup height (~30% up headBox, NOT top headband midpoint!)
  let earOffsetLocal = new THREE.Vector3(
    0.35 / Math.max(targetScale, 0.001),
    0.04 / Math.max(targetScale, 0.001),
    0
  );
  if (head) {
    const headBox = new THREE.Box3();
    modelObject.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.userData.hitZone === "head") {
        headBox.expandByObject(m);
      }
    });
    if (!headBox.isEmpty()) {
      const headWorldPos = new THREE.Vector3();
      const headWorldScale = new THREE.Vector3();
      head.getWorldPosition(headWorldPos);
      head.getWorldScale(headWorldScale);
      const sx = Math.max(0.001, headWorldScale.x);
      const sy = Math.max(0.001, headWorldScale.y);
      const halfW = (headBox.max.x - headBox.min.x) * 0.5;
      // Ear cups sit around 28% above the bottom of headBox (face chin -> headband crown)
      const earWorldY = headBox.min.y + (headBox.max.y - headBox.min.y) * 0.28;
      earOffsetLocal = new THREE.Vector3((halfW + 0.025) / sx, (earWorldY - headWorldPos.y) / sy, 0);
    }
  }

  // Attach real-time volumetric shell fur onto any plush/fur SkinnedMesh
  const furHandle = attachPlushFurShells(modelObject);

  return {
    name,
    source,
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    restSpineQuat: spine ? spine.quaternion.clone() : new THREE.Quaternion(),
    restChestQuat: chest ? chest.quaternion.clone() : new THREE.Quaternion(),
    restNeckQuat: neck ? neck.quaternion.clone() : new THREE.Quaternion(),
    restHeadQuat: head ? head.quaternion.clone() : new THREE.Quaternion(),
    screenLeftArm,
    screenRightArm,
    tailBones,
    screenLeftEar,
    screenRightEar,
    earOffsetLocal,
    pawClearanceY: 0.036,
    maxIkStretch,
    torsoRadiusX,
    torsoRadiusZ,
    torsoCenterOffsetZ,
    bellyMinY,
    bellyMaxY,
    armClearance,
    basePosition,
    baseScale: 1.0,
    expressions,
    setFurGradient(topHex: string, bottomHex: string) {
      furHandle.setGradientColors(topHex, bottomHex);
    },
    setHeadphoneColor,
    setHeadphonesVisible,
    matchedBones,
    dispose() {
      furHandle.dispose();
      modelObject.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          m?.dispose();
        }
      });
    },
  };
}
