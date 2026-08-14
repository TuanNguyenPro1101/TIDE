import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';
import {
  liquidityReportResponseSchema,
  type LiquidityReportResponse,
} from '@tide/shared';

import { periodWindowCte } from './period-coordinate';
import { SubmissionCommitError } from '../submission/commit.service';
import type { LiquidityReportQuery, LiquidityReportRepository } from '../reports/liquidity-report.types';

interface LiquidityReportRow {
  entity_id: string;
  entity_code: string;
  entity_name: string;
  period_id: string;
  period_code: string;
  period_offset: number;
  has_approved_submission: boolean;
  indicator_code: string | null;
  value_num: string | null;
  currency_code: string | null;
  total_funding_need: string | null;
  total_currency_code: string | null;
}

const REPORT_INDICATORS = ['CASH_CLOSING', 'CASH_MIN_BUFFER', 'CASH_FUNDING_NEED'] as const;
type ReportIndicator = typeof REPORT_INDICATORS[number];

function metricKey(entityId: string, periodId: string, indicatorCode: ReportIndicator): string {
  return `${entityId}\u0000${periodId}\u0000${indicatorCode}`;
}

function metric(
  valueNum: string | null,
  currencyCode: string | null,
): { readonly valueNum: string; readonly currencyCode: string } | null {
  if (valueNum === null || currencyCode === null) return null;
  return { valueNum, currencyCode };
}

export class PostgresLiquidityReportRepository implements LiquidityReportRepository {
  constructor(private readonly database: TideDatabase) {}

  async getReport(input: LiquidityReportQuery): Promise<LiquidityReportResponse> {
    const entityScope = input.entityId === undefined
      ? sql``
      : sql`AND entity.entity_id = ${input.entityId}::uuid`;
    const result = await sql<LiquidityReportRow>`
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
          SELECT entity.entity_id, entity.code, entity.name
            FROM entity
            JOIN entity_targets target ON target.entity_id = entity.entity_id
           WHERE entity.tenant_id = ${input.tenantId}::uuid
             ${entityScope}
        ),
        ${periodWindowCte({ tenantId: input.tenantId, periodId: input.periodId, periodCount: 6 })},
        approved_unit_submissions AS (
          SELECT DISTINCT ON (submission.entity_id)
                 submission.entity_id,
                 submission.submission_id
            FROM submission
            JOIN template_version
              ON template_version.tv_id = submission.tv_id
             AND template_version.tenant_id = submission.tenant_id
            JOIN template
              ON template.template_id = template_version.template_id
             AND template.tenant_id = template_version.tenant_id
           WHERE submission.tenant_id = ${input.tenantId}::uuid
             AND submission.period_id = ${input.periodId}::uuid
             AND submission.scenario_id = ${input.scenarioId}::uuid
             AND submission.kind = 'UNIT'
             AND submission.state = 'APPROVED'
             AND submission.is_current = TRUE
             -- This report is defined by the cash-flow template capability,
             -- not by the indicator set alone. It deliberately follows the
             -- template code across versions; consolidation pins a specific
             -- tv_id because it answers a different snapshot question.
             AND template.code = 'CASHFLOW_DEMO'
           ORDER BY submission.entity_id, submission.version_no DESC, submission.submission_id DESC
        ),
        eligible_cells AS (
          SELECT facts.entity_id,
                 facts.period_id,
                 indicator.code AS indicator_code,
                 facts.currency_code,
                 SUM(facts.value_num) AS value_num
            FROM fact_current facts
            JOIN indicator
              ON indicator.indicator_id = facts.indicator_id
             AND indicator.tenant_id = facts.tenant_id
            LEFT JOIN approved_unit_submissions approved
              ON approved.submission_id = facts.submission_id
             AND approved.entity_id = facts.entity_id
           WHERE facts.tenant_id = ${input.tenantId}::uuid
             AND facts.period_id IN (SELECT period_id FROM report_periods)
             AND facts.scenario_id = ${input.scenarioId}::uuid
             AND facts.is_void = FALSE
             AND indicator.code IN ('CASH_CLOSING', 'CASH_MIN_BUFFER', 'CASH_FUNDING_NEED')
             AND (facts.submission_id IS NULL OR approved.submission_id IS NOT NULL)
           GROUP BY facts.entity_id, facts.period_id, indicator.code, facts.currency_code
        ),
        report_totals AS (
          SELECT period_id,
                 currency_code,
                 SUM(value_num) AS total_funding_need
            FROM eligible_cells
            JOIN report_entities report_total_entity
              ON report_total_entity.entity_id = eligible_cells.entity_id
           WHERE indicator_code = 'CASH_FUNDING_NEED'
           GROUP BY period_id, currency_code
        )
      SELECT report_entities.entity_id,
             report_entities.code AS entity_code,
             report_entities.name AS entity_name,
             report_periods.period_id,
             report_periods.code AS period_code,
             report_periods.period_offset,
             (approved_unit_submissions.submission_id IS NOT NULL) AS has_approved_submission,
             eligible_cells.indicator_code,
             eligible_cells.value_num::text AS value_num,
             eligible_cells.currency_code,
             report_totals.total_funding_need::text AS total_funding_need,
             report_totals.currency_code AS total_currency_code
        FROM report_entities
        CROSS JOIN report_periods
        LEFT JOIN approved_unit_submissions
          ON approved_unit_submissions.entity_id = report_entities.entity_id
        LEFT JOIN eligible_cells
          ON eligible_cells.entity_id = report_entities.entity_id
         AND eligible_cells.period_id = report_periods.period_id
        LEFT JOIN report_totals
          ON report_totals.period_id = report_periods.period_id
         AND report_totals.currency_code = eligible_cells.currency_code
       ORDER BY report_entities.code, report_periods.period_offset, eligible_cells.indicator_code
    `.execute(this.database);

    const periodById = new Map<string, { periodId: string; code: string; periodOffset: number }>();
    const entityById = new Map<string, {
      entityId: string;
      entityCode: string;
      entityName: string;
      reported: boolean;
    }>();
    const values = new Map<string, {
      closingBalance: ReturnType<typeof metric>;
      minimumBuffer: ReturnType<typeof metric>;
      fundingNeed: ReturnType<typeof metric>;
    }>();
    const totalsByPeriod = new Map<string, ReturnType<typeof metric>>();
    const seenMetrics = new Map<string, string>();

    for (const row of result.rows) {
      periodById.set(row.period_id, {
        periodId: row.period_id,
        code: row.period_code,
        periodOffset: row.period_offset,
      });
      const currentEntity = entityById.get(row.entity_id);
      entityById.set(row.entity_id, {
        entityId: row.entity_id,
        entityCode: row.entity_code,
        entityName: row.entity_name,
        reported: currentEntity?.reported === true || row.has_approved_submission,
      });
      const valueKey = `${row.entity_id}\u0000${row.period_id}`;
      const currentValues = values.get(valueKey) ?? {
        closingBalance: null,
        minimumBuffer: null,
        fundingNeed: null,
      };
      if (row.indicator_code !== null) {
        if (!REPORT_INDICATORS.includes(row.indicator_code as ReportIndicator)) {
          throw new Error(`Unexpected liquidity report indicator ${row.indicator_code}.`);
        }
        const key = metricKey(row.entity_id, row.period_id, row.indicator_code as ReportIndicator);
        const previousCurrency = seenMetrics.get(key);
        if (previousCurrency !== undefined && previousCurrency !== (row.currency_code ?? '')) {
          throw new SubmissionCommitError(
            'CURRENCY_UNRESOLVED',
            'The liquidity report has multiple currencies at one coordinate.',
            { entityId: row.entity_id, periodId: row.period_id, indicatorCode: row.indicator_code },
          );
        }
        seenMetrics.set(key, row.currency_code ?? '');
        const value = metric(row.value_num, row.currency_code);
        if (row.indicator_code === 'CASH_CLOSING') currentValues.closingBalance = value;
        if (row.indicator_code === 'CASH_MIN_BUFFER') currentValues.minimumBuffer = value;
        if (row.indicator_code === 'CASH_FUNDING_NEED') currentValues.fundingNeed = value;
      }
      values.set(valueKey, currentValues);
      if (row.total_funding_need !== null) {
        const total = metric(row.total_funding_need, row.total_currency_code);
        const previous = totalsByPeriod.get(row.period_id);
        if (previous !== undefined && JSON.stringify(previous) !== JSON.stringify(total)) {
          throw new SubmissionCommitError(
            'CURRENCY_UNRESOLVED',
            'The liquidity report has multiple total currencies at one period.',
            { periodId: row.period_id },
          );
        }
        totalsByPeriod.set(row.period_id, total);
      }
    }

    const periods = [...periodById.values()].sort((left, right) => left.periodOffset - right.periodOffset);
    if (periods.length !== 6) {
      throw new SubmissionCommitError(
        'NOT_FOUND',
        'The liquidity report period window is unavailable.',
        { periodId: input.periodId },
      );
    }
    const entities = [...entityById.values()].sort((left, right) => left.entityCode.localeCompare(right.entityCode));
    const rows = entities.map((entity) => ({
      entityId: entity.entityId,
      entityCode: entity.entityCode,
      entityName: entity.entityName,
      status: entity.reported ? 'REPORTED' as const : 'NOT_REPORTED' as const,
      values: periods.map((period) => {
        const cell = values.get(`${entity.entityId}\u0000${period.periodId}`) ?? {
          closingBalance: null,
          minimumBuffer: null,
          fundingNeed: null,
        };
        return {
          periodId: period.periodId,
          closingBalance: entity.reported ? cell.closingBalance : null,
          minimumBuffer: entity.reported ? cell.minimumBuffer : null,
          fundingNeed: entity.reported ? cell.fundingNeed : null,
        };
      }),
    }));
    const allReported = rows.length > 0 && rows.every((row) => row.status === 'REPORTED');
    const totals = periods.map((period) => ({
      periodId: period.periodId,
      fundingNeed: allReported ? (totalsByPeriod.get(period.periodId) ?? null) : null,
    }));

    return liquidityReportResponseSchema.parse({
      periodId: input.periodId,
      scenarioId: input.scenarioId,
      periods,
      rows,
      totals,
    });
  }
}
