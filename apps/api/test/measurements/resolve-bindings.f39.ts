import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CompiledQuery } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import type { BindingRecord } from '../../src/binding/types';
import { createTestDatabase, type TestDatabase } from '../support/test-database';
import {
  allPlanNodes,
  canonicalJson,
  captureCompiledResolution,
  sha256,
  type ExplainNode,
  type ExplainPlan,
  type ResolveBindingsInput,
} from './resolve-bindings.measurement-support';
import {
  createF37Fixture,
  type F37Fixture,
  type F37StatisticsState,
} from './f37-support';

const RESULTS_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F39-results');
const MARCH_PERIOD_ID = SEED_IDS.months[2]!;
const WATERMARK = '2026-12-31T23:59:59.000Z';
const EXPECTED_COMPILED_SQL_SHA256 = '659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c';
const EXPECTED_ENTITY_COUNT = 18;
const EXPECTED_EDGE_COUNT = 17;
const EXPECTED_PERIOD_COUNT = 66;
const EXPECTED_FACT_COUNT = 577;
const EXPECTED_BINDING_COUNT = 101;
const RECORDED_WARMUPS_PER_VARIANT = 2;
const RECORDED_OBSERVATIONS_PER_VARIANT = 20;
const ABBA_ORDER = ['main', 'candidate', 'candidate', 'main'] as const;

type Variant = 'main' | 'candidate';
type TimingSource = 'STATEMENT' | 'DETAIL' | 'EXPLAIN_ANALYZE';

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

type CanonicalResolution = {
  readonly facts: readonly Record<string, unknown>[];
  readonly periods: readonly Record<string, unknown>[];
};

type StatementResult = {
  readonly elapsedMs: number;
  readonly resolution: CanonicalResolution;
  readonly resultHash: string;
  readonly rowCount: number;
};

type TimingObservation = {
  readonly variant: Variant;
  readonly elapsedMs: number;
  readonly statementSha256: string;
  readonly resultHash: string;
  readonly rowCount: number;
  readonly phase: 'warmup' | 'observation';
  readonly orderIndex: number;
};

type TimingSummary = {
  readonly timingSource: TimingSource;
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
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly watermark: string;
  readonly cashflowBindingCount: number;
  readonly fixture: {
    readonly entityCount: number;
    readonly directEdgeCount: number;
    readonly periodCount: number;
    readonly factCount: number;
  };
};

type NodeMetric = {
  readonly path: string;
  readonly nodeType: string | null;
  readonly parentRelationship: string | null;
  readonly relation: string | null;
  readonly cte: string | null;
  readonly planRows: number | null;
  readonly actualRows: number | null;
  readonly actualLoops: number | null;
  readonly inclusiveMs: number;
  readonly sharedHitBlocks: number;
  readonly sharedReadBlocks: number;
  readonly sharedBlocks: number;
  readonly tempReadBlocks: number;
  readonly tempWrittenBlocks: number;
};

type StateArtifact = {
  readonly diagnostic: 'F39';
  readonly statisticsState: F37StatisticsState;
  readonly inputManifest: InputManifest;
  readonly mainCompiledSqlSha256: string;
  readonly candidateCompiledSqlSha256: string;
  readonly mainResultHash: string;
  readonly candidateResultHash: string;
  readonly equality: 'PASS';
  readonly mainTiming: TimingSummary;
  readonly candidateTiming: TimingSummary;
  readonly observations: readonly TimingObservation[];
  readonly candidateAnalysedPlan: ExplainPlan | null;
  readonly candidateAnalysedNodeTable: readonly NodeMetric[];
  readonly candidateAnalysedCoarseCandidateRows: number | null;
};

type CoarseFixture = {
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly input: ResolveBindingsInput;
  readonly bindings: readonly BindingRecord[];
};

type CoarseEvidence = {
  readonly mainResultHash: string;
  readonly candidateResultHash: string;
  readonly equality: 'PASS';
  readonly mainRows: number;
  readonly candidateRows: number;
  readonly candidateCoarseCandidateRows: number;
  readonly onePredicateCoarseCandidateRows: number;
  readonly candidateStructure: {
    readonly resolvedMoved: number;
    readonly unsupportedMoved: number;
    readonly resolvedRemaining: number;
    readonly unsupportedRemaining: number;
  };
};

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function countMatches(value: string, pattern: RegExp): number {
  return [...value.matchAll(pattern)].length;
}

function nearestRank(values: readonly number[], percentile: number): number {
  if (values.length === 0) throw new Error('F39 cannot calculate a percentile over zero observations.');
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)]!;
}

function timingSummary(warmupsMs: readonly number[], observationsMs: readonly number[]): TimingSummary {
  if (warmupsMs.length !== RECORDED_WARMUPS_PER_VARIANT) {
    throw new Error(`F39 expected ${RECORDED_WARMUPS_PER_VARIANT} warmups per variant, got ${warmupsMs.length}.`);
  }
  if (observationsMs.length !== RECORDED_OBSERVATIONS_PER_VARIANT) {
    throw new Error(`F39 expected ${RECORDED_OBSERVATIONS_PER_VARIANT} observations per variant, got ${observationsMs.length}.`);
  }
  return {
    timingSource: 'STATEMENT',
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

function canonicalResolution(rows: readonly RawResolutionRow[]): CanonicalResolution {
  const facts = rows
    .filter((row) => row.result_kind === 'FACT')
    .map((row) => ({
      bindingId: row.binding_id,
      currencyCode: row.currency_code,
      valueNum: row.value_num ?? '',
      reason: row.reason,
      ...(row.error_code === '#N/A' || row.error_code === 'AGG_METHOD_UNSUPPORTED'
        ? { errorCode: row.error_code }
        : {}),
      errorDetail: row.error_detail,
    }))
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const periods = rows
    .filter((row) => row.result_kind === 'PERIOD')
    .map((row) => ({
      bindingId: row.binding_id,
      periodId: row.period_id,
      fiscalYear: row.fiscal_year,
    }))
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return { facts, periods };
}

function resultHash(resolution: CanonicalResolution): string {
  return sha256(canonicalJson(resolution));
}

function parseExplain(value: unknown): ExplainPlan {
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
    return value[0] as ExplainPlan;
  }
  if (typeof value === 'string') return parseExplain(JSON.parse(value) as unknown);
  throw new Error('F39 EXPLAIN did not return a JSON plan.');
}

function inputManifest(fixture: F37Fixture): InputManifest {
  return {
    entityId: SEED_IDS.parent,
    periodId: MARCH_PERIOD_ID,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: WATERMARK,
    cashflowBindingCount: fixture.cashflowBindings.length,
    fixture: {
      entityCount: fixture.fixtureManifest.entityCount,
      directEdgeCount: fixture.fixtureManifest.directEdgeCount,
      periodCount: fixture.fixtureManifest.periodCount,
      factCount: fixture.statisticsManifest.factCounts.total,
    },
  };
}

function assertInputManifest(manifest: InputManifest): void {
  if (manifest.entityId !== SEED_IDS.parent
    || manifest.periodId !== MARCH_PERIOD_ID
    || manifest.scenarioId !== SEED_IDS.scenarioPlan
    || manifest.watermark !== WATERMARK
    || manifest.cashflowBindingCount !== EXPECTED_BINDING_COUNT
    || manifest.fixture.entityCount !== EXPECTED_ENTITY_COUNT
    || manifest.fixture.directEdgeCount !== EXPECTED_EDGE_COUNT
    || manifest.fixture.periodCount !== EXPECTED_PERIOD_COUNT
    || manifest.fixture.factCount !== EXPECTED_FACT_COUNT) {
    throw new Error(`F39 workload manifest mismatch: ${JSON.stringify(manifest)}`);
  }
}

function coarseCteBounds(statement: string): { readonly start: number; readonly end: number } {
  const start = statement.indexOf('coarse_candidates AS (');
  const end = statement.indexOf('\n      ),\n      coarse_values AS (', start);
  if (start < 0 || end < 0) throw new Error('F39 could not locate coarse_candidates/coarse_values in compiled SQL.');
  return { start, end };
}

const RESOLVED_FINAL = `NOT EXISTS (
        SELECT 1
        FROM resolved_values resolved
        WHERE resolved.binding_id = coarse.binding_id
      )`;
const UNSUPPORTED_FINAL = `NOT EXISTS (
        SELECT 1
        FROM unsupported_values unsupported
        WHERE unsupported.binding_id = coarse.binding_id
      )`;
const RESOLVED_PUSHED = `NOT EXISTS (
          SELECT 1
          FROM resolved_values resolved
          WHERE resolved.binding_id = r.binding_id
        )`;
const UNSUPPORTED_PUSHED = `NOT EXISTS (
          SELECT 1
          FROM unsupported_values unsupported
          WHERE unsupported.binding_id = r.binding_id
        )`;

function finalCoarsePattern(): RegExp {
  return /FROM coarse_values coarse\s+WHERE\s+NOT EXISTS\s*\(\s*SELECT 1\s+FROM resolved_values resolved\s+WHERE resolved\.binding_id = coarse\.binding_id\s*\)\s+AND\s+NOT EXISTS\s*\(\s*SELECT 1\s+FROM unsupported_values unsupported\s+WHERE unsupported\.binding_id = coarse\.binding_id\s*\)/s;
}

function finalCoarseReplacement(moveResolved: boolean, moveUnsupported: boolean): string {
  const remaining = [
    moveResolved ? null : RESOLVED_FINAL,
    moveUnsupported ? null : UNSUPPORTED_FINAL,
  ].filter((value): value is string => value !== null);
  return remaining.length === 0
    ? 'FROM coarse_values coarse'
    : `FROM coarse_values coarse\n      WHERE ${remaining.join('\n      AND ')}`;
}

function candidateStatement(
  mainSql: string,
  moves: { readonly resolved: boolean; readonly unsupported: boolean },
): string {
  const bounds = coarseCteBounds(mainSql);
  let candidate = mainSql;
  const pushed = [
    moves.resolved ? RESOLVED_PUSHED : null,
    moves.unsupported ? UNSUPPORTED_PUSHED : null,
  ].filter((value): value is string => value !== null);
  if (pushed.length > 0) {
    candidate = `${candidate.slice(0, bounds.end)}\n        WHERE ${pushed.join('\n        AND ')}${candidate.slice(bounds.end)}`;
  }
  const finalMatch = finalCoarsePattern().exec(candidate);
  if (!finalMatch || finalMatch.index === undefined) {
    throw new Error('F39 could not locate the final coarse anti-join branch.');
  }
  return `${candidate.slice(0, finalMatch.index)}${finalCoarseReplacement(moves.resolved, moves.unsupported)}${candidate.slice(finalMatch.index + finalMatch[0].length)}`;
}

function candidateWithoutCoarseOutput(mainSql: string): string {
  const finalMatch = finalCoarsePattern().exec(mainSql);
  if (!finalMatch || finalMatch.index === undefined) throw new Error('F39 could not locate the coarse output branch.');
  return `${mainSql.slice(0, finalMatch.index)}FROM coarse_values coarse\n      WHERE FALSE${mainSql.slice(finalMatch.index + finalMatch[0].length)}`;
}

function assertMainAndCandidateSql(mainSql: string, candidateSql: string): void {
  const mainBounds = coarseCteBounds(mainSql);
  const candidateBounds = coarseCteBounds(candidateSql);
  const mainCoarse = mainSql.slice(mainBounds.start, mainBounds.end);
  const candidateCoarse = candidateSql.slice(candidateBounds.start, candidateBounds.end);
  const mainResolvedFinal = countMatches(mainSql, /resolved\.binding_id = coarse\.binding_id/g);
  const mainUnsupportedFinal = countMatches(mainSql, /unsupported\.binding_id = coarse\.binding_id/g);
  if (mainResolvedFinal !== 1 || mainUnsupportedFinal !== 1) {
    throw new Error(`F39 main anti-join shape changed: ${mainResolvedFinal}/${mainUnsupportedFinal}.`);
  }
  const resolvedMoved = countMatches(candidateCoarse, /FROM resolved_values resolved\s+WHERE resolved\.binding_id = r\.binding_id/g);
  const unsupportedMoved = countMatches(candidateCoarse, /FROM unsupported_values unsupported\s+WHERE unsupported\.binding_id = r\.binding_id/g);
  if (resolvedMoved !== 1 || unsupportedMoved !== 1) {
    throw new Error(`F39 candidate did not move both anti-joins: ${resolvedMoved}/${unsupportedMoved}.`);
  }
  if (countMatches(candidateSql, /resolved\.binding_id = coarse\.binding_id/g) !== 0
    || countMatches(candidateSql, /unsupported\.binding_id = coarse\.binding_id/g) !== 0) {
    throw new Error('F39 candidate left a final coarse anti-join behind.');
  }
  if (candidateSql === mainSql) throw new Error('F39 candidate SQL is identical to main SQL.');
}

function assertTimingSource(timing: TimingSummary): void {
  if (timing.timingSource !== 'STATEMENT') {
    throw new Error(`F39 timing source must be STATEMENT, got ${timing.timingSource}.`);
  }
}

function nodeMetric(node: ExplainNode, nodePath: string): NodeMetric {
  const actualLoops = typeof node['Actual Loops'] === 'number' ? node['Actual Loops'] : null;
  const actualTotalTime = typeof node['Actual Total Time'] === 'number' ? node['Actual Total Time'] : 0;
  const sharedHitBlocks = typeof node['Shared Hit Blocks'] === 'number' ? node['Shared Hit Blocks'] : 0;
  const sharedReadBlocks = typeof node['Shared Read Blocks'] === 'number' ? node['Shared Read Blocks'] : 0;
  return {
    path: nodePath,
    nodeType: typeof node['Node Type'] === 'string' ? node['Node Type'] : null,
    parentRelationship: typeof node['Parent Relationship'] === 'string' ? node['Parent Relationship'] : null,
    relation: typeof node['Relation Name'] === 'string' ? node['Relation Name'] : null,
    cte: typeof node['CTE Name'] === 'string' ? node['CTE Name'] : null,
    planRows: typeof node['Plan Rows'] === 'number' ? node['Plan Rows'] : null,
    actualRows: typeof node['Actual Rows'] === 'number' ? node['Actual Rows'] : null,
    actualLoops,
    inclusiveMs: roundMs(actualTotalTime * (actualLoops ?? 0)),
    sharedHitBlocks,
    sharedReadBlocks,
    sharedBlocks: sharedHitBlocks + sharedReadBlocks,
    tempReadBlocks: typeof node['Temp Read Blocks'] === 'number' ? node['Temp Read Blocks'] : 0,
    tempWrittenBlocks: typeof node['Temp Written Blocks'] === 'number' ? node['Temp Written Blocks'] : 0,
  };
}

function candidateNodeTable(plan: ExplainPlan): readonly NodeMetric[] {
  const metrics = allPlanNodes(plan.Plan).map(({ node, path: nodePath }) => nodeMetric(node, nodePath));
  return metrics
    .filter((metric) => (metric.actualLoops ?? 0) > 0 && metric.inclusiveMs >= 50)
    .sort((left, right) => right.inclusiveMs - left.inclusiveMs || right.sharedBlocks - left.sharedBlocks || left.path.localeCompare(right.path));
}

function containsFactPartition(node: ExplainNode): boolean {
  return allPlanNodes(node).some(({ node: child }) => String(child['Relation Name'] ?? '').startsWith('fact_value_'));
}

function coarseCandidateRows(plan: ExplainPlan): number {
  const branchIndex = (plan.Plan.Plans ?? []).findIndex((node) => node['Parent Relationship'] === 'Member'
    && node['Node Type'] !== 'CTE Scan'
    && containsFactPartition(node));
  if (branchIndex < 0) throw new Error('F39 could not identify the executed coarse_candidates branch in the plan.');
  const branch = plan.Plan.Plans![branchIndex]!;
  const candidateRows = allPlanNodes(branch)
    .filter(({ node }) => node['Node Type'] === 'Subquery Scan')
    .map(({ node }) => typeof node['Actual Rows'] === 'number' ? node['Actual Rows'] : 0);
  if (candidateRows.length === 0) throw new Error('F39 coarse_candidates subquery row witness is missing.');
  const rows = Math.max(...candidateRows);
  if (process.env.F39_DEBUG_COARSE_PLAN === '1') {
    console.log(JSON.stringify({ kind: 'f39-coarse-candidate-rows', branchIndex, branchType: branch['Node Type'], rows, subqueryRows: candidateRows }));
  }
  return rows;
}

async function executeStatement(
  executor: { executeQuery<T>(query: CompiledQuery<T>): Promise<{ readonly rows: readonly T[] }> },
  statement: CompiledQuery<unknown>,
  variant: Variant,
  phase: 'warmup' | 'observation',
  orderIndex: number,
): Promise<TimingObservation & { readonly resolution: CanonicalResolution }> {
  const started = performance.now();
  const query = await executor.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
  const elapsedMs = roundMs(performance.now() - started);
  const resolution = canonicalResolution(query.rows);
  return {
    variant,
    elapsedMs,
    statementSha256: sha256(statement.sql),
    resultHash: resultHash(resolution),
    rowCount: query.rows.length,
    phase,
    orderIndex,
    resolution,
  };
}

async function statementResult(
  database: TideDatabase,
  statement: CompiledQuery<unknown>,
): Promise<StatementResult> {
  const started = performance.now();
  const query = await database.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
  const resolution = canonicalResolution(query.rows);
  return { elapsedMs: roundMs(performance.now() - started), resolution, resultHash: resultHash(resolution), rowCount: query.rows.length };
}

async function explainAnalysed(database: TideDatabase, statement: CompiledQuery<unknown>): Promise<ExplainPlan> {
  const explain = await database.executeQuery<{ readonly 'QUERY PLAN': unknown }>(CompiledQuery.raw(
    `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON) ${statement.sql}`,
    [...statement.parameters],
  ));
  return parseExplain(explain.rows[0]?.['QUERY PLAN']);
}

function assertStatementHash(
  observation: TimingObservation,
  expectedVariant: Variant,
  expectedHash: string,
): void {
  if (observation.variant !== expectedVariant || observation.statementSha256 !== expectedHash) {
    throw new Error(`F39 observation statement hash mismatch: ${JSON.stringify(observation)} expected ${expectedVariant}/${expectedHash}.`);
  }
}

async function interleavedTiming(
  database: TideDatabase,
  statements: Readonly<Record<Variant, CompiledQuery<unknown>>>,
  statementHashes: Readonly<Record<Variant, string>>,
): Promise<{ readonly main: TimingSummary; readonly candidate: TimingSummary; readonly observations: readonly TimingObservation[] }> {
  const observations: TimingObservation[] = [];
  const warmups: Record<Variant, number[]> = { main: [], candidate: [] };
  const recorded: Record<Variant, number[]> = { main: [], candidate: [] };
  await database.transaction().setIsolationLevel('repeatable read').execute(async (transaction) => {
    let orderIndex = 0;
    for (const variant of ABBA_ORDER) {
      const run = await executeStatement(transaction, statements[variant], variant, 'warmup', orderIndex++);
      assertStatementHash(run, variant, statementHashes[variant]);
      warmups[variant].push(run.elapsedMs);
    }
    for (let group = 0; group < RECORDED_OBSERVATIONS_PER_VARIANT / 2; group += 1) {
      for (const variant of ABBA_ORDER) {
        const run = await executeStatement(transaction, statements[variant], variant, 'observation', orderIndex++);
        assertStatementHash(run, variant, statementHashes[variant]);
        recorded[variant].push(run.elapsedMs);
        observations.push({
          variant: run.variant,
          elapsedMs: run.elapsedMs,
          statementSha256: run.statementSha256,
          resultHash: run.resultHash,
          rowCount: run.rowCount,
          phase: run.phase,
          orderIndex: run.orderIndex,
        });
      }
    }
  });
  return {
    main: timingSummary(warmups.main, recorded.main),
    candidate: timingSummary(warmups.candidate, recorded.candidate),
    observations,
  };
}

function assertEquality(left: StatementResult, right: StatementResult, label: string): void {
  if (canonicalJson(left.resolution) !== canonicalJson(right.resolution)) {
    throw new Error(`F39 equality mismatch for ${label}: ${left.resultHash}/${right.resultHash}.`);
  }
}

async function runState(state: F37StatisticsState): Promise<StateArtifact> {
  const fixture = await createF37Fixture('c1-detail', state);
  try {
    const manifest = inputManifest(fixture);
    assertInputManifest(manifest);
    const input: ResolveBindingsInput = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: MARCH_PERIOD_ID,
      bindings: fixture.cashflowBindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date(WATERMARK),
    };
    const mainCompiled = await captureCompiledResolution(fixture.ownerDatabase, input);
    const mainCompiledSqlSha256 = sha256(mainCompiled.sql);
    if (mainCompiledSqlSha256 !== EXPECTED_COMPILED_SQL_SHA256) {
      throw new Error(`F39 resolver compiled SQL changed: ${mainCompiledSqlSha256}.`);
    }
    const candidateSql = candidateStatement(mainCompiled.sql, { resolved: true, unsupported: true });
    assertMainAndCandidateSql(mainCompiled.sql, candidateSql);
    const candidateCompiled = CompiledQuery.raw(candidateSql, [...mainCompiled.parameters]);
    const candidateCompiledSqlSha256 = sha256(candidateSql);
    const mainResult = await statementResult(fixture.ownerDatabase, mainCompiled);
    const candidateResult = await statementResult(fixture.ownerDatabase, candidateCompiled);
    assertEquality(mainResult, candidateResult, state);
    const timing = await interleavedTiming(
      fixture.ownerDatabase,
      { main: mainCompiled, candidate: candidateCompiled },
      { main: mainCompiledSqlSha256, candidate: candidateCompiledSqlSha256 },
    );
    for (const observation of timing.observations) {
      const expectedHash = observation.variant === 'main' ? mainCompiledSqlSha256 : candidateCompiledSqlSha256;
      assertStatementHash(observation, observation.variant, expectedHash);
      if (observation.resultHash !== mainResult.resultHash) {
        throw new Error(`F39 recorded output changed for ${observation.variant}: ${observation.resultHash}/${mainResult.resultHash}.`);
      }
    }
    assertTimingSource(timing.main);
    assertTimingSource(timing.candidate);
    let candidateAnalysedPlan: ExplainPlan | null = null;
    let candidateAnalysedNodeTable: readonly NodeMetric[] = [];
    let candidateAnalysedCoarseCandidateRows: number | null = null;
    if (state === 'five-tables-plus-edge-analysed') {
      candidateAnalysedPlan = await explainAnalysed(fixture.ownerDatabase, candidateCompiled);
      candidateAnalysedNodeTable = candidateNodeTable(candidateAnalysedPlan);
      candidateAnalysedCoarseCandidateRows = coarseCandidateRows(candidateAnalysedPlan);
    }
    return {
      diagnostic: 'F39',
      statisticsState: state,
      inputManifest: manifest,
      mainCompiledSqlSha256,
      candidateCompiledSqlSha256,
      mainResultHash: mainResult.resultHash,
      candidateResultHash: candidateResult.resultHash,
      equality: 'PASS',
      mainTiming: timing.main,
      candidateTiming: timing.candidate,
      observations: timing.observations,
      candidateAnalysedPlan,
      candidateAnalysedNodeTable,
      candidateAnalysedCoarseCandidateRows,
    };
  } finally {
    await fixture.close();
  }
}

function customBinding(bindingId: string, indicatorId: string, componentKey: string, cellRef: string): BindingRecord {
  return {
    bindingId,
    tvId: SEED_IDS.templateVersion,
    tenantId: SEED_IDS.tenant,
    sheetName: 'F39_COARSE',
    cellRef,
    direction: 'READ',
    indicatorId,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey,
    valueType: 'MONEY',
    currencyCode: null,
  };
}

async function createCoarseFixture(): Promise<CoarseFixture> {
  const testDatabase = await createTestDatabase();
  try {
    const database = testDatabase.database;
    const normalIndicator = '00000000-0000-4000-8000-000000f39001';
    const coarseIndicator = '00000000-0000-4000-8000-000000f39002';
    const unsupportedIndicator = '00000000-0000-4000-8000-000000f39003';
    await database.insertInto('indicator').values([
      {
        indicator_id: normalIndicator,
        tenant_id: SEED_IDS.tenant,
        code: 'F39_COARSE_NORMAL',
        name: 'F39 coarse normal',
        parent_id: null,
        agg_method: 'SUM',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: coarseIndicator,
        tenant_id: SEED_IDS.tenant,
        code: 'F39_COARSE_ANCESTOR',
        name: 'F39 coarse ancestor',
        parent_id: null,
        agg_method: 'SUM',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: unsupportedIndicator,
        tenant_id: SEED_IDS.tenant,
        code: 'F39_COARSE_UNSUPPORTED',
        name: 'F39 coarse unsupported',
        parent_id: null,
        agg_method: 'WEIGHTED',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
    ]).execute();
    const day = await database.selectFrom('period')
      .select(['period_id', 'parent_period_id'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('period_id', '=', SEED_IDS.januaryDays[0]!)
      .executeTakeFirstOrThrow();
    if (!day.parent_period_id) throw new Error('F39 coarse fixture day has no ancestor period.');
    await database.insertInto('fact_value').values([
      {
        fact_id: '00000000-0000-4000-8000-000000f39101',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: day.period_id,
        indicator_id: normalIndicator,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'f39-normal',
        value_num: '7001',
        currency_code: 'VND',
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
        is_void: false,
        created_by: 'f39-coarse-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f39102',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id,
        indicator_id: normalIndicator,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'f39-normal',
        value_num: '7002',
        currency_code: 'VND',
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
        is_void: false,
        created_by: 'f39-coarse-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f39103',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id,
        indicator_id: coarseIndicator,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'f39-coarse',
        value_num: '8002',
        currency_code: 'VND',
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
        is_void: false,
        created_by: 'f39-coarse-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-000000f39104',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: day.parent_period_id,
        indicator_id: unsupportedIndicator,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'f39-unsupported',
        value_num: '9003',
        currency_code: 'VND',
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
        is_void: false,
        created_by: 'f39-coarse-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
    ]).execute();
    const bindings = [
      customBinding('00000000-0000-4000-8000-000000f39201', normalIndicator, 'f39-normal', 'A1'),
      customBinding('00000000-0000-4000-8000-000000f39202', coarseIndicator, 'f39-coarse', 'A2'),
      customBinding('00000000-0000-4000-8000-000000f39203', unsupportedIndicator, 'f39-unsupported', 'A3'),
    ];
    const input: ResolveBindingsInput = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: day.period_id,
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date(WATERMARK),
    };
    return { testDatabase, database, input, bindings };
  } catch (error) {
    await testDatabase.cleanup();
    throw error;
  }
}

async function coarseEvidence(): Promise<CoarseEvidence> {
  const fixture = await createCoarseFixture();
  try {
    const main = await captureCompiledResolution(fixture.database, fixture.input);
    const candidateSql = candidateStatement(main.sql, { resolved: true, unsupported: true });
    assertMainAndCandidateSql(main.sql, candidateSql);
    const candidate = CompiledQuery.raw(candidateSql, [...main.parameters]);
    const mainResult = await statementResult(fixture.database, main);
    const candidateResult = await statementResult(fixture.database, candidate);
    assertEquality(mainResult, candidateResult, 'coarse-emitting fixture');
    if (!mainResult.resolution.facts.some((fact) => fact.errorCode === '#N/A')
      || !mainResult.resolution.facts.some((fact) => fact.errorCode === 'AGG_METHOD_UNSUPPORTED')
      || !mainResult.resolution.facts.some((fact) => fact.valueNum === '7001.000000000')) {
      throw new Error(`F39 coarse fixture witnesses are incomplete: ${canonicalJson(mainResult.resolution)}.`);
    }
    const onePredicateSql = candidateStatement(main.sql, { resolved: true, unsupported: false });
    const onePredicate = CompiledQuery.raw(onePredicateSql, [...main.parameters]);
    const candidatePlan = await explainAnalysed(fixture.database, candidate);
    const onePredicatePlan = await explainAnalysed(fixture.database, onePredicate);
    const candidateRows = coarseCandidateRows(candidatePlan);
    const onePredicateRows = coarseCandidateRows(onePredicatePlan);
    if (onePredicateRows <= candidateRows) {
      throw new Error(`F39 unsupported anti-join work witness did not fall: one=${onePredicateRows}, both=${candidateRows}.`);
    }
    const structure = {
      resolvedMoved: countMatches(candidateSql.slice(coarseCteBounds(candidateSql).start, coarseCteBounds(candidateSql).end), /FROM resolved_values resolved\s+WHERE resolved\.binding_id = r\.binding_id/g),
      unsupportedMoved: countMatches(candidateSql.slice(coarseCteBounds(candidateSql).start, coarseCteBounds(candidateSql).end), /FROM unsupported_values unsupported\s+WHERE unsupported\.binding_id = r\.binding_id/g),
      resolvedRemaining: countMatches(candidateSql, /resolved\.binding_id = coarse\.binding_id/g),
      unsupportedRemaining: countMatches(candidateSql, /unsupported\.binding_id = coarse\.binding_id/g),
    };
    return {
      mainResultHash: mainResult.resultHash,
      candidateResultHash: candidateResult.resultHash,
      equality: 'PASS',
      mainRows: mainResult.rowCount,
      candidateRows: candidateResult.rowCount,
      candidateCoarseCandidateRows: candidateRows,
      onePredicateCoarseCandidateRows: onePredicateRows,
      candidateStructure: structure,
    };
  } finally {
    await fixture.testDatabase.cleanup();
  }
}

async function readStateArtifact(state: F37StatisticsState): Promise<StateArtifact> {
  return JSON.parse(await readFile(path.join(RESULTS_DIRECTORY, `c1-${state === 'five-tables-plus-edge-analysed' ? 'analysed' : 'unanalysed'}.json`), 'utf8')) as StateArtifact;
}

async function controlWork(restore: boolean): Promise<void> {
  const artifact = await readStateArtifact('five-tables-plus-edge-analysed');
  if (!artifact.candidateAnalysedPlan) throw new Error('F39 control 1 has no analysed candidate plan.');
  const nodes = allPlanNodes(artifact.candidateAnalysedPlan.Plan);
  if (restore) {
    const executed = nodes.find(({ node }) => Number(node['Actual Loops'] ?? 0) > 0);
    if (!executed) throw new Error('F39 control 1 restore has no executed node.');
    if (Number(executed.node['Actual Loops'] ?? 0) <= 0) throw new Error('F39 control 1 restored guard accepted an unexecuted node.');
    console.log('[f39-control] C1 executed-work guard restored.');
    return;
  }
  const neverRan = nodes.find(({ node }) => Number(node['Actual Loops'] ?? 0) === 0);
  if (!neverRan) throw new Error('F39 control 1 could not find a genuinely never-ran node.');
  if (Number(neverRan.node['Actual Loops'] ?? 0) <= 0) {
    throw new Error(`F39_CONTROL1_RED selected node ${neverRan.path} has Actual Loops=0; executed work is required.`);
  }
  throw new Error('F39_CONTROL1_RED the zero-loop node was accepted.');
}

async function controlTiming(source: TimingSource, restore: boolean): Promise<void> {
  const artifact = await readStateArtifact('five-tables-plus-edge-analysed');
  const candidate = { ...artifact.candidateTiming, timingSource: restore ? 'STATEMENT' : source } as TimingSummary;
  try {
    assertTimingSource(candidate);
  } catch (error) {
    throw new Error(`F39_CONTROL3_RED ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!restore) throw new Error(`F39_CONTROL3_RED ${source} timing source was accepted.`);
  console.log('[f39-control] C3 STATEMENT timing source restored.');
}

async function controlWorkload(restore: boolean): Promise<void> {
  const artifact = await readStateArtifact('five-tables-plus-edge-analysed');
  const manifest = restore
    ? artifact.inputManifest
    : { ...artifact.inputManifest, cashflowBindingCount: artifact.inputManifest.cashflowBindingCount - 1 };
  try {
    assertInputManifest(manifest);
  } catch (error) {
    throw new Error(`F39_CONTROL4_RED ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!restore) throw new Error('F39_CONTROL4_RED a mismatched workload was accepted.');
  console.log('[f39-control] C4 same-workload manifest guard restored.');
}

async function controlCoarse(restore: boolean): Promise<void> {
  const fixture = await createCoarseFixture();
  try {
    const main = await captureCompiledResolution(fixture.database, fixture.input);
    const candidateSql = candidateStatement(main.sql, { resolved: true, unsupported: true });
    assertMainAndCandidateSql(main.sql, candidateSql);
    const candidate = CompiledQuery.raw(candidateSql, [...main.parameters]);
    const mainResult = await statementResult(fixture.database, main);
    const candidateResult = await statementResult(fixture.database, candidate);
    assertEquality(mainResult, candidateResult, 'coarse-emitting fixture');
    if (restore) {
      const evidence = await coarseEvidenceFromFixture(fixture.database, main, candidate);
      if (evidence.onePredicateCoarseCandidateRows <= evidence.candidateCoarseCandidateRows) {
        throw new Error(`F39 control 2 restored work witness did not fall: ${JSON.stringify(evidence)}.`);
      }
      console.log('[f39-control] C2 coarse-emitting equality and dual anti-join guard restored.');
      return;
    }
    const failures: string[] = [];
    const removedSql = candidateWithoutCoarseOutput(main.sql);
    const removed = CompiledQuery.raw(removedSql, [...main.parameters]);
    const removedResult = await statementResult(fixture.database, removed);
    try {
      assertEquality(mainResult, removedResult, 'coarse-branch removal control');
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
    const onePredicateSql = candidateStatement(main.sql, { resolved: true, unsupported: false });
    const onePredicateBounds = coarseCteBounds(onePredicateSql);
    const onePredicateCoarse = onePredicateSql.slice(onePredicateBounds.start, onePredicateBounds.end);
    const onePredicateUnsupportedMoved = countMatches(onePredicateCoarse, /FROM unsupported_values unsupported\s+WHERE unsupported\.binding_id = r\.binding_id/g);
    if (onePredicateUnsupportedMoved !== 1) {
      failures.push(`one-predicate structural witness found unsupported pushdown count=${onePredicateUnsupportedMoved}, expected 1.`);
    }
    const evidence = await coarseEvidenceFromFixture(fixture.database, main, candidate);
    if (evidence.onePredicateCoarseCandidateRows <= evidence.candidateCoarseCandidateRows) {
      failures.push(`unsupported work witness did not fall: one=${evidence.onePredicateCoarseCandidateRows}, both=${evidence.candidateCoarseCandidateRows}`);
    }
    if (failures.length !== 2) {
      throw new Error(`F39_CONTROL2_RED expected both coarse controls to redden, got ${JSON.stringify(failures)}.`);
    }
    throw new Error(`F39_CONTROL2_RED ${failures.join(' | ')}`);
  } finally {
    await fixture.testDatabase.cleanup();
  }
}

async function coarseEvidenceFromFixture(
  database: TideDatabase,
  main: CompiledQuery<unknown>,
  candidate: CompiledQuery<unknown>,
): Promise<Pick<CoarseEvidence, 'candidateCoarseCandidateRows' | 'onePredicateCoarseCandidateRows'>> {
  const onePredicateSql = candidateStatement(main.sql, { resolved: true, unsupported: false });
  const onePredicate = CompiledQuery.raw(onePredicateSql, [...main.parameters]);
  const candidatePlan = await explainAnalysed(database, candidate);
  const onePredicatePlan = await explainAnalysed(database, onePredicate);
  return {
    candidateCoarseCandidateRows: coarseCandidateRows(candidatePlan),
    onePredicateCoarseCandidateRows: coarseCandidateRows(onePredicatePlan),
  };
}

async function measure(): Promise<void> {
  const unanalysed = await runState('five-tables-analysed-edge-unanalysed');
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  await writeFile(path.join(RESULTS_DIRECTORY, 'c1-unanalysed.json'), `${JSON.stringify(unanalysed, null, 2)}\n`, 'utf8');
  const analysed = await runState('five-tables-plus-edge-analysed');
  await writeFile(path.join(RESULTS_DIRECTORY, 'c1-analysed.json'), `${JSON.stringify(analysed, null, 2)}\n`, 'utf8');
  const coarse = await coarseEvidence();
  await writeFile(path.join(RESULTS_DIRECTORY, 'coarse-emitting.json'), `${JSON.stringify(coarse, null, 2)}\n`, 'utf8');
  const regression = unanalysed.candidateTiming.p95Ms / unanalysed.mainTiming.p95Ms;
  const summary = {
    diagnostic: 'F39',
    equality: 'PASS',
    analysedMainP95Ms: analysed.mainTiming.p95Ms,
    analysedCandidateP95Ms: analysed.candidateTiming.p95Ms,
    unanalysedMainP95Ms: unanalysed.mainTiming.p95Ms,
    unanalysedCandidateP95Ms: unanalysed.candidateTiming.p95Ms,
    unanalysedRegression: Number(regression.toFixed(6)),
    statementBelow3000Ms: analysed.candidateTiming.p95Ms < 3000 ? 'YES' : 'NO',
    statementBelow2000Ms: analysed.candidateTiming.p95Ms < 2000 ? 'YES' : 'NO',
    coarse,
  };
  await writeFile(path.join(RESULTS_DIRECTORY, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    kind: 'f39-complete',
    F39_EQUALITY: 'PASS',
    F39_ANALYSED_MAIN_P95_MS: analysed.mainTiming.p95Ms,
    F39_ANALYSED_CANDIDATE_P95_MS: analysed.candidateTiming.p95Ms,
    F39_UNANALYSED_MAIN_P95_MS: unanalysed.mainTiming.p95Ms,
    F39_UNANALYSED_CANDIDATE_P95_MS: unanalysed.candidateTiming.p95Ms,
    F39_UNANALYSED_REGRESSION: Number(regression.toFixed(6)),
    F39_STATEMENT_BELOW_3000_MS: analysed.candidateTiming.p95Ms < 3000 ? 'YES' : 'NO',
    F39_STATEMENT_BELOW_2000_MS: analysed.candidateTiming.p95Ms < 2000 ? 'YES' : 'NO',
    resultsDirectory: RESULTS_DIRECTORY,
  }));
}

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F39 requires Node v22.18.0, got ${process.version}.`);
  const control = process.env.F39_CONTROL;
  if (control === undefined) {
    await measure();
    return;
  }
  if (control === 'work') {
    await controlWork(process.env.F39_CONTROL_RESTORE === '1');
    return;
  }
  if (control === 'timing-detail' || control === 'timing-explain') {
    await controlTiming(control === 'timing-detail' ? 'DETAIL' : 'EXPLAIN_ANALYZE', process.env.F39_CONTROL_RESTORE === '1');
    return;
  }
  if (control === 'workload') {
    await controlWorkload(process.env.F39_CONTROL_RESTORE === '1');
    return;
  }
  if (control === 'coarse') {
    await controlCoarse(process.env.F39_CONTROL_RESTORE === '1');
    return;
  }
  throw new Error(`Unknown F39_CONTROL=${control}.`);
}

void main().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f39-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
