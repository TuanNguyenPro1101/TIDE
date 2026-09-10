# M4 Objective Register Implementation Plan

> For agentic workers: REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Seed the neutral objective-register vocabulary, publish the 100-row by 8-column register form, expose it through the demo, enforce the three blocking submission rules, and surface the non-blocking TCT-link warning.

**Architecture:** Keep the existing schema and issuance contract unchanged. The register is an ordinary published template: one ROW dimTupleId band axis with 100 copies of the seeded empty tuple crossed with one COLUMN indicatorId axis containing eight register indicators. Submit validation keys on binding.indicatorCode, while the TCT-link detector runs during materialisation and travels through the existing TemplateIssue channel to SubmissionDetail.

**Tech Stack:** TypeScript, NestJS, React/Vite, PostgreSQL/Kysely through the existing seed and repository layers, Zod contracts, Vitest, Bash/Node demo scripts, Node 22.18.0, and the existing binding/materialisation services.

**Spec:** founder docs/BRIEF-M4.md v2; design source founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md sections 1.1, 2, and 4.2

## Global Constraints

- Work only in /Users/zik/TIDE-m4-objective-register on feature/m4-objective-register; never commit to main, merge, or push.
- Read and obey AGENTS.md, packages/db/AGENTS.md, apps/api/AGENTS.md, and apps/web/AGENTS.md.
- Node 22.18.0 must be selected with fnm in every shell before package commands.
- Keep packages/db/src/seed.ts line-reviewable; no migration and no writes to record, record_value, collection, or collection_field.
- Do not change apps/api/src/data/, issuance.repository.ts, the issuance request contract, packages/grid/, packages/calc-engine/, consolidation, or the result-template generator.
- Use neutral seed vocabulary only; no real entity, project, customer, or sheet names under packages/ or apps/.
- Preserve exact demo contracts. Do not replace exact counts with lower bounds.
- Every new product behavior gets a failing test first, the expected failure is captured, then the minimal implementation is added and the same test is rerun green.
- The final report must start with the exact acceptance fields from BRIEF-M4.md, use NOT_RUN for unreached evidence, include every watched-red paste, every Ruling line, and the words “what you could not do”.

## Task 1: Seed the five dimensions

**Files:**

- Modify: packages/db/src/seed.ts, adding explicit SEED_IDS for five dimensions and their members and inserting them in seedDemo.
- Modify: packages/db/test/seed.test.ts, asserting exact dimension codes and exact member counts.
- Include: docs/superpowers/plans/2026-09-10-m4-objective-register.md in this first task commit.

**Interfaces:**

- Produces five tenant-scoped dimensions with neutral codes objective_level_1, objective_level_2, objective_level_3, objective_measure, and objective_status.
- Produces at least three distinguishable members in each dimension, with stable explicit UUIDs in SEED_IDS.
- Leaves the existing clean-database rollback and deterministic seed behavior intact.

- [ ] Step 1: Run the clean seed test before editing.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test -- seed.test.ts

    Expected: the existing seed suite is green, but the new M4 dimension assertions do not exist yet.

- [ ] Step 2: Add the failing assertions first.

    Query dimension joined to dimension_member for the seeded tenant. Assert the exact sorted code list and a literal exact member count map. Do not use greater-than-zero or an aggregate that can hide one missing dimension. Assert every dimension has three or more members and that the five dimension IDs match the corresponding SEED_IDS values.

- [ ] Step 3: Run the focused seed test and capture the expected failure.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test -- seed.test.ts

- [ ] Step 4: Add the seed rows.

    Extend SEED_IDS with dimension and member IDs, insert the five dimension rows under the demo tenant, then insert at least three neutral members per dimension with stable codes and names. Keep the insert inside the existing seed transaction and do not add a migration or alter schema.

- [ ] Step 5: Run the focused and complete database tests.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test -- seed.test.ts
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test

    Expected: the rollback case, deterministic graph, and exact vocabulary assertions all pass.

- [ ] Step 6: Commit the seed vocabulary.

    git add packages/db/src/seed.ts packages/db/test/seed.test.ts docs/superpowers/plans/2026-09-10-m4-objective-register.md
    git commit -m "feat: seed objective register dimensions"

## Task 2: Seed the eight register indicators

**Files:**

- Modify: packages/db/src/seed.ts, inserting eight neutral register indicators after the existing indicators and before template seed rows.
- Modify: packages/db/test/seed.test.ts, asserting value_type, input_mode, agg_method, and the four MEMBER-to-own-dimension pairings.

**Interfaces:**

- Produces eight INPUT_ONLY indicators, each with agg_method NONE.
- The four MEMBER indicators point respectively to objective_level_1, objective_level_2, objective_level_3, and objective_measure.
- The four TEXT indicators have no dimension_id and no vocabulary at materialisation.

- [ ] Step 1: Write the failing pairing assertion.

    Query the eight indicators by code and compare a literal code-to-value_type-to-dimension-code map. Assert that every indicator exists exactly once, that all have INPUT_ONLY and NONE, that each MEMBER indicator has its own expected dimension, and that each TEXT indicator has a null dimension_id.

- [ ] Step 2: Run the focused seed test and capture the expected failure.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test -- seed.test.ts

- [ ] Step 3: Add the eight indicators using the existing seed insert style.

    Use neutral codes that identify the register role rather than a client artefact. Use TEXT for objective code, TCT link, detail, and target; use MEMBER for the three levels and measure. Set unit and sign convention to the existing neutral-compatible values used by non-numeric indicators and do not register components.

- [ ] Step 4: Run green, then break one pairing deliberately.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test -- seed.test.ts

    Temporarily point the level-2 indicator at the level-1 dimension, rerun the focused test, and capture M4_RED_PAIRING. Restore the correct dimension before continuing. The assertion must fail on the pairing, not merely on a missing row.

- [ ] Step 5: Run the complete database suite and commit.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test
    git add packages/db/src/seed.ts packages/db/test/seed.test.ts
    git commit -m "feat: seed objective register indicators"

## Task 3: Publish the 100 by 8 register template

**Files:**

- Modify: packages/db/src/seed.ts, adding explicit template, template_version, and workflow_route rows for the objective register.
- Create: apps/api/src/demo/publish-objective-register.ts, producing one publish document with one band pair.
- Modify: apps/api/src/publish-demo.ts, invoking the objective-register publisher after the existing demo templates.
- Create: apps/api/test/objective-register-publish.integration.test.ts, exercising the real BindingService.materialise path.

**Interfaces:**

- The publisher exports a stable register template/version identifier and a publish function consistent with the existing demo publishers.
- The document has one sheet, 800 materialised binding cells, and exactly one band with two axes: one ROW dimTupleId axis with the empty tuple repeated 100 times and one COLUMN indicatorId axis with the eight register indicator IDs.
- The materialised result is the contract: every cellRef-indicatorCode pair in the literal 100 by 8 matrix exists once, every cell is editable, each MEMBER column has its own dimension members, and TEXT columns have no vocabulary property.

- [ ] Step 1: Read the existing publish, debt-plan, route, band, and materialisation implementations in the worktree. Confirm the seeded template version is required before publishing and that the route exists before issuance.

- [ ] Step 2: Write the failing integration fixture.

    Build or call the objective-register publisher document, pass it through the existing publish/materialise assembly used by template-publish.integration.test.ts, and assert:

    - the literal 100 by 8 cellRef-indicatorCode matrix is exact and has 800 entries;
    - the materialised bindings count is exactly 800;
    - every cell is editable;
    - the level-1, level-2, level-3, and measure columns each equal the members of their own seeded dimension;
    - the four TEXT columns have no own vocabulary property;
    - the band count is exactly 2.

    Do not derive the expected matrix from the publisher document under test.

- [ ] Step 3: Run the fixture and capture its expected failure.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- objective-register-publish.integration.test.ts

- [ ] Step 4: Add the seed template/version/route and implement the one-pair publisher.

    Use the existing publish-demo authoring interface. Keep the empty tuple as the row axis value repeated 100 times, use the eight indicator IDs as the column axis, put neutral labels or blank static values in the sheet, and assign INPUT_ONLY/WRITE declarations through the existing band fields. Do not create 800 authored declarations, change the axis contract, raise Express body size, or add a repeat/rowCount field.

- [ ] Step 5: Run the fixture green and measure the real publish call.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- objective-register-publish.integration.test.ts

    Record wall-clock publish time. If the real call exceeds 30 seconds, stop and report before proceeding.

- [ ] Step 6: Run adjacent publish tests and commit.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- template-publish.integration.test.ts binding-bands.test.ts objective-register-publish.integration.test.ts
    git add packages/db/src/seed.ts apps/api/src/demo/publish-objective-register.ts apps/api/src/publish-demo.ts apps/api/test/objective-register-publish.integration.test.ts
    git commit -m "feat: publish objective register template"

## Task 4: Make the demo issue and open the register

**Files:**

- Modify: tools/demo-preflight.mjs, both isExpectedResetResult and expectedTemplates with exact register-aware checks.
- Modify: tools/demo-reset.sh, reading the register template/version and issuing it once for YEAR 2026.
- Modify: tools/demo-up.sh, issuing and validating the same YEAR register response once.
- Do not modify: apps/api/src/data/issuance.repository.ts or the issuance contract.

**Interfaces:**

- The real YEAR 2026 POST /issuances response is measured before any script change and its exact count and kinds are recorded as M4_ISSUED_KINDS.
- The existing two monthly templates remain issued for both monthly periods; the register is issued exactly once for YEAR 2026.
- Reset/preflight guards use exact expected counts and kinds and fail when the register is absent.

- [ ] Step 1: Start only the worktree-owned PostgreSQL on host port 15432 and bring up the API path required for a manual YEAR issuance. Never stop the unrelated container on 5432.

- [ ] Step 2: Issue the seeded register by hand before changing scripts.

    Use the existing authenticated/dev issuance request shape with the seeded register template version, SEED_IDS.year, PLAN scenario, and DEMO_2026 hierarchy. Capture the complete response verbatim, including the number of issued rows and every kind. If YEAR is refused, stop this task and the round with M4_YEAR_ISSUANCE=REFUSED and the exact error; leave the published template deliverable and report the decision point.

- [ ] Step 3: Extend demo-reset and demo-up around the measured shape.

    Add the register template version to the seed contract, add one YEAR request, validate the measured exact rows and state DRAFT, and include the register rows in the reset contract. Keep the monthly loops unchanged except for the exact expected total increase. Do not use a lower bound or issue the register per month.

- [ ] Step 4: Extend demo-preflight's reset contract and template set.

    Require the register template in the seeded reset result, require its exact YEAR row set, and preserve the existing exact monthly template/period checks. A reset with no register must go red.

- [ ] Step 5: Run demo-up end to end and paste all PASS preflight lines.

    eval "$(fnm env)" && fnm use 22.18.0 && ./tools/demo-up.sh

- [ ] Step 6: Walk the success path manually in the browser.

    Open the register submission left by demo-up, select a level-1 cell, and record that a dropdown contains the seeded level-1 members. If the browser cannot be reached, mark M4_DEMO_WALKED as -not-walked with the reason; never infer browser usability from a publish test.

- [ ] Step 7: Tear down the worktree-owned demo and commit the exact guard changes.

    ./tools/demo-down.sh
    git add tools/demo-preflight.mjs tools/demo-reset.sh tools/demo-up.sh
    git commit -m "feat: issue objective register in demo"

## Task 5: Add the three blocking submit validators

**Files:**

- Modify: apps/api/src/submission/commit.service.ts, copying the existing calculatedValue/assertMemberValues access pattern.
- Modify: apps/api/src/http/api-errors.ts, mapping the three new commit failure codes to 422 and their message keys.
- Modify: packages/shared/src/submission.ts, extending submissionFailureCodes.
- Modify: apps/web/src/i18n.ts, adding three submission.error keys and three detail.submitFailure keys.
- Create: apps/api/test/m4-registration-validation.integration.test.ts, using patchDraftCells then submit through the real service path.

**Interfaces:**

- REGISTRATION_ROW_INCOMPLETE, OBJECTIVE_CODE_DUPLICATE, and OBJECTIVE_CODE_MALFORMED are shared failure codes with 422 HTTP definitions.
- A wholly blank row is accepted; a partial row is refused at submit, including a row with no code but another required field present.
- The TCT link may be blank and does not participate in completeness.
- Messages render with the exact supplied parameters and never expose an unresolved placeholder.

- [ ] Step 1: Write the real submit-path cases first.

    Use a published register fixture and the same patchDraftCells/submit setup as m1b-member-values.integration.test.ts. Add one control with one filled row plus one wholly blank row, seven omission cases (code, each level 1/2/3, measure, detail, target), the no-code partial row, two rows with the same code, and one malformed code. Assert the control submits and each refusal rejects at submit with the exact code.

- [ ] Step 2: Run the focused file and capture the expected failures.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- m4-registration-validation.integration.test.ts

    The blank-row control should pass before the validator exists. The refusal cases must fail for the missing implementation, not because the fixture cannot reach submit.

- [ ] Step 3: Implement the minimal validators in recalculateSubmission.

    Read each register row by binding.indicatorCode. Treat a row as empty only when every required field and the optional TCT link are blank. Treat it as incomplete when any required field is present and any required field is absent. Collect objective codes for duplicate detection, then validate every nonblank code against the neutral [level]-[unit]-[nn] shape. Throw SubmissionCommitError with a cellRef or row witness matching the existing params style.

- [ ] Step 4: Add shared error codes, HTTP definitions, and all six i18n entries.

    Keep the first three keys under submission.error.camelCase and the second three under detail.submitFailure.CODE. Render each with the actual error params from the test and record the Vietnamese result in the report.

- [ ] Step 5: Run green and break each validator deliberately.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- m4-registration-validation.integration.test.ts

    Temporarily disable each rule separately and capture M4_RED_INCOMPLETE, M4_RED_DUPLICATE, and M4_RED_MALFORMED. Restore each rule after its red witness and rerun green.

- [ ] Step 6: Run the API submit suite and commit.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- submission.commit.integration.test.ts m1b-member-values.integration.test.ts m4-registration-validation.integration.test.ts
    git add apps/api/src/submission/commit.service.ts apps/api/src/http/api-errors.ts packages/shared/src/submission.ts apps/web/src/i18n.ts apps/api/test/m4-registration-validation.integration.test.ts
    git commit -m "feat: validate objective register submissions"

## Task 6: Detect and render the non-blocking TCT-link warning

**Files:**

- Modify: apps/api/src/binding/binding.service.ts, emitting one WARNING TemplateIssue per filled row with a blank TCT-link indicator.
- Modify: apps/web/src/features/submissions/SubmissionDetail.tsx, rendering detail.issues using the existing localised issue shape.
- Modify: apps/web/src/i18n.ts, adding issue title/count/severity and the OBJECTIVE_TCT_LINK_MISSING message keys.
- Create or modify: apps/api/test/objective-register-issues.integration.test.ts, proving one linked plus one unlinked filled row yields exactly one warning and a blank row yields none.
- Create or modify: apps/web/test/submission-detail.test.tsx, proving the warning is visible in the detail screen.
- Create: founder docs/REPORT-M4.md, with the exact acceptance block first, rulings second, and “what you could not do” last.

**Interfaces:**

- The detector returns code OBJECTIVE_TCT_LINK_MISSING, severity WARNING, the unlinked cell location, and an i18n message key.
- The warning does not block submit or approval. Deliberately changing severity to ERROR makes the submit fixture red, proving the severity is meaningful.
- The SPA renders the issue from GetSubmissionResponse.issues with no hardcoded visible string.

- [ ] Step 1: Write the failing API warning fixture.

    Materialise a register containing two filled rows, one with a TCT-link value and one with it blank, plus at least one completely blank row. Assert exactly one issue, exact code, WARNING severity, and the unlinked row cell location; assert no issue for the blank row.

- [ ] Step 2: Run the API warning file and capture the expected failure.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- objective-register-issues.integration.test.ts

- [ ] Step 3: Implement the detector beside the existing materialisation issues.

    Use binding.indicatorCode to group the row cells, identify a filled row from the required register indicators, and emit only when the TCT-link indicator is blank. Keep the issue in the materialisation result so reloads reproduce it. Confirm the existing submit/approval fixture remains green with the warning present.

- [ ] Step 4: Write the failing web case, then render the issue.

    Render a GetSubmissionResponse with one warning issue through SubmissionDetail and assert the user-visible warning text and severity label. Follow TemplateEditor’s issue rendering pattern and use only i18n keys.

- [ ] Step 5: Run both tests green and break severity deliberately.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test -- objective-register-issues.integration.test.ts
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F web test -- submission-detail.test.tsx

    Temporarily change the emitted severity to ERROR and prove the submit case goes red; capture M4_RED_SEVERITY. Restore WARNING and rerun both tests.

- [ ] Step 6: Run the full required verification and prepare the report.

    eval "$(fnm env)" && fnm use 22.18.0 && pnpm lint
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm typecheck
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F @tide/db test
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F api test
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm -F web test
    eval "$(fnm env)" && fnm use 22.18.0 && pnpm migration-check

    Write founder docs/REPORT-M4.md with this field order:

    M4_OUTCOME
    M4_TYPECHECK
    M4_LINT
    M4_DB_SUITE
    M4_API_SUITE
    M4_WEB_SUITE
    M4_MIGRATION_CHECK
    M4_BINDING_COUNT
    M4_BAND_COUNT
    M4_PUBLISH_SECONDS
    M4_YEAR_ISSUANCE
    M4_ISSUED_KINDS
    M4_DEMO_PREFLIGHT
    M4_DEMO_WALKED
    M4_RED_PAIRING
    M4_RED_INCOMPLETE
    M4_RED_DUPLICATE
    M4_RED_MALFORMED
    M4_RED_SEVERITY
    M4_I18N_RENDERED
    M4_UNPUSHED

    Use BLOCKED or FAIL if any required leg was not completed. Record the initial count of 3 and the final git rev-list --count origin/main..HEAD separately if needed; the acceptance field must contain the final measured count.

- [ ] Step 7: Commit the warning, renderer, and report.

    git add apps/api/src/binding/binding.service.ts apps/web/src/features/submissions/SubmissionDetail.tsx apps/web/src/i18n.ts apps/api/test/objective-register-issues.integration.test.ts apps/web/test/submission-detail.test.tsx 'founder docs/REPORT-M4.md'
    git commit -m "feat: warn on unlinked objective register rows"

## Final handoff and cleanup

- [ ] Run the final checks from this worktree in the required order: lint, typecheck, database tests, API tests, web tests, migration-check, tools/agent/dispose.sh, then tools/agent/stray-processes.sh "$PWD" without a pipe.
- [ ] Confirm PostgreSQL/Compose resources created by this worktree are gone and do not stop unrelated resources.
- [ ] Check git status and diff against the branch base. Only the six M4 commits and the required plan/report files may remain.
- [ ] Report the six commit SHAs, the exact acceptance block, all watched-red output, the measured issuance response, the browser walk result, the rule IDs relied upon, every Ruling, and “what you could not do”.
