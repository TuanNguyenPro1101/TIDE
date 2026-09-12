import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';
import { createCalcEngine } from '@tide/calc-engine';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishObjectiveRegisterWorkbook } from '../src/demo/publish-objective-register';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase } from './support/test-database';

// Reviewer regression: the interner validates objective/measure pairs only;
// a collection level dimension must not bypass tenant validation on approval.
it.each([
  { label: 'foreign dimension is refused', foreign: true },
  { label: 'local dimension is accepted', foreign: false },
])('$label when resolving a collection level member', async ({ foreign }) => {
  const fixture = await createTestDatabase();
  try {
    const store = new InMemoryWorkbookFileStore();
    await publishObjectiveRegisterWorkbook(fixture.database, store);
    const issued = await new PostgresIssuanceRepository(fixture.database).issue({
      tvId: SEED_IDS.objectiveRegisterTemplateVersion,
      periodId: SEED_IDS.year,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      tenantId: SEED_IDS.tenant,
      actor: 'm4b-review-issuer',
    });
    const target = issued.issued.find((row) => row.kind === 'UNIT' && row.entityId === SEED_IDS.unitA);
    if (!target) throw new Error('Missing review register');
    const actor = { userId: 'm4b-review-actor', entityId: SEED_IDS.unitA };
    const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(repository, store, createCalcEngine);
    const values = ['REVIEW-UNIT-01', 'OWNER_A', 'L1_ALPHA', 'L2_ALPHA', 'L3_ALPHA', '', 'MEASURE_ALPHA', 'Review detail', 'Review target'];
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: target.submissionId,
      actor,
      cells: values.map((rawValue, index) => ({
        sheetName: 'REGISTER', cellRef: `${String.fromCharCode(66 + index)}2`,
        rawValue, valueType: 'TEXT', reason: null,
      })),
    }));
    await service.submit(target.submissionId, actor);
    await service.transition(target.submissionId, actor, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });

    const foreignTenant = randomUUID();
    const foreignDimension = randomUUID();
    const misplacedMember = randomUUID();
    await sql`INSERT INTO tenant (tenant_id, code, name)
      VALUES (${foreignTenant}::uuid, 'REVIEW_FOREIGN', 'Review foreign tenant')`.execute(fixture.database);
    await sql`INSERT INTO dimension (dimension_id, tenant_id, code, name)
      VALUES (${foreignDimension}::uuid, ${foreign ? foreignTenant : SEED_IDS.tenant}::uuid, 'review_level_1', 'Review level')`.execute(fixture.database);
    await sql`INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name)
      VALUES (${misplacedMember}::uuid, ${foreignDimension}::uuid, ${SEED_IDS.tenant}::uuid,
              'L1_ALPHA', 'Misplaced review member')`.execute(fixture.database);
    await sql`UPDATE collection_field SET dimension_id = ${foreignDimension}::uuid
      WHERE field_id = ${SEED_IDS.collectionFields.level1}::uuid
        AND tenant_id = ${SEED_IDS.tenant}::uuid`.execute(fixture.database);

    const outcome = await service.approve(target.submissionId, actor, { roleCode: 'UNIT_APPROVER' })
      .then(() => ({ approved: true }), (error: unknown) => ({ approved: false, error }));
    const stored = await sql<{ member_id: string; dimension_tenant: string }>`
      SELECT member.member_id, dimension.tenant_id AS dimension_tenant
        FROM record_value value
        JOIN dimension_member member ON member.member_id = value.value_member
        JOIN dimension ON dimension.dimension_id = member.dimension_id
       WHERE value.tenant_id = ${SEED_IDS.tenant}::uuid
         AND value.field_id = ${SEED_IDS.collectionFields.level1}::uuid
    `.execute(fixture.database);
    console.log('M4B_REVIEW_FOREIGN_LEVEL', JSON.stringify({ outcome, stored: stored.rows, foreignTenant, misplacedMember }));
    expect(outcome.approved).toBe(!foreign);
    expect(stored.rows).toEqual(foreign ? [] : [{ member_id: misplacedMember, dimension_tenant: SEED_IDS.tenant }]);
  } finally {
    await fixture.cleanup();
  }
}, 120_000);
