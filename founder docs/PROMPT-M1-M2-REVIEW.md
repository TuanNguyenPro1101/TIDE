Review two briefs before they are handed to an implementer:
`founder docs/BRIEF-M1.md` and `founder docs/BRIEF-M2.md`, both **version 1**,
written against `a2ff145` on local `main`.

Model: **sol**. This is a **brief review**, not an implementation round. Write no
code, create no worktree, change no file. Read the source, and report.

Read first: `AGENTS.md`, `packages/db/AGENTS.md`, `apps/api/AGENTS.md`, and
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` — the design both briefs
implement. Both rounds touch **danger zones** (`packages/db/`, the
freeze-on-approve path), so a bad brief here is more expensive than usual.

## Why this review exists

These are the first two rounds of a six-round workstream for a **new pilot
business process**, so almost nothing above them is settled by precedent. The
briefs were written by the orchestrator and checked once by the orchestrator.
This project's record is that a third self-reading finds nothing the first two
missed, and that two review rounds once found eight checkable faults in one
brief after three readings.

## What to check, in this order

**1 — Does every claim about the source survive opening the file?** The briefs
cite specific lines and assert what they do. Each is a claim, not a fact:

- `binding.service.ts:862` — that an unbound cell is `locked: true`
- `commit.service.ts:191-200` — that `numericValue` throws for non-numbers
- `commit.service.ts:342` / `:416` — the loop bounds M1 Task 3 edits
- `commit.service.ts:206` — where `assertMinimumCashComment` begins
- `binding.service.ts:47-52` — `NUMBER_FORMATS` and its `Record<…>` type
- `apps/api/src/binding/types.ts:138` and `:157` — the two `valueType` unions
- `0004_record_store.sql:30-43` — `collection_field`'s `data_type`/`dimension_id`
  CHECK, cited as the precedent `indicator.dimension_id` copies
- `0004_record_store.sql:101-102` — that `record`'s only indexes are non-unique
- `binding.repository.ts:909-918` — that `AGG` is a `SUM` over many records
- `0006_submission_workflow.sql:52-53` — `submission_cell_value`'s value types
- `0025` — that `rendered_hash` covers rendered **cells**, not facts
- `0013_agg_method_first.sql` — cited as the DROP/ADD CHECK precedent
- `packages/shared/src/submission.ts:16-34` — `submissionFailureCodes`

**2 — Is any acceptance a proxy for the thing it claims?** For each fixture in
both briefs, answer in one line: *what wrong answer would this still accept?*
Say so if a control is missing. M2's case 2 and M1 Task 3's second half are the
two the orchestrator believes are load-bearing; check whether they are, and
whether anything else needs the same treatment.

**3 — Does M1 Task 3's edit change behaviour outside its scope?** The loop it
edits runs for every binding of every submission at approval. Name any existing
behaviour the `continue` alters, not just the files it touches.

**4 — Does either brief contradict itself, `AGENTS.md`, or the spec?** In
particular: M1 claims no grant line is needed because `0008` already granted
`indicator` and `record` — verify both, against `0008` and against the
grant-completeness test.

**5 — Is the out-of-scope list wrong about its own requirement?** For each item
on both out-of-scope lists, walk the brief's requirements to the file that must
change and check the list does not forbid it. This orchestrator has shipped that
exact fault twice.

**6 — Anything the briefs specify that the environment cannot reach.** M1 and M2
both need PostgreSQL on 5432. Say if anything else in them needs a socket, a
port, a credential, a built image, or git history.

## What a finding looks like

Each one: the claim, the file and line you opened, what it actually says, and
what it costs if the round runs on the brief as written. Rank them
**blocker / advisory**. A blocker is something that would make the round wrong
or make it stop.

If a brief is right about something you expected to be wrong, say that too — it
is worth as much as a finding.

## Budget

**Max two review rounds** across both briefs. After the second, the orchestrator
fixes inline and ships. Do not hold a brief for a third pass.
