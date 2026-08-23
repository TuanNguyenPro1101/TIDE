# Brief F29 — disarm the landmine, then measure whether splitting the query removes it

Two rounds, run **in sequence**, one worktree each. Both need PostgreSQL on
5432, so they must not overlap.

**Round 1 adds a guard and changes no product code.**
**Round 2 measures and changes no product code either.** Neither round is
authorised to touch `resolveBindings`. If either one starts to feel like a
rewrite, **stop and say so** — the rewrite is a later decision that depends on
Round 2's numbers.

---

## What is settled, and it is stranger than F28 looked

F28 was reverted-in-effect: not merged. It failed its own pre-committed gate —
whole API suite 327 s → 704 s — and the round was right to open with that.

**The cause is one table with three rows.** I bisected it on one base in one
session, Apple silicon, 10 CPUs, PostgreSQL 17 in Compose, Node v26.5.0, using
the committed `apps/api/test/measurements/resolve-bindings.volume.ts`:

| ANALYZE scope, at 1,159 facts | `resolveMs` | candidate probes |
|---|---:|---:|
| whole catalogue (~44 tables) | 2,438 | 381,570 |
| five tables (`tenant, entity, period, indicator, fact_value`) | **74** | **725** |

Of the eleven tables the query touches, **only `entity_edge` flips it** —
2,441 / 2,437 / 2,443 ms across three runs, against 72–75 ms for
`cell_binding`, `template_version`, `hierarchy_version`, `dim_tuple`,
`scenario`, `submission`, `derivation_snapshot`, `currency` and
`indicator_component`.

`entity_edge` is the hierarchy table. The seed holds **three** rows. It is
joined three times by the recursive walk at
`apps/api/src/data/binding.repository.ts:501`, `:518` and `:529`, which feeds
the `entity_scope` CTE. Accurate statistics on it make the planner mis-estimate
the recursive CTE and explode the fact probes **526×**.

**Two consequences, and the second is why F28 cannot be salvaged by narrowing
its table list.**

1. My 43 ms figure from 2026-08-23 — which the F28 brief was built on — was
   luck. It held only because `entity_edge` was unanalysed.
2. Shipping "analyse everything except `entity_edge`" would package a
   dependency on the planner *not knowing the size of a table*. It also leaves
   a landmine: **a DBA running a routine `ANALYZE` makes every form roughly
   33× slower**, and nothing in the product would connect the two. PostgreSQL's
   own autovacuum will not trip it — a table of 3 to 18 rows never reaches the
   default threshold of 50 changes — which is exactly why it would sit unnoticed
   until a human ran maintenance by hand.

**So "the wall is the planner, not the fan-out" was half right.** The planner
explains the swing; the 381,570 fan-out is what makes a swing that large
possible. That is what Round 2 is for.

---

# Round 1 — the guard

The most dangerous property of this bug is not that it costs 2.4 seconds. It is
that **nobody would know it happened.** Round 1 turns it into a red test.

## What the guard must catch

A full-database `ANALYZE` degrading `resolveBindings`. Nothing else.

## The shape, and I have measured the numbers you need

Same instrument, same conditions as above:

| facts | `entity_edge` | `resolveMs` | candidate probes |
|---:|---|---:|---:|
| 159 | unanalysed | 728 | 381,570 |
| 159 | **analysed** | **5,210** | 381,570 |
| 359 | unanalysed | 277 | **69,195** |
| 359 | **analysed** | **12,605** | **381,570** |

**Assert on the probe count at 359 facts, not on milliseconds.** At 159 both
states report 381,570 probes, so only timing separates them and a timing guard
is machine-dependent and will flake. At 359 the plan shape itself changes —
69,195 against 381,570 — and a probe count is comparable across machines, Node
versions and CI runners. Three rounds of this project argued past each other
over timings taken on different machines; do not add a fourth.

**Use one database, not two.** Create it once, populate to 359, run
`resolveBindings` and capture the probe count, then `ANALYZE entity_edge`, then
run it again and capture the probe count. Two measurements, one setup. Creating
two databases doubles the slowest part for no gain.

## Where it lives, and the constraint that decides it

The default API suite is **48 files, 270 tests, 294.99 s** on my machine. A
guard that adds a minute to every run will be resented and eventually skipped.

Report how long your guard takes and say plainly which suite it belongs in. If
it is fast enough for the default suite, put it there. If it is not, put it
where CI's `validate` job will still run it and **say so in your report** —
a guard nobody runs is not a guard.

## The negative fixture

**Every guard ships with a negative fixture that has been watched to fail.**
Here the failing case is the *current* behaviour, which makes this easy and
means there is no excuse for skipping it: write the assertion, run it against
the analysed state, **paste the failing output verbatim**, then set the
threshold so the unanalysed state passes and the analysed state fails.

Then ask the question that matters: **what wrong answer would this guard still
accept?** Say the answer in your report. A guard that would pass if
`resolveBindings` returned nothing at all, or if the fixture silently analysed
neither state, is not measuring what it claims.

## Round 1 — what it may not do

- No change to `apps/api/src/data/`, and above all none to `resolveBindings`.
- No `ANALYZE` added to seed, bootstrap or any population path. **F28's
  approach is withdrawn** — do not reintroduce it, in any scope.
- No schema change, migration, index, grant, autovacuum setting or dependency.
- No change to `packages/db/src/seed.ts`.
- Do not change any pre-committed threshold.

## Round 1 — acceptance

- The guard, its chosen suite, and its runtime.
- The watched-red output verbatim.
- Your answer to "what wrong answer would this still accept?".
- The whole `pnpm -F api test` duration before and after, against **294.99 s**.
  A guard that costs more than it is worth is a finding.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`.

---

# Round 2 — measure the split, do not build it

**This round writes a prototype in a fixture and throws it away.** It is a
measurement round. Its deliverable is a table of numbers and a recommendation,
and it may well tell me the idea does not work — which is the outcome worth
paying for.

## The idea, stated so you can refute it

`resolveBindings` is one statement containing a recursive hierarchy walk
(`active_hierarchy` → the recursion at `:501`/`:518`/`:529` → `entity_scope`)
and the fact resolution (`candidates` onward). The planner must estimate the
recursion's output before choosing how to probe `fact_value`, and that estimate
is what `entity_edge`'s statistics wreck.

**Split it in two.** Query 1 resolves the scopes and returns concrete ids.
Query 2 takes those ids as parameters — arrays, or a `VALUES` list — and does
the fact resolution with no recursion in sight. The planner then works from a
literal set whose cardinality it knows exactly.

If that reasoning is wrong, **say so and stop**; the round is cheap precisely so
that a refutation costs little.

## What to measure

Build the two-query prototype **inside a measurement fixture**, not in
`binding.repository.ts`. Reuse `resolve-bindings.volume.ts` as the harness.

| axis | values |
|---|---|
| volume | 159, 1,159, and **3,000** facts |
| `entity_edge` | unanalysed, **and analysed** |
| shape | current single statement, and the two-query prototype |

That is twelve measurements. For each, report `resolveMs` (the honest wall
time, both queries summed for the prototype), the candidate probe count, and
rows returned.

**The 3,000-facts row is the one I care most about** and it does not exist yet —
today's fixture stops at 1,159. Pilot volume is higher than anything measured so
far, and a fix that works at 1,159 and dies at 3,000 is not a fix.

## The question the round exists to answer

**Does the two-query shape remove the sensitivity to `entity_edge`
statistics — yes or no?** Not "is it faster". Faster at one volume in one
statistics state is what F26 delivered and it was a 5.1× regression.

Say it in one line, at the top of your report.

## Correctness, and it is not optional even for a prototype

The prototype must return **the same rows** as the current statement. The
nine-case equality instrument already exists —
`apps/api/test/measurements/resolve-bindings.equality.ts`, with a committed
baseline covering normal, empty, `SELF`, `PARENT`, `CHILDREN`, pinned children,
voided-newest, and both currency cases. Run the prototype against it.

**Do not regenerate the baseline.** If the prototype disagrees with it, that is
the finding: report the case and the difference, and stop.

## Round 2 — what it may not do

- **No change to `binding.repository.ts`.** None. The prototype lives in the
  fixture.
- No schema change, index, migration, dependency, or seed-data change.
- No `ANALYZE` in any population path.
- Do not implement the split for real, however good the numbers look. That is a
  separate decision and it belongs to the founder.

## Round 2 — acceptance

- The one-line yes/no on statistics sensitivity.
- The twelve-cell table, every condition stated beside it — machine, CPU count,
  Node version, entity count, period count, fact count, binding count, rows
  returned.
- The equality result against the unchanged baseline.
- A recommendation, including **"do not do this"** if that is what the numbers
  say, and what you would measure next.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`.

---

## Sequencing

Round 1, then `tools/agent/dispose.sh`, then Round 2. Separate branches,
separate reports, separate commits. Do not begin Round 2 while a Round 1
measurement is outstanding.

## Ask first — both rounds

`resolveBindings` or anything else in `apps/api/src/data/` · a new index ·
any schema change or migration · `packages/db/src/seed.ts` · any `ANALYZE` in a
population path · any pre-committed threshold · a new dependency · a cache of
any kind.

## Reporting

Per round: what you did, the rule IDs, every control's output verbatim, the
tables with their conditions, and **what you could not do.** Commit on your own
branch; do not commit to `main`, do not merge, do not push.

Before handing back each round: `tools/agent/dispose.sh`, then

```bash
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

**Do not run `deploy/delivery-test.sh`.** Forty minutes, and it cannot report on
any of this. CI is my leg.

---

## Machine state, measured just now

Branch from `main` as you find it. `main` is **`68fef28`**. **This brief is one
commit after that**, so `main` is one ahead of the revision this line names by
the time you read it.

`origin/main` is at `284f2cc`, where CI reads: `validate` **green**, `Gate 1`
**green**, `images` **green**, `Kubernetes delivery path` **red**. That red is
the old F21 leg — `GET /submissions/:id` exceeding the runner's 20 s poll
ceiling — and **it is not yours to chase.** Round 2's numbers are what will
decide whether it can be closed.

- Ports **8080, 8081, 5432, 9000, 18080 are free.** No containers running, no
  k3d cluster, no stray dev server, no `pgboss` client. Docker daemon up.
- Both rounds need PostgreSQL: `docker compose up -d postgres` from the primary
  checkout. The fixtures create and drop their own databases.
- Node **`22.18.0`** (`.nvmrc`). **Use it.** Every number I quote above is on
  v26.5.0 because that is my shell; PostgreSQL-side figures have agreed within
  1–2% across versions, but say which you used.
- The branch `feature/f28-analyse-populate` and its worktree still exist and are
  **not merged**. Do not build on them and do not delete them; I will retire
  them.
