```
F58_VERDICT                  = PASS
F58_MIGRATION_ADDED          = NO
F58_ROLE_ENUM_SITES          = packages/shared/src/me.ts:10; packages/shared/src/administration.ts:50 (shared roleCodeSchema defined at me.ts:3)
F58_UNKNOWN_ROLE_REFUSED     = YES — me and administration contracts reject UNIT_APROVER; Keycloak context rejects it before creating a request context
F58_ROLE_CHECK_GAP_REPORTED  = YES — app_user.role_code remains TEXT without a CHECK constraint
F58_PREPARER_CANNOT_APPROVE  = YES — same-unit same-submission fixture and ingress delivery witness return UNAUTHORISED
F58_PREPARER_CANNOT_RETURN   = YES — same-unit same-submission fixture and ingress delivery witness return UNAUTHORISED
F58_NO_UNIT_USER_CAN_REVISE  = YES — UNIT_APPROVER and UNIT_PREPARER are both refused before the repository operation
F58_PARENT_CAN_REVISE        = YES — parent receives 201 v2 DRAFT and successor keeps the unit entity owner
F58_F57_OP_DIFF              = only the former entity check named at apps/api/src/data/submission.repository.ts:1354 was deleted; claim predicates and the rest of the operation are unchanged
F58_REVISE_GATE_LOCATION     = apps/api/src/submission/action-authorization.ts:21-25, called by commit.service.ts:1152-1156 before withTransaction
F58_REVISE_ENTRIES_GATED     = POST /submissions/:submissionId/revise -> submission.controller.ts:365 -> application.service.ts:220 -> commit.service.ts:1137 -> D68 gate; POST /submissions/:submissionId/transition -> controller.ts:381 -> application.ts:232 -> state-only guard rejects APPROVED to DRAFT and never reaches the revision operation
F58_REFUSED_BY_GATE_NOT_DB   = YES — both unit roles receive HTTP 403 UNAUTHORISED and the in-process fixture records operationReached=false
F58_APPROVER_UNCHANGED       = YES — existing approver behaviour stayed green; only service call sites were updated to pass authorization (F57, submission.commit, D65, debt-plan, demo-approval, period-chain, consolidation)
F58_SCOPE_SITES_UNTOUCHED    = YES — the nine scope expressions are unchanged; application.service.ts changed only action authorization forwarding, not its scope branch
F58_WORKFLOW_ROUTE_UNREAD    = YES — no F58 authorization match was added; the existing route projection and commit.service.ts decision comment remain unchanged
F58_ACCOUNTS_ADDED           = unit-a-preparer-demo, unit-b-preparer-demo, unit-c-preparer-demo; existing parent-demo and unit-*-demo accounts unchanged
F58_ROLE_STRING_GREP         = rg -n 'UNIT_APPROVER|PARENT_APPROVER' deploy tools apps found existing scope/issuance/report/benchmark/test sites plus the new action and delivery checks; no Keycloak realm role copy was added
F58_C2_REMOVED               = YES — assertDevelopmentContextAllowed and its call were removed; production still selects Keycloak
F58_DEV_HEADERS_STILL_RED    = YES — prove_dev_headers_rejected passed through delivery with HTTP 401 REQUEST_CONTEXT_INVALID
F58_DELIVERY_REVISION_LEG    = PASS — full revision sequence passed through ingress on port 18080
F58_DELIVERY_TEST            = PASS — full deploy/delivery-test.sh exited 0 and cleaned its cluster, registry, and images
F58_UAT_UPDATED              = YES
F58_BROWSER_WALK             = PASS — local worktree demo walk covered preparer profile/edit/submit, approver approval, parent v2, preparer v2 edit/submit, and approver v2 approval
F58_LINT                     = PASS
F58_TYPECHECK                = PASS
F58_API_TEST                 = PASS — 75 files, 367 tests
F58_WEB_TEST                 = PASS — 21 files, 128 tests
```

## Implementation

The v4 brief was internally consistent after the founder removed the stale
`workflow_route` deliverable. D68 is enforced at the submission action layer:
only `PARENT_APPROVER` can open a revision, a `UNIT_PREPARER` can edit/submit/
cancel a draft, and a `UNIT_APPROVER` retains the existing unit-owner actions
except revision. The parent revision response is still unit-owned because the
successor insert copies `source.entity_id`.

The F57 operation keeps the tenant-scoped `APPROVED` and `is_current` claim,
copies `hv_id` and `due_at`, copies cells with tenant predicates, and writes the
`APPROVED` to `DRAFT` event. Its only change is deletion of the old actor-entity
ownership check. The F57 PostgreSQL fixtures retain a distinguishable foreign-
tenant decoy and the hierarchy-version decoy, and the F58 fixture proves both
unit roles are stopped before the operation. The concurrent row-lock proof and
the real `SubmissionApplicationService.detail().materialised` assembly proof
remain green.

The role vocabulary is closed in both shared response schemas and is enforced
again when the Keycloak adapter resolves the TIDE `app_user` row. The database
column has no CHECK constraint, deliberately unchanged because adding one is a
migration in the `packages/db/` danger zone. A later brief should say: “Add a
CHECK constraint for the closed role vocabulary after existing values are
audited and cleaned.”

The three preparers were added as Keycloak users plus `app_user` mappings. The
four existing demo accounts were not converted. The required literal grep was
run across `deploy/`, `tools/`, and `apps/`; the existing role literals remain in
scope and fixture code, while the new role appears in the shared contract,
adapter, action gate, UI label, demo account SQL, and delivery proof.

C2-FIX removed the unreachable assertion and its call. The application module
still selects the development context only outside production; production
selects the Keycloak adapter. The delivery negative stayed green, returning
`401 REQUEST_CONTEXT_INVALID` for development headers.

## Verification

The successful delivery-test run built and exercised the disposable k3d
deployment through ingress. Its F58 witness showed: the approved v1 value
`300000000`; generic `APPROVED -> DRAFT` refused as `ILLEGAL_TRANSITION`; both
unit roles refused revision as `UNAUTHORISED`; parent revision returned v2;
superseded v1 refused as `CONFLICT`; the preparer edited and submitted v2; the
approver reviewed and approved v2; and v1 remained `300000000` while v2 carried
`700000000`. The same run exercised the pre-existing delivery suite and exited
zero. The existing F51 timing diagnostic still prints `UNRELIABLE`; it is not a
failure of the F58 revision leg or of the delivery-test exit verdict.

The local browser walk used the real demo assembly at `http://localhost:8080/`.
It verified the translated `Người lập đơn vị` profile, same-unit scope, the
preparer/approver action split, the mandatory parent revision reason, v2's
unit ownership, and the unchanged v1 figure. The walk is recorded in
`founder docs/UAT.md`.

The delivery test was invoked more than once. The first resource-owning run
was cleaned after Docker's desktop credential helper hung during push. The
second resource-owning attempt stopped before creating a cluster because the
legacy builder could not satisfy the platform cache; its cleanup reported a
registry deletion error, but manual inspection found no cluster or registry.
Two later attempts failed before resource creation because the local Docker
context metadata/buildx setup was unavailable. The final run used a temporary
Docker config and the direct Docker socket, completed successfully, and
cleaned up. Manual `k3d cluster list` and `k3d registry list` checks after the
repeated runs were empty; no founder or round-owned cluster was left behind.
Neither `TIDE_KEEP_CLUSTER=1` nor `TIDE_KEEP_IMAGES=1` was set.

The final required order was completed from this worktree: lint, typecheck, API
tests, web tests; process check; pg-boss query; then disposal. The process check
found no host API process. With only this worktree's PostgreSQL still running,
the pg-boss query returned zero active clients, so there was no stray worker to
consume jobs. `tools/agent/dispose.sh` was run last.

## Rulings

Ruling: direct commit-service transitions keep their existing optional
authorization parameter — because internal non-HTTP fixtures and processors
call that service without a request context while every HTTP application entry
point passes the role — if that boundary is wrong, a future non-HTTP caller
will need an explicit authorization requirement.

Ruling: the role vocabulary is closed at shared and Keycloak contract
boundaries without adding a database CHECK — because existing `app_user` data
must be audited before a migration can safely constrain it — if that is wrong,
the later CHECK brief must include that audit and cleanup first.

Ruling: the generic transition endpoint remains a separate state-only path —
because `APPROVED -> DRAFT` is the dedicated revision operation and must not be
simplified into a state write — if that boundary is wrong, the generic endpoint
would bypass the version/event operation this round is proving.

## what you could not do

- No CI run, production deployment, merge, or push was performed. The user
  explicitly prohibited merge and push, and the disposable delivery test is
  local cluster evidence rather than production evidence.
- No `app_user.role_code` CHECK or migration was added; the gap is reported
  above as required.
- The browser walk was performed against the local Compose demo, not against a
  founder deployment. The deployed server path is covered by the successful
  ingress delivery witness.
- The managed shell's `fnm use 22.18.0` could not create its multishell symlink
  under the sandbox. Every execution instead prepended the installed
  `v22.18.0` Node bin directory and printed `node -v` as `v22.18.0`; no command
  ran on the wrong Node version after that correction.
