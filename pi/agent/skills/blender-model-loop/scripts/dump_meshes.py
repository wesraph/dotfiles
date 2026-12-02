"""List every mesh of a GLB with its parent node, centre, size and triangles, in glTF/game axes.

    blender --background --python-exit-code 1 --python dump_meshes.py -- --glb <file> [--out <file.tsv>]

Game axes: x right, y up, z towards the tail (the nose is -z). One line per mesh:
name, parent, parent position, centre, size, triangles, materials. A part built at the wrong place
shows as a centre far from its parent node or from its mirror twin (e.g. a wheel's rim at x = 0.14
under a wheel node at x = 0.80). This is the geometry reviewer's evidence next to the renders.
"""
import argparse
import sys

import bpy
from mathutils import Vector


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--glb', required=True)
    parser.add_argument('--out', default=None, help='write the table here instead of stdout')
    return parser.parse_args(argv)


def to_game(v: Vector) -> tuple[float, float, float]:
    """Blender Z-up after the glTF import back to the GLB's Y-up axes."""
    return (v.x, v.z, -v.y)


def fmt(t: tuple[float, float, float]) -> str:
    return '(' + ', '.join(f'{c:+.3f}' for c in t) + ')'


def main() -> None:
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.glb)
    rows = ['name\tparent\tparent_pos\tcentre\tsize\ttris\tmaterials']
    total = 0
    for obj in sorted((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: o.name):
        world = [obj.matrix_world @ v.co for v in obj.data.vertices]
        if not world:
            continue
        lo = Vector(tuple(min(p[i] for p in world) for i in range(3)))
        hi = Vector(tuple(max(p[i] for p in world) for i in range(3)))
        centre = to_game((lo + hi) / 2.0)
        size = tuple(abs(c) for c in to_game(hi - lo))
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        total += tris
        parent = obj.parent
        parent_pos = fmt(to_game(parent.matrix_world.translation)) if parent else '-'
        mats = ','.join(sorted({m.name for m in obj.data.materials if m}))
        rows.append(f'{obj.name}\t{parent.name if parent else "-"}\t{parent_pos}\t{fmt(centre)}\t{fmt(size)}\t{tris}\t{mats}')
    rows.append(f'TOTAL\t{len(rows) - 1} meshes\t\t\t\t{total}\t')
    text = '\n'.join(rows) + '\n'
    if args.out:
        with open(args.out, 'w') as f:
            f.write(text)
        print('DUMPED', len(rows) - 2, 'meshes ->', args.out)
    else:
        sys.stdout.write(text)


if __name__ == '__main__':
    main()
