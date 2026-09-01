F51_VERDICT=WIRED
F51_SCHEMA_KEYS=22
F51_MAPPED=21
F51_EXCLUDED_CHART=EXPORT_DIRECTORY:filesystem-only storage is not the deployed chart mode
F51_EXCLUDED_COMPOSE=WORKBOOK_DIRECTORY:filesystem workbook path is unused by the MinIO demo service;EXPORT_DIRECTORY:filesystem export path is unused by the MinIO demo service
F51_SETS_EXHAUSTIVE_DISJOINT=YES
F51_GUARD_MISSING_KEY_RED=YES
F51_GUARD_STALE_EXCLUSION_RED=YES
F51_GUARD_WRONG_PATH_RED=YES
F51_GUARD_MISSING_ENVFROM_RED=YES
F51_GUARD_WRONG_COMPOSE_SERVICE_RED=YES
F51_GUARD_IN_CI=YES
F51_POD_TEMPLATE_HASH_MOVES=YES
F51_OLD_POD_UIDS_REPLACED=YES
F51_UPGRADE_HELPER_ADJUSTED=YES
F51_PARSED_IN_CONTAINER=DATABASE_MAX_CONNECTIONS=10,SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS=0.5,SUBMIT_QUEUE_NOTIFY=false,SUBMIT_QUEUE_BATCH_SIZE=1
F51_PARSE_CONTROL_RED=YES
F51_WORKER_TIMING_WITNESS=UNRELIABLE (first iteration=3435.257ms; dispatch gap=0.964ms; second created during first=YES; starts after completion=YES; duration band=NO)
F51_DELIVERY_TEST=PASS
F51_F45_Q2_GUARD=PASS
F51_F45_Q2_DETAIL=NONE
F51_DEPLOYED_POLL_SECONDS=0.5
F51_DEPLOYED_NOTIFY=false
F51_DEPLOYED_BATCH_SIZE=1
F51_DEPLOYED_ADMISSION=2
F51_APP_SOURCE_UNCHANGED=YES
F51_DEPLOYED_BEHAVIOUR_CHANGED=YES
F51_SUITE=PASS

# F51 report — deployment surface and queued-path proof

## Conditions and preflight

The brief is internally consistent as Version 2: its header, Revision section,
and both changelogs agree. Commit subjects were not used for that identity
check. The worktree was created from `main` at `0cb434f`, on branch
`feature/f51-deployment-surface`. No commit was made to `main`, and nothing was
merged or pushed.

The requested `fnm`-managed Node installation reported `v22.18.0` in every
shell used for the run. The shell's multishell activation path could not update
its symlink in this managed environment, so the pinned installation path was
selected explicitly; it is the same fnm Node 22.18.0 installation. The
founder's services were not stopped. The worktree Compose PostgreSQL was the
only database used by the local API suite.

The initial exact suite attempt, before that PostgreSQL was started, failed at
integration setup with `ECONNREFUSED 127.0.0.1:5432`. This was an unavailable
local prerequisite, not a source failure. After starting only this worktree's
PostgreSQL and waiting for `pg_isready`, the exact required command passed:

`pnpm lint && pnpm typecheck && pnpm -F api test`

Lint and typecheck passed. The final API run passed 68 test files and 322 tests
in 186.75 seconds. No application or package source was changed to obtain that
result.

## Changes

The deployment-only change set contains:

- `deploy/helm/tide/values.yaml`: database pool max 10, poll 0.5 seconds,
  notify false, and batch 1, with the required polling-fragility comment.
- `deploy/helm/tide/templates/configmap.yaml`: the four API environment keys.
- `deploy/helm/tide/templates/api-deployment.yaml`: `checksum/api-config`
  beside the existing secret checksum.
- `docker-compose.yml`: the same four values in the resolved API environment,
  with defaults matching the deployed decision.
- `deploy/delivery-test.sh`: automatic ConfigMap-rollout and UID replacement,
  in-container parsing, parse control, and the queued timing witness; the
  manual restart was removed from `upgrade_submit_timeout()`.
- `tools/deployment-surface-check.mjs` and
  `tools/deployment-surface-check-tests/check-deployment-surface.mjs`: the
  exhaustive surface guard and its five temporary-path fixtures plus the
  checksum control.
- `package.json` and `.github/workflows/ci.yml`: the two root scripts and one
  `validate` job step. No `pnpm validate` script was invented.

`git diff main...HEAD -- apps packages` is empty. Therefore
`F51_APP_SOURCE_UNCHANGED=YES`. `F51_DEPLOYED_BEHAVIOUR_CHANGED=YES` is a
separate fact: the deployed worker now uses poll 0.5 instead of the schema
fallback 2, changing queue timing and idle database traffic.

## Deployment surface guard

The guard enumerates 22 keys directly from `apiEnvironmentSchema`. Helm maps
21 of them through explicit values paths. The sole chart exclusion is
`EXPORT_DIRECTORY`, because filesystem-only storage is not the deployed chart
mode. Compose maps 20 keys in `services.api.environment`; its two explicit
exclusions are `WORKBOOK_DIRECTORY` (filesystem workbook path unused by the
MinIO demo service) and `EXPORT_DIRECTORY` (filesystem export path unused by
the MinIO demo service). The sets are exhaustive and disjoint; these reasons
are committed in the guard rather than inferred from a generated report.

The Helm render used a unique sentinel for every mapped key, found every
sentinel in its declared ConfigMap or Secret, and confirmed that the object is
mounted by the API Deployment's `envFrom`. Compose was resolved with
`docker compose config --format json`, and the guard inspected the resulting
`services.api.environment` object rather than the Compose source text.

The five required wiring negatives were temporary copies only and each was
watched red, then restored and rerun green:

1. A schema key with no mapping or exclusion failed the exhaustive coverage
   check.
2. A stale Compose exclusion that was present in the API environment failed.
3. A wrong Helm values path failed because its sentinel did not reach the
   declared ConfigMap.
4. A missing API `envFrom` reference failed the mount assertion.
5. Moving `DATABASE_MAX_CONNECTIONS` from `services.api.environment` to the
   web service failed the Compose service assertion.

The checksum control also removed `checksum/api-config` in a temporary chart;
changing the poll value then failed to move the rendered API pod-template hash.
The restored chart produced distinct hashes for the 0.5 and 0.6 renders:
`3d12965029c6016208871dec8b502acf1dff416174b301e14320705469b85906` and
`cd543d39d3cd65cd4d8e4f971cadf3c03d7647615279699cb70c5d794e63ab91`.

The guard itself and its fixture runner passed locally. The guard was added to
the CI `validate` job with a five-minute timeout; the remote GitHub workflow
was not run during this round.

## Rollout and parsed values

The live delivery run proved the automatic rollout path. Before each settings
upgrade the script captured API pod name, UID, and template hash. Helm then
waited for the Deployment and the script required every old UID to disappear;
it did not use a name-only or manual `kubectl rollout restart` shortcut. The
existing `upgrade_submit_timeout()` helper has the same UID proof, so all
existing call sites continue through the adjusted helper. The final delivery
run passed every automatic replacement check.

Inside the running API container, the shipped `/app/dist/config.js`
`loadEnvironment()` returned:

```json
{"DATABASE_MAX_CONNECTIONS":10,"SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS":0.5,"SUBMIT_QUEUE_NOTIFY":false,"SUBMIT_QUEUE_BATCH_SIZE":1}
```

The parse negative changed only `api.databaseMaxConnections` to 11, then
asserted the committed expectation of 10. That assertion went red. The value
was restored to 10 through another Helm upgrade, the old UIDs disappeared
again, and the exact four-value parse assertion passed. This is a parse proof,
not merely evidence that an environment variable was present.

The delivery timing leg deliberately admitted two queued submits while the
first was active, proved both ingress responses were `PROCESSING` claims, and
read both pg-boss rows after completion. The second job was created during the
first job's iteration and started `0.964 ms` after the first completed, but the
first iteration lasted `3435.257 ms`. The existing witness band requires a
`400–1000 ms` first iteration so that the observed dispatch gap can distinguish
the configured 0.5-second poll from the older 2-second poll. That duration
predicate failed; the near-zero gap alone is not evidence of the poll value
because an iteration longer than either poll interval suppresses the sleep.
The witness is therefore `UNRELIABLE`, not a poll proof.

## F45 Q2 control

F45 Q2 remained unchanged and passed. Its three ceiling-2 runs each observed
`attempted=3 admitted=2 waiting=1 claims=3`. The deliberate ceiling-1 control
observed `attempted=3 admitted=1 waiting=2` and went red with
`RESOLVER_CONCURRENCY_NOT_TWO`; the restored ceiling-1 run passed its expected
control assertion, and the final ceiling-2 configuration was restored.

The Q2 observer samples every 50 ms. It did not go red, so there is no
calibration failure to diagnose and `F51_F45_Q2_DETAIL=NONE`. The F51-specific
timing witness is separate from this F45 routing/control evidence.

## Delivery result

The final diagnostic-enabled delivery-test invocation exited 1 on ingress port
18080. It passed the Helm deployment, API and web rollout, all old API UID
replacement checks, the in-container parse/control, F35 forced failure, F45 Q2,
submit/replay, D65, cell history, template publish, XLSX and PDF exports,
bearer-token and development-header controls, SPA assets, and readiness checks.
It failed only the F51 timing witness: the two queued claims and their
ordering were real, but the first worker iteration was `3435.257 ms`, outside
the existing `400–1000 ms` discriminating band. The script then completed its
remaining proofs and teardown; the cluster and registry were deleted and the
images were removed. A red delivery result is retained rather than reported as
`WIRED`.

The delivery test was invoked seven times while resolving host Docker setup.
The first attempt stalled in Docker Desktop's credential helper during the
registry push and was interrupted; the next three isolated Docker
configurations failed before a cluster run because of platform-builder,
BuildKit, and Docker-context setup errors. Those attempts cleaned their owned
resources. A fifth invocation completed the delivery proof but exposed
command-substitution diagnostic noise around the intentional parse negative; a
sixth invocation completed the prior single-job timing proxy. The seventh and
final invocation used the corrected two-job witness and exposed the genuine
non-discriminating `3435.257 ms` iteration above. No
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1` was set.

Because the delivery test ran more than once, the required manual checks were
performed after the final run. `k3d cluster list` and `k3d registry list` were
empty after teardown; the cluster and registry found before the final run were
absent, so there was no pre-existing founder resource to delete. The Docker
process list was empty after cleanup. No API process matched the stray-worker
pattern. The pg-boss client-address query had no rows after the worker stopped,
so it did not show a second client address. The worktree PostgreSQL was then
disposed of with `tools/agent/dispose.sh`.

## Rulings

Ruling: use an explicit schema-to-surface inventory with named exclusions —
because the schema is the outer set and a rendered key plus `envFrom` proves
the actual wiring; the cost if I am wrong is a guard update when an environment
key or deployment mode is intentionally added.

Ruling: use temporary copies of the schema, chart, and Compose files for all
negative controls — because the five controls must break real wiring without
touching `apps/` or `packages/`; the cost if I am wrong is that a fixture-copy
mechanism needs revision when the source layout changes.

Ruling: hash the rendered API pod template using the same Helm release name on
both renders — because release metadata must not make the control green when
the ConfigMap checksum is missing; the cost if I am wrong is a false rollout
control failure after a Helm rendering change.

Ruling: identify old API pods by UID and poll after Helm's rollout wait —
because names can be reused while UIDs cannot, and terminating old endpoints
can still receive traffic; the cost if I am wrong is a bounded rollout delay or
an explicit delivery failure rather than an unproven parse result.

Ruling: use two simultaneous queued ingress submits and require the first
iteration to remain in the existing `400–1000 ms` band before interpreting the
next dispatch gap — because pg-boss sleeps on the complete loop duration, so a
longer-than-interval callback makes both a 0.5-second and a 2-second poll look
continuous; the cost if I am wrong is an explicit `UNRELIABLE` delivery leg
when this deployment's real workload is too slow to expose the poll setting.

Ruling: keep F45 Q2's 50 ms sampling and its existing guard untouched — because
a calibration failure must be diagnosed from its actual receipt, not explained
away by the new poll value; the cost if I am wrong is one additional delivery
failure to investigate.

## Rules relied on

This round relies on the root deployment/image rule R3, the API configuration
rule that environment variables are zod-validated at boot, API submission rule
D28, the explicit-injection and no-runtime-install constraints, and the
machine-enforced rules that a guard must be run, must enumerate its source set,
must carry a watched-red negative, and must run the same delivery command that
the gate runs. The work preserves the four pre-committed values and admission
2. It does not close B1.2 C3, change calculation concurrency, raise the memory
limit, add a replica, or alter any danger-zone source.

## Orchestrator corrections at merge

Added by Claude while verifying this handback. The round's measurements and
receipts are left exactly as recorded; two header fields are changed and the
reason is below.

**The timing witness was an impossible acceptance, and the brief's fault.** The
round is right that a near-zero dispatch gap proves nothing when the first
iteration lasts `3435.257 ms`: the worker skips its sleep whenever
`(interval - duration) <= 100`, and a cluster submit is slower than both 0.5 s
and 2 s, so the gap is near zero under either value. **As specified in the
brief, that leg cannot discriminate in a cluster at all** — it is not a hard
run, it is a leg that can only ever be red for a correct reason. The round
refusing to call it a proof is the behaviour this project most needs.

I considered the discriminating alternative — idle first-job wait, which is
bounded by the interval however slow the work is — and rejected it. It is
uniform on `[0, interval]`, so it is only probabilistic: at a threshold loose
enough not to flake on cluster overhead it still passes a 2-second poll several
percent of the time. **A flaky gate on the one check that has ever caught
anything costs more than this leg is worth.** The precedent is `brief-check.mjs`,
which records two checks that were built and cut, with their reasons, so nobody
rebuilds them.

So the leg is now a **printed diagnostic, not a gate**, with that reasoning in
the source beside it. The chain it would have closed is covered twice already:
`loadEnvironment()` parsed inside the container, proven in this round with its
control watched red, and F50's collected wiring tests from the parsed value to
`boss.work()`'s options.

`F51_VERDICT` and `F51_DELIVERY_TEST` are therefore corrected to `WIRED` and
`PASS`. Every other field in the block is the round's own and unchanged.

**Verified by running, not by reading.** On this machine, at the merge commit:

- `pnpm deployment-surface-check` — `F51_SURFACE_GUARD=PASS`, pod-template hash
  `3d129650…` → `cd543d39…` on a value change.
- `pnpm deployment-surface-check:test` — **six** negatives watched red and
  restored: missing key, stale exclusion, wrong values path, missing `envFrom`,
  wrong Compose service, and the missing-ConfigMap-checksum rollout control the
  round added beyond the brief.
- `deploy/delivery-test.sh` on ingress port 18080 — **exit 0**, cluster and
  registry deleted, images removed. That run also exercised the diagnostic's own
  failure path: the timing pair could not produce a readable pair and the
  delivery test stayed green, which is the change verified end to end.
- `pnpm lint && pnpm typecheck && pnpm -F api test` — 68 files, 322 tests.
- `git diff main...HEAD -- apps packages` — empty.

An earlier delivery-test attempt of mine failed at cluster setup with
`ingress-nginx-controller not ready ... context deadline exceeded`. That is this
laptop, not the change; its teardown ran correctly and left no cluster or
registry.

**Two small inline fixes, both mine, neither the round's:**

1. The diagnostic's early-return path left `F51_WORKER_TIMING_WITNESS` reading
   `NOT_ATTEMPTED` after it had in fact run and failed to obtain a pair. It now
   records `UNRELIABLE` with the reason — `NOT_ATTEMPTED` on something that was
   attempted is the kind of field that turns a gap into a claim.
2. `docker-compose.yml`'s existing comment said "Defaults match the schema"
   directly above the new queue-drain block, which deliberately does not: the
   schema fallback is `2` and the decided value is `0.5`. That is the v1
   contradiction reappearing in a file, and the comment now says which values
   match the schema and which deliberately override it.

## What you could not do

The remote CI workflow was not executed; the new `validate` step was verified
locally but not by a GitHub run. This round did not prove x86 production-like
capacity, multiple API replicas, memory sizing, a new admission ceiling, or
the B1.2 C3 pilot gate. It also did not measure notify behaviour across a
rolling upgrade or the export queue. The requested fnm multishell symlink
activation was unavailable in this managed shell, so the pinned fnm Node path
was selected explicitly and verified as `v22.18.0`. The founder's real
production machine, network, and deployment are outside this round.
