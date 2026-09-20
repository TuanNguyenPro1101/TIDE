# BRIEF-U1 — group the submission queue and the template catalogue by template → period → entity

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Reviewed once by a second model (three faults, all fixed before
handout). Measured against local `main` at `4ac0da4`. The planning commit that
adds this brief and its prompt is necessarily one commit later; record that SHA
as your base.

Read in full: `AGENTS.md`, `apps/web/AGENTS.md`, `MEMORY.md`, and
`founder docs/UAT.md`'s M7a/M7b section (the data this is judged on).

## Why

The founder opened the migrated tenant, where the real shape of the product
finally shows: **27 entities, 2 quarters, one register, and one result
template per entity per quarter.** The template catalogue is a flat list of 50+
rows, and the submission queue is a flat list of 80+. His words: sort them by
level, collapsible, *biểu mẫu → kỳ → ban/đơn vị*, because more forms are coming
and every one of them is distributed to the same units every period.

This is a founder request, not an inference. Implement the shape; the details
below are the rulings.

## Scope — two screens, one grouping component

1. **`apps/web/src/features/submissions/SubmissionQueue.tsx`** (the *Hồ sơ*
   tab), grouped **template → period → entity**. The leaf is today's row,
   unchanged.
2. **`apps/web/src/features/templates/TemplateCatalogue.tsx`** (the *Mẫu biểu*
   tab). Its rows are template versions, which carry no period or entity of
   their own, so group by **template code → version**, newest version first.
   Do **not** invent a period axis by parsing template codes: the migration's
   codes happen to contain `2026-Q1`, and a screen that reads meaning out of a
   name is wrong the moment someone names a template differently.

The catalogue's data is already nested: `useTemplates()` returns templates each
carrying its `versions`, and `TemplateCatalogue.tsx:160` flattens them for the
table. Group from that nesting rather than re-deriving it.

Write the grouping as **one shared component** (for example
`apps/web/src/components/GroupedRows.tsx`) used by both, not two copies. It
takes the rows, a list of grouping levels (label + key function), and renders a
`<details>`-style disclosure per group with the count of rows inside it. Keep
each screen's existing table markup as the leaf.

## Rulings — implement, do not re-open

- **Collapsed by default at every level**, except when exactly one group exists
  at that level, which renders expanded. A first screen of 27 collapsed rows is
  the point of the change; a first screen of 27 expanded groups is the problem
  it fixes.
- **Filters and search still apply first**, then grouping. A group that has no
  matching row after filtering is not rendered. When a filter or a search term
  is active, groups render **expanded**, because the user has already narrowed
  to what they want to see.
- **Sorting stays inside the leaf.** The existing column sort orders rows
  within their group. Groups themselves are ordered by their own label:
  template by name, period by code descending (newest first), entity by name.
- **The group header's text is fixed**, so a fixture can assert it: the
  template level shows the template name, the period level the period code,
  the entity level the entity name, and the catalogue's template level shows
  `code · name` (the existing `templates.optionWithName` key).
- **The counts are per group** and state the number of leaf rows, not of
  subgroups.
- **Remember nothing across reloads.** No `localStorage`, no URL state. If the
  founder asks for a remembered expansion later, that is its own round.
- **Keyboard and screen readers:** the disclosure is a real button with
  `aria-expanded`, and the group's label is what a screen reader announces
  before the table it controls. The repo already keeps captions and
  `aria-label`s on every table; do not drop them.
- **Every visible string is an i18n key** (rule #10), including the group
  headers and the count. Vietnamese copy lives in `src/i18n.ts` beside the
  existing `queue.*` and `templates.*` keys.

## Out of scope — do not touch

`apps/api/`, `packages/`, `deploy/`, the export path, the report screens, the
grid, and the shape of any API response. This round adds **no** endpoint and
**no** query parameter: the data for both screens is already fetched in full.
No new dependency — no tree or table library. A defect you find in a danger
zone is reported, not fixed.

## Acceptance

**Tests** (vitest + testing-library, in `apps/web/test/`), each with the wrong
implementation it rejects written down:

| Fixture | Rejects |
|---|---|
| a queue of two templates × two periods × three entities renders three levels of disclosure, and the leaf rows of a collapsed group are **absent from the DOM**, not merely hidden | rendering everything and styling it away, which leaves the screen as slow and as noisy as before |
| expanding one group reveals exactly its own rows, and the sibling group stays collapsed | a single shared "expanded" flag |
| a group whose only matching row is filtered out is not rendered | filtering inside the leaf only |
| an active filter renders the remaining groups expanded | the collapsed default surviving a search, which hides the one row the user searched for |
| a level with exactly one group renders expanded | a blanket collapse |
| the group header states the leaf-row count, checked on a group with two subgroups of different sizes | counting subgroups, or counting the whole screen |
| the catalogue groups by template code and orders versions newest first | grouping by a parsed period |
| each disclosure is a button with `aria-expanded`, toggled by keyboard | a `div` with an onClick |

`pnpm lint`, `pnpm typecheck`, `pnpm -F web test` all green — and **expect to
touch the existing tests**, because collapsing by default removes leaf rows
from the DOM. This was measured, not guessed:

- `apps/web/test/App.test.tsx` seeds one template and one period across **four
  entities** (`listPayload`, around line 158), and clicks a leaf row's
  `Mở chi tiết` button at **16** call sites with no filter active.
- `apps/web/test/SubmissionQueue.test.tsx`'s third-sort-click test (around line
  206) reads every table row directly, over three entities.

**Ruling: expand the groups in those tests; do not re-fixture them down to one
entity.** Add one helper (for example `expandAllGroups()` beside the tests) that
clicks every collapsed disclosure, and call it where a test needs leaf rows.
Narrowing the fixtures to a single entity would make them pass by deleting the
very variety they were written to cover — three units in a sort test is the
assertion, not scenery. Say in the report how many call sites you touched.

The one thing that must **not** change is what those tests assert.

**See it.** Build the SPA and open it against the migration stack, which is the
only data set with the real shape (`tools/migration-up.sh`; ask the founder to
bring it up if it is down — **you never type a password, and the screens behind
the login are his to look at**). If you cannot reach a signed-in screen, say so
plainly in the report and prove the behaviour with the fixtures instead. Do not
claim a visual check you did not make.

## Ask first — stop, do not decide

- Any API or response change, or any new dependency.
- Any change to what a leaf row shows.
- A grouping key that would need a real entity or template name in the source.

Everything else is ordinary ambiguity: rule on it and record it as
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

`pnpm -F web test` needs no database and no containers. The founder's
migration stack may be running on 8080; do not stop it, and do not start a
second stack on the same ports. Node `v22.18.0` via `fnm` in every shell.
