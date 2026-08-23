# Brief F29 — instruments first, then attribution, then a narrow screen

**Fifth version. Codex has reviewed four of them and found faults in every one;
all were mine and all are corrected here, in the open.** A brief that
quietly fixes itself teaches nobody, and this file is read by whichever model is
cheapest that week.

**Round 1 merged as `9386135`. Round 2 merged as `b58d7f6` and its attribution
holds, so Round 3 is unblocked. Hand out Round 3 only.**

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

**Round 2 settled it and the hypothesis held.** Twelve committed plans in
`founder docs/F29-plans/`, three replicates × four states, fingerprints identical
within a state and different between states. `ANALYZE entity_edge` moves the
`candidates` branch from *join all four scopes, then probe facts* to *join
`period_scope` × `request_methods`, then repeatedly join `entity_scope` ×
`binding_period` × `fact_value`*: candidate `entity_scope` loops **1 → 3,634**,
fact probes **725 → 381,570**.

**And the non-monotonic run is three different plans, not one plan behaving
oddly** — 159 on the 381,570-probe side, 359 on a 69,195-probe middle plan,
1,159 on the 725-probe side, medians 710 / 271 / 72 ms. So **demo scale has
always run the bad plan**; the 725-probe plan is an island at 1,159, not the
general case.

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

Measurement only. **No prototype, no product change, no optimisation.** The
deliverable is twelve committed raw JSON plans, their manifests, and answers to
two questions.

## Database topology — nine databases, not three

**This is the fix that matters most.** v3 said "three databases, four plans
each". That is incompatible with the instrument and, worse, it would not
reproduce the numbers it exists to explain: `measure()` calls
`createTestDatabase()` **per volume** (`resolve-bindings.volume.ts:91`), and
every historical figure — 728 ms at 159, 277 ms at 359, 74 ms at 1,159 — came
from a database freshly created at that volume. Growing one database 159 → 359
→ 1,159 adds insertion order, cache state, physical layout and stale-statistics
differences, so the plans would describe a different experiment from the timings.

So: **three replicate sets, three fresh databases each.**

| per replicate set | database | captures |
|---|---|---|
| 1 | fresh, populated to **159** | five-table state → 1 plan |
| 2 | fresh, populated to **359** | five-table state → 1 plan |
| 3 | fresh, populated to **1,159** | five-table state → 1 plan, then `ANALYZE entity_edge` → 1 plan |

Nine databases, **twelve plans**, three replicates of four.

**Always re-run the five-table `ANALYZE` after the final population step for
that database**, so the state is the one the filename claims rather than
whatever survived an earlier step.

No `entity_edge`-analysed capture is needed at 159 or 359; the two questions do
not require them.

## What to capture

`EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)`.

`VERBOSE` is new in this version: it supplies aliases and qualified output
identifiers, without which naming a node unambiguously is guesswork.

**The instrument does not emit `SETTINGS` or `VERBOSE` today** —
`resolve-bindings.measurement-support.ts:195` runs
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. That module is **shared with Round
1's merged guard**, so you are authorised to extend it, on two conditions: the
guard must still pass unchanged, and you must say in your report that you
touched a shared instrument. **Do not fork a second copy of it.**

**`SETTINGS` alone is not a configuration manifest.** It reports only
planner-affecting values that *differ from PostgreSQL's built-in defaults*, so an
empty `Settings` block proves nothing. Capture a `pg_settings` manifest once per
database as well: `jit`, `jit_above_cost`, `work_mem`, `effective_cache_size`,
`random_page_cost`, `seq_page_cost`, `effective_io_concurrency`,
`join_collapse_limit`, `from_collapse_limit`, `geqo`, `geqo_threshold`,
`plan_cache_mode`, `max_parallel_workers_per_gather`,
`recursive_worktable_factor`.

Commit the **full raw plan**, not a reduced node summary, as files, the way
`founder docs/F21-plans/` already does.

### Prove the statistics state, all of it

v3 recorded `last_analyze` for `entity_edge` only. That proves the trigger
transition and **not** that the five tables were analysed as claimed. Beside
every plan, record:

- `last_analyze` and `last_autoanalyze` for **all six** named tables — `tenant`,
  `entity`, `period`, `indicator`, `fact_value`, `entity_edge`;
- the same for **every `fact_value` partition**. `ANALYZE` on a partitioned
  parent samples the hierarchy and recurses into partitions; the artefact should
  show that it happened rather than assume it;
- whether `pg_stats` rows exist for each relation;
- `reltuples` and `relpages` for the fact parent **and each partition**, not only
  `entity_edge`.

Fact-table size and statistics are the variable that changes across 159/359/
1,159, so for the non-monotonic question these are the evidence, not background.

### Workload manifest, beside every plan

A raw plan is not self-proving. Record:

- PostgreSQL server version;
- exact fact count and per-partition counts;
- binding count — expected **101**;
- resolution result — expected **11** facts, **101** periods, **112** rows;
- **SHA-256 of the compiled SQL** and **SHA-256 of the canonical parameters**.
  `measurement-support.ts:170` already captures the exact SQL and parameters the
  repository executed and reuses them for `EXPLAIN`; hashing them makes that
  equivalence visible in the artefact instead of asserted in prose;
- `repositoryExecutionMs`, explicitly labelled as separate from `EXPLAIN`
  execution time;
- capture order, and whether this is the first or second execution on that
  database.

## Comparing two plans — normalised, or it is not reproducible

"The first diverging node" is not yet a reproducible instruction, and that is my
fault. `entity_scope` is scanned by **both** `candidates` (`:566`) and
`coarse_candidates` (`:657`), each `fact_value` partition is scanned more than
once, and "first" depends on traversal direction and JSON child order.

Define it mechanically:

1. **Locate the `candidates` branch** by the fact scan carrying the
   `fiscal_year` predicate.
2. **Normalise each node** to a structural signature: `Node Type`, `Join Type`,
   `Parent Relationship`, `Relation Name`, `Alias`, `Index Name`, `CTE Name`, and
   the ordered signatures of its children.
3. **Exclude** costs, estimates, actual rows, loops, timing and buffers from that
   signature. Those are what you are trying to explain; they cannot be part of
   the key.
4. **Walk from the candidate-branch root**, deterministic depth-first in
   child-array order.
5. **Report the first mismatching JSON path** and both normalised signatures.
6. **Separately report the first join whose ordered child anchors differ.** That
   is the join-order attribution; the two are not the same question.

Report `entity_scope` loops **separately for the candidate and coarse
branches**. One combined number is ambiguous.

## What else to report

- Estimated against actual rows at `requests`, `request_methods`,
  `binding_period`, `period_scope`, `entity_scope`.
- Loops on each `fact_value` partition, and the relation and index names used.
- Planning time, execution time, and the JIT block — or an explicit **"JIT
  absent"**.
- Shared hits and reads, at the root and per branch.
- Rows removed by filter and join filter.
- Worker counts if any parallel node appears.
- Normalised plan fingerprint, and the candidate and coarse branch fingerprints
  separately.

## The execution-order bias, and say it in the report

On the 1,159 database the slow capture **necessarily follows** the fast one, so
buffers are warm in the slow state's favour. That does not change which plan the
planner picks, but it does mean **those two execution times are not a clean A/B**.

Use the pair for **plan attribution only**. Round 3 is the performance screen.
Keep `repositoryExecutionMs` as the honest wall number and keep it distinct from
`EXPLAIN ANALYZE` execution time, which is instrumented and inflates when
millions of node operations are measured.

## The two questions, answered on the first two lines

1. **Which node flips first, and is the cause a join-order change around
   `entity_scope`, or something else?**
2. **The non-monotonic run** — 159 at 728 ms, 359 at 277 ms, 1,159 at 74 ms, all
   with `entity_edge` unanalysed, *faster with more data*. Which volume sits on
   which side of which plan cliff? **If the plans do not answer it, say they do
   not** and record it unresolved rather than reasoning past it.

If all three volume plans have distinct fingerprints matching their timings, the
cliff is identified. If the fingerprints match while the timings stay
728/277/74, the plans do not explain it — and saying so is a good outcome.

### What counts as the three replicates disagreeing, fixed now

v3 said `entity_scope` loops must agree within **±10%**. That was the wrong kind
of threshold for the quantity: `Actual Loops` is **structural**, not a noisy
wall-clock measurement, and with deterministic seed data and the same plan it
should be **identical**. Applying a timing tolerance to an executor count is the
same category error as F26's — matching the tolerance to the wrong quantity —
pointing the other way.

The replicates agree only if, **for each state**, all three are **exactly
equal** on:

- the normalised plan fingerprint;
- candidate-branch and coarse-branch `entity_scope` loop counts;
- candidate fact-partition probe counts.

Any inequality means they disagree: **say so and stop.** Round 3's candidates
were chosen against a stable attribution and screening them against an unstable
one wastes the round.

**If a parallel node appears**, record worker counts and define the aggregate
**before** measuring. Do not introduce a tolerance afterwards to absorb it.
Percentage tolerances belong to wall-clock numbers, never to executor loops.

## Round 2 — what it may not do

No change to `binding.repository.ts`. No `NOT MATERIALIZED`, no `UNION ALL`, no
index, no schema change, no `ANALYZE` in any population path, no dependency, no
planner GUC. Extending the shared measurement module with `VERBOSE`/`SETTINGS`
and manifest capture is the **only** code change authorised, and Round 1's guard
must still pass.

If a fix becomes irresistible while reading the plans, **write it down and
stop.**


# Round 3 — screen two cheap candidates, with a kill gate

**Fifth review applied.** Codex returned NO-GO on the previous version with six
mandatory fixes; all six are below and all were mine. The most important: my
probe ceiling was gameable, my "same fingerprint" conclusion was stronger than
the evidence, and the second candidate has been replaced.

**Only if Round 2's attribution holds.** It does — `b58d7f6`.

## How to prototype — this is locked

**Do not copy the query into a fixture.** ~300 lines of SQL transcribed by hand
stops being the query you are trying to measure.

Apply a **temporary, uncommitted patch**, run the measurement, restore, and
**prove the tree is clean** — paste `git status --short` showing nothing.

The patch may touch **exactly two files**, and only these:

- `apps/api/src/data/binding.repository.ts` (candidate 1);
- `apps/api/src/data/period-coordinate.ts` (candidate 2).

Both must be byte-identical to `main` when you hand back.

## The two candidates, measured separately, never stacked

**1. `entity_scope AS NOT MATERIALIZED`** (`binding.repository.ts:506`).
Referenced twice — `:566` in `candidates`, `:657` in `coarse_candidates` — so
PostgreSQL materialises it and consumer restrictions never reach it. Inlining may
push `binding_id` into each branch. Risk: the scope computation is then done
twice, and one bad plan can become another.

**2. `binding_period AS NOT MATERIALIZED`** (`period-coordinate.ts:73`).
**This replaces the `UNION ALL` candidate**, and the reason is Round 2's answer:
Q1 named the missing **`binding_id` correlation** as the deeper cause, and
`binding_period` is the CTE that carries it. It is referenced **four** times —
`binding.repository.ts:465`, `:558`, `:649`, and `period-coordinate.ts:92` — so
it is materialised for the same reason `entity_scope` is. This candidate tests
the named cause directly.

### Why `UNION ALL` was dropped

Its proof obligation is not achievable cheaply, and the reason is a real property
of the interface rather than a doubt about the idea. `resolveBindings` takes
`readonly BindingRecord[]` (`:410`) with **no uniqueness contract** — passing the
same binding twice is legal, and today's outer `UNION` silently absorbs the
duplicate scope row. `UNION ALL` would duplicate candidate rows and could double
an aggregate. The pinned branch has no database uniqueness on consolidated
submission plus child entity either: `consolidation_input` is unique only by
child submission (`0009_submission_versions_and_consolidation.sql:72`) and
`submission.snapshot_id` is not unique (`0006_submission_workflow.sql:27`).

Proving it safe would need a functional-dependency argument per branch, an
enforced unique-binding input contract, and adversarial duplicate-input cases.
That is no longer a four-keyword candidate. **Do not attempt it in this round.**

## Step zero — the 159-fact plan nobody has captured

**Before measuring any candidate.** Round 2 captured 159 facts only in the
five-table state, correctly — its questions did not need 159 **+ `entity_edge`**.
Round 3's gate does.

Capture it three times, using Round 2's committed instrument and artefact format,
and require identical full, candidate and coarse fingerprints **and structural
counters** across the three before drawing any conclusion.

Then answer in one line: **at 159 facts, does the plan fingerprint change when
`entity_edge` is analysed?**

- **If it changes**, 159 is a second cliff and the gate applies at both volumes.
- **If it does not change**, say exactly this and no more: **"159 is not a
  demonstrated join-order flip."** Do **not** conclude the 7.14× gap is
  per-probe cost — the fingerprint deliberately excludes costs, estimates, actual
  counters, buffers, timing, sort and hash runtime details, and JIT state, and
  PostgreSQL's JIT decision itself keys off estimated cost. Identical structure
  can still differ there.

  In that branch, **still measure 159** and require output equality and no
  regression, but let **1,159 decide survival**. Label any survivor
  **"1,159 join-order survivor only; not implementation-ready until the 159
  sensitivity is explained."**

The previous version said the candidates "cannot be expected to move" 159. That
was false: changing the SQL can produce a new plan or remove work even when the
two baseline states share a fingerprint.

## Matrix

**Twelve matrix conditions overall**, not twelve per candidate: baseline plus two
candidates (3 variants) × 159 and 1,159 facts (2 volumes) × `entity_edge`
unanalysed and analysed (2 states).

**3,000 facts and 19 entities are deliberately not in this round.** They run only
on a survivor.

## Execution protocol — one way, no room to improvise

**One private database per `(variant, volume)`** — six databases.

Per database:

1. populate completely;
2. `ANALYZE` the five tables — `tenant, entity, period, indicator, fact_value`;
3. **one warm-up execution, excluded from the record**;
4. **three recorded unanalysed observations**;
5. `ANALYZE entity_edge` **exactly once**;
6. **one warm-up execution, excluded**;
7. **three recorded analysed observations**.

If either state's three observations spread by more than **±20%** on the median,
that cell is **invalid, not pass and not fail** — report it as invalid and say so.
An invalid cell is a measurement problem; do not convert it into a verdict.

**Run Round 1's batch equality for each candidate before its performance
measurement**, not only for survivors. A candidate that changes the answer is
dead regardless of speed, and finding that out first is cheaper.

**Fail fast.** A dead candidate reports every cell already measured and stops. It
is not required to complete the rest of the matrix.

## Kill gate, pre-committed now

At **1,159 facts**, and at 159 only if step zero says the fingerprint changes.

**Wall-clock, two legs — the second exists because the first can be satisfied by
making everything equally slow:**

- ratio: analysed ÷ unanalysed `resolveMs` median **≤ 1.25×**;
- absolute: `max(candidate unanalysed median, candidate analysed median)` ÷
  **baseline unanalysed median** **≤ 1.25×**, baseline and candidate measured in
  the same session and topology.

**Structural, three numbers — and read the caveat:**

- candidate probes, analysed ÷ unanalysed, **≤ 2×**;
- candidate probes in the **analysed** state **≤ 7,250**;
- candidate probes in the **unanalysed** state **≤ 1,450**.

**Output:** identical to baseline under **Round 1's batch equality**, not only the
nine per-binding cases.

### What these numbers are, honestly

7,250 and 1,450 are **deliberately generous screening ceilings** derived from the
725-probe good plan Round 2 measured at 1,159 — ten times it and twice it. **`2×`
is not observation-anchored**; it is a policy allowance for two different but
cheap plans, and I am calling it that rather than dressing it as measurement.

**None of them is proof of safety on a 2-CPU runner.** They are screen
thresholds.

**And the probe count alone is gameable.** `factPartitionProbes` is the **sum of
`Actual Loops`** (`resolve-bindings.measurement-support.ts:302`), and PostgreSQL
defines loops as **node executions, not rows scanned** — so a plan that replaced
hundreds of thousands of index probes with a handful of sequential scans would
report a tiny number and read everything. That is how F26 passed its gate. The
absolute wall-clock leg is what closes it; neither leg is sufficient alone.

At **159**, if step zero finds no structural flip, these probe numbers are **not
anchored to any good 159 observation** — do not describe them as such. Use only
output equality and the absolute no-regression condition there.

Fail any applicable leg and the candidate is **dead**. Do not tune it, do not
combine candidates, do not try a third volume hoping it improves.

**Report the numbers even when a candidate dies.** The 69,195-probe middle plan
is a real observed level; a candidate landing between is not resurrected by this
round, but discarding the measurement costs information nobody can recover
cheaply.

## Evidence to retain for every measured state

- full, candidate and coarse plan fingerprints;
- fact scan node types and index types;
- candidate and coarse `entity_scope` loops, separately;
- shared hits, reads and temporary blocks at the root and per branch;
- sort and hash spill details, and JIT state;
- actual rows × loops for the expensive nodes;
- SQL and parameter hashes, with **parameter equality required within each
  pre/post-`ANALYZE` database**.

## What Round 3 does NOT check, and why

**`submission.commit.integration.test.ts` is not an acceptance.** A candidate
that exists only under a temporary patch is not on that test's code path in the
committed tree, so running it would be a green proxy. Round 1's batch equality is
the semantic path that matters during a temporary prototype.

## Round 3 — acceptance

- Step zero's three captures, their fingerprint agreement, and the one-line
  answer.
- Per candidate: every cell measured, marked pass, fail or **invalid**, with the
  conditions beside it; both wall-clock legs; the three structural numbers; batch
  equality run **before** performance.
- `git status --short` empty, pasted, proving no patch survived in either file.
- A recommendation, including **"neither works, here is what I would try next"** —
  that is a good outcome — and the survivor label if step zero took the
  no-flip branch.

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
