# M4b Objective Projection Implementation Plan

> For agentic workers: execute this plan task-by-task. Keep the danger-zone
> changes line-reviewable and stop at any brief/AGENTS/Ask-first boundary.

**Goal:** turn a final approval of a unit objective register into an immutable,
tenant-scoped projection in the seeded `objective` collection, while adding the
ninth required register column, correcting pair validation, refusing register
revisions, and guarding the runtime INSERT grants.

**Architecture:** keep the existing schema and issuance contract unchanged. Seed
the collection, fields, empty `objective` dimension, and ninth indicator. Publish
a fresh v2 workbook/authored document with a 100-row by 9-column band. Share one
calculated register-row reader between submit validation and final-approval
projection. Intern objective members and `(objective, objective_measure)` tuples
through one canonical signature function. Project in the final approval
transaction after recalculation, under a transaction advisory lock, using batched
tenant-scoped reads/writes and append-by-`(code, measure)` conflict detection.

**Constraints:** no migration, no new table or column, no updates/deletes to
record-store rows, no projection from non-final approval or consolidated
submissions, no second tuple-signature implementation, and no changes to
issuance or result-template code. Use Node 22.18.0 and
`DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide` in every
suite shell. The unrelated 5432 container remains untouched.

## Task 1 — seed the objective collection and ninth indicator

1. Add failing exact seed assertions for the eight fields, including
   `OBJ_OWNER` as required `TEXT`/`INPUT_ONLY`/`NONE` with no dimension, the
   empty `objective` dimension, and the nine indicator rows.
2. Run the focused DB test and capture its expected failure.
3. Add unused explicit seed IDs and rows without changing schema or migrations.
4. Run green, then point `level_2` at the wrong dimension and capture
   `M4B_RED_FIELD_PAIRING`; restore it.
5. Run the DB suite and commit only the seed changes and plan.

## Task 2 — publish the nine-column form

1. Extend the publish fixture first with a pre-seeded stale v1 workbook/authored
   store, an exact 100x9 B:J matrix, row 101 coverage, and committed heading/
   indicator literals. Capture both stale-id reds and the heading red by deliberate
   swaps; restore each.
2. Change both stored file IDs to `-v2`, add `OBJ_OWNER` as column C, shift every
   later indicator/heading and all register cell-letter fixtures, and verify real
   materialisation.
3. Commit the publisher and tests separately from later data-layer work.

## Task 3 — canonical tuple signature and interning

1. Add the crossed-pair literal test before implementation: lower-case UUIDs,
   pair-preserving dimension sort, arity, empty set, duplicate dimension
   rejection before lower-casing, and UUID validation. Capture and restore the
   canonicalisation red.
2. Add the exported `tupleSignature` function and the four DB table types to
   `schema.ts` and `DECLARED_RELATIONS`.
3. Add one batched interning operation with tenant/dimension/member checks and
   `ON CONFLICT` behavior. Cover the three single-predicate membership decoys,
   each watched red, and the observed `pg_stat_activity` lock-wait concurrency
   fixture with cleanup in `finally`. Capture `M4B_RED_INTERN_MEMBERSHIP` and
   `M4B_RED_CONCURRENT_INTERN`; restore the canonical operation.
4. Commit the tuple function, schema declarations, repository method, and tests.

## Task 4 — shared row reader and submit validator

1. Extend the real patch-then-submit fixture with two measures for one code,
   exact duplicate `(code, measure)` including its measure param, TCT-only,
   missing-owner, and blank-row controls. Capture pre-fix failures.
2. Extract the calculated-value row reader and implement the corrected
   completeness and pair-duplicate rules. Render changed Vietnamese messages
   with real parameters and capture the focused suite green.
3. Commit validator, shared error contract, i18n, and tests.

## Task 5 — final-approval projection

1. Add a real final-approval fixture with rows 2, 51, and 101, a crossed
   `SHARED` level member in both level columns, exact five-table assertions,
   objective-member reuse, tuple reuse, two units, and no blank-link value row.
2. Implement the projection after server recalculation and before approval
   insertion, in the same transaction, with scope advisory lock, batched
   tenant-scoped reads/inserts, append-by-pair semantics, deterministic full
   conflict names, and no consolidated/non-final projection.
3. Capture wrong-dimension, both tenant-decoy reds and each single-removal
   layer result, key-identity reds, and observed-wait concurrent conflict red.
4. Measure the projection on its own counting connection for one row and 100
   distinct codes; require non-zero, equal counts, and <=12. Stop if the gate
   cannot be met.
5. Add the post-write rollback wrapper and capture both transaction-order reds,
   then restore and commit.

## Task 6 — refuse register revisions

1. Add a final-approved register revision fixture asserting the 409 code,
   unchanged approved/current submission, no successor/event, and unchanged
   projection snapshots. Capture the pre-fix red.
2. In the existing transaction, check the submission bindings for a registration
   indicator before successor creation; keep cash-flow revision behavior green.
3. Add shared/API/i18n error wiring, render the Vietnamese message with real
   params, capture `M4B_RED_REVISION`, and commit.

## Task 7 — runtime INSERT grant guard

1. Add a literal exact five-table INSERT-privilege assertion for `tide_app`.
2. Revoke each table in turn inside the test transaction, capture all five
   `M4B_RED_GRANT` failures, restore, and commit.

## Verification and handoff

Run, with the required Node and `DATABASE_URL`, in order:

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test && pnpm -F web test
pnpm migration-check
tools/agent/stray-processes.sh "$PWD"
docker compose exec -T postgres psql -U tide -d tide -c "select client_addr, count(*) from pg_stat_activity where application_name like 'pgboss%' group by client_addr;"
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Write `founder docs/REPORT-M4B.md` only after the evidence exists. Put the exact
acceptance block first, every watched-red paste and statement count in it, all
rendered Vietnamese messages and `Ruling:` lines next, and the exact words
`what you could not do` last. Use `M4B_OUTCOME=BLOCKED` for any protocol stop or
unfinished task; never claim a partial round as PASS.
