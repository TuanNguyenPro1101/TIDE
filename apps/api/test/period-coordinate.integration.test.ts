import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';
import {
  cellKey,
  type CalcSession,
  type CellAddr,
  type CellDelta,
  type CellValue,
  type CellValueMap,
  type ICalcEngine,
  type LoadOptions,
  type WorkbookDef,
} from '@tide/calc-engine';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { BindingRecord } from '../src/binding/types';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitError, SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const SHEET = 'PeriodFixture';
const TEMPLATE_ID = '00000000-0000-4000-8000-00000000c001';
const TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-00000000c002';
const CROSS_GRAIN_TEMPLATE_ID = '00000000-0000-4000-8000-00000000c003';
const CROSS_GRAIN_VERSION_ID = '00000000-0000-4000-8000-00000000c004';
const OFFSET_OUT_OF_RANGE_VERSION_ID = '00000000-0000-4000-8000-00000000c005';
const WORKBOOK_FILE_ID = 'period-coordinate-workbook';
const BINDING_IDS = [
  '00000000-0000-4000-8000-00000000c101',
  '00000000-0000-4000-8000-00000000c102',
  '00000000-0000-4000-8000-00000000c103',
  '00000000-0000-4000-8000-00000000c104',
  '00000000-0000-4000-8000-00000000c105',
  '00000000-0000-4000-8000-00000000c106',
] as const;
const CROSS_GRAIN_BINDING_IDS = [
  '00000000-0000-4000-8000-00000000c107',
  '00000000-0000-4000-8000-00000000c108',
  '00000000-0000-4000-8000-00000000c109',
] as const;
const OFFSET_OUT_OF_RANGE_BINDING_ID = '00000000-0000-4000-8000-00000000c10a';
const CELL_REFS = ['B1', 'C1', 'D1', 'E1', 'F1', 'G1'] as const;
const FUTURE_PERIOD_IDS = [
  SEED_IDS.months2027[0],
  SEED_IDS.months2027[1],
  SEED_IDS.months2027[2],
  SEED_IDS.months2027[3],
  SEED_IDS.months2027[4],
] as const;
const MISSING_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c301';
const OFFSET_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c302';
const CROSS_YEAR_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c303';
const ZERO_OFFSET_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c304';
const ROLLING_FIRST_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c305';
const ROLLING_SECOND_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c306';
const Q1_CROSS_GRAIN_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c307';
const Q2_CROSS_GRAIN_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c308';
const OFFSET_OUT_OF_RANGE_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c309';
const READ_WRITE_SELF_CONTAINED_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c30a';
const CELL_HISTORY_CROSS_GRAIN_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c30b';
const FOREIGN_TENANT_ID = '00000000-0000-4000-8000-00000000d001';
// Sorts before SEED_IDS.months[0] so a missing child tenant predicate changes
// the selected coordinate rather than merely adding an unused row.
const FOREIGN_DECOY_PERIOD_ID = '00000000-0000-4000-8000-000000000310';

const workbook: WorkbookDef = {
  sheets: [{
    name: SHEET,
    cells: CELL_REFS.map((cellRef) => ({
      addr: { sheet: SHEET, row: 0, col: cellRef.charCodeAt(0) - 'A'.charCodeAt(0) },
      value: null,
    })),
  }],
};

interface TestSession extends CalcSession {
  readonly values: Map<string, CellValue>;
  disposed: boolean;
}

/** The fixture has only input cells, so the engine's server-side recalc is identity. */
class IdentityCalcEngine implements ICalcEngine {
  async loadWorkbook(
    _def: WorkbookDef,
    inputs: CellValueMap,
    _options?: LoadOptions,
  ): Promise<CalcSession> {
    return {
      __brand: 'CalcSession',
      values: new Map(inputs),
      disposed: false,
    } as TestSession;
  }

  async setCellValue(session: CalcSession, addr: CellAddr, value: CellValue): Promise<readonly CellDelta[]> {
    const active = this.active(session);
    const key = cellKey(addr);
    const before = active.values.get(key) ?? null;
    active.values.set(key, value);
    return [{ addr, before, after: value }];
  }

  async recalcAll(session: CalcSession): Promise<CellValueMap> {
    return new Map(this.active(session).values);
  }

  getValue(session: CalcSession, addr: CellAddr): CellValue {
    return this.active(session).values.get(cellKey(addr)) ?? null;
  }

  getFormula(_session: CalcSession, _addr: CellAddr): string | null {
    return null;
  }

  dispose(session: CalcSession): void {
    this.active(session).disposed = true;
  }

  private active(session: CalcSession): TestSession {
    const active = session as TestSession;
    if (active.disposed) throw new Error('Fixture session was disposed.');
    return active;
  }
}

function uuid(value: string): unknown {
  return sql.raw(`'${value}'::uuid`);
}

async function insertTemplate(database: TideDatabase): Promise<void> {
  await sql`
    INSERT INTO template (template_id, tenant_id, code, name)
    VALUES (${uuid(TEMPLATE_ID)}, ${uuid(SEED_IDS.tenant)}, 'PERIOD_COORDINATE', 'Period coordinate fixture')
  `.execute(database);
  await sql`
    INSERT INTO template_version (
      tv_id, template_id, tenant_id, version_no, status,
      workbook_file_id, published_at, published_by
    ) VALUES (
      ${uuid(TEMPLATE_VERSION_ID)}, ${uuid(TEMPLATE_ID)}, ${uuid(SEED_IDS.tenant)}, 1, 'DRAFT',
      ${WORKBOOK_FILE_ID}, TIMESTAMPTZ '2026-01-01 08:00:00+00', 'period-fixture'
    )
  `.execute(database);
  await sql`
    INSERT INTO workflow_route (
      route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final
    ) VALUES (
      ${uuid('00000000-0000-4000-8000-00000000c401')}, ${uuid(SEED_IDS.tenant)},
      ${uuid(TEMPLATE_VERSION_ID)}, 1, 'UNIT_APPROVER', 48, TRUE
    )
  `.execute(database);
  await sql`
    INSERT INTO indicator_component (tenant_id, indicator_id, component_key, name)
    VALUES (
      ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.indicators.cashReceipts)},
      'forecast', 'forecast'
    )
  `.execute(database);

  for (const [index, bindingId] of BINDING_IDS.entries()) {
    await sql`
      INSERT INTO cell_binding (
        binding_id, tv_id, tenant_id, sheet_name, cell_ref, direction,
        indicator_id, dim_tuple_id, period_offset, entity_scope, input_mode,
        component_key, source_type, currency_code
      ) VALUES (
        ${uuid(bindingId)}, ${uuid(TEMPLATE_VERSION_ID)}, ${uuid(SEED_IDS.tenant)},
        ${SHEET}, ${CELL_REFS[index]}, 'WRITE',
        ${uuid(SEED_IDS.indicators.cashReceipts)}, ${uuid(SEED_IDS.emptyTuple)}, ${index}, 'SELF', 'INPUT_ONLY',
        'forecast', 'INPUT', 'VND'
      )
    `.execute(database);
  }

  // 0026 refuses a binding write under a version that is not DRAFT, so this
  // fixture now publishes in the order the publisher does: bindings while the
  // version is a draft, status last.
  await sql`
    UPDATE template_version
       SET status = 'PUBLISHED'
     WHERE tv_id = ${uuid(TEMPLATE_VERSION_ID)}
       AND tenant_id = ${uuid(SEED_IDS.tenant)}
  `.execute(database);
}

async function insertCrossGrainTemplates(database: TideDatabase): Promise<void> {
  await sql`
    INSERT INTO template (template_id, tenant_id, code, name)
    VALUES (${uuid(CROSS_GRAIN_TEMPLATE_ID)}, ${uuid(SEED_IDS.tenant)}, 'PERIOD_COORDINATE_CROSS_GRAIN', 'Cross grain period fixture')
  `.execute(database);
  await sql`
    INSERT INTO template_version (
      tv_id, template_id, tenant_id, version_no, status,
      workbook_file_id, published_at, published_by
    ) VALUES
      (${uuid(CROSS_GRAIN_VERSION_ID)}, ${uuid(CROSS_GRAIN_TEMPLATE_ID)}, ${uuid(SEED_IDS.tenant)}, 1, 'DRAFT',
       ${WORKBOOK_FILE_ID}, TIMESTAMPTZ '2026-01-01 08:00:00+00', 'period-fixture'),
      (${uuid(OFFSET_OUT_OF_RANGE_VERSION_ID)}, ${uuid(CROSS_GRAIN_TEMPLATE_ID)}, ${uuid(SEED_IDS.tenant)}, 2, 'DRAFT',
       ${WORKBOOK_FILE_ID}, TIMESTAMPTZ '2026-01-01 08:00:00+00', 'period-fixture')
  `.execute(database);
  await sql`
    INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
    VALUES
      (${uuid('00000000-0000-4000-8000-00000000c402')}, ${uuid(SEED_IDS.tenant)}, ${uuid(CROSS_GRAIN_VERSION_ID)}, 1, 'UNIT_APPROVER', 48, TRUE),
      (${uuid('00000000-0000-4000-8000-00000000c403')}, ${uuid(SEED_IDS.tenant)}, ${uuid(OFFSET_OUT_OF_RANGE_VERSION_ID)}, 1, 'UNIT_APPROVER', 48, TRUE)
  `.execute(database);

  for (const [index, bindingId] of CROSS_GRAIN_BINDING_IDS.entries()) {
    await sql`
      INSERT INTO cell_binding (
        binding_id, tv_id, tenant_id, sheet_name, cell_ref, direction,
        indicator_id, dim_tuple_id, period_offset, period_grain, entity_scope, input_mode,
        component_key, source_type, currency_code
      ) VALUES (
        ${uuid(bindingId)}, ${uuid(CROSS_GRAIN_VERSION_ID)}, ${uuid(SEED_IDS.tenant)},
        ${SHEET}, ${CELL_REFS[index]}, 'WRITE',
        ${uuid(SEED_IDS.indicators.cashReceipts)}, ${uuid(SEED_IDS.emptyTuple)}, ${index}, 'MONTH', 'SELF', 'INPUT_ONLY',
        'forecast', 'INPUT', 'VND'
      )
    `.execute(database);
  }
  await sql`
    INSERT INTO cell_binding (
      binding_id, tv_id, tenant_id, sheet_name, cell_ref, direction,
      indicator_id, dim_tuple_id, period_offset, period_grain, entity_scope, input_mode,
      component_key, source_type, currency_code
    ) VALUES (
      ${uuid(OFFSET_OUT_OF_RANGE_BINDING_ID)}, ${uuid(OFFSET_OUT_OF_RANGE_VERSION_ID)}, ${uuid(SEED_IDS.tenant)},
      ${SHEET}, 'B1', 'WRITE',
      ${uuid(SEED_IDS.indicators.cashReceipts)}, ${uuid(SEED_IDS.emptyTuple)}, 3, 'MONTH', 'SELF', 'INPUT_ONLY',
      'forecast', 'INPUT', 'VND'
    )
  `.execute(database);

  await sql`
    UPDATE template_version SET status = 'PUBLISHED'
     WHERE tv_id IN (${uuid(CROSS_GRAIN_VERSION_ID)}, ${uuid(OFFSET_OUT_OF_RANGE_VERSION_ID)})
       AND tenant_id = ${uuid(SEED_IDS.tenant)}
  `.execute(database);
}

async function insertSubmission(input: {
  readonly database: TideDatabase;
  readonly submissionId: string;
  readonly periodId: string;
  readonly templateVersionId?: string;
  readonly state: 'DRAFT' | 'UNDER_REVIEW';
  readonly entityId?: string;
  readonly values?: readonly number[];
}): Promise<void> {
  const {
    database,
    submissionId,
    periodId,
    templateVersionId = TEMPLATE_VERSION_ID,
    state,
    entityId = SEED_IDS.unitA,
    values = [],
  } = input;
  // Created DRAFT and moved afterwards, in the product's own order: a unit
  // types while the form is a draft, and 0027 refuses a cell write to a
  // submission in any other state.
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, supersedes_id, is_current
    ) VALUES (
      ${uuid(submissionId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(templateVersionId)},
      ${uuid(entityId)}, ${uuid(periodId)}, ${uuid(SEED_IDS.scenarioPlan)},
      'DRAFT', TIMESTAMPTZ '2026-12-01 08:00:00+00', NULL,
      TIMESTAMPTZ '2026-12-01 08:00:00+00', 'UNIT', 1, NULL, TRUE
    )
  `.execute(database);

  for (const [index, value] of values.entries()) {
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value,
        value_type, updated_by, updated_at
      ) VALUES (
        ${uuid(submissionId)}, ${SHEET}, ${CELL_REFS[index]}, ${uuid(SEED_IDS.tenant)},
        ${String(value)}, 'NUMBER', 'period-fixture-user', TIMESTAMPTZ '2026-12-31 08:00:00+00'
      )
    `.execute(database);
  }

  if (state === 'UNDER_REVIEW') {
    const snapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version, created_at
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(submissionId)},
        ${uuid(templateVersionId)}, TIMESTAMPTZ '2026-12-31 08:00:00+00',
        '{"today":"2026-12-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO',
        TIMESTAMPTZ '2026-12-31 08:00:00+00'
      )
    `.execute(database);
    await sql`
      UPDATE submission
         SET snapshot_id = ${uuid(snapshotId)},
             state = 'UNDER_REVIEW',
             submitted_at = TIMESTAMPTZ '2026-12-01 08:00:00+00'
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(database);

    const { rows: [versionPair] } = await sql<{
      submission_tv_id: string;
      snapshot_tv_id: string;
    }>`
      SELECT submission.tv_id AS submission_tv_id, snapshot.tv_id AS snapshot_tv_id
        FROM submission
        JOIN derivation_snapshot snapshot
          ON snapshot.submission_id = submission.submission_id
         AND snapshot.tenant_id = submission.tenant_id
       WHERE submission.submission_id = ${uuid(submissionId)}
         AND submission.tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(database);
    expect(versionPair).toEqual({
      submission_tv_id: templateVersionId,
      snapshot_tv_id: templateVersionId,
    });
  }
}

async function approve(
  database: TideDatabase,
  fileStore: InMemoryWorkbookFileStore,
  submissionId: string,
  entityId: string = SEED_IDS.unitA,
): Promise<void> {
  const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
  const service = new SubmissionCommitService(
    repository,
    fileStore,
    () => new IdentityCalcEngine(),
  );
  await service.approve(submissionId, {
    userId: 'period-fixture-approver',
    entityId,
  }, { roleCode: 'UNIT_APPROVER' });
}

async function insertForeignChildDecoy(database: TideDatabase): Promise<void> {
  await sql`
    INSERT INTO tenant (tenant_id, code, name)
    VALUES (${uuid(FOREIGN_TENANT_ID)}, 'PERIOD_DECOY_TENANT', 'Period decoy tenant')
  `.execute(database);
  await sql`
    INSERT INTO period (
      period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed
    ) VALUES (
      ${uuid(FOREIGN_DECOY_PERIOD_ID)}, ${uuid(FOREIGN_TENANT_ID)}, 'MONTH', 'FOREIGN-2026-01',
      DATE '2026-01-01', DATE '2026-01-31', 2026, ${uuid(SEED_IDS.quarters[0])}, FALSE
    )
  `.execute(database);
}

function monthReadBinding(index: number): BindingRecord {
  return {
    bindingId: `00000000-0000-4000-8000-00000000cf${String(index + 3).padStart(2, '0')}`,
    tvId: CROSS_GRAIN_VERSION_ID,
    tenantId: SEED_IDS.tenant,
    sheetName: SHEET,
    cellRef: `R${index + 1}`,
    direction: 'READ',
    indicatorId: SEED_IDS.indicators.cashReceipts,
    dimTupleId: SEED_IDS.emptyTuple,
    periodOffset: index,
    periodGrain: 'MONTH',
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'forecast',
    currencyCode: 'VND',
    valueType: 'MONEY',
  };
}

describe('fact-owning period coordinates against PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let database: TideDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    database = testDatabase.database;
    fileStore = new InMemoryWorkbookFileStore(new Map([[WORKBOOK_FILE_ID, workbook]]));
    await insertTemplate(database);
    await insertCrossGrainTemplates(database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('rejects an owner whose +5 period is past the calendar with a located submit issue', async () => {
    await insertSubmission({
      database,
      submissionId: MISSING_SUBMISSION_ID,
      periodId: SEED_IDS.months2027[11],
      state: 'DRAFT',
    });

    const service = new SubmissionCommitService(
      new PostgresSubmissionRepository(database, SEED_IDS.tenant),
      fileStore,
      () => new IdentityCalcEngine(),
    );
    const error = await service.submit(MISSING_SUBMISSION_ID, {
      userId: 'period-fixture-user',
      entityId: SEED_IDS.unitA,
    }).catch((value: unknown) => value);

    expect(error).toBeInstanceOf(SubmissionCommitError);
    expect(error).toMatchObject({ code: 'MATERIALISE_FAILED' });
    expect((error as SubmissionCommitError).params).toEqual(expect.objectContaining({
      issueCodes: expect.arrayContaining(['PERIOD_OFFSET_OUT_OF_RANGE']),
      issues: expect.arrayContaining([expect.objectContaining({
        code: 'PERIOD_OFFSET_OUT_OF_RANGE',
        sheetName: SHEET,
        cellRef: 'G1',
      })]),
    }));
    const { rows: [state] } = await sql<{ state: string }>`
      SELECT state FROM submission WHERE submission_id = ${uuid(MISSING_SUBMISSION_ID)}
    `.execute(database);
    expect(state!.state).toBe('DRAFT');
  });

  it('writes an offset +3 owner at the third later period', async () => {
    await insertSubmission({
      database,
      submissionId: OFFSET_SUBMISSION_ID,
      periodId: SEED_IDS.months[0],
      state: 'UNDER_REVIEW',
      values: [100, 101, 102, 103, 104, 105],
    });
    await approve(database, fileStore, OFFSET_SUBMISSION_ID);

    const { rows: [fact] } = await sql<{ period_id: string; fiscal_year: number; value_num: string }>`
      SELECT period_id, fiscal_year, value_num::text
        FROM fact_value
       WHERE submission_id = ${uuid(OFFSET_SUBMISSION_ID)}
         AND component_key = 'forecast'
         AND period_id = ${uuid(SEED_IDS.months[3])}
    `.execute(database);
    expect(fact).toEqual({
      period_id: SEED_IDS.months[3],
      fiscal_year: 2026,
      value_num: '103.000000000',
    });
  });

  it('writes Q1 cross-grain offsets to the literal January through March ids', async () => {
    await insertForeignChildDecoy(database);
    await insertSubmission({
      database,
      submissionId: Q1_CROSS_GRAIN_SUBMISSION_ID,
      templateVersionId: CROSS_GRAIN_VERSION_ID,
      periodId: SEED_IDS.quarters[0],
      state: 'UNDER_REVIEW',
      values: [1101, 1102, 1103],
    });
    await approve(database, fileStore, Q1_CROSS_GRAIN_SUBMISSION_ID);

    const { rows } = await sql<{ period_id: string; value_num: string }>`
      SELECT period_id, value_num::text
        FROM fact_value
       WHERE submission_id = ${uuid(Q1_CROSS_GRAIN_SUBMISSION_ID)}
         AND component_key = 'forecast'
       ORDER BY period_id
    `.execute(database);
    expect(rows).toEqual([
      { period_id: SEED_IDS.months[0], value_num: '1101.000000000' },
      { period_id: SEED_IDS.months[1], value_num: '1102.000000000' },
      { period_id: SEED_IDS.months[2], value_num: '1103.000000000' },
    ]);
    expect(rows.some((row) => row.period_id === SEED_IDS.quarters[0])).toBe(false);
    expect(rows.some((row) => row.period_id === FOREIGN_DECOY_PERIOD_ID)).toBe(false);
  }, 60_000);

  it('uses Q2 descendants rather than the first three months of the fiscal year', async () => {
    await insertSubmission({
      database,
      submissionId: Q2_CROSS_GRAIN_SUBMISSION_ID,
      templateVersionId: CROSS_GRAIN_VERSION_ID,
      periodId: SEED_IDS.quarters[1],
      state: 'UNDER_REVIEW',
      values: [2201, 2202, 2203],
    });
    await approve(database, fileStore, Q2_CROSS_GRAIN_SUBMISSION_ID);

    const { rows } = await sql<{ period_id: string; value_num: string }>`
      SELECT period_id, value_num::text
        FROM fact_value
       WHERE submission_id = ${uuid(Q2_CROSS_GRAIN_SUBMISSION_ID)}
         AND component_key = 'forecast'
       ORDER BY period_id
    `.execute(database);
    expect(rows).toEqual([
      { period_id: SEED_IDS.months[3], value_num: '2201.000000000' },
      { period_id: SEED_IDS.months[4], value_num: '2202.000000000' },
      { period_id: SEED_IDS.months[5], value_num: '2203.000000000' },
    ]);
    expect(rows.some((row) => row.period_id === SEED_IDS.months[0])).toBe(false);
    expect(rows.some((row) => row.period_id === SEED_IDS.months[2])).toBe(false);
  }, 60_000);

  it('reads the three independently written Q1 month facts through the shared resolver', async () => {
    await insertSubmission({
      database,
      submissionId: READ_WRITE_SELF_CONTAINED_SUBMISSION_ID,
      templateVersionId: CROSS_GRAIN_VERSION_ID,
      periodId: SEED_IDS.quarters[0],
      entityId: SEED_IDS.unitC,
      state: 'UNDER_REVIEW',
      values: [4101, 4102, 4103],
    });
    await approve(database, fileStore, READ_WRITE_SELF_CONTAINED_SUBMISSION_ID, SEED_IDS.unitC);

    const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    const resolved = await repository.bindingRepository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.quarters[0],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2027-01-01T00:00:00.000Z'),
      bindings: [monthReadBinding(0), monthReadBinding(1), monthReadBinding(2)],
    });

    expect(resolved.map((row) => [row.bindingId, row.valueNum])).toEqual([
      ['00000000-0000-4000-8000-00000000cf03', '4101.000000000'],
      ['00000000-0000-4000-8000-00000000cf04', '4102.000000000'],
      ['00000000-0000-4000-8000-00000000cf05', '4103.000000000'],
    ]);
  }, 60_000);

  it('selects the exact monthly fact in cross-grain cell history', async () => {
    await insertSubmission({
      database,
      submissionId: CELL_HISTORY_CROSS_GRAIN_SUBMISSION_ID,
      templateVersionId: CROSS_GRAIN_VERSION_ID,
      periodId: SEED_IDS.quarters[0],
      entityId: SEED_IDS.unitB,
      state: 'DRAFT',
    });
    await database.insertInto('fact_value').values([
      {
        fact_id: '00000000-0000-4000-8000-00000000c50a',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitB,
        period_id: SEED_IDS.months[0],
        indicator_id: SEED_IDS.indicators.cashReceipts,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'forecast',
        value_num: '5101',
        currency_code: 'VND',
        valid_from: '2026-01-15T08:00:00.000Z',
        created_by: 'm5a-history-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000c50b',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitB,
        period_id: SEED_IDS.months[1],
        indicator_id: SEED_IDS.indicators.cashReceipts,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'forecast',
        value_num: '5102',
        currency_code: 'VND',
        valid_from: '2026-02-15T08:00:00.000Z',
        created_by: 'm5a-history-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
      {
        fact_id: '00000000-0000-4000-8000-00000000c50c',
        tenant_id: SEED_IDS.tenant,
        entity_id: SEED_IDS.unitB,
        period_id: SEED_IDS.months[2],
        indicator_id: SEED_IDS.indicators.cashReceipts,
        scenario_id: SEED_IDS.scenarioPlan,
        dim_tuple_id: SEED_IDS.emptyTuple,
        fiscal_year: 2026,
        source_type: 'INPUT',
        component_key: 'forecast',
        value_num: '5103',
        currency_code: 'VND',
        valid_from: '2026-03-15T08:00:00.000Z',
        created_by: 'm5a-history-fixture',
        submission_id: null,
        snapshot_id: null,
        reason: null,
      },
    ]).execute();

    const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    const submission = await repository.getSubmissionSummary(CELL_HISTORY_CROSS_GRAIN_SUBMISSION_ID);
    expect(submission).toBeDefined();
    const history = await repository.getCellHistory({
      submission: submission!,
      sheetName: SHEET,
      cellRef: 'B1',
    });

    expect(history).toMatchObject({
      submissionId: CELL_HISTORY_CROSS_GRAIN_SUBMISSION_ID,
      bindingId: CROSS_GRAIN_BINDING_IDS[0],
      totalValue: '5101.000000000',
      currencyCode: 'VND',
      components: [expect.objectContaining({
        sourceType: 'INPUT',
        componentKey: 'forecast',
        liveValue: '5101.000000000',
        rows: [expect.objectContaining({ value: '5101.000000000', isLive: true })],
      })],
    });
  }, 60_000);

  it('refuses Q1 month offset 3 without advancing or writing a fact', async () => {
    await insertSubmission({
      database,
      submissionId: OFFSET_OUT_OF_RANGE_SUBMISSION_ID,
      templateVersionId: OFFSET_OUT_OF_RANGE_VERSION_ID,
      periodId: SEED_IDS.quarters[0],
      state: 'DRAFT',
      values: [3301],
    });
    const service = new SubmissionCommitService(
      new PostgresSubmissionRepository(database, SEED_IDS.tenant),
      fileStore,
      () => new IdentityCalcEngine(),
    );
    const error = await service.submit(OFFSET_OUT_OF_RANGE_SUBMISSION_ID, {
      userId: 'period-fixture-user',
      entityId: SEED_IDS.unitA,
    }).catch((value: unknown) => value);

    expect(error).toBeInstanceOf(SubmissionCommitError);
    expect(error).toMatchObject({ code: 'MATERIALISE_FAILED' });
    expect((error as SubmissionCommitError).params).toEqual(expect.objectContaining({
      issueCodes: expect.arrayContaining(['PERIOD_OFFSET_OUT_OF_RANGE']),
      issues: expect.arrayContaining([expect.objectContaining({
        code: 'PERIOD_OFFSET_OUT_OF_RANGE',
        sheetName: SHEET,
        cellRef: 'B1',
      })]),
    }));
    const { rows: [state] } = await sql<{ state: string }>`
      SELECT state FROM submission WHERE submission_id = ${uuid(OFFSET_OUT_OF_RANGE_SUBMISSION_ID)}
    `.execute(database);
    expect(state!.state).toBe('DRAFT');
    const { rows: [facts] } = await sql<{ count: string }>`
      SELECT count(*)::text FROM fact_value WHERE submission_id = ${uuid(OFFSET_OUT_OF_RANGE_SUBMISSION_ID)}
    `.execute(database);
    expect(facts!.count).toBe('0');
  }, 60_000);


  // The one fixture that proves both users of the shared period rule agree.
  // Every other case here asserts the write side only, so a divergence between
  // reads and writes would leave them all green.
  it('resolves a reader at +3 onto what the owner at +3 wrote', async () => {
    const submissionId = '00000000-0000-4000-8000-00000000cf01';
    await insertSubmission({
      database,
      submissionId,
      periodId: SEED_IDS.months[6],
      entityId: SEED_IDS.unitA,
      state: 'UNDER_REVIEW',
      values: [700, 701, 702, 703, 704, 705],
    });
    await approve(database, fileStore, submissionId);

    const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    const resolved = await repository.bindingRepository.resolveFacts({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.months[6],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2027-01-01T00:00:00.000Z'),
      bindings: [{
        bindingId: '00000000-0000-4000-8000-00000000cf02',
        tenantId: SEED_IDS.tenant,
        tvId: TEMPLATE_VERSION_ID,
        sheetName: SHEET,
        cellRef: 'Z1',
        direction: 'READ',
        indicatorId: SEED_IDS.indicators.cashReceipts,
        dimTupleId: SEED_IDS.emptyTuple,
        periodOffset: 3,
        entityScope: 'SELF',
        inputMode: 'INPUT_ONLY',
        sourceType: null,
        componentKey: null,
        currencyCode: null,
        valueType: 'MONEY',
        periodGrain: null,
      }],
    });
    expect(resolved).toHaveLength(1);
    expect((resolved[0] as { valueNum?: string }).valueNum).toBe('703.000000000');
  }, 60_000);

  it('carries the resolved fiscal year across November into February', async () => {
    await insertSubmission({
      database,
      submissionId: CROSS_YEAR_SUBMISSION_ID,
      periodId: SEED_IDS.months[10],
      state: 'UNDER_REVIEW',
      values: [400, 401, 402, 403, 404, 405],
    });
    await approve(database, fileStore, CROSS_YEAR_SUBMISSION_ID);

    const { rows: [fact] } = await sql<{ period_id: string; fiscal_year: number; value_num: string }>`
      SELECT period_id, fiscal_year, value_num::text
        FROM fact_value
       WHERE submission_id = ${uuid(CROSS_YEAR_SUBMISSION_ID)}
         AND component_key = 'forecast'
         AND period_id = ${uuid(FUTURE_PERIOD_IDS[1])}
    `.execute(database);
    expect(fact).toEqual({
      period_id: FUTURE_PERIOD_IDS[1],
      fiscal_year: 2027,
      value_num: '403.000000000',
    });
    const { rows: [binding] } = await sql<{ period_grain: string | null }>`
      SELECT period_grain FROM cell_binding WHERE binding_id = ${uuid(BINDING_IDS[0])}
    `.execute(database);
    expect(binding!.period_grain).toBeNull();
  });

  it('resolves one and one hundred cross-grain bindings in exactly one statement each', async () => {
    let statements = 0;
    const countedDatabase = database.withPlugin({
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        statements += 1;
        return result;
      },
    });
    const repository = new PostgresSubmissionRepository(countedDatabase, SEED_IDS.tenant);
    const resolve = async (bindings: readonly BindingRecord[]) => repository.bindingRepository.resolveBindings({
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters[0],
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2027-01-01T00:00:00.000Z'),
      bindings,
    });

    await resolve([monthReadBinding(0)]);
    const one = statements;
    await resolve(Array.from({ length: 100 }, (_, index) => ({
      ...monthReadBinding(index % 3),
      bindingId: `00000000-0000-4000-8000-00000000d${String(index + 10).padStart(3, '0')}`,
      cellRef: `Q${index + 1}`,
    })));
    const hundred = statements - one;

    expect(one).toBeGreaterThan(0);
    expect(one).toBe(1);
    expect(hundred).toBe(1);
  }, 60_000);

  it('keeps offset zero at the submission period', async () => {
    await insertSubmission({
      database,
      submissionId: ZERO_OFFSET_SUBMISSION_ID,
      periodId: SEED_IDS.months[4],
      state: 'UNDER_REVIEW',
      values: [500, 501, 502, 503, 504, 505],
    });
    await approve(database, fileStore, ZERO_OFFSET_SUBMISSION_ID);

    const { rows: [fact] } = await sql<{ period_id: string; fiscal_year: number }>`
      SELECT period_id, fiscal_year
        FROM fact_value
       WHERE submission_id = ${uuid(ZERO_OFFSET_SUBMISSION_ID)}
         AND component_key = 'forecast'
         AND period_id = ${uuid(SEED_IDS.months[4])}
    `.execute(database);
    expect(fact).toEqual({ period_id: SEED_IDS.months[4], fiscal_year: 2026 });
  });

  it('keeps both rolling forecasts and makes the newer one current at the overlap', async () => {
    await insertSubmission({
      database,
      submissionId: ROLLING_FIRST_SUBMISSION_ID,
      periodId: SEED_IDS.months[10],
      state: 'UNDER_REVIEW',
      entityId: SEED_IDS.unitB,
      values: [1000, 1001, 1002, 1003, 1004, 1005],
    });
    await approve(database, fileStore, ROLLING_FIRST_SUBMISSION_ID, SEED_IDS.unitB);
    await sql`SELECT pg_sleep(0.01)`.execute(database);
    await insertSubmission({
      database,
      submissionId: ROLLING_SECOND_SUBMISSION_ID,
      periodId: SEED_IDS.months[11],
      state: 'UNDER_REVIEW',
      entityId: SEED_IDS.unitB,
      values: [2000, 2001, 2002, 2003, 2004, 2005],
    });
    await approve(database, fileStore, ROLLING_SECOND_SUBMISSION_ID, SEED_IDS.unitB);

    const { rows: [stored] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM fact_value
       WHERE entity_id = ${uuid(SEED_IDS.unitB)}
         AND period_id = ${uuid(FUTURE_PERIOD_IDS[3])}
         AND indicator_id = ${uuid(SEED_IDS.indicators.cashReceipts)}
         AND scenario_id = ${uuid(SEED_IDS.scenarioPlan)}
         AND dim_tuple_id = ${uuid(SEED_IDS.emptyTuple)}
         AND source_type = 'INPUT'
         AND component_key = 'forecast'
         AND currency_code = 'VND'
    `.execute(database);
    expect(Number(stored!.count)).toBe(2);

    const { rows: [current] } = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_current
       WHERE entity_id = ${uuid(SEED_IDS.unitB)}
         AND period_id = ${uuid(FUTURE_PERIOD_IDS[3])}
         AND indicator_id = ${uuid(SEED_IDS.indicators.cashReceipts)}
         AND scenario_id = ${uuid(SEED_IDS.scenarioPlan)}
         AND dim_tuple_id = ${uuid(SEED_IDS.emptyTuple)}
         AND source_type = 'INPUT'
         AND component_key = 'forecast'
         AND currency_code = 'VND'
    `.execute(database);
    expect(current!.value_num).toBe('2004.000000000');
  });
});
