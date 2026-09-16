# BRIEF-M6 — objective report and four delivery witnesses

**Version 1.** Implementation round. Target model: **luna**.

## Revision

**v1.** This brief is measured against implementation HEAD
`f06fdbb78bd21cedd280636e5ddcedc6106125bf` on local `main`. The planning
commit that adds this brief, D74, and its prompt will necessarily be one commit
later. Record that exact planning SHA before changing product code.

Read in full: `AGENTS.md`, `MEMORY.md`, `apps/api/AGENTS.md`,
`apps/web/AGENTS.md`, `packages/shared/AGENTS.md`, D69–D74 in
`founder docs/ENGINEERING-DECISIONS.md`, and §§0, 1.1, 2, 5, 6 and 7 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

This round has one line-by-line danger zone despite the old design table:
`apps/api/src/data/objective-report.repository.ts`. The report cannot exist
without a tenant-scoped repository. Do not treat the spec's old "no danger
zone" cell as permission to bypass `AGENTS.md`.

## Outcome

A signed-in user can open the existing Reports area, switch from liquidity to
an objective report, choose an issued quarter, and see:

- all six objective-status counts by entity and for the visible scope;
- total objective-result rows and the TCT-link numerator and percentage;
- every `Không đạt` or `Chưa đánh giá` row with its quarter result and
  explanation;
- entities that have not submitted or have not reached approval.

The API is `GET /reports/objectives`. A unit actor sees only its own row and
own summary; a parent actor sees all active-hierarchy entities or an explicit
single-entity drill-down. The quarter result and status are the third MONTH
binding inside the quarter. The report reads approved data and writes nothing.

The cluster delivery script gains four real ingress witnesses: publish an
objective register, generate and publish an objective-result template, read
the objective report, and preserve one exact qualitative string through input,
approval, XLSX generation, download, and workbook parsing.

## D74 contract rulings

These are fixed for this round; record a different ordinary choice as a
`Ruling:` in the report, but stop for anything that changes a core model or a
danger-zone boundary.

1. The wire query is `periodId + scenarioId + entityId?`, matching the existing
   liquidity report. The design's `period=2026-Q1` is human-readable shorthand;
   the response returns `periodCode`.
2. One objective means one projected `(objective code, measure)` record. One
   code with two measures contributes two rows and two counts.
3. Only current `UNIT` submissions in `APPROVED` state contribute values.
   A generated result template is identified by its tenant-scoped
   `template_version_issuance_scope` row, not by a template code, workbook JSON,
   or the presence of five familiar indicators.
4. `OBJ_RESULT` and `OBJ_STATUS` use the `cell_binding` whose
   `period_grain='MONTH'` and `period_offset=2`. `OBJ_EXPLANATION` uses the same
   `dim_tuple_id` at the quarter coordinate. Never hardcode J:R addresses in
   the repository.
5. A missing or blank approved status is reported as `Chưa đánh giá` without
   mutating the submission. Every approved generated row therefore belongs to
   exactly one of the six buckets.
6. Link coverage is row-grain: non-blank `tct_objective_link` rows divided by
   visible approved result rows. Return numerator, denominator, and a percentage
   rounded to one decimal; use `null` when the denominator is zero.
7. Apply tenant and entity scope before computing rows, status counts, link
   coverage, attention items, or totals. A scoped aggregate is not allowed to
   summarize hidden rows.
8. Pending classification is exact: no current result submission, DRAFT,
   RETURNED, or CANCELLED means `NOT_SUBMITTED`; SUBMITTED, PROCESSING, or
   UNDER_REVIEW means `NOT_APPROVED`; APPROVED is not pending.

## Source facts at the measured HEAD

- The shared liquidity contract is a standalone zod-first file at
  `packages/shared/src/liquidity-report.ts:1-56`, exported from
  `packages/shared/src/index.ts:12`. Its request is exactly
  `periodId/scenarioId/entityId?` at `liquidity-report.ts:7-11`.
- `LiquidityReportController` validates the query and response at
  `apps/api/src/reports/liquidity-report.controller.ts:1-28`; its service
  applies the parent-versus-unit entity scope at
  `liquidity-report.service.ts:18-36`; its repository interface is
  `liquidity-report.types.ts:1-12`.
- `PostgresLiquidityReportRepository.getReport` is one tenant-scoped statement
  followed by response assembly at
  `apps/api/src/data/liquidity-report.repository.ts:42-270`. It scopes report
  entities before totals at `:74-80,127-135`. Copy the module shape, not its
  cash indicators or six-month period window.
- The report module is wired into the real app at
  `apps/api/src/app.module.ts:29,130`. The boot test's actual route list is
  `apps/api/test/app.boot.test.ts:62-91`; the new route must be added there.
- M5b exposes `POST /template-versions/:tvId/objective-result` at
  `apps/api/src/objective-results/objective-results.controller.ts:16-33` and
  wires it through `TemplatePublishModule` at
  `apps/api/src/template-publish/template-publish.module.ts:24-51`.
- The generated result layout uses five tuple-axis bands. Result is
  `periodOffset 0/1/2` at J:L, status is `periodOffset 0/1/2` at M:O, and
  milestone/explanation/evidence are P:R at
  `apps/api/src/objective-results/generator.ts:101-153`. These addresses are a
  delivery witness only; the report query uses binding metadata.
- `TemplatePublishApplicationService.createVersion` copies the authored
  document at `apps/api/src/template-publish/application.service.ts:77-141`,
  while `PostgresBindingRepository.createTemplateVersion` inserts only the
  version row at `apps/api/src/data/binding.repository.ts:134-215`; it does not
  clone `workflow_route`. Publishing the successor retires the prior PUBLISHED
  version at `binding.repository.ts:1252-1262`. Therefore the delivery source
  submission must be issued from seeded v1 before cloned v2 is published.
- Approved qualitative values deliberately do not enter `fact_value`:
  `apps/api/src/submission/commit.service.ts:613-625`. They remain in
  `submission_cell_value.raw_value`, whose table shape is
  `packages/db/src/schema.ts:312-323`; migration
  `0027_submission_cells_editable_only.sql:40-75` freezes those rows outside
  DRAFT/RETURNED.
- The six stored status member codes are `Đạt`, `Chưa đánh giá`,
  `Đang thực hiện`, `Không đạt`, `Chưa thực hiện`, and
  `Đã hoàn thành` at `packages/db/src/seed.ts:919-963`.
- The annual projection already stores `tct_objective_link` as an optional
  `record_value`; absence is represented by no value row at
  `apps/api/src/data/submission.repository.ts:2150-2161`. The objective and
  measure identities are the two members of `record.dim_tuple_id`, as read by
  `apps/api/src/data/objective-result.repository.ts:206-242`.
- The SPA currently has one Reports nav destination at
  `apps/web/src/App.tsx:38-45`, rendering only `LiquidityReport` at `:583-587`.
  The existing report separates hooks from presentation at
  `apps/web/src/features/reports/hooks.ts:1-32` and
  `LiquidityReport.tsx:1-204`; its styles start at
  `apps/web/src/styles.css:491`.
- The browser API wrapper validates the liquidity response and constructs the
  query at `apps/web/src/features/submissions/api.ts:1-39,193-209`.
- `deploy/delivery-test.sh` already proves a generic publish at `:5851-6010`,
  liquidity report scope at `:7004-7081`, and both export formats in the main
  flow at `:8944-8985`. None of those is an objective-register publish,
  objective-result generation, objective report, or an assertion that a TEXT
  value exists inside the downloaded XLSX.
- `tools/route-coverage-check.mjs:72-168` enumerates controller routes and curl
  invocations by method and normalized path. Adding the controller without a
  delivery curl must make `pnpm route-coverage-check` red.

If any citation above no longer survives opening the file, stop and report the
stale claim before implementation. Do not silently translate it.

## Task 1 — contract first

Create `packages/shared/src/objective-report.ts`, export it from
`packages/shared/src/index.ts`, and extend `packages/shared/test/contract.test.ts`.

The schemas and inferred types must express this exact response:

```ts
type ObjectiveStatusCode =
  | 'Đạt'
  | 'Chưa đánh giá'
  | 'Đang thực hiện'
  | 'Không đạt'
  | 'Chưa thực hiện'
  | 'Đã hoàn thành';

type ObjectiveStatusCount = {
  statusCode: ObjectiveStatusCode;
  count: number;
};

type ObjectiveReportSummary = {
  objectiveCount: number;
  linkedObjectiveCount: number;
  linkedPercent: number | null;
  statusCounts: ObjectiveStatusCount[];
};

type ObjectiveReportEntityRow = ObjectiveReportSummary & {
  entityId: string;
  entityCode: string;
  entityName: string;
};

type ObjectiveReportAttentionItem = {
  entityId: string;
  entityCode: string;
  entityName: string;
  objectiveCode: string;
  measure: string;
  statusCode: 'Không đạt' | 'Chưa đánh giá';
  quarterResult: string | null;
  explanation: string | null;
};

type ObjectiveReportPendingEntity = {
  entityId: string;
  entityCode: string;
  entityName: string;
  reason: 'NOT_SUBMITTED' | 'NOT_APPROVED';
  currentState: SubmissionState | null;
};

type ObjectiveReportResponse = {
  periodId: string;
  periodCode: string;
  scenarioId: string;
  summary: ObjectiveReportSummary;
  rows: ObjectiveReportEntityRow[];
  attention: ObjectiveReportAttentionItem[];
  pending: ObjectiveReportPendingEntity[];
};
```

`objectiveReportRequestSchema` is `{ periodId, scenarioId, entityId? }`. Counts
are safe non-negative integers, `linkedPercent` is finite 0–100 or null, entity
and period identifiers use the existing UUID schemas, and the non-status arrays
are allowed to be empty. Every `statusCounts` array has length six and contains
each enum member exactly once; reject missing or duplicate buckets as well as a
seventh status, a negative count, an out-of-range percentage, and an attention
status outside the two allowed values.

Run the shared contract test red before the implementation and green after it.

## Task 2 — one tenant-scoped read model

Create:

- `apps/api/src/reports/objective-report.types.ts`
- `apps/api/src/reports/objective-report.tokens.ts`
- `apps/api/src/reports/objective-report.service.ts`
- `apps/api/src/reports/objective-report.controller.ts`
- `apps/api/src/reports/objective-report.module.ts`
- `apps/api/src/data/objective-report.repository.ts`
- `apps/api/test/objective-report.integration.test.ts`
- `apps/api/test/objective-report.controller.test.ts`

Wire `ObjectiveReportModule.forRoot({ database })` in `apps/api/src/app.module.ts`
and add `GET /reports/objectives` to `apps/api/test/app.boot.test.ts`.

The service follows the liquidity service's exact authorization boundary:
`PARENT_APPROVER` may omit or supply `entityId`; every other signed-in role is
forced to `context.actor.entityId`, and an explicit neighbour id returns
`UNAUTHORISED`. The repository input always includes `tenantId`.

The repository must use one set-based PostgreSQL statement after fixture setup.
It must:

1. validate the requested period is the tenant's QUARTER and obtain its YEAR
   parent and display code;
2. enumerate visible entities from the tenant's active hierarchy, applying an
   optional entity filter before every aggregate;
3. find each entity's current result submission for the exact quarter and
   scenario, recognizing the template through a matching
   `template_version_issuance_scope` row;
4. include values only when that submission is `UNIT + APPROVED + is_current`;
5. enumerate generated rows from `cell_binding`, joining status/result at
   `MONTH + period_offset=2` and explanation by the same `dim_tuple_id`;
6. join that tuple back to the tenant/entity/YEAR `objective` record to obtain
   objective code, measure, and optional TCT link;
7. classify blank status as `Chưa đánh giá`, build all six buckets including
   zeros, then assemble per-entity and visible-scope summaries;
8. return the two attention statuses and exact pending classification from D74.

For every entity row and for the visible-scope summary, `objectiveCount` equals
the sum of its six status counts. The summary counts, objective count and linked
count equal the sums of the returned approved entity rows. Pending entities are
not report rows and do not enter these aggregates.

Do not read workbook JSON, hardcode cell refs, touch `fact_value`, invent a
consolidated submission, or query once per entity/row/status.

### Required discriminating fixtures

Build one coherent two-tenant fixture; do not derive expected results with the
repository under test.

- **Third month:** one row has result values `10 / 20 / 30` and three distinct
  valid statuses. The report must return `30` and the third status. The first,
  average, and sum are `10`, `20`, and `60`, so each wrong reducer is visible.
- **Two measures:** one objective code has two different measure members and
  two tuples. Both rows count. A `DISTINCT objective_code` implementation must
  fail.
- **Six buckets:** at least two statuses are non-zero and the other four are
  present with zero. Include one explicit `Chưa đánh giá` and one blank
  status; both land in that bucket and both appear in attention.
- **Link coverage:** use linked and unlinked rows with a hand-derived exact
  numerator, denominator, and percentage. The missing optional value is no
  `record_value` row, not an empty decoy.
- **Approval decoy:** a DRAFT result submission contains different filled
  values but contributes no counts or attention.
- **Template decoy:** an APPROVED generic template has the same five indicators
  but no issuance-scope row and contributes nothing.
- **Pending:** distinguish no/DRAFT result, SUBMITTED result, and APPROVED
  result. Assert exact `reason` and `currentState`, not only array length.
- **Unit isolation:** Units A and B both hold approved results with different
  statuses, link ratios, results, and explanations. As Unit A, assert rows,
  summary, all six counts, attention, and pending contain no Unit B information.
  A list-only assertion is insufficient because a tenant-wide summary leaks.
- **Tenant isolation:** a foreign tenant owns a valid active hierarchy, scoped
  result version, approved result, and identical status codes but distinct ids
  and values. It must be invisible from the local tenant.
- **Statement budget:** instrument only the repository call after setup. One
  result row and 73 result rows must each execute exactly one statement.

Watched-red controls, each restored before handback:

- remove only the entity predicate before aggregation; the Unit A isolation
  fixture must expose Unit B in at least one summary quantity;
- change `period_offset=2` to `0`; the `10 / 20 / 30` fixture must return `10`
  and fail;
- remove the scope-table join; the generic-template decoy must enter;
- remove `state='APPROVED'`; the DRAFT decoy must enter.

## Task 3 — one objective-report screen in the existing Reports area

Create an objective report component and hook under
`apps/web/src/features/reports/`; add the API function to
`apps/web/src/features/submissions/api.ts`; parse every response through the
shared schema. Add a small report switcher so the existing Reports nav opens
either **Thanh khoản** or **Mục tiêu** without creating a second top-level nav
destination. Liquidity remains the default and its existing tests/behaviour
stay unchanged.

The objective view contains, at minimum:

- a QUARTER selector and refresh action;
- summary cards for objective count, TCT-link fraction/percentage, and pending
  entity count;
- six visible status counts;
- one by-entity table with each entity's six counts and link coverage;
- one attention table listing entity, `(objective code, measure)`, quarter
  result, status, and explanation;
- one pending list distinguishing `Chưa nộp` and `Chưa duyệt`.

All visible text uses i18n keys in `apps/web/src/i18n.ts`. Reuse existing UI
components and report styles; add only the CSS needed for a readable desktop
and narrow layout. Do not calculate authoritative totals in React. The browser
renders the API's scoped summary.

Web fixtures must use two distinguishable entity rows and prove the visible
total is not merely the first row, the two attention statuses show their exact
explanations, zero-count statuses remain visible, pending reasons differ, the
report switch preserves liquidity, and the request contains the selected
quarter/scenario ids. A fixture with one entity cannot prove the group summary.

Watched red: remove the objective-report API call from the switch target. The
web test must fail on the exact missing `GET /reports/objectives` interaction,
not merely on a heading.

## Task 4 — four delivery legs, not neighbouring proxies

Modify `deploy/delivery-test.sh` and
`tools/delivery-test-tests/check-delivery-test.mjs`. Do not add a route
exemption. Keep every ingress request bounded by connect/max time, validate
response bodies, and refresh bearer tokens at existing boundaries.

The four legs share one objective flow but emit four separate markers. First,
while seeded objective-register v1 is still PUBLISHED and still owns its seeded
workflow route, target-issue v1 to Unit A, enter two distinguishable rows, and
approve it through the public API. Only then clone and publish v2 for the first
marker. This ordering is required: the current create-version path copies the
authored document but not `workflow_route`.

1. **`M6_DELIVERY_REGISTER_PUBLISH=PASS`** — through ingress, create a new
   version of the seeded `OBJECTIVE_REGISTER` template from its published
   source, read its authored document, and publish that new DRAFT through
   `POST /template-versions/:tvId/publish`. Assert `PUBLISHED`, 900 bindings and
   the objective-register document identity. A bootstrap `publish:demo` call or
   the generic 120-binding publish is not this leg.
2. **`M6_DELIVERY_RESULT_GENERATE=PASS`** — use the already-approved v1 source,
   create an ordinary blank template DRAFT through `POST /templates`, then call
   `POST /template-versions/:tvId/objective-result`. Assert two result rows,
   18 bindings, persisted Unit-A/Q1 scope, and targeted issuance returning one
   Unit A submission and no consolidated submission.
3. **`M6_DELIVERY_OBJECTIVE_REPORT=PASS`** — enter result/status/explanation
   values, approve the result submission, call `GET /reports/objectives` through
   ingress as parent, and assert the exact objective count, link numerator,
   third-month result/status, and explanation from the two-row fixture. HTTP
   200 or a non-empty array alone is not evidence.
4. **`M6_DELIVERY_TEXT_XLSX=PASS`** — export that same approved result
   submission as XLSX through the queue and ingress, download the file, parse it
   with the repository's existing SheetJS dependency, and assert an exact
   distinctive qualitative literal at its exact emitted cell. File magic,
   byte count, or the JSON before export is a proxy and does not satisfy this
   leg.

Extend the delivery-test fixture so deleting any one leg call fails. Factor the
XLSX content assertion into a delivery-script library function and have the
fixture build a tiny real workbook: the exact expected literal must pass and a
different literal in the same non-trivial `PK` file must fail. A magic-byte-only
replacement would wrongly pass that negative control. Run
`pnpm route-coverage-check` before adding the report curl and observe the new
route red; restore it and require the check green.

Run `deploy/delivery-test.sh` **once** from this worktree after all focused and
package gates pass. Before running, inspect `k3d cluster list` and
`k3d registry list`; the round must not reuse or delete somebody else's
resources. Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`. If the
single run fails, preserve the exact failure, diagnose with focused commands,
and report the delivery result honestly rather than widening the round or
silently rerunning a leaked cluster.

## Task 5 — browser acceptance, report, and cleanup

Because Task 3 changes what users see, use the Codex integrated browser for a
fresh product walk. Do not use Playwright or terminal-driven browser tooling.
Fixture preparation may use the public HTTP API, but the report itself must be
opened through the SPA as `parent-demo`, then as a unit user.

Capture one named witness per state:

- objective report selected with all six status buckets visible;
- parent summary plus two distinguishable entity rows;
- attention rows showing exact result/status/explanation;
- pending entities with both reason labels;
- Unit A view with Unit B absent from rows, attention, pending, and aggregate
  numbers.

Record viewport, account, data setup, exact commit, and capture names in
`founder docs/REPORT-M6.md`. Update the M6 execution record in
`founder docs/UAT.md`; do not present an inline capture as a repository file.

End with `tools/agent/dispose.sh`, then check the worktree for stray processes.
If the delivery test ran more than once despite the rule above, manually list
k3d clusters and registries and report what remained. Do not touch the
unrelated PostgreSQL container already holding host port 5432; use isolated
port 15432 for package/API tests.

## Required gates

Use Node `v22.18.0` and pnpm `11.18.0` in every shell.

```bash
pnpm -F @tide/shared test
pnpm -F api test
pnpm -F web test
pnpm lint
pnpm typecheck
pnpm route-coverage-check
pnpm route-coverage-check:test
node tools/delivery-test-tests/check-delivery-test.mjs
deploy/delivery-test.sh
```

There is no dependency or migration change. Run `pnpm licence-check`,
`pnpm dep-check`, and `pnpm migration-check` as regression guards. Do not call
the round PASS if the single cluster delivery run, integrated-browser walk, or
cleanup is incomplete.

## Allowed files

- new shared objective-report contract and shared contract tests;
- new API objective-report controller/service/module/types/token/repository and
  their tests;
- `apps/api/src/app.module.ts` and `apps/api/test/app.boot.test.ts`;
- objective-report UI/hook, the existing Reports switch seam, API wrapper,
  i18n, focused CSS, and web tests;
- `deploy/delivery-test.sh` and its existing delivery/route coverage tests;
- `founder docs/REPORT-M6.md` and the M6 section of `founder docs/UAT.md`.

## Out of scope

- every migration, schema type, seed row, ERD table, grant, and trigger;
- objective-register projection, objective-result generator, publisher,
  issuance-scope semantics, and workflow-route copying;
- submission state transitions, approval/commit logic, revision, audit chain,
  consolidation, liquidity-report behaviour, and `fact_value` writes;
- a new queue, export format, dependency, top-level package/service, report
  builder, chart library, or second top-level Reports nav item;
- C8/C9 numeric typing, target parsing, scoring, aggregation beyond the fixed
  status counts and link ratio, historical Q1/Q2 migration, attachments, and
  Data Platform integration.

If a defect outside the allowed files blocks a required leg, report it with
evidence and stop. Do not fold a danger-zone repair or state-machine change
into this round.

## Handback

Commit on the isolated feature branch. Never merge, never push. The report ends
with this exact machine block, populated from fresh evidence:

```text
M6_OUTCOME=PASS|BLOCKED
M6_BASE_SHA=<planning commit sha>
M6_REPORT_CONTRACT=PASS|FAIL|NOT_RUN
M6_REPORT_SOURCE=PASS|FAIL|NOT_RUN
M6_REPORT_STATEMENTS_1=<integer|NOT_RUN>
M6_REPORT_STATEMENTS_73=<integer|NOT_RUN>
M6_THIRD_MONTH=PASS|FAIL|NOT_RUN
M6_TWO_MEASURES=PASS|FAIL|NOT_RUN
M6_SIX_STATUSES=PASS|FAIL|NOT_RUN
M6_LINK_RATE=PASS|FAIL|NOT_RUN
M6_PENDING=PASS|FAIL|NOT_RUN
M6_UNIT_SCOPE=PASS|FAIL|NOT_RUN
M6_TENANT_SCOPE=PASS|FAIL|NOT_RUN
M6_REPORT_UI=PASS|FAIL|NOT_RUN
M6_DELIVERY_REGISTER_PUBLISH=PASS|FAIL|NOT_RUN
M6_DELIVERY_RESULT_GENERATE=PASS|FAIL|NOT_RUN
M6_DELIVERY_OBJECTIVE_REPORT=PASS|FAIL|NOT_RUN
M6_DELIVERY_TEXT_XLSX=PASS|FAIL|NOT_RUN
M6_BROWSER=PASS|FAIL|NOT_RUN
M6_RED_ENTITY_AGGREGATE=PASS|FAIL|NOT_RUN
M6_RED_THIRD_MONTH=PASS|FAIL|NOT_RUN
M6_RED_TEMPLATE_SCOPE=PASS|FAIL|NOT_RUN
M6_RED_APPROVAL_STATE=PASS|FAIL|NOT_RUN
M6_RED_UI_JOIN=PASS|FAIL|NOT_RUN
M6_SHARED_SUITE=PASS|FAIL|NOT_RUN
M6_API_SUITE=PASS|FAIL|NOT_RUN
M6_WEB_SUITE=PASS|FAIL|NOT_RUN
M6_LINT=PASS|FAIL|NOT_RUN
M6_TYPECHECK=PASS|FAIL|NOT_RUN
M6_ROUTE_COVERAGE=PASS|FAIL|NOT_RUN
M6_DELIVERY=PASS|FAIL|NOT_RUN
M6_LICENCE_CHECK=PASS|FAIL|NOT_RUN
M6_DEP_CHECK=PASS|FAIL|NOT_RUN
M6_MIGRATION_CHECK=PASS|FAIL|NOT_RUN
M6_CLEANUP=PASS|FAIL|NOT_RUN
M6_UNPUSHED=YES|NO
```
