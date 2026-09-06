# Database roles — what a DBA has to provision

TIDE uses **two** database credentials. The difference is not convenience; it is
the only thing that makes two of this project's non-negotiable rules real.

| Credential | Used by | Privileges |
|---|---|---|
| **owner** (`tide`) | migrations, seeding, pg-boss schema construction | owns the schema |
| **runtime** (`tide_runtime`) | the running API, including both queues | member of `tide_app`, plus DML inside the `pgboss` schema |

## Why two

`packages/db/migrations/0008_roles_and_grants.sql` revokes `UPDATE` and `DELETE`
on `fact_value` and on `audit_log` from `tide_app`. Those revocations are what
turn rule #1 (*a fact is never updated or deleted; a correction is a new row*)
and D13 (*the audit chain is append-only*) from prose into something the
database enforces.

**A superuser or the schema owner bypasses every one of them.** The migration
has said so since it shipped. Until 2026-08-19 the application connected as the
owner, so the revocations were decorative in every deployed environment while
the tests proved them under a manually forced `SET ROLE` — a condition
production did not have.

## What to run, once, per environment

1. **Create the runtime login role and give it membership of `tide_app`.**
   `tide_app` itself is `NOLOGIN` and is created by migration `0008`, so run the
   migrations first.

   ```sql
   CREATE ROLE tide_runtime LOGIN PASSWORD '<from your secret store>';
   GRANT tide_app TO tide_runtime;
   ```

2. **Build pg-boss's schema as the owner.** pg-boss cannot create it as a
   least-privileged role, and it must not be allowed to: granting `CREATE ON
   DATABASE` to the runtime role would hand back the ability this separation
   exists to remove. `tools/provision-pgboss.mjs` does construction and the
   grants below in one step, run with the **owner** credential.

3. **Grant the runtime role what the queues need, inside the `pgboss` schema and
   nowhere else** — `USAGE` on the schema and on `pgboss.job_state`, `SELECT,
   UPDATE` on `version`, full DML on `queue`, `schedule`, `job` and
   `job_common`, `SELECT, DELETE` on `job_dependency`, and `EXECUTE` on
   `create_queue` and `delete_queue`. The API keeps pg-boss's supervision loop,
   which is why expiry and retention need that DML.

4. **Point the API at the runtime credential and migrations at the owner.** Both
   live in secret management, but only the runtime credential belongs in the
   Helm release; supply the owner credential directly to the external migration
   or bootstrap process.

## What must stay true afterwards

- The runtime role can `INSERT` and `SELECT` on `fact_value` and can `INSERT`
  into `audit_log`. It must **not** be able to `UPDATE` or `DELETE` either.
- No `GRANT CREATE ON DATABASE` to the runtime role.
- No grant to the runtime role on any TIDE table beyond what `tide_app` already
  has. If the application appears to need one, that is a defect to report, not a
  grant to write.

`deploy/delivery-test.sh` asserts the first two on every run: it reads the
deployed Secret, refuses if it still names the owner, checks `current_user`, and
requires the forbidden writes to fail. If that assertion ever goes green against
an owner credential it has stopped being a control.

## How many connections a pod opens — what to size `max_connections` for

Each API pod holds **three independent connection pools**, one per client. The
number is per *client*, not per queue: the export client hosts three queues —
`tide-export-xlsx`, `tide-export-retention` and, since 2026-09-05, the nightly
`tide-render-drift` verification — and they share its pool. **A background job
that rides an existing client costs nothing here; one that opens its own pg-boss
client changes this table and the number PTSC provisions against.** That is the
reason the render-drift job was put on the export client rather than given its
own.

| Pool | Config key | Chart default |
|---|---|---|
| application (Kysely) | `DATABASE_MAX_CONNECTIONS` | 10 |
| submit queue (pg-boss) | `SUBMIT_QUEUE_MAX_CONNECTIONS` | 10 |
| export queue (pg-boss) | `EXPORT_QUEUE_MAX_CONNECTIONS` | 10 |

pg-boss forwards its whole constructor config to `new pg.Pool`, so the `max` set
in each `new PgBoss({...})` bounds that client's pool. Before F52 neither queue
client set one and node-postgres applied its own `max: 10` — so 10 was already
the value in force; F52 only made it a named, provisionable number.

**Configured worst case, per pod:**

```
per replica (shipped)        = DATABASE_MAX_CONNECTIONS
                             + SUBMIT_QUEUE_MAX_CONNECTIONS
                             + EXPORT_QUEUE_MAX_CONNECTIONS
                             = 10 + 10 + 10 = 30

per replica (notify-enabled) = 30 + 1
```

The `+1` applies only when `SUBMIT_QUEUE_NOTIFY=true`: pg-boss then holds one
dedicated `LISTEN` connection, and only the submit client has a notify setting
today. It ships `false`.

| Replicas `R` | Shipped (`R × 30`) | Notify-enabled (`R × 31`) |
|---:|---:|---:|
| 1 | 30 | 31 |
| 2 | 60 | 62 |
| 3 | 90 | 93 |

This is the number the API alone can demand. **Keycloak, interactive admin
sessions and PostgreSQL's own superuser reserve (`superuser_reserved_connections`,
default 3) are additional and must be added on top.** In the Compose topology
Keycloak shares the same PostgreSQL server; in production it may not.

PostgreSQL's `max_connections` defaults to 100. Nothing in `deploy/` sets it, so
whoever provisions the server must confirm it clears `R × 30` plus the demand
above — for the pilot's expected replica count that is a server setting, not a
TIDE one.

**Observed demand (context, not a cap):** with both pg-boss clients booted at
the shipped `max: 10` and an 8-send concurrent burst driven at each, the submit
pool peaked at **8** sessions and the export pool at **8**, sampled every 25 ms
(`apps/api/test/measurements/f52-connection-budget.test.ts`, ARM64 laptop,
Compose PostgreSQL 17). That is demand under one synthetic workload; it says
nothing about the cap, which is proved separately by exceeding a distinctive
small cap and watching the pool refuse the fourth session.
