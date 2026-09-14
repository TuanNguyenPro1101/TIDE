Implement `founder docs/BRIEF-M5b.md`, **version 1**, from its planning commit.
Read the brief in full before editing; it is the specification and this prompt
only controls execution.

Work in the supplied isolated worktree on branch
`codex/m5b-objective-result-generator`. Never commit to `main`, never merge, and
never push.

Before starting, read `AGENTS.md`, `MEMORY.md`, every package `AGENTS.md` named
by the brief, D72/D73, and the specified sections of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`. Confirm every source citation
against HEAD. Stop if a citation, the planning SHA, or the branch is wrong.

This round is not a pure document helper. It is complete only when a parent
approver can use the existing template editor to generate and publish from an
approved annual register, then the existing issuance route with `entityId`
creates exactly one UNIT dossier. The result must survive XLSX/PDF export from a
QUARTER submission. Do not report PASS for backend-only work or a component test
without the browser witness.

The dangerous parts are narrow and mandatory:

- `packages/db/src/seed.ts`: exactly five qualitative result indicators;
- `apps/api/src/data/objective-result.repository.ts`: tenant-scoped approved
  source read;
- `apps/api/src/data/issuance.repository.ts`: optional one-entity arm, with the
  existing no-target arm unchanged.

Use TDD and record every watched red literally. For every fixture, name the
wrong implementation it rejects. In particular: exact tuple mapping rather than
binding count; DRAFT-with-record rather than an empty negative; two entities
with distinguishable values; one-target issuance beside the old all-target
control; quarterly occupied headers beside the monthly injection control.

Port 5432 belongs to unrelated `ptsc-postgres`. Use a unique Compose project on
15432 and do not stop or reuse any existing container. Use Node 22.18.0 and pnpm
11.18.0.

After the last edit run every gate in the brief, perform the real-browser flow,
write `founder docs/REPORT-M5B.md`, and end it with the exact machine block—no
extra keys. Commit all implementation and report changes on the named branch.
Run cleanup and the direct stray-process check. If Git prevents a required
branch or commit, the outcome is BLOCKED; never call uncommitted work PASS.
