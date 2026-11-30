---
name: rocketraph-level
description: Draft, design, review, model in headless Blender and integrate a new Rocketraph level end to end — a box-draft rendered as a plan and corner views before any design, design doc with fresh-context review loop, concurrent Blender zone agents, GLB export checks, JSON level + collider/env code, visual checks of every asset and map against in-game captures, reviewed commits. Use when asked to create, build or generate a level for Rocketraph (for example "make a new level", "a level like X", "add an island map").
---

# Rocketraph level pipeline

Build a level the way neon-city was built (draft → design → review → Blender → GLB → JSON → visual loop → review → commit).
Read `references/playbook.md` before starting; it has the exact commands, agent prompts and pitfalls.
Read `references/look-lessons.md` before choosing materials or lights, and `references/design-doc-template.md` before writing the design.

## Phases (do not skip a phase; each ends with a verifiable artifact)

1. **Set up** — work in a git worktree under `worktrees/`, branched from `master` (it has the whole level format).
   Symlink `node_modules`, give the worktree its OWN `rocketraph-rl/target` (never build through a symlink: it
   overwrites the library other worktrees link), copy `assets/` into `.dream-loop/blender/` and
   `.pi/scratch/e2e/` (both gitignored). `make check` must pass; playbook §1 has the recipe.
2. **Scout** — a `scout` subagent maps the level pipeline and mechanics with `file:line` evidence
   (dispatch, schema, builders, floors/skybox, lighting hardcodes, minimap, spawns, server rotation,
   bots, kill planes, speeds, camera). You do not discover by hand.
3. **Draft** — the level's first idea: a first-cut level JSON (colliders, ramps, pads, spawns, floor; no GLBs,
   no look) rendered through `assets/draft_level.py` into a top-down plan and eight corner views. Re-render it
   at every design iteration; the user reacts to the picture, not the ASCII plan. The draft is a scratch
   artifact (gitignored), never committed; the final level JSON comes from the integrate phase.
4. **Design doc** — `.dream-loop/level-design.md` per the template (§2 embeds the rendered draft's plan).
   Every numeric or behavioural claim is traced to code in the doc itself; accepted limitations and
   decisions are explicit sections.
5. **Design review loop** — fresh-context `reviewer` subagents, **one reviewer per iteration** (all lenses
   in one pass), same model family as the parent, `:medium` or `:low` thinking, reports ≤ 600 words.
   Verify each finding against the code yourself before editing; record verdicts in
   `.pi/scratch/review-loop/notes.md`. Stop at PASS; describe legacy bugs precisely (a reviewer will check).
6. **Model** — up to four concurrent `worker` subagents, one per zone, each in its own scratch cwd
   (`.pi/scratch/blender-ws/<zone>/`), bound by `assets/CONVENTIONS.md`; shared helpers `nc_common.py`;
   a look-dev zone builds the engine-like look module and target renders from a blockout.
   Every export passes `glb_inspect.mjs --expect <report>`; every preview set gets a vision check.
7. **Integrate** — GLBs under `public/models/<level>/`, JSON level (hidden colliders, `glb` objects at
   Blender-reported bbox centres, lights, boxes, spawns, env, `arena`, `serverGeometry`), spawn sidecar,
   `index.json`, `rotation.json`; additive code changes only where the design demands them, with tests.
8. **Visual loop (dream-loop)** — headless in-game captures (`assets/shots.mjs` + `assets/vite.nc.config.ts`
   on a free port) compared with the Blender targets by one vision reviewer per check (≤ 7 images per run).
   Tune level-side (materials, emissive intensities, lights, env). Up to 3 iterations, then report to the user.
9. **Code review** — one fresh `reviewer` per pass over the diff until PASS; fix; re-run scoped tests.
10. **Commit** — logical conventional commits, explicit paths (never `git add -A`), signed per repo config;
   ask before committing unsigned. Do not push unless asked.

## Non-negotiables
- Physics is box colliders by default (`visible: false` platforms, rotation zero); visuals are GLB with
  `physics: "none"`. Slopes use `ramp`; a `trimesh` GLB is for a rideable landmark only. Both are client-side
  only (look-lessons, "Multiplayer geometry"): keep the fighting on boxes.
- Every level is checked on the low, medium and high quality tiers, and measured with `tests/perf-measure.spec.ts`.
- GLB placement rule: `buildGlb` recentres by bounding box, so JSON `position` = Blender bbox centre.
- Verify, then trust: reviewers' findings are leads — trace them before changing the design.
- Vision checks are mandatory after every asset change and every map build; a worker's own judgement of a
  render does not count.
- Nothing outside the worktree is modified (other worktrees' dev servers, ports 5173/5175/8181, global config).
