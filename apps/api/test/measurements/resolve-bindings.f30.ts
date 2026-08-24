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

type Variant = 'main' | 'candidate';
type Volume = 159 | 359 | 1159;

const variant = process.env.F30_VARIANT as Variant | undefined;
const volume = Number(process.env.F30_VOLUME) as Volume;
const outputPath = process.env.F30_OUTPUT;

if (variant !== 'main' && variant !== 'candidate') {
  throw new Error(`F30_VARIANT is invalid: ${process.env.F30_VARIANT ?? '<missing>'}`);
}
if (![159, 359, 1159].includes(volume)) {
  throw new Error(`F30_VOLUME is invalid: ${process.env.F30_VOLUME ?? '<missing>'}`);
}
if (!outputPath) throw new Error('F30_OUTPUT is required.');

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
    code: `F30_NOISE_${String(index + 1).padStart(2, '0')}`,
    name: `F30 measurement noise ${index + 1}`,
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
      component_key: `f30-noise-${index}`,
      value_num: String(index + 1),
      currency_code: 'VND',
      valid_from: new Date('2026-03-01T00:00:00.000Z'),
      is_void: false,
      created_by: 'f30-coordinate-measurement',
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

function planAnalysis(plan: ExplainPlan) {
  const nodes = allNodes(plan.Plan);
  const factPartitionNodes = nodes
    .filter((node) => (node['Relation Name'] ?? '').startsWith('fact_value_'))
    .map((node) => ({
      relation: node['Relation Name'] as string,
      nodeType: node['Node Type'] ?? 'unknown',
      indexName: node['Index Name'] ?? null,
      actualLoops: node['Actual Loops'] ?? 0,
      actualRows: node['Actual Rows'] ?? 0,
    }));
  const workersPlanned = nodes.reduce((sum, node) => sum + Number(node['Workers Planned'] ?? 0), 0);
  const workersLaunched = nodes.reduce((sum, node) => sum + Number(node['Workers Launched'] ?? 0), 0);
  return {
    sharedHitBlocks: Number(plan.Plan['Shared Hit Blocks'] ?? 0),
    sharedReadBlocks: Number(plan.Plan['Shared Read Blocks'] ?? 0),
    sharedBlocks: Number(plan.Plan['Shared Hit Blocks'] ?? 0) + Number(plan.Plan['Shared Read Blocks'] ?? 0),
    tempReadBlocks: Number(plan.Plan['Temp Read Blocks'] ?? 0),
    tempWrittenBlocks: Number(plan.Plan['Temp Written Blocks'] ?? 0),
    workers: {
      aggregation: 'sum of Workers Planned/Launched over every plan node',
      planned: workersPlanned,
      launched: workersLaunched,
    },
    jit: plan.JIT ?? null,
    planningTimeMs: plan['Planning Time'] ?? null,
    explainExecutionTimeMs: plan['Execution Time'] ?? null,
    factPartitionLoops: factPartitionNodes.reduce((sum, node) => sum + node.actualLoops, 0),
    factPartitionRowsTimesLoops: factPartitionNodes.reduce(
      (sum, node) => sum + node.actualRows * node.actualLoops,
      0,
    ),
    factPartitionNodes,
  };
}

async function main(): Promise<void> {
  const resolvedOutputPath = outputPath;
  if (!resolvedOutputPath) throw new Error('F30_OUTPUT is required.');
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
    const measureState = async () => {
      const firstExecutionMs = await execute();
      const excludedWarmupsMs = [await execute(), await execute()];
      const observationsMs = [await execute(), await execute(), await execute()];
      const manifest = await captureDatabaseMeasurementManifest(database);
      const explained = await explainResolution(database, bindings);
      return {
        firstExecutionMs: Number(firstExecutionMs.toFixed(3)),
        excludedWarmupsMs: excludedWarmupsMs.map((value) => Number(value.toFixed(3))),
        observationsMs: observationsMs.map((value) => Number(value.toFixed(3))),
        medianMs: Number(median(observationsMs).toFixed(3)),
        maxRelativeSpread: Number(spread(observationsMs).toFixed(6)),
        manifest,
        workload: explained.workload,
        analysis: planAnalysis(explained.plan),
        rawPlan: explained.plan,
      };
    };

    const edgeUnanalysed = await measureState();
    await sql.raw('ANALYZE entity_edge').execute(database);
    const edgeAnalysed = await measureState();

    if (new Set(outputs).size !== 1) {
      throw new Error('Repository outputs differed across states, warm-ups, or recorded observations.');
    }
    const artifact = {
      schemaVersion: 1,
      capture: {
        variant,
        volume,
        node: process.version,
        databaseTopology: 'one fresh private database for this variant and volume',
        protocol: 'five-table ANALYZE; first execution; two excluded warm-ups; three observations; ANALYZE entity_edge once; repeat',
      },
      workload: {
        facts: Number(factCount.count),
        bindings: bindings.length,
        resolvedFacts: 11,
        resolvedPeriods: 101,
        canonicalOutputSha256: sha256(outputs[0]!),
        crossStateOutputEqual: new Set(outputs).size === 1,
      },
      states: { edgeUnanalysed, edgeAnalysed },
    };

    mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
    writeFileSync(resolvedOutputPath, `${JSON.stringify(artifact, null, 2)}\n`);
    console.log(JSON.stringify({
      kind: 'f30-cell',
      variant,
      volume,
      outputPath: resolvedOutputPath,
      timing: {
        edgeUnanalysed: {
          firstExecutionMs: edgeUnanalysed.firstExecutionMs,
          observationsMs: edgeUnanalysed.observationsMs,
          medianMs: edgeUnanalysed.medianMs,
          maxRelativeSpread: edgeUnanalysed.maxRelativeSpread,
        },
        edgeAnalysed: {
          firstExecutionMs: edgeAnalysed.firstExecutionMs,
          observationsMs: edgeAnalysed.observationsMs,
          medianMs: edgeAnalysed.medianMs,
          maxRelativeSpread: edgeAnalysed.maxRelativeSpread,
        },
      },
      blocks: {
        edgeUnanalysed: edgeUnanalysed.analysis.sharedBlocks,
        edgeAnalysed: edgeAnalysed.analysis.sharedBlocks,
      },
      workers: {
        edgeUnanalysed: edgeUnanalysed.analysis.workers,
        edgeAnalysed: edgeAnalysed.analysis.workers,
      },
    }));
  } finally {
    await testDatabase.cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
