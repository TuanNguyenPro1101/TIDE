import { readFileSync } from 'node:fs';
import path from 'node:path';

import { SEED_IDS } from '@tide/db';

import type { BindingRecord } from '../../src/binding/types';
import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { createTestDatabase } from '../support/test-database';

const MATRIX_INDICATOR = '00000000-0000-4000-8000-00000000fa11';
const MATRIX_BINDINGS = {
  missing: '00000000-0000-4000-8000-00000000fb01',
  self: '00000000-0000-4000-8000-00000000fb02',
  parent: '00000000-0000-4000-8000-00000000fb03',
  voided: '00000000-0000-4000-8000-00000000fb04',
  currency: '00000000-0000-4000-8000-00000000fb05',
  currencyUsd: '00000000-0000-4000-8000-00000000fb06',
} as const;

function matrixBinding(
  bindingId: string,
  overrides: Partial<BindingRecord> = {},
): BindingRecord {
  return {
    bindingId,
    tvId: SEED_IDS.templateVersion,
    tenantId: SEED_IDS.tenant,
    sheetName: 'MATRIX',
    cellRef: 'A1',
    direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashReceipts,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'matrix-missing',
    valueType: 'MONEY',
    ...overrides,
  };
}

async function insertMatrixFacts(database: import('@tide/db').TideDatabase): Promise<void> {
  await database.insertInto('indicator').values({
    indicator_id: MATRIX_INDICATOR,
    tenant_id: SEED_IDS.tenant,
    code: 'MATRIX_VOIDED',
    name: 'Matrix voided coordinate',
    parent_id: null,
    agg_method: 'SUM',
    input_mode: 'INPUT_ONLY',
    value_type: 'MONEY',
    unit: 'VND',
    sign_convention: 'NATURAL',
  }).execute();

  await database.insertInto('fact_value').values([
    {
      fact_id: '00000000-0000-4000-8000-00000000fc01',
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.months[0],
      indicator_id: MATRIX_INDICATOR,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'matrix-voided',
      value_num: '900',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'f26-equality-matrix',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    },
    {
      fact_id: '00000000-0000-4000-8000-00000000fc02',
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.months[0],
      indicator_id: MATRIX_INDICATOR,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'matrix-voided',
      value_num: '0',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T09:00:00.000Z'),
      is_void: true,
      created_by: 'f26-equality-matrix',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    },
    {
      fact_id: '00000000-0000-4000-8000-00000000fc03',
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.januaryDays[0],
      indicator_id: SEED_IDS.indicators.cashOpening,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'matrix-currency',
      value_num: '200',
      currency_code: 'USD',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'f26-equality-matrix',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    },
    {
      fact_id: '00000000-0000-4000-8000-00000000fc04',
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.januaryDays[0],
      indicator_id: SEED_IDS.indicators.cashOpening,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'matrix-currency',
      value_num: '100',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'f26-equality-matrix',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    },
  ]).execute();
}

async function main(): Promise<void> {
  const testDatabase = await createTestDatabase();
  try {
    const { database } = testDatabase;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    await insertMatrixFacts(database);

    const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    const publishedBindings = await repository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    const childrenBinding = publishedBindings.find((binding) => binding.bindingId === SEED_IDS.bindings[5]);
    if (!childrenBinding) throw new Error('The published CHILDREN binding was not found.');

    const resolve = async (
      binding: BindingRecord,
      input: {
        readonly entityId: string;
        readonly periodId: string;
        readonly consolidatedSubmissionId?: string;
      },
    ) => {
      const result = await repository.resolveBindings({
        tenantId: SEED_IDS.tenant,
        entityId: input.entityId,
        periodId: input.periodId,
        bindings: [binding],
        scenarioId: SEED_IDS.scenarioPlan,
        watermark: new Date('2026-02-05T09:00:00.000Z'),
        ...(input.consolidatedSubmissionId === undefined
          ? {}
          : { consolidatedSubmissionId: input.consolidatedSubmissionId }),
      });
      return {
        facts: result.facts,
        periods: result.periods,
      };
    };

    const cases = {
      normal: await resolve(publishedBindings.find((binding) => binding.bindingId === SEED_IDS.bindings[7])!, {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.januaryDays[0],
      }),
      nothing: await resolve(matrixBinding(MATRIX_BINDINGS.missing), {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.januaryDays[0],
      }),
      self: await resolve(matrixBinding(MATRIX_BINDINGS.self, {
        indicatorId: SEED_IDS.indicators.cashOpening,
        componentKey: 'opening-balance',
      }), {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.januaryDays[0],
      }),
      parent: await resolve(matrixBinding(MATRIX_BINDINGS.parent, {
        indicatorId: SEED_IDS.indicators.cashOpening,
        componentKey: 'opening-balance',
        entityScope: 'PARENT',
      }), {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.months[2],
      }),
      children: await resolve(childrenBinding, {
        entityId: SEED_IDS.parent,
        periodId: SEED_IDS.months[0],
      }),
      pinnedChildren: await resolve(childrenBinding, {
        entityId: SEED_IDS.parent,
        periodId: SEED_IDS.months[0],
        consolidatedSubmissionId: SEED_IDS.submissions.consolidated,
      }),
      voidedNewest: await resolve(matrixBinding(MATRIX_BINDINGS.voided, {
        indicatorId: MATRIX_INDICATOR,
        componentKey: 'matrix-voided',
      }), {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.januaryDays[0],
      }),
      currencyUnconstrained: await resolve(matrixBinding(MATRIX_BINDINGS.currency, {
        indicatorId: SEED_IDS.indicators.cashOpening,
        componentKey: 'matrix-currency',
      }), {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.januaryDays[0],
      }),
      currencyUsd: await resolve(matrixBinding(MATRIX_BINDINGS.currencyUsd, {
        indicatorId: SEED_IDS.indicators.cashOpening,
        componentKey: 'matrix-currency',
        currencyCode: 'USD',
      }), {
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.januaryDays[0],
      }),
    };

    if (process.env.F26_SKIP_EXPECTED !== '1') {
      const expectedPath = path.join(__dirname, 'resolve-bindings.equality.baseline.json');
      const expected = JSON.parse(readFileSync(expectedPath, 'utf8')) as typeof cases;
      const equal = JSON.stringify(expected) === JSON.stringify(cases);
      console.log(JSON.stringify({
        kind: 'equality',
        equal,
        cases: Object.keys(cases),
      }));
      if (!equal) throw new Error(`Equality matrix differs from ${expectedPath}.`);
    }
    console.log(JSON.stringify(cases, null, 2));
  } finally {
    await testDatabase.cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
