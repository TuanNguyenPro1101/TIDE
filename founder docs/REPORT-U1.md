# REPORT-U1 — grouped submission queue and template catalogue

**Written by the orchestrator from the implementing agent's handback** (Sonnet
5, branch `feature/u1-grouped-lists`, planning SHA `0b24a46`, one commit
`9164fd4`). The agent could not write this file itself: its harness refuses
report files from a subagent. Everything below is its report, plus the
orchestrator's own verification at the end.

## Outcome

Both screens render a shared `GroupedRows` component
(`apps/web/src/components/GroupedRows.tsx`). The queue groups template →
period → entity; the catalogue groups by template code with versions newest
first. A group collapses by default unless it is the only group at its level
or a filter/search is active, and a collapsed group's rows are **absent from
the DOM**, not hidden with CSS.

Changed, all under `apps/web/`: the new component, `SubmissionQueue.tsx`,
`TemplateCatalogue.tsx`, one i18n key (`grouping.count`), token-only CSS, and
the tests below. Nothing outside `apps/web/`.

## Acceptance

Every fixture in the brief's table was implemented and watched red against a
deliberate break, then restored:

| Fixture | The break that turned it red |
|---|---|
| three disclosure levels, collapsed rows absent from the DOM | rendering the body always and hiding it with `display:none` — 4 of 7 cases red |
| expanding one group reveals only its rows | lifting the `useState` so siblings share it — 3 of 7 red |
| a filtered-out group is not rendered | covered with the next row |
| an active filter renders groups expanded | hardcoding `forceExpanded={false}` |
| a level with one group renders expanded | ignoring `singleGroup` |
| the header counts leaf rows | counting distinct next-level keys — 7 against 2 |
| the catalogue groups by code, newest version first | removing the version sort; then grouping by a parsed `2026-Q1` substring, which merged two templates |
| the disclosure is a real keyboard button | swapping it for a `div` with `onClick` — 6 of 7 red |

New tests: `GroupedRows.test.tsx` (7), `SubmissionQueue.grouping.test.tsx` (6,
over a 2 × 2 × 3 shape), `TemplateCatalogue.grouping.test.tsx` (1), and a
shared `expand-groups.ts` helper.

Existing tests touched: 16 call sites in `App.test.tsx` gained
`expandAllGroups()` before clicking a row, with no assertion changed; one test
in `SubmissionQueue.test.tsx` was rewritten (see the ruling); `templates.test.tsx`
untouched.

## The agent's ruling, and it found a conflict in my brief

> **Ruling:** keep "groups are ordered by name" and rewrite the entity-sort
> test — *because the brief's two instructions cannot both hold.* Cost if
> wrong: re-opening group-order-follows-sort is a contained change to one
> compare function.

The brief said groups are ordered by label (entity by name, do not re-open)
**and** that the existing third-sort-click test needed only an expand call
added. Once entity is a grouping level, each entity sits in its own group in
name order, so the entity column's sort button cannot move a row out of its
group — and the test's very first assertion, an insertion order of
B, A, C, fails before any click. The agent proved that by running it. The test
now asserts what is true: entity groups stay in name order through every
click.

**That conflict was mine.** A brief that fixes group order by name and also
promises a sort test is unaffected is contradicting itself, and I did not see
it in two readings or in the review round.

## What the agent could not do

No signed-in screen. It is not allowed to type a password, and the founder's
migration stack was up on 8080 throughout; it did not start a second stack and
did not claim a visual check.

## Orchestrator verification

Ran in the agent's worktree: `pnpm lint`, `pnpm typecheck`, and
`pnpm -F web test` (24 files, 149 tests) all green. Two breaks of my own, both
red and both restored: defaulting a group to expanded (8 tests red) and
removing the filter's force-expand (2 red).

**One consequence to watch, found by reading the leaf:** each leaf renders a
full table with its own header row. On the real data a (template, period,
entity) group holds exactly **one** submission, so the queue paints a
nine-column header above every single row. It matches what the brief asked
for; whether the entity level earns its click is a question for the founder,
and dropping it is a small follow-up.
