import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runMigrations } from '../src/migrate';
import { DECLARED_RELATIONS } from '../src/schema';
import { resetTestDatabase, testConnectionString, testPool } from './support/database';

/**
 * `src/schema.ts` is hand-written beside hand-written migrations, which is
 * drift waiting to happen. This is the guard that makes that acceptable: every
 * relation declared there is compared column by column against a real database,
 * nullability included.
 *
 * Reading the interface out of the source text rather than out of the types is
 * deliberate — types vanish at runtime, and a test that cannot see what it is
 * checking is a test that passes for the wrong reason.
 */

const migrationDirectory = resolve(__dirname, '../migrations');
const schemaSource = readFileSync(resolve(__dirname, '../src/schema.ts'), 'utf8');

let pool: Pool;

/** Columns of one interface block, as written. `Generated<x>` counts as x. */
function declaredColumns(relation: string): Map<string, { nullable: boolean }> {
  const interfaceName = relation
    .split('_')
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');
  const pattern = new RegExp(
    `export interface ${interfaceName}(?:Table|View) \\{([\\s\\S]*?)\\n\\}`,
  );
  const body = pattern.exec(schemaSource)?.[1];
  if (body === undefined) {
    throw new Error(`No interface found for relation ${relation}`);
  }

  const columns = new Map<string, { nullable: boolean }>();
  for (const line of body.split('\n')) {
    const match = /^\s{2}([a-z_]+):\s*(.+);$/.exec(line);
    if (!match) continue;
    columns.set(match[1]!, { nullable: /\bnull\b/.test(match[2]!) });
  }
  return columns;
}

beforeAll(async () => {
  await resetTestDatabase();
  await runMigrations({ connectionString: testConnectionString(), migrationDirectory });
  pool = testPool();
}, 60_000);

afterAll(async () => {
  await pool?.end();
});

describe('src/schema.ts mirrors the migrations', () => {
  it.each(DECLARED_RELATIONS)('%s matches the database exactly', async (relation) => {
    const { rows } = await pool.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
      [relation],
    );
    expect(rows.length, `relation ${relation} does not exist`).toBeGreaterThan(0);

    const declared = declaredColumns(relation);
    const actual = new Map(rows.map((row) => [row.column_name, { nullable: row.is_nullable === 'YES' }]));

    expect([...declared.keys()].sort()).toEqual([...actual.keys()].sort());
    for (const [column, { nullable }] of actual) {
      expect(declared.get(column)?.nullable, `${relation}.${column} nullability`).toBe(nullable);
    }
  });

  it('names every relation it has not declared, rather than hiding the gap', async () => {
    const { rows } = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name NOT LIKE 'fact_value_%'
       ORDER BY table_name`,
    );
    const undeclared = rows
      .map((row) => row.table_name)
      .filter((name) => name !== 'schema_migrations')
      .filter((name) => !(DECLARED_RELATIONS as readonly string[]).includes(name));

    // Not a failure — the binding layer does not need every table yet. But an
    // undeclared table has to be visible, or the day someone needs one they
    // will hand-write a type beside this file instead of extending it.
    console.log(`Relations not yet declared in src/schema.ts (${undeclared.length}):`);
    console.log(`  ${undeclared.join(', ') || 'none'}`);
    expect(undeclared).not.toContain('cell_binding');
  });
});
