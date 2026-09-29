import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { BindingService } from '../src/binding/binding.service';
import { publishDemoWorkbook } from '../src/demo/publish';
import { loadDemoOpeningBalances } from '../src/demo/opening-balances';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import {
  PostgresSubmissionRepository,
  PostgresSubmissionRepositoryFactory,
} from '../src/data/submission.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

function uuid(value: string) {
  return sql`${value}::uuid`;
}

describe('consolidation inputs', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  function application(database = testDatabase.database, entityId: string = SEED_IDS.parent) {
    return new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'consolidation-parent', entityId },
          roleCode: 'TEST',
        },
      }),
      new PostgresSubmissionRepositoryFactory(database),
      fileStore,
      () => { throw new Error('The consolidation detail path must not load the calc engine.'); },
    );
  }

  it('rebuilds from the parent hierarchy, includes approved children, and lists the rest as missing', async () => {
    const newerHierarchy = randomUUID();
    await sql`
      INSERT INTO hierarchy_version (hv_id, tenant_id, code, status, valid_from)
      VALUES (${uuid(newerHierarchy)}, ${uuid(SEED_IDS.tenant)}, 'TEST_ACTIVE_AFTER_PIN', 'ACTIVE', DATE '2026-02-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity_edge (hv_id, child_entity_id, parent_entity_id, tenant_id, ownership_pct, method)
      VALUES (${uuid(newerHierarchy)}, ${uuid(SEED_IDS.unitA)}, ${uuid(SEED_IDS.parent)}, ${uuid(SEED_IDS.tenant)}, 100, 'FULL')
    `.execute(testDatabase.database);

    // A stale row is deliberately present before the refresh. The operation
    // must rebuild the set, not append the approved child to it.
    await sql`
      INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id)
      VALUES (${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(SEED_IDS.submissions.unitA)}, ${uuid(SEED_IDS.tenant)})
    `.execute(testDatabase.database);

    const result = await application().refreshConsolidationInputs(SEED_IDS.submissions.consolidated);
    expect(result.consolidation).toMatchObject({
      submissionId: SEED_IDS.submissions.consolidated,
      entityId: SEED_IDS.parent,
      hierarchyVersionId: SEED_IDS.hierarchy,
      state: 'DRAFT',
      canRefresh: true,
      stale: false,
    });
    expect(result.consolidation.included).toEqual([expect.objectContaining({
      childSubmissionId: SEED_IDS.submissions.unitC,
      entityId: SEED_IDS.unitC,
      entityCode: 'UNIT_C',
      versionNo: 1,
      state: 'APPROVED',
      isCurrent: true,
      stale: false,
    })]);
    expect(result.consolidation.missing).toEqual([
      expect.objectContaining({
        entityId: SEED_IDS.unitA,
        entityCode: 'UNIT_A',
        currentSubmissionId: SEED_IDS.submissions.unitA,
        currentState: 'DRAFT',
        currentVersionNo: 1,
      }),
      expect.objectContaining({
        entityId: SEED_IDS.unitB,
        entityCode: 'UNIT_B',
        currentSubmissionId: SEED_IDS.submissions.unitB,
        currentState: 'RETURNED',
        currentVersionNo: 1,
      }),
    ]);

    const persisted = await sql<{ child_submission_id: string }>`
      SELECT child_submission_id
        FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
       ORDER BY child_submission_id
    `.execute(testDatabase.database);
    expect(persisted.rows.map((row) => row.child_submission_id)).toEqual([SEED_IDS.submissions.unitC]);
  });

  it('keeps the pinned figure after a child version supersedes it and reports stale state', async () => {
    const childV2 = randomUUID();
    await sql`
      UPDATE submission
         SET is_current = FALSE
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitC)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
        due_at, created_at, kind, version_no, supersedes_id, is_current
      ) VALUES (
        ${uuid(childV2)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.templateVersion)},
        ${uuid(SEED_IDS.unitC)}, ${uuid(SEED_IDS.months[0])}, ${uuid(SEED_IDS.scenarioPlan)},
        'DRAFT', TIMESTAMPTZ '2026-02-10 08:00:00+00', TIMESTAMPTZ '2026-02-06 08:00:00+00',
        'UNIT', 2, ${uuid(SEED_IDS.submissions.unitC)}, TRUE
      )
    `.execute(testDatabase.database);

    const repository = new PostgresSubmissionRepositoryFactory(testDatabase.database)
      .forTenant(SEED_IDS.tenant);
    const state = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(state?.stale).toBe(true);
    expect(state?.included).toEqual([expect.objectContaining({
      childSubmissionId: SEED_IDS.submissions.unitC,
      versionNo: 1,
      isCurrent: false,
      stale: true,
    })]);
    expect(state?.missing.map((child) => child.entityCode)).toEqual(['UNIT_A', 'UNIT_B', 'UNIT_C']);

    const detail = await application().detail(SEED_IDS.submissions.consolidated);
    expect(detail.detail.consolidation?.stale).toBe(true);
    expect(detail.materialised.inputs.get('Dòng tiền!34:1')).toBe(425000000);
  });

  it('keeps the approved consolidation input set immutable and adds only one detail query', async () => {
    const parentSnapshot = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(parentSnapshot)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.submissions.consolidated)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-01-31 08:00:00+00',
        '{"today":"2026-01-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(parentSnapshot)}
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);

    const repository = new PostgresSubmissionRepositoryFactory(testDatabase.database)
      .forTenant(SEED_IDS.tenant);
    const before = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    await expect(application().refreshConsolidationInputs(SEED_IDS.submissions.consolidated))
      .rejects.toMatchObject({
        code: 'ILLEGAL_TRANSITION',
        message: 'Approved consolidation inputs are immutable.',
      });
    const after = await repository.getConsolidationState(SEED_IDS.submissions.consolidated);
    expect(after).toEqual(before);
    expect(after?.canRefresh).toBe(false);

    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const detail = await application(testDatabase.database.withPlugin(counter)).detail(
      SEED_IDS.submissions.consolidated,
    );
    expect(detail.detail.consolidation?.state).toBe('APPROVED');
    expect(queries).toBe(7);
  });

  it('does not let a different entity refresh the parent submission', async () => {
    await expect(application(testDatabase.database, SEED_IDS.unitA)
      .refreshConsolidationInputs(SEED_IDS.submissions.consolidated))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
  });
});

describe('consolidated approval', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('recalculates pinned children and approves without inventing parent facts', async () => {
    const parentSnapshot = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(parentSnapshot)}, ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.submissions.consolidated)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-01-31 08:00:00+00',
        '{"today":"2026-01-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'UNDER_REVIEW', snapshot_id = ${uuid(parentSnapshot)}
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(parentSnapshot)}
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND submission_id IN (${uuid(SEED_IDS.submissions.unitA)}, ${uuid(SEED_IDS.submissions.unitB)})
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id)
      VALUES
        (${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(SEED_IDS.submissions.unitA)}, ${uuid(SEED_IDS.tenant)}),
        (${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(SEED_IDS.submissions.unitB)}, ${uuid(SEED_IDS.tenant)})
    `.execute(testDatabase.database);

    const repository = new PostgresSubmissionRepositoryFactory(testDatabase.database)
      .forTenant(SEED_IDS.tenant);
    const result = await new SubmissionCommitService(
      repository,
      fileStore,
      createCalcEngine,
    ).approve(SEED_IDS.submissions.consolidated, {
      userId: 'consolidation-approver',
      entityId: SEED_IDS.parent,
    }, { roleCode: 'PARENT_APPROVER' });

    expect(result.factsWritten).toBe(0);
    expect(result.event).not.toBeNull();
    expect(result.event!.toState).toBe('APPROVED');
    const summary = await repository.getSubmissionSummary(SEED_IDS.submissions.consolidated);
    expect(summary?.state).toBe('APPROVED');
  });
});

describe('partial input consolidation', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    await loadDemoOpeningBalances(testDatabase.database, { demonstrationPeriodCode: '2026-12' });
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('shows a partial preview but refuses to submit until every child is approved and pinned', async () => {
    const periodId = SEED_IDS.months[2];
    const issuance = await new PostgresIssuanceRepository(testDatabase.database).issue({
      tvId: SEED_IDS.templateVersion,
      periodId,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      tenantId: SEED_IDS.tenant,
      actor: 'partial-consolidation-issuer',
      now: new Date(),
    });
    const child = issuance.issued.find((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT');
    const consolidated = issuance.issued.find((row) => row.entityId === SEED_IDS.parent && row.kind === 'CONSOLIDATED');
    expect(child).toBeDefined();
    expect(consolidated).toBeDefined();
    if (!child || !consolidated) return;

    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    const actor = { userId: 'partial-consolidation-unit-a', entityId: SEED_IDS.unitA } as const;
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: child.submissionId,
      actor,
      cells: [
        { sheetName: 'Dòng tiền', cellRef: 'B7', rawValue: '123000000', valueType: 'NUMBER', reason: null },
        { sheetName: 'Dòng tiền', cellRef: 'B32', rawValue: '0', valueType: 'NUMBER', reason: 'Partial child input fixture.' },
      ],
    }));

    const commit = new SubmissionCommitService(repository, fileStore, createCalcEngine);
    await commit.submit(
      child.submissionId,
      actor,
      'Partial child input fixture is below the configured cash buffer.',
    );
    await commit.transition(child.submissionId, actor, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await commit.approve(child.submissionId, actor, { roleCode: 'UNIT_APPROVER' });

    const { rows: childInputs } = await sql<{ component_key: string; value_num: string }>`
      SELECT component_key, value_num::text
        FROM fact_value
       WHERE submission_id = ${uuid(child.submissionId)}
         AND source_type = 'INPUT'
       ORDER BY component_key
    `.execute(testDatabase.database);
    expect(childInputs).toEqual([{ component_key: 'receipts', value_num: '123000000.000000000' }]);

    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: consolidated.submissionId,
      actor: { userId: 'partial-consolidation-parent', entityId: SEED_IDS.parent },
    }));
    const parentActor = { userId: 'partial-consolidation-parent', entityId: SEED_IDS.parent } as const;
    const state = await repository.getConsolidationState(consolidated.submissionId);
    expect(state).toMatchObject({
      readiness: 'WAITING_FOR_UNIT_APPROVALS',
      eligibleCount: 3,
      approvedCount: 1,
      pinnedCount: 1,
    });
    await expect(commit.submit(
      consolidated.submissionId,
      parentActor,
      'Partial consolidation fixture is below the configured cash buffer.',
    )).rejects.toMatchObject({ code: 'CONSOLIDATION_NOT_READY' });
    expect((await repository.getSubmissionSummary(consolidated.submissionId))?.state).toBe('DRAFT');
  }, 120_000);
});
