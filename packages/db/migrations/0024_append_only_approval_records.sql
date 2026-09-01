-- up
-- Append-only for the records that say who approved and against what.
--
-- 0008 grants tide_app SELECT, INSERT, UPDATE, DELETE on approval,
-- submission_event and derivation_snapshot. Only fact_value and audit_log
-- carry the revocations that make "append-only" a control rather than a
-- comment. These three are the same kind of record:
--
--   * approval holds actor, signature_ref, on_behalf_of and decision. The
--     hash-chained audit_log records only a summary ({ snapshotId, factCount }),
--     so the chain can prove submission X was approved against snapshot S with
--     N facts while the row saying *who* approved is silently editable.
--   * derivation_snapshot holds the fact_watermark that makes an approved
--     figure reproducible.
--   * submission_event is the record of what happened.
--
-- The founder chose manual database correction (owner credential) as the path
-- for fixing an approved submission, and B4.9 will put an external eOffice
-- signer's identity in approval.signature_ref / approval.actor. Both make it
-- matter that the *application* role cannot rewrite or erase these rows.
--
-- INSERT and SELECT stay. The rule is append-only, not no-writes.
REVOKE UPDATE, DELETE, TRUNCATE ON approval FROM tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON submission_event FROM tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON derivation_snapshot FROM tide_app;

-- down
-- Restore exactly what 0008 granted: SELECT and INSERT were never revoked, so
-- only UPDATE and DELETE come back. TRUNCATE was never granted by 0008, so it
-- is not restored here.
GRANT UPDATE, DELETE ON approval TO tide_app;
GRANT UPDATE, DELETE ON submission_event TO tide_app;
GRANT UPDATE, DELETE ON derivation_snapshot TO tide_app;
