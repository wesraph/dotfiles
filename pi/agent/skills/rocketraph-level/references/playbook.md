# Playbook

## 0. Roles and hard rules
- You (the parent) orchestrate, verify artifacts on disk, and apply fixes to the design doc. You never
  review your own work in-session: every review pass is a fresh-context `reviewer`.
- Agent names here are pi's. In Claude Code: `scout` = `Explore`, `worker` / `reviewer` = `general-purpose`
  (a fresh one per review, not a fork), `runs.all` = several Agent calls in one message. The GLM and
  `models.json` notes below apply to pi only. Tell every subagent the worktree's absolute path.
- **One reviewer per iteration** (user rule). Reviewers and workers on the parent's model family; with GLM 5.4
  use `model: "zai-renaud/glm-5.4:medium"` (reviews, workers) or `:low` (vision-only checks), reports ≤ 600
  words, image sets ≤ 7 per run — the model's output cap (~16K tokens) kills a run that reasons too long in
  one turn (symptoms: "Response was truncated", stopReason "length", 30-minute timeouts on broad checklists).
- Vision only works when the model's config declares image input (`"input": ["text", "image"]` in
  `~/.pi/agent/models.json`); otherwise `read` says "Current model does not support images" and the child
  answers CANNOT_SEE_IMAGE. Workers must not judge their own renders; a reviewer reads the PNGs.
- Up to four workers write concurrently only in separate cwds (`.pi/scratch/blender-ws/<zone>/`); the repo
  worktree has one writer at a time.

## 1. Setup
```bash
# from the main checkout
git worktree add worktrees/<level> -b <level> master
cd worktrees/<level>
ln -s /home/raph/sources/rocketraph/node_modules node_modules
make build-sim   # own target (~12 s), not a symlink to the main checkout's
find rocketraph-rl/target/release/build -name '*.rcgu.o' -delete
mkdir -p .dream-loop/blender .pi/scratch/review-loop .pi/scratch/e2e .pi/scratch/blender-ws
cp <skill>/assets/nc_common.py <skill>/assets/nc_selftest.py <skill>/assets/glb_inspect.mjs <skill>/assets/CONVENTIONS.md .dream-loop/blender/
cp <skill>/assets/shots.mjs <skill>/assets/vite.nc.config.ts .pi/scratch/e2e/
blender -b --factory-startup -P .dream-loop/blender/nc_selftest.py -- .dream-loop/out/selftest   # optional sanity
```
The `find` removes a probe object a fresh Rust build leaves behind; with it present `go build` fails with
`disallowed LTO section ".llvmbc" in #cgo LDFLAGS`. Run it again after a clean Rust build.

Validation:
```bash
make check && npx vitest run
gofmt -l <changed .go files> && go vet ./...
go test ./internal/config/ ./internal/game/ ./internal/protocol/
LD_LIBRARY_PATH=$PWD/rocketraph-rl/target/release go test ./internal/room/ ./internal/server/
```
`LD_LIBRARY_PATH` must be absolute: Go runs test binaries from their package directory. `master` is green on
all of the above (2026-11-25), so treat any failure as yours; prove otherwise on a clean `master` worktree,
never with `git stash` (the stash is shared by every worktree).

## 2. Scout (one `scout` subagent)
Ask for `file:line` evidence on: `LevelBuilder` dispatch (`?level=`, `__editor__`, GLB default);
`LevelSchema` types and required fields; `JsonLevelBuilder` (which env fields are honored, what is hardcoded,
auto lights on cones, `buildGlb` recentring, what each object type does with `rotation` and `visible`,
boost pads); `RenderQuality` (per-tier light budget, shadows, bloom); `LevelFloor` (floor types, palette, killY);
`Skybox`; `Minimap`; `Game.ts` spawn/respawn flow; `NetworkHandlers.onLoadLevel`; server rotation, spawns
enrichment, bots, `ProcessCombat`/`StepPhysics`; `CarStats`/`CarController`/`GameConfig` numbers (speeds,
boost, jump impulse, gravity, round duration, camera offset and FOV); shipped `public/levels/*.json`.
Keep the report as an artifact you can re-read.

## 3. Design review loop
Prompt skeleton (fresh context, read-only): repo path, doc path, "read the ENTIRE doc, verify every numeric or
behavioural claim against the code; a finding counts only with proof (doc section + file:line or arithmetic);
Section 'Risks' lists accepted limitations — flag only inaccurate descriptions; check internal consistency of
quantities repeated across sections; output ≤ 600 words: confirmed issues with the exact wrong text,
verified fine, grade PASS/FAIL". Give a prioritised checklist of the 8–10 riskiest claims instead of a broad
lens. Verify each finding yourself (read the cited lines, redo the arithmetic), fix the doc, re-run with one
fresh reviewer. Stop at PASS; expect 6–10 passes on a first design.

## 4. Modeling
- Write `.dream-loop/blender/CONVENTIONS.md` from the template with the level's palette, zones and contracted
  objects (coordinates from the design doc). Zone split that worked: decks / towers+props / scenery / look-dev.
- Launch all zones in ONE workflow (`runs.all`, `async: true`, per-child `cwd`, `worktree: false`,
  `options.timeoutMs` ≥ 2 h). Each worker: reads CONVENTIONS, writes `build_<zone>.py` in its cwd, runs
  `blender -b --factory-startup -P build_<zone>.py -- <cwd>/out`, exports `<zone>.glb` + `<zone>_report.json`
  (bbox per object in game coords), renders three previews, runs `glb_inspect.mjs --expect` (must print MATCH),
  reports ≤ 250 words.
- Look-dev zone: blockout from the doc numbers + `nc_look.py` (engine-like world, lights, floor, fog via mist
  + smoothstep, bloom via glare, ACES, `render_views`) + target renders. Calibrate numerically (image stats),
  never by eye.
- After every zone: verify on disk (`glb_inspect`, sizes), then ONE vision reviewer over the previews (≤ 7
  images per run) with the expected content spelled out; feed concrete fixes back as new small workers.
- Assembly: one worker appends the `NC_<zone>` collections (not lights/cameras) into the blockout scene,
  applies the look, renders the agreed views to `out/assembledN/`.

## 5. Integration checklist
- GLBs → `public/models/<level>/`; JSON `glb` objects: `type: "glb"`, `url`, `physics: "none"`, `scale`
  {1,1,1}, `rotation` zeros, `position` = Blender-reported bbox centre; no colour/emissive overrides.
- Every object needs a unique `id` and `rotation`; `glb` needs `scale`; lights are `type: "light"` +
  `lightType: "point"`; boxes need distinct ids; `"safetyFloors": []`; spawns embedded AND in the sidecar.
- Colliders: `platform` + `physics: "static"` + `visible: false`, geometry exactly as designed, rotation ZERO:
  the client's cuboid (`createFixedBody`) and the server's AABB both ignore it, only the mesh turns.
- Slopes: `ramp` (the client builds a trimesh from the rotated box). `buildRamp` ignores `visible: false`, so a
  ramp is always drawn: colour it to match the deck, and do not model the same slope in the GLB (z-fighting).
- Trimesh GLB: faces must wind outward (Rapier raycasts are one-sided); the desert pyramid shipped inverted once.
  Copy `src/level/pyramid.test.ts` for any new one.
- Boost pads: `boostpad` with `size` (x/z footprint), `color`, `emissive`, `emissiveIntensity`. One horizontal
  impulse of 500 along the car's heading on entry, grounded and moving forward > 3 u/s, 0.35 s cooldown
  (`Game.updateBoostPads`). The pad is directionless and its rotation does not turn the trigger: keep it
  axis-aligned, inside one deck, with the approach making the direction obvious. Not on ramps.
- Lights are spent in JSON order: 3 on low, 6 on medium, unlimited on high (`maxLevelLights`; cones count too).
  Put the lights that matter most first, and never toggle one at runtime.
- Ship a level test next to `src/level/GauntletLevel.test.ts` (colliders, spawns on decks, pads on decks, sidecar).
- Top-level: `arena` (content extents), `"serverGeometry": "json"`, env incl. `shadowBounds` when content
  projects beyond ±100. Add `index.json` and `rotation.json` entries (bots: see playbook §7).
- Verify: parse the JSON, count by type, check positions against the reports, `glb_inspect` on the public copies.

## 6. Visual loop
- Offline captures: `npx vite --config .pi/scratch/e2e/vite.nc.config.ts --port <free> --strictPort --host 127.0.0.1`
  (the config points `/ws` and `/api/rooms` at a dead port so the client keeps the `?level=` level), then
  `node .pi/scratch/e2e/shots.mjs <outDir> http://127.0.0.1:<port> <level> <views.json> [quality]`. `views.json` is
  `[["name", x, y, z, yawRad], ...]`. Quality defaults to `high` and must stay pinned: unpinned, SwiftShader is
  detected as a software GPU and drops to `low` (no bloom, no shadows, 3 lights). Repeat once with `low`.
  Check the server is YOURS before capturing (`curl` the level JSON must return JSON, not HTML).
- Performance: `PERF_LEVEL=/levels/<level>.level.json PERF_URL=... npx playwright test perf-measure` (options in the
  spec header); compare with a shipped level of similar size before claiming the level is fine.
- MP captures: run the server from the branch (`LISTEN_ADDR=:<free> LEVELS_DIR=$PWD/public/levels
  LEVEL_ROTATION_PATH=<scratch rotation> LD_LIBRARY_PATH=$PWD/rocketraph-rl/target/release go run ./cmd/server`) and a
  vite config proxying `/ws` + `/api/rooms` to it.
- One vision reviewer per check: in-game vs Blender on the shared cameras first (it decides tuning), then the
  Blender set. Ask for: validity/exposure, car seated on the deck, HUD/minimap, hue of emissives, A/B
  differences by impact, score /10, ≤ 5 concrete level-side changes. Tune materials, emissive intensities,
  lights and env (JSON) — code changes need the user's approval. Up to 3 iterations, then report.

## 7. Pitfalls
- Ports 5173/5175 and 8181 belong to other worktrees' live servers; always check `ss -ltnp`.
- Running anything linked to the sim (`go test ./internal/room/ ./internal/server/`, `go run ./cmd/server`) needs an
  absolute `LD_LIBRARY_PATH` to `rocketraph-rl/target/release` (it is `librocketraph_sim.so`); building does not.
- The server reads a level file only for spawn fallback unless `serverGeometry` is set; bots are built once
  from the FIRST rotation entry's trimesh and never rebuilt — a level without a trimesh gets either a blind
  bot (appended) or no bot (listed first).
- Editor save used to strip unknown top-level fields; `serverGeometry`/`arena` are preserved since new-level.
- `.pi/` and `.dream-loop/` are gitignored on `master`; still stage by explicit path. Commits are GPG-signed; if
  pinentry times out, ask before `-c commit.gpgsign=false`.
- `JsonLevelBuilder.build` downloads every GLB, then builds synchronously: keep it that way. Everything a level adds
  to the scene goes under `LevelBuilder`'s root. Custom `ShaderMaterial`s include `<tonemapping_fragment>` and
  `<colorspace_fragment>` (the low tier renders straight to the canvas).
- Blender: `bmesh.ops.create_cone` takes `radius1/radius2` (fallback `diameter1/2`); view transforms
  available: Standard, Khronos PBR Neutral, Filmic, AgX (no ACES — emulate in numpy for targets).

## 8. Finish
Review the diff with one fresh `reviewer` per pass until PASS (ask it to run `tsc`, `vitest`, `go vet`, scoped
`go test`, to inject mutants mentally, and to flag anything that must not be committed). Commit in logical
pieces with explicit paths (level-format support / server / level assets), conventional-commit style with a
prose or bullet body, no AI co-author. Report per-pass verdicts, scores, known limitations and follow-ups.
