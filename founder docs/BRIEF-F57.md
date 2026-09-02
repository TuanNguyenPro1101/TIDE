# BRIEF-F57 — the new version that `0009` designed and nobody built

**Version 1.** Package: `apps/api`, `apps/web`, `packages/shared`.
Rules that bind: `AGENTS.md` #1, #5, **#6**, #10, D6, D7, D28, D65, R5, R6.

## Revision

This is **v1**, written against `86ea3a5` on local `main`. Last green CI is `8074eeb` (the F55
merge); the twelve commits since are documentation only and touch no product
source. This brief is the thirteenth, so it is one commit behind itself.

Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here.

## Why this round exists, and what it replaces

The founder asked how to correct a figure in an approved submission. The answer
that was drafted — backdating a `fact_value` row below the snapshot watermark —
was **withdrawn**: it is what rule #6 and D7 forbid in almost exactly those
words, and it would not have worked anyway, because a server-recalculated
approved fact is pinned by `snapshot_id` and outranks a backdated row in the
resolver's ordering (`binding.repository.ts:574-577`).

The legitimate mechanism is a **new version**, and `0009` says so in its own
comment: *"A revision of something already approved is a VISIBLE new version."*

**The schema already carries the whole model.** This round needs **no migration**:

- `submission_slot_version_key UNIQUE (tv_id, entity_id, period_id, scenario_id, kind, version_no)`
- `submission_supersedes_key UNIQUE (supersedes_id)` — a chain, never a tree
- `submission_version_chain CHECK ((version_no = 1) = (supersedes_id IS NULL))`
- `submission_supersedes_not_self`
- `submission_live_version_idx UNIQUE (tv_id, entity_id, period_id, scenario_id, kind) WHERE is_current`

And the consuming side is already built and already tested: the consolidation
projection computes `has_successor` and `stale`
(`submission.repository.ts:246-259`, `:388`), and the SPA has strings for it
(`i18n.ts` `detail.consolidationStaleApprovedNotice` /
`consolidationStaleReviewNotice`).

**What is missing is one writer.** `supersedes_id` is read in nine places in
`apps/api/src` and written in none, and `commit.service.ts:145` refuses the
transition with a comment naming the reason: *"NEW_VERSION is also intentionally
held back until the version model and snapshot pinning decision is made."* The
founder made that decision on 2026-09-02. This round removes that comment by
building what it was waiting for.

## The shape, and where each part of it comes from

`APPROVED → DRAFT` with `versionEffect: 'NEW_VERSION'` is already in
`submissionTransitionMap` (`packages/shared/src/submission.ts:79`). It does
**not** move v1. It creates v2:

| | |
|---|---|
| v1 | stays `APPROVED`, `is_current` becomes `FALSE`. Its `snapshot_id`, its `approval` rows and its `submission_event` history are untouched — that is rule #6 |
| v2 | new row, `version_no = v1 + 1`, `supersedes_id = v1`, `is_current = TRUE`, `state = 'DRAFT'`, `snapshot_id = NULL`, `submitted_at = NULL`, same slot columns and same `kind` |

**Order matters and the database will tell you if you get it wrong.**
`submission_live_version_idx` is a partial unique index, so v1's `is_current`
must be set `FALSE` **before** v2 is inserted, in one transaction. The exact
sequence is already written down in a test — `d65.consolidation.integration.test.ts:306-320`
hand-inserts it. Copy that shape; do not invent a second one.

## Scope

### In scope

**1 — A dedicated endpoint, not the generic transition endpoint.**
`assertStateOnlyTransition` (`commit.service.ts:137-160`) deliberately excludes
`SUBMITTED`, `APPROVED` and every `NEW_VERSION` transition, because each needs
work the generic path does not do. Follow that precedent: a dedicated endpoint,
the way submit and approve have theirs. Remove `isNewVersionTransition` from that
exclusion list only if the dedicated path is what serves it — the generic
endpoint must still refuse.

**2 — One transaction, and it is the whole correctness argument.** Flip
`is_current`, insert v2, copy the cell values, write the event. Any partial
application leaves either two current versions (the index refuses) or a v2 nobody
can find.

**3 — Copy `submission_cell_value` from v1 to v2, preserving `updated_by` and
`updated_at`.** A revision starts from what was signed, not from an empty form —
six months of columns retyped by hand is not a feature. Preserve the original
`updated_by`/`updated_at` rather than stamping the person who opened the
revision: they did not type those numbers, and saying they did is a false
provenance record in a system whose point is provenance.

**4 — The event goes on v2**, `from_state = 'APPROVED'`, `to_state = 'DRAFT'`,
actor recorded. It must **not** go on v1: v1 is still `APPROVED` and its history
must not end with a line claiming it moved. `submission_event.from_state` is a
nullable `TEXT` with no check constraint (`0006_submission_workflow.sql:63`), so
this is legal — verify that before relying on it.

**5 — Authorisation: the owning entity only.** B3.1 settled it — *"Only the
owning unit may change its own numbers; the parent never edits them."* A parent
must be refused on a unit's submission even though it can review one. The role
distinction inside the unit — preparer versus approver — arrives with B4.2 and is
**not** this round's; write the check against entity ownership and leave a note
where the role gate will go.

**6 — Both kinds, `UNIT` and `CONSOLIDATED`, and the consolidated case is not
optional.** A unit revision alone does not solve the problem this round was
authorised for: if the wrong figure reached the outside world inside a
*consolidated* report, correcting the unit leaves that report still pinned to the
old child version — correctly, by D6. Restating it needs a consolidated v2 too.

**A consolidated v2 starts with zero `consolidation_input` rows.** Never copy
v1's pins. Inheriting them would reproduce the silent-restatement defect this
round exists to avoid, in a new place. The existing manual refresh pins the
current approved children, and D65's readiness gate then applies unchanged.

**7 — The SPA.** The action has to exist on an approved submission for its owner,
with a confirmation that says plainly what will happen: the approved version is
kept and a new one is opened. Rule #10 — every string through an i18n key.

**8 — Convert the hand-inserted fixtures.** `d65.consolidation.integration.test.ts`
reaches its v2 state by hand-inserting rows, and `UAT.md` records why that
weakens it: *"trạng thái đó chỉ đạt được bằng cách chèn tay trong test, vì không
đường sản phẩm nào tạo được phiên bản mới."* Those fixtures must now drive the
**product path** and still pass. This is the round's most valuable acceptance:
it turns a proof about hand-written SQL into a proof about the product.

### Out of scope — do not touch

`fact_value` and anything that writes it · `derivation_snapshot` and the
watermark · the resolver · `packages/db/` beyond reading it · the approval path ·
the queue · `deploy/manual-intervention-runbook.md` (it is marked NOT APPROVED
and is a different decision) · B4.2's role model · demo seed data.

**No migration.** If you conclude one is needed, **stop** — the schema was read
carefully for this brief and a missing constraint would mean the brief is wrong,
which is cheaper to fix than a danger-zone migration folded into a feature round.

## What must not become possible

Each of these is a fixture, not a sentence:

- **v1's figures never change.** Resolve v1's approved cells before and after
  opening v2, and after v2 is approved with **different** numbers. They must be
  identical. Resolve them through the product's own path, not through
  `fact_current` — the resolver reads `fact_value` with its own live-row
  ordering plus the watermark predicate, and `fact_current` is a different query.
  A `fact_current` total here is a proxy, and this project has shipped that
  mistake three times.
- **Two current versions never exist.** Concurrent opens of the same approved
  submission: one wins, the other gets a clean conflict, never two rows with
  `is_current`.
- **A parent cannot open a unit's revision.** Prove it with a parent that *can*
  review that submission, so the fixture fails for the right reason.
- **An approved consolidation keeps its pins when a child revises.** This is the
  existing D65 property; it must survive the product path that now creates the
  successor.
- **The generic transition endpoint still refuses `APPROVED → DRAFT`.**
- **Re-issuing the period does not resurrect v1 or create a v3.** Issuance uses
  `ON CONFLICT (tv_id, entity_id, period_id, scenario_id, kind) WHERE is_current
  DO NOTHING` (`issuance.repository.ts:307-309`) — prove it skips.

## Acceptance — machine-readable block first

```
F57_MIGRATION_ADDED           = NO        # anything else is a stop
F57_V1_FIGURES_UNCHANGED      = YES | NO  # measured through the product resolver
F57_MEASURED_VIA              = <the call you used; must not be fact_current>
F57_SINGLE_CURRENT_VERSION    = YES | NO  # concurrent-open fixture
F57_PARENT_REFUSED            = YES | NO  # with a parent that can review
F57_CONSOLIDATED_V2_NO_PINS   = YES | NO
F57_D65_PINS_SURVIVE          = YES | NO
F57_GENERIC_ENDPOINT_REFUSES  = YES | NO
F57_REISSUE_SKIPS             = YES | NO
F57_D65_FIXTURES_VIA_PRODUCT  = YES | NO  # hand-inserted SQL removed
F57_CELL_VALUES_COPIED        = YES | NO
F57_EVENT_ON_V2               = YES | NO
F57_UAT_UPDATED               = YES | NO
F57_LINT                      = PASS | FAIL | NOT_RUN
F57_TYPECHECK                 = PASS | FAIL | NOT_RUN
F57_API_TEST                  = PASS | FAIL | NOT_RUN
F57_WEB_TEST                  = PASS | FAIL | NOT_RUN
```

Then in prose: the browser walk (open an approved submission, revise it, change a
number, submit, approve, and show v1 still reading its original figures), each
ruling you made, and **what you could not do**, in those words.

## Ask first — stop, do not rule

- A migration turns out to be needed.
- The transition map has to change.
- Anything under `packages/db/` or `apps/api/src/data/` needs a write path that
  is not the submission row itself.
- `submission_event.from_state = 'APPROVED'` on a `DRAFT` row is rejected by a
  constraint this brief did not find.
- The consolidated case needs re-pinning logic that does not already exist.

A correct stop is the protocol working and the cost is mine. For ordinary
ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine

Free at `86ea3a5`: no containers, nothing on 5432, 8080, 8081, 9000 or 15432, one
worktree.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in every shell including a background job's.

Bring PostgreSQL up **from your own worktree**, never the primary checkout, so
`tools/agent/dispose.sh` can take it down. `pnpm -F web dev` serves on **8080**,
the only origin the seeded Keycloak realm accepts. Demo logins are
`parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`.

Before you hand back, from your worktree:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

and the `pgboss` client-address query from `AGENTS.md`. Run the process check
**before** disposal, not after — disposal removes the database the query needs.

## Deliverables

- The dedicated endpoint and its service path, one transaction.
- The SPA action and its confirmation, all strings through i18n.
- Every fixture in "What must not become possible", each one watched to fail
  against the code without the change where that is possible.
- `d65.consolidation.integration.test.ts` driving the product path.
- `founder docs/UAT.md` updated — a round that changes what is on screen is not
  closed until it says so. The Step 8 sentence about new versions on reopening an
  approved submission was removed on 2026-09-01 **because the capability did not
  exist**; it does now, so restore it with what the product actually does.
- `founder docs/REPORT-F57.md` — the machine-readable block first, then the prose.
