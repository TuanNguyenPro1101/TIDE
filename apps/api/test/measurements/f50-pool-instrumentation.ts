import { createRequire } from 'node:module';
import path from 'node:path';

export type F50FetchCounter = {
  fetches: number;
};

type PoolPrototype = {
  query(...args: unknown[]): unknown;
};

type PgPool = {
  readonly options?: {
    readonly application_name?: string;
  };
  query(...args: unknown[]): unknown;
};

type PgModule = {
  readonly Pool: {
    readonly prototype: PoolPrototype;
  };
};

const apiPackageSource = path.resolve(__dirname, '../../package.json');

function loadPg(): PgModule {
  const pgBossEntry = createRequire(apiPackageSource).resolve('pg-boss');
  return createRequire(pgBossEntry)('pg') as PgModule;
}

function queryText(query: unknown): string {
  if (typeof query === 'string') return query;
  if (query !== null && typeof query === 'object' && 'text' in query && typeof query.text === 'string') {
    return query.text;
  }
  return '';
}

export function isF50WorkerFetch(query: unknown): boolean {
  const normalized = queryText(query).replaceAll(/\s+/g, ' ').toLowerCase();
  return normalized.includes('for update of j skip locked')
    && normalized.includes('j.name =')
    && normalized.includes('j.state <');
}

/** Count only the worker's fetch SQL on pg-boss's own client identity. */
export function installF50FetchCounter(counter: F50FetchCounter): () => void {
  const pg = loadPg();
  const prototype = pg.Pool.prototype as PoolPrototype & {
    query: (this: PgPool, ...args: unknown[]) => unknown;
  };
  const originalQuery = prototype.query;
  prototype.query = function query(this: PgPool, ...args: unknown[]): unknown {
    if (String(this.options?.application_name ?? '').startsWith('pgboss') && isF50WorkerFetch(args[0])) {
      counter.fetches += 1;
    }
    return originalQuery.apply(this, args);
  };
  return () => {
    prototype.query = originalQuery;
  };
}
