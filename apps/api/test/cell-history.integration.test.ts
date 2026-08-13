import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { sql } from 'kysely';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { DEMO_WORKBOOK, publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const SHEET_NAME = DEMO_WORKBOOK.def!.sheets[0]!.name;

const HISTORY_PERIOD_ID = '00000000-0000-4000-8000-00000000e801';
const HISTORY_UNIT_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e802';
const HISTORY_FOREIGN_ENTITY_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e803';
const HISTORY_MARCH_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e80a';
const HISTORY_INPUT_FACT_ID = '00000000-0000-4000-8000-00000000e804';
const HISTORY_ADJUSTMENT_FACT_ID = '00000000-0000-4000-8000-00000000e805';
const HISTORY_CORRECTION_FACT_ID = '00000000-0000-4000-8000-00000000e806';
const HISTORY_FOREIGN_FACT_ID = '00000000-0000-4000-8000-00000000e807';
const HISTORY_UNRELATED_FACT_ID = '00000000-0000-4000-8000-00000000e808';
const HISTORY_UNRELATED_SAME_COMPONENT_FACT_ID = '00000000-0000-4000-8000-00000000e809';

const OTHER_TENANT_ID = '00000000-0000-4000-8000-00000000e821';
const OTHER_ENTITY_ID = '00000000-0000-4000-8000-00000000e822';
const OTHER_PERIOD_ID = '00000000-0000-4000-8000-00000000e823';
const OTHER_INDICATOR_ID = '00000000-0000-4000-8000-00000000e824';
const OTHER_SCENARIO_ID = '00000000-0000-4000-8000-00000000e825';
const OTHER_TUPLE_ID = '00000000-0000-4000-8000-00000000e826';
const OTHER_TEMPLATE_ID = '00000000-0000-4000-8000-00000000e827';
const OTHER_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-00000000e828';
const OTHER_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e829';
const OTHER_FACT_ID = '00000000-0000-4000-8000-00000000e82a';

function application(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
  actor: { readonly userId: string; readonly entityId: string },
  roleCode: string,
) {
  return new SubmissionApplicationService(
    new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor,
        roleCode,
      },
    }),
    new PostgresSubmissionRepositoryFactory(database),
    fileStore,
    () => { throw new Error('Cell history does not load the calculation engine.'); },
  );
}

async function insertFixture(database: TestDatabase['database']): Promise<void> {
  await sql`
    INSERT INTO period (
      period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed
    ) VALUES (
      ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'MONTH', '2027-HISTORY',
      DATE '2027-01-01', DATE '2027-01-31', 2027, NULL, FALSE
    )
  `.execute(database);

  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
      kind, version_no, is_current
    ) VALUES (
      ${HISTORY_MARCH_SUBMISSION_ID}::uuid, ${SEED_IDS.tenant}::uuid,
      ${SEED_IDS.templateVersion}::uuid, ${SEED_IDS.unitA}::uuid,
      ${SEED_IDS.months[2]}::uuid, ${SEED_IDS.scenarioPlan}::uuid,
      'DRAFT', 'UNIT', 1, TRUE
    )
  `.execute(database);

  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
      kind, version_no, is_current
    ) VALUES
      (
        ${HISTORY_UNIT_SUBMISSION_ID}::uuid, ${SEED_IDS.tenant}::uuid,
        ${SEED_IDS.templateVersion}::uuid, ${SEED_IDS.unitA}::uuid,
        ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.scenarioPlan}::uuid,
        'DRAFT', 'UNIT', 1, TRUE
      ),
      (
        ${HISTORY_FOREIGN_ENTITY_SUBMISSION_ID}::uuid, ${SEED_IDS.tenant}::uuid,
        ${SEED_IDS.templateVersion}::uuid, ${SEED_IDS.unitB}::uuid,
        ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.scenarioPlan}::uuid,
        'DRAFT', 'UNIT', 1, TRUE
      )
  `.execute(database);

  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
      fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
      created_by, submission_id, snapshot_id, reason
    ) VALUES
      (
        ${HISTORY_INPUT_FACT_ID}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2027,
        'INPUT', 'opening-balance', '100.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:00:00+00', 'history-unit-a', NULL, NULL, NULL
      ),
      (
        ${HISTORY_ADJUSTMENT_FACT_ID}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2027,
        'ADJUSTMENT', 'legacy-coefficient', '25.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:00:00+00', 'history-unit-a', NULL, NULL,
        'Adjustment fixture reason.'
      ),
      (
        ${HISTORY_FOREIGN_FACT_ID}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitB}::uuid,
        ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2027,
        'INPUT', 'opening-balance', '999.000000000', 'USD',
        TIMESTAMPTZ '2026-03-01 08:00:00+00', 'history-unit-b', NULL, NULL,
        'Foreign entity fixture reason.'
      ),
      (
        ${HISTORY_UNRELATED_FACT_ID}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashPayments}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'unrelated-component', '777000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:05:00+00', 'unrelated-indicator', NULL, NULL,
        'Unrelated indicator fixture.'
      ),
      (
        ${HISTORY_UNRELATED_SAME_COMPONENT_FACT_ID}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashPayments}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'closing-balance', '888000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:06:00+00', 'unrelated-indicator', NULL, NULL,
        'Unrelated same-component fixture.'
      )
  `.execute(database);

  await sql`
    INSERT INTO tenant (tenant_id, code, name)
    VALUES (${OTHER_TENANT_ID}::uuid, 'OTHER_HISTORY', 'Other history tenant')
  `.execute(database);
  await sql`
    INSERT INTO currency (tenant_id, code, minor_unit, name)
    VALUES (${OTHER_TENANT_ID}::uuid, 'XOF', 0, 'Other history currency')
  `.execute(database);
  await sql`
    INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
    VALUES (
      ${OTHER_ENTITY_ID}::uuid, ${OTHER_TENANT_ID}::uuid,
      'FOREIGN_UNIT', 'Foreign history unit', 'MEMBER_UNIT', DATE '2026-01-01'
    )
  `.execute(database);
  await sql`
    INSERT INTO period (
      period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed
    ) VALUES (
      ${OTHER_PERIOD_ID}::uuid, ${OTHER_TENANT_ID}::uuid, 'MONTH', '2027-FOREIGN',
      DATE '2027-01-01', DATE '2027-01-31', 2027, NULL, FALSE
    )
  `.execute(database);
  await sql`
    INSERT INTO indicator (
      indicator_id, tenant_id, code, name, agg_method, input_mode, value_type, unit, sign_convention
    ) VALUES (
      ${OTHER_INDICATOR_ID}::uuid, ${OTHER_TENANT_ID}::uuid,
      'FOREIGN_INDICATOR', 'Foreign history indicator', 'SUM', 'INPUT_ONLY',
      'MONEY', 'XOF', 'NATURAL'
    )
  `.execute(database);
  await sql`
    INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
    VALUES (${OTHER_SCENARIO_ID}::uuid, ${OTHER_TENANT_ID}::uuid, 'FOREIGN_PLAN', 'PLAN', 1)
  `.execute(database);
  await sql`
    INSERT INTO dim_tuple (tuple_id, tenant_id, signature, arity)
    VALUES (${OTHER_TUPLE_ID}::uuid, ${OTHER_TENANT_ID}::uuid, '', 0)
  `.execute(database);
  await sql`
    INSERT INTO template (template_id, tenant_id, code, name)
    VALUES (${OTHER_TEMPLATE_ID}::uuid, ${OTHER_TENANT_ID}::uuid, 'FOREIGN_TEMPLATE', 'Foreign history template')
  `.execute(database);
  await sql`
    INSERT INTO template_version (
      tv_id, template_id, tenant_id, version_no, status, workbook_file_id, published_at, published_by
    ) VALUES (
      ${OTHER_TEMPLATE_VERSION_ID}::uuid, ${OTHER_TEMPLATE_ID}::uuid, ${OTHER_TENANT_ID}::uuid,
      1, 'DRAFT', NULL, NULL, NULL
    )
  `.execute(database);
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
      kind, version_no, is_current
    ) VALUES (
      ${OTHER_SUBMISSION_ID}::uuid, ${OTHER_TENANT_ID}::uuid, ${OTHER_TEMPLATE_VERSION_ID}::uuid,
      ${OTHER_ENTITY_ID}::uuid, ${OTHER_PERIOD_ID}::uuid, ${OTHER_SCENARIO_ID}::uuid,
      'DRAFT', 'UNIT', 1, TRUE
    )
  `.execute(database);
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
      fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
      created_by, submission_id, snapshot_id, reason
    ) VALUES (
      ${OTHER_FACT_ID}::uuid, ${OTHER_TENANT_ID}::uuid, ${OTHER_ENTITY_ID}::uuid,
      ${OTHER_PERIOD_ID}::uuid, ${OTHER_INDICATOR_ID}::uuid, ${OTHER_SCENARIO_ID}::uuid,
      ${OTHER_TUPLE_ID}::uuid, 2027, 'INPUT', 'foreign-component', '888.000000000', 'XOF',
      TIMESTAMPTZ '2026-03-01 08:00:00+00', 'foreign-history-user', NULL, NULL,
      'Foreign tenant fixture reason.'
    )
  `.execute(database);
}

async function insertDemoHistoryFixture(database: TestDatabase['database']): Promise<void> {
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
      fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
      created_by, submission_id, snapshot_id, reason
    ) VALUES
      (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'opening-balance', '4222000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:00:00+00', 'trust-closure-history', NULL, NULL, NULL
      ),
      (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'ADJUSTMENT', 'legacy-coefficient', '100000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:01:00+00', 'trust-closure-history', NULL, NULL,
        'Điều chỉnh theo số liệu rà soát tháng 03/2026.'
      ),
      (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashReceipts}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'receipts', '1000000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:02:00+00', 'trust-closure-history', NULL, NULL, NULL
      ),
      (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashPayments}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'payments', '250000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:03:00+00', 'trust-closure-history', NULL, NULL, NULL
      ),
      (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashClosing}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'DERIVED', 'closing-balance', '5072000000.000000000', 'VND',
        TIMESTAMPTZ '2026-03-01 08:04:00+00', 'trust-closure-history', NULL, NULL, NULL
      )
  `.execute(database);
}

describe('cell history', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    await insertFixture(testDatabase.database);
    await insertDemoHistoryFixture(testDatabase.database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('shows the selected input component and keeps its corrected predecessor', async () => {
    const unitA = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-unit-a', entityId: SEED_IDS.unitA },
      'UNIT_APPROVER',
    );

    const beforeCorrection = await unitA.cellHistory({
      submissionId: HISTORY_UNIT_SUBMISSION_ID,
      sheetName: SHEET_NAME,
      cellRef: 'B31',
    });
    expect(beforeCorrection.totalValue).toBe('100.000000000');
    expect(beforeCorrection.currencyCode).toBe('VND');
    expect(beforeCorrection.components).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sourceType: 'INPUT',
        componentKey: 'opening-balance',
        liveValue: '100.000000000',
        rows: [expect.objectContaining({ factId: HISTORY_INPUT_FACT_ID, isLive: true })],
      }),
    ]));

    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
        fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
        created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${HISTORY_CORRECTION_FACT_ID}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${HISTORY_PERIOD_ID}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2027,
        'INPUT', 'opening-balance', '150.000000000', 'VND',
        TIMESTAMPTZ '2026-03-02 08:00:00+00', 'history-unit-a-correction', NULL, NULL, NULL
      )
    `.execute(testDatabase.database);

    const afterCorrection = await unitA.cellHistory({
      submissionId: HISTORY_UNIT_SUBMISSION_ID,
      sheetName: SHEET_NAME,
      cellRef: 'B31',
    });
    const input = afterCorrection.components.find((component) => component.sourceType === 'INPUT');
    expect(afterCorrection.totalValue).toBe('150.000000000');
    expect(input?.liveValue).toBe('150.000000000');
    expect(input?.rows).toEqual([
      expect.objectContaining({ factId: HISTORY_CORRECTION_FACT_ID, value: '150.000000000', isLive: true }),
      expect.objectContaining({ factId: HISTORY_INPUT_FACT_ID, value: '100.000000000', isLive: false }),
    ]);
  });

  it('enforces tenant and entity read isolation with distinguishable foreign data', async () => {
    const unitA = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-unit-a', entityId: SEED_IDS.unitA },
      'UNIT_APPROVER',
    );
    const parent = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-parent', entityId: SEED_IDS.parent },
      'PARENT_APPROVER',
    );

    await expect(unitA.cellHistory({
      submissionId: HISTORY_FOREIGN_ENTITY_SUBMISSION_ID,
      sheetName: SHEET_NAME,
      cellRef: 'B31',
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const foreignEntityHistory = await parent.cellHistory({
      submissionId: HISTORY_FOREIGN_ENTITY_SUBMISSION_ID,
      sheetName: SHEET_NAME,
      cellRef: 'B31',
    });
    expect(foreignEntityHistory.components).toEqual([
      expect.objectContaining({
        currencyCode: 'USD',
        rows: [expect.objectContaining({
          factId: HISTORY_FOREIGN_FACT_ID,
          value: '999.000000000',
          reason: 'Foreign entity fixture reason.',
        })],
      }),
    ]);

    await expect(unitA.cellHistory({
      submissionId: OTHER_SUBMISSION_ID,
      sheetName: SHEET_NAME,
      cellRef: 'B31',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('keeps a post-watermark correction out of approved history', async () => {
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
        fiscal_year, source_type, component_key, value_num, currency_code, valid_from,
        created_by, submission_id, snapshot_id, reason
      ) VALUES (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitC}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'opening-balance', '9999999999.000000000', 'VND',
        TIMESTAMPTZ '2026-02-02 08:00:00+00', 'history-after-approval', NULL, NULL, NULL
      )
    `.execute(testDatabase.database);

    const parent = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-parent', entityId: SEED_IDS.parent },
      'PARENT_APPROVER',
    );
    const result = await parent.cellHistory({
      submissionId: SEED_IDS.submissions.unitC,
      sheetName: SHEET_NAME,
      cellRef: 'B31',
    });
    expect(result.components.flatMap((component) => component.rows))
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ value: '9999999999.000000000' })]));
  });

  it('shows the selected adjustment component instead of the whole indicator coordinate', async () => {
    const unitA = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-unit-a', entityId: SEED_IDS.unitA },
      'UNIT_APPROVER',
    );
    const result = await unitA.cellHistory({
      submissionId: SEED_IDS.submissions.unitA,
      sheetName: SHEET_NAME,
      cellRef: 'B32',
    });

    expect(result.totalValue).toBe('100000000.000000000');
    expect(result.currencyCode).toBe('VND');
    expect(result.components).toEqual([
      expect.objectContaining({
        sourceType: 'ADJUSTMENT',
        componentKey: 'legacy-coefficient',
        liveValue: '100000000.000000000',
        rows: [expect.objectContaining({
          reason: 'Điều chỉnh theo số liệu rà soát tháng 03/2026.',
          value: '100000000.000000000',
          isLive: true,
        })],
      }),
    ]);
  });

  it('sums every live component for a non-owning carry-forward cell', async () => {
    const unitA = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-unit-a', entityId: SEED_IDS.unitA },
      'UNIT_APPROVER',
    );
    const result = await unitA.cellHistory({
      submissionId: HISTORY_MARCH_SUBMISSION_ID,
      sheetName: SHEET_NAME,
      cellRef: 'B4',
    });

    const components = new Map(
      result.components.map((component) => [`${component.sourceType}:${component.componentKey}`, component]),
    );
    expect(result.totalValue).toBe('4222000000.000000000');
    expect([...components.keys()].sort()).toEqual([
      'ADJUSTMENT:late-closing-adjustment',
      'DERIVED:closing-balance',
    ]);
    expect(components.get('DERIVED:closing-balance')).toEqual(expect.objectContaining({
      liveValue: '4200000000.000000000',
      rows: [expect.objectContaining({
        value: '4200000000.000000000',
        isLive: true,
      })],
    }));
    expect(components.get('ADJUSTMENT:late-closing-adjustment')).toEqual(expect.objectContaining({
      liveValue: '22000000.000000000',
      rows: [expect.objectContaining({
        value: '22000000.000000000',
        reason: 'Điều chỉnh số dư cuối kỳ muộn trong bản demo.',
        isLive: true,
      })],
    }));

    const liveValueSum = [...components.values()]
      .map((component) => BigInt(component.liveValue!.split('.')[0]!))
      .reduce((sum, value) => sum + value, 0n);
    expect(liveValueSum).toBe(4222000000n);
  });

  it('does not attach facts from another indicator to selected cells', async () => {
    const unitA = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-unit-a', entityId: SEED_IDS.unitA },
      'UNIT_APPROVER',
    );
    const adjustment = await unitA.cellHistory({
      submissionId: SEED_IDS.submissions.unitA,
      sheetName: SHEET_NAME,
      cellRef: 'B32',
    });
    const derived = await unitA.cellHistory({
      submissionId: SEED_IDS.submissions.unitA,
      sheetName: SHEET_NAME,
      cellRef: 'B26',
    });

    expect(adjustment.totalValue).toBe('100000000.000000000');
    expect(adjustment.components.flatMap((component) => component.rows))
      .not.toEqual(expect.arrayContaining([
        expect.objectContaining({ factId: HISTORY_UNRELATED_FACT_ID }),
        expect.objectContaining({ factId: HISTORY_UNRELATED_SAME_COMPONENT_FACT_ID }),
      ]));
    expect(derived.totalValue).toBe('5072000000.000000000');
    expect(derived.components.map((component) => component.componentKey)).toEqual(['closing-balance']);
    expect(derived.components.flatMap((component) => component.rows))
      .not.toEqual(expect.arrayContaining([
        expect.objectContaining({ factId: HISTORY_UNRELATED_FACT_ID }),
        expect.objectContaining({ factId: HISTORY_UNRELATED_SAME_COMPONENT_FACT_ID }),
      ]));
  });

  it('keeps the derived total without claiming unrelated formula precedents', async () => {
    const unitA = application(
      testDatabase.database,
      fileStore,
      { userId: 'history-unit-a', entityId: SEED_IDS.unitA },
      'UNIT_APPROVER',
    );
    const result = await unitA.cellHistory({
      submissionId: SEED_IDS.submissions.unitA,
      sheetName: SHEET_NAME,
      cellRef: 'B26',
    });

    expect(result.totalValue).toBe('5072000000.000000000');
    expect(result.components.map((component) => component.componentKey)).toEqual(['closing-balance']);
  });
});
