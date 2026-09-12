Act as this project's **CTO/orchestrator** for one round: review the M4b handback,
verify it by running and breaking it, fix small defects inline, and merge to local
`main`. Claude normally holds this role; it is unavailable, so the founder has
handed it to you. Report to the founder in Vietnamese; everything written into the
repository stays English.

## Read first, in this order

1. `AGENTS.md` — the normative rules. Precedence: `AGENTS.md` >
   `founder docs/ENGINEERING-DECISIONS.md` > `founder docs/ROADMAP.md` > chat.
2. `CLAUDE.md`, sections **Reviewing a handback**, **The round protocol**, and
   **Parallel work** — that is the job description for this round, scars included.
3. `founder docs/BRIEF-M4b.md` **version 3** — the specification the work was
   measured against, and `founder docs/PROMPT-M4b-IMPLEMENT.md`.
4. `D43` and `D71` in `founder docs/ENGINEERING-DECISIONS.md`.
5. The handback: `/Users/zik/TIDE-m4b-objective-projection/founder docs/REPORT-M4B.md`.

## The subject

- Worktree `/Users/zik/TIDE-m4b-objective-projection`, branch
  `feature/m4b-objective-projection`, tip `ea8e4fb`, eight commits, clean.
- Primary checkout `/Users/zik/TIDE`, `main` at `b54a81d`, clean, **18 commits
  unpushed**. The report's `M4B_UNPUSHED=26` counts its own eight on top.
- The report says `M4B_OUTCOME=BLOCKED` for exactly one reason:
  `M4B_RED_REVISION=NOT_RUN`. Everything else is claimed green or red as required.
- A report is a claim. **Verify by running, never by reading.**

## Hard limits — these are not yours to relax

- **Never `git push`.** Only the founder pushes; that is what starts CI. You may
  commit, and you may merge to **local** `main`.
- **Never stop or remove the `ptsc-postgres` container on 5432**, or any
  `supabase_*` container. They belong to another project. Start this round's
  database from the worktree with
  `POSTGRES_HOST_PORT=15432 docker compose up -d postgres` and export
  `DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide` in **every**
  shell; stop it with `docker compose stop postgres` when you are done, never
  `down -v` in the primary checkout — that volume is the development database.
- `eval "$(fnm env)" && fnm use 22.18.0` in every shell; `node -v` must print
  `v22.18.0`.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.
- Never commit anything from `Báo cáo mẫu Ban TCKT/` or any `.xls*` file, and never
  put a real entity, project, customer or sheet name under `packages/` or `apps/`.
- **Never loosen a pre-committed threshold.** The statement budget is
  `1 row == 100 rows` and `<= 12`; the report says 12 and 12, which is exactly at
  the ceiling — check it is honest, do not raise it.
- Do not edit `REPORT-M4B.md`. It is the round's record.

## Step 1 — run the suites yourself

In the worktree, with the database up and Node pinned:

```bash
pnpm lint && pnpm typecheck
pnpm -F @tide/db test
pnpm -F api test
pnpm -F web test
pnpm migration-check
```

Baselines before this round, measured on `06d9dd8`: **db 5 files / 105 tests**,
**api 83 / 420**, **web 21 / 130**. The report claims **db 6 / 114**,
**api 85 / 437**, **web 21 / 130**. A number below a baseline is a deleted test.
`git diff --stat main..HEAD` must show no migration added (the brief forbids one).

## Step 2 — run the missing watched-red, `M4B_RED_REVISION`

The implementer's safety gate refused to delete the revision guard temporarily, so
the leg is unproven. **It needs no deletion.** The Task 6 test
(`apps/api/test/objective-register-projection.integration.test.ts:816`) was written
at `01fc201`, one commit **before** the guard commit `cb430c3`, which touched only
`apps/api/src/submission/commit.service.ts` (+15 lines). So, in the worktree:

```bash
git checkout 01fc201 -- apps/api/src/submission/commit.service.ts
pnpm -F api exec vitest run test/objective-register-projection.integration.test.ts -t revision
git checkout HEAD -- apps/api/src/submission/commit.service.ts
```

The middle command must **fail** — a revision of an approved register opens. Paste
the failure. Then restore and confirm it passes again. If it passes with the guard
absent, the test is not testing the guard, and that is a defect, not a formality.

## Step 3 — re-verify the claims that matter most, the same way

The round pasted eighteen reds. Re-run at least these four yourself, by checking out
the pre-fix source and restoring it, and say in your report which you reproduced:

- `M4B_RED_ROLLBACK` and `M4B_RED_ROLLBACK_ORDER` — the projection must be inside the
  approval transaction and before `insertApproval` (`commit.service.ts:1334`).
- `M4B_RED_CONCURRENT_CONFLICT` — with the advisory lock removed the contender must
  be **observed waiting** and must then raise `23505`, not the named refusal.
- `M4B_RED_WRONG_TENANT_MEMBER` — the two-layer decoy; confirm the report's claim
  that each single removal is caught by the other layer.
- `M4B_RED_CONCURRENT_INTERN` — a barrier that never observes a wait proves nothing.

## Step 4 — break it on purpose; the review's own control is the deliverable

Ask of every new fixture: *what wrong answer would this still accept?* Then make the
code give that answer and watch. Specific places to attack in this round:

- **The statement budget lands exactly on the ceiling (12/12).** Check the counting
  plugin is on the same Kysely handle the projection executes on, that the 100-row
  leg really holds 100 distinct `(code, measure)` pairs the submit validator would
  accept, and that no work was moved onto another connection to fit the number.
- **The decoys.** The `SHARED` code must sit in both level columns of one row; the
  tenant decoys must be rows this tenant lacks and another tenant has. Add a row and
  see whether the assertions are exact rows or counts.
- **The tuple signature.** `packages/db/src/tuple-signature.ts` is the identity of
  every future tuple (D43). Read it line by line: lower-casing, pair sorting,
  duplicate-dimension refusal including case variants, non-UUID refusal, arity and
  the empty signature.
- **`ON CONFLICT` shapes.** `DO NOTHING` only. A `DO UPDATE` anywhere would update an
  existing `dim_tuple`, `dim_tuple_member` or `dimension_member` row, which the brief
  forbids and rule #6 cares about.
- **The column shift.** `OBJ_OWNER` moved every later column one letter right. Check
  no test addresses a register cell by a letter that now points at a different
  indicator while still passing.
- **The Vietnamese messages.** Render them; a placeholder that never receives its
  parameter prints `{{measure}}` to a unit.
- **The seed.** `packages/db/src/seed.ts` — new UUIDs in unused ranges, no repeat.

## Step 5 — danger zones, line by line

`packages/db/`, `apps/api/src/data/`, the approve path, and `revise()` are danger
zones (`AGENTS.md`). The diff is large there: `submission.repository.ts` +382,
`commit.service.ts` +169, `schema.ts` +47, `seed.ts` +56. Read every line of those.
Rule #2 (a tenant predicate on every statement) and rule #1 (`fact_value` is
INSERT-only) are what to read for. An implementing agent reports a danger-zone defect
rather than fixing it; **you are the reviewer, so you fix small defects inline** and
say so in the merge message.

## Step 6 — the verdict

This is handback **one**. The protocol allows one more round-trip; the third fix is
the reviewer's, made inline under your own commit.

- If what you find is small — a fixture that accepts a wrong answer, a missing
  assertion, a message — **fix it in the worktree, commit it under your own message,
  and merge.**
- If it is large — the projection writes something the brief forbids, a danger-zone
  defect, a guard that cannot see the thing it guards — **do not fix it silently.**
  Write the second-round brief (`founder docs/BRIEF-M4b-R2.md`, English, same shape
  as `BRIEF-M4b.md`) plus its implement prompt, and hand it back to the founder for
  terra. Say plainly that you stopped, and why.

Merging, when it holds:

```bash
cd /Users/zik/TIDE
git merge --no-ff feature/m4b-objective-projection      # message below
tools/agent/worktree.sh done m4b-objective-projection
docker builder prune -f
```

The merge message says: what landed, what you fixed inline and why, which
watched-reds **you** reproduced, and what remains unproven (the browser walk, and
anything CI alone can prove — the founder pushes, CI runs after that, and the round
is not closed until it is read).

## Step 7 — the round is not closed until `UAT.md` says so

`founder docs/UAT.md` is the founder's test script and it has been five rounds out of
date before. This round changes two things a tester sees:

1. the register's ninth column, *"Ban đầu mối"*, and every later column one letter
   right;
2. a parent approver asking to revise an approved register now gets
   *"Chưa hỗ trợ mở phiên bản mới cho hồ sơ đăng ký mục tiêu."*

Update the register walk section accordingly, and note that after a final approval
the unit's rows exist in the `objective` collection — the projection is invisible on
screen, so give the tester the SQL to see it.

## Already known, do not re-report as new

- `REGISTRATION_ROW_INCOMPLETE` names indicator codes (`OBJ_OWNER`) in its `missing`
  parameter instead of Vietnamese labels — reported, not fixed.
- `GridWorkspace`'s `periodHeaderLabels` throws on a YEAR period code — reported.
- Whether a `CONSOLIDATED` register dossier should be issued at all is an open
  founder decision.
- `tools/agent/stray-processes.sh` counts the pipeline it is invoked through; run it
  with no pipe.
- Nobody has yet walked the register form in a browser. If you can run
  `./tools/demo-up.sh` without disturbing 5432's owner, do it and look; if not, say
  the walk is still owed.

## Report back to the founder

In Vietnamese, short: the verdict, what you ran (not what you read), which reds you
reproduced yourself, the defects you found and what you did with each, what is still
unproven, the merge commit, and the unpushed count — `git rev-list --count
origin/main..HEAD` — so he knows what his push will carry.
