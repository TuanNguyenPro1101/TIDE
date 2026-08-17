-- up
-- D28 fallback 1 — keep the asynchronous seam in the persisted model while
-- the Phase 1 HTTP path still completes synchronously.
--
-- No data migration is needed: every existing submission state remains legal.
-- The down migration deliberately refuses while a row is PROCESSING; that is
-- the same honest limitation as 0015's EXPIRED rollback and is safer than
-- silently rewriting an in-flight submission.
ALTER TABLE submission
  DROP CONSTRAINT submission_state_check;

ALTER TABLE submission
  ADD CONSTRAINT submission_state_check
  CHECK (state IN (
    'DRAFT', 'PROCESSING', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'CANCELLED'));

-- down
-- The narrower CHECK intentionally fails if any row is still PROCESSING.
ALTER TABLE submission
  DROP CONSTRAINT submission_state_check;

ALTER TABLE submission
  ADD CONSTRAINT submission_state_check
  CHECK (state IN (
    'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'CANCELLED'));
