# BRIEF-M5b — generate and publish one objective-result template

**Version 1.** Implementation round. Target model: **luna**.

## Revision

**v1.** This brief is measured against implementation HEAD
`74193c485b03b1772e76d4ad777db0c75ce218bb` on local `main`. The planning commit
that adds this brief, D73, and the correction to the design is necessarily one
commit later; record its exact SHA before editing.

Read in full: `AGENTS.md`, `MEMORY.md`, `apps/api/AGENTS.md`,
`apps/web/AGENTS.md`, `packages/db/AGENTS.md`, `packages/shared/AGENTS.md`, D72
and D73 in `founder docs/ENGINEERING-DECISIONS.md`, and §§1.1, 2.1, 2.2, 3, 6
and 7 of `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`.

This round has two danger zones despite the old design table: the seed in
`packages/db/` and tenant-scoped reads/targeted issuance in `apps/api/src/data/`.
Review both line by line. There is no migration and no approval-state change.

## Outcome

A `PARENT_APPROVER` can create an ordinary blank template draft in the existing
template screen, choose one entity and one quarter, and generate + publish a
result template from that entity's approved annual objective register. The
generated template has one row per projected `(objective code, measure)` record,
five bands, nine writable cells per row, and real MONTH coordinates inside the
quarter. The existing issuance route can then issue that template to exactly the
chosen entity by carrying an optional `entityId`.

This is the M5 pass path for B4.8: a business owner creates a usable form without
a developer or a hand-authored JSON document. M6 owns the report and delivery
legs, not this round.

## Source facts at the measured HEAD

- `packages/db/src/seed.ts:119-149` declares no result indicator. The objective
  status dimension and its six members already exist at `:152-188` and are
  inserted at `:895-958`.
- The projected source is `record` + `record_value`; `RecordTable` and
  `RecordValueTable` are at `packages/db/src/schema.ts:174-196`.
- Final approval writes that projection at
  `apps/api/src/submission/commit.service.ts:1438-1446`. It is not linked back by
  `submission_id`, so approval must be proved separately from the record query.
- Projection stores the objective/measure tuple in `record.dim_tuple_id` and
  every display field in `record_value` at
  `apps/api/src/data/submission.repository.ts:2100-2161`.
- The tuple-axis contract already exists at
  `packages/shared/src/api-contract.ts:158-162`; M5a added band-level
  `periodGrain` at `:165-180` and persisted it through the resolver.
- `TemplatePublishApplicationService.publish` delegates to `BindingService` at
  `apps/api/src/template-publish/application.service.ts:32-74`. Use that
  publisher; a second publisher is out of scope.
- `issueSubmissionsRequestSchema` has no target at
  `packages/shared/src/period-cycle.ts:66-71`. The repository therefore builds
  every unit plus one consolidated target at
  `apps/api/src/data/issuance.repository.ts:258-277`.
- The existing authoring UI creates a blank draft at
  `apps/web/src/features/templates/TemplateCatalogue.tsx:56-73` and publishes a
  draft at `apps/web/src/features/templates/TemplateEditor.tsx:450-474`.
- The band editor currently drops `periodGrain` and offers no `dimTupleId` axis:
  `TemplateEditor.tsx:41-54,146-189,849-867`.
- Web period headers skip an occupied cell before parsing the submission code
  (`GridWorkspace.tsx:150-160`). Export headers do the reverse and parse
  `2026-Q1` before checking the occupied cell
  (`apps/api/src/export/period-labels.ts:49-59`). A generated quarterly workbook
  can open in the grid but cannot export until this is corrected.

If any citation no longer survives opening the file, stop and report it before
implementing. Do not silently translate a stale brief into code.

## The generated document — fixed shape

One sheet, `OBJECTIVES`, with two heading rows and data beginning at row 3.
Columns are fixed A..R:

| Columns | Content | Binding |
|---|---|---|
| A..I | objective code, owner department, level 1, level 2, level 3, TCT link, measure, detail, target | literal, locked, no binding |
| J..L | result for the three child months | `OBJ_RESULT`, MONTH offsets 0/1/2 |
| M..O | status for the three child months | `OBJ_STATUS`, MONTH offsets 0/1/2 |
| P | milestone | `OBJ_MILESTONE`, same-quarter offset 0 |
| Q | explanation | `OBJ_EXPLANATION`, same-quarter offset 0 |
| R | evidence text | `OBJ_EVIDENCE`, same-quarter offset 0 |

Row 2 (zero-based row 1) contains non-empty literal month labels in J..O from
the three MONTH descendants of the selected quarter. Those occupied cells are
intentional: a `QUARTER` code is not a `YYYY-MM` code, and the template already
knows its three child months.

Exactly five bands:

```text
result:      anchor J3, ROW dimTupleId × N, COLUMN periodOffset [0,1,2], periodGrain MONTH
status:      anchor M3, ROW dimTupleId × N, COLUMN periodOffset [0,1,2], periodGrain MONTH
milestone:   anchor P3, ROW dimTupleId × N
explanation: anchor Q3, ROW dimTupleId × N
evidence:    anchor R3, ROW dimTupleId × N
```

Every band is `WRITE`, `SELF`, `INPUT_ONLY`, `sourceType: 'INPUT'`,
`componentKey: 'value'`, `currencyCode: null`. For N source records the expander
must produce exactly `9 × N` bindings: `3N + 3N + N + N + N`. One objective code
with two measures is two source records, two tuple ids, and two rows.

Do not add formulas. Do not use the empty tuple. Do not rebuild tuples: use each
record's existing `dim_tuple_id`.

## Task 1 — seed the five result indicators

**Files:**
- Modify: `packages/db/src/seed.ts`
- Test: `packages/db/test/seed.test.ts`

Add deterministic `SEED_IDS.indicators` entries and seed:

| code | value_type | dimension |
|---|---|---|
| `OBJ_RESULT` | `TEXT` | NULL |
| `OBJ_STATUS` | `MEMBER` | `objective_status` |
| `OBJ_MILESTONE` | `TEXT` | NULL |
| `OBJ_EXPLANATION` | `TEXT` | NULL |
| `OBJ_EVIDENCE` | `TEXT` | NULL |

All five use `agg_method='NONE'` and `input_mode='INPUT_ONLY'`. Extend the exact
seed test; do not assert only the count. A wrong implementation making status a
TEXT cell must fail, while all four TEXT indicators must still pass their NULL
dimension requirement.

Watched red `M5B_RED_RESULT_INDICATOR`: change only `OBJ_STATUS.dimension_id` to
NULL and show the exact seed assertion fail. Restore before continuing.

## Task 2 — one tenant-scoped source reader

**Files:**
- Create: `apps/api/src/data/objective-result.repository.ts`
- Create or extend integration test under `apps/api/test/`

One repository method consumes `{ tenantId, entityId, quarterPeriodId }` and
returns:

```ts
type ObjectiveResultSource = {
  readonly entity: { readonly entityId: string; readonly code: string; readonly name: string };
  readonly yearPeriodId: string;
  readonly quarter: { readonly periodId: string; readonly code: string };
  readonly months: readonly [
    { readonly periodId: string; readonly code: string; readonly startDate: string },
    { readonly periodId: string; readonly code: string; readonly startDate: string },
    { readonly periodId: string; readonly code: string; readonly startDate: string },
  ];
  readonly indicators: Readonly<Record<
    'OBJ_RESULT' | 'OBJ_STATUS' | 'OBJ_MILESTONE' | 'OBJ_EXPLANATION' | 'OBJ_EVIDENCE',
    string
  >>;
  readonly rows: readonly ObjectiveResultRow[];
};
```

`ObjectiveResultRow` carries `recordId`, the stored `dimTupleId`, objective code,
owner department, level 1/2/3 codes, nullable TCT link, measure code, detail, and
target text. Order by objective code, measure code, then record id.

The reader must prove all of these, using tenant predicates at every table:

1. The requested period is a `QUARTER`, its parent is a `YEAR`, and it has
   exactly three `MONTH` descendants ordered by `start_date, period_id`.
2. The entity belongs to the tenant.
3. At least one `OBJECTIVE_REGISTER` submission for the same entity/year is
   `UNIT` + `APPROVED`. Do not treat projected rows alone as approval proof.
4. Rows come only from the tenant's `objective` collection for that entity/year.
5. Every row has the complete eight stored fields and one objective-measure
   member in its stored tuple. Do not parse `business_key` to recover measure.
6. All five result indicators exist with the Task 1 shapes.

Return domain failures that map through the normal API error path:
`OBJECTIVE_RESULT_PERIOD_INVALID`, `OBJECTIVE_REGISTER_NOT_APPROVED`,
`OBJECTIVE_REGISTER_EMPTY`, and `OBJECTIVE_RESULT_SOURCE_INVALID`.

Fixtures must contain:

- Entity A: two records sharing one objective code but using two distinct
  measures/tuple ids and distinctive detail/target strings.
- Entity B: one record whose values sort before A and are different in every
  static field.
- A foreign tenant: a quarter, entity, collection, and record with distinguishable
  ids and values.
- A DRAFT register with a manually inserted record decoy. It must still be
  refused as `OBJECTIVE_REGISTER_NOT_APPROVED`.
- An APPROVED empty register. It must fail as `OBJECTIVE_REGISTER_EMPTY`, not as
  “not approved”.

Assert the exact A rows and tuple ids, not only `length === 2`. Count statements
around the source read for 1 and 73 rows; the numbers must be equal. No query may
run inside a row loop.

Watched red `M5B_RED_SOURCE_ENTITY`: remove only the record entity predicate;
the A fixture must admit B's decoy and fail. Restore.

Watched red `M5B_RED_SOURCE_APPROVAL`: remove only the approved-submission
predicate; the DRAFT-with-record fixture must fail. Restore.

## Task 3 — pure document generator

**Files:**
- Create: `apps/api/src/objective-results/generator.ts`
- Create: `apps/api/src/objective-results/labels.ts`
- Test: `apps/api/test/objective-result.generator.test.ts`

Build `{ document: PublishWorkbookDocument, rowCount: number }` from
`ObjectiveResultSource`. `rowCount` is counted from the data rows actually
written into the document, not copied from `source.rows.length`. All visible
labels live together in the labels module; do not scatter Vietnamese strings
through the generator.

With the two-row Task 2 witness, assert:

- the exact A..I cell address/value/locked mapping for both rows;
- five bands at J3/M3/P3/Q3/R3;
- each ROW tuple axis is the exact two stored tuple ids in row order;
- only result/status bands carry `periodGrain: 'MONTH'` and COLUMN offsets
  `[0,1,2]`;
- expansion produces 18 bindings and the exact `(cellRef, indicatorId,
  dimTupleId, periodOffset, periodGrain)` mapping;
- J2:L2 and M2:O2 contain the three distinctive month labels;
- no formula and no binding exists in A..I.

A count-only fixture is insufficient: repeating the first tuple produces the
right number of bindings and corrupts every row after the first.

Watched red `M5B_RED_TUPLE_AXIS`: replace every ROW value with the first tuple;
the exact mapping assertion must fail. Restore.

Watched red `M5B_RED_PERIOD_GRAIN`: remove `periodGrain` from the result band;
the exact expansion assertion must fail while the tuple assertion stays green.
Restore.

## Task 4 — generate and publish through the existing publisher

**Files:**
- Create: `apps/api/src/objective-results/application.service.ts`
- Create: `apps/api/src/objective-results/objective-results.controller.ts`
- Create: `apps/api/src/objective-results/objective-results.tokens.ts`
- Modify: `apps/api/src/template-publish/template-publish.module.ts`
- Modify: `apps/api/src/app.module.ts` only if the existing dynamic module cannot
  own the new provider cleanly
- Modify: `packages/shared/src/api-contract.ts` and barrel exports
- Test: API integration plus `apps/api/test/app.boot.test.ts`

Contract:

```text
POST /template-versions/:tvId/objective-result
body: { entityId: uuid, quarterPeriodId: uuid }
response: {
  tvId, status: "PUBLISHED", workbookFileId,
  entityId, yearPeriodId, quarterPeriodId,
  objectiveCount, bindingCount
}
```

The controller parses and delegates. The service calls `assertParentApprover`,
binds repositories to the request tenant, loads Task 2, builds Task 3, and calls
the existing `BindingService.publish` for the supplied DRAFT `tvId`. It must not
write `template`, `template_version`, `cell_binding`, files, or audit rows by a
second implementation.

Before publishing, require `generated.rowCount === source.rows.length`; otherwise
throw `OBJECTIVE_RESULT_ROW_COUNT_MISMATCH`. This is the runtime form of the
spec's no-silent-truncation rule. The exact document fixture still matters: an
implementation can lie about `rowCount`, so the guard alone is not evidence that
all source rows survived.

Use the real database repository, real in-memory file store, and real
`BindingService` in the integration fixture. Assert the version is PUBLISHED,
the stored authored document contains the exact static sentinels, and persisted
bindings equal `9 × N`. A foreign-tenant entity/quarter and a `UNIT_APPROVER`
must be refused. `app.boot.test.ts` must see the route through the real module
graph.

Synchronise two calls on the same DRAFT at the publish seam. Exactly one may
publish; the other must end in the normal not-DRAFT conflict, and the final
database must contain one complete binding set, not zero, two, or a mixture.
Assert the losing call does not report success. Orphan in-memory file ids are
observable in this fixture; if one remains, report it rather than hiding it.

## Task 5 — targeted issuance, old behavior unchanged

**Files:**
- Modify: `packages/shared/src/period-cycle.ts`
- Modify: `apps/api/src/data/issuance.repository.ts`
- Extend: `apps/api/test/issuance.integration.test.ts`

Add optional `entityId` to `issueSubmissionsRequestSchema`.

- Without it, preserve the existing exact fixture: four `UNIT` plus one
  `CONSOLIDATED` for the seeded hierarchy.
- With it, require the entity to belong to the requested tenant and the chosen
  hierarchy version's target set; issue exactly one `UNIT` and no
  `CONSOLIDATED`.
- A foreign-tenant entity and a same-tenant entity outside the hierarchy both
  fail before any submission/event row is written.
- Retry keeps the existing `ALREADY_ISSUED` behavior for that one target.

Do not add a new endpoint or issuance mode. Do not change the old arm while
making the new arm pass.

Watched red `M5B_RED_TARGETED_ISSUANCE`: remove only the target entity filter;
the targeted fixture must return the old multi-entity/consolidated set and fail,
while the no-target control stays green. Restore.

## Task 6 — the existing editor is the human trigger

**Files:**
- Modify: `apps/web/src/features/templates/api.ts`
- Modify: `apps/web/src/features/templates/TemplateEditor.tsx`
- Modify: `apps/web/src/i18n.ts`
- Test: `apps/web/test/templates.test.tsx`

Add one section to the existing DRAFT editor, not a new route or screen. Load the
existing administration response to offer tenant entities and QUARTER periods;
filter periods in the client only for presentation—the server remains the
control. The action sends `{ entityId, quarterPeriodId }` to Task 4. On success,
reload the version through the existing GET and render it read-only as
PUBLISHED.

Also make the existing band editor round-trip generated bands:

- `EditableBand` carries optional `periodGrain` and `bandCandidate` preserves it;
- the band form offers NULL/DAY/MONTH/QUARTER/YEAR;
- `AxisEditor` offers `dimTupleId` and obtains its values from
  `catalogue.dimensionTuples`.

The web fixture uses distinctive entity/quarter labels, clicks the human action,
asserts the exact POST body/path, then asserts the reloaded workbook contains a
distinctive source-row literal. A test that calls only the API helper is not a
proof that a Ban TCKT user can perform the action.

Watched red `M5B_RED_UI_JOIN`: remove the click handler's API call while leaving
the controls visible. The interaction test must fail. Restore.

## Task 7 — quarterly templates export instead of crashing

**Files:**
- Modify: `apps/api/src/export/period-labels.ts`
- Test: `apps/api/test/export.generator.test.ts` or a focused period-label test

Check whether a header cell is occupied before calling
`periodOffsetToYearMonth`. With period code `2026-Q1` and non-empty J2:O2
headers, XLSX and PDF generation must preserve the literal month labels and not
throw. Keep the monthly control with an empty header: `2026-03` must still inject
the derived month label. Moving the parser behind an unconditional early return
would make the quarterly test green and silently remove current cash-flow
headers; the monthly control rejects that answer.

Watched red `M5B_RED_QUARTER_EXPORT`: restore the current parse-before-occupancy
order and show the quarterly export fail on `Invalid period code: 2026-Q1`.
Restore.

## Browser acceptance

Use the real browser and the real API, not component tests alone. Prepare one
approved annual objective-register submission through product HTTP actions,
with one objective code carrying two distinct measures. As a parent approver:

1. Create an ordinary blank template in the existing template catalogue.
2. In its editor, choose the entity and Q1 and run the generator action.
3. Observe the template become PUBLISHED and the two static rows show the two
   distinct measures/details.
4. Issue it with `entityId` and open the resulting single UNIT submission.
5. Observe three month result cells, three status dropdowns, and the three
   quarter-level text cells; confirm no consolidated or neighbour submission was
   issued for this template.

One screenshot per visible step. The HTTP/database receipt proves the exact
issued set; the screenshot proves the business user can operate it. Do not use a
direct service fixture as the browser witness.

## Required gates and handback

Port 5432 is held by unrelated `ptsc-postgres`. Do not stop or reuse it. Use a
unique Compose project and host port 15432 for database tests. Node must be
22.18.0 and pnpm 11.18.0.

Run after the last edit:

```bash
pnpm -F @tide/shared test
pnpm -F @tide/db test
pnpm -F api test
pnpm -F web test
pnpm lint
pnpm typecheck
pnpm migration-check
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Write `founder docs/REPORT-M5B.md` with commits, changed files, every ruling,
literal watched-red failures, exact statement and binding counts, browser
receipts, cleanup, and everything not run. End with exactly this block and no
extra machine keys:

```text
M5B_OUTCOME=PASS|BLOCKED
M5B_BASE_SHA=<planning commit sha>
M5B_RESULT_INDICATORS=PASS|FAIL|NOT_RUN
M5B_SOURCE_READER=PASS|FAIL|NOT_RUN
M5B_SOURCE_STATEMENTS_1=<integer>|NOT_RUN
M5B_SOURCE_STATEMENTS_73=<integer>|NOT_RUN
M5B_DOCUMENT_ROWS=PASS|FAIL|NOT_RUN
M5B_BANDS=5|NOT_RUN
M5B_BINDINGS_2=18|NOT_RUN
M5B_PUBLISH_SEAM=PASS|FAIL|NOT_RUN
M5B_PUBLISH_CONCURRENCY=PASS|FAIL|NOT_RUN
M5B_TARGETED_ISSUANCE=PASS|FAIL|NOT_RUN
M5B_OLD_ISSUANCE_CONTROL=PASS|FAIL|NOT_RUN
M5B_QUARTER_EXPORT=PASS|FAIL|NOT_RUN
M5B_BROWSER=PASS|FAIL|NOT_RUN
M5B_RED_RESULT_INDICATOR=PASS|FAIL|NOT_RUN
M5B_RED_SOURCE_ENTITY=PASS|FAIL|NOT_RUN
M5B_RED_SOURCE_APPROVAL=PASS|FAIL|NOT_RUN
M5B_RED_TUPLE_AXIS=PASS|FAIL|NOT_RUN
M5B_RED_PERIOD_GRAIN=PASS|FAIL|NOT_RUN
M5B_RED_TARGETED_ISSUANCE=PASS|FAIL|NOT_RUN
M5B_RED_UI_JOIN=PASS|FAIL|NOT_RUN
M5B_RED_QUARTER_EXPORT=PASS|FAIL|NOT_RUN
M5B_SHARED_SUITE=PASS|FAIL|NOT_RUN
M5B_DB_SUITE=PASS|FAIL|NOT_RUN
M5B_API_SUITE=PASS|FAIL|NOT_RUN
M5B_WEB_SUITE=PASS|FAIL|NOT_RUN
M5B_LINT=PASS|FAIL|NOT_RUN
M5B_TYPECHECK=PASS|FAIL|NOT_RUN
M5B_MIGRATION_CHECK=PASS|FAIL|NOT_RUN
M5B_CLEANUP=PASS|FAIL|NOT_RUN
M5B_UNPUSHED=YES|NO
```

## Out of scope

- Any migration, new table, column, index, constraint, grant, or dependency.
- `apps/api/src/submission/commit.service.ts` and every approval transition.
- Consolidation, `consolidation_input`, or a generated consolidated result form.
- Automatic issuance inside the generation request. Publish and issue remain
  separately retryable product actions under D73.
- `GET /reports/objectives`, report UI, and `deploy/delivery-test.sh`; M6 owns
  them.
- Supplemental annual-register revisions; M4b currently refuses them.
- Numeric objective results, target parsing, C8/C9, aggregation, and migration of
  the legacy Excel files.
- Real client entity, objective, department, measure, or sheet names in product
  code or fixtures.
- Changes to the generic demo contract or frozen PoC tags.

## Ask first — stop and report

- A second publisher, a write to binding tables outside `BindingService`, or
  generation from anything except the projected objective collection.
- Any behavior change in the no-`entityId` issuance arm.
- More or fewer than five bands, a different 18-column layout, or a result type
  other than the five seeded qualitative indicators.
- Generating from DRAFT/SUBMITTED/UNDER_REVIEW registration data.
- A new endpoint that creates template/template-version rows automatically.
- A new queue, dependency, migration, or approval/state-machine change.

For ordinary ambiguity, write:
`Ruling: <decision> — <evidence> — <cost if wrong>`.

Never merge or push. The founder integrates after independent review.
