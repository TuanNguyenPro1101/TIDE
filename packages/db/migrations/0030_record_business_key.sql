-- up
-- M2 — uniqueness belongs to a collection, not to the record table.
--
-- AGG exists to sum many records at one (collection, entity, period) scope:
-- 0004's own opening comment gives planned_disbursement as the example, and
-- binding.repository.ts:909-918 is that SUM. So a unique index on the
-- coordinate would forbid the shape this table was built for.
--
-- A register is the other case. The objective register must refuse a second row
-- for one (objective, measure) — Ban ATCL's own workbook shows what happens
-- without it: 47 of 493 codes duplicated in Q1, 60 of 442 in Q2, and no way to
-- tell a resubmission from a real second figure.
--
-- Partial, so a collection opts in by setting the column. The alternative —
-- a partial index naming a collection_id — would put a gen_random_uuid() value
-- into a migration file, where it is different on every install.
ALTER TABLE record ADD COLUMN business_key TEXT;

CREATE UNIQUE INDEX record_business_key_uq
  ON record (tenant_id, collection_id, entity_id, period_id, business_key)
  WHERE business_key IS NOT NULL;

-- down
DROP INDEX record_business_key_uq;
ALTER TABLE record DROP COLUMN business_key;
