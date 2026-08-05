import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Kysely, PostgresDialect, sql, type ColumnType } from 'kysely';
import { Pool } from 'pg';

export interface SchemaMigrationsTable {
  version: string;
  applied_at: ColumnType<Date, string | undefined, never>;
}

/**
 * Only the bookkeeping table. The migration runner works on a database whose
 * real schema does not exist yet, so it must not reach for `Database` in
 * `schema.ts` — and must not be called `Database` either, or the barrel export
 * hands a caller the wrong one of the two.
 */
export interface MigrationRunnerDatabase {
  schema_migrations: SchemaMigrationsTable;
}

export interface Migration {
  version: string;
  up: string;
  down: string;
}

export interface MigrationRunnerOptions {
  connectionString: string;
  migrationDirectory?: string;
}

export interface RollbackOptions extends MigrationRunnerOptions {
  /** How many applied migrations to roll back, newest first. Defaults to one. */
  steps?: number;
}

const defaultMigrationDirectory = path.resolve(__dirname, '../migrations');

export function splitMigration(source: string, version: string): Migration {
  const upMatch = /^\s*--\s*up\s*$/im.exec(source);
  const downMatch = /^\s*--\s*down\s*$/im.exec(source);

  if (!upMatch || !downMatch || upMatch.index >= downMatch.index) {
    throw new Error(`Migration ${version} must contain ordered -- up and -- down sections.`);
  }

  const up = source.slice(upMatch.index + upMatch[0].length, downMatch.index).trim();
  const down = source.slice(downMatch.index + downMatch[0].length).trim();

  if (!up || !down) {
    throw new Error(`Migration ${version} must contain SQL in both sections.`);
  }

  return { version, up, down };
}

export async function loadMigrations(migrationDirectory = defaultMigrationDirectory): Promise<Migration[]> {
  const entries = await readdir(migrationDirectory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && /^\d+_.+\.sql$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  return Promise.all(files.map(async (file) => {
    const version = file.slice(0, -'.sql'.length);
    const source = await readFile(path.join(migrationDirectory, file), 'utf8');
    return splitMigration(source, version);
  }));
}

function isUndefinedTable(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === '42P01';
}

export async function runMigrations(options: MigrationRunnerOptions): Promise<string[]> {
  const pool = new Pool({ connectionString: options.connectionString });
  const db = new Kysely<MigrationRunnerDatabase>({
    dialect: new PostgresDialect({ pool }),
  });
  const migrations = await loadMigrations(options.migrationDirectory);
  const appliedVersions = new Set<string>();

  try {
    try {
      const applied = await db.selectFrom('schema_migrations').select('version').execute();
      for (const migration of applied) {
        appliedVersions.add(migration.version);
      }
    } catch (error: unknown) {
      if (!isUndefinedTable(error)) {
        throw error;
      }
    }

    const appliedNow: string[] = [];
    for (const migration of migrations) {
      if (appliedVersions.has(migration.version)) {
        continue;
      }

      await db.transaction().execute(async (transaction) => {
        await sql.raw(migration.up).execute(transaction);
        await transaction.insertInto('schema_migrations').values({ version: migration.version }).execute();
      });
      appliedNow.push(migration.version);
    }

    return appliedNow;
  } finally {
    await db.destroy();
  }
}

/**
 * Apply the `-- down` sections, newest first.
 *
 * This exists because a rollback nobody has ever executed is not a rollback.
 * Every migration in this repository is required to carry a `-- down`, and
 * until there was a runner for it that requirement was decoration: the SQL was
 * written, parsed, stored, and never once run against a database.
 */
export async function rollbackMigrations(options: RollbackOptions): Promise<string[]> {
  const steps = options.steps ?? 1;
  const pool = new Pool({ connectionString: options.connectionString });
  const db = new Kysely<MigrationRunnerDatabase>({
    dialect: new PostgresDialect({ pool }),
  });

  try {
    const migrations = await loadMigrations(options.migrationDirectory);
    const byVersion = new Map(migrations.map((migration) => [migration.version, migration]));

    let applied: { version: string }[];
    try {
      applied = await db
        .selectFrom('schema_migrations')
        .select('version')
        .orderBy('version', 'desc')
        .execute();
    } catch (error: unknown) {
      if (isUndefinedTable(error)) {
        return [];
      }
      throw error;
    }

    const rolledBack: string[] = [];
    for (const { version } of applied.slice(0, steps)) {
      const migration = byVersion.get(version);
      if (!migration) {
        throw new Error(`Migration ${version} is applied but its file is missing; cannot roll back.`);
      }

      await db.transaction().execute(async (transaction) => {
        // The delete comes first because 0001's own `-- down` drops
        // schema_migrations; deleting afterwards would query a table that no
        // longer exists. Either statement failing rolls back both.
        await transaction.deleteFrom('schema_migrations').where('version', '=', version).execute();
        await sql.raw(migration.down).execute(transaction);
      });
      rolledBack.push(version);
    }

    return rolledBack;
  } finally {
    await db.destroy();
  }
}
