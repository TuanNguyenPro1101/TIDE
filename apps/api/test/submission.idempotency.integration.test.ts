import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitError, SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * This is deliberately a cross-tenant collision, not an empty-table check.
 * Both submissions carry different draft figures and tenant B already owns
 * the token. A tenant-A retry must be refused without revealing or changing
 * tenant B's event.
 */
describe('submission idempotency tenant boundary', () => {
  let testDatabase: TestDatabase;
  const tenantB = randomUUID();
  const entityB = randomUUID();
  const periodB = randomUUID();
  const scenarioB = randomUUID();
  const templateB = randomUUID();
  const tvB = randomUUID();
  const submissionB = randomUUID();
  const token = randomUUID();

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${tenantB}::uuid, ${'IDEMPOTENCY_OTHER'} , ${'Idempotency other tenant'})
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${entityB}::uuid, ${tenantB}::uuid, 'OTHER_UNIT', 'Other unit', 'MEMBER_UNIT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO period (
        period_id, tenant_id, grain, code, start_date, end_date, fiscal_year
      ) VALUES (
        ${periodB}::uuid, ${tenantB}::uuid, 'MONTH', '2026-OTHER',
        DATE '2026-01-01', DATE '2026-01-31', 2026
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
      VALUES (${scenarioB}::uuid, ${tenantB}::uuid, 'PLAN', 'PLAN', 1)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${templateB}::uuid, ${tenantB}::uuid, 'IDEMPOTENCY_FORM', 'Idempotency form')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version (
        tv_id, template_id, tenant_id, version_no, status
      ) VALUES (${tvB}::uuid, ${templateB}::uuid, ${tenantB}::uuid, 1, 'DRAFT')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state
      ) VALUES (
        ${submissionB}::uuid, ${tenantB}::uuid, ${tvB}::uuid, ${entityB}::uuid,
        ${periodB}::uuid, ${scenarioB}::uuid, 'DRAFT'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${submissionB}::uuid, 'TEST', 'A1', ${tenantB}::uuid, '222', 'NUMBER', 'tenant-b'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${SEED_IDS.submissions.unitA}::uuid, 'TEST', 'A1', ${SEED_IDS.tenant}::uuid,
        '111', 'NUMBER', 'tenant-a'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment
      ) VALUES (
        ${token}::uuid, ${submissionB}::uuid, ${tenantB}::uuid,
        'DRAFT', 'PROCESSING', 'tenant-b-actor', NULL
      )
    `.execute(testDatabase.database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('refuses a colliding token across tenants while both figures remain distinct', async () => {
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(
      repository,
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The collision must be rejected before recalculation.'); },
    );

    await expect(service.claimProcessing(
      SEED_IDS.submissions.unitA,
      { userId: 'tenant-a-actor', entityId: SEED_IDS.unitA },
      undefined,
      token,
    )).rejects.toMatchObject({ code: 'CONFLICT' } satisfies Partial<SubmissionCommitError>);

    const { rows } = await sql<{
      tenant_id: string;
      submission_id: string;
      raw_value: string;
      state: string;
    }>`
      SELECT s.tenant_id, s.submission_id, c.raw_value, s.state
        FROM submission s
        JOIN submission_cell_value c
          ON c.submission_id = s.submission_id
         AND c.tenant_id = s.tenant_id
         AND c.sheet_name = 'TEST'
         AND c.cell_ref = 'A1'
       WHERE s.submission_id IN (${SEED_IDS.submissions.unitA}::uuid, ${submissionB}::uuid)
       ORDER BY s.tenant_id
    `.execute(testDatabase.database);

    expect(rows).toEqual([
      {
        tenant_id: SEED_IDS.tenant,
        submission_id: SEED_IDS.submissions.unitA,
        raw_value: '111',
        state: 'DRAFT',
      },
      {
        tenant_id: tenantB,
        submission_id: submissionB,
        raw_value: '222',
        state: 'DRAFT',
      },
    ]);

    const { rows: events } = await sql<{ tenant_id: string; submission_id: string }>`
      SELECT tenant_id, submission_id
        FROM submission_event
       WHERE event_id = ${token}::uuid
    `.execute(testDatabase.database);
    expect(events).toEqual([{ tenant_id: tenantB, submission_id: submissionB }]);
  });

  it('replays the winning claim after a 400 ms PostgreSQL lock timeout', async () => {
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(
      repository,
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The claim race must not load the workbook.'); },
    );
    const concurrentToken = randomUUID();
    let releaseLock!: () => void;
    let lockReady!: () => void;
    const lockHeld = new Promise<void>((resolve) => { releaseLock = resolve; });
    const rowLocked = new Promise<void>((resolve) => { lockReady = resolve; });

    const holdingTransaction = testDatabase.database.transaction().execute(async (transaction) => {
      await sql`
        SELECT submission_id
          FROM submission
         WHERE submission_id = ${SEED_IDS.submissions.unitA}::uuid
         FOR UPDATE
      `.execute(transaction);
      lockReady();
      await lockHeld;
    });
    await rowLocked;

    const first = service.claimProcessing(
      SEED_IDS.submissions.unitA,
      { userId: 'tenant-a-actor', entityId: SEED_IDS.unitA },
      undefined,
      concurrentToken,
    );
    const second = service.claimProcessing(
      SEED_IDS.submissions.unitA,
      { userId: 'tenant-a-actor', entityId: SEED_IDS.unitA },
      undefined,
      concurrentToken,
    );
    // This is deliberately longer than claimProcessing's 250 ms lock timeout.
    // A real PostgreSQL 55P03 here must recover through the savepoint rather
    // than aborting either claim transaction or leaking a raw database error.
    await new Promise((resolve) => setTimeout(resolve, 400));
    releaseLock();

    const results = await Promise.all([first, second]);
    await holdingTransaction;

    expect(results.map((result) => result.kind).sort()).toEqual(['CLAIMED', 'REPLAYED']);
    expect(results.map((result) => result.result.event?.eventId)).toEqual([concurrentToken, concurrentToken]);
    await expect(repository.getSubmissionSummary(SEED_IDS.submissions.unitA)).resolves.toMatchObject({ state: 'PROCESSING' });

    const { rows: events } = await sql<{ event_id: string }>`
      SELECT event_id
        FROM submission_event
       WHERE event_id = ${concurrentToken}::uuid
         AND tenant_id = ${SEED_IDS.tenant}::uuid
    `.execute(testDatabase.database);
    expect(events).toEqual([{ event_id: concurrentToken }]);
  });
});
