-- up
-- M1b — a MEMBER indicator names the dimension its vocabulary comes from.
-- ERD approved 2026-09-10.
--
-- dimension_id copies collection_field (0004:30-43) exactly, including the
-- biconditional CHECK: a member-typed thing must name its dimension, and a
-- numeric one must not claim one.
--
-- 0029's two qualitative constraints named 'TEXT' literally. Rewritten here as a
-- positive numeric list, so the next non-numeric value type is covered the day it
-- is added rather than the day someone remembers. This matters beyond tidiness:
-- commit.service.ts skips a qualitative binding before the adjustment-reason and
-- currency machinery, and the comment there says that is safe *because* a
-- qualitative indicator cannot be DERIVED_PLUS_ADJUSTMENT.
ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT', 'MEMBER'));

ALTER TABLE indicator ADD COLUMN dimension_id UUID REFERENCES dimension (dimension_id);

ALTER TABLE indicator ADD CONSTRAINT indicator_member_needs_dimension
  CHECK ((value_type = 'MEMBER') = (dimension_id IS NOT NULL));

ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT') OR agg_method = 'NONE');

ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_input_only;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_input_only
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT') OR input_mode = 'INPUT_ONLY');

-- down
ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_input_only;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_input_only
  CHECK (value_type <> 'TEXT' OR input_mode = 'INPUT_ONLY');

ALTER TABLE indicator DROP CONSTRAINT indicator_qualitative_is_not_aggregated;
ALTER TABLE indicator ADD CONSTRAINT indicator_qualitative_is_not_aggregated
  CHECK (value_type <> 'TEXT' OR agg_method = 'NONE');

ALTER TABLE indicator DROP CONSTRAINT indicator_member_needs_dimension;
ALTER TABLE indicator DROP COLUMN dimension_id;

ALTER TABLE indicator DROP CONSTRAINT indicator_value_type_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_value_type_check
  CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT', 'TEXT'));
