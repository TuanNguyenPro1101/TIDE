import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { SEED_IDS } from '@tide/db';
import { sql } from 'kysely';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

interface TestSession extends CalcSession {
  readonly values: Map<string, CellValue>;
  disposed: boolean;
}

class ApprovalFixtureCalcEngine implements ICalcEngine {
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
    const columns = ['B', 'C', 'D', 'E', 'F', 'G'];
    let previousClosing = numberAt('Dòng tiền!3:1');
    for (const column of columns) {
      const key = (row: number) => `Dòng tiền!${row}:${column.charCodeAt(0) - 'A'.charCodeAt(0)}`;
      const opening = previousClosing;
      const receiptsValue = numberAt(key(6));
      const supplierPaymentsValue = numberAt(key(7));
      const payrollValue = numberAt(key(8));
      const taxValue = numberAt(key(9));
      const otherPaymentsValue = numberAt(key(10));
      const assetDisposalValue = numberAt(key(14));
      const capexValue = numberAt(key(15));
      const loanDrawdownValue = numberAt(key(19));
      const principalValue = numberAt(key(20));
      const minBufferValue = numberAt(key(27));
      const operatingNetValue = receiptsValue
        - supplierPaymentsValue
        - payrollValue
        - taxValue
        - otherPaymentsValue;
      const investingNetValue = assetDisposalValue - capexValue;
      const financingNetValue = loanDrawdownValue - principalValue;
      const netMovementValue = operatingNetValue + investingNetValue + financingNetValue;
      const closingValue = opening + netMovementValue;
      const fundingNeedValue = closingValue < minBufferValue ? minBufferValue - closingValue : 0;
      for (const row of [3, 6, 7, 8, 9, 10, 14, 15, 19, 20, 27, 30, 31, 34, 35]) {
        active.values.set(key(row), numberAt(key(row)));
      }
      active.values.set(key(3), opening);
      active.values.set(key(11), operatingNetValue);
      active.values.set(key(16), investingNetValue);
      active.values.set(key(22), financingNetValue);
      active.values.set(key(24), netMovementValue);
      active.values.set(key(25), closingValue);
      active.values.set(key(28), fundingNeedValue);
      previousClosing = closingValue;
    }
    return new Map(active.values);
  }

  getValue(session: CalcSession, addr: CellAddr): CellValue {
    return this.active(session).values.get(cellKey(addr)) ?? null;
  }

  getFormula(_session: CalcSession, _addr: CellAddr): string | null { return null; }

  dispose(session: CalcSession): void {
    this.active(session).disposed = true;
  }

  private active(session: CalcSession): TestSession {
    const active = session as TestSession;
    if (active.disposed) throw new Error('Approval fixture session was disposed.');
    return active;
  }
}

function application(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
  entityId: string,
  roleCode: string,
) {
  return new SubmissionApplicationService(
    new RequestContextProvider({
      tideContext: {
        tenantId: SEED_IDS.tenant,
        actor: { userId: `${roleCode.toLowerCase()}-${entityId.slice(-3)}`, entityId },
        roleCode,
      },
    }),
    new PostgresSubmissionRepositoryFactory(database),
    fileStore,
    () => new ApprovalFixtureCalcEngine(),
  );
}

describe('period-cycle actor ownership and workflow route', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('allows a unit to approve its own row, rejects a foreign unit and parent action, and allows parent consolidation approval', async () => {
    const unitA = application(testDatabase.database, fileStore, SEED_IDS.unitA, 'UNIT_APPROVER');
    const parent = application(testDatabase.database, fileStore, SEED_IDS.parent, 'PARENT_APPROVER');

    await expect(unitA.patch({
      submissionId: SEED_IDS.submissions.unitB,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B11',
        rawValue: '1',
        valueType: 'NUMBER',
        reason: 'cross-entity patch fixture',
      }],
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });

    await expect(unitA.approve({ submissionId: SEED_IDS.submissions.unitB }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });

    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        gen_random_uuid(), ${SEED_IDS.tenant}::uuid, ${SEED_IDS.unitA}::uuid,
        ${SEED_IDS.months[0]}::uuid, ${SEED_IDS.indicators.cashOpening}::uuid,
        ${SEED_IDS.scenarioPlan}::uuid, ${SEED_IDS.emptyTuple}::uuid, 2026,
        'INPUT', 'opening-balance', 100, 'VND', TIMESTAMPTZ '2026-01-02 08:00:00+00',
        'authorization-fixture', NULL, NULL, NULL
      )
    `.execute(testDatabase.database);
    await unitA.submit({
      submissionId: SEED_IDS.submissions.unitA,
      idempotencyKey: '00000000-0000-4000-8000-00000000b101',
      comment: 'Authorization fixture is below the configured cash buffer.',
    });
    await unitA.transition({
      submissionId: SEED_IDS.submissions.unitA,
      target: 'UNDER_REVIEW',
    });
    const ownApproval = await unitA.approve({ submissionId: SEED_IDS.submissions.unitA });
    expect(ownApproval.submission.state).toBe('APPROVED');
    expect(ownApproval.event).not.toBeNull();
    expect(ownApproval.event!.toState).toBe('APPROVED');

    await expect(parent.approve({ submissionId: SEED_IDS.submissions.unitA }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const unitBSnapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark, eval_context,
        fx_rate_scenario, calendar_version, created_at
      ) VALUES (
        ${unitBSnapshotId}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.submissions.unitB}::uuid,
        ${SEED_IDS.templateVersion}::uuid, TIMESTAMPTZ '2026-01-31 08:00:00+00',
        '{"today":"2026-01-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO',
        TIMESTAMPTZ '2026-01-31 08:00:00+00'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${unitBSnapshotId}::uuid
       WHERE submission_id = ${SEED_IDS.submissions.unitB}::uuid
         AND tenant_id = ${SEED_IDS.tenant}::uuid
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO approval (
        approval_id, submission_id, tenant_id, step_no, actor, decision, comment,
        signature_ref, at
      ) VALUES (
        ${randomUUID()}::uuid, ${SEED_IDS.submissions.unitB}::uuid, ${SEED_IDS.tenant}::uuid,
        1, 'authorization-fixture', 'APPROVED', 'Authorization fixture approval.',
        'authorization-fixture-signature', TIMESTAMPTZ '2026-01-31 08:00:00+00'
      )
    `.execute(testDatabase.database);

    const refreshed = await parent.refreshConsolidationInputs(SEED_IDS.submissions.consolidated);
    expect(refreshed.consolidation.included.map((child) => child.childSubmissionId).sort())
      .toEqual([
        SEED_IDS.submissions.unitA,
        SEED_IDS.submissions.unitB,
        SEED_IDS.submissions.unitC,
      ].sort());

    await parent.submit({
      submissionId: SEED_IDS.submissions.consolidated,
      idempotencyKey: '00000000-0000-4000-8000-00000000b102',
      comment: 'Consolidation authorization fixture is below the configured cash buffer.',
    });
    await parent.transition({
      submissionId: SEED_IDS.submissions.consolidated,
      target: 'UNDER_REVIEW',
    });
    const consolidatedApproval = await parent.approve({
      submissionId: SEED_IDS.submissions.consolidated,
    });
    expect(consolidatedApproval.submission.state).toBe('APPROVED');
    expect(consolidatedApproval.event).toMatchObject({ toState: 'APPROVED' });

    // Keep the shared fixture's later route test independent from this D65
    // readiness setup; it intentionally starts unit B from RETURNED.
    await sql`
      UPDATE submission
         SET state = 'RETURNED', snapshot_id = NULL
       WHERE submission_id = ${SEED_IDS.submissions.unitB}::uuid
         AND tenant_id = ${SEED_IDS.tenant}::uuid
    `.execute(testDatabase.database);

    // The parent role is an exception for reads, not a bypass for actions.
    await expect(parent.approve({ submissionId: SEED_IDS.submissions.unitB }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
  }, 60_000);

  it('records the route step and leaves a non-final approval under review', async () => {
    const unitB = application(testDatabase.database, fileStore, SEED_IDS.unitB, 'UNIT_APPROVER');
    await unitB.submit({
      submissionId: SEED_IDS.submissions.unitB,
      idempotencyKey: '00000000-0000-4000-8000-00000000b103',
      comment: 'Route fixture is below the configured cash buffer.',
    });
    await unitB.transition({
      submissionId: SEED_IDS.submissions.unitB,
      target: 'UNDER_REVIEW',
    });

    await sql`
      UPDATE workflow_route
         SET is_final = FALSE
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND tv_id = ${SEED_IDS.templateVersion}::uuid
         AND step_no = 1
    `.execute(testDatabase.database);
    try {
      const result = await unitB.approve({ submissionId: SEED_IDS.submissions.unitB });
      expect(result.submission.state).toBe('UNDER_REVIEW');
      expect(result.event).toBeNull();

      const approval = await sql<{ step_no: number; actor: string }>`
        SELECT step_no, actor
          FROM approval
         WHERE tenant_id = ${SEED_IDS.tenant}::uuid
           AND submission_id = ${SEED_IDS.submissions.unitB}::uuid
         ORDER BY at DESC, approval_id DESC
         LIMIT 1
      `.execute(testDatabase.database);
      expect(approval.rows[0]).toEqual({
        step_no: 1,
        actor: 'unit_approver-103',
      });
    } finally {
      await sql`
        UPDATE workflow_route
           SET is_final = TRUE
         WHERE tenant_id = ${SEED_IDS.tenant}::uuid
           AND tv_id = ${SEED_IDS.templateVersion}::uuid
           AND step_no = 1
      `.execute(testDatabase.database);
    }
  });

  it('lets the parent review and return a foreign unit without granting edit or approval', async () => {
    const unitA = application(testDatabase.database, fileStore, SEED_IDS.unitA, 'UNIT_APPROVER');
    const unitC = application(testDatabase.database, fileStore, SEED_IDS.unitC, 'UNIT_APPROVER');
    const parent = application(testDatabase.database, fileStore, SEED_IDS.parent, 'PARENT_APPROVER');

    await unitC.patch({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B7',
        rawValue: '300',
        valueType: 'NUMBER',
        reason: null,
      }],
    });
    await unitC.submit({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      idempotencyKey: '00000000-0000-4000-8000-00000000b104',
      comment: 'Unit C authorization fixture is below the configured cash buffer.',
    });

    await expect(unitA.transition({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      target: 'UNDER_REVIEW',
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(unitA.patch({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B7',
        rawValue: '999',
        valueType: 'NUMBER',
        reason: null,
      }],
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });

    const underReview = await parent.transition({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      target: 'UNDER_REVIEW',
    });
    expect(underReview.submission.state).toBe('UNDER_REVIEW');
    await expect(parent.patch({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B7',
        rawValue: '777',
        valueType: 'NUMBER',
        reason: null,
      }],
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(parent.approve({ submissionId: SEED_IDS.submissions.unitCFebruary }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(parent.transition({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      target: 'RETURNED',
    })).rejects.toMatchObject({ code: 'COMMENT_REQUIRED' });

    const returned = await parent.transition({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      target: 'RETURNED',
      comment: 'Bổ sung căn cứ cho dòng thu tháng đầu kỳ.',
    });
    expect(returned.submission.state).toBe('RETURNED');
    expect(returned.event).toMatchObject({
      fromState: 'UNDER_REVIEW',
      toState: 'RETURNED',
      comment: 'Bổ sung căn cứ cho dòng thu tháng đầu kỳ.',
    });

    const { rows: [unitCValue] } = await sql<{ raw_value: string | null }>`
      SELECT raw_value
        FROM submission_cell_value
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND submission_id = ${SEED_IDS.submissions.unitCFebruary}::uuid
         AND sheet_name = 'Dòng tiền'
         AND cell_ref = 'B7'
    `.execute(testDatabase.database);
    expect(unitCValue?.raw_value).toBe('300');

    await unitC.submit({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      idempotencyKey: '00000000-0000-4000-8000-00000000b105',
      comment: 'Unit C resubmission remains below the configured cash buffer.',
    });
    await unitC.transition({
      submissionId: SEED_IDS.submissions.unitCFebruary,
      target: 'UNDER_REVIEW',
    });
    const ownApproval = await unitC.approve({ submissionId: SEED_IDS.submissions.unitCFebruary });
    expect(ownApproval.submission.state).toBe('APPROVED');
  }, 60_000);
});
