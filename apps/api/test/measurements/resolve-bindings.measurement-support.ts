import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { CompiledQuery, sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { PostgresBindingRepository } from '../../src/data/binding.repository';
import type { BindingRecord } from '../../src/binding/types';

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
  readonly 'Planning Time'?: number;
  readonly 'Execution Time'?: number;
  readonly JIT?: unknown;
  readonly Settings?: Readonly<Record<string, string>>;
  readonly [key: string]: unknown;
};

export type ResolveBindingsInput = Parameters<PostgresBindingRepository['resolveBindings']>[0];

export const FACT_PARTITIONS = [
  'fact_value_2025',
  'fact_value_2026',
  'fact_value_2027',
  'fact_value_2028',
  'fact_value_default',
] as const;

export const STATISTIC_RELATIONS = [
  'tenant',
  'entity',
  'period',
  'indicator',
  'cell_binding',
  'fact_value',
  'entity_edge',
  ...FACT_PARTITIONS,
] as const;

const PLANNER_SETTINGS = [
  'jit',
  'jit_above_cost',
  'work_mem',
  'effective_cache_size',
  'random_page_cost',
  'seq_page_cost',
  'effective_io_concurrency',
  'join_collapse_limit',
  'from_collapse_limit',
  'geqo',
  'geqo_threshold',
  'plan_cache_mode',
  'max_parallel_workers_per_gather',
  'recursive_worktable_factor',
] as const;

type RelationStatistics = {
  readonly relation: string;
  readonly lastAnalyze: Date | null;
  readonly lastAutoanalyze: Date | null;
  readonly pgStatsRows: number;
  readonly reltuples: number;
  readonly relpages: number;
};

export type DatabaseMeasurementManifest = {
  readonly serverVersion: string;
  readonly plannerSettings: readonly {
    readonly name: string;
    readonly setting: string;
    readonly unit: string | null;
    readonly source: string;
  }[];
  readonly relationStatistics: readonly RelationStatistics[];
  readonly entityEdgeColumnStatistics: readonly Record<string, unknown>[];
  readonly factCounts: {
    readonly total: number;
    readonly byPartition: readonly { readonly relation: string; readonly count: number }[];
  };
};

export function canonicalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalise);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => [key, canonicalise(child)]));
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalise(value));
}

export function canonicalSha256(value: unknown): string {
  return sha256(canonicalJson(value));
}

export function canonicalResolution(result: {
  readonly facts: readonly unknown[];
  readonly periods: readonly unknown[];
}, bindingAliases?: ReadonlyMap<string, string>): string {
  const normaliseBindingIds = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normaliseBindingIds);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [
      key,
      key === 'bindingId' && typeof child === 'string' && bindingAliases?.has(child)
        ? bindingAliases.get(child)
        : normaliseBindingIds(child),
    ]));
  };
  return JSON.stringify({
    facts: result.facts.map(normaliseBindingIds)
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    periods: result.periods.map(normaliseBindingIds)
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  });
}

export function resolverBindingPayload(bindings: readonly BindingRecord[]): readonly Record<string, unknown>[] {
  return bindings.map((binding) => ({
    binding_id: binding.bindingId,
    tenant_id: binding.tenantId,
    indicator_id: binding.indicatorId,
    dim_tuple_id: binding.dimTupleId,
    period_offset: binding.periodOffset,
    entity_scope: binding.entityScope,
    source_type: binding.sourceType,
    component_key: binding.componentKey,
    currency_code: binding.currencyCode,
  })).sort((left, right) => String(left.binding_id).localeCompare(String(right.binding_id)));
}

function stableBindingPayloadKey(payload: Record<string, unknown>): string {
  const { binding_id: _bindingId, ...stableFields } = payload;
  return canonicalJson(stableFields);
}

export function canonicalResolverBindingPayload(
  bindings: readonly BindingRecord[],
): readonly Record<string, unknown>[] {
  return resolverBindingPayload(bindings)
    .slice()
    .sort((left, right) => {
      const stableComparison = stableBindingPayloadKey(left).localeCompare(stableBindingPayloadKey(right));
      return stableComparison !== 0
        ? stableComparison
        : String(left.binding_id).localeCompare(String(right.binding_id));
    })
    .map((payload, index) => ({ ...payload, binding_id: `binding-${index + 1}` }));
}

export function canonicalBindingIdAliases(bindings: readonly BindingRecord[]): ReadonlyMap<string, string> {
  const payload = resolverBindingPayload(bindings)
    .slice()
    .sort((left, right) => {
      const stableComparison = stableBindingPayloadKey(left).localeCompare(stableBindingPayloadKey(right));
      return stableComparison !== 0
        ? stableComparison
        : String(left.binding_id).localeCompare(String(right.binding_id));
    });
  return new Map(payload.map((value, index) => [String(value.binding_id), `binding-${index + 1}`]));
}

export function normaliseStructuralString(value: string): string {
  return value
    .replace(/'[0-9a-f]{8}-[0-9a-f-]{27}'::uuid/g, '<uuid>::uuid')
    .replace(/'\d{4}-\d{2}-\d{2}[^']*'/g, '<date>');
}

export const STRUCTURAL_FIELDS = [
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

/** The F31 artifact contract. Keep this algorithm byte-for-byte stable. */
export function structuralFieldsV1(node: ExplainNode): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const field of STRUCTURAL_FIELDS) {
    const value = node[field];
    if (value === undefined) continue;
    fields[field] = typeof value === 'string' ? normaliseStructuralString(value) : value;
  }
  return fields;
}

function structuralNodeV1(node: ExplainNode): unknown {
  return {
    fields: structuralFieldsV1(node),
    children: (node.Plans ?? []).map((child) => structuralNodeV1(child)),
  };
}

export function structuralFingerprintV1(root: ExplainNode): string {
  return sha256(JSON.stringify(structuralNodeV1(root)));
}

function normaliseStructuralStringV2(value: string): string {
  return value
    .replace(/'[0-9a-f]{8}-[0-9a-f-]{27}'::uuid/gi, '<uuid>::uuid')
    .replace(/'\d{4}-\d{2}-\d{2}[^']*'/g, '<date>')
    .replace(/'(?:''|[^'])*'/g, '<string>')
    .replace(/(?<![A-Za-z_])[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?![A-Za-z_])/g, '<number>');
}

function normaliseStructuralValueV2(value: unknown): unknown {
  if (typeof value === 'string') return normaliseStructuralStringV2(value);
  if (Array.isArray(value)) return value.map(normaliseStructuralValueV2);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [
      key,
      normaliseStructuralValueV2(child),
    ]));
  }
  return value;
}

/** F34's structural contract: V1's retained fields, with nested literals normalized. */
export function structuralFieldsV2(node: ExplainNode): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const field of STRUCTURAL_FIELDS) {
    const value = node[field];
    if (value === undefined) continue;
    fields[field] = typeof value === 'string'
      ? normaliseStructuralString(value)
      : normaliseStructuralValueV2(value);
  }
  return fields;
}

function structuralNodeV2(node: ExplainNode): unknown {
  return {
    fields: structuralFieldsV2(node),
    children: (node.Plans ?? []).map((child) => structuralNodeV2(child)),
  };
}

export function structuralFingerprintV2(root: ExplainNode): string {
  return sha256(JSON.stringify(structuralNodeV2(root)));
}

export async function captureDatabaseMeasurementManifest(
  database: TideDatabase,
): Promise<DatabaseMeasurementManifest> {
  const settings = await sql<{
    readonly name: string;
    readonly setting: string;
    readonly unit: string | null;
    readonly source: string;
  }>`
    SELECT name, setting, unit, source
    FROM pg_settings
    WHERE name = ANY(${sql.val([...PLANNER_SETTINGS])}::text[])
    ORDER BY name
  `.execute(database);
  const statistics = await sql<{
    readonly relation: string;
    readonly last_analyze: Date | null;
    readonly last_autoanalyze: Date | null;
    readonly pg_stats_rows: string | number;
    readonly reltuples: string | number;
    readonly relpages: string | number;
  }>`
    SELECT c.relname AS relation,
           s.last_analyze,
           s.last_autoanalyze,
           (SELECT count(*) FROM pg_stats ps
            WHERE ps.schemaname = n.nspname AND ps.tablename = c.relname) AS pg_stats_rows,
           c.reltuples,
           c.relpages
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = ANY(${sql.val([...STATISTIC_RELATIONS])}::text[])
    ORDER BY c.relname
  `.execute(database);
  const entityEdgeColumnStatistics = await sql<Record<string, unknown>>`
    SELECT attname, null_frac, n_distinct,
           most_common_vals::text AS most_common_vals,
           most_common_freqs::text AS most_common_freqs,
           histogram_bounds::text AS histogram_bounds,
           correlation
    FROM pg_stats
    WHERE schemaname = 'public' AND tablename = 'entity_edge'
    ORDER BY attname
  `.execute(database);
  const version = await sql<{ readonly version: string }>`SELECT version() AS version`.execute(database);
  const factCounts = await sql<{ readonly relation: string; readonly count: string | number }>`
    SELECT tableoid::regclass::text AS relation, count(*) AS count
    FROM fact_value
    GROUP BY tableoid
    ORDER BY tableoid::regclass::text
  `.execute(database);
  const byPartition = FACT_PARTITIONS.map((relation) => ({
    relation,
    count: Number(factCounts.rows.find((row) => row.relation === relation)?.count ?? 0),
  }));
  return {
    serverVersion: version.rows[0]?.version ?? 'unknown',
    plannerSettings: settings.rows,
    relationStatistics: statistics.rows.map((row) => ({
      relation: row.relation,
      lastAnalyze: row.last_analyze,
      lastAutoanalyze: row.last_autoanalyze,
      pgStatsRows: Number(row.pg_stats_rows),
      reltuples: Number(row.reltuples),
      relpages: Number(row.relpages),
    })),
    entityEdgeColumnStatistics: entityEdgeColumnStatistics.rows,
    factCounts: {
      total: byPartition.reduce((sum, row) => sum + row.count, 0),
      byPartition,
    },
  };
}

function assertPlanValue(value: unknown): ExplainPlan {
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
    return value[0] as ExplainPlan;
  }
  if (typeof value === 'string') return assertPlanValue(JSON.parse(value) as unknown);
  throw new Error('EXPLAIN did not return a JSON plan.');
}

export function allPlanNodes(root: ExplainNode): readonly { readonly node: ExplainNode; readonly path: string }[] {
  const nodes: { node: ExplainNode; path: string }[] = [];
  const visit = (node: ExplainNode, nodePath: string): void => {
    nodes.push({ node, path: nodePath });
    for (const [index, child] of (node.Plans ?? []).entries()) {
      visit(child, `${nodePath}.Plans[${index}]`);
    }
  };
  visit(root, 'Plan');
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
  const nodes = allPlanNodes(plan.Plan).map(({ node }) => node);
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
  readonly compiledSql: string;
  readonly workload: {
    readonly bindings: number;
    readonly resolvedFacts: number;
    readonly resolvedPeriods: number;
    readonly resolvedRows: number;
    readonly compiledSqlSha256: string;
    readonly canonicalParametersSha256: string;
  };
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
  const resolution = await repository.resolveBindings({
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
      `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON) ${compiled.sql}`,
      [...compiled.parameters],
    ),
  );
  return {
    repositoryExecutionMs,
    compiledSql: compiled.sql,
    workload: {
      bindings: bindings.length,
      resolvedFacts: resolution.facts.length,
      resolvedPeriods: resolution.periods.length,
      resolvedRows: resolution.facts.length + resolution.periods.length,
      compiledSqlSha256: sha256(compiled.sql),
      canonicalParametersSha256: sha256(JSON.stringify(canonicalise(compiled.parameters))),
    },
    plan: assertPlanValue(explainResult.rows[0]?.['QUERY PLAN']),
  };
}

class ResolutionCompilationSentinel extends Error {
  constructor() {
    super('resolution compilation captured');
    this.name = 'ResolutionCompilationSentinel';
  }
}

/** Compile the resolver query and stop before PostgreSQL can execute it. */
export async function captureCompiledResolution(
  database: TideDatabase,
  input: ResolveBindingsInput,
): Promise<CompiledQuery<unknown>> {
  let compiled: CompiledQuery<unknown> | undefined;
  const capture: KyselyPlugin = {
    transformQuery({ node, queryId }) {
      compiled = database.getExecutor().compileQuery(node, queryId) as CompiledQuery<unknown>;
      throw new ResolutionCompilationSentinel();
    },
    async transformResult({ result }) {
      return result;
    },
  };
  const plannedDatabase = database.withPlugin(capture) as TideDatabase;
  const repository = PostgresBindingRepository.fromDatabase(plannedDatabase, input.tenantId);
  try {
    await repository.resolveBindings(input);
  } catch (error) {
    if (!(error instanceof ResolutionCompilationSentinel)) throw error;
  }
  if (!compiled) throw new Error('The resolution query was not captured before execution.');
  return compiled;
}

export async function explainCompiledResolution(
  database: TideDatabase,
  compiled: CompiledQuery<unknown>,
): Promise<ExplainPlan> {
  const explainResult = await database.executeQuery<{ readonly 'QUERY PLAN': unknown }>(
    CompiledQuery.raw(
      `EXPLAIN (VERBOSE, SETTINGS, FORMAT JSON) ${compiled.sql}`,
      [...compiled.parameters],
    ),
  );
  return assertPlanValue(explainResult.rows[0]?.['QUERY PLAN']);
}
