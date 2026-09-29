import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CompiledQuery, sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';
import { cellKey, createCalcEngine, type CellValue } from '@tide/calc-engine';

import { BindingService } from '../../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import type {
  BindingRepository,
  BindingRecord,
  BindingResolution,
  PublishWorkbookDocument,
} from '../../src/binding/types';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../../src/data/issuance.repository';
import { PostgresSubmissionRepositoryFactory } from '../../src/data/submission.repository';
import { RequestContextProvider } from '../../src/http/request-context';
import { SubmissionApplicationService, type SubmissionDetailResult } from '../../src/submission/application.service';
import type { SubmissionRepositoryFactory, TenantSubmissionRepository } from '../../src/submission/types';
import { publishDemoWorkbook } from '../../src/demo/publish';
import {
  createF37Fixture,
  F37_STATS_STATES,
  submissionIdForEntity,
  type F37Fixture,
  type F37IssuedSubmission,
  type F37StatisticsState,
} from './f37-support';
import {
  canonicalJson,
  captureCompiledResolution,
  resolverBindingPayload,
  sha256,
  type ExplainPlan,
  type ResolveBindingsInput,
} from './resolve-bindings.measurement-support';
import { createTestDatabase, type TestDatabase } from '../support/test-database';

const RESULTS_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F41-results');
const MARCH_PERIOD_ID = SEED_IDS.months[2]!;
const WATERMARK = '2026-12-31T23:59:59.000Z';
const FIXED_NOW_MS = Date.parse(WATERMARK);
const EXPECTED_MAIN_SQL_SHA256 = '659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c';
const EXPECTED_B2_SQL_SHA256 = 'e8a90c51771974cd7d46e5377e1de4cdf08888c8a79e14e4bf1cf79c44eca501';
const EXPECTED_ENTITY_COUNT = 18;
const EXPECTED_EDGE_COUNT = 17;
const EXPECTED_PERIOD_COUNT = 66;
const EXPECTED_FACT_COUNT = 577;
const EXPECTED_BINDING_COUNT = 101;
const WARMUPS_PER_SIDE = 2;
const OBSERVATIONS_PER_SIDE = 20;
const ABBA_ORDER = ['main', 'B2', 'B2', 'main'] as const;
const UNANALYSED_REGRESSION_CEILING = 1.2;
const BELOW_3000_MS = 3_000;
const BELOW_2000_MS = 2_000;
const B2_RECIPE = 'replace the coarse fact join with a LATERAL subquery using DISTINCT ON (source_type, component_key, currency_code) per request/ancestor/entity coordinate, ordered by valid_from DESC, fact_id DESC; retain coarse_values ordinal=1 and newest-row is_void filter';
const COARSE_SHEET = 'F41_COARSE';

type ResolverVariant = 'main' | 'B2';
type TimingPhase = 'equality' | 'warmup' | 'observation' | 'control';
type TimingOperation = 'detail' | 'statement' | 'explain';

type RawResolutionRow = {
  readonly binding_id: string;
  readonly currency_code: string;
  readonly value_num: string | null;
  readonly reason: string | null;
  readonly error_code: string | null;
  readonly error_detail: string | null;
  readonly period_id: string | null;
  readonly fiscal_year: number | null;
  readonly result_kind: 'FACT' | 'PERIOD';
};

type ResolverInputWitness = {
  readonly tenantId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly watermark: string;
  readonly bindingSet: readonly Record<string, unknown>[];
  readonly consolidatedSubmissionId: string | null;
};

type PreparedStatement = {
  readonly sql: string;
  readonly parameters: readonly unknown[];
  readonly sha256: string;
};

type PreparedResolver = {
  readonly input: ResolveBindingsInput;
  readonly inputWitness: ResolverInputWitness;
  readonly inputWitnessSha256: string;
  readonly main: PreparedStatement;
  readonly B2: PreparedStatement;
};

type ResolverTraceEvent = {
  readonly variant: ResolverVariant;
  readonly sqlSha256: string;
  readonly inputWitness: ResolverInputWitness;
  readonly inputWitnessSha256: string;
  readonly rawRowCount: number;
};

type DetailOutputWitness = {
  readonly cells: readonly { readonly key: string; readonly value: CellValue }[];
  readonly errorCodes: readonly { readonly code: string; readonly sheetName: string | null; readonly cellRef: string | null }[];
  readonly cellCount: number;
  readonly errorCount: number;
  readonly sha256: string;
};

type DetailRun = {
  readonly variant: ResolverVariant;
  readonly operation: TimingOperation;
  readonly phase: TimingPhase;
  readonly orderIndex: number;
  readonly elapsedMs: number;
  readonly timingSource: 'DETAIL';
  readonly resolverSqlSha256: string;
  readonly resolverInputWitnessSha256: string;
  readonly resolverRowCount: number | null;
  readonly materialisedCellCount: number | null;
  readonly materialisedIssueCount: number | null;
  readonly materialisedWitnessSha256: string | null;
  readonly detailResultHash: string | null;
  readonly detailResult: SubmissionDetailResult | null;
  readonly detailWitness: DetailOutputWitness | null;
};

type DetailObservation = Omit<DetailRun, 'detailResult' | 'detailWitness'>;

type TimingSummary = {
  readonly timingSource: 'DETAIL';
  readonly warmupsMs: readonly number[];
  readonly observationsMs: readonly number[];
  readonly count: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly medianRank: number;
  readonly p95Rank: number;
};

type InputManifest = {
  readonly submissionId: string;
  readonly templateVersionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly watermarkPolicy: 'fixed-clock';
  readonly watermark: string;
  readonly resolverInputWitnessSha256: string;
  readonly cashflowBindingCount: number;
  readonly fixture: {
    readonly entityCount: number;
    readonly directEdgeCount: number;
    readonly periodCount: number;
    readonly factCount: number;
  };
};

type DetailPairArtifact = {
  readonly diagnostic: 'F41';
  readonly variant: 'B2';
  readonly statisticsState: F37StatisticsState;
  readonly variantRecipe: string;
  readonly inputManifest: InputManifest;
  readonly mainSqlSha256: string;
  readonly B2SqlSha256: string;
  readonly equality: 'PASS';
  readonly mainResultHash: string;
  readonly B2ResultHash: string;
  readonly mainTiming: TimingSummary;
  readonly B2Timing: TimingSummary;
  readonly observations: readonly DetailObservation[];
};

type PairFailure = {
  readonly diagnostic: 'F41';
  readonly variant: 'B2';
  readonly statisticsState: F37StatisticsState;
  readonly equality: 'FAIL' | 'UNAVAILABLE';
  readonly error: string;
};

type ServiceFixture = {
  readonly database: TideDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly repositoryFactory: SubmissionRepositoryFactory;
};

type DetailRunner = {
  readonly variant: ResolverVariant;
  readonly database: TideDatabase;
  readonly submissionId: string;
  readonly prepared: PreparedResolver;
  readonly trace: ResolverTrace;
  readonly application: SubmissionApplicationService;
};

class ResolverTrace {
  readonly events: ResolverTraceEvent[] = [];
}

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function nearestRank(values: readonly number[], percentile: number): number {
  if (values.length === 0) throw new Error('F41 cannot calculate a percentile over zero observations.');
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)]!;
}

function timingSummary(warmupsMs: readonly number[], observationsMs: readonly number[]): TimingSummary {
  if (warmupsMs.length !== WARMUPS_PER_SIDE) throw new Error(`F41 expected ${WARMUPS_PER_SIDE} warmups, got ${warmupsMs.length}.`);
  if (observationsMs.length !== OBSERVATIONS_PER_SIDE) throw new Error(`F41 expected ${OBSERVATIONS_PER_SIDE} observations, got ${observationsMs.length}.`);
  return {
    timingSource: 'DETAIL',
    warmupsMs,
    observationsMs,
    count: observationsMs.length,
    medianMs: nearestRank(observationsMs, 0.5),
    p95Ms: nearestRank(observationsMs, 0.95),
    maxMs: Math.max(...observationsMs),
    medianRank: Math.ceil(0.5 * observationsMs.length),
    p95Rank: Math.ceil(0.95 * observationsMs.length),
  };
}

/** Pin the DRAFT submission's otherwise-fresh watermark for paired calls. */
async function withFixedClock<T>(callback: () => Promise<T>): Promise<T> {
  const NativeDate = globalThis.Date;
  class FixedDate extends NativeDate {
    constructor(value?: string | number | Date) {
      super(value === undefined ? FIXED_NOW_MS : value as string | number);
    }

    static override now(): number {
      return FIXED_NOW_MS;
    }
  }
  globalThis.Date = FixedDate as unknown as DateConstructor;
  try {
    return await callback();
  } finally {
    globalThis.Date = NativeDate;
  }
}

function resolverInputWitness(input: ResolveBindingsInput): ResolverInputWitness {
  return {
    tenantId: input.tenantId,
    entityId: input.entityId,
    periodId: input.periodId,
    scenarioId: input.scenarioId,
    watermark: input.watermark.toISOString(),
    bindingSet: resolverBindingPayload(input.bindings),
    consolidatedSubmissionId: input.consolidatedSubmissionId ?? null,
  };
}

function resolverInputHash(input: ResolveBindingsInput): string {
  return sha256(canonicalJson(resolverInputWitness(input)));
}

function detailOutputWitness(result: SubmissionDetailResult): DetailOutputWitness {
  const cells = [...result.materialised.inputs.entries()]
    .map(([key, value]) => ({ key, value }))
    .sort((left, right) => left.key.localeCompare(right.key));
  const errorCodes = result.materialised.issues
    .map((issue) => ({ code: issue.code, sheetName: issue.sheetName ?? null, cellRef: issue.cellRef ?? null }))
    .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
  const body = { cells, errorCodes };
  return {
    ...body,
    cellCount: cells.length,
    errorCount: errorCodes.length,
    sha256: sha256(canonicalJson(body)),
  };
}

function resolutionFromRows(rows: readonly RawResolutionRow[]): BindingResolution {
  return {
    facts: rows
      .filter((row) => row.result_kind === 'FACT')
      .map((row) => ({
        bindingId: row.binding_id,
        currencyCode: row.currency_code,
        valueNum: row.value_num ?? '',
        reason: row.reason,
        errorCode: row.error_code === '#N/A' || row.error_code === 'AGG_METHOD_UNSUPPORTED'
          ? row.error_code
          : undefined,
        errorDetail: row.error_detail,
      })),
    periods: rows
      .filter((row) => row.result_kind === 'PERIOD')
      .map((row) => ({
        bindingId: row.binding_id,
        periodId: row.period_id,
        fiscalYear: row.fiscal_year,
      })),
  };
}

function parseExplain(value: unknown): ExplainPlan {
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
    return value[0] as ExplainPlan;
  }
  if (typeof value === 'string') return parseExplain(JSON.parse(value) as unknown);
  throw new Error('F41 EXPLAIN did not return a JSON plan.');
}

async function explainAnalysed(database: TideDatabase, statement: PreparedStatement): Promise<ExplainPlan> {
  const result = await database.executeQuery<{ readonly 'QUERY PLAN': unknown }>(CompiledQuery.raw(
    `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON) ${statement.sql}`,
    [...statement.parameters],
  ));
  return parseExplain(result.rows[0]?.['QUERY PLAN']);
}

function coarseCteBounds(statement: string): { readonly start: number; readonly end: number } {
  const start = statement.indexOf('coarse_candidates AS (');
  const end = statement.indexOf('\n      ),\n      coarse_values AS (', start);
  if (start < 0 || end < 0) throw new Error('F41 could not locate coarse_candidates/coarse_values in compiled SQL.');
  return { start, end };
}

function replaceCoarseCte(statement: string, build: (joins: string) => string): string {
  const bounds = coarseCteBounds(statement);
  const cte = statement.slice(bounds.start, bounds.end);
  const fromMarker = '        FROM request_methods r\n';
  const fromIndex = cte.indexOf(fromMarker);
  if (fromIndex < 0) throw new Error('F41 could not locate the coarse fact join body.');
  const joins = cte.slice(fromIndex).trimEnd();
  const replacement = `      coarse_candidates AS (\n${build(joins)}\n`;
  return `${statement.slice(0, bounds.start)}${replacement}${statement.slice(bounds.end)}`;
}

function lateralFactJoin(joins: string): string {
  const factMarker = '        JOIN fact_value fv\n';
  const factStart = joins.indexOf(factMarker);
  if (factStart < 0) throw new Error('F41 B2 could not locate the coarse fact join.');
  const originalFactJoin = joins.slice(factStart).trimEnd();
  const onMarker = '         ON ';
  const onIndex = originalFactJoin.indexOf(onMarker);
  if (onIndex < 0) throw new Error('F41 B2 could not locate the coarse fact join predicate.');
  const conditions = originalFactJoin.slice(onIndex + onMarker.length).trim();
  const lateral = `        JOIN LATERAL (\n          SELECT DISTINCT ON (fv.source_type, fv.component_key, fv.currency_code)\n                 fv.entity_id,\n                 fv.period_id,\n                 fv.fact_id,\n                 fv.source_type,\n                 fv.component_key,\n                 fv.currency_code,\n                 fv.is_void\n          FROM fact_value fv\n          WHERE ${conditions}\n          ORDER BY fv.source_type, fv.component_key, fv.currency_code,\n                   fv.valid_from DESC, fv.fact_id DESC\n        ) fv ON TRUE`;
  return `${joins.slice(0, factStart)}${lateral}`;
}

function candidateB2(mainSql: string): string {
  const candidate = replaceCoarseCte(mainSql, (joins) => `        SELECT r.binding_id,
               fv.entity_id,
               fv.period_id,
               fv.fact_id,
               fv.source_type,
               fv.component_key,
               fv.currency_code,
               fv.is_void,
               1::bigint AS ordinal
${lateralFactJoin(joins)}`);
  if (candidate === mainSql) throw new Error('F41 B2 SQL is identical to main SQL.');
  return candidate;
}

function replaceOrThrow(value: string, search: string, replacement: string, label: string): string {
  if (!value.includes(search)) throw new Error(`F41 could not locate ${label}.`);
  return value.replace(search, replacement);
}

function candidateWrongExists(mainSql: string): string {
  return replaceOrThrow(mainSql, 'WHERE coarse.ordinal = 1 AND coarse.is_void = FALSE', 'WHERE coarse.is_void = FALSE', 'F41 exists-only coarse filter');
}

function candidateWrongTie(b2Sql: string): string {
  return replaceOrThrow(
    b2Sql,
    'ORDER BY fv.source_type, fv.component_key, fv.currency_code,\n                   fv.valid_from DESC, fv.fact_id DESC',
    'ORDER BY fv.source_type, fv.component_key, fv.currency_code,\n                   fv.valid_from DESC, fv.fact_id ASC',
    'F41 reversed B2 fact-id tie ordering',
  );
}

async function prepareResolver(database: TideDatabase, input: ResolveBindingsInput): Promise<PreparedResolver> {
  const main = await captureCompiledResolution(database, input);
  const mainSha256 = sha256(main.sql);
  if (mainSha256 !== EXPECTED_MAIN_SQL_SHA256) throw new Error(`F41 main resolver SQL changed: ${mainSha256}.`);
  const B2Sql = candidateB2(main.sql);
  const B2Sha256 = sha256(B2Sql);
  if (B2Sha256 !== EXPECTED_B2_SQL_SHA256) throw new Error(`F41 B2 SQL recipe changed: ${B2Sha256}.`);
  const inputWitness = resolverInputWitness(input);
  return {
    input,
    inputWitness,
    inputWitnessSha256: sha256(canonicalJson(inputWitness)),
    main: { sql: main.sql, parameters: main.parameters, sha256: mainSha256 },
    B2: { sql: B2Sql, parameters: main.parameters, sha256: B2Sha256 },
  };
}

function decorateBindingRepository(
  delegate: BindingRepository,
  database: TideDatabase,
  prepared: PreparedResolver,
  variant: ResolverVariant,
  trace: ResolverTrace,
  expectedInputWitnessSha256: string,
  sqlOverride?: string,
): BindingRepository {
  return new Proxy(delegate, {
    get(target, property) {
      if (property === 'resolveBindings') {
        return async (input: ResolveBindingsInput): Promise<BindingResolution> => {
          const inputWitness = resolverInputWitness(input);
          const inputWitnessSha256 = sha256(canonicalJson(inputWitness));
          if (inputWitnessSha256 !== expectedInputWitnessSha256) {
            throw new Error(`F41 resolver input mismatch: expectedSha256=${expectedInputWitnessSha256} actualSha256=${inputWitnessSha256} input=${canonicalJson(inputWitness)}`);
          }
          const statement = sqlOverride === undefined ? prepared[variant] : { ...prepared[variant], sql: sqlOverride, sha256: sha256(sqlOverride) };
          const result = await database.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
          trace.events.push({ variant, sqlSha256: statement.sha256, inputWitness, inputWitnessSha256, rawRowCount: result.rows.length });
          return resolutionFromRows(result.rows);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as BindingRepository;
}

function decoratedFactory(
  base: SubmissionRepositoryFactory,
  database: TideDatabase,
  prepared: PreparedResolver,
  variant: ResolverVariant,
  trace: ResolverTrace,
  expectedInputWitnessSha256 = prepared.inputWitnessSha256,
  sqlOverride?: string,
): SubmissionRepositoryFactory {
  return {
    forTenant(tenantId: string): TenantSubmissionRepository {
      const target = base.forTenant(tenantId);
      const bindingRepository = decorateBindingRepository(
        target.bindingRepository,
        database,
        prepared,
        variant,
        trace,
        expectedInputWitnessSha256,
        sqlOverride,
      );
      return new Proxy(target, {
        get(repository, property) {
          if (property === 'bindingRepository') return bindingRepository;
          const value = Reflect.get(repository, property, repository);
          return typeof value === 'function' ? value.bind(repository) : value;
        },
      }) as TenantSubmissionRepository;
    },
    listTenantIds: () => base.listTenantIds(),
  };
}

function requestContext(entityId: string, roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER'): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: `f41-${roleCode.toLowerCase()}-${entityId.slice(-4)}`, entityId },
      roleCode,
    },
  });
}

function makeRunner(
  fixture: ServiceFixture,
  prepared: PreparedResolver,
  variant: ResolverVariant,
  submissionId: string,
  entityId: string,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER',
  trace = new ResolverTrace(),
  expectedInputWitnessSha256 = prepared.inputWitnessSha256,
  sqlOverride?: string,
): DetailRunner {
  const repositoryFactory = decoratedFactory(
    fixture.repositoryFactory,
    fixture.database,
    prepared,
    variant,
    trace,
    expectedInputWitnessSha256,
    sqlOverride,
  );
  return {
    variant,
    database: fixture.database,
    submissionId,
    prepared,
    trace,
    application: new SubmissionApplicationService(
      requestContext(entityId, roleCode),
      repositoryFactory,
      fixture.fileStore,
      createCalcEngine,
    ),
  };
}

async function runTimedCall(runner: DetailRunner, operation: TimingOperation, phase: TimingPhase, orderIndex: number): Promise<DetailRun> {
  const traceStart = runner.trace.events.length;
  const started = performance.now();
  let detailResult: SubmissionDetailResult | null = null;
  let resolverRowCount: number | null = null;
  if (operation === 'detail') {
    detailResult = await runner.application.detail(runner.submissionId);
  } else if (operation === 'statement') {
    const statement = runner.prepared[runner.variant];
    const result = await runner.database.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
    resolverRowCount = result.rows.length;
  } else {
    await explainAnalysed(runner.database, runner.prepared[runner.variant]);
  }
  const elapsedMs = roundMs(performance.now() - started);
  const traceEvent = runner.trace.events[traceStart];
  const detailWitness = detailResult ? detailOutputWitness(detailResult) : null;
  return {
    variant: runner.variant,
    operation,
    phase,
    orderIndex,
    elapsedMs,
    timingSource: 'DETAIL',
    resolverSqlSha256: traceEvent?.sqlSha256 ?? runner.prepared[runner.variant].sha256,
    resolverInputWitnessSha256: traceEvent?.inputWitnessSha256 ?? runner.prepared.inputWitnessSha256,
    resolverRowCount: traceEvent?.rawRowCount ?? resolverRowCount,
    materialisedCellCount: detailWitness?.cellCount ?? null,
    materialisedIssueCount: detailWitness?.errorCount ?? null,
    materialisedWitnessSha256: detailWitness?.sha256 ?? null,
    detailResultHash: detailWitness?.sha256 ?? null,
    detailResult,
    detailWitness,
  };
}

function observationFromRun(run: DetailRun): DetailObservation {
  return {
    variant: run.variant,
    operation: run.operation,
    phase: run.phase,
    orderIndex: run.orderIndex,
    elapsedMs: run.elapsedMs,
    timingSource: run.timingSource,
    resolverSqlSha256: run.resolverSqlSha256,
    resolverInputWitnessSha256: run.resolverInputWitnessSha256,
    resolverRowCount: run.resolverRowCount,
    materialisedCellCount: run.materialisedCellCount,
    materialisedIssueCount: run.materialisedIssueCount,
    materialisedWitnessSha256: run.materialisedWitnessSha256,
    detailResultHash: run.detailResultHash,
  };
}

function assertDetailRun(run: DetailRun, expectedSqlSha256: string, expectedInputSha256: string): void {
  if (run.operation !== 'detail' || run.timingSource !== 'DETAIL') throw new Error(`F41 detail timer contract failed: ${canonicalJson(observationFromRun(run))}`);
  if (run.resolverSqlSha256 !== expectedSqlSha256) throw new Error(`F41 resolver hash mismatch: expected=${expectedSqlSha256} actual=${run.resolverSqlSha256}.`);
  if (run.resolverInputWitnessSha256 !== expectedInputSha256) throw new Error(`F41 resolver input witness mismatch: expected=${expectedInputSha256} actual=${run.resolverInputWitnessSha256}.`);
  if (run.materialisedCellCount === null || run.materialisedCellCount <= 0 || run.materialisedWitnessSha256 === null) {
    throw new Error(`F41 detail timer did not witness materialisation work: ${canonicalJson(observationFromRun(run))}`);
  }
}

async function runDetailEquality(main: DetailRunner, B2: DetailRunner): Promise<{ readonly main: DetailRun; readonly B2: DetailRun }> {
  const mainRun = await runTimedCall(main, 'detail', 'equality', 0);
  assertDetailRun(mainRun, EXPECTED_MAIN_SQL_SHA256, main.prepared.inputWitnessSha256);
  const B2Run = await runTimedCall(B2, 'detail', 'equality', 1);
  assertDetailRun(B2Run, EXPECTED_B2_SQL_SHA256, B2.prepared.inputWitnessSha256);
  if (mainRun.detailResultHash !== B2Run.detailResultHash) {
    throw new Error(`F41 equality mismatch: main=${mainRun.detailResultHash} B2=${B2Run.detailResultHash}.`);
  }
  return { main: mainRun, B2: B2Run };
}

async function runDetailTiming(main: DetailRunner, B2: DetailRunner): Promise<{
  readonly main: TimingSummary;
  readonly B2: TimingSummary;
  readonly observations: readonly DetailObservation[];
}> {
  const warmups: Record<ResolverVariant, number[]> = { main: [], B2: [] };
  const recorded: Record<ResolverVariant, number[]> = { main: [], B2: [] };
  const observations: DetailObservation[] = [];
  const runners = { main, B2 } as const;
  let orderIndex = 0;
  for (const variant of ABBA_ORDER) {
    const run = await runTimedCall(runners[variant], 'detail', 'warmup', orderIndex++);
    assertDetailRun(run, variant === 'main' ? EXPECTED_MAIN_SQL_SHA256 : EXPECTED_B2_SQL_SHA256, runners[variant].prepared.inputWitnessSha256);
    warmups[variant].push(run.elapsedMs);
  }
  for (let group = 0; group < OBSERVATIONS_PER_SIDE / 2; group += 1) {
    for (const variant of ABBA_ORDER) {
      const run = await runTimedCall(runners[variant], 'detail', 'observation', orderIndex++);
      assertDetailRun(run, variant === 'main' ? EXPECTED_MAIN_SQL_SHA256 : EXPECTED_B2_SQL_SHA256, runners[variant].prepared.inputWitnessSha256);
      recorded[variant].push(run.elapsedMs);
      observations.push(observationFromRun(run));
    }
  }
  return {
    main: timingSummary(warmups.main, recorded.main),
    B2: timingSummary(warmups.B2, recorded.B2),
    observations,
  };
}

function f37Input(fixture: F37Fixture, entityId: string = SEED_IDS.parent): ResolveBindingsInput {
  return {
    tenantId: SEED_IDS.tenant,
    entityId,
    periodId: MARCH_PERIOD_ID,
    bindings: fixture.cashflowBindings,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: new Date(FIXED_NOW_MS),
  };
}

function f37ServiceFixture(fixture: F37Fixture): ServiceFixture {
  return { database: fixture.runtimeDatabase, fileStore: fixture.fileStore, repositoryFactory: fixture.repositoryFactory };
}

function assertF37Shape(fixture: F37Fixture): void {
  if (fixture.fixtureManifest.entityCount !== EXPECTED_ENTITY_COUNT
    || fixture.fixtureManifest.directEdgeCount !== EXPECTED_EDGE_COUNT
    || fixture.fixtureManifest.periodCount !== EXPECTED_PERIOD_COUNT
    || fixture.statisticsManifest.factCounts.total !== EXPECTED_FACT_COUNT
    || fixture.cashflowBindings.length !== EXPECTED_BINDING_COUNT) {
    throw new Error(`F41 fixture shape mismatch: ${canonicalJson({
      entityCount: fixture.fixtureManifest.entityCount,
      directEdgeCount: fixture.fixtureManifest.directEdgeCount,
      periodCount: fixture.fixtureManifest.periodCount,
      factCount: fixture.statisticsManifest.factCounts.total,
      cashflowBindingCount: fixture.cashflowBindings.length,
    })}`);
  }
}

function parentSubmission(fixture: F37Fixture): F37IssuedSubmission {
  const submission = submissionIdForEntity(fixture.cashflowSubmissions, SEED_IDS.parent, MARCH_PERIOD_ID);
  if (!submission) throw new Error('F41 parent CASHFLOW submission was not issued.');
  return submission;
}

function inputManifest(fixture: F37Fixture, submission: F37IssuedSubmission, prepared: PreparedResolver): InputManifest {
  return {
    submissionId: submission.submissionId,
    templateVersionId: submission.templateVersionId,
    entityId: submission.entityId,
    periodId: submission.periodId,
    scenarioId: SEED_IDS.scenarioPlan,
    watermarkPolicy: 'fixed-clock',
    watermark: WATERMARK,
    resolverInputWitnessSha256: prepared.inputWitnessSha256,
    cashflowBindingCount: fixture.cashflowBindings.length,
    fixture: {
      entityCount: fixture.fixtureManifest.entityCount,
      directEdgeCount: fixture.fixtureManifest.directEdgeCount,
      periodCount: fixture.fixtureManifest.periodCount,
      factCount: fixture.statisticsManifest.factCounts.total,
    },
  };
}

async function runPair(state: F37StatisticsState): Promise<DetailPairArtifact> {
  const fixture = await createF37Fixture('c1-detail', state);
  try {
    assertF37Shape(fixture);
    const submission = parentSubmission(fixture);
    const prepared = await prepareResolver(fixture.runtimeDatabase, f37Input(fixture));
    const serviceFixture = f37ServiceFixture(fixture);
    const main = makeRunner(serviceFixture, prepared, 'main', submission.submissionId, submission.entityId, 'PARENT_APPROVER');
    const B2 = makeRunner(serviceFixture, prepared, 'B2', submission.submissionId, submission.entityId, 'PARENT_APPROVER');
    return await withFixedClock(async () => {
      const equality = await runDetailEquality(main, B2);
      const timing = await runDetailTiming(main, B2);
      return {
        diagnostic: 'F41',
        variant: 'B2',
        statisticsState: state,
        variantRecipe: B2_RECIPE,
        inputManifest: inputManifest(fixture, submission, prepared),
        mainSqlSha256: prepared.main.sha256,
        B2SqlSha256: prepared.B2.sha256,
        equality: 'PASS',
        mainResultHash: equality.main.detailResultHash!,
        B2ResultHash: equality.B2.detailResultHash!,
        mainTiming: timing.main,
        B2Timing: timing.B2,
        observations: timing.observations,
      };
    });
  } finally {
    await fixture.close();
  }
}

async function writeJson(fileName: string, value: unknown): Promise<void> {
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  await writeFile(path.join(RESULTS_DIRECTORY, fileName), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

type F41CoarseFixture = {
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly repositoryFactory: PostgresSubmissionRepositoryFactory;
  readonly templateVersionId: string;
  readonly submissionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly input: ResolveBindingsInput;
  readonly bindingIds: {
    readonly coarse: string;
    readonly voidNewest: string;
    readonly voidTie: string;
  };
};

const COARSE_INDICATOR_IDS = {
  coarse: '00000000-0000-4000-8000-000000f41001',
  voidNewest: '00000000-0000-4000-8000-000000f41002',
  voidTie: '00000000-0000-4000-8000-000000f41003',
} as const;

const COARSE_BINDING_IDS = {
  coarse: '00000000-0000-4000-8000-000000f41011',
  voidNewest: '00000000-0000-4000-8000-000000f41012',
  voidTie: '00000000-0000-4000-8000-000000f41013',
} as const;

function coarseDeclaration(
  bindingId: string,
  indicatorId: string,
  componentKey: string,
  cellRef: string,
): NonNullable<PublishWorkbookDocument['bindings']>[number] {
  return {
    bindingId,
    sheetName: COARSE_SHEET,
    cellRef,
    direction: 'READ',
    indicatorId,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey,
    currencyCode: null,
  };
}

function coarseCellValue(result: SubmissionDetailResult, row: number): CellValue | undefined {
  return result.materialised.inputs.get(cellKey({ sheet: COARSE_SHEET, row, col: 0 }));
}

function isNaCell(value: CellValue | undefined): boolean {
  return typeof value === 'object'
    && value !== null
    && 'kind' in value
    && value.kind === 'error'
    && 'code' in value
    && value.code === '#N/A';
}

function isEmptyCell(value: CellValue | undefined): boolean {
  return value === undefined || value === null;
}

function coarsePositiveWitness(result: SubmissionDetailResult): Record<string, unknown> {
  return {
    ordinaryCoarse: coarseCellValue(result, 0) ?? null,
    voidNewest: coarseCellValue(result, 1) ?? null,
    voidTie: coarseCellValue(result, 2) ?? null,
  };
}

function assertCoarsePositive(main: SubmissionDetailResult, B2: SubmissionDetailResult): void {
  const mainWitness = coarsePositiveWitness(main);
  const B2Witness = coarsePositiveWitness(B2);
  if (!isNaCell(mainWitness.ordinaryCoarse as CellValue | undefined)
    || !isEmptyCell(mainWitness.voidNewest as CellValue | undefined)
    || !isEmptyCell(mainWitness.voidTie as CellValue | undefined)) {
    throw new Error(`F41 coarse positive witness failed for main: ${canonicalJson(mainWitness)}`);
  }
  if (canonicalJson(mainWitness) !== canonicalJson(B2Witness)) {
    throw new Error(`F41 coarse positive equality failed: ${canonicalJson({ main: mainWitness, B2: B2Witness })}`);
  }
}

async function createF41CoarseFixture(): Promise<F41CoarseFixture> {
  const testDatabase = await createTestDatabase();
  try {
    const database = testDatabase.database;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore, 'f41-coarse-seed-publisher');
    const bindingRepository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const versionResult = await bindingRepository.createTemplateVersion({ templateId: SEED_IDS.template, tenantId: SEED_IDS.tenant });
    if (versionResult.kind !== 'CREATED') throw new Error(`F41 coarse template version was not created: ${canonicalJson(versionResult)}`);
    const templateVersionId = versionResult.version.tvId;
    await sql`
      INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
      VALUES (${ '00000000-0000-4000-8000-000000f41031' }::uuid, ${SEED_IDS.tenant}::uuid, ${templateVersionId}::uuid, 1, 'UNIT_APPROVER', 48, TRUE)
    `.execute(database);

    await database.insertInto('indicator').values([
      { indicator_id: COARSE_INDICATOR_IDS.coarse, tenant_id: SEED_IDS.tenant, code: 'F41_COARSE_ANCESTOR', name: 'F41 coarse ancestor', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: COARSE_INDICATOR_IDS.voidNewest, tenant_id: SEED_IDS.tenant, code: 'F41_VOID_NEWEST', name: 'F41 void newest', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: COARSE_INDICATOR_IDS.voidTie, tenant_id: SEED_IDS.tenant, code: 'F41_VOID_TIE', name: 'F41 void tie', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
    ]).execute();
    const day = await database.selectFrom('period')
      .select(['period_id', 'parent_period_id'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('period_id', '=', SEED_IDS.januaryDays[0]!)
      .executeTakeFirstOrThrow();
    if (!day.parent_period_id) throw new Error('F41 coarse fixture day has no ancestor period.');
    await database.insertInto('fact_value').values([
      {
        fact_id: '00000000-0000-4000-8000-000000f41021', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id, indicator_id: COARSE_INDICATOR_IDS.coarse, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f41-coarse',
        value_num: '8002', currency_code: 'VND', valid_from: new Date('2026-02-01T08:00:00.000Z'), is_void: false,
        created_by: 'f41-coarse-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f41022', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id, indicator_id: COARSE_INDICATOR_IDS.voidNewest, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f41-void-newest',
        value_num: '9101', currency_code: 'VND', valid_from: new Date('2026-02-01T08:00:00.000Z'), is_void: false,
        created_by: 'f41-coarse-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f41023', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id, indicator_id: COARSE_INDICATOR_IDS.voidNewest, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f41-void-newest',
        value_num: '9102', currency_code: 'VND', valid_from: new Date('2026-02-02T08:00:00.000Z'), is_void: true,
        created_by: 'f41-coarse-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f41024', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id, indicator_id: COARSE_INDICATOR_IDS.voidTie, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f41-void-tie',
        value_num: '9201', currency_code: 'VND', valid_from: new Date('2026-02-01T08:00:00.000Z'), is_void: false,
        created_by: 'f41-coarse-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f41025', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id, indicator_id: COARSE_INDICATOR_IDS.voidTie, scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f41-void-tie',
        value_num: '9202', currency_code: 'VND', valid_from: new Date('2026-02-01T08:00:00.000Z'), is_void: true,
        created_by: 'f41-coarse-fixture', submission_id: null, snapshot_id: null, reason: null,
      },
    ]).execute();

    const document: PublishWorkbookDocument = {
      def: {
        sheets: [{
          name: COARSE_SHEET,
          cells: [0, 1, 2].map((row) => ({ addr: { sheet: COARSE_SHEET, row, col: 0 }, value: null })),
        }],
      },
      bindings: [
        coarseDeclaration(COARSE_BINDING_IDS.coarse, COARSE_INDICATOR_IDS.coarse, 'f41-coarse', 'A1'),
        coarseDeclaration(COARSE_BINDING_IDS.voidNewest, COARSE_INDICATOR_IDS.voidNewest, 'f41-void-newest', 'A2'),
        coarseDeclaration(COARSE_BINDING_IDS.voidTie, COARSE_INDICATOR_IDS.voidTie, 'f41-void-tie', 'A3'),
      ],
    };
    const workbookFileId = 'f41-coarse-workbook';
    await fileStore.writeJson(document.def, workbookFileId);
    await new BindingService(bindingRepository, fileStore).publish({
      tvId: templateVersionId,
      workbook: document,
      workbookFileId,
      authoredDocumentFileId: 'f41-coarse-authored',
      publishedBy: 'f41-coarse-publisher',
      publishedAt: new Date('2026-02-20T08:00:00.000Z'),
    });
    const issuance = await new PostgresIssuanceRepository(database).issue({
      tvId: templateVersionId,
      periodId: day.period_id,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      tenantId: SEED_IDS.tenant,
      actor: 'f41-coarse-issuer',
      now: new Date(),
    });
    const submission = issuance.issued.find((row) => row.entityId === SEED_IDS.unitC && row.kind === 'UNIT');
    if (!submission) throw new Error('F41 coarse fixture unit submission was not issued.');
    const bindings = await bindingRepository.getBindings(templateVersionId, SEED_IDS.tenant);
    if (bindings.length !== 3) throw new Error(`F41 coarse fixture binding count mismatch: ${bindings.length}.`);
    const input: ResolveBindingsInput = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: day.period_id,
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date(FIXED_NOW_MS),
    };
    return {
      testDatabase,
      database,
      fileStore,
      repositoryFactory: new PostgresSubmissionRepositoryFactory(database),
      templateVersionId,
      submissionId: submission.submissionId,
      entityId: SEED_IDS.unitC,
      periodId: day.period_id,
      input,
      bindingIds: COARSE_BINDING_IDS,
    };
  } catch (error) {
    await testDatabase.cleanup();
    throw error;
  }
}

async function controlResolverHash(restore: boolean): Promise<void> {
  const fixture = await createF37Fixture('c1-detail', 'five-tables-analysed-edge-unanalysed');
  try {
    assertF37Shape(fixture);
    const submission = parentSubmission(fixture);
    const prepared = await prepareResolver(fixture.runtimeDatabase, f37Input(fixture));
    const trace = new ResolverTrace();
    const runner = makeRunner(
      f37ServiceFixture(fixture),
      prepared,
      'B2',
      submission.submissionId,
      submission.entityId,
      'PARENT_APPROVER',
      trace,
      prepared.inputWitnessSha256,
      restore ? undefined : prepared.main.sql,
    );
    const run = await withFixedClock(() => runTimedCall(runner, 'detail', 'control', 0));
    if (!restore) {
      if (run.resolverSqlSha256 === EXPECTED_B2_SQL_SHA256) throw new Error('F41_CONTROL1_RED B2 assertion accepted main SQL.');
      throw new Error(`F41_CONTROL1_RED B2 resolver hash assertion refused wrong SQL: expected=${EXPECTED_B2_SQL_SHA256} actual=${run.resolverSqlSha256}.`);
    }
    assertDetailRun(run, EXPECTED_B2_SQL_SHA256, prepared.inputWitnessSha256);
    console.log(JSON.stringify({ kind: 'f41-control', control: 'C1', restored: true, mainSqlSha256: EXPECTED_MAIN_SQL_SHA256, B2SqlSha256: run.resolverSqlSha256, detailWitnessSha256: run.detailResultHash }));
  } finally {
    await fixture.close();
  }
}

async function controlIdentity(restore: boolean): Promise<void> {
  const fixture = await createF37Fixture('c1-detail', 'five-tables-analysed-edge-unanalysed');
  try {
    assertF37Shape(fixture);
    const parent = parentSubmission(fixture);
    const decoy = submissionIdForEntity(fixture.cashflowSubmissions, SEED_IDS.unitA, MARCH_PERIOD_ID);
    if (!decoy) throw new Error('F41 identity control decoy CASHFLOW submission was not issued.');
    const parentPrepared = await prepareResolver(fixture.runtimeDatabase, f37Input(fixture, SEED_IDS.parent));
    const decoyPrepared = await prepareResolver(fixture.runtimeDatabase, f37Input(fixture, SEED_IDS.unitA));
    const serviceFixture = f37ServiceFixture(fixture);
    const main = makeRunner(serviceFixture, parentPrepared, 'main', parent.submissionId, SEED_IDS.parent, 'PARENT_APPROVER');
    const B2 = makeRunner(serviceFixture, parentPrepared, 'B2', parent.submissionId, SEED_IDS.parent, 'PARENT_APPROVER');
    const decoyRunner = makeRunner(serviceFixture, decoyPrepared, 'main', decoy.submissionId, SEED_IDS.unitA, 'UNIT_APPROVER');
    const positive = await withFixedClock(async () => {
      const equality = await runDetailEquality(main, B2);
      const decoyRun = await runTimedCall(decoyRunner, 'detail', 'control', 2);
      assertDetailRun(decoyRun, EXPECTED_MAIN_SQL_SHA256, decoyPrepared.inputWitnessSha256);
      if (equality.main.detailResultHash === decoyRun.detailResultHash) throw new Error('F41 identity control decoy is not distinguishable: detail cell maps are identical.');
      return { equality, decoyRun };
    });
    if (restore) {
      console.log(JSON.stringify({
        kind: 'f41-control',
        control: 'C2',
        restored: true,
        sameSubmission: true,
        sameTemplate: true,
        parentInputWitnessSha256: parentPrepared.inputWitnessSha256,
        decoyInputWitnessSha256: decoyPrepared.inputWitnessSha256,
        parentBindingSetSha256: sha256(canonicalJson(parentPrepared.inputWitness.bindingSet)),
        decoyBindingSetSha256: sha256(canonicalJson(decoyPrepared.inputWitness.bindingSet)),
        parentDetailHash: positive.equality.main.detailResultHash,
        decoyDetailHash: positive.decoyRun.detailResultHash,
        decoyValuesDiffer: true,
      }));
      return;
    }
    const wrongRunner = makeRunner(
      serviceFixture,
      parentPrepared,
      'main',
      decoy.submissionId,
      SEED_IDS.unitA,
      'PARENT_APPROVER',
      new ResolverTrace(),
      parentPrepared.inputWitnessSha256,
    );
    let refused: string | null = null;
    try {
      await withFixedClock(() => runTimedCall(wrongRunner, 'detail', 'control', 3));
    } catch (error) {
      refused = error instanceof Error ? error.message : String(error);
    }
    if (refused === null) throw new Error('F41_CONTROL2_RED different-entity same-template detail call was accepted.');
    throw new Error(`F41_CONTROL2_RED same-template different-entity input was refused: ${refused}`);
  } finally {
    await fixture.close();
  }
}

async function controlTimer(caseName: 'statement' | 'explain', restore: boolean): Promise<void> {
  const fixture = await createF37Fixture('c1-detail', 'five-tables-analysed-edge-unanalysed');
  try {
    assertF37Shape(fixture);
    const submission = parentSubmission(fixture);
    const prepared = await prepareResolver(fixture.runtimeDatabase, f37Input(fixture));
    const runner = makeRunner(f37ServiceFixture(fixture), prepared, 'B2', submission.submissionId, submission.entityId, 'PARENT_APPROVER');
    if (restore) {
      const run = await withFixedClock(() => runTimedCall(runner, 'detail', 'control', 0));
      assertDetailRun(run, EXPECTED_B2_SQL_SHA256, prepared.inputWitnessSha256);
      console.log(JSON.stringify({ kind: 'f41-control', control: 'C3', restored: true, operation: 'detail', timingSource: run.timingSource, materialisedCellCount: run.materialisedCellCount, materialisedWitnessSha256: run.materialisedWitnessSha256 }));
      return;
    }
    const operation: TimingOperation = caseName === 'statement' ? 'statement' : 'explain';
    const run = await withFixedClock(() => runTimedCall(runner, operation, 'control', 0));
    if (run.resolverSqlSha256 !== EXPECTED_B2_SQL_SHA256) throw new Error(`F41_CONTROL3_RED_${caseName} did not execute B2 SQL: ${run.resolverSqlSha256}.`);
    try {
      assertDetailRun(run, EXPECTED_B2_SQL_SHA256, prepared.inputWitnessSha256);
    } catch (error) {
      throw new Error(`F41_CONTROL3_RED_${caseName} same timing runner lacked application.detail materialisation witness: ${error instanceof Error ? error.message : String(error)}`);
    }
    throw new Error(`F41_CONTROL3_RED_${caseName} statement-only path was accepted as detail.`);
  } finally {
    await fixture.close();
  }
}

async function controlCoarse(caseName: 'exists-v1' | 'tie-v2', restore: boolean): Promise<void> {
  const fixture = await createF41CoarseFixture();
  try {
    const prepared = await prepareResolver(fixture.database, fixture.input);
    const serviceFixture: ServiceFixture = { database: fixture.database, fileStore: fixture.fileStore, repositoryFactory: fixture.repositoryFactory };
    const main = makeRunner(serviceFixture, prepared, 'main', fixture.submissionId, fixture.entityId, 'UNIT_APPROVER');
    const B2 = makeRunner(serviceFixture, prepared, 'B2', fixture.submissionId, fixture.entityId, 'UNIT_APPROVER');
    const positive = await withFixedClock(() => runDetailEquality(main, B2));
    if (!positive.main.detailResult || !positive.B2.detailResult) throw new Error('F41 coarse positive run returned no detail result.');
    assertCoarsePositive(positive.main.detailResult, positive.B2.detailResult);
    if (restore) {
      console.log(JSON.stringify({
        kind: 'f41-control',
        control: 'C4',
        restored: true,
        serviceLevel: true,
        templateVersionId: fixture.templateVersionId,
        submissionId: fixture.submissionId,
        cellCount: positive.main.detailWitness?.cellCount,
        positiveWitness: coarsePositiveWitness(positive.main.detailResult),
        equalityMainHash: positive.main.detailResultHash,
        equalityB2Hash: positive.B2.detailResultHash,
      }));
      return;
    }
    const sqlOverride = caseName === 'exists-v1'
      ? candidateWrongExists(prepared.main.sql)
      : candidateWrongTie(prepared.B2.sql);
    const wrongRunner = makeRunner(
      serviceFixture,
      prepared,
      'B2',
      fixture.submissionId,
      fixture.entityId,
      'UNIT_APPROVER',
      new ResolverTrace(),
      prepared.inputWitnessSha256,
      sqlOverride,
    );
    const wrongRun = await withFixedClock(() => runTimedCall(wrongRunner, 'detail', 'control', 1));
    if (!wrongRun.detailResult) throw new Error(`F41_CONTROL4_RED_${caseName} wrong decorator returned no detail.`);
    const observed = caseName === 'exists-v1'
      ? coarseCellValue(wrongRun.detailResult, 1)
      : coarseCellValue(wrongRun.detailResult, 2);
    if (!isNaCell(observed)) throw new Error(`F41_CONTROL4_RED_${caseName} wrong decorator did not move the target cell to #N/A: ${canonicalJson(coarsePositiveWitness(wrongRun.detailResult))}`);
    throw new Error(`F41_CONTROL4_RED_${caseName} target cell moved to #N/A as expected: ${canonicalJson(coarsePositiveWitness(wrongRun.detailResult))}`);
  } finally {
    await fixture.testDatabase.cleanup();
  }
}

type Decision = {
  readonly equality: 'PASS' | 'FAIL' | 'NA';
  readonly mainAnalysedDetailP95Ms: number | null;
  readonly mainAnalysedDetailMaxMs: number | null;
  readonly B2AnalysedDetailP95Ms: number | null;
  readonly B2AnalysedDetailMaxMs: number | null;
  readonly mainUnanalysedDetailP95Ms: number | null;
  readonly B2UnanalysedDetailP95Ms: number | null;
  readonly unanalysedRegression: number | null;
  readonly B2Below3000Ms: 'YES' | 'NO' | 'NA';
  readonly B2Below2000Ms: 'YES' | 'NO' | 'NA';
  readonly verdict: 'PROJECTED_PASS' | 'INCONCLUSIVE' | 'FAIL';
};

function decisionFrom(outcomes: readonly (DetailPairArtifact | PairFailure)[]): Decision {
  const analysed = outcomes.find((outcome): outcome is DetailPairArtifact => !('error' in outcome) && outcome.statisticsState === 'five-tables-plus-edge-analysed');
  const unanalysed = outcomes.find((outcome): outcome is DetailPairArtifact => !('error' in outcome) && outcome.statisticsState === 'five-tables-analysed-edge-unanalysed');
  if (!analysed || !unanalysed) {
    return {
      equality: 'NA',
      mainAnalysedDetailP95Ms: null,
      mainAnalysedDetailMaxMs: null,
      B2AnalysedDetailP95Ms: null,
      B2AnalysedDetailMaxMs: null,
      mainUnanalysedDetailP95Ms: null,
      B2UnanalysedDetailP95Ms: null,
      unanalysedRegression: null,
      B2Below3000Ms: 'NA',
      B2Below2000Ms: 'NA',
      verdict: 'INCONCLUSIVE',
    };
  }
  const unanalysedRegression = unanalysed.B2Timing.p95Ms / unanalysed.mainTiming.p95Ms;
  const B2Below3000Ms = analysed.B2Timing.maxMs < BELOW_3000_MS ? 'YES' : 'NO';
  const B2Below2000Ms = analysed.B2Timing.p95Ms < BELOW_2000_MS ? 'YES' : 'NO';
  const projectedPass = B2Below3000Ms === 'YES'
    && B2Below2000Ms === 'YES'
    && unanalysedRegression <= UNANALYSED_REGRESSION_CEILING;
  return {
    equality: 'PASS',
    mainAnalysedDetailP95Ms: analysed.mainTiming.p95Ms,
    mainAnalysedDetailMaxMs: analysed.mainTiming.maxMs,
    B2AnalysedDetailP95Ms: analysed.B2Timing.p95Ms,
    B2AnalysedDetailMaxMs: analysed.B2Timing.maxMs,
    mainUnanalysedDetailP95Ms: unanalysed.mainTiming.p95Ms,
    B2UnanalysedDetailP95Ms: unanalysed.B2Timing.p95Ms,
    unanalysedRegression: roundMs(unanalysedRegression),
    B2Below3000Ms,
    B2Below2000Ms,
    verdict: projectedPass ? 'PROJECTED_PASS' : 'INCONCLUSIVE',
  };
}

async function measure(): Promise<void> {
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  const outcomes: (DetailPairArtifact | PairFailure)[] = [];
  for (const state of F37_STATS_STATES) {
    try {
      const artifact = await runPair(state);
      outcomes.push(artifact);
      await writeJson(`detail-${state}.json`, artifact);
      console.log(JSON.stringify({ kind: 'f41-pair-complete', state, equality: artifact.equality, mainP95Ms: artifact.mainTiming.p95Ms, B2P95Ms: artifact.B2Timing.p95Ms, B2MaxMs: artifact.B2Timing.maxMs }));
    } catch (error) {
      const failure: PairFailure = { diagnostic: 'F41', variant: 'B2', statisticsState: state, equality: 'UNAVAILABLE', error: error instanceof Error ? error.message : String(error) };
      outcomes.push(failure);
      await writeJson(`detail-${state}.json`, failure);
      console.error(JSON.stringify({ kind: 'f41-pair-failed', ...failure }));
    }
  }
  const decision = decisionFrom(outcomes);
  await writeJson('summary.json', {
    diagnostic: 'F41',
    variant: 'B2',
    variantRecipe: B2_RECIPE,
    timingSource: 'DETAIL',
    scope: 'APPLICATION_SERVICE',
    fixedClock: WATERMARK,
    thresholds: {
      unanalysedRegressionCeiling: UNANALYSED_REGRESSION_CEILING,
      below3000Ms: BELOW_3000_MS,
      below2000Ms: BELOW_2000_MS,
    },
    outcomes,
    decision,
  });
  console.log(JSON.stringify({ kind: 'f41-complete', pairs: outcomes.filter((outcome) => !('error' in outcome)).length, expectedPairs: F37_STATS_STATES.length, decision, resultsDirectory: RESULTS_DIRECTORY }));
  if (outcomes.length !== F37_STATS_STATES.length || outcomes.some((outcome) => 'error' in outcome)) throw new Error('F41 measurement did not complete both predeclared statistics states.');
}

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F41 requires Node v22.18.0, got ${process.version}.`);
  const control = process.env.F41_CONTROL;
  const restore = process.env.F41_CONTROL_RESTORE === '1';
  if (control === undefined) {
    await measure();
    return;
  }
  if (control === 'resolver-hash') {
    await controlResolverHash(restore);
    return;
  }
  if (control === 'identity') {
    await controlIdentity(restore);
    return;
  }
  if (control === 'timer') {
    const caseName = process.env.F41_CONTROL_CASE;
    if (caseName !== 'statement' && caseName !== 'explain') throw new Error(`F41_CONTROL timer requires F41_CONTROL_CASE=statement|explain, got ${caseName ?? 'unset'}.`);
    await controlTimer(caseName, restore);
    return;
  }
  if (control === 'coarse') {
    const caseName = process.env.F41_CONTROL_CASE;
    if (caseName !== 'exists-v1' && caseName !== 'tie-v2') throw new Error(`F41_CONTROL coarse requires F41_CONTROL_CASE=exists-v1|tie-v2, got ${caseName ?? 'unset'}.`);
    await controlCoarse(caseName, restore);
    return;
  }
  throw new Error(`Unknown F41_CONTROL=${control}.`);
}

void main().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f41-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
