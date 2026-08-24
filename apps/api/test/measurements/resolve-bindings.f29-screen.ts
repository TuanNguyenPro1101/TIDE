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
  partitionMetrics,
  type ExplainNode,
  type ExplainPlan,
} from './resolve-bindings.measurement-support';

type Variant = 'baseline' | 'entity-scope-not-materialized' | 'binding-period-not-materialized';
type Volume = 159 | 1159;

const variant = process.env.F29_VARIANT as Variant | undefined;
const volume = Number(process.env.F29_VOLUME) as Volume;
const outputPath = process.env.F29_OUTPUT;
const stepZeroCaptures = Number(process.env.F29_STEP_ZERO_CAPTURES ?? '1');

if (!variant || !['baseline', 'entity-scope-not-materialized', 'binding-period-not-materialized'].includes(variant)) {
  throw new Error(`F29_VARIANT is invalid: ${process.env.F29_VARIANT ?? '<missing>'}`);
}
if (volume !== 159 && volume !== 1159) throw new Error(`F29_VOLUME is invalid: ${process.env.F29_VOLUME ?? '<missing>'}`);
if (!outputPath) throw new Error('F29_OUTPUT is required.');
if (!Number.isInteger(stepZeroCaptures) || stepZeroCaptures < 1 || stepZeroCaptures > 3) {
  throw new Error(`F29_STEP_ZERO_CAPTURES is invalid: ${stepZeroCaptures}`);
}

const NOISE_INDICATOR_COUNT = 50;
const NOISE_PERIOD_COUNT = 12;
const NOISE_ENTITIES = [SEED_IDS.parent, SEED_IDS.unitA, SEED_IDS.unitB, SEED_IDS.unitC] as const;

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
    code: `F29_NOISE_${String(index + 1).padStart(2, '0')}`,
    name: `F29 measurement noise ${index + 1}`,
    parent_id: null,
    agg_method: 'SUM' as const,
    input_mode: 'INPUT_ONLY' as const,
    value_type: 'MONEY' as const,
    unit: 'VND',
    sign_convention: 'NATURAL' as const,
  }));
  await database.insertInto('indicator').values(indicators).execute();
  if (extraFacts === 0) return;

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
      source_type: 'INPUT' as const,
      component_key: `f29-noise-${index}`,
      value_num: String(index + 1),
      currency_code: 'VND',
      valid_from: new Date('2026-03-01T00:00:00.000Z'),
      is_void: false,
      created_by: 'f29-screen-measurement',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    };
  });
  await database.insertInto('fact_value').values(facts).execute();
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

function spread(values: readonly number[]): number {
  const centre = median(values);
  return Math.max(...values.map((value) => Math.abs(value - centre) / centre));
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

type NormalNode = {
  readonly nodeType: string | null;
  readonly joinType: string | null;
  readonly parentRelationship: string | null;
  readonly relationName: string | null;
  readonly alias: string | null;
  readonly indexName: string | null;
  readonly cteName: string | null;
  readonly children: readonly NormalNode[];
};

function normaliseNode(node: ExplainNode): NormalNode {
  return {
    nodeType: typeof node['Node Type'] === 'string' ? node['Node Type'] : null,
    joinType: typeof node['Join Type'] === 'string' ? node['Join Type'] : null,
    parentRelationship: typeof node['Parent Relationship'] === 'string' ? node['Parent Relationship'] : null,
    relationName: typeof node['Relation Name'] === 'string' ? node['Relation Name'] : null,
    alias: typeof node.Alias === 'string' ? node.Alias : null,
    indexName: typeof node['Index Name'] === 'string' ? node['Index Name'] : null,
    cteName: typeof node['CTE Name'] === 'string' ? node['CTE Name'] : null,
    children: (node.Plans ?? []).map(normaliseNode),
  };
}

function fingerprint(node: ExplainNode): string {
  return sha256(JSON.stringify(normaliseNode(node)));
}

function branchNode(plan: ExplainPlan, alias: 'candidates' | 'coarse'): ExplainNode {
  const matches = allNodes(plan.Plan).filter((node) => node.Alias === alias);
  if (matches.length !== 1) throw new Error(`Expected one ${alias} branch, found ${matches.length}.`);
  return matches[0]!;
}

function blocks(node: ExplainNode): Record<string, number> {
  return Object.fromEntries(Object.entries(node)
    .filter(([key, value]) => /Blocks$/.test(key) && typeof value === 'number')) as Record<string, number>;
}

function entityScopeEvidence(branch: ExplainNode) {
  const nodes = allNodes(branch).filter((node) => (
    node['CTE Name'] === 'entity_scope'
    || (typeof node.Alias === 'string' && /^es(?:_|$)/.test(node.Alias))
  ));
  return {
    nodeCount: nodes.length,
    nodes: nodes.map((node) => ({
      nodeType: node['Node Type'] ?? null,
      alias: node.Alias ?? null,
      cteName: node['CTE Name'] ?? null,
      actualRows: node['Actual Rows'] ?? 0,
      actualLoops: node['Actual Loops'] ?? 0,
      totalRowsEmitted: (node['Actual Rows'] ?? 0) * (node['Actual Loops'] ?? 0),
    })),
  };
}

function planAnalysis(plan: ExplainPlan) {
  const candidate = branchNode(plan, 'candidates');
  const coarse = branchNode(plan, 'coarse');
  const metrics = partitionMetrics(plan);
  const runtimeNodes = allNodes(plan.Plan);
  const candidateFactPartitionNodes = allNodes(candidate)
    .filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'))
    .map((node) => ({
      relation: node['Relation Name'] as string,
      nodeType: node['Node Type'] ?? 'unknown',
      indexName: node['Index Name'] ?? null,
      actualLoops: node['Actual Loops'] ?? 0,
      actualRows: node['Actual Rows'] ?? 0,
    }));
  return {
    fullFingerprint: fingerprint(plan.Plan),
    candidateFingerprint: fingerprint(candidate),
    coarseFingerprint: fingerprint(coarse),
    candidateFactPartitionProbes: candidateFactPartitionNodes
      .reduce((sum, node) => sum + node.actualLoops, 0),
    legacyFiscalYearLocatedProbes: metrics.factPartitionProbes,
    candidateFactPartitionNodes,
    candidateEntityScope: entityScopeEvidence(candidate),
    coarseEntityScope: entityScopeEvidence(coarse),
    rootBlocks: blocks(plan.Plan),
    candidateBlocks: blocks(candidate),
    coarseBlocks: blocks(coarse),
    sortAndHashRuntime: runtimeNodes
      .filter((node) => ['Sort', 'Incremental Sort', 'Hash'].includes(node['Node Type'] ?? ''))
      .map((node) => Object.fromEntries(Object.entries(node).filter(([key]) => (
        ['Node Type', 'Alias', 'Sort Method', 'Sort Space Used', 'Sort Space Type',
          'Peak Memory Usage', 'Hash Buckets', 'Hash Batches', 'Original Hash Batches'].includes(key)
      )))),
    expensiveNodesByRowsEmitted: runtimeNodes.map((node) => ({
      nodeType: node['Node Type'] ?? null,
      relation: node['Relation Name'] ?? null,
      alias: node.Alias ?? null,
      actualRows: node['Actual Rows'] ?? 0,
      actualLoops: node['Actual Loops'] ?? 0,
      totalRowsEmitted: (node['Actual Rows'] ?? 0) * (node['Actual Loops'] ?? 0),
    })).sort((left, right) => right.totalRowsEmitted - left.totalRowsEmitted).slice(0, 20),
    jit: plan.JIT ?? 'JIT absent',
    planningTimeMs: plan['Planning Time'] ?? null,
    explainExecutionTimeMs: plan['Execution Time'] ?? null,
  };
}

async function main(): Promise<void> {
  const resolvedOutputPath = outputPath;
  if (!resolvedOutputPath) throw new Error('F29_OUTPUT is required.');
  const testDatabase = await createTestDatabase();
  try {
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    await insertNoise(database, volume - 159);

    for (const table of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) {
      await sql.raw(`ANALYZE ${table}`).execute(database);
    }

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

    await execute();
    const unanalysedMs = [await execute(), await execute(), await execute()];
    const unanalysedManifest = await captureDatabaseMeasurementManifest(database);
    const unanalysedCapture = await explainResolution(database, bindings);

    await sql.raw('ANALYZE entity_edge').execute(database);
    await execute();
    const analysedMs = [await execute(), await execute(), await execute()];
    const analysedManifest = await captureDatabaseMeasurementManifest(database);
    const analysedCaptures = [];
    for (let capture = 0; capture < stepZeroCaptures; capture += 1) {
      analysedCaptures.push(await explainResolution(database, bindings));
    }

    if (new Set(outputs).size !== 1) throw new Error('Repository outputs differed across warm-ups or recorded observations.');
    const artifact = {
      schemaVersion: 1,
      capture: {
        variant,
        volume,
        node: process.version,
        databaseTopology: 'one fresh private database for this variant and volume',
        protocol: 'five-table ANALYZE; excluded warm-up; three unanalysed; ANALYZE entity_edge once; excluded warm-up; three analysed',
      },
      workload: {
        facts: Number(factCount.count),
        bindings: bindings.length,
        resolvedFacts: 11,
        resolvedPeriods: 101,
        canonicalOutputSha256: sha256(outputs[0]!),
        crossStateOutputEqual: new Set(outputs).size === 1,
      },
      timing: {
        unanalysedMs: unanalysedMs.map((value) => Number(value.toFixed(3))),
        analysedMs: analysedMs.map((value) => Number(value.toFixed(3))),
        unanalysedMedianMs: Number(median(unanalysedMs).toFixed(3)),
        analysedMedianMs: Number(median(analysedMs).toFixed(3)),
        analysedToUnanalysedRatio: Number((median(analysedMs) / median(unanalysedMs)).toFixed(6)),
        unanalysedMaxRelativeSpread: Number(spread(unanalysedMs).toFixed(6)),
        analysedMaxRelativeSpread: Number(spread(analysedMs).toFixed(6)),
        valid: spread(unanalysedMs) <= 0.2 && spread(analysedMs) <= 0.2,
      },
      states: {
        unanalysed: {
          manifest: unanalysedManifest,
          workload: unanalysedCapture.workload,
          analysis: planAnalysis(unanalysedCapture.plan),
          rawPlan: unanalysedCapture.plan,
        },
        analysed: analysedCaptures.map((capture) => ({
          manifest: analysedManifest,
          workload: capture.workload,
          analysis: planAnalysis(capture.plan),
          rawPlan: capture.plan,
        })),
      },
    };

    mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
    writeFileSync(resolvedOutputPath, `${JSON.stringify(artifact, null, 2)}\n`);
    console.log(JSON.stringify({
      kind: 'f29-screen-cell',
      outputPath: resolvedOutputPath,
      variant,
      volume,
      timing: artifact.timing,
      unanalysed: artifact.states.unanalysed.analysis,
      analysed: artifact.states.analysed.map((capture) => capture.analysis),
    }));
  } finally {
    await testDatabase.cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
