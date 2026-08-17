# BRIEF-D2 — a failed submit must give the form back

> **Addendum, 2026-08-17 — the schema gate, which this brief failed to name.**
>
> An agent correctly stopped on A2: `packages/db/AGENTS.md:127` makes **any new
> table or column** Ask first, and adds that *the ERD is approved before it is
> implemented*. The founder decision on `PROCESSING → DRAFT` did not override
> that gate, and the Ask-first section below was wrong to imply it did. The stop
> was the protocol working; the brief was the thing at fault. This is the second
> brief running to miss an Ask-first item — D1's was the queue job type.
>
> **The founder authorised `submission_event.failure_code` on 2026-08-17.**
> Migration `0023` may be written.
>
> **The ERD is already updated and approved** — `packages/db/ERD.md` now carries
> the column, the state diagram including `PROCESSING`, and the reason a failed
> submit lands in `DRAFT` rather than resting in a state of its own. Implement
> against it; if the migration needs anything the ERD does not show, stop again.
>
> Two consequences for the parts below. **Part C's ERD item is done** — do not
> touch `packages/db/ERD.md`. And A2's column is now specified there rather than
> here: `failure_code TEXT`, null on every event a human caused, set only on
> `PROCESSING → DRAFT`, holding a **code** the SPA turns into words (#10).

**Revision.** Measured at `3e5e416`. The commit adding this brief sits on top of
it, so by the time you read this the tree is one commit ahead of the revision
quoted here; nothing else has landed. `origin/main` is at `e5bc75b`; `3e5e416`
is local and unpushed at the time of writing.

**What is already proven at `3e5e416`.** `deploy/delivery-test.sh` passed end to
end against a real k3d cluster on the orchestrator's machine, including both
export formats, the minimum-cash comment predicate, and the idempotent submit
replay. CI at `e5bc75b` had `validate`, `images` and `Gate 1` green with only
the delivery job red, and `3e5e416` is the fix for that red.

**Founder decision, 2026-08-17.** A submit that fails inside the queue returns
the submission to `DRAFT` and records why. A `FAILED` state was considered and
rejected: it adds a second state to a machine that just grew one, and every
hand-written state list would have to move again. This decision is made — do
**not** stop on it as an Ask-first item. Anything *beyond* `PROCESSING → DRAFT`
is still Ask first.

## Why this round exists

Round D1 implemented D28's five fallbacks. A source-only review at `3e5e416`
found that the machinery has a hole and, worse, that **none of its three
fallback paths has ever run anywhere** — the delivery test never reaches them
because every submit completes inline under the 15,000 ms timeout, and the unit
fixtures mock the queue. `apps/api/test/submit.fallbacks.test.ts:192` passes
today even if every timed-out submit strands its submission permanently.

The hole, stated as the user sees it:

`claimProcessing` (`apps/api/src/submission/commit.service.ts:463-512`) performs
**no** business validation. Every check — `MIN_CASH_COMMENT_REQUIRED`,
`ADJUSTMENT_REASON_MISSING` — lives inside `recalculateSubmission`, which runs
*after* the response. So one and the same submit, missing its justification:

| server state | what happens | what the unit is told |
|---|---|---|
| idle | runs inline, validation fails | **HTTP 422**, fix it and resubmit |
| busy (limiter at ceiling) | claimed, queued | **HTTP 201 `PROCESSING`** — then the job fails, pg-boss retries twice (`submit-queue.service.ts:76`), the worker logs and rethrows (`:143-152`), and the row stays `PROCESSING` for ever. **Nothing is ever said.** |

There is no sweeper, no failure transition and no operator action. At month-end,
when 18 units submit at once, "busy" is not the rare case — it is the case.

## Part A — the recovery transition

**A1. Add the transition.** `packages/shared/src/submission.ts:35` —
`submissionTransitionMap` currently has no `PROCESSING → DRAFT`. Add:

```ts
{ from: 'PROCESSING', to: 'DRAFT', commentRequired: false, versionEffect: 'SAME_VERSION' },
```

`SAME_VERSION` is deliberate and it is safe: `nextVersionNo` keys on the
`(from, to)` pair, so this does not collide with `APPROVED → DRAFT`, which is
`NEW_VERSION` (`:46`). A failed submit is not a new version of anything — it is
the same draft, handed back.

**A2. Carry the reason.** `submission_event` has `from_state`, `to_state`,
`actor`, `comment` and nothing else
(`packages/db/migrations/0006_submission_workflow.sql:59-68`). There is **no**
column for a machine-readable reason, and `comment` is the wrong place: the
history table renders it verbatim, so an error code put there is displayed raw
to a finance user, and rule #10 forbids that.

Add `failure_code TEXT` to `submission_event` in a new migration `0023`, null
for every other event. Note `submission_event` carries **no** CHECK constraint
on its state columns — only `submission.state` does
(`0022_submission_processing.sql:15`) — so there is no second constraint to
widen. Follow `0015_export_retention.sql` for the `-- up`/`-- down` shape;
`migration-check` will hold you to symmetry.

Surface it on `submissionEventSchema`
(`packages/shared/src/api-contract.ts:309`) as `failureCode: z.string().nullable()`
or a literal union of the codes that can reach it — your call, but state which
you chose and why.

**A3. Write it from the worker.** When the queued job's processing raises a
`SubmissionCommitError`, the worker must transition `PROCESSING → DRAFT` and
record the event with the failing code, in one transaction, using the CAS
already at `apps/api/src/data/submission.repository.ts:1262`.

The actor is **the original submitter** (`job.actor`), not a system identity:
`app_user` has no system row and inventing one is a different, larger change.
The row reads as that user's failed attempt, which is what it is.

Distinguish deterministic failure from transient failure. A validation error
will fail identically on every retry, so returning to `DRAFT` immediately is
correct; a database blip should still use pg-boss's retries. State the rule you
implemented and where the line falls.

**A4. The SPA must show it, and UX2 currently eats it.**
`collapseProcessingHistory` (`apps/web/src/features/submissions/SubmissionDetail.tsx:55-89`)
collapses an adjacent `X → PROCESSING` / `PROCESSING → Y` pair into a single
row. A failed submit produces `DRAFT → PROCESSING` followed by
`PROCESSING → DRAFT`, which that function will happily collapse into a row
reading **`Bản nháp → Bản nháp`**. That is not a hypothetical; read the function
and confirm it before you change anything else.

Decide how the failure appears — the collapsed row carrying the reason, or the
pair left uncollapsed for this case only — and say why. Whichever you pick, the
unit must be able to read *what went wrong* and *that the form is theirs again*.
Every string through i18n (#10); no error code rendered raw.

Check also `SubmissionDetail.tsx:161`: `PROCESSING` deliberately offers no
actions. After A1, `legalNextStates('PROCESSING')` gains `DRAFT`, and it must
**not** become a button — the transition is the server's, not the user's.

## Part B — three defects found beside it

**B1 — the timeout can return 409 on a submit that succeeded.**
`submit-coordinator.service.ts:148-170`. The timer fires; the timeout handler
calls `claimProcessing`, which blocks on the row lock the inline transaction is
holding; the inline transaction commits `SUBMITTED`; the claim's CAS then
matches zero rows and throws `CONFLICT`, which maps to **HTTP 409**
(`apps/api/src/http/api-errors.ts:20`). The user's submit worked and the user is
told it did not.

Also: nothing bounds that wait. There is no lock or statement timeout on the
fallback claim, so after the 15,000 ms timer fires the request can wait
arbitrarily longer — the "hard timeout" is not hard.

Fix both. The shape to aim for: when the claim fails because the submission has
already reached `SUBMITTED`, that is a **success**, and the response must say so.

**B2 — two concurrent requests with the same idempotency key.**
`commit.service.ts:697` and following. Both read "no existing event", both
recalculate, the first CAS wins, the second matches zero rows and throws
`CONFLICT` — without re-reading the event the winner has now committed. A
legitimate network retry, which is the exact thing fallback 5 exists to serve,
gets a 409. On the losing path, re-read the event by key and replay it.

**B3 — the administration month selector can display the wrong month.**
`apps/web/src/features/administration/hooks.ts:12-22`. `reload` writes `setData`
unconditionally, with no generation counter and no cancellation. Select January
then February quickly, February answers first, January answers second: the
selector says February and the table holds January. Guard it with a request
generation; the existing fixture asserts one selection and cannot see this.

## Part C — the copies that did not move

Adding `PROCESSING` in D1 left stale copies behind. `3e5e416` fixed the one that
turned CI red. These four remain, all verified:

- `packages/grid/test/state.test.ts:5` enumerates six states. The predicate
  itself is an allow-list of `DRAFT`/`RETURNED`
  (`packages/shared/src/submission.ts:73`), so `PROCESSING` **is** read-only
  today — this is a coverage hole, not a live defect. Close it so it stays true.
- `packages/shared/test/contract.test.ts:116` never asserts `PROCESSING` is
  non-editable. Same gap, other side of the boundary.
- `apps/web/test/api.test.ts:64` supplies a six-state progress summary; the test
  only checks the URL, so an incomplete response passes.
- ~~`packages/db/ERD.md:231` still draws `DRAFT ──submit──▶ SUBMITTED`.~~ Done
  by the orchestrator as part of the schema approval — leave that file alone.

Prefer enumerating from `submissionStates` over rewriting the lists by hand —
the point of this part is that hand-written lists are what failed.

**C5.** `founder docs/ENGINEERING-DECISIONS.md`, D28 fallback 3: record that
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is **process-local**
(`apps/api/src/submission/submit-processing.service.ts:52`), so the real ceiling
is `2 × replicas`. The Helm default is one API replica, so the documented
meaning is true today and becomes wrong the moment anyone scales out.

## Part D — make the fallbacks run somewhere real

This is the part that decides whether the round worked. **A green suite is not
evidence for the delivery path** — and the three paths this round touches have
never executed outside a mock.

**D1. Expose the settings in the chart.** `deploy/helm/tide/templates/configmap.yaml`
does not carry either submit setting, so every pod runs the application default
and no test can vary them. Add `SUBMIT_TIMEOUT_MS` and
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS`, following `EXPORT_RETENTION_DAYS`
(`:16`) exactly — a `values.yaml` key and `| quote`.

**D2. Add a delivery-test leg that forces the queue path.** After the existing
assertions, `helm upgrade` the release with `SUBMIT_TIMEOUT_MS` at a value small
enough that every submit times out, and prove through the ingress:

1. a valid submit still ends `SUBMITTED` — the queue finishes what the request
   stopped waiting for, and the response is not an error;
2. **the decisive one:** the minimum-cash submit *without* a comment — the
   request the test already proves answers `422` inline
   (`deploy/delivery-test.sh`, `MIN_CASH_COMMENT_REQUIRED`) — now ends with the
   submission back in **`DRAFT`** and a `submission_event` carrying the failure
   code. Assert the state and the code through the API, not in the database.

Then restore the release to production-like values and let the rest of the test
run as it does today. The main run must keep the real 15,000 ms.

Note `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is `.positive()`
(`packages/shared/src/index.ts:79`), so **0 is rejected by the schema** — you
cannot force load-shed by setting it to zero. If you want to exercise the
load-shed branch specifically, it takes a ceiling of 1 and two concurrent
submits; the timeout branch above reaches the same queue code deterministically
and is the cheaper proof. Say which you did.

**D3. Watch it fail first.** For every guard this round adds: break the thing it
guards, watch it go red, restore, and say so in the report. A guard nobody has
seen fail is not a guard.

## Out of scope — name it, do not fix it

- **Stale replay across repeated return cycles.** A key from an earlier
  `RETURNED → SUBMITTED` can replay its historical event after a second return,
  because replay matches on `(tenant, submission, from, to, actor, comment)` and
  `RETURNED → SUBMITTED` is `SAME_VERSION`
  (`commit.service.ts:575-604`). Closing it means binding replay to a workflow
  occurrence, which is its own decision. Leave it.
- Any state beyond `PROCESSING → DRAFT`, including `FAILED`.
- **Any table or column beyond `submission_event.failure_code`.** That one is
  authorised by name and by the ERD; a second one is another Ask first, and the
  right move is to stop again (`packages/db/AGENTS.md:127`).
- A new queue job type, a new dependency, a new deployed service.
- The `PROCESSING` counter on the progress board versus its absence from the
  queue filter — recorded in `founder docs/UX-FINDINGS.md`, decided separately.
- Anything in `packages/calc-engine/`, consolidation, freeze-on-approve or the
  audit hash chain. A defect found there is **reported, not fixed**.

## Danger zones and review

Migration `0023` (`packages/db/`) and the event write in
`apps/api/src/data/submission.repository.ts` are danger zones: they get
line-by-line human review before merge. Write them; do not merge them. Never
commit to `main`, never merge, never push.

`fact_value` is INSERT-only (#1) and this round writes no facts — submit does
not insert facts at all; that happens at approval
(`commit.service.ts:952`). If you find yourself writing a fact, stop.

Rule IDs in play: D28 (all five fallbacks), R5, R6, D52, #1, #2, #10,
`apps/api/AGENTS.md` on queue work.

## Machine

Nothing of the orchestrator's is running: no containers, no k3d cluster; 8080,
5432 and 9000 are free.

`deploy/delivery-test.sh` hardcodes `linux/amd64`, so on an ARM64 machine it is
an emulated build of roughly 40 minutes, and it binds 8080. If you cannot run
it, **say so and hand back the leg unmeasured** — do not fake it and do not
loosen it. That leg is the orchestrator's to take, and taking it is cheaper
than a round-trip.

Work in your own worktree (`tools/agent/worktree.sh new d2-recovery`) and run
`tools/agent/dispose.sh` before handing back. Do not set `TIDE_KEEP_CLUSTER=1`
or `TIDE_KEEP_IMAGES=1`.

## Report

Per part: what changed, which rule IDs it relies on, and **what you could not
do**. For each guard: the break you performed, and the red you watched. For A2
and A4: the choice you made and the reason, in one sentence each.

If anything in this brief names a field, a file or a shape that does not exist —
stop and say so. That has happened four times in this project and every time the
brief was wrong, not the agent.
