# M5b implementation report

## Outcome

M5b is **PASS** after the corrective round on branch
`codex/m5b-objective-result-generator`. The corrective work closed the two
remaining evidence gaps: generated `rowCount` is now independently derived
from emitted document rows, and generated template versions persist an
immutable entity-plus-quarter issuance scope that the issuance transaction
enforces. CTO inline review additionally closed late attachment: the runtime
role may insert that scope only while the referenced version is still DRAFT.

The planning commit is `7530d1e27ab1aefbd88a9bde4fd104db1743a3b5`.
Luna's final handback commit is
`90a04ec59b7fa54aa85fd3d4ce6aca653e39179b`; CTO inline review follows it
locally. Nothing was pushed.

## Scope and rule basis

The round stayed within the M5b brief, the existing BindingService publisher,
the existing issuance state machine, tenant-scoped repositories,
server-side materialisation, immutable published versions, i18n-only display
text, and the pre-existing no-target issuance contract. D73 now records the
narrow founder-approved exception for the append-only
`template_version_issuance_scope` table and migration `0033`; migration `0034`
adds the DRAFT-only attachment trigger without changing the table shape. No
other core-model boundary was widened.

## Implementation

- `PostgresObjectiveResultRepository` reads the approved annual
  `OBJECTIVE_REGISTER` projection in one set-based statement. Its recursive
  period tree follows tenant-scoped descendants, so an intermediate QUARTER
  node does not hide MONTH rows.
- The source reader requires the exact stored tuple/code relationship and all
  eight stored fields: objective code, owner department, levels 1–3, TCT
  link, detail, and target text. A present-null TCT row is valid; an absent
  TCT row is not. DRAFT and empty approved registers still refuse.
- The generator derives `rowCount` from the actual emitted document rows.
  The workbook remains one OBJECTIVES sheet with two heading rows, literal
  A:I source values, writable J:R cells, and five bands at J3, M3, P3, Q3,
  and R3. Two source rows expand to exactly 18 bindings.
- Publication resolves the exact approved source template version and clones
  its `workflow_route` inside the existing binding publication transaction,
  before target binding writes. It records the exact `entity_id` and source
  quarter `period_id` in the append-only scope table. A second different
  scope for the same published version fails closed; the same scope is
  idempotent.
- Issuance accepts an optional `entityId`. A scoped template rejects a missing
  entity, a different entity, or a different quarter before period/context or
  submission writes. The old no-target path remains the four UNIT rows plus
  one CONSOLIDATED row. The targeted path issues exactly the requested UNIT
  and creates no neighbour or consolidated submission.
- XLSX/PDF export checks occupied quarterly header cells before parsing a
  `YYYY-MM` code. The SPA likewise leaves literal child-month headers intact
  and does not parse quarter-level offset-zero text bindings as months.

## Corrective verification receipts

- The migration test proved the new table is present, tenant-scoped, grants
  `SELECT`/`INSERT` to `tide_app`, and refuses `UPDATE`, `DELETE`, and
  `TRUNCATE` for that runtime role.
- CTO review first observed a watched-red runtime INSERT succeeding against an
  already-PUBLISHED version. Migration `0034` now proves the same role may
  attach scope to a DRAFT version and is refused against a PUBLISHED version.
- The row-count witness used two source rows, removed every cell of the
  second emitted data row from a copy, and observed source rows `2`, truncated
  rows `1`, and generated `rowCount` `2`. This is a behaviour fixture, not a
  constant assertion.
- Scoped issuance negatives for the same published template covered a
  neighbour entity, the same entity in another quarter, and a missing entity.
  Each returned `ISSUANCE_SCOPE_MISMATCH` and left submission and event counts
  unchanged. A pre-existing different scope returned
  `OBJECTIVE_RESULT_SCOPE_CONFLICT` and left the target DRAFT.
- The tenant decoy used a foreign tenant's own template version and scope;
  looking it up through the local tenant returned no scope, while looking it
  up through the foreign tenant returned the foreign row. This exercises the
  tenant predicate rather than relying on an absent decoy.
- The final full API run emitted two intentionally unreferenced readable
  file IDs from the publication race and reported
  `M5B_ORPHAN_FILE_COUNT=2`:

      workbook-a0d83099-03f6-4a0d-888a-49941738ee96
      workbook-34fd22b8-7251-4083-973b-d6095a710075

## Integrated browser and product UAT

The isolated Compose stack was `tide-m5b-final`, with PostgreSQL on host port
15432; the unrelated `ptsc-postgres` on 5432 was not touched.
`demo-up.sh` passed on Node `v22.18.0`, applied migration `0033`, and brought
up the API, web, Keycloak, and MinIO services.

The fresh source workflow was exercised through the product UI. An initially
unapproved source correctly refused generation. A fresh UNIT_A source was
then entered with two distinguishable rows, submitted, and approved in the
UI; the approved source carried pinned snapshot
`01f62f60-e523-40d8-9bf1-a7e91a03f099`.

The parent approver then generated `M5B_FINAL_DRAFT` for UNIT_A and Q1. The
published read-only form showed both source rows. The product HTTP issuance
path then returned:

    {"issued":[{"submissionId":"07d58c9b-dfa7-4e6a-a37a-60b5d57f9d03","entityId":"00000000-0000-4000-8000-000000000102","kind":"UNIT","state":"DRAFT","dueAt":"2026-01-09T11:00:00.000Z"}],"skipped":[]}

The database receipt was:

    07d58c9b-dfa7-4e6a-a37a-60b5d57f9d03 | 00000000-0000-4000-8000-000000000102 | UNIT | DRAFT | 00000000-0000-4000-8000-000000000311 | 00000000-0000-4000-8000-000000000601 | M5B_FINAL_DRAFT

The persisted scope was:

    e88eb9e8-3047-4f2e-bab0-b48e1c44c065 | 00000000-0000-4000-8000-000000000001 | 00000000-0000-4000-8000-000000000102 | 00000000-0000-4000-8000-000000000311

The final counts were `target_units=1`, `neighbour_units=0`, and
`consolidated=0`. The current Codex task is
`01a09ab3-28f7-7561-bde7-73d540a9a420`; its fresh CUA captures are named:

- `M5B_FINAL_CAPTURE_01_BLANK_DRAFT` — ordinary blank draft editor.
- `M5B_FINAL_CAPTURE_02_PUBLISHED_TWO_ROWS` — published read-only form with
  the two source rows.
- `M5B_FINAL_CAPTURE_03_ISSUED_UNIT_J_TO_O` — J:O result/month and status
  columns, with 2026-01/02/03 visible.
- `M5B_FINAL_CAPTURE_04_ISSUED_UNIT_P_TO_R` — P:R milestone, explanation,
  and evidence columns.

The captures were made in the fresh CUA tab for this round. No Playwright
evidence or prior-round screenshots are used for this UAT claim. One earlier
in-app browser tab crashed during a combined selector attempt; it was
abandoned, and the fresh tab completed the workflow and all four named
captures. Browser Use would not close that crashed `data:` tab because of its
URL policy; this did not leave a product process or Compose resource running.

## Watched-red evidence

Every required watched break reddened its discriminating fixture and was
restored:

- `M5B_RED_RESULT_INDICATOR=PASS`: a NULL indicator dimension hit the real
  Postgres constraint.
- `M5B_RED_SOURCE_ENTITY=PASS`: removing only the record entity predicate
  admitted the distinguishable foreign-entity row.
- `M5B_RED_SOURCE_APPROVAL=PASS`: removing only the approved-submission
  predicate admitted the DRAFT-with-record decoy.
- `M5B_RED_TUPLE_AXIS=PASS`: replacing ROW tuple values with the first tuple
  failed the exact second-tuple expectation.
- `M5B_RED_PERIOD_GRAIN=PASS`: removing `periodGrain` broke the exact MONTH
  binding expansion.
- `M5B_RED_TARGETED_ISSUANCE=PASS`: removing only the target filter returned
  the old multi-target result.
- `M5B_RED_UI_JOIN=PASS`: removing the generation click API call failed the
  exact POST interaction assertion.
- `M5B_RED_QUARTER_EXPORT=PASS`: restoring parse-before-occupancy failed the
  occupied 2026-Q1 export control.

The corrective fixtures additionally prove document-derived row counting,
nested MONTH descendants, stored-code equality, present-versus-absent
nullable TCT, route fail-closed behaviour, file orphan accounting, exact
entity-plus-quarter scope, and foreign-tenant non-writes.

## Gates

Fresh final gates:

- `pnpm -F @tide/shared test`: 20 tests passed.
- `pnpm -F @tide/db test`: 6 files, 118 tests passed.
- `pnpm -F api test`: 90 files, 476 tests passed.
- `pnpm -F web test`: 21 files, 133 tests passed.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm migration-check`: passed for 34 migrations.
- API and web production image builds passed through `demo-up.sh`; the
  rebuilt images served the integrated UAT at Luna's final handback commit.
  The CTO inline delta changes only database migration, fixtures and evidence
  documents; its live boundary was rerun through the full DB and API suites.

Not run because they are outside this brief: `licence-check`, `dep-check`,
the k3d `deploy/delivery-test.sh`, and a full top-level `pnpm test`. The
production image build was run against the corrective source before the final
commit; the final report-only edit does not alter those code paths.

## Cleanup and Git

The `tide-m5b-final` and `tide-m5b-inline` Compose projects were disposed with
their scoped volumes, networks, and locally built images. The unrelated
`ptsc-postgres` container on 5432 was left running. The final inline disposal
reported:

    no stray processes rooted in /Users/zik/TIDE-m5b-inline

The accepted work was merged to local `main` by CTO review. No push was
attempted; only the founder pushes.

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
M5B_RED_SCOPE_LATE_ATTACH=PASS
M5B_SHARED_SUITE=PASS
M5B_DB_SUITE=PASS
M5B_API_SUITE=PASS
M5B_WEB_SUITE=PASS
M5B_LINT=PASS
M5B_TYPECHECK=PASS
M5B_MIGRATION_CHECK=PASS
M5B_CLEANUP=PASS
M5B_UNPUSHED=YES
