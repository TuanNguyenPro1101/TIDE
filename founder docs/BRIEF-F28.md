# Brief F28 — the wall is the planner, and there are three population paths, not one

One round, one worktree, one branch. **This round changes `packages/db`, which
is a danger zone reviewed line by line. The founder authorised it on 2026-08-23
for the population paths named below and nothing else.** No schema change, no
migration that alters a table, no index, no seed *data* change. If the work
cannot be done inside that boundary, **stop and say so.**

---

## What is settled, and it inverts a conclusion this project has held since F21

At **1,159** tenant `fact_value` rows, on one machine in one session, same query,
same data, F27's committed volume instrument:

| database state | `resolveMs` | candidate probes |
|---|---:|---:|
| un-analysed | **cancelled at 30,000 ms** (`57014`) | 381,570 |
| analysed | **42.982 ms** | 725 |

Measured by the F27 round and reproduced independently by me on
`feature/f27-fact-prune`, Apple silicon, 10 CPUs, PostgreSQL 17 in Compose,
Node v26.5.0:

```bash
cd apps/api && F27_VOLUME=noise-1159 F27_ANALYZE=1 \
  npx tsx test/measurements/resolve-bindings.volume.ts
```

More than **700×**. With statistics the planner finds the index walk
`fact_value_coordinate_idx` was built for; without them it nested-loops the
whole tenant. **The wall F27 failed to clear is the planner, not the fan-out.**

**F21 declared the statistics hypothesis dead, and it was wrong** — it measured
at **159** rows, where un-analysed happens to be faster. The F25 brief said out
loud that this might invert at volume and would be a finding if it did, and then
forbade the next round from testing it. That prohibition is withdrawn. This
round exists because I wrote it.

**Do not take this as licence to reach for `ANALYZE` wherever a query is slow.**
The scope below is populate-time only.

---

## Part A — name the set before writing anything

`fact_value` is populated by **three** paths and my last three briefs each named
one file where there was a set. Read all three before you change any:

1. **Tests.** `apps/api/test/support/test-database.ts:30` — creates a private
   database, `runMigrations`, then `seedDemo`. Each integration file then
   publishes and loads its own facts *after* that. This is the path that makes
   CI's `validate` slow.
2. **Local demo.** `pnpm -F @tide/db migrate` → `seed` → `pnpm -F api
   publish:demo` → opening balances → issuances, wrapped by `pnpm demo:reset`
   and `tools/demo-up.sh`.
3. **Delivery.** The bootstrap job at `deploy/delivery-test.sh:3195` runs
   `@tide/db/dist/cli.js`, then `seed.js`, then `publish-demo.js`, then
   `load-demo-opening-balances.js`.

**`ANALYZE` at the end of `seedDemo` is not sufficient and would be the wrong
answer.** In paths 2 and 3 the opening balances — real `fact_value` rows — are
written *after* `seedDemo` returns, so a seed-time analyse leaves exactly the
rows that matter unanalysed. F21's brief already warned that a developer's
`seed` and CI's bootstrap must end in the same state; they currently do, and
they must still do so when you are finished.

4. **The real opening-balance loader.** `apps/api/src/load-opening-balances.ts`,
   exposed as `pnpm -F api load:opening-balances <file.json>`. **In scope — added
   2026-08-23 after a round stopped and asked.** It was missing from the first
   version of this brief, and it is arguably the most important of the four:
   it is the operator path that loads a pilot unit's **real** opening balances in
   one go, and the next thing anyone does afterwards is open a form. It goes
   through the same `PostgresOpeningBalanceRepository` as path 3's demo variant
   and connects with `DATABASE_URL`, i.e. the owner role, so it carries no extra
   privilege question.

**And the writer that is deliberately NOT in scope.** `fact_value` is written
from exactly four places in product code: `packages/db/src/seed.ts`,
`apps/api/src/data/opening-balance.repository.ts` (both loaders),
`apps/api/src/data/submission.repository.ts` and
`apps/api/src/submission/commit.service.ts`. The last two are **freeze-on-approve
at request time**, running as `tide_app`, which has no `MAINTAIN`. That path
cannot analyse and must not try. It is the runtime staleness case and it stays
**diagnose only**.

So the invariant is: **every operator-invoked path that finishes writing facts
ends analysed. The request-time writer does not, and that is a known gap to be
written up, not closed.**

Deliverable for Part A, before any change: a written statement of **where each
of the four paths finishes populating**, and where analysis therefore has to
happen for all four to end in the same state. The enumeration above is mine and
it has already been wrong once — if you find a fifth writer, stop and say so
again.

## Part B — the privilege question, and answer it before you design

`ANALYZE` requires table ownership, superuser, or the `MAINTAIN` privilege.
`grep` finds **no `MAINTAIN` grant anywhere** in `packages/db/migrations/`, and
`tide_app` is `NOLOGIN` with the grants listed in `0008_roles_and_grants.sql`.

The three population paths connect as the **migration owner**, not as
`tide_app`, so populate-time analysis is permitted. **Confirm that yourself** —
state which role each path connects as and quote how you checked.

**If your design needs `tide_app` to run `ANALYZE`, stop.** Granting `MAINTAIN`
to the application role is an Ask-first privilege change and it is not in this
round. Say what you would need and why.

## Part C — make all three paths end analysed

Smallest thing that satisfies Part A's statement. My expectation is one exported
helper in `packages/db` called at the end of each chain, but the shape is yours
to choose and I would rather see a better one.

Constraints:

- **No schema change, no `ALTER TABLE`, no index, no per-table autovacuum
  setting.** Autovacuum tuning is a different round with a different risk.
- **No change to seed *data*.** `packages/db/src/seed.ts` may gain a call; its
  rows must not move. The last round that changed seed rows moved the very
  number it was measuring.
- Analysing the whole database is acceptable if it is fast; analysing a
  hand-written list of tables is **not**, unless the list is enumerated from the
  catalogue. A guard that reads a hand-written list tests the list.
- The runtime case — statistics going stale after a real issuance writes
  hundreds of facts in production — is **diagnose only**. Say what you observed
  and what you would propose. Do not implement it.

## Part D — the guard, and it ships with this round

**Every guard ships with a negative fixture that has been watched to fail.**

Write one that fails if a population path stops analysing. Enumerate the tables
from the catalogue, not from a list you typed, and assert that after each path
completes, the tables that matter report a non-null `last_analyze` or
`last_autoanalyze` in `pg_stat_all_tables`.

Then break it on purpose — remove the analyse call — run it, **paste the failing
output verbatim**, and restore. If it cannot be made to fail, say so; that means
the guard is inert and it is worth more to know that than to ship it.

---

## Thresholds, fixed now, before any measurement

- **Primary, and it is the acceptance F27 failed.** At **1,159** tenant facts,
  `resolveBindings` must complete **inside** the 30,000 ms `statement_timeout`
  through the ordinary population path — with no `F27_ANALYZE=1`, because the
  point of this round is that the ordinary path is already analysed. Report the
  number.
- **Wall-clock, and it is mandatory.** Run, isolated, immediately before and
  immediately after your change, same machine, same session:

  ```bash
  cd apps/api && pnpm vitest run test/submission.commit.integration.test.ts
  ```

  It must not regress. **This threshold exists because I got the last one
  wrong**: F26 met a probe-count acceptance while making this file 8.6× slower,
  and I merged it. A count-based win that costs wall-clock is a failed round.
- **The cost you might not expect.** 48 integration files each create and
  populate their own database. If analysis adds time per database, the suite
  pays it 48 times. Report the **whole** `pnpm -F api test` duration before and
  after. On the current tree it is **294.99 s** (48 files, 270 tests, exit 0),
  measured on my machine on 2026-08-23. **If the round makes the suite slower
  overall, that is a finding, not a rounding error** — report it and stop.
- **Never loosened.** `statement_timeout` 30,000 ms
  (`packages/db/src/database.ts:38`), `SUBMIT_TIMEOUT_MS`, the poll budgets, the
  reconciler interval and grace, §5b's p95 < 2 s and hard < 3 s, and every
  vitest per-test timeout. A threshold moved to make a measurement pass is a
  failed round.

---

## Acceptance

- Part A's written statement of the three paths and where each finishes.
- Part B's answer on roles, with how you checked.
- The 1,159-row number through the ordinary path.
- The isolated wall-clock pair, and the whole-suite duration pair.
- Part D's guard, and its watched-red output verbatim.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, **`pnpm -F @tide/db test`**
  — that last one is not optional this time; the change is in that package.
- A one-line answer to: **does the demo start faster, slower, or the same?**

`UAT.md` does not move. Nothing here changes what a person sees, only how long
they wait.

**Do not run `deploy/delivery-test.sh`.** It costs forty minutes and passes on
this machine. But **do** say in your report what you expect it to do differently
after this change, because path 3 is its bootstrap and I will be reading CI
against your prediction.

## Ask first

`MAINTAIN` or any grant change · any schema change, migration or index · any
autovacuum setting · seed **data** · `apps/api/src/data/` · any pre-committed
threshold above · a new dependency · anything that runs `ANALYZE` at request
time.

## Reporting

What changed and why, the rule IDs, Part A's set, Part B's roles, every
control's output verbatim, all three timing pairs, and **what you could not do.**
If the suite gets slower overall, say so in the **first line**.

Commit on your own branch; do not commit to `main`, do not merge, do not push.
Before handing back: `tools/agent/dispose.sh`, then

```bash
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

---

## Machine state, measured just now

Branch from `main` as you find it. `main` is **`284f2cc`**. **This brief is one
commit after that**, so `main` is one ahead of the revision this line names by
the time you read it. Thirteen commits are local and unpushed; `origin/main` is
at `5847662`, where CI's `validate` is **red**.

**That red is expected to be fixed on this tree and is not yours to chase.** It
was F26's materialised CTE; the SQL was reverted in `eaca183` while keeping
every fixture F26 wrote. On the current tree the API suite is **48 files, 270
tests, exit 0, 294.99 s**, against **878.59 s** this morning. `pnpm lint` and
`pnpm typecheck` exit 0.

- Ports **8080, 8081, 5432, 9000, 18080 are free.** No containers running, no
  k3d cluster, no stray dev server, no `pgboss` client, no leftover worktrees.
  Docker daemon up (29.6.2).
- This round needs PostgreSQL: `docker compose up -d postgres` from the primary
  checkout. The fixtures create and drop their own databases.
- Node **`22.18.0`** (`.nvmrc`). **Use it.** My numbers above are on v26.5.0
  because that is my shell.
- `working_calendar` ends `2026-12-31`; the demo derives its second period from
  the clock and **refuses** past that. Correct behaviour, report it, do not
  extend the calendar.

**You may sign in to the demo with the seeded accounts** if you need to check
that the demo still comes up: `parent-demo`, `unit-a-demo`, `unit-b-demo`,
`unit-c-demo`, password as printed by `demo-up.sh`. Founder authorised
2026-08-18 for implementing agents; it extends to nothing else and to no real
credential.
