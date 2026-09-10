-- up
-- M1 — an indicator may be qualitative. ERD approved 2026-09-10.
--
-- fact_value.value_num is NUMERIC(38,9) NOT NULL, so a sentence has no
-- coordinate there and needs none: 0027 freezes submission_cell_value outside
-- DRAFT/RETURNED, and 0025's rendered_hash covers every cell the approved
-- workbook rendered. Rule #6 holds with no new mechanism.
--
-- Two CHECKs, and the second is what makes the commit-path skip safe rather
-- than merely argued. Rule #4 makes agg_method mandatory; 'NONE' is the honest
-- answer for a sentence and a different fact from "left blank". INPUT_ONLY
-- forbids a qualitative ADJUSTMENT or DERIVED binding, whose reason and
-- currency handling the approval path would otherwise have to answer for.
--
-- Widening by DROP + ADD follows 0013_agg_method_first.sql on this same table.
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT'));

ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type <> 'TEXT' OR agg_method = 'NONE');

ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_input_only
  CHECK (value_type <> 'TEXT' OR input_mode = 'INPUT_ONLY');

-- down
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_input_only;
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT'));
