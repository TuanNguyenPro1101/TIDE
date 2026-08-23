import { sql, type RawBuilder } from 'kysely';

/** The aggregate methods supported by the period resolver in this round. */
export const PERIOD_ROLLUP_METHODS = ['SUM', 'AVG', 'FIRST', 'LAST', 'NONE'] as const;
export type PeriodRollupMethod = (typeof PERIOD_ROLLUP_METHODS)[number];

type SqlFragment = RawBuilder<unknown>;

/**
 * Expand each requested period to its descendants in the same SQL statement.
 *
 * The caller supplies a relation-shaped SELECT with these columns:
 * `root_period_id`, `tenant_id`, and `agg_method`. Keeping the root relation
 * generic means this module owns period traversal, not binding semantics.
 * `NONE` deliberately keeps only the root period. The ancestor walk is used
 * to make a coarser fact an explicit `#N/A` rather than silently displaying a
 * monthly total in a daily cell.
 */
export function periodScopeCte(requestedPeriods: SqlFragment): SqlFragment {
  return sql`
    requested_periods AS (
      ${requestedPeriods}
    ),
    period_scope (root_period_id, tenant_id, period_id, fiscal_year, start_date, agg_method, depth) AS (
      SELECT requested.root_period_id,
             requested.tenant_id,
             period.period_id,
             period.fiscal_year,
             period.start_date,
             requested.agg_method,
             0
      FROM requested_periods requested
      JOIN period
        ON period.tenant_id = requested.tenant_id
       AND period.period_id = requested.root_period_id
      UNION ALL
      SELECT scope.root_period_id,
             scope.tenant_id,
             child.period_id,
             child.fiscal_year,
             child.start_date,
             scope.agg_method,
             scope.depth + 1
      FROM period_scope scope
      JOIN period child
        ON child.tenant_id = scope.tenant_id
       AND child.parent_period_id = scope.period_id
      WHERE scope.agg_method <> 'NONE'
    ),
    period_ancestors (root_period_id, tenant_id, period_id, depth) AS (
      SELECT requested.root_period_id,
             requested.tenant_id,
             requested.root_period_id,
             0
      FROM requested_periods requested
      UNION ALL
      SELECT ancestors.root_period_id,
             ancestors.tenant_id,
             parent.period_id,
             ancestors.depth + 1
      FROM period_ancestors ancestors
      JOIN period child
        ON child.tenant_id = ancestors.tenant_id
       AND child.period_id = ancestors.period_id
      JOIN period parent
        ON parent.tenant_id = child.tenant_id
       AND parent.period_id = child.parent_period_id
    )
  `;
}

/**
 * Map the supported indicator method to the aggregate applied after the
 * watermark-pinned live row has been selected for every period/component.
 * FIRST and LAST use period order, never fact insertion order.
 */
export function periodAggregateSql(input: {
  readonly method: SqlFragment;
  readonly value: SqlFragment;
  readonly firstOrdinal: SqlFragment;
  readonly lastOrdinal: SqlFragment;
}): SqlFragment {
  return sql`
    CASE ${input.method}
      WHEN 'SUM' THEN SUM(${input.value})
      WHEN 'AVG' THEN AVG(${input.value})
      WHEN 'FIRST' THEN MAX(${input.value}) FILTER (WHERE ${input.firstOrdinal} = 1)
      WHEN 'LAST' THEN MAX(${input.value}) FILTER (WHERE ${input.lastOrdinal} = 1)
      WHEN 'NONE' THEN MAX(${input.value}) FILTER (WHERE ${input.firstOrdinal} = 1)
    END
  `;
}
