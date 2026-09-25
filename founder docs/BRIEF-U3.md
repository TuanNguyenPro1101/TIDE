# BRIEF-U3 — the issue dialog must not issue on one careless click

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Measured against local `main` at `90d8a84`. The planning commit that
adds this brief and its prompt is necessarily one commit later; record that SHA
as your base. DL1 (`BRIEF-DL1.md`) runs in parallel in another worktree and
touches only `apps/api/` and `deploy/`; this round touches only `apps/web/`.

Read in full: `AGENTS.md`, `apps/web/AGENTS.md`, `MEMORY.md`,
`founder docs/BRIEF-U2.md` (the dialog you are changing) and
`founder docs/UAT.md`'s *U2* section (the warning this round removes).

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

Nothing can undo it from the screen: a parent approver has no transition on a
foreign unit's `DRAFT` (`apps/api/src/submission/action-authorization.ts:52-59`, the `else` arm: a
foreign `DRAFT` gets `[]`)
and 25 of the 27 units have no user. The API does not check period grain, and
BRIEF-U2 ruled the screen must not filter by it either — that ruling stands.
This round makes the choice **deliberate and legible** instead.

## Scope — `apps/web/src/features/templates/IssueDialog.tsx` and its tests

1. **No default period for an unscoped version.** The period select opens on
   an empty placeholder option (*"Chọn kỳ"*), and the submit button stays
   disabled until a real period is chosen. A scoped version keeps its locked
   period exactly as today.
2. **Every period label states its grain**, inside this dialog: `MONTH` →
   *Tháng 12/2026* (the existing `common.monthLabel`), `QUARTER` →
   *Quý 4/2026*, `YEAR` → *Năm 2026*. Choose the form from
   `AdministrationPeriod.grain` (`packages/shared/src/administration.ts:56`) and
   take the month, quarter number and year from `startDate` (`:58`) — never by
   parsing the code. Use the same label in the option list, the
   scoped notice and the scoped `<dd>`. **Do not change `formatPeriodCode`** in
   `src/i18n.ts`; other screens use it and are out of scope.
   The scope's `periodCode` has no grain field; find the grain by looking up
   `scope.periodId` in `data.periods`.
3. **Two steps: review, then confirm.** Pressing **`Phát hành`** no longer
   posts. It replaces the fields with a summary and two buttons,
   **`Xác nhận phát hành`** (posts, exactly once) and **`Quay lại`** (returns to
   the fields with every selection intact, posts nothing). This applies to
   every version, scoped or not — one code path.
4. **The summary states what will be created**, from data already in the
   dialog:
   - one unit chosen, or a scoped version: *1 hồ sơ* for that unit's name;
   - *Tất cả đơn vị*: the **UNIT** count and the **CONSOLIDATED** count for the
     selected hierarchy version, computed from `hierarchyVersion.edges`
     (`administration.ts:24-41`) exactly as the API computes them — UNIT =
     the distinct entity ids appearing as a child **or** a parent of any edge,
     CONSOLIDATED = the distinct parent ids
     (`apps/api/src/data/issuance.repository.ts:322-340`). Say in a code
     comment that this mirrors that query and where it lives.
   - always: the template `code · name`, the period label from item 2, and the
     hierarchy version code; and one line saying that entities already issued
     for this period are skipped, not duplicated.

Every visible string is an i18n key beside the existing
`templates.issuance.*` keys (rule #10).

## Rulings — implement, do not re-open

- **Still no grain filter and no API change.** BRIEF-U2's ruling stands; the
  screen does not know which grain a template expects.
- **Counts come from `edges`, never from `data.entities.length`.** The tenant's
  entity list and the hierarchy's members are different sets.
- **The summary is not a second request.** No dry-run endpoint, no new route.
- **The result screen is unchanged**: issued and skipped counts as today.

## Out of scope — do not touch

`apps/api/`, `packages/`, `deploy/`, every other screen, `formatPeriodCode`,
`TemplateCatalogue.tsx`'s gate, and the shape of any API response. No new
dependency. `tools/issue-quarter.sh` is untouched.

## Acceptance

**Web tests** (`apps/web/test/`), each naming the wrong implementation it
rejects. Break the source on purpose, watch each go red, restore, rerun green.

| Fixture | Rejects |
|---|---|
| an unscoped version opens with no period selected and the submit button disabled; choosing a period enables it | defaulting to the newest period, or to any period |
| a tenant holding one `MONTH`, one `QUARTER` and one `YEAR` period renders *Tháng 12/2026*, *Quý 4/2026*, *Năm 2026* | raw codes, or a label parsed from the code instead of `grain` — give the quarter a code that does **not** match `YYYY-Qn` (e.g. `Q4-FY26`) with `grain: 'QUARTER'` and a start date in October, so a parser cannot produce the right label |
| pressing `Phát hành` renders the summary and makes **no** request; only `Xác nhận phát hành` posts, once | a single-click issue, or a double post |
| `Quay lại` restores the fields with the unit and period still selected, and posts nothing | a back button that resets the form |
| with *Tất cả đơn vị* over a hierarchy of edges root→A, root→B, A→A1, and a tenant entity list that also holds an entity **E** in no edge, the summary says **4** unit submissions and **2** consolidated | `entities.length` (5), `edges.length` (3), or a fixed "1 consolidated" |
| a scoped version's summary says 1 submission for the scoped unit and its period label, with the grain from `data.periods` | a scoped version skipping the confirmation, or showing the raw period code |
| every existing U2 fixture in `TemplateCatalogue.issuance.test.tsx` still passes, with an explicit period choice added where it relied on the old default and the extra confirm click added where it posts | changing what those fixtures assert |

`pnpm lint`, `pnpm typecheck`, `pnpm -F web test` green.

**No delivery run this round** — nothing here adds a route, an endpoint or a
file served from the image. The orchestrator runs the delivery test once on
`main` after this round and DL1 merge. Say in your handback that you did not run
it.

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
