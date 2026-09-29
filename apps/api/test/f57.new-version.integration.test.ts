import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';
import { cellKey, createCalcEngine } from '@tide/calc-engine';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { DEMO_WORKBOOK, publishDemoWorkbook } from '../src/demo/publish';
import {
  PostgresSubmissionRepository,
  PostgresSubmissionRepositoryFactory,
} from '../src/data/submission.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { SubmissionController } from '../src/submission/submission.controller';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const sheetName = DEMO_WORKBOOK.def!.sheets[0]!.name;

function uuid(value: string) {
  return sql`${value}::uuid`;
}

describe('F57 approved submission revision', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let repository: PostgresSubmissionRepository;
  let commit: SubmissionCommitService;

  function application(entityId: string, roleCode = 'UNIT_APPROVER', userId = 'f57-owner') {
    return new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId, entityId },
          roleCode,
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      createCalcEngine,
    );
  }

  function witnessValues(materialised: Awaited<ReturnType<SubmissionApplicationService['detail']>>['materialised']) {
    return {
      receipts: materialised.inputs.get(cellKey({ sheet: sheetName, row: 6, col: 1 })) ?? null,
      adjustment: materialised.inputs.get(cellKey({ sheet: sheetName, row: 31, col: 1 })) ?? null,
    };
  }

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

  it('creates a tenant-scoped successor with the complete version shape and copied cells', async () => {
    const predecessor = await repository.getSubmissionSummary(SEED_IDS.submissions.unitC);
    if (!predecessor) throw new Error('F57 predecessor fixture was not found.');
    const foreignTenant = '00000000-0000-4000-8000-00000000f572';
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${uuid(foreignTenant)}, 'F57_FOREIGN', 'F57_FOREIGN')
    `.execute(testDatabase.database);
    // The predecessor is the seeded APPROVED submission, and 0027 refuses a
    // cell write to anything but a DRAFT or RETURNED form. The unit typed
    // these before approval, so the fixture steps the state back to say so and
    // restores it — what is under test is the *copy* onto the successor.
    await sql`
      UPDATE submission SET state = 'DRAFT'
       WHERE submission_id = ${uuid(predecessor.submissionId)}
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type,
        updated_by, updated_at, reason
      ) VALUES
        (${uuid(predecessor.submissionId)}, ${sheetName}, 'B7', ${uuid(SEED_IDS.tenant)},
         '250000000', 'NUMBER', 'f57-input-owner', TIMESTAMPTZ '2026-01-30 08:00:00+00', NULL),
        (${uuid(predecessor.submissionId)}, ${sheetName}, 'B32', ${uuid(SEED_IDS.tenant)},
         '600000000', 'NUMBER', 'f57-adjustment-owner', TIMESTAMPTZ '2026-01-30 08:01:00+00',
         'F57 adjustment fixture reason.')
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission SET state = 'APPROVED'
       WHERE submission_id = ${uuid(predecessor.submissionId)}
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type,
        updated_by, updated_at, reason
      ) VALUES (
        ${uuid(predecessor.submissionId)}, ${sheetName}, 'C7', ${uuid(foreignTenant)},
        '999999999', 'NUMBER', 'f57-foreign-owner', TIMESTAMPTZ '2026-01-30 08:02:00+00',
        'F57 foreign tenant decoy.')
    `.execute(testDatabase.database);

    const result = await commit.revise(
      predecessor.submissionId,
      { userId: 'f57-parent-reviser', entityId: SEED_IDS.parent },
      { roleCode: 'PARENT_APPROVER' },
      'F57 correction reason.',
    );

    expect(result.event).toMatchObject({
      submissionId: result.submissionId,
      fromState: 'APPROVED',
      toState: 'DRAFT',
      comment: 'F57 correction reason.',
    });
    await expect(commit.revise(
      predecessor.submissionId,
      { userId: 'f57-parent-reviser', entityId: SEED_IDS.parent },
      { roleCode: 'PARENT_APPROVER' },
      'F57 second revision must conflict.',
    )).rejects.toMatchObject({ code: 'CONFLICT' });
    const rows = await sql<{
      submission_id: string;
      tenant_id: string;
      tv_id: string;
      entity_id: string;
      period_id: string;
      scenario_id: string;
      state: string;
      locked_by: string | null;
      lock_expires_at: Date | null;
      due_at: Date | null;
      submitted_at: Date | null;
      snapshot_id: string | null;
      kind: string;
      version_no: number;
      supersedes_id: string | null;
      is_current: boolean;
      hv_id: string | null;
      created_at: Date;
    }>`
      SELECT submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
             state, locked_by, lock_expires_at, due_at, submitted_at, snapshot_id,
             kind, version_no, supersedes_id, is_current, hv_id, created_at
        FROM submission
       WHERE submission_id IN (${uuid(predecessor.submissionId)}, ${uuid(result.submissionId)})
       ORDER BY version_no
    `.execute(testDatabase.database);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0]).toMatchObject({
      submission_id: predecessor.submissionId,
      state: 'APPROVED',
      is_current: false,
      version_no: 1,
    });
    expect(rows.rows[1]).toMatchObject({
      submission_id: result.submissionId,
      tenant_id: predecessor.tenantId,
      tv_id: predecessor.tvId,
      entity_id: predecessor.entityId,
      period_id: predecessor.periodId,
      scenario_id: predecessor.scenarioId,
      state: 'DRAFT',
      locked_by: null,
      lock_expires_at: null,
      submitted_at: null,
      snapshot_id: null,
      kind: predecessor.kind,
      version_no: 2,
      supersedes_id: predecessor.submissionId,
      is_current: true,
      hv_id: null,
    });
    expect(rows.rows[1]?.due_at?.toISOString()).toBe(rows.rows[0]?.due_at?.toISOString());
    expect(rows.rows[1]?.created_at.getTime()).toBeGreaterThan(rows.rows[0]?.created_at.getTime() ?? 0);

    const cells = await sql<{
      cell_ref: string;
      raw_value: string | null;
      updated_by: string;
      updated_at: Date;
      reason: string | null;
    }>`
      SELECT cell_ref, raw_value, updated_by, updated_at, reason
        FROM submission_cell_value
       WHERE submission_id = ${uuid(result.submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
       ORDER BY cell_ref
    `.execute(testDatabase.database);
    expect(cells.rows).toEqual([
      {
        cell_ref: 'B32',
        raw_value: '600000000',
        updated_by: 'f57-adjustment-owner',
        updated_at: new Date('2026-01-30T08:01:00.000Z'),
        reason: 'F57 adjustment fixture reason.',
      },
      {
        cell_ref: 'B7',
        raw_value: '250000000',
        updated_by: 'f57-input-owner',
        updated_at: new Date('2026-01-30T08:00:00.000Z'),
        reason: null,
      },
    ]);
    const copiedForeignDecoy = await sql<{ raw_value: string }>`
      SELECT raw_value
        FROM submission_cell_value
       WHERE submission_id = ${uuid(result.submissionId)}
         AND cell_ref = 'C7'
    `.execute(testDatabase.database);
    expect(copiedForeignDecoy.rows).toEqual([]);

    const ownerApplication = application(predecessor.entityId, 'UNIT_APPROVER', 'f57-api-owner');
    const ownerController = new SubmissionController(
      ownerApplication,
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'f57-api-owner', entityId: predecessor.entityId },
          roleCode: 'UNIT_APPROVER',
        },
      }),
    );
    await expect(ownerController.detail(predecessor.submissionId)).resolves.toMatchObject({
      submission: { isCurrent: false, state: 'APPROVED' },
      legalNextStates: [],
    });
    const routeError = await ownerController.revise(predecessor.submissionId, {
      submissionId: predecessor.submissionId,
      comment: 'F57 superseded route refusal.',
    }).catch((error: unknown) => error);
    expect(routeError).toBeInstanceOf(HttpException);
    expect((routeError as HttpException).getStatus()).toBe(403);
  }, 60_000);

  it('refuses an empty revision reason as a domain error before claiming the row', async () => {
    await expect(commit.revise(
      SEED_IDS.submissions.unitC,
      { userId: 'f57-empty-reason', entityId: SEED_IDS.parent },
      { roleCode: 'PARENT_APPROVER' },
      '   ',
    )).rejects.toMatchObject({ code: 'COMMENT_REQUIRED' });
    await expect(repository.getSubmissionSummary(SEED_IDS.submissions.unitC)).resolves.toMatchObject({
      state: 'APPROVED',
      isCurrent: true,
    });
  }, 60_000);

  it('measures the real detail assembly before, during, and after a revision', async () => {
    const issued = await new PostgresIssuanceRepository(testDatabase.database).issue({
      tenantId: SEED_IDS.tenant,
      tvId: SEED_IDS.templateVersion,
      periodId: SEED_IDS.months[2],
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      actor: 'f57-real-issuer',
      now: new Date(),
    });
    const issuedUnit = issued.issued.find((row) => (
      row.entityId === SEED_IDS.unitC && row.kind === 'UNIT'
    ));
    if (!issuedUnit) throw new Error('F57 real assembly submission was not issued.');
    const realSubmission = issuedUnit.submissionId;
    const setupOwner = application(SEED_IDS.unitC, 'UNIT_APPROVER', 'f57-assembly-setup');
    await setupOwner.patch({
      submissionId: realSubmission,
      cells: [
        { sheetName, cellRef: 'B7', rawValue: '250000000', valueType: 'NUMBER' },
        {
          sheetName,
          cellRef: 'B32',
          rawValue: '600000000',
          valueType: 'NUMBER',
          reason: 'F57 original adjustment reason.',
        },
      ],
    });
    await setupOwner.submit({
      submissionId: realSubmission,
      idempotencyKey: '00000000-0000-4000-8000-00000000f573',
      comment: 'F57 initial real assembly submit.',
    });
    await setupOwner.transition({ submissionId: realSubmission, target: 'UNDER_REVIEW' });
    await setupOwner.approve({ submissionId: realSubmission });

    const predecessor = await repository.getSubmissionSummary(realSubmission);
    if (!predecessor) throw new Error('F57 detail predecessor fixture was not found.');

    const owner = application(SEED_IDS.unitC, 'UNIT_APPROVER', 'f57-assembly-owner');
    const before = await owner.detail(predecessor.submissionId);
    const beforeWitnesses = witnessValues(before.materialised);
    const predecessorRowBefore = await sql<{
      state: string;
      is_current: boolean;
      snapshot_id: string | null;
      due_at: Date | null;
    }>`
      SELECT state, is_current, snapshot_id, due_at
        FROM submission
       WHERE submission_id = ${uuid(predecessor.submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
      `.execute(testDatabase.database);
    const predecessorEventsBefore = await repository.getSubmissionEvents(predecessor.submissionId);
    const predecessorApprovalsBefore = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM approval
       WHERE submission_id = ${uuid(predecessor.submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);

    const parent = application(SEED_IDS.parent, 'PARENT_APPROVER', 'f57-assembly-parent');
    const revision = await parent.revise({
      submissionId: predecessor.submissionId,
      comment: 'F57 assembly revision reason.',
    });
    const afterOpen = await parent.detail(predecessor.submissionId);
    expect(witnessValues(afterOpen.materialised)).toEqual(beforeWitnesses);

    const successorId = revision.submission.submissionId;
    const successor = await owner.detail(successorId);
    expect(witnessValues(successor.materialised)).toEqual(beforeWitnesses);
    expect(successor.detail.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sheetName,
        cellRef: 'B7',
        rawValue: '250000000',
        updatedBy: 'f57-assembly-setup',
      }),
      expect.objectContaining({
        sheetName,
        cellRef: 'B32',
        rawValue: '600000000',
        updatedBy: 'f57-assembly-setup',
      }),
    ]));

    await owner.patch({
      submissionId: successorId,
      cells: [{ sheetName, cellRef: 'B7', rawValue: '777000000', valueType: 'NUMBER' }],
    });
    await owner.submit({
      submissionId: successorId,
      idempotencyKey: '00000000-0000-4000-8000-00000000f571',
      comment: 'F57 successor submit reason.',
    });
    await owner.transition({ submissionId: successorId, target: 'UNDER_REVIEW' });
    await owner.approve({ submissionId: successorId });

    const predecessorAfter = await owner.detail(predecessor.submissionId);
    const successorAfter = await owner.detail(successorId);
    expect(witnessValues(predecessorAfter.materialised)).toEqual(beforeWitnesses);
    expect(witnessValues(successorAfter.materialised)).toEqual({
      receipts: 777000000,
      adjustment: 600000000,
    });
    expect(successorAfter.detail.summary.state).toBe('APPROVED');
    expect(successorAfter.detail.summary.isCurrent).toBe(true);
    expect(predecessorAfter.detail.summary.state).toBe('APPROVED');
    expect(predecessorAfter.detail.summary.isCurrent).toBe(false);
    expect(predecessorAfter.detail.snapshot?.snapshotId).toBe(predecessorRowBefore.rows[0]?.snapshot_id);
    expect(await repository.getSubmissionEvents(predecessor.submissionId)).toEqual(predecessorEventsBefore);
    const predecessorApprovalsAfter = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM approval
       WHERE submission_id = ${uuid(predecessor.submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    expect(predecessorApprovalsAfter.rows[0]?.count).toBe(predecessorApprovalsBefore.rows[0]?.count);
    expect(predecessorAfter.detail.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({ cellRef: 'B7', rawValue: '250000000', updatedBy: 'f57-assembly-setup' }),
      expect.objectContaining({ cellRef: 'B32', rawValue: '600000000', updatedBy: 'f57-assembly-setup' }),
    ]));
    expect(successorAfter.detail.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({ cellRef: 'B7', rawValue: '777000000', updatedBy: 'f57-assembly-owner' }),
      expect.objectContaining({ cellRef: 'B32', rawValue: '600000000', updatedBy: 'f57-assembly-setup' }),
    ]));
    expect(successorAfter.detail.overlay.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({ cellRef: 'B7', rawValue: '777000000', reason: null }),
    ]));
    expect(successorAfter.detail.summary.createdAt.getTime()).toBeGreaterThan(predecessor.createdAt.getTime());
    expect(successorAfter.detail.summary.dueAt?.getTime()).toBe(predecessorRowBefore.rows[0]?.due_at?.getTime());
  }, 120_000);

  it('allows a parent to open a unit revision while keeping the successor unit-owned', async () => {
    const parent = application(SEED_IDS.parent, 'PARENT_APPROVER', 'f57-parent-reviewer');
    await expect(parent.detail(SEED_IDS.submissions.unitC)).resolves.toBeDefined();
    const result = await parent.revise({
      submissionId: SEED_IDS.submissions.unitC,
      comment: 'F58 parent revision keeps the unit as owner.',
    });
    expect(result.submission).toMatchObject({
      entityId: SEED_IDS.unitC,
      state: 'DRAFT',
      versionNo: 2,
      supersedesId: SEED_IDS.submissions.unitC,
      isCurrent: true,
    });
    await expect(repository.getSubmissionSummary(SEED_IDS.submissions.unitC)).resolves.toMatchObject({
      state: 'APPROVED',
      isCurrent: false,
    });
  }, 60_000);

  it('preserves a consolidated hierarchy pin, starts v2 without pins, and refreshes the old tree', async () => {
    const snapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.submissions.consolidated)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-01-31 08:00:00+00',
        '{"today":"2026-01-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);

    const decoyHierarchy = randomUUID();
    const decoyEntity = randomUUID();
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${uuid(decoyHierarchy)}, ${uuid(SEED_IDS.tenant)}, 'F57_ACTIVE_DECOY', 'ACTIVE', DATE '2026-08-25')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${uuid(decoyEntity)}, ${uuid(SEED_IDS.tenant)}, 'F57_DECOY_ENTITY', 'F57_DECOY_ENTITY', 'MEMBER_UNIT', DATE '2026-08-25')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)
      VALUES (${uuid(decoyHierarchy)}, ${uuid(decoyEntity)}, ${uuid(SEED_IDS.parent)}, ${uuid(SEED_IDS.tenant)}, 100, 'FULL')
    `.execute(testDatabase.database);

    const parent = application(SEED_IDS.parent, 'PARENT_APPROVER', 'f57-consolidated-owner');
    const revision = await parent.revise({
      submissionId: SEED_IDS.submissions.consolidated,
      comment: 'F57 consolidated correction reason.',
    });
    const successorId = revision.submission.submissionId;
    const shape = await sql<{ submission_id: string; hv_id: string | null; state: string }>`
      SELECT submission_id, hv_id, state
        FROM submission
       WHERE submission_id IN (${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(successorId)})
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
       ORDER BY version_no
    `.execute(testDatabase.database);
    expect(shape.rows).toEqual([
      { submission_id: SEED_IDS.submissions.consolidated, hv_id: SEED_IDS.hierarchy, state: 'APPROVED' },
      { submission_id: successorId, hv_id: SEED_IDS.hierarchy, state: 'DRAFT' },
    ]);

    const beforeRefresh = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(successorId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    expect(beforeRefresh.rows[0]?.count).toBe(0);

    const refresh = await parent.refreshConsolidationInputs(successorId);
    expect(refresh.consolidation).toMatchObject({
      submissionId: successorId,
      hierarchyVersionId: SEED_IDS.hierarchy,
    });
    expect(refresh.consolidation.included.map((child) => child.entityId)).toContain(SEED_IDS.unitC);
    expect(refresh.consolidation.included.map((child) => child.entityId)).not.toContain(decoyEntity);
    const pins = await sql<{ consolidated_submission_id: string; child_submission_id: string }>`
      SELECT consolidated_submission_id, child_submission_id
        FROM consolidation_input
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND consolidated_submission_id IN (${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(successorId)})
       ORDER BY consolidated_submission_id, child_submission_id
    `.execute(testDatabase.database);
    expect(pins.rows).toEqual([
      { consolidated_submission_id: SEED_IDS.submissions.consolidated, child_submission_id: SEED_IDS.submissions.unitC },
      { consolidated_submission_id: successorId, child_submission_id: SEED_IDS.submissions.unitC },
    ]);
  }, 60_000);

  it('serializes two product revisions on the predecessor row lock', async () => {
    const predecessor = SEED_IDS.submissions.unitC;
    let releaseLock!: () => void;
    let lockAcquired!: () => void;
    const lockReleased = new Promise<void>((resolve) => { releaseLock = resolve; });
    const rowLockAcquired = new Promise<void>((resolve) => { lockAcquired = resolve; });
    const holder = testDatabase.database.transaction().execute(async (transaction) => {
      await sql`
        SELECT submission_id
          FROM submission
         WHERE submission_id = ${uuid(predecessor)}
           AND tenant_id = ${uuid(SEED_IDS.tenant)}
         FOR UPDATE
      `.execute(transaction);
      lockAcquired();
      await lockReleased;
    });
    await rowLockAcquired;

    const first = application(SEED_IDS.parent, 'PARENT_APPROVER', 'f57-race-one').revise({
      submissionId: predecessor,
      comment: 'F57 first concurrent revision.',
    });
    const second = application(SEED_IDS.parent, 'PARENT_APPROVER', 'f57-race-two').revise({
      submissionId: predecessor,
      comment: 'F57 second concurrent revision.',
    });

    async function blockedClaims(): Promise<number> {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const result = await sql<{ count: number }>`
          SELECT COUNT(*)::int AS count
            FROM pg_stat_activity
           WHERE wait_event_type = 'Lock'
             AND state = 'active'
             AND query ILIKE '%UPDATE submission%'
        `.execute(testDatabase.database);
        if ((result.rows[0]?.count ?? 0) >= 2) return result.rows[0]!.count;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return 0;
    }

    let blockedClaimCount = 0;
    try {
      blockedClaimCount = await blockedClaims();
    } finally {
      releaseLock();
    }

    await holder;
    const outcomes = await Promise.allSettled([first, second]);
    expect(blockedClaimCount).toBeGreaterThanOrEqual(2);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(rejected).toMatchObject({ reason: { code: 'CONFLICT' } });
    const current = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM submission
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND tv_id = ${uuid((await repository.getSubmissionSummary(predecessor))!.tvId)}
         AND entity_id = ${uuid(SEED_IDS.unitC)}
         AND period_id = ${uuid(SEED_IDS.months[0])}
         AND scenario_id = ${uuid(SEED_IDS.scenarioPlan)}
         AND kind = 'UNIT'
         AND is_current = TRUE
    `.execute(testDatabase.database);
    expect(current.rows[0]?.count).toBe(1);
  }, 60_000);

  it('lets re-issuance skip the live successor without resurrecting the predecessor or creating v3', async () => {
    const revision = await commit.revise(
      SEED_IDS.submissions.unitC,
      { userId: 'f57-reissue-parent', entityId: SEED_IDS.parent },
      { roleCode: 'PARENT_APPROVER' },
      'F57 reissue revision reason.',
    );
    const before = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
        FROM submission
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND entity_id = ${uuid(SEED_IDS.unitC)}
         AND period_id = ${uuid(SEED_IDS.months[0])}
         AND kind = 'UNIT'
    `.execute(testDatabase.database);
    const result = await new PostgresIssuanceRepository(testDatabase.database).issue({
      tenantId: SEED_IDS.tenant,
      tvId: SEED_IDS.templateVersion,
      periodId: SEED_IDS.months[0],
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      actor: 'f57-period-reissuer',
      now: new Date(),
    });
    expect(result.skipped).toEqual(expect.arrayContaining([
      { entityId: SEED_IDS.unitC, kind: 'UNIT', reason: 'ALREADY_ISSUED' },
    ]));
    const after = await sql<{ count: number; current_count: number; max_version: number }>`
      SELECT COUNT(*)::int AS count,
             COUNT(*) FILTER (WHERE is_current)::int AS current_count,
             MAX(version_no)::int AS max_version
        FROM submission
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND entity_id = ${uuid(SEED_IDS.unitC)}
         AND period_id = ${uuid(SEED_IDS.months[0])}
         AND kind = 'UNIT'
    `.execute(testDatabase.database);
    expect(after.rows[0]).toEqual({ count: before.rows[0]!.count, current_count: 1, max_version: 2 });
    expect(revision.submissionId).not.toBe(SEED_IDS.submissions.unitC);
  }, 60_000);
});
