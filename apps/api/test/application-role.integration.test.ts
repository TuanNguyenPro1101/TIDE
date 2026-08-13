import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { createTestDatabase, type TestDatabase } from './support/test-database';

function connectionAsApplicationRole(connectionString: string): string {
  const url = new URL(connectionString);
  url.searchParams.set('options', '-c role=tide_app');
  return url.toString();
}

describe('API database access as tide_app', () => {
  let testDatabase: TestDatabase;
  let applicationDatabase: TideDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    applicationDatabase = createDatabase({
      connectionString: connectionAsApplicationRole(testDatabase.connectionString),
    });
  }, 60_000);

  afterAll(async () => {
    await applicationDatabase?.destroy();
    await testDatabase?.cleanup();
  });

  it('honours connection options and publishes through the application role', async () => {
    const identity = await sql<{ current_user: string; session_user: string }>
      `SELECT current_user, session_user`
      .execute(applicationDatabase);
    expect(identity.rows[0]).toEqual({ current_user: 'tide_app', session_user: 'tide' });

    const result = await publishDemoWorkbook(
      applicationDatabase,
      new InMemoryWorkbookFileStore(),
      'role-publish-test',
    );

    expect(result).toEqual({ published: true, fileId: 'seed-workbook-cashflow-v2' });
    const published = await sql<{ status: string; workbook_file_id: string | null }>`
      SELECT status, workbook_file_id
        FROM template_version
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND tv_id = ${SEED_IDS.templateVersion}::uuid
    `.execute(applicationDatabase);
    expect(published.rows[0]).toEqual({
      status: 'PUBLISHED',
      workbook_file_id: 'seed-workbook-cashflow-v2',
    });
  });
});
