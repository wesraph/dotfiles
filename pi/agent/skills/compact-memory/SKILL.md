---
name: compact-memory
description: >-
  Audit and compact persistent project memory: remove proven superseded entries,
  merge duplicates, and preserve unique preferences, gotchas, unresolved findings
  and recovery facts. Use when explicitly asked to clean, prune or compact memory.
disable-model-invocation: true
---

# Compact memory

Compact persistent memory for the current project, not the conversation context.
Works in any project. No project-specific paths, models or policies are assumed.

## Scope and permission

- `/compact-memory` or `/skill:compact-memory` authorizes conservative cleanup of
  the current project's persistent memory. Honor narrower instructions such as
  "audit only", "keep deployment notes", or a named subset.
- If asked only whether something could be removed, report a proposal first;
  do not apply deletions until approved. Ask when scope or a conflict affecting
  user intent cannot be resolved from evidence.
- Do not touch other projects' memory, session history, source files, settings,
  live systems or Git state. This is not a request to deploy, test application
  behavior, delete backups or remove worktrees.
- Use the available persistent-memory tool for mutations. If none exists, explain
  the limitation and provide a proposal; do not guess a memory-file location.

## 1. Read everything, then back up

1. List entries and read the complete memory, including bodies. Tool output and
   injected context may be truncated: follow the returned file path with bounded
   reads until EOF. If complete access is unavailable, stop at a partial audit;
   never delete unseen content. Empty memory needs no cleanup.
2. Before any mutation, save a complete, timestamped backup plus a small plan
   under the current project's existing scratch convention, otherwise
   `.pi/scratch/compact-memory/<timestamp>/`. Keep backups private (directory
   mode 0700, files 0600 where supported). Do not overwrite an earlier backup or
   commit backups. Do not copy secret values into reports or new entries.
3. Record entry IDs, full original contents and before counts/bytes. Memory IDs
   identify entries, not priorities. Preserve any concurrent additions or edits.

## 2. Classify conservatively

For each entry, choose keep, merge, or remove and record the reason:

- **Keep:** unique user preferences with date/scope; costly operational gotchas;
  evidence-backed invariants; unresolved bugs, missing assertions and optional
  follow-ups; recovery locations, migration caveats and data-loss warnings.
- **Merge:** repeated lessons, overlapping setup advice, or a feature's evolving
  history. Separate the enduring lesson from obsolete ports, counts and statuses.
- **Remove:** exact duplicates, explicitly superseded plans or temporary rules,
  obsolete session narration, and facts already covered by a current authoritative
  source that you actually read. Do not remove merely because an entry is old,
  long, inconvenient, or absent from one search.

Trace chronology AND scope before resolving contradictions. A newer task-local
model choice does not revoke a general preference. Preserve conflicting reports
as dated uncertainty when evidence cannot settle them. Memory never overrides
current system, developer or user instructions.

Do not infer today's branch, deployed build, file existence, active server or
bug status from yesterday's note. A historical issue without later resolution
stays "reported on <date>; recheck before reporting/fixing", not "fixed" or
"still broken". Cleaning memory does not authorize production probes.

## 3. Draft the replacement

- Prefer a few focused entries over a chronology or a giant catch-all entry.
  Keep each entry about one durable subject; no fixed compression target.
- Preserve mechanisms, conditions and exceptions, not just conclusions. Keep
  exact identifiers/paths when they are needed to reproduce or recover.
- Preserve proof boundaries: two single-slot clients are not split-screen proof;
  a passing check is not evidence that an untested branch works.
- Mark old recovery paths as leads requiring re-verification. Never turn a backup
  reference into permission to overwrite newer data.
- Remove or correct unsafe advice, such as blanket Git restores, hiding command
  failures, secret disclosure or stale instructions to skip required checks.
- Remove dangling references to deleted IDs, or replace them with a useful topic
  and the backup/plan mapping. A source-ID list alone is not useful content.
- For a large cleanup, obtain one fresh, read-only review of the proposed change.
  Require concrete lost facts or invented claims, not pressure to shrink more.
  Fix preservation findings before deleting originals.

## 4. Apply without losing information

1. Re-read the affected originals immediately before mutation. If another writer
   changed them since backup, reconcile and update the backup/plan first; do not
   overwrite or delete their work. If safe coordination is unavailable, stop.
2. Add replacement entries first and verify the stored bodies. Record their new
   IDs. Only then remove the specific superseded IDs, sequentially through the
   memory tool. Do not clear the whole store or rewrite its file directly.
3. On failure, stop deletions and inspect actual memory. Reconcile from the
   backup without erasing concurrent work; do not claim atomicity or blindly
   replay changes. A temporary duplicate is safer than losing the only copy.

## 5. Verify and report

Read the final complete memory and check:

- Every planned deletion is gone; every replacement matches its intended body.
- Untouched entries and concurrent work remain intact.
- Unique preferences, unresolved findings, recovery paths, exceptions and proof
  limits survive. No invented current-state claims or dangling live references.
- Entry/byte counts are measured, not estimated. If backend formatting prevents
  a meaningful byte comparison, report entry counts only.

Report briefly: before → after entries and size, main categories removed/merged,
backup location, and anything deliberately left unresolved. State partial work
or unverified preservation plainly. Do not add a new persistent memory entry
about the cleanup itself unless it contains a genuinely reusable new lesson.
