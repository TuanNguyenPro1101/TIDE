# Brief P6 — a queue that dies at boot must be able to come back

One round, one worktree, one branch. **Server only**, no schema, no contract, no
danger zone.

Register items **F5** and **F6**, both in the two queue services and both about
the same thing: what the queue does when nobody is watching.

---

## Revision and machine state

Branch from `22054ef` (or `main` as you find it). `origin/main` is `fad5677`.

**CI is red** on `Kubernetes delivery path` for a recalculation that outran the
30-second `statement_timeout` on the runner — recorded as F21, and the subject of
P5. It is **not** this round. Do not try to fix it, do not push.

Measured today: lint and typecheck clean, `pnpm -F api test` 255, `pnpm -F web
test` 116. Ports 8080, 8081, 5432, 9000 are free. **PostgreSQL must be running
for `pnpm -F api test`** — the integration files create and drop their own
databases through `apps/api/test/support/test-database.ts`, so
`docker compose up -d postgres` from the primary checkout is enough.

---

## F5 — the start promise is cached forever, including when it rejects

Both queues do this:

```ts
// apps/api/src/submission/submit-queue.service.ts, and the same shape in
// apps/api/src/export/queue.service.ts
async start(): Promise<void> {
  if (this.startPromise) return this.startPromise;
  this.startPromise = this.startInternal().catch((error: unknown) => {
    this.logger.error({ event: 'submit_queue_unavailable', … }, 'SubmitQueue');
  });
  return this.startPromise;
}
```

A failure is swallowed into a log, `this.boss` stays undefined, and the resolved
promise is cached. Every later call returns it immediately, so **nothing ever
retries**. One transient error while the database is still coming up — and at
pod start that is exactly when it happens — leaves submit and export dead until
someone restarts the pod. Submits answer `QUEUE_UNAVAILABLE`; exports never run.

**Read this before you design anything.** `apps/api/src/main.ts` says, in a
comment, that this is deliberate:

> Health is available before this optional queue connection is ready. A queue
> outage therefore does not turn a live API into a dead container.

So **`/healthz` must keep its current meaning**, and both Helm probes
(`deploy/helm/tide/templates/api-deployment.yaml:42,50`) keep pointing at it.
Codex's original finding proposed making readiness reflect queue state; that
contradicts a recorded decision, and taking it at face value would be a round
spent going the wrong way. The defect is narrower and real: **a transient
failure is permanent because there is no retry.**

What the fix needs:

- a **bounded** retry with backoff, so a database that is thirty seconds late
  does not cost a pod restart, and a genuinely broken configuration does not
  spin forever;
- the cached promise cleared on failure, so a later `enqueue` can trigger
  another attempt rather than inheriting a dead one;
- the state made **observable** — today a clean start logs
  `submit_queue_started` and a dead one logs one error at boot that scrolls
  away. Whatever you add, a human must be able to ask the running pod whether
  the queue is connected. Do not put that answer in `/healthz`.

Keep both queues consistent. They are two copies of one shape and this round
should not leave them diverging.

---

## F6 — the reconciler reads the whole job history every minute

`reconcilePendingSubmissions` calls `boss.findJobs(SUBMIT_QUEUE_NAME)` with no
filter and no limit, then narrows to three states in JavaScript
(`submit-queue.service.ts:219-224`). The export queue does the same
(`export/queue.service.ts:250-256`). Every 60 seconds, per replica.

pg-boss 12.27.0's `findJobs(name, options?)` takes a `FindJobsOptions` — read
what it actually supports in
`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/types.d.ts` and
push the state filter and a bound into the query rather than into the loop.

**If the options cannot express the filter, stop and say so** rather than
inventing a raw query against `pgboss.*`. We do not own that schema.

Note the shared predicate `isLivePgBossJob` (`apps/api/src/queue/job-state.ts`)
already defines the live set for both queues and both reconcilers. If the filter
moves into the query, that predicate must not quietly fork into a second
spelling — one of these two must remain the single definition.

---

## Acceptance

Fixtures with watched-red controls; paste each failing output.

1. **A start that fails once and then succeeds must end connected.** Watched-red:
   restore the cached-forever behaviour and the fixture must fail.
2. **A start that keeps failing must stay bounded and keep reporting** — assert
   the attempt count stops at the ceiling, and that it is visible. A retry with
   no ceiling is a different defect, not a fix.
3. **`enqueue` after a failed start must be able to recover**, rather than
   returning `QUEUE_UNAVAILABLE` for ever.
4. **The same three for the export queue**, or one shared fixture that covers
   both — but do not leave one queue proven and the other assumed.
5. **F6**: assert the state filter reaches the query. The control that matters is
   *what the query asked for*, not what the loop returned — a fixture that only
   checks the returned set stays green if the filter is dropped and the
   JavaScript still narrows it.

Then `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`.

No browser leg and no `UAT.md` change: nothing here is visible on screen. Run
the delivery test once on `TIDE_INGRESS_PORT=18080` and report its exit code —
it is currently expected to fail on the forced-queue leg for F21, so report
*where* it failed and confirm it is that leg and not something you introduced.

---

## Ask first

Changing what `/healthz` means, or the Helm probes · a new endpoint · a new
dependency · anything in `apps/api/src/data/` or `packages/db/` · a raw query
against the `pgboss` schema.

## Reporting

What changed, the rule IDs, every control's output, and **what you could not
do**. Commit on your own branch; do not commit to `main`, do not merge, do not
push. Before handing back: `tools/agent/dispose.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep` — a stray
dev server becomes a second pg-boss worker and has cost this project three
rounds.
