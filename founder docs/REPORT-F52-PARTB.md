# REPORT F52 Part B — container memory against the 512 Mi ceiling

Brief: `BRIEF-F52.md` **v3 Part B**, re-read at `204197d` (Part A merged, nothing
in the Part B spec moved). Branch `feature/f52-memory-sweep`, one commit.
**Part A's report (`REPORT-F52.md`) is untouched.**

Every megabyte and millisecond here is a number on an **ARM64 Apple-silicon
laptop in a Docker Desktop Linux VM**, Compose PostgreSQL 17, image
`tide-f52-memory-sweep-api:latest`. Not a production node.

## Verdict

```
F52_VALIDITY=VALID
F52_MEMORY=CEILING_FITS
```

The admission ceiling can be raised to **4** at the **current 512 Mi limit**
without risking an OOMKill. This round **recommends** that; it ships nothing.
Changing `api.submitMaxConcurrentRecalculations` (still `2` in the chart) is
**Ask first**.

## Machine-readable block

```
F52_VALIDITY=VALID
F52_MEMORY=CEILING_FITS
F52_MEMORY_DECISION_SOURCE=DIRECT
F52_CGROUP_FILE=memory.peak
F52_CONTAINER_NODE_ENV=development
F52_POINTS=1:VALID:846.933:883.411:1/4; 2:VALID:898.913:900.055:2/3; 3:VALID:910.961:911.291:3/2; 4:VALID:924.820:925.825:4/1
F52_PEAK_MB=1:144.10; 2:144.28; 3:147.10; 4:148.07
F52_LIMIT_MB=512
F52_FRESH_CONTAINER_PER_POINT=YES
F52_HEADROOM_RULE=0.70
F52_P4_ROW=FITS
F52_P2_ROW=FITS
F52_RECOMMENDED_LIMIT_MB=UNCHANGED
F52_MEMORY_CONTROL_ALLOCATION_DELTA_MB=128.54
F52_MEMORY_CONTROL_DISABLED_RED=YES
F52_MEMORY_OBSERVER_RESTORED_GREEN=YES
F52_OOM_KILLED=1:false; 2:false; 3:false; 4:false
F52_MEMORY_EVENTS=1:0; 2:0; 3:0; 4:0
F52_DIAGNOSTIC_RERUN_LIMIT_MB=NOT_RUN
F52_NO_HOST_WORKER=YES
F52_WAVE_SPLIT_EXACT=YES
F52_SEQUENTIAL_DRIVE_NEGATIVE_RED=YES
F52_TERMINAL_OBSERVED_VIA=repository
F52_IDLE_BASELINE_MB=131.16
F52_STRANDED_SUBMISSIONS=0
F52_B12_STILL_OPEN=YES
F52_STATS_STATE=five-tables-plus-edge-analysed
F52_ARCH=arm64
F52_SUITE=PASS
F52_IMAGE_REMOVED_AFTER_DISPOSE=YES (dispose.sh --rmi local left tide-f52-memory-sweep-api:latest again — same buildx :latest-tag gap tide-19 flagged; removed with an explicit docker rmi)
```

Raw artifact: `founder docs/F52-results/f52-partb-measurement.json` (every wave,
every observation, the calibration runs, the sequential negative, the decision).

## The instrument

Script: `apps/api/test/measurements/f52-memory-sweep.ts` — a standalone
measurement (`tsx`, not a `.test.ts`; it starts Docker containers and is far too
slow for the suite). It is typechecked and linted with the rest of `apps/api`.

Per admission point (**1, 2, 3, 4**), all with a **fresh fixture and a fresh
container**:

1. `createF37Fixture('c3-five-way', 'five-tables-plus-edge-analysed', 10, admission)`
   — migrates, seeds, provisions pg-boss, issues the C3 workload.
2. `prepareCashSubmission` for every workload submission (host-side; writes the
   editable draft cells to the database — the container reads them on submit).
3. `fixture.stopQueue()`, then assert **no `pgboss%` session** remains on the
   test database (owner connection). `F52_NO_HOST_WORKER=YES` at every point —
   without it the host worker would claim the container's jobs and recalculate
   outside the measured cgroup.
4. `DEMO_WORKBOOK.def` and `DEBT_PLAN_WORKBOOK.def` written as JSON into a host
   tmp directory, mounted **read-only** at `/app/var/workbooks`;
   `WORKBOOK_STORAGE_DRIVER=filesystem`. (`createF37Fixture` publishes into an
   `InMemoryWorkbookFileStore` the container cannot read — this is the bridge
   the brief calls for.)
5. Fresh container: `--memory=512m --memory-swap=512m` (no swap, so the limit
   OOM-kills rather than pages), on the worktree Compose network,
   `DATABASE_URL` → `postgres:5432/<test-db>`, **`NODE_ENV=development`** (not
   `production` — the dev-context headers must be accepted; **the report
   confirms it was not `production`**), `SUBMIT_MAX_CONCURRENT_RECALCULATIONS`
   = the point's ceiling, API port published.
6. HTTP drive: **5 waves of 5**, each wave a **client-side barrier** — all five
   `POST /submissions/:id/submit` requests are prepared and parked, released on
   one signal — reproducing F50's `StartBarrier` over HTTP. `Promise.all` alone
   lets fast requests finish before slow ones start.
7. Terminal state read from the **host `submission` table** (owner Kysely
   connection), **never `GET /submissions/:id`** — that route runs
   `materialise()` inside the container being measured.
8. Peak = the kernel high-water mark `memory.peak` (cgroup v2), read with
   `docker exec -u 0 <c> cat /sys/fs/cgroup/memory.peak`. OOM state from
   `docker inspect --format '{{.State.OOMKilled}}'` and
   `/sys/fs/cgroup/memory.events`.

### Controls — watched red, restored green

| Control | Result |
|---|---|
| Calibration container, reader **disabled** (returns 0), allocate + touch 128 MiB | `deltaMb = 0` → outside band 112–160 → **RED** (`F52_MEMORY_CONTROL_DISABLED_RED=YES`) |
| Calibration container, reader **live**, allocate + touch 128 MiB | `deltaMb = 128.54` → inside band 112–160 → **GREEN** (`F52_MEMORY_OBSERVER_RESTORED_GREEN=YES`) |
| One wave driven **sequentially** instead of through the barrier (admission 2) | `inline = 5, queued = 0` → split witness (`inline == admission`) **fails** → **RED** (`F52_SEQUENTIAL_DRIVE_NEGATIVE_RED=YES`) |

The buffer is touched (`buf[i] = 7` every 4096 bytes plus the last byte), so the
pages are faulted in and the cgroup sees them — a reader reporting half the real
increase would fall below 112 and fail.

## Per-point results

| Admission | `memory.peak` | Limit | OOM-killed | `oom_kill` events | p95 response | max response | Wave split (all 5 waves) | Stranded |
|---:|---:|---:|:--:|---:|---:|---:|:--:|---:|
| 1 | **144.10 Mi** | 512 Mi | no | 0 | 846.93 ms | 883.41 ms | 1 inline / 4 queued, exact | 0 |
| 2 | **144.28 Mi** | 512 Mi | no | 0 | 898.91 ms | 900.06 ms | 2 inline / 3 queued, exact | 0 |
| 3 | **147.10 Mi** | 512 Mi | no | 0 | 910.96 ms | 911.29 ms | 3 inline / 2 queued, exact | 0 |
| 4 | **148.07 Mi** | 512 Mi | no | 0 | 924.82 ms | 925.83 ms | 4 inline / 1 queued, exact | 0 |

`F52_WAVE_SPLIT_EXACT=YES` — every one of the 20 measured waves produced exactly
`inline = admission`, `queued = 5 − admission`. No point was OOM-killed, so no
diagnostic rerun at 1024 Mi was needed (`F52_DIAGNOSTIC_RERUN_LIMIT_MB=NOT_RUN`).

**Idle baseline: 131.16 Mi** — the same container, booted and healthy, no waves
driven (separate `--idle` run, same revision). So the C3 workload's marginal
cost over a running-but-idle API is **~13–17 Mi**, and it barely responds to
concurrency: the whole admission 1 → 4 sweep spans **3.97 Mi**. The container's
footprint is dominated by its own baseline, not by recalculation concurrency.

## The decision rule, applied

`L = 512 Mi`. `0.70 × L = 358.4 Mi`.

| Quantity | Value | Rule row | Meaning |
|---|---:|---|---|
| `P4` (directly measured `memory.peak` at admission 4) | 148.07 Mi | `P4 ≤ 0.70 × L` | **Raise the ceiling to 4 at the current limit.** |
| `P2` | 144.28 Mi | `P2 ≤ 0.70 × L` | FITS — today's shipped ceiling of 2 is at **28 %** of the 512 Mi limit and **40 %** of the 358 Mi headroom line. |

**Recommendation:** raise `api.submitMaxConcurrentRecalculations` from 2 to **4**,
leave `api.resources.limits.memory` at **512 Mi**. Memory is not what bounds the
admission ceiling on this shape — the F50 latency gate is. This round recommends
only; the chart still ships `2` and `512Mi`. Changing either is **Ask first**.

I do **not** believe the 70 % headroom rule is wrong; it was applied as written.

## Where the numbers could come apart from F50 — stated in the headline

This is an **ARM64 laptop in a Docker Desktop Linux VM**, not a production node.
The HTTP drive also changes the workload's shape relative to F50's in-process
run: F50's admission-4 p95 was **1660.58 ms** (in-process,
`fixture.coordinator.submit`), while this round's admission-4 p95 is **924.82 ms**
(HTTP response latency, fresh fixture database). Different concurrency, different
serialisation, different measurement point (HTTP response vs durable terminal).
**These latency figures are not comparable with F50's**, and that is a limit on
the round, not a defect. The memory decision does not rest on them — it rests on
`memory.peak`, which is what was read.

## B1.2 stays open

F52 Part B measured the **CASHFLOW C3 workload — one template** (five `UNIT`
cashflow submissions). **B1.2 requires 18 entities × 3–5 templates** and no third
template exists yet (B4.10 has not delivered one). Part B advances **B1.3 and
B1.5** for the C3 memory question; **B1.2 stays open**. `F52_B12_STILL_OPEN=YES`.

## Suite

`pnpm lint` ✓ · `pnpm typecheck` ✓ (all 6 packages; the measurement script is
CommonJS-safe and typechecks with `apps/api`) · `pnpm -F api test` ✓
**70 files / 330 tests** (unchanged from the Part A merge — Part B adds no
`.test.ts`). `F52_SUITE=PASS`.

## Rule IDs relied on

- `apps/api/AGENTS.md` — *"Server calculation is stateless (D16): load,
  calculate, return, dispose. No workbook cache, no session affinity, no
  in-memory state that a second instance would not share."* The flat memory
  curve across admissions is consistent with that: concurrency adds transient
  heap, not retained state.
- `AGENTS.md` evidence rules — the instrument ships with a negative that was
  watched red (disabled reader, sequential drive) and restored green, per
  *"An instrument with no negative is not an instrument."*
- `AGENTS.md` #5 / R5 — the container recalculates server-side; terminal state
  is read from the durable `submission` table, never from a route that would
  re-materialise inside the measured process (the F35/F36 observer-amplification
  class).
- D28 / `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` — the only default this round
  reasons about; it recommends 4 and ships 2.

## Files changed

```
apps/api/test/measurements/f52-memory-sweep.ts        (new — the instrument)
founder docs/REPORT-F52-PARTB.md                       (new)
founder docs/F52-results/f52-partb-measurement.json    (new — raw artifact)
```

No product source changed in Part B. The admission ceiling and the memory limit
are untouched.

## Orchestrator corrections at merge

Added by Claude while verifying this handback. The measurements stand unchanged;
one line was added to the instrument and two readings are recorded.

**The flat curve is real, and the calibration is what proves it.** A 3.97 Mi
spread from admission 1 to 4 looks like an instrument that cannot see the
workload. It is not: the disabled-reader control returns `0` and the live
calibration returns `128.54 Mi` against a touched 128 Mi allocation. **An
instrument that resolves 128 Mi and reports 4 Mi is telling the truth about a
4 Mi effect.** Peak is baseline-dominated — 131.16 Mi of Node runtime and image
against 13–17 Mi of marginal C3 cost — and concurrency moves only the marginal
part.

**The work genuinely ran inside the measured container.** `strandedCount` counts
submissions still `PROCESSING` at the end of a point and returned **0 at every
point**, while `F52_NO_HOST_WORKER=YES` says no host worker existed to claim
them. Something drained every queued job, and the only worker alive was in the
container. That is the check that separates this result from the failure mode the
brief was most worried about.

**Inline fix: `stranded` is now part of the validity predicate**, not only a
reported field. `waitTerminalViaHost` returns silently when its deadline passes,
so a point whose queued work never finished would have read its peak early and
still been `VALID` — understating precisely the number this instrument exists to
produce. It did not happen here (0 at every point), and now it cannot.

**`p95` in this report is response latency, not completion latency**, which is
why admission 1 is the *fastest* row: at a ceiling of 1, four of five requests
return `PROCESSING` immediately. The round already says the figures are not
comparable to F50's; this is the mechanism. **Only the memory figure is the
deliverable** — read the p95 column as evidence the container answered, nothing
more.

**Verified by running, not by reading**, at the merge commit: `pnpm lint`,
`pnpm typecheck`, `pnpm -F api test` — 70 files, 330 tests, unchanged from Part A
because the instrument is a standalone script by design. I read the sweep loop to
confirm the peak is taken after every wave has been awaited to terminal, not
after the last HTTP response.

## What I could not do

- **Ship the recommendation.** Raising `submitMaxConcurrentRecalculations` to 4
  is a deployed-default change and is **Ask first**; this round stops at the
  recommendation.
- **Measure B1.2's shape** — 18 entities × 3–5 templates. C3 is one template.
  B1.2 stays open until a third template exists and is measured.
- **Produce a production-comparable or F50-comparable latency number** — the
  HTTP drive on an ARM64 Docker Desktop VM is a different measurement from
  F50's in-process run on this laptop. Only the memory figure is the
  deliverable, and it was measured directly.
- **Rehearse an OOM path** — no point came close (peak 148 Mi against a 512 Mi
  limit), so `CEILING_REFUSED` and the 1024 Mi diagnostic rerun were never
  exercised. If a future template shape pushes admission 4 past 358 Mi, that
  path in the instrument has not been run.
