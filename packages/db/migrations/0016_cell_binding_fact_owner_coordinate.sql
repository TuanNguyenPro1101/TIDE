-- up
-- D10/D50 — a binding that owns a fact writes at the submission's own
-- coordinate. The publish-time validator gives template authors a located,
-- actionable issue; this CHECK is the database backstop for every writer.
ALTER TABLE cell_binding
  ADD CONSTRAINT cell_binding_fact_owner_coordinate CHECK (
    component_key IS NULL OR (period_offset = 0 AND entity_scope = 'SELF')
  );

-- down
ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_fact_owner_coordinate;
