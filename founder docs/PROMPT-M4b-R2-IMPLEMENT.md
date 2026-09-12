Implement `founder docs/BRIEF-M4b-R2.md` version 1 using **terra**. This is the
correction round for M4b handback one, not a fresh implementation. Read the R2
brief in full before changing anything, then read `AGENTS.md`,
`apps/api/AGENTS.md`, `packages/db/AGENTS.md`, D43 and D71 in
`founder docs/ENGINEERING-DECISIONS.md`, `packages/db/ERD.md` §L2b, and
`founder docs/BRIEF-M4b.md` version 3.

Continue the existing worktree `/Users/zik/TIDE-m4b-objective-projection` and
branch `feature/m4b-objective-projection`. The reviewer has committed a failing
regression test and the R2 documents there. Preserve them. Never commit to
`main`, merge, or push.

## What this correction must close

The real approve path currently accepts a local objective collection whose level
field points to a foreign tenant's dimension, then writes the local member filed
under that dimension into `record_value`. Fix the tenant boundary in the existing
metadata statement without exceeding the 12/12 projection statement budget.

The main projection fixture is also wrong-green: it passed when `detail` and
`target_text` were swapped, and passed when the complete level-1 and level-2
member assignments were swapped. Replace count-shaped and unordered assertions
with exact per-business-key field and tuple expectations.

Finally, make the interning wait assertion execute even on the deliberately
broken `23505` path, and repair both demo reset scripts so two consecutive runs
remove the current `v2` immutable objective-register objects.

## Database and runtime

Port 5432 belongs to another project. Do not stop or remove it:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide
eval "$(fnm env)" && fnm use 22.18.0
```

Repeat the Node selection and database export in every shell.

## Working discipline

Work red-green, one task and one commit at a time. For every fixture, name the
wrong implementation it catches and apply that exact mutation once. Restore the
mutation before continuing. In particular:

- foreign field dimensions: all of level 1, 2, and 3, each with a local positive
  control and exact rollback evidence;
- exact values: swap detail/target and then the level-1/level-2 assignments;
- interning: the broken contender must visibly wait before returning `23505`;
- demo reset: the second real run is the proof; a static string check is not.

Do not change the D43 signature, advisory-lock scope, append-by-key rule, revision
refusal, grants, workbook, seed, or Vietnamese messages. Do not add a migration or
raise the statement threshold. Any such need is a stop.

## Before handback

Run every command in the R2 brief, including two consecutive demo starts and the
ordered full gates. Create `founder docs/REPORT-M4B-R2.md`; do not edit
`REPORT-M4B.md` or `UAT.md`. Fill the R2 acceptance block verbatim, record every
Ruling and NOT_RUN, then dispose only this worktree's resources and run
`stray-processes.sh` without a pipe.

Hand back the branch to the CTO. Never merge and never push.
