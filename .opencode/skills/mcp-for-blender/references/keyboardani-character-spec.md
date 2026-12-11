# KeyboardAni Character Modeling & FBX/GLB Export Contract

When creating or optimizing a 3D virtual character in Blender 5.3 for **KeyboardAni**, follow this exact contract so `src/avatar/SkeletonAdapter.ts`, `src/rig/TwoBoneIK.ts`, and `src/rig/MusicEarEffect.ts` work with zero manual fixes.

---

## 1. Coordinate System & Facing

- **In Blender**: Character stands/sits centered at `X = 0`, facing **`-Y`** (Blender Front view = Numpad `1`), with `+Z` up.
- **Exported to Three.js**: Standard FBX/GLB conversion maps Blender `-Y` → Three.js **`+Z`** (facing the camera across the 104-key desk) and Blender `+Z` → Three.js **`+Y`** (up).
- **Important**: Because KeyboardAni displays the character **seated behind the 3D desk** (`Y = 0` tabletop), focus modeling detail on the **head, hair, face, eyes, headphones/ears, upper torso, shoulders, arms, and hands** (hips/lower body extend cleanly below desk height so there is no floating gap).

---

## 2. Canonical Bone Names (100% Auto-Matched by `SkeletonAdapter.ts`)

Use these exact bone names on the exported Armature (Blender `.L` = character's anatomical left = `+X` in Three.js when facing camera; `.R` = character's anatomical right = `-X` in Three.js):

```text
hips
 └─ spine
     └─ chest
         ├─ neck
         │   └─ head
         ├─ upper_arm.L   (shoulder joint -> elbow joint)
         │   └─ forearm.L (elbow joint -> wrist joint)
         │       └─ hand.L (wrist joint -> mid-palm / fingertip)
         └─ upper_arm.R
             └─ forearm.R
                 └─ hand.R
```

> Mixamo names (`mixamorig:Hips`, `mixamorig:Spine`, `mixamorig:Spine2`, `mixamorig:Neck`, `mixamorig:Head`, `mixamorig:LeftArm`, `mixamorig:LeftForeArm`, `mixamorig:LeftHand`, `mixamorig:RightArm`, `mixamorig:RightForeArm`, `mixamorig:RightHand`) are also auto-matched, but the clean Blender names above are preferred for custom rigs.

### Arm Ergonomics for KeyboardAni's 104-Key Desk + Mouse
- `SkeletonAdapter.ts` measures total arm reach `|upper_arm| + |forearm|` and auto-scales the character so total arm reach equals **`~1.02` scene units** (spanning both the 104-key full keyboard and the 3D mouse without over-stretching).
- Keep `upper_arm` and `forearm` roughly equal length (`0.48 : 0.52` to `0.50 : 0.50`).
- **Keep elbows slightly bent in Rest Pose** and **do not model wrists pointing straight back** — a clean relaxed A-pose (`30°–40°` down, palm facing inward/downward) guarantees `TwoBoneIK.ts` aligns cleanly with zero wrist twist.
- Keep **hands stylized & clean** (mitten/semi-sculpted typing hand or gently curved relaxed fingers — avoid wide stiff splayed T-pose fingers that look awkward tapping keycaps).

---

## 3. Head, Petting Hitbox & Ear Music Effect Alignment

- **Head mesh naming**: Include `Head`, `Hair`, `Face`, or `Ear` in head-region mesh names (or parent to `head`), so `DeskScene.ts` reliably detects head petting (`userData.hitZone = "head"`) vs body dragging (`"body"`).
- **Ear / Headphone symmetry**: Place ears or headphone cups symmetrically on `±X` relative to `head` so `MusicEarEffect.ts` emits concentric sound waves right outside both ears.
- **Recommended Shape Keys (Morph Targets)** on the face/head mesh (auto-detected by `SkeletonAdapter.ts` via case-insensitive substring match):
  - `blink` (closes both eyelids smoothly for blinking & sleeping)
  - `smile` (happy mouth/cheek expression when petting or `Ctrl+S`)
  - `frown` (furrowed brow / stressed mouth on rapid Backspace streak)

---

## 4. Recommended Export Locations & Verified Blender 5.3 Export Code

Save source `.blend` and exported runtime models under:
- Source file: `E:\OpenCodeProject\KeyboardAni\assets\blender\<name>.blend`
- Exported FBX: `E:\OpenCodeProject\KeyboardAni\assets\models\<name>.fbx`
- Exported GLB (optional companion for maximum PBR/ShapeKey fidelity): `E:\OpenCodeProject\KeyboardAni\assets\models\<name>.glb`

### Export `.fbx` for Three.js `FBXLoader`
```python
import bpy, os

out_fbx = r"E:\OpenCodeProject\KeyboardAni\assets\models\character.fbx"
os.makedirs(os.path.dirname(out_fbx), exist_ok=True)

# Select only the character armature and its meshes (exclude cameras/lights/helpers)
bpy.ops.object.select_all(action="DESELECT")
for obj in target_objects:
    obj.select_set(True)

bpy.ops.export_scene.fbx(
    filepath=out_fbx,
    use_selection=True,
    object_types={"ARMATURE", "MESH"},
    use_mesh_modifiers=True,
    add_leaf_bones=False,
    primary_bone_axis="Y",
    secondary_bone_axis="X",
    axis_forward="-Z",
    axis_up="Y",
    apply_scale_options="FBX_SCALE_ALL",
    bake_anim=False,
    path_mode="COPY",
    embed_textures=True,
)
```

### Export `.glb` for Three.js `GLTFLoader` (Recommended Companion)
```python
out_glb = r"E:\OpenCodeProject\KeyboardAni\assets\models\character.glb"
bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,       # IMPORTANT: keep False so Armature & Shape Keys are preserved!
    export_skins=True,
    export_morph=True,
    export_materials="EXPORT",
    export_texcoords=True,
    export_normals=True,
)
```

---

## 5. Post-Export Verification in KeyboardAni

1. Confirm the exported file size is lightweight (ideally `< 5 MB` and `< 25k` triangles so the always-on desktop widget stays ultra-fast).
2. Load the exported `.fbx` / `.glb` in KeyboardAni (via Settings → 选择模型, or drag-and-drop onto the widget window) and check:
   - Toast reports all 11 canonical bones matched (`hips`, `spine`, `chest`, `neck`, `head`, `L/R arm-forearm-hand`);
   - Hands land cleanly on `F`/`J` in idle, reach the 3D mouse without elbow clipping, and operate single-handedly while mouse moves;
   - Head petting triggers `smile` / head tilt and music waves align cleanly outside both ears.
