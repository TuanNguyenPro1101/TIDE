-- up
-- P1 — fact-owning bindings may write the submission period or a future
-- period. Negative offsets remain forbidden: an owner must never write into a
-- past period that may already contain approved data (R6).
ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_fact_owner_coordinate,
  ADD CONSTRAINT cell_binding_fact_owner_coordinate CHECK (
    component_key IS NULL OR (period_offset >= 0 AND entity_scope = 'SELF')
  );

-- down
-- Restore 0016's stricter rule when this migration is rolled back. This is
-- deliberately symmetric: bindings at a future offset must be removed or
-- corrected before a database can return to the old write contract.
ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_fact_owner_coordinate,
  ADD CONSTRAINT cell_binding_fact_owner_coordinate CHECK (
    component_key IS NULL OR (period_offset = 0 AND entity_scope = 'SELF')
  );
