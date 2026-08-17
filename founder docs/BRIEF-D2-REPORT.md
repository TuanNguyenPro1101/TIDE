# D2 — failed submit recovery report

Worktree: `feature/d2-recovery`, based on `c1d0cf9`. The approved ERD was
already present at the base commit. Only the authorised `submission_event.failure_code`
column was added; no other table or column was changed, and the ERD was left
untouched.

## Part A — recovery

Rules: D28 fallback 1, R5, R6, `#10`, and the approved `apps/api/AGENTS.md`
queue boundary.

The shared state map now contains `PROCESSING → DRAFT` with
`SAME_VERSION`. The generic transition endpoint rejects that edge, so only the
worker can use it. Migration `0023` adds nullable `submission_event.failure_code`
and mirrors the add/drop shape. Repository reads and writes carry the field,
and the API contract accepts `null` for ordinary events.

I chose a literal union of the existing `SubmissionCommitError` codes rather
than an arbitrary string: every queued deterministic failure is known to the
server and the SPA can translate every allowed code without rendering a raw
machine value.

The worker treats `SubmissionCommitError` as deterministic business failure:
it calls the processor recovery boundary, which performs the CAS and event
insert in one transaction using the original submitter as actor. Unknown
errors are still rethrown to pg-boss, so transient database/engine failures
retain queue retries.

For A4, failed pairs remain uncollapsed. A failed submit is visibly
`PROCESSING → DRAFT`, and its translated reason is on that row; this makes both
the recovered draft and the reason readable. Ordinary adjacent processing
pairs still collapse to one business action and keep the comment once. No raw
failure code is rendered.

Could not do: I did not inject a live transient database fault; the retry
classification is covered by the worker's raw-error rethrow path and unit
tests, while the delivery proof uses the deterministic validation failure.

## Part B — timeout and idempotency

Rules: D28 fallbacks 2–5, R5, `#2`, `#10`, and the approved one-job queue
authorization.

The timeout fallback now uses a short PostgreSQL `lock_timeout` and a bounded
claim loop. The CAS wraps its lock-timeout statement in a savepoint because
PostgreSQL raises SQLSTATE `55P03` and aborts the statement's transaction
otherwise. After a timed-out CAS, the claim gets one more bounded attempt: if
the inline transaction has already committed `SUBMITTED`, the claim is a
successful replay with no second queue job; a row-lock wait cannot extend
indefinitely. The permanent PostgreSQL fixture holds the row lock for 400 ms,
past the 250 ms CAS timeout, and still proves one winning event plus one
replay.

The same processor boundary is used by HTTP and pg-boss. A real PostgreSQL
fixture holds the submission row lock, starts two requests with the same token,
then releases the lock; exactly one claim wins, both callers receive the same
claim event, and one event row remains. The existing tenant-collision fixture
also keeps distinguishable figures (`111` and `222`) in two tenants and refuses
the colliding token without disclosure.

The administration hook increments a request generation and ignores stale
success, error and loading completions. The selector/progress fixture resolves
February before January and keeps the February payload.

The submit response contract now permits a null event for the successful
already-`SUBMITTED` replay case; its submission state is the success signal and
the controller has a regression test for that shape.

Could not do: I did not exercise load-shed with two concurrent real ingress
requests; the deterministic timeout leg was the permitted cheaper proof.

## Part C — stale copies

Rules: D28 fallback 1, D46, R5, and the root machine-enumeration rule for
state-machine copies.

Grid editability, shared contract editability, and the web progress fixture now
enumerate `submissionStates`; they no longer carry a hand-written six-state
list. `PROCESSING` remains read-only and actionless in the SPA. The approved
ERD was not edited.

D28 now records that `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is process-local:
the real ceiling is `2 × replicas`; Helm defaults to one API replica, so the
current documented ceiling is 2 and must be revisited when scaling out.

Could not do: none of the named stale copies remained unverified; the approved
ERD was intentionally not edited.

## Part D — delivery proof

Rules: D28, R3, R5, `#10`, the root delivery-test rule, and the API queue
authorization.

Helm exposes both settings with defaults `SUBMIT_TIMEOUT_MS=15000` and
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS=2`. The delivery script upgraded the
disposable release to timeout `1 ms` while keeping the ceiling at 2, then
restored 15,000 ms before continuing:

- valid submit: `201 PROCESSING`, then `SUBMITTED` through the ingress;
- missing minimum-cash comment: `201 PROCESSING`, then `DRAFT` with
  `MIN_CASH_COMMENT_REQUIRED` read through the API;
- valid queued submit replay: `201`, the original claim event was replayed.

This exercised the timeout branch, not the load-shed branch. The brief permits
that cheaper deterministic proof; the load-shed branch would require a ceiling
of 1 and two concurrent submits.

The settings helper now records the API pod names before each restart, waits
for every old pod to disappear after rollout status, then requires five
consecutive `/api/healthz` successes through the ingress. This closes the
observed NGINX-to-terminating-pod 502 window before the forced-queue leg or the
remaining delivery assertions continue.

The full delivery script passed again after this correction. Both settings
changes visibly reported an old API replica pending termination; the new
barrier waited for it to disappear and then logged five consecutive successful
ingress health probes before continuing. The run also passed the existing
ingress, approval, export (XLSX and PDF), bearer-token, and SPA-asset proofs.
The host was ARM64, so the script built the required `linux/amd64` images and
used its ARM64 compatibility images for the local ARM64 k3d node. This is not
an execution of the amd64 image on an amd64 node.

Could not do: the host's k3d node is ARM64, so the amd64 image was built but
not run on a physical or virtual amd64 node. The normal CI amd64 job remains
the architecture proof.

## Watched-red evidence

Each deliberate break was restored immediately. The relevant red output was:

1. A1 transition copy:

   ```text
   expected submissionTransitionMap to have a length of 12 but got 11
   ```

2. A3 failure-code persistence:

   ```text
   returns a deterministic queued failure to DRAFT and records its code
   Expected failureCode: MIN_CASH_COMMENT_REQUIRED
   Received failureCode: null
   ```

3. A4 history display:

   ```text
   keeps a failed processing pair visible so the returned draft and reason are readable
   expected ... to have a length of 2 but got 1
   ```

4. B1 timeout-success replay:

   ```text
   returns success when the timed-out inline transaction has already submitted
   SubmissionCommitError: deliberate watched-red break
   ```

5. B2 concurrent idempotency replay:

   ```text
   replays the winning claim when two same-token requests race
   SubmissionCommitError: deliberate watched-red break
   ```

6. B3 administration generation:

   ```text
   ignores an older calendar response when a newer selection already won
   expected '2026-02-01' to be '2026-01-01'
   ```

7. Shared editability enumeration:

   ```text
   expected isSubmissionCellEditable('RETURNED') to be true, received false
   ```

8. Grid editability enumeration:

   ```text
   PROCESSING: expected false to be true
   ```

9. Web progress summary completeness:

   ```text
   expected summary states to include PROCESSING; received summary omitted PROCESSING
   ```

10. Migration symmetry:

   ```text
   A1 0023_submission_event_failure_code: column submission_event.failure_code is created in -- up but not dropped or restored in -- down
   ```

11. Worker deterministic-failure handling (the pre-fix queue fixture):

   ```text
   returns deterministic processor failures to draft instead of retrying them
   missing comment
   ```

12. Delivery forced-queue assertion:

   ```text
   [delivery-test] deliberate watched-red break: forced queue response was not the expected test value
   [delivery-test] FAILED at line 1866: return 1
   [delivery-test] cleanup completed after failure (exit 1)
   ```

13. Real PostgreSQL lock timeout (the newly permanent 400 ms fixture):

   ```text
   error: canceling statement due to lock timeout
   code: '55P03'
   where: 'while updating tuple (0,1) in relation "submission"'
   ```

   This was watched before the savepoint and bounded-retry fix with the lock
   hold raised from 50 ms to 400 ms; after the fix the same fixture passed with
   two successful claim results and one event row.

The original A4 and queue-worker red runs were also reproduced before their
fixes; no guard was accepted solely because its happy path was green.

## Gates and limits

The migration rollback/reapply suite passed with 0023. Static migration
symmetry reported 23 migrations and the single existing `0001_init/A3`
exemption. Licence, dependency, and container-inventory guards passed with
their committed negative fixtures. The complete API suite passed 44 files and
239 tests; the complete web suite passed 17 files and 99 tests. The focused
real-lock fixture and submit fallback suite passed 10 tests after this
correction, and `bash -n deploy/delivery-test.sh` plus `git diff --check`
passed.

Not done in this round: a separate manual browser/UAT session, a real transient
database fault, and a load-shed concurrency run. No asynchronous product flip,
`FAILED` state, additional job type, fact write, approval change, calc-engine
change, or additional schema change was made.
