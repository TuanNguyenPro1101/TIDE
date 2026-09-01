Review `founder docs/BRIEF-F52.md` on `main`, version 1, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the first review round for this brief; there are at most two.

F50 found the admission ceiling that meets the gate — 4, at `p95 1,660.581 ms`.
F51 shipped the drain configuration but deliberately left the ceiling at 2,
because nothing had ever measured memory and the API container is capped at
512Mi. F52 measures memory across an admission sweep and decides against a
headroom rule fixed before any number exists. It also closes a hole an
adversarial audit found on 2026-09-01: a pod can hold 30 database connections
and nothing anywhere writes that number down.

Weigh six things above the checklist.

**First, the instrument, because it is a sum and I know it.** The C3 harness is
an in-process Node run against Compose PostgreSQL — it is not a container, so it
cannot report container memory. The brief measures process RSS during the
workload, measures a container-idle calibration constant separately, and reports
their **sum** as estimated peak container memory. That is a two-part
construction standing in for the quantity the decision rule is stated on.
**Attack it.** Is an idle calibration a defensible constant under load, or does
the runtime's own footprint grow with the workload in a way an idle reading
cannot see? Is peak RSS sampled at 50 ms a usable lower bound, or will it miss
the peak that matters? And is there a cheaper direct measurement I have missed —
something that puts the real C3 workload against a real memory-limited container
without building an ingress driver? If the sum is not defensible, say what would
be, because the whole decision rests on it.

**Second, the 70% headroom rule.** `P4 ≤ 0.70 × L` means raise the ceiling;
between 70% and 100% means raise the limit too; above means refuse. It is fixed
before the measurement, and the brief tells the round to stop and object *before*
measuring rather than after. Judge whether 70% is right for this failure mode —
an OOMKill during a submit lands in B2.8's still-open stranded-`PROCESSING`
hole — and whether the three branches are exhaustive and unambiguous at the
boundaries. If you think the rule is wrong, this is the moment.

**Third, whether the connection proof can attribute anything.** Both pg-boss
clients set `application_name = 'pgboss'` (`pg-boss/dist/db.js:18`), so a
`pg_stat_activity` count grouped by name cannot tell the submit pool from the
export pool. The brief requires a distinct name per client, passed through the
constructor config the same way `max` is. Check on the source that both actually
pass through: `getConfig` spreads `{ ...value }` at `attorney.js:346`, and
`Db.open()` does `new pg.Pool(this.config)` at `db.js:29`. If either is stripped
or overridden, Part A's whole proof collapses and the round should stop.

**Fourth, the remit I moved.** `founder docs/BRIEF-F51.md` pre-committed F52 to
compare `1 pod × admission 4` against `2 pods × admission 2`. This brief keeps
the memory half and moves the replica half to its own round, on the argument
that two pods at admission 2 are per-pod identical to today and so raise no
memory question — what they raise is a throughput question needing the C3
workload driven through the ingress against a real two-replica deployment.
**Test that argument.** Is it sound, or is it a pre-committed scope being
quietly halved? And check the claimed consequence: that if admission 4 fits with
headroom, the replica comparison becomes an optimisation rather than a blocker
for B1.2's C3 cell.

**Fifth, every claim about the source.** The brief asserts: three pools per pod
at 10 each (`database.ts:34`, and node-postgres' own `max: 10` at
`pg@8.22.0 lib/defaults.js:42`); `new PgBoss({...})` with no `max` at
`submit-queue.service.ts:231` and `export/queue.service.ts:188`;
`deploy/database-roles.md` saying nothing about connections and no
`max_connections` anywhere under `deploy/`; the chart's memory limit at
`values.yaml:51` and `databaseMaxConnections` at `:31`; and the reuse hook
`runPoint(admission, { onStarted })` at `f49-support.ts:780-785`. It also claims
F51's surface guard will force the two new keys onto the ConfigMap and Compose
automatically, because it enumerates from `apiEnvironmentSchema`. If any of
those is wrong the round stops, and the cost is mine.

**Sixth, the scope split around the export queue.** The brief touches
`export/queue.service.ts` for the pool cap and application name **only**, and
leaves its bare `boss.work()` — still carrying pg-boss's 2,000 ms default poll —
to F53, requiring the report to say the poll is still there. Judge whether
splitting one file across two rounds is right here, or whether it invites the
next round to assume this one fixed it. The project's own scar is the opposite
error — fixing one copy of a rule and leaving the second — so weigh both.

One thing to check rather than assume: the brief says this round recommends
values and ships none, with `F52_DEFAULTS_UNCHANGED` keyed on a checkout with no
environment variables behaving exactly as `279af3b` does, admission ceiling 2
included. Check nothing in the specified work would change a deployed default as
a side effect.

The gate is `p95 < 2,000 ms` and `max < 3,000 ms`. It predates this round and is
not this round's to move; flag anything that would let it drift.

Background it rests on: `founder docs/BRIEF-F50.md`,
`founder docs/REPORT-F50.md`, `founder docs/BRIEF-F51.md`,
`founder docs/REPORT-F51.md`, `founder docs/PLAN-PoC-Pilot.md` (B1.2, B1.3,
B1.5, B2.8), `packages/shared/src/index.ts`, `packages/db/src/database.ts`,
`apps/api/src/submission/submit-queue.service.ts`,
`apps/api/src/export/queue.service.ts`, `apps/api/src/app.module.ts`,
`apps/api/test/measurements/f49-support.ts`,
`apps/api/test/measurements/f50-wiring.test.ts`,
`tools/deployment-surface-check.mjs`, `deploy/helm/tide/values.yaml`,
`deploy/helm/tide/templates/configmap.yaml`, `deploy/database-roles.md`,
`docker-compose.yml`,
`node_modules/.pnpm/pg-boss@12.27.0/node_modules/pg-boss/dist/` (`db.js`,
`attorney.js`), `apps/api/AGENTS.md`, `AGENTS.md`.
