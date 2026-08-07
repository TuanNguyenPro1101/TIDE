-- up
-- Export rows are retained for audit/status purposes after their object is
-- removed. EXPIRED is a terminal state, not a deletion of the request.
ALTER TABLE export_request
  DROP CONSTRAINT export_request_state_check;

ALTER TABLE export_request
  ADD CONSTRAINT export_request_state_check
  CHECK (state IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'EXPIRED'));

-- down
ALTER TABLE export_request
  DROP CONSTRAINT export_request_state_check;

ALTER TABLE export_request
  ADD CONSTRAINT export_request_state_check
  CHECK (state IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED'));
