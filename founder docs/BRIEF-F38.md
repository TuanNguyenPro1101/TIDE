# BRIEF F38 — attribute the `entity_edge` plan flip

**Version 3.** This brief has been through two review rounds and both returned
`NO-GO` — nine findings against v1 (`3f5adfe`) and two against v2 (`1db7d3c`).
All eleven stood after I checked them; four were factual errors I proved against
the running database rather than conceded on argument. Two sections at the end,
"Changed from v1" and "Changed from v2", list every correction so you do not
have to diff three revisions.

**This round measures and explains. It changes no product code and no
threshold.** Its entire deliverable is an answer to one question, plus the
evidence for that answer. If the answer arrives early, stop and report; there is
no second objective to spend the remaining time on.

## Revision

This version was written against `1db7d3c` and lands as `bfe2133` on `main`, so
the brief is one commit behind itself the moment it exists. If `main` has moved
further than that one commit, say so before starting and name what landed — a
brief citing a tree that no longer exists is my error, not yours.

The version number in the header, in this section and in the changelogs must
agree. **They did not in the first issue of v3**: the body still said "Version
2" while the commit and the assignment prompt said v3, and the round correctly
stopped rather than guessing which was the specification. If you find that
again, stop again.

## Why this round exists

F37 Round 2 (`founder docs/REPORT-F37-R2.md`, measured 2026-08-27) found the
resolver has two speeds, and which one you get depends on whether PostgreSQL has
statistics for `entity_edge`.

Conditions for every number below: worktree `TIDE-f37-r2-real-entities`, Node
`v22.18.0`, Apple silicon `arm64`, 10 logical CPUs, PostgreSQL `17.10` in the
worktree Compose service on `127.0.0.1:15432`, no Compose CPU or memory limit,
product limiter ceiling 2, `statement_timeout` 30 s. Fixture: 18 entities
(1 `PARENT`, 17 `MEMBER_UNIT`), 17 direct active edges, 66 periods, CASHFLOW
binding count 101, DEBT_PLAN 37, period `2026-03`, 38 submissions, 577 fact
rows. Cell C1, CASHFLOW.

| `entity_edge` | p95 durable | plan fingerprint |
|---|---:|---|
| **not** analysed | `76.341 ms` | `9567ab6e…d27ae32c1c79a8579b5e3e6acff078` |
| analysed | `10,251.883 ms` | `3fe37a60…7846826df41f9b16f8dcb7bd8b` |

**134× slower with better statistics**, on a byte-identical compiled SQL
SHA-256 (`659369e6…88ade712dd029540e755d12c`). Nothing about the query changed.
Only the plan did.

### What this risk is, stated accurately

I have now been wrong about this twice in opposite directions, so take the
arithmetic rather than the adjective. v1 said autovacuum makes the slow plan
production's default. v2 said the table stays **permanently** unanalysed. Both
overstate. Measured on the primary demo instance:

```
autovacuum_analyze_threshold    = 50
autovacuum_analyze_scale_factor = 0.1
entity_edge: n_live_tup=3, n_mod_since_analyze=3,
             last_analyze=NULL, last_autoanalyze=NULL
hierarchy_version rows = 1
```

The trigger is `50 + 0.1 × rows`, compared against inserts, updates and deletes
since the last analyse. **The org tree is versioned and old edges are kept** —
`0002_master_data.sql:23` says a closed period must consolidate with the tree in
force then, and `entity_edge` is keyed `(hv_id, child_entity_id)`. So edges
accumulate one full set per hierarchy version. At the pilot's 17 edges per
version:

| hierarchy versions | rows | threshold | auto-analyse |
|---:|---:|---:|---|
| 1 | 17 | 51.7 | no |
| 2 | 34 | 53.4 | no |
| 3 | 51 | 55.1 | no |
| **4** | **68** | **56.8** | **fires** |

So the flip has **three** distinct arrivals, and the first is the one that
matters most:

1. **Ordinary business use.** Around the fourth org-structure version — a
   merger, a reorg, a new subsidiary — autovacuum analyses the table and the
   plan changes. Nobody performs a maintenance action; the system simply gets
   slower one day.
2. A manual `ANALYZE` or a maintenance `VACUUM ANALYZE`.
3. The tail of a standard restore procedure, which makes the restore exercise
   (pilot blocker B2.5) a likely trigger.

A read-only search found no production path in this repo that analyses
`entity_edge` explicitly; the only direct calls are in fixtures. That is why the
timing is unschedulable, not why it is permanent. **Do not restate this premise
more strongly, or more weakly, than this table does.**

### One measurement I can hand you

Taken on the **primary demo database** — 3 edges, not the 18-entity fixture, so
treat it as a hypothesis and not as evidence about the measured shape:

```
Nested Loop  (cost=0.15..161.15 rows=590 …) (actual … rows=3 loops=1)
  ->  Seq Scan on entity_edge ee  (cost=0.00..15.90 rows=590 …) (actual … rows=3 loops=1)
  ->  Index Only Scan on entity e  (cost=0.15..0.25 rows=1 …) (actual … rows=1 loops=3)
```

`590` is PostgreSQL's default guess for a never-analysed table: a **197×
overestimate** against 3 actual rows. The obvious hypothesis is that the
unanalysed state accidentally over-feeds the join estimate and buys a plan that
happens to suit the real shape, and that the truth makes the planner choose
differently. **Test it; do not assume it.**

## What has already been tried, so you do not repeat it

Two different kinds of round, and v1 of this brief conflated them:

- **SQL candidates** — F30 (materialised coordinate relations: large gain, still
  missed its own gate), F31 (`PERSISTS`), F32 (`INCONCLUSIVE`, stopped at
  preflight), F33 (`PERFORMANCE SURVIVOR: NO`).
- **Measurement rounds, which changed no resolver SQL** — F37 R1 (`INVALID`) and
  F37 R2 (`FAIL`). `REPORT-F37-R2.md:279-289` states it explicitly.

**None of them asked why the analysed plan is more expensive**, which is the
question a 134× regression from statistics normally answers immediately.

F31 located where the plans first diverge and reported it as
`Plan.Plans[8].Plans[1]`: the `entity_scope` Nested Loop changes its join
filter, with a downstream `es_1.binding_id = bp_3.binding_id` Merge/Hash flip.
It did not attribute the cost.

## The gap that makes this round cheap

Two EXPLAIN helpers exist, and they are not equivalent:

- `apps/api/test/measurements/resolve-bindings.measurement-support.ts:521` —
  `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)`. Carries actual
  rows.
- `…measurement-support.ts:579` — `EXPLAIN (VERBOSE, SETTINGS, FORMAT JSON)`.
  **Estimates only.**

`apps/api/test/measurements/f37.ts:348` calls the second. So every artifact in
`founder docs/F37-R2-results/` records what the planner *predicted* and never
what happened. **A mis-estimate is invisible in an estimate.** That is why the
flip is described by fingerprint and never attributed.

The 18-entity fixture already exists (`f37-support.ts:604`,
`F37_STATS_STATES` at `:41`) and the ANALYZE-carrying capture already exists
(`:521`). They have never been run together.

## The question

> At the node where the two plans diverge, and at every node feeding it, what
> does PostgreSQL **estimate** the row count to be, and what is the **actual**
> row count?

Answer it for both statistics states, on the C1 detail shape at 18 entities.

## Decision rule — fixed now, before any measurement

### The ratio

PostgreSQL reports **both** `Plan Rows` and `Actual Rows` as per-execution
values; `Actual Loops` is separate and must not be multiplied into either side.
v1 multiplied actual rows by loops, which would have scored a perfectly
estimated node at `error = loops` and **manufactured a `MIS-ESTIMATE` verdict**.
Proved on the demo instance: the inner `Index Only Scan` above has
`rows=1 … rows=1 loops=3` — a perfect estimate that v1's formula scored as 3.

Use, with both values exactly as reported:

```
error = max(planRows, actualRows) / max(1, min(planRows, actualRows))
```

A node with `Actual Loops = 0` observed no cardinality: record it `N/A` and
exclude it from every maximum.

### The node set the verdict reads

Let **D** be the first node at which the two plans structurally differ. The
**verdict set** is D together with every node in D's input subtree — its
descendants, the nodes whose estimated cardinality drives D's strategy choice.
Ancestors of D are not in the verdict set.

- `F38_WORST_NODE_ERROR` = maximum `error` over the verdict set, analysed side.
- `F38_GLOBAL_MAX_ERROR` = maximum over all nodes, analysed side, reported
  separately and not used by the verdict.

### The verdict

- **`F38_WORST_NODE_ERROR` ≥ 10 → `MIS-ESTIMATE`.** The planner is choosing on
  unreliable cardinality at the node set that drives the choice.
- **`< 10` → `NO-LARGE-CARDINALITY-MISESTIMATE`.** This round found no
  order-of-magnitude cardinality error in the verdict set. **It does not follow
  that the plan is honest.** PostgreSQL can estimate rows correctly and still
  misprice the plan — cost constants, cache assumptions, row width,
  parameterised loops, JIT, per-loop skew. Accurate cardinality is not accurate
  cost. On this branch, **cost attribution remains unresolved** and the next
  brief is a cost-side investigation, not an architectural decision. v2 called
  this branch `HONEST-PLAN` and had it route straight to architecture, which
  claimed more than the measurement earns.

`10` is chosen before measurement because a row estimate off by an order of
magnitude is the conventional point at which join-strategy selection stops being
reliable. **Report the measured ratio whatever it is.** If it lands between 5
and 20, say so plainly and let the number decide the next brief rather than
rounding toward either verdict.

### What the verdict does and does not authorise

The verdict **routes the next brief and nothing else**. `MIS-ESTIMATE` means
"the planner's cardinality estimates are unreliable here" — it does **not**
select extended statistics, an index, a materialisation barrier or a query
restructure. Each of those is a schema or `apps/api/src/data/` change and is
therefore **Ask first**, in its own brief, after this round reports. v1 named
them as "days of work, no architectural change" and thereby pre-decided an
Ask-first question inside a diagnostic. Do not repeat that in your report.

This round has no pass/fail gate.

## Controls — what wrong answer would this round still accept?

Each must be a **machine-checked assertion that fails closed**, not an
instruction. Watch each go red on purpose, then restore it, and paste both
outputs.

**Control 1 — the artifact is the one it claims to be.** Fingerprint equality
alone would still accept: the right SQL compiled for the wrong entity, period
or watermark; a fingerprint copied from an estimates-only plan while the node
table came from a different run; or the right parameter *count* with different
values. Require that the plan fingerprint, the node table, the compiled SQL
SHA-256 **and** `canonicalParametersSha256` all come from **one** raw
`EXPLAIN ANALYZE` artifact, and assert an explicit C1 input manifest: entity,
period `2026-03`, scenario, watermark, 101 CASHFLOW bindings, and the fixture
identity hashes. Assert the two fingerprints differ and match the two values
published above; if either differs, **stop and report** — you are not looking at
the phenomenon.

**Control 2 — the timing is not the instrumented run.** Every timing record
carries a machine-checked `timingSource` of `DETAIL` or `EXPLAIN_ANALYZE`. The
verdict computation must **refuse** any artifact whose p95 witness carries
`EXPLAIN_ANALYZE`. Red case: feed it an artifact labelled `EXPLAIN_ANALYZE` and
watch it refuse before restoring `DETAIL`. v1 asked only that you label the
source, which an implementation can satisfy while timing the wrong thing.

**Control 3 — the magnitude reproduces.** Assert the analysed C1 CASHFLOW p95 is
at least **20×** the unanalysed one on this machine. Disclosure: `20` was chosen
*after* seeing 134×, so it is a deliberately loose reproduction floor and not a
pre-committed performance threshold — its only job is to catch a fixture that is
measuring some other phenomenon. A 2× result reads as "different phenomenon —
stop", not as a near miss.

### The timing protocol, so Control 3 compares like with like

F37's C1 number comes from `runDetailCell` (`apps/api/test/measurements/f37.ts:357`):
the timed callable is `application.detail(submission.submissionId)`, run **2
times as discarded warm-ups** (`:361-367`) then **20 recorded observations**
(`:371-376`), with p95 by nearest rank over those 20. Use exactly that callable
and exactly that protocol, per statistics state, and state the execution order
of the two states in your report. Do not compare a raw
`resolveBindings` timing against F37's detail p95 — they are different paths.

## Scope

**You may add:** one new measurement file under
`apps/api/test/measurements/`, plus `founder docs/REPORT-F38.md` and its results
directory. Keep the ANALYZE-carrying capture helper **inside your new file**
rather than editing `resolve-bindings.measurement-support.ts`. **Fourteen**
files import that module and **three of them are `.test.ts`** —
`resolve-bindings.f34-artifact.test.ts`,
`resolve-bindings.f34.fingerprint.test.ts` and
`apps/api/test/resolve-bindings.characterization.integration.test.ts`, the last
being the Round 1 characterisation guard named in `AGENTS.md`. All three run
under `pnpm -F api test` in CI's `validate` job. Editing that shared file can
turn CI red from inside a diagnostic round.

**You may not touch:** `apps/api/src/**`, `packages/**`, `deploy/**`,
`.github/**`, any migration, seed, demo script, threshold, or existing
measurement script, `AGENTS.md`, `CLAUDE.md`.

`apps/api/src/data/` is a **danger zone**. If you find a defect there — and a
134× plan flip is exactly that neighbourhood — **report it, do not fix it.**

Tags `poc-demo-1` (`e375657`) and `poc-demo-2` (`84caf1c`) are frozen. Prove in
your report that they did not move.

## Machine

You need a Docker socket and a PostgreSQL the fixture can create databases in.

**The founder's primary stack is up and holds 5432, 8080, 8081 and 9000.** Do
not stop it. Run your own PostgreSQL in your worktree's Compose project on
another port — F37 R2 used `127.0.0.1:15432`. If you cannot get a socket or a
free port, stop and say so; a blocked acceptance is my debt, not yours.

Run on Node `22.18.0` (`.nvmrc`), the version F37 R2 used, so the numbers stay
comparable.

No git history beyond your worktree, no cluster, no registry, no built image,
no network egress.

Work in your own worktree (`tools/agent/worktree.sh new f38-plan-attribution`).
Run `tools/agent/dispose.sh` from it before handing back, and run the two
stray-worker checks in `AGENTS.md`. Never set `TIDE_KEEP_CLUSTER=1` or
`TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F38.md`, first three lines machine-readable:

```
F38_VERDICT=MIS-ESTIMATE | NO-LARGE-CARDINALITY-MISESTIMATE | INCONCLUSIVE
F38_WORST_NODE_ERROR=<ratio over the verdict set>
F38_GLOBAL_MAX_ERROR=<ratio over all nodes>
```

Then: the conditions block (machine, Node, PostgreSQL, port, fixture shape,
execution order) — a number without its conditions is an opinion. Both plan
fingerprints, the compiled SQL hash and the parameter hash, from the same
artifacts. A node-by-node `planRows` / `actualRows` / `loops` / `error` table
for both states, with **D** marked and the verdict set delimited. The three
controls, each shown red then restored. The timing table with its
`timingSource`. And **what you could not do.**

`INCONCLUSIVE` is a correct answer and a good outcome. Do not manufacture a
verdict the measurement did not earn.

## Ask first

Stop and ask before: changing anything under `apps/api/src/` or `packages/`;
proposing a schema, statistics or index change; adding a dependency; or if this
brief contradicts `AGENTS.md` or a package `AGENTS.md`. A correct stop is the
protocol working, and if the brief is wrong the cost is mine.

## What this round may not conclude

Nothing about the x86_64 production shape, a third template, concurrency, or
whether the pilot gate can open. It is one ARM64 laptop, two templates, one
cell. Note in your own words that C3 shows p95 `6,021.727 ms` on the *fast* plan
under five concurrent submits — a second, independent problem this round does
not address and must not claim to.

## Changed from v1

1. Error formula no longer multiplies actual rows by loops; `Actual Loops = 0`
   is `N/A`. v1 would have manufactured `MIS-ESTIMATE`.
2. Timing protocol pinned to `application.detail`, 2 warm-ups, 20 observations,
   nearest-rank p95, execution order reported.
3. Verdict node set defined as D plus its input subtree; global maximum reported
   separately.
4. Control 1 binds fingerprint, node table, SQL hash and parameter hash to one
   artifact, plus an explicit input manifest.
5. Control 2 is a fail-closed `timingSource` assertion instead of an
   instruction.
6. The autovacuum claim is corrected: a 17-row table never crosses
   `50 + 0.1 × rows`. The risk is maintenance and restore, not a default.
7. `MIS-ESTIMATE` no longer pre-selects statistics, index or materialisation
   work; that is a separate Ask-first brief.
8. Shared-instrument consumers: thirteen → **fourteen**, three of them `.test.ts`
   rather than two.
9. "All six rounds changed SQL" corrected: F30–F33 tested SQL candidates, F37
   R1/R2 changed no resolver SQL.

## Changed from v2

Two blocking findings from the second review, both accepted after checking:

10. `HONEST-PLAN` renamed `NO-LARGE-CARDINALITY-MISESTIMATE`. Accurate row
    cardinality does not prove accurate costing, so the old label licensed a
    conclusion — "route to architecture" — that the evidence cannot support.
11. The autovacuum premise corrected a second time. v1 said "by default", v2
    said "never". Neither is right: edges accumulate one set per hierarchy
    version, and at 17 edges per version auto-analyse fires at the fourth. The
    likeliest trigger is therefore an ordinary reorg, not a maintenance
    accident — which is worse than either earlier version of this brief said.
