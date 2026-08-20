# Adversarial repository audit #2 — prompt for Codex

You audited this repository once, on `45d6668`, and produced ten findings. Four
are now closed (F1, F2, F3, F4); six are still open and are listed below. **Do
not audit the same ground again.**

This second pass has a different centre of gravity. One defect class has now
cost this project four rounds — D3, S3, S4, and a red CI job nobody could read —
and every time it was found by accident rather than by a guard. Your first job
is to decide whether that class is exhausted or whether the repository is still
full of it. Your second job is to **attack the fixes themselves**, including the
reasoning in the merge messages, which was written by another model and is not
evidence.

Read `/AGENTS.md` first, then the `AGENTS.md` of any package you inspect. They
are normative and they name the danger zones.

---

## Revision and machine state

Audit `398c454`. **`origin/main` is `e14ad22` and five commits are local and
unpushed** — the four that make up S4 plus this prompt, whose own commit will
move `main` under you. If `git log` shows a sixth, read it before you start.

**CI is red, and that is not stale information.** The last run was on `e14ad22`
and its `Kubernetes delivery path` job failed all three queued-submit legs. S4
(`7f3687a`) is the fix; **no CI run has ever seen it**, because only the founder
pushes. Do not treat local green as CI green.

Measured on this machine today, 2026-08-20, at `398c454`:

- `pnpm lint`, `pnpm typecheck` — clean
- `pnpm -F api test` — 46 files, 248 tests
- `pnpm -F web test` — 19 files, 107 tests
- `TIDE_INGRESS_PORT=18080 deploy/delivery-test.sh` — exit 0

**Docker is running this time.** The first audit had to mark F10 `UNVERIFIED`
because it was not. The founder's demo stack holds **8080, 8081, 5432 and
9000** — leave it alone; do not stop, restart or reset anything you did not
start. The delivery test moves with `TIDE_INGRESS_PORT=18080`. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

**You may drive the browser yourself.** Open the integrated browser and sign in
with the seeded demo accounts — `parent-demo`, `unit-a-demo`, `unit-b-demo`,
`unit-c-demo`, password printed by `demo-up.sh`. These are throwaway local
credentials. This permission covers nothing else.

---

## Rules of engagement

- **Report, do not fix.** No commits, no branches, no edits to source. If you
  break something on purpose to prove a control, restore it and leave the tree
  clean.
- **Every finding carries `file:line` and either a reproduction or a named
  control.** "This looks fragile" is not a finding. "Delete this predicate, run
  test X, it stays green" is.
- **`CONFIRMED` or `UNVERIFIED`, explicitly, on every finding.** An honest "I
  suspect this and here is why I could not prove it" costs nothing. A confident
  wrong finding costs a whole round.
- **Style is not a finding.** Not naming, not layout, not how you would have
  written it. Boundary violations are.
- **Danger zones are read-only**: `packages/db/`, `apps/api/src/data/`,
  `packages/calc-engine/`, consolidation and roll-up, freeze-on-approve,
  snapshot pinning, the audit hash chain. Read them hardest — that is where the
  expensive defects live — but change nothing.

---

## Already known — repeating these is not a finding

The single register is the last section of `founder docs/UX-FINDINGS.md`. Read
it. Still open: **F5** (a transient boot error kills a queue until the pod
restarts, `/healthz` stays green), **F6** (the reconciler reads the whole job
history every minute), **F7** (the submit worker is sequential), **F8** (the
progress table makes one calendar query per row), **F9** (D29 does not cover
server-generated strings), **F10** (container licence inventory may miss
globally installed npm packages — now auditable, since Docker is up).

Also known and deliberately deferred: no polling on a failed submit and no
banner when a submission returns to `DRAFT`; the liquidity report opening on the
period nobody has reported in; four tabs in one browser profile cannot hold four
Keycloak sessions; a stale submit token can replay across a second `RETURNED`
cycle.

**Finding a second instance of one of these somewhere else is a finding.**

---

## Lens 1 — the defect class that has cost four rounds

Every one of these was the same shape wearing different clothes: **work that
outlives the request that started it, and a handoff made of two commits with
nothing joining them.** S4's instance, so you know exactly what to look for:

> `withTimeout` rejects but does not cancel. The abandoned `claimProcessing`
> commits `PROCESSING` in the background. The retry then finds *its own* event,
> returns `REPLAYED`, and the old code returned there — so the submission was
> durably claimed and no job was ever sent. The request answered `201`. Nothing
> failed. The reconciler recovered it 162 seconds later.

Now generalise it and go hunting. Enumerate, do not sample:

1. **Every `withTimeout`, `Promise.race`, `AbortController` and manual timer in
   `apps/api/` and `apps/web/`.** For each: when the caller stops waiting, what
   is the abandoned operation still allowed to write? Who observes it?
2. **Every early return on "already exists / replayed / idempotent / no-op".**
   For each: what side effect does the *first* caller perform after that point,
   and what guarantees it happened? S4 was exactly this branch. There are more
   of them — the export queue, autosave, publish, and `processDraft`'s own
   replay path are the obvious places to start.
3. **Every two-commit handoff.** Claim then enqueue; row then file; file then
   row; event then send. For each: kill the process between the two — by
   reasoning or, better, by doing it — and say what notices, how long it takes,
   and what the user sees meanwhile.
4. **Every cached promise.** F5 is one instance (a rejected start promise cached
   forever). Find the others before they are found in production.
5. **Every `catch` whose whole body is a log call.** Which of them swallow a
   failure that the caller needed to know about?

---

## Lens 2 — attack S1 through S4, and attack the review that passed them

These landed in the last three days, under time pressure, before a client demo.
The reviewer's claims are below **as claims, not as findings**. Falsify them.

1. **S4 claims:** "`REPLAYED` with state `PROCESSING` can only arise from an
   orphaned claim, because `processDraft` commits recalc, both transitions, the
   snapshot and both events in one transaction." Find the interleaving that
   produces that pair some other way — two API replicas, a `RETURNED` cycle, a
   load-shed request racing an inline one, a reconciler recovery landing between
   the claim and the state read.
2. **S4 claims:** using the idempotency token as the pg-boss job `id` cannot
   starve a legitimate enqueue, because a `null` from `send` only ever means the
   existing row owns the work. Attack it: pg-boss retention and archival, a job
   that reached `failed`, the second `RETURNED` cycle where the same token is
   known to replay, and two replicas sending at once.
3. **S3 claims:** a `PROCESSING` row younger than `SUBMIT_PROCESSING_HANDOFF_
   GRACE_MS` (120 s) is a handoff in flight, not a lost worker. What happens to
   a submission whose pod dies inside that window and never comes back? Who
   recovers it, and after how long?
4. **S2 claims:** the API now runs as `tide_runtime` and every `REVOKE` bites.
   Find a path that still reaches the database as the schema owner — a
   migration runner, a seed script, a provisioning helper, a job, a test harness
   that production would also hit, or a connection string assembled somewhere
   the delivery test does not read.
5. **S1 claims:** `assertCanReadSubmission` and `assertParentApprover` are
   applied at every site that needs them. Enumerate the call sites of the
   protected operations rather than the call sites of the guards — a guard used
   in five places tells you nothing about the sixth.

**Where the reviewer was wrong, say so plainly.** That is the most valuable
thing this pass can produce, and it is why the pass exists.

---

## Lens 3 — instruments that cannot report

S4's second half was not a product defect at all: both polling helpers in
`deploy/delivery-test.sh` read `submission.state` out of whatever came back, so
an error body yielded an empty string and they kept polling. **A `401` was
indistinguishable from patience**, and the run printed *"stayed in PROCESSING
for 60s"* four and a half minutes after the submit. Controlled since: the old
helper takes 62 s and prints that false sentence against a bogus token; the new
one fails in 0 s naming the status and the code.

Assume there are more blind instruments. Look at:

- every remaining wait/poll loop in `deploy/`, `tools/` and CI workflow files —
  can each one tell a failure from a slow success?
- every `|| true`, every `2>/dev/null`, every ignored exit code in those scripts
- every guard whose pass condition is read from a **generated** file rather than
  a committed one
- every guard that walks **one** of something — one workbook, one template, one
  tenant, one document — where the repository holds a set
- every timeout in CI that would read as slowness rather than as failure
- the SPA's own waiting states: where does the screen say a thing is happening
  when the server has already stopped doing it?

---

## Lens 4 — tests that pass for the wrong reason, S1–S4 edition

The first audit ran this lens over the repository at large. Run it over the
**new** fixtures — the ones written in the last three days, which have had the
least scrutiny and are protecting the most recent changes:

`apps/api/test/submit.fallbacks.test.ts` · `submit.reconciler.integration.test.ts`
· the S1 authorisation fixtures · the S2 runtime-role proofs in
`deploy/delivery-test.sh`.

For each, answer one question: *what wrong answer would this still accept?*
Then break the source on purpose, run it, and report whether it went red.
Restore afterwards.

Two specific suspicions worth your time. The duplicate-queue-send fixture
asserts our handling against a **mocked** `send` — the pg-boss semantics behind
it were proved by a separate live probe that is not committed anywhere, so
nothing in CI would notice if a pg-boss upgrade changed them. And the 401
token-refresh branch added to the polling helpers is the one path in S4 with no
control at all.

---

## Lens 5 — what breaks in front of the client

The next event is a PoC demonstration to PTSC on one laptop. Rank separately
from everything above: **what could fail, or merely look wrong, during that
hour?** Include anything that depends on the clock, on a derived period, on the
`working_calendar` ending 2026-12-31, on a stale artefact on disk, or on a
service being slow rather than down. A finding here can be small and still
matter more than a real defect nobody will reach.

---

## What to hand back

One report. No patch. For each finding:

| Field | Content |
|---|---|
| Severity | `silent-and-expensive` · `visible-and-costly` · `minor` — rank by whether it fails **loudly**, not by how hard it is to fix |
| Lens | which lens, and which claim you were attacking |
| Evidence | `file:line`, plus the reproduction or the control you ran |
| Status | `CONFIRMED` or `UNVERIFIED`, and why |
| What a fix needs | one or two sentences — **not** a patch. Say if it lands in a danger zone or an Ask-first area |

Order by severity, most silent first. Close with three short lists:

- **What you attacked and could not break** — as valuable as the findings.
- **Where the reviewer's reasoning was wrong**, separately, even if the code
  happened to be right.
- **What you could not audit**, and what you would have needed.

If a lens yields nothing, say so. A short honest report beats a padded one.
