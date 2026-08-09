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
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitError, SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const SHEET = 'PeriodFixture';
const TEMPLATE_ID = '00000000-0000-4000-8000-00000000c001';
const TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-00000000c002';
const WORKBOOK_FILE_ID = 'period-coordinate-workbook';
const BINDING_IDS = [
  '00000000-0000-4000-8000-00000000c101',
  '00000000-0000-4000-8000-00000000c102',
  '00000000-0000-4000-8000-00000000c103',
  '00000000-0000-4000-8000-00000000c104',
  '00000000-0000-4000-8000-00000000c105',
  '00000000-0000-4000-8000-00000000c106',
] as const;
const CELL_REFS = ['B1', 'C1', 'D1', 'E1', 'F1', 'G1'] as const;
const FUTURE_PERIOD_IDS = [
  '00000000-0000-4000-8000-00000000c201',
  '00000000-0000-4000-8000-00000000c202',
  '00000000-0000-4000-8000-00000000c203',
  '00000000-0000-4000-8000-00000000c204',
  '00000000-0000-4000-8000-00000000c205',
] as const;
const MISSING_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c301';
const OFFSET_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c302';
const CROSS_YEAR_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c303';
const ZERO_OFFSET_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c304';
const ROLLING_FIRST_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c305';
const ROLLING_SECOND_SUBMISSION_ID = '00000000-0000-4000-8000-00000000c306';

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
      ${uuid(TEMPLATE_VERSION_ID)}, ${uuid(TEMPLATE_ID)}, ${uuid(SEED_IDS.tenant)}, 1, 'PUBLISHED',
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
}

async function insertFuturePeriods(database: TideDatabase): Promise<void> {
  const periods = [
    ['2027-01', '2027-01-01', '2027-01-31'],
    ['2027-02', '2027-02-01', '2027-02-28'],
    ['2027-03', '2027-03-01', '2027-03-31'],
    ['2027-04', '2027-04-01', '2027-04-30'],
    ['2027-05', '2027-05-01', '2027-05-31'],
  ] as const;
  for (const [index, [code, start, end]] of periods.entries()) {
    await sql`
      INSERT INTO period (
        period_id, tenant_id, grain, code, start_date, end_date,
        fiscal_year, parent_period_id, is_closed
      ) VALUES (
        ${uuid(FUTURE_PERIOD_IDS[index]!)}, ${uuid(SEED_IDS.tenant)}, 'MONTH',
        ${code}, ${start}::date, ${end}::date, 2027, NULL, FALSE
      )
    `.execute(database);
  }
}

async function insertSubmission(input: {
  readonly database: TideDatabase;
  readonly submissionId: string;
  readonly periodId: string;
  readonly state: 'DRAFT' | 'UNDER_REVIEW';
  readonly entityId?: string;
  readonly values?: readonly number[];
}): Promise<void> {
  const { database, submissionId, periodId, state, entityId = SEED_IDS.unitA, values = [] } = input;
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, supersedes_id, is_current
    ) VALUES (
      ${uuid(submissionId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(TEMPLATE_VERSION_ID)},
      ${uuid(entityId)}, ${uuid(periodId)}, ${uuid(SEED_IDS.scenarioPlan)},
      ${state}, TIMESTAMPTZ '2026-12-01 08:00:00+00',
      ${state === 'UNDER_REVIEW' ? sql`TIMESTAMPTZ '2026-12-01 08:00:00+00'` : sql`NULL`},
      TIMESTAMPTZ '2026-12-01 08:00:00+00', 'UNIT', 1, NULL, TRUE
    )
  `.execute(database);

  if (state === 'UNDER_REVIEW') {
    const snapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version, created_at
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(submissionId)},
        ${uuid(TEMPLATE_VERSION_ID)}, TIMESTAMPTZ '2026-12-31 08:00:00+00',
        '{"today":"2026-12-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO',
        TIMESTAMPTZ '2026-12-31 08:00:00+00'
      )
    `.execute(database);
    await sql`
      UPDATE submission
         SET snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(database);
  }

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
  });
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
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('rejects an owner whose +5 period is past the calendar with a located submit issue', async () => {
    await insertSubmission({
      database,
      submissionId: MISSING_SUBMISSION_ID,
      periodId: SEED_IDS.months[11],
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
      } as never],
    });
    expect(resolved).toHaveLength(1);
    expect((resolved[0] as { valueNum?: string }).valueNum).toBe('703.000000000');
  }, 60_000);

  it('carries the resolved fiscal year across November into February', async () => {
    await insertFuturePeriods(database);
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
  });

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
