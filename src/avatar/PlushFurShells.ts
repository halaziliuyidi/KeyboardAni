import * as THREE from "three";

// 28 tightly-spaced volumetric shells (0.034 / 28 = 1.2mm step):
// Solid dense undercoat (zero "虚" gaps) + distinct, crisp, elongated plush hair strands & fuzzy silhouette!
const FUR_SHELL_COUNT = 28;
const FUR_WORLD_LENGTH = 0.034;
const FUR_UV_TILING = 12.5;

let sharedFurTexture: THREE.DataTexture | null = null;

/**
 * Generates a 512x512 seamless plush hair-strand height/taper map built from thousands of
 * elongated, organically combed directional hair fiber strokes on top of a solid dense undercoat.
 */
export function getFurStrandTexture(): THREE.DataTexture {
  if (sharedFurTexture) return sharedFurTexture;

  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const heightBuf = new Float32Array(size * size);
  const tintBuf = new Float32Array(size * size);
  const taperBuf = new Float32Array(size * size);

  let seed = 884217;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Solid dense base undercoat (layers 1..9 are 100% full-bodied, zero holes!)
  for (let i = 0; i < size * size; i++) {
    heightBuf[i] = 0.32 + rand() * 0.1;
    tintBuf[i] = 0.35 + rand() * 0.25;
    taperBuf[i] = 0.42 + rand() * 0.12;
  }

  // Paint ~11,500 distinct elongated plush hair strands (angled slightly downward with natural plush curl spread)
  const strokeCount = 11500;
  for (let s = 0; s < strokeCount; s++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const isGuardHair = rand() < 0.34;
    const maxH = isGuardHair ? 0.78 + rand() * 0.22 : 0.48 + rand() * 0.34;
    const halfLen = isGuardHair ? 4.8 + rand() * 4.2 : 3.2 + rand() * 3.0;
    const halfWid = isGuardHair ? 1.35 + rand() * 0.85 : 1.5 + rand() * 1.1;
    // Slight directional fleece comb (mostly vertical with organic ±34° tuft spread)
    const ang = (rand() - 0.5) * 1.18;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const tint = 0.12 + rand() * 0.88;

    const bound = Math.ceil(Math.max(halfLen, halfWid) + 1);
    for (let dy = -bound; dy <= bound; dy++) {
      const py = (((Math.floor(cy) + dy) % size) + size) % size;
      for (let dx = -bound; dx <= bound; dx++) {
        // Rotate local pixel offset into strand's (along, across) frame
        const across = dx * ca - dy * sa;
        const along = dx * sa + dy * ca;
        const u = across / halfWid;
        const v = along / halfLen;
        const d2 = u * u + v * v;
        if (d2 >= 1.0) continue;

        const px = (((Math.floor(cx) + dx) % size) + size) % size;
        // Sharp hair spine along center (across = 0), gently sloping root->tip along length
        const spine = Math.max(0, 1.0 - Math.abs(u));
        const lengthFade = Math.max(0, 1.0 - v * v);
        const core = Math.pow(spine, 0.75) * Math.pow(lengthFade, 0.45);
        const h = maxH * (0.34 + 0.66 * core);
        const idx = py * size + px;
        if (h > heightBuf[idx]) {
          heightBuf[idx] = h;
          tintBuf[idx] = tint;
          taperBuf[idx] = Math.max(taperBuf[idx], Math.pow(core, 0.55));
        }
      }
    }
  }

  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    data[o] = Math.min(255, Math.floor(heightBuf[i] * 255));
    data[o + 1] = Math.min(255, Math.floor(tintBuf[i] * 255));
    data[o + 2] = Math.min(255, Math.floor(taperBuf[i] * 255));
    data[o + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  sharedFurTexture = tex;
  return tex;
}

export interface FurShellHandle {
  setGradientColors(topHex: string, bottomHex: string): void;
  dispose(): void;
}

/**
 * Attaches 28-layer real-time volumetric plush hair-strand fur with live top->bottom gradient dyeing.
 * Balances solid dense roots (no "虚" gaps) with distinct, crisp, visible plush hair fibers & silhouette fluff.
 */
export function attachPlushFurShells(root: THREE.Object3D): FurShellHandle {
  const furTex = getFurStrandTexture();
  const createdMeshes: THREE.Object3D[] = [];
  const createdMaterials: THREE.Material[] = [];

  const colorTopUniform = { value: new THREE.Color("#F8F0E3") };
  const colorBottomUniform = { value: new THREE.Color("#E4C09B") };

  root.updateWorldMatrix(true, true);

  const candidates: Array<{ mesh: THREE.SkinnedMesh; fixedColor: boolean }> = [];
  root.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.skeleton) return;
    const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
    const isFixed = /plushfixed/i.test(sm.name);
    const isPlush =
      (isFixed || /plush|fur/i.test(sm.name)) &&
      mats.some((m) => m && /plush|fur/i.test(m.name));
    if (isPlush) {
      candidates.push({ mesh: sm, fixedColor: isFixed });
    }
  });

  // Compute unified world-space Y span across all dyeable plush meshes so multi-part models
  // (e.g. PlushCat_Head + PlushCat_Body + PlushCat_TailCord) share ONE seamless vertical gradient!
  const dyeWorldBox = new THREE.Box3();
  for (const c of candidates) {
    if (!c.fixedColor) {
      dyeWorldBox.expandByObject(c.mesh);
    }
  }
  const hasUnifiedSpan = !dyeWorldBox.isEmpty() && dyeWorldBox.max.y - dyeWorldBox.min.y > 0.01;
  const worldScale = new THREE.Vector3();

  // Capture each candidate's original material color BEFORE mutating shared material instances!
  const originalColors = new Map<THREE.SkinnedMesh, THREE.Color>();
  for (const { mesh } of candidates) {
    const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      | THREE.MeshStandardMaterial
      | undefined;
    if (m?.isMeshStandardMaterial) {
      originalColors.set(mesh, m.color.clone());
    }
  }

  for (const { mesh: baseMesh, fixedColor } of candidates) {
    const parent = baseMesh.parent;
    if (!parent) continue;

    baseMesh.getWorldScale(worldScale);
    const avgScale = Math.max(
      0.0005,
      (Math.abs(worldScale.x) + Math.abs(worldScale.y) + Math.abs(worldScale.z)) / 3
    );
    const furWorldLen = fixedColor ? FUR_WORLD_LENGTH * 0.58 : FUR_WORLD_LENGTH;
    const localFurLength = furWorldLen / avgScale;
    const hasFurMask = Boolean(baseMesh.geometry.attributes.color);

    baseMesh.geometry.computeBoundingBox();
    const bbox = baseMesh.geometry.boundingBox!;
    const invRot = new THREE.Matrix3().setFromMatrix4(baseMesh.matrixWorld).invert();
    const localUp = new THREE.Vector3(0, 1, 0).applyMatrix3(invRot).normalize();

    let gradMin = Infinity;
    let gradMax = -Infinity;
    if (!fixedColor && hasUnifiedSpan) {
      // Convert unified world Y bounds into this mesh's local axis projection
      const invMat = baseMesh.matrixWorld.clone().invert();
      const pMin = new THREE.Vector3(0, dyeWorldBox.min.y, 0).applyMatrix4(invMat);
      const pMax = new THREE.Vector3(0, dyeWorldBox.max.y, 0).applyMatrix4(invMat);
      const projA = pMin.dot(localUp);
      const projB = pMax.dot(localUp);
      gradMin = Math.min(projA, projB);
      gradMax = Math.max(projA, projB);
    } else {
      const corners = [
        new THREE.Vector3(bbox.min.x, bbox.min.y, bbox.min.z),
        new THREE.Vector3(bbox.max.x, bbox.min.y, bbox.min.z),
        new THREE.Vector3(bbox.min.x, bbox.max.y, bbox.min.z),
        new THREE.Vector3(bbox.max.x, bbox.max.y, bbox.min.z),
        new THREE.Vector3(bbox.min.x, bbox.min.y, bbox.max.z),
        new THREE.Vector3(bbox.max.x, bbox.min.y, bbox.max.z),
        new THREE.Vector3(bbox.min.x, bbox.max.y, bbox.max.z),
        new THREE.Vector3(bbox.max.x, bbox.max.y, bbox.max.z),
      ];
      for (const c of corners) {
        const proj = c.dot(localUp);
        if (proj < gradMin) gradMin = proj;
        if (proj > gradMax) gradMax = proj;
      }
    }
    const gradSpan = Math.max(0.001, gradMax - gradMin);

    const srcMat = (
      Array.isArray(baseMesh.material) ? baseMesh.material[0] : baseMesh.material
    ) as THREE.MeshStandardMaterial;
    if (!srcMat || !srcMat.isMeshStandardMaterial) continue;

    // Clone baseMat per mesh so meshes sharing a material (e.g. stripes + tail plug) never overwrite each other!
    const baseMat = srcMat.clone();
    baseMat.vertexColors = false;
    if (Array.isArray(baseMesh.material)) {
      baseMesh.material[0] = baseMat;
    } else {
      baseMesh.material = baseMat;
    }
    createdMaterials.push(baseMat);

    // For fixed-color plush parts (purple stripes/plug, pink inner ears), preserve their own rich color!
    const savedCol = originalColors.get(baseMesh) ?? new THREE.Color(0xffffff);
    const meshTopUniform = fixedColor ? { value: savedCol.clone() } : colorTopUniform;
    const meshBottomUniform = fixedColor
      ? { value: savedCol.clone().multiplyScalar(0.84) }
      : colorBottomUniform;

    // Deep warm root undercoat creates unmistakable strand depth between hairs!
    baseMat.color.setHex(0xffffff);
    baseMat.roughness = 0.96;
    baseMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFurColorTop = meshTopUniform;
      shader.uniforms.uFurColorBottom = meshBottomUniform;
      shader.uniforms.uGradAxis = { value: localUp };
      shader.uniforms.uGradMin = { value: gradMin };
      shader.uniforms.uGradSpan = { value: gradSpan };

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 uGradAxis;
          uniform float uGradMin;
          uniform float uGradSpan;
          varying float vFurGradT;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vFurGradT = clamp((dot(position, uGradAxis) - uGradMin) / uGradSpan, 0.0, 1.0);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 uFurColorTop;
          uniform vec3 uFurColorBottom;
          varying float vFurGradT;`
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          float baseLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 gradCol = mix(uFurColorBottom, uFurColorTop, smoothstep(0.10, 0.92, vFurGradT));
          diffuseColor.rgb = gradCol * mix(0.68, 0.88, clamp(baseLum, 0.0, 1.0)) * 0.78;`
        );
    };
    baseMat.customProgramCacheKey = () => `plush_fur_base_strands_v5_${fixedColor ? "fix" : "dye"}`;
    baseMat.needsUpdate = true;

    for (let layer = 1; layer <= FUR_SHELL_COUNT; layer++) {
      const shellRatio = layer / FUR_SHELL_COUNT;
      const shellMat = baseMat.clone();
      shellMat.name = `${baseMat.name}_FurShell_${layer}`;
      shellMat.color.setHex(0xffffff);
      shellMat.vertexColors = false;
      shellMat.roughness = 0.86;
      shellMat.metalness = 0.0;
      shellMat.side = THREE.FrontSide;
      shellMat.bumpMap = null;

      shellMat.onBeforeCompile = (shader) => {
        shader.uniforms.uFurMap = { value: furTex };
        shader.uniforms.uShellRatio = { value: shellRatio };
        shader.uniforms.uFurLength = { value: localFurLength };
        shader.uniforms.uFurTiling = { value: FUR_UV_TILING };
        shader.uniforms.uFurColorTop = meshTopUniform;
        shader.uniforms.uFurColorBottom = meshBottomUniform;
        shader.uniforms.uGradAxis = { value: localUp };
        shader.uniforms.uGradMin = { value: gradMin };
        shader.uniforms.uGradSpan = { value: gradSpan };

        const maskAttrDecl = hasFurMask ? "attribute vec4 color;\n            varying float vFurMask;" : "varying float vFurMask;";
        const maskAssign = hasFurMask ? "vFurMask = color.r;" : "vFurMask = 1.0;";
        const maskMul = hasFurMask ? "clamp(color.r, 0.0, 1.0)" : "1.0";

        shader.vertexShader = shader.vertexShader
          .replace(
            "#include <common>",
            `#include <common>
            ${maskAttrDecl}
            uniform float uShellRatio;
            uniform float uFurLength;
            uniform float uFurTiling;
            uniform vec3 uGradAxis;
            uniform float uGradMin;
            uniform float uGradSpan;
            varying vec2 vFurUv;
            varying float vFurGradT;
            varying vec3 vFurWorldNormal;
            varying vec3 vFurViewDir;`
          )
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            ${maskAssign}
            vFurGradT = clamp((dot(position, uGradAxis) - uGradMin) / uGradSpan, 0.0, 1.0);`
          )
          .replace(
            "#include <skinning_vertex>",
            `#include <skinning_vertex>
            vec3 furN = normalize(objectNormal);
            // Gentle natural plush curl & downward fleece comb along outer tips
            float curlSq = uShellRatio * uShellRatio;
            vec3 furCurl = vec3(
              sin(position.y * 16.0 + position.z * 11.0) * 0.14 * curlSq,
              -0.28 * curlSq,
              cos(position.x * 16.0) * 0.08 * curlSq
            );
            transformed += (furN + furCurl) * (uShellRatio * uFurLength * ${maskMul});
            vFurUv = uv * uFurTiling;`
          )
          .replace(
            "#include <worldpos_vertex>",
            `#include <worldpos_vertex>
            vec4 furWorldPos = modelMatrix * vec4(transformed, 1.0);
            vFurWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
            vFurViewDir = normalize(cameraPosition - furWorldPos.xyz);`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
            uniform sampler2D uFurMap;
            uniform float uShellRatio;
            uniform vec3 uFurColorTop;
            uniform vec3 uFurColorBottom;
            varying vec2 vFurUv;
            varying float vFurMask;
            varying float vFurGradT;
            varying vec3 vFurWorldNormal;
            varying vec3 vFurViewDir;`
          )
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            if (vFurMask < 0.08 && uShellRatio > 0.12) {
              discard;
            }
            // Slightly curve UV across shell height so strands visibly comb and curl!
            vec2 combedUv = vFurUv + vec2(sin(vFurUv.y * 1.4) * 0.025, -0.045) * (uShellRatio * uShellRatio);
            vec4 furData = texture2D(uFurMap, combedUv);
            float strandH = furData.r * clamp(vFurMask + 0.15, 0.0, 1.0);
            float strandTaper = furData.b;

            float hThresh = uShellRatio * 0.96;
            float tThresh = max(0.0, (uShellRatio - 0.22) * 0.85);
            if (strandH < hThresh || strandTaper < tThresh) {
              discard;
            }

            float texLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            vec3 gradCol = mix(uFurColorBottom, uFurColorTop, smoothstep(0.10, 0.92, vFurGradT));
            // Distinct hair-root shadow -> bright silky outer hair tips so individual strands pop clearly!
            float furAO = mix(0.58, 1.15, pow(uShellRatio, 0.78));
            float strandContrast = mix(0.84, 1.08, furData.g);
            diffuseColor.rgb = gradCol * mix(0.84, 1.08, clamp(texLum, 0.0, 1.0)) * furAO * strandContrast;`
          )
          .replace(
            "#include <dithering_fragment>",
            `float furRim = pow(1.0 - clamp(abs(dot(normalize(vFurWorldNormal), normalize(vFurViewDir))), 0.0, 1.0), 2.1);
            vec3 rimTint = mix(uFurColorBottom, uFurColorTop, smoothstep(0.10, 0.92, vFurGradT)) * 0.45 + vec3(0.55);
            gl_FragColor.rgb += rimTint * (furRim * pow(uShellRatio, 0.85) * 0.22);
            #include <dithering_fragment>`
          );
      };

      shellMat.customProgramCacheKey = () =>
        `plush_fur_shell_strands_v5_${fixedColor ? "fix" : "dye"}_${hasFurMask ? "m" : "n"}_${layer}`;
      createdMaterials.push(shellMat);

      const shellMesh = new THREE.SkinnedMesh(baseMesh.geometry, shellMat);
      shellMesh.name = `${baseMesh.name}_FurShell_${layer}`;
      shellMesh.position.copy(baseMesh.position);
      shellMesh.quaternion.copy(baseMesh.quaternion);
      shellMesh.scale.copy(baseMesh.scale);
      shellMesh.castShadow = false;
      shellMesh.receiveShadow = true;
      shellMesh.frustumCulled = false;
      shellMesh.raycast = () => {};
      shellMesh.bind(baseMesh.skeleton, baseMesh.bindMatrix);

      parent.add(shellMesh);
      createdMeshes.push(shellMesh);
    }
  }

  return {
    setGradientColors(topHex: string, bottomHex: string) {
      colorTopUniform.value.set(topHex);
      colorBottomUniform.value.set(bottomHex);
    },
    dispose() {
      for (const m of createdMeshes) {
        m.parent?.remove(m);
      }
      for (const mat of createdMaterials) {
        mat.dispose();
      }
    },
  };
}
