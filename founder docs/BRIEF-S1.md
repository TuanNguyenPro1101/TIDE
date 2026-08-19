# BRIEF-S1 — three authorisation boundaries, from the adversarial audit

**Revision.** Measured at `dfb5d03`. `origin/main` is `cba7d5f`; five commits
are local and unpushed and all five are documentation. The commit adding this
brief sits on top of `dfb5d03`. **CI is green on `cba7d5f`**, all four jobs.

This round comes from an adversarial audit of the repository. Three of its
findings are authorisation boundaries, and they belong together because they
share one shape of mistake — *a rule that is enforced in one place and forgotten
in another* — and one shape of fixture that would have caught them.

**None of these is a bug in something that was designed wrong.** Each is a
boundary that exists, is enforced correctly somewhere, and is simply absent on a
route nobody looked at. Read them that way: your job is to make the existing
rule reach the place it does not reach, **not** to invent a new policy.

Do Part A first. If Part C stalls — it is the one that touches deployment and
grants — **hand back A and B complete and report C**, rather than three halves.

---

## Part A — a unit can export another unit's submission

**This is a live confidentiality break between member units and it is the reason
this round exists.** Phase 1 is a parent company and 18 member units whose
cash-flow forecasts are commercially sensitive to each other.

### What is wrong, with the lines

`ExportApplicationService.create` takes the request context and passes only the
tenant and `actor.userId` onward
(`apps/api/src/export/application.service.ts:28-40`). `actor.entityId` is right
there and never used. The repository then inserts by submission id and tenant
alone (`apps/api/src/data/export.repository.ts:55-68`), and `get` /status /file
filter the same way (`:71-80`).

So a `UNIT_APPROVER` who knows another unit's submission UUID can create an
export of it, poll it, and download the whole workbook or PDF.

### The policy already exists — reuse it, do not copy it

`SubmissionApplicationService.assertCanRead`
(`apps/api/src/submission/application.service.ts:242-252`) is the rule:

> `PARENT_APPROVER` reads the whole tenant; anyone else must match
> `summary.entityId`.

That is D62 and it is correct. It is currently `private`.

**Extract it to one shared place and call it from both services.** Do not
re-implement it in the export service. This repository has lost time three
separate times to a rule living in two places where only one copy was repaired —
the currency in `fact_current` and the hand-built watermark CTE, the
period-stepping rule, and a currency hardcoded into two seeded workbooks. Do not
make a fourth.

Apply it at **all three** points, not just creation: `create`, `status`, and the
file download. A guard on creation alone leaves the two routes that actually
move the bytes.

**Prefer the application layer.** You can load the submission summary and apply
the shared policy without touching `apps/api/src/data/`. If you conclude a
repository change is genuinely required, stop and say so in the report —
`src/data/` is a danger zone reviewed line by line.

### The fixture that decides Part A

The existing export guards use a **foreign tenant**
(`apps/api/test/export.queue.test.ts:189`,
`apps/api/test/export.integration.test.ts:162`). That is exactly why this hole
survived: the tenant predicate was already there, so the guard passed while the
entity boundary did not exist at all.

Root `AGENTS.md` states the rule you need: *an authorisation fixture must use a
subject that has something to hide.* So:

- **two units in the same tenant, holding different figures**, asking as one of
  them;
- assert the refusal on all three routes;
- and assert that the unit's **own** export still works, or you have proved
  nothing except that you can break exports.

---

## Part B — no role gate on template authoring and issuance

**The founder decided this on 2026-08-18: restrict to `PARENT_APPROVER`, exactly
like `/administration`.** You are not being asked to design a role matrix.

### The five routes, verified

| Route | What it does today for any authenticated user |
|---|---|
| `POST /templates` | creates a tenant-wide template |
| `POST /templates/:templateId/versions` | creates a new version |
| `PUT /template-versions/:tvId/document` | saves the workbook |
| `POST /template-versions/:tvId/publish` | publishes it, writing `cell_binding` |
| `POST /issuances` | **issues a period to every entity in the hierarchy version** |

The last one is the reason this is not cosmetic: one unit accountant can
manufacture a reporting cycle, with deadlines, for the entire corporation.

**The clearest evidence that this is an oversight and not a design** sits in one
file: `apps/api/src/issuance/application.service.ts` — `issue()` at line 24
forwards `tenantId` and `actor.userId`; `getProgress()` ten lines below forwards
`actorEntityId` **and** `roleCode`. The read path is scoped and the write path
is not.

### What to build

Copy the working neighbour: `AdministrationService.getAdministration`
(`apps/api/src/administration/administration.service.ts:26-33`) reads
`context.roleCode` and throws `UNAUTHORISED`. Five call sites want the same
check, so a small shared helper is justified — one helper, not five copies and
not a new framework-level guard abstraction.

**Reads stay open.** `GET /templates`, `GET /template-versions/:tvId` and
`GET /catalogue` return template structure and indicator metadata, not any
unit's figures. Leave them. If you think one of them leaks a figure, that is a
finding — report it, do not silently gate it.

`apps/api/src/template-publish/` and `apps/api/src/issuance/` are **not** danger
zones. No migration, no new role value: `app_user.role_code` already carries
`PARENT_APPROVER` and `UNIT_APPROVER` and this round adds neither.

### The fixture that decides Part B

**Every existing fixture constructs `PARENT_APPROVER`**
(`apps/api/test/template-authoring.integration.test.ts:30`,
`apps/api/test/issuance.integration.test.ts:41`). That means the whole suite
stays green whether the gate exists or not — it cannot tell the two apart.

Add negatives with a `UNIT_APPROVER` subject on each of the five routes, and
**watch them red before the gate exists.** Paste the diff.

### The screen, and why it is not the fix

The SPA shows `Mẫu biểu` and `Quản trị` to every signed-in profile
(`apps/web/src/App.tsx`, the `navItems` list). Hide them for a non-parent role —
the profile card from UX4 already puts `roleCode` in front of the SPA through
`GET /api/me`.

**Say plainly in your report that this is cosmetic.** The server gate is the
control; the nav change only stops the screen inviting a click that will be
refused. A round that only changed the nav would have fixed nothing.

---

## Part C — the application connects as the schema owner

### What is wrong

`packages/db/migrations/0008_roles_and_grants.sql` revokes `UPDATE` and `DELETE`
on `fact_value` and `audit_log` from `tide_app`. Its own comment, lines 11-14,
predicted this finding:

> *The application must connect as a member of tide_app. If it connects as a
> superuser or as the migration owner, every REVOKE below is theatre.*

That is what ships. `deploy/helm/tide/templates/secret.yaml:9` takes
`values.secret.databaseUrl`, whose default is
`postgresql://tide:change-me@postgresql:5432/tide` — `tide` is the role that
owns the schema. The delivery path uses the same URL for **both** the bootstrap
job that runs migrations (`deploy/delivery-test.sh:2624`) and the running API.
`tide_app` is created `NOLOGIN` (`0008`), and nothing anywhere issues `SET ROLE`
— grep `apps/api/src` and `packages/db/src` and you will find only the
`set_config('lock_timeout', …)` call.

So rule #1 of `/AGENTS.md` — *`fact_value` is INSERT-only* — and D13's immutable
`audit_log` are, in the deployed system, prose again. The tests that prove the
revocations bite do so under a **manually forced `SET ROLE`**
(`apps/api/test/application-role.integration.test.ts`,
`packages/db/test/schema.test.ts:248`): they construct the very condition
production does not have.

### The shape, decided here so nobody invents a third one

**A separate LOGIN role that is a member of `tide_app`, used by the running API.
Migrations keep the owner.**

**Not `SET ROLE` on connect.** The owner can `RESET ROLE`, so an injected
statement escapes it: that is a speed bump, and this round exists to turn prose
into a control.

Constraints:

- **The login role is created by provisioning, never by a migration.** A
  password does not belong in migration history, and `packages/db/` is a danger
  zone and **Ask first** for any new object. In the delivery path, provision it
  where the database itself is provisioned
  (`deploy/delivery-dependencies.yaml`).
- **Helm carries two values**: the credential migrations run as, and the
  least-privileged credential the API runs as. Both are secret values. Name them
  as you like; make it impossible to configure the API with the owner by
  accident being the *default*.
- **`0008` already grants everything `tide_app` needs.** If you find a grant
  missing, that is a finding to report — do not add grants to make something
  work, because that is how a revocation quietly stops meaning anything.

### The guard that makes it permanent

This is the deliverable, more than the code. `deploy/delivery-test.sh` must
assert, through the running API's own credential:

1. **`current_user` is not the owner** — assert the expected role name, read
   from the deployment, not a literal typed twice.
2. **A forbidden write actually fails**: an `UPDATE` or `DELETE` on `fact_value`
   attempted with the runtime credential is refused.

Watch it red the honest way: point the runtime at the owner credential, run the
test, show the failure, then restore. Paste that diff. Without it this round is
a configuration change nobody will notice regressing.

### What this round does **not** decide

Who provisions database roles on PTSC's cluster is an operations question tied
to O13 and O16, and it is going into a letter to their IT team. Make the local
and delivery paths correct, and **write one paragraph** in your report saying
what the on-premise deployment will need. Do not try to answer it.

---

## Out of scope

- Every other audit finding: the queue start-up latch, the reconciler's
  `findJobs` cost, serial submit workers, the progress board's N+1, D29 over
  server-generated PDF strings, container licence inventory. All recorded in
  `founder docs/UX-FINDINGS.md`.
- The failed-submit polling and banner. Decided, deliberately deferred.
- The liquidity report default period.
- Anything in `packages/calc-engine/`, consolidation, snapshot pinning, or the
  audit hash chain beyond reading them.

## Machine state you can rely on

Docker may be **down** — the founder's machine had it stopped at the time of
writing. If you need it, say so; do not assume a stack exists.

`demo-up.sh` binds 8080, 8081, 5432 and 9000, and 8080 cannot move: the seeded
Keycloak realm accepts no other redirect origin. Run the delivery test on the
alternate port, which does not collide:

```bash
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a run you hand back.

**You may open the browser yourself and sign in with the demo accounts** —
`parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`, password printed by
`demo-up.sh`. These are throwaway local credentials on a disposable stack. This
is new permission, granted by the founder on 2026-08-18; an earlier brief asked
for a signed-in screenshot without it and the agent correctly stopped.

## Acceptance

1. `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`
2. Part A's two-unit-same-tenant fixture on all three export routes, plus the
   own-export-still-works case, with the watched-red diff.
3. Part B's five `UNIT_APPROVER` negatives, with the watched-red diff.
4. Part C's `current_user` and forbidden-write assertions in the delivery test,
   with the watched-red diff produced by pointing the runtime at the owner.
5. `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh`.
6. **Open the app** at 1440×900: sign in as `unit-a-demo` and confirm `Mẫu biểu`
   and `Quản trị` are gone; sign in as `parent-demo` and confirm they are there
   and still work. One capture per step, named for what is in it.

## Rules that apply

Root `AGENTS.md` #1, #2, #11, #12 · D62 (authorisation comes from `app_user`) ·
D13 · `apps/api/AGENTS.md` module boundaries and the `@Inject` rule ·
`packages/db/AGENTS.md` — **any new table or column is Ask first, and this round
needs neither.**

**Leave the machine as you found it** — `tools/agent/dispose.sh` from your own
worktree, plus the two `pgboss` connection checks in root `AGENTS.md`.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could
not do**. Include every watched-red diff, the captures from acceptance 6, and
the paragraph on what on-premise provisioning will need.
