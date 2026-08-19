# Adversarial repository audit — prompt for Codex

You are auditing the **TIDE** repository. Your job is to find what is weak,
unfinished, or quietly wrong. **You are not writing code and not fixing
anything.** A patch is not the deliverable; a defensible finding is.

Read `/AGENTS.md` first, then the `AGENTS.md` of any package you inspect. They
are the normative rules and they tell you which areas are danger zones.

---

## Revision and current state, so you do not waste effort

Audit `45d6668`. `origin/main` is `cba7d5f`; four commits are local and unpushed
and all four are documentation. **CI is green on `cba7d5f`** — all four jobs,
including `Kubernetes delivery path`.

Local verification as of 2026-08-18: `pnpm -F api test` 46 files / 242 tests,
`pnpm -F web test` 106, lint and typecheck clean, and
`TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh` exit 0.

**A green suite is the starting point of this audit, not its conclusion.** This
repository has shipped, more than once, a green suite over a real defect: 27
green tests over an application that answered only `/healthz`; a guard that
walked every cell of one workbook while the second workbook held the defect; a
reconciler whose only query had never met a database. Assume the same class of
hole is still present somewhere and go find it.

---

## Rules of engagement

- **Report, do not fix.** No commits, no branches, no edits to source. If you
  must run something to prove a point, run it and leave the tree clean.
- **Every finding carries `file:line` and either a reproduction or a named
  control.** "This looks fragile" is not a finding. "Delete this predicate and
  test X still passes" is.
- **Mark anything you could not verify as `UNVERIFIED`, explicitly.** A
  confident wrong finding costs us a whole round; an honest "I suspect this and
  here is why I could not prove it" costs nothing and is welcome.
- **Style is not a finding. Boundary violations are.** Do not report naming,
  formatting, file layout, or how you would have written it.
- **Danger zones are read-only for you**: `packages/db/`, `apps/api/src/data/`,
  `packages/calc-engine/`, consolidation and roll-up, freeze-on-approve,
  snapshot pinning, the audit hash chain. Read them closely — that is where the
  expensive defects live — but change nothing.
- **Do not stop anyone's containers.** Docker may be down; if you need a
  database, say so in the report rather than starting or killing services you
  did not create. `demo-up.sh` binds 8080/8081/5432/9000; the delivery test can
  be moved with `TIDE_INGRESS_PORT=18080`. Never set `TIDE_KEEP_CLUSTER=1` or
  `TIDE_KEEP_IMAGES=1`.

---

## Already known — do not re-report these

The single technical-debt register is the last section of
`founder docs/UX-FINDINGS.md`. Read it before you start. Open items today:

1. A failed submit does not announce itself — no polling, and no banner when the
   submission returns to `DRAFT`. Shape decided 2026-08-18, deliberately not
   scheduled.
2. The liquidity report defaults to the most recently issued period, which is
   the one nobody has reported in.
3. Four browser tabs in one profile cannot hold four Keycloak sessions.
4. `INSERT ... RETURNING NULL::text AS actor_name` — an event returned straight
   from a mutation always reports a null actor name.
5. The i18n key `historyActorTechnical` is orphaned.
6. Univer emits `tabindex="1"`, so the grid takes focus ahead of reading order.
7. A stale idempotency token can replay across a second `RETURNED` cycle
   (`ENGINEERING-DECISIONS.md` §5c, hedge 5).

Repeating any of these is not a finding. **Finding a second instance of one of
them somewhere else is.**

---

## Lens 1 — try to falsify what the repo claims about itself

This is the main body of the work. Each claim below is asserted somewhere in
this codebase. Attack it. For each, either produce the counter-example or state
plainly that you tried and it held.

1. **`fact_value` is INSERT-only** (#1, D4, D45). Grants revoke `UPDATE`/`DELETE`
   from the app role. Is there any path — a view, a trigger, a migration, a
   different role, a `DELETE` cascade from a parent table — that removes or
   rewrites a fact?
2. **`tenant_id` is enforced in one data-access layer** (#2, D11). Find a query
   in `apps/api/src/data/` with a missing tenant predicate, or a join whose
   `ON` clause does not carry tenant on both sides, or an aggregate computed
   over a wider set than the rows it summarises.
3. **Approved data is immutable** (R6). Find a path that changes an approved
   submission's figures, or that lets a later correction at the same coordinate
   alter a consolidation that was already approved.
4. **Figures entering approval are recalculated by the server** (R5). Find a
   route where a value the browser supplied reaches a fact, a snapshot, or an
   export without passing through server recalculation.
5. **Consolidation pins each child by its own snapshot watermark**, not merely
   by submission id. Construct the sequence — correction after approval, a child
   resubmitting, a hierarchy version change — that makes a pinned parent figure
   move.
6. **The audit hash chain cannot be broken from the application role** (D13).
   Try it as `tide_app`, not as the owner.
7. **No `@univerjs/*` outside `packages/calc-engine/` and `packages/grid/`**
   (#7). Including transitive re-exports and type-only imports.
8. **Every visible string goes through i18n** (D29). Including strings in
   errors, exports, PDFs, and anything the container writes at boot.
9. **The delivery test proves the paths that matter.** Name a path that exists
   in the product and has no proof in `deploy/delivery-test.sh`. Four rounds
   have shipped green and undeployable for exactly this reason.
10. **Licence and dependency guards see everything they claim to.** They read
    `pnpm licenses list`; find something that ships in an image and never
    appears there.

---

## Lens 2 — the pilot path, which the demo never touches

The demo is one machine, three units, one API replica, one person clicking. The
pilot is 18 member units, ~5,000 users, and a deadline everybody hits at once.
**Find what only breaks on the second one.**

Specific places worth your suspicion, with the numbers as they stand:

- `SUBMIT_MAX_CONCURRENT_RECALCULATIONS` is process-local and defaults to **2**;
  the Helm chart runs **one** API replica.
- The pool's `statement_timeout` is **30 s**
  (`packages/db/src/database.ts:38`), and submit latency was measured at
  **101 bindings 761 ms · 300 → 1,575 · 600 → 4,373 · 1,000 → 11,589 ms**, with
  cost per binding *rising*. The §5b budget is p95 < 2 s, hard 3 s. **Do not
  propose loosening any of these numbers** — say what breaks first.
- pg-boss workers, the submit queue and the export queue, and what happens when
  two API pods run both.
- The reconciler added by D3 runs every **60 s** and calls `findJobs` on the
  whole queue. What does it cost with a real backlog, and what happens if two
  replicas run it at once?
- Period close: `working_calendar`, `due_at`, and the progress query under
  eighteen units × two templates × six periods.

---

## Lens 3 — tests that pass for the wrong reason

Pick the **five most load-bearing tests** in the repository — the ones whose
failure would stop a release. For each, answer one question:

> *What wrong answer would this test still accept?*

Then, where you can, prove it: break the source on purpose, run the test, and
report whether it went red. Restore afterwards. This repository's own rule is
that a fixture which cannot tell the right answer from the wrong one is not a
fixture, and it has been violated at least four times.

Pay particular attention to fixtures whose decoy is indistinguishable — a
foreign tenant with no data to leak, an authorisation subject with nothing to
hide, a second document that is a byte copy of the first.

---

## Lens 4 — rules that could be machine-enforced and are not

`/AGENTS.md` says plainly: *if a rule here could be checked mechanically but
isn't, say so — that is worth more than the feature you were asked for.*

Go through the rules in `/AGENTS.md` and each package's `AGENTS.md` and list the
ones that survive only as prose. For each, say what the check would read and
where it would live. Rank by how silently the rule breaks.

---

## What to hand back

One report. No patch. For each finding:

| Field | Content |
|---|---|
| Severity | `silent-and-expensive` · `visible-and-costly` · `minor` — rank by whether it fails **loudly**, not by how hard it is to fix |
| Claim attacked | which of the claims above, or which rule |
| Evidence | `file:line`, plus the reproduction or the control you ran |
| Status | `CONFIRMED` (you reproduced it) or `UNVERIFIED` (you could not, and why) |
| What a fix needs | one or two sentences — **not** a patch, and say if it lands in a danger zone or an Ask-first area |

Order the report by severity, most silent first. **Rank an issue that fails
quietly above one that fails loudly**, even if the loud one is bigger: this
project's expensive defects have all been the quiet kind.

Close with two short lists:

- **What you attacked and could not break.** This is as valuable as the
  findings; it tells us where not to spend the next round.
- **What you could not audit at all**, and what you would have needed —
  a database, a cluster, credentials, more time.

If you find nothing in a lens, say so. A short honest report beats a long one
padded with style notes.
