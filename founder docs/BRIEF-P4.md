# Brief P4 — guards that can report, images that admit what they are

One round, one worktree, one branch. **Three parts**, ordered by risk so that a
stall on the last one does not cost the first two.

None of this changes what a user sees. Every part of it changes what *we* can
find out, which is what decided the last four rounds.

**A note on size, in the open:** three parts in one round is more than I would
normally brief, and the founder chose it deliberately. If Part C turns out
bigger than described, **hand back A and B and say so** — a partial round
reported honestly is a good outcome; a round that half-lands three things is
not.

---

## Revision and machine state

Branch from `e73eace`. The commit adding this brief will be the next one on
`main`.

`origin/main` is `e14ad22`; **twenty-one commits are local and unpushed, and CI
has never seen S4, P1, P2 or P3.** CI is red on `e14ad22` for a defect S4
already fixed. Not your round. Do not push.

Measured here today, 2026-08-20: `pnpm lint`, `pnpm typecheck` clean,
`pnpm -F api test` 254, `pnpm -F web test` 116.

**Machine state you can rely on — I disposed of my own stack before writing:**

- **8080, 8081, 5432, 9000 are free.** Nothing of ours is running.
- Docker is up. You will need it for Part B.
- `deploy/delivery-test.sh` is yours; move it with `TIDE_INGRESS_PORT=18080` if
  you also want a demo stack. Never set `TIDE_KEEP_CLUSTER=1` or
  `TIDE_KEEP_IMAGES=1`.
- You may open the integrated browser and sign in with `parent-demo`,
  `unit-a-demo`, `unit-b-demo`, `unit-c-demo` (password printed by
  `demo-up.sh`). No browser step is required this round.

---

## Part A — instruments that can tell failure from patience

### A1. The third polling helper

S4 repaired two polling helpers in `deploy/delivery-test.sh` and **there were
three**. The export poller captures the status code and then never uses it:

```sh
# deploy/delivery-test.sh:963-992
if [ "$export_status_code" = "200" ]; then … fi
sleep 2      # 401, 403, 500 all land here, sixty times
```

then prints `timed out waiting for export $export_id to become DONE` — about
120 seconds later, and untrue. Give it the same treatment S4 gave the other two:
fail immediately on a non-200 naming the HTTP status and the API error code, at
most one token refresh, and report the real elapsed time and poll count.

**Do not lengthen the poll budget.**

### A2. Every other wait loop — produce the inventory

S4 fixed "both helpers" because my brief said both. Do not repeat that. Walk
`deploy/delivery-test.sh`, `tools/demo-up.sh` and `tools/demo-preflight.mjs` and
**list every wait/retry loop**, with its line, its budget, and one line saying
whether it can distinguish a failure from a slow success. Fix the ones that
cannot; where a loop is already honest, say so.

The inventory is a deliverable in its own right — put it in the session report.
If a loop is deliberately left as-is, name it and why.

### A3. The S3 grace fixture proves the wrong thing

`SUBMIT_PROCESSING_HANDOFF_GRACE_MS` is two reconciler scans, 120,000 ms. The
fixture makes recovered rows `grace + 1s` old and the protected row **1 second**
old (`apps/api/test/submit.reconciler.test.ts:79`), so any grace between about
one second and 120 seconds satisfies it. I confirmed this by mutation: dropping
the constant to `1_500` — 80× wrong, destroying the whole point of S3 — leaves
all three fixtures green.

Assert **both sides of the boundary**: a row just inside the grace is protected,
a row just outside it is recovered. Then watch the same mutation go red.

### A4. The 401 refresh branch has no control

`deploy/delivery-test.sh:117` and `:190` refresh the token once on a 401 and
nothing exercises either. Add a deterministic shell fixture for 401 → refresh →
200, and for a refresh that itself fails.

### A5. There is a third copy of the liveness rule

P2 unified `created | retry | active` between `enqueue` and the submit
reconciler. **`apps/api/src/export/queue.service.ts:252` has its own copy.** Same
rule, different module. Share one predicate rather than leaving a third
spelling — that list has to mean the same thing in all three places or the two
queues disagree about what "still running" means.

---

## Part B — an image that admits which revision it is

### B1. Build identity

Both health endpoints return a hardcoded version:

```
apps/api/src/app.controller.ts   version: '0.1.0'
apps/web/nginx.conf:27           {"status":"ok","service":"web","version":"0.1.0"}
```

so a running stack cannot tell you what it is. The founder demonstrated on a
stack six hours older than the merged fixes and nothing on screen could have
said so.

**No contract change is needed**: `healthResponseSchema.version` is
`z.string().min(1)` (`packages/shared/src/index.ts:20`), so a short SHA parses.
Carry the revision in that field.

**Name the whole set — there are six build sites plus compose**, and a change
that reaches only the Dockerfiles leaves five of them silently empty:

| Where | Line |
|---|---|
| CI api | `.github/workflows/ci.yml:134` |
| CI web | `.github/workflows/ci.yml:137` |
| delivery test, amd64 ×2 | `deploy/delivery-test.sh:2702,2708` |
| delivery test, arm64 ×2 | `deploy/delivery-test.sh:2720,2726` |
| compose | `docker-compose.yml` build section |

**Default to a loud value, never an empty one.** An unset build arg must produce
something like `unknown`, and `tools/demo-up.sh`'s preflight must **refuse**
when the running stack reports `unknown` or a revision that is not the
checkout's `HEAD`. A missing wire has to fail, not blank.

### B2. npm leaves the API runtime image

The API runtime ships npm `10.9.3`, which declares **`Artistic-2.0`** — not on
the allowlist (root rule 12). It arrives with the `node:22.18.0-bookworm-slim`
base image; we do not install it.

I checked, so you do not have to guess: **the runtime image only ever runs
`node`.** `corepack enable` is in the *build* stage, and every command
`tools/demo-up.sh` runs inside the container is `node /app/...`
(`demo-up.sh:233,237,241,264,498`). The web image is `nginx:1.27-alpine` and has
no node at all, so this is an API-image change only.

Remove npm and corepack from the runtime stage. If anything then fails to start,
**stop and report it** rather than putting them back quietly.

The founder chose this over adding Artistic-2.0 to the allowlist. **Do not add
anything to the allowlist** — that is Ask-first and never a way to clear a red
build.

### B3. The licence inventory must see where npm lives

`tools/container-licences.mjs` cannot see this today: `walkFiles` skips
`node_modules` by design (`:48,52`) and the image inventory covers
`assetRoots: ["/app"]`. So a globally installed package is invisible, which is
why F10 sat unverified.

Extend the image inventory to enumerate globally installed Node packages —
`/usr/local/lib/node_modules` — against a **committed baseline**, following the
precedent already in the repo: `deploy/container-packages/tide-api.txt` with its
declaration in `deploy/container-licences.json`. After B2 that baseline should be
empty for the API image, and the guard's job is to catch the next base-image bump
that quietly reintroduces something.

**Enumerate from the image, not from a hand-written list** — a guard that reads a
list tests the list.

---

## Part C — an export that fails must say so

`apps/api/src/export/queue.service.ts:290-299`: when rendering fails, the handler
calls `markFailed`, and if **that** also throws the failure is only logged. The
method then returns normally, so pg-boss marks the job complete while the row
stays `RUNNING` — for ever, because export reconciliation runs only at start-up
(`:182`). The user sees an export spinning with no file, no error and no retry.

**Rethrow when the failure could not be persisted**, so pg-boss retries the job
instead of recording success. That is queue-only behaviour and outside every
danger zone.

**Deferred, deliberately, and here is why so nobody rediscovers it the hard
way.** The obvious companion — running `reconcilePendingExports` on a timer like
the submit reconciler — would **recreate S3's defect in the export path**. The
export row is committed before `boss.send`, exactly the two-commit handoff S3
had to grow a grace for, and a 60-second timer turns a harmless start-up scan
into a live race that marks healthy exports `WORKER_LOST`. Doing it safely needs
a handoff grace measured from `requested_at` — and `ExportRequestRecord`
(`apps/api/src/export/types.ts:4-13`) **does not carry that field** even though
the column exists and `findPending` already orders by it. Projecting it means
editing `apps/api/src/data/`, a danger zone. That is a round of its own.

**Do not attempt it here.** If you think the rethrow alone is insufficient, say
so in the report.

---

## Acceptance

Every fixture with a watched-red control, and report each failing output
verbatim.

- **A1**: the export poller fails in seconds on a 401 naming the code, instead of
  timing out at ~120 s. Control: the pre-change helper against the same response.
- **A3**: the grace boundary fixture, then the `1_500` mutation — must go red.
- **A4**: 401 → refresh → 200, and refresh-failure.
- **A5**: one mutation of the shared predicate must redden the export path too,
  not only the two P2 already guarded.
- **B1**: preflight refuses on `unknown` and on a mismatched revision. Watched-red
  by pointing it at a stack built from a different revision, or by unsetting the
  build arg.
- **B2/B3**: the API image no longer contains npm or corepack, the inventory
  proves it, and the guard goes red when a package is reintroduced. Say how you
  broke it.
- **C**: `markFailed` throwing makes the handler reject, so pg-boss retries.
  Control: swallow it again — must go red.

Then `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F web test`.

**Run the delivery test once**, on `TIDE_INGRESS_PORT=18080`, and report its exit
code and duration. Part A and Part B both change it, and a guard nobody ran is
not a guard. **Give every command you run a timeout** — a guard that hangs is not
reporting.

Nothing here changes what is on screen, so `UAT.md` does not move.

---

## Ask first

Adding anything to the licence allowlist · a new dependency · a schema,
migration or change under `apps/api/src/data/` · a change to the API contract in
`packages/shared` · loosening any pre-committed threshold — the grace, the poll
budgets, `retryLimit`, `statement_timeout` — to make something pass.

If a part of this brief names a file, field or line that turns out not to exist,
**stop and say so**. That has been my most common mistake and naming it costs
one message.

---

## Reporting

What changed, which rule IDs it relies on, every control's output, the A2
inventory, and **what you could not do**. Never report success for work that is
partly done. **Commit your work on your own branch** — do not commit to `main`,
do not merge, do not push.

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```
