import { randomUUID } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { performance } from 'node:perf_hooks';

import { CompiledQuery, sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { PostgresSubmissionRepositoryFactory } from '../../src/data/submission.repository';
import { RequestContextProvider } from '../../src/http/request-context';
import { SubmissionApplicationService } from '../../src/submission/application.service';
import { SubmissionController } from '../../src/submission/submission.controller';
import { createTestDatabase } from '../support/test-database';

type ExplainNode = {
  readonly 'Node Type'?: string;
  readonly 'Actual Rows'?: number;
  readonly 'Actual Loops'?: number;
  readonly 'Relation Name'?: string;
  readonly 'CTE Name'?: string;
  readonly Plans?: readonly ExplainNode[];
  readonly [key: string]: unknown;
};

type ExplainPlan = {
  readonly Plan: ExplainNode;
  readonly 'Execution Time'?: number;
};

type Scenario = {
  readonly name: string;
  readonly extraEntities: number;
  readonly extraPeriods: number;
};

type PlanMetrics = {
  readonly executionMs: number;
  readonly totalNodeExecutions: number;
  readonly factPartitionLoops: number;
  readonly factPartitionScans: readonly {
    readonly relation: string;
    readonly loops: number;
    readonly rows: number;
  }[];
  readonly rowsReturned: number;
  readonly cteRows: Readonly<Record<string, number>>;
};

type Measurement = {
  readonly scenario: string;
  readonly statistics: 'unanalysed' | 'analysed';
  readonly entities: number;
  readonly periods: number;
  readonly facts: number;
  readonly bindings: number;
  readonly resolveMs: number;
  readonly plan: PlanMetrics;
};

type StatisticsState = {
  readonly relation: string;
  readonly lastAnalyze: string | null;
  readonly lastAutoAnalyze: string | null;
};

const SCENARIOS: readonly Scenario[] = [
  { name: 'baseline-4-entities-66-periods', extraEntities: 0, extraPeriods: 0 },
  { name: 'entity-sweep-19-entities-66-periods', extraEntities: 15, extraPeriods: 0 },
  { name: 'period-sweep-4-entities-132-periods', extraEntities: 0, extraPeriods: 66 },
  { name: 'combined-19-entities-132-periods', extraEntities: 15, extraPeriods: 66 },
];

const PARENT_SUBMISSION_ID = '00000000-0000-4000-8000-00000000f901';
const PARENT_SUBMISSION_EVENT_ID = '00000000-0000-4000-8000-00000000f902';

function assertPlanValue(value: unknown): ExplainPlan {
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
    return value[0] as ExplainPlan;
  }
  if (typeof value === 'string') {
    const parsed: unknown = JSON.parse(value);
    return assertPlanValue(parsed);
  }
  throw new Error('EXPLAIN did not return a JSON plan.');
}

function allNodes(root: ExplainNode): readonly ExplainNode[] {
  const result: ExplainNode[] = [];
  const visit = (node: ExplainNode): void => {
    result.push(node);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(root);
  return result;
}

function planMetrics(plan: ExplainPlan): PlanMetrics {
  const nodes = allNodes(plan.Plan);
  const factPartitionLoops = Math.max(
    ...nodes
      .filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'))
      .map((node) => node['Actual Loops'] ?? 0),
    0,
  );
  const cteRows: Record<string, number> = {};
  for (const node of nodes) {
    const cteName = node['CTE Name'];
    if (typeof cteName !== 'string') continue;
    cteRows[cteName] = Math.max(cteRows[cteName] ?? 0, node['Actual Rows'] ?? 0);
  }
  return {
    executionMs: plan['Execution Time'] ?? 0,
    totalNodeExecutions: nodes.reduce((sum, node) => sum + (node['Actual Loops'] ?? 0), 0),
    factPartitionLoops,
    factPartitionScans: nodes
      .filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'))
      .map((node) => ({
        relation: node['Relation Name'] as string,
        loops: node['Actual Loops'] ?? 0,
        rows: node['Actual Rows'] ?? 0,
      })),
    rowsReturned: plan.Plan['Actual Rows'] ?? 0,
    cteRows,
  };
}

async function analyse(database: TideDatabase): Promise<void> {
  for (const table of [
    'tenant', 'entity', 'hierarchy_version', 'entity_edge', 'period', 'indicator', 'fact_value',
  ]) {
    await sql.raw(`ANALYZE ${table}`).execute(database);
  }
}

async function statisticsState(database: TideDatabase): Promise<readonly StatisticsState[]> {
  const result = await sql<StatisticsState>`
    SELECT relname AS relation,
           last_analyze AS "lastAnalyze",
           last_autoanalyze AS "lastAutoAnalyze"
      FROM pg_stat_all_tables
     WHERE schemaname = 'public'
       AND relname IN ('period', 'indicator', 'entity_edge', 'fact_value_2026')
     ORDER BY relname
  `.execute(database);
  return result.rows;
}

async function explainResolution(
  database: TideDatabase,
  input: {
    readonly entityId: string;
    readonly periodId: string;
    readonly bindings: Awaited<ReturnType<PostgresBindingRepository['getBindings']>>;
  },
): Promise<{ readonly resolveMs: number; readonly plan: PlanMetrics }> {
  let compiled: { readonly sql: string; readonly parameters: readonly unknown[] } | undefined;
  const capture: KyselyPlugin = {
    transformQuery({ node, queryId }) {
      compiled = database.getExecutor().compileQuery(node, queryId);
      return node;
    },
    async transformResult({ result }) {
      return result;
    },
  };
  const plannedDatabase = database.withPlugin(capture) as TideDatabase;
  const repository = PostgresBindingRepository.fromDatabase(plannedDatabase, SEED_IDS.tenant);
  const started = performance.now();
  const resolved = await repository.resolveBindings({
    tenantId: SEED_IDS.tenant,
    entityId: input.entityId,
    periodId: input.periodId,
    bindings: input.bindings,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: new Date(),
  });
  const resolveMs = performance.now() - started;
  if (!compiled) throw new Error('The resolution query was not captured.');

  const explainResult = await plannedDatabase.executeQuery<{ readonly 'QUERY PLAN': unknown }>(
    CompiledQuery.raw(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${compiled.sql}`,
      [...compiled.parameters],
    ),
  );
  const plan = assertPlanValue(explainResult.rows[0]?.['QUERY PLAN']);
  const metrics = planMetrics(plan);
  console.log(JSON.stringify({
    kind: 'resolution',
    resolveMs: Number(resolveMs.toFixed(3)),
    returnedByRepository: resolved.facts.length,
    plan: metrics,
  }));
  return { resolveMs, plan: metrics };
}

function entityIdFor(index: number): string {
  return `00000000-0000-4000-8000-00000000d${String(index).padStart(3, '0')}`;
}

function periodIdFor(index: number): string {
  return `00000000-0000-4000-8000-00000000f${String(index).padStart(3, '0')}`;
}

async function addEntities(database: TideDatabase, count: number): Promise<void> {
  if (count === 0) return;
  const values = Array.from({ length: count }, (_, index) => {
    const code = `UNIT_${String.fromCharCode('D'.charCodeAt(0) + index)}`;
    return {
      entity_id: entityIdFor(index + 1),
      tenant_id: SEED_IDS.tenant,
      code,
      name: code,
      entity_type: 'MEMBER_UNIT' as const,
      valid_from: '2026-01-01',
    };
  });
  await database.insertInto('entity').values(values).execute();
  await database.insertInto('entity_edge').values(values.map((value) => ({
    hv_id: SEED_IDS.hierarchy,
    child_entity_id: value.entity_id,
    parent_entity_id: SEED_IDS.parent,
    tenant_id: SEED_IDS.tenant,
    ownership_pct: 100,
    method: 'FULL',
  }))).execute();
}

async function addPeriods(database: TideDatabase, count: number): Promise<void> {
  if (count === 0) return;
  const values = Array.from({ length: count }, (_, index) => {
    const month = index + 1;
    const year = 2028 + Math.floor(index / 12);
    const monthNumber = ((month - 1) % 12) + 1;
    const code = `F25-${year}-${String(monthNumber).padStart(2, '0')}-${Math.ceil(month / 12)}`;
    const start = `${year}-${String(monthNumber).padStart(2, '0')}-01`;
    const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
    const nextYear = monthNumber === 12 ? year + 1 : year;
    const end = new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() - 1);
    return {
      period_id: periodIdFor(index + 1),
      tenant_id: SEED_IDS.tenant,
      grain: 'MONTH' as const,
      code,
      start_date: start,
      end_date: end.toISOString().slice(0, 10),
      fiscal_year: year,
      parent_period_id: null,
      is_closed: false,
    };
  });
  await database.insertInto('period').values(values).execute();
}

async function addParentSubmission(database: TideDatabase): Promise<void> {
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
      due_at, submitted_at, created_at, kind, version_no, is_current
    ) VALUES (
      ${PARENT_SUBMISSION_ID}::uuid, ${SEED_IDS.tenant}::uuid,
      ${SEED_IDS.templateVersion}::uuid, ${SEED_IDS.parent}::uuid,
      ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.scenarioPlan}::uuid, 'DRAFT',
      TIMESTAMPTZ '2026-02-05 08:00:00+00', NULL,
      TIMESTAMPTZ '2026-01-10 08:00:00+00', 'UNIT', 1, TRUE
    )
  `.execute(database);
  await sql`
    INSERT INTO submission_event (
      event_id, submission_id, tenant_id, from_state, to_state, actor, comment, at
    ) VALUES (
      ${PARENT_SUBMISSION_EVENT_ID}::uuid, ${PARENT_SUBMISSION_ID}::uuid,
      ${SEED_IDS.tenant}::uuid, NULL, 'DRAFT', 'f25-measurement', NULL,
      TIMESTAMPTZ '2026-01-10 08:00:00+00'
    )
  `.execute(database);
}

async function counts(database: TideDatabase): Promise<{
  readonly entities: number;
  readonly periods: number;
  readonly facts: number;
}> {
  const [entities, periods, facts] = await Promise.all([
    database.selectFrom('entity').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow(),
    database.selectFrom('period').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow(),
    database.selectFrom('fact_value').select(({ fn }) => fn.countAll<number>().as('count')).where('tenant_id', '=', SEED_IDS.tenant).executeTakeFirstOrThrow(),
  ]);
  return {
    entities: Number(entities.count),
    periods: Number(periods.count),
    facts: Number(facts.count),
  };
}

async function measureScenario(scenario: Scenario): Promise<void> {
  const testDatabase = await createTestDatabase();
  try {
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    await addEntities(database, scenario.extraEntities);
    await addPeriods(database, scenario.extraPeriods);

    const bindingRepository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const bindings = await bindingRepository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    const currentCounts = await counts(database);
    const base = {
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings,
    } as const;

    console.log(JSON.stringify({
      kind: 'statistics-before-first-plan',
      scenario: scenario.name,
      state: await statisticsState(database),
    }));

    for (const statistics of ['unanalysed', 'analysed'] as const) {
      if (statistics === 'analysed') await analyse(database);
      const resolution = await explainResolution(database, base);
      const measurement: Measurement = {
        scenario: scenario.name,
        statistics,
        ...currentCounts,
        bindings: bindings.length,
        resolveMs: resolution.resolveMs,
        plan: resolution.plan,
      };
      console.log(JSON.stringify(measurement));
    }

    if (scenario.name === 'combined-19-entities-132-periods') {
      await addParentSubmission(database);
      const requestContext = new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'f25-measurement-parent', entityId: SEED_IDS.parent },
          roleCode: 'PARENT_APPROVER',
        },
      });
      const repositoryFactory = new PostgresSubmissionRepositoryFactory(database);
      const application = new SubmissionApplicationService(
        requestContext,
        repositoryFactory,
        fileStore,
        createCalcEngine,
      );
      const controller = new SubmissionController(application, requestContext);
      const detailStarted = performance.now();
      await controller.detail(PARENT_SUBMISSION_ID);
      const detailMs = performance.now() - detailStarted;
      console.log(JSON.stringify({
        kind: 'part-c-detail-handler',
        submissionId: PARENT_SUBMISSION_ID,
        entities: currentCounts.entities,
        periods: currentCounts.periods,
        facts: currentCounts.facts,
        bindings: bindings.length,
        elapsedMs: Number(detailMs.toFixed(3)),
        note: 'Direct Nest route-handler invocation; excludes network and HTTP-server overhead.',
      }));

      const submitStarted = performance.now();
      await controller.submit(PARENT_SUBMISSION_ID, {
        submissionId: PARENT_SUBMISSION_ID,
        idempotencyKey: randomUUID(),
        comment: 'F25 measurement comment.',
      });
      const submitMs = performance.now() - submitStarted;
      console.log(JSON.stringify({
        kind: 'part-c-submit-handler',
        submissionId: PARENT_SUBMISSION_ID,
        entities: currentCounts.entities,
        periods: currentCounts.periods,
        facts: currentCounts.facts,
        bindings: bindings.length,
        elapsedMs: Number(submitMs.toFixed(3)),
        note: 'Direct Nest route-handler invocation; includes server recalculation and transaction, excludes network and queue latency.',
      }));
    }
  } finally {
    await testDatabase.cleanup();
  }
}

async function main(): Promise<void> {
  const scenarios = process.env.F25_SCENARIO === undefined
    ? SCENARIOS
    : SCENARIOS.filter((scenario) => scenario.name === process.env.F25_SCENARIO);
  if (scenarios.length === 0) throw new Error(`Unknown F25_SCENARIO: ${process.env.F25_SCENARIO}`);
  console.log(JSON.stringify({
    instrument: 'F25 resolveBindings fan-out measurement',
    node: process.version,
    cpuCount: availableParallelism(),
    database: 'private PostgreSQL database created by test-database.ts; database service is Docker Compose postgres',
    scenarios: scenarios.map((scenario) => scenario.name),
  }));
  for (const scenario of scenarios) await measureScenario(scenario);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
