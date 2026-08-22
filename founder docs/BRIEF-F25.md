# Brief F25 — what the fan-out is made of, and whether it survives eighteen units

One round, one worktree, one branch. **This round measures and changes no
product code.** Its deliverable is four numbers and a decomposition, and it may
well end by telling the founder that a screen the pilot depends on does not
survive its own scale. That is the outcome worth paying for.

---

## Why this exists, and what the last round already settled

F21 was "the recalculation outruns CI's 30-second `statement_timeout`". The F21
round measured it and closed two doors, both correctly:

- **The missing-statistics hypothesis is dead.** On a fresh database
  `resolveBindings` runs *faster* with no statistics than with them — roughly
  three times. Reproduced twice: the round measured 0.332, I measured 0.418 on
  the same shape. **No `ANALYZE` goes into the seed or the bootstrap**, and this
  round must not propose one.
- **My own arithmetic in the F21 brief was wrong**, and it is what made the
  statistics hypothesis look necessary. I computed an eighteen-fold gap from
  P5's 1,672 ms. The real current number is **2.2–8.0 s**, so the gap to 30 s is
  four- to elevenfold — which a contended 2-CPU runner reaches with no exotic
  explanation at all. Weigh my confidence accordingly in what follows.

What the round's own plan JSON says, read node by node rather than from its
summary (`founder docs/F21-plans/resolve-unanalysed.json` and
`resolve-analysed.json`):

| | un-analysed | analysed |
|---|---:|---:|
| statement | 2,638.6 ms | 7,976.3 ms |
| loops on **each** `fact_value` partition | **629,937** | **629,937** |
| total node executions | 4,190,079 | 4,210,700 |
| rows returned | 115 | 115 |
| root estimate / actual | 5 / 115 | 5 / 115 |

The database held **159 `fact_value` rows**.

**The loop counts are identical either side of `ANALYZE`.** Statistics never
touched the fan-out; they only changed the price of each probe. So the cost is
not data volume and not the planner — it is the **shape** of the query, and
that is the subject of this round.

One more measured fact, and it is mine to own: **P9's seed expansion, which I
reviewed and merged, moved this query by 32–75%.** Same machine, same process,
same 101 bindings, same 66 periods, only `packages/db/src/seed.ts` differing —
87 fact rows gave 1,695 ms / 3,065 ms, and 159 rows gave 2,238 ms / 5,360 ms.
The expansion stays, because a derived period cannot be approved without it. It
is named here so that **no measurement in this round is taken against a
deliberately small seed**, and so nobody later mistakes seed growth for a fix.

## What is at stake, in the founder's terms

`resolveBindings` is not only on the submit path. `GET /api/submissions/:id`
runs it through `detail()` (`apps/api/src/submission/application.service.ts:96`)
→ `materialise()` (`:108`), and the only cache in
that path (`PublishedWorkbookCache`, `binding.service.ts:707`) holds the
**workbook layout**, not the resolution. So it runs on **every open of a form**,
every submit, every approval, and every export.

At demo scale that is roughly two seconds before a grid shows numbers —
tolerable. What this round must find out is whether it is still two seconds when
the tenant is a parent and **eighteen** member units instead of three.

---

## Revision and machine state

Branch from `main` as you find it. `main` is **`ea09ab1`** — the F21 Part A
merge. Six commits are local and unpushed, **including this brief**, so `main`
is one commit ahead of the revision this line names by the time you read it.

Measured on `ea09ab1`: `pnpm lint`, `pnpm typecheck` clean; `pnpm -F api test`
**269**, `pnpm -F web test` **118**, `pnpm -F @tide/db test` **76**.

Ports 8080, 8081, 5432, 9000 and 18080 are free; Docker is up; no k3d cluster;
no stray dev server. `pnpm -F api test` needs PostgreSQL on 5432 —
`docker compose up -d postgres` from the primary checkout.

**Do not run `deploy/delivery-test.sh`.** It passes on this machine — three full
runs on 2026-08-22 — so it cannot report on any of this, and it costs forty
minutes. CI is the only place F21 shows, CI only runs on the founder's push, and
**reading it is my leg, not yours.** Say in your report that you could not prove
the CI side; that is the correct outcome, not a gap.

---

## The instrument

`apps/api/test/support/test-database.ts:30` creates a fresh database, migrates
and seeds it. Everything below is built **on top of that, inside the test**, by
inserting rows. **No product code, no migration, and above all no change to
`packages/db/src/seed.ts`** — the demo seed is what ships, and the last round
proved that changing it moves the very number you are measuring.

The three tables a larger hierarchy needs, and they are all plain inserts:

- `entity` — `entity_id, tenant_id, code, name, entity_type, valid_from`;
  `entity_type` is `PARENT | MEMBER_UNIT | BRANCH` (`0002_master_data.sql:26`).
- `hierarchy_version` — the seeded one is already `ACTIVE`; `resolveBindings`
  picks the active version per tenant at `binding.repository.ts:472`.
- `entity_edge` — `hv_id, child_entity_id, parent_entity_id, tenant_id`
  (`0002_master_data.sql:52`). The seeded tenant has **three** edges.

**Neutral tokens only.** No real unit, project or customer name goes into
anything under `apps/` or `packages/` — `UNIT_D` … `UNIT_S` is fine.

Why the hierarchy is the axis worth naming first: `CASHFLOW_DEMO` declares
**two `CHILDREN` bindings out of seventeen** (`apps/api/src/demo/publish.ts`),
and today `CHILDREN` means three children. At pilot it means eighteen.

---

## Part A — decompose 629,937

Before scaling anything, answer what the number is made of at today's shape.

629,937 ÷ 101 bindings ≈ 6,237. **What is the 6,237?** The round before this one
noted a hash join on the coarse-candidate branch estimating 1 row and returning
**6,363**. Identify which CTE produces that cardinality and what multiplies to
it — periods, entities, components, partitions, or the recursion.

Deliverable: a written factorisation of the loop count into named factors, each
tied to a CTE in `binding.repository.ts:446`–`:620`, with the actual row count
of each taken from a plan rather than from reasoning.

**Do not optimise anything.** No index, no CTE rewrite, no setting.

## Part B — sweep one axis at a time

The point is to learn **which** axis drives the cost, not merely that a big
database is slower. Change one thing per measurement, keep the rest fixed, and
state every condition beside every number.

1. **Entity axis.** 4 entities (as seeded) → **19** (one parent, eighteen
   `MEMBER_UNIT` children on the active hierarchy version). Periods unchanged.
2. **Period axis.** 66 periods (as seeded) → roughly double, by inserting
   further `MONTH` periods for the same tenant. Entities unchanged. Note that
   `period_order` (`apps/api/src/data/period-coordinate.ts:5`) windows the whole
   `period` table for the tenant.
3. **Both together**, to see whether the two multiply or merely add.

For each of the three, report: loop count on a `fact_value` partition, total
node executions, statement time, rows returned — **and do each in both the
un-analysed and the analysed state.** `ANALYZE` made it three times *worse* at
demo scale; whether that inverts at pilot scale is not knowable from here, and
if it inverts that is itself a finding.

## Part C — what a person would feel

At the 19-entity shape, measure the **whole** `GET /api/submissions/:id` and the
whole submit recalculation, not just the one statement, so the number can be
compared against §5b's budget rather than against itself.

---

## Thresholds, fixed now, before the measurement

Committed in advance, because a number that will reshape a plan must not be
chosen after seeing the plan.

- **Product blocker.** If `resolveBindings` at the 19-entity shape exceeds
  **30,000 ms**, F21 is reproduced at pilot scale and it stops being a CI
  problem. **Stop there and report** — that single result is worth the round,
  and everything after it is a different decision for the founder.
- **§5b breach.** §5b budgets the whole submit at **p95 < 2 s**, hard **< 3 s**.
  Report plainly whether the 19-entity shape is inside or outside that. It is
  already close at demo scale, so a breach here is expected rather than
  surprising — say it anyway, with the number.
- **Which axis wins.** Whichever of the entity and period sweeps produces the
  larger multiplier on the loop count is the branch the next round targets. Name
  it explicitly in your conclusion, including if the answer is "neither — they
  are comparable", which would point at the binding count instead.
- **Never loosened, for any reason.** `statement_timeout` stays at 30,000 ms
  (`packages/db/src/database.ts:38`). `SUBMIT_TIMEOUT_MS`, the poll budgets, the
  reconciler interval and grace, and §5b's numbers all stay. **A threshold moved
  to make a measurement pass is a failed round**, and so is a measurement taken
  against a smaller seed than the one that ships.

---

## Acceptance

- Part A's factorisation, each factor tied to a named CTE and evidenced by a
  plan.
- Part B's three sweeps × two statistics states, every condition stated beside
  every number — machine, CPU count, whether Compose or a bare database, entity
  count, period count, `fact_value` count, binding count, rows returned.
- Part C's two end-to-end numbers against §5b.
- A one-line answer to: **which axis drives the fan-out.**
- A fixture that builds the 19-entity shape and is **re-runnable**, committed
  with the round, so the next person measures the same thing rather than
  rebuilding it by hand. It is a measurement fixture, not a guard — it does not
  need a watched-red control, and it must not be wired into the default suite if
  it is slow. Say which suite it belongs to and why.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`.

`UAT.md` does not move; nothing here changes what a person sees.

---

## Ask first

Any change to the SQL of `resolveBindings` or `getCellHistory` · any change to
`periodCoordinateCtes`, `periodScopeCte` or `periodAggregateSql` · a new index ·
a schema change or migration · **any change to `packages/db/src/seed.ts`** · any
change to a pre-committed threshold above · a new dependency · anything in
`apps/api/src/data/` beyond reading and measuring.

If the decomposition in Part A makes an obvious fix look irresistible — a
`MATERIALIZED` hint, a join reordered, an index — **write it down and stop.**
That is fact resolution and consolidation, reviewed line by line, and this round
is not authorised to touch it. A named fix in your report is worth more than a
patch nobody can review against a measurement that does not exist yet.

## Reporting

The factorisation, the sweeps with their conditions, the end-to-end numbers, the
axis answer, and **what you could not do**. Commit on your own branch; do not
commit to `main`, do not merge, do not push. Before handing back:
`tools/agent/dispose.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.

One note on reading the delivery test if you run it against the brief's advice:
**a `[delivery-test] FAILED at line N` line does not mean the run failed.** The
ERR trap fires on probes the script itself catches and retries. The only
reliable signal is the last line — `completed and cleaned up` versus
`cleanup completed after failure (exit 1)`.
