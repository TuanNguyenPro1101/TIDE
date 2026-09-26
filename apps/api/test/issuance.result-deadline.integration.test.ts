import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { sql } from 'kysely';

import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { IssuanceApplicationService } from '../src/issuance/application.service';
import { RequestContextProvider } from '../src/http/request-context';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

// BRIEF-DL1 / D75 — a template version carrying an issuance scope
// (`template_version_issuance_scope`, D73) generates a quarterly result
// report, due on the last calendar day of the month after the month
// containing the period's `end_date`, at 23:59:59 Asia/Ho_Chi_Minh, with no
// weekend or holiday roll. Every other version keeps period-start + SLA.
// Every instant below is derived by hand (see the handback for the arithmetic)
// and checked against the real seeded calendar with a standalone SQL probe
// before being committed as a literal — never computed by calling the
// function under test.

const SCOPED_Q1_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d501';
const SCOPED_Q1_VERSION_ID = '00000000-0000-4000-8000-00000000d502';
const SCOPED_Q3_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d503';
const SCOPED_Q3_VERSION_ID = '00000000-0000-4000-8000-00000000d504';
const UNSCOPED_QUARTER_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d505';
const UNSCOPED_QUARTER_VERSION_ID = '00000000-0000-4000-8000-00000000d506';
const SCOPED_Q4_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d507';
const SCOPED_Q4_VERSION_ID = '00000000-0000-4000-8000-00000000d508';
const SCOPED_Q3_GAP_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d509';
const SCOPED_Q3_GAP_VERSION_ID = '00000000-0000-4000-8000-00000000d50a';
const SCOPED_Q3_PROGRESS_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d50b';
const SCOPED_Q3_PROGRESS_VERSION_ID = '00000000-0000-4000-8000-00000000d50c';
const SCOPED_Q1_2027_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d50d';
const SCOPED_Q1_2027_VERSION_ID = '00000000-0000-4000-8000-00000000d50e';

function context(): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId: 'dl1-fixture-actor', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
}

function service(database: TestDatabase['database']): IssuanceApplicationService {
  return new IssuanceApplicationService(context(), new PostgresIssuanceRepository(database));
}

// Draft, then scope (if any), then publish, in that order: migration 0034
// reuses the D7 trigger to refuse any write to
// `template_version_issuance_scope` once its template version has left
// DRAFT, so a scope row can only be attached before publication.
async function insertDraftTemplateVersion(
  database: TestDatabase['database'],
  input: { readonly templateId: string; readonly versionId: string; readonly code: string; readonly slaHours: number },
): Promise<void> {
  await database.insertInto('template').values({
    template_id: input.templateId,
    tenant_id: SEED_IDS.tenant,
    code: input.code,
    name: `${input.code} name`,
  }).execute();
  await database.insertInto('template_version').values({
    tv_id: input.versionId,
    template_id: input.templateId,
    tenant_id: SEED_IDS.tenant,
    version_no: 1,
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

async function insertIssuanceScope(
  database: TestDatabase['database'],
  input: { readonly tvId: string; readonly entityId: string; readonly periodId: string },
): Promise<void> {
  await sql`
    INSERT INTO template_version_issuance_scope (tv_id, tenant_id, entity_id, period_id)
    VALUES (${input.tvId}::uuid, ${SEED_IDS.tenant}::uuid, ${input.entityId}::uuid, ${input.periodId}::uuid)
  `.execute(database);
}

async function publishTemplateVersion(database: TestDatabase['database'], versionId: string): Promise<void> {
  await sql`
    UPDATE template_version
       SET status = 'PUBLISHED',
           workbook_file_id = 'dl1-fixture-workbook',
           published_at = TIMESTAMPTZ '2026-01-02 08:00:00+00',
           published_by = 'dl1-fixture-publisher'
     WHERE tv_id = ${versionId}::uuid
       AND tenant_id = ${SEED_IDS.tenant}::uuid
  `.execute(database);
}

describe('quarterly result-report due date against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  // Rejects: a fixed day 31 (April has 30 — would answer 2026-04-31, invalid,
  // or roll to May), end_date + 30 days (Q3 -> 30/10), end_date + 31 days
  // (Q1 -> 01/05), the quarter's own end (30/06 and 30/09), a bare 23:59:59Z
  // (would print as the next day in Vietnam), and the local-time
  // `new Date(y, m, d, 23, 59, 59)` constructor (wrong under TZ=UTC).
  it('computes the scoped due instant as 23:59:59 Asia/Ho_Chi_Minh on the last day of the month after the quarter', async () => {
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: SCOPED_Q1_TEMPLATE_ID,
      versionId: SCOPED_Q1_VERSION_ID,
      code: 'DL1_SCOPED_Q1',
      slaHours: 999_999,
    });
    await insertIssuanceScope(testDatabase.database, {
      tvId: SCOPED_Q1_VERSION_ID,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters[0]!,
    });
    await publishTemplateVersion(testDatabase.database, SCOPED_Q1_VERSION_ID);
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: SCOPED_Q3_TEMPLATE_ID,
      versionId: SCOPED_Q3_VERSION_ID,
      code: 'DL1_SCOPED_Q3',
      slaHours: 999_999,
    });
    await insertIssuanceScope(testDatabase.database, {
      tvId: SCOPED_Q3_VERSION_ID,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters[2]!,
    });
    await publishTemplateVersion(testDatabase.database, SCOPED_Q3_VERSION_ID);

    const issue = service(testDatabase.database);
    const q1 = await issue.issue({
      tvId: SCOPED_Q1_VERSION_ID,
      periodId: SEED_IDS.quarters[0]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitA,
    });
    const q3 = await issue.issue({
      tvId: SCOPED_Q3_VERSION_ID,
      periodId: SEED_IDS.quarters[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitA,
    });

    expect(q1.issued[0]?.dueAt).toBe('2026-04-30T16:59:59.000Z');
    expect(q3.issued[0]?.dueAt).toBe('2026-10-31T16:59:59.000Z');
  });

  // Rejects: applying the D75 rule to every template, or keying the branch on
  // `grain = 'QUARTER'` instead of the issuance scope — this period is
  // QUARTER-grain and the version is unscoped, so the old period-start + SLA
  // path must run. Derived by hand and checked by a standalone SQL probe:
  // 2026-07-01 is a seeded working day (Wed, no holiday) with 08:00-17:00
  // Asia/Ho_Chi_Minh office hours (9 capacity hours, BRIEF-CAL1 Part A), so an
  // 8-hour SLA is met the same day at 08:00 + 8h = 16:00 Hanoi = 09:00 UTC.
  it('keeps period-start + SLA for an unscoped version issued against a QUARTER-grain period', async () => {
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: UNSCOPED_QUARTER_TEMPLATE_ID,
      versionId: UNSCOPED_QUARTER_VERSION_ID,
      code: 'DL1_UNSCOPED_QUARTER',
      slaHours: 8,
    });
    await publishTemplateVersion(testDatabase.database, UNSCOPED_QUARTER_VERSION_ID);

    const result = await service(testDatabase.database).issue({
      tvId: UNSCOPED_QUARTER_VERSION_ID,
      periodId: SEED_IDS.quarters[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitA,
    });

    expect(result.issued[0]?.dueAt).toBe('2026-07-01T09:00:00.000Z');
  });

  // B5 (BRIEF-CAL1). Rejects a calendar that stops before its due date:
  // 2026-Q4 ends 2026-12-31, so its due date is 2027-01-31 — now covered,
  // since the calendar was extended through 2027-01-31 (Part B). This test
  // used to assert the opposite (`CALENDAR_UNAVAILABLE`, when the calendar
  // stopped at 2026-12-31); B6 and B7 (below, and in
  // working-calendar.zone.integration.test.ts) take over proving the
  // coverage check still bites at the calendar's real end.
  it('B5 — a scoped Q4 2026 issue now succeeds, with its due date at the calendar\'s new end', async () => {
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: SCOPED_Q4_TEMPLATE_ID,
      versionId: SCOPED_Q4_VERSION_ID,
      code: 'DL1_SCOPED_Q4',
      slaHours: 999_999,
    });
    await insertIssuanceScope(testDatabase.database, {
      tvId: SCOPED_Q4_VERSION_ID,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters[3]!,
    });
    await publishTemplateVersion(testDatabase.database, SCOPED_Q4_VERSION_ID);

    const result = await service(testDatabase.database).issue({
      tvId: SCOPED_Q4_VERSION_ID,
      periodId: SEED_IDS.quarters[3]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitA,
    });

    expect(result.issued[0]?.dueAt).toBe('2027-01-31T16:59:59.000Z');
  });

  // B6 (BRIEF-CAL1). Rejects a seed extended through 2027-04-30: 2027-Q1 ends
  // 2027-03-31, so its due date is 2027-04-30 and the calendar's real end is
  // 2027-01-31 — every day of February through April 2027 is missing. Alone,
  // this fixture cannot tell a correctly-bounded calendar from one
  // over-extended to cover exactly 2027-04-30; B7
  // (working-calendar.zone.integration.test.ts) pins the exact boundary.
  it('B6 — a scoped Q1 2027 issue refuses because its due date falls past the seeded calendar', async () => {
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: SCOPED_Q1_2027_TEMPLATE_ID,
      versionId: SCOPED_Q1_2027_VERSION_ID,
      code: 'DL1_SCOPED_Q1_2027',
      slaHours: 999_999,
    });
    await insertIssuanceScope(testDatabase.database, {
      tvId: SCOPED_Q1_2027_VERSION_ID,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters2027[0]!,
    });
    await publishTemplateVersion(testDatabase.database, SCOPED_Q1_2027_VERSION_ID);

    await expect(service(testDatabase.database).issue({
      tvId: SCOPED_Q1_2027_VERSION_ID,
      periodId: SEED_IDS.quarters2027[0]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitA,
    })).rejects.toMatchObject({ code: 'CALENDAR_UNAVAILABLE' });
  });

  // Rejects a coverage check over the due date alone, over `today..due`, or
  // over `end_date..due` — none of those reaches 2026-07-15, a working day in
  // the quarter's first month (start_date is 2026-07-01). Restores the row in
  // `finally` so no later test in this file, or a rerun, sees the gap.
  it('refuses a scoped Q3 issue when a working day inside start_date..due_date is missing from the calendar', async () => {
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: SCOPED_Q3_GAP_TEMPLATE_ID,
      versionId: SCOPED_Q3_GAP_VERSION_ID,
      code: 'DL1_SCOPED_Q3_GAP',
      slaHours: 999_999,
    });
    await insertIssuanceScope(testDatabase.database, {
      tvId: SCOPED_Q3_GAP_VERSION_ID,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.quarters[2]!,
    });
    await publishTemplateVersion(testDatabase.database, SCOPED_Q3_GAP_VERSION_ID);

    const gapDate = '2026-07-15';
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
    const row = saved.rows[0];
    // Control: the seed does cover this date before we delete it, so a
    // no-op delete could not be mistaken for the calendar gap below.
    expect(row).toBeDefined();

    await sql`
      DELETE FROM working_calendar
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND cal_date = ${gapDate}::date
    `.execute(testDatabase.database);
    try {
      await expect(service(testDatabase.database).issue({
        tvId: SCOPED_Q3_GAP_VERSION_ID,
        periodId: SEED_IDS.quarters[2]!,
        scenarioId: SEED_IDS.scenarioPlan,
        hvId: SEED_IDS.hierarchy,
        entityId: SEED_IDS.unitA,
      })).rejects.toMatchObject({ code: 'CALENDAR_UNAVAILABLE' });
    } finally {
      await sql`
        INSERT INTO working_calendar (tenant_id, cal_date, is_working_day, day_type, office_open, office_close)
        VALUES (
          ${SEED_IDS.tenant}::uuid, ${gapDate}::date, ${row!.is_working_day}, ${row!.day_type},
          ${row!.office_open}, ${row!.office_close}
        )
      `.execute(testDatabase.database);
    }
  });

  // The seam this round must not change: `calculateWorkingDaysRemaining`
  // (unchanged) must be able to compute a progress figure from the new
  // due_at. 25 = 28-30/09 (3 working days) + the 22 weekdays of October; the
  // seed has no holiday in that window. Checked against the real seeded
  // calendar with a standalone SQL probe before being committed.
  it('lets getProgress compute workingDaysRemaining for a scoped Q3 issue', async () => {
    await insertDraftTemplateVersion(testDatabase.database, {
      templateId: SCOPED_Q3_PROGRESS_TEMPLATE_ID,
      versionId: SCOPED_Q3_PROGRESS_VERSION_ID,
      code: 'DL1_SCOPED_Q3_PROGRESS',
      slaHours: 999_999,
    });
    await insertIssuanceScope(testDatabase.database, {
      tvId: SCOPED_Q3_PROGRESS_VERSION_ID,
      entityId: SEED_IDS.unitB,
      periodId: SEED_IDS.quarters[2]!,
    });
    await publishTemplateVersion(testDatabase.database, SCOPED_Q3_PROGRESS_VERSION_ID);

    const issue = service(testDatabase.database);
    const issued = await issue.issue({
      tvId: SCOPED_Q3_PROGRESS_VERSION_ID,
      periodId: SEED_IDS.quarters[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitB,
    });
    const submissionId = issued.issued[0]!.submissionId;
    expect(issued.issued[0]?.dueAt).toBe('2026-10-31T16:59:59.000Z');

    const progress = await issue.getProgress({
      periodId: SEED_IDS.quarters[2]!,
      scenarioId: SEED_IDS.scenarioPlan,
    }, new Date('2026-09-25T05:00:00.000Z'));
    const row = progress.items.find((item) => item.submissionId === submissionId);
    expect(row?.workingDaysRemaining).toBe(25);
  });
});
