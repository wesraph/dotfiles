# Rocketraph garage parts — modeling contract

Read with `docs/design/garage.md` §9 (merge contract) and the docstring of `tools/cars/parts.py`.
Everything here is what a part GLB must satisfy to be worn in game; the check script enforces the
measurable parts, the reviewer judges the rest.

## Where things live

- `tools/cars/parts.py` — `--step build|export|check|render [--parts all|<id>,…]`: the part modules
  (`build_<id>(m)` functions), the stage, the checks and the preview renders. `specs.py` is the
  registry (bodies and parts). `car_lib.py` has the helpers (`add_box`, `add_wedge`, `add_cyl`,
  `add_rod`, `add_torus`, `add_cone`, `in_group`, `make_mat`, `flat_true`) and the scene recipe.
  `export_glb.py` exports with the bodies' yaw (`ROT_Y180`). `check_glb.py` validates the bodies.
- Outputs: `public/models/parts/<id>.glb`; body kits `bodyKit_<id>_<chassis>.glb`.
- `make cars` runs bodies then parts with `--python-exit-code 1` (no `build-sim` dependency).
  Blender 5.3 at `/usr/bin/blender`, headless, EEVEE only:
  `blender --background --python-exit-code 1 --python tools/cars/parts.py -- --step check`.
- Catalogue: `src/garage/catalogue.json` (parts, levels, rarity); the Go server embeds a
  byte-identical copy at `internal/garage/catalogue.json` — `cp` it after any change. Tests:
  `npx vitest run src/garage tests/garage-model.test.ts tests/garage-screen.test.ts` and
  `LD_LIBRARY_PATH=rocketraph-rl/target/release go test ./internal/garage/`.
- In game: `tests/parts-glb.spec.ts` (headless Playwright; chromium at
  `~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome` with
  `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader`; pick a free Vite port,
  5215–5219 are free at the time of writing).

## Coordinates and origins

- Parts are authored in **game space**: x right, y up, nose towards −z. `car_lib._game_loc` maps
  game (x, y, z) → Blender (−x, z, y), so at authoring time the nose is towards Blender −Y and a
  **Blender pitch is the negative of a game pitch** about x (see the Wasp fin and spoilers).
  The exporter applies the bodies' yaw so the GLB itself sits in game axes.
- **Rims**: origin at the wheel centre, outer radius **1.0 ± 0.02** (the game fits it into the
  stock rim's box, not the wheel radius), axle along game x (`AXLE = (0, π/2, 0)` for a cylinder).
  One wheel only. The game hides the stock `metal` and `accent` wheel meshes and swaps yours in;
  tyres stay.
- **Spoilers / toppers**: origin at the **base** (everything y ≥ 0), parented to the body's
  `attach_spoiler` / `attach_topper` empty. Rear edge of a blade higher than its front edge
  (a positive Blender pitch raises the rear edge, stock spoilers use 0.10–0.12).
- **Body kits**: body origin, authored **in place** from the body's own `SPEC['kit']` anchors
  (splitter, diffuser, skirts); each plate's top within 3 cm below to 5 cm above the hull bottom
  and overlapping the body face; symmetric in x within 2 cm. Authored per chassis (3 variants).
- Wheel radius per chassis: Interceptor **0.30**, Bruiser **0.38**, Wasp **0.25** — a rim detail
  smaller than ~0.05 vanishes on the Wasp.
- Attach points (game space): Interceptor spoiler (0, 0.59, 1.80), topper (0, 0.84, 0.05);
  Bruiser spoiler (0, 0.72, 2.02), topper (0, 1.12, −0.42); Wasp spoiler (0, 0.50, 1.50),
  topper (0, 0.75, 0.05). The Bruiser ships an empty `part_spoiler_stock` (no stock spoiler).
- Hitboxes never change: a kit may extend past the collider, a spoiler may not dip into the deck.

## Mesh names = tint roles

The game classifies every mesh by name to pick its material: `Rim_*` / `Spoke_*` → metal,
`Stripe*` / `Hub_*` → accent (the car's accent colour), `Tire_*` → tyre (never for parts),
everything else → trim (dark). Materials from `parts.py`'s `m` dict: `m['rim']`, `m['hubAccent']`,
`m['spoilerDark']`, `m['darkMetal']`, `m['accent']`. Every mesh goes under the `export` group.

## Fit check

`tools/cars/fit_check.py` wears every part on every body the way `CarGLB.applyGeometry` does and
measures each pair in game space — the merge gate for every part, and the source of the "worn"
renders the reviewer sees:

```
blender --background --python-exit-code 1 --python tools/cars/fit_check.py -- --render   # all parts x all bodies
blender --background --python-exit-code 1 --python tools/cars/fit_check.py -- --parts <id> --cars <body> --strict
```

Rules (metres): **seat** — a spoiler/topper's lowest point within 0.03 of the attach height, x-symmetric
within 0.02; **clip** — no triangle overlap with the body's visible meshes except the attach contact
patch (both triangles within 0.04 of the attach height) for spoilers/toppers, and for kits the hull
underside (body triangle within 0.05 of the hull bottom) or the skirt band (kit triangle within 0.08 of
the skirt height); **rim** — concentric (box centre within 0.01), outer radius = wheel radius within
0.02 and never above ×1.02, inside the tyre sidewalls and reaching the outer one (a rim modelled at
the wheel centre sits inside the solid stock tyre and never shows), no tyre overlap; **ground** —
nothing below the tyres' bottom (−0.02); **size** — spoilers/toppers inside 2.2 × 0.8 × 0.9, kits
inside the body box + 0.35. Output: `OK|FAIL|MISSING <part> <body>` per pair, a summary, exit 1 on
FAIL (and on MISSING with `--strict`). `--glb-dir <dir>` admits crafted cases. Surface overlap cannot
see a mesh fully inside the body; read the renders for that. In game, `tests/parts-fit.spec.ts` checks
the placements (parent, hidden stock groups, rim scale and centring, seat height, kit extent) with
`PARTS_FIT_STRICT=1` for the gate.

## Style and budget

Flat shading on every mesh (`car_lib.flat_true`); palette family trim ≈ #232730, metal ≈ #b8bec8;
low-poly with deliberate edges like the bodies. Budget: ≤ 600 triangles per rim/spoiler/topper,
≤ 400 per kit variant (current placeholders: 36–292).

## The catalogue today

| Level | Part | Kind | Level | Part | Kind |
|---|---|---|---|---|---|
| 5 | rims_steel | rim | 22 | rims_turbofan | rim |
| 8 | spoiler_wing | spoiler | 30 | rims_wire | rim (new, no GLB yet) |
| 9 | topper_antenna | topper | 31 | spoiler_ducktail | spoiler (new) |
| 14 | rims_slick | rim | 32 | topper_flag | topper (new) |
| 19 | spoiler_rudder | spoiler | 33 | bodyKit_rally ×3 | kit (new) |
| 20 | topper_cone | topper | 34 | rims_split | rim (new) |
| 21 | bodyKit_gt ×3 | kit | 35 | spoiler_tallboy | spoiler (new) |
| | | | 36 | topper_beacon | topper (new) |

A new part needs: a `build_<id>` in `parts.py` registered in `specs.py`, the GLB(s), a catalogue
entry (`id`, `slot`, `name`, `unlockLevel`, `modifiers` inside `SLOT_STATS` of its slot, `model`),
the Go copy re-sync, and green catalogue tests (dense unlock levels 2..N with `maxLevel` > N).

## Reference intent per part (for the reviewer)

- rims_steel: plain stamped-steel wheel, three fat spokes, small hub — the "stock upgrade".
- rims_slick: flat disc with a shallow dish, slick-tyre racing look.
- rims_turbofan: turbo-fan cover with radial vanes, slightly convex.
- rims_wire: thin wire spokes (≥ 8), tiny hub — classic wire wheel.
- rims_split: two-piece rim with a visible join line and bolts.
- spoiler_wing: two uprights and a wide blade with end plates — a real wing.
- spoiler_rudder: a single small vertical fin.
- spoiler_ducktail: a low, wide lip that kicks up at the rear edge.
- spoiler_tallboy: tall uprights, high blade, swan-neck profile.
- topper_antenna: thin mast with a tiny flag or ball.
- topper_cone: striped traffic cone on a base.
- topper_flag: pole with a waving flag (rigid, flat-shaded).
- topper_beacon: small light bar / beacon with an emissive-looking lens.
- bodyKit_gt: front splitter with fences, rear diffuser with fins, side skirts with a stripe.
- bodyKit_rally: chunky mud flaps, a skid plate, roof-edge-ish trim — off-road flavour.
