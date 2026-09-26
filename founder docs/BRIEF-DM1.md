# BRIEF-DM1 — the demo writes the prior month's closing when it prepares a period, and seeds none ahead of time

**Version 3.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v3.** Five second-review faults fixed inline (below); CAL1 is now merged
(`f2f2113`, docs `8f3826d`), so your base contains it.

**v2.** Nine review faults fixed (below). The rule is unchanged.

**v1.** Citations were measured at `35c07ed`, **before** CAL1 merged. Your
base is the later planning commit that adds this brief, and CAL1 is in it.
CAL1 edits `seed.ts` around `:302-431` (holidays and the calendar loop),
possibly `seed.test.ts`, and `debt-plan.integration.test.ts:108`, so line
numbers there may have moved; the content cited has not. Record your base SHA.
Nothing else is in flight. No fixture here depends on CAL1: neither the loader
nor materialise reads `working_calendar`.

## Changed from v2

- The approved-submission guard checked the wrong months: an approval writes
  closings for its own month **and the five after it**, so an approved October
  already holds November. The guard is now on the harm itself — a cash closing
  already present at P−1 — and D6b covers the October case.
- The data-layer rule (`apps/api/AGENTS.md:81`, `packages/db/src/database.ts:8-11`)
  is now named, with the precedents that permit this writer.
- D4's decoy is now the one that actually goes wrong.
- D6's setup follows the precedent's order, and its error must be
  distinguishable from the D7-GAP message.
- Two `apps/api/AGENTS.md` citations were off by one or two lines.

## Changed from v1

A second-model review found nine faults, each checked against the source:
- D4 named a decoy (code order) that cannot go red; the real one is a lookup
  without `grain = 'MONTH'`.
- D3's decoy was wrong.
- The refusal was two months where it needs a range.
- The connection "ruling" had one legal answer.
- `valid_from` pointed at a control that never sees these rows.
- Two affected tests were unnamed.
- The measured SHA was unstated.
- An Ask-first line forbade the required work.
- The ordering precedent and the watermark were uncited.

Read in full: `AGENTS.md` (especially the demo section, `:130-185`),
`apps/api/AGENTS.md`, `packages/db/AGENTS.md`, `MEMORY.md`, and
`founder docs/BRIEF-CAL1.md` (why the calendar now reaches 2027-01-31).

## Why

**Founder ruling, 2026-09-26 (option b):** stop seeding forecast closings
ahead of time; the demo writes the prior month's closing when it prepares the
derived period.

The rule this protects, `AGENTS.md:174-179`: `DEBT_PLAN`'s first rows read
the cash closing balance, and they must be **empty until `CASHFLOW_DEMO` is
approved** — "never seed a forecast closing to make the second form look
populated". `DEBT_PLAN` row B4 reads `cashClosing` at offsets `0..5` with
`componentKey: null` (`apps/api/src/demo/publish-debt-plan.ts:42-48`).

Two defects break that rule or its neighbour today:

1. **A seeded closing lands inside the demo window.** UX3 seeded November 2026
   closings (`packages/db/src/seed.ts`, the `novemberClosingBalances` block,
   and `SEED_IDS.novemberClosingFacts`) so December's opening would reconcile.
   `tools/demo-period.sh` derives *the month after today*. Today (September)
   that is 2026-10, whose `DEBT_PLAN` reads October–March: **the November
   column is already populated before any approval.** From 2026-10-01 the
   derived period is 2026-11 and the **first** column is.
2. **Every other derived month opens unreconciled.** The cash form's B4 reads
   the prior month's closing (`apps/api/src/demo/publish.ts:191`,
   `periodOffset: -1`). Only February and November closings exist, so a demo
   derived as 2026-10, 2026-11 or 2027-01 (CAL1 makes December derive
   2027-01) shows an opening that does not reconcile to the carried balance.
   `AGENTS.md` promises "the reconciliation row reads zero".

No fixed seed can fix both: month P−1 needs a closing, and month P must have
none, for whichever P today derives. So the closing is written when P is
known.

## The rule, exactly

- `loadDemoOpeningBalances` (`apps/api/src/demo/opening-balances.ts:30`) is
  the one place the demo learns P. **Before** its opening load, it writes the
  closing of **P−1** — the `grain = 'MONTH'` period immediately before P, by
  the product's own ordering, `start_date` then `period_id` within tenant and
  grain (`apps/api/src/data/period-coordinate.ts:5-15`) — for each of the four
  demo entities (parent, Unit A, B, C).
- The shape is exactly today's November block: one `DERIVED`
  `closing-balance` fact and one `ADJUSTMENT` `late-closing-adjustment` fact
  per entity, on `SEED_IDS.indicators.cashClosing`, `scenarioPlan`,
  `emptyTuple`, `VND`, `submission_id` and `snapshot_id` NULL, a Vietnamese
  reason naming the two months, and `fiscal_year` taken from **P−1's** period
  row. (At P = 2027-01 a writer using P's year is refused by the composite FK
  `(period_id, fiscal_year)`, `0003_fact_store.sql:57`.) **Values:**
  the November pairs (4,100,000,000 + 11,000,000 … 4,400,000,000 +
  44,000,000); each pair sums to `SEED_IDS.demoOpeningBalances` for its
  entity (`seed.ts:208-213`), which is what the opening load writes, so the
  reconciliation is zero.
- `valid_from` is **exactly** the loader's `recordedAt`
  (`opening-balances.ts:50`). Never backdate, and never copy the November
  block's `SEEDED_AT`: a backdated prior-period closing is the attack shape the
  audit demonstrated (`opening-balance.repository.ts:50-54`). The D7-GAP check
  at `:62-88` guards the opening load only and **never sees these rows**, so
  the writer carries its own guard: it **refuses**, naming the entity and the
  existing fact, if **any** live `cashClosing` fact already exists at P−1 for
  any of the four entities — seeded, written by an approval, or written by an
  earlier load. That is the harm itself: an approved cash submission writes
  closings for its own month and the five after it
  (`debt-plan.integration.test.ts` expects six), so an approved October already
  holds November, and a guard keyed on approvals at P−1 or later would miss it.
- The writer's rows are **not** added to the loader's `result.factIds`
  (`demo-opening.integration.test.ts:51` asserts exactly eight). No
  `audit_log` row is written — `audit_log` is Ask-first
  (`apps/api/AGENTS.md:99`), and the rows carry `created_by` and a reason.
- **Where the writer lives:** a new exported function in
  `packages/db/src/seed.ts` next to the block it replaces, so demo fixture facts
  keep one author. The demo loader calls it. How it receives a connection
  is **not** a ruling: it takes a Kysely `TideDatabase` (the type from
  `./database` inside `packages/db`), because `apps/api/AGENTS.md:83-86`
  forbids importing `pg` or building a pool in the API, and the loader already
  holds a `TideDatabase`.
- **The data-layer rule, named so you do not stop on it.**
  `apps/api/AGENTS.md:81` and `packages/db/src/database.ts:8-11` say
  `apps/api/src/data/` owns every query and tenant filter. This writer is demo
  fixture code, not a product path, and it follows two precedents that already
  sit outside that layer: `seed.ts` writes `fact_value` rows directly, and the
  demo loader already queries `period` itself (`opening-balances.ts:15-20`).
  Every query it runs filters `tenant_id = SEED_IDS.tenant`. This is a ruling
  already made; record it as such in the handback. `fact_value` is INSERT-only (rule #1) — nothing here updates or
  deletes.
- **Refuse**, with an error naming the reason, when P−1's `start_date` is
  before **2026-09-01**. Earlier months either hold seeded or approved closings
  (`2025-12`, `2026-01`, `2026-02`), are the fixed March period itself, or
  fall inside March's `DEBT_PLAN` window, March–August
  (`publish-debt-plan.ts:12,44`), which would bring the defect back on the fixed
  period. `demo-period.sh` derives P ≥ 2026-10 from today on, so this only
  guards misuse.
- **Delete** the `novemberClosingBalances` block and
  `SEED_IDS.novemberClosingFacts` from the seed. The February block stays: it
  serves the fixed March period, and `DEBT_PLAN` for March reads March–August,
  not February.

## Danger zone — line by line

`packages/db/` is a danger zone. This round may change exactly: remove the
November block and its id array; add the one exported writer function; and
update `packages/db/test/seed.test.ts:248-268`, which asserts the November
rows exist (replace it with an assertion that **no** cashClosing fact exists in
any period from 2026-04 onward after `seedDemo`, and keep its
"distinct from other money" check on what remains). Nothing else in
`packages/`. **No** change in `apps/api/src/data/`.

## Out of scope — do not touch

`tools/` (the scripts already call the loader with P), `deploy/`,
`apps/web/`, `AGENTS.md`, `MEMORY.md`, the February closings, the forecast
window (`DEMO_FORECAST_PERIODS` stops at May 2027, so a January 2027 demo has a
blank June column — known, recorded, not this round's), and any
`working_calendar` row. No new dependency.

`AGENTS.md:158-164` describes `demo:reset`'s end state ("matching the seeded
prior closing"). **List** the sentences that become stale in the handback; the
orchestrator edits `AGENTS.md`.

## Acceptance

Real database — see *Machine state*. Each fixture names the wrong
implementation it rejects. Break the source on purpose, watch it go red,
restore, rerun green. Derive expected values by hand. New fixtures go in a new
file, `apps/api/test/demo-prior-closing.integration.test.ts`, **one test
database per case** (the loader writes March every call, and the existing
`demo-opening.integration.test.ts:51,67` shows it counts rows per database).
Copy the materialise pattern from `demo-opening.integration.test.ts:74-92`,
**with a watermark taken after the load** as `:50` does — at an earlier
watermark a wrongly-written P closing is invisible and D2 passes for the wrong
reason. Publish `DEBT_PLAN` with `publishDebtPlanWorkbook` as
`debt-plan.integration.test.ts` does.

| Fixture | Expected | Rejects |
|---|---|---|
| D1. P = `2026-10`. For each entity, the cash form at P: row 30 (opening) and row 3 (prior closing) both equal `demoOpeningBalances`, difference 0 | four zero differences | today's `main` (no September closing → row 3 empty) |
| D2. Same database: `DEBT_PLAN` for the parent at P, row B4, offsets 0..5 | all six empty | today's seed (November closing fills offset 1); a writer that writes P's closing instead of P−1's |
| D3. P = `2026-12` (the delivery default): D1's reconciliation holds, and `DEBT_PLAN` B4 offsets 0..5 empty | as D1/D2 | a regression guard for the delivery default, not a decoy fixture: D1 and D4 together reject a fixed month |
| D4. P = `2027-01`: D1's reconciliation holds for every entity | four zeros | month arithmetic that fails across the year (`2027-00`); a row-number lookup whose window is not partitioned by grain — at P = 2027-01 it picks `2027-Q1`, which shares 2027-01-01 and has the smaller id; `fiscal_year` taken from P (refused by the FK) |
| D5. P = `2026-04` and P = `2026-09` (P−1 = August, inside March's window), each in its own database | both throw, naming the reason | a refusal list of two months instead of a range |
| D6. Load P = `2026-11`, issue, patch, submit and approve Unit A's `CASHFLOW_DEMO` for November in that order (`debt-plan.integration.test.ts:112-160`), then load P = `2026-12` | throws, naming the existing November closing — a message distinguishable from the D7-GAP refusal | a writer with no guard (the second load succeeds) |
| D6b. Same, but approve **October** (P = `2026-10` first), then load P = `2026-12` | throws: October's approval already wrote a November closing | a guard that checks approvals at P−1 or later instead of the closing at P−1 |

**Existing tests that must stay green unchanged:**
`demo-opening.integration.test.ts` (P = 2026-12),
`debt-plan.integration.test.ts` (including "keeps rows 4 and 6 empty before
cash approval"; its test at `:112` derives P from the clock — 2026-10 today,
2027-01 from December — so it exercises the new writer), and `resolve-bindings.characterization.integration.test.ts`
— its fact count of **159** (`:55`) must still hold, because the loader now
writes the same eight November rows the seed used to. If it moves, stop and
report; do not edit it. `submission.commit.integration.test.ts` (December, Unit A, `:295`, `:389`)
reads November without calling the loader and replaces only the `DERIVED`
component; after this round the carried balance is 123 instead of 22,000,123.
It asserts only `factsWritten = 97` (`:890`), so it should stay green — confirm
it, and say so. `deploy/delivery-test.sh` asserts B4 components for
March (`:6647`, `:8743-8763`); confirm from the source that those read
February's seeded closings, which this round does not touch, and say so.

`pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`
green. Do not run the delivery test; the orchestrator runs it after merge.

## Ask first — stop, do not decide

- Any change in `apps/api/src/data/`, a migration, or a change to `packages/`
  beyond the three items above.
- Changing the February closings or the fixed March period.
- Writing any closing other than P−1's, or writing one anywhere but through
  the loader.
- Writing an `audit_log` row.
- A new dependency.

Everything else is ordinary ambiguity: rule on it and record
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

The founder's migration stack (Compose project `tide-migration`) owns ports
3000, 8080, 8081, 9000 and **5432** — do not stop it, do not bind those
ports, do not touch a container you did not start.

**The API test harness defaults to `127.0.0.1:5432`**
(`apps/api/test/support/test-database.ts:7`), which is the founder's database,
and it **creates databases** on whatever server it reaches. Start your own
`postgres:17-alpine` container on **15432** with `POSTGRES_USER=tide` and
`POSTGRES_DB=tide`, export
`DATABASE_URL=postgres://tide:<your password>@127.0.0.1:15432/tide` in
**every** shell that runs API or DB tests, and remove that container before
handback. Node `v22.18.0` via `fnm` in every shell. Never type a password into
the app and never sign in to it.
