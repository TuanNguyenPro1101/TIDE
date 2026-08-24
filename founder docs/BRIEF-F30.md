# BRIEF-F30 — join the coordinates before touching the facts

**Revision.** `main` is `e2231e3`; **`origin/main` is `031ec4e` and three commits
are local and unpushed.** CI is green on all four jobs for `031ec4e` ([run
32683703887](https://github.com/TuanNguyenPro1101/TIDE/actions/runs/32683703887)),
so CI has not seen the two commits above it. The single commit adding this brief
and `BRIEF-S5.md` sits on top of `3cbec02` — one commit, not the two v1 claimed.

**This is v2.** v1 was NO-GO on ten counts, all mine. Three changed the round's
shape and you should know them before reading further:

- **The gate contradicted itself.** v1 set a root-buffer ceiling of 14,100 *and*
  anchored its wall-clock bar to the 106.591 ms cell that Round 3's candidate 2
  reached at 159 facts. That cell used **119,786** root shared hit blocks. The
  cell demonstrating one leg failed the other by 8.5×. I had the buffer numbers
  on screen and read only the baseline files.
- **I named one file when the helper has two callers.**
  `periodCoordinateCtes()` is imported by `binding.repository.ts:460` **and**
  `submission.repository.ts:842`, which is `getCellHistory` — a path the delivery
  test proves through the ingress. v1 declared that file out of scope while
  authorising a change that would alter it.
- **The round would have measured the path that did not fail.** The CI failure
  happened on a cold pod moments after a rollout. v1 discarded the first
  executions as warm-up.

**Read `founder docs/REPORT-F29-R3.md` first**, including *"Orchestrator
verification"* at the end, which I added at merge and which contains three
findings the round itself did not state. This brief is built on them.

**Danger zone.** `apps/api/src/data/` gets human review line by line. Unlike F29
Round 3, this round makes a **real** source change. A defect you find outside the
scope below is **reported, not fixed**.

---

## Where F29 left this

Three rounds established the following, all measured and committed:

- `ANALYZE entity_edge` flips the join order in `resolveBindings`. Fact probes go
  **725 → 381,570**; the `entity_scope` CTE Scan goes from 1 loop to 3,634.
- The three volumes run **three different plans**: 159 facts on the
  381,570-probe side, 359 on a 69,195-probe middle plan, 1,159 on the 725-probe
  side. **Demo scale has always run the bad plan, and the planner is not
  monotonic in volume.**
- Round 3 screened `entity_scope AS NOT MATERIALIZED` and `binding_period AS NOT
  MATERIALIZED`. **Both are dead.** Candidate 2 reached **525 probes and
  106.591 ms** at 159 — better than the best plan measured anywhere in F29 — and
  took the 1,159 good cell from 70.964 ms to 1,765.792 ms. It **relocated** the
  pathology instead of lifting it.

## Why this is P0, stated accurately

The CI run that was red before the push died at `deploy/delivery-test.sh:2653`,
and the API pod's log says why: `tide-submit-recalc` **failed** with
`{"code":"57014"}` after two retries, four `canceling statement due to statement
timeout`, then `PROCESSING → DRAFT` carrying `failure_code=WORKER_LOST` while the
test waited for `MIN_CASH_COMMENT_REQUIRED`.

**v1 called this a correctness defect. That overstated it and I am correcting
it.** No wrong figure was approved and no wrong data was committed — the worker
retried, the reconciler returned the submission to `DRAFT`, and D28's fail-safe
did exactly what it was designed to do. What this is:

- an **availability** defect;
- a **workflow-outcome** defect — the submission ends in a different state than it
  should;
- a **user-facing semantic failure** — the user does not receive the business
  refusal they earned, they receive a lost worker.

That is still P0. It is not a reason to say the financial data is wrong, and
saying so would obscure the fact that the fail-safe is working.

## The candidate

Build **explicit coordinate relations** that join the request, the binding
period, the period scope and the entity scope into a materialised set **before**
any `fact_value` partition is probed, then join the facts once against that set.

The current shape, which you should open rather than take from me:

- `binding.repository.ts:546` — `candidates` joins `request_methods` ×
  `binding_period` (`:558`) × `period_scope` (`:562`) × `entity_scope` (`:566`),
  and only then `fact_value` (`:567`).
- `binding.repository.ts:634` — `coarse_candidates` repeats the same four-way
  join, referencing `binding_period` at `:649` and `entity_scope` at `:657`.
- `entity_scope` is defined at `:506` and referenced **twice**, so PostgreSQL
  materialises it and no consumer restriction reaches it.
- `binding_period` is built by `periodCoordinateCtes()` in
  `period-coordinate.ts:73`, and it carries `binding_id` — the correlation Round 2
  named. Referenced at `binding.repository.ts:465`, `:558`, `:649` and
  `period-coordinate.ts:92`.

### Specify the relation before you write it

`apps/api/src/data/` is a danger zone, and "join the coordinates before the
facts" is a sentence, not a design. Two competent implementers would produce two
different queries and both could claim to have followed it. **Write these down in
your report before you write SQL, and stop if any of them is not decidable from
the source:**

- one coordinate relation, or two — one for `candidates` and one for
  `coarse_candidates`;
- the **key** of each relation and its expected **multiplicity** — exactly what
  one row means, and what guarantees two rows cannot collapse or duplicate;
- the columns each row carries: `binding_id`, entity, period and `fiscal_year`,
  `fact_watermark`, `snapshot_id`, `agg_method`, `period_start_date`;
- how the coarse path's `period_ancestors` roll-up is preserved;
- whether materialisation is an explicit `AS MATERIALIZED` or an expectation that
  the planner will do it — **say which, and if it is the latter, say what makes
  it reliable.**

### The helper has two callers, and only one is in scope

`periodCoordinateCtes()` is imported by **`binding.repository.ts:460` and
`submission.repository.ts:842`**. The second is `getCellHistory`, whose own
`candidates` CTE at `submission.repository.ts:931` repeats the same four-way
join, and which the delivery test proves through the ingress
(`cell history through ingress: HTTP 200 cell=Dòng tiền!B31`).

So changing `period-coordinate.ts` changes cell history. Choose one, and say
which in your report:

- **(a)** leave `periodCoordinateCtes()` byte-identical and add a new helper used
  only by the resolver; or
- **(b)** change the shared helper — in which case `getCellHistory` is **in
  scope**, needs its own correctness evidence, and needs a before/after
  measurement in the same session.

**Either way the round must prove cell history is unchanged.** Silently altering
a second endpoint is the failure this project has already paid for three times.

**Files that may change:** `binding.repository.ts`, `period-coordinate.ts`, and
under option (b) `submission.repository.ts`. Nothing else in `apps/api/src/`. If
the shape needs a fourth, **stop and say so**.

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
`apps/api/test/measurements/resolve-bindings.equality.ts` — nine scalar cases and
the batch baseline at `resolve-bindings.batch-equality.baseline.json` (witnesses
11/22/33/44 on live scopes, 55/66 on pinned children).

**Add one control they do not have.** `resolveBindings` takes
`readonly BindingRecord[]` with **no uniqueness contract**, and the existing batch
case at `equality.ts:356` passes four *distinct* bindings. So nothing today
exercises a duplicate binding in one batch — and explicit coordinate
materialisation is exactly the kind of change that alters duplicate semantics,
because the current outer `UNION` silently absorbs them.

Add an adversarial case that passes **the same binding twice** in one batch, with
a witness value that makes a dropped row and a doubled row distinguishable from
the correct answer. Record what `main` returns for it **before** you change
anything — that is the baseline, whatever it turns out to be. If you conclude the
input should instead be de-duplicated before the SQL, that is a **contract change
and Ask first**: report it, do not implement it.

**A candidate that changes the answer is dead regardless of speed.** If equality
fails, that is the finding: report and stop.

## The gate

**Every comparison is same-session and relative.** v1 hardcoded 133.2 ms and
88.7 ms from Round 3's artefacts; those came from a different session and — worse
— from a **one warm-up** protocol, while this round uses two. Cross-session
absolutes are not proof. So the round measures `main` itself, first, in the same
session, on the same databases and topology, and everything below compares
against that.

**Baseline pass:** measure unmodified `main` at **159, 359 and 1,159** facts,
both statistics states, using the full protocol below. These are your
denominators.

| leg | threshold | kind |
|---|---|---|
| scalar + batch equality, including the duplicate-binding control | must pass, run first | hard |
| cell history unchanged (see option (a)/(b) above) | must pass | hard |
| **no regression:** each cell's median ≤ **1.25 ×** the same-session `main` median for that exact `(volume, state)` | every one of six cells | hard |
| **statistics insensitivity:** analysed ÷ unanalysed median ≤ **1.25×** | each of the three volumes | hard |
| **no buffer regression:** `Shared Hit + Shared Read` blocks ≤ **1.25 ×** the same-session `main` value for that cell | every cell | hard |
| temp read/written blocks | must stay **0**, as they are on `main` today | hard |
| `submission.commit.integration.test.ts` | median of **3** runs ≤ **1.25 ×** median of 3 runs on `main`, same machine, same session | hard |
| **improvement target:** 159 and 359, both states, ≤ **1.25 ×** the same-session `main` **1,159 unanalysed** median | policy, not pass/fail | founder decides |

**Three volumes, not two. 359 is mandatory and is a blocker if omitted.** F29
proved 159, 359 and 1,159 are three *different* plan fingerprints. Two endpoints
cannot bound a midpoint when the planner is not monotonic: a candidate can pass
159 and 1,159 and sit on a plan cliff at 359. v1 excluded it to keep the round
small and that was a false economy.

**Both — now all three — volumes must pass.** A win at one volume and a loss at
another is a **fail, not a trade**. `fact_value` is INSERT-only, so volume only
grows; a query that wins at 159 and loses at 1,159 wins today and loses
permanently. That rule exists because Round 3's candidate 2 would otherwise have
looked attractive.

**The improvement target is where the round earns its keep**, and it is
deliberately not a hard leg. The principle behind it: the smaller database must
not be slower than the larger one on its good plan. On `main` today it is —
159 unanalysed takes 707.535 ms against 70.964 ms at 1,159, and 726,678 root
shared hits against 7,047. **Report the number even when it misses.** A change
that takes 159 from 707 ms to 200 ms fails this target and is still a large win,
and whether it ships is my call, not something I can decide from the word "fail".

### Buffers are a diagnostic, not an invariant

v1 made root `Shared Hit Blocks` a hard ceiling of 14,100 and that was wrong in
two ways at once. It contradicted v1's own wall-clock anchor — Round 3's fastest
159 cell, 106.591 ms, used **119,786** — and it treats one resource axis as if it
were the whole cost. A plan can trade buffer hits for CPU, for temp spill, or for
parallel workers, and hits alone would not see it.

So: buffers are gated **relatively, against this session's own `main`**, on
`Shared Hit + Shared Read` rather than hits alone, with temp blocks pinned at
zero. And record, per cell, as evidence rather than as gate legs:

- `Workers Planned` and `Workers Launched` — if these change, wall-clock and
  resource numbers are no longer comparable across cells, and you must say so;
- JIT presence and timings;
- total `Actual Loops` and total `Actual Rows × Actual Loops` over **every** node
  whose `Relation Name` starts with `fact_value_`, found by walking the tree, not
  by locating a named branch;
- the scan type and index name of every such node.

**No counter here is claimed to be ungameable.** A loop sum is what F26 gamed;
`rows × loops` reads **0** in exactly the pathological cells, because the 381,570
probes emit no rows. That is why wall-clock and the full-suite test are the two
guards that decide, and everything else is evidence for a human.

**If a counter becomes unmeasurable because the shape changed, report it as
unmeasurable. Never as zero, and never let a zero satisfy a ceiling.** Round 3
lost two counters this way: `NOT MATERIALIZED` deletes the `CTE Scan` node, and
moving `fiscal_year` above the fact scans blinded the probe locator. F30 rewrites
precisely those CTEs, so expect it.

## Execution protocol

- One fresh private database per `(variant, volume)`. `measure()` calls
  `createTestDatabase()` per volume — `resolve-bindings.volume.ts:91`.
- Per database: populate → `ANALYZE` the five named tables → **record the first
  cold execution on its own** → two excluded warm-ups → three recorded warm
  observations → `ANALYZE entity_edge` **exactly once** → record the first cold
  execution again → two excluded warm-ups → three recorded warm observations.

### The cold execution is not warm-up to be thrown away

**This is the correction that matters most in the protocol.** The production
failure this round exists to fix happened on a *cold pod, seconds after a
rollout* — `statement_timeout` fired on the first real requests, and the green CI
run still shows two 20-second `curl` timeouts on `GET /api/submissions/:id`
immediately after `kubectl rollout restart`, absorbed by a 30-attempt retry
budget. v1 discarded the first executions, which would have measured the one path
that has never failed.

So:

- **Record the first execution of each state separately** and report it. Never
  fold it into the warm median.
- **Stop condition, not a ceiling I can name honestly:** if any candidate cold
  execution exceeds **10 seconds**, report it prominently and treat the candidate
  as not shippable regardless of its warm numbers. `statement_timeout` is 30,000
  ms and `SUBMIT_TIMEOUT_MS` is 15,000 ms in the delivery path; a warm-fast
  candidate whose first submit blows either of those has not fixed the defect,
  it has moved it out of the measurement.
- Report `main`'s cold executions too, so the comparison exists.

### Everything else

- **Two warm-ups, not one.** Round 3's invalid cell was `[228.037, 180.121,
  179.018]` — a first-observation outlier with the other two 0.6% apart. Two
  warm-ups is a reasonable choice for steady-state measurement. **It is not proof
  that warm-up was the cause**; the triplet is consistent with that reading, it
  does not establish it, and this brief is not claiming otherwise. Decided here,
  before the measurement, not after seeing a spread.
- A cell whose max relative spread exceeds **±20%** is **invalid**, not a pass and
  not a fail. Remeasure once on a fresh database; if still invalid, report it as
  invalid and say what you could not conclude.
- **Measure all three volumes even if the first fails.** Round 3 could fail-fast
  because it was screening two candidates against each other; F30 has one, and
  the relocation question is unanswerable from a single volume.
- Retain the full raw `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT
  JSON)` for every recorded state under `founder docs/F30-plans/`, with the same
  manifest fields Round 3 used.
- You may extend `resolve-bindings.measurement-support.ts`, but it is **shared
  with Round 1's merged characterisation guard**. That guard must still pass
  unchanged, you must say in your report that you touched a shared instrument,
  and you must not fork a second copy of it.

### If the candidate dies, the source goes back

v1 did not say this and it is the difference between a clean handback and a
danger-zone diff nobody asked for. **If any hard leg fails, restore
`binding.repository.ts`, `period-coordinate.ts` and `submission.repository.ts`
byte-identical to `main`** — paste the `sha256` of each before and after, and
`git status --short` showing nothing — and commit only the report, the plans and
any instrument change. **Only a candidate that passes every hard leg leaves its
source change on the branch**, and even then it is handed back, not merged.

## Stop conditions

Hand back rather than working around it if:

- equality fails;
- the shape needs a source file beyond the three named above, an index, or a
  migration;
- the duplicate-binding control shows `main` itself is ambiguous — that is a
  contract question and it is *Ask first*, not something to design around;
- Round 1's characterisation guard fails after your instrument change;
- you conclude the coordinate-relation shape is the wrong idea. **Say so.** Two
  candidates have already died here and a third honest death is a good outcome —
  far better than an implementation that passes a gate I designed badly.

If your measurements contradict something in this brief, **say so plainly**.
Every F29 round corrected me at least once and each correction was cheaper than
the round it saved.

## Acceptance

- `pnpm lint`, `pnpm typecheck`, `pnpm licence-check`, `pnpm dep-check` — exit 0.
- `pnpm -F api test` green.
- `submission.commit.integration.test.ts` measured as **the median of three runs
  before and three runs after, on your machine, in this session**, with the exact
  command pasted. A single duration is too noisy to carry a 1.25× gate. For
  orientation only, and explicitly **not** an acceptance value: 25,441 ms clean
  and 219,470 ms under F26 on my laptop, 44,749 ms on the CI runner.
- Equality green — including the duplicate-binding control — run before
  performance.
- Cell history proved unchanged.
- Every gate cell reported as pass / fail / **invalid**, with its conditions, and
  the improvement target reported as a number whether or not it is met.
- Cold executions reported separately from warm medians.
- Raw plans and manifests committed.
- The restoration evidence above if any hard leg failed.

**Do not run `deploy/delivery-test.sh`** — CI is my leg and it runs on the
founder's push. **Do not merge and do not push.** Whether a survivor ships is the
founder's decision.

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
