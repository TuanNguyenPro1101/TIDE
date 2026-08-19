# BRIEF-S2 — finish S1 Part C: let the least-privileged role run the queues

**Revision.** `main` is `9bdd079` and carries S1 parts A and B. **Part C is
already written and is sitting on `feature/s1`** — branch from there, do not
re-implement it. `origin/main` is `cba7d5f`; everything since is local.

The delivery test is green on `9bdd079` at `TIDE_INGRESS_PORT=18080`, exit 0.

---

## Where S1 stopped, and why that was correct

Part C split the database credential in two: migrations keep the schema owner,
the API runs as `tide_runtime`, a member of `tide_app`. Its guard proved both
halves — `current_user` is no longer the owner, and `UPDATE fact_value` is
refused by PostgreSQL. That is rule #1 of `/AGENTS.md` becoming a control
instead of prose, and it is the whole point.

Then the run failed:

```
submit_queue_unavailable: permission denied for database tide
export_queue_unavailable: permission denied for database tide
queued failed submit remained PROCESSING
```

**pg-boss cannot create its own schema as a least-privileged role.** Both queues
die, so the submit fallback and every export die with them.

The agent was forbidden to add grants and reported instead. That was the right
call and this round exists because of it. **The gap is not new**: it has been
latent in `0008_roles_and_grants.sql` since it shipped, invisible only because
nothing had ever actually run as `tide_app`.

---

## The shape, decided here

**The owner builds pg-boss's schema. The runtime is granted the least it needs
on that schema and told not to build anything.**

Both halves are supported by the installed pg-boss and you do not have to invent
either. From `pg-boss@12.27.0`:

- `getConstructionPlans(schema?)` is exported from the package root
  (`dist/index.d.ts:7`) and returns the SQL that builds the schema.
- `MaintenanceOptions` carries **`createSchema?`**, **`migrate?`** and
  **`supervise?`** (`dist/types.d.ts:87-89`).

So: the bootstrap runs construction as the owner; the API constructs its client
with schema creation and migration turned off.

**Where each half lives:**

- **Construction runs where migrations already run** — the delivery bootstrap
  job (`deploy/delivery-test.sh`, the `$BOOTSTRAP_JOB` that already calls
  `@tide/db/dist/cli.js` and `seed.js`) and the equivalent local path in
  `docker-compose.yml` / `tools/demo-*.sh` that Part C already touched.
- **The grants are provisioning, not a migration.** `packages/db/` is a danger
  zone and **any new object there is Ask first** — and these are not TIDE's
  tables to begin with, they are pg-boss's. Do not add them to `0008` or to a
  new migration. If you conclude a migration is unavoidable, **stop and say
  so** rather than writing one.

**Grant only what the queues need**, and work it out from what the code actually
does rather than from a guess: `USAGE` on the schema, the DML the workers
perform on its tables, and `USAGE` on its sequences if the installed version
uses any. Decide explicitly what to do about `supervise` — pg-boss's own
maintenance deletes and archives, so if the API supervises, the runtime role
needs those rights too; if you move supervision elsewhere, say where and why.

---

## The rule that governs this round

S1's brief said *do not add grants*. This one asks you to add exactly one set,
so the boundary has to be sharper:

- **Grant only inside the `pgboss` schema.** Never widen anything on a TIDE
  table.
- **If the runtime turns out to need a privilege on `fact_value`, `audit_log`,
  or any TIDE table — stop.** Report it and hand back. That is not a grant to
  write; it is a finding that something is reaching the database from the wrong
  place, and it needs its own decision.
- **Never grant on the database itself** (`GRANT CREATE ON DATABASE`) to make
  construction work at runtime. That hands the runtime role the very ability
  this round exists to take away.

---

## The fixture that decides this round

A grants round that only proves the happy path is how a `REVOKE` quietly stops
meaning anything. Two assertions, both in `deploy/delivery-test.sh`, and the
second matters more:

1. **The queues work under the runtime role** — the forced-queue legs S1 broke
   pass again end to end, and an export downloads through the ingress.
2. **The runtime role still cannot touch TIDE's protected tables.** Keep Part
   C's `current_user` check and its refused `UPDATE fact_value`, and add the
   same for `audit_log` (D13). **Run them after the new grants exist**, so the
   test proves the grants did not widen anything.

Watched red, both directions, and paste both diffs:

- remove the new grant → the queue leg fails as it does today;
- grant the runtime role `UPDATE` on `fact_value` on purpose → assertion 2 goes
  red. If it does not, assertion 2 is decoration and must be rewritten.

---

## Out of scope

Everything else in the register (`founder docs/UX-FINDINGS.md`), including the
failed-submit polling and banner, the liquidity report default period, the
reconciler's `findJobs` cost, the serial submit worker, and the progress board's
N+1. Do not touch `apps/api/src/data/`, the state machine, consolidation,
snapshot pinning or the audit chain beyond reading them.

## Machine state

Docker is **up** at the time of writing and the founder's demo stack may be
running: it binds 8080, 8081, 5432 and 9000. Run the delivery test on the
alternate ingress port, which does not collide:

```bash
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` in a run you hand back.
**Do not stop containers you did not start** — say so instead and the
orchestrator will free what you need.

You may open the browser and sign in with the demo accounts (`parent-demo`,
`unit-a-demo`, `unit-b-demo`, `unit-c-demo`, password printed by `demo-up.sh`).

## Acceptance

1. `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test`
2. `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh` **green end to end**,
   including the forced-queue legs and both export formats.
3. Both watched-red diffs from the section above.
4. One paragraph for the founder: what an on-premise deployment at PTSC needs
   its DBA to run once, in plain terms. This is going into a letter to their IT
   team — write it so a DBA who has never seen this repository can act on it.

## Rules that apply

Root `AGENTS.md` #1, #2, #12 · D13 · `packages/db/AGENTS.md` (**Ask first** for
any new table, column, or migration) · `apps/api/AGENTS.md` wiring rules.

**Leave the machine as you found it** — `tools/agent/dispose.sh` from your own
worktree, plus the two `pgboss` connection checks in root `AGENTS.md`.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could
not do**. Include both watched-red diffs, the exact grant set you settled on and
why each privilege is there, and the DBA paragraph.
