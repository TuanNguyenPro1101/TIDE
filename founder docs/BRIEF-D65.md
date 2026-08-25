# Brief D65 — complete consolidation before workflow or approval

One round, one worktree, one branch. This round changes consolidation and the
submission state machine's authorisation preconditions, both Ask-first and
danger-zone areas. The founder authorised exactly the behaviour in this brief
on 2026-08-25. Stop before widening it.

## Revision and machine state

Branch from local `main` as you find it, not `origin/main`. At the time this
brief was written, local `main` was `4faf121` and `origin/main` was `851e7db`.
The commit containing this brief will make the starting revision one commit
newer than the SHA named above. Read any later commit before starting and stop
if it changes consolidation, submission transitions, demo assets, or this
brief's assumptions.

Use Node `22.18.0` from `.nvmrc`.

Measured before handoff:

- the primary checkout was clean;
- only the primary worktree existed before the brief worktree was created;
- Docker was running with no containers;
- no `tsx ... src/main.ts` or `node ... apps/api` process was running;
- ports must still be measured by the implementer immediately before starting.

Create your own worktree and stay there:

```bash
cd /Users/zik/TIDE
tools/agent/worktree.sh new d65-consolidation-gate
cd ../TIDE-d65-consolidation-gate
```

Packages in scope: `apps/api`, `apps/web`, `packages/shared`, and the D65 proof
in `deploy/delivery-test.sh`. Read `/AGENTS.md`, `/MEMORY.md`,
`apps/api/AGENTS.md`, `apps/web/AGENTS.md`, and `packages/shared/AGENTS.md`
before editing. `apps/api/src/data/` is authorised only for the exact readiness
queries and locking required below, and every changed line there is a danger-
zone line.

Rule IDs: D6, D7, D11, D29, D46, D62/P9, D65, R5 and R6.

## Demo boundary — absolute

This is pilot hardening. It must not alter the frozen PoC demonstration.

- Never move, recreate or retag `poc-demo-1` (`e375657`).
- Do not edit `apps/api/src/demo/`, `packages/db/src/seed.ts`, any
  `tools/demo-*` file, demo templates, opening balances, periods, demo accounts
  or demo values.
- `founder docs/UAT.md` may only gain a clearly separated pilot-D65 section and
  its execution record. Do not change any frozen-PoC step or expected result;
  state explicitly that `poc-demo-1` retains its historical behaviour.
- Do not start, stop or reset the primary checkout's stack or database.
- You may use `./tools/demo-up.sh` only from your own worktree for browser
  acceptance. Stop it from that same worktree before handback.
- Record the round-base SHA before editing. Before handback, prove the paths
  above are byte-identical to that SHA.
- The founder will continue demonstrating from `poc-demo-1`; this branch must
  not become a reason to move the tag.

If the D65 implementation appears to require changing demo seed or demo scripts,
stop. A production invariant that only works after manufacturing a demo fixture
is not delivered.

## The founder's ratified policy

A `CONSOLIDATED` work item is still issued as `DRAFT` at period issuance. This
keeps the pending consolidation visible on the progress board and avoids a
second claim/create handoff when the last unit approves.

While it is `DRAFT` or `RETURNED`, the parent may explicitly refresh and view a
partial consolidation. A partial figure is a preview, never an approvable
artefact. It must state concretely how many eligible units are approved and
pinned.

The consolidated submission may enter the review workflow only when its pinned
input set exactly matches every eligible current approved child submission. The
same condition is checked again atomically at approval. A child revision racing
either check must serialize to one honest result; the parent must never become
`APPROVED` on a child set that was already non-current when approval committed.

Refresh remains an explicit parent action. Do not refresh automatically when
the last child approves, during child approval, at consolidated submit, or from
a background job.

An already approved consolidation remains immutable and historically valid if
a child later creates a new version. Report it as stale/newer-data-available;
do not mutate, revoke, or reinterpret the approved artefact.

## The eligible and ready sets

For one consolidated submission, derive the eligible set from that
submission's pinned `hv_id`, never from whichever hierarchy is currently
`ACTIVE`.

An eligible input is a direct child entity under the consolidated parent in
that hierarchy version, with a `UNIT` submission matching all of:

- the same tenant;
- template version (`tv_id`);
- period;
- scenario;
- `is_current = TRUE`.

The parent entity's own `UNIT` submission is not an input. Do not change direct
children into a recursive subtree; Phase 1 is the already-decided two-level
shape. Any descendant or ownership-method change is consolidation semantics and
Ask first.

The set is ready only when:

1. at least one eligible child exists — zero children is invalid, not a vacuous
   `0/0` success;
2. every eligible child has exactly one current matching `UNIT` submission;
3. every one of those current submissions is `APPROVED`;
4. `consolidation_input` pins exactly those current submission ids, once each;
5. there is no missing, extra, non-current or stale pin.

Apply the rule independently to every template. Approval of one template never
satisfies another template's input.

## Readiness is server-owned

Extend the shared API contract with one server-derived readiness value and the
counts needed to explain it. The SPA must not reconstruct the invariant from
lists using its own business logic.

Use these visible meanings; exact TypeScript member names may follow the
existing contract style, but do not invent different semantics:

- `WAITING_FOR_UNIT_APPROVALS`: at least one eligible child has no current
  submission or its current submission is not `APPROVED`;
- `READY_TO_REFRESH`: all eligible children are currently `APPROVED`, but the
  pinned set does not exactly match them;
- `READY`: the pinned set exactly matches all current approved children;
- `STALE`: at least one pin is no longer current or the eligible/pinned sets no
  longer agree after the parent entered the workflow;
- `INVALID_HIERARCHY`: no eligible child exists.

Return at least `eligibleCount`, `approvedCount` and `pinnedCount`, plus the
existing included and missing rows. Entity codes and business states may be
returned to the authorised parent; do not expose technical implementation
details in visible copy.

Keep partial refresh legal in `DRAFT` and `RETURNED`. It may rebuild the pin set
from the currently approved children exactly as it does today. It may not make
submit legal until the result is `READY`.

## Gate 1 — submit and resubmit

Both `DRAFT` submit and `RETURNED` resubmit require `READY` inside the same
server transaction that performs validation and the state transition.

If not ready:

- fail with a new deterministic submission failure code
  `CONSOLIDATION_NOT_READY`;
- map it to HTTP 409, because the same valid request succeeds after child state
  and pins change;
- leave `DRAFT` or `RETURNED` unchanged on the synchronous path;
- write no snapshot and no successful submit event;
- if the forced-queue path has durably reached `PROCESSING`, recover it through
  the existing deterministic-failure path to `DRAFT` with
  `CONSOLIDATION_NOT_READY`, so the visible recovery banner names the real
  reason rather than `WORKER_LOST`.

Do not put the only check in the controller or SPA. Both the inline processor
and pg-boss worker call the same commit path, and both must be guarded.

The detail response must not offer the effective submit action while the
consolidation is not `READY`. `PROCESSING` is the API transition that the SPA
renders as submit; filter the server-provided legal transition without changing
`submissionTransitionMap`.

`CANCELLED` remains unchanged.

## Gate 2 — approval

Immediately before `UNDER_REVIEW -> APPROVED`, re-evaluate and lock the exact
eligible/current/pinned child set in the same transaction as the approval state
change. If it is not `READY`:

- return `CONSOLIDATION_NOT_READY` / HTTP 409;
- keep the consolidated submission `UNDER_REVIEW`;
- insert no approval, approval audit row, submission event, facts or other
  partial write;
- continue to allow `RETURNED` with its required comment, so the reviewer can
  send the work item back for a later explicit refresh.

The API detail response must omit `APPROVED` from `legalNextStates` when an
under-review consolidation is stale or not ready. It must keep `RETURNED`.

Do not block `SUBMITTED -> UNDER_REVIEW`. If a child changed after submit, the
reviewer must still be able to take the item and return it; inventing a new
transition is out of scope.

## Concurrency contract

The readiness query and the child-version transition must not pass each other
unobserved. Use the existing repository/transaction boundary and the narrowest
PostgreSQL locking required. Do not change global or request transaction
isolation.

A controlled race must prove that only one of these outcomes occurs:

1. consolidated submit/approval commits against the then-current approved
   children, after which a child may create a new version and the approved
   parent becomes historically stale; or
2. the child revision becomes current first, and consolidated submit/approval
   fails with `CONSOLIDATION_NOT_READY`.

The forbidden outcome is a parent commit that reports `APPROVED` even though a
new child draft became current before that parent commit.

If the invariant cannot be made atomic without a migration, a new state, a
transaction-isolation change, or a schema constraint, stop and report. Those
are not authorised escape hatches.

## Screen contract

Use Vietnamese strings through i18n keys (D29) and the fixed vocabulary `kỳ`,
`hồ sơ`, `đơn vị`.

The consolidation card must distinguish these cases concretely:

- partial: `Tạm tính · 2/3 đơn vị đã phê duyệt` and the existing missing list;
- complete but not repinned: `Đủ 3/3 đơn vị · Cần làm mới dữ liệu hợp nhất`;
- ready: `Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt`;
- stale during review: state that data changed, approval is unavailable, and
  the reviewer must return the submission before refreshing;
- approved then later stale: say that the approved report keeps its pinned
  data and that a newer unit version exists. Do not imply that the approved
  report changed.

A disabled or absent forward action needs its visible reason. Do not rely on a
tooltip. When `READY_TO_REFRESH`, refresh is the one primary action in the
consolidation card. Destructive and workflow action hierarchy remains as defined
in `apps/web/AGENTS.md`.

The API and screen must agree. A button that the server refuses, or a server-
legal action hidden without an explanation, fails this round.

## Authorisation boundary

Preserve existing ownership and role behaviour. D65 does not decide the pilot
approval matrix, does not enforce `workflow_route.role_code`, and does not
widen who may refresh, submit, return or approve. The readiness predicate is an
additional precondition after existing authorisation, never a replacement for
it.

## Fixtures — all required, with watched-red controls

Use distinguishable witnesses. For three child units, use approved contributions
whose full and partial subsets cannot coincide, such as 1, 2 and 4 billion. Do
not use three identical or zero values.

1. `0/3`: detail reports waiting; submit is not legal; a direct submit request
   returns `CONSOLIDATION_NOT_READY` and writes nothing.
2. `2/3`: explicit refresh produces a 3-billion partial preview and visibly
   reports `2/3`; submit still returns `CONSOLIDATION_NOT_READY`.
3. `3/3` but old pins: readiness is `READY_TO_REFRESH`; submit remains blocked.
4. Refresh at `3/3`: exactly three current approved child ids are pinned, the
   full witness is 7 billion, readiness is `READY`, and submit becomes legal.
5. Full path: submit, take for review and approve; the approved parent keeps the
   exact three pinned versions and writes no invented parent facts.
6. After full refresh and submit, create a new current `DRAFT` version for one
   child. Approval returns `CONSOLIDATION_NOT_READY`, remains `UNDER_REVIEW` and
   writes no approval/audit/event/fact. `RETURNED` remains legal.
7. Change which hierarchy is active after issuance. Readiness and pins must
   still use the consolidated submission's `hv_id`, with a distinguishable
   extra/missing child in the decoy hierarchy.
8. A hierarchy with zero direct children is `INVALID_HIERARCHY` and cannot
   submit or approve.
9. A unit actor still cannot act on the consolidated parent submission; current
   parent ownership/role behaviour is unchanged.
10. Controlled concurrency proves the two allowed serial outcomes above and
    rejects the forbidden one.
11. The forced-queue path returns a deterministic consolidation failure to
    `DRAFT` rather than leaving `PROCESSING` or reporting `WORKER_LOST`.
12. UI fixtures assert visible status, counts, reason and available action
    roles. Assert what the user sees, not CSS classes or a proxy boolean.

Watch these guards fail before trusting them and paste the failing output
verbatim in the report:

- bypass the submit readiness predicate: the `2/3` guard must fail because the
  parent reaches `SUBMITTED`;
- bypass the approval recheck: the child-v2 guard must fail because the parent
  reaches `APPROVED`;
- return unfiltered legal transitions: the UI/API guard must fail because
  submit or approve is offered while not ready;
- make zero children count as ready: the invalid-hierarchy guard must fail;
- break the serialization point: the controlled race must expose the forbidden
  outcome or time out with a named failure, never hang.

For every fixture, answer in the handback: what wrong answer would it still
accept?

## Browser acceptance

Run the stack from your own worktree and use the integrated Codex browser as a
normal user: click controls and type through the UI. Do not substitute direct
API calls for browser claims.

At the worktree's derived period and `CASHFLOW_DEMO`:

1. as the parent, open the consolidated draft and capture `0/3`, the missing
   list, partial wording and the absence of a legal submit action;
2. approve one unit through its normal unit-owner workflow, return to the parent,
   refresh, and capture `1/3` with a still-blocked submit action;
3. approve the other two units through the normal workflow, return to the
   parent, and capture `3/3` plus `Cần làm mới dữ liệu hợp nhất`;
4. click refresh, verify the three pinned version rows and capture
   `Sẵn sàng gửi duyệt`;
5. submit, take for review and approve the consolidated submission, then capture
   the visible `APPROVED` state and pinned `3/3` set.

One screenshot per step, named for what it contains. A missing screenshot is
`-not-captured.md` with the reason, never a reused image. Store D65 screenshots
under a new D65 evidence directory, never under
`founder docs/poc-demo-1-screenshots/`.

Append this pilot-only path and its measured result to `founder docs/UAT.md`
without rewriting the frozen PoC path. A screen change is not closed while the
UAT document describes only the old screen, but a pilot addition is not licence
to make the frozen demonstration depend on D65.

Do not change demo data to make the flow convenient. If a browser step cannot be
completed with the existing worktree demo, report the defect and stop before
manufacturing a witness.

## Delivery-path proof

Extend `deploy/delivery-test.sh` to prove through the ingress, using real bearer
tokens and distinct child values:

- partial refresh is visible but partial submit is refused with HTTP 409 and
  `CONSOLIDATION_NOT_READY`;
- after every child is approved and refresh is repeated, consolidated submit,
  review and approval succeed;
- the approved consolidated detail names the exact pinned current child
  versions.

The polling helper must fail immediately on an error response and name its HTTP
status and error code. Do not add a wait loop that reads an error body as a slow
state transition.

Run the delivery test once with `TIDE_INGRESS_PORT=18080`. Its final line, not an
intermediate ERR trap, decides pass or fail. Do not set `TIDE_KEEP_CLUSTER=1` or
`TIDE_KEEP_IMAGES=1`.

## Commands before handback

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/shared test
pnpm -F api test
pnpm -F web test
pnpm licence-check && pnpm dep-check
TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh
```

Run the exact demo-surface diff against the recorded round base. It must be
empty for:

```text
apps/api/src/demo/
packages/db/src/seed.ts
tools/demo-period.sh
tools/demo-up.sh
tools/demo-down.sh
tools/demo-reset.sh
tools/demo-preflight.mjs
```

Then:

```bash
./tools/demo-down.sh
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Report any remaining pg-boss client. One client address is correct only while a
single intended API stack is running; after disposal this round should leave
none of its own.

## Out of scope — stop rather than widen

- Any migration, table, column, index or schema constraint.
- `packages/db/`, including seed data.
- Any change to `submissionTransitionMap`, any new submission state, or a new
  workflow transition.
- Any change to roll-up arithmetic, ownership methods, recursive subtree
  semantics, binding semantics, fact resolution or `packages/calc-engine/`.
- Any change to snapshot watermark selection, freeze-on-approve, approved-data
  immutability, `audit_log` or its hash chain.
- Automatically refreshing or pinning from child approval, submit, a timer or a
  queue job.
- A new queue job type, dependency, service, environment flag or pilot/demo
  feature toggle.
- Changing who may review, return, refresh or approve; the approval matrix is a
  separate pilot blocker.
- Recording the refresh actor in persisted schema. `consolidation_input` has
  `included_at` but no actor; that audit question is deliberately deferred
  rather than smuggled into D65.
- Any edit to the frozen PoC path named above.

If an out-of-scope change appears necessary, hand back at the last complete
commit with the evidence. Do not half-deliver a danger-zone invariant.

## Commit and handback

Commit on your own branch. Do not commit to `main`, merge, push, retag or modify
the primary checkout. The founder alone pushes.

Report:

- the exact readiness contract and lock/serialization mechanism;
- files changed and rule IDs relied on;
- every watched-red output verbatim;
- API, web, browser and delivery-path results separately;
- screenshot paths;
- proof that the demo surface stayed byte-identical to the round base;
- anything not done and why;
- machine cleanup and any state left behind.
