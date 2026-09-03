# F57 Approved Submission Revision Implementation Plan

> **REQUIRED SUB-SKILL:** This plan follows the repository's implementation-plan workflow.

**Goal:** Implement the v4 F57 approved-submission revision flow as a single tenant-scoped repository transaction, expose it through the API, render it in the SPA, and complete the specified D65, real-assembly, concurrency, UAT, and browser evidence.

**Architecture:** Keep the existing submission transition and materialisation seams. Add one dedicated transaction-repository operation that atomically claims the current approved predecessor, inserts the successor, copies its cells, and records the `APPROVED -> DRAFT` event. The application service and controller call that operation; the generic transition endpoint continues to reject the new-version transition. The SPA presents the same transition as a revision action with a mandatory reason and displays the successor's revision date and revision history line.

**Tech Stack:** TypeScript, NestJS, Vite/React, PostgreSQL/Kysely, Vitest, the existing workbook file store, and the existing calc engine. No migration, dependency, package/db schema, fact, resolver, approval, or queue changes.

**Spec:** `founder docs/BRIEF-F57.md` v4.

## Global Constraints

- Work only on `feature/f57-new-version` in `/Users/zik/TIDE-f57-new-version`.
- Preserve the root and package `AGENTS.md` rules, including tenant predicates, i18n, immutable approved data, and the one-operation boundary.
- Use Node `v22.18.0` through `fnm` in every shell.
- Write tests before implementation and watch the contract, real-assembly, D65 product-path, and concurrency negative controls go red.
- Do not add a migration or edit `packages/db/`.
- Produce exactly two logical commits: backend/contract/D65 evidence first, then SPA/i18n/UAT/browser/report evidence. Never merge or push.

## Task 1: Establish failing contract and integration witnesses

**Files:** `packages/shared/src/api-contract.ts`, `packages/shared/test/contract.test.ts`, `apps/api/test/f57.new-version.integration.test.ts`, affected API test fakes.

- Add the revision request/response contract tests, including the mandatory trimmed reason and the changed transition-map requirement.
- Add the real PostgreSQL integration witnesses for row shape, copied metadata/reasons, tenant decoy exclusion, hierarchy-version pinning, unchanged predecessor figures, different successor literals, owner/parent authorization, generic-transition refusal, reissue idempotence, and single-current enforcement.
- Add the real assembly setup around `SubmissionApplicationService.detail().materialised`, a published workbook, the PostgreSQL repository factory, and the real calc engine.
- Add a real row-lock concurrency witness and a negative that distinguishes claim protection from a uniqueness failure.
- Run the focused tests and preserve the expected red result before adding implementation.

## Task 2: Implement the one repository operation and API path

**Files:** `packages/shared/src/submission.ts`, `apps/api/src/submission/types.ts`, `apps/api/src/data/submission.repository.ts`, `apps/api/src/submission/commit.service.ts`, `apps/api/src/submission/application.service.ts`, `apps/api/src/submission/action-authorization.ts`, `apps/api/src/submission/submission.controller.ts`, route tests and fakes.

- Change only the `APPROVED -> DRAFT` transition-map row to require a comment while retaining `versionEffect: NEW_VERSION`.
- Add exactly one transaction-repository method, with the four tenant-scoped statements and no preliminary data-layer read.
- Claim only the current approved predecessor while allowing the real database row lock to serialize callers; reject a lost claim with the domain `CONFLICT` code and reject a non-owner with `UNAUTHORISED`.
- Insert the successor with the complete specified row shape, copied `due_at` and `hv_id`, reset snapshot/submission/lock fields, incremented version, predecessor link, and current flag.
- Copy all cell values and metadata, including adjustment reasons, and record the event on the successor with exactly `APPROVED -> DRAFT`.
- Add the dedicated application/controller endpoint while leaving generic transition refusal intact.
- Filter new-version actions from historical predecessors and preserve the consolidated refresh path's hierarchy pin.
- Run focused tests, then watch the deliberate assembly and D65 product-path negatives fail and restore the implementation.

## Task 3: Convert D65 fixtures and commit the backend

**Files:** `apps/api/test/d65.consolidation.integration.test.ts`, related API tests, `founder docs/REPORT-F57.md` only if backend evidence is complete.

- Replace both raw successor-creation D65 sites with the product revision operation.
- Use an external PostgreSQL row lock for the D65 ordering witness instead of a JavaScript barrier.
- Run focused and full API checks, inspect the diff for forbidden migrations/schema changes and raw successor creation, and create commit 1.

## Task 4: Implement SPA, i18n, and focused UI/API tests

**Files:** `apps/web/src/features/submissions/api.ts`, `apps/web/src/App.tsx`, `apps/web/src/features/submissions/SubmissionDetail.tsx`, `apps/web/src/i18n.ts`, affected web tests.

- Add the typed revision client and wire the action response to select and load the successor.
- Render the revision action only for a current approved owner, require and submit a reason, and show the revision-specific history line when `supersedesId` is present.
- Show the successor creation date beside the inherited due date, with all visible strings translated.
- Add focused API, detail, and app tests for the action, required reason, response refresh, and historical predecessor action suppression.

## Task 5: Run UAT/browser evidence and commit the handoff

**Files:** `founder docs/UAT.md`, `founder docs/REPORT-F57.md`.

- Update the F57 UAT capability and D65 matrix entries without claiming signature or parent-approval UI that remains out of scope.
- Bring up the stack from the isolated worktree, walk the real browser flow with the supplied demo users, and record one capture per step or an explicit `-not-captured` result.
- Run `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`.
- Run the required process and pg-boss checks, write the exact machine-readable report block first with `NOT_RUN` for unreachable evidence, create commit 2, and dispose the isolated Compose project with `tools/agent/dispose.sh`.
