"""Box-draft renderer: turns a level JSON into a top-down plan and 8 corner views.

This is the level's FIRST idea, before any Blender modelling. Every solid object
(platforms, ramps, pads, mystery boxes) becomes a box at its exact game position
and size; lights become bulbs in their own colours; spawns become markers; the
kill plane becomes a flat lava-ish sheet. GLB objects are skipped (they are
visual-only and carry no size in the JSON) and printed in the summary.

Usage (from the worktree root, Blender 5.3+):
  blender --background --factory-startup -P draft_level.py -- <level.json> <outdir>

Outputs (in <outdir>): plan.png (ortho top-down, north = -z), perspective.png
(a default 3/4 view) and angle_00..07.png (one every 45 deg of azimuth).

Game coordinates (+Y up, north = -Z, 1 unit = 1 m) map to Blender (x, -z, y).
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
if len(argv) != 2:
    print("usage: draft_level.py <level.json> <outdir>", file=sys.stderr)
    sys.exit(2)
level_path, out_dir = argv
os.makedirs(out_dir, exist_ok=True)
with open(level_path) as f:
    level = json.load(f)

# -------------------------------------------------------------- colours

def _lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hex_linear(value):
    h = value.lstrip("#")
    return (_lin(int(h[0:2], 16)), _lin(int(h[2:4], 16)), _lin(int(h[4:6], 16)), 1.0)

# -------------------------------------------------------------- scene

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.image_settings.file_format = "PNG"

# -------------------------------------------------------------- materials

def get_mat(name, base, rough=0.8, metal=0.1, emissive=None, e_strength=1.0):
    mat = bpy.data.materials.new(name)
    node = mat.node_tree.nodes["Principled BSDF"]
    node.inputs["Base Color"].default_value = base
    node.inputs["Roughness"].default_value = rough
    node.inputs["Metallic"].default_value = metal
    if emissive is not None:
        node.inputs["Emission Color"].default_value = emissive
        node.inputs["Emission Strength"].default_value = e_strength
    return mat

MAT_DECK = get_mat("deck", hex_linear("#48536a"), rough=0.85, metal=0.12)
MAT_RAMP = get_mat("ramp", hex_linear("#47536e"), rough=0.7, metal=0.15,
                   emissive=hex_linear("#00ffda"), e_strength=0.55)
MAT_JUMP = get_mat("jumppad", hex_linear("#17281c"), rough=0.5,
                   emissive=hex_linear("#40ff9c"), e_strength=2.2)
MAT_BOOST = get_mat("boostpad", hex_linear("#241a0c"), rough=0.5,
                   emissive=hex_linear("#ffb340"), e_strength=2.2)
MAT_MYSTERY = get_mat("mystery", hex_linear("#241118"), rough=0.4,
                      emissive=hex_linear("#ff5fb0"), e_strength=2.0)
# physics: "none" platforms and ramps are skyline/decor: skipped entirely
MAT_FLOOR = get_mat("floor", hex_linear("#10131c"), rough=1.0,
                    emissive=hex_linear("#ff5a14"), e_strength=0.32)
MAT_SPAWN = get_mat("spawn", hex_linear("#062a33"), emissive=hex_linear("#30e8ff"), e_strength=3.0)
_bulb_mats = {}

def bulb_mat(color_hex):
    if color_hex not in _bulb_mats:
        _bulb_mats[color_hex] = get_mat(f"bulb_{color_hex}", hex_linear("#1a2028"),
                                        emissive=hex_linear(color_hex), e_strength=3.5)
    return _bulb_mats[color_hex]

# -------------------------------------------------------------- placement

# game (x, y, z) -> Blender (x, -z, y), as in the level pipeline
C = Matrix([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]])

def euler_matrix(rx, ry, rz):
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]]
    Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]
    Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]
    R = [[sum(Rz[a][k] * Ry[k][b] for k in range(3)) for b in range(3)] for a in range(3)]
    R = [[sum(R[a][k] * Rx[k][b] for k in range(3)) for b in range(3)] for a in range(3)]
    return R

def game_matrix(pos, rot, size):
    R = euler_matrix(rot.get("x", 0), rot.get("y", 0), rot.get("z", 0))
    S = [size["x"], size["y"], size["z"]]
    W = [[0, 0, 0, pos["x"]], [0, 0, 0, pos["y"]], [0, 0, 0, pos["z"]], [0, 0, 0, 1]]
    for a in range(3):
        for b in range(3):
            W[a][b] = R[a][b] * S[b]
    return C @ Matrix(W)

def box(name, pos, rot, size, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.matrix_world = game_matrix(pos, rot, size)
    obj.data.materials.append(mat)
    return obj

# -------------------------------------------------------------- content

counts = {}
skipped_glbs = []
skipped_decor = []
max_top = 0.0
min_x = min_z = float("inf")
max_x = max_z = float("-inf")

for item in level["objects"]:
    t = item["type"]
    pos = item["position"]
    rot = item.get("rotation", {"x": 0, "y": 0, "z": 0})
    size = item.get("size")

    decor = t in ("platform", "ramp") and item.get("physics") == "none"
    if decor:
        # skyline decoration: visual-only, not the level's layout — skipped in the render
        skipped_decor.append(item["id"])
        counts[t] = counts.get(t, 0) + 1
        continue

    if t == "platform":
        box(item["id"], pos, rot, size, MAT_DECK)
    elif t == "ramp":
        box(item["id"], pos, rot, size, MAT_RAMP)
    elif t in ("jumppad", "boostpad"):
        mat = MAT_JUMP if t == "jumppad" else MAT_BOOST
        box(item["id"], pos, rot, size, mat)
    elif t == "mystery_box":
        box(item["id"], pos, rot, {"x": 1.4, "y": 1.4, "z": 1.4}, MAT_MYSTERY)
        size = {"x": 1.4, "y": 1.4, "z": 1.4}
    elif t == "light":
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.9,
                                              location=(pos["x"], -pos["z"], pos["y"]))
        mesh_obj = bpy.context.active_object
        mesh_obj.name = item["id"]
        mesh_obj.data.materials.append(bulb_mat(item.get("color", "#00ffee")))
        counts[t] = counts.get(t, 0) + 1
        continue
    elif t == "glb":
        skipped_glbs.append(item["id"])
        counts[t] = counts.get(t, 0) + 1
        continue
    else:
        counts[t] = counts.get(t, 0) + 1
        print(f"skipped unhandled object type: {t} ({item.get('id', '?')})", file=sys.stderr)
        continue

    if size:
        min_x = min(min_x, pos["x"] - size["x"] / 2)
        max_x = max(max_x, pos["x"] + size["x"] / 2)
        min_z = min(min_z, pos["z"] - size["z"] / 2)
        max_z = max(max_z, pos["z"] + size["z"] / 2)
        max_top = max(max_top, pos["y"] + size["y"] / 2)
    counts[t] = counts.get(t, 0) + 1

# spawns (initial + respawn points): cyan markers
spawns = level["spawns"]
for i, sp in enumerate([spawns["initialSpawn"]] + spawns["respawnPoints"]):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.9, depth=1.6,
                                        location=(sp["x"], -sp["z"], sp["y"] + 0.8))
    marker = bpy.context.active_object
    marker.name = f"spawn_{i}"
    marker.data.materials.append(MAT_SPAWN)
    counts["spawn"] = counts.get("spawn", 0) + 1

# -------------------------------------------------------------- extents

if max_z == float("-inf"):
    min_x, max_x, min_z, max_z = -20.0, 20.0, -20.0, 20.0
half_x = (max_x - min_x) / 2
half_z = (max_z - min_z) / 2
ccx = (min_x + max_x) / 2
ccz = (min_z + max_z) / 2
content = max(half_x, half_z)
target_y = max(8.0, max_top * 0.7)

# -------------------------------------------------------------- floor

floor_height = -30.0
env = level.get("environment", {})
floor = env.get("floor")
if isinstance(floor, dict) and math.isfinite(floor.get("height", float("nan"))):
    floor_height = floor["height"]

bpy.ops.mesh.primitive_plane_add(size=max(half_x, half_z) * 2.4, location=(ccx, -ccz, floor_height))
ground = bpy.context.active_object
ground.name = "floor"
ground.data.materials.append(MAT_FLOOR)

# ----------------------------------------------------------------- world and lights

scene.world = bpy.data.worlds.new("bg")
try:
    scene.world.color = (0.012, 0.014, 0.030)
except Exception:
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.012, 0.014, 0.030, 1.0)

def _set_light(data, attr, value):
    try:
        setattr(data, attr, value)
    except Exception:
        pass

bpy.ops.object.light_add(type="SUN", location=(60, 60, 120))
sun = bpy.context.active_object
sun.name = "sun"
sun.rotation_euler = (math.radians(55), math.radians(30), math.radians(35))
_set_light(sun.data, "energy", 3.6)
_set_light(sun.data, "strength", 3.6)
_set_light(sun.data, "shadow_soft_size", 1.5)

bpy.ops.object.light_add(type="SUN", location=(-80, -80, 60))
fill = bpy.context.active_object
fill.name = "fill"
fill.rotation_euler = (math.radians(58), math.radians(-140), math.radians(-50))
_set_light(fill.data, "energy", 1.1)
_set_light(fill.data, "strength", 1.1)
_set_light(fill.data, "color", (0.35, 0.45, 0.75))

# ----------------------------------------------------------------- cameras

def make_ortho_cam(name, scale):
    bpy.ops.object.camera_add(location=(ccx, -ccz, max(150.0, content * 1.7)))
    cam = bpy.context.active_object
    cam.name = name
    cam.rotation_euler = (0, 0, 0)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    return cam

def make_persp_cam(name, pos, target):
    bpy.ops.object.camera_add(location=pos)
    cam = bpy.context.active_object
    cam.name = name
    cam.data.type = "PERSP"
    cam.data.lens = 50.0
    direction = Vector(target) - Vector(cam.location)
    cam.rotation_euler = direction.normalized().to_track_quat("-Z", "Y").to_euler()
    return cam

def render_cam(name, filepath, res_x, res_y):
    cam = bpy.data.objects.get(name)
    scene.camera = cam
    scene.render.filepath = os.path.join(out_dir, filepath)
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    bpy.ops.render.render(write_still=True)

# Blender 5.x: ortho_scale is the FULL horizontal coverage in world units, given the
# render aspect. A square plan keeps it simple and shows both extents (padding included).
ortho_cam = make_ortho_cam("top_down", 2 * max(half_x, half_z) * 1.12)
render_cam("top_down", "plan.png", 1400, 1400)

hero_pos = (ccx + content * 1.4, -ccz + content * 1.5, content * 1.25)
make_persp_cam("perspective", hero_pos, (ccx, -ccz, target_y))
render_cam("perspective", "perspective.png", 1600, 900)

# one view per 45 degrees of azimuth, alternating heights
half = max(60.0, content * 0.8)
high = max(85.0, content * 1.08)
distance = max(150.0, content * 1.7)
for i in range(8):
    az = math.radians(i * 45)
    pos = (ccx + distance * math.cos(az), -ccz + distance * math.sin(az), high if i % 2 == 0 else half)
    make_persp_cam(f"angle_{i:02d}", pos, (ccx, -ccz, target_y))
    render_cam(f"angle_{i:02d}", f"angle_{i:02d}.png", 1600, 900)

print(f"COUNTS {json.dumps(counts)}")
print(f"SKIPPED_GLB {json.dumps(skipped_glbs)} (visual-only, no size in the level JSON)")
if skipped_decor:
    head = json.dumps(skipped_decor[:10])
    tail = f" ... +{len(skipped_decor) - 10} more" if len(skipped_decor) > 10 else ""
    print(f"SKIPPED_DECOR {head}{tail} (physics:none, no gameplay role)")
print(f"CONTENT half-extent x={half_x:.1f} z={half_z:.1f}, top y={max_top:.1f}, floor y={floor_height:.1f}")
print(f"RENDERED {os.path.join(out_dir, 'plan.png')} + 9 perspective views")
