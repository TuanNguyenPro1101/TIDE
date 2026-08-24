# S5 handback — API pod no longer carries the schema-owner credential

## Outcome

The current rendered release and every current API container environment no
longer expose the schema-owner credential. This is proven for the disposable
delivery cluster, not for any external installation. Helm revision history is
not purged: `helm rollback` to a pre-S5 revision restores the vulnerable
manifest and its owner credential.

Rules relied on: rule #1 / D4 (facts are INSERT-only), D13 (the audit chain is
append-only), and R3 (the Helm/container delivery path is the deliverable).

## Source changes

- Removed `secret.migrationsDatabaseUrl` from chart values and
  `MIGRATIONS_DATABASE_URL` from the API Secret. The delivery bootstrap retains
  its own owner URL outside Helm.
- Added `checksum/api-secret` to the API Pod template, so a Secret change rolls
  the Deployment.
- Added a delivery guard that enumerates every live API pod, every environment
  variable, every PostgreSQL URL, and every Secret reference in the Pod spec.
  Each discovered credential must be denied UPDATE, DELETE and TRUNCATE on both
  `fact_value` and `audit_log`, each in a separate transaction.
- Added the pre-S5-to-S5 upgrade proof and both negative controls to the normal
  delivery test.
- Updated the operator documentation: the owner credential now belongs only in
  the external migration/bootstrap process; upgrading operators must remove the
  deleted value and use sanitized values or `--reset-values`.

Rendered manifest evidence:

```text
secret keys=DATABASE_URL,EXPORT_S3_ACCESS_KEY_ID,EXPORT_S3_SECRET_ACCESS_KEY
envFrom:
            - configMapRef:
                name: s5-tide-api-config
            - secretRef:
                name: s5-tide-api-secrets
```

## Upgrade proof — all six steps

```text
1. Release "tide-delivery" does not exist. Installing it now.
   REVISION: 1
2. pinned pre-S5 API pod records (name|uid|template-hash):
   tide-delivery-tide-api-84bdf6d58-8kttt|6d4f3cb9-b211-4219-871b-2ecd5496e882|84bdf6d58
   pinned pre-S5 API pod tide-delivery-tide-api-84bdf6d58-8kttt carries MIGRATIONS_DATABASE_URL
3. Release "tide-delivery" has been upgraded. Happy Helming!
   REVISION: 2
   The command used --reset-values and did not use --reuse-values.
4. every old API pod UID has disappeared
5. S5 API pod records (name|uid|template-hash):
   tide-delivery-tide-api-57d99598f4-hf66l|99e787b5-9c88-4ba2-b9d7-eba7f8901e2b|57d99598f4
   API environment credential guard: pods=1 variables=72 roles=tide_runtime; all six forbidden operations refused
6. current Helm values contain no secret.migrationsDatabaseUrl
```

## Watched red

Unexpected-name control, while `prove_runtime_database_role` remained green:

```text
[delivery-test] runtime database credential connects as tide_runtime, not the schema owner
[delivery-test] runtime UPDATE on fact_value refused by PostgreSQL
[delivery-test] runtime DELETE on audit_log refused by PostgreSQL
[delivery-test] watched red: unexpected-name privileged credential
[delivery-test] API Pod spec Secret references restricted to tide-delivery-tide-api-secrets
[delivery-test] credential role tide can UPDATE fact_value
```

Exact-key control, again while `prove_runtime_database_role` remained green:

```text
[delivery-test] runtime database credential connects as tide_runtime, not the schema owner
[delivery-test] runtime UPDATE on fact_value refused by PostgreSQL
[delivery-test] runtime DELETE on audit_log refused by PostgreSQL
[delivery-test] watched red: exact MIGRATIONS_DATABASE_URL key
[delivery-test] API Pod spec Secret references restricted to tide-delivery-tide-api-secrets
[delivery-test] exact-key control: API pod tide-delivery-tide-api-786665f866-2tcl6 exposes MIGRATIONS_DATABASE_URL
```

The brief's proposed no-op UPDATE used `audit_id`, which does not exist. The
first full run correctly refused to count that as a privilege failure:

```text
[delivery-test] UPDATE audit_log probe for credential role tide_runtime failed for an unexpected reason
ERROR:  column "audit_id" does not exist
LINE 1: UPDATE audit_log SET audit_id = audit_id WHERE false;
                                        ^
[delivery-test] cleanup completed after failure (exit 1)
```

The probe now uses the real primary key `seq`; no product schema changed.

## Gates run on Node 22.18.0

- `pnpm lint` — exit 0.
- `pnpm typecheck` — exit 0.
- `pnpm licence-check` — exit 0, 301 production packages.
- `pnpm dep-check` — exit 0, 7 package files scanned; its negative fixture
  printed the expected banned dependencies.
- `TIDE_INGRESS_PORT=18080 bash deploy/delivery-test.sh` — exit 0; final line:
  `[delivery-test] completed and cleaned up`. Both exports, all submit paths,
  the upgrade, and both S5 negative controls ran.

## Boundaries and findings

- Did not touch `packages/db/`, migrations, grants/revokes, or
  `apps/api/src/data/`. No dependency was added.
- The guard proves the container environment and rendered Secret references.
  It does not prove a credential cannot be reached from the image, another file
  or projected volume, or through the Kubernetes API.
- The chart still does not set `automountServiceAccountToken`; the API receives
  a ServiceAccount token by default. Whether it can read Secrets depends on
  external RBAC. Recommendation: decide the workload identity/RBAC posture in a
  separate deployment-security round, then set the token policy explicitly.
- Could not prove that no real operator outside this repository relied on the
  deleted chart value. No external release or cluster was present or accessed.
- Could not purge old Helm revision Secrets or make rollback safe without
  credential rotation and an operator rollback policy; both are outside S5.
- CI was not run because this branch was deliberately not pushed.
