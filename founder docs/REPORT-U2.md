# REPORT-U2 — a screen for issuing a period

**Written by the orchestrator.** Branch `feature/u2-issue-screen`, planning SHA
`20b35d6`, one commit `155b5ff`, implemented by a Sonnet 5 subagent against
`founder docs/BRIEF-U2.md`. The agent stalled in a passive wait loop with its
work uncommitted while the delivery run was still going; per the two-round-trip
rule the remainder — verification, the commit, this report, the UAT walk and
the merge — is mine.

## Outcome

`POST /issuances` now has a screen. The template catalogue row carries a
**`Phát hành kỳ`** action, shown only for a `PUBLISHED` version and only to a
`PARENT_APPROVER`, opening a dialog over đơn vị / kỳ / kịch bản / sơ đồ tổ
chức. "Tất cả đơn vị" omits `entityId` — which is also what creates the
parent's `CONSOLIDATED` dossier, and the dialog says so rather than letting
anyone meet it by surprise. A repeat is reported, not treated as an error:
both the issued and the skipped counts are shown.

Two read-only API additions, which are the reason the round touched the API at
all:

- **`scenarios` on `GET /administration`** — nothing in the SPA could name a
  scenario, and an issuance needs one.
- **`issuanceScope` on each template version in `GET /templates`**, read from
  `template_version_issuance_scope` (migration `0033`). A generated result
  template is pinned to one unit and one quarter; without this the founder
  picks from 27 units and gets `ISSUANCE_SCOPE_MISMATCH` 26 times out of 27.
  With it, those two fields are fixed and read-only in the dialog.

Both are new tenant-scoped `SELECT`s beside their neighbours in
`apps/api/src/data/` — no existing query changed, no write path added, no
migration. 700 insertions across 21 files; no new dependency.

`tools/issue-quarter.sh` stays, as the brief ruled: it is the only path that
works when nobody is signed in. Its comment now says a screen exists.

## Acceptance

Every fixture in the brief's table was implemented
(`apps/web/test/TemplateCatalogue.issuance.test.tsx`, 245 lines;
`administration.integration.test.ts` and `template-authoring.integration.test.ts`
for the two API additions). The `issuanceScope` fixture asserts the scoped and
the unscoped version **in the same response**, so hardcoding either answer is
rejected.

**Orchestrator verification**, run in the agent's worktree: `pnpm lint`,
`pnpm typecheck`, `pnpm -F web test` (157 passed) and the two changed API
suites (12 passed). Two breaks of my own, both red and both restored:

| The break | What turned red |
|---|---|
| removed `.where('tenant_id', '=', tenantId)` from the scenarios query | *returns the tenant's scenarios and never a second tenant's* |
| removed `roleCode === 'PARENT_APPROVER'` from `TemplateCatalogue.tsx:204` | *hides the action from a UNIT_APPROVER even on a PUBLISHED row*, and *hides the action with no role known at all* |

**Delivery test: green**, run once from the worktree on a non-8080 ingress,
finishing `completed and cleaned up` with exit 0; `k3d cluster list` and
`k3d registry list` are both empty afterwards, and the tagged images were
removed. Three assertions were added there, because adding a path means adding
its proof (`AGENTS.md`):

- F70 requires a `scenarios` array **with at least one entry** in the
  administration response — observed `scenarios=1`.
- the template list requires `issuanceScope` **present and `null`** for the
  unscoped demo version. `'issuanceScope' in version` rather than a falsy check: an absent
  key would pass a falsy check just as happily as an explicit null.
- the M6 leg requires the freshly generated result version to carry an
  `issuanceScope` whose `entityId` and `periodId` are **the ones it was
  generated for** — `M6_DELIVERY_RESULT_ISSUANCE_SCOPE=PASS`.

A mid-log `[delivery-test] FAILED at line 4474` in that run is F60's own
deliberate negative (`F60_NEGATIVE_RED=YES` prints immediately above it); the
run continued and reached its terminal marker.

## What could not be done

No signed-in screen check. The agent may not type a password and the founder's
migration stack owned 8080 throughout; the behaviour is proved by the fixtures
and by the delivery run. The UAT walk added for U2 is the founder's own first
look at it.
