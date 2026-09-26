# TIDE — Agent Context

**The single normative source of coding rules.** `CLAUDE.md` and
`.kiro/steering/project.md` are one-line imports of this file. Never duplicate
a rule into them, or into a package file — change it here, or move it to the
package that owns it.

Precedence: `AGENTS.md` > `founder docs/ENGINEERING-DECISIONS.md` >
`founder docs/ROADMAP.md` > chat. **If a request contradicts this file, stop
and ask.** Rule IDs (`D5`, `R6`, …) index the rationale in
`ENGINEERING-DECISIONS.md`; read it only when you need the *why*, it is long
and it is not instructions.

English, because five different models read it. Rationale docs stay Vietnamese.

## What this is

A data-collection, calculation, reporting and approval platform replacing a
network of interlinked Excel reports for an oil & gas corporation — a parent
company, 18 member units, target ~5,000 users. Phase 1 is monthly cash-flow
forecasting with 3 pilot units.

TIDE is the system of record for **planning and forecast data** — human
judgement about the future. Actuals belong to the source systems.

## Stack — fixed, do not substitute

| Layer | Choice |
|---|---|
| Runtime | **TypeScript everywhere.** No Python, Go or Java |
| Backend | NestJS · **Frontend** Vite + React SPA. No Next.js, no SSR |
| DB | PostgreSQL, vanilla. **Kysely**, no ORM — never Prisma/TypeORM/Sequelize (D39) |
| Migrations | Hand-written numbered `.sql` with `-- up`/`-- down`. Never generated |
| Queue | `pg-boss` (Postgres-backed). **No Redis** |
| Auth | Keycloak · **Files** `IFileStore` → S3 (the client runs Ceph RGW) |
| Spreadsheet | **Univer OSS v0.25.1 (Apache-2.0), pinned exactly.** Never Univer Pro — that scope declares no licence and `dep-check` bans it |
| xlsx / PDF | **SheetJS** from the fact store · **`pdf-lib` drawn directly** (D58 replaced LibreOffice: there was no layout to inherit) |
| Monorepo | pnpm workspaces. No Turborepo, no Nx |
| Logs | JSON to stdout. No SaaS agents |

Licences: **MIT / Apache-2.0 / BSD-2/3-Clause / 0BSD / ISC / MPL-2.0 /
BlueOak-1.0.0 / OFL-1.1 / Zlib** only — an allowlist, so anything else fails whether or
not we predicted it. The list lives in `tools/licence-check.mjs`; **adding to it
is Ask first**, never a way to unblock a red build — Blue Oak was added on its
own merits, in its own decision, with the dependency that raised it deferred to
the next round (D55). **OFL-1.1** covers the font *files* we redistribute, never
the documents rendered with them (D57).

**The licence check does not see the container.** It reads `pnpm licenses list`,
so it covers npm and nothing else. `container-licences` now inventories every
Dockerfile's base images and package-install commands in `validate`, then
compares the sorted OS package baseline and declared font/binary assets outside
`node_modules` in the `images` job. It does not classify Debian or Alpine
licences automatically: their copyright records remain a human review once,
recorded in `deploy/container-licences.md`. A new `apt install`, base-image
bump, package swap or undeclared asset is now a reviewable red diff.

The checker reads SPDX **expressions**, not bare identifiers: a disjunction
(`(MIT OR CC0-1.0)`) passes if any term is allowed, a conjunction if every term
is, and anything it cannot parse is rejected. It matched literal strings until
2026-08 — and that false red is what pinned `pg-boss` five major versions back.

**Working method: `founder docs/SUPERPOWERS-ADOPTION-2026-08-31.md`.** It records
what this project took from the `obra/superpowers` methodology, what it already
had, and what it deliberately refused — with the reason for each. Three things
from it are now rules and live where rules live, not there: **rulings rather
than stalls** for ordinary ambiguity (`CLAUDE.md`), the **mirror assertion** and
**change detector** fixture failures (below), and **model choice by turn count
rather than price** (`CLAUDE.md`). Read the record when you are about to change
how a round is run; it is a reference, not an instruction set, and its upstream
workspace, ledger and five-round fix loop are **not** this project's protocol.

**Read `/MEMORY.md` before starting.** It carries working state and the lessons
that cost us time — the things a compacted chat session loses. It is not a
rulebook and never overrides this file; when a lesson there hardens into a
rule, it moves here and is deleted from there.

## Where the detailed rules live

Read the `AGENTS.md` of the package you are touching. It adds to this file and
never overrides it.

```
apps/api/            NestJS backend        — server calc, submit, queue
apps/web/            Vite + React SPA      — i18n, autosave, grid
packages/calc-engine/ ICalcEngine + Univer — the only place Univer may appear
packages/db/         schema + migrations   — the full data-model rule set
packages/shared/     types, zod schemas    — the API contract
tools/corpus-scan/   Excel corpus analysis — read-only, not product code
founder docs/        rationale             — not agent context
```

## Commands

**Node `22.18.0`, selected through `fnm`, before any of these.** The version is
pinned in three places — `.nvmrc`, `engines.node` and `packageManager`
(`pnpm@11.18.0`) — and a different host Node changes measured numbers, so a
round run on the wrong one is not comparable to the round before it. Several
measurement scripts refuse outright: `resolve-bindings.f42.ts` throws on
`process.version !== 'v22.18.0'`.

```bash
eval "$(fnm env)" && fnm use 22.18.0
node -v                     # must print v22.18.0
```

`fnm use` applies to the current shell only, so **repeat it in every new shell**,
including the one a background job runs in.

```bash
pnpm install                # pnpm only — never npm or yarn
docker compose up           # postgres + keycloak + api + web
pnpm lint                   # eslint + boundary rules
pnpm typecheck
pnpm -F api test            # -F web, -F @tide/calc-engine
pnpm licence-check
```

For a client-ready local demonstration, use the shell wrapper rather than
starting individual services or relying on the host Node/pnpm installation:

```bash
./tools/demo-up.sh          # builds, resets, issues two periods, preflights, then prints the URL and logins
./tools/demo-down.sh        # stops this checkout's Compose project and removes its volumes
```

`demo-up.sh` leaves the Compose stack running at `http://localhost:8080/` with
**twenty** submissions, all `DRAFT`, over **two** periods: the fixed comparison
period `2026-03` and a **derived** one — the month after today, computed by
`tools/demo-period.sh`. Each period holds two templates — `CASHFLOW_DEMO` and
`DEBT_PLAN` — each with four `UNIT` submissions (UNIT_A, UNIT_B, UNIT_C and
PARENT) and one `CONSOLIDATED`. It derives and checks that contract from the
real issuance responses, not from a row count. It uses Node inside the API image
for the reset and final preflight, so a host Node mismatch does not prevent the
shell command from starting; the preflight still requires the image's Node to
match `.nvmrc`. `demo-down.sh` is scoped to this checkout's Compose project and
its named volumes.

**The derived period is why the demo does not go stale, and why it can refuse to
start.** A fixed period stops being current on a date of its own choosing —
`2026-03` now reads as 114 working days overdue — so the second period follows
the clock instead. When the month after today falls outside `working_calendar`,
which ends `2027-01-31`, the preflight **refuses** and says to extend the
calendar with real 2027 dates. That refusal is correct: inventing 2027 holidays
and Tet dates is the kind of wrong seed data nobody finds, and a demo that comes
up wrong is worse than one that will not come up.

Bringing up a working demo takes **three** commands, not two. `seed` leaves the
template version `DRAFT` on purpose — bindings are written by the publisher,
never by hand-written SQL — so a merely-seeded database has no form to open:

```bash
pnpm -F @tide/db migrate
pnpm -F @tide/db seed
pnpm -F api publish:demo    # skip this and opening a submission answers 409
```

For a repeatable interactive demo, `pnpm demo:reset` composes those steps, loads
March's opening balances through the controlled opening-statement path, then
issues both periods through the API. Its end state is the same twenty
submissions `demo-up.sh` produces, all in `DRAFT`, and one opening-balance fact
per unit per period matching the prior month's closing — seeded for February, and
written by the loader at load time for the derived period (DM1), never seeded
ahead of it — so the reconciliation row reads zero because those two agree. The temporary development API is stopped before the command exits. It
rolls back and reapplies the local database, so use it only against the demo
database. The script refuses any non-local database URL.

The cash-flow form is **six months wide** — columns B..G are `periodOffset` 0..5
— and structured by the three IAS 7 activities. The unit types the receipt and
payment lines of each activity; the section subtotals, the net movement, the
closing balance, and the funding need against the minimum cash buffer are all
computed, and the adjustment cell still demands a reason. Every other figure is
served from the fact store, including two rows locked to it.

`DEBT_PLAN` is a second form over the same fact store: its first rows are
non-owning reads of the closing balance, the buffer and the funding need that
`CASHFLOW_DEMO` writes at approval. **They are empty until that approval
happens, and that is the demonstration** — never seed a forecast closing to make
the second form look populated, or the screen stops depending on the link it
exists to prove.

The period calendar is seeded through 2027, but `working_calendar` stops at
`2027-01-31` (D77): issuing a period whose deadline window reaches February 2027
answers `CALENDAR_UNAVAILABLE`. Tết 2027 is not decided yet, and inventing it is
the kind of wrong seed data nobody finds. Office hours in `working_calendar` are
wall-clock **Asia/Ho_Chi_Minh**; every deadline and "today" derived from them
goes through that zone, never the session's.

`pnpm -F web dev` serves on **8080**, not Vite's default, because that is the
only origin the seeded Keycloak realm accepts as a redirect target — on 5173 the
login ends at `Invalid parameter: redirect_uri`. The dev server also serves its
own `/config.json`, which in production is written by the web container at
start-up (D54); without it the SPA refuses to boot.

Production is **on-premise Kubernetes ≥ v1.31.14** (R1), so the Helm chart is
the delivery artifact, not an afterthought. The target is **x86_64** while dev
machines are ARM64 (R2) — shipping images build in CI, never on a laptop.
Images are self-contained (R3): no package install at runtime, no font or CDN
fetch, no external call on boot.

## The twelve that never move

Every other rule lives in the package that owns it. These stay here because
breaking one is **silent, expensive and irreversible** — no test fails, and by
the time anyone notices there is signed financial data on top of it.

1. **`fact_value` is INSERT-only.** Never `UPDATE`, never `DELETE` (D4, D45, R6). A correction is a new row; the live row is the newest at a coordinate and there is no `valid_to` to close.
2. **`tenant_id` on every table**, enforced in one data-access layer (D11).
3. **Store native currency plus its code. Never store a converted value** (D24) — rates change and history must stay recomputable.
4. **`indicator.agg_method` is mandatory** (D3). Missing it makes every time roll-up silently wrong.
5. **Figures entering approval are recalculated by the server** (R5). Never trust what the browser posts.
6. **Approved data is immutable** (R6). Editing means a new version. D7 pins a
   `tv_id` and a `fact_watermark`, which are *identifiers* — the controls that
   make the rule true about *content* are in `packages/db/AGENTS.md`, and one
   write path is left detect-only on purpose. Read that before adding another.
7. **No `@univerjs/*` import outside `packages/calc-engine/` and `packages/grid/`** (D47). Two named packages, never more: the engine goes through `ICalcEngine`, the grid UI through `@tide/grid`.
8. **Never write a formula function to patch an engine gap** (D36). Platform semantic functions are required and are a different thing — see the calc-engine rules.
9. **Projects and departments are dimensions, never rows in `entity`** (D37).
10. **No hardcoded display strings** (D29) — every visible string through an i18n key, from the first commit.
11. **Never query the Data Platform at request time** (D33). Read TIDE's own reference tables, filled by a scheduled job.
12. **Only allowlisted licences** (R4).

## Never do

Global bans. Package-specific ones live in that package's file.

- Store data as `(sheet, row, col, value)` — kills consolidation and breaks history the moment a form changes
- Treat workbook JSON as the source of truth. It is layout; data lives in the fact store
- Write a formula parser
- Add Redis, Kafka, ClickHouse or Elasticsearch
- Use Supabase Auth / Storage / Realtime / Edge Functions
- Call ERP or any other system directly, even if the API gateway exposes it (D32)
- Create a live link to an external file, or read back data TIDE wrote out (D35)
- Hardcode the client's name anywhere
- Commit anything from `Báo cáo mẫu Ban TCKT/` or any `.xls*` file
- **Put a real entity, project, customer or sheet name into anything under
  `packages/` or `apps/`** — source, tests, fixtures, migrations, comments,
  seed data. Use a neutral token. `founder docs/` and `/MEMORY.md` are internal
  working notes and may name real artefacts, because an open question about a
  file has to be askable; nothing that ships may

## Ask first — do not decide alone

The core data model, template/binding layer, consolidation, audit trail · the
`submission` state machine · `audit_log` and its hash chain · a new dependency,
top-level package, or deployed service · anything contradicting this file, even
if the rule looks wrong · anything changing what was promised in
`PTSC-Dinh-vi-Pham-vi-GD1.md` · anything making an engine swap harder.

## Danger zones — human review, line by line

`packages/db/` · `apps/api/src/data/` · `packages/calc-engine/` · consolidation
and roll-up · freeze-on-approve (D6) · snapshot pinning (D7) · audit hash chain
(D13).

Move fast elsewhere: scaffolding, CI, Helm, seed data, UI, styling, i18n
scaffolding, admin screens, reports, export.

## Task contract

Before starting: read this file and the `AGENTS.md` of the package you touch.
Stay in scope. Work in your own git worktree — one agent, one branch, one task
(`tools/agent/worktree.sh`). If the task needs anything from **Ask first**,
stop and say so.

Before reporting done: `pnpm lint && pnpm typecheck && pnpm -F <pkg> test` pass ·
no unapproved dependency · no file touched outside scope · report what changed,
which rule IDs it relies on, and **what you could not do**. Never report success
for work that is partly done.

**Leave the machine as you found it.** Anything a round starts, the round stops —
one command, from your own worktree, before you hand back:

```bash
tools/agent/dispose.sh
```

It takes your compose project down with its volumes and the images compose built
for it, then drops untagged images. It refuses to run in the primary checkout,
whose volumes hold the development database.

**`dispose.sh` does not see a process you started outside compose, and neither
does retiring the worktree.** A `pnpm -F api dev` left running keeps its
connection to `127.0.0.1:5432` — the same database the demo publishes — and
becomes a **second `pg-boss` worker**. It claims export jobs, fails them because
its worktree has been deleted underneath it, writes `FAILED` on the row, and
logs to a terminal nobody is reading. That ran for three days and cost three
rounds chasing an "intermittent PDF bug" that was one stray process. Before you
hand back:

```bash
tools/agent/stray-processes.sh "$PWD"
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name like 'pgboss%' group by client_addr;"
```

**That first command replaced a `ps | grep` on 2026-09-05, and the reason is the
rule two paragraphs up.** The old check was

```
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

which enumerates by **process name**. F63 ran exactly that, honestly, got an
empty result and said so — while **eleven** of its own shells, blocked on a
fifo, were still running 68 to 86 minutes later. None was `node`, so that set
could never have contained them. The replacement enumerates by **working
directory**, the one property every process a round starts actually shares; it
finds them in 0.4 s, and it still finds them after `worktree.sh done` has
deleted the directory, because the kernel keeps the path on the process. It
refuses to run in the primary checkout, where editors and language servers live
there legitimately and the answer would be noise.

`dispose.sh` now runs it and exits non-zero when anything is left, and
`worktree.sh done` refuses to retire a worktree with live processes for the same
reason it refuses on uncommitted changes.

One `pgboss` client address is correct. **Two means someone else is eating your
jobs**, and the second one is usually a dev server from a round that ended.

`deploy/delivery-test.sh` disposes of its own cluster, registry and images.
**Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a round you are
going to hand back**, and if you set one while debugging, say so in the report.

**A round that runs the delivery test twice leaks a cluster, and the guard is
behaving correctly when it does.** `CLUSTER_WAS_PRESENT` and
`REGISTRY_WAS_PRESENT` exist so a run never deletes what it did not create — but
they cannot tell the founder's cluster from the round's own first run, so the
second run marks the first one's cluster pre-existing and skips it. F47 left
`tide-local` and `k3d-tide-registry` behind exactly that way. **If you ran the
delivery test more than once, check `k3d cluster list` and `k3d registry list`
by hand before you hand back**, and say in the report what you found and whether
it was yours.

Three habits, one bill. A worktree is its own compose project, so each round
kept a postgres volume and a 570 MB image nobody deleted. The delivery test tags
per commit, so sixty-nine runs left tagged images that *cannot* be pruned. And
re-running it on the same commit orphaned the previous build every time. Forty
gigabytes, and nobody noticed until the disk filled. Disk is not free.

Two rules about evidence, both learned the expensive way:

- **A fixture that cannot tell the right answer from the wrong one is not a
  fixture.** Ask of every one you write: *what wrong answer would this still
  accept?* A seed holding one daily balance made `FIRST` and `LAST` return the
  same number, and hid an indicator that was wrong by a whole period.
- **Prove the arm, not a neighbour that looks equivalent.** Every equality
  fixture before F42 ran with `entity_scope.snapshot_id` NULL, so the
  `fv.snapshot_id = es.snapshot_id` arm had **never been taken** and a candidate
  that deleted it would have passed all of them. That arm is reachable only
  through a consolidated read over pinned children — an approved unit supplies
  the snapshot's *watermark*, not its id, so an approved-unit fixture cannot
  stand in for it. Ask which predicate a fixture actually reaches, and if two
  fixtures differ only in a value, check they differ in the branch.
- **A fixture whose expected value came from the code under test proves
  nothing.** `expect(build(x)).toEqual(build(x))` is always true; so is a
  comparator that derives both sides from the same helper. F44's first brief
  shipped exactly that shape and would have accepted the candidate F29 had
  already rejected. **Derive the expectation by hand, or from a committed
  literal.**
- **A fixture only an intentional decision can break is a change detector.** It
  fires on every redesign and sleeps through every bug. Do not assert a
  constant's value; assert the behaviour that depends on it — not
  `MAX_ATTEMPTS === 6`, but that the sixth failure gives up and the seventh call
  never happens.
- **A fixture can gain one property while quietly losing another.** The
  1/2/4-billion witness made every subset sum distinguishable and, in the same
  edit, lifted two units above minimum cash so they stopped exercising the
  mandatory-explanation predicate. It got sharper and blinder at once. **One
  witness per property**, and when you change a seed to sharpen one assertion,
  list what else that seed was carrying.
- **A fixture shape someone else prescribed is still yours to interrogate.** F53's
  timer fixture came from a review that specified it precisely: start, advance
  60 s, shut down, advance again, assert no third call. A `setTimeout` — a
  reconciler that fires **once**, which is the exact defect the fixture guards —
  satisfies every one of those lines. Ask *what wrong answer does this still
  accept* of a shape handed to you by a review, a brief or a neighbouring test,
  not only of one you invented. The question does not transfer with the
  prescription.
- **An instrument must own the work it measures.** F52's memory sweep would have
  built its fixture with `createF37Fixture`, which starts a submit worker on the
  host — and that worker would have claimed the container's jobs and run the
  recalculation **outside the measured cgroup**, reporting a low peak while the
  work happened elsewhere. Before trusting a measurement, ask which process did
  the work and prove nothing else could have: F52 ended up asserting no host
  queue session existed at every point. A number from the wrong process looks
  exactly like a good result.
- **Two guards can each prove half a chain and leave the join unguarded.** The
  deployment-surface check proves *schema key → rendered ConfigMap → container
  env*; a queue-service test with a mocked client proves *injected value →
  library call*. Neither proved `AppModule` passes the value between them, so it
  could have hardcoded a constant with both green. When two guards meet, name
  the seam and test across it with one distinctive sentinel.
- **Proving a configuration reached a library is not proving the library
  honoured it.** `createQueue`'s SQL ends `ON CONFLICT DO NOTHING`, so its
  options are silently discarded for a queue that already exists — and a test
  asserting the argument arrived passes while the behaviour is absent on every
  upgrade. Assert the behaviour, or assert against a live instance.
- **A guard can be structurally unable to see the second copy.** `AGENTS.md`
  already says find the second copy before writing the fix. The sharper version:
  the deployment-surface guard enumerates from the environment schema, so the
  export queue's missing knobs **were not in the schema to be missed** — the
  guard could not have caught the thing it exists to catch. Ask what set your
  guard enumerates, and whether the defect you fear is inside that set.
- **An authorisation fixture must use a subject that has something to hide.**
  Both proofs that a unit cannot read its neighbours picked a unit with no
  approved data, so they passed for the wrong reason and missed a group total
  that reached every unit. Prove the boundary where a leak would be *visible*:
  two subjects holding different figures, asking as one of them. And when a
  response carries an **aggregate** beside a scoped list, scope the aggregate
  too — a sum over N is N−1 subtractions away from the rows it summarises.
- **One capture per step, named for what is in it.** A screenshot filed under a
  step it does not show is worse than a missing one: it turns a gap someone
  could have closed into a claim someone has to disprove. A verification round
  once filed one image under four step names, including the two that were the
  whole point, and finding that took a hashing script. If a step cannot be
  captured, name the file `-not-captured` and say why — that is a good outcome,
  and the round that did it found a real defect the round that faked it missed.
- **Is the decoy distinguishable?** A tenant-isolation fixture seeded the foreign
  tenant a currency row byte-identical to the demo tenant's, so dropping the
  tenant predicate left it green. A fixture keyed by formula string matched the
  wrong case. Key on id or order, and ask of every decoy whether the system
  could legitimately hold it.
- **When a deliberate break produces no red, suspect the break first.**
  Controlling the Tết deadline fixture, dropping `is_working_day = TRUE` left it
  green — and the fixture was fine: the seed nulls office hours on non-working
  days, so the next predicate still filtered them. Giving every calendar day
  nine hours reddened it instantly. An inert break reads exactly like a blind
  fixture, and only one of the two is a finding.
- **A UI fixture must assert what the user sees, not a proxy for it.** A wheel
  fixture asserted a parent `onWheel` was never called — which stopping
  propagation satisfies while the browser scrolls the ancestor anyway. **A spy
  that was not called is not a panel that did not move.**
- **A prediction coming true does not confirm its mechanism.** The delivery
  path went green after F28 was *rejected*; crediting its hypothesis would have
  been false, because none of its code shipped. Ask what else changed.
- **A plan rewrite can delete the node a structural counter locates.** A zero
  from an instrument may mean *unmeasurable*, not *fixed* — and the two read
  identically in a report.
- **A green suite is not evidence for the delivery path.** Open the app, and
  push and read CI. Eight rounds were merged on a laptop while the API could not
  start in a container at all.
- **A green suite is not evidence a human can use the thing, either.** Four CI
  jobs green and both export formats proven through the ingress, while the
  founder could not type a number: `Number("1.000")` is `1` and
  `Number("1.000.000")` is `NaN`. **A guard that never presses a key cannot see
  the product's core interaction.**
- **A script does not exist until its success path has been walked.**
  `demo-up.sh` shipped with a tested failure path and a success path nobody had
  run; seven defects sat on it, including every probe hitting `127.0.0.1:8080`
  while the script printed `localhost:8080` — a different address on macOS, so a
  stale server answered the printed URL while every check passed. **A status
  code cannot tell two servers apart; the body can.**
- **When a binding's scope changes, the label is part of the change.** A demo
  binding moved from `CHILDREN`/-1 to `SELF`/0 and kept a row label reading "đơn
  vị con", so the form presented a unit's own figure as consolidated from
  subsidiaries. No test can fail on that and a finance reader cannot catch it.
- **Boot the real thing once.** A round shipped 27 green tests and an
  application that answered only `/healthz`: every test built its subject by
  hand, so nothing ran the DI container and nothing noticed the routes were
  never mounted. **A test that verifies the pieces is not a test of the
  assembly.**

## Machine-enforced

Prose does not survive five agents. A lint rule costs no tokens and cannot be
ignored, so a rule belongs in CI wherever it can be expressed there.

| Check | Enforces |
|---|---|
| eslint `no-restricted-imports` on `@univerjs/*` outside calc-engine | #7 |
| `tide/no-hardcoded-display-strings` | #10 |
| `licence-check` — a real allowlist over every workspace, with a fixture | #12. It was a *blocklist* until 2026-08: anything nobody thought to name — SIL OFL, a proprietary package, a missing `license` field — passed in silence |
| container smoke test — image starts and answers `/healthz` | R3, and it caught a real defect |
| `deploy/delivery-test.sh` in a real cluster on every push | The only check that has ever caught anything. It proves the API answers, **both export formats download through the ingress**, a real bearer token is accepted while `x-tide-dev-*` headers are refused, and that the SPA's own JavaScript bundle is served as JavaScript and every brand PNG as a PNG — nginx answers a missing static file with `index.html` and a **200**, so an asset that never shipped is a broken image and no status code anywhere says why. Since F47 it also proves `/readyz` answers `ready` through the ingress **and** that the deployed Deployment's probes read `/healthz` for liveness and `/readyz` for readiness — an ingress request proves the endpoint exists, never that the kubelet uses it. **Adding a path — a format, an endpoint, a file read from the image — means adding its proof here**: four rounds shipped green and undeployable because the new path had never run anywhere but a laptop |
| CI builds natively on linux/amd64 | R2, and case-sensitive imports |
| `dep-check` — banned names **and banned scopes**, with a fixture | ORM and banned-service bans, and `@univerjs-pro/*` — which `licence-check` cannot catch, because Pro packages declare no licence at all |
| `REVOKE UPDATE, DELETE` on `fact_value`, asserted **as the credential the API actually runs with** | #1 — D45 moved it out of prose, and S2 (2026-08-19) moved it out of the test harness. Until then the application connected as the **schema owner**, who bypasses every revocation, while the tests proved them under a manual `SET ROLE` that production did not have. The delivery test now reads the deployed Secret, refuses if it still names the owner, checks `current_user`, and requires the forbidden write to fail |
| `brief-language-check` — handoff documents are English, keyed on a **ratio**, with a green English fixture and a watched-red Vietnamese one | `CLAUDE.md:113`. J13/J14 shipped in Vietnamese and contradicted the convention they quoted; on 2026-08-24 I did it again, four turns after reading the file. Measured over 41 handoff documents the two written in Vietnamese scored 91.2% and 84.0% while the highest English brief scored 13.7%, so the 40% threshold sits in a 70-point gap. Quoting Vietnamese UI strings stays legal — the product is Vietnamese. Two historical files are exempted by name, with the reason in the tool. **`PROMPT-*` was outside the pattern until 2026-08-31** — fifteen prompt files that the same five models execute from, unguarded, while the briefs beside them were checked |
| `brief-check` — a brief's version agrees across its header, its Revision section and its changelogs, with three watched-red fixtures | Two rounds stopped before creating a worktree because a brief disagreed with itself or with the gate that read it. **Two checks were built and cut**: resolving citations produced ~60 false failures on documents whose citations two reviews had confirmed correct, and field symmetry is unmatchable against the `F40_<X>_FIELD` placeholder convention. Both are recorded in the tool so nobody rebuilds them — a guard that fires on things that are fine is worse than no guard |
| **no privileged credential in the API pod's environment**, enumerated from the running pods and proved by privilege | #1 and D13, from the other side. S2 proved the application does not *use* the owner; S5 (2026-08-24) proved it cannot. The chart no longer carries the owner credential at all, a Pod-template checksum makes an upgrade actually roll the pods, and the guard walks every API pod by selector, treats every `postgres://` value as a credential, and requires **all six** revoked operations — `UPDATE`, `DELETE`, `TRUNCATE` on `fact_value` **and** `audit_log` — to be refused, each in its own transaction. It proves the **container environment** only: a ServiceAccount token is still mounted, and Helm's release history still holds the old credential |
| `REVOKE UPDATE, DELETE` on `audit_log`, plus a trigger that computes the chain | D13, and the same runtime-credential proof as the row above. `INSERT` stays allowed on both tables: the rule is *append-only*, not *no writes*, and a guard that forbade inserts would be wrong in the other direction |
| entity-scoped export, asserted with two units of **one** tenant | S1 (2026-08-19). Export creation, status and file download filtered by tenant alone, so a unit that knew a neighbour's submission id could download their workbook. The old guards used a *foreign tenant*, which is why they passed for years while the boundary did not exist — the decoy must have something to hide |
| `PARENT_APPROVER` gate on template authoring and period issuance, with `UNIT_APPROVER` negatives | S1. Every prior fixture built a parent subject, so the suite was green with or without a gate. `POST /issuances` creates submissions for every unit in the hierarchy version |
| composite foreign keys carrying `tenant_id` on `fact_value` and `record` | #2 — a cross-tenant fact is rejected by the database |
| application-role grant completeness, with explicit exclusions tested against PostgreSQL privileges | Every public table is SELECT-granted to `tide_app`, or its exclusion is named with a reason; missing grants cannot hide behind owner-connected tests |
| `cell_binding_fact_owner_coordinate` CHECK, asserted by a negative fixture | A fact-owning binding writes at `entity_scope = SELF` and `period_offset >= 0`. Negative offsets stay forbidden — an owner writing into a past period could restate approved data (R6) |
| `cell_binding_component_registry_fk` and publish-time registration | A `component_key` is registered vocabulary per indicator, not free text. `fact_cell` **sums** live components, so two spellings of one component do not lose a figure — they double it |
| `migration-check` — static `-- up`/`-- down` symmetry with A1/A2/A3 fixtures | Each migration owns the objects it creates and drops, over-drops are rejected, and idempotent `CREATE`/`ADD ... IF NOT EXISTS` needs a named migration/rule exemption |
| `tools/agent/stray-processes.sh` — enumerates by **working directory**, wired into `dispose.sh` and `worktree.sh done`, with a watched-red fixture | *"Leave the machine as you found it"*, which `dispose.sh` alone could not deliver: it takes down compose, and a shell blocked on a fifo is not a container. Watched red on a planted stray of F63's exact shape, watched green after the kill, and proved still reporting once the worktree directory was gone. The name-based check it replaced returned **0** against the same live process. It also had to survive its own `set -euo pipefail`: `ps` on a pid that exited between the `lsof` sample and the `ps` sample fails, and that killed the *assignment* one line before the check written for that race — silently, exit 1, no list. Both callers read that as "strays found", so `worktree.sh done` refused to retire a worktree over processes that no longer existed. Eight audit agents read this file and none saw it; running it found it on the first try. The fixture is committed now and runs in `validate` — until 2026-09-07 the "watched-red fixture" this row promised was a stray planted by hand in F64, and **nothing anywhere ran the script**, which is how the defect above kept |
| **the binding layer, the D6 pins and the typed figures are immutable once the thing above them is not a draft** — triggers on `cell_binding`, `platform_call`, `consolidation_input` and `submission_cell_value`, attempted in the delivery test **as the credential the deployed Secret carries** | #6, from the inside. An adversarial audit, not our own guards, found that D7 pins identifiers and never content: one UPDATE repointed a binding under a PUBLISHED version for every approved submission at once, one DELETE removed a D6 pin, and one INSERT into `submission_cell_value` while a form was UNDER_REVIEW became a **signed fact**. The fifteen-operation guard beside these greps for `permission denied` and uses `WHERE false`; **a BEFORE ROW trigger does not fire on a statement that matches no rows**, so these target real rows, expect the trigger's own word, and count their targets first — a probe over an empty set reads as a pass |
| `approval.rendered_hash` — every cell an approved workbook rendered, recomputed nightly at the pinned watermark and compared | #6, from the outside, and the only control here that **enumerates no table, verb or grant**. The four triggers close the paths we can name; this is what catches the next one, and it already has — `submission_cell_value` was found by the detector, not by the audit. `valid_from` is deliberately **not** constrained at the database: the obvious trigger turns twenty existing fixtures red starting with the seed, and the evidence is in `packages/db/AGENTS.md`. A verification that finds drift and says nothing is the same as no verification, so the job raises `error` with the drifted submissions and `warn` for an approved submission it cannot speak for |
| `route-coverage-check` — every route enumerated **from the controllers**, each required to appear in `deploy/delivery-test.sh`, with a committed exemptions file | *"Adding a path means adding its proof here"*, which was prose until an audit counted the greps and found the whole administration tab and the audit timeline had never run in a cluster. The guard then found two more nobody had named — `GET /submissions` and `GET /issuances/periods`, which between them are the first screen of the product. **Enumerate from the source; a guard that reads a hand-written list tests the list.** A stale exemption fails too: left behind after its route is renamed it exempts nothing and hides the next gap |
| `container-licences` — Dockerfile inventory in `validate`, image package/asset inventory in `images` | Every Dockerfile, base image and install is declared; sorted OS package baselines and non-`node_modules` font/binary assets are compared, with adjacent licence/copyright files required. Human licence classification remains open |

**A run that stops early must not be able to report success.** The delivery
script printed `completed and cleaned up` and exited 0 after two of seven
steps: its parse broke part-way — bash reads a script incrementally, so editing
the file while it runs does exactly that — and the EXIT trap saw `$?` still
zero. The verdict is now a marker set by nothing but the script's last line,
because *absence of a failure* is not the same fact as *reached the end*. Two
rules fall out of it: **never edit a file a running process is reading**, and
**a guard's success path needs a positive witness, not a silent one.**

**A guard that depends on the environment must say so when it fails.** Four
separate 401s in the delivery test were diagnosed by hand the same way — decode
the token, subtract, compare with the 305 s ceiling (300 s of realm lifespan
plus 5 s of clock tolerance). The fourth was `parent_token` at 311.87 s, and it
fired seventy milliseconds after a line saying tokens had just been re-minted,
so every signal on screen said *anything but expiry*. The trap now reports the
age of every token still in scope and marks the one past the ceiling; it reads
function locals, because bash scopes dynamically and the trap runs while those
frames are still on the stack. **Patching the instance guarantees the next
one** — fix the class in the same round.

**Every guard ships with a negative fixture that has been watched to fail, and
something has to run it.** A check nobody has seen go red is not a check — break
it on purpose, watch it, then commit the fixture beside it. Every row above has
one, and every one of them is invoked by `validate` or by `pnpm test`.

**That sentence was false for eleven days and this file was where it was
false.** The `stray-processes.sh` row promised a fixture; what existed was a
stray planted by hand during F64 and never committed, and no workflow, script
or test ever ran the guard. It was silently broken for some part of that window
and every round's disposal depended on it. **"Watched red once" is a thing that
happened; a fixture is a thing that keeps happening** — if the watching is not
committed and wired, the row is describing a memory. Two questions, not one:
*has this been seen to fail*, and *what runs it now*.

**Run the command the gate runs, not a command like it, and bound it in
minutes.** An entrypoint must end with `exec "$@"` or the image swallows its own
command line: round 20's web entrypoint hardcoded `exec nginx`, every local
check passed because `docker compose up` uses the default, and CI's
`docker run --rm tide-web sh -c '…'` started a web server instead of the check
and sat twenty-five minutes looking like slowness. **A guard that hangs is not
reporting** — give every one a timeout so a stall reads as a failure.

**A guard's expected value belongs in a committed file, and the comparison in
the tool.** Never read a pass condition out of a generated report — reports are
regenerated as a matter of course, so the condition could be rewritten by
rewriting prose. In its own file a change shows up alone in a diff, and putting
the comparison in the tool means it fails on a laptop too, not only in CI.
**And a guard that reads a hand-written list tests the list**: enumerate from
the source, or the first thing nobody remembered to add passes in silence.
**Enumerate at every level, not just the innermost one.** A guard that walked
every cell of one seeded workbook passed while the second workbook held the
defect it was written for: a guard that reads one document tests one document.
Ask what the *set* is — every cell, every document, every template, every
tenant — and enumerate that.

**And the same applies to the fix: find the second copy before you write it.**
Three times now the rule lived in two places and only one was repaired —
currency missing from both `fact_current`'s live-row key and the watermark CTE
the resolver builds by hand, where fixing the view alone would have left a green
suite over an application still losing facts; the period-stepping rule, which P1
then moved into one file for this reason; and a currency hardcoded into **two**
seeded workbooks where the round was briefed on one. SQL views beside
hand-built CTEs, and seed documents beside their siblings, are where a rule
quietly forks.

**A guard that is never run is not a guard, whatever it proves.** The nine
scalar resolver cases and the batch baseline sat in
`apps/api/test/measurements/resolve-bindings.equality.ts` — a standalone script
with a `main()`, matched by no vitest include, named by no package script and
called by no workflow. **It never ran in CI, for four months**, while the Round 1
characterisation guard beside it ran every time, because that one is a
`.test.ts`. F48 (2026-08-31) closed it: the matrix is now
`resolve-bindings.f48-equality.test.ts`, vitest collects it, and it runs on a
laptop and in CI without a workflow edit. **When you add an instrument, check
which of those two you have built** — the difference is the file name, and
nothing tells you when you get it wrong.

**Watch a guard's margin, not only its colour.** The Gate 2.5 period-chain test
passed CI at 59,597 ms against a 60,000 ms limit — 0.7% of headroom — for weeks,
so the next change of any kind turned it red and looked like the culprit. One
did, and I spent a round proving an innocent commit guilty. A guard nobody
watches the margin of fails on a date of its own choosing.

If a rule here could be checked mechanically but isn't, say so — that is worth
more than the feature you were asked for.
