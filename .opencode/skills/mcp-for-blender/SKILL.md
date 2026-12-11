---
name: MCP for Blender (Blender 5.3)
description: Use the official mcp-for-blender MCP server (ahujasid/mcp-for-blender, port 9876) to drive local Blender 5.3 for 3D character modeling, rigging, materials, visual verification, and FBX/GLB export tailored for KeyboardAni.
---

# MCP for Blender (Blender 5.3) — Project Skill

This project uses **`mcp-for-blender`** (`https://www.mcp-for-blender.com/` / `ahujasid/mcp-for-blender`) connected to local **Blender 5.3** (`D:\Blender\blender.exe`) via the Blender addon (`blender_mcp.py`, TCP `localhost:9876`) and registered in project-local `opencode.jsonc` as `mcp-for-blender`.

> **Important distinction**: Do not confuse `mcp-for-blender` (`tools.mcp_for_blender.*` or `mcp-for-blender_*`) with the global `blender` (`DSH Blender Bridge`, `blender_rt_*`) server. When the user asks to work through **MCP for Blender** on **Blender 5.3**, use the **`mcp-for-blender`** tools below.

---

## 1. Pre-flight Connection Check

Before modeling or editing anything:

1. Call `get_addon_status()` on the `mcp-for-blender` server to verify:
   - Live connection to Blender (`localhost:9876`)
   - `blender_version` (expected `5.3.x`)
   - Enabled asset libraries / AI generators (Poly Haven, Poly Pizza, Sketchfab, Tripo, Meshy, Hunyuan3D, etc.)
2. If connection fails (`ConnectionRefusedError` / unreachable):
   - Ask the user to open **Blender 5.3**, press **`N`** in the 3D Viewport → open the **MCP for Blender** tab → click **Connect to Claude / Start MCP Server** (listening on `localhost:9876`).
   - Remember: **only one MCP client/server should hold port 9876 at a time** (do not simultaneously run DSH Bridge on port 9876).
3. Always inspect the existing scene first with `get_scene_info()`.

---

## 2. Complete `mcp-for-blender` Toolset

| Tool | Purpose & Best Practice |
| :--- | :--- |
| `get_addon_status` | Check Blender version, addon version, and active integrations before writing version-sensitive `bpy` code. |
| `get_scene_info` | Compact object summary; pass `fields` (e.g., `["placement", "materials", "topology", "weights"]`) and `root` / `query` to drill in without flooding context. |
| `execute_blender_code` | Execute Blender Python (`bpy` / `bmesh`) in live Blender. Always break work into small, idempotent, named steps and print concise diagnostics. |
| `look` | **Mandatory visual check after every major modeling / rigging / material change.** Supports `mode="viewport" \| "camera" \| "angles" \| "frames"`, `shading="solid" \| "material" \| "rendered" \| "wireframe" \| "xray"`, and `target=[obj_names]`. |
| `search_assets` / `import_asset` | Search and import CC0/CC-BY assets from Poly Haven (HDRIs, PBR textures, models), Poly Pizza (stylized low-poly), or Sketchfab (if enabled in sidebar). |
| `generate_3d` | Generate a textured 3D asset via Tripo / Meshy / Hunyuan3D / Hyper3D Rodin (only if enabled in Blender sidebar). For riggable characters, request **A-pose** or **T-pose**. |
| `generate_gaussian_world` | World Labs Marble Gaussian splat worlds (supported natively on Blender 5.3+, if enabled). |
| `generate_image` / `generate_video` | Optional concept art / camera still / video generation (fal.ai / Premium, if enabled). |
| `get_guide` *(if exposed)* | Fetch built-in server guides (`bpy`, `rigging`, `materials`, `scene`, `animation`, `retopology`, `level-design`). Local copies/distillations are also in `references/`. |

---

## 3. Core Modeling & Rigging Workflow

Follow this disciplined loop on every character task:

1. **Read supporting references first**:
   - Read `references/bpy-5.3-and-rigging.md` for Blender 5.3 API portability, `bmesh` / `bpy.data` patterns, viewport context overrides, materials, and skinning fixes.
   - Read `references/keyboardani-character-spec.md` for **KeyboardAni's exact skeleton names, rest pose, scale, ear-anchor layout, Shape Keys, and FBX/GLB export parameters**.
2. **Save / Clean Workspace**:
   - Never destroy a user's unsaved work unexpectedly; create a dedicated collection (e.g. `KeyboardAni_Avatar`) or ask before clearing an existing non-default scene.
3. **Blockout → Refine → Visual Check (`look`)**:
   - Build clean, smooth, well-proportioned geometry using `bpy.data` + `bmesh` + modifiers (`SUBSURF`, `BEVEL`, `MIRROR`, `SOLIDIFY`), keeping mesh topology clean and watertight before skinning.
   - Check silhouette and proportions from multiple angles using:
     `look(mode="angles", shading="material", target=[...])`.
4. **Apply Transforms → Rig → Skin → Weight Audit**:
   - Apply Scale & Rotation (`bpy.ops.object.transform_apply`) on every mesh, verify character faces **`-Y`** (Blender front) and stands/sits cleanly centered on `X = 0`.
   - Build a clean humanoid armature matching KeyboardAni's canonical bone names (`hips`, `spine`, `chest`, `neck`, `head`, `upper_arm.L`, `forearm.L`, `hand.L`, `upper_arm.R`, `forearm.R`, `hand.R`).
   - Check armature alignment inside mesh using `look(mode="angles", shading="xray", target=[...])`.
   - Skin with automatic weights (`ARMATURE_AUTO`) or clean bone-parenting for rigid stylized parts; audit with `get_scene_info(fields=["weights"], query=...)` so zero vertices are unweighted.
   - Test posing arms forward to typing height + head rotation, inspect with `look(mode="angles")`, then reset pose (`pb.matrix_basis.identity()`).
5. **Materials & Shape Keys**:
   - Use Principled BSDF (resolving 4.0+/5.x socket names safely) with soft stylized roughness & subtle color variation; avoid pure `0.0` black or `1.0` white.
   - Add Shape Keys (`Basis`, `blink`, `smile`, `frown`) on the head/face mesh when appropriate so KeyboardAni's `SkeletonAdapter` automatically drives expressions.
6. **Export for KeyboardAni (`.fbx` + optional `.glb`)**:
   - Export to `assets/models/<character_name>.fbx` (and optionally `.glb`) using the verified export settings in `references/keyboardani-character-spec.md`.
   - Verify the exported file loads cleanly in KeyboardAni with `SkeletonAdapter` matching all 11 canonical bones and Two-Bone IK landing hands accurately on the 104-key keyboard and 3D mouse.
