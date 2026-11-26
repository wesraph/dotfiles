import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import nc_common as nc  # noqa: E402

out = sys.argv[sys.argv.index("--") + 1]
os.makedirs(out, exist_ok=True)

nc.reset_scene()
coll = nc.collection("NC_TEST")
deck = nc.material("test_deck", "#0d1020", 0.55, 0.6)
neon = nc.material("test_neon", "#0a0a14", 0.35, 0.55, emissive="#00ffee", emissive_intensity=3.0)
magenta = nc.material("test_spire", "#ff00cc", 0.3, 0.3, emissive="#ff00cc", emissive_intensity=3.2)
plaza = nc.box("NC_TEST_plaza", (0, 7.4, 0), (64, 1.2, 64), deck, coll)
strip = nc.box("NC_TEST_strip", (0, 8.1, -30.5), (64, 0.15, 2), neon, coll)
spire = nc.cone("NC_TEST_spire", (7, 8, -78), 1.8, 9, magenta, coll)
nc.shade_smooth_sides(spire)
nc.sun("NC_TEST_sun")
nc.world_flat()

objs = [plaza, strip, spire]
bbox = nc.bbox_game(objs)
print("BBOX", bbox)
print("GLB_BYTES", nc.export_glb(objs, os.path.join(out, "test.glb")))
nc.save_blend(os.path.join(out, "test.blend"))
tris = nc.tri_count(objs)
nc.write_json(os.path.join(out, "test_report.json"),
              {"zone": "test", "bbox": bbox, "tris": tris, "objects": [o.name for o in objs]})

gameplay = nc.camera("cam_gameplay", (0, 12, 14), (0, 10, -60), 70)
nc.render(os.path.join(out, "test_gameplay.png"), gameplay, 960, 540, samples=16)
top = nc.camera("cam_top", (0, 160, 0), None, 70, kind="ORTHO", ortho_scale=200)
nc.render(os.path.join(out, "test_top.png"), top, 960, 960, samples=16)
print("SELFTEST_DONE tris", tris)
