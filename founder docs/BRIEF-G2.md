# BRIEF-G2 — the delivery test destroys the evidence it exists to produce

**Revision.** Measured at `0f68da2`, which is local and unpushed; `origin/main`
is `0163aae`. The commit that adds this brief will sit on top of `0f68da2`, so
by the time you read it the tree is one commit ahead of the revision named
here — that commit is this file and nothing else.

**CI is red on `0163aae`**, job `Kubernetes delivery path`. The other three jobs
are green. This round does **not** fix that failure. It makes the failure
readable, then reports what it says.

## What failed, exactly

The delivery job printed:

```
[delivery-test] submission stayed in PROCESSING for 60s after submit
```

That sentence is written at `deploy/delivery-test.sh:116`, inside
`wait_until_submitted`. Its only caller is `prove_forced_queue_paths`
(`deploy/delivery-test.sh:2036`) — the **valid** queued submit. The leg before
it, the forced queued *failure* (`wait_until_failed_submit`, called at
line 2005), passed and printed its success line. So the queue path works well
enough to fail a submission back to `DRAFT` with a code, and then a valid submit
on the same submission never leaves `PROCESSING`.

The same commit ran this leg green twice on the orchestrator's machine. Nothing
about the product is known to be wrong. What is known is that **the script
cannot tell us why**, and that is the defect this round fixes.

## Why the logs in CI are worthless

When `wait_until_submitted` returns non-zero, `prove_forced_queue_paths` sets
`forced_ok=0` and **keeps going**. At line 2073 it calls
`upgrade_submit_timeout 15000` to restore the production-like setting. That
function (lines 164-215) does a `helm upgrade`, then
`kubectl rollout restart deployment/$RELEASE_NAME-tide-api`, then **waits for
every pod that existed before the restart to disappear**.

Only after that does the function `return 1`, the `ERR` trap fire, and
`diagnostics()` (line 226) run `kubectl logs deployment/…-tide-api`.

By then the pods that served the submit are gone, deliberately, and the logs
printed in CI belong to pods created *after* the failure. The one artefact that
would explain the failure is destroyed by the script's own tidiness, roughly
forty seconds before the script asks for it.

`diagnostics()` also never passes `--previous`, so an API pod that crashed and
was replaced by Kubernetes prints only the replacement's log — the same blindness
by a second route.

## Part A — capture before you restore

Add one function, call it at the point of failure, **before any restore or
rollout**. Suggested shape; the name and signature are yours:

```
dump_submit_diagnostics <token> <submission_id> <label>
```

It must capture all four of the following, to stderr, each under a labelled
heading so a CI reader can find it:

1. **The API pods by name, and their logs — current and `--previous`.** Bound
   them: `--tail`, `--timestamps`, and a `--request-timeout`. Enumerate the pods
   from the selector the script already uses at line 181
   (`app.kubernetes.io/instance=…,app.kubernetes.io/component=api`); do not read
   `deployment/…` here, because that picks one pod and this deployment may have
   more than one.
2. **The submission as the API returns it**, through the ingress, with the same
   bearer token — state plus `latestEvent`.
3. **`submission_event` for that submission**, ordered, including
   `failure_code`.
4. **The pg-boss rows for the submit queue.** The queue is named
   `tide-submit-recalc` (`apps/api/src/submission/submit-queue.service.ts:16`)
   and pg-boss runs in its default `pgboss` schema. Select at minimum
   `id, name, state, retry_count, created_on, started_on, completed_on, output`.

Items 3 and 4 go through the database, and the script already has the pattern —
`kubectl exec --namespace "$NAMESPACE" deployment/postgresql -- env PGPASSWORD=…
psql …` is used at lines 841, 1007, 1668 and 2223. Copy the nearest one rather
than inventing a fifth spelling.

**Those four decide between the only three ways this can fail, and nothing else
does:**

| What the dump shows | What it means |
|---|---|
| no `pgboss.job` row for the submission | the enqueue never happened — look at `submit_enqueue_failed` in the API log |
| a row still in `created` | nothing is consuming the queue |
| a row in `retry`/`failed`, with `output` | the worker threw something that is **not** a `SubmissionCommitError`, so `recover(...)` never ran and pg-boss is retrying. The stack is in the API log of the pod that ran it — the one the restore currently deletes |

Call the dump on **every** failing branch of `prove_forced_queue_paths`, not only
this one. All three legs restore afterwards and all three are equally blind
today.

## Part B — `diagnostics()` reads the pod that died

Add `--previous` (tolerating its failure, as the existing calls already do with
`|| true`) to the API log capture in `diagnostics()`, and give every `kubectl
logs` call in that function a bounded `--tail` and `--request-timeout`. A guard
that hangs is not reporting; this one is invoked exactly when something is
already wrong.

## Part C — prove the dump fires, and prove it caught the right pod

This is the deliverable, not the code. Break `wait_until_submitted` on purpose —
one iteration instead of thirty, or a submission id that will never be submitted
— run the delivery test, and show that the captured output contains **both**:

- an API log line from the pod that actually served the submit (match it by pod
  name against the names the dump printed, not by "there were some logs"), and
- the `pgboss.job` row for that submission.

Then restore the loop, and **paste the exact diff you used to break it** in the
report. A dump nobody has watched fire is not a dump.

## Part D — run it, and report what it says

With the diagnostics in place, run `deploy/delivery-test.sh` and report the
result either way:

- **If it passes**, say so plainly and say how many times you ran it. An
  intermittent failure that will not reproduce is a real and useful finding, and
  the diagnostics are now in place for the next occurrence. That closes the
  round.
- **If it fails**, paste the four captures and say which of the three rows in
  the table above they point at. **Do not fix it.**

## Never, in this round

- **Never loosen the 60 s wait.** `wait_until_submitted` stays at 30 iterations
  of 2 s, and `wait_until_failed_submit` likewise. If the evidence says the
  operation genuinely needs longer than 60 s in this cluster, that is a finding
  to report — the §5b submit budget is `< 3 s` and a queued path needing more
  than a minute is a defect, not a threshold to raise.
- **Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`** in a run you hand
  back. If you set one while debugging, say so in the report.
- **Do not fix the underlying PROCESSING defect.** If the evidence points into
  `apps/api/src/data/`, the submission state machine, or `audit_log`, those are
  danger zones and **Ask first** items — report and stop.

## Scope

**Touch `deploy/delivery-test.sh` and nothing else.** Not `apps/`, not
`packages/`, not the Helm chart, not `deploy/helm/tide/values.yaml`.

Note for your own planning: a concurrent round (`BRIEF-UX4`) adds a new endpoint
and will therefore add its own proof to this same file. The orchestrator owns
that rebase — write your change where it belongs and do not try to leave room
for someone else's.

## Machine state you can rely on

Verified free at the time of writing: **8080, 8081, 5432, 9000, 3000**. No
compose stack is running in the primary checkout and no stray `apps/api` dev
server exists.

**But 8080 is promised to the concurrent UX4 round**, whose browser acceptance
cannot move off it — the seeded Keycloak realm accepts no other redirect origin.
So run the delivery test on the alternate ingress port:

```bash
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

`TIDE_INGRESS_HOST` and `TIDE_INGRESS_PORT` are read at
`deploy/delivery-test.sh:13-14`. If you hit a port that is taken anyway, stop
and say so — do not stop anyone else's containers.

## Rules that apply

Root `AGENTS.md`: the machine-enforced table's `delivery-test.sh` row · "a guard
that hangs is not reporting — give every one a timeout so a stall reads as a
failure" · "never loosen a pre-committed threshold" · **Leave the machine as you
found it** — `tools/agent/dispose.sh` from your own worktree before you hand
back, and the two `pgboss` connection checks in that section.

## Report

Fixed format. What changed, which rule IDs it relies on, and **what you could
not do**. Include: the break-diff from Part C, the captured output proving the
dump caught the right pod, and the result of Part D with the run count.
