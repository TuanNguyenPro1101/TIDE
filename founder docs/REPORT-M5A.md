# M5a implementation report

## Outcome

The M5a implementation is committed on branch `codex/m5a-cross-grain`.
Implementation commit `af145a62330df87a0545063a7ef40c0ed03482c2` contains the
schema, contract, resolver, persistence, response, and fixture changes. The
gates below were rerun against that implementation. Nothing was pushed.

## Scope and rule basis

The change implements the approved nullable `cell_binding.period_grain` from
D72. `NULL` keeps D10's same-grain rolling coordinate; a non-null
`DAY`/`MONTH`/`QUARTER`/`YEAR` value selects the ordered descendants of the
submission period. The work relies on D15's period grain tree, D44's
configuration/data boundary, D72's approved schema shape, D7's snapshot
identity pairing, and root rules #2 (tenant scope), #5 (server recalculation),
and #6 (approved-data immutability). No new table, default, index, dependency,
band axis, period row, or second resolver was added.

## Changes

- Added migration `0032_cell_binding_period_grain.sql`: nullable `TEXT`, a
  four-value CHECK, and a down migration that drops only the column.
- Made `BindingDeclaration.periodGrain` optional author input while making
  persisted `BindingRecord.periodGrain` required and nullable. Omission is
  normalised to `null` at the persistence and materialisation boundaries.
- Carried the field through the shared contract, band expansion, publisher,
  repository read/write mappings, and the materialised response without adding
  an axis.
- Extended one set-based `periodCoordinateCtes` implementation. Its NULL arm
  remains the old same-grain ordinal arm; its non-null arm recursively walks
  the tenant-scoped descendant tree and orders by `start_date, period_id`.
  Approval writes, fact reads, and cell history all use this same resolver.
- Fixed the integration fixture helper so `submission.tv_id` and
  `derivation_snapshot.tv_id` both use the supplied template version, and added
  an assertion for that exact pair. This guards D7's pinned identity rather
  than accidentally testing a hardcoded fixture version.
- Added the real persistence → application service → `SubmissionController`
  materialised-response fixture. It publishes a MONTH band, writes a literal
  January fact for a quarterly submission, calls the real detail path, and
  asserts both the resolved value and `periodGrain: 'MONTH'` in the response.
- Added a cross-grain cell-history fixture with distinct January, February,
  and March facts. It asserts that the B1 history selects January only.
- Refreshed F43 artefacts only for deterministic compiled-SQL and canonical-
  parameter hashes. The unrelated cash-flow `statisticsState` additions and
  pinned-consolidated runtime UUID changes were reverted. The seeded resolver
  baselines name implementation commit
  `af145a62330df87a0545063a7ef40c0ed03482c2`; product-witness artefacts retain
  their generator's historical F43 source constant.

## Fixture wrong-answer rulings

- Q1 literal January–March values reject the old same-grain quarter sequence,
  quarter fact writes, and a resolver that is only changed on one side of the
  read/write seam.
- Q2 literal April–June values reject “first three months of fiscal year”
  logic that would pass Q1 while returning January–March for Q2.
- The Q1 offset-3 refusal rejects a global-month continuation that selects
  April instead of reporting `PERIOD_OFFSET_OUT_OF_RANGE`.
- The foreign child period has a distinct tenant, id, date, and code and sorts
  before the local January period. Removing only the recursive child tenant
  predicate changes the selected coordinate and is caught by the fixture.
- The self-contained read/write fixture writes three independently distinct
  values and reads them through three real `BindingRecord` values. It rejects
  divergent read and approval algorithms and contains no `Record<string,
  unknown>` or `as never` seam cast. It uses a distinct seeded entity and the
  `INPUT`/`forecast` component so the witness has a free submission slot and
  does not sum an unrelated seeded component.
- The cell-history fixture has three distinguishable monthly values. A
  hardcoded NULL `period_grain` in the history request returned all three rows
  and total `15306.000000000`, instead of the January-only value
  `5101.000000000`; the restored query returns one live INPUT/forecast row.
- The submission/snapshot pair assertion rejects a helper that accepts a
  caller-supplied template version but silently stores the old hardcoded
  version in either D7 identity.
- The one-vs-100 binding counter observes exactly one SQL statement for each
  resolution call, rejecting per-binding resolution. Contract and schema
  fixtures reject `WEEK`; the band fixture rejects treating `periodGrain` as a
  fourth axis.

## Rulings

Ruling: carry the root tenant id through recursive descendants — the
single-column `parent_period_id` FK permits a foreign-tenant child to point at
this tenant's period, and the explicit child tenant predicate is therefore
part of the D11/#2 guarantee — the cost if wrong is cross-tenant coordinate
selection.

Ruling: keep `periodGrain` optional on authored declarations but required
nullable on persisted records — omission is valid author input, while every
resolver consumer must receive an explicit `null`/grain — the cost if wrong is
undefined read/write behaviour or unsafe casts at the data seam.

Ruling: refresh F43 only for deterministic SQL/parameter hashes — the request
recordset gains a nullable `period_grain` column, so those hashes change even
when NULL resolutions remain identical — the cost if wrong is either a false
baseline red or acceptance of runtime UUID/statistics churn unrelated to M5a.

Ruling: commit implementation code before recapturing F43 — the seeded resolver
artefacts can then name the exact code revision that produced their SQL and
parameter hashes — the cost if wrong is a baseline with false provenance.

Ruling: use a direct, uniquely named Compose teardown instead of
`tools/agent/dispose.sh` — the correction instruction forbids touching the
primary `tide` project and its `tide_postgres-data` volume, while the generic
script is not scoped to this correction project — the cost is that the final
cleanup receipt must explicitly show the unique project was removed.

## Watched-red evidence

- `M5A_RED_SAME_GRAIN`: FAIL observed. Temporarily forcing non-null requests
  through the old same-grain arm made Q1 resolve quarter ids
  `...0311/...0312/...0313` and Q2 resolve `...0312/...0313/...0314` instead
  of the literal month ids. The explicit NULL monthly +3 and cross-year
  controls remained green. Restored.
- `M5A_RED_CONTAINMENT`: FAIL observed. Temporarily removing descendant
  containment made the Q1 offset-3 path succeed on the next global MONTH
  instead of returning `PERIOD_OFFSET_OUT_OF_RANGE`. Restored.
- `M5A_RED_TENANT`: FAIL observed. Removing only
  `child.tenant_id = parent.tenant_id` admitted the foreign decoy and reached
  `fact_value_period_id_tenant_id_fkey`. Restored.
- `M5A_RED_PERSISTENCE`: FAIL observed. Omitting `period_grain` from
  `insertBindings` made the publish seam receive `{ null }` instead of
  `{ 'MONTH' }`. Restored.
- `M5A_RED_CELL_HISTORY`: FAIL observed. Temporarily hardcoding
  `NULL::text AS period_grain` in the cell-history request made the expected
  January-only result become three rows (January/February/March) with total
  `15306.000000000`. Restored.

## Verification and cleanup

The required gates were rerun after the correction:

- Shared suite: 18 tests passed.
- DB suite: 115 tests passed, including migration rollback/reapply.
- API suite: 86 files / 452 tests passed, including the real
  HTTP-materialisation and cross-grain history fixtures.
- Web suite: 21 files / 130 tests passed.
- Lint: passed, including all negative boundary fixtures.
- Typecheck: passed for all workspace packages.
- Migration check: passed, 32 migrations and the negative symmetry fixtures.
- Cleanup: the correction and finalisation Compose projects were removed with
  their own containers, volumes, and networks. The final direct process check
  reported `no stray processes rooted in .../TIDE`.
- Compose scope: only uniquely named M5a projects used host port `15432`; the
  primary `tide` project and `tide_postgres-data` remained out of scope.
- Browser UAT and delivery test: not run; they are explicitly out of scope for
  M5a.
- Implementation commit: `af145a62330df87a0545063a7ef40c0ed03482c2`. Push was
  not run, as required.

M5A_OUTCOME=PASS
M5A_BASE_SHA=1a4dfd17eae185db98684d7827ead148cc6c3806
M5A_SCHEMA=PASS
M5A_CONTRACT=PASS
M5A_PERSISTENCE_SEAM=PASS
M5A_Q1_MONTHS=PASS
M5A_Q2_MONTHS=PASS
M5A_READ_WRITE_SEAM=PASS
M5A_OFFSET_3_REFUSED=PASS
M5A_SAME_GRAIN_CONTROL=PASS
M5A_TENANT_DECOY=PASS
M5A_STATEMENTS_1=1
M5A_STATEMENTS_100=1
M5A_RED_SAME_GRAIN=PASS
M5A_RED_CONTAINMENT=PASS
M5A_RED_TENANT=PASS
M5A_RED_PERSISTENCE=PASS
M5A_SHARED_SUITE=PASS
M5A_DB_SUITE=PASS
M5A_API_SUITE=PASS
M5A_WEB_SUITE=PASS
M5A_LINT=PASS
M5A_TYPECHECK=PASS
M5A_MIGRATION_CHECK=PASS
M5A_CLEANUP=PASS
M5A_UNPUSHED=YES
