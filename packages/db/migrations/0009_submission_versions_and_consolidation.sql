-- up
-- The submission state machine, as decided at the Gate 2 review (D46).
--
-- Three answers drive this migration:
--
--   a) Each unit's director, or a delegate, approves that unit's own
--      submission. The parent company is a unit like any other and files its
--      own. The consolidated figure is then approved SEPARATELY. Consolidation
--      is therefore an approvable object, not a view over approved units.
--   b) A revision of something already approved is a VISIBLE new version. Only
--      the owning unit may change its own numbers; the parent never edits them.
--   c) A returned submission goes back to the same row, so the draft survives.
--
-- (b) and (c) together decide when version_no moves: a version is a SIGNED
-- artefact, so returning an unapproved draft does not create one. Only
-- revising an APPROVED submission does.

-- Both kinds share one state machine, one approval table and one audit trail.
-- Two near-identical workflows would drift apart within a year; the only real
-- difference is where the numbers come from — typed into the grid for UNIT,
-- rolled up from children for CONSOLIDATED (source_type = 'ROLLUP', D6).
ALTER TABLE submission
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'UNIT' CHECK (kind IN ('UNIT', 'CONSOLIDATED')),
  ADD COLUMN version_no INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN supersedes_id UUID REFERENCES submission (submission_id),
  -- Liveness is a flag, not a back-pointer. A `superseded_by_id` column cannot
  -- work: the live-version index would reject v2 until v1 is marked
  -- superseded, and v1 cannot be marked until v2 exists to point at. With a
  -- flag the revision is two ordered statements in one transaction — clear the
  -- old row, insert the new one — and nothing is circular.
  ADD COLUMN is_current BOOLEAN NOT NULL DEFAULT TRUE,
  -- which org tree a consolidation used. Without it, re-running a signed
  -- consolidation after a restructure produces a different number (D2).
  ADD COLUMN hv_id UUID REFERENCES hierarchy_version (hv_id);

ALTER TABLE submission
  DROP CONSTRAINT submission_tv_id_entity_id_period_id_scenario_id_key;

ALTER TABLE submission
  ADD CONSTRAINT submission_slot_version_key
    UNIQUE (tv_id, entity_id, period_id, scenario_id, kind, version_no),
  -- a row is superseded by at most one successor: a chain, never a tree
  ADD CONSTRAINT submission_supersedes_key UNIQUE (supersedes_id),
  ADD CONSTRAINT submission_version_positive CHECK (version_no > 0),
  ADD CONSTRAINT submission_supersedes_not_self CHECK (supersedes_id <> submission_id),
  -- v1 supersedes nothing; every later version supersedes exactly one row
  ADD CONSTRAINT submission_version_chain CHECK ((version_no = 1) = (supersedes_id IS NULL)),
  ADD CONSTRAINT submission_consolidated_needs_hierarchy
    CHECK ((kind = 'CONSOLIDATED') = (hv_id IS NOT NULL));

-- Exactly one live version per slot. Superseded and cancelled rows stay
-- readable — a version people signed does not disappear because a later one
-- exists.
CREATE UNIQUE INDEX submission_live_version_idx
  ON submission (tv_id, entity_id, period_id, scenario_id, kind)
  WHERE is_current;

-- "Or a delegate" from (a). An approval signed by someone other than the
-- director has to say on whose authority, or the signature proves nothing.
ALTER TABLE approval
  ADD COLUMN on_behalf_of TEXT;

-- Exactly which version of each unit went into a signed consolidated report.
-- This is the technical answer to D6: when a subsidiary files v2 after the
-- group report was approved, the approved report keeps pointing at v1, and the
-- difference is visible rather than silently absorbed.
CREATE TABLE consolidation_input (
  consolidated_submission_id UUID NOT NULL REFERENCES submission (submission_id) ON DELETE CASCADE,
  child_submission_id        UUID NOT NULL REFERENCES submission (submission_id),
  tenant_id                  UUID NOT NULL REFERENCES tenant (tenant_id),
  included_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (consolidated_submission_id, child_submission_id),
  CHECK (consolidated_submission_id <> child_submission_id)
);

CREATE INDEX consolidation_input_child_idx ON consolidation_input (child_submission_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON consolidation_input TO tide_app;

-- down
DROP TABLE IF EXISTS consolidation_input;

ALTER TABLE approval
  DROP COLUMN IF EXISTS on_behalf_of;

DROP INDEX IF EXISTS submission_live_version_idx;

ALTER TABLE submission
  DROP CONSTRAINT IF EXISTS submission_consolidated_needs_hierarchy,
  DROP CONSTRAINT IF EXISTS submission_version_chain,
  DROP CONSTRAINT IF EXISTS submission_supersedes_not_self,
  DROP CONSTRAINT IF EXISTS submission_version_positive,
  DROP CONSTRAINT IF EXISTS submission_supersedes_key,
  DROP CONSTRAINT IF EXISTS submission_slot_version_key;

ALTER TABLE submission
  DROP COLUMN IF EXISTS hv_id,
  DROP COLUMN IF EXISTS is_current,
  DROP COLUMN IF EXISTS supersedes_id,
  DROP COLUMN IF EXISTS version_no,
  DROP COLUMN IF EXISTS kind;

-- Restoring the pre-0009 uniqueness fails if a slot already holds more than
-- one version. That is correct, not a defect: versioned data cannot be
-- un-versioned, and a rollback that silently dropped rows to fit would be far
-- worse than one that refuses.
ALTER TABLE submission
  ADD CONSTRAINT submission_tv_id_entity_id_period_id_scenario_id_key
    UNIQUE (tv_id, entity_id, period_id, scenario_id);
