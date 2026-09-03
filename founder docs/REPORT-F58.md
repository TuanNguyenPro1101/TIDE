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
F58_ACCOUNTS_ADDED           = unit-a-preparer-demo, unit-b-preparer-demo, unit-c-preparer-demo; defined in packages/db/src/seed.ts and the realm JSON; existing four demo accounts unchanged
F58_ACCOUNTS_IN_SEED         = YES — migrate, seed, and publish:demo now produce all seven demo app_user mappings without a second account-import file or hook
F58_AUTHORIZATION_REQUIRED   = YES — transition() requires SubmissionTransitionAuthorization; the compile-time witness fails for the old optional signature and all direct callers now declare a role
F58_ROLE_STRING_GREP         = rg -n 'UNIT_APPROVER|PARENT_APPROVER' deploy tools apps found existing scope, issuance, report, benchmark, test, action-gate, realm, seed, UI, and delivery sites; no workflow_route.role_code read was added
F58_C2_REMOVED               = YES — assertDevelopmentContextAllowed and its call were removed; production still selects Keycloak
F58_DEV_HEADERS_STILL_RED    = YES — prove_dev_headers_rejected passed through delivery with HTTP 401 REQUEST_CONTEXT_INVALID
F58_DELIVERY_REVISION_LEG    = PASS — full revision sequence passed through ingress on port 18080
F58_DELIVERY_TEST            = PASS — full deploy/delivery-test.sh exited 0 and cleaned its cluster, registry, and images
F58_UAT_UPDATED              = YES
F58_BROWSER_WALK             = PASS — local worktree demo walk covered preparer profile/edit/submit, approver approval, parent v2, preparer v2 edit/submit, and approver v2 approval
F58_LINT                     = PASS
F58_TYPECHECK                = PASS
F58_API_TEST                 = PASS — 75 files, 366 tests
F58_WEB_TEST                 = PASS — 21 files, 128 tests
```

## Implementation

The v5 round made exactly two corrections to the accepted v4 implementation.
D68 remains enforced at the submission action layer: only PARENT_APPROVER can
open a revision, a UNIT_PREPARER can edit/submit/cancel a draft, and a
UNIT_APPROVER retains the existing unit-owner actions except revision. The
parent revision response is still unit-owned because the successor insert
copies source.entity_id.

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

The three preparers were added as Keycloak users plus app_user mappings in the
single database seed path. The four existing demo accounts were not converted.
The deleted deploy/f58-demo-app-users.sql file and its demo-script hooks are
gone, and delivery now relies on migrate, seed, and publish:demo alone. The
required literal grep was run across deploy/, tools/, and apps/; the existing
role literals remain in scope and fixture code, while the new role appears in
the shared contract, adapter, action gate, UI label, seed, realm, and delivery
proof.

The commit-service transition authorization parameter is now required and sits
before the optional comment. Its authorization check is unconditional. Every
direct test caller explicitly supplies its role, and the compile-time F58
witness fails against the former optional signature.

C2-FIX removed the unreachable assertion and its call. The application module
still selects the development context only outside production; production
selects the Keycloak adapter. The delivery negative stayed green, returning
`401 REQUEST_CONTEXT_INVALID` for development headers.

## Verification

The successful v5 delivery-test run built and exercised the disposable k3d
deployment through ingress. Its F58 witness showed: the approved v1 value
`300000000`; generic `APPROVED -> DRAFT` refused as `ILLEGAL_TRANSITION`; both
unit roles refused revision as `UNAUTHORISED`; parent revision returned v2;
superseded v1 refused as `CONFLICT`; the preparer edited and submitted v2; the
approver reviewed and approved v2; and v1 remained `300000000` while v2 carried
`700000000`. The same run exercised the pre-existing delivery suite and exited
zero. The existing F51 timing diagnostic still prints `UNRELIABLE`; it is not a
failure of the F58 revision leg or of the delivery-test exit verdict.

The focused v5 checks also passed: the database seed test suite passed with
three files and 76 tests, and the F58, transition, commit, and administration
API tests passed with four files and 33 tests. The final required suite then
passed with lint, typecheck, 75 API test files and 366 API tests, and 21 web
test files and 128 web tests.

The local browser walk used the real demo assembly at `http://localhost:8080/`.
It verified the translated `Người lập đơn vị` profile, same-unit scope, the
preparer/approver action split, the mandatory parent revision reason, v2's
unit ownership, and the unchanged v1 figure. The walk is recorded in
`founder docs/UAT.md`.

Across the v4 work and this v5 round, the delivery test was invoked more than
once. Earlier attempts were stopped or cleaned after Docker credential-helper,
legacy-builder, and local buildx setup problems. The v5 run used a temporary
Docker config and the direct Docker socket, completed successfully, and
cleaned up. Manual k3d cluster list and k3d registry list checks after the
repeated runs were empty; no founder or round-owned cluster was left behind.
Neither TIDE_KEEP_CLUSTER=1 nor TIDE_KEEP_IMAGES=1 was set.

The final required order was completed from this worktree: lint, typecheck, API
tests, web tests; process check; pg-boss query; then disposal. The process check
found no host API process. With only this worktree's PostgreSQL still running,
the pg-boss query returned zero active clients, so there was no stray worker to
consume jobs. `tools/agent/dispose.sh` was run last.

## Rulings

Ruling: transition authorization is a required commit-service argument before
the optional comment — because an omitted authorization must be a compile-time
failure rather than a runtime path that skips the guard — if that boundary is
wrong, callers need only be reordered while the authorization semantics stay
explicit.

Ruling: demo preparer accounts live in packages/db/src/seed.ts and the duplicate
deploy SQL plus script hooks are removed — because migrate, seed, and
publish:demo must produce the same account set that UAT names — if that
boundary is wrong, the seed contract and delivery bootstrap would need one
reviewed source of truth rather than a second import path.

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
- No second browser walk was run for v5 because neither correction changes the
  rendered UI; the accepted v4 walk was against the local Compose demo, not a
  founder deployment. The deployed server path is covered by the successful
  ingress delivery witness.
- The managed shell's `fnm use 22.18.0` could not create its multishell symlink
  under the sandbox. Every execution instead prepended the installed
  `v22.18.0` Node bin directory and printed `node -v` as `v22.18.0`; no command
  ran on the wrong Node version after that correction.
