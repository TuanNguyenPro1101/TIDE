import { sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';
import type {
  IssuancePeriodsResponse,
  IssueSubmissionsResponse,
  SubmissionKind,
} from '@tide/shared';

import { IssuanceError } from '../issuance/issuance.errors';
import type { IssuanceRepository } from '../issuance/types';
import { PostgresProgressRepository } from './progress.repository';
import {
  calculateObjectiveRegisterDeadline,
  calculateResultReportDeadline,
  calculateWorkingDeadline,
  WorkingCalendarUnavailableError,
} from './working-calendar';

interface TemplateStatusRow {
  status: string;
  code: string;
}

interface IssueContextRow {
  start_date: string;
  end_date: string;
  sla_hours: number;
}

interface TargetRow {
  entity_id: string;
  kind: SubmissionKind;
}

interface UnsupportedEdgeRow {
  child_entity_id: string;
  parent_entity_id: string;
  method: string;
}

interface SubmissionRow {
  submission_id: string;
}

interface EventRow {
  event_id: string;
}

interface IssuedPeriodRow {
  period_id: string;
  code: string;
  scenario_id: string;
  issued_at: Date;
  has_approved_data: boolean;
}

export interface IssuanceScopeRecord {
  readonly tvId: string;
  readonly tenantId: string;
  readonly entityId: string;
  readonly periodId: string;
}

type QueryExecutor = TideDatabase | Transaction<Database>;

async function readIssuanceScope(
  executor: QueryExecutor,
  input: { readonly tenantId: string; readonly tvId: string },
): Promise<IssuanceScopeRecord | undefined> {
  const result = await sql<{
    readonly tv_id: string;
    readonly tenant_id: string;
    readonly entity_id: string;
    readonly period_id: string;
  }>`
    SELECT tv_id, tenant_id, entity_id, period_id
      FROM template_version_issuance_scope
     WHERE tv_id = ${input.tvId}::uuid
       AND tenant_id = ${input.tenantId}::uuid
  `.execute(executor);
  const row = result.rows[0];
  return row === undefined
    ? undefined
    : {
      tvId: row.tv_id,
      tenantId: row.tenant_id,
      entityId: row.entity_id,
      periodId: row.period_id,
    };
}

export class PostgresIssuanceRepository implements IssuanceRepository {
  constructor(private readonly database: TideDatabase) {}

  async getProgress(input: Parameters<IssuanceRepository['getProgress']>[0]) {
    return new PostgresProgressRepository(this.database).getProgress(input);
  }

  async getIssuanceScope(input: {
    readonly tenantId: string;
    readonly tvId: string;
  }): Promise<IssuanceScopeRecord | undefined> {
    return readIssuanceScope(this.database, input);
  }

  async getPeriods(input: Parameters<IssuanceRepository['getPeriods']>[0]): Promise<IssuancePeriodsResponse> {
    const entityScope = input.roleCode === 'PARENT_APPROVER'
      ? sql``
      : sql`AND submission.entity_id = ${input.actorEntityId}::uuid`;
    const approvedEntityScope = input.roleCode === 'PARENT_APPROVER'
      ? sql`AND approved.entity_id IN (SELECT entity_id FROM report_entities)`
      : sql`AND approved.entity_id = ${input.actorEntityId}::uuid`;
    const result = await sql<IssuedPeriodRow>`
      WITH
        active_hierarchy AS (
          SELECT hv.hv_id, hv.tenant_id
            FROM hierarchy_version hv
           WHERE hv.tenant_id = ${input.tenantId}::uuid
             AND hv.status = 'ACTIVE'
           ORDER BY hv.valid_from DESC, hv.hv_id DESC
           LIMIT 1
        ),
        entity_targets AS (
          SELECT edge.parent_entity_id AS entity_id
            FROM entity_edge edge
            JOIN active_hierarchy hierarchy
              ON hierarchy.hv_id = edge.hv_id
             AND hierarchy.tenant_id = edge.tenant_id
           WHERE edge.tenant_id = ${input.tenantId}::uuid
          UNION
          SELECT edge.child_entity_id AS entity_id
            FROM entity_edge edge
            JOIN active_hierarchy hierarchy
              ON hierarchy.hv_id = edge.hv_id
             AND hierarchy.tenant_id = edge.tenant_id
           WHERE edge.tenant_id = ${input.tenantId}::uuid
        ),
        report_entities AS (
          SELECT entity.entity_id
            FROM entity
            JOIN entity_targets target ON target.entity_id = entity.entity_id
           WHERE entity.tenant_id = ${input.tenantId}::uuid
        ),
        approved_report_periods AS (
          SELECT DISTINCT approved.period_id, approved.scenario_id
            FROM submission approved
            JOIN template_version
              ON template_version.tv_id = approved.tv_id
             AND template_version.tenant_id = approved.tenant_id
            JOIN template
              ON template.template_id = template_version.template_id
             AND template.tenant_id = template_version.tenant_id
           WHERE approved.tenant_id = ${input.tenantId}::uuid
             AND approved.kind = 'UNIT'
             AND approved.state = 'APPROVED'
             AND approved.is_current = TRUE
             AND template.code = 'CASHFLOW_DEMO'
             ${approvedEntityScope}
        )
      SELECT period.period_id,
             period.code,
             submission.scenario_id,
             MIN(event.at) AS issued_at,
             EXISTS (
               SELECT 1
                 FROM approved_report_periods approved_period
                WHERE approved_period.period_id = period.period_id
                  AND approved_period.scenario_id = submission.scenario_id
             ) AS has_approved_data
        FROM submission
        JOIN period
          ON period.period_id = submission.period_id
         AND period.tenant_id = submission.tenant_id
        JOIN submission_event event
          ON event.submission_id = submission.submission_id
         AND event.tenant_id = submission.tenant_id
         AND event.from_state IS NULL
         AND event.to_state = 'DRAFT'
       WHERE submission.tenant_id = ${input.tenantId}::uuid
         AND submission.is_current = TRUE
         ${entityScope}
       GROUP BY period.period_id, period.code, submission.scenario_id
       ORDER BY MIN(event.at) DESC,
                MAX(period.start_date) DESC,
                period.code DESC,
                submission.scenario_id
    `.execute(this.database);

    return {
      periods: result.rows.map((row) => ({
        periodId: row.period_id,
        code: row.code,
        scenarioId: row.scenario_id,
        issuedAt: row.issued_at.toISOString(),
        hasApprovedData: row.has_approved_data,
      })),
    };
  }

  async issue(input: Parameters<IssuanceRepository['issue']>[0]):
    Promise<IssueSubmissionsResponse> {
    return this.database.transaction().execute(async (transaction) => {
      const template = await sql<TemplateStatusRow>`
        SELECT version.status, template.code
          FROM template_version version
          JOIN template
            ON template.template_id = version.template_id
           AND template.tenant_id = version.tenant_id
         WHERE version.tv_id = ${input.tvId}::uuid
           AND version.tenant_id = ${input.tenantId}::uuid
      `.execute(transaction);
      const templateRow = template.rows[0];
      if (!templateRow) {
        throw new IssuanceError(
          'TEMPLATE_VERSION_NOT_FOUND',
          `Template version ${input.tvId} was not found.`,
          { tvId: input.tvId },
        );
      }
      if (templateRow.status !== 'PUBLISHED') {
        throw new IssuanceError(
          'TEMPLATE_NOT_PUBLISHED',
          `Template version ${input.tvId} is not published.`,
          { tvId: input.tvId, status: templateRow.status },
        );
      }

      const issuanceScope = await readIssuanceScope(transaction, {
        tenantId: input.tenantId,
        tvId: input.tvId,
      });
      if (issuanceScope !== undefined && (
        input.entityId === undefined
        || input.entityId !== issuanceScope.entityId
        || input.periodId !== issuanceScope.periodId
      )) {
        throw new IssuanceError(
          'ISSUANCE_SCOPE_MISMATCH',
          `Template version ${input.tvId} is scoped to entity ${issuanceScope.entityId} and period ${issuanceScope.periodId}.`,
          {
            tvId: input.tvId,
            scopedEntityId: issuanceScope.entityId,
            scopedPeriodId: issuanceScope.periodId,
            entityId: input.entityId ?? null,
            periodId: input.periodId,
          },
        );
      }

      const context = await sql<IssueContextRow>`
        SELECT p.start_date::text,
               p.end_date::text,
               route.sla_hours
          FROM period p
          JOIN scenario scenario
            ON scenario.scenario_id = ${input.scenarioId}::uuid
           AND scenario.tenant_id = ${input.tenantId}::uuid
          JOIN hierarchy_version hierarchy
            ON hierarchy.hv_id = ${input.hvId}::uuid
           AND hierarchy.tenant_id = ${input.tenantId}::uuid
          JOIN workflow_route route
            ON route.tv_id = ${input.tvId}::uuid
           AND route.tenant_id = ${input.tenantId}::uuid
           AND route.step_no = 1
         WHERE p.period_id = ${input.periodId}::uuid
           AND p.tenant_id = ${input.tenantId}::uuid
      `.execute(transaction);
      const contextRow = context.rows[0];
      if (!contextRow) {
        throw new IssuanceError(
          'ISSUANCE_NOT_FOUND',
          'The requested period, scenario, hierarchy, or workflow route was not found.',
          {
            periodId: input.periodId,
            scenarioId: input.scenarioId,
            hvId: input.hvId,
          },
        );
      }

      // A version carrying an issuance scope (D73) keeps D75 first. The
      // unscoped objective register then uses D78; every other version keeps
      // its period-start + SLA deadline.
      let dueAt: Date;
      try {
        if (issuanceScope !== undefined) {
          dueAt = await calculateResultReportDeadline(transaction, {
            tenantId: input.tenantId,
            startDate: contextRow.start_date,
            endDate: contextRow.end_date,
          });
        } else if (templateRow.code === 'OBJECTIVE_REGISTER') {
          dueAt = await calculateObjectiveRegisterDeadline(transaction, {
            tenantId: input.tenantId,
            startDate: contextRow.start_date,
            now: input.now,
          });
        } else {
          dueAt = await calculateWorkingDeadline(transaction, {
            tenantId: input.tenantId,
            startDate: contextRow.start_date,
            slaHours: contextRow.sla_hours,
          });
        }
      } catch (error) {
        if (error instanceof WorkingCalendarUnavailableError) {
          throw new IssuanceError(
            'CALENDAR_UNAVAILABLE',
            error.message,
            { periodId: input.periodId, slaHours: contextRow.sla_hours },
          );
        }
        throw error;
      }

      // Every edge of the hierarchy version, not only those reachable from the
      // entities that get submissions: the roll-up sums `entity_edge` on ids
      // alone and applies no weight, so a `PROPORTIONAL` or `EQUITY` edge would
      // consolidate at 100% in silence. Nothing implements those methods; refuse
      // the issue here, in the same transaction as the insert, so it cannot race
      // a hierarchy edited between a check and the write. Mirrors the
      // CALENDAR_UNAVAILABLE throw above.
      const unsupportedMethods = await sql<UnsupportedEdgeRow>`
        SELECT child_entity_id, parent_entity_id, method
          FROM entity_edge
         WHERE hv_id = ${input.hvId}::uuid
           AND tenant_id = ${input.tenantId}::uuid
           AND method <> 'FULL'
         ORDER BY child_entity_id, parent_entity_id
      `.execute(transaction);
      if (unsupportedMethods.rows.length > 0) {
        throw new IssuanceError(
          'CONSOLIDATION_METHOD_UNSUPPORTED',
          `Hierarchy ${input.hvId} has ${unsupportedMethods.rows.length} edge(s) whose consolidation method is not implemented.`,
          {
            hvId: input.hvId,
            edges: unsupportedMethods.rows.map((row) => ({
              childEntityId: row.child_entity_id,
              parentEntityId: row.parent_entity_id,
              method: row.method,
            })),
          },
        );
      }

      const targets = input.entityId === undefined
        ? await sql<TargetRow>`
          WITH edges AS (
            SELECT child_entity_id, parent_entity_id
              FROM entity_edge
             WHERE hv_id = ${input.hvId}::uuid
               AND tenant_id = ${input.tenantId}::uuid
          ),
          unit_targets AS (
            SELECT child_entity_id AS entity_id, 'UNIT'::text AS kind
              FROM edges
            UNION
            SELECT parent_entity_id AS entity_id, 'UNIT'::text AS kind
              FROM edges
          )
          SELECT entity_id, kind
            FROM unit_targets
          UNION ALL
          SELECT DISTINCT parent_entity_id AS entity_id, 'CONSOLIDATED'::text AS kind
            FROM edges
          ORDER BY kind, entity_id
        `.execute(transaction)
        : await sql<TargetRow>`
          WITH edges AS (
            SELECT child_entity_id, parent_entity_id
              FROM entity_edge
             WHERE hv_id = ${input.hvId}::uuid
               AND tenant_id = ${input.tenantId}::uuid
          ),
          all_targets AS (
            SELECT child_entity_id AS entity_id, 'UNIT'::text AS kind
              FROM edges
            UNION
            SELECT parent_entity_id AS entity_id, 'UNIT'::text AS kind
              FROM edges
            UNION ALL
            SELECT DISTINCT parent_entity_id AS entity_id, 'CONSOLIDATED'::text AS kind
              FROM edges
          )
          SELECT DISTINCT target.entity_id,
                 CASE WHEN target.entity_id = ${input.entityId}::uuid
                      THEN 'UNIT'::text
                      ELSE target.kind
                 END AS kind
            FROM all_targets target
            JOIN entity entity
              ON entity.entity_id = target.entity_id
             AND entity.tenant_id = ${input.tenantId}::uuid
           WHERE target.entity_id = ${input.entityId}::uuid
           ORDER BY kind, target.entity_id
        `.execute(transaction);
      if (input.entityId !== undefined && targets.rows.length !== 1) {
        throw new IssuanceError(
          'ISSUANCE_TARGET_INVALID',
          `Entity ${input.entityId} is not an eligible target of hierarchy ${input.hvId}.`,
          { entityId: input.entityId, hvId: input.hvId, targetCount: targets.rows.length },
        );
      }
      if (input.entityId === undefined && targets.rows.length === 0) {
        throw new IssuanceError(
          'ISSUANCE_NOT_FOUND',
          `Hierarchy ${input.hvId} has no entities to issue.`,
          { hvId: input.hvId },
        );
      }

      const issued: IssueSubmissionsResponse['issued'][number][] = [];
      const skipped: IssueSubmissionsResponse['skipped'][number][] = [];
      for (const target of targets.rows) {
        const inserted = await sql<SubmissionRow>`
          INSERT INTO submission (
            tenant_id, tv_id, entity_id, period_id, scenario_id, state,
            due_at, kind, version_no, is_current, hv_id
          ) VALUES (
            ${input.tenantId}::uuid,
            ${input.tvId}::uuid,
            ${target.entity_id}::uuid,
            ${input.periodId}::uuid,
            ${input.scenarioId}::uuid,
            'DRAFT',
            ${dueAt},
            ${target.kind},
            1,
            TRUE,
            CASE WHEN ${target.kind} = 'CONSOLIDATED' THEN ${input.hvId}::uuid ELSE NULL END
          )
          ON CONFLICT (tv_id, entity_id, period_id, scenario_id, kind)
            WHERE is_current
          DO NOTHING
          RETURNING submission_id
        `.execute(transaction);
        const submission = inserted.rows[0];
        if (!submission) {
          skipped.push({
            entityId: target.entity_id,
            kind: target.kind,
            reason: 'ALREADY_ISSUED',
          });
          continue;
        }

        await sql<EventRow>`
          INSERT INTO submission_event (
            submission_id, tenant_id, from_state, to_state, actor, comment
          ) VALUES (
            ${submission.submission_id}::uuid,
            ${input.tenantId}::uuid,
            NULL,
            'DRAFT',
            ${input.actor},
            NULL
          )
          RETURNING event_id
        `.execute(transaction);
        issued.push({
          submissionId: submission.submission_id,
          entityId: target.entity_id,
          kind: target.kind,
          state: 'DRAFT',
          dueAt: dueAt.toISOString(),
        });
      }

      return { issued, skipped };
    });
  }
}
