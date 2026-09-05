import { randomUUID } from 'node:crypto';

import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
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
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { DEMO_WORKBOOK, publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { submissionCommitHttpError } from '../src/http/api-errors';
import { SubmissionCommitError, SubmissionCommitService } from '../src/submission/commit.service';
import type { SubmissionRepository, SubmissionTransactionRepository } from '../src/submission/types';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const PRIMARY = {
  submissionId: '00000000-0000-4000-8000-00000000a901',
  snapshotId: '00000000-0000-4000-8000-00000000a911',
  inputFactId: '00000000-0000-4000-8000-00000000a921',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a922',
};

const CONCURRENT = {
  submissionId: '00000000-0000-4000-8000-00000000a902',
  snapshotId: '00000000-0000-4000-8000-00000000a912',
  inputFactId: '00000000-0000-4000-8000-00000000a923',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a924',
};

const BUDGET = {
  submissionId: '00000000-0000-4000-8000-00000000a903',
  snapshotId: '00000000-0000-4000-8000-00000000a913',
  inputFactId: '00000000-0000-4000-8000-00000000a925',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a926',
};

const MULTI = {
  submissionId: '00000000-0000-4000-8000-00000000a904',
  snapshotId: '00000000-0000-4000-8000-00000000a914',
  inputFactId: '00000000-0000-4000-8000-00000000a927',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a928',
};

const STALE_REASON = {
  submissionId: '00000000-0000-4000-8000-00000000a905',
  snapshotId: '00000000-0000-4000-8000-00000000a915',
  inputFactId: '00000000-0000-4000-8000-00000000a929',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a930',
};

const SUBMIT_STALE_REASON = {
  submissionId: '00000000-0000-4000-8000-00000000a906',
  snapshotId: '00000000-0000-4000-8000-00000000a916',
  inputFactId: '00000000-0000-4000-8000-00000000a931',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a932',
};

const UNIT_REASON = {
  submissionId: '00000000-0000-4000-8000-00000000a907',
  snapshotId: '00000000-0000-4000-8000-00000000a917',
  inputFactId: '00000000-0000-4000-8000-00000000a933',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a934',
};

const BINDING_REASON = {
  submissionId: '00000000-0000-4000-8000-00000000a908',
  snapshotId: '00000000-0000-4000-8000-00000000a918',
  inputFactId: '00000000-0000-4000-8000-00000000a935',
};

const RETURN_LOOP = {
  submissionId: '00000000-0000-4000-8000-00000000a909',
  snapshotId: '00000000-0000-4000-8000-00000000a919',
  inputFactId: '00000000-0000-4000-8000-00000000a936',
  adjustmentFactId: '00000000-0000-4000-8000-00000000a937',
};

const UNIT_APPROVER_AUTHORIZATION = { roleCode: 'UNIT_APPROVER' } as const;
const PARENT_APPROVER_AUTHORIZATION = { roleCode: 'PARENT_APPROVER' } as const;

const INVALID_VALUE = {
  submissionId: '00000000-0000-0000-0000-00000000a910',
  snapshotId: '00000000-0000-0000-0000-00000000a920',
  inputFactId: '00000000-0000-0000-0000-00000000a930',
  adjustmentFactId: '00000000-0000-0000-0000-00000000a931',
};

const VALID_VALUE = {
  submissionId: '00000000-0000-0000-0000-00000000a911',
  snapshotId: '00000000-0000-0000-0000-00000000a921',
  inputFactId: '00000000-0000-0000-0000-00000000a932',
  adjustmentFactId: '00000000-0000-0000-0000-00000000a933',
};

const PARTIAL_INPUT = {
  submissionId: '00000000-0000-0000-0000-00000000a912',
  snapshotId: '00000000-0000-0000-0000-00000000a922',
  inputFactId: '00000000-0000-0000-0000-00000000a942',
  adjustmentFactId: '00000000-0000-0000-0000-00000000a943',
};

const INVALID_INPUT_CELL = {
  submissionId: '00000000-0000-0000-0000-00000000a913',
  snapshotId: '00000000-0000-0000-0000-00000000a923',
  inputFactId: '00000000-0000-0000-0000-00000000a944',
  adjustmentFactId: '00000000-0000-0000-0000-00000000a945',
};

const INVALID_ADJUSTMENT_CELL = {
  submissionId: '00000000-0000-0000-0000-00000000a914',
  snapshotId: '00000000-0000-0000-0000-00000000a924',
  inputFactId: '00000000-0000-0000-0000-00000000a946',
  adjustmentFactId: '00000000-0000-0000-0000-00000000a947',
};

type ApprovalFixture =
  | typeof PRIMARY | typeof CONCURRENT | typeof BUDGET | typeof MULTI | typeof STALE_REASON
  | typeof SUBMIT_STALE_REASON | typeof UNIT_REASON | typeof RETURN_LOOP
  | typeof INVALID_VALUE | typeof VALID_VALUE | typeof PARTIAL_INPUT | typeof INVALID_INPUT_CELL
  | typeof INVALID_ADJUSTMENT_CELL;

const workbook: WorkbookDef = DEMO_WORKBOOK.def!;

interface TestSession extends CalcSession {
  readonly values: Map<string, CellValue>;
  disposed: boolean;
}

/** A test engine keeps the service contract real without changing calc-engine's public surface. */
class FixtureCalcEngine implements ICalcEngine {
  disposedSessions = 0;

  constructor(
    private readonly invalidCell?: string,
    private readonly preserveBlankInputs = false,
    private readonly preserveInputErrors = false,
    private readonly preserveBlankAdjustment = false,
  ) {}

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
    const active = this.active(session);
    const numberAt = (key: string): number => {
      const value = active.values.get(key);
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    };
    const key = (row: number, column: number) => cellKey({
      sheet: 'Dòng tiền',
      row: row - 1,
      col: column,
    });
    const adjustmentKey = key(32, 1);
    const adjustmentValue = active.values.get(adjustmentKey);
    const adjustmentError = this.preserveInputErrors
      && typeof adjustmentValue === 'object'
      && adjustmentValue !== null
      && 'kind' in adjustmentValue;
    if (!this.preserveBlankAdjustment && !adjustmentError && typeof adjustmentValue !== 'number') {
      active.values.set(adjustmentKey, 0);
    }
    let previousClosing = numberAt(key(4, 1));
    for (let column = 1; column <= 6; column += 1) {
      const opening = previousClosing;
      const receipts = numberAt(key(7, column));
      const supplierPayments = numberAt(key(8, column));
      const payroll = numberAt(key(9, column));
      const tax = numberAt(key(10, column));
      const otherPayments = numberAt(key(11, column));
      const assetDisposal = numberAt(key(15, column));
      const capex = numberAt(key(16, column));
      const loanDrawdown = numberAt(key(20, column));
      const principal = numberAt(key(21, column));
      const minBuffer = numberAt(key(28, column));
      for (const row of [7, 8, 9, 10, 11, 15, 16, 20]) {
        const inputKey = key(row, column);
        const currentValue = active.values.get(inputKey);
        if (
          this.preserveInputErrors
          && typeof currentValue === 'object'
          && currentValue !== null
          && 'kind' in currentValue
        ) {
          continue;
        }
        if (this.preserveBlankInputs && inputKey !== key(7, 1)) {
          // This fixture models a user leaving every INPUT cell except B7 blank.
          active.values.set(inputKey, null);
        } else if (!this.preserveBlankInputs && typeof active.values.get(inputKey) !== 'number') {
          active.values.set(inputKey, 0);
        }
      }
      const operatingNet = receipts - supplierPayments - payroll - tax - otherPayments;
      const investingNet = assetDisposal - capex;
      const financingNet = loanDrawdown - principal;
      const netMovement = operatingNet + investingNet + financingNet;
      const closing = opening + netMovement;
      const fundingNeed = closing < minBuffer ? minBuffer - closing : 0;
      active.values.set(key(4, column), opening);
      active.values.set(key(12, column), operatingNet);
      active.values.set(key(17, column), investingNet);
      active.values.set(key(23, column), financingNet);
      active.values.set(key(25, column), netMovement);
      active.values.set(key(26, column), closing);
      active.values.set(key(29, column), fundingNeed);
      active.values.set(key(21, column), principal);
      active.values.set(key(28, column), minBuffer);
      previousClosing = closing;
    }
    active.values.set(key(33, 1), numberAt(key(31, 1)) - numberAt(key(4, 1)));
    if (this.invalidCell === 'Dòng tiền!25:1') {
      active.values.set(this.invalidCell, null);
    }
    return new Map(active.values);
  }

  getValue(session: CalcSession, addr: CellAddr): CellValue {
    return this.active(session).values.get(cellKey(addr)) ?? null;
  }

  getFormula(_session: CalcSession, addr: CellAddr): string | null {
    return workbook.sheets[0]?.cells.find((cell) => cellKey(cell.addr) === cellKey(addr))?.formula ?? null;
  }

  dispose(session: CalcSession): void {
    const active = this.active(session);
    active.disposed = true;
    this.disposedSessions += 1;
  }

  private active(session: CalcSession): TestSession {
    const active = session as TestSession;
    if (active.disposed) throw new Error('Fixture session was disposed.');
    return active;
  }
}

function fixtureEntity(fixture: ApprovalFixture): string {
  if (fixture === PRIMARY) return SEED_IDS.unitA;
  if (fixture === CONCURRENT) return SEED_IDS.unitB;
  if (fixture === MULTI) return SEED_IDS.unitC;
  if (
    fixture === STALE_REASON
    || fixture === SUBMIT_STALE_REASON
    || fixture === UNIT_REASON
    || fixture === RETURN_LOOP
    || fixture === INVALID_VALUE
    || fixture === VALID_VALUE
    || fixture === PARTIAL_INPUT
    || fixture === INVALID_INPUT_CELL
    || fixture === INVALID_ADJUSTMENT_CELL
  ) {
    return SEED_IDS.unitA;
  }
  return SEED_IDS.parent;
}

function fixturePeriod(fixture: ApprovalFixture): string {
  if (fixture === PRIMARY) return SEED_IDS.months[1];
  if (fixture === CONCURRENT) return SEED_IDS.months[2];
  if (fixture === MULTI) return SEED_IDS.months[4];
  if (fixture === STALE_REASON) return SEED_IDS.months[5];
  if (fixture === SUBMIT_STALE_REASON) return SEED_IDS.months[6];
  if (fixture === UNIT_REASON) return SEED_IDS.months[7];
  if (fixture === RETURN_LOOP) return SEED_IDS.months[9];
  if (fixture === INVALID_VALUE) return SEED_IDS.months[10];
  if (fixture === VALID_VALUE) return SEED_IDS.months[11];
  if (fixture === PARTIAL_INPUT) return SEED_IDS.months[2];
  if (fixture === INVALID_INPUT_CELL) return SEED_IDS.months[2];
  if (fixture === INVALID_ADJUSTMENT_CELL) return SEED_IDS.months[3];
  return SEED_IDS.months[3];
}

async function insertBindingReasonFixture(database: TideDatabase): Promise<void> {
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, is_current
    ) VALUES (
      ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)}, ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.months[8]}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      'DRAFT', TIMESTAMPTZ '2026-02-04 08:00:00+00',
      TIMESTAMPTZ '2026-02-03 08:00:00+00', TIMESTAMPTZ '2026-02-03 08:00:00+00',
      'UNIT', 1, TRUE
    )
  `.execute(database);
  await sql`
    INSERT INTO derivation_snapshot (
      snapshot_id, tenant_id, submission_id, tv_id, fact_watermark, eval_context,
      fx_rate_scenario, calendar_version, created_at
    ) VALUES (
      ${sql.raw(`'${BINDING_REASON.snapshotId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)},
      TIMESTAMPTZ '2026-02-02 08:00:00+00', '{"today":"2026-02-02"}'::jsonb,
      'PLAN-DEFAULT', '2026-DEMO', TIMESTAMPTZ '2026-02-02 08:00:00+00'
    )
  `.execute(database);
  await sql`
    UPDATE submission
       SET snapshot_id = ${sql.raw(`'${BINDING_REASON.snapshotId}'::uuid`)}
     WHERE submission_id = ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}
  `.execute(database);
  await sql`
    INSERT INTO submission_cell_value (
      submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type,
      updated_by, updated_at, reason
    ) VALUES
      (${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}, 'Dòng tiền', 'B31',
       ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, NULL, 'NUMBER', 'fixture-owner',
       TIMESTAMPTZ '2026-02-03 08:00:00+00', NULL),
      (${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}, 'Dòng tiền', 'B32',
       ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, NULL, 'NUMBER', 'fixture-owner',
       TIMESTAMPTZ '2026-02-03 08:00:00+00', NULL)
  `.execute(database);
  // 0027 refuses a cell write to a submission that is not DRAFT or RETURNED,
  // so the fixture types first and moves the state afterwards — the order the
  // product itself works in.
  await sql`
    UPDATE submission
       SET state = 'UNDER_REVIEW'
     WHERE submission_id = ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}
  `.execute(database);
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES (
      ${sql.raw(`'${BINDING_REASON.inputFactId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[8]}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'opening-balance',
      123, 'VND', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'fixture-owner',
      ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}, ${sql.raw(`'${BINDING_REASON.snapshotId}'::uuid`)}, NULL
    )
  `.execute(database);
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES (
      ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[7]}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.indicators.cashClosing}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'DERIVED', 'closing-balance',
      123, 'VND', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'fixture-owner',
      ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}, ${sql.raw(`'${BINDING_REASON.snapshotId}'::uuid`)}, NULL
    )
  `.execute(database);
}

async function insertApprovalFixture(
  database: TideDatabase,
  fixture: ApprovalFixture,
): Promise<void> {
  const entityId = fixtureEntity(fixture);
  const periodId = fixturePeriod(fixture);
  const periodIndex = SEED_IDS.months.findIndex((month) => month === periodId);
  const priorPeriodId = periodIndex === 0 ? SEED_IDS.priorMonth : SEED_IDS.months[periodIndex - 1]!;
  const snapshotWatermark = fixture === PARTIAL_INPUT
    ? '2026-12-31 08:00:00+00'
    : '2026-02-02 08:00:00+00';
  const priorClosingValidFrom = fixture === PARTIAL_INPUT
    ? '2026-03-01 08:00:00+00'
    : '2026-02-01 08:00:00+00';
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, is_current
    ) VALUES (
      ${sql.raw(`'${fixture.submissionId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)}, ${sql.raw(`'${entityId}'::uuid`)},
      ${sql.raw(`'${periodId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      'DRAFT', TIMESTAMPTZ '2026-02-04 08:00:00+00',
      TIMESTAMPTZ '2026-02-03 08:00:00+00', TIMESTAMPTZ '2026-02-03 08:00:00+00',
      'UNIT', 1, TRUE
    )
  `.execute(database);
  await sql`
    INSERT INTO derivation_snapshot (
      snapshot_id, tenant_id, submission_id, tv_id, fact_watermark, eval_context,
      fx_rate_scenario, calendar_version, created_at
    ) VALUES (
      ${sql.raw(`'${fixture.snapshotId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${fixture.submissionId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)},
      ${snapshotWatermark}::timestamptz, '{"today":"2026-02-02"}'::jsonb,
      'PLAN-DEFAULT', '2026-DEMO', TIMESTAMPTZ '2026-02-02 08:00:00+00'
    )
  `.execute(database);
  await sql`
    UPDATE submission
       SET snapshot_id = ${sql.raw(`'${fixture.snapshotId}'::uuid`)}
     WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
  `.execute(database);
  await sql`
    INSERT INTO submission_cell_value (
      submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type,
      updated_by, updated_at
    ) VALUES
      (${sql.raw(`'${fixture.submissionId}'::uuid`)}, 'Dòng tiền', 'B32',
       ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, '7', 'NUMBER', 'fixture-owner',
       TIMESTAMPTZ '2026-02-03 08:00:00+00'),
      (${sql.raw(`'${fixture.submissionId}'::uuid`)}, 'Dòng tiền', 'B25',
       ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, '-999', 'NUMBER', 'fixture-owner',
       TIMESTAMPTZ '2026-02-03 08:00:00+00'),
      (${sql.raw(`'${fixture.submissionId}'::uuid`)}, 'Dòng tiền', 'B7',
       ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, '0', 'NUMBER', 'fixture-owner',
       TIMESTAMPTZ '2026-02-03 08:00:00+00'),
      (${sql.raw(`'${fixture.submissionId}'::uuid`)}, 'Dòng tiền', 'B17',
       ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, '0', 'NUMBER', 'fixture-owner',
       TIMESTAMPTZ '2026-02-03 08:00:00+00')
  `.execute(database);
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES
      (${sql.raw(`'${fixture.inputFactId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${entityId}'::uuid`)}, ${sql.raw(`'${periodId}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'opening-balance',
       123, 'VND', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'fixture-owner',
       ${sql.raw(`'${fixture.submissionId}'::uuid`)}, ${sql.raw(`'${fixture.snapshotId}'::uuid`)}, NULL),
      (${sql.raw(`'${fixture.adjustmentFactId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${entityId}'::uuid`)}, ${sql.raw(`'${periodId}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'ADJUSTMENT', 'legacy-coefficient',
       7, 'VND', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'fixture-owner',
       ${sql.raw(`'${fixture.submissionId}'::uuid`)}, ${sql.raw(`'${fixture.snapshotId}'::uuid`)},
       'UNVERIFIED: inherited legacy coefficient; source meaning is unknown.'),
      (${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${entityId}'::uuid`)}, ${sql.raw(`'${priorPeriodId}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashClosing}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'DERIVED', 'closing-balance',
       123, 'VND', ${priorClosingValidFrom}::timestamptz, 'fixture-owner',
       ${sql.raw(`'${fixture.submissionId}'::uuid`)}, ${sql.raw(`'${fixture.snapshotId}'::uuid`)}, NULL)
  `.execute(database);

  if (fixture === PARTIAL_INPUT) {
    // The seeded February coordinate has a second live component worth
    // 22,000,000. A zero correction keeps this fixture's carry-forward at
    // exactly 123 without deleting or updating the INSERT-only fact history.
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${entityId}'::uuid`)}, ${sql.raw(`'${priorPeriodId}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.indicators.cashClosing}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'ADJUSTMENT', 'late-closing-adjustment',
        0, 'VND', TIMESTAMPTZ '2026-03-01 08:01:00+00', 'fixture-owner',
        ${sql.raw(`'${fixture.submissionId}'::uuid`)}, ${sql.raw(`'${fixture.snapshotId}'::uuid`)},
        'Fixture correction keeps the carry-forward coordinate deterministic.')
    `.execute(database);
    await sql`
      UPDATE submission_cell_value
         SET raw_value = '100000000'
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
         AND cell_ref = 'B7'
    `.execute(database);
  }
  if (fixture === INVALID_INPUT_CELL) {
    await sql`
      UPDATE submission_cell_value
         SET raw_value = 'abc'
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
         AND cell_ref = 'B7'
    `.execute(database);
  }
  if (fixture === INVALID_ADJUSTMENT_CELL) {
    await sql`
      UPDATE submission_cell_value
         SET raw_value = 'abc', reason = 'Invalid adjustment fixture.'
       WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
         AND cell_ref = 'B32'
    `.execute(database);
  }
  // 0027 refuses a cell write to a submission that is not DRAFT or RETURNED,
  // so the fixture types first and moves the state afterwards — the order the
  // product itself works in.
  await sql`
    UPDATE submission
       SET state = 'UNDER_REVIEW'
     WHERE submission_id = ${sql.raw(`'${fixture.submissionId}'::uuid`)}
  `.execute(database);
}

/**
 * Change a typed figure after the form has left the unit's hands.
 *
 * 0027 refuses exactly this: a cell write to a submission that is not DRAFT or
 * RETURNED. The fixtures below need it anyway, because what they are testing
 * is what approval does when the stored figure and the stored reason disagree
 * — a state the product can no longer reach, and reaching it is the fixture's
 * job. The state is stepped back and restored around the write, so the
 * submission is exactly as it was.
 */
async function rewritingCellsOutsideDraft<T>(
  database: TideDatabase,
  submissionId: string,
  run: () => Promise<T>,
): Promise<T> {
  const { rows: [before] } = await sql<{ state: string }>`
    SELECT state FROM submission WHERE submission_id = ${sql.raw(`'${submissionId}'::uuid`)}
  `.execute(database);
  if (!before) throw new Error(`Fixture submission ${submissionId} was not found.`);
  await sql`
    UPDATE submission SET state = 'DRAFT' WHERE submission_id = ${sql.raw(`'${submissionId}'::uuid`)}
  `.execute(database);
  try {
    return await run();
  } finally {
    await sql`
      UPDATE submission SET state = ${before.state}
       WHERE submission_id = ${sql.raw(`'${submissionId}'::uuid`)}
    `.execute(database);
  }
}

describe('submission submit and approve against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let database: TideDatabase;
  let engine: FixtureCalcEngine;
  let fileStore: InMemoryWorkbookFileStore;

  function service(
    databaseForService = database,
    engineForService = engine,
    repositoryForService?: SubmissionRepository,
  ): SubmissionCommitService {
    return new SubmissionCommitService(
      repositoryForService ?? new PostgresSubmissionRepository(databaseForService, SEED_IDS.tenant),
      fileStore,
      () => engineForService,
    );
  }

  function approvalBarrierRepository(): SubmissionRepository {
    const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    let arrivals = 0;
    let release!: () => void;
    const bothApprovalsAtCas = new Promise<void>((resolve) => { release = resolve; });

    return {
      withTransaction<T>(callback: (transaction: SubmissionTransactionRepository) => Promise<T>): Promise<T> {
        return repository.withTransaction((transaction) => callback(new Proxy(transaction, {
          get(target, property, receiver) {
            if (property !== 'compareAndSetState') {
              return Reflect.get(target, property, receiver);
            }
            return async (input: Parameters<SubmissionTransactionRepository['compareAndSetState']>[0]) => {
              arrivals += 1;
              if (arrivals === 2) release();
              await bothApprovalsAtCas;
              return target.compareAndSetState(input);
            };
          },
        }) as SubmissionTransactionRepository));
      },
    };
  }

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    database = testDatabase.database;
    engine = new FixtureCalcEngine();
    await publishDemoWorkbook(database, new InMemoryWorkbookFileStore());
    fileStore = new InMemoryWorkbookFileStore(new Map([
      ['seed-workbook-cashflow-v2', workbook],
    ]));
    await insertApprovalFixture(database, PRIMARY);
    await insertApprovalFixture(database, CONCURRENT);
    await insertApprovalFixture(database, BUDGET);
    await insertApprovalFixture(database, MULTI);
    await insertApprovalFixture(database, SUBMIT_STALE_REASON);
    await insertApprovalFixture(database, UNIT_REASON);
    await insertApprovalFixture(database, RETURN_LOOP);
    await insertApprovalFixture(database, INVALID_VALUE);
    await insertApprovalFixture(database, VALID_VALUE);
    await insertApprovalFixture(database, INVALID_ADJUSTMENT_CELL);
    await insertBindingReasonFixture(database);
    await sql`
      UPDATE submission
         SET state = 'DRAFT', snapshot_id = NULL, submitted_at = NULL
       WHERE submission_id = ${sql.raw(`'${SUBMIT_STALE_REASON.submissionId}'::uuid`)}
    `.execute(database);
    await sql`
      UPDATE submission_cell_value
         SET raw_value = '4242', reason = NULL
       WHERE submission_id = ${sql.raw(`'${SUBMIT_STALE_REASON.submissionId}'::uuid`)}
         AND cell_ref = 'B32'
    `.execute(database);
    await rewritingCellsOutsideDraft(database, UNIT_REASON.submissionId, async () => {
      await sql`
        UPDATE submission_cell_value
           SET raw_value = '4242', reason = 'Unit-specific explanation for the changed adjustment.'
         WHERE submission_id = ${sql.raw(`'${UNIT_REASON.submissionId}'::uuid`)}
           AND cell_ref = 'B32'
      `.execute(database);
    });
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('pins a fresh snapshot when a DRAFT is submitted', async () => {
    const submitToken = '00000000-0000-4000-8000-00000000b201';
    const result = await service().submit(SEED_IDS.submissions.unitA, {
      userId: 'unit-a-preparer',
      entityId: SEED_IDS.unitA,
    }, 'Fixture snapshot submit is below the configured cash buffer.', submitToken);
    const retry = await service().submit(SEED_IDS.submissions.unitA, {
      userId: 'unit-a-preparer',
      entityId: SEED_IDS.unitA,
    }, 'Fixture snapshot submit is below the configured cash buffer.', submitToken);
    expect(retry.event?.eventId).toBe(submitToken);
    const { rows: [row] } = await sql<{
      state: string;
      snapshot_id: string;
      fact_watermark: Date;
      today: string;
      event_count: string;
    }>`
      SELECT s.state, s.snapshot_id, snapshot.fact_watermark,
             snapshot.eval_context ->> 'today' AS today,
             (SELECT count(*) FROM submission_event e WHERE e.submission_id = s.submission_id) AS event_count
        FROM submission s
        JOIN derivation_snapshot snapshot ON snapshot.snapshot_id = s.snapshot_id
       WHERE s.submission_id = ${sql.raw(`'${SEED_IDS.submissions.unitA}'::uuid`)}
    `.execute(database);
    expect(result.snapshotId).toBe(row!.snapshot_id);
    expect(row!.state).toBe('SUBMITTED');
    expect(row!.fact_watermark).toBeInstanceOf(Date);
    expect(row!.today).toMatch(/^20\d\d-\d\d-\d\d$/);
    // The seeded issuance event plus the durable PROCESSING claim and final
    // submit event are expected; the retry above must add none.
    expect(Number(row!.event_count)).toBe(3);
  });

  it('approves with server values, pins the watermark, writes facts, and audits the decision', async () => {
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[1]}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'opening-balance',
        999, 'VND', TIMESTAMPTZ '2026-02-03 08:00:00+00', 'post-snapshot', NULL, NULL, NULL
      )
    `.execute(database);

    const result = await service().approve(PRIMARY.submissionId, {
      userId: 'unit-a-approver',
      entityId: SEED_IDS.unitA,
    }, UNIT_APPROVER_AUTHORIZATION, 'Approved after server recalculation.');
    expect(result.factsWritten).toBe(97);
    // The submit guard now owns and disposes one server recalculation session
    // before approve creates its own authoritative calculation session.
    expect(engine.disposedSessions).toBe(2);

    const { rows: facts } = await sql<{
      source_type: string;
      component_key: string;
      value_num: string;
      reason: string | null;
    }>`
      SELECT source_type, component_key, value_num::text, reason
        FROM fact_value
       WHERE submission_id = ${sql.raw(`'${PRIMARY.submissionId}'::uuid`)}
         AND created_by = 'unit-a-approver'
       ORDER BY source_type, component_key
    `.execute(database);
    expect(facts).toHaveLength(97);
    expect(facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ source_type: 'ADJUSTMENT', component_key: 'legacy-coefficient', value_num: '7.000000000' }),
      expect.objectContaining({ source_type: 'DERIVED', component_key: 'closing-balance', value_num: '123.000000000' }),
      expect.objectContaining({ source_type: 'DERIVED', component_key: 'net-movement', value_num: '0.000000000' }),
      expect.objectContaining({ source_type: 'INPUT', component_key: 'outflow', value_num: '0.000000000' }),
      expect.objectContaining({ source_type: 'INPUT', component_key: 'receipts', value_num: '0.000000000' }),
    ]));
    expect(facts.find((fact) => fact.source_type === 'ADJUSTMENT')?.reason).toMatch(/unverified/i);

    const { rows: [cell] } = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_cell
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND entity_id = ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)}
         AND period_id = ${sql.raw(`'${SEED_IDS.months[1]}'::uuid`)}
         AND indicator_id = ${sql.raw(`'${SEED_IDS.indicators.cashNet}'::uuid`)}
         AND scenario_id = ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)}
         AND dim_tuple_id = ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}
         AND currency_code = 'VND'
    `.execute(database);
    expect(Number(cell!.value_num)).toBe(0);

    const { rows: [posted] } = await sql<{ raw_value: string }>`
      SELECT raw_value FROM submission_cell_value
       WHERE submission_id = ${sql.raw(`'${PRIMARY.submissionId}'::uuid`)} AND cell_ref = 'B25'
    `.execute(database);
    expect(Number(posted!.raw_value)).toBe(-999);
    expect(Number(facts.find((fact) => fact.source_type === 'DERIVED')!.value_num)).not.toBe(Number(posted!.raw_value));

    const { rows: [audit] } = await sql<{
      action: string;
      actor: string;
      object_type: string;
      object_id: string;
      payload: { snapshotId: string; factCount: number };
      prev_hash: string;
      entry_hash: string;
      seq: string;
    }>`
      SELECT seq, action, actor, object_type, object_id, payload, prev_hash, entry_hash
        FROM audit_log
       WHERE object_id = ${PRIMARY.submissionId}
       ORDER BY seq DESC
       LIMIT 1
    `.execute(database);
    expect(audit).toEqual(expect.objectContaining({
      action: 'SUBMISSION_APPROVED',
      actor: 'unit-a-approver',
      object_type: 'submission',
      object_id: PRIMARY.submissionId,
    }));
    expect(audit!.payload).toEqual({ snapshotId: PRIMARY.snapshotId, factCount: 97 });
    expect(audit!.entry_hash).toMatch(/^[0-9a-f]{64}$/);
    const { rows: [previousAudit] } = await sql<{ entry_hash: string }>`
      SELECT entry_hash
        FROM audit_log
       WHERE seq < ${audit!.seq}
       ORDER BY seq DESC
       LIMIT 1
    `.execute(database);
    expect(previousAudit).toBeDefined();
    expect(audit!.prev_hash).toBe(previousAudit!.entry_hash);
  });

  it('lets one concurrent approval win and refuses the second and every later retry', async () => {
    const barrier = approvalBarrierRepository();
    const results = await Promise.allSettled([
      service(database, engine, barrier).approve(CONCURRENT.submissionId, {
        userId: 'concurrent-approver-a',
        entityId: SEED_IDS.unitB,
      }, UNIT_APPROVER_AUTHORIZATION),
      service(database, engine, barrier).approve(CONCURRENT.submissionId, {
        userId: 'concurrent-approver-b',
        entityId: SEED_IDS.unitB,
      }, UNIT_APPROVER_AUTHORIZATION),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(SubmissionCommitError);
    expect(((rejected as PromiseRejectedResult).reason as SubmissionCommitError).code).toBe('CONFLICT');

    const { rows: [beforeRetry] } = await sql<{ count: string }>`
      SELECT count(*) FROM fact_value
       WHERE submission_id = ${sql.raw(`'${CONCURRENT.submissionId}'::uuid`)}
         AND created_by LIKE 'concurrent-approver-%'
    `.execute(database);
    expect(Number(beforeRetry!.count)).toBe(97);

    await expect(service().approve(CONCURRENT.submissionId, {
      userId: 'concurrent-approver-late',
      entityId: SEED_IDS.unitB,
    }, UNIT_APPROVER_AUTHORIZATION)).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });

    const { rows: [afterRetry] } = await sql<{ count: string }>`
      SELECT count(*) FROM fact_value
       WHERE submission_id = ${sql.raw(`'${CONCURRENT.submissionId}'::uuid`)}
         AND created_by LIKE 'concurrent-approver-%'
    `.execute(database);
    expect(Number(afterRetry!.count)).toBe(Number(beforeRetry!.count));

    const { rows: [cell] } = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_cell
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND entity_id = ${sql.raw(`'${SEED_IDS.unitB}'::uuid`)}
         AND period_id = ${sql.raw(`'${SEED_IDS.months[2]}'::uuid`)}
         AND indicator_id = ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}
         AND scenario_id = ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)}
         AND dim_tuple_id = ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}
         AND currency_code = 'VND'
    `.execute(database);
    expect(Number(cell!.value_num)).toBe(130);
  });

  it('refuses an unresolved multi-currency materialisation before writing anything', async () => {
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[4]}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.indicators.cashOpening}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'opening-balance',
        123, 'USD', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'multi-currency-fixture', NULL, NULL, NULL
      )
    `.execute(database);

    await expect(service().approve(MULTI.submissionId, {
      userId: 'multi-currency-approver',
      entityId: SEED_IDS.unitC,
    }, UNIT_APPROVER_AUTHORIZATION)).rejects.toMatchObject({ code: 'MATERIALISE_FAILED' });

    const { rows: [state] } = await sql<{ state: string; fact_count: string }>`
      SELECT s.state,
             (SELECT count(*) FROM fact_value
               WHERE submission_id = ${sql.raw(`'${MULTI.submissionId}'::uuid`)}
                 AND created_by = 'multi-currency-approver') AS fact_count
        FROM submission s
       WHERE s.submission_id = ${sql.raw(`'${MULTI.submissionId}'::uuid`)}
    `.execute(database);
    expect(state).toEqual({ state: 'UNDER_REVIEW', fact_count: '0' });
  });

  it('keeps VALUE_INVALID at 422 and identifies the derived cell that failed', async () => {
    let thrown: unknown;
    try {
      await service(database, new FixtureCalcEngine('Dòng tiền!25:1')).approve(INVALID_VALUE.submissionId, {
        userId: 'invalid-value-approver',
        entityId: SEED_IDS.unitA,
      }, UNIT_APPROVER_AUTHORIZATION);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(SubmissionCommitError);
    const httpError = submissionCommitHttpError(thrown as SubmissionCommitError);
    expect(httpError.getStatus()).toBe(422);
    expect(httpError.getResponse()).toEqual({
      error: {
        code: 'VALUE_INVALID',
        messageKey: 'submission.error.valueInvalid',
        params: {
          bindingId: expect.any(String),
          sheetName: 'Dòng tiền',
          cellRef: 'B26',
          cell: 'Dòng tiền!B26',
        },
      },
    });
  });

  it('still approves the same workbook shape when the derived cell computes', async () => {
    const result = await service(database, new FixtureCalcEngine()).approve(VALID_VALUE.submissionId, {
      userId: 'valid-value-approver',
      entityId: SEED_IDS.unitA,
    }, UNIT_APPROVER_AUTHORIZATION);
    expect(result.factsWritten).toBe(97);
  });

  it('approves one filled INPUT cell, skips untouched INPUT facts, and carries blanks as zero', async () => {
    const partialDatabase = await createTestDatabase();
    const partialFileStore = new InMemoryWorkbookFileStore();
    try {
      await publishDemoWorkbook(partialDatabase.database, partialFileStore);
      await insertApprovalFixture(partialDatabase.database, PARTIAL_INPUT);

      const partialRepository = new PostgresSubmissionRepository(partialDatabase.database, SEED_IDS.tenant);
      const partialEngine = new FixtureCalcEngine(undefined, true);
      const partialService = new SubmissionCommitService(
        partialRepository,
        partialFileStore,
        () => partialEngine,
      );
      const result = await partialService.approve(PARTIAL_INPUT.submissionId, {
        userId: 'partial-input-approver',
        entityId: SEED_IDS.unitA,
      }, UNIT_APPROVER_AUTHORIZATION);
      expect(result.event?.toState).toBe('APPROVED');

      const { rows: inputFacts } = await sql<{
        component_key: string;
        value_num: string;
      }>`
        SELECT component_key, value_num::text
         FROM fact_value
         WHERE submission_id = ${sql.raw(`'${PARTIAL_INPUT.submissionId}'::uuid`)}
           AND source_type = 'INPUT'
           AND created_by = 'partial-input-approver'
         ORDER BY component_key
      `.execute(partialDatabase.database);
      expect(inputFacts).toEqual([{ component_key: 'receipts', value_num: '100000000.000000000' }]);

      const { rows: closingFacts } = await sql<{
        period_id: string;
        value_num: string;
      }>`
        SELECT f.period_id, f.value_num::text
         FROM fact_value f
         JOIN period p ON p.period_id = f.period_id AND p.tenant_id = f.tenant_id
         WHERE f.submission_id = ${sql.raw(`'${PARTIAL_INPUT.submissionId}'::uuid`)}
           AND f.source_type = 'DERIVED'
           AND f.component_key = 'closing-balance'
           AND f.created_by = 'partial-input-approver'
         ORDER BY p.start_date
      `.execute(partialDatabase.database);
      expect(closingFacts).toHaveLength(6);
      // B7 is the only filled INPUT: 100,000,000. The other INPUT cells are
      // null and contribute zero; seeded principal remains an outflow. The
      // first opening is the fixture's 123, then each opening is the prior
      // closing. The six principal values are 111001010, 112001013,
      // 113001016, 114001019, 115001022 and 116001025.
      expect(closingFacts.map((row) => row.value_num)).toEqual([
        '-11000887.000000000',
        '-123001900.000000000',
        '-236002916.000000000',
        '-350003935.000000000',
        '-465004957.000000000',
        '-581005982.000000000',
      ]);
    } finally {
      await partialDatabase.cleanup();
    }
  });

  it('refuses a non-numeric INPUT cell with its cell location', async () => {
    const invalidDatabase = await createTestDatabase();
    const invalidFileStore = new InMemoryWorkbookFileStore();
    try {
      await publishDemoWorkbook(invalidDatabase.database, invalidFileStore);
      await insertApprovalFixture(invalidDatabase.database, INVALID_INPUT_CELL);

      const invalidRepository = new PostgresSubmissionRepository(invalidDatabase.database, SEED_IDS.tenant);
      const invalidService = new SubmissionCommitService(
        invalidRepository,
        invalidFileStore,
        () => new FixtureCalcEngine(undefined, false, true),
      );
      await expect(invalidService.approve(INVALID_INPUT_CELL.submissionId, {
        userId: 'invalid-input-approver',
        entityId: SEED_IDS.unitA,
      }, UNIT_APPROVER_AUTHORIZATION)).rejects.toMatchObject({
        code: 'VALUE_INVALID',
        params: {
          sheetName: 'Dòng tiền',
          cellRef: 'B7',
          cell: 'Dòng tiền!B7',
        },
      });
    } finally {
      await invalidDatabase.cleanup();
    }
  });

  it('refuses a non-numeric ADJUSTMENT cell with its cell location', async () => {
    await expect(service(database, new FixtureCalcEngine(undefined, false, true)).approve(
      INVALID_ADJUSTMENT_CELL.submissionId,
      {
        userId: 'invalid-adjustment-approver',
        entityId: SEED_IDS.unitA,
      },
      UNIT_APPROVER_AUTHORIZATION,
    )).rejects.toMatchObject({
      code: 'VALUE_INVALID',
      params: {
        sheetName: 'Dòng tiền',
        cellRef: 'B32',
        cell: 'Dòng tiền!B32',
      },
    });
  });

  it('refuses to sign a changed adjustment with the reason written for the old value', async () => {
    // This fixture deliberately leaves the unit reason null. Carrying the
    // stored reason onto a *different* number would produce a signed
    // adjustment whose stated justification is about some other figure.
    await insertApprovalFixture(database, STALE_REASON);
    await rewritingCellsOutsideDraft(database, STALE_REASON.submissionId, async () => {
      await sql`
        UPDATE submission_cell_value
           SET raw_value = '4242'
         WHERE submission_id = ${sql.raw(`'${STALE_REASON.submissionId}'::uuid`)}
           AND cell_ref = 'B32'
      `.execute(database);
    });

    await expect(service().approve(STALE_REASON.submissionId, {
      userId: 'stale-reason-approver',
      entityId: SEED_IDS.unitA,
    }, UNIT_APPROVER_AUTHORIZATION)).rejects.toMatchObject({ code: 'ADJUSTMENT_REASON_STALE' });

    const { rows: [state] } = await sql<{ state: string; fact_count: string }>`
      SELECT s.state,
             (SELECT count(*) FROM fact_value
               WHERE submission_id = ${sql.raw(`'${STALE_REASON.submissionId}'::uuid`)}
                 AND created_by = 'stale-reason-approver') AS fact_count
        FROM submission s
       WHERE s.submission_id = ${sql.raw(`'${STALE_REASON.submissionId}'::uuid`)}
    `.execute(database);
    expect(state).toEqual({ state: 'UNDER_REVIEW', fact_count: '0' });
  });

  it('uses the shared D52 predicate at submit and names the changed cell', async () => {
    await expect(service().submit(SUBMIT_STALE_REASON.submissionId, {
      userId: 'changed-adjustment-preparer',
      entityId: SEED_IDS.unitA,
    })).rejects.toMatchObject({
      code: 'ADJUSTMENT_REASON_STALE',
        message: expect.stringContaining('Dòng tiền!B32'),
    });

    const { rows: [state] } = await sql<{ state: string }>`
      SELECT state FROM submission
       WHERE submission_id = ${sql.raw(`'${SUBMIT_STALE_REASON.submissionId}'::uuid`)}
    `.execute(database);
    expect(state!.state).toBe('DRAFT');
  });

  it('uses the unit reason for a changed adjustment at approval', async () => {
    const result = await service().approve(UNIT_REASON.submissionId, {
      userId: 'unit-reason-approver',
      entityId: SEED_IDS.unitA,
    }, UNIT_APPROVER_AUTHORIZATION);
    expect(result.factsWritten).toBe(97);
    const { rows: [fact] } = await sql<{ value_num: string; reason: string }>`
      SELECT value_num::text, reason
        FROM fact_value
       WHERE submission_id = ${sql.raw(`'${UNIT_REASON.submissionId}'::uuid`)}
         AND created_by = 'unit-reason-approver'
         AND source_type = 'ADJUSTMENT'
    `.execute(database);
    expect(fact).toEqual({
      value_num: '4242.000000000',
      reason: 'Unit-specific explanation for the changed adjustment.',
    });
  });

  it('approves an empty ADJUSTMENT without writing a fact', async () => {
    const result = await service(database, new FixtureCalcEngine(undefined, false, false, true)).approve(
      BINDING_REASON.submissionId,
      {
        userId: 'empty-adjustment-approver',
        entityId: SEED_IDS.unitA,
      },
      UNIT_APPROVER_AUTHORIZATION,
    );
    expect(result.event?.toState).toBe('APPROVED');
    const { rows: adjustmentFacts } = await sql<{ fact_id: string }>`
      SELECT fact_id
        FROM fact_value
       WHERE submission_id = ${sql.raw(`'${BINDING_REASON.submissionId}'::uuid`)}
         AND source_type = 'ADJUSTMENT'
         AND created_by = 'empty-adjustment-approver'
    `.execute(database);
    expect(adjustmentFacts).toEqual([]);
  });

  it('drives the returned loop without changing version or bypassing submit/approve rules', async () => {
    const actor = { userId: 'return-loop-actor', entityId: SEED_IDS.unitA };

    await expect(service().transition(RETURN_LOOP.submissionId, actor, 'RETURNED', UNIT_APPROVER_AUTHORIZATION))
      .rejects.toMatchObject({ code: 'COMMENT_REQUIRED' });

    const returned = await service().transition(
      RETURN_LOOP.submissionId,
      actor,
      'RETURNED',
      UNIT_APPROVER_AUTHORIZATION,
      'Please explain the changed coefficient.',
    );
    expect(returned).toMatchObject({
      fromState: 'UNDER_REVIEW',
      toState: 'RETURNED',
      comment: 'Please explain the changed coefficient.',
    });

    const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    const changed = await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: RETURN_LOOP.submissionId,
      actor,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B32',
        rawValue: '9',
        valueType: 'NUMBER',
        reason: 'Unit-specific explanation for the revised coefficient.',
      }],
    }));
    expect(changed[0]).toMatchObject({ sheetName: 'Dòng tiền', cellRef: 'B32', rawValue: '9' });

    await expect(service().transition(RETURN_LOOP.submissionId, actor, 'SUBMITTED', UNIT_APPROVER_AUTHORIZATION))
      .rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
    const submitted = await service().submit(
      RETURN_LOOP.submissionId,
      actor,
      'Return-loop fixture remains below the configured cash buffer.',
    );
    expect(submitted.event).toMatchObject({ fromState: 'RETURNED', toState: 'SUBMITTED' });

    const underReview = await service().transition(
      RETURN_LOOP.submissionId,
      actor,
      'UNDER_REVIEW',
      UNIT_APPROVER_AUTHORIZATION,
    );
    expect(underReview).toMatchObject({ fromState: 'SUBMITTED', toState: 'UNDER_REVIEW' });

    const approved = await service().approve(RETURN_LOOP.submissionId, actor, UNIT_APPROVER_AUTHORIZATION);
    expect(approved.event).toMatchObject({ fromState: 'UNDER_REVIEW', toState: 'APPROVED' });

    await expect(repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: RETURN_LOOP.submissionId,
      actor,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B32',
        rawValue: '10',
        valueType: 'NUMBER',
        reason: 'Must remain immutable after approval.',
      }],
    }))).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });

    await expect(service().transition(RETURN_LOOP.submissionId, actor, 'DRAFT', UNIT_APPROVER_AUTHORIZATION))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const { rows: [state] } = await sql<{ state: string; version_no: number; event_count: string }>`
      SELECT state, version_no,
             (SELECT count(*) FROM submission_event e WHERE e.submission_id = s.submission_id) AS event_count
        FROM submission s
      WHERE s.submission_id = ${sql.raw(`'${RETURN_LOOP.submissionId}'::uuid`)}
    `.execute(database);
    expect(state).toEqual({ state: 'APPROVED', version_no: 1, event_count: '4' });

    const events = await repository.getSubmissionEvents(RETURN_LOOP.submissionId);
    expect(events.map((event) => `${event.fromState ?? 'NULL'}>${event.toState}`)).toEqual([
      'UNDER_REVIEW>RETURNED',
      'RETURNED>SUBMITTED',
      'SUBMITTED>UNDER_REVIEW',
      'UNDER_REVIEW>APPROVED',
    ]);
    expect(events[0]).toMatchObject({
      actor: actor.userId,
      comment: 'Please explain the changed coefficient.',
    });
  });

  it('keeps approve to a fixed twelve-query budget including the workflow route lookup', async () => {
    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const countedDatabase = database.withPlugin(counter);
    const countedEngine = new FixtureCalcEngine();
    const result = await service(countedDatabase, countedEngine).approve(BUDGET.submissionId, {
      userId: 'budget-approver',
      entityId: SEED_IDS.parent,
    }, PARENT_APPROVER_AUTHORIZATION);
    expect(result.factsWritten).toBe(97);
    expect(queries).toBe(12);
  });
});
