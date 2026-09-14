import { SEED_IDS, type TideDatabase } from '@tide/db';

import type { BindingRecord } from '../../src/binding/types';
import { InMemoryWorkbookFileStore } from '../../src/binding/file-store';
import { loadDemoOpeningBalances } from '../../src/demo/opening-balances';
import { publishDemoWorkbook } from '../../src/demo/publish';
import { PostgresBindingRepository } from '../../src/data/binding.repository';
import { createTestDatabase, type TestDatabase } from '../support/test-database';

const MATRIX_INDICATOR = '00000000-0000-4000-8000-00000000fa11';
const MATRIX_BINDINGS = {
  missing: '00000000-0000-4000-8000-00000000fb01',
  self: '00000000-0000-4000-8000-00000000fb02',
  parent: '00000000-0000-4000-8000-00000000fb03',
  voided: '00000000-0000-4000-8000-00000000fb04',
  currency: '00000000-0000-4000-8000-00000000fb05',
  currencyUsd: '00000000-0000-4000-8000-00000000fb06',
  liveSelf: '00000000-0000-4000-8000-00000000fb07',
  liveParent: '00000000-0000-4000-8000-00000000fb08',
  liveChildren: '00000000-0000-4000-8000-00000000fb09',
  liveSubtree: '00000000-0000-4000-8000-00000000fb10',
  pinnedFirst: '00000000-0000-4000-8000-00000000fb11',
  pinnedSecond: '00000000-0000-4000-8000-00000000fb12',
} as const;

const MATRIX_CHILD_ENTITY = '00000000-0000-4000-8000-00000000fa21';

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
    periodGrain: null,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'matrix-missing',
    valueType: 'MONEY',
    ...overrides,
  };
}

async function insertMatrixFacts(database: TideDatabase): Promise<void> {
  await database.insertInto('entity').values({
    entity_id: MATRIX_CHILD_ENTITY,
    tenant_id: SEED_IDS.tenant,
    code: 'MATRIX_CHILD',
    name: 'Matrix child entity',
    entity_type: 'MEMBER_UNIT',
    valid_from: '2026-01-01',
    valid_to: null,
  }).execute();
  await database.insertInto('entity_edge').values({
    hv_id: SEED_IDS.hierarchy,
    child_entity_id: MATRIX_CHILD_ENTITY,
    parent_entity_id: SEED_IDS.unitC,
    tenant_id: SEED_IDS.tenant,
    ownership_pct: '100',
    method: 'FULL',
  }).execute();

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
    ...[
      {
        fact_id: '00000000-0000-4000-8000-00000000fc05',
        entity_id: SEED_IDS.unitC,
        component_key: 'matrix-live-self',
        value_num: '11',
        snapshot_id: null,
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000fc06',
        entity_id: SEED_IDS.parent,
        component_key: 'matrix-live-parent',
        value_num: '22',
        snapshot_id: null,
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000fc07',
        entity_id: MATRIX_CHILD_ENTITY,
        component_key: 'matrix-live-children',
        value_num: '33',
        snapshot_id: null,
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000fc08',
        entity_id: MATRIX_CHILD_ENTITY,
        component_key: 'matrix-live-subtree',
        value_num: '44',
        snapshot_id: null,
        valid_from: new Date('2026-02-01T08:00:00.000Z'),
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000fc09',
        entity_id: SEED_IDS.unitC,
        component_key: 'matrix-pinned-first',
        value_num: '55',
        snapshot_id: SEED_IDS.snapshot,
        valid_from: new Date('2026-02-02T08:00:00.000Z'),
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000fc10',
        entity_id: SEED_IDS.unitC,
        component_key: 'matrix-pinned-second',
        value_num: '66',
        snapshot_id: SEED_IDS.snapshot,
        valid_from: new Date('2026-02-02T08:00:00.000Z'),
      },
    ].map((fact) => ({
      ...fact,
      tenant_id: SEED_IDS.tenant,
      period_id: SEED_IDS.months[0],
      indicator_id: MATRIX_INDICATOR,
      scenario_id: SEED_IDS.scenarioPlan,
      dim_tuple_id: SEED_IDS.emptyTuple,
      fiscal_year: 2026,
      source_type: 'INPUT' as const,
      currency_code: 'VND',
      is_void: false,
      created_by: 'f29-batch-equality',
      submission_id: null,
      reason: null,
    })),
  ]).execute();
}

type ResolverResult = Awaited<ReturnType<PostgresBindingRepository['resolveBindings']>>;

function canonicalResult(result: ResolverResult): { facts: readonly unknown[]; periods: readonly unknown[] } {
  return {
    facts: [...result.facts].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    periods: [...result.periods].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  };
}

export type EqualityMatrix = {
  readonly cases: Record<string, unknown>;
  readonly batchCases: Record<string, unknown>;
};

export type EqualityExecutor = {
  readonly name: 'pooled' | 'transaction';
  execute<T>(database: TideDatabase, callback: (repository: PostgresBindingRepository) => Promise<T>): Promise<T>;
};

export const pooledExecutor: EqualityExecutor = {
  name: 'pooled',
  async execute(database, callback) {
    return callback(PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant));
  },
};

export const transactionExecutor: EqualityExecutor = {
  name: 'transaction',
  async execute(database, callback) {
    return database.transaction().execute(async (transaction) => callback(
      PostgresBindingRepository.fromTransaction(transaction, SEED_IDS.tenant),
    ));
  },
};

async function prepareMatrix(testDatabase: TestDatabase): Promise<void> {
  const fileStore = new InMemoryWorkbookFileStore();
  await publishDemoWorkbook(testDatabase.database, fileStore);
  await loadDemoOpeningBalances(testDatabase.database, { demonstrationPeriodCode: '2026-12' });
  await insertMatrixFacts(testDatabase.database);
}

export async function runEqualityMatrix(executor: EqualityExecutor): Promise<EqualityMatrix> {
  const testDatabase = await createTestDatabase();
  try {
    await prepareMatrix(testDatabase);
    return await executor.execute(testDatabase.database, async (repository) => {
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

      const resolveBatch = async (
        bindings: readonly BindingRecord[],
        input: {
          readonly entityId: string;
          readonly periodId: string;
          readonly consolidatedSubmissionId?: string;
        },
      ) => canonicalResult(await repository.resolveBindings({
        tenantId: SEED_IDS.tenant,
        entityId: input.entityId,
        periodId: input.periodId,
        bindings,
        scenarioId: SEED_IDS.scenarioPlan,
        watermark: new Date('2026-02-05T09:00:00.000Z'),
        ...(input.consolidatedSubmissionId === undefined
          ? {}
          : { consolidatedSubmissionId: input.consolidatedSubmissionId }),
      }));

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

      const duplicateBinding = matrixBinding(MATRIX_BINDINGS.liveSelf, {
        indicatorId: MATRIX_INDICATOR,
        componentKey: 'matrix-live-self',
        entityScope: 'SELF',
      });
      const batchCases = {
        liveMixedScopes: await resolveBatch([
          matrixBinding(MATRIX_BINDINGS.liveSelf, {
            indicatorId: MATRIX_INDICATOR,
            componentKey: 'matrix-live-self',
            entityScope: 'SELF',
          }),
          matrixBinding(MATRIX_BINDINGS.liveParent, {
            indicatorId: MATRIX_INDICATOR,
            componentKey: 'matrix-live-parent',
            entityScope: 'PARENT',
          }),
          matrixBinding(MATRIX_BINDINGS.liveChildren, {
            indicatorId: MATRIX_INDICATOR,
            componentKey: 'matrix-live-children',
            entityScope: 'CHILDREN',
          }),
          matrixBinding(MATRIX_BINDINGS.liveSubtree, {
            indicatorId: MATRIX_INDICATOR,
            componentKey: 'matrix-live-subtree',
            entityScope: 'SUBTREE',
          }),
        ], {
          entityId: SEED_IDS.unitC,
          periodId: SEED_IDS.months[0],
        }),
        pinnedChildren: await resolveBatch([
          matrixBinding(MATRIX_BINDINGS.pinnedFirst, {
            indicatorId: MATRIX_INDICATOR,
            componentKey: 'matrix-pinned-first',
            entityScope: 'CHILDREN',
          }),
          matrixBinding(MATRIX_BINDINGS.pinnedSecond, {
            indicatorId: MATRIX_INDICATOR,
            componentKey: 'matrix-pinned-second',
            entityScope: 'CHILDREN',
          }),
        ], {
          entityId: SEED_IDS.parent,
          periodId: SEED_IDS.months[0],
          consolidatedSubmissionId: SEED_IDS.submissions.consolidated,
        }),
        duplicateBinding: await resolveBatch([
          duplicateBinding,
          duplicateBinding,
        ], {
          entityId: SEED_IDS.unitC,
          periodId: SEED_IDS.months[0],
        }),
      };

      return { cases, batchCases };
    });
  } finally {
    await testDatabase.cleanup();
  }
}

export async function runPooledEqualityMatrix(): Promise<EqualityMatrix> {
  return runEqualityMatrix(pooledExecutor);
}

export function matrixJson(matrix: EqualityMatrix): string {
  return JSON.stringify({ ...matrix.cases, batchCases: matrix.batchCases }, null, 2);
}
