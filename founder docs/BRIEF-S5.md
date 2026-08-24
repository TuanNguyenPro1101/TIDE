# BRIEF-S5 — the schema-owner credential must not be inside the API pod

**Revision.** `main` is `3cbec02`; `origin/main` is the same and CI is **green on
all four jobs** for `031ec4e` ([run
32683703887](https://github.com/TuanNguyenPro1101/TIDE/actions/runs/32683703887)).
The commit adding this brief and its sibling `BRIEF-F30.md` sits on top of
`3cbec02`, so this brief is two commits behind itself the moment you read it.
Nothing else has landed.

**Round type.** Security and delivery. Helm and the delivery test are
*move-fast* territory under `AGENTS.md`; `packages/db/` and `apps/api/src/data/`
are **not in scope** and a defect found there is **reported, not fixed**.

---

## The finding

`deploy/helm/tide/templates/secret.yaml:9-12` puts four keys in one Secret:

```yaml
  MIGRATIONS_DATABASE_URL:      # postgresql://tide:...        ← schema owner
  DATABASE_URL:                 # postgresql://tide_runtime:... ← least privileged
  EXPORT_S3_ACCESS_KEY_ID:
  EXPORT_S3_SECRET_ACCESS_KEY:
```

`deploy/helm/tide/templates/api-deployment.yaml:37-41` then mounts the **whole**
Secret into the API container with `envFrom: secretRef`. So the running API
process has the schema owner's connection string in its environment.

**Why that matters more than it looks.** Migration `0008_roles_and_grants.sql`
revokes `UPDATE` and `DELETE` on `fact_value` and `audit_log` from `tide_app`.
Those revocations are what turn rule #1 and D13 from prose into something the
database enforces — and `deploy/database-roles.md:19` states plainly that **the
schema owner bypasses every one of them**. S2 (2026-08-19) fixed the application
so it *connects* as `tide_runtime`. It did not stop the owner credential from
*being in the pod*. Anyone who can read that process's environment — an RCE, a
`kubectl exec`, a crash dump, a debug endpoint — can open a second connection as
the owner and rewrite approved financial history, and the audit chain trigger
runs as the same owner.

The guard at `deploy/delivery-test.sh:902` (`prove_runtime_database_role`) is
correct and passes: it reads `DATABASE_URL` from the deployed Secret, refuses if
the user is `tide`, checks `current_user`, and proves both forbidden writes fail.
**It proves the application does not use the owner. It cannot prove the
application could not.** That gap is this round.

## What I checked before writing this, so you do not have to

`MIGRATIONS_DATABASE_URL` is read by **nobody**:

- No occurrence anywhere in `apps/` or `packages/` — the API never reads it.
- The bootstrap Job that actually runs migrations is created by
  `deploy/delivery-test.sh:3192` and passes
  `DATABASE_URL=$DELIVERY_MIGRATIONS_DATABASE_URL` from the script's own shell
  variable (`:24`), not from the chart's Secret.

So in the API pod the key is **pure attack surface with zero function**. The four
sites that mention it at all are `secret.yaml:9`, `values.yaml:90`,
`delivery-test.sh:24` and `delivery-test.sh:3230`.

## Scope

**Do this and nothing else.**

1. **Split the Secret.** Keep `{{ include "tide.fullname" . }}-api-secrets` for
   what the API needs — `DATABASE_URL`, `EXPORT_S3_ACCESS_KEY_ID`,
   `EXPORT_S3_SECRET_ACCESS_KEY` — and move `MIGRATIONS_DATABASE_URL` into a
   second Secret, `{{ include "tide.fullname" . }}-migrations-secrets`.

   **Keep both values in `values.yaml`.** The comment at `values.yaml:86-88`
   states the intent — *"Keeping both URLs explicit prevents a future bootstrap
   job from quietly reusing the API credential"* — and that intent is right. The
   defect is the delivery, not the declaration. Do not delete
   `migrationsDatabaseUrl`.

2. **Mount only the runtime Secret in the API Deployment.** `api-deployment.yaml`
   must not reference `-migrations-secrets` in `envFrom`, `env`, or a volume.

3. **Before you edit, find the set.** Grep for the Secret's name and for
   `MIGRATIONS_DATABASE_URL` across `deploy/`, `apps/`, `packages/`, `tools/`
   and `.github/`. If anything besides the API Deployment mounts
   `-api-secrets` — the web Deployment, a Job, a test — say so in your report
   before changing it. **Three times on this project a rule lived in two places
   and only one was repaired.**

4. **Update the second copy of the rule.** `deploy/database-roles.md:50` says the
   chart *"carries them as two separate values"*. After this round that sentence
   is wrong in the way that matters: make it say two separate **Secrets**, and
   that the API Deployment mounts only the runtime one. One sentence — do not
   rewrite the document.

5. **Add the guard, beside the existing one, not inside it.** A new function in
   `deploy/delivery-test.sh`, defined beside `prove_runtime_database_role` (declared
   at `:902`) and called on the line after its call site at `:3244`. **Do not
   modify `prove_runtime_database_role`.**

## The guard

It must prove, against the **deployed pod**, that no credential reachable from
the API process authenticates as the schema owner.

**Enumerate from the process, never from a list you typed.** A guard that checks
only the key `MIGRATIONS_DATABASE_URL` tests that key; the first credential that
arrives under a different name passes in silence. So:

- `kubectl exec` into the API deployment and read **every** environment variable.
  The image is `node:22.18.0-bookworm-slim` and runs as uid 10001, so `node -e`
  over `process.env` is available and does not depend on the image keeping a
  shell or `printenv`.
- For every value that parses as a PostgreSQL URL, extract the username.
- **Fail if any of them is the schema owner.** Derive the owner's name from the
  chart's `-migrations-secrets` Secret rather than hardcoding `tide`, so the
  guard still works when a deployment renames the role.
- Fail if the API pod's environment defines `MIGRATIONS_DATABASE_URL` at all.
- Print what it found — the count of environment variables inspected and the
  distinct usernames seen — so a future reader can tell the guard looked at
  something.

Give it a bounded `--request-timeout`, as the neighbouring calls do. **A guard
that hangs is not reporting.**

## Watched red — the deliverable, not the paperwork

`AGENTS.md`: *every guard ships with a negative fixture that has been watched to
fail.* Break it on purpose and watch:

1. Temporarily restore `api-deployment.yaml` to mount both Secrets.
2. Run the delivery test. **The new guard must fail, and
   `prove_runtime_database_role` must still pass** — that contrast is the whole
   point, because it demonstrates the old guard could not see this.
3. Restore, re-run, both pass.

Paste both outputs verbatim. If the deliberate break produces no red, **suspect
the break before you suspect the guard** — an inert break reads exactly like a
blind guard, and only one of the two is a finding.

## Acceptance

- `pnpm lint`, `pnpm typecheck`, `pnpm licence-check`, `pnpm dep-check` — exit 0.
- `helm template` renders both Secrets, and the rendered API Deployment
  references only `-api-secrets`. Paste the rendered `envFrom` block.
- `deploy/delivery-test.sh` passes end to end, including the new guard.
- The watched-red evidence above.
- `git status --short` empty at the end; paste it.

## Not yours

- **Do not change how migrations run.** If the split turns out to need a
  migration `Job` in the chart, **stop and say so** — a new deployed service is
  *Ask first* under `AGENTS.md`, and it is my call, not this round's.
- Do not touch `packages/db/`, any migration, or any `GRANT`/`REVOKE`.
- Do not weaken, rename or restructure `prove_runtime_database_role`.
- Do not change credential *values*, rotate anything, or add a secret store.
- Do not set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Machine state, measured just now

- **Free:** no containers running; 5432, 8080, 8081, 9000, 15432 and 18080 all
  unbound; one worktree only (the primary checkout); no k3d cluster; no stray
  API process.
- `deploy/delivery-test.sh` binds 8080 by default and can be moved to another
  ingress port — an earlier round used 18080. `demo-up.sh` cannot be moved, so
  do not start it in this round.
- If you need PostgreSQL outside the cluster, `POSTGRES_HOST_PORT` overrides the
  host binding (`docker-compose.yml:9`); 15432 and 15433 are free.
- Work in your own worktree — `tools/agent/worktree.sh new s5-secret-split` —
  because `dispose.sh` refuses to run in the primary checkout.
- Node `22.18.0` (`.nvmrc`).

## Report

What changed, the rule IDs it rests on, the rendered manifests, both watched-red
outputs, the delivery-test result, and **what you could not do**. Commit on your
own branch. **Do not commit to `main`, do not merge, do not push.**
