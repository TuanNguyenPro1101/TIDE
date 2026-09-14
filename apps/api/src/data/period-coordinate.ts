import { sql, type RawBuilder } from 'kysely';

type SqlFragment = RawBuilder<unknown>;

function periodOrderCte(tenantId: string): SqlFragment {
  return sql`
    period_order AS (
      SELECT p.period_id,
             p.tenant_id,
             p.grain,
             p.fiscal_year,
             p.code,
             row_number() OVER (
               PARTITION BY p.tenant_id, p.grain
               ORDER BY p.start_date, p.period_id
             ) AS ordinal
      FROM period p
      WHERE p.tenant_id = ${tenantId}::uuid
    )
  `;
}

/** The ordered six-period window used by read-only report projections. */
export function periodWindowCte(input: {
  readonly tenantId: string;
  readonly periodId: string;
  readonly periodCount: number;
}): SqlFragment {
  return sql`
    ${periodOrderCte(input.tenantId)},
    base_period AS (
      SELECT p.tenant_id, p.grain, po.ordinal
      FROM period p
      JOIN period_order po ON po.period_id = p.period_id
      WHERE p.tenant_id = ${input.tenantId}::uuid
        AND p.period_id = ${input.periodId}::uuid
    ),
    report_periods AS (
      SELECT po.period_id,
             po.code,
             (po.ordinal - bp.ordinal)::int AS period_offset
      FROM period_order po
      JOIN base_period bp
        ON bp.tenant_id = po.tenant_id
       AND bp.grain = po.grain
      WHERE po.ordinal >= bp.ordinal
        AND po.ordinal < bp.ordinal + ${input.periodCount}
    )
  `;
}

/**
 * Resolve a binding's period offset against the same ordered period set used
 * by fact resolution. The caller must already provide a `request_methods` CTE
 * with binding_id, tenant_id, period_offset and agg_method columns.
 *
 * Keeping the ordinal calculation here means reads and fact writes cannot
 * quietly disagree about what "the third period after this one" means.
 */
export function periodCoordinateCtes(input: {
  readonly tenantId: string;
  readonly periodId: string;
}): SqlFragment {
  return sql`
    ${periodOrderCte(input.tenantId)},
    base_period AS (
      SELECT p.tenant_id, p.period_id, p.grain, p.fiscal_year, p.start_date, po.ordinal
      FROM period p
      JOIN period_order po ON po.period_id = p.period_id
      WHERE p.tenant_id = ${input.tenantId}::uuid
        AND p.period_id = ${input.periodId}::uuid
    ),
    descendant_periods(period_id, tenant_id, grain, fiscal_year, start_date) AS (
      SELECT bp.period_id, bp.tenant_id, bp.grain, bp.fiscal_year, bp.start_date
      FROM base_period bp
      UNION ALL
      SELECT child.period_id,
             parent.tenant_id,
             child.grain,
             child.fiscal_year,
             child.start_date
      FROM descendant_periods parent
      JOIN period child
        ON child.parent_period_id = parent.period_id
       AND child.tenant_id = parent.tenant_id
    ),
    descendant_period_order AS (
      SELECT dp.period_id,
             dp.tenant_id,
             dp.grain,
             dp.fiscal_year,
             row_number() OVER (
               PARTITION BY dp.tenant_id, dp.grain
               ORDER BY dp.start_date, dp.period_id
             ) - 1 AS ordinal
      FROM descendant_periods dp
    ),
    binding_period AS (
      SELECT r.binding_id,
             r.tenant_id,
             po.period_id,
             po.fiscal_year,
             r.agg_method
      FROM request_methods r
      JOIN base_period bp ON bp.tenant_id = r.tenant_id
      JOIN period_order po
        ON po.tenant_id = bp.tenant_id
       AND po.grain = bp.grain
       AND po.ordinal = bp.ordinal + r.period_offset
       AND r.period_grain IS NULL
      UNION ALL
      SELECT r.binding_id,
             r.tenant_id,
             dpo.period_id,
             dpo.fiscal_year,
             r.agg_method
      FROM request_methods r
      JOIN descendant_period_order dpo
        ON dpo.tenant_id = r.tenant_id
       AND dpo.grain = r.period_grain
       AND dpo.ordinal = r.period_offset
      WHERE r.period_grain IS NOT NULL
    ),
    period_resolution AS (
      SELECT r.binding_id,
             r.period_offset,
             bp.period_id,
             bp.fiscal_year
      FROM request_methods r
      LEFT JOIN binding_period bp
        ON bp.binding_id = r.binding_id
       AND bp.tenant_id = r.tenant_id
    )
  `;
}
