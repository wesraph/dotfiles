#!/usr/bin/env bash
# The model loop as a script: every worker and every reviewer is a fresh `pi -p` process pinned to one model.
#
#     loop.sh <target.env>
#
# The target file is bash, sourced from the repo root (the current directory):
#   NAME=sandhog                         id, used for the output folder and the render prefix
#   MODEL=llamacpp/qwen3.8-27b           pi model of every worker, reviewer and planner
#   THINKING=high                        pi thinking level (default high)
#   BRIEF="docs/x-contract.md docs/x-spec.md"   what to build (contract + intent), read by everyone
#   MODULE=tools/cars/sandhog.py         the code the workers edit
#   ALLOWED="tools/cars/sandhog.py …"    the only files a worker may change
#   GLB=public/models/Sandhog.glb        the asset the gate exports and the reviewers see
#   GATE="cmd && cmd"                    build + export + checks; must exit 0 (ground truth, overrides any grade)
#   INIT_PROMPT=docs/x-prompt.md         round-0 worker task (builds the first version); omit when MODULE exists
#   IDENTITY="a Baja-bug dune buggy: …"  what it must instantly read as from the side and the front (default: the brief's)
#   PASS=85  MAX_ROUNDS=6  COMMIT=0      done = two consecutive passing rounds; commit each round if 1
#   OUT=.pi/scratch/model-loop/$NAME     reports, renders, notes.md, scores.tsv, logs
#
# Round: gate (a failing gate goes back to a fresh worker, no review spent) -> render the 7 standard views +
# mesh dump -> three fresh read-only reviewers in parallel (silhouette & proportions, features & detail,
# geometry & finish). Each answers the identity question first and lists DEDUCT lines with proof; the driver
# computes each score (100 - proven deductions, capped at IDENTITY_CAP when the identity check fails) and
# passes a round when the median >= PASS and no reviewer < PASS - PASS_SLACK. A fresh worker gets the brief,
# notes.md and the reports, fixes proven deductions, rewrites notes.md. The geometry reviewer of the next round
# proves or drops every "NEEDS" item of the last one. No progress for two rounds -> a fresh planner writes a
# plan with MUST_CHANGE meshes; the next worker gets the plan alone, and a round whose mesh table shows none of
# them changed gets the plan again before it is reviewed. No progress after the plan -> stop.
set -uo pipefail

target=${1:?usage: loop.sh <target.env>}
# shellcheck source=/dev/null
source "$target"
: "${NAME:?}" "${MODEL:?}" "${BRIEF:?}" "${MODULE:?}" "${ALLOWED:?}" "${GLB:?}" "${GATE:?}"
THINKING=${THINKING:-high}
PASS=${PASS:-85}
MAX_ROUNDS=${MAX_ROUNDS:-6}
COMMIT=${COMMIT:-0}
OUT=${OUT:-.pi/scratch/model-loop/$NAME}
IDENTITY=${IDENTITY:-what the brief says it is}
IDENTITY_CAP=70
PASS_SLACK=5
PROGRESS_MIN=5
GATE_TRIES=3
LENSES=(silhouette detail geometry)
SKILL=$(cd "$(dirname "$0")/.." && pwd)
BLENDER=(blender --background --python-exit-code 1 --python)
PI=(pi -p --model "$MODEL" --thinking "$THINKING" --no-extensions --no-skills --no-mcp --no-session)
mkdir -p "$OUT"
NOTES=$OUT/notes.md
SCORES=$OUT/scores.tsv
[[ -f $NOTES ]] || printf '## Open\n\n## Rejected\n\n## Tried\n' > "$NOTES"
[[ -f $SCORES ]] || printf 'round\tsilhouette\tdetail\tgeometry\tmedian\tlowest\tpass\n' > "$SCORES"

log() { echo "[loop $(date +%H:%M:%S)] $*" | tee -a "$OUT/loop.log"; }

# a fresh agent; an empty answer (a turn that ended without acting) is retried once
agent() {
  local out=$1; shift
  for attempt in 1 2; do
    "${PI[@]}" "$@" > "$out" 2> "$out.err"
    [[ -s $out ]] && return 0
    log "empty answer from $(basename "$out") (attempt $attempt)"
  done
  return 1
}

WORKER_RULES="Brief: $BRIEF. You may change only: $ALLOWED. Do not commit. Every command you run from the repo root.
Before finishing, the gate must pass: $GATE
then look at the renders you need (build/preview renders of the project, or rerun the gate's render step)."

gate() {
  local tries=0
  while ! bash -c "$GATE" > "$OUT/gate.log" 2>&1; do
    tries=$((tries + 1))
    if (( tries > GATE_TRIES )); then log "gate still failing after $GATE_TRIES fixes"; return 1; fi
    log "gate failed, fresh worker fixes it ($tries/$GATE_TRIES)"
    agent "$OUT/gatefix-$tries.md" "Fix the failing gate of $NAME ($MODULE). $WORKER_RULES
Gate output (tail):
$(tail -n 40 "$OUT/gate.log")
Make the smallest change that makes the gate pass without degrading the model. End with one line: what you changed." || true
  done
}

render() {
  local dir=$1
  mkdir -p "$dir"
  "${BLENDER[@]}" "$SKILL/scripts/render_views.py" -- --glb "$GLB" --out "$dir" --prefix "$NAME" > "$dir/render.log" 2>&1 &&
    "${BLENDER[@]}" "$SKILL/scripts/dump_meshes.py" -- --glb "$GLB" --out "$dir/meshes.tsv" > "$dir/dump.log" 2>&1
}

rejected() { awk '/^## Rejected/{on=1; next} /^## /{on=0} on' "$NOTES"; }

RUBRIC="| Criterion | Points |
|---|---|
| Contract & fit (brief's layout, axes, attachment, nothing floating or clipping, symmetric where it must be) | 30 |
| Silhouette & readability (reads as the brief's intent at game distance, clean outline) | 20 |
| Proportions (against the brief and its reference intent) | 20 |
| Style match (shading and palette of the project's other assets) | 15 |
| Finish (no inverted/degenerate faces, stray parts, intersecting sub-meshes, artefacts) | 15 |"

declare -A LENS=(
  [silhouette]="Look hardest at the silhouette, proportions and stance from every view: does it instantly read as what the brief describes?"
  [detail]="Look hardest at the brief's required features one by one (readable in the renders / present but unreadable / missing) and at the craft and style of the details."
  [geometry]="Look hardest at geometry and finish: parts floating, misplaced, buried, intersecting, mis-scaled, asymmetric. Use the mesh table: a part whose centre is far from its parent node or its mirror twin is misplaced."
)

review() {
  local dir=$1 lens=$2 open=${3:-} images=() f
  for f in "$dir/${NAME}"_*.png; do images+=("@$f"); done
  agent "$dir/$lens.md" --tools read,bash "${images[@]}" "Score a 3D model from its renders only. Do not create or modify any file.
Brief (read it): $BRIEF. The attached images are its standard views ($(basename -a "$dir/${NAME}"_*.png | tr '\n' ' ')).
Mesh table (read it): $dir/meshes.tsv — game axes, x right, y up, the nose at -z. $(grep -m1 MEASURED "$dir/render.log")
${LENS[$lens]}
FIRST, the identity check: looking only at the side and front views, does it instantly read as $IDENTITY?
Judge the whole shape (body, cabin, roofline, stance), not the details. A 'no' caps your score at $IDENTITY_CAP and its
structural fix must be your first deduction.
Rubric (100):
$RUBRIC
Proof rule: a deduction counts only with proof — the image and region where it shows, plus for any placement claim the
mesh name and its row of the table. Without proof it is a NEEDS line and deducts nothing.
Already rejected (do not report again unless the renders now show it): $(rejected | tr '\n' ' ')
${open:+Open items from the last round — for EACH one, either prove it (a DEDUCT line with its proof) or write
'DROPPED <item> | <why it is not a defect>': $open}
Your score is computed from your lines: 100 minus the sum of your DEDUCT points, capped at $IDENTITY_CAP on an identity
'no'; a number you write yourself is ignored. Output exactly these lines, ≤ 500 words, nothing else:
IDENTITY: yes|no — <what the side and front views read as, and why>
DEDUCT <points> | <criterion> | <image, region> | <proof: what is visible; the mesh row for a placement claim> | <fix>
(one DEDUCT line per defect, the most points first; points are whole numbers within the criterion's total)
NEEDS <item> | <what would prove it>
DROPPED <item> | <why>"
}

# computed: 100 - proven deductions, capped when the identity check fails; nothing for a report without an IDENTITY line
score_of() {
  local f=$1 sum s
  grep -qE '^IDENTITY:' "$f" 2>/dev/null || return 0
  sum=$(grep -oE '^DEDUCT +[0-9]+' "$f" | awk '{s += $2} END {print s + 0}')
  s=$((100 - sum)); (( s < 0 )) && s=0
  if grep -qiE '^IDENTITY: *no' "$f" && (( s > IDENTITY_CAP )); then s=$IDENTITY_CAP; fi
  echo "$s"
}

# the NEEDS lines of a round, handed to the next round's geometry reviewer
open_items() { cat "$1"/{silhouette,detail,geometry}.md 2>/dev/null | grep -E '^NEEDS ' | sed 's/^NEEDS //' | tr '\n' ';'; }

# whether the plan's MUST_CHANGE meshes differ between two mesh tables (a plan without the line counts as done)
plan_done() {
  local before=$1 after=$2 plan=$3 names n
  names=$(grep -m1 -E '^MUST_CHANGE:' "$plan" | cut -d: -f2- | tr ',' ' ')
  [[ -z ${names// /} ]] && return 0
  for n in $names; do
    [[ "$(awk -F'\t' -v n="$n" '$1 == n' "$before")" != "$(awk -F'\t' -v n="$n" '$1 == n' "$after")" ]] && return 0
  done
  return 1
}

worker_round() {
  local r=$1 dir=$2
  agent "$dir/worker.md" "Round $r worker for $NAME. $WORKER_RULES
Read $NOTES (the loop's memory) and the three review reports: $dir/silhouette.md $dir/detail.md $dir/geometry.md
(renders: $dir/${NAME}_*.png, mesh table $dir/meshes.tsv). Each report starts with an IDENTITY verdict: an identity
'no' is the most important defect, fix its structural cause before anything else.
Fix every DEDUCT line, the most points first. Never act on NEEDS lines. A deduction that is wrong (no proof in the
image, or it contradicts the brief) is rejected: give the reason in the notes.
Then rewrite $NOTES (≤ 800 words, rewritten, never appended) with exactly three sections: '## Open' (defects still
there), '## Rejected' (finding + why it is wrong), '## Tried' (approaches and what they did). Never write where a
reviewer should look. End with ≤ 200 words: what you changed for each deduction."
}

# a round after the planner: the plan alone, binding
worker_plan() {
  local r=$1 plan=$2 again=${3:-}
  agent "$(dirname "$plan")/worker-plan$again.md" "Round $r worker for $NAME. $WORKER_RULES
The loop stopped improving, so this round you carry out a planner's plan instead of fixing review findings.
Read $NOTES and the plan $plan. Carry out EVERY step of the plan, in order, as a rebuild: do not tune the old
geometry's numbers instead. The plan's MUST_CHANGE meshes must come out different (rebuilt, replaced or new).
${again:+Your previous attempt left every MUST_CHANGE mesh unchanged in the mesh table: this time rebuild them.}
Then rewrite $NOTES (≤ 800 words, rewritten, never appended: '## Open', '## Rejected', '## Tried', with this plan in
Tried). End with ≤ 200 words: what you did for each step of the plan."
}

if [[ ! -f $MODULE ]]; then
  : "${INIT_PROMPT:?MODULE does not exist and no INIT_PROMPT}"
  log "round 0: fresh worker builds the first version"
  agent "$OUT/round-0.md" "$(cat "$INIT_PROMPT")" || { log "round-0 worker gave no answer"; exit 1; }
fi

best_streak=0; stalls=0; planned=""; prev=-1; plan=""; open=""
for (( r = 1; r <= MAX_ROUNDS; r++ )); do
  dir=$OUT/round-$r
  gate || exit 1
  render "$dir" || { log "render failed, see $dir"; exit 1; }
  if [[ -n $plan ]]; then
    if ! plan_done "$(dirname "$plan")/meshes.tsv" "$dir/meshes.tsv" "$plan"; then
      log "round $r: the plan's MUST_CHANGE meshes are unchanged, fresh worker carries out the plan again"
      worker_plan "$r" "$plan" -again || log "plan worker gave no answer twice"
      gate || exit 1
      render "$dir" || { log "render failed, see $dir"; exit 1; }
      plan_done "$(dirname "$plan")/meshes.tsv" "$dir/meshes.tsv" "$plan" || log "round $r: the plan is still not carried out"
    fi
    plan=""
  fi
  log "round $r: three fresh reviewers"
  for lens in "${LENSES[@]}"; do
    if [[ $lens == geometry ]]; then review "$dir" "$lens" "$open" & else review "$dir" "$lens" & fi
  done
  wait
  for lens in "${LENSES[@]}"; do
    [[ -n $(score_of "$dir/$lens.md") ]] || { log "no IDENTITY line from $lens, fresh reviewer again"; review "$dir" "$lens" "$open"; }
  done
  grades=(); for lens in "${LENSES[@]}"; do grades+=("$(score_of "$dir/$lens.md")"); done
  for g in "${grades[@]}"; do [[ -n $g ]] || { log "a reviewer gave no valid report twice: round $r not graded"; exit 1; }; done
  mapfile -t sorted < <(printf '%s\n' "${grades[@]}" | sort -n)
  low=${sorted[0]}; grade=${sorted[1]}
  passed=0; (( grade >= PASS && low >= PASS - PASS_SLACK )) && passed=1
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$r" "${grades[@]}" "$grade" "$low" "$passed" >> "$SCORES"
  log "round $r: ${LENSES[*]} = ${grades[*]} -> median $grade, lowest $low, pass $passed; identity: $(grep -ohiE '^IDENTITY: *(yes|no)' "$dir"/{silhouette,detail,geometry}.md | awk '{print $2}' | tr '\n' ' ')"
  open=$(open_items "$dir")
  (( COMMIT )) && git add -A -- $ALLOWED && git -c commit.gpgsign=false commit -qm "model-loop($NAME): round $r, grade $grade" || true

  if (( passed )); then best_streak=$((best_streak + 1)); else best_streak=0; fi
  (( best_streak >= 2 )) && { log "done: two consecutive passing rounds (median >= $PASS, none under $((PASS - PASS_SLACK)))"; exit 0; }
  if (( prev >= 0 && grade - prev < PROGRESS_MIN )); then stalls=$((stalls + 1)); else stalls=0; fi
  prev=$grade
  if (( stalls >= 2 )); then
    if [[ -n $planned ]]; then log "stuck: no progress after the planner's approach"; exit 2; fi
    log "no progress for two rounds: fresh planner"
    agent "$dir/planner.md" --tools read,bash "The model loop on $NAME is stuck: the last rounds' fixes did not raise its grade.
Read the brief ($BRIEF), $MODULE, $NOTES, $SCORES, the reports in $OUT/round-*/ and the mesh table $dir/meshes.tsv.
Do not create or modify any file. It must instantly read as $IDENTITY; weigh the reviewers' IDENTITY verdicts first.
The current approach keeps failing: propose a genuinely different approach (structure, construction, what to rebuild
from scratch), as concrete steps a worker can follow. ≤ 400 words. The last line must be exactly:
MUST_CHANGE: <the mesh names, as in the mesh table, that the plan rebuilds or replaces, space-separated>" && plan=$dir/planner.md
    planned=1; stalls=0
  fi
  (( r == MAX_ROUNDS )) && { log "stopped: $MAX_ROUNDS rounds"; break; }
  if [[ -n $plan ]]; then
    worker_plan "$r" "$plan" || log "round $r plan worker gave no answer twice"
  else
    worker_round "$r" "$dir" || log "round $r worker gave no answer twice"
  fi
done
gate || exit 1
