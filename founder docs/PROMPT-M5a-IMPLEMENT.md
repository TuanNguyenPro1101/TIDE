Implement `founder docs/BRIEF-M5a.md`, **version 1**, using **luna**. Read the
brief in full before editing; it is the specification and this prompt only
defines how to run the round.

You are already being created in a Codex-managed isolated worktree from the
planning commit. Confirm that with `git status` and do **not** create a nested
worktree. Never commit to `main`, never merge, and never push.

Before editing, read `AGENTS.md`, `packages/db/AGENTS.md`,
`packages/shared/AGENTS.md`, `apps/api/AGENTS.md`, `apps/web/AGENTS.md`, D72 in
`founder docs/ENGINEERING-DECISIONS.md`, `packages/db/ERD.md` section L3, and
sections 2.1, 3 and 7 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

This is M5a, not the generator. It adds the one coordinate M5b needs:
`periodGrain: 'MONTH'` on a quarterly binding means offsets 0/1/2 resolve to
the three month descendants inside that quarter. NULL must preserve the current
same-grain rolling semantics exactly. The implementation crosses the database,
public contract, publisher, resolver, approval write and cell-history read
seams; read every cited source before changing it.

For every fixture, write down the wrong implementation it rejects. The four
watched-red breaks are mandatory. A red that does not happen is a fixture defect
or an inert break, not evidence. Restore every temporary break before committing.

Port 5432 is held by an unrelated container. Do not stop it. Use this worktree's
PostgreSQL on 15432 and export the URL in every shell:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide
```

Use Node 22.18.0 and pnpm 11.18.0. Make small commits on your branch. Ordinary
ambiguity gets a report line:

```text
Ruling: <decision> — <reason> — <cost if wrong>
```

Stop for the brief's stop conditions and report `M5A_OUTCOME=BLOCKED`; do not
expand the approved schema or weaken a threshold. Before handback, run every
gate and cleanup command in the brief directly, then write
`founder docs/REPORT-M5A.md` with the exact acceptance block. Report honestly
what was not run. Never call partly complete work complete.
