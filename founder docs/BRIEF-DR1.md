# BRIEF-DR1 — a version published with no route and no predecessor route gets the default one-step route

**Version 2.** Implementation round. Target model: **luna** (`gpt-6-luna`,
effort max), run through `tools/agent/codex-run.sh`. Danger zone:
`apps/api/src/data/binding.repository.ts` — the orchestrator reviews every
line. The template/binding layer is **Ask first**; the founder ruled this on
2026-09-29 (D79), so the rule is decided, not yours to redesign.

## Revision

**v2.** One review fault fixed: the D3 break needs a temporary edit to a file
the out-of-scope list forbade. It is now permitted as a break only. The rule is
unchanged.

**v1.** Citations measured at `3c2aa14` on `main`. Your base is the later
planning commit that adds this brief and D79; nothing else is in flight.
Record your base SHA.

## Changed from v1

- The out-of-scope list now permits the D3 break's temporary edit to
  `template-authoring.repository.ts`, restored before committing.

## Why

A template created in the catalogue (`TemplateAuthoringApplicationService.createTemplate`,
`template-publish/authoring.service.ts:60`, repository
`template-authoring.repository.ts:85-144`) has no `workflow_route` row, so after
**Phát hành**, **Phát hành kỳ** answers `ISSUANCE_NOT_FOUND`
(`issuance.repository.ts`, the context query's `JOIN workflow_route … step_no = 1`).
SR1 made later versions inherit their predecessor's route; the first version
has nothing to inherit. Read D79 in `founder docs/ENGINEERING-DECISIONS.md` —
it is short and it explains why the default is applied at **publish**, not at
template creation.

## The rule, exactly

In `copyNearestPredecessorWorkflowRoute` (`binding.repository.ts:1232-1306`),
the branch reached when the target has **no** route of its own **and** no
predecessor with a route exists (today `if (!predecessorTvId) return;` at
`:1276`) inserts exactly one row for the target:

```
(step_no 1, role_code 'UNIT_APPROVER', sla_hours 48, is_final TRUE)
```

with a new `route_id` and the target's `tenant_id`. Nothing else changes:

- Target already has a route → untouched (`:1257`).
- A predecessor has a route → copy it, as today.
- `workflowRouteSourceTvId` given → `copyWorkflowRoute`, unchanged
  (`binding.service.ts:734-742`). Quarterly result templates take this path;
  they must **never** receive the default.

Rename the method if its name stops being true (your ruling; update its one
caller at `binding.service.ts:747` and the interface at `binding/types.ts`).
The default values match the seeded routes (`packages/db/src/seed.ts:1285-1286`
and its neighbours). Put them in one named constant beside the method.

## Fixtures

Update `apps/api/test/template-workflow-route-copy.integration.test.ts`:

- **R4** (`:265-274`) asserts today's "no route" behaviour, which D79 reverses on
  purpose. It becomes: no own route, no predecessor route → publish succeeds and
  the version's route is exactly the default row.
- **The brand-new-template test** (`:289` onward) asserts `ISSUANCE_NOT_FOUND`.
  It becomes the end-to-end proof below.

Add:

| # | Setup | Expected | Rejects |
|---|---|---|---|
| D1 | `createTemplate` → `publish` (a minimal document with one bound cell, copying the shape of an existing test that publishes a created template) → issue through `IssuanceApplicationService` for the period starting 2026-01-01 (`SEED_IDS.months[0]` — confirm) to one unit | issue succeeds; `dueAt` = `2026-01-09T04:00:00.000Z` (period start + 48 working hours; the same literal as `working-calendar.zone.integration.test.ts:69-76`) | a default with a different SLA; a default that does not reach issuance |
| D2 | continue D1: fill, submit, `UNDER_REVIEW`, approve (the transitions `objective-register-supplement.integration.test.ts` uses) | state `APPROVED` | `is_final = FALSE`, which leaves a submission that never approves |
| D3 | a result-report publish: the existing generator path (`ObjectiveResultApplicationService.generateAndPublish`) where the **source register's route has `sla_hours` ≠ 48** (set the register's route to e.g. 72 before generating) | generation succeeds; the result version's route is the register's (72), not the default | applying the default at template creation (it would raise `TARGET_ROUTE_CONFLICT`), or on the source path |
| D4 | a version whose predecessor has a route (R1 shape) | the predecessor's route, not the default | the default overriding inheritance |

D3 is the one that proves D79's placement. Make sure it would really go red
if the default were inserted by `createTemplate`: say in the handback how you
checked it.

For every fixture, break the source on purpose, watch it go red, restore,
rerun green. Minimum: `sla_hours` 24 in the default (D1 red); `is_final` FALSE
(D2 red); insert the default in `template-authoring.repository.ts`
`createTemplate` instead (D3 red); insert the default before the predecessor
lookup (D4 red).

## The delivery path

`deploy/delivery-test.sh:6698` onward, `prove_template_creation`, creates a
template and never publishes or issues it. After its existing checks, publish
that template (follow the saved-draft publish at `:6668-6695`, inside `prove_template_draft` at `:6530`) and issue it to
entity `00000000-0000-4000-8000-000000000102` for a seeded month period through
the ingress; expect 201, one `UNIT` row, and `dueAt` equal to that period's
start + 48 working hours as a committed literal. Print
`DR1_DELIVERY_NEW_TEMPLATE_ISSUE=PASS`. Before adding it, read every later
delivery step that counts submissions or reads a period's progress, and say in
your handback whether one more DRAFT submission in that period changes any of
them; if it does, pick a period nothing later reads and say which. **Do not run
`deploy/delivery-test.sh`** — the orchestrator runs it.

## Out of scope — do not touch

`packages/db/` (no migration, no seed change); `template-authoring.repository.ts`
(the default is **not** inserted at creation — the one exception is the D3
break, a temporary edit you restore before committing; the final diff must not
touch this file); `copyWorkflowRoute`; the result
generator; `commit.service.ts` and the approval logic; the web app;
`issuance.repository.ts` and `working-calendar.ts`.

## Acceptance

```bash
eval "$(fnm env --shell bash)" && fnm use 22.18.0
export POSTGRES_HOST_PORT=55432
export DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:55432/tide
docker compose up -d postgres     # from the worktree; start only postgres
pnpm lint
pnpm typecheck
pnpm -F api test
bash -n deploy/delivery-test.sh
```

All green. Set both exports in every shell that runs tests: the harness
defaults to `127.0.0.1:5432` (`apps/api/test/support/test-database.ts:7-11`),
which is the orchestrator's demo database.

## Ask first — stop, do not decide

- Any migration or change under `packages/db/`.
- A default other than `(1, UNIT_APPROVER, 48, TRUE)`, or making it configurable.
- Any change to approval, role checks or multi-step behaviour.

## Machine state

Your worktree is `../TIDE-dr1` on `feature/dr1`, created by the orchestrator.
Network is on; push is blocked and every remote ref is compared after your run.
The demo stack holds **5432, 8080, 8081, 9000**; use **55432**. Never stop,
remove or connect to a container you did not start.
