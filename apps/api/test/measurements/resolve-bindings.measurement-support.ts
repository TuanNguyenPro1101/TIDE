import { performance } from 'node:perf_hooks';

import { CompiledQuery, type KyselyPlugin } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { PostgresBindingRepository } from '../../src/data/binding.repository';

export type ExplainNode = {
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

export type ExplainPlan = {
  readonly Plan: ExplainNode;
  readonly 'Execution Time'?: number;
};

const FACT_PARTITIONS = [
  'fact_value_2025',
  'fact_value_2026',
  'fact_value_2027',
  'fact_value_2028',
  'fact_value_default',
] as const;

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

export function planNodeSummary(root: ExplainNode): readonly Record<string, unknown>[] {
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

export function partitionMetrics(plan: ExplainPlan): {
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

export async function explainResolution(
  database: TideDatabase,
  bindings: Awaited<ReturnType<PostgresBindingRepository['getBindings']>>,
): Promise<{
  readonly repositoryExecutionMs: number;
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
  const repositoryExecutionMs = performance.now() - started;
  if (!compiled) throw new Error('The resolution query was not captured.');
  const explainResult = await plannedDatabase.executeQuery<{ readonly 'QUERY PLAN': unknown }>(
    CompiledQuery.raw(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${compiled.sql}`,
      [...compiled.parameters],
    ),
  );
  return {
    repositoryExecutionMs,
    plan: assertPlanValue(explainResult.rows[0]?.['QUERY PLAN']),
  };
}
