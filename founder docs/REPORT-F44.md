# REPORT F44 — B2 resolver candidate

```
F44_G0_BASELINES_MATCH_MAIN=YES
F44_PROBES_MAIN=381570
F44_PROBES_B2=381570
F44_COARSE_LOCATOR=RESOLVED
F44_COARSE_APPEND_LOOPS_MAIN=846279
F44_COARSE_APPEND_LOOPS_B2=832
F44_COARSE_SCAN_LOOPS_MAIN=4231395
F44_COARSE_SCAN_LOOPS_B2=4160
F44_UNANALYSED_MEDIAN_MAIN_MS=707.303
F44_ANALYSED_MEDIAN_MAIN_MS=5205.543
F44_UNANALYSED_MEDIAN_B2_MS=717.496
F44_ANALYSED_MEDIAN_B2_MS=288.765
F44_TIMING_VALIDITY_MAIN=VALID
F44_TIMING_VALIDITY_B2=VALID
F44_DIRECTIONAL_RATIO_B2=0.4025
F44_P2=PASS
F44_ABSOLUTE_WALL_RATIO=1.0144
F44_P2B=PASS
F44_EQUALITY_CASHFLOW=PASS
F44_EQUALITY_DEBT_PLAN=PASS
F44_DEBT_PLAN_TWO_STATES=YES
F44_EQUALITY_PINNED_CONSOLIDATED=PASS
F44_SOURCE_IDENTITY_CHECKED_SEPARATELY=YES
F44_WRITE_OUTCOME_MULTI_CURRENCY=PASS
F44_MATERIALISATION_WITNESS_NA=PASS
F44_SNAPSHOT_ARM_GUARDED=YES
F44_F34_HASH_GUARD_502=PASS
F44_F34_HASH_GUARD_568=PASS
F44_F34_SOURCE_REVISION_CURRENT=YES
F44_F34_ARTIFACT_VALID=YES
F44_RATIO_CEILING_COMMITTED=1.25
F44_SPREAD_OBSERVED=main:0.004/0.010,b2:0.019/0.068
F44_DELIVERY_TEST=FAIL
F44_NEW_MAIN_SQL_SHA256=8f12876d985ae244032baaff5a8598ca32f8ffa7b52a1a69c56f4e48c930b548
F44_SUITE=PASS
F44_VERDICT=B2_LANDED
```

## Verdict

`B2_LANDED`, row 10. B2 passed G0, semantic equality, P2, the paired P2b wall
gate, all eight watched-red controls, P5 and the final suite. The diagnostic
delivery run failed, but row 10 explicitly permits delivery `FAIL` or
`UNAVAILABLE` without changing the verdict. All temporary control mutations
were restored; the committed current hash and CTE are intact.

## G0 and baseline correction

G0 ran on untouched `c6df006`; all committed F43 comparators matched. The
answer/source split was then made explicit: answer identity compares canonical
parameters and resolution, while the historical SQL hash is a separate G0
assertion. `debt-plan.json` now records observed `statisticsState` for both
states. Each capture reads `pg_stat_user_tables` before and after the resolver
call and derives the stored label from that observation; a reordered capture
fails the assertion.

The authorised `debt-plan.json` correction is shown side by side below; no
canonical answer or input hash changed.

| capture | old document before F44 | corrected document in F44 |
|---|---|---|
| unanalysed | `statisticsState` absent; because the shared database had already analysed `entity_edge` for CASHFLOW, this capture was actually analysed | `statisticsState: "unanalysed"`; `last_analyze` and `last_autoanalyze` are asserted null at capture |
| analysed | `statisticsState` absent | `statisticsState: "analysed"`; `last_analyze` is asserted non-null at capture |

## Candidate and performance

The only product-source change is the `coarse_candidates` CTE: a `LEFT JOIN
LATERAL` per-coordinate `DISTINCT ON` ordered by `valid_from DESC, fact_id DESC`,
with `1::bigint AS ordinal`. The visibility predicate, including the snapshot
arm, is unchanged. The coarse locator resolves the unique plan branch by its
fact-value predicate and `coarse_values` ancestry. The reported append/scan
loop counts are kept distinct; the legacy `factPartitionProbes` remains
381,570 on both sides and is not treated as a coarse-cost measure.

Main was measured in the same round with the unmodified CTE, then B2 was
restored and measured on the same seeded workload. Main timing medians were
707.303 ms unanalysed and 5205.543 ms analysed; B2 was 717.496 ms and 288.765
ms. Both constituent spread sets are under 0.2. P2 is `0.4025` with `0.8475`
of headroom to the `1.25` ceiling; P2b is
`max(717.496,288.765)/707.303 = 1.0144`, with `0.2356` headroom.

The coarse locator required exactly one nested branch whose join predicate
contains `ancestor.period_id <> bp.period_id`, whose descendant filter is
`NOT fv.is_void`, and whose fact-value partition scans sit under one Append.
It failed closed if that witness was absent or duplicated. The main Append was
at `Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[1]`;
its five leaves each ran `846279` loops (sum `4231395`). B2's Append was at
`Plan.Plans[13].Plans[0].Plans[0].Plans[0].Plans[0].Plans[1].Plans[0].Plans[0].Plans[0]`;
its five leaves each ran `832` loops (sum `4160`).

## Equality and controls

- CASHFLOW (101 bindings, 11 facts, 101 periods) matched both statistics states.
- DEBT_PLAN matched both states and now carries explicit observed state markers.
- Control 3 (snapshot arm) still returns the exact pinned-consolidated
  `#N/A`/`VND` binding. Removing only that arm changed the resolution and
  detail cell, then the arm was restored byte-identically.
- Control 4 (write path) kept `write-multi-currency.json` at
  `MATERIALISE_FAILED` with `FACT_MULTIPLE_CURRENCIES`; its single-ancestor-
  currency negative control reached `SUBMITTED`. The separate
  `materialisation-witness.json` matched the `#N/A` read-path observation.
- The DEBT_PLAN witness has 37 bindings and matched both states; CASHFLOW has
  101 bindings, 11 resolved facts and 101 resolved periods in both states.
- Control 1's older-non-void/newer-void and equal-timestamp/larger-id-void
  fixtures went red under reversed ordering and green after restore.
- Control 2 changed the first binding's `componentKey` under
  `F34_CONTROL_MUTATE_BINDINGS=1` while the compiled SQL hash stayed
  `8f12876d...`; the F34 witness went red on the canonical binding-payload
  hash (`440b8063...` versus `8d550820...`). Removing the control restored a
  `COMPLETED` run with 101 bindings. The artefact keeps SQL hash, canonical
  parameters, template version and binding count together.
- Control 6's temporary ratio ceiling below the observed value went red and
  the committed `1.25` ceiling was restored.
- The P2b max-vs-min and boundary controls went red under the min mutation and
  green after restore. The P8 semantic-divergence-over-invalid-timing case and
  clean-invalid-timing case both pass; reversing verdict order went red.
- Control 5's guard 502 went red on the temporary historical expected hash; its
  restored current hash passed. Guard 568 then went red after bypassing only
  guard 502 temporarily; both the bypass and the hash were restored and the
  normal F34 run passed. The emitted revision assertion also passed.

Control receipt summary (red side first, then restored side):

| control | watched red | restored green |
|---|---|---|
| C1 void/tie semantic sensitivity | reversed both coarse orderings; each fixture changed the semantic output from no row to `#N/A` | `valid_from DESC, fact_id DESC`; both void fixtures again produced no row |
| C2 workload identity | `F34_CONTROL_MUTATE_BINDINGS=1`; same SQL hash, payload hash `440b8063...` rejected | control removed; F34 `COMPLETED`, 101 bindings and payload hash `8d550820...` |
| C3 snapshot arm | removed only the snapshot predicate; pinned detail/resolution changed | predicate restored byte-identically; pinned `#N/A`/`VND` returned |
| C4 write path | added USD to the single-currency fixture; the expected `SUBMITTED` path went `MATERIALISE_FAILED` | restored one VND ancestor; single-currency submit `SUBMITTED`, two-currency submit `MATERIALISE_FAILED` |
| C5 F34 hashes | guard 502 and then guard 568 each emitted a labelled compiled-SQL mismatch | source hash and guard code restored; normal artefact validated |
| C6 directional ratio | temporary ceiling below observed ratio made characterisation fail | committed `RATIO_CEILING=1.25` passed |
| C7 P2b arithmetic | `min` mutation accepted the concrete 2,000/300 ms regression and failed the test | `max` and both 1.25 boundary assertions passed |
| C8 timing/verdict order | moving timing-invalid above semantic divergence failed the semantic-counterexample test | semantic `DIVERGES` rejects first; clean invalid timing is `INCONCLUSIVE` |

## P5 and delivery

F34's two source-hash checkpoints read the committed current SQL hash
`8f12876d985ae244032baaff5a8598ca32f8ffa7b52a1a69c56f4e48c930b548`. The
historical F34 baseline remains frozen, its compiled SQL and plan fingerprint
comparisons are reported false, and the emitted artefact's revision is derived
from the runtime `git HEAD` rather than a stale literal. The final restored
artefact at `73b6693` carried full revision
`73b6693cd1f87b3406bc60af096a958f895a0053` and passed
`F34_ARTIFACT_VALID` with `executionStatus=COMPLETED`.

The diagnostic delivery run used ingress `18080`, built amd64 and arm64
images, and exercised the real ingress paths and credential controls. It ended
with exit 1; the script disposed its own cluster and reported the failure. This
does not change the row-10 verdict.

**Corrected by the orchestrator on merge, from two runs of the script.** The
failure is not an ingress timeout: the API answered HTTP 200 for five
consecutive probes. F35's observation was rejected as
`RESOLVER_CONCURRENCY_NOT_TWO` with `maxActiveResolverSessions: 1`. The control
on `main` at `51711cc` passed the whole script with
`maxActiveResolverSessions: 2` and no invalid reasons. See the merge commit and
`BRIEF-F45.md`.

P7 receipt: with Node `22.18.0`, `pnpm lint` and `pnpm typecheck` passed, and
the final `pnpm -F api test` passed `59` files and `299` tests. The isolated
Compose project was then disposed with `tools/agent/dispose.sh`; its `docker
compose ps` is empty. The required stray-process check returned no API process,
and the founder stack retained one pg-boss client address (`172.19.0.5`, five
connections).

## What I could not do

- I did not run a second candidate, loosen any threshold, or change the
  historical F34 baseline.
- This remains ARM64-local timing evidence plus one diagnostic delivery run;
  it proves nothing about production concurrency or x86_64 performance.
