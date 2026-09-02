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

## Current state — 2026-09-02

**Two PoC tags are frozen and neither may move:** `poc-demo-1` (`e375657`) and
`poc-demo-2` (`84caf1c`, the founder-selected D65 + redesigned-UX demonstration,
rehearsed by browser on its exact SHA). Any intentional change to demo seed,
scripts, accounts, periods, template values or frozen UAT expectations is **Ask
first**, and pilot code must not quietly turn either PoC into an acceptance
fixture.

Gate 1 and Gate 2 are closed; D65 is merged. **Sequence, owners and blockers live
in `founder docs/TODO-DEPENDENCIES-2026-08-31.md`** — maintain them there.

### The resolver line F38–F48 — only what the reports do not carry

Write-ups: `REPORT-PERFORMANCE-LINE-F38-F46.md`, `REPORT-F47.md`,
`REPORT-F48.md`. Only what is not in them:

**B2 is product source** — `coarse_candidates` in `binding.repository.ts` is the
`LATERAL DISTINCT ON` form, on **both** entry points. F48 proves `fromDatabase`
and `fromTransaction` run the same SQL, so the pre-F44 note that "B2 never runs
on the write path" is dead; it described F41's measurement decorator only.

**`STRUCTURAL_CEILING = 460_000` is not a B2 number** — it sums the *maximum*
loops per partition, so reading it as B2's cost concludes the opposite.

**Auto-analyse still flips the plan; B2 made it not matter, not go away.** It
fires around the **fourth** org-structure version — an ordinary reorg. The slow
plan is not production's default and the table is not permanently unanalysed; I
asserted both and both were wrong.

**Exact-two concurrency in F35 is a validity witness, not a D28 invariant** — D28
defines a load-shed *ceiling*, so one session means the race was not exercised.

**The queued path's cost was a two-second poll, and the line is closed — F49
through F55, 2026-08-31 to 09-01.** Full write-ups in `REPORT-F49.md` through
`REPORT-F55.md`; only what those do not carry:

- **The poll is a `work()` option, not a constructor option.** `checkWorkArgs`
  re-applies pg-boss's 2,000 ms default to the options passed to `work()`, and
  nothing reads the constructor's value. Setting it on `new PgBoss({...})` does
  nothing, silently.
- **`notify` alone is 25× worse, not equivalent.** `beenNotified` resets before
  each fetch, a backlog produces no new NOTIFY, and `notifyPollingInterval`
  defaults to `max(30000, base)`. Measured: 29,203 ms between jobs.
- **`createQueue` is `ON CONFLICT DO NOTHING`** — its options are discarded for
  any queue that already exists. Call `updateQueue` too, and prove it with
  behaviour, never with an argument assertion.
- **Memory was never the constraint.** Admission 1→4 spans **3.97 Mi**; idle
  baseline is 131 Mi and C3's marginal cost is 13–17 Mi. Four rounds treated it
  as the deciding variable.
- **A pod holds 30 connections** — Kysely 10 plus two pg-boss pools that build
  their own and were invisible from the chart. The formula PTSC provisions
  against lives in `deploy/database-roles.md`.

**Three fixtures in this line were green when they should have been red**, and
all three were holes in my specification, not in the work: F53's timer fixture
passed with a `setTimeout` (one advance, then shutdown — a one-shot satisfies
it); nothing guarded schema → `AppModule` → `new PgBoss`, so `AppModule` could
hardcode a value with both existing guards green; and an F52 sweep point could
report `VALID` while its queued work never finished. **Ask of a fixture what
wrong answer it still accepts — including one a review handed you.**

Hardware can be requested to fit the need (founder, 2026-08-31), so we choose
the envelope, measure it and hand PTSC the requirement — B1.5, done 2026-09-01.

### Since the line closed

**Any asset added to the web image needs a `container-licences.json` entry**
with a notice file beside it, or the `images` job goes red. Brand PNGs live in
`apps/web/public/brand/`; the light-surface constraint is a comment in
`styles.css`.

**B2.3 and B2.4 are closed** (F47, F53, F54). `/readyz` checks the database
live, requires `submitStartup === 'connected'`, and carries a **runtime
heartbeat** beside `startup` — `boss.getQueue()` every 60 s on both queues,
returning the backlog counts from the same call. The heartbeat **reports and
does not gate**, deliberately: with one replica a second gate driven by a
periodic probe turns a blip into a continuous 503.

**B2.8, found by F47 and deliberately unfixed:** `submit-coordinator.service.ts`
commits `PROCESSING` before it enqueues, `enqueue` throws `QUEUE_UNAVAILABLE`,
and the only reconciler runs inside the queue service after the boss starts, so
with pg-boss down a load-shed submit can strand. `submission` is **Ask first**.
F53 narrowed it — `/readyz` no longer reports ready through the ~31 s retry
window — but the two-commit gap is still there.

**Cash-flow consolidation is `FULL` regardless of `ownership_pct`** (PTSC via
founder, 2026-09-01), so the resolver's unweighted `SUM` is correct, not
provisional. F55 refuses `method <> 'FULL'` at issuance because nothing
implements the other two. **There is still no way to correct an approved
submission** — `supersedes_id` has no writer — and the founder chose manual
database correction meanwhile, which makes B2.6's runbook a pilot blocker.

**`MAX_UNANALYSED_SPREAD = 0.2` is unstable and only mitigated** — one bounded
retry, threshold untouched; if it recurs it deserves its own round.

**Every brief goes through a second model, and it keeps paying.** F47 and F48
returned ten upheld blockers, four of them repeats of faults already in
`CLAUDE.md`; F49's review found the queue-drain premise above was wrong. Do not
drop the step.

### PoC readiness

PoC 2's story was walked on its exact frozen SHA, including D65's negative and
positive paths, consolidation refresh, cross-template flow, provenance, both
downloads and the redesigned desktop screens
(`founder docs/REPORT-POC-DEMO-2-2026-08-28.md`). The earlier full E2E record is
in `founder docs/REPORT-UAT-E2E-2026-08-24.md`.

PoC performance is visible but not blocking under the measured demo shape, and
the demo database leaves `entity_edge` **unanalysed** — the fast side of the plan
flip. This does **not** clear pilot performance.

**The demo has a shelf life.** `demo-up.sh` derives next month and
`working_calendar` ends 2026-12-31, so it refuses from 2026-12-01. Extend it only
with real 2027 holiday and Tết dates — inventing them is the kind of wrong seed
data nobody finds.

The SPA was redesigned 2026-08-27 and accepted for the **desktop** PoC only. It
is **not** enterprise-ready on mobile; that debt is in `UX-FINDINGS.md`.

### Pilot scope, still open

The founder's intended pilot is parent plus 17 units; the **signed scope says
parent plus three**. Changing that promise is **Ask first** — raise it with the
client before treating 18 entities as committed scope.

B3.2 (security classification) and B3.3 (namespace versus separate
infrastructure) are running on the **founder's assumptions, not PTSC's answers**
— level ≤ 2 and a namespace in the existing cluster. Re-ask both before signing
the pilot contract. Build nothing that makes an upgrade to level 3 harder.

### Local runtime

The founder's Mac uses `fnm`: TIDE and its subdirectories select Node `22.18.0`
from `.nvmrc`; elsewhere the default is Node `26.5.0`; pnpm is `11.18.0`. A fresh
non-interactive shell does **not** pick this up — run `eval "$(fnm env)"` before
`pnpm test`, or the preflight fails on the Node version rather than on anything
real.

---


## Performance evidence that still governs F31

`resolveBindings` runs on every form open, submit, approval and export. All
figures come from fresh private PostgreSQL 17 databases with the real
101-binding demo workbook. **Conditions matter: never combine numbers from
different volumes, statistics states, Node versions or sessions.**

### What is established

- The pathology is the planner's treatment of a **three-row `entity_edge`
  table**, not a large hierarchy table. Adding only `ANALYZE entity_edge` flips
  the plan; catalogue-wide `ANALYZE` is **not** a repair — it made one volume
  ~33× slower, so routine DBA maintenance could expose the bad plan.
- Non-monotonic results are three distinct plan shapes, not noise. More data did
  not make one plan faster; it selected another plan.
- The residual looks like **fixed execution cost** (~30 ms). Attribute that
  constant before changing SQL; join method, sort and JIT are hypotheses.

### Candidates that failed and must not be relabelled

- **F30** collapsed the worst cell from 13,295 ms to ~88 ms and still **failed
  the pre-committed 1.25 gate** (ratios 1.372/1.332/1.324; one unanalysed volume
  regressed beyond 1.25×). Product source was restored byte-identical; only
  evidence and instruments merged. **Do not loosen 1.25 and do not call this a
  near-pass.** It is both a useful shape and a failed candidate.
- **F32** and **F33** both failed the unchanged gates and were restored.

### What F34–F36 settled

F35 proved a **real** worker failure (`57014` under the 500m PostgreSQL cap),
not a blind poll message; F36 supports **observer amplification** under that
runner condition without proving a sole cause. F45 rebuilt both delivery legs —
read them there.

### Measurement cautions specific to this work

- `EXPLAIN ANALYZE` adds 14–55% overhead on plans with millions of node
  executions. Time the statement separately.
- **A plan rewrite can delete the node a structural counter locates.** Zero may
  mean "unmeasurable", not "fixed".
- The submit-size probe is narrower than its name: one bound cell per binding,
  no formulas or labels. It measures resolution and fact writes, **not** a
  5,000-cell workbook — do not extrapolate it linearly.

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
`FAILED at line N` may be a probe it catches and retries; only the final line
distinguishes `completed and cleaned up` from `cleanup completed after failure`.

**A fixture can gain one property while quietly losing another.** The
1/2/4-billion witness made every subset sum distinguishable and simultaneously
lifted two units above minimum cash, so they stopped exercising the
mandatory-explanation predicate. One witness per property.

**Performance probes are product code and need the same adversarial control.**
Pipeline exit codes, stale browser DOM, undisposed engine sessions, stale
artefacts and stray workers have each produced plausible but false findings.
