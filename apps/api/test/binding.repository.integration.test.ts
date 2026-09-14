import { randomUUID } from 'node:crypto';

import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
import { platformCallKey } from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { BindingRecord } from '../src/binding/types';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { createTestDatabase, type TestDatabase } from './support/test-database';

function readBinding(overrides: Partial<BindingRecord>): BindingRecord {
  return {
    bindingId: randomUUID(),
    tvId: SEED_IDS.templateVersion,
    tenantId: SEED_IDS.tenant,
    sheetName: 'S1',
    cellRef: 'A1',
    direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashReceipts,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: null,
    componentKey: null,
    valueType: 'MONEY',
    ...overrides,
  };
}

/**
 * These build their own database, the same way `packages/db`'s tests do.
 *
 * They used to skip unless `TIDE_BINDING_DATABASE_URL` was set, which nothing
 * sets — so the query-count assertion, the one thing that stops an N+1 from
 * reaching period close, was green by never running. A conditional skip on a
 * bespoke variable is not a test; it is a test-shaped hole.
 */
describe('PostgresBindingRepository against seeded PostgreSQL', () => {
  let database: TideDatabase;
  let testDatabase: TestDatabase;
  let repository: PostgresBindingRepository;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    database = testDatabase.database;
    repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('resolves the carried closing balance and adjustment with a watermark', async () => {
    const bindings = await repository.getBindings(SEED_IDS.templateVersion, SEED_IDS.tenant);
    expect(bindings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        cellRef: 'B31',
        direction: 'READ',
        indicatorId: SEED_IDS.indicators.cashOpening,
        indicatorCode: 'CASH_OPENING',
        sourceType: 'INPUT',
        componentKey: 'opening-balance',
        periodOffset: 0,
        entityScope: 'SELF',
      }),
      expect.objectContaining({
        cellRef: 'B4',
        direction: 'READ',
        indicatorId: SEED_IDS.indicators.cashClosing,
        sourceType: null,
        componentKey: null,
        periodOffset: -1,
        entityScope: 'SELF',
      }),
      expect.objectContaining({
        cellRef: 'B32',
        direction: 'WRITE',
        sourceType: 'ADJUSTMENT',
        componentKey: 'legacy-coefficient',
      }),
    ]));

    const beforeCorrection = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    const byBindingBefore = new Map(beforeCorrection.map((row) => [row.bindingId, row.valueNum]));
    expect(byBindingBefore.get(SEED_IDS.bindings[7])).toBe('1000000000.000000000');
    expect(byBindingBefore.get(SEED_IDS.bindings[3])).toBe('600000000.000000000');

    const monthlyOpening = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
      bindings: bindings.filter((binding) => binding.bindingId === SEED_IDS.bindings[0]
        || binding.bindingId === SEED_IDS.bindings[3]
        || binding.bindingId === SEED_IDS.bindings[7]),
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    const monthlyOpeningByBinding = new Map(monthlyOpening.map((row) => [row.bindingId, row.valueNum]));
    expect(monthlyOpeningByBinding.get(SEED_IDS.bindings[7])).toBe('1000000000.000000000');
    expect(monthlyOpeningByBinding.get(SEED_IDS.bindings[0])).toBe('2400000000.000000000');
    expect(monthlyOpeningByBinding.get(SEED_IDS.bindings[0])).not.toBe('1000000000.000000000');
    expect(monthlyOpeningByBinding.get(SEED_IDS.bindings[3])).toBe('600000000.000000000');

    const monthlyReceipts = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
      bindings: [readBinding({ indicatorId: SEED_IDS.indicators.cashReceipts, cellRef: 'A2' })],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-05T09:00:00.000Z'),
    });
    expect(monthlyReceipts).toEqual([expect.objectContaining({
      currencyCode: 'VND',
      valueNum: '475000000.000000000',
    })]);

    const childrenBinding = bindings.find((binding) => binding.bindingId === SEED_IDS.bindings[5]);
    const priorChildrenBinding = bindings.find((binding) => binding.bindingId === SEED_IDS.bindings[6]);
    expect(childrenBinding).toEqual(expect.objectContaining({
      cellRef: 'B35',
      entityScope: 'CHILDREN',
      periodOffset: 0,
    }));
    expect(priorChildrenBinding).toEqual(expect.objectContaining({
      cellRef: 'B36',
      entityScope: 'CHILDREN',
      periodOffset: -1,
    }));

    const childrenBeforeCorrection = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings: [childrenBinding!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    expect(childrenBeforeCorrection).toEqual([expect.objectContaining({
      bindingId: SEED_IDS.bindings[5],
      valueNum: '425000000.000000000',
    })]);

    const childrenAfterCorrection = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings: [childrenBinding!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-05T09:00:00.000Z'),
    });
    expect(childrenAfterCorrection).toEqual([expect.objectContaining({
      bindingId: SEED_IDS.bindings[5],
      valueNum: '475000000.000000000',
    })]);

    const pinnedChildren = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings: [childrenBinding!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-05T09:00:00.000Z'),
      consolidatedSubmissionId: SEED_IDS.submissions.consolidated,
    });
    expect(pinnedChildren).toEqual([expect.objectContaining({
      bindingId: SEED_IDS.bindings[5],
      valueNum: '425000000.000000000',
    })]);

    const parentSelf = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings: [readBinding({ entityScope: 'SELF', cellRef: 'A7' })],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-05T09:00:00.000Z'),
    });
    expect(parentSelf).toEqual([]);

    const priorChildren = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings: [priorChildrenBinding!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    expect(priorChildren).toEqual([expect.objectContaining({
      bindingId: SEED_IDS.bindings[6],
      valueNum: '900000000.000000000',
    })]);

    const wholeCell = {
      bindingId: randomUUID(),
      tvId: SEED_IDS.templateVersion,
      tenantId: SEED_IDS.tenant,
      sheetName: 'S1',
      cellRef: 'A1',
      direction: 'READ' as const,
      indicatorId: SEED_IDS.indicators.cashOpening,
      dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0,
      periodGrain: null,
      entityScope: 'SELF' as const,
      inputMode: 'DERIVED_PLUS_ADJUSTMENT' as const,
      sourceType: null,
      componentKey: null,
      valueType: 'MONEY' as const,
    };
    const wholeCellRows = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [wholeCell],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
    });
    expect(wholeCellRows).toEqual([expect.objectContaining({
      bindingId: wholeCell.bindingId,
      currencyCode: 'VND',
      valueNum: '1600000000.000000000',
    })]);

    await database.insertInto('fact_value').values({
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.januaryDays[0],
      indicator_id: SEED_IDS.indicators.cashOpening,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'opening-balance',
      value_num: '1100000000',
      currency_code: 'VND',
      valid_from: new Date('2026-02-01T08:00:00.000Z'),
      is_void: false,
      created_by: 'binding-test',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    }).execute();

    const afterCorrection = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-02T09:00:00.000Z'),
    });
    const byBindingAfter = new Map(afterCorrection.map((row) => [row.bindingId, row.valueNum]));
    expect(byBindingAfter.get(SEED_IDS.bindings[7])).toBe('1100000000.000000000');
    expect(byBindingAfter.get(SEED_IDS.bindings[3])).toBe('600000000.000000000');

    await database.insertInto('fact_value').values({
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.januaryDays[0],
      indicator_id: SEED_IDS.indicators.cashOpening,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'opening-balance',
      value_num: '900000',
      currency_code: 'USD',
      valid_from: new Date('2026-02-01T09:00:00.000Z'),
      is_void: false,
      created_by: 'binding-test',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    }).execute();

    const currencies = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [bindings.find((binding) => binding.bindingId === SEED_IDS.bindings[7])!],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-02T09:00:00.000Z'),
    });
    expect(currencies.map((row) => row.currencyCode).sort()).toEqual(['USD', 'VND']);
  });

  it('maps AVG, LAST and NONE after live-row selection, and rejects a coarser fact explicitly', async () => {
    const avgIndicator = randomUUID();
    const lastIndicator = randomUUID();
    const noneIndicator = randomUUID();
    const coarseIndicator = randomUUID();
    const weightedIndicator = randomUUID();
    await database.insertInto('indicator').values([
      {
        indicator_id: avgIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_AVG_${avgIndicator.slice(0, 8)}`,
        name: 'Test average',
        parent_id: null,
        agg_method: 'AVG',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: lastIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_LAST_${lastIndicator.slice(0, 8)}`,
        name: 'Test last',
        parent_id: null,
        agg_method: 'LAST',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: noneIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_NONE_${noneIndicator.slice(0, 8)}`,
        name: 'Test none',
        parent_id: null,
        agg_method: 'NONE',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: coarseIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_COARSE_${coarseIndicator.slice(0, 8)}`,
        name: 'Test coarser fact',
        parent_id: null,
        agg_method: 'SUM',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: weightedIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_WEIGHTED_${weightedIndicator.slice(0, 8)}`,
        name: 'Test weighted',
        parent_id: null,
        agg_method: 'WEIGHTED',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
    ]).execute();

    const fact = (input: {
      readonly indicatorId: string;
      readonly periodId: string;
      readonly value: string;
      readonly validFrom: string;
    }) => ({
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: input.periodId,
      indicator_id: input.indicatorId,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'test-value',
      value_num: input.value,
      currency_code: 'VND',
      valid_from: new Date(input.validFrom),
      is_void: false,
      created_by: 'binding-rollup-test',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    });

    await database.insertInto('fact_value').values([
      fact({ indicatorId: avgIndicator, periodId: SEED_IDS.januaryDays[0], value: '10', validFrom: '2026-02-04T08:00:00.000Z' }),
      fact({ indicatorId: avgIndicator, periodId: SEED_IDS.januaryDays[14], value: '20', validFrom: '2026-02-04T08:00:00.000Z' }),
      fact({ indicatorId: lastIndicator, periodId: SEED_IDS.januaryDays[0], value: '10', validFrom: '2026-02-04T08:00:00.000Z' }),
      fact({ indicatorId: lastIndicator, periodId: SEED_IDS.januaryDays[14], value: '20', validFrom: '2026-02-01T08:00:00.000Z' }),
      fact({ indicatorId: noneIndicator, periodId: SEED_IDS.januaryDays[0], value: '7', validFrom: '2026-02-04T08:00:00.000Z' }),
      fact({ indicatorId: coarseIndicator, periodId: SEED_IDS.months[0], value: '900', validFrom: '2026-02-04T08:00:00.000Z' }),
    ]).execute();

    const avgBinding = readBinding({ indicatorId: avgIndicator, cellRef: 'A3' });
    const lastBinding = readBinding({ indicatorId: lastIndicator, cellRef: 'A4' });
    const noneBinding = readBinding({ indicatorId: noneIndicator, cellRef: 'A5' });
    const weightedBinding = readBinding({ indicatorId: weightedIndicator, cellRef: 'A7' });
    const rows = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
      bindings: [avgBinding, lastBinding, noneBinding, weightedBinding],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-05T09:00:00.000Z'),
    });
    const values = new Map(rows.map((row) => [row.bindingId, row]));
    expect(values.get(avgBinding.bindingId)?.valueNum).toBe('15.0000000000000000');
    expect(values.get(lastBinding.bindingId)?.valueNum).toBe('20.000000000');
    expect(values.has(noneBinding.bindingId)).toBe(false);
    expect(values.get(weightedBinding.bindingId)).toEqual(expect.objectContaining({
      errorCode: 'AGG_METHOD_UNSUPPORTED',
      errorDetail: 'WEIGHTED',
      valueNum: '',
    }));

    const coarse = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [readBinding({ indicatorId: coarseIndicator, cellRef: 'A6' })],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-05T09:00:00.000Z'),
    });
    expect(coarse).toEqual([expect.objectContaining({
      errorCode: '#N/A',
      valueNum: '',
    })]);
  });

  it('does not resurrect a coarser coordinate whose newest row is void', async () => {
    const voidedIndicator = randomUUID();
    const emptyVoidIndicator = randomUUID();
    await database.insertInto('indicator').values([
      {
        indicator_id: voidedIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_VOIDED_${voidedIndicator.slice(0, 8)}`,
        name: 'Test voided coordinate',
        parent_id: null,
        agg_method: 'SUM',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
      {
        indicator_id: emptyVoidIndicator,
        tenant_id: SEED_IDS.tenant,
        code: `TEST_EMPTY_VOID_${emptyVoidIndicator.slice(0, 8)}`,
        name: 'Test empty void coordinate',
        parent_id: null,
        agg_method: 'SUM',
        input_mode: 'INPUT_ONLY',
        value_type: 'MONEY',
        unit: 'VND',
        sign_convention: 'NATURAL',
      },
    ]).execute();

    const coarseFact = (input: {
      readonly indicatorId: string;
      readonly validFrom: string;
      readonly value: string;
      readonly isVoid: boolean;
    }) => ({
      fact_id: randomUUID(),
      tenant_id: SEED_IDS.tenant,
      entity_id: SEED_IDS.unitC,
      period_id: SEED_IDS.months[0],
      indicator_id: input.indicatorId,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT',
      component_key: 'voided-coordinate',
      value_num: input.value,
      currency_code: 'VND',
      valid_from: new Date(input.validFrom),
      is_void: input.isVoid,
      created_by: 'void-semantics-fixture',
      submission_id: null,
      snapshot_id: null,
      reason: null,
    });

    await database.insertInto('fact_value').values([
      coarseFact({
        indicatorId: voidedIndicator,
        validFrom: '2026-02-01T08:00:00.000Z',
        value: '900',
        isVoid: false,
      }),
      coarseFact({
        indicatorId: voidedIndicator,
        validFrom: '2026-02-01T09:00:00.000Z',
        value: '0',
        isVoid: true,
      }),
      coarseFact({
        indicatorId: emptyVoidIndicator,
        validFrom: '2026-02-01T09:00:00.000Z',
        value: '0',
        isVoid: true,
      }),
    ]).execute();

    const voidedBinding = readBinding({
      bindingId: randomUUID(),
      indicatorId: voidedIndicator,
      sourceType: 'INPUT',
      componentKey: 'voided-coordinate',
      cellRef: 'A8',
    });
    const emptyVoidBinding = readBinding({
      bindingId: randomUUID(),
      indicatorId: emptyVoidIndicator,
      sourceType: 'INPUT',
      componentKey: 'voided-coordinate',
      cellRef: 'A9',
    });

    const rows = await repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [voidedBinding, emptyVoidBinding],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-02T09:00:00.000Z'),
    });

    expect(rows).toEqual([]);
  });

  it('keeps currency-specific live rows at a watermark and selects a declared currency', async () => {
    const componentKey = 'currency-coordinate';
    await database.insertInto('fact_value').values([
      {
        fact_id: randomUUID(),
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: SEED_IDS.januaryDays[0],
        indicator_id: SEED_IDS.indicators.cashOpening,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: componentKey,
        value_num: '200',
        currency_code: 'USD',
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
        is_void: false,
        created_by: 'currency-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: randomUUID(),
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: SEED_IDS.januaryDays[0],
        indicator_id: SEED_IDS.indicators.cashOpening,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: componentKey,
        value_num: '90',
        currency_code: 'VND',
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
        is_void: false,
        created_by: 'currency-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: randomUUID(),
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitC,
        period_id: SEED_IDS.januaryDays[0],
        indicator_id: SEED_IDS.indicators.cashOpening,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: componentKey,
        value_num: '100',
        currency_code: 'VND',
        valid_from: new Date('2026-02-01T09:00:00.000Z'),
        is_void: false,
        created_by: 'currency-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
    ]).execute();

    const binding = readBinding({
      bindingId: randomUUID(),
      cellRef: 'B20',
      indicatorId: SEED_IDS.indicators.cashOpening,
      sourceType: 'INPUT',
      componentKey,
    });
    const resolveInput = (candidate: BindingRecord) => repository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[0],
      bindings: [candidate],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-01T10:00:00.000Z'),
    });

    const unscoped = await resolveInput(binding);
    expect(unscoped.map((row) => [row.currencyCode, row.valueNum]).sort()).toEqual([
      ['USD', '200.000000000'],
      ['VND', '100.000000000'],
    ]);

    const declaredUsd = await resolveInput({
      ...binding,
      bindingId: randomUUID(),
      cellRef: 'B21',
      currencyCode: 'USD',
    });
    expect(declaredUsd).toEqual([expect.objectContaining({
      currencyCode: 'USD',
      valueNum: '200.000000000',
    })]);
  });

  it('surfaces an unresolved AGG lookup as #N/A instead of zero', async () => {
    const args = ['missing_collection', 'missing_field', 'missing_dimension', 'missing_member'] as const;
    const callKey = platformCallKey({ fn: 'AGG', args: [...args] });
    const results = await repository.resolvePlatformFamily(
      'AGG',
      [{
        call: {
          callId: randomUUID(),
          tvId: SEED_IDS.templateVersion,
          tenantId: SEED_IDS.tenant,
          sheetName: 'S1',
          cellRef: 'A1',
          fnName: 'AGG',
          args,
          callKey,
        },
        args,
        binding: undefined,
      }],
      {
        tvId: SEED_IDS.templateVersion,
        entityId: SEED_IDS.unitC,
        periodId: SEED_IDS.months[0],
        scenarioId: SEED_IDS.scenarioPlan,
        watermark: new Date('2026-01-31T09:00:00.000Z'),
        evalContext: { today: '2026-01-31' },
        tenantId: SEED_IDS.tenant,
      },
    );

    expect(results).toEqual([{ callKey, value: { kind: 'error', code: '#N/A' } }]);
  });

  it('keeps materialise to five database round trips without platform calls', async () => {
    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const countedDatabase = database.withPlugin(counter);
    const countedRepository = PostgresBindingRepository.fromDatabase(countedDatabase, SEED_IDS.tenant);
    const service = new BindingService(
      countedRepository,
      fileStore,
    );

    await service.materialise({
      tvId: SEED_IDS.templateVersion,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-01-31T09:00:00.000Z'),
      evalContext: { today: '2026-01-31' },
    });

    expect(queries).toBe(5);
  });

  it('finds a member value only under its own dimension and its own tenant', async () => {
    const dimA = randomUUID();
    const dimB = randomUUID();
    const tenant2 = randomUUID();
    const dimA2 = randomUUID();

    await sql`
      INSERT INTO dimension (dimension_id, tenant_id, code, name) VALUES
        (${dimA}::uuid, ${SEED_IDS.tenant}::uuid, 'm1b_status_a', 'Status A'),
        (${dimB}::uuid, ${SEED_IDS.tenant}::uuid, 'm1b_status_b', 'Status B')
    `.execute(database);
    await sql`INSERT INTO tenant (tenant_id, code, name) VALUES (${tenant2}::uuid, 'M1B_T2', 'Second tenant')`
      .execute(database);
    await sql`INSERT INTO dimension (dimension_id, tenant_id, code, name)
              VALUES (${dimA2}::uuid, ${tenant2}::uuid, 'm1b_status_a', 'Status A tenant 2')`
      .execute(database);
    // dimB deliberately does NOT hold 'Đạt' — case 3 is "right code, wrong
    // dimension". tenant2 genuinely holds 'Đạt' (under its own dimension), so
    // case 4 has something to hide, per "an authorisation fixture must use a
    // subject that has something to hide".
    await sql`
      INSERT INTO dimension_member (dimension_id, tenant_id, code, name) VALUES
        (${dimA}::uuid,  ${SEED_IDS.tenant}::uuid, 'Đạt', 'Đạt'),
        (${dimB}::uuid,  ${SEED_IDS.tenant}::uuid, 'Không đạt', 'Không đạt'),
        (${dimA2}::uuid, ${tenant2}::uuid, 'Đạt', 'Đạt under tenant 2')
    `.execute(database);

    const key = (ref: { dimensionId: string; code: string }) => `${ref.dimensionId}\u0000${ref.code}`;

    const asTenant1 = new Set((await repository.findKnownMemberValues(SEED_IDS.tenant, [
      { dimensionId: dimA, code: 'Đạt' },
      { dimensionId: dimA, code: 'Chưa đạt' },
      { dimensionId: dimB, code: 'Đạt' },
    ])).map(key));

    expect(asTenant1.has(key({ dimensionId: dimA, code: 'Đạt' }))).toBe(true);          // found
    expect(asTenant1.has(key({ dimensionId: dimA, code: 'Chưa đạt' }))).toBe(false);    // absent everywhere
    expect(asTenant1.has(key({ dimensionId: dimB, code: 'Đạt' }))).toBe(false);         // right code, wrong dimension

    const asTenant2 = await repository.findKnownMemberValues(tenant2, [{ dimensionId: dimA, code: 'Đạt' }]);
    expect(asTenant2).toEqual([]);                                                       // right code and dimension, foreign tenant
  }, 60_000);

  it('lists a dimension\'s catalogue for its own tenant only, and batches many dimensions', async () => {
    const dimA = randomUUID();
    const dimB = randomUUID();
    const tenant2 = randomUUID();
    const dimA2 = randomUUID();

    await sql`
      INSERT INTO dimension (dimension_id, tenant_id, code, name) VALUES
        (${dimA}::uuid, ${SEED_IDS.tenant}::uuid, 'm1c_dim_a', 'Dimension A'),
        (${dimB}::uuid, ${SEED_IDS.tenant}::uuid, 'm1c_dim_b', 'Dimension B')
    `.execute(database);
    await sql`INSERT INTO tenant (tenant_id, code, name) VALUES (${tenant2}::uuid, 'M1C_T2', 'Second tenant')`
      .execute(database);
    await sql`INSERT INTO dimension (dimension_id, tenant_id, code, name)
              VALUES (${dimA2}::uuid, ${tenant2}::uuid, 'm1c_dim_a', 'Dimension A for tenant 2')`
      .execute(database);
    // tenant2 genuinely holds 'm1c_alpha' under its own dimension, so the
    // tenant boundary has something to hide ("a subject that has something to
    // hide"). Codes are ASCII so the catalogue-order assertion is stable
    // regardless of the database's text collation.
    await sql`
      INSERT INTO dimension_member (dimension_id, tenant_id, code, name) VALUES
        (${dimA}::uuid,  ${SEED_IDS.tenant}::uuid, 'm1c_bravo', 'Bravo'),
        (${dimA}::uuid,  ${SEED_IDS.tenant}::uuid, 'm1c_alpha', 'Alpha'),
        (${dimB}::uuid,  ${SEED_IDS.tenant}::uuid, 'm1c_charlie', 'Charlie'),
        (${dimA2}::uuid, ${tenant2}::uuid,          'm1c_alpha', 'Alpha under tenant 2')
    `.execute(database);

    // 1 — dimension A's codes, for the seeded tenant, in catalogue order.
    expect(await repository.listDimensionMembers(SEED_IDS.tenant, [dimA])).toEqual([
      { dimensionId: dimA, code: 'm1c_alpha' },
      { dimensionId: dimA, code: 'm1c_bravo' },
    ]);

    // 2 — asking as the second tenant for dimension A returns nothing, even
    // though that tenant holds the same code under its own dimension.
    expect(await repository.listDimensionMembers(tenant2, [dimA])).toEqual([]);

    // 3 — a request naming two dimensions returns both, not one.
    const both = await repository.listDimensionMembers(SEED_IDS.tenant, [dimA, dimB]);
    expect(both).toEqual(expect.arrayContaining([
      { dimensionId: dimA, code: 'm1c_alpha' },
      { dimensionId: dimA, code: 'm1c_bravo' },
      { dimensionId: dimB, code: 'm1c_charlie' },
    ]));
    expect(both).toHaveLength(3);
  }, 60_000);
});
