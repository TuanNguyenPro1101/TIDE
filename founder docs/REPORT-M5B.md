# M5b implementation report

## Outcome

M5b is **PASS** after the corrective round on branch
codex/m5b-objective-result-generator.

The implementation now has a real approved-source route, exact stored-source
validation, recursive quarter-to-month reading, document-derived row counts,
transactional publication, targeted issuance, occupied quarterly headers, and
an integrated-browser witness for the issued UNIT form. No migration, new
dependency, second publisher, automatic issuance, or consolidated result form
was added.

The planning commit was
7530d1e27ab1aefbd88a9bde4fd104db1743a3b5. The final handback commit is
created after this report and is reported from HEAD at handback; nothing is
pushed or merged.

## Scope and rule basis

The round stayed within the version-1 brief, D72/D73, the existing
BindingService publisher, the existing issuance state machine, tenant-scoped
repositories, server-side materialisation, immutable published versions,
i18n-only display text, and the no-target issuance contract. No Ask-first
boundary was crossed.

## Implementation

- PostgresObjectiveResultRepository reads the approved annual
  OBJECTIVE_REGISTER projection in one set-based statement. Its recursive
  period tree follows tenant-scoped descendants, so an intermediate QUARTER
  node does not hide MONTH rows.
- The source reader requires the exact stored tuple/code relationship and all
  eight stored fields: objective code, owner department, levels 1–3, TCT link,
  detail, and target text. A present-null TCT row is valid; an absent TCT row
  is not. DRAFT and empty approved registers still refuse.
- The generator derives rowCount from the actual emitted document rows. The
  fixed workbook remains one OBJECTIVES sheet, two heading rows, literal
  A:I source values, writable J:R cells, and five bands at J3, M3, P3, Q3,
  and R3. Two source rows expand to exactly 18 bindings.
- Publication resolves the exact approved source template version and clones
  its workflow_route inside the existing binding publication transaction,
  before any target binding writes. Missing or conflicting routes fail closed.
  Two calls racing on one DRAFT still produce one published version.
- Issuance accepts an optional entityId; the old no-target path remains the
  four UNIT rows plus one CONSOLIDATED row. The targeted path issues exactly
  the requested UNIT and creates no neighbour or consolidated submission.
- XLSX/PDF export checks occupied quarterly header cells before parsing a
  YYYY-MM code. The SPA likewise leaves literal child-month headers intact
  and does not parse quarter-level offset-zero text bindings as months.

## Verification receipts

The focused and full suites provided these receipts:

- Source statement count: M5B_SOURCE_STATEMENTS_1=1 and
  M5B_SOURCE_STATEMENTS_73=1.
- Generator: two actual document rows, five bands, and 18 bindings.
- Publish race: one success, one TEMPLATE_VERSION_NOT_DRAFT, 18 persisted
  bindings, four generated file IDs, and two unreferenced readable orphan
  file IDs. The final API run emitted:

  M5B_ORPHAN_FILE_IDS=workbook-911e61d5-2563-4983-bf87-58c57d0ea932,workbook-457e6d3d-2f12-458d-ae09-86748229c957

  M5B_ORPHAN_FILE_COUNT=2
- The targeted integration issuance used the real issuance application
  service and produced one UNIT submission. The foreign-tenant entity and
  same-tenant outside-entity negatives left submission and event counts
  unchanged.
- The quarter export control preserved literal headers in both XLSX and PDF;
  the monthly empty-header control still injects the derived label.

## Integrated browser UAT

The isolated Compose stack used project tide-m5b-review and PostgreSQL host
port 15432; the unrelated ptsc-postgres on 5432 was not touched.
demo-up.sh preflight passed on Node v22.18.0, with API, web, Keycloak, and
MinIO healthy.

As the seeded parent approver, the Codex integrated browser:

1. Created an ordinary blank template in the template catalogue.
2. Selected UNIT_A and Q1 in the existing editor.
3. Generated the result document and observed the template reload as
   Đã phát hành · chỉ xem, with the two distinctive static rows and all five
   bands.
4. Issued the published template through the product HTTP endpoint with
   entityId=00000000-0000-4000-8000-000000000102.
5. Opened the resulting UNIT submission and observed the quarter-period grid:
   J:L showed the three literal month headers 2026-01, 2026-02, and
   2026-03 over result cells; M:O showed three status dropdowns; P:R
   showed the quarter-level milestone, explanation, and evidence columns.

The live identifiers were:

- approved source submission:
  2b000ad5-142e-4eb5-8b97-5f83fdc02f25;
- generated target template version:
  3cfe6d90-4591-46e7-b3ab-fd6f9a422f17;
- issued UNIT submission:
  c3b599c2-1c18-41fb-bf34-3eabf0aabe6b.

The database receipt for that target/quarter/scenario was exactly:

    c3b599c2-1c18-41fb-bf34-3eabf0aabe6b  00000000-0000-4000-8000-000000000102  UNIT  DRAFT

There was no CONSOLIDATED row and no neighbour entity row. Three distinct
integrated-browser captures were made for the blank editor, the published
read-only template, and the opened issued form. The wide opened form was
captured at the two horizontal positions needed to show both the J:O
month/status band and P:R quarter-level text band.

One live preparation attempt intentionally omitted the nullable TCT row from
the second source record; the real UI refused it with
Dữ liệu nguồn của sổ mục tiêu không hợp lệ. The isolated demo was reset and
the source was prepared again with both TCT rows present, preserving the
exact-eight-field guard rather than weakening it.

The first browser attempt also exposed the SPA quarter parser defect:
Invalid period code: 2026-Q1. The quarter regression test failed before the
fix, passed after the fix, the web image was rebuilt, and the reloaded browser
opened the submission with no new quarter-parser error.

## Watched-red evidence

Every required watched break reddened its discriminating fixture and was
restored:

- M5B_RED_RESULT_INDICATOR=PASS: a NULL indicator dimension hit the real
  Postgres constraint.
- M5B_RED_SOURCE_ENTITY=PASS: removing only the record entity predicate
  admitted the distinguishable foreign-entity row.
- M5B_RED_SOURCE_APPROVAL=PASS: removing only the approved-submission
  predicate admitted the DRAFT-with-record decoy.
- M5B_RED_TUPLE_AXIS=PASS: replacing ROW tuple values with the first tuple
  failed the exact second-tuple expectation.
- M5B_RED_PERIOD_GRAIN=PASS: removing periodGrain broke the exact MONTH
  binding expansion.
- M5B_RED_TARGETED_ISSUANCE=PASS: removing only the target filter returned
  the old multi-target result.
- M5B_RED_UI_JOIN=PASS: removing the generation click API call failed the
  exact POST interaction assertion.
- M5B_RED_QUARTER_EXPORT=PASS: restoring parse-before-occupancy failed the
  occupied 2026-Q1 export control.

The corrective fixtures also proved document-derived row counting, nested
MONTH descendants, stored-code equality, present-versus-absent nullable TCT,
route fail-closed behavior, file orphan accounting, and foreign-tenant
issuance non-writes.

## Gates

Fresh final gates:

- pnpm -F @tide/shared test: 20 tests passed.
- DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide pnpm -F @tide/db test: 6 files, 115 tests passed.
- DATABASE_URL=postgresql://tide:tide_dev_password@127.0.0.1:15432/tide pnpm -F api test: 90 files, 473 tests passed.
- pnpm -F web test: 21 files, 133 tests passed.
- pnpm lint: passed.
- pnpm typecheck: passed.
- pnpm migration-check: passed.
- API and web production image builds passed; the rebuilt web image was used
  by the integrated browser.

Not run because they are outside this brief: licence-check, dep-check,
the k3d deploy/delivery-test.sh, and a full top-level pnpm test.

## Rulings

- Keep result labels in one API labels module. The cost if wrong is a visible
  mismatch in a published form; centralising them makes the mismatch
  testable.
- Read the projected objective collection and stored tuple axes, not workbook
  coordinates. The cost if wrong is a plausible but semantically incorrect
  measure/objective pairing.
- Require an approved register and distinguishable source rows. Identical
  decoys would not detect a removed tenant/entity predicate.
- Clone the approved source route inside the existing publication transaction.
  A second publisher or a route invented by authoring would change workflow
  semantics outside M5b.
- Preserve the existing no-target issuance arm and add only the explicit
  entity target. The cost of changing the old arm is regression of the
  four-UNIT-plus-CONSOLIDATED contract.
- For a non-month period code, do not invent derived month captions for
  quarter-level offset-zero bindings. The generated workbook already owns its
  child-month literals.

## Cleanup and Git

The custom tide-m5b-review project was disposed with its scoped project name,
including its volumes and built images. The failed duplicate
tide-m5b-objective-result attempt was checked and removed. The stale headed
Playwright daemon and its isolated Chrome helper tree rooted in this worktree
were stopped. The final worktree stray-process check reports only the active
Codex/CUA control-plane processes inherited by the desktop task; no dev
server, pg-boss worker, or product process remains. Those control-plane
processes were left intact because killing them would terminate the current
Codex task. The unrelated ptsc-postgres container was left running. No push
or merge was attempted.

M5B_OUTCOME=PASS
M5B_BASE_SHA=7530d1e27ab1aefbd88a9bde4fd104db1743a3b5
M5B_RESULT_INDICATORS=PASS
M5B_SOURCE_READER=PASS
M5B_SOURCE_STATEMENTS_1=1
M5B_SOURCE_STATEMENTS_73=1
M5B_DOCUMENT_ROWS=PASS
M5B_BANDS=5
M5B_BINDINGS_2=18
M5B_PUBLISH_SEAM=PASS
M5B_PUBLISH_CONCURRENCY=PASS
M5B_TARGETED_ISSUANCE=PASS
M5B_OLD_ISSUANCE_CONTROL=PASS
M5B_QUARTER_EXPORT=PASS
M5B_BROWSER=PASS
M5B_RED_RESULT_INDICATOR=PASS
M5B_RED_SOURCE_ENTITY=PASS
M5B_RED_SOURCE_APPROVAL=PASS
M5B_RED_TUPLE_AXIS=PASS
M5B_RED_PERIOD_GRAIN=PASS
M5B_RED_TARGETED_ISSUANCE=PASS
M5B_RED_UI_JOIN=PASS
M5B_RED_QUARTER_EXPORT=PASS
M5B_SHARED_SUITE=PASS
M5B_DB_SUITE=PASS
M5B_API_SUITE=PASS
M5B_WEB_SUITE=PASS
M5B_LINT=PASS
M5B_TYPECHECK=PASS
M5B_MIGRATION_CHECK=PASS
M5B_CLEANUP=PASS
M5B_UNPUSHED=YES
