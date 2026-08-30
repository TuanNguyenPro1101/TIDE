F45_AUTHORISED=YES
F45_AUTHORIZATION_SENTENCE=anh cho phép
F45_AUTHORIZATION_DATE=2026-08-30
F45_Q1_POLL_DELAY_MS=50
F45_Q1_RESULT=OVERLAP_OBSERVED
F45_Q1_MAX_ACTIVE_RESOLVER_SESSIONS=2
F45_Q2_RUNS=3/2/1,3/2/1,3/2/1
F45_Q2_CLAIM_REACHED_PROCESSING=3
F45_Q2_BARRIER_RELATION=fact_value
F45_Q2_ATTEMPT_ARRIVAL_SOURCE=pgboss.created_or_active
F45_Q2_ADMISSION_SOURCE=pg_stat_activity.fact_value_lock_wait
F45_Q2_TRAP_WATCHED=YES
F45_Q2_RUN_WITNESSES=run1:processing=3,terminalSubmitted=3,terminalEvents=3,podStable=1;run2:processing=3,terminalSubmitted=3,terminalEvents=3,podStable=1;run3:processing=3,terminalSubmitted=3,terminalEvents=3,podStable=1
F45_P1_DELIVERY_EXIT=0
F45_P2_RED_WATCHED=YES
F45_P2_CEILING_ONE_TRIPLE=3/1/2
F45_P3_THREE_OF_THREE=YES
F45_P4_F36_PROBE=PASS
F45_F36_LEG=ADAPTED
F45_F36_MAX_ACTIVE_RESOLVER_SESSIONS=1
F45_CADENCE_SITES_FOUND=f35_observe_forced_failure:2906;f35_summary:1269,1287;f36_observe_valid_submit:1904;f36_context_classifier:1441-1442,1706
F45_CADENCE_CENTRALISED=YES
F45_CLUSTER_WAS_PRESENT=1
F45_REGISTRY_WAS_PRESENT=1
F45_CLUSTER_DELETE=DELETED
F45_REGISTRY_DELETE=DELETED
F45_SUITE=PASS
F45_VERDICT=GUARD_REPAIRED

# F45 report

## Result

`F45_VERDICT=GUARD_REPAIRED`. The authorised delivery run exited 0 through
ingress `18080`, the three ceiling-two runs all measured `3/2/1`, and the
ceiling-one watched-red control measured `3/1/2` before restoring the ceiling.
All three admitted submissions reached `PROCESSING` while `fact_value` was
locked, then reached `SUBMITTED`; the API and PostgreSQL pod witnesses stayed
stable. The F36 leg passed after the permitted adaptation described below.

The founder authorisation was the exact follow-up sentence **“anh cho phép”**,
dated **2026-08-30**. No threshold was loosened and no product source was
changed.

## Q1 — F35 observation

F35 now uses the fixed `F45_Q1_POLL_DELAY_MS=50` at its observer loop and derives
the emitted `cadenceMs` from that same value. The clean delivery run emitted a
business refusal summary with `maxActiveResolverSessions=2`, `sampleCount=13`,
and `cadenceMs=50`; therefore the observation is `OVERLAP_OBSERVED`.

This is only an observation. It does not establish a cause, and the report does
not claim `RACE_DISSOLVED`, `OBSERVER_TOO_SLOW`, or any other causal label.

## Q2 — barrier and limiter gate

The test holds its own PostgreSQL session on the specified relation with:

```text
BEGIN;
LOCK TABLE fact_value IN ACCESS EXCLUSIVE MODE;
```

The sampler starts before the three background POSTs. Attempt-arrived is counted
from `pgboss.job` rows in `created`/`active`; admitted is counted from
`pg_stat_activity` lock waits on `fact_value`; waiting is `attempted-admitted`.
Each run recorded all three POST responses as `PROCESSING_CLAIM`, three
`PROCESSING` claims under the held lock, and three terminal `SUBMITTED` events
after release.

Receipts from the successful delivery run:

```text
ceiling-two-run1: attempted=3 admitted=2 waiting=1 claims=3 processingReached=3 terminalSubmitted=3 terminalEvents=3 podStable=1 trapWatched=1 barrierReady=1 caseRc=0
ceiling-two-run2: attempted=3 admitted=2 waiting=1 claims=3 processingReached=3 terminalSubmitted=3 terminalEvents=3 podStable=1 trapWatched=1 barrierReady=1 caseRc=0
ceiling-two-run3: attempted=3 admitted=2 waiting=1 claims=3 processingReached=3 terminalSubmitted=3 terminalEvents=3 podStable=1 trapWatched=1 barrierReady=1 caseRc=0
```

The ceiling-one control was deliberately run with the wrong exact-two
expectation. It went red as `RESOLVER_CONCURRENCY_NOT_TWO` with `3/1/2`, while
its terminal business outcome and pod witness remained valid. The restored
ceiling-one run passed with the same `3/1/2` triple. Every case emitted the
trap receipt `F45_Q2_TRAP_COMMIT=COMMIT`; the release is therefore watched, not
assumed.

## F36 adaptation

F36 remains in the delivery path and its `2000 ms` cadence is unchanged. Its
classifier was adapted from the experimental `=== 2` validity check to the D28
ceiling: a high-water mark of one is valid experimental evidence, while a value
above two remains `RESOLVER_CONCURRENCY_NOT_TWO`. The successful run observed
`maxActiveResolverSessions=1`, `VALID_SUBMITTED`, one final detail read, and
stable pod witnesses. The F36 contract and actual-flow probes both pass, so
`F45_F36_LEG=ADAPTED` and `F45_P4_F36_PROBE=PASS`.

The adaptation is limited to the observer's experimental validity witness. It
does not alter the product limiter or any P1/P2/P2b threshold.

## P1, P5, and P6 delivery evidence

The final delivery run used Node `22.18.0`, the founder stack remained running,
and all application checks went through the required ingress `18080`. It proved
the API bearer-token path, Keycloak issuer/runtime configuration, D65 partial and
full consolidation, template authoring/publish/versioning, XLSX and PDF exports,
and the web JavaScript bundle. P1 therefore exited 0. The required local probes
also passed:

```text
TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F45_Q2_GATE_PROBE=1  PASS
F35 follow-up classifier probe                                      PASS
F36 observer-contract probe                                         PASS
F36 actual-flow probe                                               PASS
```

The final required repository gates all passed in this worktree: lint, typecheck,
and the API suite (`59` files / `299` tests).

## Ownership and cleanup

The final run began with `F45_CLUSTER_WAS_PRESENT=1` and
`F45_REGISTRY_WAS_PRESENT=1` because this worktree created and preloaded those
two k3d resources after repeated fresh-cluster ingress image pulls exceeded the
unchanged 180-second setup timeout. The delivery script correctly skipped
deleting pre-existing resources. After the run, I deleted only these resources:

```text
k3d cluster delete tide-local: DELETED
k3d registry delete tide-registry: DELETED
docker network rm k3d-tide-local: DELETED (the cluster deletion reported the
  registry endpoint as an active endpoint; registry deletion then succeeded)
```

`k3d cluster list`, `k3d registry list`, and the `k3d-*` container/network checks
are empty after cleanup. The temporary preload image tags were also removed.
The primary Compose stack was rechecked separately and all five founder services
remain healthy on their existing ports. No founder-owned k3d resource was deleted.

## What could not be done

- Two fresh zero-resource delivery attempts could not complete because the
  external ingress-nginx controller image pull exceeded the existing
  180-second setup timeout. One earlier preloaded attempt also timed out while
  pulling Keycloak. The final application run used the explicitly owned,
  preloaded local cluster above; this is local delivery evidence, not proof of
  CI or production registry pull performance.
- Two intermediate harness defects were found and repaired before the final
  evidence: the barrier `kubectl exec` lacked `-i`, and its child retained the
  FIFO write descriptor. A separate run also exposed a pod-witness helper typo.
  Those discarded runs are not counted in the machine block.
- The round does not add per-attempt product timestamps or identities, so it
  cannot establish a cause for Q1's overlap observation. `F45_CAUSE` is
  intentionally absent.
- No production deployment, CI workflow execution, x86_64 production host, or
  external registry availability claim was made; all evidence is from this
  disposable local k3d delivery environment.

## Changed files and commits

Only the authorised files differ from `main`: `deploy/delivery-test.sh` and
`founder docs/REPORT-F45.md`. The implementation commits are:

```text
aea1385  repair resolver concurrency gate and add F45 Q2 instrumentation
1414d5a  record delivery resource ownership
9acf7ea  use seeded entity identities in the barrier fixture
fe5b301  pass stdin to barrier psql
b7bfc5c  call the existing pod-witness helper
294b5d7  close the barrier FIFO in the child
6f9bf61  adapt F36 to the concurrency ceiling
```

No commit was made on `main`, and nothing was merged or pushed.

## Final gates and stray-worker checks

These are the final handoff receipts and are intentionally kept separate from
the delivery verdict:

```text
pnpm lint: PASS
pnpm typecheck: PASS
pnpm -F api test: PASS (59 files, 299 tests)
tools/agent/dispose.sh: PASS (removed 0 untagged images)
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep: no matches (exit 1)
docker compose exec in this worktree: not applicable (service "postgres" is not running)
docker compose exec from primary founder stack: PASS; one pgboss client address,
  172.19.0.5, with 4 connections
```
