"""Render fixed, identically framed views of a GLB for the model loop.

    blender --background --python-exit-code 1 --python render_views.py -- \
        --glb public/models/parts/rims_steel.glb --out .pi/scratch/model-loop/rims_steel \
        [--prefix rims_steel] [--size 640] [--views front,rear,left,right,threequarter_front,threequarter_rear,top] \
        [--margin 1.15]

Writes <out>/<prefix>_<view>.png and prints one MEASURED line (bounding box in metres and
triangle count) for the reviewer's contract summary. Lighting, world and exposure copy
tools/cars/car_lib.py in the Rocketraph repo so the scores are comparable with the project's
own previews. The GLB is imported as exported (glTF Y-up becomes Blender Z-up): the game's
nose (-z) points to Blender +Y, so 'front' is the camera on +Y looking at the nose.
"""

import argparse
import math
import sys

import bpy
from mathutils import Vector

DEFAULT_VIEWS = 'front,rear,left,right,threequarter_front,threequarter_rear,top'
# view -> (azimuth degrees around Z, 0 = camera on Blender +Y facing the nose; elevation degrees)
VIEW_ANGLES = {
    'front': (10.0, 14.0),
    'rear': (190.0, 16.0),
    'right': (100.0, 12.0),
    'left': (-80.0, 12.0),
    'threequarter_front': (35.0, 22.0),
    'threequarter_rear': (215.0, 22.0),
    'top': (0.0, 80.0),
}
LENS_MM = 42.0
SENSOR_MM = 36.0


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--glb', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--prefix', default=None, help='file prefix; defaults to the GLB file stem')
    parser.add_argument('--size', type=int, default=640, help='square render size in pixels')
    parser.add_argument('--views', default=DEFAULT_VIEWS)
    parser.add_argument('--margin', type=float, default=1.15, help='framing margin around the bounding sphere')
    return parser.parse_args(argv)


def reset_scene(size: int) -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.exposure = 0.45
    try:
        scene.eevee.taa_render_samples = 32
    except AttributeError:
        pass
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value = (0.08, 0.09, 0.115, 1.0)
    background.inputs['Strength'].default_value = 1.0
    return scene


def add_floor(z: float) -> None:
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, 0.0, z))
    floor = bpy.context.active_object
    floor.name = 'Ground'
    floor.scale = (200.0, 200.0, 1.0)
    material = bpy.data.materials.new('FloorMat')
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (0.115, 0.125, 0.155, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.95
    floor.data.materials.append(material)


def import_glb(path: str) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    return [obj for obj in bpy.data.objects if obj not in before]


def measure(objs: list[bpy.types.Object]) -> tuple[Vector, Vector, int]:
    points: list[Vector] = []
    tris = 0
    for obj in objs:
        if obj.type != 'MESH':
            continue
        tris += sum(max(len(poly.vertices) - 2, 0) for poly in obj.data.polygons)
        points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    if not points:
        raise SystemExit(f'no mesh found in the GLB ({path})')
    lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
    hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
    return lo, hi, tris


def aim(obj: bpy.types.Object, target: Vector) -> None:
    direction = (target - obj.location).normalized()
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def add_lights(target: Vector) -> None:
    """Sun key + area fill/rim, the car_lib recipe with the nose on +Y."""
    bpy.ops.object.light_add(type='SUN', location=(4.5, 5.0, 6.0))
    key = bpy.context.active_object
    key.name = 'KeyLight'
    key.data.energy = 1.05
    key.data.color = (1.0, 0.97, 0.92)
    aim(key, target)
    key.data.use_shadow = True
    key.data.shadow_soft_size = 0.6

    bpy.ops.object.light_add(type='AREA', location=(-5.5, 2.5, 4.0))
    fill = bpy.context.active_object
    fill.name = 'FillLight'
    fill.data.shape = 'RECTANGLE'
    fill.data.size = 4.0
    fill.data.size_y = 4.0
    fill.data.energy = 130.0
    fill.data.color = (0.72, 0.83, 1.0)
    aim(fill, target)
    fill.data.use_shadow = False

    bpy.ops.object.light_add(type='AREA', location=(0.0, -6.5, 4.5))
    rim = bpy.context.active_object
    rim.name = 'RimLight'
    rim.data.shape = 'RECTANGLE'
    rim.data.size = 4.0
    rim.data.size_y = 4.0
    rim.data.energy = 150.0
    rim.data.color = (0.6, 0.78, 1.0)
    aim(rim, target)
    rim.data.use_shadow = False


def add_camera() -> bpy.types.Object:
    bpy.ops.object.camera_add(location=(0.0, 0.0, 0.0))
    cam = bpy.context.active_object
    cam.name = 'Camera'
    cam.data.lens = LENS_MM
    cam.data.sensor_width = SENSOR_MM
    bpy.context.scene.camera = cam
    return cam


def place_camera(cam: bpy.types.Object, center: Vector, radius: float, azimuth: float, elevation: float, margin: float) -> None:
    half_fov = math.atan((SENSOR_MM / 2.0) / LENS_MM)
    distance = radius / math.sin(half_fov) * margin
    az = math.radians(azimuth)
    el = math.radians(elevation)
    direction = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = center + direction * distance
    aim(cam, center)


def main() -> None:
    args = parse_args()
    glb = args.glb
    if not glb.lower().endswith('.glb'):
        raise SystemExit('--glb must be a .glb file')
    prefix = args.prefix or glb.rsplit('/', 1)[-1].rsplit('\\', 1)[-1][:-4]
    views = [view.strip() for view in args.views.split(',') if view.strip()]
    unknown = [view for view in views if view not in VIEW_ANGLES]
    if unknown:
        raise SystemExit(f'unknown views {unknown}; choose from {sorted(VIEW_ANGLES)}')

    scene = reset_scene(args.size)
    objs = import_glb(glb)
    lo, hi, tris = measure(objs)
    center = (lo + hi) / 2.0
    radius = max((hi - lo).length / 2.0, 1e-3)
    add_floor(lo.z)
    add_lights(center)
    cam = add_camera()
    size = hi - lo
    print(f'MEASURED bbox {size.x:.3f} x {size.y:.3f} x {size.z:.3f} m (x, y, z), origin-relative min ({lo.x:.3f}, {lo.y:.3f}, {lo.z:.3f}), {tris} triangles')

    scene.render.image_settings.file_format = 'PNG'
    for view in views:
        azimuth, elevation = VIEW_ANGLES[view]
        place_camera(cam, center, radius, azimuth, elevation, args.margin)
        path = f'{args.out.rstrip("/")}/{prefix}_{view}.png'
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print('RENDERED', path)


if __name__ == '__main__':
    main()
