import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { SEED_IDS, type Database, type TideDatabase } from '@tide/db';
import { sql, type KyselyPlugin, type Transaction } from 'kysely';

import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import type { BindingRecord } from '../../src/binding/types';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { createTestDatabase } from '../support/test-database';

type Variant = 'main' | 'candidate';
const variant = process.env.F33_VARIANT as Variant | undefined;
const outputPath = process.env.F33_MIXED_OUTPUT;
const expectedHash = process.env.F33_MIXED_EXPECTED_SHA256;
if (variant !== 'main' && variant !== 'candidate') throw new Error('F33_VARIANT must be main or candidate.');
if (!outputPath) throw new Error('F33_MIXED_OUTPUT is required.');
if (variant === 'candidate' && !expectedHash) throw new Error('F33_MIXED_EXPECTED_SHA256 is required.');

const NORMAL_INDICATOR = '00000000-0000-4000-8000-00000000fd11';
const COARSE_INDICATOR = '00000000-0000-4000-8000-00000000fd12';
const UNSUPPORTED_INDICATOR = '00000000-0000-4000-8000-00000000fd13';
const NORMAL_BINDING = '00000000-0000-4000-8000-00000000fd21';
const COARSE_BINDING = '00000000-0000-4000-8000-00000000fd22';
const UNSUPPORTED_BINDING = '00000000-0000-4000-8000-00000000fd23';
const OUT_OF_RANGE_BINDING = '00000000-0000-4000-8000-00000000fd24';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function binding(
  bindingId: string,
  indicatorId: string,
  componentKey: string,
  periodOffset = 0,
): BindingRecord {
  return {
    bindingId,
    tvId: SEED_IDS.templateVersion,
    tenantId: SEED_IDS.tenant,
    sheetName: 'F33_MIXED',
    cellRef: bindingId.slice(-2),
    direction: 'READ',
    indicatorId,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset,
    periodGrain: null,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey,
    valueType: 'MONEY',
  };
}

function canonical(result: Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>>) {
  return {
    facts: [...result.facts].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    periods: [...result.periods].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  };
}

async function setup(): Promise<{
  readonly testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  readonly bindings: readonly BindingRecord[];
  readonly periodId: string;
}> {
  const testDatabase = await createTestDatabase();
  const fileStore = new InMemoryWorkbookFileStore();
  await publishDemoWorkbook(testDatabase.database, fileStore);
  await loadDemoOpeningBalances(testDatabase.database, { demonstrationPeriodCode: '2026-12' });

  await testDatabase.database.insertInto('indicator').values([
    {
      indicator_id: NORMAL_INDICATOR,
      tenant_id: SEED_IDS.tenant,
      code: 'F33_MIXED_NORMAL',
      name: 'F33 mixed normal',
      parent_id: null,
      agg_method: 'SUM',
      input_mode: 'INPUT_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    },
    {
      indicator_id: COARSE_INDICATOR,
      tenant_id: SEED_IDS.tenant,
      code: 'F33_MIXED_COARSE',
      name: 'F33 mixed coarse',
      parent_id: null,
      agg_method: 'SUM',
      input_mode: 'INPUT_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    },
    {
      indicator_id: UNSUPPORTED_INDICATOR,
      tenant_id: SEED_IDS.tenant,
      code: 'F33_MIXED_WEIGHTED',
      name: 'F33 mixed weighted',
      parent_id: null,
      agg_method: 'WEIGHTED',
      input_mode: 'INPUT_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    },
  ]).execute();

  const day = await testDatabase.database
    .selectFrom('period')
    .select(['period_id', 'parent_period_id'])
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('period_id', '=', SEED_IDS.januaryDays[0])
    .executeTakeFirstOrThrow();
  if (!day.parent_period_id) throw new Error('F33 mixed fixture day has no parent period.');

  await testDatabase.database.insertInto('fact_value').values([
    {
      fact_id: '00000000-0000-4000-8000-00000000fd31',
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: day.period_id,
      indicator_id: NORMAL_INDICATOR,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'f33-mixed-normal',
      value_num: '7001',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'f33-mixed-equality',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    },
    {
      fact_id: '00000000-0000-4000-8000-00000000fd32',
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: day.parent_period_id,
      indicator_id: COARSE_INDICATOR,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'f33-mixed-coarse',
      value_num: '8002',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'f33-mixed-equality',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    },
  ]).execute();

  return {
    testDatabase,
    periodId: day.period_id,
    bindings: [
      binding(NORMAL_BINDING, NORMAL_INDICATOR, 'f33-mixed-normal'),
      binding(COARSE_BINDING, COARSE_INDICATOR, 'f33-mixed-coarse'),
      binding(UNSUPPORTED_BINDING, UNSUPPORTED_INDICATOR, 'f33-mixed-unsupported'),
      binding(OUT_OF_RANGE_BINDING, NORMAL_INDICATOR, 'f33-mixed-normal', 999),
    ],
  };
}

async function main(): Promise<void> {
  const prepared = await setup();
  try {
    const compiled: string[] = [];
    const capture: KyselyPlugin = {
      transformQuery({ node, queryId }) {
        compiled.push(prepared.testDatabase.database.getExecutor().compileQuery(node, queryId).sql);
        return node;
      },
      async transformResult({ result }) {
        return result;
      },
    };
    let result: ReturnType<typeof canonical>;
    await prepared.testDatabase.database.transaction().setIsolationLevel('repeatable read').execute(async (transaction) => {
      const traced = transaction.withPlugin(capture) as Transaction<Database>;
      const repository = PostgresBindingRepository.fromTransaction(traced, SEED_IDS.tenant);
      result = canonical(await repository.resolveBindings({
        tenantId: SEED_IDS.tenant,
        entityId: SEED_IDS.unitC,
        periodId: prepared.periodId,
        bindings: prepared.bindings,
        scenarioId: SEED_IDS.scenarioPlan,
        watermark: new Date('2026-12-31T23:59:59.000Z'),
      }));
    });
    const resultHash = sha256(JSON.stringify(result!));
    if (variant === 'candidate' && resultHash !== expectedHash) {
      throw new Error(`F33 mixed equality mismatch: expected ${expectedHash}, got ${resultHash}`);
    }
    const normal = result!.facts.find((row) => row.bindingId === NORMAL_BINDING);
    const coarse = result!.facts.find((row) => row.bindingId === COARSE_BINDING);
    const unsupported = result!.facts.find((row) => row.bindingId === UNSUPPORTED_BINDING);
    const outOfRange = result!.periods.find((row) => row.bindingId === OUT_OF_RANGE_BINDING);
    if (normal?.valueNum !== '7001.000000000') throw new Error(`Normal witness changed: ${JSON.stringify(normal)}`);
    if (coarse?.errorCode !== '#N/A') throw new Error(`Coarse #/N/A witness changed: ${JSON.stringify(coarse)}`);
    if (unsupported?.errorCode !== 'AGG_METHOD_UNSUPPORTED') throw new Error(`Unsupported witness changed: ${JSON.stringify(unsupported)}`);
    if (outOfRange?.periodId !== null) throw new Error(`Out-of-range period resolved unexpectedly: ${JSON.stringify(outOfRange)}`);
    if (compiled.length !== (variant === 'candidate' ? 2 : 1)) {
      throw new Error(`Mixed equality statement count was ${compiled.length}`);
    }
    mkdirSync(path.dirname(outputPath!), { recursive: true });
    writeFileSync(outputPath!, `${JSON.stringify({
      variant,
      result: result!,
      resultHash,
      compiledSql: compiled,
      resolverStatementCount: compiled.length,
      witnesses: {
        normal: normal?.valueNum,
        coarse: coarse?.errorCode,
        unsupported: unsupported?.errorCode,
        outOfRangePeriodId: outOfRange?.periodId,
      },
    }, null, 2)}\n`);
    console.log(JSON.stringify({
      kind: 'f33-mixed-equality',
      variant,
      resultHash,
      resolverStatementCount: compiled.length,
      witnesses: {
        normal: normal?.valueNum,
        coarse: coarse?.errorCode,
        unsupported: unsupported?.errorCode,
        outOfRangePeriodId: outOfRange?.periodId,
      },
      outputPath,
    }));
  } finally {
    await prepared.testDatabase.cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
