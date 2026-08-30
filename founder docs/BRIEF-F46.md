# BRIEF F46 — re-run the F37 screen with B2, and find out whether the pilot gate moves

**Version 3.** v1 (`843a451`) and v2 (`64fb745`) were each reviewed and each
returned `NO-GO` — six blockers and two advisories, then three blockers, **all
eleven upheld after I checked each against the source**. Two review rounds is
this project's limit, so v3's corrections are inline and this version ships.

Measurement round. Target model: **terra**. No permanent product-source change
and no new latency threshold.

## Revision

This is **v3**. Written against `64fb745` on `main`; the commit adding this
revision sits on top, adding only this document. CI is green on `e9d764c`,
including the Kubernetes delivery path — the first x86_64 run of the F38–F45
line.

## Why this round exists

B2 is in `binding.repository.ts` and proven: equal answers on both seeded
workbooks, the pinned consolidated read and the write path; the analysed median
on the seeded workload down `5,102.838 ms` → `290.108 ms`; CI green on amd64.

**None of that measured concurrency.** F37 R2 is the only screen that has, and
it returned `FAIL` with the pilot gate closed. Eighteen units submitting at
period end is the pilot's real shape.

Two numbers from `REPORT-F37-R2.md:76-77`, and in conversation I had been
quoting only the first:

| C3 | median | p95 | max |
|---|---|---|---|
| edge **unanalysed** | 1,974.980 | **6,021.727** | 6,243.322 |
| edge **analysed** | 22,395.439 | **41,083.445** | 41,151.317 |

v1 printed a fourth column labelled `stdev`. **Those values are
`acknowledgementP95Ms`** — the artifacts say so — and R2 warns in the same
report that acknowledgement p95 "was never substituted for durable completion".
v1 substituted it, in a table, while quoting the warning. The column is gone;
median, p95 and max are what the budget uses.

The analysed figure is 6.8× the unanalysed one, and closing that gap is what B2
does. **These figures are historical context only.** They were measured in
another session on another machine; nothing in this round compares against them,
including the residual-floor argument v1 built on `6,021.727 ms`. "Screen still
fails" is decided **solely from this round's own measurements**.

## What C3 actually is — v1 described it loosely and it matters

C3 is not "five concurrent submits". It is **five waves of five submissions**,
25 in all, measuring **durable business-terminal time** from immediately before
the submit call to the terminal state — not resolver latency, and not
acknowledgement latency.

In R2 each wave ran 2 synchronous, 3 load-shed and 3 queued, peaked at 2 active
resolver sessions, and all 25 reached `SUBMITTED` (`REPORT-F37-R2.md:80`).

## The two quantities

- **What we want to learn:** with B2 in product source, does F37's screen pass
  its own fixed budget, and — separately — is B2 better than the source it
  replaced under this workload?
- **What we will measure:** the seven F37 captures in both applicable statistics
  states, judged by the harness's own verifier; and, conditionally, the same C3
  captures against a temporarily reverted resolver in the same session.
- **What makes them the same:** the screen is the instrument R2 used, unchanged.
  The harness pins no SQL hash and no plan fingerprint against R2's historical
  values — it checks hash **format and internal consistency within one capture
  set** — so it runs against B2 as it stands.

## The criterion — committed before B2, and I am inventing no latency number

```
apps/api/test/measurements/f37.ts:587
return summary !== null && summary.p95Ms < 2_000 && summary.maxMs < 3_000;
```

C3 invokes it at `f37.ts:674`. **Do not change it except for Control 1's
authorised negative control.** `p95` carries the 2 s bar and `max` the 3 s bar;
they are different statistics and swapping them makes 19×100 ms plus one 10 s
outlier look green.

**The screen's verdict is the verifier's, not one cell's.**
`f37-artifact-verifier.ts:603` returns `FAIL` if **any** cell fails. v1 derived
`SCREEN_PASSES` from C3 alone, so a C1 or C2 failure could have been reported as
the screen passing — and R2's analysed C1 was `FAIL` at `10,251.883 ms`. Use the
verifier's overall result.

## The run matrix — exact, because v1's "every cell" was wrong twice

The harness takes one cell and one state per invocation and needs
`DATABASE_URL`, `F37_R2_CELL` and `F37_R2_STATS_STATE`. The committed evidence
set is **seven files**, not eight — C4 is unanalysed only
(`f37-artifact-verifier.ts:16-22`):

```
c1-edge-unanalysed  c1-edge-analysed
c2-edge-unanalysed  c2-edge-analysed
c3-edge-unanalysed  c3-edge-analysed
c4-edge-unanalysed
```

Then run the offline verifier over the completed set.

**And v1 would have destroyed the evidence it cites.** `RESULTS_DIRECTORY` is
hardcoded at `f37.ts:71` to `founder docs/F37-R2-results` and written at `:724`;
`F37_R2_RESULTS_DIRECTORY` (`:891`) is read **only** under
`F37_R2_VERIFY_RESULTS=1`, so it redirects verification input and not capture
output. Running v1's instructions would have overwritten R2's committed
artifacts, and the conditional revert leg would then have overwritten B2's C3
files on top — producing a mixed set that fails the verifier's own same-hash
check (`f37-artifact-verifier.ts:592`).

**So: plumb a capture output directory** — the smallest change that makes
`RESULTS_DIRECTORY` configurable for writing, with **no change to measurement
semantics** — and keep three evidence sets apart:

| set | directory |
|---|---|
| historical R2 | `founder docs/F37-R2-results` — **read-only, never written** |
| this round, B2 | `founder docs/F46-results/b2/` |
| this round, reverted | `founder docs/F46-results/reverted/` |

Run the verifier separately over each complete set. Never mix captures from two
source variants in one set.

**The reverted set is two files, and the verifier demands seven.**
`f37-artifact-verifier.ts:572` pushes `ARTIFACT_FILE_SET_INVALID` unless the
directory holds exactly `EXPECTED_FILES` (optionally plus `index.json`), then
reads all seven by name. So v2 required verification of a set the verifier
rejects, and rows 4 and 5 had no path to *verified* reverted evidence. Padding
the set with B2 captures would break source isolation and the verifier's
within-set SQL-hash check.

**Add a C3-pair verification entrypoint** that reuses the existing artifact,
statistics, workload and terminal checks over just
`c3-edge-unanalysed.json` and `c3-edge-analysed.json`. **The seven-file
requirement stays exactly as it is for the full B2 screen** — the new entrypoint
is an addition, never a relaxation of the existing one.

## The conditional revert leg — run it only if the screen fails

If the verifier's overall result is `PASS`, stop. If it fails, the next question
is whether B2 is better than what it replaced, and only a same-session
comparison answers that:

- temporarily restore the pre-B2 `coarse_candidates` CTE in
  `apps/api/src/data/binding.repository.ts` — the `row_number()` window and the
  plain `JOIN fact_value`, exactly as at `2b813cc^`;
- re-capture **C3 only**, both states, same session, same machine, into
  `founder docs/F46-results/reverted/`;
- **restore B2 byte-identical, never commit the revert**, and show `git diff`
  clean against `main` at the end.

That is the F42/F43 precedent. It is the only product-source touch this round
may make.

## Two different questions, which v1 collapsed into one

v1's row 4 read a small analysed/unanalysed ratio as "B2 did its job" and placed
the remaining cost in the queue. **Both halves of that are unearned.**

The counterexample is arithmetic, not a measurement: reverted at
`6,000 / 41,000 ms`, B2 at `45,000 / 45,000 ms`. The ratio is `1.000`, so v1
reports the gap closed and B2 vindicated — **while B2 regressed both states.**

So report them separately, and never fuse them:

- **`F46_PENALTY_ABSENT`** — is the analysed state still penalised relative to
  the unanalysed one, **within this round's B2 captures**?
- **`F46_B2_BETTER_THAN_REVERTED`** — per state, is B2's C3 p95 lower than the
  reverted source's, same session?

v2's three values left a valid measurement unclassified: reverted
`6,000 / 8,000` against B2 `6,000 / 7,000` improves one state and ties the other,
and matched none of them. Classify **each state** first, at the recorded
three-decimal precision and with **no tolerance band** — a tolerance invented
after the measurement is the post-hoc habit this project keeps catching:

| per state | condition |
|---|---|
| `IMPROVED` | B2 p95 **<** reverted p95 |
| `UNCHANGED` | equal at three decimals |
| `REGRESSED` | B2 p95 **>** reverted p95 |

Then the summary field, which is exhaustive over all nine combinations:

| value | condition |
|---|---|
| `YES` | both states `IMPROVED` |
| `MIXED` | exactly one state `IMPROVED` |
| `NO` | neither state `IMPROVED` |

**And do not attribute the residual cost.** The harness records durable terminal
time, not a per-stage breakdown, so it cannot exclude the resolver from what
remains. Saying "the wall is now in the queue" needs stage-level evidence this
round does not collect. Report the numbers; leave the attribution open.

## The 1.25 boundary is new, and v1 dressed it as inherited

v1 said `1.25` here was "the directional bar D66 already set… applied to the
screen it was derived from". **It was not.** D66 defines a resolver **median**
ratio (`ENGINEERING-DECISIONS.md:684`) paired with an absolute no-regression leg
against same-session `main` (`:697`). F46 would change the metric to durable
submit **p95** and drop the companion.

So it is stated here as **F46's own classification boundary, pre-committed in
this brief before any measurement**: `F46_PENALTY_ABSENT=YES` iff C3's
`analysed p95 ÷ unanalysed p95 ≤ 1.25`, within this round's B2 captures. Calling
it "reported, not a gate" would be a dodge — it selects which engineering
direction follows, so it is named for what it is.

## Machine-readable header

```
F46_HARNESS_REVISION=<sha>
F46_CAPTURES_COMPLETE=7 | <integer>
F46_VERIFIER_OVERALL=PASS | FAIL | INVALID
F46_C1_UNANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C1_ANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C2_UNANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C2_ANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C3_UNANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C3_ANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C4_UNANALYSED=PASS | FAIL | INVALID | NOT_RUN
F46_C3_UNANALYSED_P95_MS=<3 dp | NOT_RUN>
F46_C3_ANALYSED_P95_MS=<3 dp | NOT_RUN>
F46_C3_UNANALYSED_MAX_MS=<3 dp | NOT_RUN>
F46_C3_ANALYSED_MAX_MS=<3 dp | NOT_RUN>
F46_C3_ANALYSED_OVER_UNANALYSED=<4 dp | NOT_RUN>
F46_PENALTY_ABSENT=YES | NO | NOT_RUN
F46_C3_TERMINAL_UNANALYSED=<integer>/25
F46_C3_TERMINAL_ANALYSED=<integer>/25
F46_C3_PATH_COUNTS_UNANALYSED=<synchronous/load-shed/queued per wave>
F46_C3_PATH_COUNTS_ANALYSED=<synchronous/load-shed/queued per wave>
F46_REVERT_LEG=RUN | NOT_RUN | INVALID
F46_REVERT_C3_UNANALYSED_P95_MS=<3 dp | NOT_RUN>
F46_REVERT_C3_ANALYSED_P95_MS=<3 dp | NOT_RUN>
F46_REVERT_STATE_UNANALYSED=IMPROVED | UNCHANGED | REGRESSED | NOT_RUN
F46_REVERT_STATE_ANALYSED=IMPROVED | UNCHANGED | REGRESSED | NOT_RUN
F46_B2_BETTER_THAN_REVERTED=YES | MIXED | NO | NOT_RUN
F46_C3_PAIR_VERIFIER=PASS | FAIL | INVALID | NOT_RUN
F46_SOURCE_RESTORED_CLEAN=YES | NO | NOT_APPLICABLE
F46_R2_ARTIFACTS_UNTOUCHED=YES | NO
F46_CONTROL1_WATCHED_RED=YES | NO
F46_SUITE=PASS | FAIL
F46_VERDICT=SCREEN_PASSES | B2_BETTER_SCREEN_STILL_FAILS | B2_NOT_BETTER | INCONCLUSIVE
```

## Verdict — exhaustive, first matching row

| # | condition | verdict |
|---|---|---|
| 1 | `F46_R2_ARTIFACTS_UNTOUCHED=NO`, or `F46_SOURCE_RESTORED_CLEAN=NO` | `INCONCLUSIVE` |
| 2 | any cell `INVALID`, `F46_CAPTURES_COMPLETE` ≠ 7, `F46_VERIFIER_OVERALL=INVALID`, either C3 terminal count < 25, or `F46_CONTROL1_WATCHED_RED=NO` | `INCONCLUSIVE` |
| 3 | `F46_VERIFIER_OVERALL=PASS` | **`SCREEN_PASSES`** |
| 4 | verifier `FAIL`, revert leg `RUN` and its C3-pair verification `PASS`, `F46_B2_BETTER_THAN_REVERTED=YES` | **`B2_BETTER_SCREEN_STILL_FAILS`** |
| 5 | same, `F46_B2_BETTER_THAN_REVERTED=NO` | **`B2_NOT_BETTER`** |
| 6 | same, `F46_B2_BETTER_THAN_REVERTED=MIXED` | `INCONCLUSIVE` |
| 7 | verifier `FAIL`, revert leg `NOT_RUN`/`INVALID`, or `F46_C3_PAIR_VERIFIER` not `PASS` | `INCONCLUSIVE` |

**Row 6 is deliberate.** One state improved and the other not is a clean
measurement whose *decision* is not determined — B2 helped somewhere and not
elsewhere, and what follows is my judgement, not the round's. Report both
per-state categories so that judgement has something to stand on. Calling it
`B2_NOT_BETTER` would be a misleading headline.

`F46_PENALTY_ABSENT` appears in **no row**. It is reported and it informs the
next brief; it does not decide this one, because a closed ratio is compatible
with both states having regressed.

**`SCREEN_PASSES` means this ARM64 screen clears its own budget. It is not
pilot approval and it does not by itself close all performance work** —
`REPORT-F37-R2.md:8` says the screen is an ARM64 lower-bound over two templates,
and this round runs on ARM64 too.

Name in one line the row that decided.

## Controls

1. **The authoritative verdict can still fail — and v2's control did not test
   it.** v2 mutated only the collector's budget. The verifier **recomputes the
   budget itself** — `derivedSummary.p95Ms < 2_000 && derivedSummary.maxMs <
   3_000` at `f37-artifact-verifier.ts:510` — and then cross-checks the
   collector's status against its own at `:540`. So a cell at p95 500 ms goes
   collector-`FAIL` under `p95Ms < 1` while the verifier computes `PASS`, and
   verification throws `CELL_STATUS_MISMATCH`. That proves the artifacts are
   inconsistent; it never produces a valid `localScreen=FAIL`, and it would not
   notice a verifier stuck at `PASS`.

   So mutate **both** budgets consistently — `f37.ts:587` and
   `f37-artifact-verifier.ts:510` — to an impossible value, and require the
   **verifier** to return `localScreen=FAIL` on a structurally valid set. Then
   restore both **byte-identical** and require `localScreen=PASS` on the same
   evidence. The mutated run's output must **not** land in either evidence
   directory.
2. **The statistics states are observed, not labelled.** Record `last_analyze`
   and `last_autoanalyze` on `entity_edge` at each capture, as
   `resolve-bindings.characterization.integration.test.ts` does. F43's baselines
   carried a label that was not an observation, and F45's review caught it.
3. **The 25 submissions are distinct and all terminal, per state.** Reproduce
   R2's per-wave accounting — synchronous, load-shed, queued — rather than a
   total, and run the harness's own verifier over each completed set rather than
   reporting counts by hand.

## Scope

**May change:** `founder docs/REPORT-F46.md` and `founder docs/F46-results/`;
new measurement files under `apps/api/test/`; the **capture output directory
plumbing** in `apps/api/test/measurements/f37.ts` — making `RESULTS_DIRECTORY`
configurable for writing, with no change to what is measured, how, or the
budget; and an **added C3-pair verification entrypoint** in
`apps/api/test/measurements/f37-artifact-verifier.ts`, reusing the existing
checks and leaving the seven-file requirement untouched.

**Temporarily, restored byte-identical, never committed:** the
`coarse_candidates` CTE in `apps/api/src/data/binding.repository.ts` for the
conditional leg, and **both** budget sites for Control 1 — `f37.ts:587` and
`f37-artifact-verifier.ts:510`.

**May not change:** the budget's value in any recorded run; the harness's waves,
width, terminal wait or measurement semantics; `founder docs/F37-R2-results`;
anything under `founder docs/F43-baseline/`; `deploy/delivery-test.sh`;
`AGENTS.md`; `CLAUDE.md`; any migration; anything under `packages/`.

## Machine

Node `22.18.0` through `fnm` — `AGENTS.md` now requires it and several
measurements refuse another version. A PostgreSQL your fixture can create
databases in on `127.0.0.1:15432`. **No k3d and no delivery run in this round.**

**The founder's primary Compose stack is down** — I stopped and removed it after
F45, volumes intact. Nothing is serving 5432; bring up your own on 15432.

This is a long run: seven captures, and C3 alone is 25 submissions with a
180,000 ms per-submit terminal wait. Budget for it rather than truncating a
wave.

`tools/agent/worktree.sh new f46-f37-rerun`, then `tools/agent/dispose.sh` and
the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F46.md`: the machine-readable block first, then the
conditions, the verifier's overall result and every cell with its **observed**
statistics state, C3's per-wave path counts and terminal accounting per state,
the three controls, the conditional leg if it ran with restored-clean evidence,
proof that `F37-R2-results` was not written, the verdict row that decided, and
**what you could not do.**

## Ask first

Any product-source change beyond the two temporary ones named; any change to the
budget in a recorded run; altering the harness's measurement semantics while
plumbing the output directory; or if this brief contradicts `AGENTS.md`.

## What this round may not conclude

It says nothing about x86_64 timing, a third template, eighteen real units with
real data, or the plan flip's trigger. And it cannot attribute residual cost to
a stage: durable terminal time has no per-stage breakdown in this harness.

## Changed from v1

Six blockers and two advisories, all upheld after I checked each against the
source.

1. **A closed ratio was read as B2 succeeding.** Reverted `6,000 / 41,000` and
   B2 `45,000 / 45,000` gives a ratio of `1.000` — v1 reports the gap closed and
   B2 vindicated while B2 regressed both states. Split into
   `F46_PENALTY_ABSENT` and `F46_B2_BETTER_THAN_REVERTED`, the latter per state
   with a `MIXED` value, and the residual cost is left unattributed because
   durable terminal time has no stage breakdown.
2. **`SCREEN_PASSES` could be emitted while the screen failed.** v1's row 3
   checked C3 alone; `f37-artifact-verifier.ts:603` fails the screen if any cell
   fails, and R2's analysed C1 was `FAIL`. The verdict now reads the verifier's
   overall result, and its consequence is limited to "this ARM64 screen clears".
3. **The verdict omitted a likely outcome.** Improved-but-still-failing with a
   ratio above 1.25 matched no row. Rows rebuilt; `INVALID` and `NOT_RUN` added
   throughout the header; C3 terminal counts recorded per state.
4. **The 1.25 was dressed as inherited.** D66 is a resolver **median** ratio
   (`ENGINEERING-DECISIONS.md:684`) with an absolute companion leg (`:697`).
   Applying it to durable submit p95 is new, so it is pre-committed here as
   F46's own boundary and appears in no verdict row.
5. **v1 would have destroyed R2's committed evidence.** `RESULTS_DIRECTORY` is
   hardcoded (`f37.ts:71`) and written (`:724`); `F37_R2_RESULTS_DIRECTORY`
   redirects verification only (`:891`). The reverted leg would then have
   overwritten B2's C3 and produced a mixed set failing the verifier's same-hash
   check (`:592`). Output plumbing is now in scope, three evidence sets are kept
   apart, and the exact matrix is seven captures — C4 unanalysed only — not the
   eight v1 implied.
6. **Control 1 required what Scope forbade.** Mutating `f37.ts:587` is now an
   explicitly authorised temporary exception, restored byte-identical, with its
   output kept out of the evidence directories.
7. *(advisory, taken)* v1's `stdev` column was `acknowledgementP95Ms`, which R2
   warns is never a substitute for durable completion. Column removed.
8. *(advisory, taken)* R2's `6,021.727 ms` is context only. "Screen still fails"
   is decided from this round's own measurements, not by comparing across
   sessions the brief itself forbids comparing.


## Changed from v2

Three blockers, all upheld after I checked each against the source.

1. **The reverted set could not be verified.** v2 required verification of every
   evidence set while permitting only two reverted C3 captures, and
   `f37-artifact-verifier.ts:572` rejects any directory that is not the exact
   seven-file set. Rows 4 and 5 therefore had no path to verified reverted
   evidence, and padding the set would have broken source isolation. A C3-pair
   entrypoint is now in scope, additive, with the seven-file requirement
   untouched.
2. **Control 1 tested the collector and not the verdict.** The verifier
   recomputes the budget itself (`:510`) and cross-checks the collector's status
   against its own (`:540`), so mutating only `f37.ts:587` produces
   `CELL_STATUS_MISMATCH` — an inconsistency, not a valid `localScreen=FAIL` —
   and would not notice a verifier stuck at `PASS`. Both budget sites are now
   mutated consistently and the **verifier's** result is what must go red.
3. **One improved state plus one tied state matched no value.** Reverted
   `6,000 / 8,000` against B2 `6,000 / 7,000` is a valid measurement v2 could not
   classify. Each state is now categorised `IMPROVED`/`UNCHANGED`/`REGRESSED` at
   the recorded three-decimal precision with **no tolerance band**, and the
   summary field is exhaustive over all nine combinations. `MIXED` routes to
   `INCONCLUSIVE` rather than to `B2_NOT_BETTER`, because one-helped-one-did-not
   is a decision for me and not a headline for the round.
