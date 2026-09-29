import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { sql } from 'kysely';

import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { IssuanceApplicationService } from '../src/issuance/application.service';
import { RequestContextProvider } from '../src/http/request-context';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const OTHER_TEMPLATE_ID = '00000000-0000-4000-8000-00000000e7f8';
const RESULT_TEMPLATE_ID = '00000000-0000-4000-8000-00000000e7f9';

const REGISTER_VERSION_IDS = {
  r1: '00000000-0000-4000-8000-00000000e701',
  r2: '00000000-0000-4000-8000-00000000e702',
  r3: '00000000-0000-4000-8000-00000000e703',
  r4: '00000000-0000-4000-8000-00000000e704',
  r5: '00000000-0000-4000-8000-00000000e705',
  r6: '00000000-0000-4000-8000-00000000e706',
  r7: '00000000-0000-4000-8000-00000000e707',
  r8: '00000000-0000-4000-8000-00000000e708',
  r9: '00000000-0000-4000-8000-00000000e709',
  r10: '00000000-0000-4000-8000-00000000e70a',
  r11: '00000000-0000-4000-8000-00000000e70b',
} as const;

function context(): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'rd1-fixture-actor', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
}

function service(database: TestDatabase['database']): IssuanceApplicationService {
  return new IssuanceApplicationService(context(), new PostgresIssuanceRepository(database));
}

// Register cases reuse the seeded OBJECTIVE_REGISTER template and add their
// own version/route. Other-code cases create a template so the discriminator
// is tested against a real, distinct template code.
async function insertDraftVersion(
  database: TestDatabase['database'],
  input: {
    readonly templateId: string;
    readonly versionId: string;
    readonly versionNo: number;
    readonly templateCode?: string;
    readonly slaHours: number;
  },
): Promise<void> {
  if (input.templateCode !== undefined) {
    await database.insertInto('template').values({
      template_id: input.templateId,
      tenant_id: SEED_IDS.tenant,
      code: input.templateCode,
      name: `${input.templateCode} name`,
    }).execute();
  }

  await database.insertInto('template_version').values({
    tv_id: input.versionId,
    template_id: input.templateId,
    tenant_id: SEED_IDS.tenant,
    version_no: input.versionNo,
    status: 'DRAFT',
    workbook_file_id: null,
    authored_document_file_id: null,
    published_at: null,
    published_by: null,
  }).execute();
  await sql`
    INSERT INTO workflow_route (tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
    VALUES (${SEED_IDS.tenant}::uuid, ${input.versionId}::uuid, 1, 'UNIT_APPROVER', ${input.slaHours}, TRUE)
  `.execute(database);
}

async function insertScope(
  database: TestDatabase['database'],
  input: { readonly tvId: string; readonly entityId: string; readonly periodId: string },
): Promise<void> {
  await sql`
    INSERT INTO template_version_issuance_scope (tv_id, tenant_id, entity_id, period_id)
    VALUES (${input.tvId}::uuid, ${SEED_IDS.tenant}::uuid, ${input.entityId}::uuid, ${input.periodId}::uuid)
  `.execute(database);
}

async function publishVersion(database: TestDatabase['database'], versionId: string): Promise<void> {
  await sql`
    UPDATE template_version
       SET status = 'PUBLISHED',
           workbook_file_id = 'rd1-fixture-workbook',
           published_at = TIMESTAMPTZ '2026-01-02 08:00:00+00',
           published_by = 'rd1-fixture-publisher'
     WHERE tv_id = ${versionId}::uuid
       AND tenant_id = ${SEED_IDS.tenant}::uuid
  `.execute(database);
}

async function insertRegisterVersion(
  database: TestDatabase['database'],
  input: { readonly versionId: string; readonly versionNo: number; readonly scope?: { readonly entityId: string; readonly periodId: string } },
): Promise<void> {
  await insertDraftVersion(database, {
    templateId: SEED_IDS.objectiveRegisterTemplate,
    versionId: input.versionId,
    versionNo: input.versionNo,
    slaHours: 48,
  });
  if (input.scope) {
    await insertScope(database, {
      tvId: input.versionId,
      entityId: input.scope.entityId,
      periodId: input.scope.periodId,
    });
  }
  await publishVersion(database, input.versionId);
}

function issueInput(tvId: string, periodId: string = SEED_IDS.year, entityId?: string) {
  return {
    tvId,
    periodId,
    scenarioId: SEED_IDS.scenarioPlan,
    hvId: SEED_IDS.hierarchy,
    ...(entityId === undefined ? {} : { entityId }),
  };
}

function expectEveryDueAt(issued: readonly { readonly dueAt: string }[], expected: string): void {
  expect(issued.map((row) => row.dueAt)).toEqual(Array.from({ length: issued.length }, () => expected));
  expect(issued).toHaveLength(5);
}

function issueErrorCode(error: unknown): unknown {
  if (typeof error === 'object' && error !== null && 'code' in error) return error.code;
  return null;
}

async function countSubmissions(database: TestDatabase['database'], tvId: string): Promise<number> {
  const result = await sql<{ readonly count: string }>`
    SELECT COUNT(*)::text AS count
      FROM submission
     WHERE tenant_id = ${SEED_IDS.tenant}::uuid
       AND tv_id = ${tvId}::uuid
  `.execute(database);
  return Number(result.rows[0]?.count ?? 0);
}

describe('objective-register issuance deadline against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  // Rejects UTC's date at the Hanoi 31 March boundary: just before midnight,
  // the quarter ends on 31 March and the literal is 23:59:59 Hanoi.
  it('R1 — uses the Hanoi quarter end on 31 March before midnight', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r1, versionNo: 2 });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r1),
      new Date('2026-03-31T16:59:58Z'),
    );
    expectEveryDueAt(result.issued, '2026-03-31T16:59:59.000Z');
  });

  // Paired with R1: using the UTC date keeps 31 March here and returns March
  // instead of the correct 30 June Hanoi quarter end.
  it('R2 — advances the running quarter after Hanoi midnight on 31 March', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r2, versionNo: 3 });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r2),
      new Date('2026-03-31T17:00:00Z'),
    );
    expectEveryDueAt(result.issued, '2026-06-30T16:59:59.000Z');
  });

  // Rejects adding two months to today's date or using the wrong quarter
  // boundary; Q3 of 2026 ends on 30 September.
  it('R3 — uses the full end date of the quarter containing today', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r3, versionNo: 4 });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r3),
      new Date('2026-08-15T03:00:00Z'),
    );
    expectEveryDueAt(result.issued, '2026-09-30T16:59:59.000Z');
  });

  // Rejects quarter arithmetic that moves a November issue into 2027 or
  // derives a due date by adding months to the day of the month.
  it('R4 — ends Q4 on 31 December without rolling to the next year', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r4, versionNo: 5 });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r4),
      new Date('2026-11-02T03:00:00Z'),
    );
    expectEveryDueAt(result.issued, '2026-12-31T16:59:59.000Z');
  });

  // Rejects taking Y from now (2025): it comes from the issued period's
  // start_date, so Q4 2025 is floored to 31 March 2026.
  it('R5 — takes the floor year from the issued 2026 period', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r5, versionNo: 6 });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r5),
      new Date('2025-12-15T03:00:00Z'),
    );
    expectEveryDueAt(result.issued, '2026-03-31T16:59:59.000Z');
  });

  // Rejects taking Y from now and removing the 31 December cap: a 2026
  // period issued in 2027 is due 31 December 2026, already overdue.
  it('R6 — caps the due date at the issued period year end', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r6, versionNo: 7 });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r6),
      new Date('2027-01-10T03:00:00Z'),
    );
    expectEveryDueAt(result.issued, '2026-12-31T16:59:59.000Z');
  });

  // Rejects dropping calendar coverage: the 2027 register's floor is
  // 31 March 2027, beyond the seeded calendar's 31 January end.
  it('R7 — refuses a 2027 period whose D78 deadline exceeds calendar coverage, without inserting rows', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r7, versionNo: 8 });
    let issueError: unknown = null;
    try {
      await service(testDatabase.database).issue(
        issueInput(REGISTER_VERSION_IDS.r7, SEED_IDS.year2027),
        new Date('2026-12-15T03:00:00Z'),
      );
    } catch (error) {
      issueError = error;
    }
    const submissionCount = await countSubmissions(testDatabase.database, REGISTER_VERSION_IDS.r7);
    expect({ errorCode: issueErrorCode(issueError), submissionCount }).toEqual({
      errorCode: 'CALENDAR_UNAVAILABLE',
      submissionCount: 0,
    });
  });

  // Rejects keying the new branch on "unscoped": a different unscoped code
  // still uses the established 48-working-hour period-start SLA.
  it('R8 — keeps the 48-hour SLA for another unscoped template code', async () => {
    await insertDraftVersion(testDatabase.database, {
      templateId: OTHER_TEMPLATE_ID,
      versionId: REGISTER_VERSION_IDS.r8,
      versionNo: 1,
      templateCode: 'RD1_OTHER_TEMPLATE',
      slaHours: 48,
    });
    await publishVersion(testDatabase.database, REGISTER_VERSION_IDS.r8);
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r8),
      new Date('2026-08-15T03:00:00Z'),
    );
    expectEveryDueAt(result.issued, '2026-01-09T04:00:00.000Z');
  });

  // Rejects allowing now to change the existing D75 scoped result-report
  // deadline for Q1 2026.
  it('R9 — keeps the D75 scoped result-report due date independent of now', async () => {
    await insertDraftVersion(testDatabase.database, {
      templateId: RESULT_TEMPLATE_ID,
      versionId: REGISTER_VERSION_IDS.r9,
      versionNo: 1,
      templateCode: 'RD1_RESULT_REPORT',
      slaHours: 48,
    });
    await insertScope(testDatabase.database, {
      tvId: REGISTER_VERSION_IDS.r9,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters[0]!,
    });
    await publishVersion(testDatabase.database, REGISTER_VERSION_IDS.r9);
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r9, SEED_IDS.quarters[0]!, SEED_IDS.unitA),
      new Date('2026-08-15T03:00:00Z'),
    );
    expect(result.issued.map((row) => row.dueAt)).toEqual(['2026-04-30T16:59:59.000Z']);
  });

  // Rejects checking the register code before issuance scope: D75 wins and
  // returns 30 April, not the unscoped register's 30 September deadline.
  it('R10 — lets D75 win for a scoped version under OBJECTIVE_REGISTER', async () => {
    await insertRegisterVersion(testDatabase.database, {
      versionId: REGISTER_VERSION_IDS.r10,
      versionNo: 9,
      scope: { entityId: SEED_IDS.unitA, periodId: SEED_IDS.quarters[0]! },
    });
    const result = await service(testDatabase.database).issue(
      issueInput(REGISTER_VERSION_IDS.r10, SEED_IDS.quarters[0]!, SEED_IDS.unitA),
      new Date('2026-08-15T03:00:00Z'),
    );
    expect(result.issued.map((row) => row.dueAt)).toEqual(['2026-04-30T16:59:59.000Z']);
  });

  // Rejects checking only the deadline date, today..deadline, or the SLA
  // window: only start_date..due_date includes this missing working day.
  it('R11 — detects an interior calendar gap across the full register coverage window', async () => {
    await insertRegisterVersion(testDatabase.database, { versionId: REGISTER_VERSION_IDS.r11, versionNo: 10 });
    const gapDate = '2026-05-14';
    const saved = await sql<{
      readonly is_working_day: boolean;
      readonly day_type: string;
      readonly office_open: string | null;
      readonly office_close: string | null;
    }>`
      SELECT is_working_day, day_type, office_open::text, office_close::text
        FROM working_calendar
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND cal_date = ${gapDate}::date
    `.execute(testDatabase.database);
    const calendarRow = saved.rows[0];
    expect(calendarRow).toBeDefined();
    expect(calendarRow?.is_working_day).toBe(true);

    await sql`
      DELETE FROM working_calendar
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND cal_date = ${gapDate}::date
    `.execute(testDatabase.database);
    try {
      let issueError: unknown = null;
      try {
        await service(testDatabase.database).issue(
          issueInput(REGISTER_VERSION_IDS.r11),
          new Date('2026-08-15T03:00:00Z'),
        );
      } catch (error) {
        issueError = error;
      }
      const submissionCount = await countSubmissions(testDatabase.database, REGISTER_VERSION_IDS.r11);
      expect({ errorCode: issueErrorCode(issueError), submissionCount }).toEqual({
        errorCode: 'CALENDAR_UNAVAILABLE',
        submissionCount: 0,
      });
    } finally {
      await sql`
        INSERT INTO working_calendar (tenant_id, cal_date, is_working_day, day_type, office_open, office_close)
        VALUES (
          ${SEED_IDS.tenant}::uuid, ${gapDate}::date, ${calendarRow!.is_working_day}, ${calendarRow!.day_type},
          ${calendarRow!.office_open}, ${calendarRow!.office_close}
        )
      `.execute(testDatabase.database);
    }
  });
});
