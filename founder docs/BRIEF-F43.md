# BRIEF F43 — put B2 into the resolver

**Version 3.** v1 (`95d281f`) and v2 (`00176b1`) were each reviewed and each
returned `NO-GO` — seven blockers then five, plus three advisories, **all
fifteen upheld after I checked each against the source**. Two review rounds is
this project's limit, so v3's corrections are inline and this version ships.

`apps/api/src/data/binding.repository.ts` is a danger zone (`AGENTS.md`), so
every line is reviewed by hand and a defect found in that file outside the one
CTE below is **reported, not fixed**.

## Revision

This is **v3**. Written against `00176b1` on `main`; the commit adding this
revision sits on top, so by the time you read it `main` is one commit ahead of
the revision quoted here and that commit adds only this document.

## Authorisation

Changing the resolver is **Ask first** under `AGENTS.md` ("the core data model,
template/binding layer"). The founder authorised it on 2026-08-30, after F42
returned `B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS`. This round therefore has
permission to edit that file. It has permission for **nothing else** in
`apps/api/src/` or `packages/`.

**That authorisation does not extend to the acceptance bar.** See P2 and P2b: if
B2 fails either 1.25 gate, the round reports it and stops. Replacing 1.25 is a founder
decision recorded in `ENGINEERING-DECISIONS.md`, never an edit to a brief.

## The two quantities

- **What we want to learn:** does B2, written as product source, keep every
  answer the resolver gives identical while removing the `entity_edge`
  statistics sensitivity, **without being uniformly slower** — on the real
  seeded workbooks, on the pinned consolidated read, and on the write path no
  measurement round could reach?
- **What we will measure:** equality of resolver output before and after on
  **both** seeded template versions under **both** statistics states and on a
  **pinned consolidated** read, each against a **committed** before-state; the
  fact-partition probe count, the symmetric statistics ratio and the absolute
  wall ratio against main; and equality of a canonical write outcome plus a
  separately labelled materialisation witness.
- **What makes them the same:** the write path uses the *same class*.
  `PostgresSubmissionTransactionRepository` builds its binding repository with
  `PostgresBindingRepository.fromTransaction(db, tenantId)`
  (`submission.repository.ts:1271`), so a change to the SQL in
  `binding.repository.ts` reaches read and write alike. F42 could not test that
  because a decorator replaces an *object*, and `withTransaction` constructs a
  fresh one (`:1241`). **Editing the source is what finally makes the write path
  testable, and that is why P4 is not optional.**

## What changes — one CTE, and the precedent is in the same file

`coarse_candidates` (`binding.repository.ts:634-672`) selects every coarse fact
row and ranks it with a window over `(valid_from DESC, fact_id DESC)`. B2
replaces the `JOIN fact_value fv` with a `LATERAL` subquery selecting
`DISTINCT ON (source_type, component_key, currency_code)` in that same order,
keeping the **entire predicate unchanged**, and emits `1::bigint AS ordinal`.
`coarse_values` (`:675-679`) still filters `ordinal = 1 AND is_void = FALSE` and
**is not edited**. The recipe is in `founder docs/F40-results/summary.json`
under `variantManifest.B2`; the generated form is `lateralFactJoin` in
`resolve-bindings.f42.ts`.

`LEFT JOIN LATERAL` is already this file's idiom — `binding.repository.ts:854` —
and appears four more times in `apps/api/src/data/`. **Copy the neighbour.**

**The predicate must survive verbatim, including this line:**

```sql
OR (es.snapshot_id IS NOT NULL AND fv.snapshot_id = es.snapshot_id)
```

That arm is the subject of P6. Read it before you start.

**Do not chase a SQL hash.** F40–F42 pinned
`659369e6…88ade712dd029540e755d12c` for main, but that hash is of a string
produced by *string surgery on the compiled main SQL*. Source written by hand
hashes differently and that is correct. See P5 for what happens to the hash CI
actually checks.

## The set — enumerate at every level

1. **Two seeded workbooks, two publishers.** `publishDemoWorkbook`
   (`apps/api/src/demo/publish.ts:234`) publishes only
   `SEED_IDS.templateVersion` (`…802`). `publishDebtPlanWorkbook`
   (`apps/api/src/demo/publish-debt-plan.ts:132`) publishes
   `SEED_IDS.debtTemplateVersion` (`…804`).
   `resolve-bindings.characterization.integration.test.ts:49` calls **only the
   first**. Extend to both. Report `DEBT_PLAN`'s binding count — do not assume
   it.
2. **Two statistics states**, unanalysed and analysed `entity_edge`.
3. **Three resolver paths, not two.** Read, write, **and the pinned consolidated
   read** — see P6.
4. **Two frozen artefacts.** `resolve-bindings.f34.baseline.json` and the
   measurement scripts pinning the old hash. See P5.

## Baseline — measured by me, on main, before this brief was written

Conditions, because a number without them is an opinion: my laptop (ARM64, M4),
the founder's primary Compose stack running on 5432/8080/8081/9000, Node
`22.18.0`, 2026-08-30, revision `18847cb`, command
`pnpm -F api exec vitest run test/resolve-bindings.characterization.integration.test.ts`.
Seeded `CASHFLOW_DEMO` workload: 159 facts, 101 bindings, 11 resolved facts, 101
resolved periods.

| run | probes | analysed ÷ unanalysed | unanalysed median | analysed median | spread |
|---|---|---|---|---|---|
| 1 | 381,570 | 7.073 | 728.147 ms | 5,149.898 ms | **0.571** |
| 2 | 381,570 | 7.140 | 714.689 ms | 5,102.838 ms | 0.011 |

Current ceilings in that file: `STRUCTURAL_CEILING = 460_000`,
`RATIO_CEILING = 10`, `MAX_UNANALYSED_SPREAD = 0.2`.

The probe count is **deterministic** — identical to the digit across both runs.

`MAX_UNANALYSED_SPREAD = 0.2` is **already flaky on a loaded machine**. Run 1
scored `0.571`, and `0.571 > 0.2` fails the assertion at
`resolve-bindings.characterization.integration.test.ts:124`. That flake is on
`main` today, before you touch anything. **If it goes red in your round, it is
not your change** — report the observed spread and move on. Do **not** loosen it
and do not spend a round-trip proving it innocent.

## Pre-committed criteria — every number here is fixed before any measurement of the candidate

**P1 — probes. `STRUCTURAL_CEILING = 38_157`.** That is 10% of the 381,570 I
measured above, computed here, before anyone runs B2. B2's fact-partition probe
count on `CASHFLOW_DEMO` must be **≤ 38,157**, and that is the value committed
to the source guard.

v1 said "set the ceiling to 2 × whatever B2 measures". That derives the guard's
expected value from the candidate: at B2 = 30,000 the round would pass P1 and
then commit a ceiling of 60,000, which permits a future 50,000 regression that
P1 itself forbids. **An expected value must not come from the thing it judges.**
Report B2's actual count; tightening further than 38,157 is a separate decision,
not this round's.

**P2 — the statistics sensitivity. Symmetric, and the bar is 1.25.**

```
max(analysedMedianMs, unanalysedMedianMs) ÷ min(analysedMedianMs, unanalysedMedianMs) ≤ 1.25
```

This is **the project's existing hard gate**, not a new one: `BRIEF-F30.md:203`
states it in exactly this symmetric form, and `MEMORY.md` records F30 as a
**failed** candidate at 1.372/1.332/1.324 with the words *"do not loosen 1.25
and do not call this a near-pass"*.

v1 wrote `analysed ÷ unanalysed ≤ 3`. Two faults in one line. It is
**one-directional** — a candidate at 100 ms analysed and 800 ms unanalysed
scores 0.125 and sails through an 8× sensitivity — and the number `3` was chosen
**after** quoting B2's already-published ≈2.3. That is a post-hoc threshold
wearing a pre-committed label, and it loosens a standing gate by 2.4×. I wrote
the rule against this and then broke it.

The source guard's `RATIO_CEILING` becomes the same symmetric 1.25.

**Say this out loud: B2 may fail P2.** F40's analogue was 176 ms ÷ 76 ms ≈ 2.3
on a different fixture. If B2 fails, the round reports `B2_REJECTED` and stops.
**Do not loosen 1.25, do not report a near-pass, and do not run a second
candidate.** Whether the project accepts a looser bar is the founder's decision,
taken after seeing the number and recorded in `ENGINEERING-DECISIONS.md`.

**P2b — the absolute wall, which v2 omitted and which this project has already
needed once.**

```
max(B2 unanalysedMedianMs, B2 analysedMedianMs) ÷ main unanalysedMedianMs ≤ 1.25
```

Same session, same machine, same workload, main measured by you — not my
baseline above.

P1 counts **loops**, not cost (`resolve-bindings.measurement-support.ts:471`
sums node executions). P2 compares B2 only against **itself**. So a candidate at
30,000 probes with both medians at 5,000 ms passes P1 and scores a perfect P2 of
`1.000`, while being seven times slower than the plan we already have.

**That candidate is not hypothetical.** `REPORT-F29-R3.md:10-12` records
`binding_period AS NOT MATERIALIZED`: it *"made the 1,159-fact statistics ratio
look excellent, but only by making both states about 25 times slower than the
good baseline. The absolute wall-clock leg correctly killed it."* v2's gates
would have passed it. This leg is `BRIEF-F30.md:201` — the project's own
bounded-regression bar — and leaving it out was a count standing in for a cost,
the substitution this file's own review prompt names first.

**P3 — equality, against a baseline committed before the source changes.**

**Commit the before-state first.** Before editing any product source, produce
and commit, under `founder docs/F43-baseline/`: the canonical resolver output
and the input witness (`compiledSqlSha256`, `canonicalParametersSha256`,
template version id, binding count) for each of the three inputs below, measured
on `main`. Then write the comparator **as a committed tool** that reads those
files. v2 named the committed-artefact step only inside P4, and left P3 with no
before-state at all.

Why it matters here specifically: the existing guard compares the current
implementation across statistics states —
`new Set(outputs).size === 1` (`characterization.integration.test.ts:93`) — so
**a candidate that changes every answer identically in both states stays
green**. Control 1 must break the committed comparator, not a generated report.

Resolver output identical before and after, as sorted canonical JSON with a
SHA-256 witness per side, on:

- `CASHFLOW_DEMO` (`…802`), both statistics states;
- `DEBT_PLAN` (`…804`), both statistics states;
- the pinned consolidated read of P6.

On `CASHFLOW_DEMO` these invariants must survive unchanged: 101 bindings, 11
resolved facts, 101 resolved periods, and analysed output identical to
unanalysed.

**P4 — the write path. Two documents, because one of them cannot be built from
where v2 said it came from.**

v1 said "byte equality of submit and approval outcomes" — undefined and
unreachable against generated ids. v2 declared a schema and got the *source*
wrong: `submit()` returns a `SubmissionActionRecord`
(`application.service.ts:189`), which carries no issues at all, and the failure
path's `SubmissionCommitError` emits `code`, `sheetName`, `cellRef`,
`messageKey`, `params` for **blocking** issues only
(`commit.service.ts:242-252`) — **no `severity`**, which v2 required. A
non-blocking `#N/A` warning never appears on the write call at any point.

So two documents, labelled apart.

**4a — the canonical write outcome.** Only fields the write call or its thrown
error actually emits:

| field | source |
|---|---|
| `terminalState` | submission state after the call |
| `outcome` | `COMMITTED`, or the thrown error's code |
| `factsWritten` | `CommitResult.factsWritten` |
| `issueCodes[]` | `SubmissionCommitError.params.issueCodes`, sorted |
| `issues[]` | `code`, `sheetName`, `cellRef`, `messageKey`, `params`, sorted by `(code, sheetName, cellRef)` |
| `event.fromState`, `event.toState`, `event.failureCode` | `SubmissionEventRecord` |

Dropped as generated: `eventId`, `submissionId`, `snapshotId`, `actor`,
`actorName`, every timestamp. **Each retained field must be shown to detect a
deliberate mismatch** — mutate it, watch red, restore.

**4b — the materialisation witness, explicitly a read-path observation.** The
single-ancestor-currency `#N/A` is a warning and is reachable only through a
separate materialisation/detail call. Record it as its own document, **say in
the report that it is a read-path witness**, and tie it to the write call by
recording the same input and watermark identity on both. Do not present it as
write-path evidence; that is the proxy substitution this project keeps making.

The case that carries P4's weight is the blocking one, and it lives in 4a: a
binding with `currency_code = NULL`, no fact at its own period, and eligible
ancestor facts in **two** currencies. `binding.service.ts:788-793` counts the
currency of every fact row — coarse diagnostics included — **before** any
`errorCode` handling, so this raises `FACT_MULTIPLE_CURRENCIES` at severity
`ERROR` (`:207`) and `assertMaterialisationSucceeded` (`commit.service.ts:237`)
**rejects the submit**. A candidate that dropped one diagnostic currency turns a
blocking error into no error — a unit that could not submit suddenly can.
**Require the rejection to be identical before and after**, not merely that both
runs "produced errors".

Capture both before-states on `main` into committed JSON artefacts **first**,
then change the source, then compare. That is the F33 precedent — the committed
baseline artefact at `REPORT-F33.md:94-96`, not the frozen patch at `:31` that
v1 cited by mistake.

**P5 — the F34 CI leg, which v1 got wrong about a file it never opened.**

v1 claimed the F34 artefact stays valid because the verifier requires
`baselineFingerprintV2Match` to be *truthful* rather than *true*
(`f34-artifact.ts:211-215`). That is a correct statement about the **verifier**
and a false conclusion about **CI**, because the producer runs first and throws:

```
apps/api/test/measurements/resolve-bindings.f34.ts:568-573
  if (compiledSqlSha256 !== committedBaseline.hashes.compiledSqlSha256
    || canonicalBindingPayloadSha256 !== committedBaseline.hashes.canonicalBindingPayloadSha256)
    throw new Error(`Compiled SQL or binding-payload hash does not match the committed baseline…`)
```

CI runs `pnpm -F api measure:f34` at `.github/workflows/ci.yml:83`. **After B2
that command exits non-zero before an artefact exists.** I read the neighbour
and inherited its address — the exact mistake `CLAUDE.md` records.

**And there are two such checks, not one.** v2 cited only `:568-573`. F34 throws
on the same comparison earlier, inside the connection block:

```
apps/api/test/measurements/resolve-bindings.f34.ts:502
  if (committedBaseline && compiledSqlSha256 !== committedBaseline.hashes.compiledSqlSha256)
    throw new Error(`Compiled SQL hash mismatch: …`)
```

Fixing only the block v2 named leaves CI red at the block it did not. Naming one
instance where the file holds two is this project's most repeated defect and I
did it again inside the fix for it.

**Third, the artefact would lie about its own source.**
`EXPECTED_SOURCE_REVISION = 'f8c22a0'` (`:32`) is stamped into every emitted
artefact as `sourceRevision` (`:361`), and the verifier only checks that the
field is non-empty. After F43 that labels a new plan and new SQL as the old
product source.

So bring F34 into scope and keep all of:

- `resolve-bindings.f34.baseline.json` stays **frozen**. It is the record of the
  plan we are removing, and `canonicalResolverOutputSha256` and
  `canonicalBindingPayloadSha256` must still match — B2 changes neither.
- Add a **new committed file** holding the *current* expected
  `compiledSqlSha256`. **Both** checks — `:502` and `:568-573` — compare against
  that file and still throw on a mismatch, so an accidental SQL change stays
  red; the baseline comparison is reported as a truthful `false`.
- **Separate the two identities.** The baseline's revision stays historical; the
  artefact's `sourceRevision` must name the current one. Assert the emitted
  artefact no longer claims `f8c22a0`.
- **Watched-red fixtures, one per check:** alter one character of the committed
  current hash, run, watch **each** of the two throw, restore. A guard's
  expected value belongs in a committed file and the comparison in the tool
  (`AGENTS.md`).

The measurement scripts pinning the old main hash — `f38.ts`,
`resolve-bindings.f39.ts`, `.f40.ts`, `.f41.ts`, `.f42.ts`, `.f33-run.ts`,
`.f33-verify.ts` — will now throw if run. **Leave them.** They are the record of
closed rounds; editing one falsifies what that round measured. Say in the report
that they are historical.

**P6 — the snapshot arm needs a committed product test, and v1 had none.**

The characterisation input at
`resolve-bindings.characterization.integration.test.ts:67-72` carries no
`consolidatedSubmissionId`, and v1's write-path fixtures asked only for "a
binding reaching the coarse branch". **Neither reaches
`es.snapshot_id IS NOT NULL AND fv.snapshot_id = es.snapshot_id`.** An
implementation that silently dropped that arm would pass every leg of v1.

This is the same hole F42 v2 had. I found it there, wrote the fix, and then
reproduced it here one round later.

So: **promote F42's Fixture C into a committed product integration test.** Its
snapshot-only witness is a binding whose only eligible non-void ancestor fact is
**after** the pinned child's watermark and **matches** that child's
`snapshot_id`; nothing but the snapshot arm returns it. Build it through the
product path as F42 did — issue parent and units together, approve the children,
refresh the parent — never by hand-writing `consolidation_input` or
`derivation_snapshot` rows.

**Watched-red:** remove **only** the snapshot arm and require that exact binding
and currency to change. `REPORT-F42.md:104` records the shape; F42's file is
`apps/api/test/measurements/resolve-bindings.f42.ts`.

**This is the one permitted exception to the scope line forbidding changes to
the visibility predicate.** The break is temporary, watched red, restored
**byte-identical**, and **never committed**. Show the restored file matching
`main` plus the CTE change and nothing else.

**P7 — the suite.** `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` (54 files
/ 287 tests on `main` today, plus whatever you add).

## Machine-readable header

```
F43_PROBES_MAIN=<integer>
F43_PROBES_B2=<integer>
F43_STRUCTURAL_CEILING_SET=38157
F43_P1=PASS | FAIL
F43_UNANALYSED_MEDIAN_MAIN_MS=<3 dp>
F43_ANALYSED_MEDIAN_MAIN_MS=<3 dp>
F43_UNANALYSED_MEDIAN_B2_MS=<3 dp>
F43_ANALYSED_MEDIAN_B2_MS=<3 dp>
F43_SYMMETRIC_RATIO_MAIN=<4 dp>
F43_SYMMETRIC_RATIO_B2=<4 dp>
F43_P2=PASS | FAIL
F43_ABSOLUTE_WALL_RATIO=<4 dp>
F43_P2B=PASS | FAIL
F43_EQUALITY_CASHFLOW=PASS | DIVERGES | INVALID
F43_EQUALITY_DEBT_PLAN=PASS | DIVERGES | INVALID | VACUOUS
F43_EQUALITY_PINNED_CONSOLIDATED=PASS | DIVERGES | INVALID
F43_DEBT_PLAN_BINDINGS=<integer>
F43_SNAPSHOT_ARM_GUARDED=YES | NO
F43_WRITE_OUTCOME_MULTI_CURRENCY=PASS | DIVERGES | INVALID
F43_MATERIALISATION_WITNESS_NA=PASS | DIVERGES | INVALID
F43_F34_HASH_GUARD_502=PASS | FAIL
F43_F34_HASH_GUARD_568=PASS | FAIL
F43_F34_SOURCE_REVISION_CURRENT=YES | NO
F43_F34_ARTIFACT_VALID=YES | NO
F43_SPREAD_OBSERVED=<values>
F43_DELIVERY_TEST=PASS | FAIL | UNAVAILABLE
F43_NEW_MAIN_SQL_SHA256=<hex>
F43_SUITE=PASS | FAIL
F43_VERDICT=B2_LANDED | B2_REJECTED | INCONCLUSIVE
```

## Verdict — exhaustive, in order; the first matching row decides

**The delivery test is diagnostic, not gating** — it is one run on ARM64 and
cannot bear a verdict.

**`DIVERGES` and `INVALID` are different answers and v2 collapsed them.** Its
row 1 sent any P6 failure to `B2_REJECTED` while row 5 sent an unguarded
snapshot arm to `INCONCLUSIVE`, so a fixture that could not be built at all was
reported as a proved divergence — the harshest possible verdict resting on no
evidence. Every semantic field now carries three states, and **only a
demonstrated divergence rejects the candidate.**

| # | condition | verdict |
|---|---|---|
| 1 | any semantic field is `DIVERGES` | **`B2_REJECTED`** |
| 2 | P1, P2 or P2b `FAIL` | **`B2_REJECTED`** |
| 3 | any semantic field is `INVALID`, `F43_SNAPSHOT_ARM_GUARDED=NO`, or a control could not be watched red | `INCONCLUSIVE` |
| 4 | `F43_EQUALITY_DEBT_PLAN=VACUOUS` with its evidence | `INCONCLUSIVE` |
| 5 | P5 not satisfied — either hash guard, the source revision, or the artefact | `INCONCLUSIVE` |
| 6 | P7 `FAIL` | `INCONCLUSIVE` |
| 7 | every semantic field `PASS`, P1/P2/P2b pass, every control watched red, delivery `PASS`, `FAIL` **or** `UNAVAILABLE` | **`B2_LANDED`** |

The semantic fields are `F43_EQUALITY_CASHFLOW`, `F43_EQUALITY_DEBT_PLAN`,
`F43_EQUALITY_PINNED_CONSOLIDATED`, `F43_WRITE_OUTCOME_MULTI_CURRENCY` and
`F43_MATERIALISATION_WITNESS_NA`. `INVALID` means the fixture could not be
built, the baseline was unavailable, or the evidence is blind — say which.

Row 1 outranks row 2 deliberately: a wrong answer beats every speed number in
this document. Name in one line the row that decided.

**Never loosen a threshold in this brief.** A candidate rejected on a
pre-committed number is a good outcome delivered early.

## Controls — watch each red, restore, paste both

1. **The equality witness can see a wrong answer.** Run P3's comparison against
   a deliberately wrong candidate — the `fact_id ASC` tie reversal from F42 —
   and require it to go `FAIL`.
2. **The plan you measured is the workload you claim.** Resolver SQL is
   parameterised, so statement identity alone accepts the right SQL with the
   wrong payload. Record `compiledSqlSha256` **and** `canonicalParametersSha256`
   (`resolve-bindings.measurement-support.ts:534`) **and** the template version
   id **and** the binding count, together. Red-case: a different binding payload
   through the same compiled SQL, and require the witness to refuse.
3. **The snapshot arm is guarded.** P6's watched-red, on the exact binding.
4. **The write-path fixture reaches the coarse branch.** Insert a fact at the
   binding's own period and require the `#N/A` to disappear.
5. **The multi-currency case really blocks.** Seed only one ancestor currency
   and require the submit to succeed. If both variants submit fine, the control
   is blind and `F43_WRITE_OUTCOME_MULTI_CURRENCY` is `INVALID`.
6. **Each retained field of P4's canonical document detects a mismatch.**
   Mutate each, watch red, restore.
7. **Both F34 hash guards fire.** P5's watched-red, once per check — `:502` and
   `:568-573` — plus the assertion that the emitted `sourceRevision` is no
   longer `f8c22a0`.
8. **The DEBT_PLAN leg is not vacuous.** If its bindings never reach the coarse
   branch, report `VACUOUS` with the count and the evidence rather than a green
   that means nothing.

**`fact_value` is INSERT-only (rule #1).** Every negative control omits rows
during fixture construction or inserts a new row; **none deletes a fact.**

## Delivery test — diagnostic, and the honest reason it is here

An earlier version of this plan said `AGENTS.md` requires a delivery-test proof
because the round "adds a path". **That was my misreading, corrected here:** the
rule is about adding a format, an endpoint or a file read from the image. B2
adds no path; it rewrites a query.

The real reason is R2. **Every number in F38–F43 comes from an ARM64 laptop**,
and the target is x86_64. `deploy/delivery-test.sh:90-93` records that the demo
form — 101 bindings, 761 ms on an M4 — **tripped `submit_timeout` in the cluster
on its first run**.

Run `deploy/delivery-test.sh` once on ingress port `18080`, because the
founder's stack holds 8080, and report its result and elapsed numbers. It is
diagnostic: it cannot change the verdict (row 7). If your machine has no k3d or
Docker socket, report `UNAVAILABLE` with the reason and stop on that step — do
not work around it. That leg is then mine, read from CI after the founder
pushes, and the merge message will say so.

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Scope

**May change:**

- `apps/api/src/data/binding.repository.ts` — the `coarse_candidates` CTE only.
- `apps/api/test/resolve-bindings.characterization.integration.test.ts` — the
  two ceilings, and `DEBT_PLAN` coverage.
- `apps/api/test/measurements/resolve-bindings.f34.ts` — P5 only: both hash
  checks and the source-revision identity.
- One new committed file holding the current expected `compiledSqlSha256`.
- `founder docs/F43-baseline/` — P3's and P4's committed before-states — and the
  committed comparator that reads them.
- New test, fixture and measurement files under `apps/api/test/`.
- `founder docs/REPORT-F43.md` and its results directory.

**May not change:** any other product source; `resolved_values`, `entity_scope`,
`coarse_values`, or the `#N/A` gate; the visibility predicate — **except** P6's
temporary watched-red break, restored byte-identical and never committed; any threshold not
listed in P1/P2; `resolve-bindings.f34.baseline.json`; the F33–F42 measurement
scripts; `AGENTS.md`; `CLAUDE.md`; any migration; anything under `packages/`.

A defect found in `binding.repository.ts` outside the one CTE, or anywhere else
in a danger zone, is **reported, not fixed**.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. **The
founder's primary stack is up on 5432, 8080, 8081 and 9000 — do not stop it.**
Use `127.0.0.1:15432` for your own Compose PostgreSQL and `18080` for the
delivery test's ingress. Node `22.18.0`. `tools/provision-pgboss.mjs` was fixed
at `f25230b`; if it fails again that is mine — report it and stop.

`tools/agent/worktree.sh new f43-resolver-b2`, then `tools/agent/dispose.sh` and
the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F43.md`: the machine-readable block first, then the
conditions, the diff of the CTE, all three equality witnesses with their hashes,
both write-path cases with their canonical documents, the eight controls red and
restored, the delivery-test result, the verdict row that decided, and **what you
could not do.**

## Ask first

Stop and ask before: changing anything outside the "may change" list; touching a
migration; adding a dependency; altering **any** threshold; writing
`consolidation_input` or `derivation_snapshot` rows by hand; or if this brief
contradicts `AGENTS.md` or a package `AGENTS.md`. **Stopping on a contradiction
is the behaviour this project most wants.**

## What this round may not conclude

It says nothing about **x86_64 timing** beyond one diagnostic delivery-test run,
nothing about the **plan flip's trigger** (auto-analyse fires around the fourth
hierarchy version), and nothing about **concurrency** — F37's C3 measured p95
`6,021.727 ms` on the *fast* plan under five concurrent submits, and no round in
the F38–F43 line has touched it. Eighteen units submitting at period end is the
pilot's real shape, and B2 landing does not answer it.

## Changed from v1

Seven blockers and one advisory, all upheld after I checked each against the
source. Three corrected a premise rather than a method.

1. **P2 was one-directional and loosened a standing gate after seeing B2's
   number.** `analysed ÷ unanalysed ≤ 3` passes a candidate at 100 ms analysed
   and 800 ms unanalysed — 8× sensitivity, scored 0.125. The project's existing
   gate is symmetric `max ÷ min ≤ 1.25` (`BRIEF-F30.md:203`), and `MEMORY.md`
   says in terms not to loosen it. Restored, with the warning that B2 may fail
   it and that replacing it is a founder decision.
2. **P1 derived the committed guard from the candidate.** "2 × measured B2"
   permits a regression P1 itself forbids. The ceiling is now `38_157`, computed
   in this brief from my own baseline.
3. **The F34 CI leg cannot survive as v1 described it.** `f34.ts:568-573` throws
   on a compiled-SQL hash mismatch before the artefact exists, and CI runs it
   (`ci.yml:83`). v1 reasoned from the verifier and asserted it about the
   producer. F34 is now in scope with a committed current-hash file and a
   watched-red fixture; the frozen baseline stays frozen.
4. **No leg of v1 reached the snapshot arm.** The characterisation input carries
   no `consolidatedSubmissionId` (`:67-72`), and the write-path fixtures asked
   only for the coarse branch. An implementation dropping
   `fv.snapshot_id = es.snapshot_id` passed everything. P6 promotes F42's
   Fixture C into a committed product test with the same watched-red.
5. **Control 2 accepted the right SQL with the wrong workload.** Now requires
   `compiledSqlSha256` + `canonicalParametersSha256`
   (`resolve-bindings.measurement-support.ts:534`) + template id + binding
   count, with a different-payload red case.
6. **P4's "byte equality" was undefined and unreachable.** `CommitResult` and
   `SubmissionEventRecord` carry generated ids; two fresh-database runs always
   differ. The canonical outcome document is now declared field by field, with
   each retained field required to be shown detecting a mismatch.
7. **The verdict rules contradicted themselves twice.** Replaced with an
   exhaustive ordered table; the delivery test is explicitly diagnostic.
8. *(advisory, taken)* The F33 precedent is the committed baseline artefact at
   `REPORT-F33.md:94-96`, not the frozen patch at `:31`.


## Changed from v2

Five blockers and two advisories, all upheld after I checked each against the
source. The first is the worst: v2 would have passed a candidate this project
has already rejected once.

1. **A uniformly slow candidate passed every gate.** P1 counts loops
   (`measurement-support.ts:471`) and P2 compares B2 only against itself, so
   30,000 probes with both medians at 5,000 ms scored a perfect `1.000` and
   passed. `REPORT-F29-R3.md:10-12` records exactly that shape —
   `binding_period AS NOT MATERIALIZED` made the ratio look excellent *"by
   making both states about 25 times slower"*, and only the absolute wall-clock
   leg killed it. P2b restores that leg from `BRIEF-F30.md:201`.
2. **P5 named one hash check where F34 has two, and left the artefact lying
   about its source.** `f34.ts:502` throws on the same comparison as `:568-573`,
   so fixing one leaves CI red; and `EXPECTED_SOURCE_REVISION = 'f8c22a0'`
   (`:32`) is stamped into every artefact (`:361`) while the verifier only
   checks the field is non-empty. Both checks now read the committed current-hash
   file, the revision identity is split, and each check gets its own watched-red.
   Naming one instance where a file holds two is this project's most repeated
   defect, and I did it inside the fix for it.
3. **P4's document could not be built from where v2 said it came from.**
   `submit()` returns `SubmissionActionRecord` (`application.service.ts:189`),
   which carries no issues; the failure path emits `code`, `sheetName`,
   `cellRef`, `messageKey`, `params` for blocking issues only
   (`commit.service.ts:242-252`) and **no `severity`**, which v2 required; and
   the single-currency `#N/A` warning never reaches the write call at all. Split
   into 4a, built only from what the write call emits, and 4b, labelled a
   read-path materialisation witness.
4. **P3 had no committed before-state.** v2 put that instruction inside P4 only,
   and the existing guard compares the implementation against itself across
   statistics states (`characterization.integration.test.ts:93`), so a candidate
   changing every answer identically in both states stays green. The three
   before-states and their input witnesses are now committed under
   `founder docs/F43-baseline/` before any source edit, with a committed
   comparator reading them.
5. **The verdict still called an unbuildable fixture a proved divergence.**
   Semantic fields now carry `PASS | DIVERGES | INVALID`; only `DIVERGES`
   rejects the candidate.
6. *(advisory, taken)* P6's watched-red contradicted the scope line forbidding
   changes to the visibility predicate. Stated as the one permitted temporary
   exception, restored byte-identical and never committed.
7. *(advisory, taken)* `LEFT JOIN LATERAL` appears four more times in
   `apps/api/src/data/`, not five.
