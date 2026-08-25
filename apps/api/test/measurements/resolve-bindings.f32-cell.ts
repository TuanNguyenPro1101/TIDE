import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
type StatisticsState = 'unanalysed' | 'analysed';
type Volume = 159 | 359 | 1159;

const variant = process.env.F32_VARIANT as Variant | undefined;
const state = process.env.F32_STATE as StatisticsState | undefined;
const volume = Number(process.env.F32_VOLUME) as Volume;
const replicate = Number(process.env.F32_REPLICATE);
const orderIndex = Number(process.env.F32_ORDER_INDEX);
const outputPath = process.env.F32_OUTPUT;
const expectedSourceSha256 = process.env.F32_EXPECTED_SOURCE_SHA256;
const expectedCompiledSqlSha256 = process.env.F32_EXPECTED_COMPILED_SQL_SHA256;

if (variant !== 'main' && variant !== 'candidate') throw new Error(`F32_VARIANT is invalid: ${process.env.F32_VARIANT ?? '<missing>'}`);
if (state !== 'unanalysed' && state !== 'analysed') throw new Error(`F32_STATE is invalid: ${process.env.F32_STATE ?? '<missing>'}`);
if (![159, 359, 1159].includes(volume)) throw new Error(`F32_VOLUME is invalid: ${process.env.F32_VOLUME ?? '<missing>'}`);
if (!Number.isInteger(replicate) || replicate < 1 || replicate > 3) throw new Error(`F32_REPLICATE is invalid: ${process.env.F32_REPLICATE ?? '<missing>'}`);
if (!Number.isInteger(orderIndex) || orderIndex < 0 || orderIndex > 3) throw new Error(`F32_ORDER_INDEX is invalid: ${process.env.F32_ORDER_INDEX ?? '<missing>'}`);
if (!outputPath) throw new Error('F32_OUTPUT is required.');
if (!expectedSourceSha256) throw new Error('F32_EXPECTED_SOURCE_SHA256 is required.');
if (!expectedCompiledSqlSha256) throw new Error('F32_EXPECTED_COMPILED_SQL_SHA256 is required.');

const VOLUMES: Readonly<Record<Volume, number>> = { 159: 0, 359: 200, 1159: 1000 };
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
    code: `F32_NOISE_${String(index + 1).padStart(2, '0')}`,
    name: `F32 measurement noise ${index + 1}`,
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
      component_key: `f32-noise-${index}`,
      value_num: String(index + 1),
      currency_code: 'VND',
      valid_from: new Date('2026-03-01T00:00:00.000Z'),
      is_void: false,
      created_by: 'f32-measurement',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    };
  })).execute();
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function canonicalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalise);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => [key, canonicalise(child)]));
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

function allNodes(root: ExplainNode): readonly ExplainNode[] {
  const nodes: ExplainNode[] = [];
  const visit = (node: ExplainNode): void => {
    nodes.push(node);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(root);
  return nodes;
}

function planSummary(plan: ExplainPlan): Record<string, unknown> {
  const nodes = allNodes(plan.Plan);
  const factNodes = nodes.filter((node) => String(node['Relation Name'] ?? '').startsWith('fact_value_'));
  return {
    rootActualRows: Number(plan.Plan['Actual Rows'] ?? 0),
    rootActualLoops: Number(plan.Plan['Actual Loops'] ?? 0),
    sharedBlocks: Number(plan.Plan['Shared Hit Blocks'] ?? 0) + Number(plan.Plan['Shared Read Blocks'] ?? 0),
    tempReadBlocks: Number(plan.Plan['Temp Read Blocks'] ?? 0),
    tempWrittenBlocks: Number(plan.Plan['Temp Written Blocks'] ?? 0),
    workersPlanned: nodes.reduce((sum, node) => sum + Number(node['Workers Planned'] ?? 0), 0),
    workersLaunched: nodes.reduce((sum, node) => sum + Number(node['Workers Launched'] ?? 0), 0),
    jit: plan.JIT ?? null,
    factPartitionLoops: factNodes.reduce((sum, node) => sum + Number(node['Actual Loops'] ?? 0), 0),
  };
}

async function main(): Promise<void> {
  const sourcePath = path.resolve(__dirname, '../../src/data/binding.repository.ts');
  const sourceSha256 = sha256(readFileSync(sourcePath, 'utf8'));
  if (sourceSha256 !== expectedSourceSha256) {
    throw new Error(`sourceSha256 mismatch: expected ${expectedSourceSha256}, got ${sourceSha256}`);
  }

  const testDatabase = await createTestDatabase();
  try {
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    await insertNoise(database, VOLUMES[volume]!);

    for (const table of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) {
      await sql.raw(`ANALYZE ${table}`).execute(database);
    }
    if (state === 'analysed') await sql.raw('ANALYZE entity_edge').execute(database);

    const statisticsManifest = await captureDatabaseMeasurementManifest(database);
    const edgeStats = statisticsManifest.relationStatistics.find((row) => row.relation === 'entity_edge');
    if (!edgeStats) throw new Error('entity_edge statistics are missing from the manifest.');
    if (state === 'unanalysed' && (edgeStats.lastAnalyze !== null || edgeStats.lastAutoanalyze !== null)) {
      throw new Error(`unanalysed entity_edge has statistics: ${JSON.stringify(edgeStats)}`);
    }
    if (state === 'analysed' && (edgeStats.lastAnalyze === null || edgeStats.lastAutoanalyze !== null)) {
      throw new Error(`analysed entity_edge state is invalid: ${JSON.stringify(edgeStats)}`);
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

    const firstExecutionMs = await execute();
    const excludedWarmupsMs = [await execute(), await execute()];
    const observationsMs = [
      await execute(), await execute(), await execute(), await execute(), await execute(),
    ];
    if (new Set(outputs).size !== 1) throw new Error('Resolution output changed within one isolated database.');

    const explained = await explainResolution(database, bindings);
    if (explained.workload.compiledSqlSha256 !== expectedCompiledSqlSha256) {
      writeFileSync('/private/tmp/f32-current-compiled.sql', explained.compiledSql);
      throw new Error(`compiledSqlSha256 mismatch: expected ${expectedCompiledSqlSha256}, got ${explained.workload.compiledSqlSha256}`);
    }

    const compiledSqlSha256 = sha256(explained.compiledSql);
    const result = {
      schemaVersion: 1,
      capture: {
        variant,
        volume,
        replicate,
        statisticsState: state,
        orderIndex,
        node: process.version,
        databaseTopology: 'one fresh private database per cell',
        protocol: 'fresh database; publish; opening balances; noise; ANALYZE tenant/entity/period/indicator/fact_value; first; two warmups; five observations; EXPLAIN; entity_edge ANALYZE before first resolver only for analysed cells',
      },
      sourceSha256,
      expectedSourceSha256,
      compiledSql: explained.compiledSql,
      workload: {
        facts: Number(factCount.count),
        bindings: bindings.length,
        resolvedFacts: 11,
        resolvedPeriods: 101,
        canonicalOutputSha256: sha256(outputs[0]!),
        canonicalParametersSha256: explained.workload.canonicalParametersSha256,
        compiledSqlSha256,
        expectedCompiledSqlSha256,
      },
      timing: {
        firstExecutionMs: Number(firstExecutionMs.toFixed(3)),
        excludedWarmupsMs: excludedWarmupsMs.map((value) => Number(value.toFixed(3))),
        observationsMs: observationsMs.map((value) => Number(value.toFixed(3))),
        medianMs: Number(median(observationsMs).toFixed(3)),
        maxRelativeSpread: Number(relativeSpread(observationsMs).toFixed(6)),
      },
      statisticsManifest,
      plan: planSummary(explained.plan),
      rawPlan: explained.plan,
      explainWorkload: explained.workload,
    };
    mkdirSync(path.dirname(outputPath!), { recursive: true });
    writeFileSync(outputPath!, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify({
      kind: 'f32-cell',
      variant,
      volume,
      replicate,
      statisticsState: state,
      orderIndex,
      medianMs: result.timing.medianMs,
      firstExecutionMs: result.timing.firstExecutionMs,
      compiledSqlSha256,
      canonicalOutputSha256: result.workload.canonicalOutputSha256,
      rawPlanRootRows: result.rawPlan.Plan['Actual Rows'],
      planSummary: result.plan,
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
