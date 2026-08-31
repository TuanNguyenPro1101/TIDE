# MEMORY — working state and lessons

**Not a rulebook.** Rules live in `/AGENTS.md`, reasons in
`founder docs/ENGINEERING-DECISIONS.md`, sequence in `founder docs/ROADMAP.md`,
PoC/pilot work in `founder docs/PLAN-PoC-Pilot.md`, and product/UX debt in
`founder docs/UX-FINDINGS.md`. This file holds only state that Git cannot show
and lessons that have not yet become a rule or a guard.

Read it at the start of a session. Update it before handing the project back.

## Curation

1. Promote a hardened lesson to the owning `AGENTS.md`, then delete it here.
2. Do not restate what a source file, test, commit message or decision record
   already says. Link to it. **But check the link resolves**: O26, O28, O30,
   O33 and P9 are *not* in `ENGINEERING-DECISIONS.md`, so this file is their
   only record and their substance must survive curation.
3. **Hard ceiling: 300 lines**, authorised by the founder 2026-08-24. Aim below
   250. Never split this file or raise the ceiling instead of curating.
4. Date state that can expire. Delete it when it stops being true.
5. Run history, CI run IDs, SHAs and millisecond tables belong in commit
   messages and reports, not here. Keep the *conclusion* and the *constraint*.

---

## Current state — 2026-08-28

**Two PoC tags are frozen and neither may move:** `poc-demo-1` (`e375657`) is
the original demonstration, and `poc-demo-2` (`84caf1c`) is the founder-selected
D65 + redesigned-UX demonstration. PoC 2 passed all four CI jobs and an
exact-SHA desktop browser rehearsal on 2026-08-28; see
`founder docs/REPORT-POC-DEMO-2-2026-08-28.md`. Any intentional change to demo
seed, scripts, accounts, periods, template values or frozen UAT expectations is
**Ask first**. Pilot code must not quietly turn either PoC into its acceptance
fixture. Each brief names the demo surfaces it may not change and requires a
round-base diff proof.

Gate 1 and Gate 2 are closed. D65 (consolidation completeness) is accepted and
merged. F34–F36 are accepted and merged. F37 Round 1 is `INVALID`; Round 2's
evidence is merged but its measured verdict is **`FAIL` / pilot gate `NO`** —
see `founder docs/REPORT-F37-R2.md`. The founder paused further performance
rounds on 2026-08-28 and reopened them 2026-08-29 for diagnosis only.

**What the resolver's slowness actually is, as of 2026-08-29.** It is not
uniform slowness. The same compiled SQL runs at p95 `76 ms` with `entity_edge`
unanalysed and `10.3 s` analysed — better statistics buy a catastrophically
worse plan. F38 located the cost: one branch of the final `UNION ALL`
(`coarse_values`, fed by `coarse_candidates`) burns 13.4 s of a 13.6 s statement
and returns **zero rows**, driving the `fact_value` partitions **846,279** times.
F39 refuted the obvious remedy: pushing both `NOT EXISTS` predicates into
`coarse_candidates` left the loop count identical to the digit. **The 846,279
probes are a join shape, not a missing filter.**

**F40 found the fix, measured 2026-08-30.** A per-coordinate `LATERAL DISTINCT ON`
replacing the coarse fact join takes the coarse branch from `846,279` loops and
`13,436 ms` to **`832` loops and `131 ms`**, and the analysed statement p95 from
`10,045 ms` to **`176 ms`**, with no unanalysed regression. Equality holds,
including against the new void fixtures. **The same semantics written as
`DISTINCT ON` in place changed nothing** — the win is making fact access
per-coordinate, not removing the window. Candidate A (deferring the diagnostic to
a second statement) hit exactly the 15-of-101 ceiling predicted in its brief and
was ruled out by a 2.235× unanalysed regression.

**F41 confirmed it at the service layer, 2026-08-30.** Through
`SubmissionApplicationService.detail()` with a measurement-local repository
decorator, B2 takes the call from p95 `10,628.944 ms` to `198.532 ms`. Both §5b
bars clear **at that layer** — remember the statistic: `max` carries the 3 s
ceiling and `p95` the 2 s, and using p95 for both makes 19×100 ms + 1×10 s look
green.

**F42 proved the branch nobody had tested, 2026-08-30.** Every earlier equality
ran with `entity_scope.snapshot_id` NULL, so
`fv.snapshot_id = es.snapshot_id` (`binding.repository.ts:667`) had **never been
taken** — a candidate that dropped it would have passed every fixture. That arm
is reachable only through a consolidated read over pinned children;
`SELF`, `PARENT`, ordinary `CHILDREN` and `SUBTREE` all get `NULL::uuid`, and an
approved unit supplies the snapshot's *watermark*, not its id. F42 built that
fixture and B2 matched the product resolver exactly on it. Verified on merge by
running B2 with **only** the snapshot arm removed: consolidated equality went
FAIL, approved-unit equality stayed PASS — which is also the proof that an
approved-unit fixture cannot stand in for the snapshot one.

**B2 is now product source, 2026-08-30 (F44, merged `2b813cc`).** The
`coarse_candidates` CTE in `binding.repository.ts` is the `LATERAL DISTINCT ON`
form. On the seeded `CASHFLOW_DEMO` workload the analysed median falls
`5,102.838 ms` → `290.108 ms` while unanalysed is unchanged, `RATIO_CEILING` in
the characterisation guard is committed at **1.25 directional** (was 10), and
the API suite's own runtime falls `346 s` → `190 s`. `STRUCTURAL_CEILING` stays
`460_000` on purpose: `factPartitionProbes` is an F29-era counter that filters on
`fiscal_year` predicates and sums the **maximum** loops per partition, so B2
leaves it at `381,570` while the coarse branch collapses — `846,279` `Append`
executions to `832`.

**F43 rejected B2 first, and it was my gates that were wrong.** The round stopped
correctly on two pre-committed numbers; one measured a counter B2 never moves on
that workload, the other was symmetric and so punished B2 for being *faster* in
the analysed state. **D66** records the founder's decision of 2026-08-30: the
statistics gate keeps 1.25 but becomes **directional**
(`analysed ÷ unanalysed`), with the absolute-wall leg beside it. That leg —
`max(candidate states) ÷ main unanalysed ≤ 1.25` — comes from F29's history, not
`BRIEF-F30.md:201`, and it is the one that killed
`binding_period AS NOT MATERIALIZED`.

**F45, merged `02872d9`.** B2 broke `deploy/delivery-test.sh`: F35's forced-failure
leg samples `pg_stat_activity` every 2,000 ms and requires exactly two concurrent
resolver sessions, and B2 shortened the work below that cadence. **Exact-two is
an experimental validity witness, not a D28 invariant** — D28 defines a load-shed
*ceiling*, and `BRIEF-F35.md:209-213` says one "means the intended race was not
exercised". At a 50 ms cadence the overlap **is still there**, so the race never
dissolved; the sampler was too slow. F45 split it into a diagnostic observation
and a real ceiling gate driven by three concurrent attempts (`3/2/1` at ceiling
two, `3/1/2` at ceiling one), and adapted F36 to `> 2`.

**CI is green on `e9d764c`, 2026-08-30 — the first time this line has run on
x86_64.** All four jobs pass, including the Kubernetes delivery path. The first
push (`52df222`) went red there with
`LIMITER_REGRESSION_FOUND attempted=3 admitted=1 waiting=2` and `samples=1`, and
it was not the limiter: F45's Q2 wait loop stopped as soon as three attempts had
arrived and three `PROCESSING` claims existed, but both happen **before** the
worker calls `limiter.acquire()`, so it sampled an instant when only the first
recalculation could have been admitted. My brief specified that stop condition,
so the proxy was mine. The loop now also waits for `admitted >= expected`.

The green run proves the fix does not mask anything, and the sample counts are
the proof: ceiling-two reached `admitted=2` after **1–2** samples, while the
ceiling-one control ran the full window — **107** samples — never reached the
threshold, and failed as designed.

**One thing about that line is still unproven, and it is mine.** I could not
complete a single local delivery run — three attempts, all dying at
`delivery-test.sh:6849`, Keycloak's 240 s rollout, none reaching an F45 leg, and
the third with the machine freed. **The fresh-cluster delivery path does not
work on this laptop**, and CI is now the only place the delivery leg can be
seen.

**F46 closed the line, 2026-08-31, CI green on `9599da2`.** Re-running the F37
screen with B2 against a same-session revert: C3 analysed p95 `35,661.940 ms` →
`6,014.356 ms`, unanalysed flat. The two evidence sets were confirmed to be
different resolvers by their compiled SQL hashes (`8f12876d` vs `659369e6`).

**The screen still fails, and the wall has moved off the resolver.** Splitting
C3 by submission path — the artifacts record it, no new instrumentation needed —
the ten synchronous submits sit at **~724 ms**, three times inside the 2,000 ms
budget, while all of the p95 and max come from the fifteen queued ones,
laddering `1,966` → `6,260 ms`. Each C3 wave is five submissions and the drain
rate is two concurrent recalculations (`SUBMIT_MAX_CONCURRENT_RECALCULATIONS=2`
× one Helm replica, D28 item 3), so three of every five queue. `15 / 2 × 700 ms
≈ 5.3 s` against an observed `6.26 s` — a fit, not a proof; per-job timings do
not exist in that harness.

**So the next performance question is queue drain, and it cannot be answered
yet:** drain rate is bought with CPU and replicas, and B3.3 has not told us what
PTSC will give. Full write-up in `REPORT-PERFORMANCE-LINE-F38-F46.md`.

**The logo landed, 2026-08-31 (`4460c20`).** The founder's lockup is in
`apps/web/public/brand/`, transparent-keyed from the master. It goes on light
surfaces only: the wordmark is the same navy as the navigation rail and vanishes
on it, and the glyph's internal gaps are background rather than ink, so they
close up on a dark ground — the rail gets the square mark on its own light tile
instead. Adding a PNG to the web image needs a `container-licences.json`
declaration with a notice file beside it, or the `images` job goes red.

**F47 and F48, merged 2026-08-31 (`eac6da6`, `6cb367b`).** Both operational
items from the assessment. Merged main is green here at 62 files / 306 tests.

- **F47 added `/readyz`** with a live `select 1` and both queue startup states,
  moved only the Helm readinessProbe, and left `/healthz` dependency-free as
  liveness. **B2.3 is half closed, not closed:** `queueStatus` is written only
  in the start path (`submit-queue.service.ts:85-109`) and the runtime error
  handler at `:230` only logs, so a pg-boss connection that dies after boot
  still reads `connected` forever. Runtime queue health needs a heartbeat round.
- **F47 found a hazard it was told not to fix, now B2.8:**
  `submit-coordinator.service.ts:188` commits `PROCESSING` before `:197`
  enqueues, `enqueue` throws `QUEUE_UNAVAILABLE`, and the only reconciler runs
  inside the queue service after the boss starts. With pg-boss down a load-shed
  submit can strand. `submission` state machine is Ask first.
- **F48 closed B2.7.** The equality matrix is `resolve-bindings.f48-equality.test.ts`
  now and vitest collects it, on a laptop and in CI, over two executors —
  pooled and a default-isolation transaction matching production's
  `withTransaction`, not F33's `repeatable read`. It proves executor parity,
  **not** write-path parity; the review corrected my brief on that.

**Both F47 and F48 briefs came back `NO-GO` from review, ten blockers between
them, all upheld.** Three of F47's were faults already logged in `CLAUDE.md`: a
proxy acceptance (the cluster leg proved the endpoint answers, not that the
kubelet uses it), a claim about source I had not opened, and a control that
could not fail for the reason it named. One was worse — the brief contradicted
`apps/api/AGENTS.md`, a package file I had not read. F48's worst was mine too:
Scope forbade the very baseline edits its own controls required.

**A round that runs `delivery-test.sh` twice leaks a cluster.** The
`CLUSTER_WAS_PRESENT` guard correctly refuses to delete what it did not create,
but it cannot tell the founder's cluster from the round's own first run, so the
second run marks it pre-existing and skips it. F47 left `tide-local` and
`k3d-tide-registry` behind that way; I removed them at merge. Check `k3d cluster
list` when closing a round that ran the delivery test more than once.

**`brief-language-check` now covers `PROMPT-*` too, 2026-08-31.** Its `HANDOFF`
regex matched `BRIEF-`/`UAT-E2E-`/`CODEX-` only, so the ten-plus
`founder docs/PROMPT-*.md` handoffs — executed by the same five models — were
unguarded, and a Vietnamese prompt would have reproduced J13/J14 silently. Added
the `PROMPT-` arm, a `BRIEF_LANGUAGE_CHECK_DIRECTORY` override mirroring
`brief-check.mjs`, and `tools/brief-language-check-{fixtures,tests}/` in the
sibling-guard shape (green English + watched-red Vietnamese `PROMPT-FIXTURE.md`,
folded into `pnpm brief-language-check`). Threshold and exemptions untouched;
real tree passes at 77 documents.

**New debt from the line:** `MAX_UNANALYSED_SPREAD = 0.2` is unstable — CI run
`33323043172` scored `0.633` on a tree whose only resolver change had already
passed CI. Mitigated with **one retry**, threshold untouched, retry reported as
`unanalysedRetried`. Both halves watched: restored threshold passes at `0.004`
without retrying; an impossible threshold fires the retry and still fails. That
is a mitigation, not an answer.

Statement time is a lower bound on detail latency, and F42's equality was on two
inputs — the decorator replaced the read repository while `withTransaction` builds a fresh
transaction repository (`submission.repository.ts:1241`), so B2 never runs on the
write path. Editing `binding.repository.ts` is a danger zone and **Ask first**.
Nothing here touches the plan flip, the concurrency problem, or the x86 shape.

Two things that are **not** true, because I asserted both and was wrong: the
slow plan is not production's default via autovacuum (`50 + 0.1 × rows` against
17 edges never fires), and the table is not permanently unanalysed either —
edges accumulate one set per hierarchy version, so auto-analyse fires around the
**fourth** org-structure version. The likeliest trigger is an ordinary reorg.

The SPA was redesigned 2026-08-27 and cleaned up 2026-08-28, then accepted for
the desktop PoC after browser review. It is **not** accepted as enterprise-ready
on mobile; the observed mobile debt is in `founder docs/UX-FINDINGS.md`.

### PoC readiness

The current PoC 2 story was walked on its exact frozen SHA, including D65's
negative and positive paths, consolidation refresh, cross-template flow,
provenance, both downloads and the redesigned desktop screens; evidence is in
`founder docs/REPORT-POC-DEMO-2-2026-08-28.md`. The earlier full E2E record
remains in `founder docs/REPORT-UAT-E2E-2026-08-24.md`.

PoC performance is visible but not blocking under the measured demo shape, and
the demo database leaves `entity_edge` **unanalysed** — which is the side of the
plan flip below that happens to be fast there. This does **not** clear pilot
performance.

**The demo has a shelf life.** `demo-up.sh` derives next month and
`working_calendar` ends 2026-12-31, so it refuses from 2026-12-01. Extend it
only with real 2027 holiday and Tết dates — inventing them is the kind of wrong
seed data nobody finds.

### Pilot critical path

The founder's intended pilot is parent plus 17 units; the **signed scope says
parent plus three**. Changing that promise is Ask first — raise it with the
client before treating 18 entities as committed scope.

B3.2 (security classification) and B3.3 (cluster namespace versus separate
infrastructure) can reshape architecture; start them first. Do not open pilot
until the blockers at the end of `PLAN-PoC-Pilot.md` are closed — remaining are
performance at the 18-entity shape, a real restore exercise, the approval
matrix, and a named data steward.

### Local runtime

The founder's Mac uses `fnm`: TIDE and its subdirectories select Node `22.18.0`
from `.nvmrc`; elsewhere the default is Node `26.5.0`; pnpm is `11.18.0`. A
fresh non-interactive shell does **not** pick this up — run `eval "$(fnm env)"`
before `pnpm test`, or the preflight fails on the Node version rather than on
anything real. This does not speed up ARM64-to-amd64 builds or k3d startup.

---

## Performance evidence that still governs F31

`resolveBindings` runs on every form open, submit, approval and export. All
figures come from fresh private PostgreSQL 17 databases with the real
101-binding demo workbook. **Conditions matter: never combine numbers from
different volumes, statistics states, Node versions or sessions.**

**The roadmap trigger has already fired.** F25 measured 6,309 ms (detail) and
7,089 ms (submit) at 19 entities, over the 2–3 s boundary. The old 221 ms engine
figure excluded `resolveBindings` and cannot clear the real path.

### What is established

- The pathology is the planner's treatment of a **three-row `entity_edge`
  table**, not a large hierarchy table. Adding only `ANALYZE entity_edge` flips
  the plan; catalogue-wide `ANALYZE` is **not** a repair — it made one volume
  ~33× slower, so routine DBA maintenance could expose the bad plan.
- Non-monotonic results are three distinct plan shapes, not noise. More data did
  not make one plan faster; it selected another plan.
- The residual looks like **fixed execution cost** (~30 ms, same buffer counts,
  planning only 2.3–2.4 ms). Attribute that constant before changing SQL. Join
  method, sort, JIT and materialisation are hypotheses, not findings.

### Candidates that failed and must not be relabelled

- **F30** collapsed the worst cell from 13,295 ms to ~88 ms and still **failed
  the pre-committed 1.25 gate** (ratios 1.372/1.332/1.324; one unanalysed volume
  regressed beyond 1.25×). Product source was restored byte-identical; only
  evidence and instruments merged. **Do not loosen 1.25 and do not call this a
  near-pass.** It is both a useful shape and a failed candidate.
- **F32**'s scoped materialised relation did not isolate its two consumers.
  **F33**'s two-statement boundary was snapshot-safe only under explicit
  `REPEATABLE READ` and failed the unchanged gates. Both were restored.

### What F34–F36 settled

F21 does not reproduce through the full delivery test on this laptop, so
CI-side plans and wait states remain the authority for it; neither the runner
class alone nor a plan flip explains it. F35 proved a real
worker failure (`57014` under the 500m PostgreSQL cap, reconciler
`WORKER_LOST`), not a blind poll message. F36's zero-detail run supports
**observer amplification** under that runner condition but does not prove a sole
cause and does not clear pilot capacity. F36 changed only the delivery
instrument, not product performance or thresholds.

### Measurement cautions specific to this work

- `EXPLAIN ANALYZE` adds 14–55% overhead on plans with millions of node
  executions. Time the statement separately.
- **A plan rewrite can delete the node a structural counter locates.** Zero may
  mean "unmeasurable", not "fixed".
- The submit-size probe is narrower than its name: its fixture has one bound
  cell per binding and no formulas or labels, so it measures resolution and fact
  writes, **not** a 5,000-cell workbook. Do not extrapolate its cost linearly or
  compare it with the workbook-cell threshold.

---

## Consolidation and submission policy

**D65 policy is fully ratified (2026-08-25).** Issuance creates a visible
`CONSOLIDATED/DRAFT` work item and explicit refresh may show partial figures.
Submit and approval are both blocked until the pins exactly match every current
approved direct child under the submission's `hv_id`; approval rechecks
atomically. Refresh stays manual, and an approved historical consolidation stays
frozen after a child revision.

**Refresh is what pins child versions. Approval alone pins nothing.** The proven
demonstration sequence: approve all units → `Làm mới dữ liệu hợp nhất` → verify
every child pinned at version 1 and none missing → submit/review/approve the
consolidated submission.

Settled — do not reopen without a new client fact:

- **D64** — return/resubmit stays the same version; only approved → draft creates
  a new version.
- **D62 / P9** — the parent reviews and returns unit submissions; each unit
  approves its own. The parent approves the consolidated submission, never a
  unit's. *(P9 is recorded nowhere else.)*
- **D52 / O30** — a blank owning input writes no new fact and does not retract an
  old INSERT-only fact; explicit zero plus reason is the available correction.
  *(O30 is recorded nowhere else.)*
- **O23/O24/O25** — templates will be configured with the client. Do not resume
  reverse-engineering historical workbook quirks as product requirements.

---

## Security and operations boundaries

S5 removed the schema-owner URL from the API pod environment and added a runtime
privilege proof for UPDATE/DELETE/TRUNCATE on both append-only tables. S5
deliberately did **not** close:

- Helm release history retains the old Secret; rollback to a pre-S5 revision
  restores the vulnerable manifest. Purging needs rotation and an operator
  decision.
- `automountServiceAccountToken` is unset, so the API pod gets the default
  ServiceAccount token.
- The credential enumerator ran with one API replica; its all-pod path is
  unexercised at N > 1.

Every other operational blocker — health/readiness, queue metrics, WAL/PITR
restore rehearsal, incident runbook, on-call ownership — lives only in
`PLAN-PoC-Pilot.md` §B2.

---

## Open client questions that can change architecture

- **O12** — signing provider/API, certificate ownership, number of signers, and
  what object is legally signed. The audit hash chain is **not** legal
  non-repudiation.
- **O26** — may the parent force a new version of an already-approved unit
  submission?
- **O28** — for `AVG`, do missing child facts reduce the denominator, represent
  zero, carry forward, or invalidate the aggregate?
- **O33** — are Univer's negative-width console warnings acceptable during the
  demonstration?
- **O34** — does approval legally happen in TIDE or in an external e-office
  system, and where does R6 immutability attach?
- **O3b/O13/O14/O15/O16/O17** — classification, namespace/infrastructure,
  Keycloak mapping, network policy, PITR, environment topology. Client-facing
  wording is in `PLAN-PoC-Pilot.md` §B3.

*(O26, O28, O30, O33 and P9 appear in no decision record. Do not drop them from
this file without writing them into one first.)*

---

## Lessons retained because they are not yet rules

**A red gate hides everything after it.** F24 sat on `main` because F21 stopped
the delivery script two legs earlier. "Known red for one reason" does not mean
the later proofs pass.

**A prediction coming true does not confirm its mechanism.** Delivery went green
after F28 was *rejected*; crediting its hypothesis would have been false,
because none of its code shipped.

**Read a hash for exactly what it covers.** F29's artefacts proved compiled SQL
and EXPLAIN shared parameters *within one database*; they proved nothing about
input identity across databases.

**The delivery script's ERR trap is diagnostic, not its verdict.** A printed
`FAILED at line N` may be a probe the script catches and retries. Only the final
line distinguishes `completed and cleaned up` from `cleanup completed after
failure (exit N)`.

**A fixture can gain one property while quietly losing another.** The
1/2/4-billion witness made every subset sum distinguishable and simultaneously
lifted two units above minimum cash, so they stopped exercising the
mandatory-explanation predicate. Keep a separate witness per property.

**Performance probes are product-critical code and need the same adversarial
control as product code.** Pipeline exit codes, stale browser DOM, undisposed
engine sessions, stale workbook artefacts and stray workers have each produced
plausible but false findings.
