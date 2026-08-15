import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { RequestContextProvider } from '../src/http/request-context';
import {
  SubmissionApplicationService,
} from '../src/submission/application.service';
import { DraftPatchError } from '../src/submission/draft.errors';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const OTHER_TENANT = '00000000-0000-4000-8000-00000000e901';
const CROSS_TENANT_EVENT = '00000000-0000-4000-8000-00000000e902';
const ORDERED_EVENT_LOW = '00000000-0000-4000-8000-00000000e903';
const ORDERED_EVENT_HIGH = '00000000-0000-4000-8000-00000000e904';
const OTHER_ENTITY = '00000000-0000-4000-8000-00000000e905';
const LIST_TEMPLATE_ID = '00000000-0000-4000-8000-00000000e906';
const LIST_TEMPLATE_VERSION_ID = '00000000-0000-4000-8000-00000000e907';
const LIST_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e908';
const APPROVED_UNIT_A_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e909';
const APPROVED_UNIT_A_SNAPSHOT_ID = '00000000-0000-4000-8000-00000000e90a';
const APPROVED_UNIT_B_SUBMISSION_ID = '00000000-0000-4000-8000-00000000e90b';
const APPROVED_UNIT_B_SNAPSHOT_ID = '00000000-0000-4000-8000-00000000e90c';
const APPROVED_UNIT_A_APPROVAL_ID = '00000000-0000-4000-8000-00000000e90d';
const APPROVED_UNIT_B_APPROVAL_ID = '00000000-0000-4000-8000-00000000e90e';
const RETURNED_UNIT_B_APPROVAL_ID = '00000000-0000-4000-8000-00000000e90f';

describe('submission detail query budget', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${sql.raw(`'${OTHER_TENANT}'::uuid`)}, 'OTHER', 'Other Tenant')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (
        ${sql.raw(`'${OTHER_ENTITY}'::uuid`)},
        ${sql.raw(`'${OTHER_TENANT}'::uuid`)},
        'UNIT_A', 'Foreign Unit A', 'MEMBER_UNIT', DATE '2026-01-01'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment, at
      ) VALUES (
        ${sql.raw(`'${CROSS_TENANT_EVENT}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.submissions.unitB}'::uuid`)},
        ${sql.raw(`'${OTHER_TENANT}'::uuid`)},
        'SUBMITTED', 'UNDER_REVIEW', 'other-tenant-user', 'Must not leak.',
        TIMESTAMPTZ '2026-01-23 08:00:00+00'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment, at
      ) VALUES
        (
          ${sql.raw(`'${ORDERED_EVENT_HIGH}'::uuid`)},
          ${sql.raw(`'${SEED_IDS.submissions.unitA}'::uuid`)},
          ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
          'DRAFT', 'SUBMITTED', 'ordered-user-high', NULL,
          TIMESTAMPTZ '2026-01-24 08:00:00+00'
        ),
        (
          ${sql.raw(`'${ORDERED_EVENT_LOW}'::uuid`)},
          ${sql.raw(`'${SEED_IDS.submissions.unitA}'::uuid`)},
          ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
          'SUBMITTED', 'UNDER_REVIEW', 'ordered-user-low', NULL,
          TIMESTAMPTZ '2026-01-24 08:00:00+00'
        )
    `.execute(testDatabase.database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('keeps GET detail at one detail query, one latest-event query, and four materialise batches', async () => {
    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const countedDatabase = testDatabase.database.withPlugin(counter);
    const application = new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'detail-reader', entityId: SEED_IDS.unitA },
          roleCode: 'TEST',
        },
      }),
      new PostgresSubmissionRepositoryFactory(countedDatabase),
      fileStore,
      () => { throw new Error('The detail path must not load the calc engine.'); },
    );

    const result = await application.detail(SEED_IDS.submissions.unitA);
    expect(result.detail.summary.submissionId).toBe(SEED_IDS.submissions.unitA);
    expect(result.materialised.def.sheets[0]?.name).toBe('Dòng tiền');
    expect(result.materialised.adjustments).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheetName: 'Dòng tiền', cellRef: 'B32' }),
    ]));
    expect(queries).toBe(6);
  });

  it('reads the latest event and orders history by timestamp and event id within the tenant', async () => {
    const repository = new PostgresSubmissionRepositoryFactory(testDatabase.database)
      .forTenant(SEED_IDS.tenant);

    const returned = await repository.getSubmissionDetail(SEED_IDS.submissions.unitB);
    expect(returned?.latestEvent).toMatchObject({
      fromState: 'UNDER_REVIEW',
      toState: 'RETURNED',
      actor: 'seed-approver',
      comment: 'Unverified coefficient needs confirmation before resubmission.',
    });

    const ordered = await repository.getSubmissionEvents(SEED_IDS.submissions.unitA);
    expect(ordered.map((event) => event.eventId)).toEqual([
      SEED_IDS.issuanceEvents[0],
      ORDERED_EVENT_LOW,
      ORDERED_EVENT_HIGH,
    ]);

    const unitBEvents = await repository.getSubmissionEvents(SEED_IDS.submissions.unitB);
    expect(unitBEvents.map((event) => event.eventId)).toEqual([
      SEED_IDS.issuanceEvents[1],
      SEED_IDS.events[0],
    ]);
    expect(unitBEvents[1]?.comment).toBe('Unverified coefficient needs confirmation before resubmission.');
  });

  it('reads the submission-owned unit and period metadata with tenant-scoped joins', async () => {
    const repositoryFactory = new PostgresSubmissionRepositoryFactory(testDatabase.database);
    const repository = repositoryFactory.forTenant(SEED_IDS.tenant);

    await expect(repository.getSubmissionSummary(SEED_IDS.submissions.unitA)).resolves.toMatchObject({
      entityId: SEED_IDS.unitA,
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      periodId: SEED_IDS.months[0],
      periodCode: '2026-01',
    });
    await expect(repository.getSubmissionSummary(SEED_IDS.submissions.unitB)).resolves.toMatchObject({
      entityId: SEED_IDS.unitB,
      entityCode: 'UNIT_B',
      entityName: 'Đơn vị B',
      periodCode: '2026-01',
    });

    // The other tenant deliberately has the same code as UNIT_A. The lookup
    // must follow the submission's own tenant/entity pair, never a first or
    // global entity row.
    await expect(repository.getSubmissionDetail(SEED_IDS.submissions.unitA)).resolves.toMatchObject({
      summary: { entityCode: 'UNIT_A', entityName: 'Đơn vị A' },
    });
    await expect(repositoryFactory.forTenant(OTHER_TENANT).getSubmissionDetail(SEED_IDS.submissions.unitA))
      .resolves.toBeUndefined();
  });

  it('keeps two template submissions distinguishable in the list response', async () => {
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${sql.raw(`'${LIST_TEMPLATE_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, 'LIST_FIXTURE', 'Biểu mẫu kiểm tra')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version (tv_id, template_id, tenant_id, version_no, status)
      VALUES (
        ${sql.raw(`'${LIST_TEMPLATE_VERSION_ID}'::uuid`)},
        ${sql.raw(`'${LIST_TEMPLATE_ID}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        1, 'DRAFT'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
        due_at, created_at, kind, version_no, is_current
      ) VALUES (
        ${sql.raw(`'${LIST_SUBMISSION_ID}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${LIST_TEMPLATE_VERSION_ID}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.months[2]}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        'DRAFT', TIMESTAMPTZ '2026-03-09 08:00:00+00', TIMESTAMPTZ '2026-03-02 08:00:00+00',
        'UNIT', 1, TRUE
      )
    `.execute(testDatabase.database);

    try {
      const result = await new PostgresSubmissionRepositoryFactory(testDatabase.database)
        .forTenant(SEED_IDS.tenant)
        .listSubmissions({ page: 1, pageSize: 50, entityId: SEED_IDS.unitA });
      expect(result.items.map(({ templateCode, templateName }) => ({ templateCode, templateName })))
        .toEqual(expect.arrayContaining([
          { templateCode: 'CASHFLOW_DEMO', templateName: 'Dòng tiền Demo' },
          { templateCode: 'LIST_FIXTURE', templateName: 'Biểu mẫu kiểm tra' },
        ]));
    } finally {
      await sql`DELETE FROM submission WHERE submission_id = ${sql.raw(`'${LIST_SUBMISSION_ID}'::uuid`)}`.execute(testDatabase.database);
      await sql`DELETE FROM template_version WHERE tv_id = ${sql.raw(`'${LIST_TEMPLATE_VERSION_ID}'::uuid`)}`.execute(testDatabase.database);
      await sql`DELETE FROM template WHERE template_id = ${sql.raw(`'${LIST_TEMPLATE_ID}'::uuid`)}`.execute(testDatabase.database);
    }
  });

  it('materialises the seeded monthly values from DAY-grain facts', async () => {
    const application = new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'approved-reader', entityId: SEED_IDS.parent },
          roleCode: 'PARENT_APPROVER',
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      () => { throw new Error('The detail path must not load the calc engine.'); },
    );

    const result = await application.detail(SEED_IDS.submissions.unitC);
    expect(result.detail.latestApproval).toMatchObject({
      actor: 'seed-approver',
      decision: 'APPROVED',
      at: new Date('2026-01-31T08:00:00.000Z'),
    });
    expect(result.materialised.inputs.get('Dòng tiền!30:1')).toBe(1000000000);
    // B4 is now the previous month's approved closing balance. The seed's
    // 2025-12 fixture is deliberately distinct from every January figure.
    expect(result.materialised.inputs.get('Dòng tiền!3:1')).toBe(2400000000);
    expect(result.materialised.inputs.get('Dòng tiền!31:1')).toBe(600000000);
    // B7 now owns the registered `receipts` component. The separate
    // `receipts-follow-up` component remains visible to an unqualified cell
    // (such as the CHILDREN roll-up), but it is not this unit's receipt input.
    expect(result.materialised.inputs.get('Dòng tiền!6:1')).toBe(250000000);
    expect(result.materialised.def.sheets[0]?.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({
        addr: { sheet: 'Dòng tiền', row: 30, col: 0 },
        value: 'Số dư đầu kỳ · đối chiếu số liệu nguồn',
      }),
      expect.objectContaining({
        addr: { sheet: 'Dòng tiền', row: 32, col: 1 },
        formula: 'IF(B31="","",B31-B4)',
      }),
    ]));

    const consolidated = await application.detail(SEED_IDS.submissions.consolidated);
    // The parent has no SELF facts. Its CHILDREN rows use the child submission
    // pinned in consolidation_input, so the January receipt remains 425m
    // despite the later live correction. The -1 binding reaches December 2025.
    expect(consolidated.materialised.inputs.get('Dòng tiền!34:1')).toBe(425000000);
    expect(consolidated.materialised.inputs.get('Dòng tiền!35:1')).toBe(900000000);

    const february = await application.detail(SEED_IDS.submissions.unitCFebruary);
    // F1 — the seeded January approval has its own CASH_CLOSING fact, so the
    // February carry-forward is visible in the real demo form.
    expect(february.materialised.inputs.get('Dòng tiền!3:1')).toBe(3425000000);
  }, 60_000);

  it('projects approval provenance while keeping a second approved unit unreadable', async () => {
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state,
        snapshot_id, due_at, submitted_at, created_at, kind, version_no, is_current
      ) VALUES
        (${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)}, ${sql.raw(`'${SEED_IDS.unitA}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.months[3]}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
         'DRAFT', NULL,
         TIMESTAMPTZ '2026-04-09 08:00:00+00', TIMESTAMPTZ '2026-04-02 08:00:00+00',
         TIMESTAMPTZ '2026-04-01 08:00:00+00', 'UNIT', 1, TRUE),
        (${sql.raw(`'${APPROVED_UNIT_B_SUBMISSION_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)}, ${sql.raw(`'${SEED_IDS.unitB}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.months[3]}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
         'DRAFT', NULL,
         TIMESTAMPTZ '2026-04-09 08:00:00+00', TIMESTAMPTZ '2026-04-02 08:00:00+00',
         TIMESTAMPTZ '2026-04-01 08:00:00+00', 'UNIT', 1, TRUE)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark, eval_context,
        fx_rate_scenario, calendar_version, created_at
      ) VALUES
        (${sql.raw(`'${APPROVED_UNIT_A_SNAPSHOT_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
         ${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)},
         TIMESTAMPTZ '2026-04-01 08:00:00+00', '{"today":"2026-04-01"}'::jsonb,
         'PLAN-DEFAULT', '2026-DEMO', TIMESTAMPTZ '2026-04-01 08:00:00+00'),
        (${sql.raw(`'${APPROVED_UNIT_B_SNAPSHOT_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
         ${sql.raw(`'${APPROVED_UNIT_B_SUBMISSION_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)},
         TIMESTAMPTZ '2026-04-01 08:00:00+00', '{"today":"2026-04-01"}'::jsonb,
         'PLAN-DEFAULT', '2026-DEMO', TIMESTAMPTZ '2026-04-01 08:00:00+00')
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED',
             snapshot_id = CASE submission_id
               WHEN ${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)} THEN ${sql.raw(`'${APPROVED_UNIT_A_SNAPSHOT_ID}'::uuid`)}
               ELSE ${sql.raw(`'${APPROVED_UNIT_B_SNAPSHOT_ID}'::uuid`)}
             END
       WHERE submission_id IN (
         ${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)},
         ${sql.raw(`'${APPROVED_UNIT_B_SUBMISSION_ID}'::uuid`)})
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO approval (
        approval_id, submission_id, tenant_id, step_no, actor, decision, comment,
        signature_ref, on_behalf_of, at
      ) VALUES
        (${sql.raw(`'${APPROVED_UNIT_A_APPROVAL_ID}'::uuid`)}, ${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, 1, 'unit-a-approver', 'APPROVED', 'Approved unit A fixture.',
         NULL, NULL, TIMESTAMPTZ '2026-04-02 08:00:00+00'),
        (${sql.raw(`'${APPROVED_UNIT_B_APPROVAL_ID}'::uuid`)}, ${sql.raw(`'${APPROVED_UNIT_B_SUBMISSION_ID}'::uuid`)},
         ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, 1, 'unit-b-approver', 'APPROVED', 'Approved unit B fixture.',
         NULL, NULL, TIMESTAMPTZ '2026-04-02 08:00:00+00')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO approval (
        approval_id, submission_id, tenant_id, step_no, actor, decision, comment,
        signature_ref, on_behalf_of, at
      ) VALUES (
        ${sql.raw(`'${RETURNED_UNIT_B_APPROVAL_ID}'::uuid`)}, ${sql.raw(`'${SEED_IDS.submissions.unitB}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}, 1, 'return-reviewer', 'RETURNED', 'Return this fixture for correction.',
        NULL, NULL, TIMESTAMPTZ '2026-04-03 08:00:00+00')
    `.execute(testDatabase.database);

    try {
      const factory = new PostgresSubmissionRepositoryFactory(testDatabase.database);
      await expect(factory.forTenant(SEED_IDS.tenant).getSubmissionDetail(SEED_IDS.submissions.unitB))
        .resolves.toMatchObject({
          latestApproval: {
            actor: 'return-reviewer',
            decision: 'RETURNED',
            comment: 'Return this fixture for correction.',
          },
        });
      const unitAReader = new SubmissionApplicationService(
        new RequestContextProvider({
          tideContext: {
            tenantId: SEED_IDS.tenant,
            actor: { userId: 'unit-a-reader', entityId: SEED_IDS.unitA },
            roleCode: 'UNIT_APPROVER',
          },
        }),
        factory,
        fileStore,
        () => { throw new Error('The approval read fixture must not load the calc engine.'); },
      );

      await expect(unitAReader.detail(APPROVED_UNIT_A_SUBMISSION_ID)).resolves.toMatchObject({
        detail: {
          summary: { state: 'APPROVED', entityId: SEED_IDS.unitA },
          latestApproval: {
            actor: 'unit-a-approver',
            decision: 'APPROVED',
            comment: 'Approved unit A fixture.',
            onBehalfOf: null,
            at: new Date('2026-04-02T08:00:00.000Z'),
          },
        },
      });
      await expect(unitAReader.detail(APPROVED_UNIT_B_SUBMISSION_ID))
        .rejects.toMatchObject({ code: 'UNAUTHORISED' });
    } finally {
      await sql`DELETE FROM approval WHERE approval_id IN (
        ${sql.raw(`'${APPROVED_UNIT_A_APPROVAL_ID}'::uuid`)},
        ${sql.raw(`'${APPROVED_UNIT_B_APPROVAL_ID}'::uuid`)},
        ${sql.raw(`'${RETURNED_UNIT_B_APPROVAL_ID}'::uuid`)})`.execute(testDatabase.database);
      await sql`UPDATE submission
                   SET state = 'DRAFT', snapshot_id = NULL
                 WHERE submission_id IN (
        ${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)},
        ${sql.raw(`'${APPROVED_UNIT_B_SUBMISSION_ID}'::uuid`)})`.execute(testDatabase.database);
      await sql`DELETE FROM derivation_snapshot WHERE snapshot_id IN (
        ${sql.raw(`'${APPROVED_UNIT_A_SNAPSHOT_ID}'::uuid`)},
        ${sql.raw(`'${APPROVED_UNIT_B_SNAPSHOT_ID}'::uuid`)})`.execute(testDatabase.database);
      await sql`DELETE FROM submission WHERE submission_id IN (
        ${sql.raw(`'${APPROVED_UNIT_A_SUBMISSION_ID}'::uuid`)},
        ${sql.raw(`'${APPROVED_UNIT_B_SUBMISSION_ID}'::uuid`)})`.execute(testDatabase.database);
    }
  }, 60_000);

  it('writes a draft batch once, stores the unit reason, and rejects locked cells', async () => {
    const application = new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'draft-owner', entityId: SEED_IDS.unitA },
          roleCode: 'UNIT_APPROVER',
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The patch path must not load the calc engine.'); },
    );

    const result = await application.patch({
      submissionId: SEED_IDS.submissions.unitA,
      cells: [{
        sheetName: 'Dòng tiền',
        cellRef: 'B32',
        rawValue: '4242',
        valueType: 'NUMBER',
        reason: 'Unit reason for the changed adjustment.',
      }],
    });
    expect(result.cells).toHaveLength(1);
    const { rows: [saved] } = await sql<{ raw_value: string; reason: string; updated_by: string }>`
      SELECT raw_value, reason, updated_by
        FROM submission_cell_value
       WHERE submission_id = ${sql.raw(`'${SEED_IDS.submissions.unitA}'::uuid`)}
         AND cell_ref = 'B32'
    `.execute(testDatabase.database);
    expect(saved).toEqual({
      raw_value: '4242',
      reason: 'Unit reason for the changed adjustment.',
      updated_by: 'draft-owner',
    });

    const listed = await application.list({ page: 1, pageSize: 50 });
    expect(listed.total).toBe(1);
    expect(listed.items.map((item) => item.tenantId)).toEqual([
      SEED_IDS.tenant,
    ]);
    expect(listed.items.map((item) => item.entityId)).toEqual([SEED_IDS.unitA]);

    await expect(application.patch({
      submissionId: SEED_IDS.submissions.unitA,
      cells: [{ sheetName: 'Dòng tiền', cellRef: 'B4', rawValue: '1', valueType: 'NUMBER' }],
    })).rejects.toBeInstanceOf(DraftPatchError);
  });

  it('scopes reads to the actor entity while a parent approver can read the tenant', async () => {
    const factory = new PostgresSubmissionRepositoryFactory(testDatabase.database);
    const unit = (entityId: string, roleCode: string) => new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: `${roleCode.toLowerCase()}-reader`, entityId },
          roleCode,
        },
      }),
      factory,
      fileStore,
      () => { throw new Error('The read fixture must not load the calc engine.'); },
    );

    const unitReader = unit(SEED_IDS.unitA, 'UNIT_APPROVER');
    const parentReader = unit(SEED_IDS.parent, 'PARENT_APPROVER');
    await expect(unitReader.list({ page: 1, pageSize: 50 })).resolves.toMatchObject({
      total: 1,
      items: [expect.objectContaining({ entityId: SEED_IDS.unitA })],
    });
    await expect(parentReader.list({ page: 1, pageSize: 50 })).resolves.toMatchObject({
      total: 5,
    });
    await expect(unitReader.detail(SEED_IDS.submissions.unitB))
      .rejects.toMatchObject({ code: 'UNAUTHORISED' });
    await expect(parentReader.detail(SEED_IDS.submissions.unitB)).resolves.toMatchObject({
      detail: { summary: { entityId: SEED_IDS.unitB } },
    });
  });
});
