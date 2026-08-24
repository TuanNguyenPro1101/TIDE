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
