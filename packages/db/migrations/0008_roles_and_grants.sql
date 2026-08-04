-- up
-- The application role, and the two revocations that turn prose into control.
--
-- Rule #1 of AGENTS.md ("fact_value is INSERT-only") and D13 ("audit_log is
-- immutable") were both enforced only by asking agents to read a file. This
-- migration is what makes them true for an agent that never reads one.
--
-- Grants live in ONE migration on purpose. Scattering them across the table
-- definitions is how a permission ends up granted twice and revoked once.
--
-- The application must connect as a member of tide_app. If it connects as a
-- superuser or as the migration owner, every REVOKE below is theatre —
-- superusers bypass permission checks. `pnpm -F @tide/db test` asserts the
-- revocations actually bite by attempting the forbidden writes under SET ROLE.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tide_app') THEN
    CREATE ROLE tide_app NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO tide_app;

-- Read/write master data, templates, submissions, records.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  tenant, entity, hierarchy_version, entity_edge, period, indicator, scenario,
  currency, fx_rate, dimension, dimension_member, dim_tuple, dim_tuple_member,
  working_calendar, external_ref,
  collection, collection_field, ingest_batch, record, record_value,
  template, template_version, cell_binding, platform_call, template_issue,
  submission, submission_cell_value, submission_event, workflow_route,
  approval, export_request,
  derivation_snapshot, audit_anchor
TO tide_app;

-- Rule #1 — a correction is a new row, and now the database says so.
-- Privileges on a partitioned table cover access through the parent; the
-- partitions themselves are granted nothing, so a direct write to
-- fact_value_2026 is refused as well.
GRANT SELECT, INSERT ON fact_value TO tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON fact_value FROM tide_app;

-- D13 — immutable audit. The chain trigger fills the hash columns; the role
-- can add links and read them, and nothing else.
GRANT SELECT, INSERT ON audit_log TO tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM tide_app;
GRANT USAGE ON SEQUENCE audit_log_seq_seq TO tide_app;

-- Derived reads.
GRANT SELECT ON fact_current, fact_cell TO tide_app;

-- Migrations are applied by the owner, never by tide_app.
REVOKE ALL ON schema_migrations FROM tide_app;

-- down
-- Drops this database's grants and leaves the role.
--
-- A role is cluster-wide while a migration is per-database, so `DROP ROLE`
-- here fails the moment tide_app holds a privilege in any other database in
-- the same cluster — and it does: docker-compose runs Keycloak against this
-- very PostgreSQL. A rollback that succeeds only when nothing else shares the
-- server is a rollback that fails in production.
--
-- The leftover is a NOLOGIN role with no privileges, and `up` is written to
-- find it already there.
DROP OWNED BY tide_app;
