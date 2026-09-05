-- up
-- D7-GAP — an approved submission records what it actually rendered.
--
-- D7 pins a submission to a `tv_id` and a `fact_watermark`. Both are
-- identifiers: they say *which* template version and *which* moment, never
-- what those resolved to. Everything the resolver walks on the way from an
-- identifier to a number is writable by `tide_app` — a fact inserted with a
-- `valid_from` behind the watermark, a `cell_binding` repointed under a
-- PUBLISHED template version, a `consolidation_input` pin deleted. None of
-- those is an UPDATE of approved data, and rule #6 still ends up broken.
--
-- Closing each of those write paths one at a time only ever closes the paths
-- somebody enumerated. This column closes none of them and detects all of
-- them, including the ones nobody has thought of yet: approval stores a hash
-- over every cell the approved workbook rendered, and a verifier recomputes
-- the same workbook at the same pinned watermark and compares. A figure that
-- moves without a new version is then a reportable fact, not an invisible one.
--
-- It lives on `approval` rather than on `derivation_snapshot` because the
-- snapshot row is written at submit, before the approval render exists, and
-- 0024 revoked UPDATE on it — correctly. `approval` is inserted in the same
-- transaction as the render, so the hash is written once and never updated,
-- which is the same append-only shape.
--
-- Both columns are NULL for a non-final approval step, which performs no
-- render, and for every row written before this migration. The verifier
-- reports those as unverifiable rather than as passing.
ALTER TABLE approval
  ADD COLUMN rendered_hash       TEXT,
  ADD COLUMN rendered_cell_count INTEGER;

ALTER TABLE approval
  ADD CONSTRAINT approval_rendered_hash_pair
    CHECK ((rendered_hash IS NULL) = (rendered_cell_count IS NULL)),
  ADD CONSTRAINT approval_rendered_cell_count_positive
    CHECK (rendered_cell_count IS NULL OR rendered_cell_count > 0);

-- down
ALTER TABLE approval
  DROP CONSTRAINT IF EXISTS approval_rendered_cell_count_positive,
  DROP CONSTRAINT IF EXISTS approval_rendered_hash_pair;

ALTER TABLE approval
  DROP COLUMN IF EXISTS rendered_cell_count,
  DROP COLUMN IF EXISTS rendered_hash;
