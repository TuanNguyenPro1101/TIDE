# BRIEF-U2 — a screen for issuing a period: pick the form, the unit and the period

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Checked again against the source after U1 merged; three facts below
carry that check. Measured against local `main` at `0b2d167`, which is U1's
merge — `TemplateCatalogue.tsx` now renders through `GroupedRows`, and your
action lives on the leaf row inside it.

Read in full: `AGENTS.md`, `apps/api/AGENTS.md`, `apps/web/AGENTS.md`,
`packages/db/AGENTS.md`, `MEMORY.md`, and `founder docs/BRIEF-U1.md` (the
screen you are adding to).

## Why

`POST /issuances` exists, the delivery test proves it, and **no screen calls
it.** Generating a result template publishes it and stops, so the founder
cannot start a quarter from the browser at all — the migration round had to
ship `tools/issue-quarter.sh` as a terminal workaround. He asked for the
button: choose the form, choose the unit or all units, choose the period,
issue.

## What the API already gives you

- `POST /issuances` takes `tvId`, `periodId`, `scenarioId`, `hvId` and an
  optional `entityId`, and answers `{ issued[], skipped[] }`. A repeat is safe:
  the insert is `ON CONFLICT … DO NOTHING`
  (`apps/api/src/data/issuance.repository.ts:408`) and the entity comes back
  under `skipped` with reason `ALREADY_ISSUED`. **Say so on screen** instead of
  treating a repeat as an error.
- Issuing is `PARENT_APPROVER` only (`issuance/application.service.ts:27`).
- `GET /administration` already returns entities, hierarchy versions and
  periods, and it is **`PARENT_APPROVER`-only**
  (`administration/administration.service.ts:28`), which is the same gate the
  action needs.
- **Issuing without an `entityId` also creates the parent's `CONSOLIDATED`
  dossier** (`issuance.repository.ts:340`). That is existing behaviour, not
  something to change; make the dialog's "tất cả đơn vị" option say that a
  consolidated dossier is created too, so nobody meets it by surprise.
- The SPA already knows the signed-in role: `App.tsx:184` reads
  `currentUser.profile?.roleCode` for exactly this kind of gate. Reuse it;
  do not add a second source of truth.

## Two read-only API additions this round must make

The screen cannot be built without them, and both are additions to responses
that already exist. They are the reason this round touches the API at all.

1. **`scenarios` on `GET /administration`**: `scenarioId`, `code`, `kind` for
   the tenant. Nothing in the SPA can name a scenario today, and the issuance
   needs one. `GET /issuances/periods` is no substitute: it lists periods that
   have **already** been issued, which is the opposite of what this screen is
   for.
2. **`issuanceScope` on each template version** in `GET /templates`: `null`, or
   `{ entityId, entityCode, entityName, periodId, periodCode }` read from
   `template_version_issuance_scope` (migration `0033`). A generated result
   template is pinned to exactly one unit and one quarter, so without this the
   founder picks from 27 units and gets `ISSUANCE_SCOPE_MISMATCH` 26 times out
   of 27.

`apps/api/src/data/` is a **line-by-line danger zone**. Both additions are new
`SELECT`s in the existing repositories, tenant-scoped like every neighbour
query. Write them in that style, change no existing query, and add no write
path. If either needs more than a read, **stop and report**.

## The screen

Put the action on the template catalogue row, next to *Mở phiên bản*, and show
it **only** for a `PUBLISHED` version and **only** to a `PARENT_APPROVER`. It
opens a dialog:

- **Đơn vị**: a select over the administration entities, with an explicit "tất
  cả đơn vị" option as the default (that is `entityId` omitted, which issues to
  every entity of the hierarchy version).
- **Kỳ**: a select over the administration periods. Order newest first.
- **Kịch bản**: hidden when the tenant has exactly one scenario, which is the
  case today; a select when it has more. Never a free-text field.
- **Sơ đồ tổ chức**: the `ACTIVE` hierarchy version, shown as text. A select
  only if more than one is active.
- **When the version carries an `issuanceScope`**, the unit and period are
  fixed to it and rendered read-only, with a line saying the form was generated
  for that unit and quarter.

On success, report both numbers: how many submissions were issued and how many
entities were skipped as already issued. Refresh nothing else on the screen.

Errors are already translated in `src/i18n.ts` — reuse the existing keys,
including `issuanceTargetInvalid` and `issuanceScopeMismatch`, and the calendar
refusal (`CALENDAR_UNAVAILABLE`), which is what a 2027 period answers. Add keys
only for text that has none.

## Rulings — implement, do not re-open

- **No new route and no new endpoint.** Only the two response additions above.
- **The dialog issues once per confirm.** No retry loop, no polling.
- **Do not filter the period list by grain.** A register is issued for a year
  and a result for a quarter; the screen does not know which is which, and
  guessing from the template code is exactly the mistake U1 was told to avoid.
- **Keep `tools/issue-quarter.sh`.** It is the terminal path and the only thing
  that works when nobody is signed in. Update its comment to say a screen now
  exists.

## Out of scope — do not touch

The issuance service's own logic, the submission state machine, the queue, the
report screens, the grid, `packages/db/` (no migration — `0033` already holds
the scope), `deploy/`. No new dependency. A defect found in a danger zone is
reported, not fixed.

## Acceptance

**API tests** (`apps/api/test/`, real database):

| Fixture | Rejects |
|---|---|
| `GET /administration` returns the tenant's scenarios, asserted against a second tenant's scenario that must not appear | a query missing its tenant predicate |
| `GET /templates` returns `issuanceScope` for a scoped version and `null` for an unscoped one, in the same response | hardcoding either answer |

**Web tests** (`apps/web/test/`):

| Fixture | Rejects |
|---|---|
| a `PARENT_APPROVER` sees the action on a `PUBLISHED` row; a `UNIT_APPROVER` does not; nobody sees it on a `DRAFT` row | a button the server will refuse |
| confirming with "tất cả đơn vị" posts **no** `entityId`, and with one unit posts that unit's id | sending the string "ALL", or always sending an id |
| a scoped version opens with its unit and period fixed and read-only | a dialog that lets the founder choose a combination the API will refuse |
| a response of 3 issued and 24 skipped reports **both** numbers | reporting success and hiding that nothing new was issued |
| the API's refusal for a period outside the working calendar is shown to the user | swallowing the error and closing the dialog |

Each fixture names the wrong implementation it rejects; break the source,
watch it fail, restore, rerun green. `pnpm lint`, `pnpm typecheck`,
`pnpm -F api test` and `pnpm -F web test` all green.

**Adding a path means adding its proof to the delivery test** (`AGENTS.md`).
`POST /issuances` is already exercised there; the two response additions are
not. Add an assertion to `deploy/delivery-test.sh` that `GET /administration`
carries a scenario and `GET /templates` carries the scope field, and run the
delivery test once, from your own worktree, on an ingress port that is not
8080 — the founder's stack owns 8080. Do not keep its cluster or images.

## Ask first — stop, do not decide

- Anything beyond a read in `apps/api/src/data/`.
- A migration, a new endpoint, or a change to the issuance request contract.
- A new dependency.

Everything else is ordinary ambiguity: rule on it and record it as
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

The founder's migration stack owns ports 8080, 8081, 9000 and 5432 — do not
stop it and do not bind those ports. Use 15432 for your test PostgreSQL and a
non-8080 ingress for the delivery run. Node `v22.18.0` via `fnm` in every
shell.
