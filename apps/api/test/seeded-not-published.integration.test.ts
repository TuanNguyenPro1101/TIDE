import { HttpStatus } from '@nestjs/common';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { BindingError } from '../src/binding/binding.errors';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { mapApiError } from '../src/http/api-errors';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * The state a fresh machine is actually in: migrated and seeded, and nothing
 * else. The seed leaves the template version DRAFT because bindings are now
 * created by the publisher rather than by hand-written SQL, so this is the
 * first thing a newcomer hits — and it must arrive as a diagnosable code, not
 * as a 500 with the reason buried in a server log.
 */
describe('a seeded database whose template has not been published', () => {
  let testDatabase: TestDatabase;
  const fileStore = new InMemoryWorkbookFileStore();

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  function applicationService(): SubmissionApplicationService {
    return new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'first-run-reader', entityId: SEED_IDS.unitA },
          roleCode: 'TEST',
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      () => { throw new Error('The detail path must not load the calc engine.'); },
    );
  }

  it('answers 409 with a key the SPA can render, not 500', async () => {
    const error = await applicationService()
      .detail(SEED_IDS.submissions.unitA)
      .then(() => null, (thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(BindingError);
    expect((error as BindingError).code).toBe('TEMPLATE_NOT_PUBLISHED');

    const mapped = mapApiError(error);
    expect(mapped.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(mapped.getResponse()).toMatchObject({
      error: { code: 'TEMPLATE_NOT_PUBLISHED', messageKey: 'binding.error.templateNotPublished' },
    });
  }, 30_000);

  // Rule #2 follows the rows. The seed no longer writes cell_binding, so the
  // assertion that every binding carries a tenant_id belongs here, against the
  // rows the publisher creates — an empty table satisfies the check vacuously.
  it('publishing writes bindings, and every one of them carries a tenant_id', async () => {
    await publishDemoWorkbook(testDatabase.database, fileStore);

    const { rows: [counts] } = await sql<{ total: string; missing: string; foreign_tenant: string }>`
      SELECT count(*)                                                        AS total,
             count(*) FILTER (WHERE tenant_id IS NULL)                       AS missing,
             count(*) FILTER (WHERE tenant_id <> ${SEED_IDS.tenant}::uuid)   AS foreign_tenant
        FROM cell_binding
    `.execute(testDatabase.database);

    expect(Number(counts!.total)).toBeGreaterThan(0);
    expect(Number(counts!.missing)).toBe(0);
    expect(Number(counts!.foreign_tenant)).toBe(0);

    await expect(applicationService().detail(SEED_IDS.submissions.unitA)).resolves.toMatchObject({
      materialised: { def: { sheets: [{ name: 'Cash Flow' }] } },
    });
  }, 30_000);
});
