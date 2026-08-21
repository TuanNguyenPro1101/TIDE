# Brief P8 — the screen opens on a period nobody reported in, and two strings never reached the locale table

One round, one worktree, one branch. Four items, one of which changes the API
contract and has already been decided.

---

## Revision and machine state

Branch from `main` as you find it; `origin/main` is `fad5677`.

**CI is red** on `Kubernetes delivery path` for F21 — a recalculation that
outran the 30-second `statement_timeout` on the runner. That is P5's subject.
Not yours. Do not push.

Measured today: lint and typecheck clean, `pnpm -F api test` 255, `pnpm -F web
test` 116. Ports 8080, 8081, 5432, 9000 are free; Docker is up. `pnpm -F api
test` needs PostgreSQL on 5432 (`docker compose up -d postgres` from the primary
checkout); the integration files create and drop their own databases.

You may open the integrated browser and sign in with `parent-demo`,
`unit-a-demo`, `unit-b-demo`, `unit-c-demo`; the password is printed by
`demo-up.sh`.

---

## Part A — the liquidity report opens where there is nothing to see

`LiquidityReport.tsx:122-124` selects `options[0]`, and
`issuance.repository.ts:76` orders periods by `MIN(event.at) DESC` — most
recently issued first. The report reads **approved** figures
(`liquidity-report.repository.ts:97-98`: `submission.state = 'APPROVED' AND
submission.is_current = TRUE`). A period that was just issued has none by
definition, so the first screen a parent approver sees is a table of *Chưa báo
cáo*.

**The decision is already taken** — the founder chose it on 2026-08-21, so do
not redesign it: **add a flag to the period option** saying whether that period
has anything the report can show, and default the SPA to the most recent period
that does.

`issuedPeriodOptionSchema` (`packages/shared/src/period-cycle.ts:94-99`) carries
`periodId`, `code`, `scenarioId`, `issuedAt` and nothing else, so this is a
contract addition. That is approved for this round and only this field.

Two things decide whether this works:

1. **Compute the flag from the same predicate the report uses.** If the flag
   says "has data" from a different source — any submission, any state, facts
   without the `is_current` join — you will produce a period that is marked
   populated and renders empty, which is worse than today because it looks like
   a bug rather than an empty period. The condition belongs beside the report's
   own, and the query lives in `apps/api/src/data/` — a **danger zone**, so
   keep the change to the smallest possible addition and expect line-by-line
   review.
2. **Handle "no period has any".** In a fresh demo nothing is approved at all,
   so the flag is false everywhere and there is nothing to fall back to. The
   screen must then say plainly that no period has approved figures yet —
   through an i18n key, not a blank table. **This is the state the founder will
   most likely be in when demonstrating**, so it is the case that matters most,
   not the happy one.

Scope also to the caller: a `UNIT_APPROVER` and a `PARENT_APPROVER` do not see
the same figures, so the flag must be computed in the caller's scope, the same
way the report is. A flag computed tenant-wide would tell a unit that a period
has data it cannot see.

## Part B — two labels bypass the locale table that is already there

`apps/api/src/export/pdf.generator.ts:160-161`:

```ts
{ label: 'đơn vị', value: … },
{ label: 'kỳ', value: … },
```

The register says a locale catalogue for server output is needed. **It already
exists**, eight lines above, at `:47` — `PDF_PROVENANCE_LABELS`, with a comment
describing it as one locale table. Every other label in that block goes through
it. So this is not a new mechanism; it is two strings that never joined the one
we have.

Move them in. Then do the part that stops the third one appearing: the guard
`tools/eslint-rules/no-hardcoded-display-strings.mjs` treats JSX as the whole
display surface, and a PDF is rendered on the server where no JSX exists.
Extend it to cover the export generators — **the generators, not all of
`apps/api`**; a sweep over server code would drown in identifiers, log messages
and SQL, and a guard that cries wolf gets disabled.

Ship it with a negative fixture that has been watched to fail, beside the
existing ones in `tools/eslint-tests/`.

## Part C — an orphaned key

`historyActorTechnical` (`apps/web/src/i18n.ts:412`) has had no caller since D3.
Delete it. If lint or a test depends on the key count, say so rather than
leaving it.

## Part D — report, do not fix

`submission.repository.ts:1424` **and** `:1449` — note there are **two** —
return `NULL::text AS actor_name` from a mutation, so an event returned straight
from a write always reports an empty actor name. No screen renders it today, so
it is a trap rather than a defect, and it sits in a danger zone this round is
already entering once for Part A.

**Do not fix it here.** Write into the report what the correct value would be
and whether both sites can get it from the row they already have — that is what
lets it be briefed properly later.

---

## Acceptance

Fixtures with watched-red controls; paste each failing output.

1. The flag is true for a period with an approved, current submission in the
   caller's scope and false otherwise. **The control that matters**: a period
   with a submission in every state *except* `APPROVED` must be false. A flag
   that is true whenever a period has any submission passes a weaker fixture and
   is wrong.
2. Two subjects, not one: a unit and the parent, where the period has approved
   data the unit cannot see. The flag must differ between them. *(A single-scope
   fixture passes whether or not the scope predicate exists — this project has
   shipped that mistake twice.)*
3. The SPA defaults to the most recent period whose flag is true.
4. **No period has data**: the screen says so, in Vietnamese, through a key.
5. Part B: the two labels come from the table, and the extended lint rule
   reddens on a fresh hardcoded label in a generator.

Then `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F web test`.

**Browser leg, required.** Part A changes the first screen a parent sees. Bring
up `./tools/demo-up.sh`, sign in as `parent-demo`, open the liquidity report,
and capture what it shows on a fresh demo — where nothing is approved. Then
approve one submission and capture it again. **One screenshot per step, named
for what is in it**; if a step cannot be captured, name the file
`-not-captured` and say why. Run `./tools/demo-down.sh` afterwards.

**`UAT.md` moves** — Part A changes what is on screen and the script must say
what the report now opens on, including the empty case.

Run the delivery test once on `TIDE_INGRESS_PORT=18080`; it is currently
expected to fail on the forced-queue leg for F21, so report **where** it failed
and confirm it is that leg and not something you introduced.

---

## Ask first

Any contract field beyond the one approved above · a second change in
`apps/api/src/data/` · a new dependency · widening the lint rule beyond the
export generators · anything that changes what the liquidity report *computes*
rather than which period it opens on.

## Reporting

What changed, the rule IDs, every control's output, the screenshots, the Part D
written answer, and **what you could not do**. Commit on your own branch; do not
commit to `main`, do not merge, do not push. Before handing back:
`tools/agent/dispose.sh`, `./tools/demo-down.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.
