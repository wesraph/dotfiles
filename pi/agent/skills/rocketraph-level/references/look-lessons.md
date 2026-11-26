# Engine look lessons (three.js r170, ACESFilmic, UnrealBloomPass)

Facts that decided the neon-city look; check them against the code before relying on them elsewhere.

## Brightness
- The renderer uses `ACESFilmicToneMapping`, exposure 1.0 unless the level sets `environment.toneMappingExposure`,
  and sRGB output. At exposure 1.0 a surface's displayed value is
  roughly `sRGB(ACES(albedo × irradiance))`; albedo dominates. A deck colour below ~1.5 % reflectance
  (e.g. `#0d1020`) renders black under any ambient. Deck albedos need ≥ ~2 % linear reflectance to read at all
  (`#2a3450` ≈ 2–8 % → 11–18 % display grey). Raise albedo, not ambient, when a deck is too dark.
- Ambient (`ambientColor`/`ambientIntensity`), fog, background, directional colour/intensity, bloom and
  `shadowBounds` are env-driven in `JsonLevelBuilder`; the directional position (50,100,50), hemisphere colours
  (`#87ceeb` / `#362d1b` / 0.4), shadow `near`/`far` (1/300) and `normalBias` (0.3) are hardcoded.
- Quality tiers (`RenderQuality.ts`) change the look: low has no bloom, no shadows, Lambert materials and 3 level
  lights; medium has half-size bloom, a 2048 shadow map and 6 lights. A level must read without bloom: never let
  an edge, a hazard or a pad depend on glow alone.
- The shadow camera's horizontal axis is `(px − pz)/√2`; a level whose content projects beyond the
  half-extent loses shadows there (neon-city needed `shadowBounds: 120` for corners at view-x ±104.7).

## Neon / emissive
- UnrealBloomPass thresholds on linear HDR luminance (Rec. 709 weights on the emissive result; tone mapping is
  skipped for render targets). With threshold 0.65 an emissive colour needs `intensity ≥ 0.65 / luma(colour)`:
  cyan `#00ffee` (luma 0.78) blooms from ~0.85, magenta `#ff00cc` (luma 0.26) from ~2.6.
- ACES desaturates bright saturated colours toward white: cyan above ~1.6 reads white-cored in-engine even
  when a Blender emulation shows it coloured. Keep cyan ≈ 1.1–1.3, magenta rims ≈ 4.0, spires ≈ 2.8 for a
  "neon that keeps its hue" look. Balance hues by luma, not by intensity.
- `KHR_materials_emissive_strength` in the GLB becomes `emissiveIntensity` in three.js; Blender emission
  strength > 1 exports it automatically. Without the extension the strength is baked into `emissiveFactor`
  (≤ 1) — fine for dim accents.

## Fog, floors, sky
- Linear fog is `smoothstep(fogNear, fogFar, depth)`: 88 u at 45/300 ≈ 7 %, 175 u ≈ 52 %. Subtle at gameplay
  range; do not expect it to hide the level edge.
- Floor types: `none`, `sea`, `lava`, `void`, `sand`. Lava and sea are self-lit `ShaderMaterial`s: no shadows, bright
  to the horizon. The lava's hot spots wash to cream through ACES — a property of the shader, not of the level.
- Sea only: `tint`, `deep`/`mid`/`surface`/`foam` palette (sRGB hex), and `fog: true` to blend into the scene fog.
  `rebuildFloor` does not pass the fog on, so a quality-tier change drops the haze: keep the horizon acceptable
  without it.
- Skyboxes: `none`/`color` use env background; `space` sets fog and background from the env fog values; `sunny`
  overwrites only the background; `lagoon` is an aqua dome whose horizon is hardcoded to the `#2c6e7e` fog colour.
  Check `Skybox.ts` before choosing.
- Kill plane: `fallKillY = floor.height − 2` on the client only; the server keeps `FallThresholdY = −30`.

## Camera (for target renders)
- Third-person offset (0, 4, 10), look-ahead (0, 1, −5), base FOV 70 vertical (boost 90). Blender cameras
  with `sensor_fit = VERTICAL` and `angle = fov` match. Car origin rests ≈ 0.66 above a deck (varies by car).
- Blender 5.3 headless: only EEVEE is available; the compositor is a node group on `scene.compositing_node_group`
  (RLayers with `use_pass_mist`, Glare via input sockets, `NodeGroupOutput` with a `NodeSocketColor`).

## Multiplayer geometry on the server
- Projectiles and grounding are tested against the level's static platforms only when the level sets
  `"serverGeometry": "json"` (added for neon-city); otherwise the server assumes Platform2. Any new level
  must set it, or MP ranged combat breaks outside the Platform2 shape.
- The server reads ONLY `platform` objects with `physics: "static"`, as axis-aligned boxes
  (`enrichGeometry` in `internal/config/levels.go`). Ramps and trimesh GLBs do not exist for it: server
  projectiles fly through them, and cars on them do not count as grounded. Put any cover that must stop shots
  on a platform, and list each ramp/trimesh as an accepted limitation in the design doc.
