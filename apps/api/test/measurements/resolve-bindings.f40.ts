import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CompiledQuery } from 'kysely';
import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';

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

const RESULTS_DIRECTORY = path.resolve(__dirname, '../../../../founder docs/F40-results');
const MARCH_PERIOD_ID = SEED_IDS.months[2]!;
const WATERMARK = '2026-12-31T23:59:59.000Z';
const EXPECTED_COMPILED_SQL_SHA256 = '659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c';
const EXPECTED_ENTITY_COUNT = 18;
const EXPECTED_EDGE_COUNT = 17;
const EXPECTED_PERIOD_COUNT = 66;
const EXPECTED_FACT_COUNT = 577;
const EXPECTED_BINDING_COUNT = 101;
const EXPECTED_MAIN_COARSE_LOOPS = 846_279;
const RECORDED_WARMUPS_PER_VARIANT = 2;
const RECORDED_OBSERVATIONS_PER_VARIANT = 20;
const ABBA_ORDER = ['main', 'candidate', 'candidate', 'main'] as const;
const STATISTICS_STATES: readonly F37StatisticsState[] = [
  'five-tables-analysed-edge-unanalysed',
  'five-tables-plus-edge-analysed',
];

/**
 * F40 preflight manifest. This is deliberately a concrete recipe, not a
 * family label. The timing runner refuses every variant not named here.
 */
const VARIANT_MANIFEST = {
  A: {
    timingSource: 'RESOLVER_PATH',
    recipe: 'statement-1-suppresses-the-coarse-union-member; statement-2-runs-the-original-coarse-branch for the formula-defined unresolved binding-id array inside one REPEATABLE READ transaction; concatenate raw rows and map once',
  },
  B1: {
    timingSource: 'STATEMENT',
    recipe: 'replace coarse_candidates row_number with DISTINCT ON (binding_id, entity_id, source_type, component_key, currency_code, period_id) ordered by valid_from DESC, fact_id DESC; retain coarse_values ordinal=1 and newest-row is_void filter',
  },
  B2: {
    timingSource: 'STATEMENT',
    recipe: 'replace the coarse fact join with a LATERAL subquery using DISTINCT ON (source_type, component_key, currency_code) per request/ancestor/entity coordinate, ordered by valid_from DESC, fact_id DESC; retain coarse_values ordinal=1 and newest-row is_void filter',
  },
} as const;

type VariantName = keyof typeof VARIANT_MANIFEST;
type IsolationLevel = 'repeatable read' | 'read committed';
type TimingSource = 'STATEMENT' | 'RESOLVER_PATH';
type Phase = 'warmup' | 'observation';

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

type QueryExecutor = {
  executeQuery<T>(query: CompiledQuery<T>): Promise<{ readonly rows: readonly T[] }>;
};

type StatementResult = {
  readonly elapsedMs: number;
  readonly resolution: CanonicalResolution;
  readonly resultHash: string;
  readonly rowCount: number;
  readonly statementSha256: string;
};

type TimingObservation = {
  readonly variant: 'main' | 'candidate';
  readonly elapsedMs: number;
  readonly statementSha256: string;
  readonly resultHash: string;
  readonly rowCount: number;
  readonly phase: Phase;
  readonly orderIndex: number;
  readonly timingSource: TimingSource;
  readonly transactionIsolation: IsolationLevel | null;
  readonly statement1Ms: number | null;
  readonly statement2Ms: number | null;
  readonly statement2Executed: boolean | null;
  readonly unresolvedBindingCount: number | null;
  readonly unresolvedParameterSha256: string | null;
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

type ResolverTimingSummary = TimingSummary & {
  readonly timingSource: 'RESOLVER_PATH';
  readonly statement1ObservationsMs: readonly number[];
  readonly statement2ObservationsMs: readonly number[];
  readonly statement1P95Ms: number;
  readonly statement2P95Ms: number;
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

type CoarseDiagnostic = {
  readonly branchPath: string;
  readonly branchIndex: number;
  readonly branchNodeType: string | null;
  readonly branchInclusiveMs: number;
  readonly branchSharedBlocks: number;
  readonly appendPath: string | null;
  readonly coarseLoops: number | null;
  readonly commensurableWithMain: boolean;
  readonly shape: 'CHANGED' | 'UNCHANGED';
  readonly leafScans: readonly NodeMetric[];
};

type CandidateARun = {
  readonly elapsedMs: number;
  readonly resolution: CanonicalResolution;
  readonly resultHash: string;
  readonly rowCount: number;
  readonly statement1Ms: number;
  readonly statement2Ms: number;
  readonly statement2Executed: boolean;
  readonly statement1RowCount: number;
  readonly statement2RowCount: number;
  readonly statement1Sha256: string;
  readonly statement2Sha256: string | null;
  readonly statement2Sql: string | null;
  readonly statement2Parameters: readonly unknown[] | null;
  readonly expectedUnresolvedBindingIds: readonly string[];
  readonly passedUnresolvedBindingIds: readonly string[];
  readonly unresolvedParameterSha256: string;
  readonly setMatches: boolean;
  readonly transactionIsolation: IsolationLevel;
};

type PairArtifact = {
  readonly diagnostic: 'F40';
  readonly variant: VariantName;
  readonly statisticsState: F37StatisticsState;
  readonly variantRecipe: string;
  readonly inputManifest: InputManifest;
  readonly mainCompiledSqlSha256: string;
  readonly candidateSqlSha256: readonly { readonly statement: string; readonly sha256: string }[];
  readonly mainResultHash: string;
  readonly candidateResultHash: string;
  readonly equality: 'PASS';
  readonly mainTiming: TimingSummary;
  readonly candidateTiming: TimingSummary | ResolverTimingSummary;
  readonly observations: readonly TimingObservation[];
  readonly mainAnalysedPlan: ExplainPlan | null;
  readonly candidateAnalysedPlan: ExplainPlan | null;
  readonly mainAnalysedCoarse: CoarseDiagnostic | null;
  readonly candidateAnalysedCoarse: CoarseDiagnostic | null;
  readonly candidateAnalysedNodeTable: readonly NodeMetric[];
  readonly candidateAEqualityRun: CandidateARun | null;
};

type PairFailure = {
  readonly diagnostic: 'F40';
  readonly variant: VariantName;
  readonly statisticsState: F37StatisticsState;
  readonly error: string;
};

type F40CoarseFixture = {
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly input: ResolveBindingsInput;
  readonly bindings: readonly BindingRecord[];
  readonly bindingIds: {
    readonly normal: string;
    readonly coarse: string;
    readonly unsupported: string;
    readonly voidNewest: string;
    readonly voidTie: string;
    readonly snapshot: string;
  };
  readonly indicatorIds: {
    readonly snapshot: string;
  };
  readonly dayPeriodId: string;
  readonly ancestorPeriodId: string;
};

type CoarseEqualityEvidence = {
  readonly variant: VariantName;
  readonly mainResultHash: string;
  readonly candidateResultHash: string;
  readonly mainRows: number;
  readonly candidateRows: number;
  readonly voidNewestFact: Record<string, unknown> | null;
  readonly voidTieFact: Record<string, unknown> | null;
  readonly coarseFactError: string | null;
  readonly statement2UnresolvedParameterSha256: string | null;
};

function roundMs(value: number): number {
  return Number(value.toFixed(3));
}

function nearestRank(values: readonly number[], percentile: number): number {
  if (values.length === 0) throw new Error('F40 cannot calculate a percentile over zero observations.');
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)]!;
}

function timingSummary(timingSource: TimingSource, warmupsMs: readonly number[], observationsMs: readonly number[]): TimingSummary {
  if (warmupsMs.length !== RECORDED_WARMUPS_PER_VARIANT) {
    throw new Error(`F40 expected ${RECORDED_WARMUPS_PER_VARIANT} warmups per variant, got ${warmupsMs.length}.`);
  }
  if (observationsMs.length !== RECORDED_OBSERVATIONS_PER_VARIANT) {
    throw new Error(`F40 expected ${RECORDED_OBSERVATIONS_PER_VARIANT} observations per variant, got ${observationsMs.length}.`);
  }
  return {
    timingSource,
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

function resolverTimingSummary(
  warmupsMs: readonly number[],
  observationsMs: readonly number[],
  statement1ObservationsMs: readonly number[],
  statement2ObservationsMs: readonly number[],
): ResolverTimingSummary {
  const summary = timingSummary('RESOLVER_PATH', warmupsMs, observationsMs);
  return {
    ...summary,
    timingSource: 'RESOLVER_PATH',
    statement1ObservationsMs,
    statement2ObservationsMs,
    statement1P95Ms: nearestRank(statement1ObservationsMs, 0.95),
    statement2P95Ms: nearestRank(statement2ObservationsMs, 0.95),
  };
}

/** This is the one raw-union mapper used for main and both candidate paths. */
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
  throw new Error('F40 EXPLAIN did not return a JSON plan.');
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
    throw new Error(`F40 workload manifest mismatch: ${JSON.stringify(manifest)}`);
  }
}

function assertManifestVariant(variant: VariantName): void {
  if (!(variant in VARIANT_MANIFEST)) throw new Error(`F40 variant ${variant} is not in the preflight manifest.`);
}

function coarseCteBounds(statement: string): { readonly start: number; readonly end: number } {
  const start = statement.indexOf('coarse_candidates AS (');
  const end = statement.indexOf('\n      ),\n      coarse_values AS (', start);
  if (start < 0 || end < 0) throw new Error('F40 could not locate coarse_candidates/coarse_values in compiled SQL.');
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

function finalCoarsePattern(): RegExp {
  return /FROM coarse_values coarse\s+WHERE\s+NOT EXISTS\s*\(\s*SELECT 1\s+FROM resolved_values resolved\s+WHERE resolved\.binding_id = coarse\.binding_id\s*\)\s+AND\s+NOT EXISTS\s*\(\s*SELECT 1\s+FROM unsupported_values unsupported\s+WHERE unsupported\.binding_id = coarse\.binding_id\s*\)/s;
}

function replaceFinalCoarseBranch(statement: string, replacement: string): string {
  const match = finalCoarsePattern().exec(statement);
  if (!match || match.index === undefined) throw new Error('F40 could not locate the final coarse branch.');
  return `${statement.slice(0, match.index)}${replacement}${statement.slice(match.index + match[0].length)}`;
}

function replaceOrThrow(value: string, search: string, replacement: string, label: string): string {
  if (!value.includes(search)) throw new Error(`F40 could not locate ${label}.`);
  return value.replace(search, replacement);
}

function replaceCoarseCte(statement: string, build: (joins: string) => string): string {
  const bounds = coarseCteBounds(statement);
  const cte = statement.slice(bounds.start, bounds.end);
  const fromMarker = '        FROM request_methods r\n';
  const fromIndex = cte.indexOf(fromMarker);
  if (fromIndex < 0) throw new Error('F40 could not locate the coarse fact join body.');
  const joins = cte.slice(fromIndex).trimEnd();
  const replacement = `      coarse_candidates AS (\n${build(joins)}\n`;
  return `${statement.slice(0, bounds.start)}${replacement}${statement.slice(bounds.end)}`;
}

function candidateB1(mainSql: string): string {
  assertManifestVariant('B1');
  const candidate = replaceCoarseCte(mainSql, (joins) => `        SELECT DISTINCT ON (
          r.binding_id, fv.entity_id, fv.source_type, fv.component_key,
          fv.currency_code, fv.period_id
        )
               r.binding_id,
               fv.entity_id,
               fv.period_id,
               fv.fact_id,
               fv.source_type,
               fv.component_key,
               fv.currency_code,
               fv.is_void,
               1::bigint AS ordinal
${joins}
        ORDER BY r.binding_id, fv.entity_id, fv.source_type, fv.component_key,
                 fv.currency_code, fv.period_id, fv.valid_from DESC, fv.fact_id DESC`);
  if (candidate === mainSql) throw new Error('F40 B1 SQL is identical to main SQL.');
  return candidate;
}

function lateralFactJoin(joins: string): string {
  const factMarker = '        JOIN fact_value fv\n';
  const factStart = joins.indexOf(factMarker);
  if (factStart < 0) throw new Error('F40 B2 could not locate the coarse fact join.');
  const originalFactJoin = joins.slice(factStart).trimEnd();
  const onMarker = '         ON ';
  const onIndex = originalFactJoin.indexOf(onMarker);
  if (onIndex < 0) throw new Error('F40 B2 could not locate the coarse fact join predicate.');
  const conditions = originalFactJoin.slice(onIndex + onMarker.length).trim();
  const lateral = `        JOIN LATERAL (
          SELECT DISTINCT ON (fv.source_type, fv.component_key, fv.currency_code)
                 fv.entity_id,
                 fv.period_id,
                 fv.fact_id,
                 fv.source_type,
                 fv.component_key,
                 fv.currency_code,
                 fv.is_void
          FROM fact_value fv
          WHERE ${conditions}
          ORDER BY fv.source_type, fv.component_key, fv.currency_code,
                   fv.valid_from DESC, fv.fact_id DESC
        ) fv ON TRUE`;
  return `${joins.slice(0, factStart)}${lateral}`;
}

function candidateB2(mainSql: string): string {
  assertManifestVariant('B2');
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
  if (candidate === mainSql) throw new Error('F40 B2 SQL is identical to main SQL.');
  return candidate;
}

function candidateWithoutCoarseOutput(mainSql: string): string {
  return replaceFinalCoarseBranch(mainSql, 'FROM coarse_values coarse\n      WHERE FALSE');
}

function candidateAStatement2(mainSql: string): { readonly sql: string; readonly parameterIndex: number } {
  const parameterIndex = mainSql.match(/\$(\d+)/g)?.map((value) => Number(value.slice(1))).reduce((max, value) => Math.max(max, value), 0);
  if (parameterIndex === undefined || parameterIndex <= 0) throw new Error('F40 could not determine main parameter count.');
  const placeholder = `$${parameterIndex + 1}`;
  const bounds = coarseCteBounds(mainSql);
  let candidate = `${mainSql.slice(0, bounds.end)}
        WHERE r.binding_id = ANY(${placeholder}::uuid[])${mainSql.slice(bounds.end)}`;
  candidate = replaceOrThrow(
    candidate,
    'FROM resolved_values resolved\n      UNION ALL',
    'FROM resolved_values resolved\n      WHERE FALSE\n      UNION ALL',
    'statement-2 resolved branch',
  );
  candidate = replaceOrThrow(
    candidate,
    'FROM unsupported_values unsupported\n      UNION ALL',
    'FROM unsupported_values unsupported\n      WHERE FALSE\n      UNION ALL',
    'statement-2 unsupported branch',
  );
  candidate = replaceOrThrow(
    candidate,
    'FROM period_resolution resolution\n    ',
    'FROM period_resolution resolution\n      WHERE FALSE\n    ',
    'statement-2 period branch',
  );
  candidate = replaceFinalCoarseBranch(candidate, `FROM coarse_values coarse
      WHERE coarse.binding_id = ANY(${placeholder}::uuid[])
      AND ${RESOLVED_FINAL}
      AND ${UNSUPPORTED_FINAL}`);
  return { sql: candidate, parameterIndex: parameterIndex + 1 };
}

function candidateAStatement1(mainSql: string): string {
  return candidateWithoutCoarseOutput(mainSql);
}

function candidateWrongExists(mainSql: string): string {
  const needle = 'WHERE coarse.ordinal = 1 AND coarse.is_void = FALSE';
  return replaceOrThrow(mainSql, needle, 'WHERE coarse.is_void = FALSE', 'F40 wrong exists-only coarse filter');
}

function candidateWrongTie(mainSql: string): string {
  const bounds = coarseCteBounds(mainSql);
  const cte = mainSql.slice(bounds.start, bounds.end);
  const wrong = replaceOrThrow(
    cte,
    'ORDER BY fv.valid_from DESC, fv.fact_id DESC',
    'ORDER BY fv.valid_from DESC, fv.fact_id ASC',
    'F40 wrong fact-id tie ordering',
  );
  return `${mainSql.slice(0, bounds.start)}${wrong}${mainSql.slice(bounds.end)}`;
}

function rawCompiled(sqlText: string, parameters: readonly unknown[]): CompiledQuery<unknown> {
  return CompiledQuery.raw(sqlText, [...parameters]);
}

function assertTimingSource(timing: Pick<TimingSummary, 'timingSource'>, expected: TimingSource): void {
  if (timing.timingSource !== expected) {
    throw new Error(`F40 timing source must be ${expected}, got ${timing.timingSource}.`);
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
  return allPlanNodes(plan.Plan)
    .map(({ node, path: nodePath }) => nodeMetric(node, nodePath))
    .filter((metric) => (metric.actualLoops ?? 0) > 0 && metric.inclusiveMs >= 50)
    .sort((left, right) => right.inclusiveMs - left.inclusiveMs
      || right.sharedBlocks - left.sharedBlocks
      || left.path.localeCompare(right.path));
}

function assertExecutedWork(node: ExplainNode, label: string): void {
  const loops = Number(node['Actual Loops'] ?? 0);
  const inclusiveMs = Number(node['Actual Total Time'] ?? 0) * loops;
  if (loops <= 0 || inclusiveMs <= 0) throw new Error(`${label} requires executed work: loops=${loops}, inclusiveMs=${roundMs(inclusiveMs)}.`);
}

function containsFactPartition(node: ExplainNode): boolean {
  return allPlanNodes(node).some(({ node: child }) => String(child['Relation Name'] ?? '').startsWith('fact_value_'));
}

function diagnosticPlanNodes(root: ExplainNode, rootPath: string): readonly { readonly node: ExplainNode; readonly path: string }[] {
  const nodes: { readonly node: ExplainNode; readonly path: string }[] = [];
  const visit = (node: ExplainNode, nodePath: string, underInitPlan: boolean): void => {
    if (underInitPlan) return;
    nodes.push({ node, path: nodePath });
    for (const [index, child] of (node.Plans ?? []).entries()) {
      visit(child, `${nodePath}.Plans[${index}]`, child['Parent Relationship'] === 'InitPlan');
    }
  };
  visit(root, rootPath, false);
  return nodes;
}

function outputContainsNa(node: ExplainNode): boolean {
  const output = node.Output;
  if (Array.isArray(output)) return output.some((value) => String(value).includes("'#N/A'::text"));
  return typeof output === 'string' && output.includes("'#N/A'::text");
}

/** Select the UNION ALL member by raw #N/A output, failing closed on ambiguity. */
function extractCoarseDiagnostic(plan: ExplainPlan, label: string, identity: 'union-member' | 'statement2' = 'union-member'): CoarseDiagnostic {
  const selected = identity === 'statement2'
    ? { node: plan.Plan, index: -1 }
    : (() => {
      const members = plan.Plan.Plans ?? [];
      const matches = members
        .map((node, index) => ({ node, index }))
        .filter(({ node }) => outputContainsNa(node));
      if (matches.length === 0) throw new Error(`F40 ${label} coarse extractor found zero #N/A UNION members.`);
      if (matches.length > 1) throw new Error(`F40 ${label} coarse extractor found ${matches.length} #N/A UNION members.`);
      return matches[0]!;
    })();
  if (identity === 'statement2' && !outputContainsNa(selected.node)) throw new Error(`F40 ${label} statement-2 root has no #N/A output.`);
  const branchPath = identity === 'statement2' ? 'Plan' : `Plan.Plans[${selected.index}]`;
  const branchMetric = nodeMetric(selected.node, branchPath);
  const branchNodes = diagnosticPlanNodes(selected.node, branchPath);
  const appendNodes = branchNodes
    .filter(({ node }) => node['Node Type'] === 'Append' && containsFactPartition(node));
  if (appendNodes.length > 1) throw new Error(`F40 ${label} coarse extractor found ${appendNodes.length} fact Append nodes in one diagnostic branch.`);
  const append = appendNodes[0];
  const coarseLoops = append && typeof append.node['Actual Loops'] === 'number'
    ? append.node['Actual Loops']
    : null;
  const leaves = branchNodes
    .filter(({ node }) => String(node['Relation Name'] ?? '').startsWith('fact_value_'))
    .map(({ node, path: nodePath }) => nodeMetric(node, nodePath));
  return {
    branchPath,
    branchIndex: selected.index,
    branchNodeType: typeof selected.node['Node Type'] === 'string' ? selected.node['Node Type'] : null,
    branchInclusiveMs: branchMetric.inclusiveMs,
    branchSharedBlocks: branchMetric.sharedBlocks,
    appendPath: append?.path ?? null,
    coarseLoops,
    commensurableWithMain: append !== undefined,
    shape: coarseLoops === EXPECTED_MAIN_COARSE_LOOPS ? 'UNCHANGED' : 'CHANGED',
    leafScans: leaves,
  };
}

async function statementResult(database: TideDatabase, statement: CompiledQuery<unknown>): Promise<StatementResult> {
  const started = performance.now();
  const query = await database.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
  const resolution = canonicalResolution(query.rows);
  return { elapsedMs: roundMs(performance.now() - started), resolution, resultHash: resultHash(resolution), rowCount: query.rows.length, statementSha256: sha256(statement.sql) };
}

async function explainAnalysed(database: TideDatabase, statement: CompiledQuery<unknown>): Promise<ExplainPlan> {
  const explain = await database.executeQuery<{ readonly 'QUERY PLAN': unknown }>(CompiledQuery.raw(
    `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON) ${statement.sql}`,
    [...statement.parameters],
  ));
  return parseExplain(explain.rows[0]?.['QUERY PLAN']);
}

async function executeTimedStatement(
  executor: QueryExecutor,
  statement: CompiledQuery<unknown>,
  variant: 'main' | 'candidate',
  phase: Phase,
  orderIndex: number,
): Promise<{ readonly result: StatementResult; readonly observation: TimingObservation }> {
  const started = performance.now();
  const query = await executor.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement.sql, [...statement.parameters]));
  const resolution = canonicalResolution(query.rows);
  const elapsedMs = roundMs(performance.now() - started);
  const statementSha256 = sha256(statement.sql);
  const result: StatementResult = { elapsedMs, resolution, resultHash: resultHash(resolution), rowCount: query.rows.length, statementSha256 };
  return {
    result,
    observation: {
      variant, elapsedMs, statementSha256, resultHash: result.resultHash, rowCount: result.rowCount,
      phase, orderIndex, timingSource: 'STATEMENT', transactionIsolation: null,
      statement1Ms: null, statement2Ms: null, statement2Executed: null,
      unresolvedBindingCount: null, unresolvedParameterSha256: null,
    },
  };
}

async function runCandidateA(
  database: TideDatabase,
  mainCompiled: CompiledQuery<unknown>,
  input: ResolveBindingsInput,
  options: {
    readonly isolation: IsolationLevel;
    readonly unresolvedOverride?: readonly string[];
    readonly enforceUnresolvedSet?: boolean;
    readonly afterStatementOne?: () => Promise<void>;
  },
): Promise<CandidateARun> {
  const statement1 = rawCompiled(candidateAStatement1(mainCompiled.sql), mainCompiled.parameters);
  const statement2Template = candidateAStatement2(mainCompiled.sql);
  const allBindingIds = [...new Set(input.bindings.map((binding) => binding.bindingId))].sort();
  const outerStarted = performance.now();
  const transactionResult = await database.transaction()
    .setIsolationLevel(options.isolation)
    .execute(async (transaction) => {
      const statement1Started = performance.now();
      const firstQuery = await transaction.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement1.sql, [...statement1.parameters]));
      const statement1Ms = roundMs(performance.now() - statement1Started);
      const resolvedIds = [...new Set(firstQuery.rows
        .filter((row) => row.result_kind === 'FACT')
        .map((row) => row.binding_id))].sort();
      const expectedUnresolvedBindingIds = allBindingIds.filter((bindingId) => !resolvedIds.includes(bindingId));
      const passedUnresolvedBindingIds = [...(options.unresolvedOverride ?? expectedUnresolvedBindingIds)].sort();
      const setMatches = canonicalJson(passedUnresolvedBindingIds) === canonicalJson(expectedUnresolvedBindingIds);
      if (options.enforceUnresolvedSet !== false && !setMatches) {
        throw new Error(`F40 A unresolved set mismatch: expectedCount=${expectedUnresolvedBindingIds.length} expectedSha256=${sha256(canonicalJson(expectedUnresolvedBindingIds))} passedCount=${passedUnresolvedBindingIds.length} passedSha256=${sha256(canonicalJson(passedUnresolvedBindingIds))}`);
      }
      if (options.afterStatementOne) await options.afterStatementOne();
      let secondRows: readonly RawResolutionRow[] = [];
      let statement2Ms = 0;
      let statement2Sha256: string | null = null;
      let statement2Sql: string | null = null;
      let statement2Parameters: readonly unknown[] | null = null;
      if (passedUnresolvedBindingIds.length > 0) {
        const parameters = [...mainCompiled.parameters, passedUnresolvedBindingIds];
        const statement2 = rawCompiled(statement2Template.sql, parameters);
        const statement2Started = performance.now();
        const secondQuery = await transaction.executeQuery<RawResolutionRow>(CompiledQuery.raw(statement2.sql, [...statement2.parameters]));
        statement2Ms = roundMs(performance.now() - statement2Started);
        secondRows = secondQuery.rows;
        statement2Sha256 = sha256(statement2.sql);
        statement2Sql = statement2.sql;
        statement2Parameters = statement2.parameters;
      }
      const mergedRows = [...firstQuery.rows, ...secondRows];
      const resolution = canonicalResolution(mergedRows);
      return {
        resolution, resultHash: resultHash(resolution), rowCount: mergedRows.length,
        statement1Ms, statement2Ms, statement2Executed: passedUnresolvedBindingIds.length > 0,
        statement1RowCount: firstQuery.rows.length, statement2RowCount: secondRows.length,
        statement1Sha256: sha256(statement1.sql), statement2Sha256, statement2Sql, statement2Parameters,
        expectedUnresolvedBindingIds, passedUnresolvedBindingIds,
        unresolvedParameterSha256: sha256(canonicalJson(passedUnresolvedBindingIds)), setMatches,
        transactionIsolation: options.isolation,
      };
    });
  return { ...transactionResult, elapsedMs: roundMs(performance.now() - outerStarted) };
}

function assertEquality(left: StatementResult | CandidateARun, right: StatementResult | CandidateARun, label: string): void {
  if (canonicalJson(left.resolution) !== canonicalJson(right.resolution)) {
    throw new Error(`F40 equality mismatch for ${label}: ${left.resultHash}/${right.resultHash}.`);
  }
}

function assertStatementHash(observation: TimingObservation, expectedVariant: 'main' | 'candidate', expectedHash: string): void {
  if (observation.variant !== expectedVariant || observation.statementSha256 !== expectedHash) {
    throw new Error(`F40 observation statement hash mismatch: ${JSON.stringify(observation)} expected ${expectedVariant}/${expectedHash}.`);
  }
}

async function interleavedStatementTiming(
  database: TideDatabase,
  statements: Readonly<Record<'main' | 'candidate', CompiledQuery<unknown>>>,
  statementHashes: Readonly<Record<'main' | 'candidate', string>>,
  expectedResultHash: string,
): Promise<{ readonly main: TimingSummary; readonly candidate: TimingSummary; readonly observations: readonly TimingObservation[] }> {
  const observations: TimingObservation[] = [];
  const warmups: Record<'main' | 'candidate', number[]> = { main: [], candidate: [] };
  const recorded: Record<'main' | 'candidate', number[]> = { main: [], candidate: [] };
  let orderIndex = 0;
  for (const variant of ABBA_ORDER) {
    const executed = await executeTimedStatement(database, statements[variant], variant, 'warmup', orderIndex++);
    assertStatementHash(executed.observation, variant, statementHashes[variant]);
    if (executed.result.resultHash !== expectedResultHash) throw new Error(`F40 warmup output changed for ${variant}.`);
    warmups[variant].push(executed.result.elapsedMs);
  }
  for (let group = 0; group < RECORDED_OBSERVATIONS_PER_VARIANT / 2; group += 1) {
    for (const variant of ABBA_ORDER) {
      const executed = await executeTimedStatement(database, statements[variant], variant, 'observation', orderIndex++);
      assertStatementHash(executed.observation, variant, statementHashes[variant]);
      if (executed.result.resultHash !== expectedResultHash) throw new Error(`F40 recorded output changed for ${variant}.`);
      recorded[variant].push(executed.result.elapsedMs);
      observations.push(executed.observation);
    }
  }
  return { main: timingSummary('STATEMENT', warmups.main, recorded.main), candidate: timingSummary('STATEMENT', warmups.candidate, recorded.candidate), observations };
}

async function interleavedCandidateATiming(
  database: TideDatabase,
  mainCompiled: CompiledQuery<unknown>,
  input: ResolveBindingsInput,
  mainHash: string,
  expectedResultHash: string,
  expectedCandidateHashes: { readonly statement1: string; readonly statement2: string | null },
): Promise<{ readonly main: TimingSummary; readonly candidate: ResolverTimingSummary; readonly observations: readonly TimingObservation[] }> {
  const observations: TimingObservation[] = [];
  const warmups: Record<'main' | 'candidate', number[]> = { main: [], candidate: [] };
  const recorded: Record<'main' | 'candidate', number[]> = { main: [], candidate: [] };
  const candidateStatement1: number[] = [];
  const candidateStatement2: number[] = [];
  let orderIndex = 0;
  const run = async (variant: 'main' | 'candidate', phase: Phase, currentOrderIndex: number): Promise<TimingObservation> => {
    if (variant === 'main') {
      const executed = await executeTimedStatement(database, mainCompiled, 'main', phase, currentOrderIndex);
      assertStatementHash(executed.observation, 'main', mainHash);
      if (executed.result.resultHash !== expectedResultHash) throw new Error('F40 main output changed during candidate A timing.');
      return executed.observation;
    }
    const executed = await runCandidateA(database, mainCompiled, input, { isolation: 'repeatable read' });
    if (executed.statement1Sha256 !== expectedCandidateHashes.statement1 || executed.statement2Sha256 !== expectedCandidateHashes.statement2) {
      throw new Error(`F40 A statement hash changed during timing: ${executed.statement1Sha256}/${executed.statement2Sha256}`);
    }
    if (!executed.setMatches || executed.transactionIsolation !== 'repeatable read') throw new Error('F40 A timed path lost its unresolved-set or isolation contract.');
    if (executed.resultHash !== expectedResultHash) throw new Error('F40 candidate A output changed during timing.');
    return {
      variant: 'candidate', elapsedMs: executed.elapsedMs,
      statementSha256: sha256(`${executed.statement1Sha256}:${executed.statement2Sha256 ?? ''}`),
      resultHash: executed.resultHash, rowCount: executed.rowCount, phase, orderIndex: currentOrderIndex,
      timingSource: 'RESOLVER_PATH', transactionIsolation: executed.transactionIsolation,
      statement1Ms: executed.statement1Ms, statement2Ms: executed.statement2Ms,
      statement2Executed: executed.statement2Executed, unresolvedBindingCount: executed.passedUnresolvedBindingIds.length,
      unresolvedParameterSha256: executed.unresolvedParameterSha256,
    };
  };
  for (const variant of ABBA_ORDER) {
    const observation = await run(variant, 'warmup', orderIndex++);
    warmups[variant].push(observation.elapsedMs);
  }
  for (let group = 0; group < RECORDED_OBSERVATIONS_PER_VARIANT / 2; group += 1) {
    for (const variant of ABBA_ORDER) {
      const observation = await run(variant, 'observation', orderIndex++);
      recorded[variant].push(observation.elapsedMs);
      if (variant === 'candidate') {
        candidateStatement1.push(observation.statement1Ms ?? 0);
        candidateStatement2.push(observation.statement2Ms ?? 0);
      }
      observations.push(observation);
    }
  }
  return {
    main: timingSummary('STATEMENT', warmups.main, recorded.main),
    candidate: resolverTimingSummary(warmups.candidate, recorded.candidate, candidateStatement1, candidateStatement2),
    observations,
  };
}

function customBinding(bindingId: string, indicatorId: string, componentKey: string, cellRef: string): BindingRecord {
  return {
    bindingId, tvId: SEED_IDS.templateVersion, tenantId: SEED_IDS.tenant, sheetName: 'F40_COARSE', cellRef,
    direction: 'READ', indicatorId, dimTupleId: SEED_IDS.emptyTuple, periodOffset: 0, entityScope: 'SELF',
    inputMode: 'INPUT_ONLY', sourceType: 'INPUT', componentKey, valueType: 'MONEY', periodGrain: null, currencyCode: null,
  };
}

async function createF40CoarseFixture(): Promise<F40CoarseFixture> {
  const testDatabase = await createTestDatabase();
  try {
    const database = testDatabase.database;
    const normalIndicator = '00000000-0000-4000-8000-000000f40001';
    const coarseIndicator = '00000000-0000-4000-8000-000000f40002';
    const unsupportedIndicator = '00000000-0000-4000-8000-000000f40003';
    const voidNewestIndicator = '00000000-0000-4000-8000-000000f40004';
    const voidTieIndicator = '00000000-0000-4000-8000-000000f40005';
    const snapshotIndicator = '00000000-0000-4000-8000-000000f40006';
    await database.insertInto('indicator').values([
      { indicator_id: normalIndicator, tenant_id: SEED_IDS.tenant, code: 'F40_COARSE_NORMAL', name: 'F40 coarse normal', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: coarseIndicator, tenant_id: SEED_IDS.tenant, code: 'F40_COARSE_ANCESTOR', name: 'F40 coarse ancestor', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: unsupportedIndicator, tenant_id: SEED_IDS.tenant, code: 'F40_COARSE_UNSUPPORTED', name: 'F40 coarse unsupported', parent_id: null, agg_method: 'WEIGHTED', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: voidNewestIndicator, tenant_id: SEED_IDS.tenant, code: 'F40_VOID_NEWEST', name: 'F40 void newest', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: voidTieIndicator, tenant_id: SEED_IDS.tenant, code: 'F40_VOID_TIE', name: 'F40 void tie', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
      { indicator_id: snapshotIndicator, tenant_id: SEED_IDS.tenant, code: 'F40_SNAPSHOT', name: 'F40 snapshot', parent_id: null, agg_method: 'SUM', input_mode: 'INPUT_ONLY', value_type: 'MONEY', unit: 'VND', sign_convention: 'NATURAL' },
    ]).execute();
    const day = await database.selectFrom('period').select(['period_id', 'parent_period_id'])
      .where('tenant_id', '=', SEED_IDS.tenant).where('period_id', '=', SEED_IDS.januaryDays[0]!).executeTakeFirstOrThrow();
    if (!day.parent_period_id) throw new Error('F40 coarse fixture day has no ancestor period.');
    const facts = [
      { fact_id: '00000000-0000-4000-8000-000000f40101', indicator_id: normalIndicator, component_key: 'f40-normal', value_num: '7001', period_id: day.period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: false },
      { fact_id: '00000000-0000-4000-8000-000000f40102', indicator_id: normalIndicator, component_key: 'f40-normal', value_num: '7002', period_id: day.parent_period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: false },
      { fact_id: '00000000-0000-4000-8000-000000f40103', indicator_id: coarseIndicator, component_key: 'f40-coarse', value_num: '8002', period_id: day.parent_period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: false },
      { fact_id: '00000000-0000-4000-8000-000000f40104', indicator_id: unsupportedIndicator, component_key: 'f40-unsupported', value_num: '9003', period_id: day.parent_period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: false },
      { fact_id: '00000000-0000-4000-8000-000000f40105', indicator_id: voidNewestIndicator, component_key: 'f40-void-newest', value_num: '9101', period_id: day.parent_period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: false },
      { fact_id: '00000000-0000-4000-8000-000000f40106', indicator_id: voidNewestIndicator, component_key: 'f40-void-newest', value_num: '9102', period_id: day.parent_period_id, valid_from: '2026-02-02T08:00:00.000Z', is_void: true },
      { fact_id: '00000000-0000-4000-8000-000000f40107', indicator_id: voidTieIndicator, component_key: 'f40-void-tie', value_num: '9201', period_id: day.parent_period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: false },
      { fact_id: '00000000-0000-4000-8000-000000f40108', indicator_id: voidTieIndicator, component_key: 'f40-void-tie', value_num: '9202', period_id: day.parent_period_id, valid_from: '2026-02-01T08:00:00.000Z', is_void: true },
    ];
    await database.insertInto('fact_value').values(facts.map((fact) => ({
      fact_id: fact.fact_id, tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC, period_id: fact.period_id,
      indicator_id: fact.indicator_id, scenario_id: SEED_IDS.scenarioPlan, dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026, source_type: 'INPUT' as const, component_key: fact.component_key, value_num: fact.value_num,
      currency_code: 'VND', valid_from: new Date(fact.valid_from), is_void: fact.is_void,
      created_by: 'f40-coarse-fixture', submission_id: null, snapshot_id: null, reason: null,
    }))).execute();
    const bindingIds = {
      normal: '00000000-0000-4000-8000-000000f40201', coarse: '00000000-0000-4000-8000-000000f40202',
      unsupported: '00000000-0000-4000-8000-000000f40203', voidNewest: '00000000-0000-4000-8000-000000f40204',
      voidTie: '00000000-0000-4000-8000-000000f40205', snapshot: '00000000-0000-4000-8000-000000f40206',
    } as const;
    const bindings = [
      customBinding(bindingIds.normal, normalIndicator, 'f40-normal', 'A1'),
      customBinding(bindingIds.coarse, coarseIndicator, 'f40-coarse', 'A2'),
      customBinding(bindingIds.unsupported, unsupportedIndicator, 'f40-unsupported', 'A3'),
      customBinding(bindingIds.voidNewest, voidNewestIndicator, 'f40-void-newest', 'A4'),
      customBinding(bindingIds.voidTie, voidTieIndicator, 'f40-void-tie', 'A5'),
      customBinding(bindingIds.snapshot, snapshotIndicator, 'f40-snapshot', 'A6'),
    ];
    return {
      testDatabase, database,
      input: { tenantId: SEED_IDS.tenant, entityId: SEED_IDS.unitC, periodId: day.period_id, bindings, scenarioId: SEED_IDS.scenarioPlan, watermark: new Date(WATERMARK) },
      bindings, bindingIds, indicatorIds: { snapshot: snapshotIndicator }, dayPeriodId: day.period_id, ancestorPeriodId: day.parent_period_id,
    };
  } catch (error) {
    await testDatabase.cleanup();
    throw error;
  }
}

function inputWithBindingIds(fixture: F40CoarseFixture, bindingIds: readonly string[]): ResolveBindingsInput {
  const wanted = new Set(bindingIds);
  return { ...fixture.input, bindings: fixture.bindings.filter((binding) => wanted.has(binding.bindingId)) };
}

function factForBinding(resolution: CanonicalResolution, bindingId: string): Record<string, unknown> | null {
  return resolution.facts.find((fact) => fact.bindingId === bindingId) ?? null;
}

function assertVoidFixtures(resolution: CanonicalResolution, fixture: F40CoarseFixture): void {
  const newest = factForBinding(resolution, fixture.bindingIds.voidNewest);
  const tie = factForBinding(resolution, fixture.bindingIds.voidTie);
  if (newest?.errorCode === '#N/A' || tie?.errorCode === '#N/A') throw new Error(`F40 void fixture incorrectly emitted #N/A: ${canonicalJson({ newest, tie })}`);
  const coarse = factForBinding(resolution, fixture.bindingIds.coarse);
  if (coarse?.errorCode !== '#N/A') throw new Error(`F40 coarse-emitting witness missing #N/A: ${canonicalJson(resolution)}`);
  const unsupported = factForBinding(resolution, fixture.bindingIds.unsupported);
  if (unsupported?.errorCode !== 'AGG_METHOD_UNSUPPORTED') throw new Error(`F40 unsupported witness missing: ${canonicalJson(resolution)}`);
}

async function coarseEqualityEvidence(variant: VariantName): Promise<CoarseEqualityEvidence> {
  assertManifestVariant(variant);
  const fixture = await createF40CoarseFixture();
  try {
    const main = await captureCompiledResolution(fixture.database, fixture.input);
    const mainResult = await statementResult(fixture.database, main);
    let candidateResult: StatementResult | CandidateARun;
    let statement2UnresolvedParameterSha256: string | null = null;
    if (variant === 'A') {
      const candidate = await runCandidateA(fixture.database, main, fixture.input, { isolation: 'repeatable read' });
      candidateResult = candidate;
      statement2UnresolvedParameterSha256 = candidate.unresolvedParameterSha256;
    } else {
      const sqlText = variant === 'B1' ? candidateB1(main.sql) : candidateB2(main.sql);
      candidateResult = await statementResult(fixture.database, rawCompiled(sqlText, main.parameters));
    }
    assertEquality(mainResult, candidateResult, `F40 ${variant} coarse-emitting fixture`);
    assertVoidFixtures(candidateResult.resolution, fixture);
    return {
      variant, mainResultHash: mainResult.resultHash, candidateResultHash: candidateResult.resultHash,
      mainRows: mainResult.rowCount, candidateRows: candidateResult.rowCount,
      voidNewestFact: factForBinding(candidateResult.resolution, fixture.bindingIds.voidNewest),
      voidTieFact: factForBinding(candidateResult.resolution, fixture.bindingIds.voidTie),
      coarseFactError: (factForBinding(candidateResult.resolution, fixture.bindingIds.coarse)?.errorCode as string | undefined) ?? null,
      statement2UnresolvedParameterSha256,
    };
  } finally {
    await fixture.testDatabase.cleanup();
  }
}

function makeInput(fixture: F37Fixture): ResolveBindingsInput {
  return { tenantId: SEED_IDS.tenant, entityId: SEED_IDS.parent, periodId: MARCH_PERIOD_ID, bindings: fixture.cashflowBindings, scenarioId: SEED_IDS.scenarioPlan, watermark: new Date(WATERMARK) };
}

async function runPair(variant: VariantName, state: F37StatisticsState): Promise<PairArtifact> {
  assertManifestVariant(variant);
  const fixture = await createF37Fixture('c1-detail', state);
  try {
    const manifest = inputManifest(fixture);
    assertInputManifest(manifest);
    const input = makeInput(fixture);
    const mainCompiled = await captureCompiledResolution(fixture.ownerDatabase, input);
    const mainCompiledSqlSha256 = sha256(mainCompiled.sql);
    if (mainCompiledSqlSha256 !== EXPECTED_COMPILED_SQL_SHA256) throw new Error(`F40 resolver compiled SQL changed: ${mainCompiledSqlSha256}.`);
    const mainResult = await statementResult(fixture.ownerDatabase, mainCompiled);
    let candidateResult: StatementResult | CandidateARun;
    let candidateHashes: readonly { readonly statement: string; readonly sha256: string }[];
    let timing: { readonly main: TimingSummary; readonly candidate: TimingSummary | ResolverTimingSummary; readonly observations: readonly TimingObservation[] };
    let candidateAEqualityRun: CandidateARun | null = null;
    let candidatePlanStatement: CompiledQuery<unknown>;
    if (variant === 'A') {
      candidateAEqualityRun = await runCandidateA(fixture.ownerDatabase, mainCompiled, input, { isolation: 'repeatable read' });
      candidateResult = candidateAEqualityRun;
      assertEquality(mainResult, candidateAEqualityRun, `F40 A ${state}`);
      if (!candidateAEqualityRun.setMatches) throw new Error('F40 A equality run did not receive its formula-defined unresolved set.');
      if (!candidateAEqualityRun.statement2Sql || !candidateAEqualityRun.statement2Parameters) throw new Error('F40 A C1 fixture unexpectedly skipped statement 2.');
      candidateHashes = [
        { statement: 'statement-1', sha256: candidateAEqualityRun.statement1Sha256 },
        { statement: 'statement-2', sha256: candidateAEqualityRun.statement2Sha256! },
      ];
      timing = await interleavedCandidateATiming(fixture.ownerDatabase, mainCompiled, input, mainCompiledSqlSha256, mainResult.resultHash, { statement1: candidateAEqualityRun.statement1Sha256, statement2: candidateAEqualityRun.statement2Sha256 });
      candidatePlanStatement = rawCompiled(candidateAEqualityRun.statement2Sql, candidateAEqualityRun.statement2Parameters);
    } else {
      const candidateSql = variant === 'B1' ? candidateB1(mainCompiled.sql) : candidateB2(mainCompiled.sql);
      const candidateCompiled = rawCompiled(candidateSql, mainCompiled.parameters);
      const candidateStatementResult = await statementResult(fixture.ownerDatabase, candidateCompiled);
      candidateResult = candidateStatementResult;
      assertEquality(mainResult, candidateStatementResult, `F40 ${variant} ${state}`);
      candidateHashes = [{ statement: 'statement', sha256: sha256(candidateSql) }];
      timing = await interleavedStatementTiming(fixture.ownerDatabase, { main: mainCompiled, candidate: candidateCompiled }, { main: mainCompiledSqlSha256, candidate: sha256(candidateSql) }, mainResult.resultHash);
      candidatePlanStatement = candidateCompiled;
    }
    assertTimingSource(timing.main, 'STATEMENT');
    assertTimingSource(timing.candidate, VARIANT_MANIFEST[variant].timingSource);
    let mainAnalysedPlan: ExplainPlan | null = null;
    let candidateAnalysedPlan: ExplainPlan | null = null;
    let mainAnalysedCoarse: CoarseDiagnostic | null = null;
    let candidateAnalysedCoarse: CoarseDiagnostic | null = null;
    let candidateAnalysedNodeTable: readonly NodeMetric[] = [];
    if (state === 'five-tables-plus-edge-analysed') {
      mainAnalysedPlan = await explainAnalysed(fixture.ownerDatabase, mainCompiled);
      candidateAnalysedPlan = await explainAnalysed(fixture.ownerDatabase, candidatePlanStatement);
      mainAnalysedCoarse = extractCoarseDiagnostic(mainAnalysedPlan, 'main');
      candidateAnalysedCoarse = variant === 'A'
        ? extractCoarseDiagnostic(candidateAnalysedPlan, variant, 'statement2')
        : extractCoarseDiagnostic(candidateAnalysedPlan, variant);
      if (mainAnalysedCoarse.coarseLoops !== EXPECTED_MAIN_COARSE_LOOPS) throw new Error(`F40 main coarse loop baseline changed: ${mainAnalysedCoarse.coarseLoops}/${EXPECTED_MAIN_COARSE_LOOPS}.`);
      candidateAnalysedNodeTable = candidateNodeTable(candidateAnalysedPlan);
    }
    return {
      diagnostic: 'F40', variant, statisticsState: state, variantRecipe: VARIANT_MANIFEST[variant].recipe,
      inputManifest: manifest, mainCompiledSqlSha256, candidateSqlSha256: candidateHashes,
      mainResultHash: mainResult.resultHash, candidateResultHash: candidateResult.resultHash, equality: 'PASS',
      mainTiming: timing.main, candidateTiming: timing.candidate, observations: timing.observations,
      mainAnalysedPlan, candidateAnalysedPlan, mainAnalysedCoarse, candidateAnalysedCoarse,
      candidateAnalysedNodeTable, candidateAEqualityRun,
    };
  } finally {
    await fixture.close();
  }
}

async function readPairArtifact(variant: VariantName, state: F37StatisticsState): Promise<PairArtifact> {
  const value = JSON.parse(await readFile(path.join(RESULTS_DIRECTORY, `pair-${variant}-${state}.json`), 'utf8')) as PairArtifact | PairFailure;
  if ('error' in value) throw new Error(`F40 pair artifact is a failure: ${value.error}`);
  return value;
}

async function writeJson(fileName: string, value: unknown): Promise<void> {
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  await writeFile(path.join(RESULTS_DIRECTORY, fileName), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function controlExecutedWork(restore: boolean): Promise<void> {
  const artifact = await readPairArtifact('B1', 'five-tables-plus-edge-analysed');
  if (!artifact.candidateAnalysedPlan) throw new Error('F40 C1 has no analysed candidate plan.');
  const diagnostic = extractCoarseDiagnostic(artifact.candidateAnalysedPlan, 'B1');
  if (restore) {
    const append = diagnostic.appendPath
      ? allPlanNodes(artifact.candidateAnalysedPlan.Plan).find(({ path: nodePath }) => nodePath === diagnostic.appendPath)?.node
      : undefined;
    if (!append) throw new Error('F40 C1 restored guard found no diagnostic fact Append.');
    assertExecutedWork(append, 'F40 C1 restored guard');
    console.log(JSON.stringify({ kind: 'f40-control', control: 'C1', restored: true, coarseLoops: diagnostic.coarseLoops }));
    return;
  }
  try {
    assertExecutedWork({ 'Actual Loops': 0, 'Actual Total Time': 100 }, 'F40_CONTROL1_RED synthetic node');
  } catch (error) {
    throw new Error(`F40_CONTROL1_RED ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function controlTimingSource(source: 'DETAIL' | 'EXPLAIN_ANALYZE', restore: boolean): Promise<void> {
  const artifact = await readPairArtifact('B1', 'five-tables-plus-edge-analysed');
  const expected: TimingSource = restore ? 'STATEMENT' : source as unknown as TimingSource;
  try {
    assertTimingSource({ timingSource: expected }, 'STATEMENT');
  } catch (error) {
    throw new Error(`F40_CONTROL2_RED ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!restore) throw new Error(`F40_CONTROL2_RED ${source} timing source was accepted.`);
  assertTimingSource(artifact.candidateTiming, 'STATEMENT');
  console.log(JSON.stringify({ kind: 'f40-control', control: 'C2', restored: true, timingSource: artifact.candidateTiming.timingSource }));
}

function assertWorkloadAndHash(manifest: InputManifest, compiledSqlSha256: string): void {
  assertInputManifest(manifest);
  if (compiledSqlSha256 !== EXPECTED_COMPILED_SQL_SHA256) throw new Error(`F40 compiled SQL hash mismatch: ${compiledSqlSha256}.`);
}

async function controlWorkload(caseName: string, restore: boolean): Promise<void> {
  if (caseName === 'unresolved') {
    const fixture = await createF37Fixture('c1-detail', 'five-tables-analysed-edge-unanalysed');
    try {
      const input = makeInput(fixture);
      const main = await captureCompiledResolution(fixture.ownerDatabase, input);
      const mainResult = await statementResult(fixture.ownerDatabase, main);
      const normal = await runCandidateA(fixture.ownerDatabase, main, input, { isolation: 'repeatable read' });
      assertEquality(mainResult, normal, 'F40 A unresolved-set control baseline');
      const droppable = normal.expectedUnresolvedBindingIds.find((bindingId) => factForBinding(mainResult.resolution, bindingId) === null);
      if (!droppable) throw new Error('F40 A unresolved-set control found no unresolved binding with no output witness.');
      const wrongSet = normal.expectedUnresolvedBindingIds.filter((bindingId) => bindingId !== droppable);
      const unguarded = await runCandidateA(fixture.ownerDatabase, main, input, { isolation: 'repeatable read', unresolvedOverride: wrongSet, enforceUnresolvedSet: false });
      assertEquality(mainResult, unguarded, 'F40 A unresolved-set shrink control');
      if (unguarded.setMatches) throw new Error('F40 A unresolved-set shrink control did not record a mismatch.');
      if (restore) {
        if (!normal.setMatches) throw new Error('F40 A restored unresolved-set guard is not green.');
        console.log(JSON.stringify({ kind: 'f40-control', control: 'C3-unresolved', restored: true, unresolvedCount: normal.expectedUnresolvedBindingIds.length, parameterSha256: normal.unresolvedParameterSha256 }));
        return;
      }
      try {
        await runCandidateA(fixture.ownerDatabase, main, input, { isolation: 'repeatable read', unresolvedOverride: wrongSet });
      } catch (error) {
        throw new Error(`F40_CONTROL3_RED_unresolved equality stayed green while the set guard failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      throw new Error('F40_CONTROL3_RED_unresolved the shrunk unresolved set was accepted.');
    } finally {
      await fixture.close();
    }
  }
  const artifact = await readPairArtifact('B1', 'five-tables-plus-edge-analysed');
  const alteredManifest = caseName === 'manifest' ? { ...artifact.inputManifest, cashflowBindingCount: artifact.inputManifest.cashflowBindingCount - 1 } : artifact.inputManifest;
  const alteredHash = caseName === 'sql' ? `${artifact.mainCompiledSqlSha256.slice(0, -1)}0` : artifact.mainCompiledSqlSha256;
  if (restore) {
    assertWorkloadAndHash(artifact.inputManifest, artifact.mainCompiledSqlSha256);
    console.log(JSON.stringify({ kind: 'f40-control', control: 'C3', restored: true, manifest: artifact.inputManifest, compiledSqlSha256: artifact.mainCompiledSqlSha256 }));
    return;
  }
  try {
    assertWorkloadAndHash(alteredManifest, alteredHash);
  } catch (error) {
    throw new Error(`F40_CONTROL3_RED_${caseName} ${error instanceof Error ? error.message : String(error)}`);
  }
  throw new Error(`F40_CONTROL3_RED_${caseName} altered workload was accepted.`);
}

async function controlCoarse(caseName: string, restore: boolean): Promise<void> {
  if (restore) {
    const evidence = [];
    for (const variant of ['A', 'B1', 'B2'] as const) evidence.push(await coarseEqualityEvidence(variant));
    console.log(JSON.stringify({ kind: 'f40-control', control: 'C4', restored: true, evidence }));
    return;
  }
  const fixture = await createF40CoarseFixture();
  try {
    const ids = caseName === 'exists-v1' ? [fixture.bindingIds.voidNewest]
      : caseName === 'tie-v2' ? [fixture.bindingIds.voidTie]
        : fixture.bindings.map((binding) => binding.bindingId);
    const input = inputWithBindingIds(fixture, ids);
    const main = await captureCompiledResolution(fixture.database, input);
    const mainResult = await statementResult(fixture.database, main);
    let wrongSql: string;
    if (caseName === 'exists-v1') wrongSql = candidateWrongExists(main.sql);
    else if (caseName === 'tie-v2') wrongSql = candidateWrongTie(main.sql);
    else if (caseName === 'remove-branch') wrongSql = candidateWithoutCoarseOutput(main.sql);
    else throw new Error(`F40_CONTROL4_RED unknown case ${caseName}.`);
    const wrongResult = await statementResult(fixture.database, rawCompiled(wrongSql, main.parameters));
    try {
      assertEquality(mainResult, wrongResult, `F40 C4 ${caseName}`);
    } catch (error) {
      throw new Error(`F40_CONTROL4_RED_${caseName} ${error instanceof Error ? error.message : String(error)}`);
    }
    throw new Error(`F40_CONTROL4_RED_${caseName} wrong candidate was accepted.`);
  } finally {
    await fixture.testDatabase.cleanup();
  }
}

async function insertSnapshotFact(database: TideDatabase, fixture: F40CoarseFixture): Promise<void> {
  await database.insertInto('fact_value').values({
    fact_id: '00000000-0000-4000-8000-000000f40109', tenant_id: SEED_IDS.tenant, entity_id: SEED_IDS.unitC,
    period_id: fixture.ancestorPeriodId, indicator_id: fixture.indicatorIds.snapshot, scenario_id: SEED_IDS.scenarioPlan,
    dim_tuple_id: SEED_IDS.emptyTuple, fiscal_year: 2026, source_type: 'INPUT', component_key: 'f40-snapshot',
    value_num: '9301', currency_code: 'VND', valid_from: new Date('2026-02-01T08:00:00.000Z'), is_void: false,
    created_by: 'f40-isolation-control', submission_id: null, snapshot_id: null, reason: null,
  }).execute();
}

async function isolationLeg(isolation: IsolationLevel): Promise<{ readonly baseline: StatementResult; readonly candidate: CandidateARun }> {
  const fixture = await createF40CoarseFixture();
  const external = createDatabase({ connectionString: fixture.testDatabase.connectionString });
  try {
    const input = inputWithBindingIds(fixture, [fixture.bindingIds.snapshot]);
    const main = await captureCompiledResolution(fixture.database, input);
    const baseline = await statementResult(fixture.database, main);
    const candidate = await runCandidateA(fixture.database, main, input, { isolation, afterStatementOne: async () => insertSnapshotFact(external, fixture) });
    return { baseline, candidate };
  } finally {
    await external.destroy();
    await fixture.testDatabase.cleanup();
  }
}

async function controlIsolation(restore: boolean): Promise<void> {
  if (!restore) {
    const leg = await isolationLeg('read committed');
    if (leg.baseline.resultHash === leg.candidate.resultHash) throw new Error('F40_CONTROL5_RED READ COMMITTED did not expose the inserted fact.');
    throw new Error(`F40_CONTROL5_RED READ COMMITTED equality broke as expected: ${JSON.stringify({ baseline: leg.baseline.resultHash, candidate: leg.candidate.resultHash, isolation: leg.candidate.transactionIsolation })}`);
  }
  const leg = await isolationLeg('repeatable read');
  if (leg.baseline.resultHash !== leg.candidate.resultHash) throw new Error(`F40 C5 restored REPEATABLE READ equality failed: ${leg.baseline.resultHash}/${leg.candidate.resultHash}`);
  console.log(JSON.stringify({ kind: 'f40-control', control: 'C5', restored: true, baseline: leg.baseline.resultHash, candidate: leg.candidate.resultHash, isolation: leg.candidate.transactionIsolation }));
}

function syntheticBothPlan(): ExplainPlan {
  return { Plan: { 'Node Type': 'Append', Plans: [
    { 'Node Type': 'Subquery Scan', 'Parent Relationship': 'Member', Output: ['normal.value'], Plans: [{ 'Node Type': 'Append', 'Actual Loops': 91_637, 'Actual Total Time': 1, Plans: [{ 'Node Type': 'Index Scan', 'Relation Name': 'fact_value_2026', 'Actual Loops': 91_637, 'Actual Total Time': 1 }] }] },
    { 'Node Type': 'Subquery Scan', 'Parent Relationship': 'Member', Output: ['coarse.binding_id', "'#N/A'::text AS error_code"], Plans: [{ 'Node Type': 'Append', 'Actual Loops': EXPECTED_MAIN_COARSE_LOOPS, 'Actual Total Time': 1, Plans: [{ 'Node Type': 'Index Scan', 'Relation Name': 'fact_value_2026', 'Actual Loops': EXPECTED_MAIN_COARSE_LOOPS, 'Actual Total Time': 1 }] }] },
  ] } };
}

function syntheticTwoNaPlan(): ExplainPlan {
  const first = syntheticBothPlan().Plan.Plans![1]!;
  return { Plan: { 'Node Type': 'Append', Plans: [first, { ...first, Output: ["'#N/A'::text AS error_code"] }] } };
}

function syntheticReplacementPlan(): ExplainPlan {
  return { Plan: { 'Node Type': 'Append', Plans: [
    { 'Node Type': 'Subquery Scan', 'Parent Relationship': 'Member', Output: ['coarse.binding_id', "'#N/A'::text AS error_code"], Plans: [{ 'Node Type': 'Nested Loop', Plans: [
      { 'Node Type': 'Index Scan', 'Relation Name': 'fact_value_2026', 'Actual Loops': 123, 'Actual Total Time': 2 },
      { 'Node Type': 'Index Scan', 'Relation Name': 'fact_value_2027', 'Actual Loops': 456, 'Actual Total Time': 1 },
    ] }] },
  ] } };
}

function syntheticEmptyPlan(): ExplainPlan {
  return { Plan: { 'Node Type': 'Append', Plans: [] } };
}

async function controlExtractor(restore: boolean): Promise<void> {
  if (!restore) {
    try {
      extractCoarseDiagnostic(syntheticEmptyPlan(), 'empty-plan');
    } catch (error) {
      throw new Error(`F40_CONTROL6_RED ${error instanceof Error ? error.message : String(error)}`);
    }
    throw new Error('F40_CONTROL6_RED empty plan was accepted.');
  }
  const both = extractCoarseDiagnostic(syntheticBothPlan(), 'synthetic-both');
  if (both.coarseLoops !== EXPECTED_MAIN_COARSE_LOOPS || both.branchIndex !== 1 || both.leafScans.length !== 1) throw new Error(`F40 C6 both-node attribution failed: ${JSON.stringify(both)}`);
  let twoNaRefused = false;
  try {
    extractCoarseDiagnostic(syntheticTwoNaPlan(), 'synthetic-two-na');
  } catch {
    twoNaRefused = true;
  }
  if (!twoNaRefused) throw new Error('F40 C6 two-#N/A-member plan was accepted.');
  const replacement = extractCoarseDiagnostic(syntheticReplacementPlan(), 'synthetic-replacement');
  if (replacement.commensurableWithMain || replacement.coarseLoops !== null || replacement.leafScans.length !== 2) throw new Error(`F40 C6 replacement topology witness failed: ${JSON.stringify(replacement)}`);
  console.log(JSON.stringify({ kind: 'f40-control', control: 'C6', restored: true, both, twoNaRefused, replacement }));
}

async function inspectCandidateAPlan(): Promise<void> {
  const fixture = await createF37Fixture('c1-detail', 'five-tables-plus-edge-analysed');
  try {
    const input = makeInput(fixture);
    const main = await captureCompiledResolution(fixture.ownerDatabase, input);
    const candidate = await runCandidateA(fixture.ownerDatabase, main, input, { isolation: 'repeatable read' });
    if (!candidate.statement2Sql || !candidate.statement2Parameters) throw new Error('F40 A plan inspection has no statement 2.');
    const plan = await explainAnalysed(fixture.ownerDatabase, rawCompiled(candidate.statement2Sql, candidate.statement2Parameters));
    await writeJson('debug-a-plan.json', plan);
    console.log(JSON.stringify({
      kind: 'f40-a-plan',
      root: { nodeType: plan.Plan['Node Type'], output: plan.Plan.Output, plans: (plan.Plan.Plans ?? []).length },
      topMembers: (plan.Plan.Plans ?? []).map((node, index) => ({ index, nodeType: node['Node Type'], parent: node['Parent Relationship'], output: node.Output, relation: node['Relation Name'] })),
      factNodes: allPlanNodes(plan.Plan).filter(({ node }) => String(node['Relation Name'] ?? '').startsWith('fact_value_')).map(({ node, path: nodePath }) => ({ path: nodePath, nodeType: node['Node Type'], loops: node['Actual Loops'], output: node.Output })),
    }));
  } finally {
    await fixture.close();
  }
}

async function measure(): Promise<void> {
  assertManifestVariant('A');
  assertManifestVariant('B1');
  assertManifestVariant('B2');
  await mkdir(RESULTS_DIRECTORY, { recursive: true });
  const variants: readonly VariantName[] = ['A', 'B1', 'B2'];
  const outcomes: (PairArtifact | PairFailure)[] = [];
  for (const variant of variants) {
    for (const state of STATISTICS_STATES) {
      try {
        const artifact = await runPair(variant, state);
        outcomes.push(artifact);
        await writeJson(`pair-${variant}-${state}.json`, artifact);
        console.log(JSON.stringify({ kind: 'f40-pair-complete', variant, state, analysedP95Ms: artifact.candidateTiming.p95Ms, mainAnalysedP95Ms: artifact.mainTiming.p95Ms }));
      } catch (error) {
        const failure: PairFailure = { diagnostic: 'F40', variant, statisticsState: state, error: error instanceof Error ? error.message : String(error) };
        outcomes.push(failure);
        await writeJson(`pair-${variant}-${state}.json`, failure);
        console.error(JSON.stringify({ kind: 'f40-pair-failed', ...failure }));
      }
    }
  }
  const coarseEvidence = [];
  for (const variant of variants) {
    const evidence = await coarseEqualityEvidence(variant);
    coarseEvidence.push(evidence);
    await writeJson(`coarse-${variant}.json`, evidence);
  }
  const successArtifacts = outcomes.filter((outcome): outcome is PairArtifact => !('error' in outcome));
  await writeJson('summary.json', { diagnostic: 'F40', variantManifest: VARIANT_MANIFEST, outcomes, coarseEvidence });
  console.log(JSON.stringify({ kind: 'f40-complete', pairs: successArtifacts.length, expectedPairs: variants.length * STATISTICS_STATES.length, coarseEvidence, resultsDirectory: RESULTS_DIRECTORY }));
  if (successArtifacts.length !== variants.length * STATISTICS_STATES.length) throw new Error('F40 measurement did not complete every predeclared pair.');
}

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') throw new Error(`F40 requires Node v22.18.0, got ${process.version}.`);
  const control = process.env.F40_CONTROL;
  const restore = process.env.F40_CONTROL_RESTORE === '1';
  if (control === undefined) {
    await measure();
    return;
  }
  if (control === 'work') {
    await controlExecutedWork(restore);
    return;
  }
  if (control === 'timing-detail' || control === 'timing-explain') {
    await controlTimingSource(control === 'timing-detail' ? 'DETAIL' : 'EXPLAIN_ANALYZE', restore);
    return;
  }
  if (control === 'workload') {
    await controlWorkload(process.env.F40_CONTROL_CASE ?? 'manifest', restore);
    return;
  }
  if (control === 'coarse') {
    await controlCoarse(process.env.F40_CONTROL_CASE ?? 'remove-branch', restore);
    return;
  }
  if (control === 'isolation') {
    await controlIsolation(restore);
    return;
  }
  if (control === 'extractor') {
    await controlExtractor(restore);
    return;
  }
  if (control === 'inspect-a-plan') {
    await inspectCandidateAPlan();
    return;
  }
  throw new Error(`Unknown F40_CONTROL=${control}.`);
}

void main().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f40-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
