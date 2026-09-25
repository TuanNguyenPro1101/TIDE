# BRIEF-U3 — the issue dialog must not issue on one careless click

**Version 3.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v3.** The second and last review round: five more faults, fixed inline (below).

**v2.** Nine review faults fixed. Nothing else changed.

**v1.** Measured against local `main` at `90d8a84`. The planning commit that
adds this version is later; record the SHA you branch from as your base. DL1
(`BRIEF-DL1.md`) runs in parallel in another worktree and touches only
`apps/api/` and `deploy/`; this round touches only `apps/web/`.

Read in full: `AGENTS.md`, `apps/web/AGENTS.md`, `MEMORY.md` and
`founder docs/BRIEF-U2.md` (the dialog you are changing).

## Changed from v2

The second review found: a `RETIRED` hierarchy version cannot exist
(`packages/db/migrations/0002_master_data.sql:44` allows `DRAFT`, `ACTIVE`,
`SUPERSEDED`), so the decoy is now a `DRAFT` with counts of its own; the
hierarchy-switch rule had no fixture; item 2 needed an explicit ruling against
`apps/web/AGENTS.md`'s "dates from the i18n layer"; nothing tested "never
through `new Date()`"; and the skip line overstated the server's conflict key.

## Changed from v1

A second-model review found nine faults in v1, all checked against the
source and all fixed here: an existing assertion v1 forbade changing that its
own requirement changes; the zero-member hierarchy and the entity outside the
hierarchy were unspecified; four acceptance rows could pass with a wrong
implementation (no hierarchy-version decoy, period codes a parser could read,
a scoped code a parser could read, no check that the request carries what the
user chose); `DAY` periods had no label; and `UAT.md` had no owner.

## Why — measured, not argued

On 2026-09-25 the orchestrator ran the issuance through the API on a copy of
the founder's migration database. Opening **`Phát hành kỳ`** on the unscoped
`OBJECTIVE_REGISTER` row and pressing **`Phát hành`** without touching a field
issued **27 `UNIT` + 1 `CONSOLIDATED`** register submissions for **month
2026-12**:

- the unit select defaults to *Tất cả đơn vị*
  (`IssueDialog.tsx:32`, `ALL_ENTITIES`);
- the period defaults to the latest-starting period,
  `chosenPeriodId ?? sortedPeriods[0]` (`IssueDialog.tsx:40-47`) — in a tenant
  with year, quarter and month periods that is the **last month**;
- the option text is `formatPeriodCode(code)` (`IssueDialog.tsx:152`), which
  turns `2026-12` into *Tháng 12/2026* but leaves `2026-Q4` and `2026` raw, so
  nothing on screen says which kind of period is selected;
- one click posts (`IssueDialog.tsx:95-97` → `submit()`).

A parent approver has no transition on a foreign unit's `DRAFT`
(`apps/api/src/submission/action-authorization.ts:52-59`, the `else` arm), so
25 of those 28 cannot be withdrawn from any screen — those units have no user.
The API does not check period grain, and BRIEF-U2 ruled the screen must not
filter by it either; that ruling stands. This round makes the choice
**deliberate and legible** instead.

## Scope

`apps/web/src/features/templates/IssueDialog.tsx`, new keys under
`templates.issuance.*` in `apps/web/src/i18n.ts`, styles if needed, and tests.

1. **No default period for an unscoped version.** The period select opens on
   an empty placeholder option (*"Chọn kỳ"*), and the submit button stays
   disabled until a real period is chosen. A scoped version keeps its locked
   period exactly as today.
2. **Every period label states its grain**, inside this dialog, from
   `AdministrationPeriod.grain` (`packages/shared/src/administration.ts:56`)
   and `startDate` (`:58`) — **never from the code**:
   - `MONTH` → *Tháng 03/2026* (the existing `common.monthLabel`, month
     zero-padded);
   - `QUARTER` → *Quý 4/2026* — the quarter number from the start month;
   - `YEAR` → *Năm 2026*;
   - `DAY` → *Ngày 05/03/2026* (the demo tenant holds 31 `DAY` periods);
   - any other grain → the raw code. (The database allows only `DAY`,
     `MONTH`, `QUARTER`, `YEAR` — `0002_master_data.sql:74` — but the type is
     `z.string()`, so the fallback exists.)

   Read the numbers from the `YYYY-MM-DD` string itself, not through
   `new Date()`, which shifts the date for a browser west of UTC.
   **Ruling, against `apps/web/AGENTS.md`'s "dates from the i18n layer":**
   every label is an i18n key with `{{day}}`, `{{month}}`, `{{quarter}}` and
   `{{year}}` parameters, the same pattern as `common.monthLabel`. Slicing the
   string only extracts the numbers; the i18n layer still formats them.
   `formatDate` is not used because it goes through `new Date()`
   (`apps/web/src/i18n.ts:924-926`). The orchestrator will run the label test
   under `TZ=America/Los_Angeles` at review; it must pass there too. Use the same
   label in the option list, the scoped notice, the scoped `<dd>` and the
   summary. For the scoped case, find the grain by looking `scope.periodId` up
   in `data.periods`; fall back to the raw `scope.periodCode` if it is absent.
   **Do not change `formatPeriodCode`**; other screens use it.
3. **The unit select lists only members of the selected hierarchy version.**
   A member is an entity id appearing as a child **or** a parent of any of that
   version's edges (`administration.ts:24-41`). *Tất cả đơn vị* stays first and
   stays the default for an unscoped version. An entity in no edge is not
   offered, because the API refuses it with `ISSUANCE_TARGET_INVALID`
   (`apps/api/src/data/issuance.repository.ts:373-379`). If the user changes
   the hierarchy version and the chosen unit is not a member of the new one,
   reset the unit to *Tất cả đơn vị*.
4. **Two steps: review, then confirm.** Pressing **`Phát hành`** no longer
   posts. It replaces the fields with a summary and the buttons
   **`Xác nhận phát hành`** (posts, exactly once), **`Quay lại`** (returns to
   the fields with every selection intact, posts nothing) and the existing
   cancel. This applies to every version, scoped or not — one code path. An
   error from the post is shown **inside the dialog on the summary step**, and
   the dialog stays open, as today.
5. **The summary states what will be created**, from data already in the
   dialog:
   - one unit chosen, or a scoped version: *1 hồ sơ* for that unit's name —
     the API forces a chosen parent's kind to `UNIT`
     (`issuance.repository.ts:361-365`), so a parent is still 1;
   - *Tất cả đơn vị*: the **UNIT** count and the **CONSOLIDATED** count for the
     **selected** hierarchy version, computed exactly as the API does —
     UNIT = the distinct member ids (item 3), CONSOLIDATED = the distinct
     parent ids (the `unit_targets` query in
     `apps/api/src/data/issuance.repository.ts`, `:322-340` at `90d8a84`). Say
     in a code comment that this mirrors that query, naming it by the CTE, not
     by line — DL1 is changing that file in parallel;
   - a hierarchy version with **no edges**: say it has no unit to issue to and
     disable **`Xác nhận phát hành`** — the API refuses it with
     `ISSUANCE_NOT_FOUND` (`issuance.repository.ts:380-386`);
   - always: the template `code · name`, the period label, the hierarchy
     version code, and one line saying that a unit already issued **this template
     version** for this period and scenario is skipped, not duplicated — the
     server's conflict key is `(tv_id, entity_id, period_id, scenario_id, kind)`
     (`issuance.repository.ts:408`), so a new version of the same template is
     not skipped.

   The counts are a **preview**. The result screen still reports the server's
   issued and skipped numbers, unchanged (`apps/web/AGENTS.md`, R5: the UI
   never presents a locally computed number as final).

## Rulings — implement, do not re-open

- **A scoped version's summary does not check that its unit belongs to the
  selected hierarchy version.** The generator scopes to a unit of the active
  structure; the rare mismatch is refused by the server with a 422, shown on
  the summary step.

- **Still no grain filter and no API change.** BRIEF-U2's ruling stands; the
  screen does not know which grain a template expects.
- **Counts and unit options come from the selected version's `edges`**, never
  from `data.entities` and never from `hierarchyVersions[0]`.
  `data.hierarchyVersions` holds non-`ACTIVE` versions too, newest first
  (`apps/api/src/data/administration.repository.ts:34-41`).
- **The summary is not a second request.** No dry-run endpoint, no new route.

## Out of scope — do not touch

`apps/api/`, `packages/`, `deploy/`, `founder docs/`, every other screen,
`formatPeriodCode`, `TemplateCatalogue.tsx`'s gate, and the shape of any API
response. No new dependency. **`UAT.md` is the orchestrator's** — it is
rewritten at merge.

## Acceptance

**Web tests** (`apps/web/test/`), each naming the wrong implementation it
rejects. Break the source on purpose, watch each go red, restore, rerun green.
Write edges as **parent→child**.

| Fixture | Rejects |
|---|---|
| an unscoped version opens with no period selected and the submit button disabled; choosing a period enables it | defaulting to the newest period, or to any period |
| periods whose **codes cannot be parsed** render from grain and start date: `MONTH` code `M-A` starting `2026-03-01` → *Tháng 03/2026*; `QUARTER` code `Q1-FY27` starting `2026-10-01` with `fiscalYear: 2027` → *Quý 4/2026*; `YEAR` code `FY-X` starting `2026-01-01` → *Năm 2026*; `DAY` code `D-X` starting `2026-03-05` → *Ngày 05/03/2026*; grain `WEEK` code `W-9` → *W-9* | labels parsed from the code (the quarter's digit disagrees with its start month on purpose), a year taken from `fiscalYear`, a missing zero-pad, or dropping an unknown grain |
| pressing `Phát hành` renders the summary and — **after awaiting pending promises** (the request fires only after `await clientConfig.getAccessToken()`, `apps/web/src/features/submissions/api.ts:99`) — has made **no** request; `Xác nhận phát hành` then posts **once**, and the body's `periodId`, `entityId` and `hvId` are the ones chosen, with the **older** of two periods chosen | a single-click issue, a double post, or posting a default while displaying the choice |
| `Quay lại` restores the fields with the unit and period still selected, and posts nothing | a back button that resets the form |
| over a hierarchy list whose **first** entry is a newer `DRAFT` version with edges root→A, root→E (3 unit, 1 consolidated), and whose `ACTIVE` version has edges root→A, root→B, A→A1, with a tenant entity **E** in no `ACTIVE` edge: *Tất cả đơn vị* summarises **4** unit and **2** consolidated; E is **not** in the unit select; choosing **A** summarises **1** | `entities.length` (5), `edges.length` (3), a fixed "1 consolidated", reading `hierarchyVersions[0]` (3/1, and offers E), offering E, or counting a parent as 2 |
| two `ACTIVE` versions, V1 (root→A, root→B) and V2 (root→C): choose **B**, switch the hierarchy to V2 → the unit resets to *Tất cả đơn vị*, the summary counts are V2's (2 unit, 1 consolidated), and the posted `hvId` is V2's | never resetting (posts a non-member and gets a 422), counting from the first `ACTIVE` version, or posting the first version's id |
| a selected `ACTIVE` version with **no edges**: the summary says there is nothing to issue and `Xác nhận phát hành` is disabled | a summary of "0" that still posts |
| a scoped version whose period code **cannot be parsed** (`QUARTER`, code `SCOPE-X`, start `2026-07-01`) shows *Quý 3/2026* in the notice and the summary, and its summary says 1 submission for the scoped unit | a scoped version skipping the confirmation, or a label parsed from `scope.periodCode` |
| every existing U2 fixture in `TemplateCatalogue.issuance.test.tsx` still passes | changing what they assert |

For that last row, three kinds of edit to the existing file are allowed and
nothing else: an explicit period choice where a test relied on the old
default; the confirm click where a test posts; and **edges added to the shared
`administrationPayload()`** (`:77` holds `edges: []`, which would now disable
the confirm), which changes data, not assertions. That payload holds only
`unitA` and `unitB`, and `:169` needs `unitA` to be a member, so the edge is
`unitA`→`unitB`. **One assertion may
change:** `:199` expects *"…Đơn vị A, kỳ 2026-Q1."* and becomes
*"…Đơn vị A, kỳ Quý 1/2026."* — requirement 2 changes that label. Say so in
the handback.

`pnpm lint`, `pnpm typecheck`, `pnpm -F web test` green.

**No delivery run this round** — nothing here adds a route, an endpoint or a
file served from the image. The orchestrator runs the delivery test once on
`main` after this round and DL1 merge. Say in your handback that you did not
run it.

## Ask first — stop, do not decide

- Any change outside `apps/web/`.
- A change to what the result screen reports.
- A new dependency.

Everything else is ordinary ambiguity: rule on it and record
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

The founder's migration stack owns ports 8080, 8081, 9000 and 5432 — do not
stop it, do not bind those ports, do not touch a container you did not start.
`pnpm -F web test` needs no database and no containers. Node `v22.18.0` via
`fnm` in every shell. Never type a password and never sign in to the app.
