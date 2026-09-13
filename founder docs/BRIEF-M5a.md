# BRIEF-M5a — cross-grain period coordinates inside a submission period

**Version 1.** Implementation round. Target model: **luna**.

Packages: `packages/db` (**danger zone**), `packages/shared`,
`apps/api/src/binding/`, `apps/api/src/data/` (**danger zone**), and the API tests
that prove the complete publish/read/write seam.

Rules that bind: D10, D15, D44, **D72**, root rules #2, #5 and #6, the database
package's Ask-first rule, and the fixture rules in `AGENTS.md`: prove the arm,
make every decoy distinguishable, derive expectations independently, and name
the wrong implementation each fixture rejects.

## Revision

**v1.** This brief was measured against parent commit **`8b53fef`** on local `main`.
The commit that adds this brief, D72 and the ERD amendment is necessarily one
commit later. Start from that planning commit and record its exact SHA in the
report. The founder approved this design split and the new nullable column on
2026-09-13; `packages/db/ERD.md` and D72 are the required pre-migration approval.

Read `AGENTS.md`, `packages/db/AGENTS.md`, `packages/shared/AGENTS.md`,
`apps/api/AGENTS.md`, `apps/web/AGENTS.md`, D72, `packages/db/ERD.md` section
L3, and sections 2.1, 3 and 7 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` before editing.

## Why this round exists

The result form is quarterly (`SPEC...md:220-223`) while its result and status
bands are monthly (`:239-250`). The current resolver cannot express that.
`period-coordinate.ts:5-20` orders periods separately by grain and
`:60-96` always joins a binding to the submission period's own grain. On a Q1
submission, offsets `[0,1,2]` therefore mean Q1/Q2/Q3, not January/February/March.

M5 is split rather than allowing the generator to ship on a false coordinate:

- **M5a, this round:** add and prove the cross-grain coordinate.
- **M5b, later:** generate and publish result templates using it.

## The exact semantic contract

Add optional author field `periodGrain` and nullable persisted column
`cell_binding.period_grain`, with the only values `DAY`, `MONTH`, `QUARTER`,
and `YEAR`.

1. `periodGrain` omitted / persisted `NULL` preserves the current D10 meaning
   exactly: `periodOffset` advances through the tenant's periods having the same
   grain as the submission period. Existing rolling monthly forms may cross a
   year boundary and must remain unchanged.
2. A non-null `periodGrain` selects only periods of that exact grain in the
   submission period's descendant tree, including the submission period itself
   at depth zero. Sort candidates by `start_date, period_id`; select the
   zero-based `periodOffset`.
3. If no candidate exists, the offset is negative, the requested grain is
   coarser/unrelated, or the offset leaves the enclosing period, resolution is
   absent and the existing `PERIOD_OFFSET_OUT_OF_RANGE` materialisation error is
   returned. Q1 + `MONTH` + 3 must not become April.
4. Every base and recursive branch is tenant-scoped. The schema's
   `parent_period_id` foreign key is single-column
   (`0002_master_data.sql:71-89`), so it does not itself prevent a foreign
   tenant period from pointing at this tenant's period.
5. `periodGrain` is a constant on a declaration or band. It is **not** a fifth
   band axis and does not change the existing `axes.max(3)` contract
   (`api-contract.ts:138-175`).
6. Read resolution, approval fact writes, and cell history keep using the same
   `periodCoordinateCtes` implementation. Do not create a second period
   algorithm.

## Task 1 — schema and Kysely type

Create `packages/db/migrations/0032_cell_binding_period_grain.sql`.

- `-- up`: add nullable `cell_binding.period_grain TEXT` with a CHECK restricted
  to the four period grains.
- `-- down`: drop only that column.
- Existing rows remain `NULL`; no backfill, default or index.
- Update `CellBindingTable` in `packages/db/src/schema.ts:239-257`.
- Extend the schema fixture so the four legal values and NULL are accepted and
  an invalid value is rejected by PostgreSQL. The package's existing full
  rollback/reapply fixture at `packages/db/test/schema.test.ts:1137-1169` must
  execute migration 0032 in both directions.

Wrong implementation this task must reject: a TypeScript-only field with no
database constraint, or a non-null/defaulted column that silently changes every
existing binding.

## Task 2 — public contract, band expansion, and persistence seam

Define the grain schema once in `packages/shared/src/api-contract.ts` and use it
in all three wire shapes:

- `publishBindingDeclarationSchema` (`:118-134`): optional `periodGrain`;
- `publishBindingBandSchema` (`:161-187`): optional `periodGrain`;
- `materialisedCellBindingSchema` (`:46-53`): nullable `periodGrain`.

Carry it through:

- `BindingDeclaration` and `BindingRecord` in
  `apps/api/src/binding/types.ts:27-43,157-172`;
- `expandOneBand` in `apps/api/src/binding/bands.ts:85-166` without adding an
  axis;
- `bindingRecord` in `binding.service.ts:294-310`, normalising omission to
  `null`;
- `getBindings` and `insertBindings` in
  `binding.repository.ts:318-369,1042-1062`;
- the materialised response mapping in
  `submission.controller.ts:149-176`.

Add one publish-level persistence fixture. Publish a band with
`periodGrain: 'MONTH'`, then read the binding through `getBindings` and the
materialised API response and assert the literal `MONTH` at both seams. Include
an omitted-field control that reads back `null`. Contract tests must reject a
fifth string and accept all four legal strings.

Wrong implementations this task must reject: Zod accepts the field but the band
expander drops it; the publisher persists NULL; the repository returns it but
the HTTP response omits it; or an agent adds `periodGrain` as an axis.

## Task 3 — one tenant-safe resolver algorithm

Extend the `request_methods` input consumed by `periodCoordinateCtes` with a
nullable `period_grain`:

- the JSON recordset in `binding.repository.ts:524-561`;
- the single-binding cell-history query in
  `submission.repository.ts:974-992`.

Refactor `apps/api/src/data/period-coordinate.ts:5-96` so `NULL` takes the
existing same-grain ordinal arm unchanged and non-null takes the descendant arm
defined above. Both arms must return the same `binding_period` and
`period_resolution` columns current consumers expect. The recursive branch must
scope the base and every child by tenant, and it must be set-based for the whole
request batch.

Do not infer hierarchy from period codes or date arithmetic. Do not query once
per binding. Do not change `periodWindowCte`; it serves a different report
window and is not part of this coordinate.

Wrong implementations this task must reject: globally ordering MONTH rows and
adding an ordinal (Q1 offset 3 becomes April); choosing the first three months
of the fiscal year (Q2 incorrectly becomes January-March); following a foreign
tenant child; changing NULL bindings to enclosed-only semantics; or resolving
reads and writes with different algorithms.

## Task 4 — discriminating PostgreSQL fixtures

Extend `apps/api/test/period-coordinate.integration.test.ts` or add one adjacent
integration file. Use committed period ids and literal expected rows; never
derive expected ids through the resolver helper under test.

### 4A — Q1 and Q2 exact month coordinates

Build quarterly submissions with three WRITE bindings carrying
`periodGrain: 'MONTH'`, offsets 0/1/2, and distinct values.

- Q1 must write exact facts to `SEED_IDS.months[0..2]` and no quarter facts.
- Q2 must write exact facts to `SEED_IDS.months[3..5]` and no Q1 month facts.

The Q2 case is the crossed control: a broken "first three months of fiscal
year" implementation passes Q1 and fails Q2.

### 4B — read/write seam

Read the three facts through three READ bindings on the same quarterly period
and assert the independently written distinct values. This is the fixture that
fails if approval writes use the new arm but fact reads do not, or vice versa.

### 4C — containment and same-grain controls

- Q1 + `MONTH` + offset 3 must produce located
  `PERIOD_OFFSET_OUT_OF_RANGE`, leave the submission unadvanced, and write no
  fact.
- Keep the existing NULL monthly +3 and cross-year cases
  (`period-coordinate.integration.test.ts:298-320,366-388`) green. Add an
  explicit assertion that their stored `period_grain` is NULL.

### 4D — tenant decoy

Create a foreign tenant MONTH period whose `parent_period_id` points to this
tenant's Q1 and whose ordering would displace a real month if admitted. This is
legal under the current single-column FK. Q1 must still resolve exactly this
tenant's January-March ids. The decoy must differ in id and value from the local
periods.

This fixture detects removal of the recursive child tenant predicate; a normal
foreign hierarchy under its own Q1 would not.

### 4E — statement budget

Count SQL statements on the exact database connection used by the binding
repository. Resolve one cross-grain binding, then 100 bindings with 100 distinct
binding ids. Both counts must be non-zero, equal, and exactly one for the
resolution call. The 100 bindings may share the three legal coordinates; the
property under test is set-based resolution, not key deduplication.

Report both measured counts. Do not loosen the threshold if it fails.

## Task 5 — watched-red evidence

After the green fixtures exist, make each temporary break separately, run the
narrow test, capture the named failing assertion, and restore the source before
continuing. Do not commit a break.

1. **M5A_RED_SAME_GRAIN:** force non-null requests through the old same-grain
   arm. Q1/Q2 exact-month assertions must fail while the NULL monthly control
   remains green.
2. **M5A_RED_CONTAINMENT:** remove the descendant containment and allow the
   next global MONTH. The Q1 offset-3 refusal must fail because April resolves.
3. **M5A_RED_TENANT:** remove only the recursive child's tenant predicate. The
   foreign-child decoy must fail.
4. **M5A_RED_PERSISTENCE:** omit `period_grain` from the binding insert mapping.
   The publish persistence seam must fail on expected `MONTH` versus actual
   NULL.

If a deliberate break does not go red, first prove the break was active. Then
repair the fixture rather than reporting a ceremonial watched-red.

## Files in scope

- `packages/db/migrations/0032_cell_binding_period_grain.sql`
- `packages/db/src/schema.ts`
- `packages/db/test/schema.test.ts`
- `packages/shared/src/api-contract.ts`
- shared/API contract tests
- `apps/api/src/binding/types.ts`
- `apps/api/src/binding/bands.ts`
- `apps/api/src/binding/binding.service.ts`
- `apps/api/src/data/binding.repository.ts`
- `apps/api/src/data/period-coordinate.ts`
- `apps/api/src/data/submission.repository.ts`
- `apps/api/src/submission/submission.controller.ts`
- focused API tests, especially period-coordinate, band and publish seams
- mechanical `apps/web/test/` response-fixture additions of
  `periodGrain: null`; no web behavior change
- `founder docs/REPORT-M5A.md`

## Out of scope

- the M5b result-template generator, templates, result indicators, seed data,
  issuance endpoints, routes, UI behavior, exports, reports, UAT and
  delivery-test legs;
- any new table, non-null column, default, index, dependency or band axis;
- any change to period rows, `periodWindowCte`, fact identity, approval state
  transitions, projection code from M4b, or existing same-grain semantics;
- edits to D72, the approved ERD or this specification. If implementation shows
  the approved semantic is impossible or unsafe, stop and report; do not rewrite
  the decision inside the implementation round.

## Stop conditions

Stop and report `M5A_OUTCOME=BLOCKED` if the work needs any schema shape beyond
the approved nullable column, cannot keep one shared resolver for reads/writes,
cannot keep NULL behavior intact, cannot meet the one-statement batch budget,
or conflicts with a package rule. Ordinary ambiguity gets a documented
`Ruling:` in the report.

Port 5432 belongs to an unrelated container. Do not stop or reuse it. Run this
worktree's PostgreSQL on 15432 and export its URL in every shell:

```bash
POSTGRES_HOST_PORT=15432 docker compose up -d postgres
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide
```

## Required gates and handback

Use Node 22.18.0 and pnpm 11.18.0. Run:

```bash
pnpm -F @tide/shared test
pnpm -F @tide/db test
pnpm -F api test
pnpm -F web test
pnpm lint
pnpm typecheck
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

The last two commands run directly, without a pipe. Do not run browser UAT or
the delivery test: this round changes no visible product surface or deployed
route. Never merge or push.

Create `founder docs/REPORT-M5A.md` with commits, files, rulings, measured
statement counts, all green gates, literal watched-red failures, cleanup, and
anything not run. End with this exact block:

```text
M5A_OUTCOME=PASS|BLOCKED
M5A_BASE_SHA=<planning commit sha>
M5A_SCHEMA=PASS|FAIL|NOT_RUN
M5A_CONTRACT=PASS|FAIL|NOT_RUN
M5A_PERSISTENCE_SEAM=PASS|FAIL|NOT_RUN
M5A_Q1_MONTHS=PASS|FAIL|NOT_RUN
M5A_Q2_MONTHS=PASS|FAIL|NOT_RUN
M5A_READ_WRITE_SEAM=PASS|FAIL|NOT_RUN
M5A_OFFSET_3_REFUSED=PASS|FAIL|NOT_RUN
M5A_SAME_GRAIN_CONTROL=PASS|FAIL|NOT_RUN
M5A_TENANT_DECOY=PASS|FAIL|NOT_RUN
M5A_STATEMENTS_1=<integer>|NOT_RUN
M5A_STATEMENTS_100=<integer>|NOT_RUN
M5A_RED_SAME_GRAIN=PASS|FAIL|NOT_RUN
M5A_RED_CONTAINMENT=PASS|FAIL|NOT_RUN
M5A_RED_TENANT=PASS|FAIL|NOT_RUN
M5A_RED_PERSISTENCE=PASS|FAIL|NOT_RUN
M5A_SHARED_SUITE=PASS|FAIL|NOT_RUN
M5A_DB_SUITE=PASS|FAIL|NOT_RUN
M5A_API_SUITE=PASS|FAIL|NOT_RUN
M5A_WEB_SUITE=PASS|FAIL|NOT_RUN
M5A_LINT=PASS|FAIL|NOT_RUN
M5A_TYPECHECK=PASS|FAIL|NOT_RUN
M5A_MIGRATION_CHECK=PASS|FAIL|NOT_RUN
M5A_CLEANUP=PASS|FAIL|NOT_RUN
M5A_UNPUSHED=YES|NO
```
