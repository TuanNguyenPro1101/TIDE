# BRIEF-UX4 — no screen says who you are signed in as

**Revision.** Measured at `0f68da2`, which is local and unpushed; `origin/main`
is `0163aae`. The commit that adds this brief will sit on top of `0f68da2`, so
the tree you read it in is one commit ahead of the revision named here — that
commit is this file and one sibling brief, `BRIEF-G2.md`.

Everything measured below was seen at **1440×900**, on the demo stack after
`./tools/demo-up.sh`, period `2026-03`, on 2026-08-18. CI is red on `0163aae`
in the `Kubernetes delivery path` job only; `BRIEF-G2` owns that and it does not
block this round.

## The finding

Running the full four-role consolidation walk on 2026-08-18, the orchestrator
could not tell which account a window was signed in as except by reading which
rows the queue returned. Two consequences, both recorded in
`founder docs/UX-FINDINGS.md`:

- Four tabs in one browser profile cannot hold four accounts — per-tab in-memory
  tokens against one shared Keycloak SSO cookie. A tab that had been Đơn vị A
  came back as Đơn vị C after a login click, with no password form and no visible
  change. Nothing on screen contradicted it.
- In front of a client, the only way to catch that is to notice the numbers are
  wrong, which is exactly the moment you cannot afford to be explaining
  something else.

**What the founder asked for:** hovering the avatar in the top-right corner
shows a short profile — user name, unit name, and so on.

## What exists today, measured

- The avatar button is already there: `apps/web/src/App.tsx:462`, inside
  `.topbar__actions`. It renders `t('auth.avatar')`, which is the constant
  string `'T'` (`apps/web/src/i18n.ts:21`) — the same character for every user.
  Its `aria-label` is `t('auth.logout')` and **its click logs you out**.
- `AuthContextValue` (`apps/web/src/auth.tsx:16-27`) carries **no identity at
  all**: status, errorKey, serviceUnavailable, apiBaseUrl, getAccessToken,
  expireSession, markAuthUnavailable, login, logout, retryAuthAvailability. The
  SPA never decodes the token and must not start.
- Server side, everything needed already exists:
  `app_user.display_name` (nullable, with a not-blank CHECK),
  `app_user.role_code`, `app_user.entity_id`, and `entity.name` / `entity.code`
  (`packages/db/src/schema.ts`).
- What does **not** exist: `AppUserRecord`
  (`apps/api/src/data/app-user.repository.ts:3-9`) has no `displayName`, and
  `RequestContext` (`apps/api/src/http/request-context.ts:11-16`) carries
  `tenantId`, `actor { userId, entityId }` and `roleCode` — no names anywhere.
  So this round needs one new query and one new endpoint.

## The one design decision, made here so nobody invents a third way

**The name comes from `app_user`, never from the token.** The OAuth request does
ask for `scope: 'openid profile email'` (`apps/web/src/auth.tsx:201`), so an
`id_token` carrying `name` is sitting right there and decoding it would be the
shortest path. It is forbidden, and the reason is written into the migration
that added the column — `packages/db/migrations/0021_app_user_display_name.sql`:

> Not a Keycloak claim. `preferred_name` in a token is outside our control and
> changes without a migration; TIDE decides who its users are.

Identity comes from `app_user` and nowhere else (#11, D62). The same migration
also settles the empty case: *"A blank name is worse than a UUID: the UUID at
least says who, illegibly."*

## Part A — `GET /api/me`

A new read-only endpoint returning the caller's own identity:

- `displayName` — `app_user.display_name`, **nullable**, passed through as null
- `entityName`, `entityCode` — from `entity`, joined on `entity_id` + `tenant_id`
- `roleCode` — `app_user.role_code`

Constraints, each with the file that imposes it:

- **The contract is a zod schema in `packages/shared/src/`**, a new module
  exported from `index.ts`, shaped like its neighbours (`administration.ts` is
  the closest precedent).
- **`apps/api/src/data/` is a danger zone — reviewed line by line.** Add the
  query; do not touch the existing ones. In particular, **do not add the join to
  `findActiveByExternalSubject`**: that runs on every single request and this
  data is wanted once per session. A separate method, called only by this
  endpoint, is the cheaper and smaller change.
- **The tenant filter lives in `src/data/`** (#2, D11), like every other query
  there.
- **Every injected constructor parameter needs an explicit `@Inject(Token)`** —
  `apps/api/AGENTS.md` "Wiring". An inferred parameter is `undefined` under
  `tsx` while `tsc`-built tests stay green.
- **The route is not wired until `apps/api/test/app.boot.test.ts` sees it.**
  Same file, same section, and the reason is round 11's 27 green tests over an
  application that answered only `/healthz`.
- Controllers stay thin: validate, delegate, serialise.

## Part B — the card

Hover the avatar and a small panel appears with the display name, the unit, and
the role.

**It must also open on keyboard focus, and close on Escape.** Hover-only
excludes keyboard and touch entirely, and this is the one element on the screen
whose entire job is telling you who you are — an element you cannot reach
without a mouse fails exactly the users who most need it.

**Move the logout into the card.** Today the avatar's click logs you out. A
panel that appears when you hover a button that logs you out on click is a way
to end a client demo by accident, and adding the panel makes that misclick much
more likely, not less. So: the avatar opens the card on hover, focus and click;
the existing `t('auth.logout')` button lives inside the card. That is one more
element, not an abstraction, and it removes a trap this round would otherwise
create.

**The avatar's letter comes from the display name.** It is the constant `'T'`
for everybody today, which is why four windows look identical from across a
room. Derive the initial from `displayName` when there is one, and fall back to
the existing `t('auth.avatar')` key when there is not. This is small and it is
the part that actually solves the finding at a glance — the card confirms, the
letter distinguishes.

Vocabulary and strings:

- **Every visible string through an i18n key** (D29, lint-enforced). That
  includes the role: `PARENT_APPROVER` must not reach the screen as itself.
- `entity` is **đơn vị** (`apps/web/AGENTS.md`, the vocabulary table). Not
  "công ty", not "chi nhánh".
- Nothing outside the ERD may appear as a screen surface — no email, no avatar
  image, no "last login". The four fields in Part A are the card.

## Part C — the fixture that decides this round

**The null display name.** The seed fills all four demo users
(`packages/db/src/seed.ts:347-374`: Nguyễn Văn An, Trần Thị Bình, Lê Văn Cường,
Phạm Thị Dung), so **no seeded account exercises the null path** and a demo
walk-through cannot find this. The column is nullable on purpose and the
migration says a blank name is worse than a UUID.

So the web test must assert the null case directly, with a null fixture the way
`apps/web/test/administration.test.tsx:40` already does. Ask of it the question
this project asks of every fixture: *what wrong answer would this still accept?*
A card that renders an empty line where the name goes must fail it. A card that
renders the literal string `null` must fail it. Decide what it falls back to —
the unit and role alone, or an explicit i18n'd "chưa đặt tên" — and make the
fixture reject the other outcomes.

Assert what the user sees, not a proxy for it: a spy that was not called is not
a card that did not open.

## Part D — the delivery proof

`/api/me` is a new path, and root `AGENTS.md` is explicit: *"Adding a path — a
format, an endpoint, a file read from the image — means adding its proof here."*
Four rounds shipped green and undeployable for want of this.

Add to `deploy/delivery-test.sh`, through the ingress:

- a real bearer token gets HTTP 200 and **the right unit** — assert the entity
  code of the account whose token it is, not merely that a body came back;
- no token, or a rejected one, does not get identity back.

**Coordination, and it is the orchestrator's to carry:** a concurrent round
(`BRIEF-G2`) is editing `deploy/delivery-test.sh` at the same time, in the
`prove_forced_queue_paths` region. Write your addition where it naturally
belongs and do not contort it to avoid a conflict — the rebase is mine. Say in
your report which revision of that file you built on.

## Out of scope

- The token itself, the auth flow, PKCE, refresh, `runtime-config.ts`.
- Any change to `findActiveByExternalSubject` or to `RequestContext`'s shape.
- Anything in `apps/api/src/data/` beyond adding the one new query.
- The four-windows-one-profile problem itself. That is a browser fact, not a
  product defect, and the demo notes already handle it. This round makes it
  *visible*; it does not try to fix it.
- Showing identity anywhere other than the top-right corner.

## Machine state you can rely on

Verified free at the time of writing: **8080, 8081, 5432, 9000, 3000**. No
compose stack is running in the primary checkout and no stray `apps/api` dev
server exists. The orchestrator's own demo stack was taken down to hand you
8080, and **8080 is yours** for this round — the seeded Keycloak realm accepts
no other redirect origin, so `pnpm -F web dev` and `./tools/demo-up.sh` both
need it and neither can be moved. The concurrent G2 round has been told to run
the delivery test on `TIDE_INGRESS_PORT=18080`.

`demo-up.sh` and `deploy/delivery-test.sh` cannot both hold 8080. If you find it
taken, stop and say so — do not stop anyone else's containers.

## Acceptance

1. `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`
2. `app.boot.test.ts` sees `/api/me` in the mapped routes.
3. The Part C null fixture, watched red before it was made green — paste the
   diff you used to break it.
4. **Open the app.** `./tools/demo-up.sh`, sign in as `unit-a-demo`, at
   1440×900. Hover the avatar: capture the card showing the name and the đơn vị.
   Then keyboard only: Tab to the avatar, the card opens; Escape, it closes.
   **One capture per step, named for what is in it.** If a step cannot be
   captured, name the file `-not-captured` and say why — that is a good outcome
   and a faked capture is not.
5. The Part D delivery proof, run.

## Rules that apply

Root `AGENTS.md` #2, #10, #11 · D29, D62 · `apps/api/AGENTS.md` wiring and
module boundaries · `apps/web/AGENTS.md` vocabulary and structure ·
`packages/db/AGENTS.md`. **`apps/api/src/data/` is a danger zone.** No migration
is needed — `display_name` already exists (`0021`) — and if you find yourself
reaching for one, stop: a new table or column is **Ask first**
(`packages/db/AGENTS.md:127`).

**Leave the machine as you found it** — `tools/agent/dispose.sh` from your own
worktree, plus the two `pgboss` connection checks in root `AGENTS.md`, before
you hand back.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could
not do**. Include the watched-red diff from acceptance 3, the captures from
acceptance 4, and the revision of `deploy/delivery-test.sh` you built Part D on.
