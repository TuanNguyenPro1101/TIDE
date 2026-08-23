import { performance } from 'node:perf_hooks';

import { CompiledQuery, sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { createTestDatabase } from '../support/test-database';

/**
 * F27 measurement only. This file is intentionally not imported by Vitest's
 * default suite: each case creates a seeded database, runs a real plan, and
 * the 1,159-row pre-change control is expected to spend the full statement
 * timeout. Run it directly with `pnpm exec tsx`.
 */

type ExplainNode = {
  readonly 'Node Type'?: string;
  readonly 'Actual Rows'?: number;
  readonly 'Actual Loops'?: number;
  readonly 'Relation Name'?: string;
  readonly 'Index Name'?: string;
  readonly 'Index Cond'?: string;
  readonly Filter?: string;
  readonly 'Join Filter'?: string;
  readonly 'Parent Relationship'?: string;
  readonly 'Subplan Name'?: string;
  readonly 'CTE Name'?: string;
  readonly Plans?: readonly ExplainNode[];
  readonly [key: string]: unknown;
};

type ExplainPlan = {
  readonly Plan: ExplainNode;
  readonly 'Execution Time'?: number;
};

type Volume = {
  readonly name: string;
  readonly extraFacts: number;
};

const VOLUMES: readonly Volume[] = [
  { name: 'seed-159', extraFacts: 0 },
  { name: 'noise-359', extraFacts: 200 },
  { name: 'noise-1159', extraFacts: 1_000 },
];

const FACT_PARTITIONS = [
  'fact_value_2025',
  'fact_value_2026',
  'fact_value_2027',
  'fact_value_2028',
  'fact_value_default',
] as const;

const NOISE_INDICATOR_COUNT = 50;
const NOISE_PERIOD_COUNT = 12;
const NOISE_ENTITIES = [SEED_IDS.parent, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC] as const;

function assertPlanValue(value: unknown): ExplainPlan {
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
    return value[0] as ExplainPlan;
  }
  if (typeof value === 'string') return assertPlanValue(JSON.parse(value) as unknown);
  throw new Error('EXPLAIN did not return a JSON plan.');
}

function allNodes(root: ExplainNode): readonly ExplainNode[] {
  const nodes: ExplainNode[] = [];
  const visit = (node: ExplainNode): void => {
    nodes.push(node);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(root);
  return nodes;
}

function planNodeSummary(root: ExplainNode): readonly Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  const visit = (node: ExplainNode, depth: number): void => {
    if ((node['Actual Loops'] ?? 0) > 0 || (node['Actual Rows'] ?? 0) > 0) {
      result.push({
        depth,
        nodeType: node['Node Type'],
        relation: node['Relation Name'],
        cte: node['CTE Name'],
        subplan: node['Subplan Name'],
        loops: node['Actual Loops'],
        rows: node['Actual Rows'],
        index: node['Index Name'],
        indexCond: node['Index Cond'],
        filter: node.Filter,
        joinFilter: node['Join Filter'],
      });
    }
    for (const child of node.Plans ?? []) visit(child, depth + 1);
  };
  visit(root, 0);
  return result;
}

function partitionMetrics(plan: ExplainPlan): {
  readonly factPartitionLoops: number;
  readonly factPartitionProbes: number;
  readonly factPartitions: readonly {
    readonly relation: string;
    readonly loops: number;
    readonly rows: number;
    readonly nodeTypes: readonly string[];
  }[];
  readonly factPartitionNodes: readonly {
    readonly relation: string;
    readonly nodeType: string;
    readonly indexName?: string;
    readonly loops: number;
    readonly rows: number;
    readonly indexCond?: string;
    readonly filter?: string;
  }[];
  readonly candidateFactPartitionNodes: readonly {
    readonly relation: string;
    readonly nodeType: string;
    readonly loops: number;
    readonly rows: number;
    readonly indexCond?: string;
    readonly filter?: string;
  }[];
  readonly rowsReturned: number;
} {
  const nodes = allNodes(plan.Plan);
  const candidateNodes = nodes.filter((node) => [node['Index Cond'], node.Filter, node['Join Filter']]
    .some((condition) => typeof condition === 'string' && condition.includes('fiscal_year')));
  const factPartitionNodes = nodes
    .filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'))
    .map((node) => ({
      relation: node['Relation Name'] as string,
      nodeType: node['Node Type'] ?? 'unknown',
      ...(node['Index Name'] === undefined ? {} : { indexName: node['Index Name'] }),
      loops: node['Actual Loops'] ?? 0,
      rows: node['Actual Rows'] ?? 0,
      ...(node['Index Cond'] === undefined ? {} : { indexCond: node['Index Cond'] }),
      ...(node.Filter === undefined ? {} : { filter: node.Filter }),
    }));
  const scans = new Map<string, { loops: number; rows: number; nodeTypes: Set<string> }>();
  for (const node of candidateNodes) {
    const relation = node['Relation Name'];
    if (typeof relation !== 'string' || !relation.startsWith('fact_value_')) continue;
    const current = scans.get(relation) ?? { loops: 0, rows: 0, nodeTypes: new Set<string>() };
    current.loops = Math.max(current.loops, node['Actual Loops'] ?? 0);
    current.rows = Math.max(current.rows, node['Actual Rows'] ?? 0);
    if (node['Node Type']) current.nodeTypes.add([
      node['Node Type'],
      node['Index Name'],
      node['Parent Relationship'],
      node['Subplan Name'],
      node['CTE Name'],
    ].filter((part): part is string => Boolean(part)).join(':'));
    scans.set(relation, current);
  }
  const factPartitions = FACT_PARTITIONS.map((relation) => ({
    relation,
    loops: scans.get(relation)?.loops ?? 0,
    rows: scans.get(relation)?.rows ?? 0,
    nodeTypes: [...(scans.get(relation)?.nodeTypes ?? [])].sort(),
  }));
  const candidateFactPartitionNodes = candidateNodes
    .filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'))
    .map((node) => ({
      relation: node['Relation Name'] as string,
      nodeType: node['Node Type'] ?? 'unknown',
      loops: node['Actual Loops'] ?? 0,
      rows: node['Actual Rows'] ?? 0,
      ...(node['Index Cond'] === undefined ? {} : { indexCond: node['Index Cond'] }),
      ...(node.Filter === undefined ? {} : { filter: node.Filter }),
    }));
  return {
    factPartitionLoops: Math.max(...factPartitions.map((partition) => partition.loops), 0),
    factPartitionProbes: factPartitions.reduce((sum, partition) => sum + partition.loops, 0),
    factPartitions,
    factPartitionNodes,
    candidateFactPartitionNodes,
    rowsReturned: plan.Plan['Actual Rows'] ?? 0,
  };
}

function noiseIndicatorId(index: number): string {
  return `00000000-0000-4000-8000-${(0x0f1000 + index).toString(16).padStart(12, '0')}`;
}

function noiseFactId(index: number): string {
  return `00000000-0000-4000-8000-${(0x0f2000 + index).toString(16).padStart(12, '0')}`;
}

async function insertNoise(database: TideDatabase, extraFacts: number): Promise<void> {
  const indicators = Array.from({ length: NOISE_INDICATOR_COUNT }, (_, index) => ({
    indicator_id: noiseIndicatorId(index),
    tenant_id: SEED_IDS.tenant,
    code: `F27_NOISE_${String(index + 1).padStart(2, '0')}`,
    name: `F27 measurement noise ${index + 1}`,
    parent_id: null,
    agg_method: 'SUM',
    input_mode: 'INPUT_ONLY',
    value_type: 'MONEY',
    unit: 'VND',
    sign_convention: 'NATURAL',
  }));
  await database.insertInto('indicator').values(indicators).execute();
  if (extraFacts === 0) return;

  // A stride coprime to 4 * 12 * 50 spreads every volume over all four
  // entities, twelve months, and the unused indicator set rather than piling
  // all noise onto one coordinate (the pathological first probe did that).
  const coordinateCount = NOISE_ENTITIES.length * NOISE_PERIOD_COUNT * NOISE_INDICATOR_COUNT;
  const facts = Array.from({ length: extraFacts }, (_, index) => {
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
      source_type: 'INPUT',
      component_key: `f27-noise-${index}`,
      value_num: String(index + 1),
      currency_code: 'VND',
      valid_from: new Date('2026-03-01T00:00:00.000Z'),
      is_void: false,
      created_by: 'f27-volume-measurement',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    };
  });
  await database.insertInto('fact_value').values(facts).execute();
}

async function explainResolution(
  database: TideDatabase,
  bindings: Awaited<ReturnType<PostgresBindingRepository['getBindings']>>,
): Promise<{
  readonly resolveMs: number;
  readonly plan: ExplainPlan;
}> {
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
  await repository.resolveBindings({
    tenantId: SEED_IDS.tenant,
    entityId: SEED_IDS.parent,
    periodId: SEED_IDS.months[0],
    bindings,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: new Date('2026-12-31T23:59:59.000Z'),
  });
  const resolveMs = performance.now() - started;
  if (!compiled) throw new Error('The resolution query was not captured.');
  const explainResult = await plannedDatabase.executeQuery<{ readonly 'QUERY PLAN': unknown }>(
    CompiledQuery.raw(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${compiled.sql}`,
      [...compiled.parameters],
    ),
  );
  return {
    resolveMs,
    plan: assertPlanValue(explainResult.rows[0]?.['QUERY PLAN']),
  };
}

async function measure(volume: Volume): Promise<void> {
  const testDatabase = await createTestDatabase();
  try {
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    await insertNoise(database, volume.extraFacts);
    const statistics = process.env.F27_ANALYZE === '1' ? 'analysed' as const : 'unanalysed' as const;
    if (statistics === 'analysed') {
      for (const table of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) {
        await sql.raw(`ANALYZE ${table}`).execute(database);
      }
    }
    const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const bindings = await repository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    const counts = await database.selectFrom('fact_value')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('tenant_id', '=', SEED_IDS.tenant)
      .executeTakeFirstOrThrow();
    const result = await explainResolution(database, bindings);
    const metrics = partitionMetrics(result.plan);
    console.log(JSON.stringify({
      kind: 'f27-volume-measurement',
      volume: volume.name,
      statistics,
      entities: NOISE_ENTITIES.length,
      periods: NOISE_PERIOD_COUNT,
      noiseIndicators: NOISE_INDICATOR_COUNT,
      facts: Number(counts.count),
      bindings: bindings.length,
      resolveMs: Number(result.resolveMs.toFixed(3)),
      planExecutionMs: result.plan['Execution Time'] ?? 0,
      ...metrics,
    }));
    if (process.env.F27_DEBUG_PLAN === '1') {
      console.log(JSON.stringify({ kind: 'f27-plan-nodes', volume: volume.name, nodes: planNodeSummary(result.plan.Plan) }));
    }
  } finally {
    await testDatabase.cleanup();
  }
}

async function main(): Promise<void> {
  const requested = process.env.F27_VOLUME === undefined
    ? VOLUMES
    : VOLUMES.filter((volume) => volume.name === process.env.F27_VOLUME);
  if (requested.length === 0) throw new Error(`Unknown F27_VOLUME: ${process.env.F27_VOLUME}`);
  console.log(JSON.stringify({
    instrument: 'F27 resolveBindings volume measurement',
    node: process.version,
    volumes: requested.map((volume) => volume.name),
    database: 'private PostgreSQL database created by test-database.ts; Compose postgres service',
    statementTimeoutMs: 30_000,
  }));
  for (const volume of requested) await measure(volume);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
