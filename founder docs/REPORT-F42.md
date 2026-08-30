F42_C_PIN_DETERMINED_ANSWER=YES
F42_C_SNAPSHOT_ARM_COVERED=YES
F42_C_EQUALITY=PASS
F42_U_WATERMARK_DETERMINED_ANSWER=YES
F42_U_EQUALITY=PASS
F42_VOID_SEMANTICS=PASS
F42_BRANCH_EXERCISED=YES
F42_VERDICT=B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS
F42_CONTROLS=C1_PIN:PASS,C2_SNAPSHOT_ARM:PASS,C3_WATERMARK:PASS,C4_EXISTS_C:PASS,C4_TIE_C:PASS,C4_EXISTS_U:PASS,C4_TIE_U:PASS,C5_INPUT_IDENTITY:PASS
F42_MAIN_SQL_SHA256=659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c
F42_B2_SQL_SHA256=e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501
F42_TAG_POC_DEMO_1=e3756574ddad3b60aeb9e9fdf8f523762dfe2a36
F42_TAG_POC_DEMO_2=84caf1c5f6193b11318b71977bfb87053bbf2e17
F42_PRODUCT_DIFF_2D7F550_HEAD=EMPTY_AT_START
F42_PRODUCT_SOURCE_CHANGED=NO
F42_SHARED_SUPPORT_CHANGED=NO
F42_TIMING_GATE=NONE
F42_NODE=v22.18.0
F42_POSTGRES=127.0.0.1:15432
F42_LINT=PASS
F42_TYPECHECK=PASS
F42_API_TEST=PASS_54_FILES_287_TESTS

# F42 report — pinned and consolidated resolver equality

## Conditions

The brief was internally consistent as Version 3: its header, Revision section,
“Changed from v1” and “Changed from v2” all identify the same version. This was
checked inside the document; commit subjects were not used for that identity
check. At the start, `git diff 2d7f550..HEAD -- apps packages deploy` was empty.
The annotated tags were checked by dereferencing them with `^{}` and matched the
brief: `poc-demo-1` is `e3756574ddad3b60aeb9e9fdf8f523762dfe2a36`, and
`poc-demo-2` is `84caf1c5f6193b11318b71977bfb87053bbf2e17`.

The run used Node `22.18.0` and only the worktree Compose PostgreSQL at
`127.0.0.1:15432`. The founder stack was not stopped. The B2 implementation is
measurement-local in `apps/api/test/measurements/resolve-bindings.f42.ts`:
the product `SubmissionApplicationService.detail()` was given a decorated
repository factory, and no product source, shared measurement support, or
danger-zone file was edited. The B2 SQL is the fixed F40 recipe: the coarse fact
join is replaced by the `LATERAL`/`DISTINCT ON` newest-row selection, retaining
the existing ordinal and void semantics.

## Fixture construction and branch evidence

### Fixture C — consolidated resolution over pinned children

The fixture has 18 entities, 17 direct hierarchy edges, 66 periods, and period
`2026-03` with ancestor period `2025-Q1`. Product issuance created all 18 unit
submissions and the consolidated parent as `DRAFT`. The 17 child submissions
were approved through the application service, which created their snapshots;
the existing parent was then refreshed through
`refreshConsolidationInputs`. The receipt records `eligibleCount=17`,
`approvedCount=17`, `pinnedCount=17`, and the exact child submission and snapshot
sets. No `consolidation_input` or `derivation_snapshot` row was written by hand.

The measured parent stayed `DRAFT`, had a real `consolidatedSubmissionId`, and
had `snapshotIdInResolverInput=null`; its pinned-child inputs are the mechanism
that exercises the snapshot half of the resolver. Seven ancestor-period facts
were inserted and no fact was inserted at the requested period. The pin witness
returned the exact target as `#N/A` with currency `VND`; the snapshot-only target
also returned exact `#N/A`/`VND`; both void targets were empty. The corresponding
branch evidence is in `founder docs/F42-results/fixture-C.json`.

### Fixture U — approved unit, watermark only

The fixture has the same 18-entity, 17-edge, 66-period shape. Product approval
created the `UNIT_A` snapshot. The measured submission was `APPROVED`, carried
the snapshot watermark, and carried neither a consolidated submission id nor a
snapshot id in the resolver input. Six ancestor-period facts were inserted and
none at the requested period. The exact watermark target returned `#N/A`/`VND`,
and both void targets were empty. Its branch evidence is in
`founder docs/F42-results/fixture-U.json`.

The generated summary explicitly records `branchExercised=true` for both
fixtures. Equality is therefore not being reported over an unexecuted branch.

## Equality witnesses

The comparison is the shared canonical mapper over resolver FACT and PERIOD
rows, with a SHA-256 witness, followed by the detail materialisation witness.
The same application input was recorded on both sides of each pair.

| Fixture | Input witness SHA | Main rows SHA | B2 rows SHA | Main detail SHA | B2 detail SHA | Equality |
|---|---|---|---|---|---|---|
| C | `3fbc660a8a6c4909a6c0d99852c61a7b085c8151be6e214e9e3634460f00235c` | `d357c8cd1aa78b7ead799b62702603248d67d0490a03bcd8809c27fda555469b` | `d357c8cd1aa78b7ead799b62702603248d67d0490a03bcd8809c27fda555469b` | `3025e52ae3ca25bb78abc63106cac9fd537fd473a77da7b0e44ef6c74c999ba8` | `3025e52ae3ca25bb78abc63106cac9fd537fd473a77da7b0e44ef6c74c999ba8` | PASS |
| U | `02cd079992ba297a56d7d76ffb6ddd579f3b21b6e3d03a9a841181291083e1f3` | `5dbca263c238c46cc86a48c644bd14c76df11b23196d1b4898ada36766942ea8` | `5dbca263c238c46cc86a48c644bd14c76df11b23196d1b4898ada36766942ea8` | `17dc9b2f0a084f93478abd3ec996076339d345ef48aa435c3876fff0fba4d598` | `17dc9b2f0a084f93478abd3ec996076339d345ef48aa435c3876fff0fba4d598` | PASS |

Both sides used the required main SQL hash
`659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c` and B2
SQL hash
`e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501`.

## Controls — watched red, then restored

All controls below are `PASS` only because the deliberate break changed the
specified exact target and the original B2 behavior was then restored. The
complete raw receipts are in `founder docs/F42-results/summary.json`.

| Control | Watched red case | Restored case |
|---|---|---|
| C1 pin | Fixture C pin target changed from exact `#N/A`/`VND` to empty when `consolidatedSubmissionId` was removed. | Exact pinned target returned `#N/A`/`VND`; B2 SQL hash and executed input witness were restored. |
| C2 snapshot arm | Fixture C snapshot-only target changed from exact `#N/A`/`VND` to empty when only the coarse snapshot arm was removed; the red SQL hash was `c2ff47fec86ea38ead98c537598070a92cf369e5358a75d5d2cdbd5b55d61deb`. | Exact snapshot-only target returned `#N/A`/`VND` with the B2 SQL hash restored. |
| C3 watermark | Fixture U watermark target changed from exact `#N/A`/`VND` to empty after moving the read watermark two hours past the later fact. | The original snapshot watermark returned exact `#N/A`/`VND`. |
| C4 exists | On both C and U, `voidNewest` changed from empty to exact `#N/A`/`VND` under the deliberate `EXISTS(non-void)` candidate; red SQL hash was `3f55b7ac65c161b0ca93632716bc185bdd5c356803529012ca998e876817439e`. | Both `voidNewest` targets returned empty with B2 restored. |
| C4 reversed tie | On both C and U, `voidTie` changed from empty to exact `#N/A`/`VND` when the tie-break was reversed to `fact_id ASC`; red SQL hash was `82dcc951225eb4589ed43e003f351c73d7bd73531c2eb31489e37afe79503f8f`. | Both `voidTie` targets returned empty with B2 restored. |
| C5 input identity | A deliberately altered expected application input witness was refused with `F42 resolver input mismatch`. | The correct input witness was accepted and the pinned target returned exact `#N/A`/`VND`. |

## Verdict and limits

`B2_EQUIVALENT_ON_TESTED_PINNED_INPUTS` is the measured result. It is resolver
row/detail equality on these two exercised inputs only. It is not approval-path
proof, not a write-path proof, and not a general implementation guarantee.

What this round could not do, by scope: it did not implement B2 in
`binding.repository.ts`; it did not test a third template, x86_64, the plan
flip, or submit-path concurrency; and it did not prove downstream approval or
write behavior. The decorator covers the read repository used by `detail()`;
the approval transaction repository remains outside this measurement. There
was no timing gate in F42, so no timing number is reported.

## Required validation and cleanup

After the measurement edit, the exact required commands passed:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm -F api test` with `DATABASE_URL` set to the worktree PostgreSQL at `127.0.0.1:15432` — 54 files, 287 tests

Before disposal, the API-process check returned no stray process and the
pg-boss query returned zero rows. `tools/agent/dispose.sh` was then run from
this worktree; it disposed the `tide-f42-pinned-equality` Compose project,
volume and network and removed zero untagged images. The primary stack was not
touched, and neither `TIDE_KEEP_CLUSTER=1` nor `TIDE_KEEP_IMAGES=1` was set.
