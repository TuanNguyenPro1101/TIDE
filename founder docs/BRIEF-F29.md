# Brief F29 — instruments first, then attribution, then a narrow screen

**Third version. Codex reviewed the first two and found faults in both; all of
them were mine and all are corrected here, in the open.** A brief that quietly
fixes itself teaches nobody, and this file is read by whichever model is
cheapest that week.

**Hand out Round 1 only.** Round 2 depends on Round 1's repaired instruments.
Round 3 must not start if Round 2's attribution does not hold. Do not take all
three at once.

---

## Corrections from review, so nobody inherits the errors

**v1 got the diagnosis wrong.** It said `entity_edge` is joined three times by
"the recursive walk" at `:501`, `:518`, `:529`. Only **`:501`** is inside the
recursion — `subtree`, declared `:493`. **`:518` and `:529` are the ordinary
`PARENT` and `CHILDREN` branches of `entity_scope` (`:506`)**, not recursive.
And the measured workload reports **`subtree = 0`**: the recursion emits no
rows, so it cannot be the fan-out source.

**v1's guard was the F26 trap again** — probe count as sole acceptance, with the
threshold chosen after printing the measurements.

**v2 still had six faults**, and they are why this version exists:

1. It told the round to start PostgreSQL **from the primary checkout**, which
   `AGENTS.md:248` says `dispose.sh` refuses to clean. That is telling a round to
   create something it cannot dispose of.
2. Its guard did not say what it guards, at what volume, or with what structural
   number — and it contradicted itself: "two measurements" at one line, "three
   ratios" at another.
3. Its batch-equality case had a weak decoy. **90 of 101 bindings resolve
   nothing** in the demo workbook (`resolved_values = 11`), so a full-batch
   baseline is ~89% empty entries and stays green when two empties swap.
4. Round 2 captured plans only at 1,159 facts, then demanded an explanation of
   the 159/359/1,159 cliff. It cannot answer with data it does not collect.
5. Round 3 said "prototype in a fixture", which invites copying ~300 lines of
   SQL and then measuring a copy that may have drifted from the real query.
6. Round 3 required `submission.commit.integration.test.ts` not to regress —
   but a candidate living only in a fixture is not on that test's code path, so
   the check proves nothing. A green proxy.

**And a measurement error of mine.** v2 called 21,329 ms and 294.99 s
"historical, therefore legitimately fixed in advance". They were measured on
**Node v26.5.0**, my shell, while this brief mandates **Node 22.18.0**. They are
context, not acceptance. See *Baselines* below.

## What is established, and what is not

**Established.** `ANALYZE entity_edge` alone flips the plan: ~74 ms / 725 probes
→ ~2,440 ms / 381,570 probes at 1,159 facts, three runs. Ten other tables the
query touches are neutral at 72–75 ms. That is causality and it is solid.

**Not established.** *Why.* The better-supported reading — from Codex and the
committed F21 plans — is a **join-order cliff**: `entity_scope` estimated at 15
rows against 99 actual and scanned once; after `ANALYZE`, estimated at 35, still
wrong, but enough to move it inner where it is rescanned **6,363 times**. The
deeper cause is the planner not seeing the `binding_id` correlation between
`request_methods`, `binding_period`, `period_scope` and `entity_scope`.

**Nobody has the plan pair that proves which node flips first.** Round 2 gets
it. Treat the paragraph above as a hypothesis.

## Structural facts worth having before you start

`entity_scope` is referenced **twice** — `:566` in `candidates`, `:657` in
`coarse_candidates`. PostgreSQL materialises a CTE referenced more than once, so
consumer restrictions never reach it. That is why `NOT MATERIALIZED` is Round
3's first candidate.

`entity_scope` is five branches joined by **four `UNION`** (deduplicating).
`entity_edge` has `PRIMARY KEY (hv_id, child_entity_id)` and
`entity_edge_parent_idx (hv_id, parent_entity_id)`.

---

# Round 1 — repair the instruments, then land a characterisation guard

Test-only. No product code.

## What this round is NOT

**It does not close F21 or F29, and it does not disarm anything.** The guard it
lands is a **characterisation test**: it freezes today's behaviour, is **green
on today's code**, and fails only if the sensitivity gets *worse*. A real fix
must later tighten its ceilings. Say this in a comment beside the test, or the
next person deletes it as a flaky performance test.

Calling it "the landmine guard" — as v2 did — overstates it. It makes an
invisible property into a tracked number. That is worth having and it is not a
fix.

## Part A — the equality instrument resolves one binding at a time

`resolve-bindings.equality.ts:158` defines a `resolve` helper taking **a single
`BindingRecord`**; all nine cases call it that way. It proves per-binding
correctness and **cannot see a mis-association across the 101 bindings
production resolves in one call** — a value landing on the wrong binding, a
watermark or snapshot bleeding between scopes, a duplicated or dropped row.

I cited `equal:true` from this fixture as evidence the F27 change was safe. It
proves less than I implied.

Add batch coverage, and **the decoy must be distinguishable**:

1. **A live mixed-scope batch.** Seed facts — as `insertMatrixFacts` already
   does for the nine cases — so that `SELF`, `PARENT`, `CHILDREN` and `SUBTREE`
   bindings all resolve to **different, non-empty, binding-identifiable**
   values. A batch that is 89% empty cannot tell a swap from a match.
2. **A separate pinned-children batch**, because pinned resolution is a
   different call shape and would not be exercised by the first.

**Commit a canonical sorted JSON baseline**, not only a hash. A hash reports
red fast and tells you nothing about where; the JSON is what makes a failure
diagnosable.

**Watched red, and the break must be a real one:** swap the resolved values
between **two bindings that hold distinct values**. Reordering an array is not a
control — the canonical sort would absorb it. Paste the failing output verbatim,
then restore.

Keep the nine existing cases. Do not regenerate their baseline.

## Part B — `volume.ts` reports two executions as one row

It times `resolveMs` around a real `resolveBindings` call (`:265`), then runs
the captured SQL **again** under `EXPLAIN`. Every row of every table I have
published pairs wall-clock from one execution with a probe count from another.
Usually the same plan; not the same observation.

Either make a row one observation, or **label the two columns as separate
executions in the output itself**. Silently pairing them is what is banned.

Keep `resolveMs` as the honest timing and keep it distinct from `EXPLAIN
ANALYZE` execution time, which is inflated 14–55% on plans with millions of node
executions.

## Part C — the guard, three legs, all numbers fixed now

**Volume: 159 facts.** Cheapest, and the ratio is visible there.

**Six observations, one database.** Create and populate once, then:
three `resolveBindings` unanalysed → `ANALYZE entity_edge` **once** → three
analysed. Report all six. (v2 said "two measurements" in one place and "three
ratios" in another; six is the number.)

Three legs, and **no single one is sufficient** — probe count alone is what let
F26 through:

| leg | assertion | number, pre-committed now |
|---|---|---|
| **Output** | resolution identical in both states | exact equality; any difference is a far worse bug than slowness |
| **Structural** | candidate probes, analysed state | **≤ 460,000** (today 381,570, ~20% headroom) |
| **Wall-clock** | median analysed ÷ median unanalysed | **≤ 10×** (today 7.16×, ~28% headroom) |

The structural leg **does not discriminate at 159 facts** — both states report
381,570 probes there. It is a regression ceiling, not a detector. Say so beside
it so nobody later mistakes it for the thing that catches the bug.

**If the three unanalysed observations spread by more than ±20%, a ratio guard
is the wrong instrument.** Say so and propose a different leg. **Do not widen
the ceiling** — a threshold moved to make a measurement pass is a failed round.

### Where it lives

Report its runtime and say which suite it belongs in. Fast enough for the
default API suite, put it there; otherwise put it where CI's `validate` job
still runs it and **say so**. A guard nobody runs is not a guard.

### Answer in writing

**What wrong answer would this guard still accept?** One that passes when
`resolveBindings` returns nothing, or when the fixture analysed neither state,
is not measuring what it claims.

## Round 1 — acceptance

- Part A's two batch cases, the canonical JSON baselines, and the watched-red
  output verbatim from a **value swap**.
- Part B's repaired or relabelled instrument.
- Part C's guard, six observations, the spread, all three legs, runtime, chosen
  suite, and the wrong-answer answer.
- **Baselines re-taken under Node 22.18.0** — see below.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`.

---

# Round 2 — attribution, and nothing else

Measurement only. **No prototype, no product change, no optimisation.** Do not
start until Round 1 is merged.

## What to capture

On **three** freshly created databases. On each one, capture raw
`EXPLAIN (ANALYZE, BUFFERS, SETTINGS, FORMAT JSON)`:

| volume | statistics state | why |
|---|---|---|
| 159 | five tables analysed | the cliff question |
| 359 | five tables analysed | the cliff question |
| 1,159 | five tables analysed | the fast state |
| 1,159 | **+ `entity_edge`** | the slow state |

Four plans per database, twelve in all. Commit them as files, as
`founder docs/F21-plans/` already does.

**"Five tables analysed" means the state `F27_ANALYZE=1` produces** —
`tenant, entity, period, indicator, fact_value`, at
`apps/api/test/measurements/resolve-bindings.volume.ts:98`. The slow state is
that plus `ANALYZE entity_edge`.

**`SETTINGS` is required**, so the three databases are demonstrably compared
under the same planner configuration. **The instrument does not emit it today** —
`resolve-bindings.measurement-support.ts:195` runs
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. That module is shared with Round 1's
merged guard, so **you are authorised to add `SETTINGS` to it**, on two
conditions: the guard must still pass unchanged, and you must say in your report
that you touched a shared instrument. Do not fork a second copy of it.

**Prove the statistics state rather than assuming it.** Round 1's guard already
asserts `last_analyze` and `last_autoanalyze` are null before and non-null after
(`apps/api/test/resolve-bindings.characterization.integration.test.ts`). Do the
same here: for every one of the twelve captures, record `last_analyze` and
`last_autoanalyze` for `entity_edge` **beside the plan**. A pair of plans whose
statistics state was not what the filename claims is worse than no plans —
autovacuum is not expected to touch a 3-row table, but *expected* is not
*verified*.

## What to report

- Estimated against actual rows at `requests`, `request_methods`,
  `binding_period`, `period_scope`, `entity_scope`.
- **The first node whose join order differs between the 1,159 pair.** This is
  the headline.
- Loops on `entity_scope`; loops on each `fact_value` partition.
- Planning time, execution time, JIT time; shared hits and reads.
- `pg_class.reltuples` and `relpages` for `entity_edge`, plus its `pg_stats`
  rows, in both states.

## The two questions, answered on the first two lines

1. **Which node flips first, and is the cause a join-order change around
   `entity_scope`, or something else?**
2. **The non-monotonic run** — 159 at 728 ms, 359 at 277 ms, 1,159 at 74 ms, all
   with `entity_edge` unanalysed, *faster with more data*. Which volume sits on
   which side of which plan cliff? If the plans do not answer it, **say they do
   not** and record it unresolved rather than reasoning past it.

### What counts as the three databases disagreeing, fixed now

Not a judgement call. They disagree if **either**:

- the **first diverging node** is not the same node on all three; or
- loops on `entity_scope` in the slow state differ by more than **±10%** across
  the three.

If they disagree by that definition, **say so and stop** — Round 3's candidates
were chosen against a stable attribution, and screening them against an unstable
one wastes the round. That is a finding about measurement, and it is worth more
than a confident answer built on three results that do not agree.

## Round 2 — what it may not do

No change to `binding.repository.ts`. No `NOT MATERIALIZED`, no `UNION ALL`, no
index, no schema change, no `ANALYZE` in any population path, no dependency. If
a fix becomes irresistible while reading the plans, **write it down and stop.**

---

# Round 3 — screen two cheap candidates, with a kill gate

**Only if Round 2's attribution holds.** If Round 2 says the flip is not a
join-order change around `entity_scope`, stop and hand back: these candidates
were chosen against that reading.

## How to prototype — this is locked

**Do not copy the query into a fixture.** ~300 lines of SQL transcribed by hand
stops being the query you are trying to measure.

Instead: **apply a temporary, uncommitted patch to
`apps/api/src/data/binding.repository.ts`**, run the measurement, then restore
and **prove the tree is clean** — paste `git status --short` showing nothing.
That is the method I used for the F26 A/B and it is the only one that measures
the real statement.

The patch is never committed. `binding.repository.ts` on your branch must be
byte-identical to `main` when you hand back.

## The two candidates, in order, measured separately

1. **`entity_scope AS NOT MATERIALIZED`.** One word. It is referenced twice, so
   PostgreSQL materialises it and consumer restrictions never reach it;
   inlining may push `binding_id` into each branch. Risk: the scope computation
   is then done twice, and one bad plan can become another.
2. **The four outer `UNION`s of `entity_scope` → `UNION ALL`.** You must prove
   **two** things, not one: that the branches cannot overlap each other — they
   filter on mutually exclusive `r.entity_scope` values, and `pinned_children`
   is guarded by `consolidatedSubmissionId` — **and that no single branch can
   emit a duplicate on its own**, since the outer `UNION` is currently absorbing
   both. **Keep `UNION` inside the recursive `subtree`**: that one is cycle
   protection.

Do not stack them and report one number.

## Matrix, deliberately small

Two candidates plus baseline × 159 and 1,159 facts × `entity_edge` unanalysed and
analysed = twelve measurements, three warm observations each.

**3,000 facts, 19 entities and multi-version relevant facts are deliberately NOT
in this round.** They run only on a survivor. A round that measures everything
about a candidate that dies at the first gate has spent a day proving nothing.

## Kill gate, pre-committed now

A candidate must clear **all three**, not the ratio alone — a stable plan that
still fires hundreds of thousands of probes will die on a 2-CPU runner:

- **wall-clock**: analysed ÷ unanalysed ratio **≤ 1.25×** at both volumes;
- **structural**: candidate probes in the analysed state **materially below**
  381,570 — report the number; a candidate that only stabilises the ratio by
  making the fast state slower is dead;
- **output**: identical to baseline under **Round 1's batch equality**, not only
  the nine per-binding cases.

Fail any one and the candidate is dead. Report the number and stop measuring it.
Do not tune it, do not combine candidates, do not try a third volume hoping it
improves.

## What Round 3 does NOT check, and why

**`submission.commit.integration.test.ts` is not an acceptance for this round.**
A candidate that exists only under a temporary patch during measurement is not
on that test's code path in the committed tree, so running it would be a green
proxy proving nothing. It becomes an acceptance in the implementation round, if
there is one.

## Round 3 — acceptance

- Per candidate: the twelve-cell table with conditions, all three gate numbers,
  alive or dead.
- Batch equality for any survivor.
- `git status --short` empty, pasted, proving no patch survived.
- A recommendation, including **"neither works, here is what I would try
  next"** — that is a good outcome.

**Do not implement anything for real, however good the numbers look.** Whether a
survivor ships is the founder's decision.

---

## Baselines, and why they are not what v2 said

`submission.commit.integration.test.ts` at **21,329 ms** and the whole API suite
at **294.99 s** were measured on **Node v26.5.0** — my shell — while every round
here must run **Node 22.18.0**. They are **historical context only. Do not treat
them as acceptance.**

Round 1 must re-take both under Node 22.18.0, in one session, and record them as
the new baseline. From then on the acceptance for later rounds is
**before/after in the same session under the same Node**, and a regression means
**more than 10%** on the isolated file. An absolute "must not regress" against a
single observation from a different runtime will flake, and a flaky gate is one
nobody trusts.

## Machine state

**Run Compose from your own worktree**, not from the primary checkout. `AGENTS.md`
requires each round to own its compose project, and `dispose.sh` **refuses to run
in the primary checkout** (`AGENTS.md:248`) — so a PostgreSQL you start there is
one you cannot clean up. v2 told you to do exactly that; it was wrong.

```bash
docker compose up -d postgres     # from YOUR worktree
# ... work ...
tools/agent/dispose.sh            # from YOUR worktree
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

The measurement fixtures create and drop their own databases inside whatever
PostgreSQL they connect to, so a per-worktree instance is fine.

Branch from `main` as you find it; it is one commit ahead of any revision named
here by the time you read it. `origin/main` is at `284f2cc`: `validate`,
`Gate 1` and `images` **green**, `Kubernetes delivery path` **red** — the old
F21 leg, `GET /submissions/:id` past the runner's 20 s poll ceiling. **Not yours
to chase.**

Ports 8080, 8081, 5432, 9000, 18080 are free; no containers, no k3d cluster, no
stray dev server, no `pgboss` client. `feature/f28-analyse-populate` and its
worktree exist and are **not merged** — do not build on them, do not delete
them.

## Ask first — all rounds

`resolveBindings` committed to a branch · anything else in `apps/api/src/data/`
committed · a new index · any schema change or migration · `packages/db/src/seed.ts`
· any `ANALYZE` in a population path — **F28's approach is withdrawn, do not
reintroduce it in any scope** · a cache of any kind · a planner GUC, extended
statistics, or any extension · any pre-committed threshold above · a new
dependency.

## Reporting

Per round: what you did, the rule IDs, every control's output verbatim, the
tables with their conditions, and **what you could not do.** Commit on your own
branch; do not commit to `main`, do not merge, do not push. **Do not run
`deploy/delivery-test.sh`** — CI is my leg.

## On the numbers in this brief

Every measurement here is mine, from 2026-08-23, on the conditions stated. **I
have been wrong about this query three times in one day** — a threshold that
rewarded a 5.1× regression, an attribution to recursion the source does not
support, and a 43 ms figure that depended on one table being unanalysed. Two
reviews have since found eight more faults in my own briefs. Treat my framing as
a starting position. **If your round contradicts something here, that is the
round working** — say so plainly and I will correct the brief, as I have twice.
