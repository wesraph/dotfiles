# Provenance

Upstream: https://github.com/wrong-nebula/forma
Revision: `48d3a9879a6b3662c47b7647edee0e91d1ef3d6c` (workspace v0.4.6).
Pinned source: https://github.com/wrong-nebula/forma/tree/48d3a9879a6b3662c47b7647edee0e91d1ef3d6c

`cli.md` and `language-and-formats.md` are unmodified copies of upstream
`docs/reference/cli.md` and `docs/reference/language-and-formats.md`.
`../LICENSE` is upstream's GPL v3 license text. Attribution: wrong-nebula/forma
contributors; original notices are preserved. The local `../SKILL.md` is an
adapted CLI-only guide, replacing the upstream integration/install instructions
and performance/size claims, with project-axis and export-validation guidance.
Modification date: 2026-12-07. This adapted guide and the copied references are
provided under GPL-3.0-only with no warranty; see `../LICENSE`.

Read during adaptation: upstream `SKILL.md`, `AGENTS.md`, `docs/agent-setup.md`,
and the two copied references, plus relevant implementation for transform order
(`forma-core/src/math.rs`) and fixed PNG views (`forma-core/src/render.rs`).

Local binary (installed separately from this skill): `/home/raph/.pi/bin/forma`.
Build: native release, `cargo build --release --locked -p forma-cli`.
SHA256: `bc8662ba352642b7314d5c78ae0b7cafea7f746cc1446913ccde52b7c1dcb6f8`.
Observed version: `forma 0.4.6`; actual size approximately 3.8 MiB, not an upstream
size promise. No MCP binary/configuration, shell profiles or PATH were changed.

Validation: parent strict flange smoke produced WT=ok NM=0 B=0 g=5, section
loops=6, planes=6, cylinders=5, GLB/PNG/SVG and direct GLB inspection. The local
guide's two-part example is also exercised during installation. Studio previews
are software-rendered references, not proof of target-game appearance or speed.
