-- up
ALTER TABLE cell_binding
  ADD COLUMN period_grain TEXT
  CONSTRAINT cell_binding_period_grain_check
  CHECK (period_grain IS NULL OR period_grain IN ('DAY', 'MONTH', 'QUARTER', 'YEAR'));

-- down
ALTER TABLE cell_binding DROP COLUMN period_grain;
