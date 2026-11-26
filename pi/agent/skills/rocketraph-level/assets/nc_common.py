"""Shared helpers for the neon-city Blender build. Blender 5.3, headless only.

Every public helper takes GAME coordinates (Three.js: +Y up, north = -Z, 1 unit = 1 m)
and converts internally: Blender position = (x, -z, y). The glTF exporter with its
default +Y-up setting maps them back, so exported geometry lands on the game coords.
"""
import json
import math
import os

import bmesh
import bpy
from mathutils import Vector

GAME_BG = "#05070f"
VIEW_TRANSFORM_CANDIDATES = ("Khronos PBR Neutral", "Filmic", "AgX", "Standard")


# ---------------------------------------------------------------- coordinates

def g(x, y, z):
    """game (x, y, z) -> Blender Vector"""
    return Vector((float(x), -float(z), float(y)))


def to_game(v):
    """Blender Vector -> game dict"""
    return {"x": round(v.x, 4), "y": round(v.z, 4), "z": round(-v.y, 4)}


def _size(sx, sy, sz):
    """game size (x, y, z) -> Blender size (x, z, y)"""
    return float(sx), float(sz), float(sy)


# ------------------------------------------------------------------- colours

def _lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(value):
    """'#rrggbb' (sRGB, as written in the level JSON) -> linear (r, g, b, 1)."""
    h = value.lstrip("#")
    return (_lin(int(h[0:2], 16)), _lin(int(h[2:4], 16)), _lin(int(h[4:6], 16)), 1.0)


# -------------------------------------------------------------------- scene

def reset_scene():
    """Remove every object and collection (start from --factory-startup and call this)."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def collection(name):
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    return coll


def material(name, color, roughness=0.7, metalness=0.0, emissive=None, emissive_intensity=1.0):
    """PBR material that round-trips to a three.js MeshStandardMaterial through glTF.
    emissive_intensity > 1 exports as KHR_materials_emissive_strength, which three.js
    loads as material.emissiveIntensity - the same semantics as the level JSON."""
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    base = hex_linear(color)
    bsdf.inputs["Base Color"].default_value = base
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    if emissive:
        bsdf.inputs["Emission Color"].default_value = hex_linear(emissive)
        bsdf.inputs["Emission Strength"].default_value = emissive_intensity
    else:
        bsdf.inputs["Emission Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.0
    mat.diffuse_color = base
    return mat


# ----------------------------------------------------------------- geometry

def _obj_from_bm(name, bm, mat, coll, location):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.data.materials.append(mat)
    coll.objects.link(obj)
    return obj


def box(name, center, size, mat, coll):
    """Axis-aligned box. center and size (x, y, z) in GAME coords."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = _size(*size)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    return _obj_from_bm(name, bm, mat, coll, g(*center))


def cone(name, base_center, radius, height, mat, coll, segments=8):
    """Upright cone standing on base_center (GAME coords); apex at base_center.y + height.
    segments=8 matches the engine's ConeGeometry(radius, height, 8)."""
    bm = bmesh.new()
    kwargs = dict(cap_ends=True, cap_tris=False, segments=segments, depth=height)
    try:
        bmesh.ops.create_cone(bm, radius1=radius, radius2=0.0, **kwargs)
    except TypeError:
        bmesh.ops.create_cone(bm, diameter1=radius, diameter2=0.0, **kwargs)
    for v in bm.verts:
        v.co.z += height / 2.0
    return _obj_from_bm(name, bm, mat, coll, g(*base_center))


def bevel(obj, width=0.05, segments=2):
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    return mod


def shade_smooth_sides(obj):
    """Smooth-shade triangles (cone sides), keep quads flat (caps, boxes)."""
    for poly in obj.data.polygons:
        poly.use_smooth = len(poly.vertices) == 3


def _evaluated(objs):
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    out = []
    for obj in objs:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(deps)
        out.append((ev, ev.to_mesh(), ev.matrix_world.copy()))
    return out


def bbox_game(objs):
    """World-space bounding box of the evaluated meshes, in GAME coords."""
    lo = Vector((1e18, 1e18, 1e18))
    hi = Vector((-1e18, -1e18, -1e18))
    for ev, mesh, mw in _evaluated(objs):
        for v in mesh.vertices:
            w = mw @ v.co
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
        ev.to_mesh_clear()
    res = {
        "min": {"x": round(lo.x, 4), "y": round(lo.z, 4), "z": round(-hi.y, 4)},
        "max": {"x": round(hi.x, 4), "y": round(hi.z, 4), "z": round(-lo.y, 4)},
    }
    res["center"] = {k: round((res["min"][k] + res["max"][k]) / 2.0, 4) for k in "xyz"}
    return res


def tri_count(objs):
    total = 0
    for ev, mesh, _ in _evaluated(objs):
        total += sum(len(p.vertices) - 2 for p in mesh.polygons)
        ev.to_mesh_clear()
    return total


def select_only(objs):
    for o in bpy.data.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


# ------------------------------------------------------------------- export

def export_glb(objs, filepath):
    """Export exactly objs (modifiers applied, +Y up, no cameras/lights, no animations)."""
    select_only(objs)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_texcoords=False,
        export_extras=True,
    )
    return os.path.getsize(filepath) if os.path.exists(filepath) else 0


def save_blend(filepath):
    bpy.ops.wm.save_as_mainfile(filepath=filepath, check_existing=False)


def write_json(filepath, data):
    with open(filepath, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)


# ------------------------------------------------------ preview lighting/cams

def sun(name, from_game=(50, 100, 50), to_game=(0, 0, 0), color="#8899ff", energy=3.0, angle_deg=1.0):
    """Sun shining from from_game toward to_game (the game's directional light sits at (50,100,50))."""
    data = bpy.data.lights.new(name, "SUN")
    data.color = hex_linear(color)[:3]
    data.energy = energy
    data.angle = math.radians(angle_deg)
    obj = bpy.data.objects.new(name, data)
    d = g(*to_game) - g(*from_game)
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    obj.location = g(*from_game)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def point_light(name, pos_game, color, energy, cutoff=None):
    data = bpy.data.lights.new(name, "POINT")
    data.color = hex_linear(color)[:3]
    data.energy = energy
    if cutoff is not None:
        data.use_custom_distance = True
        data.cutoff_distance = cutoff
    obj = bpy.data.objects.new(name, data)
    obj.location = g(*pos_game)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def world_flat(bg=GAME_BG, ambient="#223344", ambient_strength=2.0):
    """Camera rays see the flat game background; lighting rays see a soft ambient colour.
    (Preview only - the look-dev pass replaces this with the full engine-like setup.)"""
    world = bpy.data.worlds.get("NC_World") or bpy.data.worlds.new("NC_World")
    bpy.context.scene.world = world
    try:
        world.use_nodes = True
    except AttributeError:
        pass
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    mix = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")
    cam_bg = nt.nodes.new("ShaderNodeBackground")
    amb_bg = nt.nodes.new("ShaderNodeBackground")
    cam_bg.inputs["Color"].default_value = hex_linear(bg)
    cam_bg.inputs["Strength"].default_value = 1.0
    amb_bg.inputs["Color"].default_value = hex_linear(ambient)
    amb_bg.inputs["Strength"].default_value = ambient_strength
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(amb_bg.outputs["Background"], mix.inputs[1])
    nt.links.new(cam_bg.outputs["Background"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return world


def camera(name, pos_game, look_at_game=None, fov_vertical_deg=60.0, kind="PERSP", ortho_scale=None):
    """Camera at pos_game. look_at_game=None means straight down with north (-z) at the top
    of the image. fov_vertical_deg matches three.js PerspectiveCamera.fov (vertical)."""
    data = bpy.data.cameras.new(name)
    data.sensor_fit = "VERTICAL"
    data.angle = math.radians(fov_vertical_deg)
    data.clip_start = 0.1
    data.clip_end = 3000.0
    data.type = kind
    if kind == "ORTHO":
        data.ortho_scale = ortho_scale
    obj = bpy.data.objects.new(name, data)
    obj.location = g(*pos_game)
    if look_at_game is None:
        obj.rotation_euler = (0.0, 0.0, 0.0)
    else:
        d = g(*look_at_game) - g(*pos_game)
        obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def render(filepath, cam, width=1280, height=720, samples=32, view_transform=None):
    """Headless EEVEE render to a PNG."""
    scene = bpy.context.scene
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = samples
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = view_transform or VIEW_TRANSFORM_CANDIDATES[0]
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    return filepath
