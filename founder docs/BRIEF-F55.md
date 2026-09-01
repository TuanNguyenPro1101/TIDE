# BRIEF F55 — refuse what the roll-up does not implement, and stop the app rewriting who approved

**Version 1.** Two refusals, both in danger zones, both small, and both closing
findings from the adversarial audit of 2026-09-01. The round is declared
danger-zone work from the start so it gets one deliberate line-by-line review
rather than being folded into something else.

Delivery round, `apps/api` + `packages/db` + `packages/shared` + `apps/web`.
**No measurement.** Target model: **terra**.

## Revision

This is **v1**, written against `af67ac0` on local `main`. The last green CI is
`2eaaf4c` (run `33503853772`, all four jobs `success`); since then `main` has
gained the F54 merge and the consolidation decision below, neither of which has
been through CI.

Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here.

## Part A — issuance refuses a hierarchy the roll-up cannot honour

**The decision this rests on, taken 2026-09-01:** *cash-flow consolidation is
`FULL` regardless of `ownership_pct`.* A 51%-owned unit contributes **100%** of
its cash flow to the parent. It is recorded in `packages/db/AGENTS.md` beside the
`entity_edge` rule, and it makes the resolver's unweighted `SUM` **correct**
rather than provisional.

So `ownership_pct` is not a multiplier and never will be on this path. **What is
left is the hazard:** `entity_edge.method` permits `FULL`, `PROPORTIONAL` and
`EQUITY` (`packages/db/migrations/0002_master_data.sql:57-59`), and **nothing
implements the last two**. `binding.repository.ts` builds `entity_scope` from
`entity_edge` on ids alone and sums without weight. Set a unit to
`PROPORTIONAL`, and it consolidates at 100% **in silence** — the screen shows a
percentage, the parent's closing balance ignores it, no test fails, and a finance
reader cannot see it.

The seed is all `FULL`, which is why every fixture passes today. That is the
decoy failure `AGENTS.md` already records: a mould row the system could
legitimately hold, indistinguishable from the real one.

### Where the refusal goes, and the precedent to copy

**Inside `apps/api/src/data/issuance.repository.ts`, in the same transaction as
the issue**, not in a separate service-level read. The precedent is in that file:
`:212-218` throws `IssuanceError('CALENDAR_UNAVAILABLE', …)` from inside the
transaction when the working calendar cannot serve the period. Copy that shape.

Doing it there rather than as a read-then-decide in the service is one query
instead of two and cannot race a hierarchy edited between the check and the
insert.

Add `CONSOLIDATION_METHOD_UNSUPPORTED` to `IssuanceErrorCode`
(`apps/api/src/issuance/issuance.errors.ts:1-5`), map it in
`apps/api/src/http/api-errors.ts` beside `CALENDAR_UNAVAILABLE` (`:66`) —
`UNPROCESSABLE_ENTITY` is the right status, the request is well-formed and the
data is not — and add its `messageKey` to `apps/web/src/i18n.ts`. **Rule #10: no
hardcoded display strings**, and the key must exist or the SPA shows a raw code.

The refusal must **name the offending edges** in its params — entity ids and the
method found — because an operator who cannot see which unit is wrong will edit
the wrong one.

**Check every edge of the hierarchy version being issued**, not only edges
reachable from the entities that get submissions. The set is the hierarchy, and a
guard that reads a subset tests a subset.

### What this deliberately does not do

- **It does not tighten the `CHECK` constraint.** `PROPORTIONAL` and `EQUITY`
  stay legal values in the column; the column is a true fact about the org and
  may serve reporting that does not exist yet. Narrowing a `CHECK` is a migration
  that forecloses that, and nobody has asked for it.
- **It does not touch the resolver.** The unweighted sum is correct.
- **It does not hide `ownership_pct` from the Administration screen.** The label
  reads "Tỷ lệ sở hữu" and that is true. What was wrong was
  `founder docs/BRIEF-ADM1.md` calling it a consolidation input; that is a closed
  historical brief and it is not rewritten.

**Watched red:** a fixture that issues against a hierarchy version carrying one
`PROPORTIONAL` edge and requires `CONSOLIDATION_METHOD_UNSUPPORTED`, plus its
inverse — an all-`FULL` hierarchy that issues normally. Then break it: accept
every method, watch the first fixture fail, restore. **The negative must be a
hierarchy the system could legitimately hold**, not a malformed row.

## Part B — the database refuses to rewrite who approved

`packages/db/migrations/0008_roles_and_grants.sql:26-35` grants
`SELECT, INSERT, UPDATE, DELETE` to `tide_app` on a long list that includes
**`approval`**, **`submission_event`** and **`derivation_snapshot`**. Only
`fact_value` (`:42`) and `audit_log` (`:47`) carry the revocations.

`approval` holds `actor`, `signature_ref` and `decision`
(`0006_submission_workflow.sql:88-101`), plus `on_behalf_of`, which
`0009_submission_versions_and_consolidation.sql:61` adds later — **v1 put
`on_behalf_of` in `0006` and the round caught it.** It changed nothing about the
three `REVOKE` lines, which is why it was reported rather than stopped on, and
that was the right call. The hash-chained counterpart records a
summary only — `{ snapshotId, factCount }` at
`apps/api/src/data/submission.repository.ts:1704-1723` — so **`audit_log` can
prove that submission X was approved against snapshot S with N facts, and the row
saying *who* approved can be updated or deleted without the chain noticing.**

`derivation_snapshot` holds the `fact_watermark` that makes an approved figure
reproducible. `submission_event` is the record of what happened.

Two things make this worth a round now rather than later:

- **The founder chose manual database correction** as the path for fixing an
  approved submission (2026-09-01), since no in-app version mechanism exists.
  That makes the owner credential the intended tool — and makes it matter that
  the *application* role is not also holding the same power by accident.
- **B4.9 plans to put an external eOffice signer's identity in
  `approval.signature_ref` / `approval.actor`.** That turns this table into the
  legal record. Revoking now is one migration; revoking after that lands is a
  conversation.

### The migration

`packages/db/migrations/0024_append_only_approval_records.sql`, hand-written with
`-- up` / `-- down`, symmetric, following the shape of `0008`'s revocation lines:

```sql
REVOKE UPDATE, DELETE, TRUNCATE ON approval FROM tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON submission_event FROM tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON derivation_snapshot FROM tide_app;
```

`INSERT` and `SELECT` stay. The rule is **append-only, not no-writes** — a
revocation that forbade inserts would be wrong in the other direction, which is
the mistake `AGENTS.md` records beside the `audit_log` row.

**I checked before briefing this and found no writer**: `grep` across
`apps/api/src` and `packages/db/src` for `UPDATE`/`DELETE` against those three
tables, in both Kysely builder and raw-SQL forms, returns nothing. **Verify that
yourself before you write the migration** — if you find one, the brief is wrong
and this is a stop, not a ruling.

`migration-check` enforces `-- up`/`-- down` symmetry and that a migration owns
what it creates; make sure the down direction restores exactly what `0008`
granted and nothing more.

### The proof is the guard that already exists

`deploy/delivery-test.sh` enumerates forbidden operations as the **runtime
credential**, from the running pods, in a heredoc table at `:3992-3997`:

```
UPDATE fact_value|UPDATE fact_value SET value_num = value_num WHERE false;
...
TRUNCATE audit_log|TRUNCATE audit_log;
```

Six rows today. Extend it to **fifteen** — five tables × three operations —
following the same `WHERE false` shape so nothing is actually written. Each must
be refused in its own transaction, as the existing ones are.

`deploy/delivery-test.sh` is **in scope for that table and nothing else**.

**Watched red:** revert the migration's `-- up` locally, run the extended proof,
watch the three new tables' operations succeed where they must fail, restore.
**This round runs the delivery test** — it is the only place the runtime
credential is exercised, and a privilege claim proved under a manual `SET ROLE`
is the exact mistake S2 corrected.

## Verdict — exhaustive, first matching row

```
F55_VERDICT=WIRED | GUARD_FAILED | BLOCKED | INCONCLUSIVE
```

| Verdict | When |
|---|---|
| `BLOCKED` | A writer to `approval`, `submission_event` or `derivation_snapshot` exists — the brief is wrong, stop and report it |
| `GUARD_FAILED` | Any watched-red control could not be produced, or the delivery test is red for a reason this round caused |
| `WIRED` | Both refusals in place; the issuance fixture and its inverse, watched red; the migration with symmetric down; fifteen forbidden operations refused as the runtime credential, watched red by reverting the up; and the suite green |
| `INCONCLUSIVE` | Anything else — name the step you could not produce |

## Report

`founder docs/REPORT-F55.md`, machine-readable block first, `NOT_RUN` on
anything not reached.

```
F55_VERDICT=WIRED|GUARD_FAILED|BLOCKED|INCONCLUSIVE
F55_METHOD_REFUSAL_IN_TRANSACTION=YES|NO
F55_METHOD_REFUSAL_NAMES_EDGES=YES|NO
F55_METHOD_CHECKS_WHOLE_HV=YES|NO
F55_METHOD_FIXTURE_RED=YES|NO
F55_METHOD_INVERSE_FIXTURE=PASS|FAIL
F55_ERROR_CODE=CONSOLIDATION_METHOD_UNSUPPORTED
F55_ERROR_HTTP_STATUS=<status>
F55_I18N_KEY_PRESENT=YES|NO
F55_CHECK_CONSTRAINT_UNCHANGED=YES|NO
F55_RESOLVER_UNCHANGED=YES|NO
F55_EXISTING_WRITERS_FOUND=NONE|<list>
F55_MIGRATION=0024_append_only_approval_records.sql
F55_MIGRATION_CHECK=PASS|FAIL
F55_FORBIDDEN_OPERATIONS=<n, expected 15>
F55_RUNTIME_CREDENTIAL_PROOF=PASS|FAIL
F55_MIGRATION_REVERT_RED=YES|NO
F55_DELIVERY_TEST=PASS|FAIL
F55_INSERT_STILL_ALLOWED=YES|NO
F55_SUITE=PASS|FAIL
```

`F55_SUITE` is exactly `pnpm lint && pnpm typecheck && pnpm -F api test`.

Then, in prose: where the refusal sits and why in the transaction; the fixture and
its inverse; the writer search and what it returned; the migration with its down
direction; the fifteen operations and the reverted-migration red; and **what you
could not do**.

## Scope

**In:** `apps/api/src/data/issuance.repository.ts`;
`apps/api/src/issuance/issuance.errors.ts`; `apps/api/src/http/api-errors.ts`;
`apps/web/src/i18n.ts` (one key); `packages/db/migrations/0024_*.sql`;
`deploy/delivery-test.sh` (**the forbidden-operations table only**); tests;
`founder docs/REPORT-F55.md`.

**Out, and a defect found in any of these is reported, not fixed:**
`apps/api/src/data/binding.repository.ts` and the whole resolver;
`packages/calc-engine/`; the submission state machine; `audit_log`'s trigger and
chain; every other migration; the rest of `deploy/delivery-test.sh`; `.github/`.

**Explicitly not done here:** narrowing the `method` `CHECK`; weighting anything
by `ownership_pct`; changing the Administration screen; rewriting
`founder docs/BRIEF-ADM1.md`; and the `assertDevelopmentContextAllowed` deletion
F53 descoped.

## Danger zones — this round is entirely in them

`apps/api/src/data/` and `packages/db/` both get **line-by-line review at
handback**. That is why this round exists separately instead of riding along with
F54: a danger-zone patch folded into another round is drift wearing a green tick.

Keep both changes as small as they can be. If either grows past what this brief
describes, **stop and say so** — that means the brief is wrong about the shape.

## Machine

Free, and I checked: nothing on 5432, 8080, 8081, 9000, 15432; `docker ps`
empty; only the primary worktree.

- `eval "$(fnm env)" && fnm use 22.18.0`, then `node -v` must print `v22.18.0`,
  in **every** shell including a background job's.
- `tools/agent/worktree.sh new f55-append-only-approval`.
- Bring up your own Compose PostgreSQL from your worktree.
- **This round runs `deploy/delivery-test.sh`** — it needs a Docker socket and
  builds images; it brings up its own k3d cluster and registry and disposes of
  them. `demo-up.sh` and the delivery test both bind 8080; the delivery test can
  be moved to another ingress port (18080 has been used).
- **If you run the delivery test more than once, check `k3d cluster list` and
  `k3d registry list` by hand before handing back.** `CLUSTER_WAS_PRESENT` cannot
  tell the founder's cluster from your own first run, and F47 leaked one exactly
  that way.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.
- Before handing back: `tools/agent/dispose.sh` from your worktree — F53 fixed
  its built-image leak, so confirm the image is gone and say so — plus the
  stray-process and queue client-address checks. The clients are
  `pgboss-submit` and `pgboss-export`; the query uses `LIKE 'pgboss%'`.

## Rulings, not stalls

For ordinary ambiguity, decide and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

**Stop, and do not rule**, for: anything on **Ask first**; a writer to any of the
three tables; either change growing past this brief's shape; and a brief that
contradicts itself or `AGENTS.md`.

## Ask first

- Any change to the submission state machine, or to `audit_log`'s trigger.
- Narrowing the `method` `CHECK` constraint, or any other schema change beyond
  the three revocations.
- Any shipped default.
- Any new dependency.

## What this round cannot answer

- **What the legacy `*0.6` is.** O23 narrowed on 2026-09-01: if it were an
  ownership ratio applied to consolidation it would contradict the rule PTSC
  gave, so it is either an allocation ratio or a place the legacy files diverge.
  Ban TCKT answers that, not this round.
- **Whether `PROPORTIONAL` or `EQUITY` should ever be implemented.** Nobody has
  asked; this round refuses them rather than guessing.
- **Whether the audit chain is legal non-repudiation.** It is not, O12 is open,
  and revoking these grants does not change that.
- **x86 production-like infrastructure.** Still blocked on **B3.5**.
