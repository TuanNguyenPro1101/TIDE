import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

export type F49PoolSnapshot = {
  readonly max: number | null;
  readonly totalCount: number;
  readonly idleCount: number;
  readonly waitingCount: number;
};

export type F49ObservedPool = {
  readonly options: {
    readonly max?: number;
    readonly connectionString?: string;
  };
  readonly totalCount: number;
  readonly idleCount: number;
  readonly waitingCount: number;
};

export type F49QueryTiming = {
  dbElapsedMs: number;
  longestDbCallMs: number;
};

type PoolPrototype = {
  connect(...args: unknown[]): unknown;
};

type PgModule = {
  readonly Pool: {
    readonly prototype: PoolPrototype;
  };
  readonly Client: {
    readonly prototype: {
      query(...args: unknown[]): unknown;
    };
  };
};

const observedPools = new Set<F49ObservedPool>();
let installed = false;

const databaseSource = path.resolve(__dirname, '../../../../packages/db/src/database.ts');

function loadPg(): PgModule {
  return createRequire(databaseSource)('pg') as PgModule;
}

/**
 * Observe the pools that @tide/db creates without constructing a second pool.
 * The application still owns pool creation; this adapter only records the
 * actual pg-pool instance when it first connects.
 */
export function installF49PoolObserver(): void {
  if (installed) return;
  const pg = loadPg();
  const prototype = pg.Pool.prototype as PoolPrototype & {
    connect: (this: F49ObservedPool, ...args: unknown[]) => unknown;
  };
  const originalConnect = prototype.connect;
  prototype.connect = function connect(this: F49ObservedPool, ...args: unknown[]): unknown {
    observedPools.add(this);
    return originalConnect.apply(this, args);
  };
  installed = true;
}

/**
 * Time the actual pg client call used by Kysely, including transaction paths.
 * The callback/promise overloads are forwarded unchanged; only a timing
 * observer is added when the measurement's async context has a live record.
 */
export function installF49ClientQueryClock(
  readTiming: () => F49QueryTiming | undefined,
): () => void {
  const pg = loadPg();
  const prototype = pg.Client.prototype as {
    query(this: unknown, ...args: unknown[]): unknown;
  };
  const originalQuery = prototype.query;
  prototype.query = function query(this: unknown, ...args: unknown[]): unknown {
    const timing = readTiming();
    if (!timing) return originalQuery.apply(this, args);
    const startedAtMs = performance.now();
    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      const elapsed = performance.now() - startedAtMs;
      timing.dbElapsedMs += elapsed;
      timing.longestDbCallMs = Math.max(timing.longestDbCallMs, elapsed);
    };
    const callback = args.at(-1);
    if (typeof callback === 'function') {
      const forwarded = [...args];
      forwarded[forwarded.length - 1] = (...callbackArgs: unknown[]): unknown => {
        finish();
        return callback.apply(this, callbackArgs);
      };
      try {
        return originalQuery.apply(this, forwarded);
      } catch (error) {
        finish();
        throw error;
      }
    }
    try {
      const result = originalQuery.apply(this, args);
      if (result !== null && typeof result === 'object' && 'then' in result && typeof result.then === 'function') {
        return (result as Promise<unknown>).then(
          (value) => {
            finish();
            return value;
          },
          (error: unknown) => {
            finish();
            throw error;
          },
        );
      }
      finish();
      return result;
    } catch (error) {
      finish();
      throw error;
    }
  };
  return () => {
    prototype.query = originalQuery;
  };
}

export function findF49Pool(connectionFragment: string): F49ObservedPool | undefined {
  return [...observedPools]
    .filter((pool) => pool.options.connectionString?.includes(connectionFragment))
    .at(-1);
}

export function snapshotF49Pool(pool: F49ObservedPool): F49PoolSnapshot {
  return {
    max: typeof pool.options.max === 'number' ? pool.options.max : null,
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  };
}

installF49PoolObserver();
