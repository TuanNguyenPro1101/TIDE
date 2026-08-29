# BRIEF F39 — measure the ceiling of pushing the coarse anti-join down

**Version 1.** F38 (merged `403dc3f`) answered the attribution question and its
raw artifacts contain the mechanism. This round measures whether one specific
change would remove the cost. It **prototypes in a measurement file and changes
no product source.**

## Revision

Written against `403dc3f` on `main`; the commit adding this brief sits on top,
so the brief is one commit behind itself the moment it exists. Header, this
section and any changelog must agree — the first issue of F38 v3 disagreed with
its own commit and a round correctly refused to start. If you find that, stop.

## What F38 established, and what it did not

F38's verdict line reads `MIS-ESTIMATE`, `F38_WORST_NODE_ERROR=17`. **Ignore
that 17.** My brief defined the verdict set as F31's divergence node plus its
input subtree, and that subtree — the `subtree` recursive CTE at
`Plan.Plans[8]` — emits **zero rows in both statistics states**. The whole
verdict set produces two rows on the analysed side. It cannot account for the
time, and the number is true about an irrelevant place. That was my error, not
the round's.

The evidence that matters is in `founder docs/F38-results/c1-edge-analysed.json`
and I re-derived all of it from that file before writing this brief.

Conditions, unchanged from F37 R2 and F38: Node `22.18.0`, Apple silicon
`arm64`, PostgreSQL `17.10` in a worktree Compose service, 18 entities
(1 `PARENT`, 17 `MEMBER_UNIT`), 66 periods, CASHFLOW 101 bindings, period
`2026-03`, cell C1 detail, `application.detail()`, 2 discarded warm-ups then 20
observations, nearest-rank p95.

| statement | `entity_edge` unanalysed | `entity_edge` analysed |
|---|---:|---:|
| `EXPLAIN ANALYZE` execution time | `92.005 ms` | `13,587.714 ms` |
| detail p95 | `68.648 ms` | `11,768.438 ms` |

### Where the time goes

`Plan.Plans[13]` is an `Append` **Member** — one branch of the final `UNION
ALL` — and on the analysed side it costs `13,436 ms` of the statement's
`13,588 ms`. **It returns zero rows.** Its hot spine, read from the artifact:

| node | plan rows | actual rows | loops | self ms |
|---|---:|---:|---:|---:|
| `Nested Loop` (branch root) | 1 | **0** | 1 | 13,436.0 |
| ├ `Hash Join` — `period_ancestors` × `request_methods` | 1 | 6,363 | 1 | 2.9 |
| └ `Nested Loop` | 1 | 4,646 | **6,363** | 12,407.9 |
| ⠀⠀├ `Hash Join` — `entity_scope` × `binding_period` | 1 | 133 | 6,363 | 171.8 |
| ⠀⠀└ `Append` over `fact_value` partitions | 19 | 35 | **846,279** | 10,155.3 |
| ⠀⠀⠀⠀└ `Index Scan fact_value_2026` | 12 | 27 | 846,279 | **6,770.2** |

`6,363 × 133 = 846,279` probes into the `fact_value` partitions, to produce
nothing. On the unanalysed side the planner picks a `Hash Join` at the same
position and the branch costs `48 ms`.

### The structural reason, which is not a statistics problem

That branch is `coarse_values`, defined at
`apps/api/src/data/binding.repository.ts:675`, fed by `coarse_candidates` at
`:634`. `coarse_candidates` joins `request_methods × binding_period ×
period_ancestors × entity_scope × fact_value` **for every binding**. The filter
that decides whether any of it is wanted is applied only afterwards, in the
`UNION ALL` branch at `:702-721`, whose anti-join gate is `:712-721`:

```sql
FROM coarse_values coarse
WHERE NOT EXISTS (SELECT 1 FROM resolved_values resolved
                  WHERE resolved.binding_id = coarse.binding_id)
AND   NOT EXISTS (SELECT 1 FROM unsupported_values unsupported
                  WHERE unsupported.binding_id = coarse.binding_id)
```

So the coarse lookup is computed for all 101 bindings and then discarded for
every binding that already resolved. In C1, `resolved_values` returns 15 rows
and the coarse branch emits 0. **This is work computed and thrown away**, and
the analysed plan is expensive because it chose the worst strategy for doing
work that did not need doing at all.

Note both facts before you form a hypothesis: the branch is wasteful in **both**
statistics states, and only the analysed state makes it catastrophic. Reducing
the work and fixing the estimate are different remedies, and this round measures
only the first.

## The question

> If `coarse_candidates` were restricted to bindings that did not resolve,
> what would the C1 detail p95 be, in both statistics states, and would the
> resolver return exactly the same results?

## What you build

A prototype **inside your measurement file only**. Take the compiled statement
the repository produces, and produce a variant in which the anti-join is pushed
down into `coarse_candidates` rather than applied at the `UNION ALL`.
`resolved_values` is defined at `:625` and `coarse_candidates` at `:634`, so the
dependency direction already permits this; whether PostgreSQL evaluates it
better is the thing you are measuring, not something to assume.

There is precedent for prototyping a resolver variant in a measurement file
without touching product source: F33
(`apps/api/test/measurements/resolve-bindings.f33-cell.ts`, report
`founder docs/REPORT-F33.md`). Follow its shape.

**Do not edit `apps/api/src/data/binding.repository.ts`.** It is a danger zone
and this round is not authorised to change it. If the prototype wins, the
product change is a separate **Ask first** brief.

## Pre-committed criteria — fixed now, before any measurement

**Equality first, and it gates everything.** On the C1 fixture the prototype
must return **exactly** the current statement's results: the same set of
`(binding_id, currency_code, value_num, reason, error_code, error_detail)` FACT
rows and the same PERIOD rows, compared as sorted canonical JSON with a SHA-256
witness for each side. **If equality fails, the round stops and reports; no
timing number from an unequal prototype may be published**, because a faster
query that answers differently is not a candidate, it is a defect.

Equality must be asserted in **both** statistics states, and separately on a
fixture where the coarse branch actually **emits rows** — see Control 2.

**Then the timing bars**, chosen against the product promise (§5b: p95 < 2 s,
hard < 3 s) rather than against the number we happen to measure:

- `F39_CLEARS_HARD_LIMIT=YES` if the analysed C1 detail p95 is **< 3,000 ms**.
- `F39_CLEARS_P95=YES` if it is **< 2,000 ms**.
- `F39_UNANALYSED_REGRESSION` = prototype p95 ÷ current p95 in the unanalysed
  state. A value **> 1.20** is a `FAIL` regardless of the analysed gain — do not
  trade the fast state away for the slow one.

Report all three numbers whatever they are. **Never loosen any of these**; if a
bar is wrong, stop and say so.

The verdict routes a next brief and authorises nothing. Even a clean sweep does
not license editing the repository — that decision is Ask first and belongs to
the founder.

## Controls — what wrong answer would this round still accept?

**Control 1 — the verdict set must carry rows.** F38's headline was computed
over a subtree that emits zero rows, because nothing required it to do any work.
Before publishing any node-level attribution, assert the nodes you attribute to
have **non-zero actual rows × loops**. A conclusion drawn from a dead subtree
fails closed. Watch it red by pointing the assertion at `Plan.Plans[8]`, which
emits zero in both states.

**Control 2 — the C1 fixture cannot prove the coarse path.** In C1 the coarse
branch emits **zero rows**, so a prototype that deleted `coarse_candidates`
entirely would pass a C1-only equality check. **Build a second, small fixture in
which the coarse branch emits at least one row** — a binding with no fact at its
own period and a fact at an ancestor period, so the `#N/A` path is exercised —
and assert equality there too. Watch it red by removing the coarse branch from
the prototype and confirming that fixture, and only that fixture, goes red.

**Control 3 — the timing is not the instrumented run.** Carry F38's
`timingSource` field, `DETAIL` or `EXPLAIN_ANALYZE`, and refuse any p95 witness
carrying `EXPLAIN_ANALYZE`. Reuse F38's implementation.

**Control 4 — the two sides are the same workload.** Assert both statements run
against the same fixture with the same input manifest — entity, period `2026-03`,
scenario, watermark, 101 CASHFLOW bindings — and that the current statement's
compiled SQL SHA-256 equals F38's `659369e6…88ade712dd029540e755d12c`. If it
does not, `main` has changed the resolver under you: stop and report.

Watch each control red on purpose, restore it, and paste both outputs.

## Scope

**You may add:** one measurement file under `apps/api/test/measurements/`, plus
`founder docs/REPORT-F39.md` and its results directory.

**You may not touch:** `apps/api/src/**`, `packages/**`, `deploy/**`,
`.github/**`, any migration, seed, demo script, threshold, or existing
measurement script, `AGENTS.md`, `CLAUDE.md`. Keep helpers inside your new file:
`resolve-bindings.measurement-support.ts` has **fourteen** importers and three
are `.test.ts` that run in CI's `validate` job.

A defect found in `apps/api/src/data/` is **reported, not fixed**.

Tags `poc-demo-1` (`e375657`) and `poc-demo-2` (`84caf1c`) are frozen; prove
they did not move.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. **The
founder's primary stack is up and holds 5432, 8080, 8081 and 9000 — do not stop
it.** Use your worktree's own Compose PostgreSQL on `127.0.0.1:15432`, the port
F37 R2 and F38 both used. Node `22.18.0` (`.nvmrc`).

No git history beyond your worktree, no cluster, no registry, no built image, no
network egress. If an acceptance step needs something you do not have, stop on
that step, finish the rest, and say so — a blocked step is my debt.

`tools/agent/worktree.sh new f39-coarse-antijoin`. `tools/agent/dispose.sh`
before handing back, plus the two stray-worker checks in `AGENTS.md`. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F39.md`, machine-readable first:

```
F39_EQUALITY=PASS | FAIL
F39_ANALYSED_P95_MS=<number>
F39_UNANALYSED_P95_MS=<number>
F39_UNANALYSED_REGRESSION=<ratio>
F39_CLEARS_HARD_LIMIT=YES | NO
F39_CLEARS_P95=YES | NO
```

Then the conditions block; both equality witnesses with their SHA-256s; the
coarse-emitting fixture and what it asserts; the four controls red and restored;
the timing table with `timingSource`; and a node table for the prototype's
analysed plan restricted to nodes that actually carry rows. And **what you could
not do.**

If equality fails, that is the report — a prototype that changes answers is a
complete and useful result.

## Ask first

Stop and ask before changing anything under `apps/api/src/` or `packages/`,
proposing a schema, index or statistics change, adding a dependency, or if this
brief contradicts `AGENTS.md` or a package `AGENTS.md`.

## What this round may not conclude

Nothing about x86_64, a third template, concurrency, or whether the pilot gate
can open. It does not clear F37's C3 result of p95 `6,021.727 ms` on the *fast*
plan under five concurrent submits — a separate problem this round does not
touch. And it does not settle whether the analysed estimate is itself wrong:
this round removes work, it does not fix a cardinality estimate.
