# UX1 — make the SPA read like enterprise software, not like a demo

You are a senior engineer with design judgement. This brief gives you context,
constraints and a definition of done. It does not tell you what to draw.

## Read first

`AGENTS.md`, then `apps/web/AGENTS.md`. Precedence is `AGENTS.md` >
`founder docs/ENGINEERING-DECISIONS.md` > this brief. If this brief contradicts
those, stop and say so.

`founder docs/UX-FINDINGS.md` is a list a previous round produced. Treat it as
input, not as a work order — some of it you will disagree with.

## What the product is

Monthly cash-flow forecasting for an oil & gas corporation: a parent company,
18 member units, roughly 5,000 users at target. Phase 1 runs with 3 pilot
units. It replaces a network of interlinked Excel workbooks.

The users are accountants, treasury staff and controllers. They live in
spreadsheets all day. They are not delighted by whitespace; they are looking for
a number, a status, and the next thing they must act on. The product is on
screen during working hours, not visited once.

Vietnamese is the product language. Every visible string goes through an i18n
key — that is rule #10 and there is a lint rule enforcing it.

## The problem, stated precisely

The founder's words: it should be consistent across screens, feel enterprise-
grade, and not feel designed by an AI.

**Do not go looking for a CSS hygiene problem. There isn't one — I measured.**
`apps/web/src/styles.css` has **zero** hardcoded hex colours and **zero**
`rgb()` literals; every `border-radius` and every `font-size` resolves through a
token; there is exactly **one** box-shadow value in the whole sheet; there are
769 `var(--…)` usages. `apps/web/src/design/tokens.css` is a real token system
with a type scale, a spacing scale, status colours and a reduced-motion block.
Rebuilding that layer would burn the round on something already done.

What actually produces the "AI designed this" feeling here is **composition,
density and voice**:

1. **Every screen opens with the same three-line preamble** — an uppercase
   kicker, an `h1`, then a sentence explaining what the screen is. It is on 9 of
   9 screens. Real enterprise tools name the screen once and get out of the way.
2. **The copy narrates the obvious.** "Theo dõi các hồ sơ cần xử lý trong kỳ."
   under a heading that already says *Danh sách hồ sơ* tells a treasury
   accountant nothing they did not know.
3. **Everything is a white card on a canvas, with one elevation.** Chrome and
   data get the same visual weight, so nothing is emphasised.
4. **Density is wrong for the job.** In a full desktop viewport the submission
   list shows three rows, and cells wrap: an entity name breaks over two lines, a
   template name over three. Someone reconciling 18 units scrolls constantly.
5. **The table overflows horizontally and truncates its own row action** — the
   "Xem chi tiết" affordance is cut off at common widths.
6. **Status is carried by a coloured pill alone**, which is the same weight for
   "Bản nháp" as for "Đã trả lại", though only one of them needs someone to act.

Those six are observations, not instructions. You may conclude some are fine.

## Scope

The web SPA's presentation layer: `apps/web/src/`. Every screen — submission
queue, submission detail and its grid workspace, the overview board, the
liquidity report, the template catalogue and editor, the administration page,
and the shared shell and components in `apps/web/src/components/`.

## Hard constraints

- **No behaviour changes.** No new features, no changed flows, no altered
  validation, no API or contract change, no data-model change. If a UX problem
  can only be fixed by changing behaviour, write it down and leave it.
- **Danger zones are out of bounds**: `packages/db/`, `apps/api/src/data/`,
  `packages/calc-engine/`. So is `packages/grid/`'s engine boundary — no
  `@univerjs/*` import may appear outside the two packages allowed by rule #7.
- **Do not weaken a test to make a restyle pass.** Several assertions in
  `apps/web/test/` are load-bearing guards from earlier rounds — the min-cash
  alert's `data-testid="minimum-cash-alert"`, the three-state sort order, the
  header-collision assertions, the actor-scoped edit metadata. If your markup
  changes, update the test so it asserts **the same behaviour** through the new
  markup. Deleting or loosening an assertion is a failed round, not a green one.
  I diff the test files specifically for this.
- **Settled decisions stay settled**: money is rendered by the renderer, never
  frozen into a template (D24); period captions come from the period, not the
  workbook; the number formats and the negative-sign placement were fixed
  deliberately. Do not reopen them.
- Keep the reduced-motion handling. Do not add animation that carries meaning.
- No new dependency. A component library is **Ask first** and the answer is
  almost certainly no.

## Deliverables

**1. `founder docs/UX-REVIEW.md`, written before you change code.**

A screen-by-screen inventory: what each screen is for, who is on it, what the
user's first action is, and where the current design gets in the way. Then the
decisions you are taking — the patterns you are standardising on, stated once,
each with the reason. This document is the round's main artefact; the code is
its consequence. If the two disagree later, the document is what we argue about.

**2. The implementation.**

Consistency is the point: one heading pattern, one table pattern, one empty
state, one error placement, one form-control rhythm, one focus treatment — used
everywhere, not four variations that each look reasonable alone.

**3. Evidence.**

Before/after captures of every screen you touched, at 1440×900, one file per
screen per state, named for what is in it. If a screen cannot be captured, name
the file `-not-captured` and say why. One capture per step: a screenshot filed
under a step it does not show is worse than a missing one.

## Definition of done — measurable, not taste

- The submission queue shows at least **12 rows** above the fold at 1440×900
  with no horizontal scrolling and no wrapped cell in the entity, period, state
  or version columns.
- **No screen truncates a primary row action** at 1280px wide.
- Still **zero** hardcoded colours and **zero** hardcoded display strings — the
  lint rule covers the second, and I will re-run the first measurement.
- Text contrast ≥ **4.5:1**, and every interactive element has a visible focus
  state reachable by keyboard. Say how you measured, not that you checked.
- Tab order through each screen follows reading order; the grid remains
  reachable and escapable by keyboard.
- Every heading block that survives earns its description sentence. If the
  sentence repeats the heading, it is gone.
- `pnpm lint && pnpm typecheck && pnpm -F web test && pnpm -F api test` green.
- No assertion deleted or loosened. If a test changed, the report says which and
  why, and what it still proves.

## Machine

**The machine is yours for this round.** The founder's demo stack will be down,
so `8080`, `8081`, `5432` and `9000` are free: run `./tools/demo-up.sh`, open
`http://localhost:8080/` and work against a real running system with real data —
ten submissions for `2026-03` across two templates, plus seeded history in
`2026-01` and `2026-02`. Logins are printed by the script.

You cannot do this round without looking at the app. A design round judged from
source is the failure mode this brief exists to avoid.

Work in your own worktree (`tools/agent/worktree.sh new ux1`), never on `main`,
and never commit or merge to `main` yourself.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A forgotten dev server becomes a second `pg-boss` worker and eats export jobs.

## What I want in the report

What you changed and why · which of my six observations you rejected and what
you saw instead · what you could not do · which tests you touched and what they
still prove · where you think the design is still weak and what the next round
should take.

A finding you report and do not fix is worth more than a fix I did not ask for.
