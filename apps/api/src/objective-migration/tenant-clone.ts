/**
 * Part A (BRIEF-M7b.md, "Part A — tenant bootstrap"). Creates the migration
 * tenant: cloned reference data from the seeded demo tenant of the same
 * database (new ids, every foreign key remapped — `AGENTS.md`: "find the
 * second copy", never retype a definition the seed already holds), plus the
 * 27-entity org tree and the register template, built fresh from the real
 * workbook.
 *
 * This module touches core reference tables through SQL, like the seed does.
 * It is **not** `apps/api/src/data/` and must not import from it.
 */
import { randomUUID } from 'node:crypto';

import { sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import type { EntityCatalogRow } from './types';
import type { RegisterPlan } from './register-plan';

export const MIGRATION_HIERARCHY_CODE = 'OBJECTIVE_MIGRATION_2026_NO_CONSOLIDATION';

/** Demo Keycloak usernames the source map's `viewers` may name, and their fixed `external_subject`. */
export const DEMO_VIEWER_SUBJECTS: Readonly<Record<string, string>> = {
  'parent-demo': SEED_IDS.users.parent.subject,
  'unit-a-demo': SEED_IDS.users.unitA.subject,
  'unit-b-demo': SEED_IDS.users.unitB.subject,
  'unit-c-demo': SEED_IDS.users.unitC.subject,
  'unit-a-preparer-demo': SEED_IDS.users.unitAPreparer.subject,
  'unit-b-preparer-demo': SEED_IDS.users.unitBPreparer.subject,
  'unit-c-preparer-demo': SEED_IDS.users.unitCPreparer.subject,
};

export class TenantCloneError extends Error {}

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

export interface TenantCloneInput {
  readonly tenantCode: string;
  readonly tenantName: string;
  readonly entities: readonly EntityCatalogRow[];
  readonly registerPlan: RegisterPlan;
  readonly viewers: Readonly<Record<string, string>>;
  readonly migrationActorSubject?: string;
}

export interface TenantCloneResult {
  readonly tenantId: string;
  readonly parentEntityId: string;
  readonly entityIdByCode: ReadonlyMap<string, string>;
  readonly hvId: string;
  readonly yearPeriodId: string;
  readonly quarterPeriodIds: ReadonlyMap<string, string>;
  readonly monthPeriodIds: ReadonlyMap<string, string>;
  readonly scenarioId: string;
  readonly indicatorIds: ReadonlyMap<string, string>;
  readonly dimensionIds: ReadonlyMap<string, string>;
  readonly collectionId: string;
  readonly emptyTupleId: string;
  readonly migrationActorUserId: string;
  readonly registerTemplateId: string;
  readonly registerTemplateVersionId: string;
  readonly registerRowCount: number;
  readonly repointedViewers: readonly { readonly username: string; readonly entityCode: string; readonly userId: string }[];
}

const DEMO_DIMENSION_CODES = [
  'objective', 'objective_level_1', 'objective_level_2', 'objective_level_3', 'objective_measure', 'objective_status',
] as const;

/** The 9 register + 5 result indicator codes (`apps/api/src/data/objective-result.repository.ts`, `commit.service.ts`). */
const DEMO_INDICATOR_CODES = [
  'OBJ_CODE', 'OBJ_OWNER', 'OBJ_LEVEL_1', 'OBJ_LEVEL_2', 'OBJ_LEVEL_3', 'OBJ_TCT_LINK', 'OBJ_MEASURE', 'OBJ_DETAIL', 'OBJ_TARGET',
  'OBJ_RESULT', 'OBJ_STATUS', 'OBJ_MILESTONE', 'OBJ_EXPLANATION', 'OBJ_EVIDENCE',
] as const;

// The whole of 2026, not only the two migrated quarters: the tenant has to be
// able to issue the quarters that come after the migration (Q3 onwards), and a
// quarter that was never cloned cannot be issued at all.
const DEMO_PERIOD_CODES = [
  '2026',
  '2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4',
  '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
  '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
] as const;

const DEMO_COLLECTION_FIELD_CODES = [
  'objective_code', 'owner_department', 'level_1', 'level_2', 'level_3', 'tct_objective_link', 'detail', 'target_text',
] as const;

/**
 * Runs the whole clone in one transaction (tenant, currency, periods,
 * calendar, dimensions, status members, indicators, collection, the
 * 27-entity org tree, and the migration actor / repointed viewers). The
 * register template is created here as `DRAFT`; publishing it is a separate
 * step (`publish-objective-register.ts`'s parameterised builder), mirroring
 * how the demo itself seeds a `DRAFT` template and publishes it in a second
 * call — `BindingService.publish` runs its own transaction and nesting it
 * inside this one is not the same shape the product already uses anywhere.
 */
export async function cloneMigrationTenant(
  database: TideDatabase,
  input: TenantCloneInput,
): Promise<TenantCloneResult> {
  return database.transaction().execute(async (trx) => {
    const existing = await sql<{ tenant_id: string }>`
      SELECT tenant_id FROM tenant WHERE code = ${input.tenantCode}
    `.execute(trx);
    if (existing.rows.length > 0) {
      throw new TenantCloneError(
        `Tenant code ${JSON.stringify(input.tenantCode)} already exists `
        + '(rerun is migration-down.sh then migration-up.sh; no update-in-place path).',
      );
    }

    const tenantId = randomUUID();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${uuid(tenantId)}, ${input.tenantCode}, ${input.tenantName})
    `.execute(trx);

    // --- currency: only what the clone needs. No MONEY indicator is used by
    // this data model at all, but VND is cloned defensively (cheap, and the
    // convention every other tenant follows).
    const currencyRows = await sql<{ code: string; minor_unit: number; name: string }>`
      SELECT code, minor_unit, name FROM currency
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND code = 'VND'
    `.execute(trx);
    for (const row of currencyRows.rows) {
      await sql`
        INSERT INTO currency (tenant_id, code, minor_unit, name)
        VALUES (${uuid(tenantId)}, ${row.code}, ${row.minor_unit}, ${row.name})
      `.execute(trx);
    }

    // --- scenario
    const scenarioSource = await sql<{ code: string; kind: string; version_no: number }>`
      SELECT code, kind, version_no FROM scenario
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND scenario_id = ${uuid(SEED_IDS.scenarioPlan)}
    `.execute(trx);
    const scenarioSourceRow = scenarioSource.rows[0];
    if (!scenarioSourceRow) throw new TenantCloneError('Demo scenario PLAN not found to clone.');
    const scenarioId = randomUUID();
    await sql`
      INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
      VALUES (${uuid(scenarioId)}, ${uuid(tenantId)}, ${scenarioSourceRow.code}, ${scenarioSourceRow.kind}, ${scenarioSourceRow.version_no})
    `.execute(trx);

    // --- periods: YEAR 2026, its two quarters used by the migration, and
    // their six months. Cloned in dependency order (YEAR, then QUARTER, then
    // MONTH) so `parent_period_id` can be remapped as each new id is minted.
    const periodSource = await sql<{
      period_id: string; grain: string; code: string; start_date: string; end_date: string;
      fiscal_year: number; parent_period_id: string | null;
    }>`
      SELECT period_id::text, grain, code, start_date::text, end_date::text, fiscal_year, parent_period_id::text
        FROM period
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND code = ANY(${sql.val([...DEMO_PERIOD_CODES])}::text[])
       ORDER BY (grain = 'YEAR') DESC, (grain = 'QUARTER') DESC, (grain = 'MONTH') DESC
    `.execute(trx);
    const periodIdMap = new Map<string, string>();
    let yearPeriodId = '';
    const quarterPeriodIds = new Map<string, string>();
    const monthPeriodIds = new Map<string, string>();
    for (const row of periodSource.rows) {
      const newId = randomUUID();
      periodIdMap.set(row.period_id, newId);
      const newParentId = row.parent_period_id === null ? null : periodIdMap.get(row.parent_period_id) ?? null;
      await sql`
        INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id, is_closed)
        VALUES (
          ${uuid(newId)}, ${uuid(tenantId)}, ${row.grain}, ${row.code},
          ${row.start_date}::date, ${row.end_date}::date, ${row.fiscal_year},
          ${newParentId === null ? sql`NULL` : uuid(newParentId)}, FALSE
        )
      `.execute(trx);
      if (row.grain === 'YEAR') yearPeriodId = newId;
      if (row.grain === 'QUARTER') quarterPeriodIds.set(row.code, newId);
      if (row.grain === 'MONTH') monthPeriodIds.set(row.code, newId);
    }
    if (!yearPeriodId || quarterPeriodIds.size !== 4 || monthPeriodIds.size !== 12) {
      throw new TenantCloneError('Demo period clone did not produce the expected 1 year / 4 quarter / 12 month set.');
    }

    // --- working calendar: the whole year, wholesale (tenant_id + cal_date is the key, no id to remap).
    await sql`
      INSERT INTO working_calendar (tenant_id, cal_date, is_working_day, day_type, office_open, office_close)
      SELECT ${uuid(tenantId)}, cal_date, is_working_day, day_type, office_open, office_close
        FROM working_calendar
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(trx);

    // --- the six objective dimensions
    const dimensionSource = await sql<{ dimension_id: string; code: string; name: string; is_hierarchical: boolean }>`
      SELECT dimension_id::text, code, name, is_hierarchical FROM dimension
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND code = ANY(${sql.val([...DEMO_DIMENSION_CODES])}::text[])
    `.execute(trx);
    if (dimensionSource.rows.length !== DEMO_DIMENSION_CODES.length) {
      throw new TenantCloneError(`Expected ${DEMO_DIMENSION_CODES.length} demo dimensions, found ${dimensionSource.rows.length}.`);
    }
    const dimensionIds = new Map<string, string>();
    const dimensionIdByOldId = new Map<string, string>();
    for (const row of dimensionSource.rows) {
      const newId = randomUUID();
      dimensionIds.set(row.code, newId);
      dimensionIdByOldId.set(row.dimension_id, newId);
      await sql`
        INSERT INTO dimension (dimension_id, tenant_id, code, name, is_hierarchical)
        VALUES (${uuid(newId)}, ${uuid(tenantId)}, ${row.code}, ${row.name}, ${row.is_hierarchical})
      `.execute(trx);
    }

    // --- status dimension members: cloned verbatim (universal 6-value catalogue).
    const statusDimensionId = dimensionIds.get('objective_status')!;
    const statusMembers = await sql<{ code: string; name: string }>`
      SELECT code, name FROM dimension_member
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND dimension_id = ${uuid(SEED_IDS.dimensions.objectiveStatus)}
       ORDER BY code
    `.execute(trx);
    for (const row of statusMembers.rows) {
      await sql`
        INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from)
        VALUES (gen_random_uuid(), ${uuid(statusDimensionId)}, ${uuid(tenantId)}, ${row.code}, ${row.name}, DATE '2026-01-01')
      `.execute(trx);
    }

    // --- level 1/2/3 and measure members: NOT cloned — built from the real
    // register plan (ruling 10). Level 3 always includes the placeholder.
    const levelDimensionCodes: readonly [readonly string[], string][] = [
      [input.registerPlan.level1Members, 'objective_level_1'],
      [input.registerPlan.level2Members, 'objective_level_2'],
      [input.registerPlan.level3Members, 'objective_level_3'],
      [input.registerPlan.measureMembers, 'objective_measure'],
    ];
    for (const [members, dimensionCode] of levelDimensionCodes) {
      const dimensionId = dimensionIds.get(dimensionCode)!;
      for (const member of members) {
        await sql`
          INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name, valid_from)
          VALUES (gen_random_uuid(), ${uuid(dimensionId)}, ${uuid(tenantId)}, ${member}, ${member}, DATE '2026-01-01')
        `.execute(trx);
      }
    }

    // --- the 14 register/result indicators
    const indicatorSource = await sql<{
      indicator_id: string; code: string; name: string; agg_method: string; input_mode: string;
      value_type: string; dimension_id: string | null;
    }>`
      SELECT indicator_id::text, code, name, agg_method, input_mode, value_type, dimension_id::text
        FROM indicator
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND code = ANY(${sql.val([...DEMO_INDICATOR_CODES])}::text[])
    `.execute(trx);
    if (indicatorSource.rows.length !== DEMO_INDICATOR_CODES.length) {
      throw new TenantCloneError(`Expected ${DEMO_INDICATOR_CODES.length} demo indicators, found ${indicatorSource.rows.length}.`);
    }
    const indicatorIds = new Map<string, string>();
    for (const row of indicatorSource.rows) {
      const newId = randomUUID();
      indicatorIds.set(row.code, newId);
      const newDimensionId = row.dimension_id === null ? null : dimensionIdByOldId.get(row.dimension_id) ?? null;
      if (row.dimension_id !== null && newDimensionId === null) {
        throw new TenantCloneError(`Indicator ${row.code} references a dimension outside the clone set.`);
      }
      await sql`
        INSERT INTO indicator (indicator_id, tenant_id, code, name, agg_method, input_mode, value_type, dimension_id)
        VALUES (
          ${uuid(newId)}, ${uuid(tenantId)}, ${row.code}, ${row.name}, ${row.agg_method}, ${row.input_mode}, ${row.value_type},
          ${newDimensionId === null ? sql`NULL` : uuid(newDimensionId)}
        )
      `.execute(trx);
    }
    // No indicator_component rows exist for these 14 indicators in the demo
    // tenant (only the cashflow indicators have any) — nothing to clone.

    // --- the objective collection + its 8 fields
    const collectionId = randomUUID();
    await sql`
      INSERT INTO collection (collection_id, tenant_id, code, name)
      VALUES (${uuid(collectionId)}, ${uuid(tenantId)}, 'objective', 'Đăng ký mục tiêu')
    `.execute(trx);
    const fieldSource = await sql<{
      code: string; name: string; data_type: string; dimension_id: string | null;
    }>`
      SELECT field.code, field.name, field.data_type, field.dimension_id::text
        FROM collection_field field
        JOIN collection ON collection.collection_id = field.collection_id
       WHERE field.tenant_id = ${uuid(SEED_IDS.tenant)}
         AND collection.code = 'objective'
         AND field.code = ANY(${sql.val([...DEMO_COLLECTION_FIELD_CODES])}::text[])
    `.execute(trx);
    if (fieldSource.rows.length !== DEMO_COLLECTION_FIELD_CODES.length) {
      throw new TenantCloneError(`Expected ${DEMO_COLLECTION_FIELD_CODES.length} demo collection fields, found ${fieldSource.rows.length}.`);
    }
    for (const row of fieldSource.rows) {
      const newDimensionId = row.dimension_id === null ? null : dimensionIdByOldId.get(row.dimension_id) ?? null;
      if (row.dimension_id !== null && newDimensionId === null) {
        throw new TenantCloneError(`Collection field ${row.code} references a dimension outside the clone set.`);
      }
      await sql`
        INSERT INTO collection_field (field_id, collection_id, tenant_id, code, name, data_type, dimension_id)
        VALUES (
          gen_random_uuid(), ${uuid(collectionId)}, ${uuid(tenantId)}, ${row.code}, ${row.name}, ${row.data_type},
          ${newDimensionId === null ? sql`NULL` : uuid(newDimensionId)}
        )
      `.execute(trx);
    }

    // --- the empty tuple the register form's bindings anchor to
    const emptyTupleId = randomUUID();
    await sql`
      INSERT INTO dim_tuple (tuple_id, tenant_id, signature, arity)
      VALUES (${uuid(emptyTupleId)}, ${uuid(tenantId)}, '', 0)
    `.execute(trx);

    // --- the 27-entity org tree (ruling 2): every entity hangs directly
    // under the parent; branch and member-unit edges are both 100 / FULL
    // (D69 — the true ownership of a member unit is unknown and nothing in
    // this tenant consolidates).
    const entityIdByCode = new Map<string, string>();
    let parentEntityId = '';
    for (const entity of input.entities) {
      const newId = randomUUID();
      entityIdByCode.set(entity.code, newId);
      if (entity.entityType === 'PARENT') parentEntityId = newId;
      await sql`
        INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
        VALUES (${uuid(newId)}, ${uuid(tenantId)}, ${entity.code}, ${entity.name}, ${entity.entityType}, DATE '2026-01-01')
      `.execute(trx);
    }
    if (!parentEntityId) throw new TenantCloneError('Entity catalogue has no PARENT row.');

    const hvId = randomUUID();
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${uuid(hvId)}, ${uuid(tenantId)}, ${MIGRATION_HIERARCHY_CODE}, 'ACTIVE', DATE '2026-01-01')
    `.execute(trx);
    for (const entity of input.entities) {
      if (entity.entityType === 'PARENT') continue;
      await sql`
        INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)
        VALUES (${uuid(hvId)}, ${uuid(entityIdByCode.get(entity.code)!)}, ${uuid(parentEntityId)}, ${uuid(tenantId)}, 100, 'FULL')
      `.execute(trx);
    }

    // --- the migration actor
    const migrationActorUserId = randomUUID();
    const migrationActorSubject = input.migrationActorSubject ?? `objective-migration-actor:${input.tenantCode}`;
    await sql`
      INSERT INTO app_user (user_id, tenant_id, external_subject, entity_id, role_code, display_name)
      VALUES (
        ${uuid(migrationActorUserId)}, ${uuid(tenantId)}, ${migrationActorSubject}, ${uuid(parentEntityId)},
        'UNIT_APPROVER', 'Objective migration actor'
      )
    `.execute(trx);

    // --- repoint the demo's viewer accounts (ruling 8). `external_subject`
    // is unique per database, so these move rather than clone.
    const repointedViewers: { username: string; entityCode: string; userId: string }[] = [];
    for (const [username, entityCode] of Object.entries(input.viewers)) {
      const subject = DEMO_VIEWER_SUBJECTS[username];
      if (subject === undefined) {
        throw new TenantCloneError(`Source map names an unknown demo viewer account: ${JSON.stringify(username)}.`);
      }
      const targetEntityId = entityIdByCode.get(entityCode);
      if (targetEntityId === undefined) {
        throw new TenantCloneError(`Source map viewer ${username} maps to an unknown entity code ${JSON.stringify(entityCode)}.`);
      }
      const updated = await sql<{ user_id: string }>`
        UPDATE app_user
           SET tenant_id = ${uuid(tenantId)}, entity_id = ${uuid(targetEntityId)}
         WHERE external_subject = ${subject}
        RETURNING user_id::text
      `.execute(trx);
      const row = updated.rows[0];
      if (!row) {
        throw new TenantCloneError(`No existing app_user row for demo viewer ${JSON.stringify(username)} (external_subject ${subject}).`);
      }
      repointedViewers.push({ username, entityCode, userId: row.user_id });
    }

    // --- the register template + version, DRAFT. Sized to the largest
    // entity's planned *form*-row count — publishing happens in a separate
    // call. `entityRowCounts` counts distinct register codes per entity
    // (register-plan.ts), not form rows: ruling 3 expands one code into
    // `measureCount` form rows (one per CHI_SO_k), and the loader
    // (`loadObjectiveRegister`) writes exactly that many rows per entity, so
    // the form must be sized to the measure-expanded total, not the code
    // count.
    const formRowCountsByEntity = new Map<string, number>();
    for (const row of input.registerPlan.rows) {
      formRowCountsByEntity.set(row.entityCode, (formRowCountsByEntity.get(row.entityCode) ?? 0) + row.measureCount);
    }
    const registerRowCount = Math.max(1, ...formRowCountsByEntity.values());
    const registerTemplateId = randomUUID();
    const registerTemplateVersionId = randomUUID();
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${uuid(registerTemplateId)}, ${uuid(tenantId)}, 'OBJECTIVE_REGISTER', 'Đăng ký mục tiêu')
    `.execute(trx);
    await sql`
      INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status)
      VALUES (${uuid(registerTemplateVersionId)}, ${uuid(registerTemplateId)}, ${uuid(tenantId)}, 1, 'DRAFT')
    `.execute(trx);

    // --- the register's workflow route, cloned onto the new DRAFT tv. A
    // cross-tenant `copyWorkflowRoute` at publish time is not possible —
    // `workflow_route.tenant_id` is scoped to the copy's own tenant (#2), so
    // the source route must already live in this tenant before publish. This
    // mirrors `seedDemo()`'s own direct insert of `objectiveRegisterWorkflowRoute`
    // onto the still-DRAFT demo register tv (`packages/db/src/seed.ts`).
    const demoRoute = await sql<{
      step_no: number; role_code: string; sla_hours: number; is_final: boolean;
    }>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)} AND tv_id = ${uuid(SEED_IDS.objectiveRegisterTemplateVersion)}
       ORDER BY step_no
    `.execute(trx);
    if (demoRoute.rows.length === 0) {
      throw new TenantCloneError('Demo tenant has no workflow route for the objective register template.');
    }
    for (const route of demoRoute.rows) {
      await sql`
        INSERT INTO workflow_route (route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final)
        VALUES (${uuid(randomUUID())}, ${uuid(tenantId)}, ${uuid(registerTemplateVersionId)}, ${route.step_no}, ${route.role_code}, ${route.sla_hours}, ${route.is_final})
      `.execute(trx);
    }

    return {
      tenantId,
      parentEntityId,
      entityIdByCode,
      hvId,
      yearPeriodId,
      quarterPeriodIds,
      monthPeriodIds,
      scenarioId,
      indicatorIds,
      dimensionIds,
      collectionId,
      emptyTupleId,
      migrationActorUserId,
      registerTemplateId,
      registerTemplateVersionId,
      registerRowCount,
      repointedViewers,
    };
  });
}
