# BRIEF F45 — repair the F35 concurrency gate B2 outran

**Version 3.** v1 (`ee4fd78`) and v2 (`aec72fd`) were each reviewed and each
returned `NO-GO` — five blockers and two advisories, then five and two again,
**all fourteen upheld after I checked them against the source**. Two review
rounds is this project's limit, so v3's corrections are inline and this version
ships. Target model: **luna**. Repair round on `deploy/delivery-test.sh`;
nothing here touches product source.

**This round does not run without the founder's authorisation.** See
"Authorisation".

## Revision

This is **v3**. Written against `aec72fd` on `main`; the commit adding this
revision sits on top, adding only this document.

## The leg that is red, named exactly — v2 named its neighbour

**`main` fails `deploy/delivery-test.sh` since the F44 merge.** I ran both
sides, same machine, same session, ingress `18080`:

| | revision | exit | high-water sessions | `elapsedMs` | samples |
|---|---|---|---|---|---|
| before B2 | `51711cc` | **0** | **2** | 15,731 | 8 |
| after B2 | `7d6e0ca` | **1** | **1** | 4,623 | 3 |

The failing leg is **`f35_observe_forced_failure`**, called at
`deploy/delivery-test.sh:5519`. **Its** poll delay is the literal `sleep 2` at
**`:2217`**, and **its** assertion is at **`:2246`**:

```sh
if [ "$F35_FORCED_MAX_RESOLVER_SESSIONS" -ne 2 ]; then
  f35_add_invalid_reason 'RESOLVER_CONCURRENCY_NOT_TWO'
fi
```

**v2 authorised changing `:808` and called `:1215` "the real sleep". Both belong
to `f36_observe_valid_submit`, a different observer.** A round following v2
would have repaired F36 and left `main` red — the round would have reported
success while the thing it existed to fix stayed broken.

That is this project's most repeated defect and I have now committed it inside
the fix for it: v1's review told me the cadence was a set and I named two more
sites without asking **which observer owns them**.

**Both observers are in scope, named separately:**

| observer | called | sleep | exact-two assertion | other `2000` sites |
|---|---|---|---|---|
| `f35_observe_forced_failure` | `:5519` | `:2217` | `:2246` | `:602` |
| `f36_observe_valid_submit` | later | `:1215` | `:808` | `:756`, `:1017`, `:1574`, `:1697`, `:1867` |

Q1 and Q2 below target **F35**. F36 must be **preserved or separately adapted**,
and the report says which.

## Why the gate is red, and what this round may not claim

Exact-two is **not** a D28 invariant. D28 item 3 defines
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` as a load-shed **ceiling** — at most two,
never at least two. `BRIEF-F35.md:209-213` says one *"means the intended race
was not exercised"* and that the summary is *"not a new permanent performance
threshold"*. `BRIEF-F36.md:133` calls these experimental-condition gates.

So a high-water mark of `1` is F35's own phrase for *the experiment did not
happen*, not for *the product broke*. B2 made the resolver roughly 17× faster,
and the abandoned inline recalculation can now finish before the queue worker
reaches the resolver at all.

**But this round cannot prove that, and v2 pretended it could.** v2's `F45_CAUSE`
offered `RACE_DISSOLVED` and `OBSERVER_TOO_SLOW`. Failing to observe an overlap
cannot establish that none existed, and the database observer returns a **count
of matching sessions** with no identities or lifecycle timestamps
(`deploy/delivery-test.sh:1141`). Establishing either label needs durable
per-attempt timestamps, which is product instrumentation and **Ask first**.

**`F45_CAUSE` is therefore deleted.** Q1 reports what was seen and claims
nothing about why. Naming a cause the evidence cannot reach is the substitution
this project's review prompt lists first, and v2 did it twice in one field.

## Authorisation — the round stops without it

Q2 requires changing what the delivery test fails on. `=== 2` is not a
performance threshold — F35 says so itself — so this is not the loosening
`AGENTS.md` forbids, but it changes what CI goes red on and that is the
founder's call.

**The implementing agent may not set `F45_AUTHORISED=YES` from its own
judgement.** The dispatch prompt must carry the founder's approval quoted with
its date. Without it in the prompt, set `F45_AUTHORISED=NO`, report only, and
stop.

## Q1 — observation, no cause

**Question:** in the post-B2 forced-failure scenario, is a natural overlap
observed?

**Method:** re-run `f35_observe_forced_failure` with its cadence lowered to a
pre-committed **`F45_Q1_POLL_DELAY_MS = 50`** — fixed here, before any run, and
not to be tuned after seeing results. Centralise that value: `:2217`'s literal
`sleep 2` and `:602`'s metadata must both derive from it, or the printed numbers
will agree while the observer still sleeps two seconds.

**Result:** `OVERLAP_OBSERVED` | `OVERLAP_NOT_OBSERVED` | `INVALID`.

**`OVERLAP_NOT_OBSERVED` is a legitimate outcome and fails nothing.** It does
**not** mean the race dissolved, and the report must not say it does.

## Q2 — the gate, and it needs three attempts, not two

**Question:** does the submit path admit **two** simultaneous recalculations and
**cap** at two?

**Two attempts cannot answer that**, and v2's Q2 could not: an unlimited limiter
admits the same two and passes. **Three concurrent attempts are required.**

| ceiling | expected |
|---|---|
| 2 | `attempted = 3`, `admitted = 2`, `waiting = 1` |
| 1 | `attempted = 3`, `admitted = 1`, `waiting = 2` |

**Two witness points, because one is unreachable.**
`submit-queue.service.ts:339` acquires the limiter **before** entering the
processor:

```ts
const release = await this.limiter.acquire();
try {
  await this.processor.process(job.data);
```

So a non-admitted attempt **never enters the recalculation** and can never reach
a barrier placed inside it. v2's P2 demanded both "two attempts reached the
barrier" and "one was shed" — mutually impossible. Separate them:

- **attempt-arrived**, *before* admission: the submission's job exists in
  pg-boss in `created` or `active`. Counted from the queue, not assumed from the
  number of POSTs the script made.
- **barrier-reached**, *after* admission: a PostgreSQL backend blocked on the
  barrier lock, i.e. `pg_stat_activity` with `wait_event_type = 'Lock'` against
  the barrier relation.

`admitted` = barrier-reached count. `waiting` = attempted − admitted.

## The barrier, specified here rather than delegated

v2 told the implementer to "specify all of it", which is design work handed off
as a requirement. Here it is.

- **Resource:** `fact_value`, held by the test in its own psql session:
  `BEGIN; LOCK TABLE fact_value IN ACCESS EXCLUSIVE MODE;` — held open, released
  by `COMMIT`. Every resolver read touches that table, so an admitted
  recalculation blocks there.
- **Why that table and not another:** `claimProcessing` writes `submission` and
  `submission_event`, not `fact_value` (D28 item 1), so the `PROCESSING` claim
  and the queue handoff still complete. **Prove that rather than assume it** —
  the report must show all three submissions reaching `PROCESSING` while the
  lock is held. If they do not, the barrier is on the wrong relation: report it
  and stop, do not go hunting for another table.
- **Choreography:** hold the lock; POST three submits in the background; wait
  until attempt-arrived reaches 3 or a **20 s** deadline; sample
  `pg_stat_activity` for barrier-reached; record both counts; `COMMIT` to
  release; wait for all three to terminate.
- **Fail-safe:** the releasing `COMMIT` runs from a shell `trap` on `EXIT` and
  `ERR`, so an aborted run cannot leave `fact_value` locked. State in the report
  that you watched the trap fire.
- **Observer start:** the observer must run **concurrently with** the POSTs. The
  live observer today starts only after the synchronous POST returns
  (`:5570`, `:5596`), so background the POSTs and start the sampler first.

## Pre-committed criteria

**P1 — the delivery test passes on `main` as it stands**, with B2 in the
resolver. One clean run, exit 0, ingress `18080`.

**P2 — the gate fails when the property fails, and the red is
distinguishable.** `RESOLVER_CONCURRENCY_NOT_TWO` is the reason string for
**every** non-two value — `:1648-1651` shows `1` and `3` both expect it — so a
broken observer returning `0` satisfied v1's control. Under
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS=1`, assert **all** of: `attempted = 3`,
`admitted = 1`, `waiting = 2`, and pod identity and terminal business outcome
still valid. Watched red, restored, both pasted.

**P3 — Q2 is deterministic.** Three runs, each a **complete disposable delivery
run or three independently issued fresh submissions** — the forced leg mutates a
submission through `PROCESSING` to a terminal state, so replaying the same row
is not a repetition. Report `attempted`/`admitted`/`waiting` **per run**, as
three triples, not a summary.

**P4 — F36 stays coherent.** `:1696-1697` asserts `maxActiveResolverSessions`
against `F36_PROBE_EXPECTED_SESSIONS` and pins the poll delay. **`PASS` is the
expected outcome.** `NOT_APPLICABLE` is permitted **only** if F36's leg is
structurally removed or replaced by this round — not because the implementer
judges it no longer relevant. If F36's leg still exists, P4 must pass.

**P5 — the suite.** `pnpm lint`, `pnpm typecheck`, `pnpm -F api test` — 59 files
/ 299 tests on `main` today.

```
F45_AUTHORISED=YES | NO
F45_Q1_POLL_DELAY_MS=50
F45_Q1_RESULT=OVERLAP_OBSERVED | OVERLAP_NOT_OBSERVED | INVALID
F45_Q2_RUNS=<three triples: attempted/admitted/waiting>
F45_Q2_CLAIM_REACHED_PROCESSING=3 | <integer>
F45_Q2_TRAP_WATCHED=YES | NO
F45_P1_DELIVERY_EXIT=<integer>
F45_P2_RED_WATCHED=YES | NO
F45_P2_CEILING_ONE_TRIPLE=<attempted/admitted/waiting>
F45_P3_THREE_OF_THREE=YES | NO
F45_P4_F36_PROBE=PASS | FAIL | NOT_APPLICABLE
F45_F36_LEG=PRESERVED | ADAPTED | REMOVED
F45_CADENCE_SITES_FOUND=<line numbers, per observer>
F45_CADENCE_CENTRALISED=YES | NO
F45_CLUSTER_WAS_PRESENT=0 | 1
F45_REGISTRY_WAS_PRESENT=0 | 1
F45_SUITE=PASS | FAIL
F45_VERDICT=GUARD_REPAIRED | LIMITER_REGRESSION_FOUND | INCONCLUSIVE
```

There is no `F45_CAUSE`. The round does not establish one.

## Verdict — exhaustive, first matching row

| # | condition | verdict |
|---|---|---|
| 1 | `F45_AUTHORISED=NO` | `INCONCLUSIVE` — report only, run nothing |
| 2 | any Q2 run under ceiling 2 shows `admitted < 2` with `attempted = 3` | **`LIMITER_REGRESSION_FOUND`** |
| 3 | any Q2 run under ceiling 2 shows `admitted > 2` | **`LIMITER_REGRESSION_FOUND`** |
| 4 | `F45_Q2_CLAIM_REACHED_PROCESSING` is not 3 | `INCONCLUSIVE` — the barrier is on the wrong relation |
| 5 | `F45_P2_RED_WATCHED=NO`, or the ceiling-one triple is not `3/1/2` | `INCONCLUSIVE` |
| 6 | `F45_P3_THREE_OF_THREE=NO` | `INCONCLUSIVE` |
| 7 | `F45_CADENCE_CENTRALISED=NO` | `INCONCLUSIVE` |
| 8 | `F45_P4_F36_PROBE=FAIL`, or `NOT_APPLICABLE` while `F45_F36_LEG` is `PRESERVED` | `INCONCLUSIVE` |
| 9 | P1 or P5 fails, or `F45_Q2_TRAP_WATCHED=NO` | `INCONCLUSIVE` |
| 10 | all of the above pass | **`GUARD_REPAIRED`** |

Rows 2 and 3 outrank everything and are the most valuable outcome this round can
produce. **`F45_Q1_RESULT` appears in no row** — it is an observation and
decides nothing.

## Scope

**May change:** `deploy/delivery-test.sh`, including F35's exact-two assertion
at `:2246` **once authorised**; and `founder docs/REPORT-F45.md` with its
results.

**May not change:** any product source; `apps/api/src/data/binding.repository.ts`;
any threshold in F44 or D66; anything under `founder docs/F43-baseline/`.

Product instrumentation — per-attempt identities or timestamps — is **Ask
first**, and is the only route to a cause claim. This round does not take it.

## Machine

Docker socket, k3d. **The founder's stack is up on 5432, 8080, 8081 and 9000 —
do not stop it**; use ingress `18080`.

**A correction to v1, and it is mine.** v1 said the script "left its k3d cluster
and registry behind on the success path". It does not. Cleanup deletes them
**only when the run did not inherit them** — `CLUSTER_WAS_PRESENT` and
`REGISTRY_WAS_PRESENT` are set at `:6012-6017` and gate the deletes at
**`:2745-2751`** (v2 cited `:2739-2740`, which is the Helm and namespace
deletion — also mine). My passing run on `main` inherited the cluster my earlier
failing run had left, so it correctly did not delete it. The open question is
why the **failing** run's cleanup did not remove it, and those deletes are
wrapped in `|| true`, so a failure there is silent.

I then deleted both by hand without checking those flags.

So: **record both flags before your run and the result of each delete after
it**, and **never delete a resource you did not create.**

`tools/agent/worktree.sh new f45-concurrency-guard`, then
`tools/agent/dispose.sh` and the two stray-worker checks in `AGENTS.md`. Never
set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Report

`founder docs/REPORT-F45.md`: the machine-readable block first, then Q1's
reading, Q2's three triples with the `PROCESSING` evidence and the trap, P2 red
and restored, the cadence sites **per observer**, F36's state, the
cluster/registry ownership record, and **what you could not do.**

## Ask first

Product instrumentation of any kind; running without the founder's quoted
authorisation; or if this brief contradicts `AGENTS.md`.

## Changed from v1

Five blockers and two advisories, all upheld.

1. **Exact-two is an experimental condition, not a D28 invariant** — D28 item 3
   is a ceiling, `BRIEF-F35.md:209-213` says one means the race was not
   exercised, `BRIEF-F36.md:133` calls them experimental-condition gates. v1
   routed that to `CONCURRENCY_REGRESSION_FOUND`.
2. **P2 accepted any non-two value**, because `RESOLVER_CONCURRENCY_NOT_TWO` is
   the reason string for all of them (`:1648-1651`).
3. **Faster sampling contradicted the measurement pair** — v1 demanded
   independence from sampling intervals and then offered sampling.
4. **The barrier was unspecified.**
5. **The verdict was not exhaustive.**
6. *(advisory)* P3 needed a fresh-state definition.
7. *(advisory)* The cleanup claim needed ownership evidence.

## Changed from v2

Five blockers and two advisories, all upheld. The first would have made the
round report success while `main` stayed red.

1. **v2 targeted the wrong observer.** The failing leg is
   `f35_observe_forced_failure` (`:5519`), whose sleep is `:2217` and whose
   assertion is `:2246`. v2 authorised changing `:808` and called `:1215` the
   real sleep; both belong to `f36_observe_valid_submit`. v1's review had
   already told me the cadence was a set, and I named two more sites without
   asking which observer owned them. Both observers are now tabled separately.
2. **Q1 could not separate its two cause labels**, and the observer returns a
   count with no identities or timestamps (`:1141`). `F45_CAUSE` is deleted; Q1
   reports `OVERLAP_OBSERVED | OVERLAP_NOT_OBSERVED | INVALID` and claims
   nothing. The 50 ms cadence is now a normative header field rather than a
   number mentioned in prose.
3. **Q2 proved admission, not the cap.** Two attempts pass under an unlimited
   limiter. Three attempts now, with expected triples for both ceilings. And
   P2's state was unreachable: `submit-queue.service.ts:339` acquires the
   limiter before entering the processor, so a non-admitted attempt never
   reaches a barrier inside the recalculation. Two witness points now —
   attempt-arrived from pg-boss, barrier-reached from `pg_stat_activity`.
4. **The barrier was still delegated.** It is specified here: relation, lock
   statement, why `fact_value` and not another table, the choreography, the 20 s
   deadline, the trap-based release, and the requirement to prove all three
   submissions still reach `PROCESSING`.
5. **The header could publish unsupported states.** `F45_AUTHORISED=NO` now maps
   to `INCONCLUSIVE`; Q2's counts are three triples rather than scalars; P4's
   `NOT_APPLICABLE` is admissible only when F36's leg is actually removed or
   replaced, checked against `F45_F36_LEG`.
6. *(advisory, taken)* The cleanup citation is `:2745-2751`, not `:2739-2740`.
7. *(advisory, taken)* v2's changelog said seven findings and listed eight. The
   v1 review was five blockers and two advisories; the list above is seven.
