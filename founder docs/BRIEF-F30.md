# BRIEF-F30 — join the coordinates before touching the facts

**Revision.** `main` is `3cbec02`; `origin/main` is the same, and CI is **green
on all four jobs** for `031ec4e` ([run
32683703887](https://github.com/TuanNguyenPro1101/TIDE/actions/runs/32683703887)).
The commit adding this brief and its sibling `BRIEF-S5.md` sits on top of
`3cbec02`, so this brief is two commits behind itself the moment you read it.

**Read `founder docs/REPORT-F29-R3.md` first**, including the section
*"Orchestrator verification"* at the end, which I added at merge and which
contains three findings the round itself did not state. This brief is built on
them.

**Danger zone.** `apps/api/src/data/` gets human review line by line. Unlike
F29 Round 3, this round makes a **real, committed** source change — not a
temporary patch. A defect you find outside the scope below is **reported, not
fixed**.

---

## Where F29 left this

Three rounds established the following, all measured and committed:

- `ANALYZE entity_edge` flips the join order in `resolveBindings`. Fact probes
  go **725 → 381,570**; the `entity_scope` CTE Scan goes from 1 loop to 3,634.
- The three volumes run **three different plans**: 159 facts on the
  381,570-probe side, 359 on a 69,195-probe middle plan, 1,159 on the 725-probe
  side. **Demo scale has always run the bad plan.**
- Round 3 screened `entity_scope AS NOT MATERIALIZED` and `binding_period AS NOT
  MATERIALIZED` under a kill gate. **Both are dead.** Candidate 2 was the
  instructive one: at 159 facts it reached **525 probes and 106.591 ms**, better
  than the best plan measured anywhere in F29 — and at 1,159 it took the good
  cell from 70.964 ms to 1,765.792 ms. It **relocated** the pathology instead of
  lifting it.

And since the merge, one more fact that changes the priority. The CI run that
was red before the push died at `deploy/delivery-test.sh:2653`, and the API
pod's own log says why: `tide-submit-recalc` **failed** with `{"code":"57014"}`
after two retries, four `canceling statement due to statement timeout` errors,
and the submission landed back in `DRAFT` carrying `failure_code=WORKER_LOST`
while the test was waiting for `MIN_CASH_COMMENT_REQUIRED`.

**So this is not only a latency problem.** Past `statement_timeout` the
submission does not arrive late — it arrives with a *different answer* than the
business refusal the user should have seen. That is why F30 outranks everything
else on the board.

## The candidate

Build **explicit coordinate relations** that join the request, the binding
period, the period scope and the entity scope into a materialised set **before**
any `fact_value` partition is probed, then join the facts once against that set.

The current shape, which you should open rather than take from me:

- `apps/api/src/data/binding.repository.ts:546` — `candidates` joins
  `request_methods` × `binding_period` (`:558`) × `period_scope` (`:562`) ×
  `entity_scope` (`:566`) and only then `fact_value` (`:567`).
- `apps/api/src/data/binding.repository.ts:634` — `coarse_candidates` repeats
  the same four-way join, referencing `binding_period` at `:649` and
  `entity_scope` at `:657`.
- `entity_scope` is defined at `:506` and referenced **twice**, so PostgreSQL
  materialises it and no consumer restriction reaches it.
- `binding_period` is **not** defined in that file. It is built by
  `periodCoordinateCtes()` in `apps/api/src/data/period-coordinate.ts:73`, and
  it is the CTE that carries `binding_id` — the correlation Round 2 named as the
  proximate cause. It is referenced at `binding.repository.ts:465`, `:558`,
  `:649` and `period-coordinate.ts:92`.

**Two files may change: `binding.repository.ts` and `period-coordinate.ts`.**
Nothing else in `apps/api/src/` may change. If the shape you need requires a
third file, **stop and say so** rather than widening the round yourself.

## Hard bans

Not one of these counts as a fix, and each has already cost this project a
round:

- No `ANALYZE` anywhere in product code or a population path. **F28 did that and
  made the API suite 2.15× slower.**
- No planner GUC, no `pg_hint_plan`, no extension. PostgreSQL 17 vanilla.
- No raising `statement_timeout`, `SUBMIT_TIMEOUT_MS`, any poll budget, or any
  test timeout. **Never loosen a pre-committed threshold.**
- No new index, no migration, no schema change. That is `packages/db/`, it is a
  danger zone, and it is a different round. If your measurements say an index is
  the answer, **that is a finding — report it and stop.**
- No `MATERIALIZED` hint added to buy a number without a plan reason you can
  state. F26 passed its acceptance by replacing index probes with
  `coarse_fact_rows AS MATERIALIZED` and was a 5.1× regression.

## Equality comes first, every time

Run the merged instruments **before** any performance work:
`apps/api/test/measurements/resolve-bindings.equality.ts`, which covers the nine
scalar cases and the batch baseline at
`resolve-bindings.batch-equality.baseline.json` (witnesses 11/22/33/44 on live
scopes, 55/66 on pinned children).

**A candidate that changes the answer is dead regardless of speed, and finding
out first is cheaper.** If equality fails, that is the finding: report and stop.

## The gate — every number fixed before the measurement

All six thresholds below are derived from figures already committed in
`founder docs/F29-screen-plans/`. None was chosen after seeing an F30 number.
**Both volumes must pass. A win at one volume and a loss at the other is a
fail, not a trade** — fact counts only ever grow, so a change that wins at 159
and loses at 1,159 wins today and loses permanently. That rule exists because
Round 3's candidate 2 would otherwise have looked attractive.

| leg | threshold | where the anchor comes from |
|---|---|---|
| scalar + batch equality | must pass, run first | merged instruments |
| wall clock, 159 facts, **both** statistics states | ≤ **133.2 ms** | 1.25 × 106.591 ms, which Round 3's candidate 2 actually reached at 159 — so this bar is demonstrated, not hypothetical |
| wall clock, 1,159 facts, **both** states | ≤ **88.7 ms** | 1.25 × the 70.964 ms baseline good cell |
| statistics ratio, each volume | ≤ **1.25×** | insensitivity to `ANALYZE entity_edge` is the actual goal |
| root `Shared Hit Blocks`, both volumes, **both** states | ≤ **14,100** | 2 × the 7,047 measured at 1,159 unanalysed — the only genuinely healthy cell in all of F29. The 2× is a **policy allowance and not observation-anchored**; I am saying so rather than dressing it as measurement |
| `submission.commit.integration.test.ts` | ≤ **1.25 × your own `main` baseline** | must be measured on **your** machine, before and after, same session |

That last row is not a proxy. Unlike F29 Round 3, this change is real source and
**is** on that test's code path, so the test measures the candidate. Measure
`main` first and paste both numbers — do not compare against my laptop. For
reference only, and explicitly **not** an acceptance value: 25,441 ms clean and
219,470 ms under F26 on my machine, 44,749 ms on the CI runner.

### Why root shared hits, and not the counters F29 used

Round 3 produced a finding that decides this brief's instrument design: **a
structural counter a candidate can delete is not a gate.** Two died there.
`NOT MATERIALIZED` inlined the CTE, so the `CTE Scan` node vanished and
`candidateEntityScope` reported `nodeCount: 0` in both states; and moving
`fiscal_year` above the fact scans made the probe locator report `0`. **A zero
meaning *unmeasurable* looks exactly like a zero meaning *fixed*.**

F30 restructures precisely those CTEs, so `candidateEntityScopeLoops` and any
counter keyed on an alias named `candidates` will very likely become meaningless.
Therefore:

- The gate is anchored on **root-level `Shared Hit Blocks`**, which counts buffer
  accesses for the whole statement and survives any CTE renaming. It is also not
  gameable the way a loop sum is: Round 3 showed sequential scans on fact
  partitions in every cell, up to 9,765 loops, and `factPartitionProbes` is a sum
  of `Actual Loops`.
- Also record, as diagnostics rather than gate legs: total `Actual Loops` and
  total `Actual Rows × Actual Loops` over **every** node whose `Relation Name`
  starts with `fact_value_`, anywhere in the plan, found by walking the tree —
  not by locating a named branch.
- **If a counter becomes unmeasurable because the shape changed, report it as
  unmeasurable. Never report it as zero, and never let a zero satisfy a
  ceiling.**

## Execution protocol

Round 3's protocol, with one correction it earned:

- One fresh private database per `(variant, volume)`. `measure()` calls
  `createTestDatabase()` per volume — see
  `apps/api/test/measurements/resolve-bindings.volume.ts:91`.
- Per database: populate → `ANALYZE` the five named tables → **two** excluded
  warm-ups → three recorded unanalysed observations → `ANALYZE entity_edge`
  **exactly once** → **two** excluded warm-ups → three recorded analysed
  observations.
- **Two warm-ups, not one.** Round 3's invalid cell was `[228.037, 180.121,
  179.018]` — a first-observation outlier with the other two 0.6% apart. That is
  insufficient warm-up, not instability. This change is decided here, before the
  measurement, and not after seeing a spread.
- A cell whose max relative spread exceeds **±20%** is **invalid**, not a pass
  and not a fail. Remeasure it once on a fresh database; if it is still invalid,
  report it as invalid and say what you could not conclude.
- **Measure both volumes even if the first one fails.** Round 3 could fail-fast
  because it was screening two candidates against each other; F30 has one, and
  the anti-relocation rule above is unanswerable from a single volume. A cell
  that fails is still a number I need.
- **Report the numbers on a failure, not just the verdict.** A change that takes
  159 from 707.535 ms to, say, 200 ms in both states fails this gate and is still
  a large win. Whether a near-miss ships is my call, and I cannot make it from
  the word "fail".
- Volumes: **159 and 1,159 only.** 359, 3,000 facts and the 19-entity shape are
  explicitly out of this round; they run only on a survivor.
- Retain the full raw `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT
  JSON)` for every recorded state under `founder docs/F30-plans/`, with the same
  manifest fields Round 3 used.
- You may extend
  `apps/api/test/measurements/resolve-bindings.measurement-support.ts`, but it is
  **shared with Round 1's merged characterisation guard**. That guard must still
  pass unchanged, you must say in your report that you touched a shared
  instrument, and you must not fork a second copy of it.

## Stop conditions

Hand back rather than working around it if:

- equality fails;
- the shape needs a third source file, an index, or a migration;
- Round 1's characterisation guard fails after your instrument change;
- you conclude the coordinate-relation shape is the wrong idea. **Say so.** Two
  candidates have already died here and a third honest death is a good outcome —
  far better than an implementation that passes a gate I designed badly.

If your measurements contradict something in this brief, **say so plainly**.
Every F29 round corrected me at least once and each correction was cheaper than
the round it saved.

## Acceptance

- `pnpm lint`, `pnpm typecheck`, `pnpm licence-check`, `pnpm dep-check` — exit 0.
- `pnpm -F api test` green, with the `submission.commit` before/after numbers.
- Equality green, run before performance.
- Every gate cell reported as pass / fail / **invalid**, with its conditions.
- Raw plans and manifests committed.

**Do not run `deploy/delivery-test.sh`** — CI is my leg and it runs on the
founder's push. **Do not merge and do not push.** Whether a survivor ships is
the founder's decision, not this round's; hand back the branch and the evidence.

## Machine state, measured just now

- **Free:** no containers running; 5432, 8080, 8081, 9000, 15432 and 18080 all
  unbound; one worktree only; no k3d cluster; no stray API process; no `pgboss`
  client.
- That may not still be true when you start. If 5432 is taken,
  `POSTGRES_HOST_PORT` overrides the host binding (`docker-compose.yml:9`) and
  15432/15433 were free at the time of writing. **If the port you started on
  disappears mid-round, do not move — finish on the port you began with, or your
  cells stop being comparable to each other.**
- Work in your own worktree — `tools/agent/worktree.sh new f30-coordinates` —
  because `dispose.sh` refuses to run in the primary checkout.
- Node **`22.18.0`** (`.nvmrc`). Round 3's numbers were taken on this laptop,
  arm64, Node 22.18.0, PostgreSQL 17.10; match that or your cells are not
  comparable to the anchors above.

## Before you hand back

```bash
git status --short
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Commit on your own branch. Report what changed, the rule IDs it rests on, every
control's output verbatim, and **what you could not do** — including "this shape
does not work, here is what I would try next".
