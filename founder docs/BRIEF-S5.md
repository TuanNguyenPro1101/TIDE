# BRIEF-S5 — the schema-owner credential must not be inside the API pod

**Revision.** `main` is `c6293b6`; **`origin/main` is `031ec4e` and four commits
are local and unpushed.** CI is green on all four jobs for `031ec4e` ([run
32683703887](https://github.com/TuanNguyenPro1101/TIDE/actions/runs/32683703887)),
so **CI has seen none of the four commits above it**, including this brief.

**This is v3.** v1 and v2 were both NO-GO. What changed in v3: the round can no
longer claim to remove the credential from the *release*, because Helm keeps
every prior revision; the privilege proof tests **six** forbidden operations
rather than two; and the exact-key watched-red no longer references a
two-Secret topology that only ever existed in v1's design.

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

## What this round can and cannot claim

**It cannot remove the credential from the Helm release history.** Helm stores
each revision as its own release Secret, holding that revision's values and
rendered manifests. After this round, revisions created before it still contain
the owner URL, and `helm rollback` to one of them restores the vulnerable
manifest exactly as it was written.

So the property this round proves, and the words the report must use:

> The current rendered release and every current API container environment no
> longer expose the schema-owner credential.

**Do not write "removed from the release".** If the requirement is to purge the
credential from cluster and release history, that is credential rotation plus
historical release-Secret handling plus a rollback policy — a separate
operator-security round, and mine to open.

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

1. **Remove the owner credential from the release entirely.** Delete
   `MIGRATIONS_DATABASE_URL` from `secret.yaml`, delete `migrationsDatabaseUrl`
   from `values.yaml`, and delete the `--set-string` that feeds it at
   `delivery-test.sh:3230`. The owner credential stays where it already lives —
   the bootstrap/provisioning path outside the Helm release.

   **v1 asked for a second Secret instead, and that was wrong.** A Secret with no
   consumer still puts the owner credential into the cluster and into the release,
   and buys nothing. The comment at `values.yaml:86-88` — *"Keeping both URLs
   explicit prevents a future bootstrap job from quietly reusing the API
   credential"* — is a **comment, not a control**; a future Job can still reuse
   the wrong one. When a real migration Job is designed it is *Ask first*, and the
   credential arrives with the workload that needs it.

2. **Make the upgrade actually take effect.** Deleting a key from a Secret does
   **not** change the Pod template, so a running API pod is not restarted and
   keeps `MIGRATIONS_DATABASE_URL` in its environment from before the upgrade.
   Kubernetes does not refresh `envFrom` values in a running container, and Helm's
   own guidance is to trigger a rollout with a checksum annotation. Add a checksum
   of the rendered API Secret to the API Pod template annotations, or an
   equivalent rollout trigger.

   **A fresh-install delivery test cannot see this defect**, which is exactly why
   it needs its own acceptance — see below.

3. **Before you edit, find the set.** Grep for `MIGRATIONS_DATABASE_URL`,
   `migrationsDatabaseUrl`, and the Secret's name across `deploy/`, `apps/`,
   `packages/`, `tools/` and `.github/`. Report what you find before changing it.
   I have already checked and believe the sites are `secret.yaml:9`,
   `values.yaml:90`, `delivery-test.sh:24` and `delivery-test.sh:3230` — **verify
   that rather than trusting it**, and note that `:24` feeds the bootstrap Job at
   `:3192` and must stay.

4. **Update the second copy of the rule.** `deploy/database-roles.md:50` says the
   chart *"carries them as two separate values"*. After this round the chart
   carries only the runtime one. One sentence — do not rewrite the document.

5. **Add the guard, beside the existing one, not inside it.** A new function in
   `deploy/delivery-test.sh`, defined beside `prove_runtime_database_role`
   (declared at `:902`) and called on the line after its call site at `:3244`.
   **Do not modify `prove_runtime_database_role`.**

## The guard

It must prove, against **every live API pod**, that no PostgreSQL credential in
the container environment has the privileges this project's rules depend on being
absent.

**Prove the privilege, not the username.** v1 asked you to compare the username
against the schema owner's. That is a proxy: the property that matters is *this
credential cannot modify `fact_value` or `audit_log`*, and a second privileged
role that is not named `tide` would pass a name check while failing the property.

- Enumerate **all** pods of the API deployment by label selector.
  `kubectl exec deployment/...` picks one pod, and one pod is not the deployment.
- In each, read every environment variable. The image is
  `node:22.18.0-bookworm-slim` running as uid 10001, so `node -e` over
  `process.env` works without depending on a shell or `printenv`.
- **Fail closed on parsing.** Treat every value beginning `postgres://` or
  `postgresql://` as a credential. If one cannot be parsed, that is a failure, not
  a skip.
- For each credential found, connect and attempt **all six** operations that
  `packages/db/migrations/0008_roles_and_grants.sql:42,47` revokes —
  `REVOKE UPDATE, DELETE, TRUNCATE` on `fact_value` **and** on `audit_log`:

  ```sql
  UPDATE fact_value SET value_num = value_num WHERE false;
  DELETE FROM fact_value WHERE false;
  TRUNCATE fact_value;
  UPDATE audit_log SET audit_id = audit_id WHERE false;
  DELETE FROM audit_log WHERE false;
  TRUNCATE audit_log;
  ```

  **Every one must be refused by PostgreSQL.** v2 tested two of the six, so a
  role holding `DELETE` on `fact_value` — the exact privilege rule #1 exists to
  deny — would have passed. Run each in its **own transaction**: one permission
  error aborts the transaction and would mask every later probe in the same one.
- Fail if the exact key `MIGRATIONS_DATABASE_URL` exists at all — keep this as a
  separate, explicitly labelled control so its result is distinguishable from the
  privilege proof.
- **Fail** if any of `PGUSER`, `PGPASSWORD`, `PGHOST`, `PGSERVICE` or
  `PGPASSFILE` is set. Not "handle it somehow" — the API does not use them today,
  so the smallest correct rule is that their presence is a failure. v2 left this
  as implementer's choice, which is a security policy decision I should not be
  delegating. If a future need appears, the guard is redesigned in its own round.
- Assert the rendered Pod spec mounts no Secret other than the API one, by `env`,
  `envFrom` or volume.
- Print the pod count, the number of environment variables inspected and the
  distinct roles tested. **Never print a URL or a password.**

Give it a bounded `--request-timeout`, as the neighbouring calls do. **A guard
that hangs is not reporting.**

## What this guard does and does not prove

Say this in the report, in these terms. It proves **the container environment**
carries no credential that can modify `fact_value` or `audit_log`. It does **not**
prove no credential is reachable by other means: a file or projected volume, the
image itself, or the Kubernetes API via the pod's ServiceAccount token.

**Report, do not fix:** the chart sets `automountServiceAccountToken` nowhere, so
the API pod receives a ServiceAccount token by default. Whether that token can
read Secrets depends on RBAC this round is not changing. Put it in your report
with a recommendation; it is a deployment-posture decision and it is mine to
take, not this round's.

## Watched red — the deliverable, not the paperwork

`AGENTS.md`: *every guard ships with a negative fixture that has been watched to
fail.*

**v1's break was too weak and would have proved the wrong thing.** Restoring the
old Secret mount recreates the exact key `MIGRATIONS_DATABASE_URL`, so a guard
that only checked that key name — the cheap half — would go red and look correct
while the expensive half, the generic enumeration and privilege test, was never
exercised.

So the mandatory break is:

1. Inject the owner credential into the API pod under an **unexpected name**, for
   example `DECOY_OWNER_DATABASE_URL`, or via `envFrom` with a `prefix`.
2. The new guard must go red **because that credential can modify `fact_value`**,
   naming the role — not because a banned key was present.
3. `prove_runtime_database_role` must stay green throughout. That contrast is the
   evidence the old guard is blind here.
4. Separately, inject `MIGRATIONS_DATABASE_URL` **directly into the API
   Deployment** and confirm the exact-key control fires. **Do not "restore the
   old both-Secrets mount"** — v2 said that, and it is a topology that never
   existed in this repository; it was v1's proposed design. The source has always
   had one Secret.
5. Restore, re-run, everything passes.

Paste every output verbatim. If a deliberate break produces no red, **suspect the
break before you suspect the guard** — an inert break reads exactly like a blind
guard, and only one of the two is a finding.

## Acceptance

- `pnpm lint`, `pnpm typecheck`, `pnpm licence-check`, `pnpm dep-check` — exit 0.
- `helm template` renders one Secret with no `MIGRATIONS_DATABASE_URL`, and the
  rendered API Deployment references only `-api-secrets`. Paste the rendered
  `envFrom` block and the Secret's key list.
- `deploy/delivery-test.sh` passes end to end, including the new guard.
- **The upgrade path, proved as a sequence** — a fresh install cannot show this:
  1. install the chart at the **pinned pre-S5 commit `c6293b6`** — not "the
     pre-S5 revision", which is a moving description;
  2. show the running API pod **does** carry the owner URL, and record **every**
     old pod UID, not one;
  3. `helm upgrade` to the S5 revision — **without `--reuse-values`**, which
     would carry the deleted value forward; use sanitized values or
     `--reset-values`;
  4. show **no old UID still exists**. `kubectl rollout status` can return while a
     pod from the old ReplicaSet is still `Terminating` and still serving; this
     repository already waits for old pods to disappear when it changes the
     submit timeout, for exactly that reason. Enumerate by the API's own
     label selector so terminating and orphaned-but-labelled pods are included;
  5. show every pod in that set runs the new template hash and passes the
     credential guard;
  6. show `helm get values --all` on the new revision no longer contains
     `secret.migrationsDatabaseUrl`.
  Paste all six. Without step 4 the round has proved a fresh install and nothing
  about an existing one.
- **An operator upgrade note**, in `deploy/README.md` or `database-roles.md`,
  saying where the migration credential now lives and what an operator who kept
  it in their values file must do instead. Deleting a chart value is a breaking
  change to the values interface, and this repository cannot prove no operator
  outside it was relying on `helm get values` to read that credential.
  **If a real deployed release exists outside the delivery harness, stop and
  ask** before changing the values interface.
- The watched-red evidence above, including the unexpected-name break.
- `git status --short` empty at the end; paste it.

**Say plainly in the report** that `helm rollback` to a pre-S5 revision restores
the vulnerable manifest, because that is what the old manifest says. Do not
claim rollback safety this change does not provide.

## Not yours

- **Do not change how migrations run**, and do not add a migration `Job`. A new
  deployed service is *Ask first* under `AGENTS.md` and it is my call.
- Do not touch `packages/db/`, any migration, or any `GRANT`/`REVOKE`.
- Do not weaken, rename or restructure `prove_runtime_database_role`.
- Do not change credential *values*, rotate anything, or add a secret store.
- Do not set `automountServiceAccountToken` — report it instead, as above.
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
