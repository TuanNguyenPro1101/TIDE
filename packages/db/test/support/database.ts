import { Pool } from 'pg';

/**
 * These tests run against a real PostgreSQL. A schema this expensive to get
 * wrong cannot be verified by reading it — the constraints, the grants and the
 * trigger only exist once the server has accepted them.
 *
 * The test database is created and dropped by the suite. `DATABASE_URL` points
 * at the development database and is never written to.
 */
export const TEST_DATABASE = 'tide_test';

/** The docker-compose default, so `docker compose up -d postgres` is enough. */
const COMPOSE_DEFAULT = 'postgres://tide:tide_dev_password@127.0.0.1:5432/tide';

function connectionFor(database: string): string {
  const url = new URL(process.env.DATABASE_URL ?? COMPOSE_DEFAULT);
  url.pathname = `/${database}`;
  return url.toString();
}

export const testConnectionString = (): string => connectionFor(TEST_DATABASE);

/** Drop and recreate the test database so every run starts from nothing. */
export async function resetTestDatabase(): Promise<void> {
  const pool = new Pool({ connectionString: connectionFor('postgres') });
  try {
    await pool.query(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`);
    await pool.query(`CREATE DATABASE ${TEST_DATABASE}`);
  } finally {
    await pool.end();
  }
}

/**
 * Roles are cluster-wide, so a previous run's `tide_app` outlives its database
 * and would make `CREATE ROLE` a no-op with stale grants attached.
 */
export async function dropApplicationRole(): Promise<void> {
  const pool = new Pool({ connectionString: connectionFor('postgres') });
  try {
    await pool.query('DROP ROLE IF EXISTS tide_app');
  } catch {
    // The role may still own objects in a database this connection cannot
    // reach. The suite recreates the database first, so this is best-effort.
  } finally {
    await pool.end();
  }
}

export function testPool(): Pool {
  return new Pool({ connectionString: testConnectionString() });
}
