-- up
-- L2 FACT STORE — approved truth. ERD.md §L2. The most expensive table in the
-- system to get wrong, so read this whole header before changing anything.
--
-- D45: fact_value is INSERT-ONLY. There is no valid_to column, because closing
-- one would itself be an UPDATE, and rule #1 forbids that. The live row for a
-- coordinate is the newest valid_from; `fact_current` derives it. UPDATE and
-- DELETE are revoked from the application role in 0008.
--
-- D5: a cell's value is the SUM of its live components, never a single stored
-- number. Component identity is (coordinate, source_type, component_key).
-- Correcting a component means inserting a new row with the same
-- component_key. Several adjustments coexist because each carries its own.
--
-- D43: the coordinate includes dim_tuple_id, NOT NULL, pointing at the empty
-- tuple throughout Phase 1.

CREATE TABLE fact_value (
  fact_id       UUID NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),

  -- the coordinate
  entity_id     UUID NOT NULL,
  period_id     UUID NOT NULL,
  indicator_id  UUID NOT NULL,
  scenario_id   UUID NOT NULL,
  dim_tuple_id  UUID NOT NULL,
  fiscal_year   INTEGER NOT NULL,

  -- the component
  source_type   TEXT NOT NULL CHECK (source_type IN ('INPUT', 'DERIVED', 'ADJUSTMENT', 'ROLLUP')),
  component_key TEXT NOT NULL DEFAULT '',

  -- the value, in its native currency and never converted (D24, rule #3)
  value_num     NUMERIC(38, 9) NOT NULL,
  currency_code TEXT NOT NULL,

  -- supersession and provenance
  valid_from    TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_void       BOOLEAN NOT NULL DEFAULT FALSE,
  created_by    TEXT NOT NULL,
  submission_id UUID,
  snapshot_id   UUID,
  reason        TEXT,

  PRIMARY KEY (fact_id, fiscal_year),

  -- Every coordinate foreign key carries tenant_id, so a fact pointing across
  -- tenants is rejected by the database rather than by a convention.
  FOREIGN KEY (entity_id, tenant_id)    REFERENCES entity (entity_id, tenant_id),
  FOREIGN KEY (period_id, tenant_id)    REFERENCES period (period_id, tenant_id),
  FOREIGN KEY (indicator_id, tenant_id) REFERENCES indicator (indicator_id, tenant_id),
  FOREIGN KEY (scenario_id, tenant_id)  REFERENCES scenario (scenario_id, tenant_id),
  FOREIGN KEY (dim_tuple_id, tenant_id) REFERENCES dim_tuple (tuple_id, tenant_id),
  FOREIGN KEY (tenant_id, currency_code) REFERENCES currency (tenant_id, code),
  -- and the partition key must agree with the period it claims to be in
  FOREIGN KEY (period_id, fiscal_year)  REFERENCES period (period_id, fiscal_year),

  -- An unexplained number needs an accountable reason (D5, D38). This is the
  -- constraint that forces the legacy *0.6 onto the screen instead of into a
  -- constant nobody can see.
  CHECK (source_type <> 'ADJUSTMENT' OR (reason IS NOT NULL AND length(btrim(reason)) > 0))
) PARTITION BY LIST (fiscal_year);

-- Partitioned by fiscal year (D4) at roughly 26M rows a year. The DEFAULT
-- partition exists so an insert never fails on a year nobody created yet;
-- adding a real partition later is a migration, and rows can be moved then.
CREATE TABLE fact_value_2025 PARTITION OF fact_value FOR VALUES IN (2025);
CREATE TABLE fact_value_2026 PARTITION OF fact_value FOR VALUES IN (2026);
CREATE TABLE fact_value_2027 PARTITION OF fact_value FOR VALUES IN (2027);
CREATE TABLE fact_value_2028 PARTITION OF fact_value FOR VALUES IN (2028);
CREATE TABLE fact_value_default PARTITION OF fact_value DEFAULT;

-- The one index that matters: it is exactly the DISTINCT ON key and ordering
-- of fact_current, so resolving "the live component" is an index walk.
CREATE INDEX fact_value_coordinate_idx ON fact_value (
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  source_type, component_key, valid_from DESC, fact_id DESC
);

CREATE INDEX fact_value_submission_idx ON fact_value (submission_id)
  WHERE submission_id IS NOT NULL;

CREATE INDEX fact_value_indicator_period_idx ON fact_value (tenant_id, indicator_id, period_id);

-- The live component at each coordinate. This is what replaces `valid_to`.
CREATE VIEW fact_current AS
SELECT DISTINCT ON (
    tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
    source_type, component_key
  )
  *
FROM fact_value
ORDER BY
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  source_type, component_key,
  valid_from DESC, fact_id DESC;

-- The value of a cell: the sum of its live, non-void components (D5).
-- Grouping by currency_code is not an oversight — components in different
-- currencies stay separate rows, because nothing is ever converted on write
-- (D24). Conversion happens at read time through fx_rate.
CREATE VIEW fact_cell AS
SELECT
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  currency_code,
  SUM(value_num) AS value_num,
  count(*)       AS component_count
FROM fact_current
WHERE is_void = FALSE
GROUP BY
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  currency_code;

-- D7 — pin the source data version at submission, so detail edited afterwards
-- cannot silently restate an approved report. eval_context carries TODAY
-- (D41): a volatile function must not read the clock during a server recalc,
-- or the figure entering approval is one nobody ever saw.
CREATE TABLE derivation_snapshot (
  snapshot_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenant (tenant_id),
  submission_id    UUID NOT NULL,
  tv_id            UUID NOT NULL,
  fact_watermark   TIMESTAMPTZ NOT NULL,
  eval_context     JSONB NOT NULL,
  fx_rate_scenario TEXT NOT NULL,
  calendar_version TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (eval_context ? 'today')
);

CREATE INDEX derivation_snapshot_submission_idx ON derivation_snapshot (submission_id);

-- down
DROP VIEW IF EXISTS fact_cell;
DROP VIEW IF EXISTS fact_current;
DROP TABLE IF EXISTS derivation_snapshot;
DROP TABLE IF EXISTS fact_value;
