import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Kysely, PostgresDialect, sql, type ColumnType } from 'kysely';
import { Pool } from 'pg';

export interface SchemaMigrationsTable {
  version: string;
  applied_at: ColumnType<Date, string | undefined, never>;
}

export interface Database {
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
  const db = new Kysely<Database>({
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
