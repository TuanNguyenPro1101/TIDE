-- up
-- L5 AUDIT — immutable, hash-chained. ERD.md §L5, D13.
--
-- The point is to prove immutability technically, not to promise it. Two
-- controls do that: the chain is computed by a trigger so the application
-- cannot write a broken one, and UPDATE/DELETE are revoked in 0008 so it
-- cannot rewrite a good one.

CREATE TABLE audit_log (
  seq          BIGSERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL REFERENCES tenant (tenant_id),
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor        TEXT NOT NULL,
  action       TEXT NOT NULL,
  object_type  TEXT NOT NULL,
  object_id    TEXT NOT NULL,
  payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_hash TEXT NOT NULL DEFAULT '',
  prev_hash    TEXT NOT NULL DEFAULT '',
  entry_hash   TEXT NOT NULL DEFAULT ''
);

CREATE INDEX audit_log_object_idx ON audit_log (object_type, object_id, seq);
CREATE INDEX audit_log_tenant_time_idx ON audit_log (tenant_id, at DESC);

-- The chain is computed here, not in the application. An application that
-- computes its own hashes can be made to compute convenient ones; a trigger
-- the app role cannot alter cannot.
--
-- The advisory lock serialises audit inserts so two concurrent transactions
-- cannot read the same predecessor and fork the chain. Audit volume is low —
-- this is a cheap price for a chain that actually verifies.
CREATE FUNCTION audit_log_chain() RETURNS TRIGGER AS $$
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

CREATE TRIGGER audit_log_chain_trg
  BEFORE INSERT ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_chain();

-- Periodic seals. Without them, verifying integrity replays the chain from
-- row 1, and at tens of millions of rows "check integrity" becomes a button
-- nobody can afford to press — which is the same as not having one.
CREATE TABLE audit_anchor (
  anchor_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenant (tenant_id),
  seq_from  BIGINT NOT NULL,
  seq_to    BIGINT NOT NULL,
  root_hash TEXT NOT NULL,
  sealed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (seq_to >= seq_from)
);

CREATE INDEX audit_anchor_range_idx ON audit_anchor (tenant_id, seq_to DESC);

-- down
DROP TABLE IF EXISTS audit_anchor;
DROP TRIGGER IF EXISTS audit_log_chain_trg ON audit_log;
DROP FUNCTION IF EXISTS audit_log_chain();
DROP TABLE IF EXISTS audit_log;
