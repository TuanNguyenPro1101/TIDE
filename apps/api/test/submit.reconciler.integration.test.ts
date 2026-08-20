import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

// The reconciler's whole job is to notice submissions the queue abandoned, and
// `findPendingProcessing` is the only thing that can notice them. Its unit
// fixture stubs the repository, so nothing there executes this SQL — and a
// query that silently returns nothing is indistinguishable from a system where
// nothing is ever stranded. That is the one failure mode a reconciler must not
// have, so this exercises the statement against a real database.
describe('findPendingProcessing against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  const strandedActor = { userId: 'reconciler-tenant-a-actor', entityId: SEED_IDS.unitA };
  const otherTenant = randomUUID();
  const otherEntity = randomUUID();
  const otherPeriod = randomUUID();
  const otherScenario = randomUUID();
  const otherTemplate = randomUUID();
  const otherTemplateVersion = randomUUID();
  const otherSubmission = randomUUID();
  let claimedAtLowerBound = 0;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();

    // The foreign tenant is given a stranded submission of its own, not an
    // empty schema. A decoy with nothing to hide would let a missing tenant
    // predicate pass unnoticed.
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${otherTenant}::uuid, 'RECONCILER_OTHER', 'Reconciler other tenant')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${otherEntity}::uuid, ${otherTenant}::uuid, 'OTHER_UNIT', 'Other unit', 'MEMBER_UNIT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO period (period_id, tenant_id, grain, code, start_date, end_date, fiscal_year)
      VALUES (
        ${otherPeriod}::uuid, ${otherTenant}::uuid, 'MONTH', '2026-OTHER',
        DATE '2026-01-01', DATE '2026-01-31', 2026
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
      VALUES (${otherScenario}::uuid, ${otherTenant}::uuid, 'PLAN', 'PLAN', 1)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${otherTemplate}::uuid, ${otherTenant}::uuid, 'RECONCILER_FORM', 'Reconciler form')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status)
      VALUES (${otherTemplateVersion}::uuid, ${otherTemplate}::uuid, ${otherTenant}::uuid, 1, 'DRAFT')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state
      ) VALUES (
        ${otherSubmission}::uuid, ${otherTenant}::uuid, ${otherTemplateVersion}::uuid,
        ${otherEntity}::uuid, ${otherPeriod}::uuid, ${otherScenario}::uuid, 'PROCESSING'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment
      ) VALUES (
        ${randomUUID()}::uuid, ${otherSubmission}::uuid, ${otherTenant}::uuid,
        'DRAFT', 'PROCESSING', 'reconciler-other-tenant-actor', NULL
      )
    `.execute(testDatabase.database);

    // The demo tenant's stranded submission is made the way a real one is: by
    // claiming PROCESSING through the commit service, so the event this query
    // reads for its actor is the event the application actually writes.
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(
      repository,
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('claiming PROCESSING must not recalculate.'); },
    );
    claimedAtLowerBound = Date.now() - 1_000;
    await service.claimProcessing(
      SEED_IDS.submissions.unitA,
      strandedActor,
      undefined,
      randomUUID(),
    );
  }, 120_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('returns the tenant stranded row with the actor that claimed it, and no other tenant', async () => {
    const pending = await new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant)
      .findPendingProcessing();

    expect(pending.map((row) => row.submissionId)).toContain(SEED_IDS.submissions.unitA);
    expect(pending.map((row) => row.submissionId)).not.toContain(otherSubmission);

    const stranded = pending.find((row) => row.submissionId === SEED_IDS.submissions.unitA);
    // The userId comes from the PROCESSING event and the entityId from the
    // submission itself. recoverProcessingFailure compares the entity, so an
    // entityId taken from anywhere else would make every recovery UNAUTHORISED.
    expect(stranded?.actor).toEqual(strandedActor);

    // S3 protects the claim/enqueue handoff with a grace period measured from
    // this timestamp, and a null one is not neutral: `handoffAgeMs === null`
    // skips the guard entirely and recovers immediately, so a query that
    // stopped returning it would make the whole fix inert with every unit test
    // still green. That is the same silence findPendingProcessing shipped with
    // in D3.
    expect(stranded?.processingAt).toBeInstanceOf(Date);
    expect(stranded!.processingAt!.getTime()).toBeGreaterThanOrEqual(claimedAtLowerBound);
    expect(stranded!.processingAt!.getTime()).toBeLessThanOrEqual(Date.now() + 1_000);
  });

  it('sees the foreign tenant row only when asked as that tenant, and never a DRAFT one', async () => {
    const asOther = await new PostgresSubmissionRepository(testDatabase.database, otherTenant)
      .findPendingProcessing();

    expect(asOther.map((row) => row.submissionId)).toEqual([otherSubmission]);
    expect(asOther[0]?.actor).toEqual({
      userId: 'reconciler-other-tenant-actor',
      entityId: otherEntity,
    });

    // Every other seeded submission is DRAFT and must stay invisible to the
    // reconciler; recovering a DRAFT one would rewrite history that is not stuck.
    const asDemo = await new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant)
      .findPendingProcessing();
    expect(asDemo).toHaveLength(1);
  });
});
