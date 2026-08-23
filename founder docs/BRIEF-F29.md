# Brief F29 — instruments first, then attribution, then a narrow screen

**This replaces the version of this file dated 2026-08-23 morning. That version
was wrong in two ways and Codex's review caught both.** They are corrected
below, in the open, because a brief that quietly fixes itself teaches nobody.

Three rounds, **run in sequence**, one worktree each. All three need PostgreSQL
on 5432, so they must not overlap. **None of them may change
`resolveBindings`.** Round 3 does not start unless Round 2's attribution holds.

---

## What the previous version got wrong

**1. The diagnosis.** It said `entity_edge` is joined "three times by the
recursive walk at `:501`, `:518`, `:529`" and that mis-estimating the recursion
causes the 526× fan-out. Only **`:501`** is inside the recursive CTE — `subtree`,
declared at `:493`. **`:518` and `:529` are the ordinary `PARENT` and `CHILDREN`
branches of `entity_scope` (`:506`)**, not recursive at all.

And the measured workload reports **`subtree = 0`**. The recursion produces no
rows. It cannot be the source of the fan-out, and I asserted it was.

**2. The guard.** It made **probe count the sole acceptance**, which is the
exact trap that let F26 through — F26 cut probes 625,695 → 1 and cost 5.1×
wall-clock. Worse, it printed the measurements and *then* picked the threshold
from them. A threshold chosen after seeing the result is not a pre-committed
threshold, whatever it is called.

## What is actually established

`ANALYZE entity_edge` alone flips the plan: ~74 ms / 725 probes → ~2,440 ms /
381,570 probes at 1,159 facts, reproduced three times. Of eleven tables the
query touches, only that one does it; the other ten stay at 72–75 ms. That is
**causality**, and it is solid.

**Attribution is not established.** The better-supported reading, from Codex and
from the committed F21 plans, is a **join-order cliff**: before `ANALYZE`,
`entity_scope` is estimated at 15 rows against 99 actual and scanned **once**;
after, it is estimated at 35 — still wrong — but enough to move it to the inner
side, where it is rescanned **6,363 times**. The deeper cause is that the
planner cannot see the correlation on `binding_id` between `request_methods`,
`binding_period`, `period_scope` and `entity_scope`.

**Nobody has the plan pair that would prove which node flips first.** Round 2
exists to get it. Do not treat the paragraph above as settled.

## One structural fact worth knowing before you start

`entity_scope` is referenced **twice** — `:566` inside `candidates` and `:657`
inside `coarse_candidates`. PostgreSQL materialises a CTE referenced more than
once, so consumer-side restrictions are not pushed into it. That makes
`NOT MATERIALIZED` a one-word candidate fix aimed squarely at the 6,363-time
rescan, and it is why Round 3 screens it before anything larger.

`entity_scope` is five branches joined by **four `UNION`** (deduplicating), not
`UNION ALL`. `entity_edge` has `PRIMARY KEY (hv_id, child_entity_id)` and
`entity_edge_parent_idx (hv_id, parent_entity_id)`.

---

# Round 1 — repair the instruments, then guard the landmine

Test-only. No product code. This round exists because **two instruments I have
been quoting are weaker than I claimed**, and every later round depends on them.

## Part A — the equality instrument resolves one binding at a time

`apps/api/test/measurements/resolve-bindings.equality.ts:158` defines a `resolve`
helper taking **a single `BindingRecord`**. All nine cases call it that way. So
the fixture proves per-binding correctness and **cannot see a mis-association
across the 101 bindings production actually resolves in one call** — wrong
binding paired with a value, watermark or snapshot bleeding between scopes,
duplicate or dropped rows under batching.

I quoted `equal:true` from this fixture as evidence that the F27 change was
safe. It proves less than I implied.

Add a **batch** case: resolve **all** published bindings in one
`resolveBindings` call, and compare against a committed baseline of the whole
result — a stable hash or a sorted serialisation, your choice, but it must be
sensitive to which binding each value landed on.

**Watch it red on purpose.** Perturb the association — swap two bindings'
results in a local patch, or drop one row — run it, **paste the failing output
verbatim**, restore. If it cannot be made to fail that way, the new case is
inert and that is a finding.

Keep the nine existing cases. Do not regenerate their baseline.

## Part B — `volume.ts` reports two executions as one row

`apps/api/test/measurements/resolve-bindings.volume.ts` times `resolveMs` around
a real `resolveBindings` call (`:265`), then runs the captured SQL again under
`EXPLAIN`. Every row of every table I have published pairs **wall-clock from one
execution with a probe count from another**. Usually the same plan; not the same
observation.

Fix it so a row is one observation, or — if capturing both from one execution is
not possible without the instrumentation distorting the timing — **label the two
columns as separate executions and say so in the output itself**. Either is
acceptable. Silently pairing them is not.

While you are there: `EXPLAIN ANALYZE` execution time is inflated 14–55% on
plans with millions of node executions. Keep reporting `resolveMs` as the honest
number and keep them clearly distinct.

## Part C — the guard, and it has three legs

A guard on this needs all three. **No single proxy is enough, and probe count
alone is what let F26 through.**

1. **Output.** Resolution results must be **identical** in the unanalysed and
   analysed states. If analysing a table changes a returned figure, that is a
   far worse bug than slowness and this is the cheapest place it would surface.
2. **Structure.** Candidate probe count in the analysed state, against a
   ceiling.
3. **Wall-clock.** The **ratio** of analysed to unanalysed `resolveMs`, measured
   in one session on one database. A ratio inside one process is comparable
   across machines in a way absolute milliseconds are not.

**One database, two measurements**: create it once, populate, measure, `ANALYZE
entity_edge`, measure again. Do not build two databases.

### Thresholds, and here is which are which

Pre-committed **now**, before this round measures anything:

- **The ratio ceiling is 10×.** Today's measured ratio at 159 facts is 7.16×
  (728 ms against 5,210 ms). Ten gives roughly 28% headroom.
- **Measure the ratio three times and report all three plus the spread.** If it
  varies by more than ±20% across the three, **a ratio guard is the wrong
  instrument** — say so and propose another leg rather than widening the
  ceiling. A threshold moved to make a measurement pass is a failed round.

Historical, and therefore legitimately fixed in advance because they predate
this round:

- `apps/api/test/submission.commit.integration.test.ts` runs in **21,329 ms**
  isolated, and the whole API suite in **294.99 s**, both on current `main`,
  2026-08-23, Apple silicon, 10 CPUs, Compose PostgreSQL 17. **Neither may
  regress.** Run the isolated file before and after, in one session.

The guard is a **characterisation test**. It does not stop anyone running
`ANALYZE`; it turns an invisible property into a tracked number and fails if the
sensitivity grows. Say that in a comment beside it, or the next person will
delete it as a flaky performance test.

### Where it lives

Report its runtime and say which suite it belongs in. Fast enough for the
default API suite — put it there. If not, put it where CI's `validate` job still
runs it and **say so**. A guard nobody runs is not a guard.

### The question you must answer in writing

**What wrong answer would this guard still accept?** A guard that passes when
`resolveBindings` returns nothing, or when the fixture analysed neither state,
is not measuring what it claims.

## Round 1 — acceptance

- Part A's batch case, its baseline, and its watched-red output verbatim.
- Part B's repaired or relabelled instrument.
- Part C's guard, its three legs, the three ratio measurements and their spread,
  its runtime and chosen suite, and your answer to the wrong-answer question.
- The isolated file and whole-suite durations, before and after, against 21,329
  ms and 294.99 s.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`.

---

# Round 2 — attribution, and nothing else

Measurement only. **No prototype, no product change, no optimisation of any
kind.** Its whole deliverable is a pair of plans and a sentence.

Do not start until Round 1's instrument repairs are merged, because this round
depends on them.

## What to produce

On **three** freshly created databases, and on each one:

1. Populate to 1,159 facts through the instrument.
2. `ANALYZE tenant, entity, period, indicator, fact_value` — the state that
   currently gives ~74 ms.
3. Capture the **raw JSON** `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` plan.
4. `ANALYZE entity_edge`.
5. Capture the raw JSON plan again.

Commit both plans per database, as files, the way `founder docs/F21-plans/`
already does.

## What to report from them

- Estimated against actual rows at `requests`, `request_methods`,
  `binding_period`, `period_scope` and `entity_scope`.
- **The first node whose join order differs between the two plans.** This is the
  round's headline.
- Loops on `entity_scope`, and loops on each `fact_value` partition.
- Planning time, execution time, JIT time.
- Shared hits and reads.
- `pg_class.reltuples` and `relpages` for `entity_edge`, plus its `pg_stats`
  rows, in both states.

## The question, answered in one line at the top

**Which node flips first, and is the cause a join-order change around
`entity_scope`, or something else?**

If all three databases do not agree, say so — that is a finding about
measurement stability and it changes Round 3.

## Also settle the non-monotonic row

My published table has 159 facts at 728 ms, 359 at 277 ms and 1,159 at 74 ms in
the unanalysed state — **faster with more data**, which I cannot explain. Codex
reads it as a plan cliff rather than anything about cost growth. Use the plans
to say which volume sits on which side of which cliff, or say plainly that the
plans do not answer it.

## Round 2 — what it may not do

No change to `binding.repository.ts`. No `NOT MATERIALIZED`, no `UNION ALL`, no
index, no schema change, no `ANALYZE` in any population path, no dependency. If
an obvious fix becomes irresistible while reading the plans, **write it down and
stop** — Round 3 is where it gets measured.

---

# Round 3 — screen two cheap candidates, with a kill gate

**Only if Round 2's attribution holds.** If Round 2 says the flip is not a
join-order change around `entity_scope`, stop and hand back — the candidates
below were chosen against that reading and a different reading needs different
candidates.

Prototype **in a fixture**, not in `binding.repository.ts`.

## The two candidates, in order

1. **`entity_scope AS NOT MATERIALIZED`.** One word. `entity_scope` is
   referenced twice, so PostgreSQL materialises it by default and consumer
   restrictions never reach it. Inlining may let `binding_id` push down into
   each branch. Risk: the scope computation is then done twice, and one bad plan
   can become another.
2. **The outer `UNION`s of `entity_scope` → `UNION ALL`.** The branches filter
   on mutually exclusive values of `r.entity_scope`, so they look disjoint — but
   **prove it rather than assume it**, including that `pinned_children` cannot
   produce a tuple the `CHILDREN` branch also produces. **Keep `UNION` inside
   the recursive `subtree`**; that one is cycle protection.

Measure them **separately**. Do not stack both and report one number.

## Matrix, deliberately small

Two candidates plus baseline × 159 and 1,159 facts × `entity_edge` unanalysed and
analysed = twelve measurements, three warm observations each.

**The full matrix — 3,000 facts, 19 entities, relevant multi-version facts — is
deliberately NOT in this round.** It runs only on a survivor. A round that
measures everything about a candidate that dies on the first gate has spent a
day proving nothing.

## Kill gate, pre-committed now

A candidate that does not bring the analysed/unanalysed `resolveMs` ratio to
**1.25× or better at both volumes** is **dead**. Report the number and stop
measuring it. Do not tune it, do not combine it with the other, do not measure
it at a third volume hoping it improves.

A candidate that passes must also:

- return results identical to baseline under **Round 1's batch equality case**,
  not only the nine per-binding ones;
- not regress `submission.commit.integration.test.ts` past 21,329 ms.

## Round 3 — acceptance

- Per candidate: the twelve-cell table with conditions, the ratio at both
  volumes, alive or dead against the gate.
- Batch equality for any survivor.
- A recommendation, including **"neither works, here is what I would try
  next"** if that is the answer. That is a good outcome.

**Do not implement anything for real, however good the numbers look.** Whether a
survivor ships is the founder's decision.

---

## Ask first — all three rounds

`resolveBindings` outside a fixture · anything else in `apps/api/src/data/` ·
a new index · any schema change or migration · `packages/db/src/seed.ts` · any
`ANALYZE` in a population path — **F28's approach is withdrawn, do not
reintroduce it in any scope** · a cache of any kind · a planner GUC, extended
statistics, or any extension · any pre-committed threshold above · a new
dependency.

## Reporting

Per round: what you did, the rule IDs, every control's output verbatim, the
tables with their conditions, and **what you could not do.** Commit on your own
branch; do not commit to `main`, do not merge, do not push.

Before handing back each round: `tools/agent/dispose.sh`, then

```bash
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

**Do not run `deploy/delivery-test.sh`.** CI is my leg.

---

## Machine state

Branch from `main` as you find it. `main` is **`9bb599c`** plus this rewrite, so
it is one ahead of any revision named here by the time you read it.

`origin/main` is at `284f2cc`: `validate` **green**, `Gate 1` **green**,
`images` **green**, `Kubernetes delivery path` **red**. That red is the old F21
leg — `GET /submissions/:id` past the runner's 20 s poll ceiling — and **it is
not yours to chase.**

- Ports **8080, 8081, 5432, 9000, 18080 free.** No containers, no k3d cluster,
  no stray dev server, no `pgboss` client. Docker daemon up.
- `docker compose up -d postgres` from the primary checkout. The fixtures create
  and drop their own databases.
- Node **`22.18.0`** (`.nvmrc`). **Use it.** Every number quoted here is from my
  shell on v26.5.0; PostgreSQL-side figures have agreed within 1–2% across
  versions, but say which you used.
- `feature/f28-analyse-populate` and its worktree exist and are **not merged**.
  Do not build on them, do not delete them.

## On the numbers in this brief

Every measurement quoted above is mine, from 2026-08-23, on the conditions
stated. **I have been wrong about this query three times in one day** — a
threshold that rewarded a 5.1× regression, an attribution to recursion that the
source does not support, and a 43 ms figure that turned out to depend on one
table being unanalysed. Treat my framing as a starting position, not a
conclusion. **If a round of yours contradicts something here, that is the round
working.** Say so plainly and I will correct the brief, as I have here.
