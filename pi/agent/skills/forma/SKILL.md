---
name: forma
description: Author, modify, inspect, preview and export 3D meshes with the local headless Forma CLI. Use for 3D modeling, game-level geometry, props, CAD, procedural assets, Forma-Pipe sources, GLB exports and model previews; use alongside a project's level skill.
license: GPL-3.0-only; see LICENSE and references/provenance.md
compatibility: Native Forma CLI at ~/.pi/bin/forma or an explicit FORMA executable path; shell access.
---

# Forma — local headless modeling

Use Forma for model authoring and GLB export. Use its software PNG previews by default; do not silently substitute Blender/bpy or set up MCP. Read `references/cli.md` and `references/language-and-formats.md` before unfamiliar operations. This is a local CLI workflow, not an installer. Do not edit profiles, settings or integrations without separate approval.

## Run explicitly

```sh
FORMA="${FORMA:-$HOME/.pi/bin/forma}"
test -x "$FORMA" || { echo "Missing Forma: install the approved CLI or set FORMA=/absolute/path/to/forma" >&2; exit 1; }
"$FORMA" --version
"$FORMA" spec
# Progressive help as needed: "$FORMA" spec --topic curves
"$FORMA" eval --strict --scene --out model.glb --render model.png --view iso --size 1024 model.forma
```

**Always `--strict --scene`**, even for a single part. Never bypass failed invariants with `--no-strict`. Check exit status and `WT=ok NM=0 B=0`, sizes and volumes. Separate named parts export together with `--scene`; without it only the last modified part exports. `_helper` names stay local. Keep independently placed parts separate: `add()` is actual CSG, not a cheap assembly or draw-call optimization. Model small prototypes first, then export the full scene and inspect it.

## Coordinates, transforms, units, materials

- Forma is right-handed **Z-up**. Default units are metres; declare `units("m")` for games. GLB converts Forma `(x,y,z)` → game/glTF `(x,z,-y)` automatically. For a Y-up game author in Forma `(game.x,-game.z,game.y)`; dimensions `(sx,sz,sy)`. Avoid a second axis conversion on export.
- `rot` takes **degrees**; trig takes **radians**. Build at origin → rotate → move. `at=` centers primitives; `z0=` sets their lower Z extent, not their center. Rotating after placement also rotates the placement around the origin.
- Do NOT merely reorder mixed Euler triples: Forma's combined rotation is `Rz*Ry*Rx`, while Three.js XYZ is `Rx*Ry*Rz`. For game XYZ radians `(rx,ry,rz)`, a locally axis-mapped mesh uses `rot(0,-degrees(rz),0) | rot(0,0,degrees(ry)) | rot(degrees(rx),0,0)` before translation. Verify an asymmetric landmark and world-space corners, not only overall bounds.
- `mat("name", color=(r,g,b), metallic=..., roughness=..., emissive=(r,g,b), emissive_strength=...)` uses display **sRGB** values 0..1; GLB converts to linear. Do not pre-linearize albedo. `alpha` enables blending; `transmission` and emission use glTF extensions. Verify appearance in the target renderer: studio previews are not Three.js lighting/bloom/ACES simulations.
- Scene export may deduplicate even ordinary named parts into shared meshes with node TRS and hierarchy. Derive bounds from **decoded vertices transformed by full matrixWorld** (or the target loader with precise vertex bounds), not accessor min/max plus translation. Do not demand identity node rotations/scales or treat an origin as a hinge. Shared materials/mesh references do not guarantee runtime batching. Target loaders may use conservative transformed-local-AABB centering instead of precise vertices: in Rocketraph current `buildGlb` uses non-precise `Box3.setFromObject(model)`. Restore that loader center in JSON placement and report it separately from exact surface bounds; the two can differ on rotated non-box meshes.
- Use positive-volume details, cutters that extend beyond the target, and overlapping joins rather than coplanar boolean seams. Fix thin/degenerate geometry instead of disabling strictness.
- PNG views are fixed, auto-framed orthographic `top`, `iso`, `front`, `back`, `left`, `right`, or `quad`, not a configurable gameplay chase camera. Use actual in-game captures for camera clearance, visual approval and measured performance.
- `text3d` is a block font; supported ASCII letters/digits/spaces and `- . _ :` only (not `!`). Model unsupported glyphs with Forma primitives, or agree on supported text.

## Small verified example

Run from the project root; keep all smoke-test artifacts in project-local scratch.

```sh
mkdir -p .pi/scratch/forma-skill-check
cat > .pi/scratch/forma-skill-check/example.forma <<'EOF'
units("m")
base = box(4, 3, 0.5, z0=0) | mat("navy", color=(0.12,0.22,0.35), roughness=0.7)
pin = cyl(0.3, 1, z0=0.5) | mat("gold", color=(0.85,0.65,0.25), metallic=0.5)
EOF
"${FORMA:-$HOME/.pi/bin/forma}" eval --strict --scene \
  --out .pi/scratch/forma-skill-check/example.glb \
  --render .pi/scratch/forma-skill-check/example.png --view iso \
  .pi/scratch/forma-skill-check/example.forma
```

Expected: two named parts, each `WT=ok NM=0 B=0`, nonempty GLB/PNG. Verified locally against v0.4.6; see `references/provenance.md` for exact revision and binary hash. No claimed asset quality or game performance follows from this smoke test.
