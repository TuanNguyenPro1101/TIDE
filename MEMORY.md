# MEMORY — working state and lessons

**Not a rulebook.** Rules live in `/AGENTS.md`, reasons in
`founder docs/ENGINEERING-DECISIONS.md`, and sequence in
`founder docs/ROADMAP.md`. This file holds current state that Git cannot show
and lessons that have not yet become a rule or a guard.

Read it at the start of a session. Update it before handing the project back.

## Curation

1. Promote a hardened lesson to the owning `AGENTS.md`, then delete it here.
2. Do not restate facts that a source file, test, commit message or decision
   record already says. Link to the source instead.
3. **Hard ceiling: 300 lines**, authorised by the founder on 2026-08-24. Aim
   below 250 so a working round has room. Never split this file or raise the
   ceiling as a substitute for curation.
4. Date state that can expire. Delete it when it stops being true.
5. Keep one register per subject: product/UX debt is in
   `founder docs/UX-FINDINGS.md`; PoC and pilot work is in
   `founder docs/PLAN-PoC-Pilot.md`.

---

## Current state — 2026-08-27

The PoC delivery is frozen at tag `poc-demo-1` (`e375657`). Later pilot and
measurement commits do not move or retag it. Gate 1 and Gate 2 are closed; the
current critical paths are in `founder docs/PLAN-PoC-Pilot.md`.

**Founder boundary, 2026-08-25:** D65 and every later engineering round must
leave the frozen demonstration usable and must never move or retag
`poc-demo-1`. Each brief names the demo surfaces it may not change and requires
a round-base diff proof. Any intentional change to demo seed, scripts, accounts,
periods, template values or frozen UAT expectations needs separate founder
approval; pilot code must not quietly turn the PoC into its acceptance fixture.

F36 is accepted and merged locally. CI run `33036028687` on exact feature SHA
`3ec6629` passed all four jobs. With zero pre-terminal detail GETs, the exact
valid-submit job completed in 33.2 s, reached `SUBMITTED`, sampled the required
two resolver sessions, retained stable pods and allowed one final HTTP 200
detail read. Replay and every later delivery proof passed; cleanup completed.
This supports observer amplification under that runner condition but does not
prove a sole cause or clear pilot capacity. F36 changed only the delivery
instrument, not product performance or thresholds.

F37 Round 1 is **INVALID and not merged** (`feature/f37-pilot-capacity` at
`2b207b2`). Its burst recycled non-current versions over only three logical
coordinates, so C2–C4 are not pilot capacity evidence. The founder authorised
R2 to insert distinguishable neutral source facts in private test databases so
five/17 different current unit submissions can be measured honestly; product,
schema, seed, demo and thresholds remain out of scope.

D65 is accepted locally and merged. The complete delivery path passed on
acceptance revision `6da981b`: partial consolidation refused submit at 2/3,
full refresh pinned exact current A/B/C, approval reached `APPROVED`, both
exports and every later proof passed, and cleanup completed. Implementation
begins at `e409a8b`; merge is `f8c22a0`. The frozen PoC tag and its demo
seed/scripts were not changed.

### PoC readiness

The full story was walked on the frozen SHA, including consolidation refresh,
cross-template flow, provenance and both exports. Evidence is in
`founder docs/REPORT-UAT-E2E-2026-08-24.md`; the audience path is in the plan.

PoC performance is visible but not blocking under the measured demo shape. The
demo database leaves `entity_edge` unanalysed; median detail-open was 292.2 ms
for the recorded browser condition. This does **not** clear pilot performance.

The demo has a shelf life. `demo-up.sh` derives next month and
`working_calendar` ends 2026-12-31, so it refuses from 2026-12-01 when next
month is 2027-01. Extend it only with real 2027 holiday and Tết dates.

### Pilot critical path

The founder's intended pilot is parent plus 17 units, while the signed scope
says parent plus three. Changing that promise is Ask first; raise it with the
client before treating 18 entities as committed scope.

Start B3.2 (security classification) and B3.3 (cluster namespace versus
separate infrastructure) immediately; both can reshape architecture.

Do not open pilot until the blockers named at the end of
`PLAN-PoC-Pilot.md` are closed. D65 consolidation completeness is closed. The
remaining repository-critical work is performance at the 18-entity shape, a
real restore exercise, the approval matrix, and a named data steward.

### Local runtime

On 2026-08-26 the founder's Mac was configured with `fnm 1.39.0`: TIDE and its
subdirectories select Node `22.18.0` from `.nvmrc`, while directories without a
version file use the default Node `26.5.0`; pnpm is `11.18.0`. This removes the
host-engine warning but does not accelerate ARM64-to-amd64 image builds or k3d
dependency startup.

---

## Performance evidence that still governs F31

`resolveBindings` is on every form open, submit, approval and export. Its cost
has been measured against fresh private PostgreSQL 17 databases using the real
101-binding demo workbook. Conditions matter; do not combine numbers from
different volumes, statistics states, Node versions or sessions.

### What F29 established

- The pathology depends on the planner's treatment of a three-row
  `entity_edge` table, not on a large hierarchy table.
- With five reference tables analysed, adding only `ANALYZE entity_edge`
  changes the plan. At 1,159 facts it moved fact probes 725 → 381,570 and
  `entity_scope` loops 1 → 3,634.
- The non-monotonic measurements are three plan shapes: 159 facts is on the
  381,570-probe side, 359 on a 69,195-probe middle plan, and 1,159 on the
  725-probe island. More data did not make one plan faster; it selected another
  plan.
- Catalogue-wide `ANALYZE` is not a repair. It made 1,159 facts about 33×
  slower, and routine DBA maintenance could therefore expose the bad plan.
- F21 does not reproduce through the full delivery test on this laptop. CI-side
  plans and wait states remain the authority for the runner-only failure.

### What F30 established

F30 built explicit materialised normal and coarse coordinate relations without
changing the shared period helper. Equality, including duplicate input, held.
The candidate collapsed the worst measured cell from 13,295 ms / 49,961,775
shared blocks to about 88 ms / 3,893 blocks, and made all six cells flat at
88–122 ms.

It still failed the pre-committed gate and was restored byte-identical:

- symmetric statistics ratios were 1.372 / 1.332 / 1.324 against 1.25;
- 1,159 unanalysed regressed 71.482 → 121.028 ms, beyond 1.25×;
- the improvement target missed in every unanalysed cell;
- product source was restored; only evidence and instruments merged as
  `76a9d41`.

Do not relabel that as a near-pass and do not loosen 1.25. It is both a useful
shape and a failed candidate.

The residual looks like fixed execution cost: unanalysed is about 30 ms slower
than analysed at all three volumes with the same buffer counts, while planning
is only 2.3–2.4 ms. F31 should attribute that constant before changing SQL.
Join method, sort, JIT and materialisation overhead are hypotheses, not findings.

F32's scoped materialised relation did not isolate its two consumers: they ran
3,634 and 5,959 loops. F33's two-statement boundary was snapshot-safe only
under an explicit `REPEATABLE READ` transaction and failed the unchanged
performance gates. Both product candidates were restored; neither shipped.

F34 is accepted and merged as `2298138`. CI run `32947390944` measured the
fresh 159-fact resolver on the bare GitHub runner at 5,095 ms with the same V2
fingerprint as local, so neither the runner class alone nor a plan flip explains
F21. Delivery still failed: forced timeout created abandoned inline, queue-worker
and detail-poll resolver calls together; all hit `57014` under the 500m
PostgreSQL cap and the reconciler returned `WORKER_LOST`. F35 must distinguish
observer amplification from inline/worker contention before any more SQL work.

F35 is accepted and merged locally. Its first feature push exposed that the
success summary covered only the minimum-cash leg while a later valid submit
failed without redacted evidence; the follow-up added an exact-row classifier.
Run `33024265612` then proved it: job state `failed`, output `57014`, exact
claim, current `DRAFT`, terminal/latest event `WORKER_LOST`, no invalid reason.
This is a real worker failure, not a blind poll message. It still does not prove
whether the valid leg's own detail polling is causal, because that polling ran
four expensive materialisations while the worker recalculated. Re-running the
same revision cannot answer that question; F36 is the one zero-detail run.

The roadmap's trigger has already fired: F25 measured 6,309 ms for detail and
7,089 ms for submit at 19 entities, over the 2–3 s boundary. The old 221 ms
engine figure excluded `resolveBindings`; it cannot clear the real path.

The submit-size probe is narrower than its name: 101/300/600/1,000 bindings
measured 761/1,575/4,373/11,589 ms on M4 ARM64, but the fixture has one bound
cell per binding and no formulas or labels. It measures resolution and fact
writes, not a 5,000-cell workbook. Do not extrapolate its rising cost linearly
or compare it directly with the workbook-cell threshold.

Two measurement cautions remain specific to this work:

- `EXPLAIN ANALYZE` adds 14–55% instrumentation overhead on plans with millions
  of node executions. Use separate wall timing for the statement cost.
- A plan rewrite can delete the node a structural counter locates. Zero may
  mean “unmeasurable”, not “fixed”; F29 Round 3 saw this for both
  `entity_scope` and fact-partition probes.

---

## Consolidation and submission policy

**D65 policy was fully ratified by the founder on 2026-08-25; implementation is
not yet accepted.** Issuance still creates a visible `CONSOLIDATED/DRAFT` work
item and explicit refresh may show partial figures. Submit and approval are both
blocked until the pins exactly match every current approved direct child under
the submission's `hv_id`; approval rechecks atomically. Refresh stays manual,
and an approved historical consolidation stays frozen after a child revision.

The refresh action is what pins child versions. Approval alone pins nothing.
The proven demonstration sequence is: approve all units → `Làm mới dữ liệu hợp
nhất` → verify every child pinned at version 1 and none missing → submit/review/
approve the consolidated submission.

The 1/2/4-billion witness made every subset sum distinguishable and proved B35
at 7 billion. It simultaneously put two units above minimum cash, so those two
no longer exercised the mandatory-explanation predicate. A fixture can gain one
property while quietly losing another; retain a separate witness for each.

Do not reopen settled policy without a new client fact:

- D64: return/resubmit stays the same version; only approved → draft creates a
  new version.
- D62/P9: the parent reviews and returns unit submissions; each unit approves
  its own. The parent approves the consolidated submission, not a unit's.
- D52/O30: a blank owning input writes no new fact and does not retract an old
  INSERT-only fact; explicit zero plus reason is the available correction.
- O23/O24/O25: templates will be configured with the client. Do not resume
  reverse-engineering historical workbook quirks as product requirements.

---

## Security and operations boundaries

S5 removed the schema-owner URL from the API pod environment and added a
runtime privilege proof for UPDATE/DELETE/TRUNCATE on both append-only tables.
The full local delivery run passed before merge and the guard's two negative
controls were watched red.

S5 deliberately did not close:

- Helm release history retains the old Secret value; rollback to a pre-S5
  revision restores the vulnerable manifest. Purging history requires rotation
  and an operator decision.
- `automountServiceAccountToken` remains unset, so the API pod receives the
  default ServiceAccount token.
- The credential enumerator ran with one API replica; its all-pod path is not
  yet exercised at N > 1.

The rest of the operational blockers — meaningful health/readiness, queue
metrics, WAL/PITR restore rehearsal, incident runbook and on-call ownership —
belong only in `PLAN-PoC-Pilot.md` §B2.

---

## Live debt and open client questions

`founder docs/UX-FINDINGS.md` is the sole debt register. Do not copy its list
here. Important demonstration rough edges include the accepted horizontal grid
scroll, Univer's positive tabindex and negative-width console warnings; use the
register for current status.

Open policy questions that can change architecture:

- **O12:** which signing provider/API, certificate ownership, number of signers,
  and what object is legally signed. The audit hash chain is not legal
  non-repudiation.
- **O26:** may the parent force a new version of an already-approved unit
  submission?
- **O28:** for `AVG`, do missing child facts reduce the denominator, represent
  zero, carry forward, or invalidate the aggregate?
- **O33:** are Univer's negative-width console warnings acceptable during the
  demonstration?
- **O34:** does approval legally happen in TIDE or in an external e-office
  system, and where does R6 immutability attach?
- **O3b/O13/O14/O15/O16/O17:** classification, namespace/infrastructure,
  Keycloak mapping, network policy, PITR and environment topology. The current
  client-facing wording and blockers are in `PLAN-PoC-Pilot.md` §B3.

---

## Lessons retained because they are not yet rules

**A red gate hides everything after it.** F24 sat on `main` because F21 stopped
the delivery script two legs earlier. “Known red for one reason” does not mean
the later proofs pass.

**A prediction coming true does not confirm its mechanism.** Delivery became
green after F28 was rejected; crediting F28's `ANALYZE` hypothesis would have
been false because none of its code shipped.

**Read a hash for exactly what it covers.** F29 artefacts proved compiled SQL
and EXPLAIN used the same parameters within one database. Different databases
had different parameter hashes, so the hash did not prove cross-database input
identity.

**The delivery script's ERR trap is diagnostic, not its verdict.** A printed
`FAILED at line N` may be a probe the script catches and retries. Only the final
line distinguishes `completed and cleaned up` from `cleanup completed after
failure (exit N)`.

**Do not infer a product defect from a surprising measurement until the probe
has a control.** Pipeline exit codes, stale browser DOM, undisposed engine
sessions, stale workbook artefacts and stray workers have all produced plausible
but false findings. This general habit is in `AGENTS.md`; what remains here is
that performance probes themselves are product-critical code and need the same
adversarial control.
