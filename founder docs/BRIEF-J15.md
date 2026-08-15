# J15 — period visibility, overview identity, approval comment, admin tab

Source: five founder observations after UAT on the J13/J14 build (2026-08-15).

Everything in the "measured" column below was checked against the running demo
stack or read from the source before this brief was written. You do not need to
re-derive it — but **say so and stop if any of it is wrong**. A wrong brief costs
more than wrong code.

Report language: English or Vietnamese, your choice.

---

## Measured before writing

| Fact | How it was checked |
|---|---|
| The database holds **4 submissions in `2026-01`, 1 in `2026-02`, 10 in `2026-03`** | `SELECT` grouped by period on the demo database |
| Only `2026-03` has issuance events. `2026-01` and `2026-02` have **zero** | left join on `submission_event` where `from_state IS NULL AND to_state = 'DRAFT'` — counts were 0, 0, 10 |
| `/issuances/periods` requires that event, so it answers `["2026-03"]` only | read `apps/api/src/data/issuance.repository.ts:54–80`, then called the endpoint |
| **Both** the overview tab and the report tab read that one endpoint | `SubmissionProgressBoard.tsx:46` and `LiquidityReport.tsx:115`, both via `useIssuancePeriods()` |
| The overview list itself is **correct**: 10 items, all `DRAFT`, matching the database exactly | called `/issuances/progress` and compared against a `SELECT` |
| The progress item carries **no template** — `issuanceProgressItemSchema` has entity, kind, state, due date, last event, and nothing else | read the schema in `packages/shared` |
| The progress projection lives in `progress.repository.ts`, **not** in `issuance.repository.ts`, which only delegates to it | corrected after the round stopped on it — see §3 |
| `approveSubmissionRequestSchema.comment` is **already `.optional()`** | `packages/shared/src/api-contract.ts:456–461` |
| The admin nav item is a `disabled` button with the `settings` gear and no route | `apps/web/src/App.tsx:421–424` |
| The icon set has 17 names, `warning` being the newest | `apps/web/src/components/icons.tsx:3–20` |
| `DEMO_SHEET === 'Dòng tiền'` and the workbook's row-0 cell is also `'Dòng tiền'`; `DEBT_SHEET` and its row-0 cell are likewise identical | `publish.ts:18,131` and `publish-debt-plan.ts:13,82` |

**Ask first — do not decide alone:** the `submission` state machine · `audit_log`
and its hash chain · a new dependency or deployed service · anything
contradicting `AGENTS.md`. A defect found inside a danger zone that this brief
does not send you into is to be **reported, not fixed**.

---

## 1 — The PDF prints its title twice

Since J13 the PDF prints every row that carries content, which is what brought
the column headers and the activity headings back. It also brought back the
workbook's own title row — and in both seeded workbooks that row repeats the
sheet name the PDF already draws as its heading.

Fix in `apps/api/src/export/pdf.generator.ts` only: do not print a row whose
sole content is a cell whose text equals the sheet heading already drawn. Do not
change the seeded workbooks, the XLSX renderer, or the grid — the duplication is
a PDF rendering artefact and the fix belongs where it is produced.

Fixture, both directions, because only one of them is the bug:

- a sheet whose first content row repeats the sheet name → the title appears
  **once** in the model;
- a sheet whose first content row says something else → **both** the heading and
  that row appear.

## 2 — Periods before March are invisible, and the seed is why

The founder expected `2026-01` and `2026-02` in the period filters. He is right
that the data exists, and the filter is right to be showing what it shows: those
submissions were written straight into the table by the seed and never received
an issuance event, so by the system's own definition they were never issued.

The defect is the **seed**, not the query and not the UI. Fix it in
`packages/db/src/seed.ts`: every seeded submission gets its issuance event —
`from_state NULL → DRAFT` — timestamped before any other event that submission
already has. The seed already writes `submission_event` rows for the returned-
submission story, so follow that insert as the precedent.

**No schema change and no migration.** Seed data is explicitly move-fast in
`AGENTS.md`; the schema around it is not. If you find yourself needing a
migration, stop and say so.

Guard: a test asserting that **every** submission the seed creates has exactly
one issuance event. Enumerate from the table — a guard that reads a hand-written
list of submission ids tests the list, and the first one nobody remembers to add
passes in silence.

Expect the overview and report period selectors to offer three periods
afterwards, newest first, with `2026-03` still the default.

## 3 — The overview cannot tell two submissions apart

Not what the founder asked, found while checking what he asked. The overview
lists ten rows for `2026-03`, and they pair up: `PARENT / UNIT / DRAFT` appears
twice, `UNIT_A / UNIT / DRAFT` twice, and so on — one row per template, with no
template shown. Five pairs of visually identical rows, and nothing on screen says
which is the cash-flow form and which is the debt plan.

Fix: carry `templateCode` and `templateName` on the progress item, and show the
template in the overview table.

**Correction, 2026-08-15 — this brief named the wrong file, and the stop was
right.** `apps/api/src/data/issuance.repository.ts:50–52` only delegates
`getProgress`. The projection you must change is
`apps/api/src/data/progress.repository.ts:38–68`. I read the `getPeriods` query,
which genuinely does live in `issuance.repository.ts`, and assumed the progress
query sat beside it. It does not. Change `progress.repository.ts`; leave
`issuance.repository.ts` alone.

That file is still a **danger zone**. You are briefed into it deliberately, and I
review the diff line by line. Three constraints:

- add columns to the projection only. **Do not touch the entity scoping** — the
  `roleCode === 'PARENT_APPROVER'` branch and its `s.entity_id` filter at
  `progress.repository.ts:35–37` stay exactly as they are.
- reach the template the way the rest of the codebase does:
  `JOIN template_version tv ON tv.tv_id = s.tv_id` then
  `JOIN template t ON t.template_id = tv.template_id`, taking `t.code` and
  `t.name`. Both joins carry `tenant_id` like the `entity` join above them.
- extend the `ORDER BY` so the two rows of one entity have a stable, meaningful
  order — today they fall back to `s.submission_id`, which is arbitrary. Order by
  the template after `entity.code`.

The contract in `packages/shared` changes with it, so update the schema and its
fixture together.

Fixture: two submissions for the same entity, same kind, same state, different
templates — and an assertion that the response tells them apart. A fixture with
one template per entity would pass whether or not the fix works.

## 4 — The admin tab

Two separate things, and only one of them is code this round.

**What it will hold** is my call, and the answer is: entities and their
hierarchy, users and roles, periods and the working calendar. Those are the
administration surfaces this data model has and the SPA has nowhere to reach.
They are **not** in this round: there is no controller today exposing entity,
`app_user`, or period reads — I checked, the API has only catalogue, issuances,
reports, submissions and template endpoints — so building the screen means
building its read endpoints first. That is its own round, after UAT.

**This round**, make the tab stop looking broken:

- give it a purpose-built icon instead of the reused `settings` gear. Add one
  name to `IconName` and `paths`; do not repurpose an existing glyph.
- replace the dead `disabled` button with a real route whose page states plainly,
  through i18n keys, that administration is not open in this build and names the
  three areas above. A greyed-out button that swallows a click reads as a bug to
  a client; a page that says what is coming reads as a plan.

## 5 — An approval comment box, optional

Approving currently posts with no way to record why. Add a dialog on approve
with a comment field the approver may **leave empty and proceed**.

This is a web-only change: `comment` is already optional in the approve contract
and the API already stores it on the approval record. Do not touch the API.

Follow the existing comment UI on submit and return rather than inventing a
third pattern, and make sure a comment that is given reaches the processing
history the same way theirs do.

Fixture, both directions:

- approve with text → the request carries the comment;
- approve with the box left empty → the request carries **no** comment field and
  the approval still succeeds.

The second case is the requirement. A test that only covers the filled box would
stay green if the empty box started blocking the button.

---

## Acceptance

- `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test` green.
- Every new guard **watched red before its fix**, with the red output pasted in
  the report.
- Say what you could not do.

## Machine state

The founder's demo stack is running again and holds `8080`, `8081`, `5432` and
`9000` through his UAT window. `demo-up.sh` and `pnpm -F web dev` will not start;
do not stop his stack. `deploy/delivery-test.sh` can be moved to another ingress
port (`18080` has been used before) if you need it. Browser acceptance is mine,
not yours — that is my debt, not a gap in your work.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A forgotten dev server becomes a second `pg-boss` worker and eats export jobs.
That has cost this project three rounds already.
