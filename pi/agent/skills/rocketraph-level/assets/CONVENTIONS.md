# <LEVEL> — Blender build conventions (binding for every zone agent)

## Toolchain
- Blender 5.3 at `/usr/bin/blender`, **headless only**: `blender -b --factory-startup -P <script.py> -- <args>`.
  Engine: `BLENDER_EEVEE` (the only one available). No GUI.
- Shared helpers (read-only, import them — do not copy or edit): `<WORKTREE>/.dream-loop/blender/nc_common.py`
  (`sys.path.insert(0, "<that folder>")` then `import nc_common as nc`).
- GLB inspector (orientation/scale check): `node <WORKTREE>/.dream-loop/blender/glb_inspect.mjs <zone>.glb --expect <zone>_report.json`
- Design document (read-only): `<WORKTREE>/.dream-loop/level-design.md`

## Workspace
- Your cwd is your own scratch directory. Create `<cwd>/out/` and write EVERYTHING there. Never write anywhere else.
- No git commands, no edits to game code, no network.

## Coordinates (critical)
- Every helper takes GAME coordinates: +Y up, +X east, **north = −Z**, 1 unit = 1 m.
  `nc.box(name, center, size, mat, coll)` — center and size (x, y, z).
  `nc.cone(name, base_center, radius, height, mat, coll)` — base_center on the surface; apex = base_center.y + height.
- Do not rotate contracted objects. If you rotate anything else, set `obj.rotation_euler` and list it in the report.

## Contract vs freedom
- MUST match the design document within 0.01 u: every drivable footprint and top height, slab footprints and
  heights, strip centre lines and lengths, prop positions and sizes. Cars drive on invisible JSON colliders built
  from these numbers — any deviation makes cars float or sink.
- Free to add geometry-level detail that stays outside the contracted volumes or is flush within 0.05 u:
  edge bevels, underside skirts below deck bottoms, panel seams, props inside their footprints, trims.
- Nothing ≥ 0.1 u tall on a drivable surface unless the design document lists it (it would have no collider).
- A GLB the design marks `trimesh` must have every face wound outward; the suspension rays only hit front faces.
- Budget: ≤ 150k triangles and ≤ 3 MB per zone GLB.

## Materials
- Only through `nc.material(name, color, roughness, metalness, emissive=None, emissive_intensity=1.0)`.
- Palette: [FILL FROM THE DESIGN DOC §3 — one line per material with colour, roughness, metalness, emissive,
  intensity]. Keep the doc's accent discipline: [e.g. "two accent hues, never a third"].
- Emissive intensities must respect the engine's bloom threshold (design doc §3/§4): a colour only blooms
  when `intensity × luma(colour) ≥ threshold`; ACES whitens saturated emissives above ~1.6.
- No textures, no image maps, no vertex colours (they do not round-trip to the engine).

## Naming
- One root collection per zone: `NC_<zone>`. Object names `NC_<zone>_<role>_<n>`. Roles are stable identifiers the
  assembler relies on.

## Deliverables (in `<cwd>/out/`)
- `<zone>.blend` (`nc.save_blend`), `<zone>.glb` (`nc.export_glb(objects, path)` — mesh objects only).
- `<zone>_report.json` (`nc.write_json`): `{"zone", "objects": [{"name", "role", "bbox"}], "bbox", "tris",
  "glb_bytes", "deviations": []}` — every bbox from `nc.bbox_game`.
- Previews (`nc.render`, 1280×720, 32 samples, camera fov 70 vertical = game FOV): `<zone>_top.png` (ortho
  top-down, north up), `<zone>_gameplay.png` (perspective from the main deck area at eye height looking at the
  zone), `<zone>_closeup.png` (3/4 view of the most detailed asset from ~25 u). Lighting for previews:
  `nc.sun()` + `nc.world_flat()` (+ `nc.point_light` for zones that own lights). A separate look-dev pass does
  the real lighting.

## Self-check before you finish (all must pass)
1. Script runs from scratch with exit 0.
2. Report bboxes of contracted objects equal the document (print a diff table; tolerance 0.01).
3. `glb_inspect.mjs <zone>.glb --expect <zone>_report.json` prints MATCH, `rotated=0` (or explained).
4. Tri count ≤ 150k, GLB ≤ 3 MB.
5. The three previews exist and are > 50 KB each.
6. Final message ≤ 250 words: what you built, bbox table, tri count, GLB size, preview paths, deviations.

## You cannot judge images
Do not claim how a render looks unless your read tool actually delivered the image to you. A separate reviewer
checks every preview; its verdict is what counts.
