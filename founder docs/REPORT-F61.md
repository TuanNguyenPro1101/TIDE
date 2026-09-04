```
F61_OUTCOME                  = PASS
F61_TOKEN_IAT_EXP            = iat=1788514083 exp=1788514383 exp-iat=300
F61_TOKEN_FIX_SHAPE          = re-mint
F61_TOKEN_CALL_SITES_CHANGED = ACCESS_TOKEN export boundary; PUBLISH_TOKEN f58-revision boundary; period-cycle boundary; template-publish boundary; template-versioning boundary; template-draft boundary; template-creation boundary; f61-aged-token negative restore
F61_TOKEN_NEGATIVE_RED       = aged token exp=1788514383 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
F61_REFRESH_SAME_ACTOR       = NOT_APPLICABLE
F61_RETRY_CONTROL            = NOT_APPLICABLE
F61_INVALID_CREDENTIAL_FAILS = YES
F61_REALM_UNCHANGED          = YES
F61_OBSERVERS_NAMED          = f52-cap-locker; f52-cap-observer; f52-demand-observer
F61_TEARDOWN_CATCHES_REMOVED = runCapProof and observed-demand teardown: all six original .catch(() => undefined) sites removed (114-116 and 235-237)
F61_SESSION_ASSERTION        = assertNoF52Sessions queries pg_stat_activity for every fixture-owned application name in each afterEach, after resource teardown and before TestDatabase.cleanup; cap fixtures include f52-cap-locker, f52-cap-observer and pgboss-cap-3-24 or pgboss-cap-6-45; observed-demand includes f52-demand-observer, pgboss-submit and pgboss-export; zero rows required
F61_PART_B_NEGATIVE_RED      = held f61-held-observer session made assertNoF52Sessions fail by name, then release and destroy made the same assertion pass
F61_57P01_REPRODUCED         = NO
F61_57P01_RUNS               = 5 file executions: baseline full 75 files/367 tests with no 57P01; post-change focused 1 file/5 tests with no 57P01; final full 75 files/368 tests with no 57P01; follow-up focused 1 file/5 tests with no 57P01; follow-up final full 75 files/368 tests with no 57P01
F61_ASSERTIONS_WEAKENED      = NONE
F61_ERRORS_IN_API_TEST       = 0
F61_DELIVERY_TEST            = PASS
F61_DELIVERY_CLUSTER_RUNS    = 3
F61_LINT                     = PASS
F61_TYPECHECK                = PASS
F61_API_TEST                 = PASS
```

## Rulings

Ruling: use parent-token re-minting at section boundaries — the confirmed failure was elapsed lifetime, and the brief prefers a boundary re-mint when there is no shared authenticated-request helper — if this is the wrong boundary set, a later authenticated section could still inherit an aged token.

Ruling: use the existing same-realm `admin-cli` token as the invalid-audience control — it is freshly minted, lacks the required `tide-api` audience, and needs no realm mutation — if the control must contain an explicit non-`tide-api` `aud` value rather than no required audience, that credential shape needs a separately authorized realm fixture.

Ruling: count both delivery-test invocations in this F61 effort — one v2 baseline and this v3 successful run — because the cleanup rule applies across the resumed round; the v3 run owned `tide-local` and `tide-registry`, and the manual post-run lists were empty.

Ruling: treat `ACCESS_TOKEN` and `PUBLISH_TOKEN` as the only long-lived run-global tokens — the complete `fetch_token_for_user` inventory found no third global token, and the unit-C token is now re-minted at the export boundary while the parent token keeps its section-boundary re-mints — if a future function-local token is promoted to a long-lived global without the same boundary, it could age during an earlier proof.

Ruling: include the pg-boss application names in the teardown guard's owned set — the fixture owns those pools as well as its Kysely observers, and the names close the guard's enumeration gap at no additional teardown cost — if a future pool changes its application name without updating the set, that session could again be invisible.

## Evidence

Part A enumerated every long-lived token in the script. There are two run-global tokens and no third: `ACCESS_TOKEN` is initially minted for the unit-C identity/catalogue proof and is re-minted at the export boundary with subject `00000000-0000-4000-8000-000000000964`; `PUBLISH_TOKEN` is the parent token, re-minted at six late section boundaries and after the aged-token wait with subject `00000000-0000-4000-8000-000000000961`. The remaining tokens are function-scoped to individual proof legs. The normal D65 approved-detail assertion remains exact: HTTP 200, `APPROVED`, `READY`, three pinned children, version 1, and the expected A/B/C child ids.

The actual Part A watched-red and restored output was:

```text
[delivery-test] F61_INVALID_CREDENTIAL_FAILS=YES audience=<none> HTTP 401 code=REQUEST_CONTEXT_INVALID
[delivery-test] F61 unit C token re-minted at export boundary: subject=00000000-0000-4000-8000-000000000964
[delivery-test] F61_TOKEN_IAT_EXP=iat=1788514083 exp=1788514383 exp-iat=300
[delivery-test] F61_TOKEN_NEGATIVE_RED=aged token exp=1788514383 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
[delivery-test] F61 parent token re-minted at f61-aged-token boundary: subject=00000000-0000-4000-8000-000000000961
[delivery-test] F61 aged-token control after parent re-mint: HTTP 200 state=APPROVED readiness=READY exact pins=A/B/C
[delivery-test] F61 aged-token negative restored: the same D65 detail path returned HTTP 200 after the boundary re-mint
```

Part B names the three existing Kysely observers as `f52-cap-locker`, `f52-cap-observer`, and `f52-demand-observer`, and also enumerates the owned pg-boss pools: `pgboss-cap-3-24`, `pgboss-cap-6-45`, `pgboss-submit`, and `pgboss-export`. It removes the six teardown catches, and every owning describe checks `pg_stat_activity` before dropping its private database. The constructed negative deliberately holds `f61-held-observer` in a transaction.

The actual Part B watched-red and restored output was:

```text
F61_PART_B_NEGATIVE_RED=F52 teardown sessions remain: f61-held-observer=1
F61_PART_B_NEGATIVE_GREEN=f61-held-observer=0
```

No natural `57P01` appeared. That is recorded as `NO` rather than treated as evidence against the confirmed mechanism; v3 explicitly changes the goal to the constructed named-session guard.

The F61 delivery run completed with exit 0, including D65 through ingress, both export formats, the F60 negative/restore, and the web ingress checks. Its existing F51 timing diagnostic remained `UNRELIABLE`, as printed by the delivery script, but it did not fail the delivery command and is not an F61 acceptance field.

This was delivery cluster run 3 in the F61 effort. It began with `F45_CLUSTER_WAS_PRESENT=0` and `F45_REGISTRY_WAS_PRESENT=0`, deleted the owned `tide-local` cluster and `tide-registry` registry, and the required manual post-run `k3d cluster list` and `k3d registry list` were empty. The permanent `sleep 310` is 5m10s; the last three green delivery runs took 14m39s, 14m57s, and 12m29s against a 30-minute job, leaving roughly ten minutes of headroom. That margin is accepted for this round and must be watched.

## what you could not do

- I did not reproduce the natural `57P01` race; five prior v2 focused runs, the v2 full run, and the v3 test executions all stayed free of it. The constructed Part B negative was reached and watched red instead.
- I did not create an explicit wrong-audience realm client or alter the realm. The control used the existing same-realm credential with no `tide-api` audience because the brief makes any realm change an Ask-first stop.
- I did not run the web package test or the repository-wide test command; F61 requires lint, typecheck, and the API test, and the delivery test covered the deployed web path.
