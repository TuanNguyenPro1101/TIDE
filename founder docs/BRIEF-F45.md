# BRIEF F45 — the concurrency guard measures overlap, and B2 removed the overlap

**Version 1.** Repair round on `deploy/delivery-test.sh`. Target model: **luna**.
Small and self-contained; nothing here touches product source.

## Revision

This is **v1**. Written against `2b813cc` on `main` — the F44 merge — and the
commit adding this brief sits on top, adding only this document.

## Why this round exists

**`main` currently fails its own delivery test.** F44 landed B2 in the resolver
and `deploy/delivery-test.sh` now exits 1. I ran both sides on this machine,
same session, same ingress port `18080`:

| | revision | exit | `maxActiveResolverSessions` | `elapsedMs` | samples |
|---|---|---|---|---|---|
| before B2 | `51711cc` | **0** | **2** | 15,731 | 8 |
| after B2 | `7d6e0ca` | **1** | **1** | 4,623 | 3 |

The failure is `RESOLVER_CONCURRENCY_NOT_TWO`
(`deploy/delivery-test.sh:808`). It is **not** an ingress timeout — the API
answered HTTP 200 for five consecutive probes in both runs — and the submit path
terminated correctly on both sides, reaching `terminalPgBossState: completed`
with the expected forced-failure code `MIN_CASH_COMMENT_REQUIRED`.

**The leading explanation, which this round must confirm or refute rather than
assume.** F35 infers concurrency by polling `pg_stat_activity` every 2,000 ms
(`:803`, `:1017`, `:1574`) and taking the high-water mark of active resolver
sessions. B2 made each resolve roughly 17× faster, so the whole observation
window fell from ~15.7 s to 4.6 s and the sampler took 3 readings instead of 8.
Two resolvers that each finish in a few hundred milliseconds need not be inside
the same 2-second sampling instant.

If that is right, **the property still holds and only the observation broke.**
If it is wrong — if the limiter now genuinely admits one at a time — that is a
real regression in D28's submit path and this round has found it. **Those two
outcomes must be distinguishable by the end of this round.** Do not assume the
first.

## The two quantities

- **What we want to learn:** does the submit path still run two recalculations
  concurrently when `SUBMIT_MAX_CONCURRENT_RECALCULATIONS=2`?
- **What we will measure:** the high-water count of concurrent resolver
  executions during the forced-timeout scenario, **by a method that does not
  depend on the work lasting longer than a sampling interval.**
- **What makes them the same:** nothing, unless the new method is shown to
  observe a known-2 case and reject a known-1 case. That is Control 1, and it is
  the round.

## What to build

Replace the observation, not the assertion. `maxActiveResolverSessions === 2`
stays exactly as it is (`:808`). Pick one of these and say why:

1. **Sample far faster.** Keep `pg_stat_activity` but poll at, say, 50 ms for
   the concurrency window only. Cheapest change; still probabilistic, and it
   must be shown to work against B2's ~290 ms resolves.
2. **Count in the application.** Have the submit path maintain a high-water mark
   of in-flight recalculations and expose it. Deterministic; but it adds product
   surface, so it is **Ask first** — stop and ask before taking this route.
3. **Make the scenario long enough on purpose.** Hold the two recalculations
   inside a barrier so the overlap is guaranteed, then observe. Deterministic
   and confined to the test; changes what the scenario means, so say so.

**Do not** loosen the assertion to `>= 1`, delete it, skip the leg, or set
`TIDE_KEEP_CLUSTER=1` / `TIDE_KEEP_IMAGES=1`. A guard that stops asserting the
thing it exists for is worse than the red it replaces.

`F35_FOLLOWUP_POLL_DELAY_MS` is currently validated as exactly `2000`
(`:803`, and again at `:1697` for the F36 probe). If your method changes it,
**both** validations move together — there are two, and F36's is easy to miss.

## Pre-committed criteria

**P1 — the guard passes on `main` as it stands now**, with B2 in the resolver,
at `2b813cc` or later. One clean `deploy/delivery-test.sh` run, exit 0, on
ingress `18080`.

**P2 — the guard still fails when the property fails.** With
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS=1`, the leg must report
`RESOLVER_CONCURRENCY_NOT_TWO`. Watched red, restored, both pasted.

**P3 — the method is not luck.** Run the concurrency leg **three times** on the
unchanged tree and require all three to observe 2. A probabilistic sampler that
passes once is not fixed. Report all three observations, not a summary.

**P4 — the F36 probe still agrees.** `:1696-1697` asserts
`maxActiveResolverSessions` against `F36_PROBE_EXPECTED_SESSIONS` and pins the
poll delay. If you changed the cadence, this must still pass with its own
expectations updated coherently, and its own red case watched.

**P5 — the suite and the gates.** `pnpm lint`, `pnpm typecheck`,
`pnpm -F api test` — 59 files / 299 tests on `main` today.

```
F45_CAUSE=OBSERVATION_ONLY | REAL_CONCURRENCY_REGRESSION | UNDETERMINED
F45_METHOD=FASTER_SAMPLING | APPLICATION_COUNTER | BARRIER | OTHER
F45_OBSERVED_SESSIONS=<three integers>
F45_P1_DELIVERY_EXIT=<integer>
F45_P2_RED_WATCHED=YES | NO
F45_P3_THREE_OF_THREE=YES | NO
F45_P4_F36_PROBE=PASS | FAIL | NOT_APPLICABLE
F45_POLL_DELAY_VALIDATIONS_UPDATED=BOTH | ONE | NONE
F45_SUITE=PASS | FAIL
F45_VERDICT=GUARD_REPAIRED | CONCURRENCY_REGRESSION_FOUND | INCONCLUSIVE
```

Verdict, first matching row:

| # | condition | verdict |
|---|---|---|
| 1 | the property genuinely fails — two recalculations do not run concurrently under a deterministic method | **`CONCURRENCY_REGRESSION_FOUND`** |
| 2 | P2 could not be watched red | `INCONCLUSIVE` |
| 3 | any of P1, P3, P4, P5 fails | `INCONCLUSIVE` |
| 4 | all pass | **`GUARD_REPAIRED`** |

Row 1 outranks everything. **A regression found here is the most valuable
outcome this round can have** — it would mean B2 changed submit-path behaviour
and F44's merge needs revisiting. Say so loudly if you find it; do not soften it
into "the guard needed tuning".

## Scope

**May change:** `deploy/delivery-test.sh`, and `founder docs/REPORT-F45.md` with
its results.

**May not change:** any product source; the `maxActiveResolverSessions === 2`
assertion itself; `apps/api/src/data/binding.repository.ts`; any threshold in
F44 or D66; anything under `founder docs/F43-baseline/`.

Option 2 above touches product surface and is **Ask first** — stop and ask.

## Machine

Docker socket, k3d. **The founder's stack is up on 5432, 8080, 8081 and 9000 —
do not stop it**; use ingress `18080`.

One thing I hit and you will too: **`delivery-test.sh` left its k3d cluster and
registry behind on the success path.** After my passing run on `main`,
`k3d cluster list` still showed `tide-local` and `k3d registry list` showed
`k3d-tide-registry`; I removed both by hand. Check for them before you hand
back, and if you can see why the success path skips that teardown, say so in the
report — it is a leak with a schedule, and `AGENTS.md` claims the script
disposes of its own cluster.

`tools/agent/worktree.sh new f45-concurrency-guard`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`.

## Report

`founder docs/REPORT-F45.md`: the machine-readable block first, then which
method you chose and why, the three observations, P2 red and restored, the F36
probe's state, the cluster/registry teardown finding, and **what you could not
do.**

## Ask first

The application-counter route; any change to product source; any change to the
`=== 2` assertion; or if this brief contradicts `AGENTS.md`.
