# BRIEF F38 — attribute the `entity_edge` plan flip

**This round measures and explains. It changes no product code and no
threshold.** Its entire deliverable is an answer to one question, plus the
evidence for that answer. If the answer arrives early, stop and report; there is
no second objective to spend the remaining time on.

## Revision

Written against `f5f1cc4` on `main`. The commit that adds this brief will sit on
top of it, so by the time you read this the brief is one commit behind itself;
nothing else is expected to have landed in between. If `main` has moved further
than that one commit, say so in your report before starting and name what
landed — a brief that cites a tree that no longer exists is my error, not yours.

## Why this round exists

F37 Round 2 (`founder docs/REPORT-F37-R2.md`, measured 2026-08-27) found that
the resolver is not uniformly slow. It has two speeds, and which one you get
depends on whether PostgreSQL has statistics for `entity_edge`.

All numbers below are from cell C1 of that round, under these conditions:
worktree `TIDE-f37-r2-real-entities`, Node `v22.18.0`, Apple silicon `arm64`,
10 logical CPUs, PostgreSQL `17.10` in the worktree Compose service on
`127.0.0.1:15432`, no Compose CPU or memory limit, product limiter ceiling 2,
`statement_timeout` 30 s. The fixture held 18 entities (1 `PARENT`,
17 `MEMBER_UNIT`), 17 direct active edges, 66 periods, CASHFLOW binding count
101, DEBT_PLAN binding count 37, period `2026-03`, 38 submissions, 577 fact
rows. The measurement is 20 detail reads per cell.

| C1 detail, CASHFLOW | p95 durable | plan fingerprint |
|---|---:|---|
| `entity_edge` **not** analysed | `76.341 ms` | `9567ab6e…d27ae32c1c79a8579b5e3e6acff078` |
| `entity_edge` analysed | `10,251.883 ms` | `3fe37a60…7846826df41f9b16f8dcb7bd8b` |

That is **134× slower with better statistics**, and the compiled SQL SHA-256 is
byte-identical across both (`659369e6…88ade712dd029540e755d12c`). Nothing about
the query changed. Only the plan did.

This matters beyond a benchmark. The fast side is the artificial one: a
production database gets `ANALYZE` from autovacuum, from any maintenance
`VACUUM ANALYZE`, and from the tail of every standard restore procedure — and a
restore exercise is itself an open pilot blocker (B2.5). **We currently believe
the slow plan is the one production will run by default.**

## What has already been tried, so you do not repeat it

Six rounds have attacked this, all by changing the SQL: F30 (materialised
coordinate relations — large gain, still missed its own gate), F31 (`PERSISTS`),
F32 (`INCONCLUSIVE`, stopped at preflight), F33 (`PERFORMANCE SURVIVOR: NO`),
F37 R1 (`INVALID`), F37 R2 (`FAIL`). **None of them asked why the analysed plan
is more expensive**, which is the question a 134× regression from statistics
normally answers immediately.

F31 located where the two plans first diverge and reported it as
`Plan.Plans[8].Plans[1]`: the `entity_scope` Nested Loop changes its join
filter, with a downstream `es_1.binding_id = bp_3.binding_id` Merge/Hash flip.
It did not attribute the cost.

## The gap that makes this round cheap

The measurement lineage has two EXPLAIN helpers, and they are not equivalent:

- `apps/api/test/measurements/resolve-bindings.measurement-support.ts:521` —
  `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)`. Carries actual
  row counts.
- `apps/api/test/measurements/resolve-bindings.measurement-support.ts:579` —
  `EXPLAIN (VERBOSE, SETTINGS, FORMAT JSON)`. **Estimates only.**

`apps/api/test/measurements/f37.ts:348` calls the second one. So every plan
artifact in `founder docs/F37-R2-results/` records what the planner *predicted*
and never what actually happened. **A mis-estimate is undetectable from an
estimate.** That is why the flip is described by fingerprint and never
attributed.

The 18-entity fixture already exists — `createF37Fixture(cell, state)` in
`apps/api/test/measurements/f37-support.ts:604`, with
`F37_STATS_STATES` at `:41`. The ANALYZE-carrying capture already exists at
`:521`. **They have simply never been run together.**

## The question

> At the node where the two plans diverge, what does PostgreSQL **estimate** the
> row count to be, and what is the **actual** row count?

Answer it for both statistics states, on the C1 detail shape at 18 entities.

## Decision rule — fixed now, before any measurement

Define, per plan node, using total actual rows (`Actual Rows` × `Actual Loops`):

```
error = max(planRows, actualRows) / max(1, min(planRows, actualRows))
```

Report `error` at every node of both plans, and identify the worst node on the
analysed side.

- **`error` ≥ 10 at the divergence node or upstream of it → verdict
  `MIS-ESTIMATE`.** The planner is choosing badly on bad information; the next
  round is extended statistics, an index, or a materialisation barrier — days of
  work, no architectural change.
- **`error` < 10 everywhere upstream of the divergence → verdict
  `HONEST-PLAN`.** The planner is costing correctly and the query is genuinely
  expensive at this shape; the next question is architectural (a closure table
  over `entity_edge`, or a pinned resolution cache) and is **Ask first**.

`10` is chosen before measurement because a row estimate off by an order of
magnitude is the conventional point at which join-strategy selection stops
being reliable. **Report the measured ratio whatever it is** — if it lands
between 5 and 20, say so plainly and let the number decide the next brief rather
than rounding it toward either verdict.

This rule routes the next round. It is not a pass/fail gate, and this round has
no pass/fail gate.

## Controls — what wrong answer would this round still accept?

Three ways this could look clean and be worthless. Each needs an explicit
assertion that fails closed:

1. **The fixture does not reproduce F37.** If both states end up analysed (or
   neither does), you will find no divergence and report "no problem". Assert
   the two captured plan fingerprints are **different** and match the two values
   published above. If either differs, **stop and report** — you are not looking
   at the phenomenon.
2. **`EXPLAIN ANALYZE` is not the thing being timed.** Instrumentation adds
   per-node overhead. Take the wall-clock witness from the ordinary resolution
   path, not from the EXPLAIN run, and label each number with which run produced
   it.
3. **The magnitude does not reproduce.** Assert the analysed C1 CASHFLOW
   resolution is at least **20×** the unanalysed one on this machine. The
   published ratio is 134×; 20× is deliberately loose so that a slower or
   faster laptop still counts as reproducing, while a 2× result correctly reads
   as "this is a different phenomenon — stop".

Watch each of these three go red on purpose before you trust the green, and
paste the red output beside the restored output.

## Scope

**You may add:** one new measurement file under
`apps/api/test/measurements/`, plus `founder docs/REPORT-F38.md` and its results
directory. Prefer a local ANALYZE-carrying capture helper inside your new file
over editing `resolve-bindings.measurement-support.ts`. **Thirteen** files
import it, and two of them — `resolve-bindings.f34-artifact.test.ts` and
`resolve-bindings.f34.fingerprint.test.ts` — are `.test.ts`, so they run under
`pnpm -F api test` in CI's `validate` job. Editing that shared file can turn CI
red from inside a diagnostic round.

**You may not touch:** `apps/api/src/**`, `packages/**`, `deploy/**`,
`.github/**`, any migration, any seed, any demo script, any threshold, any
existing measurement script, `AGENTS.md`, `CLAUDE.md`. No product behaviour
changes in this round.

`apps/api/src/data/` is a **danger zone**. If you find a defect there — and a
134× plan flip is exactly the neighbourhood where you might — **report it, do
not fix it.** A danger-zone patch folded into a diagnostic round is drift
wearing a green tick.

The tags `poc-demo-1` (`e375657`) and `poc-demo-2` (`84caf1c`) are frozen and
must not move. Prove in your report that they did not.

## Machine

You need a Docker socket and a PostgreSQL the fixture can create databases in.

**The founder's primary stack is up and holds 5432, 8080, 8081 and 9000.** Do
not stop it. Run your own PostgreSQL in your worktree's Compose project on
another port — F37 R2 used `127.0.0.1:15432` and that precedent works. If you
cannot get a socket or a free port, stop and say so rather than working around
it; a blocked acceptance is my debt, not yours.

Run on Node `22.18.0` (`.nvmrc`), the version F37 R2 used, so your numbers stay
comparable to the ones quoted above.

This round needs no git history beyond your worktree, no cluster, no registry,
no built image and no network egress.

Work in your own worktree (`tools/agent/worktree.sh new f38-plan-attribution`).
Run `tools/agent/dispose.sh` from that worktree before handing back, and check
for a stray dev server with the two commands in `AGENTS.md`. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F38.md`, first two lines machine-readable:

```
F38_VERDICT=MIS-ESTIMATE | HONEST-PLAN | INCONCLUSIVE
F38_WORST_NODE_ERROR=<ratio>
```

Then: the conditions block (machine, Node, PostgreSQL, ports, fixture shape) —
a number without its conditions is an opinion. The two plan fingerprints and
the compiled SQL hash. A node-by-node estimate/actual table for both states,
with the divergence node marked. The three controls, each shown red then
restored. The wall-clock witness and which run produced it. And **what you could
not do.**

If the evidence does not support either verdict, `INCONCLUSIVE` is the correct
answer and a good outcome. Do not manufacture a verdict the measurement did not
earn.

## Ask first

Stop and ask before: changing anything under `apps/api/src/` or `packages/`;
proposing a schema change; adding a dependency; or if this brief contradicts
`AGENTS.md` or a package `AGENTS.md`. A correct stop is the protocol working,
and if the brief is wrong the cost is mine.

## What this round may not conclude

It may not conclude anything about the x86_64 production shape, about a third
template, about concurrency, or about whether the pilot gate can open. It is one
ARM64 laptop, two templates, one cell. Note in your own words that C3 shows p95
`6,021.727 ms` on the *fast* plan under five concurrent submits — a second,
independent problem this round does not address and must not claim to.
