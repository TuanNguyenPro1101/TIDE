import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';
import {
  objectiveReportResponseSchema,
  objectiveStatusCodes,
  type ObjectiveReportResponse,
  type ObjectiveStatusCode,
} from '@tide/shared';

import { SubmissionCommitError } from '../submission/commit.service';
import type { ObjectiveReportQuery, ObjectiveReportRepository } from '../reports/objective-report.types';

type ObjectiveReportSqlRow = {
  period_id: string | null;
  period_code: string | null;
  scenario_id: string | null;
  rows: unknown;
  pending: unknown;
};

type ObjectiveReportSqlItem = {
  entityId: string;
  entityCode: string;
  entityName: string;
  objectiveCode: string;
  measure: string;
  tctObjectiveLink: string | null;
  quarterResult: string | null;
  statusRaw: string | null;
  explanation: string | null;
};

type PendingSqlItem = {
  entityId: string;
  entityCode: string;
  entityName: string;
  reason: 'NOT_SUBMITTED' | 'NOT_APPROVED';
  currentState: 'DRAFT' | 'SUBMITTED' | 'PROCESSING' | 'UNDER_REVIEW' | 'RETURNED' | 'CANCELLED' | null;
};

function jsonArray<T>(value: unknown): readonly T[] {
  if (Array.isArray(value)) return value as readonly T[];
  return [];
}

function statusCode(raw: string | null): ObjectiveStatusCode {
  const trimmed = raw?.trim() ?? '';
  return trimmed === '' ? 'Chưa đánh giá' : trimmed as ObjectiveStatusCode;
}

function linked(raw: string | null): boolean {
  return raw !== null && raw.trim().length > 0;
}

function summary(items: readonly ObjectiveReportSqlItem[]) {
  const statusCounts = objectiveStatusCodes.map((code) => ({
    statusCode: code,
    count: items.filter((item) => statusCode(item.statusRaw) === code).length,
  }));
  const linkedObjectiveCount = items.filter((item) => linked(item.tctObjectiveLink)).length;
  return {
    objectiveCount: items.length,
    linkedObjectiveCount,
    linkedPercent: items.length === 0 ? null : Math.round((linkedObjectiveCount / items.length) * 1000) / 10,
    statusCounts,
  };
}

export class PostgresObjectiveReportRepository implements ObjectiveReportRepository {
  constructor(private readonly database: TideDatabase) {}

  async getReport(input: ObjectiveReportQuery): Promise<ObjectiveReportResponse> {
    const entityScope = input.entityId === undefined
      ? sql``
      : sql`AND entity.entity_id = ${input.entityId}::uuid`;
    const result = await sql<ObjectiveReportSqlRow>`
      WITH RECURSIVE
        quarter_tree AS (
          SELECT quarter.period_id,
                 quarter.tenant_id,
                 quarter.grain,
                 quarter.code,
                 quarter.start_date
            FROM period quarter
           WHERE quarter.tenant_id = ${input.tenantId}::uuid
             AND quarter.period_id = ${input.periodId}::uuid
             AND quarter.grain = 'QUARTER'
          UNION ALL
          SELECT child.period_id,
                 child.tenant_id,
                 child.grain,
                 child.code,
                 child.start_date
            FROM quarter_tree parent
            JOIN period child
              ON child.parent_period_id = parent.period_id
             AND child.tenant_id = parent.tenant_id
        ),
        period_context AS (
          SELECT quarter.period_id::text AS period_id,
                 quarter.code AS period_code,
                 scenario.scenario_id::text AS scenario_id,
                 year.period_id::text AS year_period_id
            FROM period quarter
            JOIN period year
              ON year.period_id = quarter.parent_period_id
             AND year.tenant_id = quarter.tenant_id
             AND year.grain = 'YEAR'
            JOIN scenario
              ON scenario.scenario_id = ${input.scenarioId}::uuid
             AND scenario.tenant_id = quarter.tenant_id
           WHERE quarter.tenant_id = ${input.tenantId}::uuid
             AND quarter.period_id = ${input.periodId}::uuid
             AND quarter.grain = 'QUARTER'
        ),
        third_month AS (
          SELECT period_id
            FROM (
              SELECT period_id,
                     row_number() OVER (ORDER BY start_date, period_id) - 1 AS period_offset
                FROM quarter_tree
               WHERE grain = 'MONTH'
            ) month_periods
           WHERE period_offset = 2
        ),
        active_hierarchy AS (
          SELECT hierarchy.hv_id,
                 hierarchy.tenant_id
            FROM hierarchy_version hierarchy
           WHERE hierarchy.tenant_id = ${input.tenantId}::uuid
             AND hierarchy.status = 'ACTIVE'
           ORDER BY hierarchy.valid_from DESC, hierarchy.hv_id DESC
           LIMIT 1
        ),
        report_entities AS (
          SELECT entity.entity_id,
                 entity.code AS entity_code,
                 entity.name AS entity_name
            FROM entity
            JOIN entity_edge edge
              ON edge.child_entity_id = entity.entity_id
             AND edge.tenant_id = entity.tenant_id
            JOIN active_hierarchy hierarchy
              ON hierarchy.hv_id = edge.hv_id
             AND hierarchy.tenant_id = edge.tenant_id
           WHERE entity.tenant_id = ${input.tenantId}::uuid
             AND (entity.valid_to IS NULL OR entity.valid_to >= DATE '2026-01-01')
             ${entityScope}
           GROUP BY entity.entity_id, entity.code, entity.name
        ),
        current_result_submissions AS (
          SELECT DISTINCT ON (submission.entity_id)
                 submission.entity_id,
                 submission.submission_id,
                 submission.tv_id,
                 submission.state
            FROM submission
            JOIN template_version_issuance_scope scope
              ON scope.tv_id = submission.tv_id
             AND scope.tenant_id = submission.tenant_id
             AND scope.entity_id = submission.entity_id
             AND scope.period_id = submission.period_id
           WHERE submission.tenant_id = ${input.tenantId}::uuid
             AND submission.period_id = ${input.periodId}::uuid
             AND submission.scenario_id = ${input.scenarioId}::uuid
             AND submission.kind = 'UNIT'
             AND submission.is_current = TRUE
           ORDER BY submission.entity_id, submission.version_no DESC, submission.submission_id DESC
        ),
        approved_result_submissions AS (
          SELECT current_submission.*
            FROM current_result_submissions current_submission
           WHERE current_submission.state = 'APPROVED'
        ),
        objective_rows AS (
          SELECT record.entity_id,
                 record.record_id,
                 record.dim_tuple_id,
                 max(member.code) FILTER (WHERE dimension.code = 'objective') AS objective_code,
                 max(member.code) FILTER (WHERE dimension.code = 'objective_measure') AS measure,
                 max(tct_value.value_text) AS tct_objective_link
            FROM record
            JOIN report_entities entity
              ON entity.entity_id = record.entity_id
            JOIN period_context context
              ON context.year_period_id = record.period_id::text
            JOIN collection
              ON collection.collection_id = record.collection_id
             AND collection.tenant_id = record.tenant_id
             AND collection.code = 'objective'
            JOIN dim_tuple tuple
              ON tuple.tuple_id = record.dim_tuple_id
             AND tuple.tenant_id = record.tenant_id
             AND tuple.arity = 2
            JOIN dim_tuple_member tuple_member
              ON tuple_member.tuple_id = tuple.tuple_id
             AND tuple_member.tenant_id = record.tenant_id
            JOIN dimension_member member
              ON member.member_id = tuple_member.member_id
             AND member.dimension_id = tuple_member.dimension_id
             AND member.tenant_id = record.tenant_id
            JOIN dimension
              ON dimension.dimension_id = tuple_member.dimension_id
             AND dimension.tenant_id = record.tenant_id
            LEFT JOIN collection_field tct_field
              ON tct_field.collection_id = collection.collection_id
             AND tct_field.tenant_id = record.tenant_id
             AND tct_field.code = 'tct_objective_link'
            LEFT JOIN record_value tct_value
              ON tct_value.record_id = record.record_id
             AND tct_value.field_id = tct_field.field_id
             AND tct_value.tenant_id = record.tenant_id
           WHERE record.tenant_id = ${input.tenantId}::uuid
           GROUP BY record.entity_id, record.record_id, record.dim_tuple_id
        ),
        report_items AS (
          SELECT entity.entity_id,
                 entity.entity_code,
                 entity.entity_name,
                 objective.objective_code,
                 objective.measure,
                 objective.tct_objective_link,
                 result_cell.raw_value AS quarter_result,
                 status_cell.raw_value AS status_raw,
                 explanation_cell.raw_value AS explanation
            FROM objective_rows objective
            JOIN report_entities entity
              ON entity.entity_id = objective.entity_id
            JOIN approved_result_submissions submission
              ON submission.entity_id = objective.entity_id
            CROSS JOIN third_month
            JOIN cell_binding result_binding
              ON result_binding.tv_id = submission.tv_id
             AND result_binding.tenant_id = ${input.tenantId}::uuid
             AND result_binding.dim_tuple_id = objective.dim_tuple_id
             AND result_binding.period_grain = 'MONTH'
             AND result_binding.period_offset = 2
            JOIN indicator result_indicator
              ON result_indicator.indicator_id = result_binding.indicator_id
             AND result_indicator.tenant_id = result_binding.tenant_id
             AND result_indicator.code = 'OBJ_RESULT'
            LEFT JOIN submission_cell_value result_cell
              ON result_cell.submission_id = submission.submission_id
             AND result_cell.tenant_id = ${input.tenantId}::uuid
             AND result_cell.sheet_name = result_binding.sheet_name
             AND result_cell.cell_ref = result_binding.cell_ref
            LEFT JOIN cell_binding status_binding
              ON status_binding.tv_id = submission.tv_id
             AND status_binding.tenant_id = ${input.tenantId}::uuid
             AND status_binding.dim_tuple_id = objective.dim_tuple_id
             AND status_binding.period_grain = 'MONTH'
             AND status_binding.period_offset = 2
             AND EXISTS (
               SELECT 1
                 FROM indicator status_binding_indicator
                WHERE status_binding_indicator.indicator_id = status_binding.indicator_id
                  AND status_binding_indicator.tenant_id = ${input.tenantId}::uuid
                  AND status_binding_indicator.code = 'OBJ_STATUS'
             )
            LEFT JOIN indicator status_indicator
              ON status_indicator.indicator_id = status_binding.indicator_id
             AND status_indicator.tenant_id = status_binding.tenant_id
             AND status_indicator.code = 'OBJ_STATUS'
            LEFT JOIN submission_cell_value status_cell
              ON status_cell.submission_id = submission.submission_id
             AND status_cell.tenant_id = ${input.tenantId}::uuid
             AND status_cell.sheet_name = status_binding.sheet_name
             AND status_cell.cell_ref = status_binding.cell_ref
            LEFT JOIN cell_binding explanation_binding
              ON explanation_binding.tv_id = submission.tv_id
             AND explanation_binding.tenant_id = ${input.tenantId}::uuid
             AND explanation_binding.dim_tuple_id = objective.dim_tuple_id
             AND explanation_binding.period_offset = 0
             AND (explanation_binding.period_grain IS NULL OR explanation_binding.period_grain = 'QUARTER')
             AND EXISTS (
               SELECT 1
                 FROM indicator explanation_binding_indicator
                WHERE explanation_binding_indicator.indicator_id = explanation_binding.indicator_id
                  AND explanation_binding_indicator.tenant_id = ${input.tenantId}::uuid
                  AND explanation_binding_indicator.code = 'OBJ_EXPLANATION'
             )
            LEFT JOIN indicator explanation_indicator
              ON explanation_indicator.indicator_id = explanation_binding.indicator_id
             AND explanation_indicator.tenant_id = explanation_binding.tenant_id
             AND explanation_indicator.code = 'OBJ_EXPLANATION'
            LEFT JOIN submission_cell_value explanation_cell
              ON explanation_cell.submission_id = submission.submission_id
             AND explanation_cell.tenant_id = ${input.tenantId}::uuid
             AND explanation_cell.sheet_name = explanation_binding.sheet_name
             AND explanation_cell.cell_ref = explanation_binding.cell_ref
        ),
        pending_entities AS (
          SELECT entity.entity_id,
                 entity.entity_code,
                 entity.entity_name,
                 CASE
                   WHEN current_submission.submission_id IS NULL
                     OR current_submission.state IN ('DRAFT', 'RETURNED', 'CANCELLED')
                     THEN 'NOT_SUBMITTED'
                   ELSE 'NOT_APPROVED'
                 END AS reason,
                 current_submission.state AS current_state
            FROM report_entities entity
            LEFT JOIN current_result_submissions current_submission
              ON current_submission.entity_id = entity.entity_id
           WHERE current_submission.submission_id IS NULL
              OR current_submission.state <> 'APPROVED'
        )
      SELECT context.period_id,
             context.period_code,
             context.scenario_id,
             coalesce(
               (SELECT jsonb_agg(jsonb_build_object(
                  'entityId', entity_id,
                  'entityCode', entity_code,
                  'entityName', entity_name,
                  'objectiveCode', objective_code,
                  'measure', measure,
                  'tctObjectiveLink', tct_objective_link,
                  'quarterResult', quarter_result,
                  'statusRaw', status_raw,
                  'explanation', explanation
                ) ORDER BY entity_code, objective_code, measure)
                  FROM report_items),
               '[]'::jsonb
             ) AS rows,
             coalesce(
               (SELECT jsonb_agg(jsonb_build_object(
                  'entityId', entity_id,
                  'entityCode', entity_code,
                  'entityName', entity_name,
                  'reason', reason,
                  'currentState', current_state
                ) ORDER BY entity_code)
                  FROM pending_entities),
               '[]'::jsonb
             ) AS pending
        FROM period_context context
    `.execute(this.database);

    const row = result.rows[0];
    if (!row || row.period_id === null || row.period_code === null || row.scenario_id === null) {
      throw new SubmissionCommitError(
        'NOT_FOUND',
        'The requested objective report period or scenario was not found.',
        { periodId: input.periodId, scenarioId: input.scenarioId },
      );
    }

    const items = jsonArray<ObjectiveReportSqlItem>(row.rows);
    const pending = jsonArray<PendingSqlItem>(row.pending);
    const byEntity = new Map<string, ObjectiveReportSqlItem[]>();
    for (const item of items) {
      const current = byEntity.get(item.entityId) ?? [];
      current.push(item);
      byEntity.set(item.entityId, current);
    }
    const rows = [...byEntity.values()].map((entityItems) => {
      const first = entityItems[0]!;
      return {
        entityId: first.entityId,
        entityCode: first.entityCode,
        entityName: first.entityName,
        ...summary(entityItems),
      };
    }).sort((left, right) => left.entityCode.localeCompare(right.entityCode));
    const attention = items
      .map((item) => ({
        entityId: item.entityId,
        entityCode: item.entityCode,
        entityName: item.entityName,
        objectiveCode: item.objectiveCode,
        measure: item.measure,
        statusCode: statusCode(item.statusRaw),
        quarterResult: item.quarterResult,
        explanation: item.explanation,
      }))
      .filter((item) => item.statusCode === 'Không đạt' || item.statusCode === 'Chưa đánh giá');

    return objectiveReportResponseSchema.parse({
      periodId: row.period_id,
      periodCode: row.period_code,
      scenarioId: row.scenario_id,
      summary: summary(items),
      rows,
      attention,
      pending,
    });
  }
}
