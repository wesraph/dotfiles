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

## Roles (subagents; one writer per worktree)

- **worker** (parent model): edits the Blender module, runs build/export/check, renders, commits.
- **reviewer** (parent model, `context: "fresh"`, must be able to view PNGs through the read tool):
  scores the renders. Never show it the worker's description of the work — only the target
  description, the contract summary, the rubric and the images. Keep one review to ≤ 7 images
  (GLM reviewers hit their output cap beyond that).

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
2. **Score**: a fresh reviewer reads every image and returns `SCORE <n>/100` plus itemised
   deductions — image file, region, what is wrong, the fix. A deduction needs proof in the image;
   without it the reviewer writes "needs verification" and deducts nothing.
3. **Fix**: the worker receives only the reviewer's fix list, highest impact first. Re-render,
   then a **fresh** reviewer re-scores (a resumed reviewer has seen the previous round and would
   grade the improvement, not the model).
4. **Stop**: two consecutive fresh reviews ≥ **85** (the owner's done rule; a literal 100 is not reachable with
   fresh reviewers judging renders - scores oscillate ±6 between reviewers) · or 100/100 if it comes · or 6 rounds
   per launch · or two consecutive rounds gaining under 5 points (plateau). Then the worker reports the residual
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

## Scripted loop (one workflow call)

```js workflow
const target = "…";
const brief = `…worker round 1 brief…`;
const scorePrompt = (images) => `…reviewer prompt with ${images}…`;
let worker = await runs.run("model-1", { agent: "worker", task: brief });
let review = await runs.run("score-1", { agent: "reviewer", context: "fresh", task: scorePrompt(worker.output) });
const score = (text) => Number((/SCORE (\d+)\/100/.exec(text) || [, 0])[1]);
for (let round = 2; round <= 6 && score(review.output) < 100; round++) {
  worker = await runs.run(`model-${round}`, { resume: worker.runId, task: `Reviewer findings, fix in this order:\n${review.output}` });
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
