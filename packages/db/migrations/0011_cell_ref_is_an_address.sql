-- up
-- A cell reference has to be an address.
--
-- The seed shipped `B10A` for three days. It reads like a cell, it is not one,
-- and nothing rejected it until the binding layer tried to materialise it and
-- could not parse it. Prose in ERD.md would not have caught it either — the
-- prose was right and the data was wrong.
--
-- Phase 1 binds single cells, never ranges or defined names. If that changes,
-- this constraint changes with it deliberately, which is the point.

ALTER TABLE cell_binding
  ADD CONSTRAINT cell_binding_cell_ref_is_a1 CHECK (cell_ref ~ '^[A-Z]+[0-9]+$');

ALTER TABLE platform_call
  ADD CONSTRAINT platform_call_cell_ref_is_a1 CHECK (cell_ref ~ '^[A-Z]+[0-9]+$');

-- down
ALTER TABLE platform_call DROP CONSTRAINT IF EXISTS platform_call_cell_ref_is_a1;
ALTER TABLE cell_binding  DROP CONSTRAINT IF EXISTS cell_binding_cell_ref_is_a1;
