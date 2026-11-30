# Design doc template (`.dream-loop/level-design.md`)

Title: `<Level> — Level Design (vX — post review passes 1-N)`. Update the version after every review pass.

1. **World scale & arena** — content extents (what the minimap `arena` uses), deck heights, speeds and
   crossing times from `CarStats`/`CarController`, round duration, kill plane (`floor.height − 2`).
2. **Layout at a glance** — the draft's rendered plan (`.dream-loop/draft/out/plan.png`, from the draft phase)
   is the layout figure: one picture, the whole level, framed to the gameplay geometry. The ASCII plan (north = −z)
   below stays the verifiable textual form — every number in it must match the draft exactly. Then every contracted
   object with centre, size, spans and top height. State which objects are colliders, which are visuals.
3. **Materials & colors** — table: colour, roughness, metalness, emissive, intensity, collider. The neon /
   accent discipline in one sentence. Bloom-threshold arithmetic for every emissive colour (see look-lessons).
4. **Lighting & atmosphere** — a boxed note on what the builder hardcodes vs. what the env JSON drives;
   skybox, fog (with smoothstep numbers for real sightlines), ambient, directional (incl. the shadow-frustum
   check), hemisphere, every point light with position/intensity/distance and a total, bloom settings.
5. **Environment block** — the exact JSON, plus notes on enum values and lowercase weapon ids.
6. **Physics & kill plane** — colliders list, ramps / trimesh / boost pads (each with its server-side limitation),
   visual-only list, floor behaviour (undulation, what is fogged).
7. **Spawns & respawns** — offline vs multiplayer flow traced to code (who reads what, when), the respawn
   list with a pairwise spread check, rotation/bot consequences, killer-avoidance stance.
8. **Mystery boxes** — positions with distances to every respawn (at rest AND along the fall path; pickup
   radius from `MysteryBox.ts`), cooldown/reset behaviour per mode.
9. **Gameplay flow & pacing** — zones, what each zone is for, symmetry statements that are literally true,
   engagement estimates labelled as aims.
10. **Minimap & HUD** — the `arena` values and their pixel size at the minimap scale, canvas sizes.
11. **Build plan** — assets (GLB contract, placement rule, budget), level file contents (authoring rules the
    schema forces), registration files, every code change as an additive item with its file and site, tests.
12. **Acceptance criteria** — each one testable as written; include the visual checks on every quality tier, the
    perf-measure comparison and the MP criteria.
13. **Risks / non-goals** — every known limitation with its mechanism, decisions taken (and by whom),
    what v1 deliberately does not do.
14. **Object inventory** — every entry with coordinates; totals that add up (visual / lights / boxes).

## Honesty checklist (reviewers will test these)
- No number without a source: geometry from your own arithmetic, behaviour from `file:line`.
- Descriptions of *existing* bugs are exact (when, where, how far) — imprecision reads as a new finding.
- Accepted limitations are listed as decisions, not hidden; decisions name the decider.
- Quantities repeated in several sections agree (light count, extents, positions, intensities, counts).
