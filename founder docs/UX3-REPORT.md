# UX3 report — December demo period and processing vocabulary

Measured and verified on 2026-08-18 from the isolated UX3 worktree. The
shipping demo was built with Node `v22.18.0` inside the API image. The host is
macOS ARM64; the host pnpm commands reported Node `v24.15.0`, so those commands
emit the repository's existing engine warning.

## Part A — second issued period

The seed already contained the monthly period `2026-12`. I changed the two
demo paths to issue both `2026-03` and `2026-12` through the real issuance API:

- `tools/demo-up.sh` now performs four issuance requests and validates 20 rows:
  two templates × two periods × four UNIT rows plus one CONSOLIDATED row.
- `tools/demo-reset.sh` performs the same four requests and emits both periods
  and the row-level period identity in `demo_reset_complete`.
- `tools/demo-preflight.mjs` and its fixture now require both period codes and
  all 20 DRAFT rows.
- The controlled opening loader writes four INPUT opening facts for each
  period. December's B4 reads November's closing balance, so the seed now
  carries the matching November closing components. This is seed data only; no
  migration or schema change was made.

The real `demo-up.sh` path passed migrations through `0023`, seed, publish,
eight opening facts, four issuance calls, and the image-side preflight. The
real `pnpm demo:reset` path also passed with `issued: 20` and `skipped: 0`.
The API response for December contained 31 calendar rows, from
`2026-12-01` through `2026-12-31`.

The actual issued deadline for every December row was
**2026-12-08 11:00:00 UTC**. It is therefore a future, non-overdue witness on
2026-08-18, and it stops being a non-overdue witness in **December 2026**.
The parent progress response reported `DRAFT: 10` and overdue count `0`.
Both March and December opening/carry rows reconciled to zero in the
real-PostgreSQL integration test.

Rules: D29 for the Vietnamese demo notes and labels, D30 for calendar-backed
deadline arithmetic, R5/D16 for the controlled server-side data path, and
rule #1 for INSERT-only facts.

## Part B — one meaning for “Đang xử lý”

`stages.processing`, the progress-board next step, and the processing notice
now use `Đang tính toán`. `Đang xử lý` remains the UNDER_REVIEW badge. The
vocabulary guard enumerates submission states from `@tide/shared` and rejects a
stage label equal to another state's badge.

## Part C — UNIT_C display name

The seed now gives UNIT_C the display name `Phạm Thị Dung`. The database seed
test and the administration integration test assert the visible value. No
migration, table, or column was added.

## Part D — processing tile

The progress board derives its state set from `submissionStates`. It omits the
PROCESSING tile only when its count is zero; a nonzero processing count keeps
the tile and the detail row visible. The rule is documented beside the helper:
PROCESSING is never a routine choice, but a submission sitting there is never
hidden.

The App fixture now renders one PROCESSING row and asserts the
`Đang tính toán` tile. The focused helper guard also covers the empty and
occupied cases.

## Part E — export copy

The shared unpinned export hint now says:
`Hồ sơ chưa có số liệu được chốt nên chưa xuất được tệp.` It no longer calls a
PROCESSING submission a draft.

## Watched-red evidence

Each new guard was deliberately broken and restored:

1. Vocabulary: restoring `stages.processing = Đang xử lý` failed with
   `state: PROCESSING, stage: Đang xử lý, otherState: UNDER_REVIEW`.
2. Progress board: returning every state failed because the zero summary still
   contained `PROCESSING`.
3. Demo preflight: reducing the expected period set to March failed the
   `the exact clean demo end state must pass` assertion.
4. Opening balance: loading only March failed with `expected ... length of 8
   but got 4`.
5. Seed display name: giving UNIT_C UNIT_B's name failed with expected
   `Phạm Thị Dung` and received `Lê Văn Cường`.
6. Export copy: restoring the draft-only sentence failed because the processing
   fixture could not find the shared unpinned sentence and the rendered DOM
   showed the stale draft wording.

An existing administration assertion also went red during the full suite when
it still expected UNIT_C's old NULL value; it was updated to the seeded name.

## Gates

- `pnpm lint` — PASS.
- `pnpm typecheck` — PASS.
- `pnpm test` — PASS: calc-engine 57, db 76, grid 23, API 239, web 102; demo
  preflight and demo-up fixtures PASS.
- `pnpm migration-check` — PASS: 23 migrations, the existing single
  `0001_init/A3` exemption.
- `pnpm licence-check` — PASS: 301 production packages and SPDX fixtures.
- `pnpm dep-check` — PASS.
- `pnpm container-licences` — PASS.

## Could not do

- The manual browser witness at 1440×900 could not be completed: the local
  browser reached Keycloak's sign-in form, and action-time confirmation to
  transmit the demo password was not provided. The API and real ingress
  measurements above are not a substitute for that human-visible browser
  check.
- The normative root `AGENTS.md` was left unchanged. Its demo paragraph still
  describes the former ten-row contract; the current two-period contract and
  December expiry are recorded in `founder docs/UAT.md` instead. The root
  rulebook edit was rejected as a project-wide normative change.
- No screenshots were produced because the authenticated browser surface was
  not available.

No migration, dependency, queue, state-machine, calc-engine, consolidation,
fact-write, or API product path was changed.
