import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CompiledQuery, sql, type KyselyPlugin, type Transaction } from 'kysely';
import { SEED_IDS, type Database, type TideDatabase } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { PostgresOpeningBalanceRepository } from '../../src/data/opening-balance.repository';
import { PostgresSubmissionRepositoryFactory } from '../../src/data/submission.repository';
import type { BindingRecord } from '../../src/binding/types';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { RequestContextProvider } from '../../src/http/request-context';
import { SubmissionApplicationService } from '../../src/submission/application.service';
import { SubmissionController } from '../../src/submission/submission.controller';
import { createTestDatabase } from '../support/test-database';
import {
  captureDatabaseMeasurementManifest,
  type ExplainNode,
  type ExplainPlan,
} from './resolve-bindings.measurement-support';
import { addMeasurementEntities } from './resolve-bindings.f33-fixtures';

type Variant = 'main' | 'candidate';
type Shape = 'demo' | 'pilot';
type StatisticsState = 'unanalysed' | 'analysed';
type Volume = 159 | 359 | 1159;

const variant = process.env.F33_VARIANT as Variant | undefined;
const shape = process.env.F33_SHAPE as Shape | undefined;
const state = process.env.F33_STATE as StatisticsState | undefined;
const volume = Number(process.env.F33_VOLUME) as Volume;
const replicate = Number(process.env.F33_REPLICATE);
const orderIndex = Number(process.env.F33_ORDER_INDEX);
const outputPath = process.env.F33_OUTPUT;
const expectedSourceSha256 = process.env.F33_EXPECTED_SOURCE_SHA256;

if (variant !== 'main' && variant !== 'candidate') throw new Error('F33_VARIANT must be main or candidate.');
if (shape !== 'demo' && shape !== 'pilot') throw new Error('F33_SHAPE must be demo or pilot.');
if (state !== 'unanalysed' && state !== 'analysed') throw new Error('F33_STATE must be unanalysed or analysed.');
if (shape === 'demo' && ![159, 359, 1159].includes(volume)) throw new Error('F33_VOLUME is invalid.');
if (shape === 'pilot' && volume !== 159) throw new Error('Pilot F33_VOLUME must be 159.');
if (!Number.isInteger(replicate) || replicate < 1 || replicate > 3) throw new Error('F33_REPLICATE is invalid.');
if (!Number.isInteger(orderIndex) || orderIndex < 0 || orderIndex > 3) throw new Error('F33_ORDER_INDEX is invalid.');
if (!outputPath || !expectedSourceSha256) throw new Error('F33_OUTPUT and F33_EXPECTED_SOURCE_SHA256 are required.');

const EXTRA_FACTS: Readonly<Record<Volume, number>> = { 159: 0, 359: 200, 1159: 1000 };
const NOISE_INDICATOR_COUNT = 50;
const NOISE_PERIOD_COUNT = 12;
const NOISE_ENTITIES = [SEED_IDS.parent, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC] as const;
const EXTRA_ENTITY_COUNT = 15;
const PILOT_PARENT_SUBMISSION_ID = '00000000-0000-4000-8000-00000000f931';
const PILOT_PARENT_SUBMISSION_EVENT_ID = '00000000-0000-4000-8000-00000000f932';

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function noiseIndicatorId(index: number): string {
  return '00000000-0000-4000-8000-' + (0x0f3000 + index).toString(16).padStart(12, '0');
}

function noiseFactId(index: number): string {
  return '00000000-0000-4000-8000-' + (0x0f4000 + index).toString(16).padStart(12, '0');
}

async function insertNoise(database: TideDatabase, extraFacts: number): Promise<void> {
  await database.insertInto('indicator').values(Array.from({ length: NOISE_INDICATOR_COUNT }, (_, index) => ({
    indicator_id: noiseIndicatorId(index),
    tenant_id: SEED_IDS.tenant,
    code: 'F33_NOISE_' + String(index + 1).padStart(2, '0'),
    name: 'F33 measurement noise ' + (index + 1),
    parent_id: null,
    agg_method: 'SUM' as const,
    input_mode: 'INPUT_ONLY' as const,
    value_type: 'MONEY' as const,
    unit: 'VND',
    sign_convention: 'NATURAL' as const,
  }))).execute();
  if (extraFacts === 0) return;
  const coordinateCount = NOISE_ENTITIES.length * NOISE_PERIOD_COUNT * NOISE_INDICATOR_COUNT;
  await database.insertInto('fact_value').values(Array.from({ length: extraFacts }, (_, index) => {
    const coordinate = (index * 37) % coordinateCount;
    const entityIndex = coordinate % NOISE_ENTITIES.length;
    const periodIndex = Math.floor(coordinate / NOISE_ENTITIES.length) % NOISE_PERIOD_COUNT;
    const indicatorIndex = Math.floor(coordinate / (NOISE_ENTITIES.length * NOISE_PERIOD_COUNT));
    return {
      fact_id: noiseFactId(index),
      tenant_id: SEED_IDS.tenant,
      entity_id: NOISE_ENTITIES[entityIndex]!,
      period_id: SEED_IDS.months[periodIndex]!,
      indicator_id: noiseIndicatorId(indicatorIndex),
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT' as const,
      component_key: 'f33-noise-' + index,
      value_num: String(index + 1),
      currency_code: 'VND',
      valid_from: new Date('2026-03-01T00:00:00.000Z'),
      is_void: false,
      created_by: 'f33-measurement',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    };
  })).execute();
}

async function addPilotHierarchy(database: TideDatabase): Promise<readonly string[]> {
  return addMeasurementEntities(database, EXTRA_ENTITY_COUNT);
}

async function addPilotOpeningBalances(database: TideDatabase, entityIds: readonly string[]): Promise<void> {
  await database.insertInto('indicator_component').values({
    tenant_id: SEED_IDS.tenant,
    indicator_id: SEED_IDS.indicators.cashReceipts,
    component_key: 'opening-balance',
    name: 'F33 measurement opening balance',
  }).execute();
  await new PostgresOpeningBalanceRepository(database).insertLoad({
    tenantId: SEED_IDS.tenant,
    actor: 'f33-pilot-opening-loader',
    approvedBy: 'f33-pilot-opening-approver',
    entries: entityIds.map((entityId, index) => ({
      entityId,
      periodId: SEED_IDS.januaryDays[0],
      indicatorId: SEED_IDS.indicators.cashReceipts,
      scenarioId: SEED_IDS.scenarioPlan,
      dimTupleId: SEED_IDS.emptyTuple,
      fiscalYear: 2026,
      value: String(900000000 + index * 1000003),
      currencyCode: 'VND',
      validFrom: '2026-02-15T08:00:00.000Z',
      reason: 'F33 pilot hierarchy distinguishable opening balance.',
    })),
  });
}

async function addParentSubmission(database: TideDatabase): Promise<void> {
  await database.insertInto('submission').values({
    submission_id: PILOT_PARENT_SUBMISSION_ID,
    tenant_id: SEED_IDS.tenant,
    tv_id: SEED_IDS.templateVersion,
    entity_id: SEED_IDS.parent,
    period_id: SEED_IDS.months[0],
    scenario_id: SEED_IDS.scenarioPlan,
    state: 'DRAFT',
    locked_by: null,
    lock_expires_at: null,
    due_at: new Date('2026-02-05T08:00:00Z'),
    submitted_at: null,
    snapshot_id: null,
    created_at: new Date('2026-01-10T08:00:00Z'),
    kind: 'UNIT',
    version_no: 1,
    supersedes_id: null,
    is_current: true,
    hv_id: null,
  }).execute();
  await database.insertInto('submission_event').values({
    event_id: PILOT_PARENT_SUBMISSION_EVENT_ID,
    submission_id: PILOT_PARENT_SUBMISSION_ID,
    tenant_id: SEED_IDS.tenant,
    from_state: null,
    to_state: 'DRAFT',
    actor: 'f33-pilot',
    comment: null,
    failure_code: null,
    at: new Date('2026-01-10T08:00:00Z'),
  }).execute();
}

function canonicalResolution(result: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>>): string {
  return JSON.stringify({
    facts: [...result.facts].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    periods: [...result.periods].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  });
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

function planMetrics(plan: ExplainPlan) {
  const nodes = allNodes(plan.Plan);
  return {
    planningTimeMs: plan['Planning Time'] ?? null,
    executionTimeMs: plan['Execution Time'] ?? null,
    sharedBlocks: Number(plan.Plan['Shared Hit Blocks'] ?? 0) + Number(plan.Plan['Shared Read Blocks'] ?? 0),
    tempReadBlocks: Number(plan.Plan['Temp Read Blocks'] ?? 0),
    tempWrittenBlocks: Number(plan.Plan['Temp Written Blocks'] ?? 0),
    workersPlanned: nodes.reduce((sum, node) => sum + Number(node['Workers Planned'] ?? 0), 0),
    workersLaunched: nodes.reduce((sum, node) => sum + Number(node['Workers Launched'] ?? 0), 0),
    jit: plan.JIT ?? null,
    rowsReturned: Number(plan.Plan['Actual Rows'] ?? 0),
    relationNames: [...new Set(nodes
      .map((node) => node['Relation Name'])
      .filter((value): value is string => typeof value === 'string'))].sort(),
  };
}

function canonicalParameters(parameters: readonly unknown[]): string {
  return JSON.stringify(parameters, (_, value) => (
    value instanceof Date ? value.toISOString() : typeof value === 'bigint' ? value.toString() : value
  ));
}

type CapturedStatement = {
  readonly sql: string;
  readonly parameters: readonly unknown[];
  rows: readonly Record<string, unknown>[];
};

async function invoke(
  database: TideDatabase,
  input: Parameters<PostgresBindingRepository['resolveBindings']>[0],
  expectedHashes: readonly string[] | null,
): Promise<{
  readonly wallMs: number;
  readonly result: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>>;
  readonly statements: readonly { readonly sql: string; readonly parameters: readonly unknown[] }[];
  readonly rawRows: readonly (readonly Record<string, unknown>[])[];
}> {
  const statements: CapturedStatement[] = [];
  const capture: KyselyPlugin = {
    transformQuery({ node, queryId }) {
      const compiled = database.getExecutor().compileQuery(node, queryId);
      statements.push({ sql: compiled.sql, parameters: compiled.parameters, rows: [] });
      return node;
    },
    async transformResult({ result }) {
      const current = statements[statements.length - 1];
      if (current) current.rows = result.rows as readonly Record<string, unknown>[];
      return result;
    },
  };
  let resolved: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>> | undefined;
  const started = performance.now();
  await database.transaction().setIsolationLevel('repeatable read').execute(async (transaction) => {
    const traced = transaction.withPlugin(capture) as Transaction<Database>;
    resolved = await PostgresBindingRepository.fromTransaction(traced, SEED_IDS.tenant).resolveBindings(input);
  });
  const wallMs = performance.now() - started;
  const statementsOut = statements.map(({ sql: text, parameters }) => ({ sql: text, parameters }));
  const hashes = statementsOut.map((statement) => sha256(statement.sql));
  const expectedCount = variant === 'candidate' ? 2 : 1;
  if (statementsOut.length !== expectedCount) throw new Error('Resolver statement count ' + statementsOut.length + ', expected ' + expectedCount + '.');
  if (expectedHashes && JSON.stringify(hashes) !== JSON.stringify(expectedHashes)) {
    throw new Error('Resolver SQL hashes changed: ' + JSON.stringify(hashes) + ' versus ' + JSON.stringify(expectedHashes) + '.');
  }
  if (!resolved) throw new Error('Resolver did not return a result.');
  return {
    wallMs,
    result: resolved,
    statements: statementsOut,
    rawRows: statements.map((statement) => statement.rows),
  };
}

async function explain(database: TideDatabase, statements: readonly { readonly sql: string; readonly parameters: readonly unknown[] }[]): Promise<readonly ExplainPlan[]> {
  const plans: ExplainPlan[] = [];
  for (const statement of statements) {
    const result = await database.executeQuery<{ readonly 'QUERY PLAN': unknown }>(
      CompiledQuery.raw(
        'EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON) ' + statement.sql,
        [...statement.parameters],
      ),
    );
    const value = result.rows[0]?.['QUERY PLAN'];
    if (!Array.isArray(value) || value.length === 0) throw new Error('EXPLAIN did not return a JSON plan.');
    plans.push(value[0] as ExplainPlan);
  }
  return plans;
}

function rowsByKind(rows: readonly Record<string, unknown>[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const kind = String(row.row_kind ?? row.result_kind ?? 'UNKNOWN');
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function jsonPayloadBytes(statement: { readonly parameters: readonly unknown[] }): readonly { readonly bytes: number; readonly rows: number }[] {
  return statement.parameters.flatMap((value) => {
    if (typeof value !== 'string' || !value.trim().startsWith('[')) return [];
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? [{ bytes: Buffer.byteLength(value), rows: parsed.length }] : [];
    } catch {
      return [];
    }
  });
}

async function directDiagnostics(database: TideDatabase, fileStore: InMemoryWorkbookFileStore): Promise<{
  readonly detailMs: number;
  readonly submitMs: number;
  readonly submitState: string;
  readonly eventToState: string | null;
}> {
  await addParentSubmission(database);
  const requestContext = new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'f33-pilot-parent', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
  const repositoryFactory = new PostgresSubmissionRepositoryFactory(database);
  const application = new SubmissionApplicationService(requestContext, repositoryFactory, fileStore, createCalcEngine);
  const controller = new SubmissionController(application, requestContext);
  const detailStarted = performance.now();
  await controller.detail(PILOT_PARENT_SUBMISSION_ID);
  const detailMs = performance.now() - detailStarted;
  const submitStarted = performance.now();
  const result = await controller.submit(PILOT_PARENT_SUBMISSION_ID, {
    submissionId: PILOT_PARENT_SUBMISSION_ID,
    idempotencyKey: 'f33-' + variant + '-' + replicate,
    comment: 'F33 direct commit diagnostic.',
  });
  const submitMs = performance.now() - submitStarted;
  if (result.submission.state !== 'SUBMITTED' || result.event?.toState !== 'SUBMITTED') {
    throw new Error('Direct commit diagnostic did not submit: ' + JSON.stringify(result));
  }
  return {
    detailMs,
    submitMs,
    submitState: result.submission.state,
    eventToState: result.event?.toState ?? null,
  };
}

async function main(): Promise<void> {
  const sourcePath = path.resolve(__dirname, '../../src/data/binding.repository.ts');
  const sourceSha256 = sha256(readFileSync(sourcePath, 'utf8'));
  if (sourceSha256 !== expectedSourceSha256) throw new Error('Source SHA mismatch: ' + sourceSha256);

  const testDatabase = await createTestDatabase();
  try {
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    await loadDemoOpeningBalances(testDatabase.database, { demonstrationPeriodCode: '2026-12' });
    let entityCount = 4;
    if (shape === 'pilot') {
      const extraEntityIds = await addPilotHierarchy(testDatabase.database);
      await addPilotOpeningBalances(testDatabase.database, extraEntityIds);
      entityCount += extraEntityIds.length;
    } else {
      await insertNoise(testDatabase.database, EXTRA_FACTS[volume]!);
    }
    for (const table of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) {
      await sql.raw('ANALYZE ' + table).execute(testDatabase.database);
    }
    if (state === 'analysed') await sql.raw('ANALYZE entity_edge').execute(testDatabase.database);

    const statisticsManifest = await captureDatabaseMeasurementManifest(testDatabase.database);
    const edgeStats = statisticsManifest.relationStatistics.find((row) => row.relation === 'entity_edge');
    if (!edgeStats) throw new Error('entity_edge statistics missing.');
    if (state === 'unanalysed' && (edgeStats.lastAnalyze !== null || edgeStats.lastAutoanalyze !== null)) {
      throw new Error('Unanalysed entity_edge is not clean: ' + JSON.stringify(edgeStats));
    }
    if (state === 'analysed' && (edgeStats.lastAnalyze === null || edgeStats.lastAutoanalyze !== null)) {
      throw new Error('Analysed entity_edge state is invalid: ' + JSON.stringify(edgeStats));
    }

    const repository = PostgresBindingRepository.fromDatabase(testDatabase.database, SEED_IDS.tenant);
    const bindings = await repository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    if (bindings.length !== 101) throw new Error('Expected 101 bindings, found ' + bindings.length);
    const facts = await testDatabase.database.selectFrom('fact_value')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('tenant_id', '=', SEED_IDS.tenant)
      .executeTakeFirstOrThrow();
    const factCount = Number(facts.count);
    const expectedFacts = shape === 'pilot' ? 159 + EXTRA_ENTITY_COUNT : volume;
    if (factCount !== expectedFacts) throw new Error('Expected ' + expectedFacts + ' facts, found ' + factCount);

    const input = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-12-31T23:59:59.000Z'),
    } as const;

    const first = await invoke(testDatabase.database, input, null);
    const hashes = first.statements.map((statement) => sha256(statement.sql));
    const warmups = [
      await invoke(testDatabase.database, input, hashes),
      await invoke(testDatabase.database, input, hashes),
    ];
    const observations = [
      await invoke(testDatabase.database, input, hashes),
      await invoke(testDatabase.database, input, hashes),
      await invoke(testDatabase.database, input, hashes),
      await invoke(testDatabase.database, input, hashes),
      await invoke(testDatabase.database, input, hashes),
    ];
    const allResults = [first, ...warmups, ...observations];
    for (const invocation of allResults) {
      if (invocation.result.facts.length !== 11 || invocation.result.periods.length !== 101) {
        throw new Error('Resolution witness failed: ' + invocation.result.facts.length + '/' + invocation.result.periods.length);
      }
    }
    const outputHashes = allResults.map((invocation) => sha256(canonicalResolution(invocation.result)));
    if (new Set(outputHashes).size !== 1) throw new Error('Resolution output changed within one cell.');

    const plans = await explain(testDatabase.database, first.statements);
    const timingObservations = observations.map((invocation) => Number(invocation.wallMs.toFixed(3)));
    const firstExecutionMs = Number(first.wallMs.toFixed(3));
    const median = [...timingObservations].sort((left, right) => left - right)[2]!;
    const maxRelativeSpread = Math.max(...timingObservations.map((value) => Math.abs(value - median) / median));
    const planMetricsByStatement = plans.map(planMetrics);
    const stageRows = first.rawRows.map(rowsByKind);
    const payloads = first.statements.flatMap(jsonPayloadBytes);
    const diagnostics = shape === 'pilot' ? await directDiagnostics(testDatabase.database, fileStore) : null;

    const artifact = {
      schemaVersion: 1,
      capture: {
        variant,
        shape,
        volume,
        replicate,
        statisticsState: state,
        orderIndex,
        node: process.version,
        databaseTopology: 'one fresh private database per cell',
        transactionIsolation: 'repeatable read',
        protocol: 'fresh database; publish; opening balances; shape fixture; ANALYZE tenant/entity/period/indicator/fact_value; optional entity_edge ANALYZE; first; two warm-ups; five observations; separate EXPLAIN per resolver statement',
      },
      sourceSha256,
      workload: {
        entities: entityCount,
        periods: 66,
        facts: factCount,
        bindings: bindings.length,
        resolvedFacts: 11,
        resolvedPeriods: 101,
        canonicalOutputSha256: outputHashes[0],
        canonicalParametersSha256: first.statements.map((statement) => sha256(canonicalParameters(statement.parameters))),
        statementSqlSha256: hashes,
        resolverStatementCount: first.statements.length,
        stageRows,
        payloads,
      },
      timing: {
        firstExecutionMs,
        warmupsMs: warmups.map((invocation) => Number(invocation.wallMs.toFixed(3))),
        observationsMs: timingObservations,
        medianMs: Number(median.toFixed(3)),
        maxRelativeSpread: Number(maxRelativeSpread.toFixed(6)),
      },
      statisticsManifest,
      statements: first.statements.map((statement, index) => ({
        sql: statement.sql,
        sqlSha256: hashes[index],
        parameters: statement.parameters,
        parameterCount: statement.parameters.length,
        parametersSha256: sha256(canonicalParameters(statement.parameters)),
        rawRows: first.rawRows[index],
        plan: planMetricsByStatement[index],
        rawPlan: plans[index],
      })),
      diagnostics,
    };
    mkdirSync(path.dirname(outputPath!), { recursive: true });
    writeFileSync(outputPath!, JSON.stringify(artifact, null, 2) + '\n');
    console.log(JSON.stringify({
      kind: 'f33-cell',
      variant,
      shape,
      volume,
      replicate,
      statisticsState: state,
      orderIndex,
      firstExecutionMs,
      medianMs: artifact.timing.medianMs,
      maxRelativeSpread: artifact.timing.maxRelativeSpread,
      factCount,
      entityCount,
      statementSqlSha256: hashes,
      resolverStatementCount: first.statements.length,
      stageRows,
      payloads,
      planMetrics: planMetricsByStatement,
      diagnostics,
      outputPath,
    }));
  } finally {
    await testDatabase.cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
