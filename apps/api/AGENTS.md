# apps/api

Adds to `/AGENTS.md`. Never overrides it.

NestJS backend. `src/data/` is a **danger zone — reviewed line by line**;
everything else is reviewed at the interface level.

## Rules

- **Never trust a figure the browser posts** (R5). Anything entering approval
  is recalculated here, through `ICalcEngine`, and the server's result is what
  gets stored. This is the whole basis for the data having audit value.
- **Server calculation is stateless** (D16): load, calculate, return, dispose.
  No workbook cache, no session affinity, no in-memory state that a second
  instance would not share.
- **Submission is synchronous, with all five hedges** (D28). The synchronous
  request must call the *same function the queue job calls* — writing the logic
  straight into the controller is the shortest path and the wrong one, because
  it makes switching to asynchronous a rewrite instead of a routing change.
- **A submit that leaves `PROCESSING` behind must be able to come back.** The
  queued worker returns a *deterministic* failure — anything raised as a
  `SubmissionCommitError` — to `DRAFT` with its code on the event, and rethrows
  anything else so pg-boss keeps its retries. Never let a queued submit end by
  logging alone: business validation runs *after* the response on that path, so
  the only thing that can tell the unit their submit was refused is that event.
- **A `REPLAYED` claim proves the `PROCESSING` handoff was committed, not that
  the queue owns the work.** A claim whose caller stopped waiting still commits
  in the background, so the next attempt replays against its own earlier claim;
  read the durable state before returning. `PROCESSING` means nobody has the
  job and it must be sent, `SUBMITTED` means the inline transaction finished and
  no worker is needed. Returning on `REPLAYED` without that check is how a
  submit answers 201 and reaches no worker at all.
- **The submit job's pg-boss id *is* the idempotency token**, so a retry cannot
  create a second job. A `null` from `send` means a row with that id already
  exists — **not** that a worker still owns the work, and not that the queue
  failed. On pg-boss 12.27.0 a duplicate id returns `null` in every state,
  including `failed`, where the row is terminal and `fetch` returns nothing.
  Never turn that null back into an error, and never read it as ownership
  without checking the existing job's state. This rule was written the other way
  round on 2026-08-20 and corrected the same day: the probe behind it covered
  `created`, `active` and `completed` and stopped one state short.
- **Autosave is batched** (D17). One write per `submission_id` per flush. Never
  a write per cell, per keystroke.
- **Export goes through the queue** (D18). Never synchronously inside a request
  handler — it works at Phase 1 scale and times out at Phase 3.
- **The export pg-boss client hosts three queues, and only one is an export:**
  `tide-export-xlsx`, the nightly `tide-export-retention`, and since 2026-09-05
  the nightly `tide-render-drift` verification (D7-GAP). Background work rides
  that client on purpose — a second client is a second connection pool, and the
  per-pod budget is a number PTSC provisions against
  (`deploy/database-roles.md`). **Opening a new pg-boss client is a deployment
  change, not an implementation detail.**
- Configuration comes from **environment variables only**, validated with zod
  at boot. No local config files, no defaults that differ between environments.
- Logs are **JSON to stdout**. No file logging, no SaaS agent.
- Health endpoint and graceful shutdown stay working — the Kubernetes probes
  depend on them, and a pod that never reports ready is a pod that never serves.
- **Never query the Data Platform at request time** (D33). Read from TIDE's own
  reference tables, populated by a scheduled job. The busiest days for TIDE are
  the busiest days for the Data Platform.

## Wiring

- **Every injected constructor parameter needs an explicit `@Inject(Token)`.**
  Nest normally infers it from `emitDecoratorMetadata`, which is a `tsc`
  feature; `start:dev` runs through `tsx`, and esbuild does not implement it.
  An inferred parameter is `undefined` at runtime there — the app either fails
  to boot or 500s on every request, while `tsc`-built tests pass. Name the
  token and it works under both.
- **A new controller is not wired until `app.boot.test.ts` sees its route.**
  That test boots the real module graph and asks the router what it mapped,
  because round 11 shipped 27 green tests and an application that answered only
  `/healthz`: every test built its subject by hand, so nothing ever ran the
  injector.
- The development request context **refuses to boot in production**. Replacing
  it with the Keycloak adapter means populating the same `tideContext`; nothing
  downstream changes.

## Module boundaries

- `src/data/` — the only place that talks to the database. Every query enforces
  `tenant_id` here (D11), so nowhere else has to remember to.
- **The connection and the table types come from `@tide/db`** —
  `createDatabase()` and `Database`. Never import `pg` here and never construct
  a `Pool`: two places creating pools is how a service holds twice the
  connections it declared, and finds out at period close. `@tide/db` owns the
  connection and the schema types; this app owns the queries and the tenant
  filter, because `tenant_id` is a request-scoped fact and that package has no
  request. `src/schema.ts` there is hand-written and a test compares it against
  a real database column by column — **extend it, never hand-write a table type
  beside it.**
- Controllers stay thin: validate, delegate, serialise. Business rules live in
  services, not in HTTP handlers.
- Import `@tide/calc-engine` for calculation. **Never `@univerjs/*`** — lint
  will stop you.

## Ask first

The submission state machine. Anything touching `audit_log`. Any new queue job
type. Any new outbound integration.

## Why every constructor names its injection token

`emitDecoratorMetadata` is a `tsc` feature and esbuild does not implement it, so
an inferred constructor parameter is `undefined` under `tsx` while `tsc`-built
tests stay green. Name the token with `@Inject`; never rely on the inferred
type. `apps/api/test/app.boot.test.ts` boots the real module graph and asks the
router what it mapped, because 27 green unit tests once shipped an application
that answered only `/healthz`.
