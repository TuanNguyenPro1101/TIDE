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
    const opening = numberAt('Dòng tiền!9:1');
    const adjustmentValue = numberAt('Dòng tiền!10:1');
    const receiptsValue = numberAt('Dòng tiền!11:1');
    const parentNetValue = numberAt('Dòng tiền!12:1');
    const paymentsValue = numberAt('Dòng tiền!16:1');
    for (const key of ['Dòng tiền!8:1', 'Dòng tiền!10:1', 'Dòng tiền!13:1', 'Dòng tiền!16:1']) {
      active.values.set(key, numberAt(key));
    }
    active.values.set('Dòng tiền!10:1', adjustmentValue);
    active.values.set('Dòng tiền!11:1', receiptsValue);
    active.values.set('Dòng tiền!16:1', paymentsValue);
    active.values.set('Dòng tiền!13:1', opening + adjustmentValue + receiptsValue - paymentsValue + parentNetValue);
    active.values.set('Dòng tiền!17:1', opening + adjustmentValue + receiptsValue - paymentsValue);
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
    await unitA.submit({ submissionId: SEED_IDS.submissions.unitA });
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

    await parent.submit({ submissionId: SEED_IDS.submissions.consolidated });
    await parent.transition({
      submissionId: SEED_IDS.submissions.consolidated,
      target: 'UNDER_REVIEW',
    });
    const consolidatedApproval = await parent.approve({
      submissionId: SEED_IDS.submissions.consolidated,
    });
    expect(consolidatedApproval.submission.state).toBe('APPROVED');
    expect(consolidatedApproval.event).toMatchObject({ toState: 'APPROVED' });

    // The parent role is an exception for reads, not a bypass for actions.
    await expect(parent.approve({ submissionId: SEED_IDS.submissions.unitB }))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('records the route step and leaves a non-final approval under review', async () => {
    const unitB = application(testDatabase.database, fileStore, SEED_IDS.unitB, 'UNIT_APPROVER');
    await unitB.submit({ submissionId: SEED_IDS.submissions.unitB });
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
});
