import { sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { createTestDatabase } from '../support/test-database';
import { explainResolution, partitionMetrics, planNodeSummary } from './resolve-bindings.measurement-support';

/**
 * F27 measurement only. This file is intentionally not imported by Vitest's
 * default suite: each case creates a seeded database, runs a real plan, and
 * the 1,159-row pre-change control is expected to spend the full statement
 * timeout. Run it directly with `pnpm exec tsx`.
 */

type Volume = {
  readonly name: string;
  readonly extraFacts: number;
};

const VOLUMES: readonly Volume[] = [
  { name: 'seed-159', extraFacts: 0 },
  { name: 'noise-359', extraFacts: 200 },
  { name: 'noise-1159', extraFacts: 1_000 },
];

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
      repositoryExecutionMs: Number(result.repositoryExecutionMs.toFixed(3)),
      explainAnalyzeExecutionMs: result.plan['Execution Time'] ?? 0,
      executionRelationship: 'separate executions of the same compiled resolveBindings SQL',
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
