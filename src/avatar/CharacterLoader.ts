import type { RiggedAvatar } from "./SkeletonAdapter";
import { createFloatingStarSpriteAvatar } from "./FloatingStarSprite";
import { createPawStickerCatAvatar } from "./PawStickerCat";
import type { CharacterId } from "../types/settings";

export const CHARACTER_CATALOG: Record<
  CharacterId,
  { fileName: string; displayName: string }
> = {
  paw_cat: {
    fileName: "paw_cat.procedural",
    displayName: "贴纸小猫（PawCat 风格）",
  },
  star_drifter: {
    fileName: "star_drifter.procedural",
    displayName: "浮空星灵（毛绒触手）",
  },
};

export async function loadCharacterById(id: CharacterId): Promise<RiggedAvatar> {
  if (id === "star_drifter") {
    return createFloatingStarSpriteAvatar();
  }
  return createPawStickerCatAvatar();
}

export async function loadBuiltinCharacter(): Promise<RiggedAvatar> {
  return loadCharacterById("paw_cat");
}

export function createDefaultAvatar(): RiggedAvatar {
  return createPawStickerCatAvatar();
}
