```text
F62_OUTCOME                     = PASS
F62_HELM_PINNED                 = v3.21.4 installed in validate and delivery
F62_HELM_SHA_VERIFIED           = YES
F62_HELM_CONSUMERS_COVERED      = validate: pnpm deployment-surface-check -> tools/deployment-surface-check.mjs spawnSync('helm'), covered by validate's pin; delivery: deploy/delivery-test.sh -> deploy/cluster-setup.sh and all delivery-test.sh Helm calls, covered by delivery's pin; no third ci.yml job invokes Helm
F62_FLAG_REMOVED                = removed force_conflicts, ${4:-no}, and --force-conflicts from apply_tide_release (delivery-test.sh:4635-4662); F60 restore now calls apply_tide_release with three arguments at :4296; the other callers remain three-argument calls at :8034 and :8057
F62_HELM_GUARD                  = parses helm version --short with ^v([0-9]+)\.; accepts only major 3; exits before cluster mutation on Helm failure, unparseable output, or any other major and names the found/required version
F62_HELM_GUARD_RED              = Helm v4.2.3+g43e8b7f refused with exit 1; unparseable output refused with exit 1
F62_F60_RESTORE_ON_HELM3        = PASS
F62_DELIVERY_TEST               = PASS
F62_DELIVERY_CLUSTER_RUNS       = 1 completed owned cluster run; guard-only controls stopped before cluster mutation
F62_PART_A_COMMIT               = 2391f6f, green on its own
F62_PART_A_SUITE_GREEN          = YES
F62_F61_LOCAL_DELIVERY_REPROVEN = negative: [delivery-test] F61_TOKEN_NEGATIVE_RED=aged token exp=1788530471 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}; restored: [delivery-test] F61 aged-token negative restored: the same D65 detail path returned HTTP 200 after the boundary re-mint
F62_F61_CI_PROOF                = NOT_RUN
F63_PART_B_COMMIT               = c91418f, expected red, NOT for merge
F63_REPRODUCED                  = YES
F63_BARRIER                     = real PostgreSQL repository transaction instrumentation paused the winner after compareAndSetState returned true for DRAFT -> PROCESSING and before insertIdempotentSubmissionEvent; winnerClaimed was asserted true before the loser started
F63_LOSER_EXHAUSTED_BOTH        = YES
F63_LOOKUP_VALUE                = undefined
F63_WINNER_COMMITTED_MATCHING   = YES
F63_RED_TEST_NAME               = submission idempotency tenant boundary > replays the winning claim after a 400 ms PostgreSQL lock timeout
F63_TOTAL_FAILURES              = 1 failed / 74 passed files; 1 failed / 367 passed tests (368 total) on the Part B commit
F63_OTHER_CALLERS               = commit.service.ts:563 reproduced; commit.service.ts:879 and :896 are the other two affected replayProcessingClaim callers
F63_FIX_RECOMMENDED             = distinguish an absent event caused by active contention from a true token-identity conflict at all three callers, using a bounded post-contention re-read/retry or equivalent atomic claim/event mechanism while preserving tenant, submission, transition, actor, and comment checks; cost is added state-machine complexity and contention latency
F63_FIX_IMPLEMENTED             = NO
F62_ASSERTIONS_WEAKENED         = NONE
F62_ERRORS_IN_API_TEST          = 0 on Part A's commit
F62_LINT                        = PASS
F62_TYPECHECK                   = PASS
F62_API_TEST                    = PASS on Part A's commit
```

## Rulings

Ruling: install the pinned Helm binary independently in both CI jobs — why: `validate` and `delivery` have separate executable Helm paths, so one PATH setup cannot cover both — what it costs if I am wrong: the workflow repeats a small verified download step.

Ruling: use the native macOS ARM64 Helm 3.21.4 binary for the local delivery run while verifying the requested Linux-amd64 archive checksum separately — why: the specified Linux binary cannot execute on this ARM64 host, while the version and chart behaviour remain the pinned Helm 3 line — what it costs if I am wrong: local delivery does not reproduce the CI architecture, so the founder still owns the native amd64 proof.

Ruling: place the Part B barrier in a transaction wrapper around the real PostgreSQL repository — why: the required fact is the winner's successful CAS before its event insert, and a real repository transaction proves that seam without changing product source — what it costs if I am wrong: the test harness is coupled to the repository interface and will need revision if that interface changes.

Ruling: leave Part B red and separate from Part A — why: the deliberate red must not make `validate` red and skip the delivery job through `needs: validate` — what it costs if I am wrong: the diagnosis is delivered as an intentionally non-mergeable commit until the state-machine fix is separately authorized.

## Evidence

The requested ancestry check printed `5` before the worktree changes. The final branch has seven commits ahead of `origin/main`: the five existing local commits plus the two F62 commits. The primary checkout remained on local `main` at `4c3c440`; no merge or push was performed.

Part A's requested Linux-amd64 Helm archive checksum was independently verified as:

```text
61f88ab166748cb19604d7884cb100ae9ccb13804ddeb98e08af167eacbb6a14
```

The local delivery run used native `v3.21.4+g813176c` from a temporary directory. The guard's watched-red controls were real:

```text
[delivery-test] unsupported Helm major 4 (found v4.2.3+g43e8b7f); require Helm 3.21.4
guard_exit=1

[delivery-test] unsupported Helm version output 'version --short'; require Helm 3.21.4
guard_exit=1
```

With the pinned Helm 3 binary, the same guard proceeded:

```text
v3.21.4+g813176c
[delivery-test] Helm major 3 accepted: v3.21.4+g813176c
```

The complete executable Helm inventory found no third caller: `tools/deployment-surface-check.mjs:194` uses `spawnSync('helm', ...)`; `deploy/cluster-setup.sh:38,69-71` checks Helm and runs the ingress chart commands; and `deploy/delivery-test.sh:3314,3440,4314,4648,8081` runs its upgrade, uninstall, release-apply, and values-read commands, with the guard at `:7876-7877`. The two CI consumers are `validate` (the deployment-surface check) and `delivery` (the delivery script); each gets its own pinned PATH entry.

The completed owned delivery run also printed the following F60 and F61 receipts:

```text
[delivery-test] F45_CLUSTER_WAS_PRESENT=0 F45_REGISTRY_WAS_PRESENT=0
[delivery-test] F60 restoring the corrected chart
[delivery-test] F60 api pod=tide-delivery-tide-api-787b697976-vcqdr: F60_TOKEN_ABSENT path=/var/run/secrets/kubernetes.io/serviceaccount/token
[delivery-test] F60 api default automounted token absent: pods=1
[delivery-test] F60 web pod=tide-delivery-tide-web-c69564859-47xb2: F60_TOKEN_ABSENT path=/var/run/secrets/kubernetes.io/serviceaccount/token
[delivery-test] F60 web default automounted token absent: pods=1
[delivery-test] F60 clean in-container assertion: apiPods=1 webPods=1
[delivery-test] F61_TOKEN_NEGATIVE_RED=aged token exp=1788530471 after 310s: HTTP 401 code=REQUEST_CONTEXT_INVALID body={"error":{"code":"REQUEST_CONTEXT_INVALID","messageKey":"api.error.requestContextInvalid","params":{}}}
[delivery-test] F61 aged-token control after parent re-mint: HTTP 200 state=APPROVED readiness=READY exact pins=A/B/C
[delivery-test] F61 aged-token negative restored: the same D65 detail path returned HTTP 200 after the boundary re-mint
[delivery-test] F45_CLUSTER_DELETE=DELETED name=tide-local
[delivery-test] F45_REGISTRY_DELETE=DELETED name=tide-registry
[delivery-test] completed and cleaned up
```

The local delivery run was under `TIDE_INGRESS_PORT=18080`, because the standard ingress port was free in the round's machine but the run was kept isolated from any other checkout. The F61 lines above are local ARM64 evidence under pinned Helm 3, not CI proof. The deployment-surface check also passed under the same Helm 3 binary (`F51_SURFACE_GUARD=PASS`).

Part B used two real `SubmissionCommitService` instances over real PostgreSQL repository transactions. It did not hold an external `FOR UPDATE`, widen either 250 ms window, add a third attempt, catch the conflict, or change `apps/api/src`. The final focused reproduction output was:

```text
F63_BARRIER=winner CAS returned true before event insert; winner held=true
F63_LOSER_EXHAUSTED_BOTH=YES attempts=2 durationsMs=276.1,268.3 winnerHeld=true
F63_LOOKUP_VALUE=undefined
F63_WINNER_COMMITTED_MATCHING=YES event=c450a727-5ced-4405-bbad-b3c86ee06204
FAIL test/submission.idempotency.integration.test.ts > submission idempotency tenant boundary > replays the winning claim after a 400 ms PostgreSQL lock timeout
SubmissionCommitError: The submit token is already used for a different tenant or submission.
  at SubmissionCommitService.replayProcessingClaim src/submission/commit.service.ts:634:13
Test Files 1 failed (1)
Tests 1 failed | 1 passed (2)
focused_exit=1
```

The exact full Part B suite totals were:

```text
Test Files 1 failed | 74 passed (75)
Tests 1 failed | 367 passed (368)
full_suite_exit=1
```

The reproduction was constructed at the required barrier rather than relying on the natural race. The winner's CAS result was observed before releasing the barrier; the loser recorded two failed `lockTimeoutMs=250` CAS attempts lasting 276.1 ms and 268.3 ms, then the second event lookup captured `undefined`. Releasing the barrier let the winner insert and commit an event whose event id, submission, tenant, states, actor, and comment all matched the request. The loser then surfaced the existing `CONFLICT` branch, which is the intentional red.

The recommendation covers all three `replayProcessingClaim` callers: `commit.service.ts:563` in `claimProcessing`, `:879` after the `processDraft` claim CAS, and `:896` after its idempotent event insert returns false. Only `:563` was reproduced in this round; all three need the eventual state-machine decision.

Part A's independent gates were run before Part B was committed: lint passed, typecheck passed, and the API suite reported 75 files and 368 tests passed with zero errors. Part B's static lint/typecheck remained green, but its deliberately red API test is why `c91418f` is not mergeable.

The pre-disposal process check found no matching API process (`process_check_exit=1`). The required pg-boss query returned `(0 rows)`. `tools/agent/dispose.sh` disposed `tide-f62-helm-pin`; afterward `k3d cluster list`, `k3d registry list`, and `docker compose ls --all` showed headers only. The primary checkout remained on `main` at `4c3c440`, and the QA/shared resources were not touched.

## what you could not do

I could not provide F61 CI proof; that requires the founder's push and native linux-amd64 delivery job reaching the F61 steps.

I could not implement the Part B state-machine fix; it is on the AGENTS.md Ask first list and no ruling authorizes it.

I could not report the default suite as green after Part B; the second commit intentionally leaves one reproduction red and must not be merged.

I did not run a second owned delivery cluster; the single completed run was the only full delivery run, and the Helm guard-only negatives stopped before cluster mutation.
