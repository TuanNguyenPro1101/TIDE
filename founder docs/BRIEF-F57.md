# BRIEF-F57 — the new version that `0009` designed and nobody built

**Version 2.** Package: `apps/api`, `apps/web`, `packages/shared`.
Rules that bind: `AGENTS.md` #1, #5, **#6**, #10, D6, D7, D28, D65, R5, R6.

## Revision

This is **v2**, written against `86ea3a5` on local `main`. v1 was reviewed and
returned `NO-GO` with eight blockers and two advisories; every one held on the
source and this version answers all of them. Last green CI is `8074eeb` (the F55
merge); the twelve commits since are documentation only and touch no product
source. This brief is the thirteenth, so it is one commit behind itself.

Run `git rev-list --count origin/main..HEAD` yourself rather than trusting a
number here.

## Changed from v1

**v2** — the event on v2 becomes `NULL → DRAFT` rather than `APPROVED → DRAFT`,
because the SPA renders history literally and v2 would have claimed it was once
approved · `hv_id` must be copied from v1, which the slot key does not carry and
which decides who gets pinned · the action requires `is_current`, or a superseded
v1 keeps offering it · one named repository operation is authorised, because
copying cells with preserved metadata is impossible through `patchDraftCells` and
v1 forbade the write it required · the concurrency control becomes an atomic
claim with a barrier, because `Promise.all` does not force the race · the
"schema carries the whole model" claim is narrowed to what the constraints
actually enforce · the immutability measurement is pinned to one path instead of
banning one proxy · both D65 manual sites are named, not one.

**v1** — first issue.

## Why this round exists, and what it replaces

The founder asked how to correct a figure in an approved submission. The answer
that was drafted — backdating a `fact_value` row below the snapshot watermark —
was **withdrawn**: it is what rule #6 and D7 forbid in almost exactly those
words, and it would not have worked anyway, because a server-recalculated
approved fact is pinned by `snapshot_id` and outranks a backdated row in the
resolver's ordering (`binding.repository.ts:574-577`).

The legitimate mechanism is a **new version**, and `0009` says so in its own
comment: *"A revision of something already approved is a VISIBLE new version."*

**The schema can store the whole model, and this round needs no migration** —
but read the next paragraph before trusting that sentence:

- `submission_slot_version_key UNIQUE (tv_id, entity_id, period_id, scenario_id, kind, version_no)`
- `submission_supersedes_key UNIQUE (supersedes_id)` — a chain, never a tree
- `submission_version_chain CHECK ((version_no = 1) = (supersedes_id IS NULL))`
- `submission_supersedes_not_self`
- `submission_live_version_idx UNIQUE (tv_id, entity_id, period_id, scenario_id, kind) WHERE is_current`

**What those constraints do not enforce, and the writer therefore must.** None of
them requires a successor to have `version_no = predecessor + 1`, to occupy the
same slot, to carry the same `tenant_id` or `kind`, or to preserve `hv_id`.
`submission_version_chain` only ties "version 1" to whether `supersedes_id` is
null. **A malformed chain is constraint-valid**, so chain continuity is the
writer's job and this brief tests it explicitly.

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
| v2 | new row, `version_no = v1 + 1`, `supersedes_id = v1`, `is_current = TRUE`, `state = 'DRAFT'`, `snapshot_id = NULL`, `submitted_at = NULL`, same `tenant_id`, same slot columns, same `kind`, **and `hv_id` copied from v1** |

**`hv_id` is not part of the slot key and copying it is not optional.** The slot
key is `(tv_id, entity_id, period_id, scenario_id, kind, version_no)`; the only
constraint on `hv_id` is that a `CONSOLIDATED` row has one at all
(`0009:48-49`). But refresh pins children by joining
`entity_edge ON edge.hv_id = parent.hv_id` (`submission.repository.ts:1443-1450`),
so a v2 that picked up the *currently active* hierarchy instead of v1's would
restate a signed report **under a different organisation tree** — and every
acceptance field in v1 of this brief would still have been green.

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

**3 — One named repository operation is authorised, and only one.** v1 of this
brief mandated the cell copy while forbidding any write path under
`apps/api/src/data/` — a contradiction, because `patchDraftCells` stamps the
acting user and `now()` (`submission.repository.ts:1662-1672`) and therefore
cannot preserve the original metadata.

So: **one** new operation in `apps/api/src/data/submission.repository.ts`,
narrowly named, reviewed line by line, doing exactly four things in one
transaction — claim v1, insert v2, copy v1's cell rows, write v2's event. Any
other change under `apps/api/src/data/` or `packages/db/` is a **stop**.

**4 — Copy `submission_cell_value` from v1 to v2, preserving `updated_by` and
`updated_at`.** A revision starts from what was signed, not from an empty form —
six months of columns retyped by hand is not a feature. Preserve the original
`updated_by`/`updated_at` rather than stamping the person who opened the
revision: they did not type those numbers, and saying they did is a false
provenance record in a system whose point is provenance.

**5 — The event goes on v2 as `from_state = NULL`, `to_state = 'DRAFT'`.**

Not on v1: v1 is still `APPROVED` and its history must not end with a line
claiming it moved. And **not** as `APPROVED → DRAFT` either, which is what v1 of
this brief specified and which the review overturned. The SPA renders history
literally — `t('detail.historyTransition', { from: t(\`states.${'$'}{event.fromState}\`), to })`
at `SubmissionDetail.tsx:528-534` — so an `APPROVED → DRAFT` row on v2 would
display **"Đã phê duyệt → Bản nháp" on a version that was never approved**. The
database permits it; the audit history it produces is false, and this project's
whole claim is that its history is true.

`NULL` is the shape the SPA already has copy for: it renders
`t('detail.initialEvent')` for a null `from_state`. The link to the predecessor
is carried by `supersedes_id`, which the detail payload already exposes
(`submission.controller.ts:85`), plus **new UI copy naming it** — "Phiên bản 2,
mở từ phiên bản 1 đã phê duyệt" or equivalent, through an i18n key.

This is the one semantic decision v2 changes, and it is audit-trail territory.
The founder authorised the new-version mechanism on 2026-09-02; if you think
`NULL → DRAFT` loses something the history needs, **stop and say so** rather than
ruling.

**6 — Authorisation: the owning entity only.** B3.1 settled it — *"Only the
owning unit may change its own numbers; the parent never edits them."* A parent
must be refused on a unit's submission even though it can review one. The role
distinction inside the unit — preparer versus approver — arrives with B4.2 and is
**not** this round's; write the check against entity ownership and leave a note
where the role gate will go.

**7 — Both kinds, `UNIT` and `CONSOLIDATED`, and the consolidated case is not
optional.** A unit revision alone does not solve the problem this round was
authorised for: if the wrong figure reached the outside world inside a
*consolidated* report, correcting the unit leaves that report still pinned to the
old child version — correctly, by D6. Restating it needs a consolidated v2 too.

**A consolidated v2 starts with zero `consolidation_input` rows.** Never copy
v1's pins. Inheriting them would reproduce the silent-restatement defect this
round exists to avoid, in a new place. The existing manual refresh pins the
current approved children, and D65's readiness gate then applies unchanged.

**8 — The action requires `state = 'APPROVED'` **and** `is_current = TRUE`, on
the server and in the UI.**

`listSubmissions` deliberately returns historical versions and
`legalTransitionsForActor` never consults `is_current`
(`action-authorization.ts:20-49`). So without this, a superseded v1 stays
selectable and keeps offering "open a new version" forever, failing only when it
collides with a uniqueness constraint — a dead action that reports a database
error to a finance user. Fixture: v1 after v2 exists, both paths refused.

**9 — The SPA.** The action on a current approved submission for its owner, with
a confirmation that says plainly what happens: the approved version is kept, a
new one is opened. Plus the predecessor copy from scope item 4. Rule #10 — every
string through an i18n key.

**10 — Convert the hand-inserted fixtures — there are **two** sites, not one.**
`d65.consolidation.integration.test.ts` reaches a v2 state at **`:306-320`** and
again at **`:405-429`**; the second is the approval-versus-revision serialisation
fixture, it is transactional with a barrier, and it is the harder conversion. v1
of this brief cited only the first, which is this project's own set-versus-instance
scar. Convert **both**, and prove it with a source control: after the round,
neither site updates `is_current` nor inserts a successor row directly.

`UAT.md` records why the hand insertion weakens them: *"trạng thái đó chỉ đạt được bằng cách chèn tay trong test, vì không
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

- **v1's figures never change, measured on one named path.** Take literal cell
  witnesses from `SubmissionApplicationService.detail(v1).materialised` — the
  call the browser's own detail screen goes through — at **three** points: before
  the revision, after v2 is opened, and after v2 is approved carrying
  **different** numbers. All three identical. And assert the v2 witnesses at the
  third point are **genuinely different**, or the fixture passes because nothing
  changed anywhere.

  Banning `fact_current` is not enough — v1 of this brief banned it and left every
  other proxy open. The path above is the measurement; anything else is a stop.
- **Two current versions never exist, and the fixture must force the race.** A
  `Promise.all` of two opens does not: PostgreSQL may serialise them and the test
  stays green having proved nothing. Specify the claim as an atomic
  `UPDATE submission SET is_current = FALSE WHERE submission_id = … AND state = 'APPROVED' AND is_current = TRUE RETURNING …`
  — **zero returned rows is the clean conflict**. The fixture holds both callers
  at a two-participant barrier before that statement, the way
  `d65.consolidation.integration.test.ts:405-429` already does. Its watched-red
  negative removes the `state`/`is_current` predicate from the claim.
- **Chain continuity, asserted against literals.** The constraints do not enforce
  it: prove v2's `supersedes_id` is v1, `version_no` is exactly v1 + 1, and
  `tenant_id`, `tv_id`, `entity_id`, `period_id`, `scenario_id`, `kind` and
  **`hv_id`** all equal v1's.
- **`hv_id` survives a distinguishable decoy.** Seed a **newer active hierarchy
  version** whose edges differ, open v2, refresh, and prove the children pinned
  are v1's hierarchy's children. Without a differing decoy this fixture passes
  whichever hierarchy the code picked.
- **The copied cells are non-empty and distinguishable.** Copy from cells holding
  distinct literals with distinct `updated_by`, `updated_at` and adjustment
  `reason` values, assert each survived, then edit one on v2 and prove the
  metadata moved **on v2 only**. `F57_CELL_VALUES_COPIED = YES` over zero cells
  is vacuous.
- **A superseded version offers nothing.** v1 after v2 exists: the action absent
  in the payload and refused by the server.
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
F57_DATA_LAYER_OPS_ADDED      = <the one operation's name>   # more than one is a stop
F57_V1_FIGURES_UNCHANGED      = YES | NO
F57_MEASURED_VIA              = SubmissionApplicationService.detail().materialised
F57_V2_WITNESSES_DIFFER       = YES | NO  # or the fixture proves nothing
F57_CHAIN_CONTINUITY          = YES | NO  # supersedes_id, v1+1, tenant, full slot, kind, hv_id
F57_HV_ID_PRESERVED           = YES | NO
F57_HV_DECOY_DIFFERED         = YES | NO  # a newer active hierarchy with different edges
F57_SINGLE_CURRENT_VERSION    = YES | NO
F57_CONCURRENCY_BARRIER       = <how both callers were held>  # not Promise.all
F57_CONCURRENCY_NEGATIVE_RED  = YES | NO  # predicate removed, watched red
F57_SUPERSEDED_OFFERS_NOTHING = YES | NO  # v1 after v2 exists, payload and server
F57_EVENT_SHAPE               = NULL -> DRAFT
F57_PARENT_REFUSED            = YES | NO  # with a parent that can review
F57_CONSOLIDATED_V2_NO_PINS   = YES | NO
F57_D65_PINS_SURVIVE          = YES | NO
F57_GENERIC_ENDPOINT_REFUSES  = YES | NO
F57_REISSUE_SKIPS             = YES | NO
F57_D65_SITES_CONVERTED       = <both line references>  # :306-320 and :405-429
F57_D65_NO_DIRECT_WRITES      = YES | NO  # source control after conversion
F57_CELL_COPY_WITNESSES       = <how many cells, with which distinct literals>
F57_CELL_EDIT_ISOLATED        = YES | NO  # editing v2 moves metadata on v2 only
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
- Anything under `packages/db/` or `apps/api/src/data/` needs a change beyond the
  **single** operation authorised in scope item 3.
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
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name like 'pgboss%' group by client_addr;"
tools/agent/dispose.sh
```

The process check and the `pgboss` query run **before** `dispose.sh`, not after —
disposal removes the database the query needs. One `pgboss` client address is
correct; two means a stray process is eating your jobs.

## Deliverables

- The dedicated endpoint and its service path, one transaction.
- The SPA action and its confirmation, all strings through i18n.
- Every fixture in "What must not become possible", each one watched to fail
  against the code without the change where that is possible.
- `d65.consolidation.integration.test.ts` driving the product path at **both**
  manual sites, with the source control proving neither writes `is_current` or a
  successor row directly.
- `founder docs/UAT.md` updated — a round that changes what is on screen is not
  closed until it says so. The Step 8 sentence about new versions on reopening an
  approved submission was removed on 2026-09-01 **because the capability did not
  exist**; it does now, so restore it with what the product actually does.
- `founder docs/REPORT-F57.md` — the machine-readable block first, then the prose.
