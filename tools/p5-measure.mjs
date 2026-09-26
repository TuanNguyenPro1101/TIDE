/*
 * P5 measurement harness.
 *
 * This file is executed inside the built API image with:
 *
 *   docker compose exec -T api node - < tools/p5-measure.mjs
 *
 * It deliberately uses the image's compiled application and its runtime
 * database credentials. The progress scale and queue fixtures are disposable
 * rows in the demo database; demo-down removes them with the volume.
 */

'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createDatabase } = require('/app/node_modules/@tide/db');
const { createCalcEngine } = require('/app/node_modules/@tide/calc-engine');
const { sql } = require('/app/node_modules/kysely');
const { MinioWorkbookFileStore, PublishedWorkbookCache } = require('/app/dist/binding/file-store.js');
const { PostgresBindingRepository } = require('/app/dist/data/binding.repository.js');
const { PostgresProgressRepository } = require('/app/dist/data/progress.repository.js');
const { PostgresSubmissionRepositoryFactory } = require('/app/dist/data/submission.repository.js');
const { SubmissionCommitService } = require('/app/dist/submission/commit.service.js');

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const PLAN_SCENARIO_ID = '00000000-0000-4000-8000-000000000601';
const CASHFLOW_TEMPLATE_ID = '00000000-0000-4000-8000-000000000802';
const MARCH_PERIOD_ID = '00000000-0000-4000-8000-000000000323';
const ACTOR_USER = 'p5-measurement';
const MEASUREMENT_COMMENT = 'P5 measurement run.';

function assertRuntimeEnvironment() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required inside the API container.');
}

function createProfiledDatabase() {
  const profile = {
    activeLabel: null,
    queryStarts: new Map(),
    completedQueries: [],
  };
  const plugin = {
    transformQuery({ node, queryId }) {
      if (profile.activeLabel !== null) {
        profile.queryStarts.set(queryId, {
          label: profile.activeLabel,
          startedAt: performance.now(),
          kind: node.kind,
        });
      }
      return node;
    },
    async transformResult({ result, queryId }) {
      const started = profile.queryStarts.get(queryId);
      if (started) {
        profile.queryStarts.delete(queryId);
        profile.completedQueries.push({
          ...started,
          durationMs: performance.now() - started.startedAt,
          rowCount: Array.isArray(result.rows) ? result.rows.length : null,
        });
      }
      return result;
    },
  };
  const root = createDatabase({ connectionString: process.env.DATABASE_URL });
  return { database: root.withPlugin(plugin), profile };
}

function minioWorkbookStore() {
  return new MinioWorkbookFileStore({
    endpoint: { host: 'object-store', port: 9000, useSSL: false },
    bucket: 'tide-workbooks',
    region: 'us-east-1',
    accessKey: process.env.OBJECT_STORE_ACCESS_KEY ?? 'tide-object-store',
    secretKey: process.env.OBJECT_STORE_SECRET_KEY ?? 'tide_object_store_password',
  });
}

async function one(db, query) {
  const result = await query.execute(db);
  return result.rows[0];
}

async function demoSubmission(db) {
  const row = await one(db, sql`
    SELECT s.submission_id, s.entity_id, s.period_id, s.scenario_id,
           s.tv_id, s.state, t.code AS template_code, e.code AS entity_code,
           p.code AS period_code
      FROM submission s
      JOIN template_version tv
        ON tv.tv_id = s.tv_id AND tv.tenant_id = s.tenant_id
      JOIN template t
        ON t.template_id = tv.template_id AND t.tenant_id = tv.tenant_id
      JOIN entity e
        ON e.entity_id = s.entity_id AND e.tenant_id = s.tenant_id
      JOIN period p
        ON p.period_id = s.period_id AND p.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${TENANT_ID}::uuid
       AND t.code = 'CASHFLOW_DEMO'
       AND e.code = 'UNIT_B'
       AND p.period_id = ${MARCH_PERIOD_ID}::uuid
     ORDER BY s.created_at DESC, s.submission_id
     LIMIT 1
  `);
  if (!row) throw new Error('The demo CASHFLOW_DEMO / UNIT_B / 2026-03 submission was not found.');
  return row;
}

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + ((sorted[upper] - sorted[lower]) * (position - lower));
}

function round(value) {
  return Number(value.toFixed(3));
}

async function measureRecalculation(db, profile) {
  const submission = await demoSubmission(db);
  const repository = new PostgresSubmissionRepositoryFactory(db).forTenant(TENANT_ID);
  const store = minioWorkbookStore();
  const service = new SubmissionCommitService(
    repository,
    store,
    createCalcEngine,
    new PublishedWorkbookCache(),
  );
  const runs = Math.max(10, Number(process.env.P5_RECALC_RUNS ?? 12));
  const timings = [];
  const resolveSamples = [];
  const originalResolveBindings = PostgresBindingRepository.prototype.resolveBindings;

  PostgresBindingRepository.prototype.resolveBindings = async function profileResolveBindings(input) {
    const startedAt = performance.now();
    const queryStartIndex = profile.completedQueries.length;
    const previousLabel = profile.activeLabel;
    profile.activeLabel = 'resolveBindings';
    try {
      const result = await originalResolveBindings.call(this, input);
      const queryRecords = profile.completedQueries.slice(queryStartIndex);
      resolveSamples.push({
        durationMs: performance.now() - startedAt,
        inputBindingCount: input.bindings.length,
        resultRowCount: result.facts.length + result.periods.length,
        sqlStatementCount: queryRecords.length,
        sqlRows: queryRecords.map((query) => query.rowCount),
        sqlDurationMs: queryRecords.map((query) => round(query.durationMs)),
      });
      return result;
    } finally {
      profile.activeLabel = previousLabel;
    }
  };

  try {
    for (let run = 1; run <= runs; run += 1) {
      const startedAt = performance.now();
      await repository.withTransaction(async (transaction) => {
        const current = await transaction.getSubmission(submission.submission_id);
        if (!current) throw new Error(`Measurement submission ${submission.submission_id} disappeared.`);
        await service.recalculateSubmission(transaction, current, {
          userId: ACTOR_USER,
          entityId: current.entityId,
        }, MEASUREMENT_COMMENT);
      });
      timings.push({ run, durationMs: round(performance.now() - startedAt) });
    }
  } finally {
    PostgresBindingRepository.prototype.resolveBindings = originalResolveBindings;
  }

  const values = timings.map(({ durationMs }) => durationMs);
  const warmValues = values.slice(1);
  const firstResolve = resolveSamples[0] ?? null;
  return {
    event: 'p5_recalculate_measurement',
    submission: {
      id: submission.submission_id,
      template: submission.template_code,
      entity: submission.entity_code,
      period: submission.period_code,
      stateBeforeEachRun: submission.state,
    },
    conditions: {
      runs,
      transactionWrites: 0,
      comment: MEASUREMENT_COMMENT,
      apiProcessDatabasePoolMax: 10,
      statementTimeoutMs: 30000,
    },
    timings,
    p50Ms: round(percentile(values, 0.5)),
    slowestMs: round(Math.max(...values)),
    firstRunMs: values[0],
    warmP50Ms: round(percentile(warmValues, 0.5)),
    resolveBindings: {
      calls: resolveSamples.length,
      inputBindingCount: firstResolve?.inputBindingCount ?? null,
      resultRowCount: firstResolve?.resultRowCount ?? null,
      sqlStatementCountPerCall: [...new Set(resolveSamples.map((sample) => sample.sqlStatementCount))],
      sqlRowsPerCall: [...new Set(resolveSamples.flatMap((sample) => sample.sqlRows))],
      sqlDurationMsFirstCall: firstResolve?.sqlDurationMs ?? [],
      description: 'PostgresBindingRepository.resolveBindings executes one WITH RECURSIVE statement; the wrapper records its returned rows without changing the repository.',
    },
  };
}

async function progressInput(db) {
  const row = await one(db, sql`
    SELECT s.period_id, s.scenario_id, p.code AS period_code
      FROM submission s
      JOIN period p ON p.period_id = s.period_id AND p.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${TENANT_ID}::uuid
       AND s.period_id = ${MARCH_PERIOD_ID}::uuid
     GROUP BY s.period_id, s.scenario_id, p.code
     ORDER BY s.scenario_id
     LIMIT 1
  `);
  if (!row) throw new Error('The March demo progress period was not found.');
  return row;
}

async function measureProgressOnce(db, profile, input, expectedRows) {
  const repository = new PostgresProgressRepository(db);
  const previousLabel = profile.activeLabel;
  profile.completedQueries.length = 0;
  profile.queryStarts.clear();
  profile.activeLabel = 'progress';
  const startedAt = performance.now();
  try {
    const result = await repository.getProgress({
      periodId: input.period_id,
      scenarioId: input.scenario_id,
      tenantId: TENANT_ID,
      now: new Date('2026-08-20T00:00:00.000Z'),
      actorEntityId: '00000000-0000-4000-8000-000000000101',
      roleCode: 'PARENT_APPROVER',
    });
    const queryRecords = [...profile.completedQueries];
    if (result.items.length !== expectedRows) {
      throw new Error(`progress fixture returned ${result.items.length} rows, expected ${expectedRows}`);
    }
    return {
      durationMs: round(performance.now() - startedAt),
      itemCount: result.items.length,
      sqlStatementCount: queryRecords.length,
      sqlRowCounts: queryRecords.map((query) => query.rowCount),
      sqlDurationsMs: queryRecords.map((query) => round(query.durationMs)),
    };
  } finally {
    profile.activeLabel = previousLabel;
  }
}

async function insertProgressScale(db) {
  const extraEntityIds = Array.from({ length: 14 }, (_, index) => (
    `00000000-0000-4000-8000-00000000f${String(index + 501).padStart(3, '0')}`
  ));
  for (const [index, entityId] of extraEntityIds.entries()) {
    const code = `P5_UNIT_${String(index + 5).padStart(2, '0')}`;
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${entityId}::uuid, ${TENANT_ID}::uuid, ${code}, ${code}, 'MEMBER_UNIT', DATE '2026-01-01')
      ON CONFLICT (entity_id, tenant_id) DO NOTHING
    `.execute(db);
  }
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, created_at, kind, version_no, is_current
    )
    SELECT gen_random_uuid(), ${TENANT_ID}::uuid, tv.tv_id, e.entity_id,
           ${MARCH_PERIOD_ID}::uuid, ${PLAN_SCENARIO_ID}::uuid,
           'DRAFT', TIMESTAMPTZ '2026-09-30 08:00:00+00', now(),
           'UNIT', 1, TRUE
      FROM entity e
      CROSS JOIN template_version tv
      JOIN template t
        ON t.template_id = tv.template_id AND t.tenant_id = tv.tenant_id
     WHERE e.tenant_id = ${TENANT_ID}::uuid
       AND e.code LIKE 'P5_UNIT_%'
       AND tv.tenant_id = ${TENANT_ID}::uuid
       AND t.code IN ('CASHFLOW_DEMO', 'DEBT_PLAN')
    ON CONFLICT DO NOTHING
  `.execute(db);
  return { extraUnits: extraEntityIds.length, expectedRows: 38 };
}

async function measureProgress(db, profile) {
  const input = await progressInput(db);
  const demoRuns = Math.max(5, Number(process.env.P5_PROGRESS_RUNS ?? 8));
  const demo = [];
  for (let run = 0; run < demoRuns; run += 1) {
    demo.push(await measureProgressOnce(db, profile, input, 10));
  }
  const scale = await insertProgressScale(db);
  const scaled = [];
  for (let run = 0; run < demoRuns; run += 1) {
    scaled.push(await measureProgressOnce(db, profile, input, scale.expectedRows));
  }
  const summary = (runs) => ({
    runs,
    p50Ms: round(percentile(runs.map((run) => run.durationMs), 0.5)),
    slowestMs: Math.max(...runs.map((run) => run.durationMs)),
    itemCount: runs[0].itemCount,
    sqlStatementCounts: [...new Set(runs.map((run) => run.sqlStatementCount))],
    sqlRowCountsFirstRun: runs[0].sqlRowCounts,
  });
  return {
    event: 'p5_progress_measurement',
    conditions: {
      runsPerSize: demoRuns,
      now: '2026-08-20T00:00:00.000Z',
      role: 'PARENT_APPROVER',
      queryShape: 'one progress SELECT plus one calculateWorkingDaysRemaining SELECT per row, awaited sequentially',
    },
    demo: summary(demo),
    eighteenUnitsTwoTemplates: summary(scaled),
    scaleFixture: scale,
  };
}

async function insertQueueExtras(db) {
  const extraPeriods = [
    ['00000000-0000-4000-8000-00000000f701', 'P5_F7_2026_04', '2026-04-01', '2026-04-30'],
    ['00000000-0000-4000-8000-00000000f702', 'P5_F7_2026_05', '2026-05-01', '2026-05-31'],
  ];
  for (const [periodId, code, start, end] of extraPeriods) {
    await sql`
      INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
      VALUES (${periodId}::uuid, ${TENANT_ID}::uuid, 'MONTH', ${code}, ${start}::date, ${end}::date, 2026, NULL)
      ON CONFLICT (period_id, tenant_id) DO NOTHING
    `.execute(db);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
        state, due_at, created_at, kind, version_no, is_current
      ) VALUES (
        gen_random_uuid(), ${TENANT_ID}::uuid, ${CASHFLOW_TEMPLATE_ID}::uuid,
        '00000000-0000-4000-8000-000000000102'::uuid, ${periodId}::uuid,
        ${PLAN_SCENARIO_ID}::uuid, 'DRAFT', TIMESTAMPTZ '2026-09-30 08:00:00+00', now(),
        'UNIT', 1, TRUE
      ) ON CONFLICT DO NOTHING
    `.execute(db);
  }
}

async function queueSubmissionRows(db) {
  const result = await sql`
    SELECT s.submission_id, s.entity_id, s.tv_id, s.period_id,
           t.code AS template_code, e.code AS entity_code, p.code AS period_code
      FROM submission s
      JOIN template_version tv
        ON tv.tv_id = s.tv_id AND tv.tenant_id = s.tenant_id
      JOIN template t
        ON t.template_id = tv.template_id AND t.tenant_id = tv.tenant_id
      JOIN entity e
        ON e.entity_id = s.entity_id AND e.tenant_id = s.tenant_id
      JOIN period p
        ON p.period_id = s.period_id AND p.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${TENANT_ID}::uuid
       AND s.state = 'DRAFT'
       AND s.kind = 'UNIT'
       AND t.code IN ('CASHFLOW_DEMO', 'DEBT_PLAN')
     ORDER BY p.start_date, t.code, e.code, s.submission_id
     LIMIT 18
  `.execute(db);
  if (result.rows.length !== 18) throw new Error(`queue fixture found ${result.rows.length} DRAFT unit submissions, expected 18`);
  return result.rows;
}

async function wait(milliseconds) {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function measureQueue(db) {
  await insertQueueExtras(db);
  const rows = await queueSubmissionRows(db);
  const repository = new PostgresSubmissionRepositoryFactory(db).forTenant(TENANT_ID);
  const service = new SubmissionCommitService(
    repository,
    minioWorkbookStore(),
    createCalcEngine,
    new PublishedWorkbookCache(),
  );
  const jobs = rows.map((row, index) => ({
    tenantId: TENANT_ID,
    submissionId: row.submission_id,
    actor: { userId: `${ACTOR_USER}-${index}`, entityId: row.entity_id },
    comment: MEASUREMENT_COMMENT,
    idempotencyKey: randomUUID(),
    template: row.template_code,
    entity: row.entity_code,
    period: row.period_code,
  }));

  await Promise.all(jobs.map((job) => service.claimProcessing(
    job.submissionId,
    job.actor,
    job.comment,
    job.idempotencyKey,
  )));

  const bossModule = require('/app/node_modules/pg-boss');
  const PgBoss = bossModule.default ?? bossModule.PgBoss ?? bossModule;
  const boss = new PgBoss({
    connectionString: process.env.DATABASE_URL,
    createSchema: false,
    migrate: false,
    supervise: true,
  });
  await boss.start();
  const sendStartedAt = performance.now();
  await Promise.all(jobs.map((job) => boss.send('tide-submit-recalc', {
    tenantId: job.tenantId,
    submissionId: job.submissionId,
    actor: job.actor,
    comment: job.comment,
    idempotencyKey: job.idempotencyKey,
  }, { id: job.idempotencyKey, retryLimit: 2 })));
  const sendDurationMs = performance.now() - sendStartedAt;

  const ids = jobs.map((job) => job.idempotencyKey);
  let states = [];
  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    const current = await sql`
      SELECT id, state, retry_count, created_on, started_on, completed_on
        FROM pgboss.job
       WHERE name = 'tide-submit-recalc'
         AND id = ANY(${sql.val(ids)}::uuid[])
    `.execute(db);
    states = current.rows;
    if (states.length === jobs.length && states.every((row) => ['completed', 'failed', 'cancelled'].includes(row.state))) break;
    await wait(250);
  }
  await boss.stop({ graceful: true, timeout: 30_000 });

  const durations = states
    .filter((row) => row.started_on && row.completed_on)
    .map((row) => new Date(row.completed_on).getTime() - new Date(row.started_on).getTime());
  const createdToCompleted = states
    .filter((row) => row.created_on && row.completed_on)
    .map((row) => new Date(row.completed_on).getTime() - new Date(row.created_on).getTime());
  return {
    event: 'p5_submit_queue_measurement',
    conditions: {
      jobsArrivedTogether: 18,
      apiReplicas: 1,
      recalcCeiling: 2,
      bossWorkCall: 'application uses boss.work(name, handler) with no options',
      measuredClientOnlySendsMs: round(sendDurationMs),
    },
    jobStates: states.map((row) => ({
      id: row.id,
      state: row.state,
      retryCount: row.retry_count,
      createdOn: row.created_on,
      startedOn: row.started_on,
      completedOn: row.completed_on,
    })),
    settledJobs: states.length,
    terminalStateCounts: states.reduce((counts, row) => ({ ...counts, [row.state]: (counts[row.state] ?? 0) + 1 }), {}),
    handlerServiceDurationMs: {
      p50: durations.length ? round(percentile(durations, 0.5)) : null,
      slowest: durations.length ? Math.max(...durations) : null,
    },
    queueCreatedToCompletedMs: {
      p50: createdToCompleted.length ? round(percentile(createdToCompleted, 0.5)) : null,
      slowest: createdToCompleted.length ? Math.max(...createdToCompleted) : null,
      makespan: createdToCompleted.length ? Math.max(...createdToCompleted) : null,
    },
    notes: [
      'The send-only client does not register a worker; the already-running one-replica API handles the jobs.',
      'The application handler processes each fetched batch sequentially; with pg-boss defaults batchSize=1 and localConcurrency=1, the limiter ceiling is not a second worker.',
    ],
  };
}

async function main() {
  assertRuntimeEnvironment();
  const { database, profile } = createProfiledDatabase();
  try {
    const mode = process.env.P5_MEASURE_MODE ?? 'recalc';
    let output;
    if (mode === 'recalc') output = await measureRecalculation(database, profile);
    else if (mode === 'progress') output = await measureProgress(database, profile);
    else if (mode === 'queue') output = await measureQueue(database);
    else throw new Error(`Unknown P5_MEASURE_MODE=${mode}`);
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } finally {
    await database.destroy();
  }
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({ event: 'p5_measurement_failed', error: error instanceof Error ? error.message : String(error) })}\n`);
  process.exitCode = 1;
});
