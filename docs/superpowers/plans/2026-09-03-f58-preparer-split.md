# F58 Preparer/Approver Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the D68 preparer/approver action split, move revision authorization to the submission layer, remove the inert C2 guard, add demo preparer identities, and prove the already-shipped revision endpoint through the real ingress.

**Architecture:** Keep `workflow_route.role_code` unread and keep all scope decisions unchanged. A closed shared role schema validates response contracts, the Keycloak request boundary rejects an unknown stored role, and `action-authorization.ts` is the single role-aware action map used by both dedicated revision and generic transition paths. The F57 repository operation retains its tenant/current/approved row-lock claim and all copy/event semantics; only its actor-entity rejection is removed after the submission-layer gate has run.

**Tech Stack:** TypeScript, NestJS, Vite/React, Zod, Kysely/PostgreSQL, Keycloak, Bash, Docker/Kubernetes/k3d, Vitest, and Playwright/in-app browser.

**Spec:** `founder docs/BRIEF-F58.md` v4; role authority `founder docs/ENGINEERING-DECISIONS.md` D68.

## Global Constraints

- Use Node `v22.18.0` through `fnm` in every shell, including background jobs.
- Work only on `feature/f58-preparer-split` in `/Users/zik/TIDE-f58-preparer-split`; never commit to main, merge, or push.
- Do not edit `packages/db/`, add a migration, change `submissionTransitionMap`, read `workflow_route.role_code`, or change the nine scope sites.
- In `createApprovedSubmissionVersion`, delete only the actor-entity rejection; keep tenant predicates, `APPROVED`, `is_current`, `source.entity_id`, `due_at`, cell tenant filtering, event shape, and one atomic operation unchanged.
- Preserve all existing four demo accounts and add one `UNIT_PREPARER` account for each unit.
- All visible web strings use i18n; no real customer/entity names enter shipped source or fixtures outside the established neutral demo tokens.
- Every fixture must have a distinguishable decoy or watched-red failure and must derive expected values independently of the code under test.

---

### Task 1: Write the red role and authorization tests

**Files:**
- Create: `apps/api/test/f58.preparer-split.test.ts`
- Modify: `packages/shared/test/contract.test.ts`
- Modify: `apps/api/test/keycloak-context.test.ts`
- Modify: `apps/api/test/f57.new-version.integration.test.ts` and direct commit-service fixtures only where D68 changes the actor
- Modify: `apps/api/test/app.boot.test.ts` to remove the obsolete inert-guard assertion

**Interfaces:**
- The tests use `roleCodeSchema`, `meResponseSchema`, `administrationUserSchema`, `legalTransitionsForActor`, `isActorAuthorisedForTransition`, `SubmissionCommitService.revise`, and `SubmissionCommitService.approve` as the desired boundaries.
- The revision gate test uses a transaction double whose `createApprovedSubmissionVersion` throws a sentinel error. A unit approver and a preparer must receive `SubmissionCommitError` code `UNAUTHORISED`; seeing the sentinel proves the repository operation was reached and fails the test.

- [ ] **Step 1: Add the failing shared-role assertion.** Assert that `UNIT_APPROVER`, `UNIT_PREPARER`, and `PARENT_APPROVER` parse, while `UNIT_APROVER` fails at the shared contract boundary.
- [ ] **Step 2: Add the failing request-boundary assertion.** Make the Keycloak app-user fixture return `UNIT_APROVER`; assert the middleware returns HTTP 401, calls `next` zero times, and creates no context.
- [ ] **Step 3: Add the failing action-map assertions.** For one current approved unit submission, assert that the unit approver and preparer do not receive `DRAFT`, the parent does receive `DRAFT`, and a superseded approved submission does not. For a submitted/under-review unit submission, assert the preparer has no approve or return target while the approver retains the existing review targets.
- [ ] **Step 4: Add the failing server-gate assertions.** Call both the dedicated revision service path and generic `APPROVED -> DRAFT` transition path as `UNIT_APPROVER` and `UNIT_PREPARER`; assert the domain `UNAUTHORISED` error and the sentinel repository operation is never reached. Add an approval assertion for a preparer on the same unit/submission and a return assertion for the same preparer.
- [ ] **Step 5: Update only F57 tests whose actor semantics changed.** Use a `PARENT_APPROVER` actor for parent-opening-unit revisions and keep the unit approver edit/submit/approve fixtures intact. Do not modify the F57 operation fixture beyond adding the explicit authorization input and changing the actor to the now-authorized parent where required.
- [ ] **Step 6: Run the focused tests with the new tests still against old production code.** Run `eval "$(fnm env)" && fnm use 22.18.0 && node -v && pnpm -F @tide/shared test -- --runInBand` and the focused API test command. Expected result: the new role/action/gate assertions fail for the missing implementation, not due to a test import or fixture setup error.

### Task 2: Implement the shared role contract and API action gate

**Files:**
- Modify: `packages/shared/src/me.ts`
- Modify: `packages/shared/src/administration.ts`
- Modify: `apps/api/src/http/keycloak-context.middleware.ts`
- Modify: `apps/api/src/submission/action-authorization.ts`
- Modify: `apps/api/src/submission/commit.service.ts`
- Modify: `apps/api/src/submission/application.service.ts`
- Modify: `apps/api/src/data/submission.repository.ts:1354`

**Interfaces:**
- Export `roleCodeSchema` and `RoleCode` from `packages/shared/src/me.ts`.
- `SubmissionCommitService.approve` receives a `SubmissionTransitionAuthorization` before evaluating the action map; `.revise` receives it and evaluates the role-only D68 gate before opening the one atomic repository operation.
- `legalTransitionsForActor` remains the source for both UI legal states and server authorization; no route-role lookup is introduced.

- [ ] **Step 1: Implement the smallest shared schema change.** Define `roleCodeSchema = z.enum(['PARENT_APPROVER', 'UNIT_APPROVER', 'UNIT_PREPARER'])`; use it at both current `roleCode` response sites and export its inferred type.
- [ ] **Step 2: Fail closed at authentication.** Parse the app-user role with `roleCodeSchema.safeParse` in `KeycloakContextAdapter.authenticate`; map failure to the existing invalid-authentication error so an unknown database value cannot become a unit user.
- [ ] **Step 3: Implement the owner action split.** Keep the parent foreign-unit review branch and all nine scope sites unchanged. In the owner branch, retain the full map for `PARENT_APPROVER`, remove the new-version transition for `UNIT_APPROVER`, allow only draft/returned preparer work, and return no action map for an unknown role. Add current approved foreign `UNIT` → `DRAFT` only for `PARENT_APPROVER`; historical rows remain filtered.
- [ ] **Step 4: Make the authorization twin consult the action map.** Replace the unconditional owner authorization with `legalTransitionsForActor(...).includes(target)` so both generic transition and dedicated revision use the same D68 gate.
- [ ] **Step 5: Gate approval and revision before data writes.** In the existing approval transaction, call `isActorAuthorisedForTransition` for `APPROVED` before any approval calculation or state mutation. For revision, call the role-only D68 gate in the same submission authorization module before `withTransaction`, so unit roles never reach the one repository operation; the operation's existing tenant/approved/current claim remains the state gate for parent requests. Pass the request role from `SubmissionApplicationService` for approve/revise; keep the generic transition role pass-through.
- [ ] **Step 6: Apply the only authorized F57 data-layer diff.** Delete the `claimed.entity_id !== input.actor.entityId` rejection and no other line in `createApprovedSubmissionVersion`. Verify the claim still contains tenant, approved, and current predicates and the source insert still selects `source.entity_id`.
- [ ] **Step 7: Run focused red tests green.** Run the shared contract, keycloak boundary, action, F57, and submission commit tests. If a failure is caused by a direct commit-service call lacking the new explicit role, update that test call with the role that the fixture already represents; do not weaken the production gate.

### Task 3: Remove C2-FIX without changing production authentication

**Files:**
- Modify: `apps/api/src/http/development-context.middleware.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/test/app.boot.test.ts`
- Modify: `deploy/delivery-test.sh` comments or assertions only where needed to describe the surviving dev-header negative

- [ ] **Step 1: Remove the unreachable assertion function and its call.** Leave the `NODE_ENV === 'production'` Keycloak branch and development fallback selection intact.
- [ ] **Step 2: Remove the obsolete unit test.** Keep the real application route-assembly test and the production Keycloak/dev-header boundary test.
- [ ] **Step 3: Run the API boot and development-context tests.** Confirm the app still assembles and no production code imports or calls `assertDevelopmentContextAllowed`.

### Task 4: Add preparer identities and the visible role label

**Files:**
- Modify: `deploy/keycloak/tide-realm.json`
- Create: `deploy/f58-demo-app-users.sql`
- Modify: `deploy/delivery-test.sh`
- Modify: `tools/demo-up.sh`
- Modify: `tools/demo-reset.sh`
- Modify: `apps/web/src/features/profile/ProfileMenu.tsx`
- Modify: `apps/web/src/i18n.ts`
- Modify: `apps/web/test/profile-menu.test.tsx`

**Interfaces:**
- New logins are `unit-a-preparer-demo`, `unit-b-preparer-demo`, and `unit-c-preparer-demo`, all with the existing demo password and `UNIT_PREPARER` app-user rows mapped to the corresponding unit entities.
- Use app-user IDs `00000000-0000-4000-8000-000000000955`, `00000000-0000-4000-8000-000000000956`, and `00000000-0000-4000-8000-000000000957` and realm subjects `00000000-0000-4000-8000-000000000965`, `00000000-0000-4000-8000-000000000966`, and `00000000-0000-4000-8000-000000000967`, respectively, for units A, B, and C.
- The bootstrap SQL is idempotent for the disposable/demo reset path and does not alter the four existing rows.

- [ ] **Step 1: Add realm users and app-user rows.** Use the six exact IDs above, the three unit entities, the existing realm client role, and `UNIT_PREPARER`. Leave all four existing realm users and app-user rows byte-for-byte unchanged.
- [ ] **Step 2: Execute the same account mapping in delivery and local demo setup.** Run the SQL after the existing database seed and before token verification; update the delivery expected mapping/token loop to six accounts and print the three preparer logins from `demo-up.sh`.
- [ ] **Step 3: Add the translated preparer role label and its visible UI fixture.** Do not expose the raw role code in the profile card.
- [ ] **Step 4: Run the focused web test and grep role literals.** Record every remaining `UNIT_APPROVER`/`PARENT_APPROVER`/`UNIT_PREPARER` occurrence in the final report and confirm none is a stale converted-account instruction.

### Task 5: Add the real ingress revision witness

**Files:**
- Modify: `deploy/delivery-test.sh` immediately after the existing `prove_demo_approval` call

**Interfaces:**
- The witness uses the approved submission created by `prove_demo_approval`, the parent/preparer/approver bearer tokens, and the existing API/JSON helper conventions.
- The witness must prove both server entry points: `POST /api/submissions/:submissionId/revise` reaches `SubmissionCommitService.revise` and its gate; `POST /api/submissions/:submissionId/transition` reaches `SubmissionCommitService.transition` and the same authorization helper.

- [ ] **Step 1: Preserve the approved source identity and original input witnesses from `prove_demo_approval`.** Add only the smallest handoff needed for the new function; do not create a second issuance or alter demo data.
- [ ] **Step 2: Prove parent revision through ingress.** Assert HTTP success, `APPROVED -> DRAFT` event shape, required revision comment, version 2, `supersedesId` equal to v1, and `entityId` equal to the unit source rather than the parent.
- [ ] **Step 3: Prove the unit approver and preparer are refused on the same source.** Assert the domain error/status and that the source remains approved/current; prove this is the gate's refusal, not a database uniqueness/error response.
- [ ] **Step 4: Prove the superseded source and generic transition are refused.** Exercise the generic endpoint against `APPROVED -> DRAFT` and the dedicated endpoint against the now-superseded source; assert the expected domain refusal rather than a successful second version.
- [ ] **Step 5: Complete the unit preparer/approver v2 workflow.** Have the preparer patch and submit a distinguishable figure, the approver review and approve, then read both versions through ingress and assert v1's original figure is unchanged while v2 has the new figure.
- [ ] **Step 6: Run `bash deploy/delivery-test.sh` exactly once with ingress port `18080` and without either keep flag.** If an infrastructure failure requires another run, manually inspect `k3d cluster list` and `k3d registry list` before handback and record ownership/leaks.

### Task 6: Update UAT and perform the browser walk

**Files:**
- Modify: `founder docs/UAT.md`
- Create: `founder docs/evidence/f58-*.png` only for individually captured browser steps, using `-not-captured` names for unavailable captures

- [ ] **Step 1: Update the login table.** Add the three preparer logins without converting any existing account, and describe the unit preparer/approver split.
- [ ] **Step 2: Update every submit/approve step that changed on screen.** State which account prepares, which account approves/returns, and which parent account opens a revision.
- [ ] **Step 3: Start `./tools/demo-up.sh` from this worktree and walk the real browser flow at `http://localhost:8080/`.** Use parent-demo to open the unit revision, unit-a-preparer-demo to edit/submit, and unit-a-demo to review/approve; verify visible actions and profile labels.
- [ ] **Step 4: Capture each UAT step once with a filename matching its contents.** Record the browser result and any not-captured reason in the report.

### Task 7: Final verification, report, commits, and cleanup

**Files:**
- Modify: `founder docs/REPORT-F58.md`
- Modify: only files listed in Tasks 1–6

- [ ] **Step 1: Inspect the final diff.** Confirm no migration, no `packages/db/` change, no `workflow_route.role_code` read, no scope-site edits, and exactly one F57 operation deletion.
- [ ] **Step 2: Run the required final command in order from this worktree.** Run `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`, then the process check, the pg-boss query, and `tools/agent/dispose.sh`.
- [ ] **Step 3: Write the report with the exact v4 machine field list first.** Use only fresh evidence; use `NOT_RUN` for every unreached item; include the role CHECK gap, rulings in the exact `Ruling: <what> — <why> — <cost>` form, the server-entry enumeration, and the literal heading `what you could not do`.
- [ ] **Step 4: Commit logical completed units on the feature branch.** Verify each commit and branch state; never merge, push, or commit to main.
