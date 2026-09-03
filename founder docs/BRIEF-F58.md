# BRIEF-F58 — the preparer, and the endpoint that shipped unproven

**Version 5.** Packages: `packages/shared`, `apps/api`, `apps/web`, `deploy`.
Rules that bind: `AGENTS.md` #2, #6, #10, D28, R5, R6, and the delivery-test rule
quoted below.

## Revision

This is **v5**, written against `b0cbadc` on local `main`. CI for that push came
back **green on all four jobs** (run `33711883055`), so F57 is closed.

**Unblocked: the founder recorded `D68` on 2026-09-03, which updates D62.** Read
D68 before this brief; it is the authority for the role model and for who may
open a revision.

## Changed from v4

**v5** — written after the first handback. Two corrections. The out-of-scope
fence said "`packages/db/`" and the round therefore put the new demo accounts in
a separate SQL file applied by the demo scripts, forking demo account definitions
into two places and leaving the documented `migrate → seed → publish:demo` path
without them. **`packages/db/src/seed.ts` is explicitly in scope** — `AGENTS.md`
lists seed data under *"Move fast elsewhere"*; only **migrations** are the danger
zone. And `transition()`'s `authorization` parameter must be **required**, not
optional-and-skipped.

## Changed from v3

**v4** — a tenth blocker, again found by the implementer stopping: v3 deleted the
`workflow_route` scope item but left its line in **Deliverables**, so the brief
still asked for the match D62 and D68 forbid. Corrected, and the deliverables now
name scope item 6's work. No other change.

## Changed from v2

**v3** — a ninth blocker, found by the implementer, who stopped rather than
working around it: F57's repository operation refuses any actor whose entity is
not the submission's owner (`submission.repository.ts:1354`), so
`PARENT_APPROVER` cannot revise a unit's submission — and v2 forbade touching
that operation while requiring exactly that. **One narrowly scoped change is now
authorised**, and the authorisation rule moves out of the data layer to where the
other action rules live. The stop was correct and the cost is mine.

## Changed from v1

**v2** — the founder chose the gated flow: a unit may no longer open its own
revision; **only `PARENT_APPROVER` may**, and the unit then works the new version
through its normal preparer/approver line. That removes v1's open question about
whether a preparer could revise, because no unit user can · scope item 3, which
told the round to match `workflow_route.role_code`, is **deleted**: D62 forbids
reading that column and says doing so needs a migration and a fresh decision ·
the delivery leg and the fixtures move to the parent as the actor.

**Run `git rev-list --count origin/main..HEAD` yourself.** No count is written
here: I have had that arithmetic wrong in three consecutive briefs by carrying
the previous one forward.

## Why D68 exists, and this is the orchestrator's error

`founder docs/ENGINEERING-DECISIONS.md` **D62** (approved 2026-08-09) says:

> *Quyền thao tác trên một hồ sơ đến từ đơn vị, không từ `workflow_route.role_code`.
> Một người được nộp/duyệt khi `app_user.entity_id` trùng `entity_id` của hồ sơ …
> Cột `role_code` giữ nguyên trong schema nhưng **không mã nào đọc**, cho tới khi
> có một chuỗi duyệt nhiều bước thật. Khi ngày đó tới, `workflow_route` cần phân
> biệt được `kind` — và đó là **migration + Ask first**.*

v1 of this brief told the round to match `workflow_route.role_code`. That is the
thing D62 forbids, in the words D62 uses. Precedence is `AGENTS.md` >
`ENGINEERING-DECISIONS.md` > `ROADMAP.md` > **chat**, so B3.1 — a founder answer
in conversation — cannot create the exception on its own.

**And D62 also anticipated today.** Its closing line says the decision reopens
*"khi khách trả lời rằng đơn vị có người duyệt nội bộ"*. PTSC has now answered
exactly that. So this is a decision to **update**, not a rule to break — but it
is updated in writing, by the founder, before a round reads it.

**D68 is that update, and it is now written.** Two things follow from it:

1. **Matching `workflow_route.role_code` is out of this round entirely.** D62's
   reason still holds on the source: `workflow_route` is keyed by `(tv_id,
   step_no)` and cannot tell a `UNIT` submission from a `CONSOLIDATED` one of the
   same template version. Fixing that is a migration.
2. **The preparer/approver split reads `app_user.role_code`, the actor's own
   role.** That narrows D62's headline — entity ownership alone no longer decides
   who may submit and approve — and D68 records the narrowing. `AGENTS.md` #2 and
   the tenant rules are untouched.

## Why this round exists

Three things, and the third is an admission.

**B4.2** — B3.1 settled the approval model: inside a unit, separate the person
who prepares from the person who approves; only the approver may return; no
delegation; one signature is enough. The database has carried
`workflow_route.role_code` since `0006` and the seed has set `UNIT_APPROVER`
since then. Nothing reads it.

**C2-FIX** — `assertDevelopmentContextAllowed` cannot ever fire and F53 could not
remove it.

**The F57 delivery leg — my omission, not the round's.** F57 added
`POST /submissions/:submissionId/revise` and **nothing in
`deploy/delivery-test.sh` touches it**. `AGENTS.md` says, in these words:
*"Adding a path — a format, an endpoint, a file read from the image — means
adding its proof here: four rounds shipped green and undeployable because the new
path had never run anywhere but a laptop."* The F57 brief went through four
versions and two review rounds and never asked for it. So the revision feature is
shipped and has never run anywhere but a laptop. This round closes that, and it
is merged here rather than done separately because **B4.2 changes who may open a
revision** — writing the ingress proof before the role model is final would mean
writing it twice.

## What the source actually says, so the round does not have to rediscover it

**`roleCode` is free text.** `packages/shared/src/me.ts:7` and
`administration.ts:48` are both `z.string().min(1)`, and `app_user.role_code` is
`TEXT` with no CHECK (`0014_app_user.sql:10`). A typo silently becomes a unit
user.

**The role comes from TIDE's own database, not from Keycloak.**
`app-user.repository.ts:37,53` reads `role_code`; the seeded realm
(`deploy/keycloak/tide-realm.json`) declares **no realm roles at all** and carries
four users. So the role model is ours; Keycloak only supplies the subject.

**The action model is binary and it is not where you think.** Ten sites ask
`roleCode === 'PARENT_APPROVER'`; **none** asks for `UNIT_APPROVER`. Nine of them
— `administration.service.ts:28`, `authorization.ts:13`, `issuance.repository.ts`
`:62`/`:65`, `application.service.ts:90`, `read-authorization.ts:10`,
`progress.repository.ts:38`, `liquidity-report.service.ts:20`/`:29` — decide
**which submissions you can see**, not what you may do. They are **out of scope**
and must not change: a preparer is a unit user for scope, exactly like an
approver.

The tenth, `action-authorization.ts:29`, is the parent-review action and also
stays.

**The one place that decides actions is the owner branch**
(`action-authorization.ts:25-27`): owning the entity grants
`legalNextStates(state)` **without consulting the role at all**. That is why
adding a preparer today would create an account with a preparer's name and an
approver's rights. This branch and its twin `isActorAuthorisedForTransition` are
the change.

## Scope

**1 — A closed role vocabulary in `packages/shared`.** `PARENT_APPROVER`,
`UNIT_APPROVER`, `UNIT_PREPARER`. Replace both `z.string().min(1)` sites with it,
and make an unknown value a **refusal at the contract boundary**, not a silent
demotion to unit user.

`app_user.role_code` has no CHECK constraint. **Do not add one** — that is a
migration and `packages/db/` is a danger zone. **Report it** in the session
report as a gap, with the sentence you would put in a later brief.

**2 — The owner branch consults the role.**

| | May |
|---|---|
| `UNIT_PREPARER` | edit cells · `DRAFT → SUBMITTED` (through the submit path) · `DRAFT → CANCELLED` |
| `UNIT_APPROVER` | everything a unit owner can do today, **except opening a revision** |
| `PARENT_APPROVER` | everything it does today, **plus opening a revision** on any current approved submission |

**Opening a revision moves entirely to the parent. Founder decision, 2026-09-03.**
The business flow is: a unit finds an error, asks the corporation for permission,
the corporation agrees and opens the new version, and the unit then works it
through its own preparer and approver exactly as it worked version 1.

So the rule is one sentence with no branching: **only `PARENT_APPROVER` may open a
revision.** For the parent's own submissions — its own `UNIT` filing and the
`CONSOLIDATED` one — it is also the owner, so the same rule covers those without
a special case.

This **changes behaviour F57 shipped**: today a unit owner can revise its own
approved submission unilaterally. Remove that. The `APPROVED → DRAFT` transition
must be filtered out of the owner branch and added to the parent branch, for a
`UNIT` submission that is `APPROVED` and `is_current`.

The six questions the founder was asked are all answered by this shape, and they
are recorded here so nobody reopens them:

- **Can the corporation refuse in-system?** No. Refusal is not pressing the
  button; there is no request object and no refusal record. If that is ever
  needed, it is a different design.
- **Can the corporation initiate without being asked?** Yes, trivially — it is
  the only actor who can.
- **Who at the corporation?** Anyone holding `PARENT_APPROVER`, matching every
  other parent gate.
- **How many times?** Every revision needs its own press. A grant is one use.
- **What does the unit see while waiting?** Nothing. The approved submission sits
  unchanged until the corporation acts. The conversation happens outside TIDE, as
  it does today.
- **Preparer or approver requests it?** Neither — no unit user opens a revision,
  so the question disappears.

**The operational cost, stated once because the founder chose it:** a unit cannot
self-serve a correction. If nobody at the corporation is available at month-end,
corrections wait. That is the price of the gate.

**3 — `workflow_route.role_code` stays unread.** D62 forbids it and the reason
still holds: the table cannot distinguish `UNIT` from `CONSOLIDATED`. Leave the
comment at `commit.service.ts:1020-1024` exactly as it is — it is a correct
pointer to a recorded decision, not a deferral to clean up. If you find yourself
wanting to read that column, **stop**.

**4 — Add preparer accounts **in the seed**. Do not convert the existing four.**

The accounts go in `packages/db/src/seed.ts`, beside the four that are already
there. That file is **in scope**: `AGENTS.md:250` lists seed data under *"Move
fast elsewhere"*, and only **migrations** under `packages/db/migrations/` are the
danger zone. A second file of demo accounts applied by the demo scripts forks the
definition in two, and leaves the three documented commands —
`migrate`, `seed`, `publish:demo` — producing a database whose `UAT.md` names
accounts that do not exist.

Converting `unit-a-demo` and its siblings would break every existing `UAT.md`
step, the demo script, and any comparison against the frozen PoC tags. **Add** a
preparer per unit: a Keycloak user in the realm JSON and an `app_user` row with
`UNIT_PREPARER`. The existing four keep the roles they have.

Grep for the literal strings `UNIT_APPROVER` and `PARENT_APPROVER` across
`deploy/`, `tools/` and `apps/` before you finish — a role code hardcoded in a
script is exactly the second copy this project keeps finding late.

**5 — C2-FIX.** Remove `assertDevelopmentContextAllowed`
(`development-context.middleware.ts:58`) and its call
(`app.module.ts:103`). The ternary at `:94` selects on
`NODE_ENV === 'production'` and the call sits in the `else` branch where that
condition is already false, so the guard cannot fire. The real control is
`prove_dev_headers_rejected` in the delivery test and it must stay green.

**6 — The F57 delivery leg, through the ingress.** Anchor it after
`prove_demo_approval` (`delivery-test.sh:5433`), which already produces an
approved submission. Prove, as real HTTP against the deployed cluster:

- the **parent** opens a revision and the unit receives version 2;
- the unit's **approver and preparer are both refused** on the same submission;
- a **superseded** version is refused;
- the **generic transition endpoint** still refuses `APPROVED → DRAFT`;
- v1 still reads its original figures after v2 is approved with different ones.

A green test suite is not evidence for the delivery path. This leg is the round's
most important deliverable, because the feature it covers is already deployed.

**6 — The one authorised change to F57's operation, and where the rule goes
instead.**

`createApprovedSubmissionVersion` refuses any actor whose `entityId` differs from
the submission's owner (`submission.repository.ts:1354`). F57 put the rule there
because it was owner-only and trivial. Under D68 it is a **role** rule, and role
rules do not belong in `apps/api/src/data/` — nothing there knows about roles.

Authorised, and nothing else in that operation:

- **Delete the entity check at `:1354`.** The claim SQL keeps its `tenant_id`,
  `state = 'APPROVED'` and `is_current` predicates; those stay untouched.
- **Add the D68 gate above it**, in the submission layer where
  `isActorAuthorisedForTransition` already lives: only `PARENT_APPROVER` may
  revise.

**Removing a check from the data layer and trusting the caller is exactly the
seam this project has been bitten at** — two guards each proving half a chain,
with nothing testing the join. So prove the join: enumerate **every** server
entry point that can reach the operation and show each one is gated, and add a
fixture that calls the service as a unit approver and as a preparer and is
refused by the gate, not by the database.

The successor's owner does not change: the insert takes `source.entity_id`, so a
revision the parent opens is owned by the unit. Assert that.

### Out of scope — do not touch

Migrations and `packages/db/` · the nine scope sites listed above · the parent
review branch · `submissionTransitionMap` · **every part of F57's repository
operation except the single check named in scope item 6** · the frozen PoC tags
and their UAT history · demo period or template data.

## What must not become possible

Each is a fixture, and each names the wrong product it exists to reject.

- **A preparer approves.** Preparer and approver **in the same unit, on the same
  submission**. A fixture with only a preparer, or only an approver, passes
  whether or not the gate exists.
- **A preparer returns a submission.** B3.1 says only the approver may.
- **No unit user opens a revision** — preparer **and approver**, both refused, and
  proved on the **server**, not only by the button being hidden. Hiding a control
  while a route still accepts it is the defect, not the fix. The approver case is
  the sharp one: it worked yesterday.
- **The parent opens a revision on a unit's approved submission**, and the
  resulting version 2 is owned by the unit, not the parent.
- **An approver loses something it has today.** Run the existing unit-owner
  fixtures unchanged; if any needed editing, say which and why.
- **A typo'd role code becomes a unit user.** Send `UNIT_APROVER` and prove the
  contract refuses it rather than granting unit rights.
- **The scope sites change behaviour.** A preparer sees exactly what an approver
  in the same unit sees — no more, no less.
- **`prove_dev_headers_rejected` still passes** after C2-FIX.

## Acceptance — machine-readable block first

```
F58_VERDICT                  = PASS | FAIL | INCOMPLETE
F58_MIGRATION_ADDED          = NO        # anything else is a stop
F58_ROLE_ENUM_SITES          = <the two schema sites, now closed>
F58_UNKNOWN_ROLE_REFUSED     = YES | NO  # at the contract boundary
F58_ROLE_CHECK_GAP_REPORTED  = YES | NO  # the missing app_user CHECK, reported not fixed
F58_PREPARER_CANNOT_APPROVE  = YES | NO  # same unit, same submission as an approver
F58_PREPARER_CANNOT_RETURN   = YES | NO
F58_NO_UNIT_USER_CAN_REVISE  = YES | NO  # preparer AND approver, proved on the server
F58_PARENT_CAN_REVISE        = YES | NO  # and v2 is owned by the unit
F58_F57_OP_DIFF              = <the lines you changed in the F57 operation>
F58_REVISE_GATE_LOCATION     = <file:line of the D68 gate>
F58_REVISE_ENTRIES_GATED     = <every server entry point, each shown gated>
F58_REFUSED_BY_GATE_NOT_DB   = YES | NO  # unit approver and preparer, domain error
F58_APPROVER_UNCHANGED       = YES | NO  # existing fixtures, and which you had to edit
F58_SCOPE_SITES_UNTOUCHED    = YES | NO
F58_WORKFLOW_ROUTE_UNREAD    = YES | NO  # D62; the comment stays as it is
F58_ACCOUNTS_ADDED           = <the new logins>   # in seed.ts; existing four unchanged
F58_ACCOUNTS_IN_SEED         = YES | NO  # migrate+seed+publish:demo alone produces them
F58_AUTHORIZATION_REQUIRED   = YES | NO  # transition() cannot be called without it
F58_ROLE_STRING_GREP         = <where else the literals appear>
F58_C2_REMOVED               = YES | NO
F58_DEV_HEADERS_STILL_RED    = YES | NO  # prove_dev_headers_rejected green
F58_DELIVERY_REVISION_LEG    = PASS | FAIL | NOT_RUN
F58_DELIVERY_TEST            = PASS | FAIL | NOT_RUN
F58_UAT_UPDATED              = YES | NO
F58_BROWSER_WALK             = PASS | FAIL | NOT_RUN
F58_LINT                     = PASS | FAIL | NOT_RUN
F58_TYPECHECK                = PASS | FAIL | NOT_RUN
F58_API_TEST                 = PASS | FAIL | NOT_RUN
F58_WEB_TEST                 = PASS | FAIL | NOT_RUN
```

## Ask first — stop, do not rule

- A migration turns out to be needed.
- `submissionTransitionMap` needs changing.
- Any of the nine scope sites needs changing to make the split work.
- Anything that would need `workflow_route.role_code` to be read.

For ordinary ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine

Free at the time of writing: no containers, nothing on 5432, 8080, 8081, 9000 or
15432, one worktree.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in **every** shell including a background job's.

This round **needs the delivery test**, which brings up its own k3d cluster and
registry and disposes of them. It and `demo-up.sh` both bind 8080 and cannot both
run; the delivery test can be moved to another ingress port — 18080 has been
used. Bring PostgreSQL up from **your own worktree**, never the primary checkout.

**If you run the delivery test more than once, check `k3d cluster list` and
`k3d registry list` by hand before handing back** — `CLUSTER_WAS_PRESENT` cannot
tell the founder's cluster from your own first run, and F47 leaked one exactly
that way. Say what you found and whether it was yours. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before you hand back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name like 'pgboss%' group by client_addr;"
tools/agent/dispose.sh
```

The process check and the `pgboss` query run **before** disposal — it removes the
database they need. One `pgboss` client address is correct; two means a stray
process is eating your jobs.

## Deliverables

- The role enum, the owner-branch split, the new accounts, C2-FIX.
- The one authorised change to F57's operation from scope item 6, the D68 gate in
  the submission layer, and the enumeration proving every server entry reaches
  that gate. **`workflow_route.role_code` stays unread** — if a deliverable ever
  reads otherwise again, that is the brief being wrong.
- The delivery-test revision leg and a full delivery-test run.
- Every fixture in "What must not become possible".
- `founder docs/UAT.md` — the login table and every step that goes through
  submit or approve. A round that changes what is on screen is not closed until
  it says so.
- `founder docs/REPORT-F58.md` — the machine-readable block first, then the
  rulings, then **what you could not do**, in those words.
