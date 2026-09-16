# M6 implementation report

## Outcome

M6 remains **BLOCKED**, not PASS. The report contract, read model, UI, focused
controls, package gates, and integrated-browser acceptance pass after inline
review fixes in `9e2cf49`. Two later correction runs found and fixed a nullable
projection defect (`6d28dde`) and a scoped-issuance fixture defect (`cfb5f6f`).
The final clean-worktree delivery run at `cfb5f6f` stopped before the M6 flow:
MinIO and Keycloak remained `ContainerCreating`, and the cluster recorded a
Docker Hub anonymous-token TLS handshake timeout. Therefore the four delivery
legs are not all proved at the final commit.

The planning/base commit is
`5c99b207d5d91d34ba47c9b835361215a4e16e3c`. Luna's implementation commits are
`1948fd1` and `372cad1`; the inline review commits are `9e2cf49`, `6d28dde`,
and `cfb5f6f`. The branch is
`feature/m6-objective-report` in `/Users/zik/TIDE-m6-objective-report`.
Nothing was merged or pushed.

## Inline review fixes

The review found and fixed seven source/fixture defects:

- the objective screen omitted the required by-entity table and did not show
  link numerator/denominator or pending count in its summary;
- objective counts accepted integers above `Number.MAX_SAFE_INTEGER` despite
  the contract requiring safe non-negative integers;
- the repository filtered active-hierarchy entities through a hard-coded
  `DATE '2026-01-01'` cutoff that was not part of the report contract;
- when two scoped result templates existed for one entity/quarter/scenario,
  the repository chose between their current submissions by UUID rather than
  `created_at`, so a newer DRAFT could be hidden behind an older APPROVED row;
- the delivery fixture did not fail when an M6 leg call was deleted, and its
  register rows used codes absent from the seeded member catalogue.
- the approval projection omitted the nullable `tct_objective_link`
  `record_value` row when the register cell was blank, while the result-source
  reader correctly requires the field row to exist with a NULL value;
- the M6 result issuance request omitted the generated template's scoped Unit A
  `entityId`; the delivery fixture now watches deletion of that exact target.

The new controls failed on the pre-fix source and passed after the changes.
The repository still executes one set-based statement for both one and 73
approved rows.

## Browser acceptance

The integrated Codex browser used viewport `667x817`, `parent-demo`, and
`unit-a-demo`; no Playwright or terminal browser automation was used. QA setup
used only public APIs. The review first captured the two approved parent rows,
then opened a public revision of Unit B's approved result and submitted the
successor, leaving it genuinely `SUBMITTED` for the pending-state witness.

Named transcript captures:

- `M6_REVIEW_CAPTURE_01_PARENT_TWO_ENTITIES` — total `4`, link `4 / 4`, all
  six buckets, and the new by-entity table with Unit A and Unit B;
- `M6_REVIEW_CAPTURE_02_ENTITY_AND_ATTENTION` — two distinguishable entity
  rows and four exact result/status/explanation attention rows;
- `M6_REVIEW_CAPTURE_03_PENDING_BOTH_REASONS` — Unit B `Chưa duyệt` / `Đã nộp`
  and Unit C `Chưa nộp` in the same visible list;
- `M6_REVIEW_CAPTURE_04_UNIT_A_SCOPED` — Unit A total `2`, link `2 / 2`, only
  Unit A rows/attention, and zero pending entities.

These are inline CUA witnesses in the task transcript, not repository files.

## Watched-red evidence

- `M6_RED_THIRD_MONTH=PASS`: offset 2 changed to 0 and the `10 / 20 / 30`
  fixture failed, then passed after restore.
- `M6_RED_TEMPLATE_SCOPE=PASS`: removing the issuance-scope join admitted the
  generic-template decoy, then passed after restore.
- `M6_RED_APPROVAL_STATE=PASS`: removing `state='APPROVED'` admitted the DRAFT
  decoy, then passed after restore.
- `M6_RED_UI_JOIN=PASS`: removing the objective-report API call failed the
  exact route interaction fixture.
- `M6_RED_ENTITY_AGGREGATE=PASS`: removing only `${entityScope}` made the Unit
  A fixture return `['UNIT_A', 'UNIT_B']`; restoring it returned only Unit A.
- Deleting the main `prove_m6_objective_delivery` call made the delivery
  fixture fail with an exact missing-call assertion. The fixture also mutates
  each of the four endpoint/export call fragments and four markers.

## Gates

The complete gates after `9e2cf49`, plus fresh correction gates after
`6d28dde`/`cfb5f6f`:

- `pnpm -F @tide/shared test`: 21/21 passed.
- `pnpm -F api test`: 482/482 passed across 92 files after the nullable-field
  correction; the projection and result-source files also passed 17/17.
- `pnpm -F web test`: 135/135 passed across 21 files; contrast control red.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm route-coverage-check`: 30/30 routes passed.
- `pnpm route-coverage-check:test`: all watched-red fixtures passed.
- `node tools/delivery-test-tests/check-delivery-test.mjs`: passed, including
  M6 leg deletion, scoped-entity deletion, and exact/wrong XLSX literal
  controls.
- `pnpm licence-check`: passed, 306 production packages.
- `pnpm dep-check`: passed.
- `pnpm migration-check`: passed, 34 migrations and one recorded exemption.

## Delivery and cleanup

The review supplied a checksum-verified temporary Helm `v3.21.4` in `/tmp` and
used ingress port `18080`. Each correction verification used a new clean
worktree and ran the delivery script no more than once there.

The run at `6d28dde` passed the existing deployment/security/workflow legs and
emitted the first marker. The objective-result generation request then
succeeded, but its following targeted issuance failed before the second marker
because the fixture omitted `entityId`:

    M6_DELIVERY_REGISTER_PUBLISH=PASS
    [delivery-test] M6 result issuance returned HTTP 422
    ISSUANCE_SCOPE_MISMATCH (entityId=null)

After `cfb5f6f` added the scoped entity and a watched-red guard, the final clean
run stopped earlier at dependency rollout. PostgreSQL became ready, but MinIO
and Keycloak remained `ContainerCreating`; the event stream recorded:

    failed to fetch anonymous token ... TLS handshake timeout
    [delivery-test] FAILED ... rollout status deployment/minio --timeout=180s

The remaining three M6 markers remain `NOT_RUN`; they were not inferred from
local Compose or package tests. Every run removed its Helm release/namespace,
`tide-local` cluster, `tide-registry`, and tagged images after failure. Final
manual k3d listings were empty, no `delivery-6d28dde`/`delivery-cfb5f6f`
images remained, and all three verification worktrees had no stray process.

The original handback said the `tide-m6-objective` Compose stack had been
disposed, but all five containers were still running. The review reused that
QA volume for browser acceptance and disposed it afterward. Host port 5432 and
the unrelated `ptsc-postgres` container were never touched.

M6_OUTCOME=BLOCKED
M6_BASE_SHA=5c99b207d5d91d34ba47c9b835361215a4e16e3c
M6_REPORT_CONTRACT=PASS
M6_REPORT_SOURCE=PASS
M6_REPORT_STATEMENTS_1=1
M6_REPORT_STATEMENTS_73=1
M6_THIRD_MONTH=PASS
M6_TWO_MEASURES=PASS
M6_SIX_STATUSES=PASS
M6_LINK_RATE=PASS
M6_PENDING=PASS
M6_UNIT_SCOPE=PASS
M6_TENANT_SCOPE=PASS
M6_REPORT_UI=PASS
M6_DELIVERY_REGISTER_PUBLISH=PASS
M6_DELIVERY_RESULT_GENERATE=NOT_RUN
M6_DELIVERY_OBJECTIVE_REPORT=NOT_RUN
M6_DELIVERY_TEXT_XLSX=NOT_RUN
M6_BROWSER=PASS
M6_RED_ENTITY_AGGREGATE=PASS
M6_RED_THIRD_MONTH=PASS
M6_RED_TEMPLATE_SCOPE=PASS
M6_RED_APPROVAL_STATE=PASS
M6_RED_UI_JOIN=PASS
M6_SHARED_SUITE=PASS
M6_API_SUITE=PASS
M6_WEB_SUITE=PASS
M6_LINT=PASS
M6_TYPECHECK=PASS
M6_ROUTE_COVERAGE=PASS
M6_DELIVERY=FAIL
M6_LICENCE_CHECK=PASS
M6_DEP_CHECK=PASS
M6_MIGRATION_CHECK=PASS
M6_CLEANUP=PASS
M6_UNPUSHED=YES
