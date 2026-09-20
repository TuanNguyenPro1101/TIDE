import type { TideDatabase } from '@tide/db';
import { roleCodeSchema } from '@tide/shared';
import type {
  AdministrationCalendarDay,
  AdministrationEntity,
  AdministrationHierarchyEdge,
  AdministrationResponse,
  AdministrationScenario,
  AdministrationUser,
} from '@tide/shared';

function dateOnly(value: string | Date): string {
  if (!(value instanceof Date)) return value;
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

export interface AdministrationRepository {
  getAdministration(tenantId: string): Promise<AdministrationResponse>;
}

export class PostgresAdministrationRepository implements AdministrationRepository {
  constructor(private readonly database: TideDatabase) {}

  async getAdministration(tenantId: string): Promise<AdministrationResponse> {
    const [entityRows, hierarchyRows, edgeRows, userRows, periodRows, calendarRows, scenarioRows] = await Promise.all([
      this.database
        .selectFrom('entity')
        .select(['entity_id', 'code', 'name', 'entity_type', 'valid_from', 'valid_to'])
        .where('tenant_id', '=', tenantId)
        .orderBy('code')
        .orderBy('entity_id')
        .execute(),
      this.database
        .selectFrom('hierarchy_version')
        .select(['hv_id', 'code', 'status', 'valid_from', 'valid_to'])
        .where('tenant_id', '=', tenantId)
        .orderBy('valid_from', 'desc')
        .orderBy('code')
        .orderBy('hv_id')
        .execute(),
      this.database
        .selectFrom('entity_edge as edge')
        .innerJoin('hierarchy_version as hv', (join) => join
          .onRef('hv.hv_id', '=', 'edge.hv_id')
          .onRef('hv.tenant_id', '=', 'edge.tenant_id'))
        .innerJoin('entity as child', (join) => join
          .onRef('child.entity_id', '=', 'edge.child_entity_id')
          .onRef('child.tenant_id', '=', 'edge.tenant_id'))
        .innerJoin('entity as parent', (join) => join
          .onRef('parent.entity_id', '=', 'edge.parent_entity_id')
          .onRef('parent.tenant_id', '=', 'edge.tenant_id'))
        .select([
          'edge.hv_id',
          'edge.child_entity_id',
          'child.code as child_code',
          'child.name as child_name',
          'edge.parent_entity_id',
          'parent.code as parent_code',
          'parent.name as parent_name',
          'edge.ownership_pct',
          'edge.method',
        ])
        .where('edge.tenant_id', '=', tenantId)
        .orderBy('parent.code')
        .orderBy('child.code')
        .orderBy('edge.child_entity_id')
        .execute(),
      this.database
        .selectFrom('app_user as u')
        .innerJoin('entity as entity', (join) => join
          .onRef('entity.entity_id', '=', 'u.entity_id')
          .onRef('entity.tenant_id', '=', 'u.tenant_id'))
        .select([
          'u.user_id',
          'u.display_name',
          'u.entity_id',
          'entity.code as entity_code',
          'entity.name as entity_name',
          'u.role_code',
          'u.is_active',
        ])
        .where('u.tenant_id', '=', tenantId)
        .orderBy('entity.code')
        .orderBy('u.user_id')
        .execute(),
      this.database
        .selectFrom('period')
        .select([
          'period_id',
          'grain',
          'code',
          'start_date',
          'end_date',
          'fiscal_year',
          'parent_period_id',
          'is_closed',
        ])
        .where('tenant_id', '=', tenantId)
        .orderBy('start_date')
        .orderBy('code')
        .orderBy('period_id')
        .execute(),
      this.database
        .selectFrom('working_calendar')
        .select(['cal_date', 'is_working_day', 'day_type', 'office_open', 'office_close'])
        .where('tenant_id', '=', tenantId)
        .orderBy('cal_date')
        .execute(),
      this.database
        .selectFrom('scenario')
        .select(['scenario_id', 'code', 'kind'])
        .where('tenant_id', '=', tenantId)
        .orderBy('code')
        .orderBy('scenario_id')
        .execute(),
    ]);

    const entities: AdministrationEntity[] = entityRows.map((row) => ({
      entityId: row.entity_id,
      code: row.code,
      name: row.name,
      entityType: row.entity_type,
      validFrom: dateOnly(row.valid_from),
      validTo: row.valid_to === null ? null : dateOnly(row.valid_to),
    }));

    const edgesByHierarchy = new Map<string, AdministrationHierarchyEdge[]>();
    for (const row of edgeRows) {
      const edges = edgesByHierarchy.get(row.hv_id) ?? [];
      edges.push({
        childEntityId: row.child_entity_id,
        childCode: row.child_code,
        childName: row.child_name,
        parentEntityId: row.parent_entity_id,
        parentCode: row.parent_code,
        parentName: row.parent_name,
        ownershipPct: String(row.ownership_pct),
        method: row.method,
      });
      edgesByHierarchy.set(row.hv_id, edges);
    }

    const users: AdministrationUser[] = userRows.map((row) => ({
      userId: row.user_id,
      displayName: row.display_name,
      entityId: row.entity_id,
      entityCode: row.entity_code,
      entityName: row.entity_name,
      roleCode: roleCodeSchema.parse(row.role_code),
      isActive: row.is_active,
    }));

    const workingCalendar: AdministrationCalendarDay[] = calendarRows.map((row) => ({
      calDate: dateOnly(row.cal_date),
      isWorkingDay: row.is_working_day,
      dayType: row.day_type,
      officeOpen: row.office_open,
      officeClose: row.office_close,
    }));

    const scenarios: AdministrationScenario[] = scenarioRows.map((row) => ({
      scenarioId: row.scenario_id,
      code: row.code,
      kind: row.kind,
    }));

    return {
      entities,
      hierarchyVersions: hierarchyRows.map((row) => ({
        hvId: row.hv_id,
        code: row.code,
        status: row.status,
        validFrom: dateOnly(row.valid_from),
        validTo: row.valid_to === null ? null : dateOnly(row.valid_to),
        edges: edgesByHierarchy.get(row.hv_id) ?? [],
      })),
      users,
      periods: periodRows.map((row) => ({
        periodId: row.period_id,
        grain: row.grain,
        code: row.code,
        startDate: dateOnly(row.start_date),
        endDate: dateOnly(row.end_date),
        fiscalYear: row.fiscal_year,
        parentPeriodId: row.parent_period_id,
        isClosed: row.is_closed,
      })),
      workingCalendar,
      scenarios,
    };
  }
}
