-- up
-- D50 — a bound cell addresses ONE COMPONENT of an indicator, not the whole
-- cell. ERD.md §L3.
--
-- D45 already made component identity `(coordinate, source_type,
-- component_key)`, but `cell_binding` had no way to say which component a cell
-- writes to. Without that, a DERIVED_PLUS_ADJUSTMENT indicator has only two
-- possible behaviours, and both are the Excel we are replacing: let the user
-- overwrite the whole cell, so the system figure and the human correction blur
-- into one number; or lock the whole cell, so the adjustment cannot be entered
-- at all.
--
-- With it, the pilot's opening balance is two bound cells — the carried figure
-- and the visible adjustment — plus a formula cell holding the total. The
-- reviewer sees the adjustment and its reason on screen instead of having to
-- open a formula. That is the single largest gap in the workbook this product
-- replaces, in a system that carries signatures.

ALTER TABLE cell_binding
  -- NULL means "the whole cell": the sum of every live component at this
  -- coordinate, which is what `fact_cell` returns. Only a READ may say that.
  -- A WRITE must name exactly one component, because a write that does not
  -- know its own component_key cannot be corrected later without guessing.
  ADD COLUMN component_key TEXT,
  ADD COLUMN source_type   TEXT
    CHECK (source_type IN ('INPUT', 'DERIVED', 'ADJUSTMENT', 'ROLLUP'));

ALTER TABLE cell_binding
  ADD CONSTRAINT cell_binding_component_pair CHECK (
    (component_key IS NULL     AND source_type IS NULL     AND direction = 'READ')
    OR
    (component_key IS NOT NULL AND source_type IS NOT NULL)
  ),
  -- A template may only produce what a human supplies. DERIVED belongs to the
  -- server recalculation (D51) and ROLLUP to consolidation (D46); a cell that
  -- claimed to write either would let a form manufacture a figure that is
  -- supposed to be computed, and nothing downstream could tell the difference.
  ADD CONSTRAINT cell_binding_writable_source CHECK (
    direction = 'READ' OR source_type IN ('INPUT', 'ADJUSTMENT')
  );

-- One indicator can now legitimately occupy several cells in the same sheet,
-- so the old (tv_id, sheet_name, cell_ref) uniqueness stays as the address
-- key, and this index serves the resolver reading a component back.
CREATE INDEX cell_binding_component_idx
  ON cell_binding (tv_id, indicator_id, source_type, component_key);

-- down
DROP INDEX IF EXISTS cell_binding_component_idx;
ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_writable_source,
  DROP CONSTRAINT IF EXISTS cell_binding_component_pair,
  DROP COLUMN IF EXISTS source_type,
  DROP COLUMN IF EXISTS component_key;
