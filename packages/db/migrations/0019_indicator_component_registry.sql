-- up
-- D5/D38 — component_key is tenant-owned vocabulary, not free text. The
-- registry is constrained at the binding boundary; fact_value stays the
-- INSERT-only, hot path and deliberately has no foreign key to this table.
CREATE TABLE indicator_component (
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  indicator_id  UUID NOT NULL,
  component_key TEXT NOT NULL,
  name          TEXT NOT NULL,
  PRIMARY KEY (tenant_id, indicator_id, component_key),
  FOREIGN KEY (indicator_id, tenant_id) REFERENCES indicator (indicator_id, tenant_id),
  CHECK (length(btrim(component_key)) > 0)
);

-- Existing bindings are the source of the vocabulary. Use the key as the
-- initial name because the publish contract has no separate display-name
-- field; naming is deliberate data, not a reason to weaken the FK.
INSERT INTO indicator_component (tenant_id, indicator_id, component_key, name)
SELECT DISTINCT tenant_id, indicator_id, component_key, component_key
  FROM cell_binding
 WHERE component_key IS NOT NULL;

ALTER TABLE cell_binding
  ADD CONSTRAINT cell_binding_component_registry_fk
  FOREIGN KEY (tenant_id, indicator_id, component_key)
  REFERENCES indicator_component (tenant_id, indicator_id, component_key);

GRANT SELECT, INSERT ON indicator_component TO tide_app;

-- down
REVOKE SELECT, INSERT ON indicator_component FROM tide_app;
ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_component_registry_fk;
DROP TABLE IF EXISTS indicator_component;
