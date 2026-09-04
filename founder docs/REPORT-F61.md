```
F61_OUTCOME                  = PASS
F61_TOKEN_IAT_EXP            = iat=1788511084 exp=1788511384 exp-iat=300
F61_TOKEN_FIX_SHAPE          = re-mint
F61_TOKEN_CALL_SITES_CHANGED = prove_f58_revision boundary; period-cycle boundary; template-publish boundary; template-versioning boundary; template-draft boundary; template-creation boundary; f61-aged-token negative restore
F61_TOKEN_NEGATIVE_RED       = aged token exp=1788511384 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
F61_REFRESH_SAME_ACTOR       = NOT_APPLICABLE
F61_RETRY_CONTROL            = NOT_APPLICABLE
F61_INVALID_CREDENTIAL_FAILS = YES
F61_REALM_UNCHANGED          = YES
F61_OBSERVERS_NAMED          = f52-cap-locker; f52-cap-observer; f52-demand-observer
F61_TEARDOWN_CATCHES_REMOVED = runCapProof and observed-demand teardown: all six original .catch(() => undefined) sites removed (114-116 and 235-237)
F61_SESSION_ASSERTION        = assertNoF52Sessions queries pg_stat_activity for the fixture-owned application names in each afterEach, after resource teardown and before TestDatabase.cleanup; zero rows required
F61_PART_B_NEGATIVE_RED      = held f61-held-observer session made assertNoF52Sessions fail by name, then release and destroy made the same assertion pass
F61_57P01_REPRODUCED         = NO
F61_57P01_RUNS               = 3 file executions: baseline full 75 files/367 tests with no 57P01; post-change focused 1 file/5 tests with no 57P01; final full 75 files/368 tests with no 57P01
F61_ASSERTIONS_WEAKENED      = NONE
F61_ERRORS_IN_API_TEST       = 0
F61_DELIVERY_TEST            = PASS
F61_DELIVERY_CLUSTER_RUNS    = 2
F61_LINT                     = PASS
F61_TYPECHECK                = PASS
F61_API_TEST                 = PASS
```

## Rulings

Ruling: use parent-token re-minting at section boundaries — the confirmed failure was elapsed lifetime, and the brief prefers a boundary re-mint when there is no shared authenticated-request helper — if this is the wrong boundary set, a later authenticated section could still inherit an aged token.

Ruling: use the existing same-realm `admin-cli` token as the invalid-audience control — it is freshly minted, lacks the required `tide-api` audience, and needs no realm mutation — if the control must contain an explicit non-`tide-api` `aud` value rather than no required audience, that credential shape needs a separately authorized realm fixture.

Ruling: count both delivery-test invocations in this F61 effort — one v2 baseline and this v3 successful run — because the cleanup rule applies across the resumed round; the v3 run owned `tide-local` and `tide-registry`, and the manual post-run lists were empty.

## Evidence

Part A re-minted the parent at six late section boundaries and asserted the expected parent subject each time. The normal D65 approved-detail assertion remains exact: HTTP 200, `APPROVED`, `READY`, three pinned children, version 1, and the expected A/B/C child ids.

The actual Part A watched-red and restored output was:

```text
[delivery-test] F61_INVALID_CREDENTIAL_FAILS=YES audience=<none> HTTP 401 code=REQUEST_CONTEXT_INVALID
[delivery-test] F61_TOKEN_IAT_EXP=iat=1788511084 exp=1788511384 exp-iat=300
[delivery-test] F61_TOKEN_NEGATIVE_RED=aged token exp=1788511384 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
[delivery-test] F61 parent token re-minted at f61-aged-token boundary: subject=00000000-0000-4000-8000-000000000961
[delivery-test] F61 aged-token control after parent re-mint: HTTP 200 state=APPROVED readiness=READY exact pins=A/B/C
[delivery-test] F61 aged-token negative restored: the same D65 detail path returned HTTP 200 after the boundary re-mint
```

Part B names the three existing Kysely observers as `f52-cap-locker`, `f52-cap-observer`, and `f52-demand-observer`. It removes the six teardown catches, and every owning describe checks `pg_stat_activity` before dropping its private database. The constructed negative deliberately holds `f61-held-observer` in a transaction.

The actual Part B watched-red and restored output was:

```text
F61_PART_B_NEGATIVE_RED=F52 teardown sessions remain: f61-held-observer=1
F61_PART_B_NEGATIVE_GREEN=f61-held-observer=0
```

No natural `57P01` appeared. That is recorded as `NO` rather than treated as evidence against the confirmed mechanism; v3 explicitly changes the goal to the constructed named-session guard.

The F61 delivery run completed with exit 0, including D65 through ingress, both export formats, the F60 negative/restore, and the web ingress checks. Its existing F51 timing diagnostic remained `UNRELIABLE`, as printed by the delivery script, but it did not fail the delivery command and is not an F61 acceptance field.

## what you could not do

- I did not reproduce the natural `57P01` race; five prior v2 focused runs, the v2 full run, and the v3 test executions all stayed free of it. The constructed Part B negative was reached and watched red instead.
- I did not create an explicit wrong-audience realm client or alter the realm. The control used the existing same-realm credential with no `tide-api` audience because the brief makes any realm change an Ask-first stop.
- I did not run the web package test or the repository-wide test command; F61 requires lint, typecheck, and the API test, and the delivery test covered the deployed web path.
