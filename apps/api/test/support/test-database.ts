import { randomUUID } from 'node:crypto';

import { createDatabase, runMigrations, seedDemo, type TideDatabase } from '@tide/db';
import { sql } from 'kysely';
import path from 'node:path';

const COMPOSE_DEFAULT = 'postgres://tide:tide_dev_password@127.0.0.1:5432/tide';
const migrationDirectory = path.resolve(__dirname, '../../../../packages/db/migrations');

function connectionFor(name: string): string {
  const url = new URL(process.env.DATABASE_URL ?? COMPOSE_DEFAULT);
  url.pathname = `/${name}`;
  return url.toString();
}

function databaseName(): string {
  return `tide_api_${randomUUID().replaceAll('-', '')}`;
}

export interface TestDatabase {
  readonly connectionString: string;
  readonly database: TideDatabase;
  cleanup(): Promise<void>;
}

/**
 * Each API integration file owns a private database. That keeps the real DB
 * tests parallel-safe without importing pg or destroying the developer DB.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = databaseName();
  const admin = createDatabase({ connectionString: connectionFor('postgres') });
  try {
    await sql`CREATE DATABASE ${sql.raw(`"${name}"`)}`.execute(admin);
  } finally {
    await admin.destroy();
  }

  const connectionString = connectionFor(name);
  try {
    await runMigrations({ connectionString, migrationDirectory });
    await seedDemo(connectionString);
  } catch (error) {
    const cleanupAdmin = createDatabase({ connectionString: connectionFor('postgres') });
    try {
      await sql`DROP DATABASE ${sql.raw(`"${name}"`)} WITH (FORCE)`.execute(cleanupAdmin);
    } finally {
      await cleanupAdmin.destroy();
    }
    throw error;
  }

  const database = createDatabase({ connectionString });
  return {
    connectionString,
    database,
    async cleanup(): Promise<void> {
      await database.destroy();
      const cleanupAdmin = createDatabase({ connectionString: connectionFor('postgres') });
      try {
        await sql`DROP DATABASE ${sql.raw(`"${name}"`)} WITH (FORCE)`.execute(cleanupAdmin);
      } finally {
        await cleanupAdmin.destroy();
      }
    },
  };
}
