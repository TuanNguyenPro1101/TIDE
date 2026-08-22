# Brief F26 — the second fact probe exists to name a currency, and it costs 630,000 probes

One round, one worktree, one branch. **This round changes fact-resolution SQL.
That is `apps/api/src/data/` and it is normally Ask first; the founder
authorised this round on 2026-08-22 for the one CTE named below and nothing
else.** Everything outside that stays untouched, and if the work cannot be done
inside that boundary, **stop and say so** — that is a good outcome and it is
cheaper than a patch nobody can review.

---

## What F25 established, and what it did not

Verified twice, by the round and by me re-running its committed fixture, every
figure within 1–2%. Conditions: Apple silicon, 10 logical CPUs, PostgreSQL 17
in Compose, a private database from `apps/api/test/support/test-database.ts`,
the real `CASHFLOW_DEMO` form at 101 bindings, 159 `fact_value` rows, statistics
**analysed** — which is the state a production database is in.

| shape | `resolveBindings`, real | fact-partition probes |
|---|---:|---:|
| 4 entities, 66 periods | 5,585 ms | 625,695 |
| 19 entities, 66 periods | 6,309 ms | 804,465 |
| 4 entities, 132 periods | 5,651 ms | 625,695 |
| 19 entities, 132 periods | 6,356 ms | 804,465 |

Whole `GET /submissions/:id` at the 19-entity shape: **6,309 ms**, which is very
nearly the statement and nothing else. Whole submit: **7,089 ms**, against §5b's
hard ceiling of **3,000 ms**.

**Use the real timing, not the plan's.** F25's report tabulated
`EXPLAIN ANALYZE` execution time, inflated 14–55% by per-node instrumentation on
a plan with millions of node executions. The fixture measures the honest number
as `resolveMs` (`apps/api/test/measurements/resolve-bindings.fanout.ts:159–168`)
and logs it. Quote that one.

Eighteen units is **not** the problem: four to nineteen entities costs +13%, and
doubling the period table costs +1%. The cost is already present at four.

---

## The target, and it is one CTE

`resolveBindings` probes `fact_value` **twice**.

1. `candidates` (`apps/api/src/data/binding.repository.ts:546`) — the real
   resolution. **Out of scope. Do not touch it.**
2. `coarse_candidates` (**`:633`–`:673`**) — a second, full probe over
   `request_methods × binding_period × period_ancestors × entity_scope ×
   fact_value`, computing a `row_number()` window over every matching row and
   selecting eleven columns.

Its **only** consumer is `coarse_values` (`:674`–`:678`):

```sql
SELECT DISTINCT coarse.binding_id, coarse.currency_code
FROM coarse_candidates coarse
WHERE coarse.ordinal = 1 AND coarse.is_void = FALSE
```

which the first branch of the final `SELECT` (`:679`–`:720`, before the
`UNION ALL` at `:721`) uses to emit a row for bindings that
resolved no value, so the caller learns the currency at a coarser grain instead
of nothing.

So a windowed scan of a cross product, eleven columns wide, exists to produce
**a set of `(binding_id, currency_code)` pairs**. At the measured shape it
returns 11 fact rows to the application and probes the partitions 625,695 times.

**That is the round's subject: make `coarse_values` cost what its output is
worth.** How is yours to choose. What must not change is the set of pairs it
produces, and the trap below is why that sentence is not as simple as it looks.

---

## The trap, and it is the reason this brief exists

```sql
WHERE coarse.ordinal = 1 AND coarse.is_void = FALSE
```

`ordinal` is `row_number()` over `(binding_id, entity_id, source_type,
component_key, currency_code, period_id)` ordered by `valid_from DESC,
fact_id DESC`. So this reads: **take the newest row at each coordinate, and keep
it only if that newest row is not void.**

It does **not** mean "any non-void row at the coordinate". When the newest row
at a coordinate is void, the coordinate contributes nothing — even though older
non-void rows are still sitting there, because `fact_value` is INSERT-only
(rule #1) and voiding is how a coordinate is retracted.

The obvious rewrite — `EXISTS (… AND fv.is_void = FALSE)` — **resurrects every
voided coordinate**, and a finance reader would see a figure that was
deliberately withdrawn.

**And nothing would catch it.** `grep` finds **no fixture anywhere in this
repository that sets `is_void = TRUE`** — six mentions in
`apps/api/test/binding.repository.integration.test.ts`, all `false`. The naive
rewrite passes all 269 API tests.

## Part A — write that fixture first, before touching the query

Before any change to the SQL:

1. A fixture where a coordinate's **newest** row is void and an **older** row at
   the same coordinate is not. `coarse_values` must produce **no** pair for that
   binding, and the binding must resolve exactly as it does today.
2. Watch it red on purpose: apply the `EXISTS (… is_void = FALSE)` rewrite,
   run it, paste the failing output verbatim, restore.

**If that fixture cannot be made to fail against the naive rewrite, stop and say
so** — it would mean I have misread the semantics, and the rest of this brief
rests on that reading.

Add the sibling case while you are there: newest row void **and** no older row,
which must also produce nothing.

## Part B — reduce the fan-out

Only after Part A is green and its control has been watched red.

Constraints, all of them:

- `candidates`, `live_components`, `component_values` and `resolved_values` are
  **untouched**. This round changes `coarse_candidates` and `coarse_values` and
  the final `SELECT` only insofar as it consumes them.
- No index, no migration, no schema change, no setting, no seed change.
- `getCellHistory` (`apps/api/src/data/submission.repository.ts`) has **no**
  coarse branch — I checked, and this is genuinely a single-site fix. If you
  find a second copy I missed, stop and say so; that would change the round.
- The result of `resolveBindings` must be **identical**, not merely plausible.

---

## Thresholds, fixed now, before any change

- **Primary, and it is machine-independent.** `factPartitionLoops` at the
  baseline shape must fall from **625,695 to at most 62,570** — a tenfold
  reduction. The committed fixture already reports this number, so it is
  comparable across machines, across Node versions and across rounds, unlike
  milliseconds. **This is the acceptance.** Three rounds of this project have
  argued past each other over timings taken on different machines; the probe
  count ends that.
- **Product.** The submit handler at the 19-entity shape must come inside §5b's
  hard **3,000 ms**. That number is §5b's, not mine.
- **Equality.** Across a matrix of at least: a binding that resolves normally; a
  binding that resolves nothing; `SELF`, `PARENT` and `CHILDREN` scope; a
  consolidated submission with `pinned_children`; a voided newest row; a
  currency-constrained binding (`currency_code` non-null) and an unconstrained
  one. Same input, same output, before and after — compared as data, not by
  eye.
- **Never loosened.** `statement_timeout` 30,000 ms
  (`packages/db/src/database.ts:38`), `SUBMIT_TIMEOUT_MS`, the poll budgets, the
  reconciler interval and grace, §5b's p95 < 2 s and hard < 3 s. A measurement
  taken against a smaller seed than the one that ships is a failed round.

If the tenfold reduction is not reachable without touching `candidates`,
**report that with the number you did reach and stop.** A measured partial
result plus a named obstacle is worth more than a wider change nobody
authorised.

---

## Acceptance

- Part A's fixture, and its watched-red output verbatim.
- The equality matrix, with how it was compared.
- The re-run of `apps/api/test/measurements/resolve-bindings.fanout.ts` — all
  four scenarios, both statistics states — reporting `resolveMs` and
  `factPartitionLoops` before and after, in one table.
- The two Part C handler numbers at the 19-entity shape, against §5b.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`.
- **Use Node `22.18.0`**, the pinned version. F25 ran on 24.15.0 and I re-ran on
  26.5.0; the PostgreSQL-side numbers agreed within 1–2%, so the drift did no
  harm — but the handler numbers contain Node work and this round is the one
  that decides whether §5b is met.

`UAT.md` does not move. Nothing here changes what a person sees, only how long
they wait for it.

Do not run `deploy/delivery-test.sh`: it passes on this machine and cannot
report on any of this. **CI is my leg** — it runs on the founder's push and I
read it. Say in your report that the CI side is unproven; that is correct, not a
gap.

---

## Ask first

`candidates` or anything downstream of it · `periodCoordinateCtes`,
`periodScopeCte`, `periodAggregateSql` · `getCellHistory` · a new index · a
schema change or migration · `packages/db/src/seed.ts` · any pre-committed
threshold above · a new dependency · **any change to what `resolveBindings`
returns**, as opposed to how fast it returns it.

## Reporting

What changed and why, the rule IDs, every control's output verbatim, the
before/after table, and **what you could not do**. Commit on your own branch; do
not commit to `main`, do not merge, do not push. Before handing back:
`tools/agent/dispose.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.

---

## Machine state

Branch from `main` as you find it. `main` is **`49cd245`** — the F25 merge. Ten
commits are local and unpushed, **including this brief**, so `main` is one
commit ahead of the revision this line names by the time you read it.

Measured on `49cd245`: `pnpm lint`, `pnpm typecheck` clean; `pnpm -F api test`
**269**, `pnpm -F web test` **118**, `pnpm -F @tide/db test` **76**.

Ports 8080, 8081, 5432, 9000 and 18080 are free. No k3d cluster, no stray dev
server, no `pgboss` client. **PostgreSQL is stopped** — start it with
`docker compose up -d postgres` from the primary checkout; the integration files
and the measurement fixture create and drop their own databases.
