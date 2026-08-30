import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// `pg-boss` is declared by apps/api, not by the workspace root, and pnpm's
// isolated layout does not hoist it — so a bare `import ... from 'pg-boss'`
// here fails whenever this file is run from the repository root, which is
// exactly how tools/demo-reset.sh invokes it. It happened to work only where
// something had left a root node_modules/pg-boss behind; F40 created that link
// by hand and did not commit it, and F41 was blocked outright.
//
// Resolve from the package that declares the dependency instead. In the
// production image, which is a pnpm deploy of the API package, this file sits
// beside that package rather than above it, so try both boundaries.
function resolvePgBoss() {
  const candidates = [
    new URL('../apps/api/package.json', import.meta.url),
    import.meta.url,
  ];
  const failures = [];
  for (const from of candidates) {
    try {
      return createRequire(from).resolve('pg-boss');
    } catch (error) {
      failures.push(`${from}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`pg-boss could not be resolved from any known boundary:\n  ${failures.join('\n  ')}`);
}

const pgBossEntry = resolvePgBoss();
const { getConstructionPlans } = await import(pathToFileURL(pgBossEntry).href);

// `pg` is a dependency of both @tide/db and pg-boss, but it is not an API
// direct dependency at /app/node_modules/pg. Resolve it from pg-boss's own
// package boundary so this owner-only bootstrap uses the dependency already
// shipped.
const { Pool } = createRequire(pgBossEntry)('pg');

const schema = process.env.PGBOSS_SCHEMA ?? 'pgboss';
const runtimeUrlValue = process.env.RUNTIME_DATABASE_URL ?? null;
const ownerUrlValue = process.env.DATABASE_URL;

if (!ownerUrlValue) {
  throw new Error('DATABASE_URL is required for pg-boss owner provisioning');
}

function quoteIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) {
    throw new Error(`invalid PostgreSQL identifier: ${value}`);
  }
  return `"${value}"`;
}

function quoteLiteral(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

const quotedSchema = quoteIdentifier(schema);
const ownerUrl = new URL(ownerUrlValue);
const runtimeUrl = runtimeUrlValue ? new URL(runtimeUrlValue) : null;
const runtimeUrlRole = runtimeUrl ? decodeURIComponent(runtimeUrl.username) : null;
const runtimeRole = process.env.PGBOSS_RUNTIME_ROLE ?? runtimeUrlRole ?? 'tide_runtime';
if (runtimeUrl && decodeURIComponent(runtimeUrl.username) !== runtimeRole) {
  throw new Error('PGBOSS_RUNTIME_ROLE must match RUNTIME_DATABASE_URL');
}
if (runtimeRole === decodeURIComponent(ownerUrl.username)) {
  throw new Error('pg-boss runtime role must not be the schema owner');
}
const quotedRuntimeRole = quoteIdentifier(runtimeRole);

const pool = new Pool({ connectionString: ownerUrlValue });

async function provisionRuntimeRole() {
  if (!runtimeUrl) return;

  const password = decodeURIComponent(runtimeUrl.password);
  await pool.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = ${quoteLiteral(runtimeRole)}) THEN
      CREATE ROLE ${quotedRuntimeRole} LOGIN;
    END IF;
  END $$`);
  await pool.query(`ALTER ROLE ${quotedRuntimeRole} LOGIN PASSWORD ${quoteLiteral(password)}`);
  await pool.query(`GRANT tide_app TO ${quotedRuntimeRole}`);
}

async function waitForRole(roleName) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1',
      [roleName],
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`PostgreSQL role ${roleName} was not created`);
}

async function waitForRuntimeRole() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      `SELECT 1
         FROM pg_auth_members m
         JOIN pg_roles member ON member.oid = m.member
         JOIN pg_roles parent ON parent.oid = m.roleid
        WHERE member.rolname = $1
          AND parent.rolname = 'tide_app'`,
      [runtimeRole],
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`runtime role ${runtimeRole} is not a member of tide_app`);
}

async function constructSchema() {
  const { rows } = await pool.query(
    `SELECT 1
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relname = 'version'
        AND c.relkind = 'r'`,
    [schema],
  );
  if (rows.length === 0) {
    await pool.query(getConstructionPlans(schema));
  }
}

async function grantRuntimePrivileges() {
  const dmlTables = ['queue', 'schedule', 'job', 'job_common'];
  await pool.query(`GRANT USAGE ON SCHEMA ${quotedSchema} TO ${quotedRuntimeRole}`);
  await pool.query(`GRANT USAGE ON TYPE ${quotedSchema}.job_state TO ${quotedRuntimeRole}`);
  // The flow navigator claims its cadence on version.flow_on even when this
  // application does not enqueue flow jobs; supervision stays enabled.
  await pool.query(`GRANT SELECT, UPDATE ON TABLE ${quotedSchema}.version TO ${quotedRuntimeRole}`);
  await pool.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${dmlTables
      .map((table) => `${quotedSchema}.${quoteIdentifier(table)}`)
      .join(', ')} TO ${quotedRuntimeRole}`,
  );
  // The navigator probes this table even when no flow jobs are used, and
  // supervision removes stale dependency rows. Flow creation itself is not
  // part of this application path, so INSERT remains owner-only.
  await pool.query(`GRANT SELECT, DELETE ON TABLE ${quotedSchema}.job_dependency TO ${quotedRuntimeRole}`);
  await pool.query(
    `GRANT EXECUTE ON FUNCTION ${quotedSchema}.create_queue(text, jsonb), ${quotedSchema}.delete_queue(text) TO ${quotedRuntimeRole}`,
  );
}

try {
  await waitForRole('tide_app');
  await provisionRuntimeRole();
  await waitForRuntimeRole();
  await constructSchema();
  await grantRuntimePrivileges();
} finally {
  await pool.end();
}
