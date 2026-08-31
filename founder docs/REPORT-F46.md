F46_HARNESS_REVISION=9650c55
F46_CAPTURES_COMPLETE=7
F46_VERIFIER_OVERALL=FAIL
F46_C1_UNANALYSED=PASS
F46_C1_ANALYSED=PASS
F46_C2_UNANALYSED=PASS
F46_C2_ANALYSED=PASS
F46_C3_UNANALYSED=FAIL
F46_C3_ANALYSED=FAIL
F46_C4_UNANALYSED=PASS
F46_C3_UNANALYSED_P95_MS=5973.605
F46_C3_ANALYSED_P95_MS=6014.356
F46_C3_UNANALYSED_MAX_MS=6260.027
F46_C3_ANALYSED_MAX_MS=6167.310
F46_C3_ANALYSED_OVER_UNANALYSED=1.0068
F46_PENALTY_ABSENT=YES
F46_C3_TERMINAL_UNANALYSED=25/25
F46_C3_TERMINAL_ANALYSED=25/25
F46_C3_PATH_COUNTS_UNANALYSED=2/3/3 per wave x5
F46_C3_PATH_COUNTS_ANALYSED=2/3/3 per wave x5
F46_REVERT_LEG=RUN
F46_REVERT_C3_UNANALYSED_P95_MS=5999.345
F46_REVERT_C3_ANALYSED_P95_MS=35661.940
F46_REVERT_STATE_UNANALYSED=IMPROVED
F46_REVERT_STATE_ANALYSED=IMPROVED
F46_B2_BETTER_THAN_REVERTED=YES
F46_C3_PAIR_VERIFIER=PASS
F46_SOURCE_RESTORED_CLEAN=YES
F46_R2_ARTIFACTS_UNTOUCHED=YES
F46_CONTROL1_WATCHED_RED=NO
F46_SUITE=PASS
F46_VERDICT=INCONCLUSIVE

# F46 — F37 screen rerun with B2

The deciding row is row 2: Control 1 could not show its required restored
`localScreen=PASS` on the same evidence, so `F46_CONTROL1_WATCHED_RED=NO`
routes the round to `INCONCLUSIVE`.

## Conditions and evidence separation

- Base worktree: `feature/f46-f37-rerun`, at `9650c55`, which contains
  `25a0dac`; Node was `v22.18.0` via `fnm` in every invoked shell.
- PostgreSQL was the worktree-owned Compose service at `127.0.0.1:15432`.
  No k3d cluster or delivery test ran; nothing was serving the founder port
  `5432` before the round.
- Historical `founder docs/F37-R2-results/` was never given to a writing
  invocation. Its eight SHA-256 values match the pre-capture receipt,
  including `index.json` `c879dd3e3b5217eed744b5123ad90b2dd464cea24edc2edec8eefd8fe3ebab00`.
- B2 evidence is exclusively in `founder docs/F46-results/b2/`; reverted
  evidence is exclusively in `founder docs/F46-results/reverted/`.

## B2 screen

The offline seven-file verifier completed with `localScreen=FAIL`, not
`INVALID`. C1 (both states), C2 (both states), and C4 (unanalysed) passed;
C3 failed its fixed p95/max budget in both states. Every C3 observation reached
`SUBMITTED`: five waves each contained 2 synchronous, 3 load-shed, and 3
queued observations.

The statistics states were observed in each artifact. Every unanalysed capture
records `entity_edge.last_analyze=null` and `last_autoanalyze=null`; every
analysed capture records a non-null `last_analyze` and null `last_autoanalyze`.

`F46_PENALTY_ABSENT=YES` is only the pre-committed p95 ratio classification:
`6014.356 / 5973.605 = 1.0068`, at or below 1.25. It is not a pass and it does
not attribute any remaining durable-terminal time to a stage.

## Control 1

Both authorised budget sites were changed together to the impossible p95/max
threshold `0`, and the verifier returned `localScreen=FAIL` over a temporary,
structurally valid copy of the B2 set. Both sites were then restored
byte-identically. The restored verifier also returned `localScreen=FAIL` on
that same copy because the real C3 artifacts already fail the ordinary budget.

Therefore this is not a watched red control: the mutation did not distinguish
the verifier's result from the pre-existing failure. No mutated verifier output
was written into either evidence directory. The temporary budget changes are
absent from the final diff.

## Conditional reverted C3 leg

Because the full B2 screen failed, the `coarse_candidates` CTE was temporarily
restored exactly to `2b813cc^`, C3 was captured in both observed statistics
states, and B2 was restored before this report. The C3-pair verifier exit was
successful (`F46_C3_PAIR_VERIFIER=PASS`); its timing screen is `FAIL`, as
expected from its two artifact statuses, rather than a structural invalidity.

At three decimals B2 is `IMPROVED` in both states versus reverted, so
`F46_B2_BETTER_THAN_REVERTED=YES`. That result does not override the Control 1
failure in the exhaustive verdict table.

## What I could not do

I could not satisfy the brief's instruction to make the restored verifier
return `localScreen=PASS` on the same Control 1 evidence: both the B2 and
historical full F37 sets are already valid timing failures. Creating a new
green evidence set or loosening a recorded threshold would alter the specified
measurement, so I did neither. The round consequently reports
`INCONCLUSIVE`, despite the valid C3 comparison.

The measurement also cannot attribute the residual durable-terminal time to
the queue, resolver, or any other stage; this harness records no stage-level
breakdown. It makes no x86_64, third-template, eighteen-real-unit, or plan-flip
claim.

## Required gates

`pnpm lint` and `pnpm typecheck` both exited 0. With `DATABASE_URL` targeting
the worktree PostgreSQL on `127.0.0.1:15432`, `pnpm -F api test` exited 0:
60 files and 301 tests passed.

**Corrected by the orchestrator on merge.** This field was reported `FAIL` on
the reading that it names the measurement-control outcome. The brief defines it
under P5 as `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, so `FAIL` said the
repository test gate had failed when it had not. I re-ran the suite on this
branch — 60 files, 301 tests, pass — and set the field to `PASS`. The control
outcome is already carried by `F46_CONTROL1_WATCHED_RED`.

Before disposal, the stray API-process check returned no matching process and
the worktree PostgreSQL `pgboss` query returned zero rows. `tools/agent/dispose.sh`
then removed this worktree Compose project; the post-disposal process check was
also empty. PostgreSQL is intentionally unavailable after disposal, so the
database-backed stray-worker query was taken before its container was removed.


## Added by the orchestrator on merge — where the six seconds actually are

The round is right that it may not attribute residual cost from a durable
terminal time alone. But the artifacts carry `path` per observation, so the
breakdown is available without new instrumentation. From
`F46-results/b2/c3-edge-*.json`, `allObservations`, durable terminal ms:

| state | path | n | min | median | max |
|---|---|---|---|---|---|
| unanalysed | synchronous | 10 | 706.6 | **723.7** | 729.1 |
| unanalysed | queued | 15 | 1,966.0 | 3,963.3 | **6,260.0** |
| analysed | synchronous | 10 | 808.1 | **814.0** | 833.9 |
| analysed | queued | 15 | 1,917.3 | 3,970.2 | **6,167.3** |

**The synchronous path is already three times inside the budget**, at ~724 ms
against p95 2,000 ms and max 3,000 ms. **The entire p95 and the entire max come
from the queued path**, and its values form a ladder rather than a cluster.

A rate check, offered as a fit and not as a proof: D28 item 3 records that
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is process-local and the Helm default is
one API replica, so the drain rate is two concurrent recalculations. Fifteen
queued jobs at roughly 700 ms each gives about `15 / 2 × 700 ≈ 5.3 s` for the
last one, against an observed maximum of `6.26 s`. Proving it needs per-job
start and end times, which this harness does not record.

What that means for the next round: **the remaining wall is not the resolver.**
B2 took the analysed state from `35,661.940 ms` to `6,014.356 ms` and left the
unanalysed state flat, which is exactly its job. The next question is queue
drain rate, and it is a different problem with a different brief.

---

## Correction, 2026-08-31

This report says the drain rate is two concurrent recalculations. It is not.
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is an admission ceiling shared by the
synchronous and queued paths (`submit-processing.service.ts:70`); the queue has
one worker (`boss.work` called once with no options, pg-boss `localConcurrency`
defaulting to 1) and its handler is a sequential `for await` loop
(`submit-queue.service.ts:339`), so queued jobs drain one at a time. The
measurements in this report stand; the mechanism attributed to them does not.
Found by the F49 brief review and verified on the source.
