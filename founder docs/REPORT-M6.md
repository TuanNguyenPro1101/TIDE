# M6 implementation report

## Outcome

M6 is **BLOCKED**, not PASS. The report contract, source query, focused red
controls, package gates, and the integrated browser report path passed. The
single required delivery run stopped before cluster creation because the host
has Helm `v4.2.3+g43e8b7f` while the delivery gate requires Helm 3.21.4. The
browser walk also reached only the `Chưa nộp` pending state; the required
`Chưa duyệt` witness could not be created through the public workflow because
the live Unit C source register was not approved for 2026-Q1.

The planning/base commit was
`5c99b207d5d91d34ba47c9b835361215a4e16e3c`. The implementation commit was
`1948fd1` on branch `feature/m6-objective-report` in the isolated worktree
`/Users/zik/TIDE-m6-objective-report`. Nothing was merged or pushed.

## Environment and scope

- Node `v22.18.0`, pnpm `11.18.0`.
- QA Compose project `tide-m6-objective`, PostgreSQL host port `15432`.
- The unrelated PostgreSQL service on host port `5432` was not touched.
- No migration, dependency, queue, fact write, consolidation path, or second
  top-level Reports destination was added.

The implementation adds a shared objective-report contract, one tenant/entity-
scoped API query and service, the existing Reports-area switch, a quarter-only
objective view, i18n/CSS, and four delivery witnesses. The repository uses one
set-based SQL statement for the report and computes the response from that
scoped result; React does not calculate authoritative totals.

## Source and fixture evidence

The PostgreSQL fixture contains two distinguishable entities, two measures,
all six status codes, a third-month result, a DRAFT objective decoy, a
SUBMITTED decoy, a generic-template decoy, a foreign-tenant decoy, and both
linked/unlinked objective rows. The source tests prove one SQL statement for
one row and for 73 approved result rows: `1` and `1` respectively.

The focused API report suite passed all three tests, including:

- third-month values, two measures, all six statuses, link coverage, attention,
  and `NOT_SUBMITTED`/`NOT_APPROVED` pending classification;
- unit scoping of every aggregate, attention row, and pending result;
- tenant scoping and the one-statement result-row budget.

The browser QA data had approved Unit A and Unit B result submissions for
2026-Q1. The parent report visibly showed total `4`, link coverage `100%`, all
six status buckets, four attention rows with exact third-month results and
explanations, and Unit C as `Chưa nộp`. The Unit A account visibly showed only
its two objectives, total `2`, link coverage `100%`, no Unit B row, and no
pending entity.

Named inline CUA witnesses (these are transcript captures, not repository
files) were:

- `m6-parent-objective-summary.png` — parent summary, six buckets, and
  attention rows;
- `m6-parent-pending.png` — parent pending section showing Unit C / `Chưa nộp`;
- `m6-unit-a-scoped.png` — Unit A-only report with Unit B absent.

The integrated Codex browser viewport was `667x817`. Browser accounts were
`parent-demo` and `unit-a-demo`; the browser walk used no Playwright and no
terminal browser automation.

I attempted to prepare the second live pending state through the product UI by
creating a blank `M6_BROWSER_PENDING_C` template and choosing Unit C / Q1. The
public generation workflow refused with the visible message
`Sổ mục tiêu chưa được phê duyệt cho kỳ đã chọn.` Direct SQL insertion was not
used because it would bypass the template/issuance/submission workflow and
audit controls. The QA Compose stack was disposed afterward, so that temporary
blank template is gone with the QA volume.

## Watched-red evidence

- `M6_RED_THIRD_MONTH=PASS`: changing the status/result binding offset from 2
  to 0 failed the exact third-month fixture, then the source was restored.
- `M6_RED_TEMPLATE_SCOPE=PASS`: removing the issuance-scope join admitted the
  generic-template/foreign pending decoy, then the source was restored.
- `M6_RED_APPROVAL_STATE=PASS`: removing `state='APPROVED'` admitted the
  distinguishable DRAFT objective row, then the source was restored.
- `M6_RED_UI_JOIN=PASS`: removing the objective-report API call failed the
  exact `GET /reports/objectives` interaction fixture.
- `M6_RED_ENTITY_AGGREGATE=NOT_RUN`: the safety guard rejected an attempted
  source weakening that would remove the entity predicate. No unsafe mutation
  was forced; the tenant/entity isolation is instead covered by the green
  positive tests and browser Unit A witness.

## Gates

- `pnpm -F @tide/shared test`: 21 tests passed.
- `pnpm -F api test`: 92 files, 481 tests passed.
- `pnpm -F web test`: 21 files, 135 tests passed.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm route-coverage-check`: 30/30 routes passed.
- `pnpm route-coverage-check:test`: watched-red fixtures passed.
- `node tools/delivery-test-tests/check-delivery-test.mjs`: passed, including
  exact XLSX text and wrong-literal controls.
- `pnpm licence-check`: passed, 306 production packages.
- `pnpm dep-check`: passed.
- `pnpm migration-check`: passed, 34 migrations with one recorded exemption.

The required `deploy/delivery-test.sh` was run exactly once after the gates.
It stopped at preflight with:

    [delivery-test] unsupported Helm major 4 (found v4.2.3+g43e8b7f); require Helm 3.21.4

No delivery cluster or registry was created. Therefore the four ingress
markers are `NOT_RUN`, not inferred from local Compose or package tests.

## Cleanup and handback

`tools/agent/dispose.sh` removed the `tide-m6-objective` Compose project,
volumes, and built images. The pre-disposal pg-boss check showed one container
client address, and the final worktree check reported:

    no stray processes rooted in /Users/zik/TIDE-m6-objective-report

Final git state is clean. No merge or push was attempted.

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
M6_DELIVERY_REGISTER_PUBLISH=NOT_RUN
M6_DELIVERY_RESULT_GENERATE=NOT_RUN
M6_DELIVERY_OBJECTIVE_REPORT=NOT_RUN
M6_DELIVERY_TEXT_XLSX=NOT_RUN
M6_BROWSER=FAIL
M6_RED_ENTITY_AGGREGATE=NOT_RUN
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
