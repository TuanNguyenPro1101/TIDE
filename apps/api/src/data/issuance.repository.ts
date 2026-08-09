import { sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';
import type {
  IssuancePeriodsResponse,
  IssueSubmissionsRequest,
  IssueSubmissionsResponse,
  SubmissionKind,
} from '@tide/shared';

import { IssuanceError } from '../issuance/issuance.errors';
import type { IssuanceRepository } from '../issuance/types';
import { PostgresProgressRepository } from './progress.repository';
import {
  calculateWorkingDeadline,
  WorkingCalendarUnavailableError,
} from './working-calendar';

interface TemplateStatusRow {
  status: string;
}

interface IssueContextRow {
  start_date: string;
  sla_hours: number;
}

interface TargetRow {
  entity_id: string;
  kind: SubmissionKind;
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
}

export class PostgresIssuanceRepository implements IssuanceRepository {
  constructor(private readonly database: TideDatabase) {}

  async getProgress(input: Parameters<IssuanceRepository['getProgress']>[0]) {
    return new PostgresProgressRepository(this.database).getProgress(input);
  }

  async getPeriods(input: Parameters<IssuanceRepository['getPeriods']>[0]): Promise<IssuancePeriodsResponse> {
    const entityScope = input.roleCode === 'PARENT_APPROVER'
      ? sql``
      : sql`AND submission.entity_id = ${input.actorEntityId}::uuid`;
    const result = await sql<IssuedPeriodRow>`
      SELECT period.period_id,
             period.code,
             submission.scenario_id,
             MIN(event.at) AS issued_at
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
      })),
    };
  }

  async issue(input: IssueSubmissionsRequest & { readonly tenantId: string; readonly actor: string }):
    Promise<IssueSubmissionsResponse> {
    return this.database.transaction().execute(async (transaction) => {
      const template = await sql<TemplateStatusRow>`
        SELECT status
          FROM template_version
         WHERE tv_id = ${input.tvId}::uuid
           AND tenant_id = ${input.tenantId}::uuid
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

      const context = await sql<IssueContextRow>`
        SELECT p.start_date::text,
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

      let dueAt: Date;
      try {
        dueAt = await calculateWorkingDeadline(transaction, {
          tenantId: input.tenantId,
          startDate: contextRow.start_date,
          slaHours: contextRow.sla_hours,
        });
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

      const targets = await sql<TargetRow>`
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
      `.execute(transaction);
      if (targets.rows.length === 0) {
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
