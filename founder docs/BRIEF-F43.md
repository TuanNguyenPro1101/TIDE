# BRIEF F43 — put B2 into the resolver

**Version 1.** The product change. `apps/api/src/data/binding.repository.ts` is a
danger zone (`AGENTS.md`), so every line is reviewed by hand and a defect found
in that file outside the one CTE below is **reported, not fixed**.

## Revision

This is **v1**. Written against `18847cb` on `main`; the commit adding this brief sits on top,
so by the time you read it `main` is one commit ahead of the revision quoted
here and that commit adds only this document. Nothing else landed after
`18847cb`.

## Authorisation

Changing the resolver is **Ask first** under `AGENTS.md` ("the core data model,
template/binding layer"). The founder authorised it on 2026-08-30, after F42
returned `B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS` and after the merge control
that showed the equality gate can see a divergence in the snapshot arm. This
round therefore has permission to edit that file. It has permission for
**nothing else** in `apps/api/src/` or `packages/`.

## The two quantities

- **What we want to learn:** does B2, written as product source, keep every
  answer the resolver gives identical while removing the `entity_edge`
  statistics sensitivity — on the real seeded workbooks, and on the write path
  no measurement round could reach?
- **What we will measure:** byte equality of resolver output before and after,
  on **both** seeded template versions and under **both** statistics states;
  the characterisation guard's fact-partition probe count and its
  analysed/unanalysed ratio; and byte equality of submit and approval outcomes
  on a fixture that reaches the coarse branch.
- **What makes them the same:** the write path uses the *same class*.
  `PostgresSubmissionTransactionRepository` builds its binding repository with
  `PostgresBindingRepository.fromTransaction(db, tenantId)`
  (`submission.repository.ts:1271`), so a change to the SQL in
  `binding.repository.ts` reaches read and write alike. F42 could not test that
  because a decorator replaces an *object*, and `withTransaction` constructs a
  fresh one (`:1241`). **Editing the source is what finally makes the write path
  testable, and that is why P4 below is not optional.**

What this pair does **not** cover: x86_64, concurrency, and the plan flip's
trigger. See "What this round may not conclude".

## What changes — one CTE, and the precedent is in the same file

`coarse_candidates` (`binding.repository.ts:634-672`) selects every coarse fact
row and ranks it with a window:

```sql
row_number() OVER (
  PARTITION BY r.binding_id, fv.entity_id, fv.source_type,
               fv.component_key, fv.currency_code, fv.period_id
  ORDER BY fv.valid_from DESC, fv.fact_id DESC
) AS ordinal
...
JOIN fact_value fv ON <predicate>
```

B2 replaces the `JOIN fact_value` with a `LATERAL` subquery selecting
`DISTINCT ON (source_type, component_key, currency_code)` ordered
`valid_from DESC, fact_id DESC`, keeping the **entire predicate unchanged**, and
emits `1::bigint AS ordinal`. `coarse_values` (`:675-679`) still filters
`ordinal = 1 AND is_void = FALSE` and **is not edited**. The exact recipe is in
`founder docs/F40-results/summary.json` under `variantManifest.B2`; the
generated form is in `resolve-bindings.f42.ts` (`lateralFactJoin`).

`LEFT JOIN LATERAL` is already this file's idiom — `binding.repository.ts:854` —
and appears five more times in `apps/api/src/data/`. **Copy the neighbour; do
not invent a third way.**

**Do not chase a SQL hash.** F40–F42 pinned
`659369e6…88ade712dd029540e755d12c` for main and
`e8a90c51…4eca501` for B2, but those hashes are of strings produced by
*string surgery on the compiled main SQL*. Source written by hand will hash
differently and that is correct, not a failure. Equality of **answers** is the
gate; report the new main hash so later rounds can pin it.

## The set — enumerate at every level

Four places where naming one instance would leave the defect this round exists
to prevent.

1. **Two seeded workbooks, two publishers.** `publishDemoWorkbook`
   (`apps/api/src/demo/publish.ts:234`) publishes only
   `SEED_IDS.templateVersion` (`…802`). `publishDebtPlanWorkbook`
   (`apps/api/src/demo/publish-debt-plan.ts:132`) publishes
   `SEED_IDS.debtTemplateVersion` (`…804`).
   `resolve-bindings.characterization.integration.test.ts:49` calls **only the
   first**, so the guard that would catch a B2 regression reads one document.
   Extend it to both. Report `DEBT_PLAN`'s binding count — do not assume it.
2. **Two statistics states.** Unanalysed and analysed `entity_edge`. The
   existing guard already runs both and asserts the outputs are identical
   (`new Set(outputs).size === 1`); keep that assertion and extend it to the
   second workbook.
3. **Two paths.** Read (`detail`) and write (`submit`, `approve`).
4. **Two frozen artefacts that mention the old plan.**
   `resolve-bindings.f34.baseline.json` records the pre-B2 plan and CI runs
   `measure:f34` plus `resolve-bindings.f34-artifact.ts` against it
   (`.github/workflows/ci.yml:83-85`). The verifier requires
   `plan.baselineFingerprintV2Match` to be **truthful**, not `true`
   (`f34-artifact.ts:211-215`) — so after B2 it should report `false` and stay
   valid. **Verify that it does. Do not edit the baseline**: it is the frozen
   record of the plan we are removing.
   The measurement scripts pinning the old main hash — `f38.ts`,
   `resolve-bindings.f39.ts`, `.f40.ts`, `.f41.ts`, `.f42.ts`,
   `.f33-run.ts`, `.f33-verify.ts` — will now throw if run. **Leave them.** They
   are the record of rounds already closed, and editing one falsifies what that
   round measured. Say in the report that they are now historical.

## Baseline — measured by me, on main, before this brief was written

Conditions, because a number without them is an opinion: my laptop (ARM64, M4),
the founder's primary Compose stack running on 5432/8080/8081/9000, Node
`22.18.0`, 2026-08-30, revision `18847cb`, command
`pnpm -F api exec vitest run test/resolve-bindings.characterization.integration.test.ts`.
Seeded `CASHFLOW_DEMO` workload: 159 facts, 101 bindings, 11 resolved facts, 101
resolved periods.

| run | probes | ratio | unanalysed median | analysed median | spread |
|---|---|---|---|---|---|
| 1 | 381,570 | 7.073 | 728.147 ms | 5,149.898 ms | **0.571** |
| 2 | 381,570 | 7.140 | 714.689 ms | 5,102.838 ms | 0.011 |

Current ceilings: `STRUCTURAL_CEILING = 460_000`, `RATIO_CEILING = 10`,
`MAX_UNANALYSED_SPREAD = 0.2`.

**Two things follow, and the second will cost you a round-trip if I do not say
it now.**

The probe count is **deterministic** — identical to the digit across both runs —
so a ceiling derived from it needs little margin.

`MAX_UNANALYSED_SPREAD = 0.2` is **already flaky on a loaded machine**. Run 1
scored `0.571`, and `0.571 > 0.2` fails the assertion at
`resolve-bindings.characterization.integration.test.ts:124`. That flake exists
on `main` today, before you touch anything. **If it goes red in your round, it is
not your change** — report the observed spread across your runs and move on. Do
**not** loosen it, and do not spend a round-trip proving it innocent.

## Pre-committed criteria — fixed here, before any measurement of the candidate

**P1 — probes.** B2's fact-partition probe count on `CASHFLOW_DEMO` must be
**≤ 10% of main's count measured in your own run** (mine was 381,570; use
yours). Then set `STRUCTURAL_CEILING = 2 × your measured B2 count`. The 10% bar
is a 100× allowance against the 0.098% F40 demonstrated on its own fixture, and
it exists only to stop a trivial improvement being called a fix; the guard's
tightness comes from the `× 2`.

**P2 — the statistics sensitivity.** `analysedMedianMs / unanalysedMedianMs`
must be **≤ 3**, and `RATIO_CEILING` is set to `3`. Today it is 7.07–7.14
against a ceiling of 10. F40's analogue for B2 was 176 ms / 76 ms ≈ 2.3.

**P2's second reading, defined in advance so it is not a loophole.** B2 may
speed up the unanalysed side too, which would hold the ratio high while both
sides got much faster. If the ratio exceeds 3 **and** the analysed median is
≤ 2 × main's own unanalysed median from your run, report
`F43_RATIO=HIGH_BOTH_FAST` with both medians. That is **not a pass** — the
verdict is `INCONCLUSIVE` and I decide.

**P3 — equality.** Resolver output identical before and after, on both template
versions, in both statistics states, as sorted canonical JSON with a SHA-256
witness per side. On `CASHFLOW_DEMO` the existing invariants must survive
unchanged: 101 bindings, 11 resolved facts, 101 resolved periods, and analysed
output identical to unanalysed.

**P4 — the write path.** On a fixture whose binding reaches the coarse branch,
`submit` and `approve` must behave identically before and after, including the
diagnostics. **Two cases, and the second is the one that matters:**

- a coarse `#N/A` diagnostic on a binding with a single ancestor currency;
- a binding with `currency_code = NULL`, no fact at its own period, and eligible
  ancestor facts in **two** currencies. `binding.service.ts:788-793` counts the
  currency of every fact row — coarse diagnostics included — **before** any
  `errorCode` handling, so this raises `FACT_MULTIPLE_CURRENCIES` at severity
  `ERROR` (`:207`) and `assertMaterialisationSucceeded`
  (`commit.service.ts:237`) **rejects the submit**. A candidate that dropped one
  diagnostic currency would turn a blocking error into no error — a unit that
  could not submit suddenly can. **Require the rejection to happen identically
  before and after**, not merely that both runs "produced errors".

Capture the before-state on `main` into a committed JSON artefact **first**,
then change the source, then compare. That is the F33 freeze precedent
(`REPORT-F33.md:31`).

**P5 — the suite.** `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` (54 files
/ 287 tests on `main` today, plus whatever you add). A failure here is a finding,
not something to work around.

```
F43_PROBES_MAIN=<integer>
F43_PROBES_B2=<integer>
F43_PROBES_RATIO=<B2/main, 4 dp>
F43_STRUCTURAL_CEILING_SET=<integer>
F43_RATIO_MAIN=<4 dp>
F43_RATIO_B2=<4 dp>
F43_RATIO=OK | HIGH_BOTH_FAST | FAIL
F43_EQUALITY_CASHFLOW=PASS | FAIL
F43_EQUALITY_DEBT_PLAN=PASS | FAIL
F43_DEBT_PLAN_BINDINGS=<integer>
F43_WRITE_PATH_NA=PASS | FAIL
F43_WRITE_PATH_MULTI_CURRENCY_BLOCKS=PASS | FAIL
F43_F34_ARTIFACT_VALID=YES | NO
F43_SPREAD_OBSERVED=<values>
F43_DELIVERY_TEST=PASS | FAIL | UNAVAILABLE
F43_NEW_MAIN_SQL_SHA256=<hex>
F43_VERDICT=B2_LANDED | B2_REJECTED | INCONCLUSIVE
```

Decision rule:

1. Any of P3 or P4 `FAIL` → **`B2_REJECTED`**, whatever else passed. A
   divergence in an answer outranks every speed number in this document.
2. **`B2_LANDED`** requires all of: P1 met, `F43_RATIO=OK`, both equalities
   `PASS`, both write-path cases `PASS`, `F43_F34_ARTIFACT_VALID=YES`, and P5
   green.
3. **Everything else is `INCONCLUSIVE`**, including `HIGH_BOTH_FAST` and an
   unavailable delivery test. Name in one line the condition that put it there.

**Never loosen a threshold in this section.** If B2 cannot meet P1 or P2, report
that and stop — a candidate rejected on a pre-committed number is a good outcome
delivered early, and it is worth more than a ninth round.

## Controls — watch each red, restore, paste both

1. **The equality witness can see a wrong answer.** Before trusting P3, run the
   comparison against a deliberately wrong candidate — the `fact_id ASC` tie
   reversal from F42 — and require the witness to go `FAIL`. A witness that
   cannot fail is not a witness.
2. **The probe metric is measuring this query.** Red-case: compute the probe
   count from a plan of some other statement and require the guard to reject it,
   or assert the plan's own statement identity. State which you did.
3. **The write-path fixture actually reaches the coarse branch.** Red-case:
   insert a fact at the binding's own period, and require the `#N/A` to
   disappear. If it does not, the fixture is testing something else.
4. **The multi-currency case really blocks.** Red-case: seed only one ancestor
   currency and require the submit to succeed. If both variants of the fixture
   submit fine, `F43_WRITE_PATH_MULTI_CURRENCY_BLOCKS` is `FAIL` and the control
   is blind.
5. **The DEBT_PLAN leg is not vacuous.** If `DEBT_PLAN`'s bindings never reach
   the coarse branch, say so with the count and the evidence rather than
   reporting a green that means nothing.

**`fact_value` is INSERT-only (rule #1).** Every negative control omits rows
during fixture construction or inserts a new row; **none deletes a fact.**

## Delivery test — and the honest reason it is here

An earlier version of this plan said `AGENTS.md` requires a delivery-test proof
because the round "adds a path". **That was my misreading and I am correcting it
here:** that rule is about adding a format, an endpoint or a file read from the
image. B2 adds no path; it rewrites a query.

The real reason is R2. **Every number in F38–F43 comes from an ARM64 laptop**,
and the target is x86_64. `deploy/delivery-test.sh:90-93` already records that
the demo form — 101 bindings, 761 ms on an M4 — **tripped `submit_timeout` in
the cluster on its first run**. The cluster is slower than the laptop, and that
is exactly where this change should be seen.

So: run `deploy/delivery-test.sh` once, on ingress port `18080` because the
founder's stack holds 8080, and report its result and its elapsed numbers. That
is an indicative before/after, not a gate.

**If your machine has no k3d or no Docker socket, report
`F43_DELIVERY_TEST=UNAVAILABLE` with the reason and stop on that step.** Do not
work around it. That leg is then mine, and the round is not closed until CI has
been read after the founder pushes — the merge message will say so.

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Scope

**May change:**

- `apps/api/src/data/binding.repository.ts` — the `coarse_candidates` CTE only.
- `apps/api/test/resolve-bindings.characterization.integration.test.ts` — the
  two ceilings, and `DEBT_PLAN` coverage.
- New test and measurement files under `apps/api/test/`.
- `founder docs/REPORT-F43.md` and its results directory.

**May not change:** any other product source; `resolved_values`, `entity_scope`,
`coarse_values`, the visibility predicate, or the `#N/A` gate; any threshold not
listed in P1/P2; `resolve-bindings.f34.baseline.json`; the F33–F42 measurement
scripts; `AGENTS.md`; `CLAUDE.md`; any migration; anything under `packages/`.

A defect found in `binding.repository.ts` outside the one CTE, or anywhere else
in a danger zone, is **reported, not fixed**.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. **The
founder's primary stack is up on 5432, 8080, 8081 and 9000 — do not stop it.**
Use `127.0.0.1:15432` for your own Compose PostgreSQL and `18080` for the
delivery test's ingress. Node `22.18.0`. `tools/provision-pgboss.mjs` was fixed
at `f25230b`; if it fails again that is mine — report it and stop rather than
working around it.

`tools/agent/worktree.sh new f43-resolver-b2`, then `tools/agent/dispose.sh` and
the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F43.md`: the machine-readable block first, then the
conditions, the diff of the CTE, both workbooks' equality witnesses with their
hashes, both write-path cases with their before/after artefacts, the five
controls red and restored, the delivery-test result, and **what you could not
do.**

## Ask first

Stop and ask before: changing anything outside the "may change" list; touching a
migration; adding a dependency; altering a threshold; or if this brief
contradicts `AGENTS.md` or a package `AGENTS.md`. **Stopping on a contradiction
is the behaviour this project most wants** — three rounds have done it and each
was right.

## What this round may not conclude

It says nothing about **x86_64 timing** beyond one indicative delivery-test run,
nothing about the **plan flip's trigger** (auto-analyse fires around the fourth
hierarchy version), and nothing about **concurrency** — F37's C3 measured p95
`6,021.727 ms` on the *fast* plan under five concurrent submits, and no round in
the F38–F43 line has touched it. Eighteen units submitting at period end is the
pilot's real shape, and B2 landing does not answer it.
