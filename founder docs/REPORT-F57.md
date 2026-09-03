```text
F57_VERDICT                   = PASS
F57_MIGRATION_ADDED           = NO
F57_DATA_LAYER_OPS_ADDED      = createApprovedSubmissionVersion
F57_TENANT_PREDICATES         = claim UPDATE WHERE tenant_id; successor source SELECT WHERE source.tenant_id; cell-copy SELECT WHERE cell.tenant_id; event INSERT tenant_id=this.tenantId; all four confirmed scoped
F57_FOREIGN_TENANT_DECOY_RED  = YES
F57_V2_ROW_SHAPE              = YES
F57_CHAIN_CONTINUITY          = YES
F57_DUE_AT_PRESERVED          = YES
F57_HV_ID_PRESERVED           = YES
F57_HV_DECOY_DIFFERED         = YES
F57_V1_FIGURES_UNCHANGED      = YES
F57_MEASURED_VIA              = SubmissionApplicationService.detail().materialised
F57_REAL_ASSEMBLY             = YES
F57_ASSEMBLY_BREAK_RED        = YES
F57_V2_WITNESSES_DIFFER       = YES
F57_SINGLE_CURRENT_VERSION    = YES
F57_CONCURRENCY_HELD_BY       = external PostgreSQL transaction SELECT ... FOR UPDATE on the predecessor row; both product claims observed waiting on UPDATE submission
F57_CONCURRENCY_LOSER_CODE    = CONFLICT
F57_CONCURRENCY_NEGATIVE_RED  = YES
F57_SUPERSEDED_OFFERS_NOTHING = YES
F57_SERVER_ENTRIES_ENUMERATED = GET /submissions/:submissionId (detail legalNextStates); POST /submissions/:submissionId/revise; POST /submissions/:submissionId/transition
F57_EVENT_SHAPE               = APPROVED -> DRAFT, rendered as a revision line
F57_REVISION_REASON_RECORDED  = YES
F57_REVISION_DATE_VISIBLE     = YES
F57_PARENT_REFUSED            = YES
F57_CONSOLIDATED_V2_NO_PINS   = YES
F57_CONSOLIDATED_V2_REFRESH   = READY
F57_D65_PINS_SURVIVE          = YES
F57_GENERIC_ENDPOINT_REFUSES  = YES
F57_REISSUE_SKIPS             = YES
F57_D65_SITES_CONVERTED       = apps/api/test/d65.consolidation.integration.test.ts:312-316 and :427-431
F57_D65_PRODUCT_PATH_NEGATIVE_RED = YES
F57_CELL_COPY_WITNESSES       = 2 cells: B7=250000000 (updated_by f57-input-owner, updated_at 2026-01-30T08:00:00.000Z, reason NULL); B32=600000000 (updated_by f57-adjustment-owner, updated_at 2026-01-30T08:01:00.000Z, reason F57 adjustment fixture reason.)
F57_CELL_EDIT_ISOLATED        = YES
F57_UAT_UPDATED               = YES
F57_BROWSER_WALK              = PASS
F57_LINT                      = PASS
F57_TYPECHECK                 = PASS
F57_API_TEST                  = PASS
F57_WEB_TEST                  = PASS
```

## Outcome

F57 is implemented on `feature/f57-new-version` in two commits. The first
commit contains the contract, repository operation, service, controller and
API/D65 fixtures. The second contains the SPA, i18n, UAT record, browser
evidence and this report. No migration was added, and no package or service
outside the authorised scope was changed.

`createApprovedSubmissionVersion` is the only new data-layer operation. Its
single transaction performs exactly four statements: the tenant/state/current
claim, the successor insert, the tenant-scoped cell copy, and the event insert.
The successor copies `due_at` and `hv_id`, resets the mutable workflow fields,
sets `version_no = predecessor + 1`, points `supersedes_id` at v1, and becomes
the only current version. The event is explicitly `APPROVED -> DRAFT`; it does
not participate in issuance's `NULL -> DRAFT` issued-at event.

## Backend and data proof

The main fixture is
[`f57.new-version.integration.test.ts`](../apps/api/test/f57.new-version.integration.test.ts).
It uses the real PostgreSQL repository factory, a published `DEMO_WORKBOOK`,
and the real calc engine through
`SubmissionApplicationService.detail().materialised`. Its two distinct copied
cell witnesses are B7 = 250,000,000 and B32 = 600,000,000, with different
authors, timestamps and adjustment-reason state. The successor-only edit
changes B7 to 777,000,000; B32 remains 600,000,000 and retains its original
metadata. The predecessor remains approved, non-current, and unchanged.

The foreign-tenant decoy is deliberately distinguishable (`C7 = 999999999`)
and is attached to the same predecessor and workbook coordinate namespace. The
current primary key does not permit a second tenant row at the exact B7 key, so
the decoy uses the adjacent legitimate C7 coordinate; removing the cell-copy
tenant predicate copies it and turns the test red. This proves the authorised
copy cannot cross the tenant boundary without proposing a schema change that
the brief forbids.

The real assembly control temporarily removed the `materialised.inputs` path;
the witness then failed on the expected receipts and adjustment values. The
concurrency control held the predecessor with an external PostgreSQL
`SELECT ... FOR UPDATE`, observed both product claims waiting on the real
`UPDATE submission`, released the lock, and obtained one success plus one
domain `CONFLICT`. Removing the claim's state/current predicates made the loser
surface PostgreSQL uniqueness error `23505`, so the negative was testing the
claim rather than merely the unique constraint.

The server route inventory is the detail route, the dedicated revise route,
and the generic transition route. A superseded v1 has no legal next states and
the dedicated route returns 409; the generic transition route also refuses it.
Parent review of the unit remains allowed while parent revision is refused.
The consolidated fixture preserves the old hierarchy pin and its existing
`consolidation_input` rows, creates v2 without pins, and refreshes v2 from its
copied old `hv_id`; an active hierarchy with different edges is excluded. The
two D65 raw successor sites are now product-path revisions, and both selected
D65 product paths fail when the product operation is disabled. Re-issuance
skips the live successor through the existing conflict path.

## Browser walk

The browser walk used the worktree's own stack at 1280×720, the March 2026
`CASHFLOW_DEMO` predecessor, and `unit-c-demo`. It submitted, received and
approved v1, opened a revision with a mandatory reason, edited B7, submitted
with the required minimum-cash explanation, received and approved v2, checked
the revision history, and reopened v1 to verify read-only original figures.

Evidence is recorded one capture per state in
[`founder docs/UAT.md`](UAT.md):

- [`f57-revision-modal.jpg`](f57-screenshots/f57-revision-modal.jpg) and
  [`f57-revision-reason-required.jpg`](f57-screenshots/f57-revision-reason-required.jpg)
  show the modal and the empty-reason guard.
- [`f57-v2-approved.jpg`](f57-screenshots/f57-v2-approved.jpg) shows the
  approved successor, inherited due date, revision date and revision notice.
- [`f57-v2-value.jpg`](f57-screenshots/f57-v2-value.jpg) shows B7 = 500,000,000
  and the calculated B12 value.
- [`f57-revision-history.jpg`](f57-screenshots/f57-revision-history.jpg) shows
  the revision event and reason.
- [`f57-v1-original.jpg`](f57-screenshots/f57-v1-original.jpg) shows the
  preserved original predecessor.

## Rulings

Ruling: APPROVED -> DRAFT uses a dedicated revision endpoint — the generic map
already has the transition but generic transition must remain state-only and
issuance reserves NULL -> DRAFT — a future caller must use the dedicated route.

Ruling: v2 preserves `due_at` and shows `created_at` as the revision date — due
is a fact of the original obligation and past-period overdue is deliberate — if
wrong, reopened work remains overdue by design.

Ruling: March was the browser predecessor — January seed data lacks
`CASH_LOAN_PRINCIPAL`, so live approval correctly stops at B21 — using January
would conflate a seed limitation with F57 and cost a false browser verdict.

Ruling: parent review remains read-only for unit revisions — ownership is the
current authorisation boundary — a later role-model decision could widen it.

Ruling: the F57 foreign decoy uses C7 on the same predecessor because the table
primary key forbids a second tenant row at B7 — dropping the predicate still
copies a distinguishable decoy and reds — a schema-level same-cell cross-tenant
witness would require a separate schema decision, out of scope.

## what you could not do

- I could not complete a new approval against the seeded January predecessor:
  its missing `CASH_LOAN_PRINCIPAL` fact correctly produced `VALUE_INVALID` at
  `Dòng tiền!B21`. I reset the worktree stack and completed the source-backed
  browser walk against March instead.
- I did not run CI or the delivery test. The user prohibited push and merge, and
  no remote delivery proof was available in this round.
- I did not perform a browser parent login for F57. The parent refusal is
  proven by the real API integration fixture; the browser walk is the
  owner-scoped product path.
- I did not add a migration, change seed data, deploy production, merge, or
  push.

The final required local gates were run from this worktree. The process and
`pgboss` checks were performed before disposal; the worktree's Compose stack
was then disposed with `tools/agent/dispose.sh`.
