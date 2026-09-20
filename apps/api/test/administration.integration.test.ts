import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { administrationResponseSchema } from '@tide/shared';

import { AdministrationService } from '../src/administration/administration.service';
import { PostgresAdministrationRepository } from '../src/data/administration.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { RequestContextProvider } from '../src/http/request-context';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const OTHER_TENANT_ID = '00000000-0000-0000-0000-00000000a001';
const OTHER_PARENT_ID = '00000000-0000-0000-0000-00000000a100';
const OTHER_ENTITY_ID = '00000000-0000-0000-0000-00000000a101';
const OTHER_HIERARCHY_ID = '00000000-0000-0000-0000-00000000a201';
const OTHER_USER_ID = '00000000-0000-0000-0000-00000000a301';
const OTHER_PERIOD_ID = '00000000-0000-0000-0000-00000000a401';
const OTHER_SCENARIO_ID = '00000000-0000-0000-0000-00000000a501';

function administrationFor(
  database: TestDatabase['database'],
  roleCode: string,
  entityId: string,
  userId: string,
) {
  const context = new RequestContextProvider({
    tideContext: {
      tenantId: SEED_IDS.tenant,
      actor: { userId, entityId },
      roleCode,
    },
  });
  return new AdministrationService(
    context,
    new PostgresAdministrationRepository(database),
    new PostgresIssuanceRepository(database),
  );
}

describe('GET /administration against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();

    await testDatabase.database.insertInto('tenant').values({
      tenant_id: OTHER_TENANT_ID,
      code: 'TENANT_B',
      name: 'Tenant B',
    }).execute();
    await testDatabase.database.insertInto('entity').values([
      {
        entity_id: OTHER_PARENT_ID,
        tenant_id: OTHER_TENANT_ID,
        code: 'OTHER_PARENT',
        name: 'Other parent',
        entity_type: 'PARENT',
        valid_from: '2026-01-01',
        valid_to: null,
      },
      {
        entity_id: OTHER_ENTITY_ID,
        tenant_id: OTHER_TENANT_ID,
        code: 'OTHER_UNIT',
        name: 'Other unit',
        entity_type: 'MEMBER_UNIT',
        valid_from: '2026-01-01',
        valid_to: null,
      },
    ]).execute();
    await testDatabase.database.insertInto('hierarchy_version').values({
      hv_id: OTHER_HIERARCHY_ID,
      tenant_id: OTHER_TENANT_ID,
      code: 'OTHER_2026',
      status: 'ACTIVE',
      valid_from: '2026-01-01',
      valid_to: null,
    }).execute();
    await testDatabase.database.insertInto('entity_edge').values({
      hv_id: OTHER_HIERARCHY_ID,
      child_entity_id: OTHER_ENTITY_ID,
      parent_entity_id: OTHER_PARENT_ID,
      tenant_id: OTHER_TENANT_ID,
      ownership_pct: 100,
      method: 'FULL',
    }).execute();
    await testDatabase.database.insertInto('app_user').values({
      user_id: OTHER_USER_ID,
      tenant_id: OTHER_TENANT_ID,
      external_subject: 'other-subject',
      entity_id: OTHER_ENTITY_ID,
      role_code: 'UNIT_APPROVER',
      is_active: true,
      display_name: null,
    }).execute();
    await testDatabase.database.insertInto('period').values({
      period_id: OTHER_PERIOD_ID,
      tenant_id: OTHER_TENANT_ID,
      grain: 'MONTH',
      code: '2026-01',
      start_date: '2026-01-01',
      end_date: '2026-01-31',
      fiscal_year: 2026,
      parent_period_id: null,
      is_closed: false,
    }).execute();
    await testDatabase.database.insertInto('working_calendar').values({
      tenant_id: OTHER_TENANT_ID,
      cal_date: '2026-01-01',
      is_working_day: false,
      day_type: 'PUBLIC_HOLIDAY',
      office_open: null,
      office_close: null,
    }).execute();
    // A different code and kind from the demo tenant's PLAN scenario, so a
    // query missing its tenant predicate could not pass by accident.
    await testDatabase.database.insertInto('scenario').values({
      scenario_id: OTHER_SCENARIO_ID,
      tenant_id: OTHER_TENANT_ID,
      code: 'FORECAST_OTHER',
      kind: 'FORECAST',
      version_no: 1,
    }).execute();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('returns all three administration areas and scopes the default calendar to the newest issued month', async () => {
    const response = await administrationFor(
      testDatabase.database,
      'PARENT_APPROVER',
      SEED_IDS.parent,
      SEED_IDS.users.parent.userId,
    ).getAdministration();

    expect(administrationResponseSchema.parse(response)).toEqual(response);
    expect(response.entities).toHaveLength(4);
    expect(response.entities.map((entity) => entity.code)).toEqual(['PARENT', 'UNIT_A', 'UNIT_B', 'UNIT_C']);
    expect(response.hierarchyVersions).toHaveLength(1);
    expect(response.hierarchyVersions[0]?.code).toBe('DEMO_2026');
    expect(response.hierarchyVersions[0]?.edges).toHaveLength(3);
    expect(response.hierarchyVersions[0]?.edges[0]).toMatchObject({
      parentCode: 'PARENT',
      ownershipPct: '100.000000',
      method: 'FULL',
    });
    expect(response.users).toHaveLength(7);
    expect(response.users.map((user) => user.entityCode)).toEqual([
      'PARENT', 'UNIT_A', 'UNIT_A', 'UNIT_B', 'UNIT_B', 'UNIT_C', 'UNIT_C',
    ]);
    expect(response.users.find((user) => user.entityCode === 'UNIT_C')?.displayName).toBe('Phạm Thị Dung');
    expect(response.periods.length).toBeGreaterThan(0);
    expect(response.workingCalendar).toHaveLength(28);
    expect(response.workingCalendar[0]).toMatchObject({
      calDate: '2026-02-01',
      isWorkingDay: false,
      dayType: 'WEEKEND',
    });

    const selectedJanuary = await administrationFor(
      testDatabase.database,
      'PARENT_APPROVER',
      SEED_IDS.parent,
      SEED_IDS.users.parent.userId,
    ).getAdministration('2026-01');
    expect(selectedJanuary.workingCalendar).toHaveLength(31);
    expect(selectedJanuary.workingCalendar[0]?.calDate).toBe('2026-01-01');
  });

  it('refuses a unit approver while the tenant contains all seven users and four entities', async () => {
    const parentData = await administrationFor(
      testDatabase.database,
      'PARENT_APPROVER',
      SEED_IDS.parent,
      SEED_IDS.users.parent.userId,
    ).getAdministration();
    expect(parentData.entities).toHaveLength(4);
    expect(parentData.hierarchyVersions[0]?.edges).toHaveLength(3);
    expect(parentData.users).toHaveLength(7);
    expect(parentData.workingCalendar).toHaveLength(28);

    await expect(administrationFor(
      testDatabase.database,
      'UNIT_APPROVER',
      SEED_IDS.unitA,
      SEED_IDS.users.unitA.userId,
    ).getAdministration()).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('keeps every area inside the requested tenant', async () => {
    const response = await new PostgresAdministrationRepository(testDatabase.database)
      .getAdministration(OTHER_TENANT_ID);

    expect(response.entities.map((entity) => entity.code)).toEqual(['OTHER_PARENT', 'OTHER_UNIT']);
    expect(response.hierarchyVersions).toHaveLength(1);
    expect(response.hierarchyVersions[0]?.edges).toHaveLength(1);
    expect(response.users).toHaveLength(1);
    expect(response.periods).toHaveLength(1);
    expect(response.workingCalendar).toHaveLength(1);
    expect(JSON.stringify(response)).not.toContain(SEED_IDS.users.parent.userId);
    expect(response.entities.map((entity) => entity.code)).not.toContain('UNIT_A');
    expect(response.users.map((user) => user.entityCode)).not.toContain('UNIT_A');
  });

  // BRIEF-U2: nothing in the SPA can name a scenario today, and the screen
  // that issues a period needs one. A query missing its tenant predicate
  // would leak the other tenant's FORECAST_OTHER scenario here.
  it("returns the tenant's scenarios and never a second tenant's", async () => {
    const parentData = await administrationFor(
      testDatabase.database,
      'PARENT_APPROVER',
      SEED_IDS.parent,
      SEED_IDS.users.parent.userId,
    ).getAdministration();
    expect(parentData.scenarios).toEqual([
      { scenarioId: SEED_IDS.scenarioPlan, code: 'PLAN', kind: 'PLAN' },
    ]);

    const otherTenantData = await new PostgresAdministrationRepository(testDatabase.database)
      .getAdministration(OTHER_TENANT_ID);
    expect(otherTenantData.scenarios).toEqual([
      { scenarioId: OTHER_SCENARIO_ID, code: 'FORECAST_OTHER', kind: 'FORECAST' },
    ]);
  });
});
