# BRIEF-SR1 — a template's second version can be issued, and a supplementary objective register appends through the product path

**Version 3.** Implementation round. Target model: **luna** (`gpt-6-luna`,
effort max), run through `tools/agent/codex-run.sh`. Danger zone:
`apps/api/src/data/` — the orchestrator reviews every line. The route-copy rule
touches the template/binding layer, which is **Ask first**; the founder ruled
it on 2026-09-29 (below), so it is decided, not yours to redesign.

## Revision

**v3.** Three second-review faults fixed inline (below). The rule is unchanged.

**v2.** Two review faults fixed (below). The rule is unchanged. The base is now
`131b7db` or later — RD1's brief v3 landed after v1 was written.

**v1.** Citations measured at `6cb0fb6` on `main`. Your base is the later
planning commit that adds this brief. **BRIEF-RD1 is in flight in parallel**
(it changes `issuance.repository.ts`, `working-calendar.ts`,
`issuance/application.service.ts`, `issuance/types.ts` and one assertion in
`delivery-test.sh` near `:7440`). Do not touch those four source files; call
issuance through `IssuanceApplicationService.issue(input)` — never the
repository directly — so the merge after RD1 needs no edit. Record your base
SHA.

## Changed from v2

- **Step 6 adds `SUBMITTED → UNDER_REVIEW`** before the final approval —
  approval is legal only from `UNDER_REVIEW` (`submission.ts:78`).
- **R3 is rebuilt** so a missing template filter picks the decoy: v1's shape put
  T2's route on a version number the rule excludes anyway.
- **R0 asserts success** from the start; its pre-fix `ISSUANCE_NOT_FOUND` is the
  recorded red, not the expectation.

## Changed from v1

- **Step 6 uses `RETURNED`, not `DRAFT`.** The shared transition map
  (`packages/shared/src/submission.ts:79-83`) has `UNDER_REVIEW → RETURNED`
  with a required comment and `RETURNED → SUBMITTED`; there is no
  `UNDER_REVIEW → DRAFT`.
- **Step 8 compares content, not only id and count.** A rewrite that kept the
  version id and the number of bindings would have passed.

## Why

Founder UAT, 2026-09-29 (G2): an approved objective register cannot be
reopened — `commit.service.ts:1505-1519` refuses with
`OBJECTIVE_REGISTER_REVISION_UNSUPPORTED`, deliberately (D71). D71's
supplement path is instead: publish a **second version** of the
`OBJECTIVE_REGISTER` template and issue it to the one unit; its approval
**appends** by `(code, measure)`. That path has never been walked end to end —
the append test (`objective-register-projection.integration.test.ts:633`)
re-projects the *same* submission through `projectDirect` (`:210`).

Reading the path found why it cannot work today, for **every** template, not
only the register:

- `binding.repository.ts:134` `createTemplateVersion` inserts a
  `template_version` row and nothing else.
- `binding.service.ts:733-744`, the publish transaction, copies a
  `workflow_route` only when `input.workflowRouteSourceTvId` is set — which
  only the quarterly result generator passes
  (`objective-results/application.service.ts:80`).
- `issuance.repository.ts:257` joins `workflow_route … step_no = 1`; with no
  row the issue answers `ISSUANCE_NOT_FOUND` (`:267`).

So a version made with the catalogue's "Tạo phiên bản mới"
(`TemplatePublishApplicationService.createVersion`,
`template-publish/application.service.ts:76-142`) publishes, and then cannot
be issued. The delivery test creates and publishes exactly such a version
(`delivery-test.sh:7503-7529`, v2 of the register) and never issues it, which
is why nothing has gone red. **Prove this first** — see R0.

## The rule — founder ruling, 2026-09-29

When a template version is published **without** `workflowRouteSourceTvId`,
and it has **no** `workflow_route` row of its own, the publish copies every
route step of its **nearest predecessor**: the version of the **same template**
and tenant with the highest `version_no` below the target's that has at least
one route row. Copied as `(step_no, role_code, sla_hours, is_final)`, new
`route_id`s, inside the same publish transaction.

- Target already has its own route → untouched (its own route is authoritative;
  no comparison, no conflict error).
- No predecessor with a route → publish succeeds and inserts nothing — today's
  behaviour.
- `workflowRouteSourceTvId` given → the existing `copyWorkflowRoute` path
  (`binding.repository.ts:1141-1229`), unchanged, including its
  `OBJECTIVE_REGISTER` source filter at `:1174`.

Shape: one new optional method on the binding transaction interface beside
`copyWorkflowRoute?` (`binding/types.ts:330`), implemented in
`binding.repository.ts`, called from the publish transaction in
`binding.service.ts` when `workflowRouteSourceTvId` is undefined. Precedents:
`copyWorkflowRoute` for the tenant check, the `FOR UPDATE` on the target and
the insert; its callers for the optional-method guard. Your ruling on names.

## Fixtures

### Route copy — beside `apps/api/test/template-versioning.integration.test.ts`

Precedent: that file's `application.createVersion(…)` then
`application.publish(created.tvId, created.document)` (`:151-155`). New file or
new `describe` — your ruling.

| # | Setup | Expected | Rejects |
|---|---|---|---|
| R0 | Create v2 of the seeded cash-flow template, publish, issue it through `IssuanceApplicationService` | the issue **succeeds**. Run it on unchanged source first: it must fail with `ISSUANCE_NOT_FOUND` — that is the watched red | proves the defect, then the fix |
| R1 | Template whose v1 route is **two steps**: `(1, UNIT_APPROVER, 72, false)`, `(2, PARENT_APPROVER, 24, true)`; create v2, publish | v2's route is exactly those two rows | a hard-coded default route (the seed's single 48 h step); copying step 1 only |
| R2 | v1 route X; v2 given its **own** route Y before publish; publish v2; create v3, publish | v2 keeps Y; v3 gets **Y**, not X | copying from the lowest or the first version; overwriting a target's own route |
| R3 | T1: v1 with route X, and v2 inserted directly (SQL, as the precedent files insert versions) as `RETIRED` with **no** route. T2: a v2 with route Z. Then create T1 v3 from v1 and publish | T1 v3 gets **X**. Without the template filter, the highest route-bearing `version_no` below 3 is T2's v2, so the wrong query answers Z | selecting the predecessor across templates |
| R4 | A template whose v1 has **no** route; create and publish v2 | publish succeeds; v2 has no route | refusing the publish, or inventing a route |

Tenants: the existing `copyWorkflowRoute` checks the repository's tenant;
yours must too, and must filter every read by `tenant_id` (#2).

### D71 end to end — `apps/api/test/objective-register-supplement.integration.test.ts`

Precedent helpers: `objective-register-projection.integration.test.ts`
(`createRegisterFixture` `:80`, `submitAndApprove` `:147`, `submissionFor`
`:187`), and `objective-result.application.integration.test.ts` for the
quarterly result generator (`ObjectiveResultApplicationService.generateAndPublish`,
`objective-results/application.service.ts:38`). Quarters are
`SEED_IDS.quarters[0..3]` (`seed.ts:307-310`). Keys below are illustrative —
use the precedent file's row codes.

1. Publish register v1; issue to all units; unit A fills rows **A** and **B**,
   submits, is approved. Unit B fills and is approved with one row of its own.
2. Generate and publish the **Q2** result report for unit A → it carries 2
   objectives. Record its version id and binding count.
3. Create register v2 through `createVersion(registerTemplateId, { sourceVersionId: v1 })`
   and publish it through the same application service → `PUBLISHED`,
   `bindingCount` 900 (as `delivery-test.sh:7528`), v1 `RETIRED`.
4. Issue v2 with `entityId` = unit A → exactly one issued row, `UNIT`, unit A.
   Unit B has no v2 submission.
5. Unit A fills v2 with row **C** and a row repeating **A**'s `(code,
   measure)`; submits; the approval fails `OBJECTIVE_REGISTER_KEY_CONFLICT`
   naming A's key. Assert: the submission's state is **the same before and
   after** the failed approval, and the `record` set for unit A is unchanged.
6. The approver moves it `UNDER_REVIEW → RETURNED` with a comment; unit A
   removes the repeated row while `RETURNED` and resubmits (`RETURNED →
   SUBMITTED`); the approver moves it `SUBMITTED → UNDER_REVIEW`; approval
   succeeds. If a `RETURNED` register cannot be edited,
   that is a finding — stop at this step and report it; do not change the state
   machine.
7. Unit A's objective `business_key`s are exactly A, B, C — a committed literal
   list. Unit B's are unchanged.
8. The Q2 result version from step 2 is unchanged: capture, in step 2, its
   `template_version` row, its full `cell_binding` rows (every column, ordered
   by id) and its authored document and workbook JSON from the file store;
   after step 7 all of them are deep-equal. Generating **Q3** for unit A carries 3 objectives.

What each rejects: step 4 catches a v2 issued to every unit; step 5 catches a
partial write on conflict and a state that moves on failure; step 7 catches
v2 **replacing** v1's records instead of appending; step 8 catches a generator
that reads only the latest register's rows, and one that rewrites an issued
form.

If a step fails for a reason that is not in this brief, that is a finding:
stop at that step, report what failed and why, and do not fix product code
outside the route copy — a D71 defect beyond the route is the founder's call.

### The refusal message

`apps/web/src/i18n.ts:482` and `:787` both say only that reopening is not
supported. Replace **both** with text that names the path, e.g.
`Hồ sơ đăng ký mục tiêu đã duyệt không mở lại được. Để bổ sung mục tiêu, phát hành phiên bản mới của biểu mẫu đăng ký cho riêng đơn vị này (Biểu mẫu → Tạo phiên bản mới → Phát hành → chọn đơn vị).`
Your ruling on exact wording; keep the two identical. Update any web test that
asserts the old text.

## The delivery path

`delivery-test.sh:7503-7529` creates and publishes register v2 (M6). After
`M6_DELIVERY_REGISTER_PUBLISH=PASS`, issue that version to entity
`00000000-0000-4000-8000-000000000102` through the ingress, in the style of
`:7419-7445`: expect 201, exactly one issued row, `kind` `UNIT`, that entity.
Print a marker `M6_DELIVERY_REGISTER_SUPPLEMENT_ISSUE=PASS`. Before adding it,
read every later M6 step and say in your handback whether a DRAFT v2
submission for entity 102 changes any of them (the result generator selects
**approved** registers only, `objective-result.repository.ts:163-181`).
**Do not run `deploy/delivery-test.sh`** — the orchestrator runs it.

## Out of scope — do not touch

The four RD1 files named in Revision; `copyWorkflowRoute`'s body; the result
generator; `commit.service.ts` (the refusal's **behaviour** stays — only the
text changes); `packages/db/` (no migration); `template-authoring.repository.ts`
— a brand-new template made in the catalogue also has no route
(`createTemplate`, `:85`) and so cannot be issued either: **report it, do not
fix it**, the founder has not ruled on a default route. The web app beyond the
two i18n strings.

## Acceptance

```bash
eval "$(fnm env --shell bash)" && fnm use 22.18.0
export POSTGRES_HOST_PORT=55433
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:55433/tide
docker compose up -d postgres     # from the worktree; start only postgres
pnpm lint
pnpm typecheck
pnpm -F api test
pnpm -F web test
bash -n deploy/delivery-test.sh
```

All green. Set the two exports in every shell that runs tests: the harness
defaults to `127.0.0.1:5432` (`apps/api/test/support/test-database.ts:7-11`),
which is the orchestrator's demo database. RD1 uses 55432.

For every fixture, break the source on purpose, watch it go red, restore,
rerun green. Minimum: copy from the lowest version (R2 red); drop the template
filter (R3 red); overwrite a target's own route (R2 red); skip the copy
entirely (R0/R1 and D71 step 4 red).

## Ask first — stop, do not decide

- Any migration or change under `packages/db/`.
- A default route for a version with no predecessor, or for a new template.
- Any change to the revision refusal's behaviour, to D71's append-by-key, or
  to the result generator.

## Machine state

Your worktree is `../TIDE-sr1` on `feature/sr1`, created by the orchestrator.
Network is on; push is blocked and every remote ref is compared after your run.
The demo stack holds **5432, 8080, 8081, 9000**; the RD1 round may hold
**55432**. Use **55433**. Never stop, remove or connect to a container you did
not start.
