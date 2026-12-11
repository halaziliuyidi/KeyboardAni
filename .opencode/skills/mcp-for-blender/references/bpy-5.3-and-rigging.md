# Blender 5.3 Scripting, Rigging & Materials Reference

Distilled from official `mcp-for-blender` guides (`bpy`, `rigging`, `materials`, `scene`) with Blender 5.3 specifics.

## 1. Blender 5.3 API & Portability Rules

- **Check version first**: call `get_addon_status()` to confirm `5.3.x`.
- **RNA introspection over guessing**:
  ```python
  # Inspect enum items
  [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
  # Inspect operator parameters
  [(p.identifier, p.type) for p in bpy.ops.export_scene.fbx.get_rna_type().properties]
  ```
- **Nodes & Materials (Blender 4.0+ / 5.0+)**:
  - Always locate Principled BSDF by `node.type == "BSDF_PRINCIPLED"`, never by localized name (`"Principled BSDF"` fails under Chinese UI!).
  - In Blender 5.0+, `material.use_nodes` is always enabled; do not rely on toggling it.
  - Renamed sockets since 4.0: use `Emission Color`, `Emission Strength`, `Subsurface Weight`, `Specular IOR Level`, `Coat Weight`, `Sheen Weight`, `Transmission Weight` (resolve with `.get(...)` defensively).
  - Render engine identifier in Blender 5.x is `BLENDER_EEVEE` (not `BLENDER_EEVEE_NEXT`, which was 4.2–4.x only).
- **Animation Data (Blender 4.4+ / 5.0+)**:
  - Blender 5.0 removed legacy `Action.fcurves`. Use `obj.keyframe_insert(...)` or slotted actions via `bpy_extras.anim_utils.action_get_channelbag_for_slot(action, obj.animation_data.action_slot)`.

## 2. Prefer `bpy.data` / `bmesh` Over `bpy.ops`

Scripts run from a timer inside Blender, not from a UI event. Prefer `bpy.data.meshes.new`, `bmesh`, `obj.modifiers.new`, and `obj.matrix_world`.

When an operator (`bpy.ops.*`) is required (e.g. `shade_smooth`, `transform_apply`, `parent_set`, `export_scene.fbx`):

```python
area = next(a for a in bpy.context.screen.areas if a.type == "VIEW_3D")
region = next(r for r in area.regions if r.type == "WINDOW")
with bpy.context.temp_override(area=area, region=region, active_object=obj, selected_objects=[obj]):
    bpy.ops.object.shade_smooth()
```

Always return to `OBJECT` mode inside a `try / finally` block so a script error never leaves the user stuck in Edit/Pose mode.

## 3. Clean Rigging & Skinning Checklist

1. **Pre-rigging hygiene**:
   - Mesh faces **`-Y`** (Blender front), centered on `X = 0`, resting cleanly on `Z = 0`.
   - Apply Scale and Rotation on mesh & armature (`transform_apply(location=False, rotation=True, scale=True)`).
   - Remove duplicate vertices (`bmesh.ops.remove_doubles`) and stray internal faces so heat weighting succeeds.
   - Model arms in a relaxed **A-pose** (~30–40° down from horizontal) with a **slight natural forward/outward bend at the elbow** (helps IK solvers and skinning crease cleanly).
2. **Building a clean game-ready Armature directly in Python**:
   ```python
   arm_data = bpy.data.armatures.new("CharacterRig")
   rig = bpy.data.objects.new("CharacterRig", arm_data)
   bpy.context.scene.collection.objects.link(rig)
   bpy.context.view_layer.objects.active = rig
   bpy.ops.object.mode_set(mode="EDIT")
   try:
       # Create bones with explicit head/tail & parent links
       ...
   finally:
       bpy.ops.object.mode_set(mode="OBJECT")
   ```
3. **Skinning (`ARMATURE_AUTO`) troubleshooting**:
   - If `"Bone Heat Weighting: failed to find solution"` occurs:
     1. Merge by distance and remove interior/non-manifold faces.
     2. Temporarily scale mesh + armature up `10x`, run `parent_set(type="ARMATURE_AUTO")`, then scale back to `1.0` and apply scale on the armature.
     3. For rigid stylized accessories (headphones, glasses, hats, collars), either assign 100% weight to `head` / `chest` vertex groups or parent them directly to the target bone (`part.parent = rig; part.parent_type = "BONE"; part.parent_bone = "head"`).
4. **Weight & deformation verification**:
   - Run `get_scene_info(fields=["weights"], query="<MeshName>")` to ensure zero unweighted vertices.
   - Pose arms forward into typing posture and inspect elbows/shoulders via `look(mode="angles", target=["<MeshName>"])`, then reset every pose bone:
     ```python
     for pb in rig.pose.bones:
         pb.matrix_basis.identity()
     ```

## 4. Stylized PBR Material Tips

- Keep Base Color values in `[0.03, 0.90]` linear (never pure `0` or `1`) so Three.js ACESFilmic tone mapping preserves highlights and shadows.
- Suggested roughness targets for KeyboardAni's studio lighting:
  - Stylized skin: `Roughness 0.58–0.68`, `Metallic 0.0`, subtle warm subsurface tint (`Subsurface Weight 0.08–0.15` in Blender; note FBX drops subsurface so bake pleasant warm albedo).
  - Hair: `Roughness 0.42–0.55`, slight `Specular IOR Level 0.55`.
  - Fabric / hoodie / shirt: `Roughness 0.72–0.88`, `Metallic 0.0`.
  - Headphones / metal accents: `Roughness 0.22–0.38`, `Metallic 0.35–0.85`.
  - Eyes: glossy `Roughness 0.08–0.18` with bright specular catchlights.
- **FBX material portability**: Three.js `FBXLoader` reads **Principled BSDF base color, roughness, metalness, emissive, and image textures** — it does **NOT** evaluate complex procedural Blender shader trees (Noise/Voronoi/ColorRamp). For FBX export, either use clean solid/vertex-colored Principled materials per material slot OR bake procedural textures to packed PNG images before exporting!
