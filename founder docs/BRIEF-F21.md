# Brief F21 — the recalculation that outruns the runner, and the four legs hiding behind it

One round, one worktree, one branch. **Part A is measurement and is mandatory.
It may refute this brief, and that is a good outcome. Part B does not start
until Part A has produced a number.**

---

## Why this round is worth more than its timeout

F21 reads as "one leg of one gate is slow". It is not. `prove_forced_queue_paths`
is called from `prove_minimum_cash_comment` at `deploy/delivery-test.sh:2653`,
and **`prove_cell_history` is at :2610, inside the same function, after it**. So
every proof behind F21 has never run on CI:

- `prove_cell_history` — B31 `INPUT/opening-balance` and B32
  `ADJUSTMENT/legacy-coefficient`;
- `prove_noncomputing_approval`;
- and whatever any future round adds after them.

That is not a hypothetical cost. **F24 — a returned-and-resubmitted submission
showing no provenance at all, for every cell — sat on `main` for weeks** because
F21 killed the run two legs earlier and nobody ran the whole thing locally. It
was found on 2026-08-22 only because a round happened to add a return cycle and
someone ran the delivery test to the end.

**A gate that has been red for one known reason is not "green except for that
reason". Everything behind the failure is unmeasured.** Closing F21 restores
sight of four proofs, and that is the round's real value.

---

## Revision and machine state

Branch from `main` as you find it. `origin/main` is **`59d4e44`** (the P9 merge,
pushed by the founder on 2026-08-22). Two commits are local and unpushed: a
`MEMORY.md` note, and **this brief itself** — so by the time you read it, `main`
is one commit ahead of the revision it names. Nothing else has landed.

Measured on `59d4e44`: `pnpm lint`, `pnpm typecheck` clean; `pnpm -F api test`
**269**, `pnpm -F web test` **118**, `pnpm -F @tide/db test` **76**.

Ports 8080, 8081, 5432, 9000 and 18080 are free; Docker is up; no k3d cluster,
no stray dev server, one `pgboss` client at most. `pnpm -F api test` needs
PostgreSQL on 5432 — `docker compose up -d postgres` from the primary checkout.

CI on `59d4e44`: `validate`, `Gate 1 fixture and browser parity` and `images`
green; `Kubernetes delivery path` red, **for F21 and nothing else**.

---

## What is actually known, with the conditions attached

**The CI symptom, from run `32547513594` on `59d4e44`:**

```text
[delivery-test] queued failed submit did not return to DRAFT with
MIN_CASH_COMMENT_REQUIRED after 367s (30 polls; each request max 20s plus 2s sleep)
```

and the submission detail in the same output shows it **did** reach `DRAFT` —
with `fromState: PROCESSING`, `failureCode: WORKER_LOST`. So the chain below the
assertion behaved exactly as designed: the submit was enqueued (S4), the job
failed, the reconciler waited out its grace and recovered the row (S3). The test
wanted `MIN_CASH_COMMENT_REQUIRED` and got a worker that lost its job.

**P5's measurement, and its conditions** — Compose, not Kubernetes; the
`CASHFLOW_DEMO` form; 101 bindings resolving to 115 rows:

| what | value |
|---|---|
| whole recalc, p50 | 2,353 ms |
| whole recalc, slowest | 3,150 ms |
| same, API limited to 2 CPUs, p50 / slowest | 2,360 ms / 4,328 ms |
| `resolveBindings`, one statement | ~1,672–1,679 ms — **71% of the recalc** |
| `pg_stat_activity` during that statement | **86/86 samples on CPU, never waiting** |
| §5b, same 101-binding form, on an M4 | 761 ms |

§5b's budget is **p95 < 2 s**, hard limit **< 3 s**.

**And the fact that reshapes this round: F21 does not reproduce on a laptop.**
Three full `deploy/delivery-test.sh` runs on 2026-08-22 — `main`, `feature/p9`,
and the merge commit — and **all three forced-queue legs passed every time**.
The merge run exited 0. So the delivery test is not your instrument here: running
it will cost you forty minutes and tell you nothing.

---

## The gap this brief exists to explain

1,672 ms locally against a statement that exceeds a 30,000 ms `statement_timeout`
on the runner is roughly **eighteen times**. A slower machine does not do that.
A different **query plan** does.

So the question this round must answer first is not "why is it slow" but:

> **Is CI running the same plan as a laptop?**

And there is a specific, cheap reason to think it is not. `grep` finds
**no `ANALYZE` and no `VACUUM` anywhere** — not in `packages/db/migrations/`, not
in `packages/db/src/seed.ts`, not in the delivery bootstrap chain at
`deploy/delivery-test.sh:3195`, which runs migrate → seed → publish → load
opening balances and then the proofs begin. A developer's database has been in
use for weeks and has statistics. **A CI database is minutes old and may have
none at all** — several tables the query depends on are below PostgreSQL's
default autovacuum-analyze threshold of 50 rows plus 10%, so autovacuum may never
touch them. `period` is one of them, and `period_order`
(`apps/api/src/data/period-coordinate.ts:5`) scans and windows it.

**This is a hypothesis, not a finding, and I have not tested it.** My traces have
been wrong repeatedly — the F22 brief's whole premise was refutable from the
schema, and the fix it recommended would have made things worse. Part A exists to
decide it, and **refuting it is a good outcome**: it would move the next
measurement to contention on the runner instead, which is a different round.

### The reproduction you can actually reach

You do not need CI, and you do not need the delivery test.
`apps/api/test/support/test-database.ts:30` creates a **fresh database, migrates
it, seeds it, and hands it over** — with no `ANALYZE`, which is exactly the shape
CI is in. That is your instrument, and it costs seconds.

---

## Part A — measure, before changing anything

The statement is `resolveBindings`, **`apps/api/src/data/binding.repository.ts:410`**,
whose `WITH RECURSIVE` begins at `:446` and composes `periodCoordinateCtes` (`:460`) and
`periodScopeCte` (`:461`).

**There is a second call site of the same machinery.** `getCellHistory`
(`apps/api/src/data/submission.repository.ts`, `WITH RECURSIVE` at `:825`, the helpers at `:842` and `:843`) builds its query from
the same two helpers plus `periodAggregateSql`. Whatever you learn about one
applies to the other, and any change that helps one must be checked against the
other — this project has shipped a one-sided repair three times. Measure both.

Produce, for the `CASHFLOW_DEMO` form and its 101 bindings:

1. `EXPLAIN (ANALYZE, BUFFERS)` for `resolveBindings` on a **freshly seeded,
   un-analysed** database.
2. The same, after `ANALYZE` on that database and nothing else.
3. The same pair for `getCellHistory`.
4. Wall-clock timing for each of the four, stated with its conditions —
   machine, whether Compose or a bare database, how many bindings, how many rows
   returned.

State plainly which nodes differ between the two plans, and whether the row
estimates the planner used were near or wildly off the actual counts.

**Do not tune anything in Part A.** Do not add an index, do not rewrite a CTE, do
not change a setting. The deliverable is two plans and four numbers.

---

## Thresholds, fixed now, before the measurement

These are committed in advance because a number that decides a plan must not be
chosen after seeing the plan.

- **Refutation.** If the un-analysed statement is within **1.5×** of the analysed
  one, the statistics hypothesis is dead. **Stop, report, and do not start Part
  B.** Say so plainly; that finding is worth the round.
- **Local reproduction.** If the un-analysed statement exceeds **30,000 ms**, you
  have reproduced F21 on a laptop. Say so in the first line of your report — it
  converts a CI-only failure into one anybody can reproduce, and it is the single
  most valuable result this round could produce.
- **Success.** If Part B runs, the un-analysed statement must come to within
  **1.25×** of the analysed one, and the analysed one must not regress by more
  than **10%** against P5's 1,672 ms under comparable conditions.
- **Never loosened, for any reason.** `statement_timeout` stays at 30,000 ms
  (`packages/db/src/database.ts:38`) and 15,000 ms for the diagnostic session
  (`deploy/delivery-test.sh:338`). The delivery test's poll budgets stay. §5b's
  p95 < 2 s and hard < 3 s stay. The reconciler interval and grace stay. **A
  threshold moved to make a measurement pass is not a fix, and this brief will
  treat it as a failed round.**

---

## Part B — only if Part A names a cause

Scope it to what Part A actually showed, and keep the semantics of both queries
untouched. What the result must **not** do is change what either query computes.

If the cause is missing statistics, the smallest honest repair is to make the
database analysed after it is populated, in the same place the population
happens. That is `packages/db` — a **danger zone**, reviewed line by line, but a
single statement that changes no schema, no data and no semantics. Where exactly
it belongs — the seed, the migration runner, the bootstrap chain, or all of them —
is part of what you report; note that a developer running `pnpm -F @tide/db seed`
and CI running the bootstrap must end in the same state, or the two will diverge
again and the next person will measure a laptop that does not resemble the
runner.

**Any change to the SQL of `resolveBindings` or `getCellHistory`, to
`periodCoordinateCtes`, `periodScopeCte` or `periodAggregateSql`, or a new index,
is Ask first.** Those queries are fact resolution and consolidation. Stop and say
what you would change and why.

---

## Acceptance

- The two plans and four numbers from Part A, with conditions stated beside each.
- A written answer to: **is CI running a different plan, yes or no**, and what in
  the plan says so.
- If Part B runs: a fixture that fails without the change and passes with it, and
  the fixture must be built on a **fresh un-analysed database**, because one
  built on a warm developer database cannot tell the two states apart. Watched
  red: paste the failing output verbatim.
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F @tide/db test`.
- **No delivery-test run is required and none is wanted.** It passes on this
  machine, so it cannot report on F21. Proof that F21 is closed comes from CI,
  which only the founder's push starts; that leg is mine, not yours, and I will
  read it. Say in your report what you could not prove for this reason — that is
  the correct outcome, not a gap on your side.

`UAT.md` does not move; nothing here changes what a person sees.

---

## Ask first

Any change to the SQL of `resolveBindings` or `getCellHistory` · any change to
`periodCoordinateCtes`, `periodScopeCte` or `periodAggregateSql` · a new index ·
a schema change or migration · any change to a pre-committed threshold above · a
new dependency · anything in `apps/api/src/data/` beyond reading and measuring.

## Reporting

The plans, the numbers with their conditions, every control's output, the
yes-or-no answer on the plan question, and **what you could not do**. Commit on
your own branch; do not commit to `main`, do not merge, do not push. Before
handing back: `tools/agent/dispose.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.

One note on reading the delivery test if you run it anyway: **a
`[delivery-test] FAILED at line N` line does not mean the run failed.** The ERR
trap fires on probes the script itself catches and retries. The only reliable
signal is the last line — `completed and cleaned up` versus
`cleanup completed after failure (exit 1)`.
