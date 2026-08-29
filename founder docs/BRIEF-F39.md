# BRIEF F39 — measure the ceiling of pushing the coarse anti-join down

**Version 3.** v1 (`90d9354`) and v2 (`d602bbc`) were each reviewed and each
returned `NO-GO` — seven findings then six, all thirteen upheld after I checked them against the artifact and the
source. What changed is listed at the end. F38 (merged `403dc3f`) answered the attribution question and its
raw artifacts contain the mechanism. This round measures whether one specific
change would remove the cost. It **candidates in a measurement file and changes
no product source.**

## Revision

Written against `403dc3f`. **Four documentation commits sit above it**:
`b64f3b9` (F39 v1), `90d9354` (a citation correction), `d602bbc` (v2) and
`69927ef` (a `CLAUDE.md` rule), plus the commit carrying this v3.
`git diff 403dc3f..HEAD -- apps packages deploy` is empty — nothing
product-side has moved. **Further documentation-only commits above this one are
expected and are not a reason to stop**, provided that diff stays empty. Check
the diff rather than counting commits; stop only if product source moved. v1
said "one commit" and then told the round to stop if more had landed, which
would have stopped it on the brief's own revisions.

**The identity check is internal to this document:** its header, this section
and the changelog must agree on the version. A commit subject is not part of
it — later documentation commits may refine the brief without renaming the
version. If the document disagrees with itself, stop.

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

| node | plan rows | actual rows | loops | inclusive ms |
|---|---:|---:|---:|---:|
| `Nested Loop` (branch root) | 1 | **0** | 1 | 13,436.0 |
| ├ `Hash Join` — `period_ancestors` × `request_methods` | 1 | 6,363 | 1 | 2.9 |
| └ `Nested Loop` | 1 | 4,646 | **6,363** | 12,407.9 |
| ⠀⠀├ `Hash Join` — `entity_scope` × `binding_period` | 1 | 133 | 6,363 | 171.8 |
| ⠀⠀└ `Append` over `fact_value` partitions | 19 | 35 | **846,279** | 10,155.3 |
| ⠀⠀⠀⠀└ `Index Scan fact_value_2026` | 12 | 27 | 846,279 | **6,770.2** |

`6,363 × 133 = 846,279` probes into the `fact_value` partitions, to produce
nothing. On the unanalysed side the planner picks a `Hash Join` at the same
position and **the same branch root costs `77.452 ms`**.

Two cautions about that table, both from review. The column is **inclusive
cumulative** time (`Actual Total Time × Actual Loops`), not exclusive self time.
And any figure obtained by multiplying a per-loop time by a large loop count is
**approximate**: PostgreSQL reports `Actual Total Time` to three decimals, so
`0.008 × 846,279` is anywhere between roughly 6,350 ms and 7,200 ms. Treat
`6,770` as an order of magnitude, not a measurement.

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

> If `coarse_candidates` were restricted to bindings that can never reach the
> `#N/A` branch, what would the resolver statement cost in both statistics
> states, and would it return exactly the same results?

## What you build, and how you time it

### The two predicates that move — both of them

The final branch carries **two** independent anti-joins, at
`binding.repository.ts:712-721`:

```sql
WHERE NOT EXISTS (SELECT 1 FROM resolved_values    r WHERE r.binding_id = coarse.binding_id)
AND   NOT EXISTS (SELECT 1 FROM unsupported_values u WHERE u.binding_id = coarse.binding_id)
```

**Both move into `coarse_candidates`, correlated on `binding_id`, and both are
removed from the final branch.** v1 said "the anti-join", singular, and named
only resolved bindings; a round could have moved one and left unsupported
bindings still performing the full coarse lookup, and every control would still
have passed.

Both predicates depend only on `binding_id`, so rejecting a binding before
`row_number()`, before `ordinal = 1` and before the `DISTINCT` in
`coarse_values` (`:675`) cannot change which rows survive for the bindings that
are retained. **State that reasoning in your report and show it holds** — do not
take it from me.

### The mechanism, because the one v1 cited does not exist

v1 claimed F33 candidated in a measurement file without touching product source.
**That is false.** F33 froze a temporary patch to the repository —
`founder docs/F33-candidate.patch`, listed at `REPORT-F33.md:31` — and its
measurement file calls the product repository
(`resolve-bindings.f33-cell.ts:248`). There is no existing "rewrite the SQL in a
measurement file" precedent, and v1's timing plan was impossible for a related
reason: `application.detail()` reaches `PostgresBindingRepository` through
`application.service.ts:96` and `submission.repository.ts:529`, which constructs
it directly. **Nothing a measurement file writes can change what
`application.detail()` executes.** A round following v1 could have equality-
checked a candidate, timed unmodified `main`, labelled it `DETAIL`, and
published that as the candidate's number.

So this round times **the resolver statement**, not the detail endpoint:

1. Capture the compiled statement the product repository produces. The helper
   you want already exists and already stops short of execution:
   `captureCompiledResolution` at
   `resolve-bindings.measurement-support.ts:547` — *"Compile the resolver query
   and stop before PostgreSQL can execute it"* — which returns the
   `CompiledQuery` with its parameters. `explainResolution` at `:480-500`
   demonstrates the same plugin capture if you need the pattern.
   Assert its SHA-256 equals F38's
   `659369e6…88ade712dd029540e755d12c`; if not, the resolver has changed under
   you — stop and report.
2. Derive the **candidate** statement from that captured SQL by the two moves
   above, and compute its own SHA-256 **before** any timing run.
3. Execute both statements yourself against the same database with the same
   parameters, in **ABBA order** — `main, candidate, candidate, main` repeated —
   for two discarded warm-ups and twenty recorded observations each,
   nearest-rank p95, with the realised order recorded in the artifact. A fixed
   `main, candidate` pair would warm the candidate's pages with main's read
   immediately before every recorded candidate sample, and the benefit does not
   run the other way; two warm-ups do not remove an effect repeated on all
   twenty.
4. Every timing observation records which SHA-256 it executed. **Assert each
   observation's hash matches the statement it claims to be**, and that exactly
   one resolver statement executed per observation. An observation whose hash
   does not match is a failed round, not a discarded sample.

This changes what the number means, and the brief owns that: it is
**statement execution time, not user-visible detail latency**. Statement time is
a lower bound on detail time, so it can prove a candidate is *not* good enough
and cannot by itself prove one is. Report F38's detail p95 figures as context
and label them as context.

**Do not edit `apps/api/src/data/binding.repository.ts`.** It is a danger zone
and this round is not authorised to change it, by patch or otherwise. If the
candidate wins, the product change is a separate **Ask first** brief.

## Pre-committed criteria — fixed now, before any measurement

**Equality first, and it gates everything.** On the C1 fixture the candidate
must return **exactly** the current statement's results: the same set of
`(binding_id, currency_code, value_num, reason, error_code, error_detail)` FACT
rows and the same PERIOD rows, compared as sorted canonical JSON with a SHA-256
witness for each side. **If equality fails, the round stops and reports; no
timing number from an unequal candidate may be published**, because a faster
query that answers differently is not a candidate, it is a defect.

Equality must be asserted in **both** statistics states, and separately on a
fixture where the coarse branch actually **emits rows** — see Control 2.

**Then the timing bars**, chosen against the product promise (§5b: p95 < 2 s,
hard < 3 s) rather than against the number we happen to measure:

- `F39_STATEMENT_BELOW_3000_MS=YES` if the analysed candidate **statement** p95
  is **< 3,000 ms**.
- `F39_STATEMENT_BELOW_2000_MS=YES` if it is **< 2,000 ms**.

These are named for what they measure, not for what they would mean if the
statement were the whole request. v2 called them `F39_CLEARS_HARD_LIMIT` and
`F39_CLEARS_P95`, which a reader of the machine-readable header alone would
correctly parse as "meets the product promise" — the exact misleading headline
the surrounding prose disclaims.

Both bars come from §5b and are applied to statement time, which is a lower
bound on detail time. A `YES` therefore means "not yet ruled out", never
"meets the promise".
- `F39_UNANALYSED_REGRESSION` = candidate p95 ÷ **main p95 measured in the same
  run**. Both sides come from the same fresh fixture, the same statistics state,
  the same session and the interleaved order above; neither may be taken from
  F38's published numbers or from a separate run. Report both raw observation
  arrays and both p95s in the header. A value **> 1.20** is a `FAIL` regardless
  of the analysed gain — do not trade the fast state away for the slow one.

Report all three numbers whatever they are. **Never loosen any of these**; if a
bar is wrong, stop and say so.

The verdict routes a next brief and authorises nothing. Even a clean sweep does
not license editing the repository — that decision is Ask first and belongs to
the founder.

## Controls — what wrong answer would this round still accept?

**Control 1 — attribute to executed work, never to output rows.** F38's headline
was computed over a subtree that does nothing, and **v1 of this brief tried to
guard that with the wrong metric.** Output cardinality cannot tell the two apart:
in the analysed artifact, `Plan.Plans[8]` emits 0 rows and costs `0.021 ms`
while `Plan.Plans[13]` emits **0 rows and costs `13,436.916 ms`**. A
"must carry rows" assertion would have excluded the hot branch this brief is
entirely about.

So test **executed work**: `Actual Loops`, inclusive cumulative time, and buffer
activity. A node with zero output rows and material executed time **must be
retained** in every attribution and in the report's node table. Red case: point
the assertion at a node with `Actual Loops = 0`, which genuinely never ran.

**Control 2 — the C1 fixture cannot prove the coarse path.** In C1 the coarse
branch emits **zero rows**, so a candidate that deleted `coarse_candidates`
entirely would pass a C1-only equality check. **Build a second, small fixture in
which the coarse branch emits at least one row** — a binding with no fact at its
own period and a fact at an ancestor period, so the `#N/A` path is exercised —
and assert equality there too. **It must contain both a resolved binding and an
`AGG_METHOD_UNSUPPORTED` binding**, because both anti-joins move and a fixture
holding only resolved bindings cannot tell you whether the unsupported predicate
moved correctly. Watch it red by removing the coarse branch from the candidate
and confirming that fixture, and only that fixture, goes red.

The one-predicate case **cannot be caught by equality** and v2 was wrong to ask
for it that way: moving only the `resolved_values` predicate leaves the final
`unsupported_values` anti-join in place, which still suppresses the row, so
results stay identical. Catch it structurally and by work instead:

- **Structural:** assert both `NOT EXISTS` predicates appear inside
  `coarse_candidates` and **neither remains** in the final branch, with exact
  occurrence counts on the candidate SQL. Red case: a candidate that moved one.
- **Work:** give the unsupported binding **its own ancestor-period fact**, so
  the omitted pushdown produces measurable discarded work, and assert the
  candidate's `coarse_candidates` executed-row count falls. Without that fact
  there is nothing for the missing predicate to waste, and the witness is inert.

An inert break reads exactly like a blind fixture, and only one of the two is a
finding.

**Control 3 — the timing is the statement, and is not the instrumented run.**
F38's `timingSource` type is `'DETAIL' | 'EXPLAIN_ANALYZE'`
(`apps/api/test/measurements/f38.ts:44`) and its verifier requires `DETAIL`
(`:230`). **This round does not time `DETAIL`.** Define your own source
`'STATEMENT' | 'DETAIL' | 'EXPLAIN_ANALYZE'`, require `STATEMENT` on every
recorded observation, and watch **both** other values go red. Do not reuse F38's
verifier unchanged — v2 told you to, and a faithful round would have had to
mislabel statement time as `DETAIL` to satisfy its own control.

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
F39_ANALYSED_MAIN_P95_MS=<number>
F39_ANALYSED_CANDIDATE_P95_MS=<number>
F39_UNANALYSED_MAIN_P95_MS=<number>
F39_UNANALYSED_CANDIDATE_P95_MS=<number>
F39_UNANALYSED_REGRESSION=<ratio>
F39_STATEMENT_BELOW_3000_MS=YES | NO
F39_STATEMENT_BELOW_2000_MS=YES | NO
```

Then the conditions block; both equality witnesses with their SHA-256s; the
coarse-emitting fixture and what it asserts; the four controls red and restored;
the timing table with `timingSource`; and a node table for the candidate's
analysed plan **ranked by inclusive cumulative time and buffers, never filtered
by output rows** — every node with `Actual Loops > 0` and inclusive time at or
above **50 ms** is reported, a cutoff fixed here before execution. A zero-row
node that consumed time is exactly what this table exists to show; v1 and v2
both told you to delete it. And **what you could not do.**

If equality fails, that is the report — a candidate that changes answers is a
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

## Changed from v1

Seven findings, all upheld:

1. **Control 1 was the same proxy error it existed to prevent.** It required
   attributed nodes to carry output rows; `Plan.Plans[13]` carries none and
   costs `13,436.916 ms`. Rebuilt around executed work, with an
   `Actual Loops = 0` red case.
2. **Nothing bound the timed path to the candidate.**
   `application.detail()` constructs `PostgresBindingRepository` directly
   (`application.service.ts:96`, `submission.repository.ts:529`), so a
   measurement file cannot change what it runs. The round now times the
   statement, interleaved, with a per-observation SQL hash assertion.
3. **The regression denominator was not comparable.** Main and candidate are now
   measured in the same run, same fixture, same session, interleaved, both
   reported.
4. **The F33 precedent was false.** F33 froze a patch to the repository
   (`REPORT-F33.md:31`). Removed, and replaced with an explicit mechanism.
5. **"The anti-join" was two anti-joins.** Both `NOT EXISTS` predicates move;
   the coarse-emitting fixture must hold an unsupported binding as well as a
   resolved one, and there is a second red case for moving only one.
6. **The brief tripped its own stop condition** by claiming one commit above
   `403dc3f` when its own revisions make three.
7. **Timings were mislabelled.** The column is inclusive cumulative time, not
   self time; multiplied per-loop figures are approximate; and the unanalysed
   branch root is `77.452 ms`, not the `48 ms` v1 quoted, which was an inner
   node.

## Changed from v2

Six findings, all upheld:

1. **The report contract still deleted the hotspot.** Control 1 was rebuilt in
   v2 but the report section still said "restricted to nodes that actually carry
   rows" — my patch silently failed to match and I did not check. The node table
   is now ranked by inclusive time and buffers with a 50 ms cutoff fixed before
   execution, never filtered by output rows.
2. **Control 3 demanded a false label.** F38's `timingSource` admits only
   `DETAIL` or `EXPLAIN_ANALYZE`; this round times neither, so a faithful
   implementation would have had to mislabel statement time as `DETAIL`. `F39`
   defines `STATEMENT` and reddens both other values.
3. **Control 2's one-predicate red case was inert.** Moving only the
   `resolved_values` predicate leaves the final `unsupported_values` anti-join
   suppressing the row, so equality stays green. Replaced with a structural
   occurrence assertion plus a work witness, and the unsupported binding now
   needs its own ancestor-period fact or the break has nothing to reveal.
4. **The fixed `main, candidate` order favoured the candidate**, because main
   warms the pages the candidate reads immediately before every recorded sample.
   Now ABBA, with the realised order recorded.
5. **The machine-readable headline overclaimed.** `F39_CLEARS_P95=YES` parses as
   "meets the promise" to anyone reading only the first lines. Renamed to
   `F39_STATEMENT_BELOW_2000_MS` and `F39_STATEMENT_BELOW_3000_MS`.
6. **The revision section went stale again**, this time because I committed a
   `CLAUDE.md` rule after the brief. It now names all four commits and tells you
   to check `git diff 403dc3f..HEAD -- apps packages deploy` rather than count
   commits.
