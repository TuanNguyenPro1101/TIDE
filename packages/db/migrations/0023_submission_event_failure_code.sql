-- up
-- A queued submit can fail after PROCESSING was durably claimed. Keep the
-- machine-readable reason beside that recovery event; existing human-caused
-- events remain NULL.
ALTER TABLE submission_event
  ADD COLUMN failure_code TEXT;

-- down
ALTER TABLE submission_event
  DROP COLUMN failure_code;
