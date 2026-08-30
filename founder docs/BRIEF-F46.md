# BRIEF F46 — re-run the F37 screen with B2, and find out whether the pilot gate moves

**Version 1.** Measurement round. Target model: **terra**. No product source
change, no new threshold. This round exists to decide whether the performance
line closes.

## Revision

This is **v1**. Written against `939b63a` on `main`; the commit adding this
brief sits on top, adding only this document. CI is green on `e9d764c`,
including the Kubernetes delivery path — the first x86_64 run of the F38–F45
line.

## Why this round exists

B2 is in `binding.repository.ts` and proven: equal answers on both seeded
workbooks, the pinned consolidated read and the write path; the analysed median
on the seeded workload down `5,102.838 ms` → `290.108 ms`; CI green on amd64.

**None of that measured concurrency.** F37 R2 is the only screen that has, and
it returned `FAIL` with the pilot gate closed. Eighteen units submitting at
period end is the pilot's real shape, and nothing in F38–F45 touched it.

**Two numbers from `REPORT-F37-R2.md:76-77`, and I have been quoting only one of
them in conversation:**

| C3 | median | p95 | max | stdev |
|---|---|---|---|---|
| edge **unanalysed** | 1,974.980 | **6,021.727** | 6,243.322 | 733.285 |
| edge **analysed** | 22,395.439 | **41,083.445** | 41,151.317 | 13,358.069 |

The analysed figure is 6.8× the unanalysed one, and closing exactly that gap is
what B2 does. So B2 has a large, specific claim to make here.

**And a second thing the numbers say, which this round must be able to report
cleanly.** The unanalysed p95 — the *fast* plan, the one B2 is trying to make
universal — is already `6,021.727 ms` against a screen budget of `2,000 ms`.
**If B2 only closes the gap, C3 still fails.** That is a hypothesis, not a
finding; the round's job is to distinguish it from the alternatives, not to
assume it.

## What C3 actually is — I described it loosely and it matters

C3 is not "five concurrent submits". It is **five waves of five submissions**,
25 in all, and it measures **durable business-terminal time** from immediately
before the submit call to the terminal state — not resolver latency, and not
acknowledgement latency, which R2 records separately and never substitutes.

In R2, each wave ran 2 synchronous, 3 load-shed and 3 queued, every wave peaked
at 2 active resolver sessions, and all 25 reached `SUBMITTED`
(`REPORT-F37-R2.md:80`).

## The two quantities

- **What we want to learn:** with B2 in product source, does F37's screen pass
  its own fixed budget — C3 above all — and has the analysed/unanalysed gap
  closed?
- **What we will measure:** `pnpm -F api measure:f37-r2` in both statistics
  states, all cells, unchanged.
- **What makes them the same:** the screen is the same instrument R2 used, run
  against changed source. Nothing else about the system moved: the harness pins
  no SQL hash and no plan fingerprint, so it runs against B2 as it stands.

## The criterion — already committed, and I am inventing nothing

```
apps/api/test/measurements/f37.ts:587
return summary !== null && summary.p95Ms < 2_000 && summary.maxMs < 3_000;
```

That is F37's own budget, in the source, from before B2 existed. **Do not change
it, do not add one.** `p95` carries the 2 s bar and `max` carries the 3 s bar —
they are different statistics and swapping them makes 19×100 ms plus one 10 s
outlier look green.

**Comparability, and this is the instruction most likely to be skipped.** R2's
milliseconds were measured on another machine in another session. **Do not
compare your numbers to R2's and do not compute a speed-up against them.**
Compare:

- your pass/fail against the fixed budget above — that is absolute and
  comparable;
- your **analysed against your unanalysed**, within your own session — that
  ratio is the B2 claim and it is self-contained.

Report R2's figures beside yours as context, labelled as another session's.

## What to run

`pnpm -F api measure:f37-r2`, both statistics states, every cell. C1 is worth
watching beside C3: R2's analysed C1 detail p95 was `10,251.883 ms`, and F41
measured the same call at `198.532 ms` under B2 through a decorator. This is the
first time the real harness sees it.

**Conditional second leg — run it only if the C3 cell fails.** If C3 passes,
stop; the question is answered. If it fails, the next question is whether B2
helped under concurrency at all, and that needs a same-session comparison:

- temporarily restore the pre-B2 `coarse_candidates` CTE in
  `apps/api/src/data/binding.repository.ts` — the `row_number()` window and the
  plain `JOIN fact_value`, exactly as at `2b813cc^`;
- re-run C3 only, both statistics states, in the same session on the same
  machine;
- **restore B2 byte-identical, never commit the revert**, and show
  `git diff` clean against `main` at the end.

That is the F42/F43 precedent for a temporary source patch. It is the only
product-source touch this round may make, it is measurement-local, and it is
**Ask first** if anything about it needs to differ.

## Machine-readable header

```
F46_HARNESS_REVISION=<sha>
F46_C1_UNANALYSED=PASS | FAIL
F46_C1_ANALYSED=PASS | FAIL
F46_C2_UNANALYSED=PASS | FAIL
F46_C2_ANALYSED=PASS | FAIL
F46_C3_UNANALYSED=PASS | FAIL
F46_C3_ANALYSED=PASS | FAIL
F46_C3_UNANALYSED_P95_MS=<3 dp>
F46_C3_ANALYSED_P95_MS=<3 dp>
F46_C3_UNANALYSED_MAX_MS=<3 dp>
F46_C3_ANALYSED_MAX_MS=<3 dp>
F46_C3_ANALYSED_OVER_UNANALYSED=<4 dp>
F46_C3_TERMINAL_COUNT=<integer>/25
F46_C3_PATH_COUNTS=<synchronous/load-shed/queued per wave>
F46_C4_STATUS=PASS | FAIL
F46_GAP_CLOSED=YES | NO
F46_REVERT_LEG=RUN | NOT_RUN
F46_REVERT_C3_ANALYSED_P95_MS=<3 dp | NOT_RUN>
F46_REVERT_C3_UNANALYSED_P95_MS=<3 dp | NOT_RUN>
F46_SOURCE_RESTORED_CLEAN=YES | NO | NOT_APPLICABLE
F46_SUITE=PASS | FAIL
F46_VERDICT=SCREEN_PASSES | GAP_CLOSED_SCREEN_STILL_FAILS | B2_DOES_NOT_HELP_CONCURRENT | INCONCLUSIVE
```

`F46_GAP_CLOSED=YES` requires `F46_C3_ANALYSED_OVER_UNANALYSED ≤ 1.25` — the
directional bar D66 already set for the resolver, applied here to the screen it
was derived from. It is a **reported** condition, not a gate.

## Verdict — exhaustive, first matching row

| # | condition | verdict |
|---|---|---|
| 1 | any cell is invalid, a denominator is missing, or fewer than 25 C3 submissions reach terminal | `INCONCLUSIVE` |
| 2 | `F46_SOURCE_RESTORED_CLEAN=NO` | `INCONCLUSIVE` |
| 3 | C3 passes the budget in **both** statistics states | **`SCREEN_PASSES`** |
| 4 | C3 fails, `F46_GAP_CLOSED=YES` | **`GAP_CLOSED_SCREEN_STILL_FAILS`** |
| 5 | C3 fails, `F46_GAP_CLOSED=NO`, and the revert leg shows B2 no better than the reverted source | **`B2_DOES_NOT_HELP_CONCURRENT`** |
| 6 | C3 fails, `F46_GAP_CLOSED=NO`, revert leg not run or inconclusive | `INCONCLUSIVE` |

**Each of rows 3, 4 and 5 sends the project somewhere different, and that is the
point of the round:**

- **3** — the performance line closes and we go back to product.
- **4** — B2 did its job; the remaining wall is elsewhere, in the queue,
  load-shed or terminal-wait path, and it is a new problem with a new brief.
- **5** — B2 does not help under concurrency, which is a real and unwelcome
  finding delivered early.

Name in one line the row that decided.

## Controls

1. **The screen can still fail.** C1 analysed was `FAIL` in R2 at
   `10,251.883 ms`. If every cell now passes, say so plainly, but first confirm
   the criterion is still being evaluated: assert that at least one deliberately
   impossible budget — a temporary `p95Ms < 1` — turns a passing cell red, then
   restore. A screen that cannot fail is not a screen.
2. **The statistics states are real.** Record `last_analyze` on `entity_edge`
   for each state, as `resolve-bindings.characterization.integration.test.ts`
   does. A label is not an observation — that mistake was made in F43's
   baselines and caught in F45's review.
3. **The 25 submissions are distinct and all terminal.** R2 recorded 25/25
   `SUBMITTED` with per-wave path counts; reproduce that accounting rather than
   a total.

## Scope

**May change:** `founder docs/REPORT-F46.md` and its results directory; new
measurement files under `apps/api/test/` if you need them.

**Temporarily, and only for the conditional leg:** the `coarse_candidates` CTE
in `apps/api/src/data/binding.repository.ts`, restored byte-identical and never
committed.

**May not change:** `f37.ts:587` or any other threshold; the F37 harness's
shape, waves, width or terminal wait; anything under `founder docs/F43-baseline/`;
`deploy/delivery-test.sh`; `AGENTS.md`; `CLAUDE.md`; any migration; anything
under `packages/`.

## Machine

Node `22.18.0` through `fnm` — `AGENTS.md` now says so, and several measurements
refuse another version. A PostgreSQL your fixture can create databases in on
`127.0.0.1:15432`. **No k3d and no delivery run in this round.**

The founder's primary Compose stack is **down** — I stopped and removed it after
F45, volumes intact. If you need it, bring up your own on `15432`; do not assume
5432 is serving anything.

This is a long run. R2's screen takes a substantial wall time and C3 alone is 25
submissions with a 180,000 ms per-submit terminal wait. Budget for it rather than
truncating a wave.

`tools/agent/worktree.sh new f46-f37-rerun`, then `tools/agent/dispose.sh` and
the two stray-worker checks in `AGENTS.md` before handing back.

## Report

`founder docs/REPORT-F46.md`: the machine-readable block first, then the
conditions, every cell's pass/fail with its statistics state observed rather
than labelled, C3's per-wave path counts and terminal accounting, the three
controls, the conditional leg if it ran with the restored-clean evidence, the
verdict row that decided, and **what you could not do.**

## Ask first

Any product-source change beyond the temporary conditional revert; any threshold
change; altering the harness's shape; or if this brief contradicts `AGENTS.md`.

## What this round may not conclude

**A passing screen is not pilot approval.** `REPORT-F37-R2.md:8` says so of
itself: it is an ARM64 lower-bound screen over the two existing templates. This
round runs on ARM64 too. It says nothing about x86_64 timing, about a third
template, about eighteen real units with real data, or about the plan flip's
trigger.
