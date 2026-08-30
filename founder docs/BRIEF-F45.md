# BRIEF F45 — B2 dissolved the race F35 was built to watch

**Version 2.** v1 (`ee4fd78`) was reviewed and returned `NO-GO` — five blockers
and two advisories, **all seven upheld after I checked them against the
source**. Target model: **luna**. Repair round on `deploy/delivery-test.sh`;
nothing here touches product source.

**This version needs the founder's sign-off before it runs.** See
"Authorisation".

## Revision

This is **v2**. Written against `ee4fd78` on `main`; the commit adding this
revision sits on top, adding only this document.

## What v1 got wrong, and it is the whole premise

v1 said that observing one active resolver session "would be a real D28
regression and F44's merge needs revisiting". **That is false, and I told the
founder it in chat.**

- **D28 defines a ceiling, not an overlap.** `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`
  is the load-shed threshold — over it, work goes to the queue
  (`ENGINEERING-DECISIONS.md`, D28 item 3). It guarantees *at most* two, never
  *at least* two.
- **F35 says so in its own words.** *"The validity witness requires maximum
  sampled active resolver concurrency to be exactly two… **One means the
  intended race was not exercised**… The summary is diagnostic evidence, **not a
  new permanent performance threshold**."* (`BRIEF-F35.md:209-213`.)
- **F36 calls them "experimental-condition gates"** (`BRIEF-F36.md:133`).

So `maxActiveResolverSessions = 1` is F35's own phrase for *the experiment did
not happen*, not for *the product broke*.

**And that points at a third explanation, which neither of v1's two considered.**
F35's race is the abandoned inline recalculation overlapping the queue worker.
B2 made the resolver roughly 17× faster, so **the inline calculation can now
finish before the queue worker ever reaches the resolver.** There is then
nothing to overlap — and no sampler, at any cadence, can see a thing that did
not happen.

Three candidate causes, and the round must separate them:

| | cause | is it a defect? |
|---|---|---|
| a | the observer is too slow to catch a real overlap | the guard's method |
| b | the limiter no longer admits two | **yes, a real defect** |
| c | the race no longer occurs, because the inline path finishes first | **no** — the product got faster |

v1 could not distinguish any of the three, and its verdict routed (c) — the
likely one — to `CONCURRENCY_REGRESSION_FOUND`.

## Authorisation — read before starting

Separating (b) from (c) **requires changing what the delivery test fails on**,
and v1 forbade touching the `maxActiveResolverSessions === 2` assertion
(`deploy/delivery-test.sh:808`). That prohibition made the correct round
impossible.

`=== 2` is not a performance threshold, so this is not the loosening
`AGENTS.md` forbids — F35 says as much itself. But it changes what CI goes red
on, so **the founder signs it off before this round runs.** If that sign-off is
not in hand, stop and say so.

## The two quantities, now separated

**Q1 — diagnostic, cannot fail the build.** Does the post-B2 forced-timeout
scenario still produce a natural overlap? Report the observed high-water mark.
**One is a legitimate answer** and means the race dissolved.

**Q2 — the gate.** Does the submit path still admit two simultaneous
recalculations and cap at two, when two are *deliberately made* to overlap?
That is the property D28 actually promises, and it is what CI should protect.

**What makes Q2 the real thing:** it does not depend on the natural scenario
producing overlap, so a faster resolver cannot dissolve it.

## What to build

**Q2's method is a barrier, and v1 left it unspecified.** Specify all of it:

- the barrier resource and how each recalculation is held at it — a lock the
  test controls, not a sleep;
- the named point at which each attempt is *known* to have arrived;
- how the observer runs concurrently with a synchronous POST — note the live
  observer today starts only after the POST returns
  (`deploy/delivery-test.sh:5570`, `:5596`);
- release and timeout choreography, including a fail-safe release if the test
  aborts;
- how two *attempted* admissions are witnessed under a ceiling of one — one
  admitted, one shed to the queue.

**Faster sampling is not verdict-bearing.** v1 offered it as a method while
requiring one that "does not depend on the work lasting longer than a sampling
interval" — a contradiction inside one brief. Failing to see two at 50 ms cannot
distinguish (a) from (c). Keep it only as Q1 diagnostic evidence, with the
cadence **pre-committed in this brief before any run**, and a missed observation
routing to `INCONCLUSIVE` rather than to a cause.

**An application-side counter remains Ask first**, and any design must answer
API statelessness and multiple replicas — D28 already notes the ceiling is
process-local, so the real cap is `2 × replicas`.

**The cadence is a set, and v1 named two of its sites.** The **real sleep is a
literal** — `if [ "$remaining_ms" -gt 2000 ]; then sleep 2; fi`
(`deploy/delivery-test.sh:1215`). The value `2000` also appears at `:602`,
`:803`, `:1017`, `:1574`, `:1697` and `:1867` as metadata, setup, and
validations. **Changing only the validations makes the metadata agree while the
observer still sleeps two seconds.** Centralise the real delay and every
assertion behind one value, and say in the report which sites you found.

## Pre-committed criteria

**P1 — the delivery test passes on `main` as it stands**, with B2 in the
resolver. One clean run, exit 0, ingress `18080`.

**P2 — the gate still fails when the property fails, and the red is
distinguishable.** `RESOLVER_CONCURRENCY_NOT_TWO` is emitted for **every**
non-two value — `concurrency-one` and `concurrency-three` both expect that
same string (`deploy/delivery-test.sh:1648-1651`) — so v1's control accepted a
broken observer returning `0`, an overcount of `3`, and the intended `1`
equally. Under `SUBMIT_MAX_CONCURRENT_RECALCULATIONS=1`, assert **all** of:

- the observed high-water mark is exactly `1`;
- **two distinct** recalculation attempts reached the named barrier point;
- one was admitted and one was shed or refused by the ceiling;
- pod identity and the terminal business outcome stayed valid.

Watched red, restored, both pasted.

**P3 — Q2 is deterministic, not lucky.** Three runs, and each must be a
**complete disposable delivery run or an independently issued fresh
submission** — the forced-submit leg mutates a submission through `PROCESSING`
to a terminal state, so replaying the same mutated row is not a repetition.
Report all three observations individually.

**P4 — the F36 probe stays coherent.** `:1696-1697` asserts
`maxActiveResolverSessions` against `F36_PROBE_EXPECTED_SESSIONS` and pins the
poll delay. If it no longer applies under the new structure, `NOT_APPLICABLE`
is permitted **and the verdict table below defines where that lands** — v1 left
it reaching no row.

**P5 — the suite.** `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` — 59 files
/ 299 tests on `main` today.

```
F45_AUTHORISED=YES | NO
F45_Q1_NATURAL_HIGHWATER=<three integers>
F45_Q2_METHOD=BARRIER | APPLICATION_COUNTER | OTHER
F45_Q2_ADMITTED=<integer>
F45_Q2_SHED=<integer>
F45_Q2_HIGHWATER=<three integers>
F45_CAUSE=RACE_DISSOLVED | OBSERVER_TOO_SLOW | LIMITER_REGRESSION | UNDETERMINED
F45_P1_DELIVERY_EXIT=<integer>
F45_P2_RED_WATCHED=YES | NO
F45_P2_TWO_ATTEMPTS_WITNESSED=YES | NO
F45_P3_THREE_OF_THREE=YES | NO
F45_P4_F36_PROBE=PASS | FAIL | NOT_APPLICABLE
F45_CADENCE_SITES_FOUND=<integers>
F45_CADENCE_CENTRALISED=YES | NO
F45_SUITE=PASS | FAIL
F45_VERDICT=GUARD_REPAIRED | LIMITER_REGRESSION_FOUND | INCONCLUSIVE
```

**`F45_CAUSE` is constrained to the evidence that supports it**, and v1 let a
barrier prove a cause it cannot reach:

| value | admissible only from |
|---|---|
| `LIMITER_REGRESSION` | Q2 observing fewer than two admitted under a ceiling of two, with both attempts witnessed at the barrier |
| `RACE_DISSOLVED` | Q1 showing the inline path terminated before the worker reached the resolver, evidenced by timestamps — **not** by a barrier, which manufactures overlap |
| `OBSERVER_TOO_SLOW` | Q1 showing an overlap that the 2,000 ms cadence missed and a faster cadence caught |
| `UNDETERMINED` | anything else, and this is an acceptable outcome |

## Verdict — exhaustive, first matching row

| # | condition | verdict |
|---|---|---|
| 1 | `F45_AUTHORISED=NO` | stop before running; report only |
| 2 | Q2 observes fewer than two admitted under a ceiling of two, both attempts witnessed | **`LIMITER_REGRESSION_FOUND`** |
| 3 | P2 could not be watched red, or `F45_P2_TWO_ATTEMPTS_WITNESSED=NO` | `INCONCLUSIVE` |
| 4 | `F45_P3_THREE_OF_THREE=NO` | `INCONCLUSIVE` |
| 5 | `F45_CADENCE_CENTRALISED=NO` | `INCONCLUSIVE` |
| 6 | `F45_P4_F36_PROBE=FAIL` | `INCONCLUSIVE` |
| 7 | P1 or P5 fails | `INCONCLUSIVE` |
| 8 | all of the above pass; `F45_P4_F36_PROBE` may be `PASS` **or** `NOT_APPLICABLE` | **`GUARD_REPAIRED`** |

Row 2 outranks everything else and is the most valuable outcome this round can
produce. **Q1 returning `1` is not a row** — it is a diagnostic reading and
routes nowhere.

## Scope

**May change:** `deploy/delivery-test.sh`, including the
`maxActiveResolverSessions === 2` assertion **once authorised**; and
`founder docs/REPORT-F45.md` with its results.

**May not change:** any product source; `apps/api/src/data/binding.repository.ts`;
any threshold in F44 or D66; anything under `founder docs/F43-baseline/`.

## Machine

Docker socket, k3d. **The founder's stack is up on 5432, 8080, 8081 and 9000 —
do not stop it**; use ingress `18080`.

**A correction to v1, and it is mine.** v1 told you the script "left its k3d
cluster and registry behind on the success path". It does not. Cleanup deletes
them **only when the run did not inherit them** — `CLUSTER_WAS_PRESENT` and
`REGISTRY_WAS_PRESENT` are set at `:6012-6017` and gate the deletes at
`:2745-2751`. My passing run on `main` inherited the cluster my earlier failing
run had left, so it correctly did not delete it. **The open question is why the
first run's cleanup did not remove it**, and the deletes are wrapped in
`|| true` (`:2739-2740`), so a failure there is silent.

I then deleted both by hand without checking those flags. They were mine on the
timestamps, but I asserted a leak I had not verified.

So: **record `CLUSTER_WAS_PRESENT` and `REGISTRY_WAS_PRESENT` before your run
and the result of each delete after it**, and **never delete a resource you did
not create.** If you can see why a failing run leaves the cluster, say so.

`tools/agent/worktree.sh new f45-concurrency-guard`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`. Never
set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F45.md`: the machine-readable block first, then Q1's three
readings, Q2's method in full, P2 red and restored with its four assertions,
the cadence sites you found, the cluster/registry ownership record, and **what
you could not do.**

## Ask first

The application-counter route; any change to product source; running at all
without the founder's authorisation above; or if this brief contradicts
`AGENTS.md`.

## Changed from v1

Five blockers and two advisories, all upheld. The first is the premise.

1. **Exact-two is an experimental condition, not a D28 invariant.** D28 item 3
   defines a load-shed **ceiling**; `BRIEF-F35.md:209-213` says one "means the
   intended race was not exercised" and that the summary is "not a new permanent
   performance threshold"; `BRIEF-F36.md:133` calls them experimental-condition
   gates. v1 routed the likely cause — B2 finishing the inline path before the
   worker starts — to `CONCURRENCY_REGRESSION_FOUND`. The round is now split
   into a diagnostic Q1 where `1` is a legitimate answer, and a gating Q2 under
   controlled overlap. Separating them needs the `=== 2` assertion to change,
   which v1 forbade, so this version carries an authorisation clause.
2. **P2 could not prove the known-1 case.** `RESOLVER_CONCURRENCY_NOT_TWO` is
   emitted for every non-two value; `:1648-1651` shows `1` and `3` both expect
   it. A broken observer returning `0` satisfied v1's control. P2 now asserts
   exactly one, two witnessed attempts, one admitted and one shed, and pod and
   business-outcome validity.
3. **Faster sampling contradicted the measurement pair.** v1 demanded a method
   independent of sampling intervals and then offered sampling. It is now Q1
   diagnostic only, cadence pre-committed here, with a miss routing to
   `INCONCLUSIVE`.
4. **The barrier was unspecified and cannot establish `RACE_DISSOLVED`** — it
   manufactures the overlap. Fully specified for Q2 limiter capacity only, and
   `F45_CAUSE` is now constrained to the evidence each value actually needs.
5. **The verdict was not exhaustive.** `F45_P4_F36_PROBE=NOT_APPLICABLE` reached
   no row. Replaced with an exhaustive table.
6. *(advisory, taken)* P3 now requires three complete disposable runs or three
   independently issued submissions, because the leg mutates a submission to a
   terminal state.
7. *(advisory, taken)* The cadence set is larger than the two sites v1 named,
   and the **real sleep is a literal at `:1215`**. Centralisation is now a
   verdict condition.
8. *(advisory, taken)* The cluster-leak claim was wrong and it was mine.
   Cleanup is conditional on inherited-resource flags; my passing run correctly
   left an inherited cluster alone. Ownership recording is now required, and so
   is the instruction never to delete what you did not create.
