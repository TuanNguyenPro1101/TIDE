# BRIEF F41 — measure B2 through the application service, not around it

**Version 3.** v1 (`174bef8`) and v2 (`a004e72`) were each reviewed and each
returned `NO-GO` — six blockers, then three blockers and three advisories, all
twelve upheld. Two review rounds is this project's limit, so v3's corrections are
inline and this version ships. v1's six stood. Five of them dissolve because the round is now a
different round: v1 tried to *project* B2's latency from a subtraction of two
p95s, and the review showed both that the subtraction is not the quantity it
names and that the projection was never necessary. What changed is at the end.

## Revision

Written against `a004e72` on `main`; the commit adding this v3 sits on top.
Identity is internal — header, this section and the changelog must agree, and
`pnpm brief-check` enforces it. Confirm
`git diff ebc2154..HEAD -- apps packages deploy` is empty before starting; stop
only if product source moved or this document disagrees with itself.

## The correction this round is built on

F39, F40 and F41 v1 all asserted that a measurement file cannot make
`application.detail()` execute a candidate resolver, because the repository is
constructed directly. **That is false, and I wrote it three times.**

- `apps/api/src/submission/types.ts:293` — `SubmissionRepositoryFactory.forTenant()`
  returns `TenantSubmissionRepository`.
- `apps/api/src/submission/types.ts:289` — that type declares
  `readonly bindingRepository: BindingRepository`, an **interface**.
- `apps/api/src/submission/application.service.ts:105` — `detail()` passes
  `repository.bindingRepository` into `BindingService`.
- `apps/api/test/measurements/f37-support.ts:459` — the harness already
  constructs the service with its own `fixture.repositoryFactory`.

So a measurement-supplied factory whose `bindingRepository` is a decorator can
run B2's SQL through the real detail path, with **no product source change**.
That is what this round does.

**If the types do not in fact permit this**, stop and report rather than
patching product source. The claim above is mine and it has been wrong before.

## The two quantities

- **What we want to learn:** what B2 does to the latency a user waits for.
- **What we will measure:** `application.detail()` p95 with the product resolver
  and with B2's resolver, on the same fixture and database, both statistics
  states.
- **What makes them the same:** the same callable the product calls, on the same
  submission, with the candidate substituted at the interface the product
  already injects. This is not a projection and no number in this round is
  derived by subtracting one percentile from another — v1's `p95(detail) −
  p95(statement)` is not `p95(overhead)`, because percentiles do not subtract.

**Scope of "latency", stated exactly:** this measures the **application-service**
detail call. `apps/api/src/submission/submission.controller.ts:251` is where the
controller makes that call; everything it does with the result afterwards, plus
HTTP transfer and browser rendering, is outside this timer. Those are excluded, and the report must say so wherever a
number appears. v1 said "on screen"; this does not reach the screen.

## Method

Conditions as in F37 R2, F38, F39 and F40: Node `22.18.0`, ARM64, PostgreSQL
`17.10` in a worktree Compose service on `127.0.0.1:15432`, 18 entities
(1 `PARENT`, 17 `MEMBER_UNIT`), 66 periods, CASHFLOW 101 bindings, period
`2026-03`, cell C1. B2's recipe is in `founder docs/F40-results/summary.json`
under `variantManifest.B2`; take it from there rather than rewriting it.

Per statistics state, on the **same database**:

1. Build two application services from the same fixture — one with the product
   repository, one whose `bindingRepository` is a decorator executing B2's SQL.
2. Time `application.detail(submissionId)` on each: 2 discarded warm-ups, 20
   recorded observations, nearest-rank p95, in **ABBA order**
   (`main, B2, B2, main`), realised order recorded.
3. Every observation records `timingSource: 'DETAIL'` and which resolver it ran.

## Pre-committed criteria — fixed before any measurement

**Equality gates everything.** The two services must return **identical detail
results** — the materialised cell map and every error code, compared as sorted
canonical JSON with a SHA-256 witness per side. Not the resolver rows: the thing
`detail()` actually returns. A candidate that changes what the screen would show
publishes no timing number.

Then:

- `F41_B2_BELOW_3000_MS=YES` if B2's analysed detail **maximum** is
  **< 3,000 ms**.
- `F41_B2_BELOW_2000_MS=YES` if its analysed detail **p95** is **< 2,000 ms**.

**The 3-second bar is a ceiling, not a percentile.** `ENGINEERING-DECISIONS.md:654`
reads "`< 3s; p95 < 2s`", and F37 implements exactly that —
`summary.p95Ms < 2_000 && summary.maxMs < 3_000` at
`apps/api/test/measurements/f37.ts:587`. Earlier drafts used p95 for both, which
nineteen 100 ms observations and one 10,000 ms observation would have reported as
`YES` on both flags. Record and publish the maximum.
- `F41_UNANALYSED_REGRESSION` = B2 ÷ main detail p95, unanalysed state, same run.
  **> 1.20 is a `FAIL`** regardless of the analysed gain.

These are §5b's bars applied to the application-service call. Clearing them here
still does not clear §5b, because the controller, HTTP and the browser are
outside this measurement — say that beside the verdict.

Report every number whatever it is. **Never loosen any of these.** Putting B2
into `binding.repository.ts` remains **Ask first** whatever this round measures.

## Controls

**Do not reuse F40's `timing-detail`, `timing-explain` or `workload` modes.**
They read an archived F40 B1 artifact and mutate its metadata
(`resolve-bindings.f40.ts:1078`, `:1126`), so they exercise the assertion
function and never this round's live path. Build these four against the live
measurement:

1. **Both services ran the resolver they claim.** Record, per observation, the
   SHA-256 of the SQL the decorator actually executed. Assert main's equals
   `659369e6…88ade712dd029540e755d12c` and B2's equals F40's B2 hash
   `e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501`. Red case:
   wire the decorator to main's SQL and watch the B2 assertion refuse.
2. **Same submission, and the decoy must have something to hide.** Binding ids
   cannot prove this: `binding.repository.ts:286` selects bindings by
   `tv_id` and `tenant_id` only, so the parent's CASHFLOW and a unit's CASHFLOW
   carry **the same 101 binding ids**. Assert instead on the resolver input the
   detail call constructs — tenant, entity, period, scenario and binding set
   (`binding.repository.ts:410`). **There is no `snapshot` field on that input**;
   do not assert one. Red case: time the **same template for a different entity**
   and watch it refuse; a different template would only prove template
   discrimination.

   **Watermark needs a stated policy.** The C1 parent submission is `DRAFT`, so
   `application.service.ts:113` takes `snapshot?.factWatermark ?? new Date()` and
   every call gets a fresh timestamp. Byte-for-byte equality would reject a
   correct main/B2 pair; ignoring the field would weaken the contract. Pin a
   measurement-local fixed clock for the paired calls, or assert visibility
   equivalence rather than equality, and say in the report which you chose.
3. **The timer encloses the service call.** Asserting the label `DETAIL` proves
   nothing: an instrument that times only B2's SQL and writes `DETAIL` passes,
   and flipping that label to `STATEMENT` produces a red without touching the
   mistake. The negative modes must **execute the statement-only path and the
   `EXPLAIN ANALYZE` path through the same timing runner**, and the guard must
   detect that the timer did not enclose `application.detail()` — for instance by
   requiring every observation to witness the materialisation work the service
   does around the resolver. A red that only rejects a string is not this
   control.
4. **Equality can see a wrong answer.** Reuse F40's coarse fixture with its
   `voidNewest` and `voidTie` bindings through the detail path, and assert the
   **positive** witnesses first: the ordinary coarse binding shows `#N/A`, and
   both void bindings show **empty**. A fixture whose cells never reach the
   detail path would otherwise pass every mutation silently.

   Then red-case two decorators independently:

   - `EXISTS(non-void)`, which must make `voidNewest` show `#N/A`;
   - the tie ordering **reversed to `fact_id ASC`**, which must make `voidTie`
     show `#N/A`.

   **Reverse it; do not drop it.** F40's control is a reversal
   (`resolve-bindings.f40.ts:531-537`) and my draft said "dropped", which is a
   different and possibly inert break: with the tie-break removed the row
   `DISTINCT ON` selects is unspecified, so PostgreSQL may still return the right
   answer and the control would never go red. An inert break reads exactly like a
   blind fixture, and only one of the two is a finding.

   **Assert the cell changes, not merely that equality failed** — the witness is
   `voidTie` moving from empty to `#N/A`.

   The F40 coarse fixture builds its bindings in memory
   (`resolve-bindings.f40.ts:863`) and does not publish a workbook or create a
   submission, while the detail path reloads bindings and skips absent workbook
   cells (`apps/api/src/binding/binding.service.ts:773`). **Adapt the fixture so
   those cells exist on a published workbook and submission**, or the
   service-level version of this control observes nothing at all.

Watch each red, restore, paste both.

## Scope

Add one measurement file under `apps/api/test/measurements/` and
`founder docs/REPORT-F41.md` with its results directory. Change no product
source, no shared measurement helper, no threshold, no existing measurement
script, no `AGENTS.md`, no `CLAUDE.md`. **No patch to
`binding.repository.ts`, temporary or otherwise** — the decorator is a
measurement-local implementation of an existing interface, which is a different
thing. A defect found in `apps/api/src/data/` is reported, not fixed. Tags
`poc-demo-1` (`e375657`) and `poc-demo-2` (`84caf1c`) are frozen; prove they did
not move.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. The
founder's primary stack is up on 5432, 8080, 8081 and 9000 — **do not stop it**;
use `127.0.0.1:15432`. Node `22.18.0`. No cluster, registry, image, egress or git
history.

`founder docs/REPORT-F40.md:101` records a `pnpm` provisioner workaround the F40
round needed; a fresh worktree may not have it. If setup blocks you, say so and
stop on that step rather than working around it silently.

`tools/agent/worktree.sh new f41-detail-b2`, then `tools/agent/dispose.sh` and
the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F41.md`, machine-readable first:

```
F41_EQUALITY=PASS | FAIL
F41_MAIN_ANALYSED_DETAIL_P95_MS=<number> | NA
F41_MAIN_ANALYSED_DETAIL_MAX_MS=<number> | NA
F41_B2_ANALYSED_DETAIL_P95_MS=<number> | NA
F41_B2_ANALYSED_DETAIL_MAX_MS=<number> | NA
F41_MAIN_UNANALYSED_DETAIL_P95_MS=<number> | NA
F41_B2_UNANALYSED_DETAIL_P95_MS=<number> | NA
F41_UNANALYSED_REGRESSION=<ratio> | NA
F41_B2_BELOW_3000_MS=YES | NO | NA
F41_B2_BELOW_2000_MS=YES | NO | NA
F41_TIMING_SOURCE=DETAIL
F41_SCOPE=APPLICATION_SERVICE
```

`NA` wherever equality gated the measurement. Then the conditions block, both
raw observation arrays with the realised ABBA order, the two SQL hashes, the four
controls red and restored, and **what you could not do.**

## Ask first

Stop and ask before changing anything under `apps/api/src/` or `packages/`,
patching the repository, adding a dependency, or if this brief contradicts
`AGENTS.md` or a package `AGENTS.md`.

## What this round may not conclude

It does not clear §5b: the controller, HTTP transfer and browser rendering are
outside it. It says nothing about the submit path, which R5 requires the server
to recalculate and where F37's C3 shows a separate problem at p95
`6,021.727 ms` under five concurrent submits. It says nothing about x86_64, a
third template, or the plan flip itself.

## Changed from v1

Six blockers, all upheld. Five dissolve because the design changed:

1. **`p95(detail) − p95(statement)` is not `p95(overhead)`.** Percentiles do not
   subtract, and the review supplied a counterexample where the difference reads
   1000 ms while the **p95 of the per-invocation overheads** is 0 — one
   invocation did carry 1000 ms of overhead. No number in v2 is a
   difference of percentiles.
2. **The projection was never necessary.** `SubmissionRepositoryFactory` returns
   a type whose `bindingRepository` is an interface, and the harness already
   supplies its own factory, so B2 can run through the real detail path. My
   claim that it could not appeared in F39, F40 and F41 v1 and was wrong all
   three times.
3. **"On screen" overstated the timer.** The scope is the application-service
   call; the controller, HTTP and the browser are named and excluded.
4. **The identity control was blind.** Bindings are selected by `tv_id` and
   `tenant_id`, so a neighbouring entity's submission carries the same 101
   binding ids and would have passed. The control now asserts the full resolver
   input, and its red case is the same template on a different entity.
5. **F40's inherited controls read an archived artifact** and mutate metadata, so
   they can go red and restore without observing this round at all. All four
   controls are rebuilt against the live path.
6. **The verdict arithmetic accepted negative and zero overheads.** That
   apparatus is gone entirely.


## Changed from v2

Three blockers and three advisories, all upheld and fixed inline — two review
rounds is the limit.

1. **The 3-second bar is a ceiling, not a percentile.** `ENGINEERING-DECISIONS.md:654`
   reads "`< 3s; p95 < 2s`" and F37 implements `maxMs < 3_000 && p95Ms < 2_000`
   (`f37.ts:587`). v2 used p95 for both, so nineteen 100 ms observations and one
   10,000 ms observation would have published `YES` on both flags. The maximum is
   now measured, reported and used for the 3-second flag.
2. **The tie control was misdescribed and would have been inert.** F40 reverses
   the ordering to `fact_id ASC` (`resolve-bindings.f40.ts:531-537`); v2 said
   "dropped". With the tie-break removed the selected row is unspecified, so
   PostgreSQL may still answer correctly and the control would never redden. It
   now reverses, and asserts the `voidTie` cell moving from empty to `#N/A`
   rather than merely that equality failed.
3. **The timing-source control proved a label, not the timer's boundary.** An
   instrument timing only B2's SQL while writing `DETAIL` passed it. The negative
   modes now run the statement-only and `EXPLAIN ANALYZE` paths through the same
   runner, and the guard must detect that the timer did not enclose
   `application.detail()`.
4. **The coarse fixture needs a service-level adaptation.** F40 builds its
   bindings in memory without publishing a workbook or creating a submission
   (`resolve-bindings.f40.ts:863`), and the detail path skips absent workbook
   cells (`binding.service.ts:773`), so the control would have observed nothing.
   Positive witnesses are now asserted before any mutation.
5. **The identity control named a field that does not exist.** The resolver input
   has no `snapshot` (`binding.repository.ts:410`). And the watermark is freshly
   generated per call for a `DRAFT` submission
   (`application.service.ts:113`), so the brief now requires a fixed clock or an
   explicit visibility-equivalence check rather than byte equality.
6. **The v1 changelog misstated the counterexample**: the p95 of the
   per-invocation overheads was zero, not every invocation's overhead.
