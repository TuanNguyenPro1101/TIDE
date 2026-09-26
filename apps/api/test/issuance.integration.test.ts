import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { sql } from 'kysely';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { IssuanceApplicationService } from '../src/issuance/application.service';
import { IssuanceError } from '../src/issuance/issuance.errors';
import { RequestContextProvider } from '../src/http/request-context';
import { publishDemoWorkbook } from '../src/demo/publish';
import { publishDebtPlanWorkbook } from '../src/demo/publish-debt-plan';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const PLAIN_PERIOD_ID = '00000000-0000-4000-8000-00000000d101';
const TET_PERIOD_ID = '00000000-0000-4000-8000-00000000d102';
const REPEAT_PERIOD_ID = '00000000-0000-4000-8000-00000000d103';
const SHAPE_PERIOD_ID = '00000000-0000-4000-8000-00000000d104';
const UNCOVERED_PERIOD_ID = '00000000-0000-4000-8000-00000000d105';
const PROGRESS_PERIOD_ID = '00000000-0000-4000-8000-00000000d107';
const TARGETED_PERIOD_ID = '00000000-0000-4000-8000-00000000d109';
const SHAPE_SNAPSHOT_ID = '00000000-0000-4000-8000-00000000d108';
const DRAFT_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-00000000d106';
const FOREIGN_TENANT_ID = '00000000-0000-4000-8000-00000000d201';
const FOREIGN_TEMPLATE_ID = '00000000-0000-4000-8000-00000000d202';
const FOREIGN_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-00000000d203';
const FOREIGN_HIERARCHY_ID = '00000000-0000-4000-8000-00000000d204';
const FOREIGN_PARENT_ID = '00000000-0000-4000-8000-00000000d205';
const FOREIGN_CHILD_ID = '00000000-0000-4000-8000-00000000d206';
const FOREIGN_PERIOD_ID = '00000000-0000-4000-8000-00000000d207';
const FOREIGN_SCENARIO_ID = '00000000-0000-4000-8000-00000000d208';
const FOREIGN_ROUTE_ID = '00000000-0000-4000-8000-00000000d209';
const METHOD_HV_ID = '00000000-0000-4000-8000-00000000d301';
const METHOD_FULL_HV_ID = '00000000-0000-4000-8000-00000000d302';
const METHOD_PARENT_ID = '00000000-0000-4000-8000-00000000d303';
const METHOD_CHILD_ID = '00000000-0000-4000-8000-00000000d304';
const OUTSIDE_ENTITY_ID = '00000000-0000-4000-8000-00000000d305';

const PERIODS = [
  [PLAIN_PERIOD_ID, 'FIXTURE_PLAIN', '2026-01-29', '2026-01-31'],
  [TET_PERIOD_ID, 'FIXTURE_TET', '2026-02-12', '2026-02-28'],
  [REPEAT_PERIOD_ID, 'FIXTURE_REPEAT', '2026-03-02', '2026-03-31'],
  [SHAPE_PERIOD_ID, 'FIXTURE_SHAPE', '2026-04-02', '2026-04-30'],
  // BRIEF-CAL1 extended the seeded calendar through 2027-01-31, so this
  // period moved to February 2027 to stay past its end.
  [UNCOVERED_PERIOD_ID, 'FIXTURE_UNCOVERED', '2027-02-01', '2027-02-28'],
  [PROGRESS_PERIOD_ID, 'FIXTURE_PROGRESS', '2026-03-02', '2026-03-31'],
  [TARGETED_PERIOD_ID, 'FIXTURE_TARGETED', '2026-05-04', '2026-05-29'],
] as const;

function context(
  tenantId: string = SEED_IDS.tenant,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER',
): RequestContextProvider {
  return new RequestContextProvider({
    tideContext: {
      tenantId,
      actor: {
        userId: 'issuance-fixture-actor',
        entityId: roleCode === 'UNIT_APPROVER' ? SEED_IDS.unitA : SEED_IDS.parent,
      },
      roleCode,
    },
  });
}

function service(
  database: TestDatabase['database'],
  tenantId: string = SEED_IDS.tenant,
  roleCode: 'PARENT_APPROVER' | 'UNIT_APPROVER' = 'PARENT_APPROVER',
) {
  return new IssuanceApplicationService(
    context(tenantId, roleCode),
    new PostgresIssuanceRepository(database),
  );
}

describe('period issuance against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    await publishDemoWorkbook(testDatabase.database, new InMemoryWorkbookFileStore());
    await publishDebtPlanWorkbook(testDatabase.database, new InMemoryWorkbookFileStore());
    await testDatabase.database.insertInto('entity').values({
      entity_id: OUTSIDE_ENTITY_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'OUTSIDE_TARGET',
      name: 'Outside target',
      entity_type: 'BRANCH',
      valid_from: '2026-01-01',
    }).execute();
    for (const [periodId, code, startDate, endDate] of PERIODS) {
      await testDatabase.database.insertInto('period').values({
        period_id: periodId,
        tenant_id: SEED_IDS.tenant,
        grain: 'MONTH',
        code,
        start_date: startDate,
        end_date: endDate,
        fiscal_year: startDate.startsWith('2027') ? 2027 : 2026,
        parent_period_id: null,
      }).execute();
    }
    await sql`
      UPDATE workflow_route
         SET sla_hours = 45
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND tv_id = ${SEED_IDS.templateVersion}::uuid
         AND step_no = 1
    `.execute(testDatabase.database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('moves the deadline by exactly the non-working days in the TET window', async () => {
    const issue = service(testDatabase.database);
    const plain = await issue.issue({
      tvId: SEED_IDS.templateVersion,
      periodId: PLAIN_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });
    const tet = await issue.issue({
      tvId: SEED_IDS.templateVersion,
      periodId: TET_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });

    expect(plain.issued).toHaveLength(5);
    expect(tet.issued).toHaveLength(5);
    const startGapDays = (Date.parse('2026-02-12') - Date.parse('2026-01-29')) / 86_400_000;
    const dueGapDays = (
      Date.parse(tet.issued[0]!.dueAt) - Date.parse(plain.issued[0]!.dueAt)
    ) / 86_400_000;
    expect(dueGapDays - startGapDays).toBe(7);
  });

  it('reports every slot as skipped on a second issuance and does not add live rows', async () => {
    const issue = service(testDatabase.database);
    const input = {
      tvId: SEED_IDS.templateVersion,
      periodId: REPEAT_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    } as const;
    const first = await issue.issue(input);
    const before = await testDatabase.database
      .selectFrom('submission')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('period_id', '=', REPEAT_PERIOD_ID)
      .where('tenant_id', '=', SEED_IDS.tenant)
      .executeTakeFirstOrThrow();
    const second = await issue.issue(input);
    const after = await testDatabase.database
      .selectFrom('submission')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('period_id', '=', REPEAT_PERIOD_ID)
      .where('tenant_id', '=', SEED_IDS.tenant)
      .executeTakeFirstOrThrow();

    expect(first.issued).toHaveLength(5);
    expect(second.issued).toHaveLength(0);
    expect(second.skipped).toHaveLength(5);
    expect(second.skipped.every((slot) => slot.reason === 'ALREADY_ISSUED')).toBe(true);
    expect(Number(after.count)).toBe(Number(before.count));
  });

  it('issues child units, the parent unit, and one hierarchy-carrying consolidation', async () => {
    const result = await service(testDatabase.database).issue({
      tvId: SEED_IDS.templateVersion,
      periodId: SHAPE_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });
    const rows = await sql<{ kind: string; hv_id: string | null }>`
      SELECT kind, hv_id
        FROM submission
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND period_id = ${SHAPE_PERIOD_ID}::uuid
       ORDER BY kind, entity_id
    `.execute(testDatabase.database);

    expect(result.issued.filter((row) => row.kind === 'UNIT')).toHaveLength(4);
    expect(result.issued.filter((row) => row.kind === 'CONSOLIDATED')).toHaveLength(1);
    expect(rows.rows.filter((row) => row.kind === 'CONSOLIDATED')).toEqual([{
      kind: 'CONSOLIDATED',
      hv_id: SEED_IDS.hierarchy,
    }]);
  });

  it('refuses a DRAFT template version before creating submissions', async () => {
    await testDatabase.database.insertInto('template_version').values({
      tv_id: DRAFT_TEMPLATE_VERSION_ID,
      template_id: SEED_IDS.template,
      tenant_id: SEED_IDS.tenant,
      version_no: 2,
      status: 'DRAFT',
      workbook_file_id: null,
      authored_document_file_id: null,
      published_at: null,
      published_by: null,
    }).execute();

    await expect(service(testDatabase.database).issue({
      tvId: DRAFT_TEMPLATE_VERSION_ID,
      periodId: REPEAT_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    })).rejects.toMatchObject({
      code: 'TEMPLATE_NOT_PUBLISHED',
    });
  });

  it('keeps a distinguishable foreign tenant hierarchy and template out of issuance', async () => {
    await testDatabase.database.insertInto('tenant').values({
      tenant_id: FOREIGN_TENANT_ID,
      code: 'FOREIGN_CYCLE_TENANT',
      name: 'Foreign Cycle Tenant',
    }).execute();
    await testDatabase.database.insertInto('template').values({
      template_id: FOREIGN_TEMPLATE_ID,
      tenant_id: FOREIGN_TENANT_ID,
      code: 'FOREIGN_CYCLE_TEMPLATE',
      name: 'Foreign Cycle Template',
    }).execute();
    await testDatabase.database.insertInto('template_version').values({
      tv_id: FOREIGN_TEMPLATE_VERSION_ID,
      template_id: FOREIGN_TEMPLATE_ID,
      tenant_id: FOREIGN_TENANT_ID,
      version_no: 1,
      status: 'PUBLISHED',
      workbook_file_id: 'foreign-workbook',
      authored_document_file_id: null,
      published_at: '2026-01-01T08:00:00.000Z',
      published_by: 'foreign-publisher',
    }).execute();
    await testDatabase.database.insertInto('entity').values([
      {
        entity_id: FOREIGN_PARENT_ID,
        tenant_id: FOREIGN_TENANT_ID,
        code: 'FOREIGN_PARENT',
        name: 'Foreign Parent',
        entity_type: 'PARENT',
        valid_from: '2026-01-01',
      },
      {
        entity_id: FOREIGN_CHILD_ID,
        tenant_id: FOREIGN_TENANT_ID,
        code: 'FOREIGN_CHILD',
        name: 'Foreign Child',
        entity_type: 'MEMBER_UNIT',
        valid_from: '2026-01-01',
      },
    ]).execute();
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${FOREIGN_HIERARCHY_ID}::uuid, ${FOREIGN_TENANT_ID}::uuid, 'FOREIGN_CYCLE_HV', 'ACTIVE', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)
      VALUES (${FOREIGN_HIERARCHY_ID}::uuid, ${FOREIGN_CHILD_ID}::uuid, ${FOREIGN_PARENT_ID}::uuid, ${FOREIGN_TENANT_ID}::uuid, 100, 'FULL')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
      VALUES (${FOREIGN_ROUTE_ID}::uuid, ${FOREIGN_TENANT_ID}::uuid, ${FOREIGN_TEMPLATE_VERSION_ID}::uuid, 1, 'UNIT_APPROVER', 45, TRUE)
    `.execute(testDatabase.database);
    await testDatabase.database.insertInto('period').values({
      period_id: FOREIGN_PERIOD_ID,
      tenant_id: FOREIGN_TENANT_ID,
      grain: 'MONTH',
      code: 'FOREIGN_PERIOD',
      start_date: '2026-03-02',
      end_date: '2026-03-31',
      fiscal_year: 2026,
      parent_period_id: null,
    }).execute();
    await testDatabase.database.insertInto('scenario').values({
      scenario_id: FOREIGN_SCENARIO_ID,
      tenant_id: FOREIGN_TENANT_ID,
      code: 'FOREIGN_SCENARIO',
      kind: 'PLAN',
      version_no: 1,
    }).execute();

    await expect(service(testDatabase.database).issue({
      tvId: FOREIGN_TEMPLATE_VERSION_ID,
      periodId: FOREIGN_PERIOD_ID,
      scenarioId: FOREIGN_SCENARIO_ID,
      hvId: FOREIGN_HIERARCHY_ID,
    })).rejects.toMatchObject({ code: 'TEMPLATE_VERSION_NOT_FOUND' });
    await expect(testDatabase.database
      .selectFrom('submission')
      .select('submission_id')
      .where('tenant_id', '=', FOREIGN_TENANT_ID)
      .execute()).resolves.toHaveLength(0);
  });

  // F55 Part A. entity_edge.method permits PROPORTIONAL and EQUITY and nothing
  // implements them — the roll-up sums on ids alone, so such an edge consolidates
  // at 100% in silence. Issuance refuses it. The negative is a hierarchy the
  // system could legitimately hold: a PROPORTIONAL edge passes the column CHECK.
  async function seedMethodHierarchy(hvId: string, method: 'FULL' | 'PROPORTIONAL'): Promise<void> {
    await testDatabase.database.insertInto('entity').values([
      { entity_id: METHOD_PARENT_ID, tenant_id: SEED_IDS.tenant, code: `M_PARENT_${method}`, name: 'Method Parent', entity_type: 'PARENT', valid_from: '2026-01-01' },
      { entity_id: METHOD_CHILD_ID, tenant_id: SEED_IDS.tenant, code: `M_CHILD_${method}`, name: 'Method Child', entity_type: 'MEMBER_UNIT', valid_from: '2026-01-01' },
    ]).onConflict((oc) => oc.columns(['entity_id']).doNothing()).execute();
    // DRAFT, not ACTIVE: issue() does not filter on status, and a second ACTIVE
    // hierarchy would change which one getPeriods() picks for other tests.
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${hvId}::uuid, ${SEED_IDS.tenant}::uuid, ${`METHOD_HV_${method}`}, 'DRAFT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)
      VALUES (${hvId}::uuid, ${METHOD_CHILD_ID}::uuid, ${METHOD_PARENT_ID}::uuid, ${SEED_IDS.tenant}::uuid, 60, ${method})
    `.execute(testDatabase.database);
  }

  it('refuses issuance against a hierarchy whose edge uses an unimplemented consolidation method, naming the edge', async () => {
    await seedMethodHierarchy(METHOD_HV_ID, 'PROPORTIONAL');

    await expect(service(testDatabase.database).issue({
      tvId: SEED_IDS.templateVersion,
      periodId: REPEAT_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: METHOD_HV_ID,
    })).rejects.toMatchObject({
      code: 'CONSOLIDATION_METHOD_UNSUPPORTED',
      params: {
        hvId: METHOD_HV_ID,
        edges: [{ childEntityId: METHOD_CHILD_ID, parentEntityId: METHOD_PARENT_ID, method: 'PROPORTIONAL' }],
      },
    });

    await expect(testDatabase.database
      .selectFrom('submission')
      .select('submission_id')
      .where('entity_id', 'in', [METHOD_PARENT_ID, METHOD_CHILD_ID])
      .execute()).resolves.toHaveLength(0);
  });

  it('issues normally against a hierarchy whose edges are all FULL', async () => {
    await seedMethodHierarchy(METHOD_FULL_HV_ID, 'FULL');

    const result = await service(testDatabase.database).issue({
      tvId: SEED_IDS.templateVersion,
      periodId: SHAPE_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: METHOD_FULL_HV_ID,
    });

    expect(result.issued.length).toBeGreaterThan(0);
    expect(result.issued.map((row) => row.entityId)).toEqual(
      expect.arrayContaining([METHOD_PARENT_ID, METHOD_CHILD_ID]),
    );

    // Leave the shared period as it was for later tests in this file.
    await sql`
      DELETE FROM submission
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND entity_id IN (${METHOD_PARENT_ID}::uuid, ${METHOD_CHILD_ID}::uuid)
    `.execute(testDatabase.database);
  });

  it('refuses to fall back to wall-clock time when the calendar has no coverage', async () => {
    await expect(service(testDatabase.database).issue({
      tvId: SEED_IDS.templateVersion,
      periodId: UNCOVERED_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    })).rejects.toMatchObject({ code: 'CALENDAR_UNAVAILABLE' });
  });

  it('reports overdue and future work in days and counts states separately', async () => {
    const issue = service(testDatabase.database);
    const result = await issue.issue({
      tvId: SEED_IDS.templateVersion,
      periodId: PROGRESS_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });
    const unitA = result.issued.find((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT');
    const unitB = result.issued.find((row) => row.entityId === SEED_IDS.unitB && row.kind === 'UNIT');
    expect(unitA).toBeDefined();
    expect(unitB).toBeDefined();
    await sql`
      UPDATE submission
         SET state = 'SUBMITTED', due_at = TIMESTAMPTZ '2026-03-05 17:00:00+00'
       WHERE submission_id = ${unitA!.submissionId}::uuid
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET due_at = TIMESTAMPTZ '2026-03-20 17:00:00+00'
       WHERE submission_id = ${unitB!.submissionId}::uuid
    `.execute(testDatabase.database);

    const progress = await issue.getProgress({
      periodId: PROGRESS_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
    }, new Date('2026-03-10T12:00:00.000Z'));
    const overdue = progress.items.find((row) => row.submissionId === unitA!.submissionId);
    const future = progress.items.find((row) => row.submissionId === unitB!.submissionId);
    expect(overdue?.workingDaysRemaining).toBeLessThan(0);
    expect(future?.workingDaysRemaining).toBeGreaterThan(0);
    expect(progress.summary.find((row) => row.state === 'SUBMITTED')?.count).toBe(1);
    expect(progress.summary.find((row) => row.state === 'DRAFT')?.count).toBe(4);
    expect(progress.items.find((row) => row.kind === 'CONSOLIDATED')?.kind).toBe('CONSOLIDATED');
    expect(overdue?.lastEvent?.actor).toBe('issuance-fixture-actor');

    const unitProgress = new IssuanceApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'unit-progress-reader', entityId: SEED_IDS.unitA },
          roleCode: 'UNIT_APPROVER',
        },
      }),
      new PostgresIssuanceRepository(testDatabase.database),
    );
    const unitView = await unitProgress.getProgress({
      periodId: PROGRESS_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
    }, new Date('2026-03-10T12:00:00.000Z'));
    expect(unitView.items).not.toHaveLength(0);
    expect(unitView.items.every((row) => row.entityId === SEED_IDS.unitA)).toBe(true);
  });

  it('distinguishes same-entity progress rows by template', async () => {
    const issue = service(testDatabase.database);
    await issue.issue({
      tvId: SEED_IDS.templateVersion,
      periodId: PROGRESS_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });
    await issue.issue({
      tvId: SEED_IDS.debtTemplateVersion,
      periodId: PROGRESS_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    });

    const progress = await issue.getProgress({
      periodId: PROGRESS_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
    }, new Date('2026-03-10T12:00:00.000Z'));
    const unitA = progress.items
      .filter((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT')
      .sort((left, right) => left.templateCode.localeCompare(right.templateCode));

    expect(unitA.map((row) => row.templateCode)).toEqual(['CASHFLOW_DEMO', 'DEBT_PLAN']);
    expect(unitA.map((row) => row.templateName)).toEqual(['Dòng tiền Demo', 'Kế hoạch vay – trả nợ']);
  });

  it('flags only report periods with approved cash-flow data in the caller scope', async () => {
    const plainRows = await sql<{ submission_id: string }>`
      SELECT submission_id
        FROM submission
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND period_id = ${PLAIN_PERIOD_ID}::uuid
       ORDER BY submission_id
    `.execute(testDatabase.database);
    const nonApprovedStates = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'CANCELLED'] as const;
    expect(plainRows.rows).toHaveLength(nonApprovedStates.length);
    for (const [index, row] of plainRows.rows.entries()) {
      await sql`
        UPDATE submission
           SET state = ${nonApprovedStates[index]}
         WHERE submission_id = ${row.submission_id}::uuid
           AND tenant_id = ${SEED_IDS.tenant}::uuid
      `.execute(testDatabase.database);
    }

    const shapeUnitB = await sql<{ submission_id: string }>`
      SELECT submission_id
        FROM submission
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND period_id = ${SHAPE_PERIOD_ID}::uuid
         AND entity_id = ${SEED_IDS.unitB}::uuid
         AND kind = 'UNIT'
         AND tv_id = ${SEED_IDS.templateVersion}::uuid
    `.execute(testDatabase.database);
    expect(shapeUnitB.rows).toHaveLength(1);
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${SHAPE_SNAPSHOT_ID}::uuid, ${SEED_IDS.tenant}::uuid,
        ${shapeUnitB.rows[0]!.submission_id}::uuid, ${SEED_IDS.templateVersion}::uuid,
        TIMESTAMPTZ '2026-04-30 08:00:00+00',
        '{"today":"2026-04-30"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${SHAPE_SNAPSHOT_ID}::uuid
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND period_id = ${SHAPE_PERIOD_ID}::uuid
         AND entity_id = ${SEED_IDS.unitB}::uuid
         AND kind = 'UNIT'
         AND tv_id = ${SEED_IDS.templateVersion}::uuid
    `.execute(testDatabase.database);

    const parentPeriods = await service(testDatabase.database).getPeriods();
    expect(parentPeriods.periods.find((period) => period.periodId === PLAIN_PERIOD_ID)?.hasApprovedData).toBe(false);
    expect(parentPeriods.periods.find((period) => period.periodId === SHAPE_PERIOD_ID)?.hasApprovedData).toBe(true);

    const unitAPeriods = await service(testDatabase.database, SEED_IDS.tenant, 'UNIT_APPROVER').getPeriods();
    expect(unitAPeriods.periods.find((period) => period.periodId === SHAPE_PERIOD_ID)?.hasApprovedData).toBe(false);
  });

  it('lists only periods with an issuance event, newest first', async () => {
    const periods = await service(testDatabase.database).getPeriods();
    const ids = periods.periods.map((period) => period.periodId);

    expect(ids).toEqual([
      PROGRESS_PERIOD_ID,
      SHAPE_PERIOD_ID,
      REPEAT_PERIOD_ID,
      TET_PERIOD_ID,
      PLAIN_PERIOD_ID,
      SEED_IDS.months[1],
      SEED_IDS.months[0],
    ]);
    expect(ids).not.toContain(UNCOVERED_PERIOD_ID);
    expect(periods.periods[0]).toMatchObject({
      periodId: PROGRESS_PERIOD_ID,
      code: 'FIXTURE_PROGRESS',
      scenarioId: SEED_IDS.scenarioPlan,
    });
  });

  it('refuses a unit approver from issuing a corporation-wide cycle', async () => {
    await expect(service(testDatabase.database, SEED_IDS.tenant, 'UNIT_APPROVER').issue({
      tvId: SEED_IDS.templateVersion,
      periodId: PLAIN_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
    })).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('issues exactly one UNIT for an eligible target and preserves retry semantics', async () => {
    const issue = service(testDatabase.database);
    const input = {
      tvId: SEED_IDS.templateVersion,
      periodId: TARGETED_PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      entityId: SEED_IDS.unitB,
    } as const;
    const first = await issue.issue(input);
    expect(first.issued).toHaveLength(1);
    expect(first.issued).toMatchObject([{ entityId: SEED_IDS.unitB, kind: 'UNIT' }]);
    expect(first.issued.some((row) => row.kind === 'CONSOLIDATED')).toBe(false);

    const second = await issue.issue(input);
    expect(second.issued).toEqual([]);
    expect(second.skipped).toEqual([{
      entityId: SEED_IDS.unitB,
      kind: 'UNIT',
      reason: 'ALREADY_ISSUED',
    }]);

    const beforeInvalid = await Promise.all([
      testDatabase.database
        .selectFrom('submission')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .where('tenant_id', '=', SEED_IDS.tenant)
        .where('period_id', '=', TARGETED_PERIOD_ID)
        .executeTakeFirstOrThrow(),
      testDatabase.database
        .selectFrom('submission_event')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .where('tenant_id', '=', SEED_IDS.tenant)
        .where('submission_id', 'in', testDatabase.database
          .selectFrom('submission')
          .select('submission_id')
          .where('tenant_id', '=', SEED_IDS.tenant)
          .where('period_id', '=', TARGETED_PERIOD_ID))
        .executeTakeFirstOrThrow(),
    ]);

    await expect(issue.issue({
      ...input,
      entityId: FOREIGN_CHILD_ID,
    })).rejects.toMatchObject({ code: 'ISSUANCE_TARGET_INVALID' });
    await expect(issue.issue({
      ...input,
      entityId: OUTSIDE_ENTITY_ID,
    })).rejects.toMatchObject({ code: 'ISSUANCE_TARGET_INVALID' });

    const afterInvalid = await Promise.all([
      testDatabase.database
        .selectFrom('submission')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .where('tenant_id', '=', SEED_IDS.tenant)
        .where('period_id', '=', TARGETED_PERIOD_ID)
        .executeTakeFirstOrThrow(),
      testDatabase.database
        .selectFrom('submission_event')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .where('tenant_id', '=', SEED_IDS.tenant)
        .where('submission_id', 'in', testDatabase.database
          .selectFrom('submission')
          .select('submission_id')
          .where('tenant_id', '=', SEED_IDS.tenant)
          .where('period_id', '=', TARGETED_PERIOD_ID))
        .executeTakeFirstOrThrow(),
    ]);
    expect(afterInvalid.map((row) => Number(row.count))).toEqual(
      beforeInvalid.map((row) => Number(row.count)),
    );

    await expect(testDatabase.database
      .selectFrom('submission')
      .select(['entity_id', 'kind'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('period_id', '=', TARGETED_PERIOD_ID)
      .execute()).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ entity_id: SEED_IDS.unitB, kind: 'UNIT' }),
    ]));
    const rows = await testDatabase.database
      .selectFrom('submission')
      .select(['entity_id', 'kind'])
      .where('tenant_id', '=', SEED_IDS.tenant)
      .where('period_id', '=', TARGETED_PERIOD_ID)
      .execute();
    expect(rows).toHaveLength(1);
  });
});
