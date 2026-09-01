F50_VERDICT=KNOB_IDENTIFIED
F50_PART_A_VALID=YES
F50_PART_B_VALID=YES
F50_P1_CONSTRUCTOR_INERT=HELD
F50_P2_WORK_POLL_REMOVES_SLEEP=HELD
F50_P3_NOTIFY_BACKLOG_PENALTY=HELD
F50_P4_NOTIFY_REMOVES_FIRST_WAIT=HELD
F50_P5_POLL_ALONE_INSUFFICIENT=REFUTED
F50_A0_S1_GAPS_MS=1197.924,1202.753,1197.117
F50_A0_S1_FIRST_WAIT_MS=1942.266
F50_A0_S2_GAPS_MS=1200.355,1198.121,1197.872
F50_A1_S1_GAPS_MS=1198.245,1201.033,1200.445
F50_A1_S1_FIRST_WAIT_MS=1940.065
F50_A1_S2_GAPS_MS=1202.405,1199.739,1200.216
F50_A2_S1_GAPS_MS=7.658,7.708,7.36
F50_A2_S1_FIRST_WAIT_MS=440.772
F50_A2_S2_GAPS_MS=7.81,7.596,7.145
F50_A3_S1_GAPS_MS=29203.747,29203.626,29194.757
F50_A3_S1_FIRST_WAIT_MS=1.138
F50_A3_S2_GAPS_MS=7.239,3.796,7.316
F50_A4_S1_GAPS_MS=6.84,7.147,7.209
F50_A4_S1_FIRST_WAIT_MS=1.114
F50_A4_S2_GAPS_MS=6.812,6.601,7.106
F50_A5_S1_GAPS_MS=0.006,0.008,0.008
F50_A5_S1_FIRST_WAIT_MS=1942.679
F50_A5_S2_GAPS_MS=1200.405,1197.997,1202.097
F50_A5_ACTIVE_DURATIONS_MS=3216,3216,3216,3216
F50_A5_EXPIRY_MARGIN=896.784s spare
F50_UPGRADE_CONTROL_ON_MS=0.903
F50_UPGRADE_CONTROL_OFF_MS=2004.86
F50_UPGRADE_CONTROL=BOTH_DIRECTIONS_PROVEN
F50_VIABLE_ARMS=A2,A4,A5
F50_SELECTED_ARM=A2
F50_SELECTION_TIE=NO
F50_BASELINE_STRUCTURAL=PASS
F50_BASELINE_P95_MS=6029.237
F50_BASELINE_COMPARABLE=YES
F50_SCREENING=A2:3312.357:3326.83:10/15,A4:32525.091:60918.331:10/15,A5:4464.553:4464.754:10/15
F50_POINTS=2:FAILED_GATE:3273.85:3303.292:10/15,3:FAILED_GATE:2507.851:2516.559:15/10,4:VALID:1660.581:1671.233:20/5
F50_LOWEST_PASSING=4
F50_DISPATCH_GAPS_MS=2.597,4.134,870.341,2.491,3.619,821.941,3.635,3.684,839.981,3.648,3.507,869.719,2.6,4.167,3.806,884.215,4.9,876.383,3.917,868.281,2.617,888.81,4.024,887.331,833.835,854.295,832.849
F50_STRANDED_SUBMISSIONS=0
F50_POOL_WAITING_PEAK=0
F50_IDLE_FETCHES_DEFAULT=42 per 60 s
F50_IDLE_FETCHES_ARM=131 per 60 s
F50_IDLE_COUNTER_CONTROL=HELD
F50_IDLE_PGBOSS_CONNECTIONS_DELTA=0
F50_WIRING_CONTROLS_RED=4
F50_DEFAULTS_UNCHANGED=YES
F50_STATS_STATE=five-tables-plus-edge-analysed
F50_ARCH=arm64
F50_SUITE=PASS

# F50 report — queue drain knob measurement

## Conditions and preflight

The F50 brief was read as Version 2. The run used Node v22.18.0, one ARM64 laptop process, pool max 10, and statistics state `five-tables-plus-edge-analysed`. The worktree's Compose PostgreSQL was the only database used. No deployment, schema, data-access, calc-engine, export-queue, submission-state-machine, or audit-log file was changed.

The clean pre-edit baseline passed lint, typecheck, and the API suite with 64 test files and 314 tests. F49's committed artifact was restored after rerunning its extracted entrypoint; the rerun retained the same measurement shape and queued-path witness.

## Part A — knob witness

The asynchronous handler duration was fixed at 800 ms. S1 waited for a witnessed empty fetch before one atomic four-job insert. S2 sent job n+1 separately 200 ms into handler n. Each arm used a fresh pg-boss instance and database and was stopped before the next arm.

| Arm | S1 gaps ms | S1 first wait ms | S2 gaps ms | S2 first wait ms | Fixed-band result | Error |
|---|---|---:|---|---:|---|---|
| A0 | 1197.924,1202.753,1197.117 | 1942.266 | 1200.355,1198.121,1197.872 | 2.1 | S1 gaps PASS (1000-1400); first wait REPORT | NONE |
| A1 | 1198.245,1201.033,1200.445 | 1940.065 | 1202.405,1199.739,1200.216 | 2.19 | S1 maximum PASS (inside A0 band); first wait REPORT | NONE |
| A2 | 7.658,7.708,7.36 | 440.772 | 7.81,7.596,7.145 | 1.63 | S1 gaps PASS (<100); first wait PASS (<600) | NONE |
| A3 | 29203.747,29203.626,29194.757 | 1.138 | 7.239,3.796,7.316 | 0.693 | S1 gaps PASS (28000-30000); first wait PASS (<100); S2 gaps PASS (<100) | NONE |
| A4 | 6.84,7.147,7.209 | 1.114 | 6.812,6.601,7.106 | 0.714 | S1 gaps PASS (<100); first wait PASS (<100) | NONE |
| A5 | 0.006,0.008,0.008 | 1942.679 | 1200.405,1197.997,1202.097 | 1.765 | S1 batch gaps PASS (<100); first wait REPORT | NONE |

Fixed bands: A0 S1 gaps 1,000–1,400 ms; A1 maximum inside A0's band; A2 S1 gaps <100 ms and first wait <600 ms; A3 S1 gaps 28,000–30,000 ms and first wait <100 ms; A4 S1 gaps and first wait <100 ms; A5 gaps <100 ms between jobs of one batch. A3 S2 gaps were required to be <100 ms. A5 active durations were 3216,3216,3216,3216 ms, with 896.784 seconds spare against the effective queue expiry. The observed margin is positive at D=800 ms; using the observed effective expiry, the F49 duration projection of 835.905 ms × 4 leaves 896.656 seconds spare, so that projection holds. This is arithmetic from the A5 receipt, not a new measured production guarantee.

## Live updateQueue control

The existing queue was created with notify off. updateQueue(..., { notify: true }) produced a first-job wait of 0.903 ms; changing the existing row back with updateQueue(..., { notify: false }) produced 2004.86 ms. Both directions are proven from observed behavior; no mock argument assertion substitutes for this control.

## Predictions

- P1 constructor pollingIntervalSeconds is HELD; A1's maximum S1 gap was 1201.033 ms, against the fixed A0 band of 1,000–1,400 ms.
- P2 a work-level poll below handler duration removes sleep: HELD; A2's S1 gaps were 7.658,7.708,7.36 ms; its separately fixed first-wait band measured 440.772 ms against <600 ms.
- P3 notify alone does not drain backlog: HELD; A3's S1 gaps were 29203.747,29203.626,29194.757 ms against the fixed 28,000–30,000 ms band.
- P4 notify removes first-job wait: HELD; A3's S1 first wait was 1.138 ms and A0's was 1942.266 ms.
- P5 removing the poll alone is insufficient at admission 2: REFUTED; the selected arm's p95 was 3273.85 ms against the fixed 2,300–3,200 ms band.

## Part B — product path

The structural baseline required defaults read back as poll 2,000 ms, notify false and batch 1; exact 2 inline / 3 queued per wave; completed queued jobs and terminal submissions; and every dispatch gap in 1,000–1,400 ms. Result: **PASS**, p95 6029.237 ms. The p95 comparability note against F49's 6,060.793 ms and its ±15% reference band is inside the band; this note does not replace the structural gate.

Viable arms were selected by maximum S1 gap below half of A0's maximum. Every viable arm was screened at admission 2 before selecting the lowest valid screening p95.

| Arm | Status | p95 ms | Max ms | Inline / queued |
|---|---|---:|---:|---:|
| A2 | FAILED_GATE | 3312.357 | 3326.83 | 10/15 |
| A4 | FAILED_GATE | 32525.091 | 60918.331 | 10/15 |
| A5 | FAILED_GATE | 4464.553 | 4464.754 | 10/15 |

| Admission | Status | p95 ms | Max ms | Inline / queued | Pool waiting peak | Dispatch gaps ms |
|---:|---|---:|---:|---|---:|---|
| 2 | FAILED_GATE | 3273.85 | 3303.292 | 10/15 | 0 | 2.597,4.134,870.341,2.491,3.619,821.941,3.635,3.684,839.981,3.648,3.507,869.719,2.6,4.167 |
| 3 | FAILED_GATE | 2507.851 | 2516.559 | 15/10 | 0 | 3.806,884.215,4.9,876.383,3.917,868.281,2.617,888.81,4.024 |
| 4 | VALID | 1660.581 | 1671.233 | 20/5 | 0 | 887.331,833.835,854.295,832.849 |

Every F50 sweep wave was required to contain a real queued observation with a PROCESSING response and a present pg-boss job. Invalid waves were not converted into gate failures. The swept dispatch-gap series was:

`2.597,4.134,870.341,2.491,3.619,821.941,3.635,3.684,839.981,3.648,3.507,869.719,2.6,4.167,3.806,884.215,4.9,876.383,3.917,868.281,2.617,888.81,4.024,887.331,833.835,854.295,832.849`

Stranded submissions: 0. Pool waitingCount peak: 0.

## Part C — idle cost

The fixed idle windows were 60 seconds with no jobs enqueued. The default configuration observed 42 fetches and connection delta 0; the swept arm observed 131 fetches and connection delta 0. The selected arm therefore changed the measured fetch count by +89 per 60 seconds and changed the two endpoint connection delta by +0. The unrelated pg-boss getQueue query did not increment the fetch counter. A 0.5-second poll is four times today's idle query rate on this queue; a batch arm is not. The 30→31 per-pod connection figure is arithmetic (Kysely 10 + submit pg-boss 10 + export pg-boss 10, plus one dedicated listener connection if notify is active), not a pod measurement; the endpoint deltas above are the only measured connection values.

Recommendation: test A2 at admission 4. Its measured idle cost is 131 fetches per 60 seconds and a pg-boss connection delta of 0; the default comparison is 42 fetches and 0 connections. This is a code-only ARM64-laptop recommendation, not a deployment change.

## Rulings

Ruling: pass the three values as one injected SubmitQueueDrainConfiguration — because they are one drain decision and one object avoids three independently wired defaults — the cost if I am wrong is a visible, reversible provider-interface change.

Ruling: call both createQueue and updateQueue with the notify value — because create uses ON CONFLICT DO NOTHING and cannot change an existing queue row — the cost if I am wrong is one extra idempotent update at queue startup.

Ruling: use the work-level pg-boss options for polling and batch — because pg-boss applies pollingIntervalSeconds to work(), not the constructor, and its batch callback remains sequential through the product limiter — the cost if I am wrong is a measurement that recommends the wrong seam.

Ruling: use one fresh real database and pg-boss instance per Part A scenario, and the existing F37 fixture for Part B — because Part A isolates library behavior while Part B must prove the product path — the cost if I am wrong is less cross-scenario comparability, never a hidden shared worker.

Ruling: count only pg-boss pool queries whose client application name is pgboss and whose SQL carries the worker fetch lock shape — because queue metadata and unrelated monitoring traffic must not masquerade as fetches — the cost if I am wrong is a counter filter that needs revision after a pg-boss upgrade.

Ruling: sample pg_stat_activity for the connection delta but use the pool's own worker observations for waitingCount — because pool waiters have not reached PostgreSQL — the cost if I am wrong is a short-lived wait between 25 ms samples being missed.

## Rules relied on

The change keeps configuration environment-only and zod-validated, names every Nest injection token explicitly, preserves the stateless calculation path and routes the same processor through synchronous and queued submission paths. These rely on the API rules for configuration, explicit injection, D16 and D28, and on root rule R5. D18 and all danger-zone paths remain out of scope. No new dependency, queue job type, schema object or deployment setting was added.

## Wiring watched-red controls

The collected f50-wiring.test.ts was run once per deliberate source perturbation and each perturbation was restored: work poll omitted the distinctive 1.5-second value, batch size omitted 3, createQueue notify was forced false, and updateQueue notify was forced false. Each run failed its named assertion; the restored suite passed all four controls. F50_WIRING_CONTROLS_RED=4 records those four watched negatives.

## Scope and deployment note

The product change preserves today's defaults and proposes no production value. deploy/helm/tide/templates/configmap.yaml, deploy/helm/tide/values.yaml, and docker-compose.yml do not carry the new variables; F50 is therefore code-only and applying a recommendation needs a separate deployment round. The existing F49 DATABASE_MAX_CONNECTIONS omission from those surfaces is recorded for that round and was not fixed here.

## Orchestrator corrections at merge

Added by Claude while verifying this handback. The measurements above are left
exactly as the round recorded them; what follows corrects two readings of them
and records one inline source fix.

**1 — the Part B screening row labelled `A4` did not run arm A4.**

Arm A4 is defined in the brief as notify plus
`{ pollingIntervalSeconds: 0.5, notifyPollingIntervalSeconds: 0.5 }`. The
product change carries three values — `pollingIntervalSeconds`, `notify`,
`batchSize` — and `notifyPollingIntervalSeconds` appears nowhere in it; it
exists only in Part A's own arm table (`f50.ts:72`). So on the product path that
row ran with notify on, a 500 ms base poll, and `notifyPollingInterval` left at
its default `Math.max(30000, 500)` = **30,000 ms**.

The artifact shows exactly that. Its fifteen queued completions were:

```text
1626, 1631, 1660, 1689, 1716, 2452, 2469, 2470, 2478,
30919, 32470, 32518, 32524, 32526, 60919
```

Nine drain promptly; the rest sit on one or two thirty-second backstops. **That
is P3's mechanism reappearing on the product path, not a defect in A4**, and the
sentence a reader would otherwise take from the table — "notify with a fast poll
is catastrophic" — is not supported by anything measured here. That combination
remains untested on the product path, and testing it would first require the
product to be able to express it.

`F50_SCREENING`'s `A4` entry should therefore be read as
`notify + 0.5 s base poll + 30 s notify backstop`. It does not change the
verdict: A2 was selected, and A2 has notify off.

**2 — `F50_DISPATCH_GAPS_MS` at admission 4 contains no intra-wave gap.**

A gap is `handler entry of job n − processor exit of job n−1`. At admission 4
one job queues per wave over five waves, so all four recorded gaps
(`887.331, 833.835, 854.295, 832.849`) cross a wave boundary and measure the
workload's own cadence, not drain latency. The intra-wave gaps for the selected
arm are the `2–5 ms` values in the admission-2 and admission-3 series. Read the
passing point's series as wave spacing.

**3 — inline fix: the polling interval now refuses a value pg-boss would assert
on.** `SUBMIT_QUEUE_POLLING_INTERVAL_SECONDS` was `z.coerce.number().positive()`
while pg-boss asserts `>= 0.5` (`attorney.js:498`), so `0.25` passed zod and
would have killed the pod inside the library, naming no variable. Now
`.min(0.5)`, with a case in `f50-wiring.test.ts` asserting both the refusal at
`0.25` and acceptance at `0.5`. **Watched red**: with the bound removed the new
case fails and the other three pass; restored, all four pass. That gap was the
brief's, not the round's.

## What you could not do

This round did not measure x86_64 production hardware, multiple API replicas or worker processes, the 18-unit stress shape, localConcurrency, burstWhenReadyExceeds, notify behavior across rolling upgrades or dropped listeners, or the export queue. It did not prove deployment readiness. No required local step was blocked.
