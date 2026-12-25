import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { adaptExternalModel, type RiggedAvatar } from "./SkeletonAdapter";
import { createProceduralDummyAvatar } from "./ProceduralDummy";
import { createFloatingStarSpriteAvatar } from "./FloatingStarSprite";
import { createPawStickerCatAvatar } from "./PawStickerCat";
import type { CharacterId } from "../types/settings";

export const BUILTIN_CHARACTER_URL = "/models/plush_music_buddy.fbx";
export const BUILTIN_CHARACTER_NAME = "毛绒音乐小人 (Blender FBX)";

export const CHARACTER_CATALOG: Record<
  CharacterId,
  { url: string; fileName: string; displayName: string }
> = {
  plush_buddy: {
    url: "/models/plush_music_buddy.fbx",
    fileName: "plush_music_buddy.fbx",
    displayName: "毛绒音乐小人 (Blender FBX)",
  },
  plush_plug_cat: {
    url: "/models/plush_plug_cat.glb",
    fileName: "plush_plug_cat.glb",
    displayName: "插头小猫 (Blender GLB)",
  },
  star_drifter: {
    url: "",
    fileName: "star_drifter.procedural",
    displayName: "浮空星灵（毛绒触手）",
  },
  paw_cat: {
    url: "",
    fileName: "paw_cat.procedural",
    displayName: "贴纸小猫（PawCat 风格）",
  },
};

function extractFileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function extractExtension(path: string): string {
  const name = extractFileName(path);
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

/**
 * Normalize FBX materials (which FBXLoader often imports as MeshPhongMaterial)
 * into clean, soft PBR MeshStandardMaterial so plush & stylized assets match Blender's look.
 */
function normalizeFbxMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const convert = (mat: THREE.Material): THREE.Material => {
      if ((mat as THREE.MeshPhongMaterial).isMeshPhongMaterial) {
        const phong = mat as THREE.MeshPhongMaterial;
        const nameLower = (phong.name || "").toLowerCase();
        const isPlush = nameLower.includes("plush");
        const isEye = nameLower.includes("eye");
        const isGreen = nameLower.includes("green") || nameLower.includes("spotify");

        if (phong.map) {
          phong.map.colorSpace = THREE.SRGBColorSpace;
          phong.map.needsUpdate = true;
        }

        const std = new THREE.MeshStandardMaterial({
          name: phong.name,
          color: phong.map ? new THREE.Color(0xffffff) : phong.color.clone(),
          map: phong.map ?? null,
          bumpMap: phong.bumpMap ?? null,
          bumpScale: isPlush ? 0.012 : phong.bumpScale ?? 0.004,
          normalMap: phong.normalMap ?? null,
          roughness: isPlush ? 0.92 : isEye ? 0.1 : isGreen ? 0.34 : 0.68,
          metalness: isGreen ? 0.06 : 0.0,
          emissive: phong.emissive ? phong.emissive.clone() : new THREE.Color(0x000000),
          emissiveIntensity: nameLower.includes("glint")
            ? 0.85
            : nameLower.includes("accent")
              ? 0.4
              : 0.0,
        });
        phong.dispose();
        return std;
      }
      return mat;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(convert);
    } else {
      mesh.material = convert(mesh.material);
    }
  });
}

export async function loadCharacterFromBuffer(
  buffer: ArrayBuffer,
  filePathOrName: string
): Promise<RiggedAvatar> {
  const ext = extractExtension(filePathOrName);
  const displayName = extractFileName(filePathOrName);

  if (ext === "fbx") {
    const loader = new FBXLoader();
    const fbxGroup = loader.parse(buffer, "");
    normalizeFbxMaterials(fbxGroup);
    return adaptExternalModel(fbxGroup, displayName, "fbx");
  }

  if (ext === "glb" || ext === "gltf") {
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buffer, "");
    return adaptExternalModel(gltf.scene, displayName, "glb");
  }

  throw new Error(`不支持的模型格式: .${ext}（请使用 .fbx / .glb / .gltf）`);
}

export async function loadCharacterById(id: CharacterId): Promise<RiggedAvatar> {
  if (id === "star_drifter") {
    return createFloatingStarSpriteAvatar();
  }
  if (id === "paw_cat") {
    return createPawStickerCatAvatar();
  }
  const entry = CHARACTER_CATALOG[id] ?? CHARACTER_CATALOG.plush_buddy;
  try {
    const res = await fetch(entry.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    const avatar = await loadCharacterFromBuffer(buffer, entry.fileName);
    avatar.name = entry.displayName;
    return avatar;
  } catch (err) {
    console.warn(`Failed to load character '${id}', falling back to procedural dummy:`, err);
    return createProceduralDummyAvatar();
  }
}

export async function loadBuiltinCharacter(): Promise<RiggedAvatar> {
  return loadCharacterById("plush_buddy");
}

export function createDefaultAvatar(): RiggedAvatar {
  return createProceduralDummyAvatar();
}
