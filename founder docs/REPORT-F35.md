CI_UNPROVED — the restored local delivery run did not reach the F35 observer; it stopped at the disposable Keycloak rollout. The local watched control reached F35 and produced `observationOutcome=INVALID` only for its deliberate expected-code mismatch.
F35_LOCAL_NORMAL_OBSERVATION=UNPROVEN_INFRASTRUCTURE — no local `BUSINESS_REFUSAL_OBSERVED` result was emitted because both restored attempts ended before API deployment.

# F35 — distinguish observer amplification from a failing queue fallback

## Scope and branch

This round is on `feature/f35-observer`, worktree `/Users/zik/TIDE-f35-observer`,
based at `ec94328a36166357559b965821778e5918f369b5` (`ec94328`). It changes only
`deploy/delivery-test.sh` and adds this report. No application, package, Helm,
CI, migration, seed, demo, UAT, resolver, queue implementation, resource,
threshold, retry, grace, or timeout source was changed. No merge, push, or
primary-checkout edit was performed.

The instrument relies on the existing D28 one-idempotency-key/pg-boss identity
contract, D11/#2 tenant scoping, R3's real delivery-path proof, and root rules
#1/#10/#12 where the delivery gate already applies them. It does not alter any
of those product rules.

## Implementation

The forced minimum-cash failure path now uses a narrowly named database observer
instead of repeated submission-detail requests. Each sample is one bounded
owner-connected PostgreSQL query with `statement_timeout=1000` and a bounded
`kubectl exec --request-timeout=5s`. The query joins exactly
`pgboss.job(name = 'tide-submit-recalc', id = forced idempotency key)` to the
fixture's tenant/submission, the matching `DRAFT -> PROCESSING` claim event,
the submission's state/latest event, and the exact pg-boss output code. It does
not materialise workbook data or query facts, bindings, snapshots,
consolidation, or resolver data.

The observer fails closed for missing/ambiguous rows, malformed JSON, wrong
tenant/submission/job identity, non-object data, non-object output, invalid
pg-boss state/output, missing or multiple terminal events, unexpected resolver
concurrency, pod UID/restart changes, or a failed observer command. It samples
every 2 seconds for at most 100 seconds after the POST, records a maximum of
exactly two active runtime resolver sessions using the retained query markers,
and records PostgreSQL cgroup throttling counters when available. It permits
one final authenticated detail GET only after a valid business terminal record;
the pre-terminal count is explicitly included in `F35_SUMMARY`. A terminal
pg-boss failure with object output code `57014` is classified as
`JOB_FAILED_57014`, restores `SUBMIT_TIMEOUT_MS=15000`, and does not issue the
final detail GET or wait for reconciler recovery.

When the forced observer fails, the old raw diagnostic path is suppressed for
that leg. Later valid-submit and replay proofs remain on the existing public
path and are only reached after a successful forced observation.

## Runtime and conditions

The delivery runs used the native pinned Node `v22.18.0` runtime from the
official Darwin ARM64 archive, pnpm `11.18.0`, Docker Desktop on an Apple
silicon ARM64 host, k3d with Kubernetes `v1.31.14+k3s1`, and
`TIDE_INGRESS_PORT=18080`. The delivery script built both `linux/amd64` images
and ARM64 compatibility images for the local k3d node. No keep-cluster or
keep-images flag was set. The forced observer's actual database was PostgreSQL
17 in the disposable delivery cluster; the observer was not run against the
worktree Compose database.

## Watched-red control

Command conditions: exact Node 22.18.0, native local runtime, disposable k3d
cluster, `TIDE_INGRESS_PORT=18080`, and
`F35_EXPECTED_FAILURE_CODE=F35_WRONG_FAILURE_CODE`. The server still produced
the real `MIN_CASH_COMMENT_REQUIRED`. The command exited 1 after about 446
seconds. The following is the exact machine-readable result emitted by the
real observer:

```text
F35_SUMMARY {"diagnostic":"F35","tenantId":"00000000-0000-4000-8000-000000000001","submissionId":"cf9b437a-b9ad-4260-a7e2-409284fca5eb","jobId":"c3887ddf-85d1-4421-a38a-1a989ad61546","observer":"database","detailPollsBeforeTerminal":0,"elapsedMs":13420,"sampleCount":7,"cadenceMs":2000,"deadlineMs":100000,"terminalSubmissionState":"DRAFT","terminalEventFailureCode":"MIN_CASH_COMMENT_REQUIRED","terminalPgBossState":"completed","terminalPgBossOutputCode":null,"finalIngressHttpStatus":null,"finalIngressState":null,"finalIngressFailureCode":null,"finalDetailGetCount":0,"maxActiveResolverSessions":2,"postgresCgroup":{"before":{"nrThrottled":336,"throttledUsec":10922937},"after":{"nrThrottled":461,"throttledUsec":22785581},"delta":{"nrThrottledDelta":125,"throttledUsecDelta":11862644},"unavailableReason":null},"podWitness":{"afterTimeoutRollout":{"api":[{"name":"tide-delivery-tide-api-cc6b7d7db-qqlz9","uid":"c1fc94d7-9d02-40d4-8652-c9c2fad1221d","restartCount":0}],"postgres":[{"name":"postgresql-75fcbf54dd-ngmw4","uid":"cd36c04d-a76b-464f-b1e2-311b284d5710","restartCount":0}]},"beforePost":{"api":[{"name":"tide-delivery-tide-api-cc6b7d7db-qqlz9","uid":"c1fc94d7-9d02-40d4-8652-c9c2fad1221d","restartCount":0}],"postgres":[{"name":"postgresql-75fcbf54dd-ngmw4","uid":"cd36c04d-a76b-464f-b1e2-311b284d5710","restartCount":0}]},"afterTerminal":{"api":[{"name":"tide-delivery-tide-api-cc6b7d7db-qqlz9","uid":"c1fc94d7-9d02-40d4-8652-c9c2fad1221d","restartCount":0}],"postgres":[{"name":"postgresql-75fcbf54dd-ngmw4","uid":"cd36c04d-a76b-464f-b1e2-311b284d5710","restartCount":0}]}},"observationOutcome":"INVALID","invalidReasons":["EXPECTED_FAILURE_CODE_MISMATCH"]}
[delivery-test] FAILED at line 3997: return 1
[delivery-test] F35 forced-failure diagnostics already emitted as a redacted summary
[delivery-test] cleanup completed after failure (exit 1)
```

The summary proves the control reached the exact job and claim, saw the real
business code, saw `completed`, observed exactly two active resolver sessions,
stable API/PostgreSQL pod UIDs and zero restarts, and made zero detail GETs
before or after the mismatch. The only invalid reason is the deliberate
`EXPECTED_FAILURE_CODE_MISMATCH`. No raw detail/workbook dump was emitted.

The exact control log is retained outside the repository at
`/private/tmp/f35-control-3.log`; no credential, token, SQL body, workbook,
fact value, or cell value is committed.

### Preliminary delivery attempts

Two earlier bounded attempts were not counted as F35 controls: one stopped on
an external Keycloak image pull (`short read ... unexpected EOF`), and one used
a temporary Docker Node wrapper and reached the existing S5 environment
credential guard. Neither reached the F35 observer. They were cleaned up by the
delivery script.

## Restored default run

The default was restored by omitting `F35_EXPECTED_FAILURE_CODE`; the expected
code therefore remained `MIN_CASH_COMMENT_REQUIRED`. Two full bounded local
attempts were made with the same pinned runtime and ingress port. Both stopped
before API deployment because both Keycloak replicas remained
`ContainerCreating`; neither emitted `F35_SUMMARY`, so there is no honest local
normal observation outcome to report.

The exact authoritative final lines from the first attempt were:

```text
[delivery-test] FAILED at line 4617: kubectl rollout status deployment/keycloak --namespace "$NAMESPACE" --timeout=240s
[delivery-test] removed the images tagged delivery-ec94328
[delivery-test] cleanup completed after failure (exit 1)
F35_DEFAULT_EXIT=1 F35_DEFAULT_WALL_SECONDS=452
```

The exact authoritative final lines from the retry were:

```text
[delivery-test] FAILED at line 4617: kubectl rollout status deployment/keycloak --namespace "$NAMESPACE" --timeout=240s
[delivery-test] removed the images tagged delivery-ec94328
[delivery-test] cleanup completed after failure (exit 1)
F35_DEFAULT2_EXIT=1 F35_DEFAULT2_WALL_SECONDS=697
```

The script's diagnostics showed no API pods, PostgreSQL restart/OOM was
`restartCount=0 oomKilled=false`, and the rollout failure occurred before the
F35 forced POST. The cluster and images were cleaned by the script. This is an
infrastructure-unreached result, not `JOB_FAILED_57014`, `INVALID`, or a green
delivery result.

Consequently the following F35 acceptance remains unproven locally: the normal
observer's `BUSINESS_REFUSAL_OBSERVED` summary, its one final detail GET, the
continuation through valid queued submit and idempotent replay, and all later
delivery proofs after a successful forced leg. The code path is structured to
continue only after that outcome, but a static review is not execution proof.

## Exact gates

All commands below used Node `v22.18.0` and were explicitly bounded. The first
unprivileged attempts at the licence gate and API suite hit the sandbox's
temporary-file/localhost restrictions; they were rerun with the required host
permission. The final results are:

| command | result |
|---|---|
| `bash -n deploy/delivery-test.sh` | exit 0 |
| `node tools/delivery-test-tests/check-delivery-test.mjs` | exit 0 — `delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.` |
| `pnpm lint` | exit 0 — ESLint and all boundary/design/display-string fixtures passed |
| `pnpm typecheck` | exit 0 — all six participating workspaces passed |
| `pnpm -F api test` | exit 0 — 54 files, 287 tests passed, 370.48s Vitest duration |
| `pnpm licence-check` | exit 0 — 301 production packages; SPDX 13 cases passed |
| `pnpm dep-check` | exit 0 — dependency allowlist and banned-dependency fixture passed |
| `pnpm brief-language-check` | exit 0 — 46 handoff documents, 2 exempted |
| control delivery | exit 1 as required; F35 red summary above |
| restored delivery attempt 1 | exit 1 before observer, 452s |
| restored delivery attempt 2 | exit 1 before observer, 697s |

The exact API-suite completion was:

```text
Test Files  54 passed (54)
Tests  287 passed (287)
Duration  370.48s (transform 1.08s, setup 0ms, collect 27.28s, tests 337.56s, environment 3ms, prepare 1.36s)
```

The exact licence result included:

```text
Licence allowlist passed: 301 production packages.
Licence allowlist fixture correctly fails the check.
SPDX expression parsing passed: 13 cases, disjunction and conjunction both.
```

The exact dependency/language results included:

```text
Dependency allowlist passed: scanned 7 package.json files.
Dependency allowlist fixture correctly fails the check.
Banned dependencies found:
- tools/dep-check-fixtures/banned-package.json: dependencies.redis
- tools/dep-check-fixtures/banned-package.json: dependencies.@univerjs-pro/exchange-client
- tools/dep-check-fixtures/banned-package.json: devDependencies.next
Brief language check passed: 46 handoff documents, 2 exempted.
```

The banned dependency lines are the committed negative fixture's expected
diagnostic; the enclosing command exited 0.

## CI boundary and handback

The decisive runner observation remains unproven until the founder pushes the
branch. In particular, this local control is not a same-run causal A/B test;
it only demonstrates that the database observer reaches the intended queue
identity and that the expected-code control fails without raw detail polling.
No local result justifies inferring the Ubuntu runner's behaviour. The report
verdict therefore remains `CI_UNPROVED`, and the restored default leg is also
locally unproven because of Keycloak image/rollout availability.

The branch commit and final cleanup receipt are supplied in the handback. The
worktree Compose PostgreSQL service used for the API suite was disposed after
the gates; the delivery script disposed both disposable k3d runs. No stray
`tsx.*src/main.ts` or `node.*apps/api` process was left running.

## Acceptance follow-up — one restored attempt at `fa66a55`

The existing worktree was clean at `fa66a55` before this attempt. The host
shell did not select `.nvmrc` automatically (`node --version` was
`v24.15.0`), so the required command was executed through the verified
`fnm exec --using 22.18.0` runtime; both `node --version` and `pnpm --version`
reported `v22.18.0` and `11.18.0`.

Exactly one restored/default attempt was run, with no control override:

```text
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Operationally it was invoked as
`fnm exec --using 22.18.0 -- env TIDE_INGRESS_PORT=18080 ./deploy/delivery-test.sh`
and bounded to 1,800 seconds. It reached the API amd64 image, web amd64
image, API ARM64 compatibility image, and then stopped while building the web
ARM64 compatibility image. The build's Node 22 process reported the external
registry connection termination:

```text
TypeError: terminated
    at Fetch.onAborted (node:internal/deps/undici/undici:11132:53)
    ...
    [cause]: SocketError: other side closed
      code: 'UND_ERR_SOCKET'
...
Node.js v22.18.0
ERROR: failed to build: failed to solve: process "/bin/sh -c corepack enable   && corepack prepare pnpm@11.18.0 --activate   && pnpm install --frozen-lockfile   && pnpm --filter web build" did not complete successfully: exit code: 1
[delivery-test] FAILED at line 4632: docker build --platform linux/arm64 --build-arg "TIDE_REVISION=$BUILD_REVISION" --file "$REPOSITORY_ROOT/apps/web/Dockerfile" --tag "$WEB_ARM64_IMAGE" "$REPOSITORY_ROOT"
[delivery-test] cleaning Helm release and namespace
[delivery-test] removed the images tagged delivery-fa66a55
[delivery-test] cleanup completed after failure (exit 1)
F35_FOLLOWUP_EXIT=1 F35_FOLLOWUP_WALL_SECONDS=912
```

No `F35_SUMMARY` was emitted because the run never created the disposable
cluster or deployed the API. This is a web-image build/network blocker, not an
F35 `BUSINESS_REFUSAL_OBSERVED`, `JOB_FAILED_57014`, or `INVALID` observation.
Per the acceptance instruction, no second restored attempt was made. The
normal F35 observer path and later delivery proofs therefore remain unproven
locally. The attempt's delivery log is outside the repository at
`/private/tmp/f35-delivery-followup.log`.

## Acceptance follow-up — summary serialization is fail-closed

The acceptance reproduction identified that the previous fallback printed an
`INVALID` summary but returned zero and left the internal outcome as
`BUSINESS_REFUSAL_OBSERVED`. The fix adds `F35_SUMMARY_SERIALIZATION_FAILED`
state, resets the internal outcome to `INVALID`, replaces all prior invalid
reasons with only `SUMMARY_SERIALIZATION_FAILED`, sets `F35_FORCED_FAILURE=1`,
marks the summary emitted, and returns nonzero. A repeated call after this
failure also returns nonzero. The business-success path now checks and
propagates the emitter result, so it cannot continue to the later delivery
proofs after summary serialization fails.

The focused control is available through the existing sourced-library mode:
`TIDE_DELIVERY_TEST_LIBRARY_ONLY=1 TIDE_F35_SUMMARY_SERIALIZATION_PROBE=1`.
It deliberately corrupts one retained JSON witness. The fixed source produced
this exact output and exit 0 for the probe command:

```text
F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}
F35_SERIALIZATION_PROBE_EXIT=1
F35_INTERNAL_OUTCOME=INVALID
F35_INTERNAL_REASONS=SUMMARY_SERIALIZATION_FAILED
```

The watched-red control used the same library probe but overrode the sourced
emitter with the pre-fix behavior: it printed the invalid fallback and returned
zero. The probe caught that and made the command fail with this exact output:

```text
F35_SUMMARY {"diagnostic":"F35","observer":"database","observationOutcome":"INVALID","invalidReasons":["SUMMARY_SERIALIZATION_FAILED"]}
F35_SERIALIZATION_PROBE_EXIT=0
F35_INTERNAL_OUTCOME=BUSINESS_REFUSAL_OBSERVED
[delivery-test] F35 summary serialization probe expected a nonzero emitter result
F35_BROKEN_CONTROL_EXIT=1
```

No product/API or delivery run was repeated for this isolated shell-control
correction. Final focused checks were run with Node `v22.18.0`:

```text
delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, and refresh failure.
$ node tools/brief-language-check.mjs
Brief language check passed: 46 handoff documents, 2 exempted.
```

`bash -n deploy/delivery-test.sh`, `git diff --check`, and the focused library
control all passed after the correction; the full API and delivery results
remain the ones recorded above.
