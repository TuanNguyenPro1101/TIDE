import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';

export type ObjectiveResultRow = {
  readonly recordId: string;
  readonly dimTupleId: string;
  readonly objectiveCode: string;
  readonly ownerDepartment: string;
  readonly level1: string;
  readonly level2: string;
  readonly level3: string;
  readonly tctObjectiveLink: string | null;
  readonly measure: string;
  readonly detail: string;
  readonly targetText: string;
};

export type ObjectiveResultSource = {
  readonly entity: { readonly entityId: string; readonly code: string; readonly name: string };
  readonly yearPeriodId: string;
  readonly quarter: { readonly periodId: string; readonly code: string };
  readonly months: readonly [
    { readonly periodId: string; readonly code: string; readonly startDate: string },
    { readonly periodId: string; readonly code: string; readonly startDate: string },
    { readonly periodId: string; readonly code: string; readonly startDate: string },
  ];
  readonly indicators: Readonly<Record<
    'OBJ_RESULT' | 'OBJ_STATUS' | 'OBJ_MILESTONE' | 'OBJ_EXPLANATION' | 'OBJ_EVIDENCE',
    string
  >>;
  readonly rows: readonly ObjectiveResultRow[];
};

export type ObjectiveResultSourceWithRoute = ObjectiveResultSource & {
  readonly sourceTemplateVersionId: string;
};

export type ObjectiveResultErrorCode =
  | 'OBJECTIVE_RESULT_PERIOD_INVALID'
  | 'OBJECTIVE_REGISTER_NOT_APPROVED'
  | 'OBJECTIVE_REGISTER_EMPTY'
  | 'OBJECTIVE_RESULT_SOURCE_INVALID'
  | 'OBJECTIVE_RESULT_ROW_COUNT_MISMATCH'
  | 'OBJECTIVE_RESULT_SCOPE_CONFLICT';

export class ObjectiveResultError extends Error {
  constructor(
    readonly code: ObjectiveResultErrorCode,
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'ObjectiveResultError';
  }
}

type SourceQueryRow = {
  quarter_period_id: string | null;
  quarter_code: string | null;
  year_period_id: string | null;
  month_count: number | null;
  months: unknown;
  entity_id: string | null;
  entity_code: string | null;
  entity_name: string | null;
  approved_register: boolean | null;
  approved_register_tv_id: string | null;
  indicator_count: number;
  indicators_valid: boolean | null;
  indicator_ids: unknown;
  candidate_count: number;
  source_count: number;
  rows: unknown;
};

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

function nullableString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  return stringValue(value, label);
}

function jsonArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be a JSON array.`);
  return value;
}

const RESULT_INDICATOR_CODES = [
  'OBJ_RESULT',
  'OBJ_STATUS',
  'OBJ_MILESTONE',
  'OBJ_EXPLANATION',
  'OBJ_EVIDENCE',
] as const;

export class PostgresObjectiveResultRepository {
  constructor(private readonly database: TideDatabase) {}

  async getSource(input: {
    readonly tenantId: string;
    readonly entityId: string;
    readonly quarterPeriodId: string;
  }): Promise<ObjectiveResultSourceWithRoute> {
    const result = await sql<SourceQueryRow>`
      WITH RECURSIVE quarter_period_tree(period_id, tenant_id, grain, code, start_date) AS (
        SELECT q.period_id, q.tenant_id, q.grain, q.code, q.start_date
          FROM period q
         WHERE q.tenant_id = ${input.tenantId}::uuid
           AND q.period_id = ${input.quarterPeriodId}::uuid
           AND q.grain = 'QUARTER'
        UNION ALL
        SELECT child.period_id, child.tenant_id, child.grain, child.code, child.start_date
          FROM quarter_period_tree parent
          JOIN period child
            ON child.parent_period_id = parent.period_id
           AND child.tenant_id = parent.tenant_id
      ),
      period_context AS (
        SELECT q.period_id::text AS quarter_period_id,
               q.code AS quarter_code,
               y.period_id::text AS year_period_id,
               count(month.period_id) FILTER (WHERE month.grain = 'MONTH')::integer AS month_count,
               coalesce(
                 jsonb_agg(
                   jsonb_build_object(
                     'periodId', month.period_id::text,
                     'code', month.code,
                     'startDate', month.start_date::text
                   ) ORDER BY month.start_date, month.period_id
                 ) FILTER (WHERE month.period_id IS NOT NULL),
                 '[]'::jsonb
               ) AS months
          FROM period q
          JOIN period y
            ON y.period_id = q.parent_period_id
           AND y.tenant_id = q.tenant_id
           AND y.grain = 'YEAR'
          LEFT JOIN quarter_period_tree month
            ON month.grain = 'MONTH'
         WHERE q.tenant_id = ${input.tenantId}::uuid
           AND q.period_id = ${input.quarterPeriodId}::uuid
           AND q.grain = 'QUARTER'
         GROUP BY q.period_id, q.code, y.period_id
      ),
      entity_context AS (
        SELECT entity_id::text AS entity_id, code AS entity_code, name AS entity_name
          FROM entity
         WHERE tenant_id = ${input.tenantId}::uuid
           AND entity_id = ${input.entityId}::uuid
      ),
      approved_register AS (
        SELECT version.tv_id::text AS source_tv_id
          FROM period_context context
          JOIN submission register
            ON register.tenant_id = ${input.tenantId}::uuid
           AND register.entity_id = ${input.entityId}::uuid
           AND register.period_id = context.year_period_id::uuid
           AND register.kind = 'UNIT'
           AND register.state = 'APPROVED'
           AND register.is_current = TRUE
          JOIN template_version version
            ON version.tv_id = register.tv_id
           AND version.tenant_id = register.tenant_id
          JOIN template
            ON template.template_id = version.template_id
           AND template.tenant_id = version.tenant_id
           AND template.code = 'OBJECTIVE_REGISTER'
         ORDER BY register.created_at DESC, version.tv_id
         LIMIT 1
      ),
      indicator_summary AS (
        SELECT count(*)::integer AS indicator_count,
               bool_and(
                 indicator.agg_method = 'NONE'
                 AND indicator.input_mode = 'INPUT_ONLY'
                 AND (
                   (indicator.code = 'OBJ_STATUS'
                    AND indicator.value_type = 'MEMBER'
                    AND dimension.code = 'objective_status')
                   OR
                   (indicator.code <> 'OBJ_STATUS'
                    AND indicator.value_type = 'TEXT'
                    AND indicator.dimension_id IS NULL)
                 )
               ) AS indicators_valid,
               coalesce(jsonb_object_agg(indicator.code, indicator.indicator_id::text), '{}'::jsonb) AS indicator_ids
          FROM indicator
          LEFT JOIN dimension
            ON dimension.dimension_id = indicator.dimension_id
           AND dimension.tenant_id = indicator.tenant_id
         WHERE indicator.tenant_id = ${input.tenantId}::uuid
           AND indicator.code IN (${sql.join(RESULT_INDICATOR_CODES.map((code) => sql`${code}`), sql`, `)})
      ),
      candidate_records AS (
        SELECT record.record_id,
               record.dim_tuple_id
          FROM record
          JOIN period_context context
            ON context.year_period_id = record.period_id::text
          JOIN collection
            ON collection.collection_id = record.collection_id
           AND collection.tenant_id = record.tenant_id
           AND collection.code = 'objective'
         WHERE record.tenant_id = ${input.tenantId}::uuid
           AND record.entity_id = ${input.entityId}::uuid
           AND record.period_id = context.year_period_id::uuid
      ),
      tuple_axes AS (
        SELECT candidate.dim_tuple_id,
               max(member.code) FILTER (WHERE dimension.code = 'objective') AS objective_code,
               max(member.code) FILTER (WHERE dimension.code = 'objective_measure') AS measure_code,
               count(*)::integer AS member_count,
               count(*) FILTER (WHERE dimension.code = 'objective')::integer AS objective_member_count,
               count(*) FILTER (WHERE dimension.code = 'objective_measure')::integer AS measure_member_count
          FROM (SELECT DISTINCT dim_tuple_id FROM candidate_records) candidate
          JOIN dim_tuple tuple
            ON tuple.tuple_id = candidate.dim_tuple_id
           AND tuple.tenant_id = ${input.tenantId}::uuid
           AND tuple.arity = 2
          JOIN dim_tuple_member tuple_member
            ON tuple_member.tuple_id = tuple.tuple_id
           AND tuple_member.tenant_id = ${input.tenantId}::uuid
          JOIN dimension_member member
            ON member.member_id = tuple_member.member_id
           AND member.dimension_id = tuple_member.dimension_id
           AND member.tenant_id = ${input.tenantId}::uuid
          JOIN dimension
            ON dimension.dimension_id = tuple_member.dimension_id
           AND dimension.tenant_id = ${input.tenantId}::uuid
         GROUP BY candidate.dim_tuple_id
      ),
      value_pivot AS (
        SELECT candidate.record_id,
               count(value.field_id)::integer AS value_count,
               count(value.field_id) FILTER (WHERE field.code = 'objective_code')::integer AS objective_code_count,
               count(value.field_id) FILTER (WHERE field.code = 'owner_department')::integer AS owner_department_count,
               count(value.field_id) FILTER (WHERE field.code = 'level_1')::integer AS level_1_count,
               count(value.field_id) FILTER (WHERE field.code = 'level_2')::integer AS level_2_count,
               count(value.field_id) FILTER (WHERE field.code = 'level_3')::integer AS level_3_count,
               count(value.field_id) FILTER (WHERE field.code = 'tct_objective_link')::integer AS tct_objective_link_count,
               count(value.field_id) FILTER (WHERE field.code = 'detail')::integer AS detail_count,
               count(value.field_id) FILTER (WHERE field.code = 'target_text')::integer AS target_text_count,
               max(value.value_text) FILTER (WHERE field.code = 'objective_code') AS objective_code,
               max(value.value_text) FILTER (WHERE field.code = 'owner_department') AS owner_department,
               max(member.code) FILTER (WHERE field.code = 'level_1') AS level_1,
               max(member.code) FILTER (WHERE field.code = 'level_2') AS level_2,
               max(member.code) FILTER (WHERE field.code = 'level_3') AS level_3,
               max(value.value_text) FILTER (WHERE field.code = 'tct_objective_link') AS tct_objective_link,
               max(value.value_text) FILTER (WHERE field.code = 'detail') AS detail,
               max(value.value_text) FILTER (WHERE field.code = 'target_text') AS target_text
          FROM candidate_records candidate
          LEFT JOIN record_value value
            ON value.record_id = candidate.record_id
           AND value.tenant_id = ${input.tenantId}::uuid
          LEFT JOIN collection_field field
            ON field.field_id = value.field_id
           AND field.tenant_id = ${input.tenantId}::uuid
          LEFT JOIN dimension_member member
            ON member.member_id = value.value_member
           AND member.tenant_id = ${input.tenantId}::uuid
         GROUP BY candidate.record_id
      ),
      source_rows AS (
        SELECT candidate.record_id::text AS record_id,
               candidate.dim_tuple_id::text AS dim_tuple_id,
               axes.objective_code,
               axes.measure_code AS measure,
               values.owner_department,
               values.level_1,
               values.level_2,
               values.level_3,
               values.tct_objective_link,
               values.detail,
               values.target_text,
               (
               axes.member_count = 2
                 AND axes.objective_member_count = 1
                 AND axes.measure_member_count = 1
                 AND values.value_count = 8
                 AND values.objective_code_count = 1
                 AND values.owner_department_count = 1
                 AND values.level_1_count = 1
                 AND values.level_2_count = 1
                 AND values.level_3_count = 1
                 AND values.tct_objective_link_count = 1
                 AND values.detail_count = 1
                 AND values.target_text_count = 1
                 AND values.objective_code = axes.objective_code
                 AND values.objective_code IS NOT NULL
                 AND values.owner_department IS NOT NULL
                 AND values.level_1 IS NOT NULL
                 AND values.level_2 IS NOT NULL
                 AND values.level_3 IS NOT NULL
                 AND values.detail IS NOT NULL
                 AND values.target_text IS NOT NULL
               ) AS is_complete
          FROM candidate_records candidate
          LEFT JOIN tuple_axes axes ON axes.dim_tuple_id = candidate.dim_tuple_id
          LEFT JOIN value_pivot values ON values.record_id = candidate.record_id
      )
      SELECT (SELECT quarter_period_id FROM period_context) AS quarter_period_id,
             (SELECT quarter_code FROM period_context) AS quarter_code,
             (SELECT year_period_id FROM period_context) AS year_period_id,
             (SELECT month_count FROM period_context) AS month_count,
             (SELECT months FROM period_context) AS months,
             (SELECT entity_id FROM entity_context) AS entity_id,
             (SELECT entity_code FROM entity_context) AS entity_code,
             (SELECT entity_name FROM entity_context) AS entity_name,
             (SELECT source_tv_id IS NOT NULL FROM approved_register) AS approved_register,
             (SELECT source_tv_id FROM approved_register) AS approved_register_tv_id,
             (SELECT indicator_count FROM indicator_summary) AS indicator_count,
             (SELECT indicators_valid FROM indicator_summary) AS indicators_valid,
             (SELECT indicator_ids FROM indicator_summary) AS indicator_ids,
             (SELECT count(*)::integer FROM candidate_records) AS candidate_count,
             (SELECT count(*)::integer FROM source_rows) AS source_count,
             coalesce(
               (SELECT jsonb_agg(
                  jsonb_build_object(
                    'recordId', record_id,
                    'dimTupleId', dim_tuple_id,
                    'objectiveCode', objective_code,
                    'ownerDepartment', owner_department,
                    'level1', level_1,
                    'level2', level_2,
                    'level3', level_3,
                    'tctObjectiveLink', tct_objective_link,
                    'measure', measure,
                    'detail', detail,
                    'targetText', target_text,
                    'isComplete', is_complete
                  ) ORDER BY objective_code, measure, record_id
                ) FROM source_rows),
               '[]'::jsonb
             ) AS rows
    `.execute(this.database);

    const row = result.rows[0];
    if (!row || row.quarter_period_id === null || row.quarter_code === null
      || row.year_period_id === null || row.month_count !== 3) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_PERIOD_INVALID',
        'The selected period is not a quarter with one year parent and three months.',
        { quarterPeriodId: input.quarterPeriodId },
      );
    }
    if (row.entity_id === null || row.entity_code === null || row.entity_name === null) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_SOURCE_INVALID',
        'The selected entity is not available in the tenant.',
        { entityId: input.entityId },
      );
    }
    if (row.approved_register !== true) {
      throw new ObjectiveResultError(
        'OBJECTIVE_REGISTER_NOT_APPROVED',
        'The selected entity has no approved objective register for the year.',
        { entityId: input.entityId, yearPeriodId: row.year_period_id },
      );
    }
    if (row.approved_register_tv_id === null) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_SOURCE_INVALID',
        'The approved objective register template version could not be resolved.',
        { entityId: input.entityId, yearPeriodId: row.year_period_id },
      );
    }
    if (row.indicator_count !== RESULT_INDICATOR_CODES.length || row.indicators_valid !== true) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_SOURCE_INVALID',
        'The result indicators are missing or have invalid shapes.',
        { tenantId: input.tenantId },
      );
    }
    if (row.candidate_count === 0) {
      throw new ObjectiveResultError(
        'OBJECTIVE_REGISTER_EMPTY',
        'The approved objective register has no projected rows.',
        { entityId: input.entityId, yearPeriodId: row.year_period_id },
      );
    }

    const months = jsonArray(row.months, 'period months').map((value) => {
      const month = objectValue(value, 'period month');
      return {
        periodId: stringValue(month.periodId, 'periodId'),
        code: stringValue(month.code, 'period code'),
        startDate: stringValue(month.startDate, 'period start date'),
      };
    });
    if (months.length !== 3) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_PERIOD_INVALID',
        'The selected quarter does not contain exactly three months.',
        { quarterPeriodId: input.quarterPeriodId },
      );
    }

    const indicatorObject = objectValue(row.indicator_ids, 'result indicators');
    const indicators = Object.fromEntries(RESULT_INDICATOR_CODES.map((code) => [
      code,
      stringValue(indicatorObject[code], code),
    ])) as ObjectiveResultSource['indicators'];
    const rawRows = jsonArray(row.rows, 'objective result rows');
    const rows = rawRows.map((value) => {
      const sourceRow = objectValue(value, 'objective result row');
      if (sourceRow.isComplete !== true) {
        throw new ObjectiveResultError(
          'OBJECTIVE_RESULT_SOURCE_INVALID',
          'A projected objective row is incomplete.',
          { recordId: sourceRow.recordId ?? null },
        );
      }
      return {
        recordId: stringValue(sourceRow.recordId, 'recordId'),
        dimTupleId: stringValue(sourceRow.dimTupleId, 'dimTupleId'),
        objectiveCode: stringValue(sourceRow.objectiveCode, 'objectiveCode'),
        ownerDepartment: stringValue(sourceRow.ownerDepartment, 'ownerDepartment'),
        level1: stringValue(sourceRow.level1, 'level1'),
        level2: stringValue(sourceRow.level2, 'level2'),
        level3: stringValue(sourceRow.level3, 'level3'),
        tctObjectiveLink: nullableString(sourceRow.tctObjectiveLink, 'tctObjectiveLink'),
        measure: stringValue(sourceRow.measure, 'measure'),
        detail: stringValue(sourceRow.detail, 'detail'),
        targetText: stringValue(sourceRow.targetText, 'targetText'),
      };
    });
    if (row.source_count !== row.candidate_count || rows.length !== row.candidate_count) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_SOURCE_INVALID',
        'The projected objective rows do not have the required tuple and field shape.',
        { candidateCount: row.candidate_count, sourceCount: row.source_count },
      );
    }

    return {
      entity: { entityId: row.entity_id, code: row.entity_code, name: row.entity_name },
      yearPeriodId: row.year_period_id,
      quarter: { periodId: row.quarter_period_id, code: row.quarter_code },
      months: months as unknown as ObjectiveResultSource['months'],
      indicators,
      sourceTemplateVersionId: row.approved_register_tv_id,
      rows,
    };
  }
}
