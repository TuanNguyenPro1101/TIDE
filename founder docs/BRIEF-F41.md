# BRIEF F41 — is the gap between the statement and the screen additive?

**Version 1.** Short round. One fixture, one database, main only, no candidate.

## Revision

Written against `ebc2154` on `main`; the commit adding this v1 sits on top.
Identity is internal: header, this section and any changelog must agree, and
`pnpm brief-check` enforces that. Confirm
`git diff ebc2154..HEAD -- apps packages deploy` is empty before starting; stop
only if product source moved or this document disagrees with itself.

## The two quantities

- **What we want to learn:** what B2's `175.879 ms` statement would become on
  screen.
- **What we will measure:** `application.detail()` p95 **minus** resolver
  statement p95, for **main only**, on one fixture and one database, at both
  statistics states.
- **What makes them the same: nothing, and that is the point.** This round
  cannot measure B2's detail latency — `application.detail()` constructs
  `PostgresBindingRepository` directly (`application.service.ts:96`,
  `submission.repository.ts:529`), so no measurement file can make it run B2's
  SQL, and this round may not patch product source. What it *can* decide is
  whether **projecting** B2's detail latency from its statement time is
  legitimate at all. If the overhead is additive it is; if it scales with
  statement time it is not, and the 57× headline must never be restated in
  screen terms.

## Why this is worth a round

F40's B2 result is a statement number. The two overhead figures currently
derivable are from different runs on different databases and disagree by more
than two orders of magnitude:

| | detail p95 | statement p95 | implied overhead |
|---|---:|---:|---:|
| unanalysed | `68.648` (F38) | `62.683` (F40) | ~`6 ms` |
| analysed | `11,768.438` (F38) | `10,045.543` (F40) | ~`1,723 ms` |

Neither pair is comparable — different runs, different private databases. **A
projection built on either is an opinion.** One run producing both numbers
settles it.

## Method

Conditions as in F37 R2, F38, F39 and F40: Node `22.18.0`, ARM64, PostgreSQL
`17.10` in a worktree Compose service on `127.0.0.1:15432`, 18 entities
(1 `PARENT`, 17 `MEMBER_UNIT`), 66 periods, CASHFLOW 101 bindings, period
`2026-03`, cell C1.

Per statistics state, on the **same database**:

1. Time `application.detail(submissionId)` — 2 discarded warm-ups, 20 recorded
   observations, nearest-rank p95. This is F37's `runDetailCell` protocol
   (`apps/api/test/measurements/f37.ts:357`); reuse it.
2. Time the resolver statement captured by `captureCompiledResolution`
   (`resolve-bindings.measurement-support.ts:547`) — same protocol.
3. Interleave the two in **ABBA order** (`detail, statement, statement, detail`),
   record the realised order, and label every observation `DETAIL` or
   `STATEMENT`.

`overhead = detail p95 − statement p95`, per state.

## Pre-committed decision rule — fixed before any measurement

Let `o_un`, `o_an` be the two overheads and `r = overhead ÷ statement p95`.

- **`ADDITIVE`** if `max(o_un, o_an) ÷ min(o_un, o_an) ≤ 2`.
- **`PROPORTIONAL`** if `max(r_un, r_an) ÷ min(r_un, r_an) ≤ 2`.
- If **both** hold, the two points cannot separate the models; say so, and the
  projection is legitimate under either.
- If **neither** holds, `INCONCLUSIVE`: the overhead follows some third shape and
  no projection may be published.

`2` is chosen now, before measurement, because two points can only distinguish
models that differ by more than measurement noise, and the statement time moves
by ~170× between the two states — a factor of 2 is a wide, deliberately generous
band against that.

**Report the projected B2 detail p95 only if the verdict is `ADDITIVE` or the
both-hold case**, and always beside the words "projected, not measured".

## Controls

Reuse F40's `timing-detail` / `timing-explain` and `workload` modes.

**One new control, and it is the one that matters:** assert the detail call and
the timed statement resolve the **same 101 bindings for the same submission** —
compare the binding-id set the statement's parameters carry against the set the
detail path materialises, and fail closed if they differ. Without it the
"overhead" is a difference between two different workloads. Red case: time the
statement for a different submission and watch it refuse.

Watch each red, restore, paste both.

## Scope

Add one measurement file under `apps/api/test/measurements/` and
`founder docs/REPORT-F41.md` with its results directory. Change no product
source, no shared measurement helper, no threshold, no existing measurement
script, no `AGENTS.md`, no `CLAUDE.md`. **No patch to
`binding.repository.ts`, temporary or otherwise.** A defect found in
`apps/api/src/data/` is reported, not fixed. Tags `poc-demo-1` (`e375657`) and
`poc-demo-2` (`84caf1c`) are frozen; prove they did not move.

## Machine

Docker socket and a PostgreSQL your fixture can create databases in. The
founder's primary stack is up on 5432, 8080, 8081 and 9000 — **do not stop it**;
use `127.0.0.1:15432`. Node `22.18.0`. No cluster, registry, image, egress or git
history. `tools/agent/worktree.sh new f41-detail-overhead`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md` before
handing back.

## Report

`founder docs/REPORT-F41.md`, machine-readable first:

```
F41_UNANALYSED_DETAIL_P95_MS=<number>
F41_UNANALYSED_STATEMENT_P95_MS=<number>
F41_UNANALYSED_OVERHEAD_MS=<number>
F41_ANALYSED_DETAIL_P95_MS=<number>
F41_ANALYSED_STATEMENT_P95_MS=<number>
F41_ANALYSED_OVERHEAD_MS=<number>
F41_OVERHEAD_RATIO=<number>
F41_RATE_RATIO=<number>
F41_MODEL=ADDITIVE | PROPORTIONAL | BOTH | INCONCLUSIVE
F41_PROJECTED_B2_DETAIL_P95_MS=<number> | NA
```

Then the conditions block, both raw observation arrays with their labels and the
realised order, the controls red and restored, and **what you could not do**.

## Ask first

Stop and ask before changing anything under `apps/api/src/` or `packages/`,
patching the repository, adding a dependency, or if this brief contradicts
`AGENTS.md` or a package `AGENTS.md`.

## What this round may not conclude

It does not measure B2. It does not clear §5b — a projection is not a
measurement. It says nothing about the submit path, which R5 requires the server
to recalculate and which F37's C3 shows is a separate problem at p95
`6,021.727 ms` under five concurrent submits. And it says nothing about x86_64.
