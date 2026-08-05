/**
 * The one way to open a connection to TIDE's database.
 *
 * It lives here rather than in `apps/api` so there is a single story about
 * pooling and shutdown — two places creating pools is how a service ends up
 * holding twice the connections it declared, and finds out at period close.
 *
 * What this deliberately does **not** do is scope by tenant. `tenant_id` is a
 * request-scoped fact and this package has no request; rule #2's one
 * data-access layer is `apps/api/src/data/`, which owns every query and every
 * tenant filter. This file owns the connection and the types, nothing else.
 */

import { Kysely, PostgresDialect } from 'kysely';
import { Pool, type PoolConfig } from 'pg';

import type { Database } from './schema';

export type TideDatabase = Kysely<Database>;

export interface DatabaseOptions {
  readonly connectionString: string;
  /**
   * Kubernetes schedules more replicas rather than bigger ones, so the default
   * is small on purpose: `max` is per process, and Postgres counts processes.
   */
  readonly maxConnections?: number;
  readonly statementTimeoutMs?: number;
}

export function createDatabase(options: DatabaseOptions): TideDatabase {
  const config: PoolConfig = {
    connectionString: options.connectionString,
    max: options.maxConnections ?? 10,
    // A query with no ceiling holds a connection until the pod is restarted.
    // The server-side timeout is the one that actually stops work; a client
    // timeout only stops waiting for it.
    statement_timeout: options.statementTimeoutMs ?? 30_000,
  };

  return new Kysely<Database>({ dialect: new PostgresDialect({ pool: new Pool(config) }) });
}
