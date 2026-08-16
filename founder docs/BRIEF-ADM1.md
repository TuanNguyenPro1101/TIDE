# ADM1 — the administration screens, read-only

The administration tab currently renders a page that says the module is not
open and names three areas. This round builds those three areas, **read-only**.

## Read first

`AGENTS.md`, then `apps/api/AGENTS.md` and `apps/web/AGENTS.md`. Precedence is
`AGENTS.md` > `founder docs/ENGINEERING-DECISIONS.md` > this brief. If this
brief contradicts them, stop and say so — that stop is the protocol working.

## Measured before writing

Checked against the running demo database and the source, not remembered. If any
of it is wrong, say so and stop.

| Fact | Where |
|---|---|
| `entity` has `entity_id, tenant_id, code, name, entity_type, valid_from, valid_to, created_at`. It has **no parent column** | live `information_schema` |
| The hierarchy is **versioned**: `hierarchy_version(hv_id, code, status, valid_from, valid_to, created_at)` and `entity_edge(hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)` | live schema; 1 version and 3 edges seeded |
| `app_user` has `user_id, tenant_id, external_subject, entity_id, role_code, is_active, display_name`. `display_name` is **nullable** — J8 added it that way on purpose | live schema |
| Only **two** role codes exist in data: `PARENT_APPROVER`, `UNIT_APPROVER`. There is **no admin role** | `select distinct role_code from app_user` |
| `period` has `period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed` | live schema |
| `working_calendar` has `tenant_id, cal_date, is_working_day, day_type, office_open, office_close` | live schema |
| **All six tables already have `SELECT` granted to `tide_app`** | `information_schema.role_table_grants` |
| `apps/api/src/data/app-user.repository.ts` already exists but only exposes `findActiveByExternalSubject` — it is the auth lookup, not a listing repository | source |
| `roleCode` is on the request context and comes from `app_user`, never from JWT claims | `apps/http/request-context.ts:13` |

Because the grants exist, **this round needs no migration**. If you find
yourself writing one, stop and say why.

## Decisions I am making, so you do not have to

**Who may see these screens: `PARENT_APPROVER` only.** There is no admin role
and this round does not invent one — a new role means Keycloak realm seed plus a
new authorisation concept, which is **Ask first** and a separate decision. The
parent approver is the corporate-level user and is the closest correct fit
today. A real `ADMIN` role is a later decision; note it, do not build it.

**Read-only, with no exceptions.** No create, edit, deactivate or reassign, on
any of the three areas. Administration that can write is a much larger round
with an audit story attached, and this one is about giving the corporate user
sight of the configuration the system is already running on.

**The hierarchy is shown as a version, not as a naked tree.** `entity_edge`
carries `ownership_pct` and `method`; those are consolidation inputs and hiding
them would misrepresent what the system does. Show the version's `code`,
`status` and validity, then its edges.

## Scope

Three areas, matching the three lines already on the page:

1. **Đơn vị và phân cấp tổ chức** — the entities, and the hierarchy version with
   its edges, ownership percentage and consolidation method.
2. **Người dùng và vai trò** — the users: display name where present, the entity
   they belong to, the role code, and whether they are active.
3. **Kỳ và lịch làm việc** — the periods with grain, dates, fiscal year and
   closed flag, and the working calendar: which days are working days, the day
   type, and office hours where set.

## The API

Follow the `catalogue` module as the precedent — controller (21 lines) →
service → repository in `apps/api/src/data/`, wired through
`catalogue.tokens.ts`-style injection. It is the smallest read-only path in the
codebase and it already does what this needs.

New repositories live in `apps/api/src/data/`, which is a **danger zone**. You
are briefed into it deliberately and I review the diff line by line. Three
constraints:

- **Every query filters by `tenant_id`.** Rule #2. No exceptions, including the
  calendar, which has a composite key and is easy to forget.
- **Do not extend `app-user.repository.ts`.** It is the authentication lookup
  and its blast radius is every request. Put listing queries in a new file.
- No write path, no transaction, no `INSERT`/`UPDATE`/`DELETE` anywhere in this
  round.

The contract goes in `packages/shared` with zod schemas, like every other
endpoint. `display_name` is nullable in the database, so it must be nullable in
the contract — do **not** substitute the id or an empty string at the API
boundary. The J8 decision stands: the screen decides what to show when a name is
absent, and the id is the honest fallback.

## Authorisation, and the fixture that proves it

`PARENT_APPROVER` gets the data; every other role gets refused. The precedent is
`assertCanRead` in `apps/api/src/submission/application.service.ts:230`, which
already branches on `roleCode`.

**The fixture must use a subject that has something to hide.** A unit user asking
for the user list must be refused while the list contains users from other
entities — not refused against an empty list, which passes for the wrong reason.
Two directions, both asserted:

1. `PARENT_APPROVER` asking → receives all four seeded users across their
   entities.
2. `UNIT_APPROVER` asking → refused, while those four users exist.

Do the same for entities, the hierarchy and the calendar.

## The web

One tab, three sections, replacing `AdministrationUnavailable.tsx`. Keep that
component's honesty about scope for anything you do not build.

Follow the patterns UX1 standardised — `founder docs/UX-REVIEW.md` is the
decision record, and it is binding here:

- one `h1`, no kicker, no sentence restating the heading;
- canvas for the page, card only for a self-contained module;
- the compact business-table rhythm, not a new one;
- one empty state, one error placement;
- the shared `:focus-visible` treatment.

A new screen that reintroduces the voice UX1 removed undoes that round. There are
copy guards in `apps/web/test/` that will catch some of it; do not rely on them
to catch all of it.

Every visible string through an i18n key (#10). Vietnamese.

## Out of scope — name it, do not build it

Creating or editing anything · a real `ADMIN` role · Keycloak user management ·
period issuance from this screen (it lives on the overview) · editing the
working calendar · 2027 holidays, which are genuinely unknown and must not be
invented.

## Acceptance

- `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test` green.
- Every new guard **watched red before its fix**, with the red output in the
  report. That includes the authorisation fixtures — revert the role check and
  show them failing.
- No migration. No write path. No new dependency.
- Screenshots of the three areas at 1440×900, one file per area, named for what
  is in it. If a step cannot be captured, name the file `-not-captured` and say
  why.
- Say what you could not do.

## Machine

The founder's demo stack is up and holds `8080`, `8081`, `5432` and `9000`. If
you need the app running for your own acceptance, say so in your first message
and I will take mine down — do not stop it yourself, and do not skip the visual
check silently. `deploy/delivery-test.sh` can be moved to another ingress port
(`18080` has been used before).

Work in your own worktree (`tools/agent/worktree.sh new adm1`), commit on your
own branch, never on `main`, and never merge.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A forgotten dev server becomes a second `pg-boss` worker and eats export jobs.
That has cost this project three rounds.
