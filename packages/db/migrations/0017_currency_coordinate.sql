-- up
-- Currency is part of a fact's identity (D24). The old view and index grouped
-- different native currencies into one live row, so a later VND fact hid an
-- earlier USD fact at the same coordinate.
--
-- fact_cell depends on fact_current. CREATE OR REPLACE VIEW is safe here: the
-- SELECT * output columns do not change; only DISTINCT ON and its ordering do.
CREATE OR REPLACE VIEW fact_current AS
SELECT DISTINCT ON (
    tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
    source_type, component_key, currency_code
  )
  *
FROM fact_value
ORDER BY
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  source_type, component_key, currency_code,
  valid_from DESC, fact_id DESC;

DROP INDEX fact_value_coordinate_idx;

-- Keep this index aligned with fact_current's DISTINCT ON key and ordering so
-- resolving a live component remains an index walk.
CREATE INDEX fact_value_coordinate_idx ON fact_value (
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  source_type, component_key, currency_code, valid_from DESC, fact_id DESC
);

ALTER TABLE cell_binding
  ADD COLUMN currency_code TEXT,
  ADD CONSTRAINT cell_binding_currency_tenant_fk
    FOREIGN KEY (tenant_id, currency_code) REFERENCES currency (tenant_id, code);

-- down
-- This deliberately restores the old currency-blind live-row key. Rows in a
-- second currency remain in INSERT-only fact_value but become hidden again
-- from fact_current/fact_cell; binding currency declarations are removed with
-- the column.
ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_currency_tenant_fk,
  DROP COLUMN IF EXISTS currency_code;

CREATE OR REPLACE VIEW fact_current AS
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

DROP INDEX fact_value_coordinate_idx;

CREATE INDEX fact_value_coordinate_idx ON fact_value (
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  source_type, component_key, valid_from DESC, fact_id DESC
);
