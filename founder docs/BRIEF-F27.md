# Brief F27 — four fifths of the fact probes are provably empty, and the schema already knew

Two rounds, run **in sequence**, one worktree each. Round 1 is F27 and it is the
one that matters. Round 2 is U1, three UAT captures, and it is appended here
because it must not run at the same time — see *Sequencing*.

**Round 1 changes fact-resolution SQL. That is `apps/api/src/data/` and it is
normally Ask first. The founder authorised this round on 2026-08-23, for the two
sites named in Part A and nothing else** — `period_scope` in
`apps/api/src/data/period-rollup.ts:24`, and the `fact_value` join inside
`candidates` in `apps/api/src/data/binding.repository.ts:546`. Everything outside
those two stays untouched. If the work cannot be done inside that boundary,
**stop and say so** — that is a good outcome and cheaper than a patch nobody can
review.

---

## What is already settled, and by whom

F25 established the fan-out law and F26 removed the coarse branch's share of it.
Both are merged. F27 is what is left, and it is the largest open item in the
project.

**The wall, measured before this brief** (`UX-FINDINGS.md`, F27): `resolveBindings`
is cancelled by the 30,000 ms `statement_timeout` at roughly **one thousand
tenant fact rows**. 159 rows ≈ 2.4 s; 359 rows ≈ 3.8 s; **1,159 rows times out.**
It predates F26 and F26 did not move it. Indicator count was ruled out as a
confound: adding 50 indicators while holding facts at 159 moved the statement
only 2,370 → 2,460 ms.

Cost therefore grows with the tenant's **total** fact rows, not with the rows the
query needs. A pilot period of 20 submissions writes roughly 280 facts, so a few
real periods reach the wall.

**The pre-committed trigger in `ROADMAP.md:100` is met**, and it was fixed long
before the measurement: *"If cold-load + recalc at pilot workbook size exceeds
2–3s, D28 (synchronous submit) must be revisited before any UI work begins."*
Detail is 6,309 ms and submit 7,089 ms at the 19-entity shape, against §5b's
p95 < 2 s and hard < 3 s. `ROADMAP.md:130` still says D28 need not be revisited;
that line is stale and **I will correct it — do not touch it.**

---

## What I measured this morning, and it is the round's starting point

Conditions, all of them: Apple silicon, 10 logical CPUs, Node **v26.5.0**,
PostgreSQL 17 in Compose, a private database from
`apps/api/test/support/test-database.ts`, the real `CASHFLOW_DEMO` form at 101
bindings, 159 `fact_value` rows, 4 entities, 66 periods. Command:

```bash
F25_SCENARIO=baseline-4-entities-66-periods npx tsx test/measurements/resolve-bindings.fanout.ts
```

| | un-analysed | analysed |
|---|---:|---:|
| `resolveMs` | 5,791 | **2,194** |
| plan execution | 9,673 | 3,194 |
| total node executions | 2,302,731 | 2,312,942 |
| rows returned | 112 | 112 |

And the part this brief exists for — the per-partition probe counts, analysed
run, `candidates` branch:

| partition | loops | rows returned |
|---|---:|---:|
| `fact_value_2025` | 381,570 | **0** |
| `fact_value_2026` | 381,570 | 0 |
| `fact_value_2027` | 381,570 | **0** |
| `fact_value_2028` | 381,570 | **0** |
| `fact_value_default` | 381,570 | **0** |

**Every one of the five partitions is probed 381,570 times. Four of them can
never contain a matching row.** That is 1,907,850 partition probes to return 112
rows, and roughly four fifths of the work is provably wasted.

`fact_value` is `PARTITION BY LIST (fiscal_year)` (`0003_fact_store.sql:63`).
`candidates` (`binding.repository.ts:546`) joins it on `tenant_id, entity_id,
period_id, indicator_id, scenario_id, dim_tuple_id` and **never on
`fiscal_year`**, so PostgreSQL cannot prune a single partition.

**The schema was built expecting that predicate.** `period` carries
`fiscal_year` (`0002_master_data.sql:78`), and `fact_value` points back with a
composite foreign key `(period_id, fiscal_year) REFERENCES period (period_id,
fiscal_year)` (`0003_fact_store.sql:57`). The comment above it
(`0002_master_data.sql:82`) says why the column is duplicated. The resolver
simply never uses it: `period_scope` is declared
`(root_period_id, tenant_id, period_id, start_date, agg_method, depth)` in
`apps/api/src/data/period-rollup.ts:24`, and both of its branches already join
`period` — the column is one `SELECT` item away and was dropped.

**This is a hypothesis about the fix, not yet a proven fix.** I have proven the
waste; I have not proven that removing it clears the wall.

---

## Round 1, Part A — carry `fiscal_year` and prune

`period_id` is `period`'s **PRIMARY KEY** (`0002_master_data.sql:71`), so
`fiscal_year` is functionally determined by `period_id`. Adding
`AND fv.fiscal_year = ps.fiscal_year` to the `candidates` join is therefore a
**semantic no-op** — it cannot change which rows match — while giving the planner
the partition key.

Say in your report whether you agree with that argument. **If you do not, stop
and say why** rather than implementing it; the whole part rests on it.

The change, and it is deliberately small:

1. Add `fiscal_year` to `period_scope` in `period-rollup.ts:24`, in **both**
   branches of the recursive term.
2. Add the predicate to the `fact_value` join in `candidates`
   (`binding.repository.ts:546`).

**`period_scope` has a second consumer.** `apps/api/src/data/submission.repository.ts:957`
joins it too. Widening a CTE's column list touches both — check that call site
compiles, still returns the same rows, and say in your report that you checked
it. This project has shipped a one-sided repair three times and the rule now is
to find the second copy **before** writing the fix.

Do not add an index. Do not add a migration. Do not touch `live_components`,
`component_values`, `resolved_values`, or anything F26 built.

## Round 1, Part B — measure whether the wall moved

Part A is a 5× cut on probe *count*. Whether it clears the 30-second wall is a
different question and it is the acceptance.

Build and **commit** a re-runnable volume probe, beside the existing fixtures in
`apps/api/test/measurements/`. It must distribute noise the way real data does —
the shape I used was **4 entities × 12 months × 50 indicators that no binding
reads** — and it must report, for each volume, `resolveMs` and the per-partition
loop counts:

| tenant `fact_value` rows | before Part A | after Part A |
|---|---|---|
| 159 (seed) | ~2.4 s | ? |
| 359 | ~3.8 s | ? |
| **1,159** | **times out at 30 s** | **?** |

My first attempt at this probe was **pathological** — all the noise at one
coordinate — and it measured nothing. Redistribute across entities, months and
indicators, and say in your report how you distributed it.

## Round 1 — thresholds, fixed now, before any change

- **Primary, and machine-independent.** In the baseline scenario, the four
  partitions that hold no matching row must show **loops of 0, or not appear in
  the plan at all.** Total probes across all partitions must fall from
  **1,907,850** to at most **420,000**. The committed fixture already reports the
  per-partition array, so this is comparable across machines and Node versions,
  unlike milliseconds. **This is the acceptance for Part A.**
- **The wall, and this is the acceptance for the round.** At **1,159** tenant
  fact rows, `resolveBindings` must complete **inside** the 30,000 ms
  `statement_timeout`. If it still times out, Part A was necessary but not
  sufficient — **report that with the number you reached and stop.** Do not
  reach for a second change to make the bar.
- **Equality, and it already exists.** `apps/api/test/measurements/resolve-bindings.equality.ts`
  compares against a committed baseline over nine cases. It must pass
  **unchanged**, and you must not regenerate the baseline. If it fails, the
  no-op argument in Part A is wrong and that is the finding.
- **Product.** Report `resolveMs`, the whole `GET /submissions/:id`, and the
  whole submit at the 19-entity shape, against §5b's p95 < 2 s and hard < 3 s.
  Report whether §5b is met. Do not predict it beforehand.
- **Never loosened.** `statement_timeout` 30,000 ms
  (`packages/db/src/database.ts:38`), `SUBMIT_TIMEOUT_MS`, the poll budgets, the
  reconciler interval and grace, §5b's numbers. **A threshold moved to make a
  measurement pass is a failed round**, and so is a measurement taken against a
  smaller seed than the one that ships.

## Round 1 — what is explicitly NOT in scope

**The 381,570 fan-out itself is not this round's problem.** Even fully pruned,
`candidates` still probes one partition 381,570 times to return 112 rows. That
is an architecture question — caching a resolution keyed by
`(template_version, entity, period, watermark)` is immutable-by-construction once
a watermark is pinned, and it may be the right answer — and it is **Ask first**,
belonging to the founder, not to this round.

**Diagnose it, do not fix it.** Deliverable: a factorisation of 381,570 into
named factors, each tied to a CTE and evidenced by the plan rather than by
reasoning, plus what you would do about it. A named approach in your report is
worth more than a patch nobody authorised.

## Round 1 — Ask first

`live_components`, `component_values`, `resolved_values` or anything F26 built ·
a new index · any migration or schema change · `packages/db/src/seed.ts` ·
`getCellHistory` · a cache of any kind · any pre-committed threshold above · a
new dependency · **any change to what `resolveBindings` returns**, as opposed to
how fast it returns it · `ROADMAP.md`.

---

## Sequencing — why these two rounds do not overlap

Round 2 runs `./tools/demo-up.sh`, which holds **5432, 8080, 8081 and 9000** and
runs five containers. Round 1 measures a statement on **5432** and its numbers
are sensitive to machine load. Running them together contaminates Round 1.

**Finish Round 1, record its numbers, run `tools/agent/dispose.sh` and
`./tools/demo-down.sh`, then start Round 2.** Do not begin Round 2 while any
Round 1 measurement is outstanding, and say in your report that you kept them
apart.

---

# Round 2 — U1, three captures the last UAT could not produce

This supersedes `founder docs/BRIEF-U1.md`; the content is the same and that
file stays for history. **This round changes no product code and no test code.**

`founder docs/UAT.md` was corrected in `d486140`. **Read the current file, not
the 2026-08-22 report's quotations of it** — steps 11, 20, 28, 29, 47, 62 and 63
all changed.

## Part A — step 11, and it may be a defect

The last run filed `uat-artifacts/11b-reloaded-draft-state.png` as evidence for
step 11 and marked it **PASS**. That file is **byte-identical** to
`04-unit-a-cashflow-march-draft-six-month-warning.png` (md5 `3286ed28…`) and
shows **B7 empty with the warning band across all six months** — the state
*before* anything was typed. So either the capture was taken at the wrong moment,
or **save-and-reload loses the typed value and the run called that PASS.**

On `unit-a-demo`, Đơn vị A, `CASHFLOW_DEMO`, `Tháng 03/2026`:

- type `1000000000` into **B7**, press Enter;
- press **`Lưu bản nháp`** and record the toast **verbatim** — expected
  `Đã lưu nội dung hồ sơ.`;
- **reload the page** — a real browser reload, not client-side navigation;
- capture one screenshot in which **`B7 = 1.000.000.000` and
  `B26 = 5.110.998.990` are both legible**.

**If the values do not survive, that is finding U1-A and it is the most valuable
thing these two rounds can produce.** Capture the failure, note whether it
reproduces from a fresh login, and stop. Do not retry until it passes.

Report separately whether B7 survives a reload **without** pressing
`Lưu bản nháp` first. That is a different question and only the second one is
step 11.

## Part B — step 28, now reachable

The old step 28 asked for `DEBT_PLAN`'s pre-link state *after* step 17 had
approved the cashflow that populates it; the last run correctly refused to fake
the precondition. It now uses a second unit instead of a reset:

- as **`unit-b-demo`**, open `DEBT_PLAN · Tháng 03/2026` for Đơn vị B, whose
  cashflow is still `Bản nháp`. **B4** and **B6** must be **empty**; **B5** may
  hold a seeded buffer — do not clear it.
- then step 29 on **Đơn vị A**, already approved: B4 must equal that form's B26
  column by column.

Two captures. The point is the **pair**: if B4 holds a number on both units, the
link is reading the wrong source, and that is a finding whatever the value looks
like.

## Part C — step 62, optional, and it is a race

**Skipping this is not a failure and costs nothing in the report.**

The last run could not reach `MIN_CASH_COMMENT_REQUIRED` because it always
submitted with a valid explanation. The branch is real and was captured on
2026-08-20 — `founder docs/p3-screenshots/recovered-draft-min-cash-banner.jpg`.

The mechanism: the client gate runs off `shortfallOffsets`, which the grid
computes and pushes up (`SubmissionDetail.tsx:531`) and which starts as an empty
array (`:157`); the server always recalculates independently (R5). The branch
lives in the gap — **client does not yet know there is a shortfall, server does.**

So on a forced stack (`SUBMIT_TIMEOUT_MS=1 ./tools/demo-up.sh`), open a
`Bản nháp` cashflow for Đơn vị B and press **`Gửi duyệt` immediately on load,
before the warning band renders.**

If you cannot win the race in a handful of attempts, name the file
`-not-captured` and say how many attempts and what you saw. **Do not call the API
to force it** — that stops being a browser UAT, and the last run was right to
refuse.

## Round 2 — capture rules, and they are the deliverable

- **One capture per step, named for what is in it.** The failure this round
  repairs is a screenshot filed under a step it did not show.
- Captures go in **`uat-artifacts-u1/`**. Do not reuse, rename or copy anything
  in `uat-artifacts/` — that set is committed and stays as it is.
- Paste the output of:

  ```bash
  md5 -q uat-artifacts-u1/*.png | sort | uniq -d
  ```

  It must print nothing. Two identical images means two steps share evidence and
  at least one is unproven.
- A step you cannot capture gets a `…-not-captured.md` saying why. Naming the gap
  beats filling it with a near-miss.
- **`PARTIAL` is not available in Round 2**: either the values are legible in an
  image, or the step is NOT CAPTURED.

## Round 2 — what it may not do

No change under `apps/`, `packages/`, `deploy/` or `tools/`. **No change to
`UAT.md`** — another wrong step gets **reported, not fixed**; I have had four
wrong in one file and would rather see a list than a silent correction. No
delivery-test run.

## Round 2 — Ask first

Anything under `apps/` or `packages/` · any change to `UAT.md` · calling the API
or DevTools to force a state the UI will not produce · a new dependency.

---

## Reporting, both rounds

Separate reports, separate commits, separate branches — these are two rounds, not
one. For Round 1: what changed and why, the rule IDs, the no-op argument, every
control's output verbatim, the before/after partition table, the volume table,
the §5b numbers, the 381,570 factorisation, and **what you could not do.** For
Round 2: per part, what you saw, the filename, PASS or NOT CAPTURED.

If Round 1 fails to clear the wall, or Round 2 Part A fails, say so in the
**first line** of that report.

Commit on your own branch; do not commit to `main`, do not merge, do not push.
Before handing back each round: `tools/agent/dispose.sh`, then

```bash
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

and `./tools/demo-down.sh` for every stack Round 2 started, including the forced
one.

**Do not run `deploy/delivery-test.sh`.** It passes on this machine and cannot
report on any of this. **CI is my leg** — it runs on the founder's push and I
read it. Say the CI side is unproven; that is correct, not a gap.

---

## Machine state, measured just now

Branch from `main` as you find it. `main` is **`78b5e1b`** — the U1 brief. **This
brief is one commit after that**, so `main` is one ahead of the revision this
line names by the time you read it. Only the documentation commits of 2026-08-23
are unpushed; `origin/main` is at `5847662` and CI has run on it.

**And CI is red in a way that is this round's business.** `validate` was
**green** on `59d4e44` and is **failing** on `5847662`, with `Gate 1`, `images`
and `Kubernetes delivery path` all skipped behind it.

Four integration tests exceed their **vitest** timeouts on the runner — three in
`apps/api/test/submission.commit.integration.test.ts` at 30 s each (that file
took 339,522 ms in total) and one in
`apps/api/test/demo-opening.integration.test.ts` at 60 s. **The whole suite
passes on a laptop**: 48 files, 270 tests, exit 0, in 878.59 s on 2026-08-23,
Apple silicon, 10 CPUs, Compose PostgreSQL. So the runner is roughly 2.3× slower
per file and several tests were already close to their per-test budgets.

**One correction, because I published the wrong reading first.** The CI log
carries `{"event":"submit_failed","error":"canceling statement due to statement
timeout"}` and I called that F27 reproducing. It is not. That string is thrown
deliberately by a fixture — `apps/api/test/submit.reconciler.test.ts:166`
constructs it with `code: '57014'` for submission `…e102` — and it appears in a
fully green local run too. **Do not treat that line as evidence of anything.**
The real signature is plain slowness against fixed per-test timeouts.

Exactly **one source file** differs between the green and the red revision:
`apps/api/src/data/binding.repository.ts`, `+18/-2` — F26's change. That is a
small enough candidate set that I am measuring it before and after on one
machine rather than reasoning about it, and I will put the result in the
register. **Do not go hunting for it yourself.** If Part A clears the wall, the
question dissolves.

**This changes what "done" means for Round 1.** Report whether `pnpm -F api test`
passes on your branch, and how long
`apps/api/test/submission.commit.integration.test.ts` takes before and after your
change. A local pass is not proof the runner recovers — **CI is my leg** — but a
local regression is proof it will not.

- Ports **8080, 8081, 5432, 9000, 18080 are free.** I started Compose postgres to
  take the measurement above and stopped it again.
- No stray API or dev server, no `pgboss` client, no k3d cluster, no containers
  running. Docker daemon up (29.6.2).
- Round 1 needs PostgreSQL: `docker compose up -d postgres` from the primary
  checkout. The measurement fixtures create and drop their own databases.
- Node **`22.18.0`** (`.nvmrc`). **Use it.** My numbers above are on v26.5.0
  because that is my shell; PostgreSQL-side figures have agreed within 1–2%
  across versions in F25 and F26, but the handler numbers contain Node work and
  Round 1 is the round that decides whether §5b is met.
- `working_calendar` ends `2026-12-31`. If Round 2's derived period falls past
  it, `demo-up.sh` **refuses** — that refusal is correct, report it and do not
  extend the calendar.

**Round 2 may sign in to the demo with the seeded accounts.** The founder
authorised this on 2026-08-18 for implementing agents: `parent-demo`,
`unit-a-demo`, `unit-b-demo`, `unit-c-demo`, password as printed by
`demo-up.sh`. It extends to nothing else and to no real credential.
