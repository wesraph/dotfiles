---
name: blender-model-loop
description: Model a game asset in Blender (headless, scripted), render fixed views, have a fresh-context vision reviewer score the renders against a rubric, and improve the model round by round until a reviewer gives it 100/100 or the loop's bound is reached. Use for Rocketraph car parts, chassis, level props, or any GLB that must look right and not merely pass checks ("model the rims", "make the new chassis look good", "improve the spoiler until it scores 100").
---

# Blender model loop

A model is done when a reviewer who has only seen its renders gives it 100/100 — not when the
worker says so, and not when the mechanical checks pass (those are a gate, not the goal).

## Inputs

- **Target**: what to model (id, kind), its **contract** (file name, origin, axes, scale,
  attachment, mesh naming, poly budget, the check command) and the **reference intent**
  (silhouette, proportions, style, what it must read as at game distance).
- For Rocketraph garage parts read `references/rocketraph-parts.md` first; it has the contract,
  the attach points, the palette and the commands.

## Roles (fresh agents; one writer per worktree)

- **worker** (parent model, **fresh every round**): edits the Blender module, runs build/export/check,
  renders. It gets only the brief, the contract, the current module, `notes.md` and the round's
  review reports — never the previous worker's transcript (long contexts degenerate: a model
  looped on one thought for 40k tokens and quit mid-loop).
- **reviewers** (parent model, `context: "fresh"`, must be able to view PNGs through the read tool):
  three per round, in parallel, each with a lens — silhouette & proportions, features & detail,
  geometry & finish. Never show them the worker's description of the work — only the brief, the
  rubric, the images, the mesh table and the notes' rejected findings. Keep one review to ≤ 7
  images (GLM reviewers hit their output cap beyond that).
- **planner** (fresh, read-only): only when the loop stops progressing (see Stop).
- Every agent runs on the **model under test**: never let one pick another model.

## Grading rules (from review-loop)

1. **Identity first.** Every reviewer starts with `IDENTITY: yes|no — <reason>`: from the side and
   front views only, does the whole shape instantly read as the target's identity (`IDENTITY` in the
   target file, else the brief's)? A "no" caps that reviewer's score at 70, and its structural fix is
   the worker's first job. (A generic rubric let a boxy-cabbed "Baja bug" score 96 on silhouette
   while the side read as a pickup.)
2. **Proven deductions only, and the score is computed.** One line per defect:
   `DEDUCT <points> | <criterion> | <image, region> | <proof> | <fix>`; a placement claim's proof is
   the mesh's row in the mesh table (`scripts/dump_meshes.py`). The score is 100 minus the sum of the
   DEDUCT points (then the identity cap) — a number the reviewer writes is ignored, so the grade
   traces to its findings (a declared score swung 94 → 85 on the same model). Without proof it is a
   `NEEDS` line: no points, and the worker never acts on it.
3. **NEEDS lines are resolved, not carried.** The next round's geometry reviewer gets the last
   round's NEEDS items and must turn each into a proven DEDUCT or a `DROPPED <item> | why` line.
4. **Pass rule: median ≥ PASS and no reviewer under PASS − 5**, two consecutive rounds. (The lowest
   of three noisy scores, twice, is out of reach above ~90 even for a good model.) A reviewer whose
   report has no `IDENTITY` line is re-run fresh; it is never counted as clean.
5. **A planner's plan is binding.** The planner ends with `MUST_CHANGE: <mesh names>`; the next
   worker gets the plan alone (no fix lists, which pull it back to tuning numbers), and if the next
   mesh table shows none of those meshes changed, a fresh worker gets the plan again before the
   round is reviewed.
6. **`notes.md` is the loop's only memory**, rewritten (never appended) by each worker, ≤ 800
   words, three sections: `## Open`, `## Rejected` (finding + why), `## Tried`. Reviewers get only
   the Rejected section; nothing ever tells a reviewer where to look.
7. **The gate is ground truth.** Build/export/check must pass before a round is reviewed; a
   failing gate goes back to a fresh worker without spending a review, and overrides any grade.

## Procedure

0. **Gates before any round**: the contract check passes (`--step check`, names, poly budget) and
   the fit check passes on every body (`tools/cars/fit_check.py`, see the reference: seat, clip,
   rim centring, ground, size). A failed gate is fixed by the worker without spending a review
   round. The fit check's `--render` views (one per body) are the "worn" images the reviewer
   sees first.
1. **Round**: worker builds → exports → renders the **standard views** with the **same cameras,
   lighting and framing every round** (`scripts/render_views.py`; a "worn on the car" render or
   in-game capture when the target attaches to a car). It reports the image paths and a one-line
   diff of what changed.
2. **Score**: three fresh reviewers (one per lens) read every image and the mesh table and each
   return the `IDENTITY` verdict and `DEDUCT` / `NEEDS` / `DROPPED` lines under the grading rules
   above; the driver computes each score and the round's median and lowest.
3. **Fix**: a **fresh** worker receives the brief, `notes.md` and the three reports, fixes the
   proven deductions highest impact first, rewrites `notes.md`. Re-render, then **fresh**
   reviewers re-score (a resumed reviewer has seen the previous round and would grade the
   improvement, not the model).
4. **Stop**: two consecutive passing rounds at **85** (rule 4 above; the owner's done rule; a literal 100 is not reachable with
   fresh reviewers judging renders - scores oscillate ±6 between reviewers) · or 100/100 if it comes · or 6 rounds
   per launch · **no progress**: two consecutive rounds gaining under 5 points → a fresh planner reads the notes,
   scores and reports and proposes a genuinely different approach for the next worker; still no progress after it →
   stop and report the blocker. Then the worker reports the residual
   deductions verbatim; a plateaued part continues with a fresh worker in a new launch. **The fit check is a second
   gate**: `tools/cars/fit_check.py --strict` green on every body (and `tests/parts-fit.spec.ts` strict in game) — a
   part is done only when both hold.

## Rubric (100)

| Criterion | Points | What a deduction looks like |
|---|---|---|
| Contract & fit | 30 | wrong origin/axis/scale vs the contract summary; floats off or clips into its attachment; asymmetric where it must not be; z-fighting with the stock mesh |
| Silhouette & readability | 20 | unrecognisable at game distance or at the smallest scale it is rendered at (a Wasp rim is 0.25 m); muddy outline; details that vanish |
| Proportions | 20 | off against the reference intent or the body's proportions: oversized, stubby, too thin, wrong stance |
| Style match | 15 | shading or palette that breaks with the bodies (flat shading, trim #232730 / metal #b8bec8 family); alien edge treatment |
| Finish | 15 | inverted or degenerate faces, stray vertices, intersecting sub-meshes, shading artefacts, inconsistent bevels, visible seams |

Deduct in whole points per criterion, cite the image and region, and name the fix.

## Reviewer prompt (copy, fill the angle brackets)

```
Score a 3D model from its renders only. Target: <one-paragraph description + reference intent>.
Contract summary: <origin, axes, scale, attachment, poly budget, what it must read as>.
Images (view each with the read tool before writing anything): <paths, ≤ 7>.
Rubric: <the table above>.
For each criterion: points awarded, then every deduction as "image, region, problem, fix".
Deduct only what you can see; write "needs verification" otherwise. If you cannot view an
image, say so and do not score that criterion. End with exactly one line "SCORE <n>/100"
followed by the fix list ordered by points regained. ≤ 400 words.
```

## Worker prompt (copy)

```
Round <n> for <target>. Contract: <file + section>. Reviewer findings, fix in this order:
<list, verbatim>. Edit <module>, run <build/export/check commands>, render with
<scripts/render_views.py command or the project's render step>, make sure every check passes,
commit. Report in ≤ 250 words: commits, check output lines, image paths, what changed per finding.
```

## Scripted loop (fresh processes, no extension) — preferred

`scripts/loop.sh <target.env>` runs the whole procedure with every worker, reviewer and planner a
fresh `pi -p` process pinned to one model (`--no-extensions`, so no agent can delegate to another
model). Use it whenever the model under test must do all the work, and for any model that degrades
over long sessions. The target file (bash, sourced from the repo root) sets `NAME`, `MODEL`,
`THINKING`, `BRIEF`, `MODULE`, `ALLOWED`, `GLB`, `GATE`, optional `INIT_PROMPT` (round-0 worker
when the module does not exist yet), `IDENTITY` (what it must read as), `PASS` (85), `MAX_ROUNDS` (6),
`COMMIT` (0/1), `OUT`; see the
script's header. Each round renders the 7 standard views with `render_views.py` and the mesh table
with `dump_meshes.py`. Outputs under `OUT`: `round-<n>/{silhouette,detail,geometry,worker}.md`,
renders, `meshes.tsv`, `notes.md`, `scores.tsv`, `loop.log`. Exit 0 = done, 1 = gate or render
failure, 2 = stuck after the planner. Run it in the background; it takes hours on a local model.

## Scripted loop (one workflow call, pi-subagents)

```js workflow
const target = "…";
const brief = `…worker round 1 brief…`;
const scorePrompt = (images) => `…reviewer prompt with ${images}…`;
let worker = await runs.run("model-1", { agent: "worker", task: brief });
let review = await runs.run("score-1", { agent: "reviewer", context: "fresh", task: scorePrompt(worker.output) });
const score = (text) => Number((/SCORE (\d+)\/100/.exec(text) || [, 0])[1]);
for (let round = 2; round <= 6 && score(review.output) < 100; round++) {
  worker = await runs.run(`model-${round}`, { agent: "worker", context: "fresh", task: `${brief}\nRead notes.md. Reviewer findings, fix the proven ones in this order:\n${review.output}` });
  review = await runs.run(`score-${round}`, { agent: "reviewer", context: "fresh", task: scorePrompt(worker.output) });
}
return review.output;
```

`worker.output` must end with the image paths of the round; the parent builds the reviewer prompt
from them. Stop early when the score gains stay under 5 for two rounds.

## Rendering standard

`scripts/render_views.py --glb <file> --out <dir> [--prefix <id>] [--size 640] [--views …]`
renders front, rear, left, right, both three-quarters and top at 640 px with the project's own
lighting (sun key 1.05 warm, cool area fill 130, rim 150, exposure 0.45, dark floor, background
0.08/0.09/0.115) so scores stay comparable across rounds and with `tools/cars` previews. It
prints the bounding box and triangle count — paste that line into the reviewer prompt as the
contract summary's measured values. Run it with
`blender --background --python-exit-code 1 --python <skill>/scripts/render_views.py -- …`.

## Output

GLB in place, renders under `.pi/scratch/`, one commit per round, and a final report: the last
score, round count, residual deductions (verbatim), image paths, check output lines.
