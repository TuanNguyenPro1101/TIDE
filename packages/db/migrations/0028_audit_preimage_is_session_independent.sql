-- up
-- D13 — the hash chain could not be verified across sessions.
--
-- `audit_log_chain` hashed `NEW.at::text`. `timestamptz::text` renders through
-- the **writing session's** `DateStyle` and `TimeZone`, and nothing in this
-- repository pins either — not a migration, not the API, not the Helm chart,
-- not a Dockerfile, not docker-compose. The same row written by two sessions
-- produces two different preimages:
--
--   2026-09-23 17:23:45.678901+00      (ISO, UTC)
--   24/09/2026 00:23:45.678901 +07     (SQL, Asia/Ho_Chi_Minh)
--
-- The data was never wrong. What was missing is the ability to **prove it
-- later**, which is the entire purpose of D13: recomputing an entry hash
-- requires knowing the settings of the session that wrote it, and those are
-- recorded nowhere. An honest row written under different settings and a
-- forged row are indistinguishable, so the chain could not answer the one
-- question it exists to answer.
--
-- `to_char` with an explicit numeric pattern depends on neither GUC —
-- month and day *names* would be locale-sensitive, and none are used — and
-- `AT TIME ZONE 'UTC'` removes the session's zone. Microsecond precision
-- matches what `timestamptz` stores, so nothing is lost from the preimage.
--
-- **On rows written before this migration.** Their hashes were computed under
-- the old rule and do not reproduce under the new one; the verifier reports
-- them as unreproducible, which is exactly what they always were. Their
-- *links* are unaffected — `prev_hash` names a predecessor by hash and no
-- rehashing happens — so chain integrity still verifies straight across the
-- boundary. This is acceptable only because no audit chain outside a
-- developer's laptop survives it: the pilot has not opened, every delivery run
-- builds a new cluster, and `demo:reset` rebuilds the database. **If that ever
-- stops being true, this migration must not be applied without first recording
-- a cut point that tells a verifier which rule governs which rows.**

CREATE OR REPLACE FUNCTION audit_log_chain() RETURNS TRIGGER AS $$
DECLARE
  previous TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'));

  SELECT entry_hash INTO previous FROM audit_log ORDER BY seq DESC LIMIT 1;
  NEW.prev_hash := coalesce(previous, '');

  NEW.payload_hash := encode(sha256(convert_to(NEW.payload::text, 'UTF8')), 'hex');
  NEW.entry_hash := encode(
    sha256(convert_to(
      NEW.prev_hash || '|' || NEW.tenant_id::text || '|'
      || to_char(NEW.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|'
      || NEW.actor || '|' || NEW.action || '|' || NEW.object_type || '|'
      || NEW.object_id || '|' || NEW.payload_hash,
      'UTF8')),
    'hex');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- down
-- Restores 0007's function byte for byte, including its session-dependent
-- rendering. Rolling this back reintroduces the defect rather than repairing
-- anything, which is what a `down` is for.
CREATE OR REPLACE FUNCTION audit_log_chain() RETURNS TRIGGER AS $$
DECLARE
  previous TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'));

  SELECT entry_hash INTO previous FROM audit_log ORDER BY seq DESC LIMIT 1;
  NEW.prev_hash := coalesce(previous, '');

  NEW.payload_hash := encode(sha256(convert_to(NEW.payload::text, 'UTF8')), 'hex');
  NEW.entry_hash := encode(
    sha256(convert_to(
      NEW.prev_hash || '|' || NEW.tenant_id::text || '|' || NEW.at::text || '|'
      || NEW.actor || '|' || NEW.action || '|' || NEW.object_type || '|'
      || NEW.object_id || '|' || NEW.payload_hash,
      'UTF8')),
    'hex');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
