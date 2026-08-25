import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { SEED_IDS, type TideDatabase } from '@tide/db';
import { sql } from 'kysely';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { createTestDatabase } from '../support/test-database';
import {
  captureDatabaseMeasurementManifest,
  explainResolution,
  type ExplainNode,
  type ExplainPlan,
} from './resolve-bindings.measurement-support';

type StatisticsState = 'unanalysed' | 'analysed';
type Volume = 159 | 359 | 1159;

type CellResult = {
  readonly volume: Volume;
  readonly replicate: number;
  readonly statisticsState: StatisticsState;
  readonly orderIndex: number;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly timing: {
    readonly firstExecutionMs: number;
    readonly excludedWarmupsMs: readonly number[];
    readonly observationsMs: readonly number[];
    readonly medianMs: number;
    readonly maxRelativeSpread: number;
  };
  readonly workload: {
    readonly facts: number;
    readonly bindings: number;
    readonly resolvedFacts: number;
    readonly resolvedPeriods: number;
    readonly canonicalOutputSha256: string;
    readonly compiledSqlSha256: string;
    readonly canonicalParametersSha256: string;
  };
  readonly statisticsManifest: Awaited<ReturnType<typeof captureDatabaseMeasurementManifest>>;
  readonly plan: {
    readonly fingerprint: string;
    readonly planningTimeMs: number | null;
    readonly explainExecutionTimeMs: number | null;
    readonly sharedBlocks: number;
    readonly tempReadBlocks: number;
    readonly tempWrittenBlocks: number;
    readonly workersPlanned: number;
    readonly workersLaunched: number;
    readonly jit: unknown;
    readonly normalCoordinateRows: number;
    readonly coarseCoordinateRows: number;
    readonly factPartitionLoops: number;
    readonly targetJoin: {
      readonly path: string;
      readonly nodeType: string;
      readonly joinType: string | null;
      readonly condition: string | null;
      readonly planRows: number;
      readonly actualRows: number;
      readonly actualLoops: number;
      readonly actualStartupTime: number;
      readonly actualTotalTime: number;
    };
  };
  readonly rawPlan: ExplainPlan;
};

const EXPECTED_COMPILED_SQL_SHA256 =
  '6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc';
const EXPECTED_TARGET_LOOPS = 5959;
const EXPECTED_FACT_PARTITION_LOOPS = 927;
const EXPECTED_NORMAL_COORDINATES = 725;
const EXPECTED_COARSE_COORDINATES = 202;

const VOLUMES: readonly { readonly volume: Volume; readonly extraFacts: number }[] = [
  { volume: 159, extraFacts: 0 },
  { volume: 359, extraFacts: 200 },
  { volume: 1159, extraFacts: 1_000 },
];

const REPLICATE_ORDERS: readonly StatisticsState[][] = [
  ['unanalysed', 'analysed'],
  ['analysed', 'unanalysed'],
  ['unanalysed', 'analysed'],
];

const NOISE_INDICATOR_COUNT = 50;
const NOISE_PERIOD_COUNT = 12;
const NOISE_ENTITIES = [SEED_IDS.parent, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC] as const;

function noiseIndicatorId(index: number): string {
  return `00000000-0000-4000-8000-${(0x0f3000 + index).toString(16).padStart(12, '0')}`;
}

function noiseFactId(index: number): string {
  return `00000000-0000-4000-8000-${(0x0f4000 + index).toString(16).padStart(12, '0')}`;
}

async function insertNoise(database: TideDatabase, extraFacts: number): Promise<void> {
  await database.insertInto('indicator').values(Array.from({ length: NOISE_INDICATOR_COUNT }, (_, index) => ({
    indicator_id: noiseIndicatorId(index),
    tenant_id: SEED_IDS.tenant,
    code: `F31_NOISE_${String(index + 1).padStart(2, '0')}`,
    name: `F31 measurement noise ${index + 1}`,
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
      component_key: `f31-noise-${index}`,
      value_num: String(index + 1),
      currency_code: 'VND',
      valid_from: new Date('2026-03-01T00:00:00.000Z'),
      is_void: false,
      created_by: 'f31-measurement',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    };
  })).execute();
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function canonicalResolution(result: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>>): string {
  return JSON.stringify({
    facts: [...result.facts].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    periods: [...result.periods].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  });
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function relativeSpread(values: readonly number[]): number {
  const centre = median(values);
  return Math.max(...values.map((value) => Math.abs(value - centre) / centre));
}

function allNodes(root: ExplainNode): readonly { readonly node: ExplainNode; readonly path: string }[] {
  const nodes: { node: ExplainNode; path: string }[] = [];
  const visit = (node: ExplainNode, nodePath: string): void => {
    nodes.push({ node, path: nodePath });
    for (const [index, child] of (node.Plans ?? []).entries()) visit(child, `${nodePath}.Plans[${index}]`);
  };
  visit(root, 'Plan');
  return nodes;
}

function numeric(node: ExplainNode, field: string): number {
  return Number(node[field] ?? 0);
}

function planAnalysis(plan: ExplainPlan) {
  const nodes = allNodes(plan.Plan).map(({ node }) => node);
  const factNodes = nodes.filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'));
  return {
    sharedBlocks: numeric(plan.Plan, 'Shared Hit Blocks') + numeric(plan.Plan, 'Shared Read Blocks'),
    tempReadBlocks: numeric(plan.Plan, 'Temp Read Blocks'),
    tempWrittenBlocks: numeric(plan.Plan, 'Temp Written Blocks'),
    workersPlanned: nodes.reduce((sum, node) => sum + numeric(node, 'Workers Planned'), 0),
    workersLaunched: nodes.reduce((sum, node) => sum + numeric(node, 'Workers Launched'), 0),
    jit: plan.JIT ?? null,
    factPartitionLoops: factNodes.reduce((sum, node) => sum + numeric(node, 'Actual Loops'), 0),
  };
}

function normaliseStructuralString(value: string): string {
  return value
    .replace(/'[0-9a-f]{8}-[0-9a-f-]{27}'::uuid/g, '<uuid>::uuid')
    .replace(/'\d{4}-\d{2}-\d{2}[^']*'/g, '<date>');
}

const STRUCTURAL_FIELDS = [
  'Node Type',
  'Join Type',
  'Relation Name',
  'Index Name',
  'CTE Name',
  'Subplan Name',
  'Parent Relationship',
  'Join Filter',
  'Hash Cond',
  'Merge Cond',
  'Index Cond',
  'Filter',
  'Recheck Cond',
  'Sort Key',
] as const;

function structuralFields(node: ExplainNode): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const field of STRUCTURAL_FIELDS) {
    const value = node[field];
    if (value === undefined) continue;
    fields[field] = typeof value === 'string' ? normaliseStructuralString(value) : value;
  }
  return fields;
}

function structuralNode(node: ExplainNode): unknown {
  return {
    fields: structuralFields(node),
    children: (node.Plans ?? []).map((child) => structuralNode(child)),
  };
}

function structuralFingerprint(plan: ExplainPlan): string {
  return sha256(JSON.stringify(structuralNode(plan.Plan)));
}

function findSubplan(plan: ExplainPlan, name: string): ExplainNode {
  const match = allNodes(plan.Plan).find(({ node }) => node['Subplan Name'] === `CTE ${name}`);
  if (!match) throw new Error(`Missing ${name} CTE plan.`);
  return match.node;
}

function findTargetJoin(plan: ExplainPlan): { readonly node: ExplainNode; readonly path: string } {
  const matches = allNodes(plan.Plan).filter(({ node }) =>
    node['Merge Cond'] === '(es_1.binding_id = bp_3.binding_id)'
    || node['Hash Cond'] === '(es_1.binding_id = bp_3.binding_id)',
  );
  if (matches.length !== 1) throw new Error(`Expected one target join, found ${matches.length}.`);
  return matches[0]!;
}

function targetSummary(plan: ExplainPlan, state: StatisticsState): CellResult['plan']['targetJoin'] {
  const { node, path } = findTargetJoin(plan);
  const expectedNodeType = state === 'unanalysed' ? 'Merge Join' : 'Hash Join';
  if (node['Node Type'] !== expectedNodeType) {
    throw new Error(`Expected ${expectedNodeType} target join in ${state}, found ${node['Node Type'] ?? '<missing>'}.`);
  }
  if (numeric(node, 'Actual Loops') !== EXPECTED_TARGET_LOOPS) {
    throw new Error(`Expected target join loops ${EXPECTED_TARGET_LOOPS}, got ${numeric(node, 'Actual Loops')}.`);
  }
  return {
    path,
    nodeType: String(node['Node Type'] ?? ''),
    joinType: node['Join Type'] === undefined ? null : String(node['Join Type']),
    condition: String(node['Merge Cond'] ?? node['Hash Cond'] ?? ''),
    planRows: numeric(node, 'Plan Rows'),
    actualRows: numeric(node, 'Actual Rows'),
    actualLoops: numeric(node, 'Actual Loops'),
    actualStartupTime: numeric(node, 'Actual Startup Time'),
    actualTotalTime: numeric(node, 'Actual Total Time'),
  };
}

function assertStatisticsState(
  manifest: Awaited<ReturnType<typeof captureDatabaseMeasurementManifest>>,
  state: StatisticsState,
): void {
  const edge = manifest.relationStatistics.find((row) => row.relation === 'entity_edge');
  if (!edge) throw new Error('entity_edge statistics are missing from the manifest.');
  if (state === 'unanalysed' && (edge.lastAnalyze !== null || edge.lastAutoanalyze !== null)) {
    throw new Error(`Unanalysed entity_edge is not clean: ${JSON.stringify(edge)}.`);
  }
  if (state === 'analysed' && (edge.lastAnalyze === null || edge.lastAutoanalyze !== null)) {
    throw new Error(`Analysed entity_edge state is invalid: ${JSON.stringify(edge)}.`);
  }
}

async function measureCell(
  volume: Volume,
  extraFacts: number,
  replicate: number,
  state: StatisticsState,
  orderIndex: number,
  outputPath: string,
): Promise<CellResult> {
  const startedAt = new Date().toISOString();
  const testDatabase = await createTestDatabase();
  try {
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    await insertNoise(database, extraFacts);

    for (const table of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) {
      await sql.raw(`ANALYZE ${table}`).execute(database);
    }
    if (state === 'analysed') await sql.raw('ANALYZE entity_edge').execute(database);

    const statisticsManifest = await captureDatabaseMeasurementManifest(database);
    assertStatisticsState(statisticsManifest, state);

    const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const bindings = await repository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    if (bindings.length !== 101) throw new Error(`Expected 101 bindings, found ${bindings.length}.`);
    const factCount = await database.selectFrom('fact_value')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('tenant_id', '=', SEED_IDS.tenant)
      .executeTakeFirstOrThrow();
    if (Number(factCount.count) !== volume) throw new Error(`Expected ${volume} facts, found ${factCount.count}.`);

    const input = {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-12-31T23:59:59.000Z'),
    } as const;
    const outputs: string[] = [];
    const execute = async (): Promise<number> => {
      const started = performance.now();
      const result = await repository.resolveBindings(input);
      const elapsed = performance.now() - started;
      if (result.facts.length !== 11 || result.periods.length !== 101) {
        throw new Error(`Resolution witness failed: ${result.facts.length} facts, ${result.periods.length} periods.`);
      }
      outputs.push(canonicalResolution(result));
      return elapsed;
    };
    const firstExecutionMs = await execute();
    const excludedWarmupsMs = [await execute(), await execute()];
    const observationsMs = [await execute(), await execute(), await execute(), await execute(), await execute()];
    if (new Set(outputs).size !== 1) throw new Error('Resolution output changed within one isolated database.');

    const explained = await explainResolution(database, bindings);
    if (explained.workload.compiledSqlSha256 !== EXPECTED_COMPILED_SQL_SHA256) {
      writeFileSync('/private/tmp/f31-current-compiled.sql', explained.compiledSql);
      throw new Error(`compiledSqlSha256 mismatch: expected ${EXPECTED_COMPILED_SQL_SHA256}, got ${explained.workload.compiledSqlSha256}.`);
    }
    const analysis = planAnalysis(explained.plan);
    const normalCoordinates = findSubplan(explained.plan, 'normal_coordinates');
    const coarseCoordinates = findSubplan(explained.plan, 'coarse_coordinates');
    if (numeric(normalCoordinates, 'Actual Rows') !== EXPECTED_NORMAL_COORDINATES) {
      throw new Error(`normal_coordinates cardinality mismatch: ${numeric(normalCoordinates, 'Actual Rows')}.`);
    }
    if (numeric(coarseCoordinates, 'Actual Rows') !== EXPECTED_COARSE_COORDINATES) {
      throw new Error(`coarse_coordinates cardinality mismatch: ${numeric(coarseCoordinates, 'Actual Rows')}.`);
    }
    if (analysis.factPartitionLoops !== EXPECTED_FACT_PARTITION_LOOPS) {
      throw new Error(`fact-partition loop mismatch: expected ${EXPECTED_FACT_PARTITION_LOOPS}, got ${analysis.factPartitionLoops}.`);
    }
    if (analysis.tempReadBlocks !== 0 || analysis.tempWrittenBlocks !== 0) {
      throw new Error(`Temporary blocks are non-zero: ${analysis.tempReadBlocks}/${analysis.tempWrittenBlocks}.`);
    }
    if (analysis.workersLaunched !== 0 || analysis.workersPlanned !== 0) {
      throw new Error(`Workers are non-zero: ${analysis.workersPlanned}/${analysis.workersLaunched}.`);
    }
    if (analysis.jit !== null) throw new Error('JIT was present in the plan.');
    const targetJoin = targetSummary(explained.plan, state);
    const result: CellResult = {
      volume,
      replicate,
      statisticsState: state,
      orderIndex,
      startedAt,
      completedAt: new Date().toISOString(),
      timing: {
        firstExecutionMs: Number(firstExecutionMs.toFixed(3)),
        excludedWarmupsMs: excludedWarmupsMs.map((value) => Number(value.toFixed(3))),
        observationsMs: observationsMs.map((value) => Number(value.toFixed(3))),
        medianMs: Number(median(observationsMs).toFixed(3)),
        maxRelativeSpread: Number(relativeSpread(observationsMs).toFixed(6)),
      },
      workload: {
        facts: Number(factCount.count),
        bindings: bindings.length,
        resolvedFacts: 11,
        resolvedPeriods: 101,
        canonicalOutputSha256: sha256(outputs[0]!),
        compiledSqlSha256: explained.workload.compiledSqlSha256,
        canonicalParametersSha256: explained.workload.canonicalParametersSha256,
      },
      statisticsManifest,
      plan: {
        fingerprint: structuralFingerprint(explained.plan),
        planningTimeMs: explained.plan['Planning Time'] ?? null,
        explainExecutionTimeMs: explained.plan['Execution Time'] ?? null,
        sharedBlocks: analysis.sharedBlocks,
        tempReadBlocks: analysis.tempReadBlocks,
        tempWrittenBlocks: analysis.tempWrittenBlocks,
        workersPlanned: analysis.workersPlanned,
        workersLaunched: analysis.workersLaunched,
        jit: analysis.jit,
        normalCoordinateRows: numeric(normalCoordinates, 'Actual Rows'),
        coarseCoordinateRows: numeric(coarseCoordinates, 'Actual Rows'),
        factPartitionLoops: analysis.factPartitionLoops,
        targetJoin,
      },
      rawPlan: explained.plan,
    };
    mkdirSync(path.dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify({
      kind: 'f31-cell',
      volume,
      replicate,
      statisticsState: state,
      orderIndex,
      outputPath,
      medianMs: result.timing.medianMs,
      maxRelativeSpread: result.timing.maxRelativeSpread,
      compiledSqlSha256: result.workload.compiledSqlSha256,
      canonicalParametersSha256: result.workload.canonicalParametersSha256,
      planFingerprint: result.plan.fingerprint,
      targetJoin: result.plan.targetJoin,
    }));
    return result;
  } finally {
    await testDatabase.cleanup();
  }
}

function firstStructuralDivergence(
  unanalysed: ExplainPlan,
  analysed: ExplainPlan,
): { readonly path: string; readonly unanalysed: unknown; readonly analysed: unknown } {
  const left = allNodes(unanalysed.Plan);
  const right = allNodes(analysed.Plan);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftShape = left[index] === undefined ? undefined : structuralFields(left[index]!.node);
    const rightShape = right[index] === undefined ? undefined : structuralFields(right[index]!.node);
    if (JSON.stringify(leftShape) !== JSON.stringify(rightShape)) {
      return {
        path: left[index]?.path ?? right[index]?.path ?? '<missing>',
        unanalysed: leftShape,
        analysed: rightShape,
      };
    }
  }
  throw new Error('Unanalysed and analysed plans have no structural divergence.');
}

function assertVolume(
  volume: Volume,
  cells: readonly CellResult[],
): { readonly volume: Volume; readonly unanalysed: readonly number[]; readonly analysed: readonly number[]; readonly U: number; readonly A: number; readonly symmetricRatio: number; readonly signedGap: number; readonly maxMinSpread: number; readonly firstDivergence: ReturnType<typeof firstStructuralDivergence> } {
  const unanalysed = cells.filter((cell) => cell.statisticsState === 'unanalysed');
  const analysed = cells.filter((cell) => cell.statisticsState === 'analysed');
  if (unanalysed.length !== 3 || analysed.length !== 3) throw new Error(`Volume ${volume} does not have three cells per statistics state.`);
  const fingerprintsByState: Record<StatisticsState, Set<string>> = {
    unanalysed: new Set(unanalysed.map((cell) => cell.plan.fingerprint)),
    analysed: new Set(analysed.map((cell) => cell.plan.fingerprint)),
  };
  for (const state of ['unanalysed', 'analysed'] as const) {
    if (fingerprintsByState[state].size !== 1) {
      throw new Error(`Volume ${volume} ${state} fingerprint set has ${fingerprintsByState[state].size} values.`);
    }
  }
  const unanalysedMedians = unanalysed.map((cell) => cell.timing.medianMs);
  const analysedMedians = analysed.map((cell) => cell.timing.medianMs);
  const allMedians = [...unanalysedMedians, ...analysedMedians];
  const maxMinSpread = Math.max(...allMedians) / Math.min(...allMedians);
  if (Math.max(...unanalysedMedians) / Math.min(...unanalysedMedians) > 1.15) throw new Error(`Volume ${volume} unanalysed spread exceeds 1.15.`);
  if (Math.max(...analysedMedians) / Math.min(...analysedMedians) > 1.15) throw new Error(`Volume ${volume} analysed spread exceeds 1.15.`);
  const firstDivergence = firstStructuralDivergence(
    unanalysed[0]!.rawPlan,
    analysed[0]!.rawPlan,
  );
  if (firstDivergence.path !== 'Plan.Plans[8].Plans[1]') {
    throw new Error(`Volume ${volume} first divergence changed: ${firstDivergence.path}.`);
  }
  return {
    volume,
    unanalysed: unanalysedMedians,
    analysed: analysedMedians,
    U: Number(median(unanalysedMedians).toFixed(3)),
    A: Number(median(analysedMedians).toFixed(3)),
    symmetricRatio: Number((Math.max(median(unanalysedMedians), median(analysedMedians)) / Math.min(median(unanalysedMedians), median(analysedMedians))).toFixed(6)),
    signedGap: Number((median(unanalysedMedians) - median(analysedMedians)).toFixed(3)),
    maxMinSpread: Number(maxMinSpread.toFixed(6)),
    firstDivergence,
  };
}

async function main(): Promise<void> {
  const outputDirectory = path.resolve(process.env.F31_OUTPUT_DIR ?? path.resolve(__dirname, '../../../../founder docs/F31-plans'));
  const requestedCase = process.env.F31_CASE;
  const allSummaries: ReturnType<typeof assertVolume>[] = [];
  for (const { volume, extraFacts } of VOLUMES) {
    const volumeCells: CellResult[] = [];
    for (let replicate = 1; replicate <= REPLICATE_ORDERS.length; replicate += 1) {
      const order = REPLICATE_ORDERS[replicate - 1]!;
      for (const [orderIndex, state] of order.entries()) {
        const caseName = `${volume}:r${replicate}:${state}`;
        if (requestedCase !== undefined && requestedCase !== caseName) continue;
        const outputPath = path.join(outputDirectory, `candidate-${volume}-r${replicate}-${state}.json`);
        volumeCells.push(await measureCell(volume, extraFacts, replicate, state, orderIndex, outputPath));
      }
    }
    if (requestedCase === undefined) {
      const summary = assertVolume(volume, volumeCells);
      allSummaries.push(summary);
      console.log(JSON.stringify({ kind: 'f31-volume', ...summary }));
    }
  }
  if (requestedCase === undefined) {
    const persists = allSummaries.length === 3
      && allSummaries.every((summary) => summary.symmetricRatio > 1.25 && summary.signedGap > 0)
      && allSummaries.every((summary) => Math.min(...summary.unanalysed) > Math.max(...summary.analysed));
    const disappears = allSummaries.length === 3 && allSummaries.every((summary) => summary.symmetricRatio <= 1.25);
    const verdict = persists ? 'PERSISTS' : disappears ? 'DISAPPEARS' : 'INCONCLUSIVE';
    console.log(JSON.stringify({ kind: 'f31-verdict', verdict, summaries: allSummaries }));
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
