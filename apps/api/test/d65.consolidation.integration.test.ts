import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { BindingService } from '../src/binding/binding.service';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

function uuid(value: string) {
  return sql`${value}::uuid`;
}

const parentActor = { userId: 'd65-parent', entityId: SEED_IDS.parent } as const;
const parentAuthorization = { roleCode: 'PARENT_APPROVER' } as const;
const children = [SEED_IDS.submissions.unitA, SEED_IDS.submissions.unitB, SEED_IDS.submissions.unitC] as const;

describe('D65 consolidation readiness', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let repository: PostgresSubmissionRepository;
  let commit: SubmissionCommitService;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    commit = new SubmissionCommitService(repository, fileStore, createCalcEngine);
  }, 60_000);

  afterEach(async () => {
    await testDatabase?.cleanup();
  });

  async function approveChild(submissionId: string): Promise<string> {
    const snapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(submissionId)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-08-25 08:00:00+00',
        '{"today":"2026-08-25"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    return snapshotId;
  }

  async function pin(submissionIds: readonly string[]): Promise<void> {
    await sql`
      DELETE FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    for (const submissionId of submissionIds) {
      await sql`
        INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id)
        VALUES (${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(submissionId)}, ${uuid(SEED_IDS.tenant)})
      `.execute(testDatabase.database);
    }
  }

  async function approveAllChildren(): Promise<void> {
    await approveChild(SEED_IDS.submissions.unitA);
    await approveChild(SEED_IDS.submissions.unitB);
    await approveChild(SEED_IDS.submissions.unitC);
    await pin(children);
  }

  async function setParentUnderReview(): Promise<void> {
    const snapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.submissions.consolidated)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-08-25 08:00:00+00',
        '{"today":"2026-08-25"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'UNDER_REVIEW', snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
  }

  it('refuses 0/3 synchronously, with no submit writes', async () => {
    await sql`
      DELETE FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'DRAFT', snapshot_id = NULL
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitC)}
    `.execute(testDatabase.database);
    const beforeEvents = await repository.getSubmissionEvents(SEED_IDS.submissions.consolidated);
    const before = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(before).toMatchObject({
      readiness: 'WAITING_FOR_UNIT_APPROVALS',
      eligibleCount: 3,
      approvedCount: 0,
      pinnedCount: 0,
    });

    await expect(commit.submit(
      SEED_IDS.submissions.consolidated,
      parentActor,
      'D65 zero-child approval fixture.',
    )).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });

    const afterEvents = await repository.getSubmissionEvents(SEED_IDS.submissions.consolidated);
    expect(afterEvents).toHaveLength(beforeEvents.length);
    expect((await repository.getSubmissionSummary(SEED_IDS.submissions.consolidated))?.state).toBe('DRAFT');
  });

  it('shows the 2/3 partial preview and refuses submit', async () => {
    await approveChild(SEED_IDS.submissions.unitA);
    await approveChild(SEED_IDS.submissions.unitB);
    for (const [entityId, value, submissionId] of [
      [SEED_IDS.unitA, '1000000000', SEED_IDS.submissions.unitA],
      [SEED_IDS.unitB, '2000000000', SEED_IDS.submissions.unitB],
    ] as const) {
      await sql`
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
          dim_tuple_id, fiscal_year, source_type, component_key, value_num,
          currency_code, valid_from, created_by, submission_id, snapshot_id, reason
        ) VALUES (
          ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(entityId)},
          ${uuid(SEED_IDS.months[0])}, ${uuid(SEED_IDS.indicators.cashReceipts)},
          ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)}, 2026,
          'INPUT', 'receipts', ${value}, 'VND', TIMESTAMPTZ '2026-08-25 07:00:00+00',
          'd65-fixture', ${uuid(submissionId)}, NULL, NULL
        )
      `.execute(testDatabase.database);
    }
    await sql`
      UPDATE submission
         SET state = 'DRAFT', snapshot_id = NULL
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitC)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    await sql`
      DELETE FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: SEED_IDS.submissions.consolidated,
      actor: parentActor,
    }));
    const state = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(state).toMatchObject({
      readiness: 'WAITING_FOR_UNIT_APPROVALS',
      eligibleCount: 3,
      approvedCount: 2,
      pinnedCount: 2,
    });
    expect(state?.included.map((child) => child.entityCode)).toEqual(['UNIT_A', 'UNIT_B']);
    expect(state?.missing.map((child) => child.entityCode)).toEqual(['UNIT_C']);
    const detail = await repository.getSubmissionDetail(SEED_IDS.submissions.consolidated);
    if (!detail) throw new Error('D65 partial preview detail was not found.');
    const materialised = await new BindingService(repository.bindingRepository, fileStore).materialise({
      tvId: detail.summary.tvId,
      entityId: detail.summary.entityId,
      periodId: detail.summary.periodId,
      scenarioId: detail.summary.scenarioId,
      watermark: new Date('2026-08-25T10:00:00.000Z'),
      evalContext: { today: '2026-08-25' },
      consolidatedSubmissionId: detail.summary.submissionId,
      submissionOverlay: detail.overlay,
    });
    expect(materialised.inputs.get('Dòng tiền!34:1')).toBe(3_000_000_000);
    await expect(commit.submit(
      SEED_IDS.submissions.consolidated,
      parentActor,
      'D65 partial preview fixture.',
    )).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
  });

  it('requires refresh after 3/3 approvals, then allows the exact full path', async () => {
    await approveAllChildren();
    for (const componentKey of ['receipts', 'receipts-follow-up']) {
      await sql`
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
          dim_tuple_id, fiscal_year, source_type, component_key, value_num,
          currency_code, valid_from, is_void, created_by, submission_id, snapshot_id, reason
        ) VALUES (
          ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitC)},
          ${uuid(SEED_IDS.januaryDays[0])}, ${uuid(SEED_IDS.indicators.cashReceipts)},
          ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)}, 2026,
          'INPUT', ${componentKey}, 0, 'VND', TIMESTAMPTZ '2026-08-25 06:00:00+00', TRUE,
          'd65-fixture', ${uuid(SEED_IDS.submissions.unitC)}, NULL, 'D65 distinct full witness voids the seeded component.'
        )
      `.execute(testDatabase.database);
    }
    for (const [entityId, value, submissionId] of [
      [SEED_IDS.unitA, '1000000000', SEED_IDS.submissions.unitA],
      [SEED_IDS.unitB, '2000000000', SEED_IDS.submissions.unitB],
      [SEED_IDS.unitC, '4000000000', SEED_IDS.submissions.unitC],
    ] as const) {
      await sql`
        INSERT INTO fact_value (
          fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
          dim_tuple_id, fiscal_year, source_type, component_key, value_num,
          currency_code, valid_from, created_by, submission_id, snapshot_id, reason
        ) VALUES (
          ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(entityId)},
          ${uuid(SEED_IDS.months[0])}, ${uuid(SEED_IDS.indicators.cashReceipts)},
          ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)}, 2026,
          'INPUT', 'receipts', ${value}, 'VND', TIMESTAMPTZ '2026-08-25 07:00:00+00',
          'd65-fixture', ${uuid(submissionId)}, NULL, NULL
        )
      `.execute(testDatabase.database);
    }
    await pin([SEED_IDS.submissions.unitC]);
    const beforeRefresh = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(beforeRefresh).toMatchObject({
      readiness: 'READY_TO_REFRESH',
      eligibleCount: 3,
      approvedCount: 3,
      pinnedCount: 1,
    });
    await expect(commit.submit(
      SEED_IDS.submissions.consolidated,
      parentActor,
      'D65 old-pin fixture.',
    )).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });

    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: SEED_IDS.submissions.consolidated,
      actor: parentActor,
    }));
    const ready = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(ready).toMatchObject({
      readiness: 'READY',
      eligibleCount: 3,
      approvedCount: 3,
      pinnedCount: 3,
      missing: [],
    });
    expect(ready?.included.map((child) => child.childSubmissionId).sort()).toEqual([...children].sort());
    const detail = await repository.getSubmissionDetail(SEED_IDS.submissions.consolidated);
    if (!detail) throw new Error('D65 full witness detail was not found.');
    const materialised = await new BindingService(repository.bindingRepository, fileStore).materialise({
      tvId: detail.summary.tvId,
      entityId: detail.summary.entityId,
      periodId: detail.summary.periodId,
      scenarioId: detail.summary.scenarioId,
      watermark: new Date('2026-08-25T10:00:00.000Z'),
      evalContext: { today: '2026-08-25' },
      consolidatedSubmissionId: detail.summary.submissionId,
      submissionOverlay: detail.overlay,
    });
    expect(materialised.inputs.get('Dòng tiền!34:1')).toBe(7_000_000_000);

    const submitted = await commit.submit(
      SEED_IDS.submissions.consolidated,
      parentActor,
      'D65 full path fixture.',
    );
    expect(submitted.event?.toState).toBe('SUBMITTED');
    await commit.transition(SEED_IDS.submissions.consolidated, parentActor, 'UNDER_REVIEW', parentAuthorization);
    const approved = await commit.approve(SEED_IDS.submissions.consolidated, parentActor, parentAuthorization);
    expect(approved.event?.toState).toBe('APPROVED');
    expect((await repository.getSubmissionSummary(SEED_IDS.submissions.consolidated))?.state).toBe('APPROVED');
    expect((await repository.getConsolidationState(SEED_IDS.submissions.consolidated))?.included.map((child) => child.childSubmissionId).sort())
      .toEqual([...children].sort());
    const parentFacts = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM fact_value
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    expect(parentFacts.rows[0]?.count).toBe(0);
  }, 120_000);

  it('blocks approval after a child becomes a newer current draft and still permits return', async () => {
    await approveAllChildren();
    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: SEED_IDS.submissions.consolidated,
      actor: parentActor,
    }));
    await commit.submit(SEED_IDS.submissions.consolidated, parentActor, 'D65 stale approval fixture.');
    await commit.transition(SEED_IDS.submissions.consolidated, parentActor, 'UNDER_REVIEW', parentAuthorization);
    await setParentUnderReview();

    const pinsBeforeRevision = await sql<{ child_submission_id: string }>`
      SELECT child_submission_id
        FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
       ORDER BY child_submission_id
    `.execute(testDatabase.database);

    await commit.revise(
      SEED_IDS.submissions.unitA,
      parentActor,
      parentAuthorization,
      'D65 stale child revision fixture.',
    );

    const pinsAfterRevision = await sql<{ child_submission_id: string }>`
      SELECT child_submission_id
        FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
       ORDER BY child_submission_id
    `.execute(testDatabase.database);
    expect(pinsAfterRevision.rows).toEqual(pinsBeforeRevision.rows);

    const beforeEvents = await repository.getSubmissionEvents(SEED_IDS.submissions.consolidated);
    const beforeApprovals = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM approval
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    await expect(commit.approve(SEED_IDS.submissions.consolidated, parentActor, parentAuthorization))
      .rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
    expect((await repository.getSubmissionSummary(SEED_IDS.submissions.consolidated))?.state).toBe('UNDER_REVIEW');
    expect((await repository.getSubmissionEvents(SEED_IDS.submissions.consolidated))).toHaveLength(beforeEvents.length);
    const afterApprovals = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM approval
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    expect(afterApprovals.rows[0]?.count).toBe(beforeApprovals.rows[0]?.count);
    await expect(commit.transition(
      SEED_IDS.submissions.consolidated,
      parentActor,
      'RETURNED',
      parentAuthorization,
      'D65 stale child must be refreshed before approval.',
    )).resolves.toMatchObject({ toState: 'RETURNED' });
  }, 120_000);

  it('uses the consolidated submission hierarchy rather than a newer active decoy', async () => {
    const decoyHierarchy = randomUUID();
    const decoyEntity = randomUUID();
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${uuid(decoyHierarchy)}, ${uuid(SEED_IDS.tenant)}, 'D65_DECOY_HIERARCHY', 'ACTIVE', DATE '2026-08-25')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${uuid(decoyEntity)}, ${uuid(SEED_IDS.tenant)}, 'UNIT_DECOY', 'UNIT_DECOY', 'MEMBER_UNIT', DATE '2026-08-25')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)
      VALUES (${uuid(decoyHierarchy)}, ${uuid(decoyEntity)}, ${uuid(SEED_IDS.parent)}, ${uuid(SEED_IDS.tenant)}, 100, 'FULL')
    `.execute(testDatabase.database);

    const state = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(state?.hierarchyVersionId).toBe(SEED_IDS.hierarchy);
    expect(state?.eligibleCount).toBe(3);
    expect(state?.missing.map((child) => child.entityCode)).not.toContain('UNIT_DECOY');
  });

  it('marks a consolidation with no direct children invalid and refuses submit', async () => {
    const emptyHierarchy = randomUUID();
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${uuid(emptyHierarchy)}, ${uuid(SEED_IDS.tenant)}, 'D65_EMPTY_HIERARCHY', 'ACTIVE', DATE '2026-08-25')
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET hv_id = ${uuid(emptyHierarchy)}
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    const state = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(state).toMatchObject({ readiness: 'INVALID_HIERARCHY', eligibleCount: 0, approvedCount: 0 });
    await expect(commit.submit(SEED_IDS.submissions.consolidated, parentActor, 'D65 invalid hierarchy fixture.'))
      .rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
    await setParentUnderReview();
    await expect(commit.approve(SEED_IDS.submissions.consolidated, parentActor, parentAuthorization))
      .rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
    expect((await repository.getSubmissionSummary(SEED_IDS.submissions.consolidated))?.state)
      .toBe('UNDER_REVIEW');
  });

  it('keeps the ownership boundary for a unit actor', async () => {
    await expect(commit.submit(SEED_IDS.submissions.consolidated, {
      userId: 'd65-unit',
      entityId: SEED_IDS.unitA,
    }, 'D65 ownership fixture.')).rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });

  it('serializes approval against a child revision and rejects the forbidden outcome', async () => {
    await approveAllChildren();
    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: SEED_IDS.submissions.consolidated,
      actor: parentActor,
    }));
    await setParentUnderReview();

    let releaseChildLock!: () => void;
    let childLockAcquired!: () => void;
    const childLockReleased = new Promise<void>((resolve) => { releaseChildLock = resolve; });
    const childLockVisible = new Promise<void>((resolve) => { childLockAcquired = resolve; });
    const childLock = testDatabase.database.transaction().execute(async (transaction) => {
      await sql`
        SELECT submission_id
          FROM submission
         WHERE submission_id = ${uuid(SEED_IDS.submissions.unitA)}
           AND tenant_id = ${uuid(SEED_IDS.tenant)}
         FOR UPDATE
      `.execute(transaction);
      childLockAcquired();
      await childLockReleased;
    });
    await childLockVisible;

    const revision = commit.revise(
      SEED_IDS.submissions.unitA,
      parentActor,
      parentAuthorization,
      'D65 serialized child revision fixture.',
    );
    const blocked = await (async () => {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const result = await sql<{ count: number }>`
          SELECT COUNT(*)::int AS count
            FROM pg_stat_activity
           WHERE wait_event_type = 'Lock'
             AND state = 'active'
             AND query ILIKE '%UPDATE submission%'
        `.execute(testDatabase.database);
        if ((result.rows[0]?.count ?? 0) >= 1) return true;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return false;
    })();
    let approval: ReturnType<SubmissionCommitService['approve']> | undefined;
    try {
      if (blocked) {
        approval = commit.approve(SEED_IDS.submissions.consolidated, parentActor, parentAuthorization);
      }
    } finally {
      releaseChildLock();
    }
    await childLock;
    await revision;
    expect(blocked).toBe(true);
    if (!approval) throw new Error('D65 approval race was not started after the revision claim blocked.');
    await expect(Promise.race([
      approval,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('D65 approval race timed out.')), 5_000)),
    ])).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
    expect((await repository.getSubmissionSummary(SEED_IDS.submissions.consolidated))?.state).toBe('UNDER_REVIEW');
  }, 60_000);
});
