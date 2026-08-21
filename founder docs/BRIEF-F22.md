# Brief F22 — a unit's approval makes the liquidity report refuse the figures it just produced

One round, one worktree, one branch. **Part A is confirmation and is mandatory —
it may refute this brief, and that is a good outcome. Part B is the fix, decided
on 2026-08-21, and it does not start until Part A has confirmed the mechanism.**

This is the only open item that can break the PoC demonstration during its most
persuasive moment: unit submits, parent approves.

---

## Revision and machine state

Branch from `main` as you find it. `origin/main` is behind — **fourteen commits
are local and unpushed**, including P6, P7 and P8. Take `main`, not `origin/main`.

**CI is red** on `Kubernetes delivery path` for F21 — a recalculation that
outran the 30-second `statement_timeout` on the runner. Not yours. Do not push.

Measured today, after P6–P8 merged: `pnpm lint`, `pnpm typecheck` clean,
`pnpm -F api test` 264, `pnpm -F web test` 118.

Ports 8080, 8081, 5432, 9000 are free; Docker is up. `pnpm -F api test` needs
PostgreSQL on 5432 — `docker compose up -d postgres`; the integration files
create and drop their own databases. You may open the browser and sign in with
`parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`; the password is
printed by `demo-up.sh`.

---

## What was observed

During P8's browser leg, on a disposable demo stack: a `UNIT_A` submit
succeeded, and the approval attempt ended with **`Không xác định được tiền tệ
gốc.`** — `CURRENCY_UNRESOLVED` — visible on screen.

## What I traced, and why you must not trust it

`CURRENCY_UNRESOLVED` is raised in **the liquidity report**, not in the approval
path: `apps/api/src/data/liquidity-report.repository.ts:204` and `:221` throw
when one `(entity, period, indicator)` coordinate carries two different currency
codes, comparing `row.currency_code ?? ''`.

The mechanism I believe is behind it, from three files:

1. The seed writes money facts as **`'VND'`** — `packages/db/src/seed.ts`, every
   `fact_value` insert.
2. The opening-balance loader also declares **`'VND'`** —
   `apps/api/src/demo/opening-balances.ts:65`.
3. **Neither demo template declares a currency at all.** `grep -c currencyCode`
   returns **0** for both `apps/api/src/demo/publish.ts` and
   `apps/api/src/demo/publish-debt-plan.ts`, and `binding.service.ts:248` reads
   `currencyCode: declaration.currencyCode ?? null`. So every binding those
   templates publish owns its coordinate with a **null** currency.

Currency is part of the live-row key (`0017_currency_coordinate.sql`). So facts
written at approval through the demo templates land at `NULL`, beside seeded
facts at `'VND'`, at the same coordinate — and the report's guard fires.

That would also explain why a fresh demo report renders: the only approved data
is the seeded `UNIT_C` submission, all `'VND'`. Approving a *new* unit is what
introduces the null-currency rows.

**This is my trace, not a measurement.** My traces have been wrong repeatedly
this month — most recently in the P8 brief, where I asserted a fresh demo has
nothing approved and the seed says otherwise. So:

## Part A — confirm or refute the mechanism, before changing anything

Reproduce on a disposable stack and answer four questions with evidence:

1. **Does the approval itself succeed?** The error is raised by report code, so
   the likely shape is that `submission.state` became `APPROVED` and the report
   then refused the data. Check the row and the `submission_event`, not the
   screen.
2. **What is actually at the coordinate?** Query `fact_value` / `fact_current`
   for the entity, period and indicator involved and report the distinct
   `currency_code` values, with counts and where each row came from
   (`created_by`, `submission_id`).
3. **Which side is null?** Confirm or refute that the approval-written rows carry
   `NULL` and the seeded rows carry `'VND'`.
4. **What does the user actually see, and where?** Is the report page unusable
   for that period, for every period, or only for the affected unit? Is the
   parent's consolidated view affected? Does `DEBT_PLAN` show the same?

Capture the screen at the moment it fails — **one screenshot per step, named for
what is in it**, and `-not-captured` with a reason where a step cannot be
captured.

**If the mechanism is not what I described, stop after Part A and say so.** That
is a good outcome and it is why Part A exists.

## Part B — the fix, decided on 2026-08-21

The founder chose **(a) and (b) together**: repair the demo data *and* add the
guard that stops the class coming back. Do both. A third option — making the
report tolerate mixed currencies — was considered and **rejected**, and it is
named here so nobody proposes it later as the easy fix: the guard is correct,
two currencies at one coordinate is a real ambiguity, and D24 exists because a
converted value must never be stored. Hiding it trades a visible refusal for a
silently wrong figure.

### (b) — refuse at publish time

**A binding that owns a fact on a `MONEY` indicator must declare a currency.**

Everything this needs is already in the publish path, so do not build new
machinery:

- `indicator.value_type` is `NOT NULL` and one of `MONEY | RATIO | QUANTITY |
  COUNT` (`0002_master_data.sql`), so `MONEY` is the discriminator — do not
  invent another.
- `binding.service.ts:355` already calls `getIndicators(...)` and builds
  `indicatorById`; `indicator.valueType` is already read at `:247`.
- The declaration loop from `:368` already has the indicator in hand and already
  pushes `TemplateIssue`s carrying `sheetName` and `cellRef`, which is what
  tints the offending cell in the designer.
- Four neighbouring precedents to copy rather than re-invent: the missing
  indicator at `:403`, the unimplemented agg method at `:428`, `WRITE` on a
  parent indicator at `:438`, and `WRITE` on a `DERIVED_ONLY` indicator at
  `:447`.

So this is a new check inside an existing loop, plus one issue code and one i18n
key. **It is not a schema change, not a migration, and not a data-layer change.**
If you find that it is, stop and say so — that would mean this brief is wrong.

Owning a fact is `sourceType !== null`; a non-owning read must **not** be
refused, and a fixture must prove that, or the rule will block every template
that merely displays a figure.

### (a) — the two demo templates

`apps/api/src/demo/publish.ts` and `apps/api/src/demo/publish-debt-plan.ts`
declare no currency anywhere. Once (b) exists they will stop publishing, and
`pnpm -F api publish:demo` and `./tools/demo-up.sh` will say so loudly — which is
the point. Give their money bindings the currency the rest of the demo already
uses, `'VND'`, matching `seed.ts` and `opening-balances.ts:65`.

**Do both in this round.** Shipping (b) without (a) leaves the demo unable to
come up, and that is not a state to hand back.

### The rows already written

Facts written at approval before this fix carry `NULL` and are `INSERT`-only
(rule #1) — they cannot be updated or deleted, and this round must not try.
Report what you think should happen to an existing demo database: whether
`demo:reset` is sufficient, and whether a real deployment could ever be in this
state. **Report only. Any answer touching existing facts is Ask first.**

---

## Acceptance

Part A: the four answers with their evidence, and the screenshots.

Part B: fixtures with watched-red controls, `pnpm lint`,
`pnpm typecheck`, `pnpm -F api test`, `pnpm -F web test`, and a **browser
witness of the whole flow that failed** — unit submits, parent approves, the
liquidity report renders the newly approved figure. That last step is the round's
real deliverable; a green suite over this would prove very little, because the
suite was green while this was broken.

`UAT.md` moves only if what a person sees changes.

Run the delivery test once on `TIDE_INGRESS_PORT=18080`; it is currently expected
to fail on the forced-queue leg for F21, so report **where** it failed and
confirm it is that leg.

---

## Ask first

Anything in `apps/api/src/data/` beyond reading · a migration or schema change ·
a change to `IFileStore`/`WorkbookFileStore` · a currency conversion of any kind,
anywhere · changing what the report computes rather than what it accepts · a new
dependency.

## Reporting

The Part A answers, every control's output, the screenshots, and **what you could
not do**. Commit on your own branch; do not commit to `main`, do not merge, do
not push. Before handing back: `tools/agent/dispose.sh`, `./tools/demo-down.sh`,
and `ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.
