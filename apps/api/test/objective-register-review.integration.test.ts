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
const REVIEW_LEVEL_CASES = [
  {
    label: 'level_1',
    fieldId: SEED_IDS.collectionFields.level1,
    cellRef: 'D2',
    valueIndex: 2,
    memberCode: 'L1_ALPHA',
  },
  {
    label: 'level_2',
    fieldId: SEED_IDS.collectionFields.level2,
    cellRef: 'E2',
    valueIndex: 3,
    memberCode: 'L2_ALPHA',
  },
  {
    label: 'level_3',
    fieldId: SEED_IDS.collectionFields.level3,
    cellRef: 'F2',
    valueIndex: 4,
    memberCode: 'L3_ALPHA',
  },
] as const;

it.each(REVIEW_LEVEL_CASES.flatMap((level) => [
  { ...level, label: `${level.label} foreign dimension`, foreign: true },
  { ...level, label: `${level.label} local dimension`, foreign: false },
]))('$label is handled at approval', async ({
  fieldId,
  cellRef,
  valueIndex,
  memberCode,
  foreign,
}) => {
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
      now: new Date(),
    });
    const target = issued.issued.find((row) => row.kind === 'UNIT' && row.entityId === SEED_IDS.unitA);
    if (!target) throw new Error('Missing review register');
    const actor = { userId: 'm4b-review-actor', entityId: SEED_IDS.unitA };
    const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(repository, store, createCalcEngine);
    const values = ['REVIEW-UNIT-01', 'OWNER_A', 'L1_ALPHA', 'L2_ALPHA', 'L3_ALPHA', '', 'MEASURE_ALPHA', 'Review detail', 'Review target'];
    values[valueIndex] = memberCode;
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
      VALUES (${foreignDimension}::uuid, ${foreign ? foreignTenant : SEED_IDS.tenant}::uuid, ${`review_${cellRef}`}, 'Review level')`.execute(fixture.database);
    await sql`INSERT INTO dimension_member (member_id, dimension_id, tenant_id, code, name)
      VALUES (${misplacedMember}::uuid, ${foreignDimension}::uuid, ${SEED_IDS.tenant}::uuid,
              ${memberCode}, 'Misplaced review member')`.execute(fixture.database);
    await sql`UPDATE collection_field SET dimension_id = ${foreignDimension}::uuid
      WHERE field_id = ${fieldId}::uuid
        AND tenant_id = ${SEED_IDS.tenant}::uuid`.execute(fixture.database);

    const snapshot = async () => Promise.all([
      sql<{ row: unknown }>`SELECT to_jsonb(record) AS row FROM record
        WHERE tenant_id = ${SEED_IDS.tenant}::uuid ORDER BY record_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(record_value) AS row FROM record_value
        WHERE tenant_id = ${SEED_IDS.tenant}::uuid ORDER BY record_id, field_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(dim_tuple) AS row FROM dim_tuple
        WHERE tenant_id = ${SEED_IDS.tenant}::uuid ORDER BY tuple_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(dim_tuple_member) AS row FROM dim_tuple_member
        WHERE tenant_id = ${SEED_IDS.tenant}::uuid ORDER BY tuple_id, dimension_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(dimension_member) AS row FROM dimension_member
        WHERE tenant_id = ${SEED_IDS.tenant}::uuid ORDER BY member_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(submission) AS row FROM submission
        WHERE submission_id = ${target.submissionId}::uuid`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(submission_event) AS row FROM submission_event
        WHERE submission_id = ${target.submissionId}::uuid ORDER BY event_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(approval) AS row FROM approval
        WHERE submission_id = ${target.submissionId}::uuid ORDER BY approval_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(fact_value) AS row FROM fact_value
        WHERE submission_id = ${target.submissionId}::uuid ORDER BY fact_id`.execute(fixture.database).then((result) => result.rows),
      sql<{ row: unknown }>`SELECT to_jsonb(derivation_snapshot) AS row FROM derivation_snapshot
        WHERE tenant_id = ${SEED_IDS.tenant}::uuid
          AND submission_id = ${target.submissionId}::uuid
        ORDER BY snapshot_id`.execute(fixture.database).then((result) => result.rows),
    ]);
    const before = await snapshot();

    const outcome = await service.approve(target.submissionId, actor, { roleCode: 'UNIT_APPROVER' })
      .then(() => ({ approved: true as const }), (error: unknown) => ({ approved: false as const, error }));
    const stored = await sql<{ field_id: string; member_id: string; dimension_tenant: string }>`
      SELECT value.field_id, member.member_id, dimension.tenant_id AS dimension_tenant
        FROM record_value value
        JOIN dimension_member member ON member.member_id = value.value_member
        JOIN dimension ON dimension.dimension_id = member.dimension_id
       WHERE value.tenant_id = ${SEED_IDS.tenant}::uuid
         AND value.value_member = ${misplacedMember}::uuid
    `.execute(fixture.database);
    const after = await snapshot();
    console.log('M4B_R2_REVIEW_LEVEL_DIMENSION', JSON.stringify({
      fieldId,
      foreign,
      outcome: outcome.approved ? { approved: true } : {
        approved: false,
        code: (outcome.error as { code?: string }).code,
      },
      stored: stored.rows,
      foreignTenant,
      misplacedMember,
    }));
    expect(outcome.approved).toBe(!foreign);
    if (foreign) {
      if (outcome.approved) throw new Error('Foreign dimension approval unexpectedly succeeded.');
      expect((outcome.error as { code?: string }).code).toBe('MATERIALISE_FAILED');
      expect(after).toEqual(before);
      expect(stored.rows).toEqual([]);
    } else {
      expect(stored.rows).toEqual([{
        field_id: fieldId,
        member_id: misplacedMember,
        dimension_tenant: SEED_IDS.tenant,
      }]);
      expect(stored.rows[0]?.member_id).toBe(misplacedMember);
      expect(stored.rows[0]?.dimension_tenant).toBe(SEED_IDS.tenant);
    }
  } finally {
    await fixture.cleanup();
  }
}, 120_000);
