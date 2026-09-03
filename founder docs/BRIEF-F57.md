# BRIEF-F57 — the new version that `0009` designed and nobody built

**Version 4.** Package: `apps/api`, `apps/web`, `packages/shared`.
Rules that bind: `AGENTS.md` #1, #5, **#6**, #10, D6, D7, D28, D65, R5, R6.

## Revision

This is **v4**, written against `86ea3a5` on local `main`. Two review rounds
returned `NO-GO`; both were verified on the source and both held, and v3 answered
them. **v4 carries the founder's answers to the two open decisions, given
2026-09-03.** Nothing is blocked; this brief is ready to implement. Last green CI is `8074eeb` (the F55
merge); the twelve commits since are documentation only and touch no product
source. This brief is the thirteenth, so it is one commit behind itself.

**Run `git rev-list --count origin/main..HEAD` yourself.** No count is written
here on purpose: I have now got that arithmetic wrong in three consecutive
briefs by carrying the previous one forward.

## Changed from v3

**v4** — both `FOUNDER` decisions answered and folded in: a revision **must**
record why, so `submissionTransitionMap` changes to `commentRequired: true` for
`APPROVED → DRAFT` · v2 **keeps v1's `due_at`**, and the actual revision date is
`created_at`, which is already in the contract and needs only a screen to show
it.

## Changed from v2

**v3** — the event goes back to `APPROVED → DRAFT` with a **rendering** change,
because `NULL → DRAFT` is already the issuance query's definition of an issuance
event · every statement in the authorised operation must be tenant-scoped, with a
foreign-tenant decoy · the v2 row is specified column by column instead of
partially · the concurrency proof holds both callers on a real row lock instead
of a JavaScript barrier · the measurement must run against the real assembly and
a deliberate break in it must redden the witness · the D65 conversion is proved
by breaking the product operation, not by grepping for raw SQL · an overall
verdict field · two `FOUNDER` decisions extracted rather than assumed.

## Changed from v1

**v2** — *(the event change here was itself wrong and v3 reverses it — see
above.)* The event on v2 becomes `NULL → DRAFT` rather than `APPROVED → DRAFT`,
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

**Every column of v2 is specified, because a constraint-valid row can still be
wrong.** The table is `submission_id, tenant_id, tv_id, entity_id, period_id,
scenario_id, state, locked_by, lock_expires_at, due_at, submitted_at,
snapshot_id, created_at, kind, version_no, supersedes_id, is_current, hv_id`
(`packages/db/src/schema.ts:240-259`). By category:

| | Columns |
|---|---|
| **Preserved from v1** | `tenant_id`, `tv_id`, `entity_id`, `period_id`, `scenario_id`, `kind`, `hv_id`, **`due_at`** |
| **Reset** | `snapshot_id` → NULL · `submitted_at` → NULL · `locked_by` → NULL · `lock_expires_at` → NULL. A revision inheriting v1's snapshot, submit time or a stale lock is a bug every current acceptance field would have missed |
| **Generated fresh** | `submission_id`, `created_at` |
| **Derived** | `state` = `DRAFT` · `version_no` = v1 + 1 · `supersedes_id` = v1 · `is_current` = TRUE |

**The deadline — answered by the founder, 2026-09-03: keep v1's `due_at`, and
show the actual revision date beside it.**

The original deadline is the fact of record and does not move because a report
was reopened. The consequence is deliberate and must not be "fixed": a revision
of a past period **reads as overdue** on the queue and detail screens, because it
is.

The actual revision date needs **no contract change** — it is v2's `created_at`,
already carried by `SubmissionSummary` (`submission.controller.ts:89`,
`packages/shared/src/submission.ts:228`). What is missing is a screen showing
both, so the reader is never left thinking a September revision missed a March
deadline through negligence. That is UI work and an i18n key, not a schema
change.

**`hv_id` is not part of the slot key and copying it is not optional.** The slot
key is `(tv_id, entity_id, period_id, scenario_id, kind, version_no)`; the only
constraint on `hv_id` is that a `CONSOLIDATED` row has one at all
(`0009:48-49`). But refresh pins children by joining
`entity_edge ON edge.hv_id = parent.hv_id` (`submission.repository.ts:1443-1450`),
so a v2 that picked up the *currently active* hierarchy instead of v1's would
restate a signed report **under a different organisation tree** — and every
acceptance field in v1 of this brief would still have been green.

**And the excluded case, named so it is not read as forbidden forever:**
correcting the *hierarchy itself* — restating a report because the org tree was
wrong — is a real and different need. F57 preserves the signed reporting
perimeter and does **not** serve it. That is a separate consolidation decision
and separate founder authorisation.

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

**Every statement in it carries `tenant_id`** — rule #2 and `apps/api/AGENTS.md`:
the claim, the successor insert's source, the cell-copy source and the event
write. The claim SQL specified later in this brief omitted it in v2 and that was
a boundary violation in a brief, which is worse than one in code because it is
copied. Prove it with a **foreign-tenant decoy holding distinguishable data** at
the same coordinates — the decoy must be something the system could legitimately
hold, or it proves nothing.

**4 — Copy `submission_cell_value` from v1 to v2, preserving `updated_by` and
`updated_at`.** A revision starts from what was signed, not from an empty form —
six months of columns retyped by hand is not a feature. Preserve the original
`updated_by`/`updated_at` rather than stamping the person who opened the
revision: they did not type those numbers, and saying they did is a false
provenance record in a system whose point is provenance.

**5 — The event goes on v2 as `from_state = 'APPROVED'`, `to_state = 'DRAFT'`,
and the SPA renders it specially.**

This is the third shape specified for this event and the reasoning matters more
than the answer, because both simpler ones are wrong and someone will propose
them again.

- **`APPROVED → DRAFT` rendered normally (v1 of this brief) is false on screen.**
  The SPA renders history literally at `SubmissionDetail.tsx:528-534`, so v2's
  history would read *"Đã phê duyệt → Bản nháp"* on a version that was never
  approved.
- **`NULL → DRAFT` (v2 of this brief) is worse.** `getPeriods` defines an
  issuance event as exactly `event.from_state IS NULL AND event.to_state =
  'DRAFT'` over `is_current` submissions, takes `MIN(event.at) AS issued_at` and
  **orders the period list by it** (`issuance.repository.ts:131-140`). A revision
  opened in September would become its period's issuance time and reorder the
  period picker. Changing that query is a second danger-zone operation and is out
  of scope.

So the row keeps `from_state = 'APPROVED'` — which is true of where the revision
came from — and **the presentation changes instead**: when the event's submission
has `supersedesId !== null`, render a dedicated line naming it, "Mở phiên bản 2
từ phiên bản 1 đã phê duyệt" or equivalent, through an i18n key. `supersedesId`
is already in the detail payload (`submission.controller.ts:85`).

The lesson under this, and it applies to the round too: **the first fix changed
the data to solve a presentation problem.** When a stored value reads wrong on
screen, check whether the screen or the value is the thing that is wrong.

**5b — A revision must record why. Answered by the founder, 2026-09-03.**

`supersedes_id`, actor and timestamp record *from which version, by whom, when*.
They do not record **why a signed figure was reopened**, which is the question an
auditor asks first. `submission_event.comment` exists already, so recording one
needs no migration — but `submissionTransitionMap` declares this transition
`commentRequired: false` (`packages/shared/src/submission.ts:79`), and making the
endpoint stricter than the shared contract would put the two out of step.

**The founder authorised requiring it.** So `submissionTransitionMap` changes to
`commentRequired: true` for `APPROVED → DRAFT` — the contract and the behaviour
move together, and no endpoint is quietly stricter than the map. That map is
`AGENTS.md` **Ask first** and this is the authorisation for that one line; any
*other* change to it is still a stop.

The reason is persisted as the event's `comment`, shown in the history table, and
shown in the revision line from scope item 5. Fixture: an empty or
whitespace-only reason is refused, and the refusal is a domain error the SPA can
render — not a constraint violation.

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
scar. Convert **both**. A source control — grepping that neither site writes
`is_current` or a successor row — is **not** sufficient: the same raw SQL moved
into a helper passes it while the tests still bypass the endpoint. **Break the
product revision operation so it throws, and watch both converted fixtures
fail.** Report it as `F57_D65_PRODUCT_PATH_NEGATIVE_RED`.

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

  **Naming the method is not enough either.** A fixture can instantiate
  `SubmissionApplicationService` over a fake repository and file store and still
  print the required `F57_MEASURED_VIA`. The witness must run against the **real
  assembly**: the real PostgreSQL repository factory, a really published
  workbook, the real calc engine — no mocked resolver, repository or file store.
  **Prove it**: break the real detail assembly on purpose and watch the witness
  fixture redden. A test that verifies the pieces is not a test of the assembly.
- **Two current versions never exist, and the fixture must force the race.** A
  `Promise.all` of two opens does not: PostgreSQL may serialise them and the test
  stays green having proved nothing. Specify the claim as an atomic
  `UPDATE submission SET is_current = FALSE WHERE submission_id = … AND state = 'APPROVED' AND is_current = TRUE RETURNING …`
  — with `tenant_id` in the predicate, and **zero returned rows is the clean
  conflict**.

  **A JavaScript barrier before two endpoint calls does not force the race** —
  releasing two promises does not prove either database session reached the
  claim, and the D65 fixture's barrier pauses *inside hand-written SQL*, at a
  point no production path exposes. Instead: an external test transaction takes a
  row lock on v1, both real product requests start and are observed **blocked on
  the claim**, then the lock is released. Exactly one request succeeds and the
  other returns a domain `CONFLICT`.

  The watched-red negative removes the `state`/`is_current` predicate — and it
  must fail **for the right reason**: the loser reaching a uniqueness violation
  or an internal error instead of the intended zero-row conflict branch. A red
  that comes from the database constraint proves the constraint works, not that
  the claim does.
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
- **A superseded version offers nothing, by every route.** v1 after v2 exists:
  the action absent from the detail payload **and** refused by the dedicated
  endpoint. Enumerate the server entry points that could reach the operation and
  prove each refuses — hiding the button while another route still accepts it is
  the defect, not the fix.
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
F57_VERDICT                   = PASS | FAIL | INCOMPLETE
                              # PASS requires every mandatory field below,
                              # full test suites, and the browser walk.

F57_MIGRATION_ADDED           = NO        # anything else is a stop
F57_DATA_LAYER_OPS_ADDED      = <the one operation's name>   # more than one is a stop
F57_TENANT_PREDICATES         = <the four statements, each confirmed scoped>
F57_FOREIGN_TENANT_DECOY_RED  = YES | NO  # decoy with distinguishable data at the same coordinates

F57_V2_ROW_SHAPE              = YES | NO  # every column, by the categories in "The shape"
F57_CHAIN_CONTINUITY          = YES | NO  # supersedes_id, v1+1, tenant, full slot, kind, hv_id
F57_DUE_AT_PRESERVED          = YES | NO  # v2.due_at equals v1.due_at, literally
F57_HV_ID_PRESERVED           = YES | NO
F57_HV_DECOY_DIFFERED         = YES | NO  # newer active hierarchy, different edges, proved rejected

F57_V1_FIGURES_UNCHANGED      = YES | NO
F57_MEASURED_VIA              = SubmissionApplicationService.detail().materialised
F57_REAL_ASSEMBLY             = YES | NO  # real repository factory, published workbook, real engine
F57_ASSEMBLY_BREAK_RED        = YES | NO  # deliberate break reddens the witness
F57_V2_WITNESSES_DIFFER       = YES | NO  # at the same coordinates

F57_SINGLE_CURRENT_VERSION    = YES | NO
F57_CONCURRENCY_HELD_BY       = <the row lock used; a JS barrier is not one>
F57_CONCURRENCY_LOSER_CODE    = <the domain error the losing caller received>
F57_CONCURRENCY_NEGATIVE_RED  = YES | NO  # predicate removed; say which path the loser took

F57_SUPERSEDED_OFFERS_NOTHING = YES | NO  # payload and every server entry point
F57_SERVER_ENTRIES_ENUMERATED = <the routes you checked>
F57_EVENT_SHAPE               = APPROVED -> DRAFT, rendered as a revision line
F57_REVISION_REASON_RECORDED  = YES | NO  # mandatory; empty and whitespace-only refused
F57_REVISION_DATE_VISIBLE     = YES | NO  # v2.created_at on screen beside the inherited deadline
F57_PARENT_REFUSED            = YES | NO  # with a parent that can review that submission

F57_CONSOLIDATED_V2_NO_PINS   = YES | NO
F57_CONSOLIDATED_V2_REFRESH   = READY | NOT_READY | NOT_RUN
F57_D65_PINS_SURVIVE          = YES | NO
F57_GENERIC_ENDPOINT_REFUSES  = YES | NO
F57_REISSUE_SKIPS             = YES | NO  # ALREADY_ISSUED, with row counts unchanged

F57_D65_SITES_CONVERTED       = <both line references>
F57_D65_PRODUCT_PATH_NEGATIVE_RED = YES | NO  # product op broken, both fixtures red

F57_CELL_COPY_WITNESSES       = <how many cells, which distinct literals and reasons>
F57_CELL_EDIT_ISOLATED        = YES | NO  # editing v2 moves metadata on v2 only

F57_UAT_UPDATED               = YES | NO
F57_BROWSER_WALK              = PASS | FAIL | NOT_RUN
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
  constraint this brief did not find — `0006_submission_workflow.sql:63` declares
  it a nullable `TEXT` with no check, so verify before relying on it.
- Any change to `submissionTransitionMap` beyond `commentRequired: true` on the
  single `APPROVED → DRAFT` row.
- The consolidated case needs re-pinning logic that does not already exist.

A correct stop is the protocol working and the cost is mine. For ordinary
ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Two commits, one worktree

This round carries a contract change, one danger-zone repository operation, a
service and controller, the consolidated case, SPA work, `UAT.md`, both D65
conversions and about a dozen fixtures. That is too much for one undifferentiated
pass, but the halves are one user-visible capability and splitting them across
rounds would ship a server feature nobody can reach.

So: two commits in your own worktree.

1. Contract, the repository operation, service and controller, API and D65
   fixtures.
2. SPA, i18n, `UAT.md`, the browser walk.

**If you are running out of room, hand back after commit 1** rather than
half-delivering commit 2, and say so.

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
