import * as THREE from "three";
import type { ArmChainRig, ExpressionDriver, RiggedAvatar } from "./SkeletonAdapter";

/**
 * Built-in stylized 3D placeholder humanoid avatar using real THREE.Bone chains.
 * Shares the exact same RiggedAvatar & Two-Bone IK contract as imported FBX/GLB models.
 */
export function createProceduralDummyAvatar(): RiggedAvatar {
  const root = new THREE.Group();
  root.name = "ProceduralDummyRoot";

  const disposables: Array<{ dispose(): void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Stylized warm palette
  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffe4d0, roughness: 0.65, metalness: 0.02 })
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a3f5c, roughness: 0.55, metalness: 0.06 })
  );
  const hoodieMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6f86ff, roughness: 0.72, metalness: 0.04 })
  );
  const sleeveCuffMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f6ff, roughness: 0.68, metalness: 0.04 })
  );
  const headphoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262b3d, roughness: 0.35, metalness: 0.35 })
  );
  const headphoneGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff8c7a,
      emissive: new THREE.Color(0xff8c7a),
      emissiveIntensity: 0.55,
      roughness: 0.3,
    })
  );
  const eyeWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 })
  );
  const eyePupilMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x25293b, roughness: 0.15, metalness: 0.1 })
  );
  const blushMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff8ca0,
      transparent: true,
      opacity: 0.28,
      roughness: 0.9,
    })
  );
  const browMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2b3048, roughness: 0.7 })
  );

  // Skeleton hierarchy (Y-up, facing +Z)
  const hips = new THREE.Bone();
  hips.name = "hips";
  hips.position.set(0, 0.05, 0);
  root.add(hips);

  const spine = new THREE.Bone();
  spine.name = "spine";
  spine.position.set(0, 0.16, 0);
  spine.userData.hitZone = "body";
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = "chest";
  chest.position.set(0, 0.17, 0);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = "neck";
  neck.position.set(0, 0.15, 0);
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = "head";
  head.position.set(0, 0.07, 0);
  head.userData.hitZone = "head";
  neck.add(head);

  // Torso hoodie mesh (seated seamlessly behind desk edge)
  const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.19, 0.28, 12, 20));
  const torsoMesh = new THREE.Mesh(torsoGeo, hoodieMat);
  torsoMesh.position.set(0, 0.04, -0.01);
  torsoMesh.scale.set(1.06, 1.0, 0.88);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoMesh.userData.hitZone = "body";
  spine.add(torsoMesh);

  // Lower seated hip base so character sits solidly behind the desk with no floating gap
  const hipGeo = trackGeo(new THREE.CylinderGeometry(0.195, 0.215, 0.16, 20));
  hipGeo.scale(1.04, 1.0, 0.86);
  const hipMesh = new THREE.Mesh(hipGeo, hoodieMat);
  hipMesh.position.set(0, 0.04, -0.01);
  hipMesh.userData.hitZone = "body";
  hips.add(hipMesh);

  // Hoodie collar ring
  const collarGeo = trackGeo(new THREE.TorusGeometry(0.125, 0.042, 12, 24));
  collarGeo.rotateX(Math.PI * 0.5);
  const collarMesh = new THREE.Mesh(collarGeo, sleeveCuffMat);
  collarMesh.position.set(0, 0.13, 0.01);
  collarMesh.userData.hitZone = "body";
  chest.add(collarMesh);

  // Neck cylinder
  const neckGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.064, 0.11, 16));
  const neckMesh = new THREE.Mesh(neckGeo, skinMat);
  neckMesh.position.set(0, 0.03, 0);
  neckMesh.userData.hitZone = "body";
  neck.add(neckMesh);

  // Head sphere (stylized slightly chibi proportions for crisp expression readability)
  const headGeo = trackGeo(new THREE.SphereGeometry(0.24, 28, 24));
  headGeo.scale(1.04, 0.98, 0.96);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.position.set(0, 0.2, 0.01);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.userData.hitZone = "head";
  head.add(headMesh);

  // Stylized Hair Cap (tilted back so forehead, eyebrows, and eyes stay fully clear & expressive)
  const hairCapGeo = trackGeo(new THREE.SphereGeometry(0.254, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.54));
  hairCapGeo.scale(1.05, 1.0, 1.0);
  const hairCap = new THREE.Mesh(hairCapGeo, hairMat);
  hairCap.position.set(0, 0.22, -0.012);
  hairCap.rotation.x = -0.36;
  hairCap.castShadow = true;
  hairCap.userData.hitZone = "head";
  head.add(hairCap);

  // Back hair bob volume
  const backHairGeo = trackGeo(new THREE.SphereGeometry(0.246, 22, 18));
  backHairGeo.scale(1.04, 0.95, 0.72);
  const backHair = new THREE.Mesh(backHairGeo, hairMat);
  backHair.position.set(0, 0.19, -0.075);
  backHair.userData.hitZone = "head";
  head.add(backHair);

  // Soft front bangs sitting cleanly above the eyebrows
  const bangGeo = trackGeo(new THREE.SphereGeometry(0.072, 16, 12));
  const bangOffsets: Array<[number, number, number, number, number]> = [
    [-0.135, 0.345, 0.175, 0.85, 0.42],
    [-0.045, 0.37, 0.195, 0.9, 0.14],
    [0.055, 0.37, 0.195, 0.9, -0.14],
    [0.14, 0.345, 0.175, 0.85, -0.42],
  ];
  for (const [bx, by, bz, sx, rz] of bangOffsets) {
    const bang = new THREE.Mesh(bangGeo, hairMat);
    bang.position.set(bx, by, bz);
    bang.scale.set(sx, 0.9, 0.46);
    bang.rotation.z = rz;
    bang.userData.hitZone = "head";
    head.add(bang);
  }

  // Cute Ahoge (top hair tuft)
  const ahogeGeo = trackGeo(new THREE.ConeGeometry(0.028, 0.11, 12));
  const ahoge = new THREE.Mesh(ahogeGeo, hairMat);
  ahoge.position.set(0.02, 0.495, 0.0);
  ahoge.rotation.z = -0.35;
  ahoge.userData.hitZone = "head";
  head.add(ahoge);

  // Headphones
  const bandGeo = trackGeo(new THREE.TorusGeometry(0.268, 0.022, 12, 32, Math.PI));
  const band = new THREE.Mesh(bandGeo, headphoneMat);
  band.position.set(0, 0.21, 0.0);
  band.userData.hitZone = "head";
  head.add(band);

  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.045, 20));
  cupGeo.rotateZ(Math.PI * 0.5);
  const ringGeo = trackGeo(new THREE.TorusGeometry(0.056, 0.01, 10, 24));
  ringGeo.rotateY(Math.PI * 0.5);

  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(cupGeo, headphoneMat);
    cup.position.set(side * 0.265, 0.2, 0.0);
    cup.userData.hitZone = "head";
    head.add(cup);

    const ring = new THREE.Mesh(ringGeo, headphoneGlowMat);
    ring.position.set(side * 0.289, 0.2, 0.0);
    ring.userData.hitZone = "head";
    head.add(ring);
  }

  // Expressive Eyes (sclera + moving pupil + highlight + happy closed-eye arc)
  const eyeSocketLeft = new THREE.Group();
  eyeSocketLeft.position.set(-0.088, 0.195, 0.215);
  const eyeSocketRight = new THREE.Group();
  eyeSocketRight.position.set(0.088, 0.195, 0.215);
  head.add(eyeSocketLeft, eyeSocketRight);

  const scleraGeo = trackGeo(new THREE.SphereGeometry(0.042, 16, 14));
  scleraGeo.scale(1.0, 1.12, 0.52);
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.028, 16, 14));
  pupilGeo.scale(1.0, 1.15, 0.55);
  const glintGeo = trackGeo(new THREE.SphereGeometry(0.009, 10, 10));

  const pupils: THREE.Object3D[] = [];
  const openEyeGroups: THREE.Object3D[] = [];
  const happyArcs: THREE.Object3D[] = [];

  const arcGeo = trackGeo(new THREE.TorusGeometry(0.035, 0.007, 8, 16, Math.PI));

  for (const socket of [eyeSocketLeft, eyeSocketRight]) {
    const openGroup = new THREE.Group();
    const sclera = new THREE.Mesh(scleraGeo, eyeWhiteMat);
    const pupilGroup = new THREE.Group();
    pupilGroup.position.set(0, 0, 0.016);
    const pupil = new THREE.Mesh(pupilGeo, eyePupilMat);
    const glint = new THREE.Mesh(glintGeo, eyeWhiteMat);
    glint.position.set(0.01, 0.012, 0.016);
    pupilGroup.add(pupil, glint);
    openGroup.add(sclera, pupilGroup);
    socket.add(openGroup);

    const arc = new THREE.Mesh(arcGeo, browMat);
    arc.position.set(0, -0.006, 0.024);
    arc.visible = false;
    socket.add(arc);

    openEyeGroups.push(openGroup);
    pupils.push(pupilGroup);
    happyArcs.push(arc);
  }

  // Horizontal Eyebrows (Capsule rotated to lie horizontally along X)
  const browGeo = trackGeo(new THREE.CapsuleGeometry(0.0085, 0.046, 6, 8));
  browGeo.rotateZ(Math.PI * 0.5);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.position.set(-0.088, 0.268, 0.226);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.position.set(0.088, 0.268, 0.226);
  head.add(leftBrow, rightBrow);

  // Blush cheeks
  const blushGeo = trackGeo(new THREE.CircleGeometry(0.038, 16));
  const leftBlush = new THREE.Mesh(blushGeo, blushMat);
  leftBlush.position.set(-0.142, 0.145, 0.205);
  leftBlush.rotation.y = -0.35;
  const rightBlush = new THREE.Mesh(blushGeo, blushMat);
  rightBlush.position.set(0.142, 0.145, 0.205);
  rightBlush.rotation.y = 0.35;
  head.add(leftBlush, rightBlush);

  // Mouth (tiny cute smile)
  const mouthGeo = trackGeo(new THREE.TorusGeometry(0.024, 0.0055, 8, 14, Math.PI));
  const mouth = new THREE.Mesh(mouthGeo, browMat);
  mouth.position.set(0, 0.125, 0.232);
  mouth.rotation.z = Math.PI;
  head.add(mouth);

  // Arms: build Screen-Left (-X) and Screen-Right (+X) chains with seamless joint spheres
  const jointGeo = trackGeo(new THREE.SphereGeometry(0.056, 14, 12));

  function createArm(sideSign: -1 | 1, prefix: string): ArmChainRig {
    const upperLength = 0.42;
    const lowerLength = 0.44;

    const upperArm = new THREE.Bone();
    upperArm.name = `${prefix}_upperArm`;
    upperArm.position.set(sideSign * 0.21, 0.08, 0.0);
    chest.add(upperArm);

    const lowerArm = new THREE.Bone();
    lowerArm.name = `${prefix}_lowerArm`;
    lowerArm.position.set(0, -upperLength, 0);
    upperArm.add(lowerArm);

    const hand = new THREE.Bone();
    hand.name = `${prefix}_hand`;
    hand.position.set(0, -lowerLength, 0);
    lowerArm.add(hand);

    // Shoulder & elbow joint caps for smooth silhouettes
    const shoulderCap = new THREE.Mesh(jointGeo, hoodieMat);
    shoulderCap.userData.hitZone = "body";
    upperArm.add(shoulderCap);

    const elbowCap = new THREE.Mesh(jointGeo, hoodieMat);
    elbowCap.scale.setScalar(0.92);
    elbowCap.userData.hitZone = "body";
    lowerArm.add(elbowCap);

    // Visual upper sleeve mesh along (0, 0, 0) -> (0, -upperLength, 0)
    const upperGeo = trackGeo(new THREE.CapsuleGeometry(0.055, upperLength - 0.08, 8, 14));
    const upperMesh = new THREE.Mesh(upperGeo, hoodieMat);
    upperMesh.position.set(0, -upperLength * 0.5, 0);
    upperMesh.castShadow = true;
    upperMesh.userData.hitZone = "body";
    upperArm.add(upperMesh);

    // Visual forearm sleeve + cuff
    const lowerGeo = trackGeo(new THREE.CapsuleGeometry(0.049, lowerLength - 0.08, 8, 14));
    const lowerMesh = new THREE.Mesh(lowerGeo, hoodieMat);
    lowerMesh.position.set(0, -lowerLength * 0.5, 0);
    lowerMesh.castShadow = true;
    lowerMesh.userData.hitZone = "body";
    lowerArm.add(lowerMesh);

    const cuffGeo = trackGeo(new THREE.CylinderGeometry(0.051, 0.055, 0.045, 14));
    const cuffMesh = new THREE.Mesh(cuffGeo, sleeveCuffMat);
    cuffMesh.position.set(0, -lowerLength + 0.025, 0);
    lowerArm.add(cuffMesh);

    // Rounded cute hand / palm
    const handGeo = trackGeo(new THREE.SphereGeometry(0.056, 16, 14));
    handGeo.scale(1.05, 0.72, 1.18);
    const handMesh = new THREE.Mesh(handGeo, skinMat);
    handMesh.position.set(0, -0.022, 0.012);
    handMesh.castShadow = true;
    handMesh.userData.hitZone = "body";
    hand.add(handMesh);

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
  }

  const screenLeftArm = createArm(-1, "screenLeft");
  const screenRightArm = createArm(1, "screenRight");

  const basePosition = new THREE.Vector3(0.14, -0.02, -0.26);
  root.position.copy(basePosition);
  root.updateWorldMatrix(true, true);

  let blinkVal = 0;
  let happyVal = 0;
  let frownVal = 0;
  let sleepVal = 0;

  const updateFace = () => {
    const showHappyArc = happyVal > 0.45 && sleepVal < 0.5;
    const eyeScaleY = Math.max(0.06, 1 - Math.max(blinkVal, sleepVal));
    for (let i = 0; i < openEyeGroups.length; i++) {
      openEyeGroups[i].visible = !showHappyArc;
      openEyeGroups[i].scale.y = eyeScaleY;
      happyArcs[i].visible = showHappyArc;
    }

    blushMat.opacity = 0.24 + happyVal * 0.52;
    const browTilt = frownVal * 0.34 - happyVal * 0.14;
    leftBrow.rotation.z = -browTilt;
    rightBrow.rotation.z = browTilt;
    mouth.scale.set(1 + happyVal * 0.35, 1 + happyVal * 0.4 - frownVal * 0.6, 1);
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
      const ox = THREE.MathUtils.clamp(nx, -1, 1) * 0.015;
      const oy = THREE.MathUtils.clamp(-ny, -1, 1) * 0.013;
      for (const p of pupils) {
        p.position.x = ox;
        p.position.y = oy;
      }
    },
    setMusicLevel(level, bass) {
      headphoneGlowMat.emissiveIntensity = 0.45 + level * 1.4 + bass * 1.1;
    },
  };

  return {
    name: "内置 3D 占位人偶",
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
    tailBones: [],
    screenLeftEar: null,
    screenRightEar: null,
    earOffsetLocal: new THREE.Vector3(0.305, 0.2, 0.0),
    pawClearanceY: 0.015,
    maxIkStretch: 1.46,
    torsoRadiusX: 0.24,
    torsoRadiusZ: 0.22,
    torsoCenterOffsetZ: 0.0,
    bellyMinY: 0.0,
    bellyMaxY: 0.46,
    armClearance: 0.055,
    basePosition,
    baseScale: 1.0,
    expressions,
    matchedBones: [
      "hips",
      "spine",
      "chest",
      "neck",
      "head",
      "screenLeftArm(3)",
      "screenRightArm(3)",
    ],
    dispose() {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
