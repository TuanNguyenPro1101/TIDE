import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { SubmissionApplicationService } from '../src/submission/application.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const PIN_WATERMARK = new Date('2026-01-31T08:00:00.000Z');
const SHEET = 'Dòng tiền';

function uuid(value: string) {
  return sql`${value}::uuid`;
}

describe('pinned child materialisation', () => {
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

  function application() {
    return new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'trust-closure-parent', entityId: SEED_IDS.parent },
          roleCode: 'PARENT_APPROVER',
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      () => { throw new Error('The consolidated detail path must not load the calc engine.'); },
    );
  }

  async function insertFact(input: {
    readonly entityId: string;
    readonly periodId: string;
    readonly submissionId: string;
    readonly snapshotId: string | null;
    readonly componentKey: string;
    readonly value: number;
    readonly validFrom: Date;
  }): Promise<void> {
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(SEED_IDS.tenant)}, ${uuid(input.entityId)},
        ${uuid(input.periodId)}, ${uuid(SEED_IDS.indicators.cashReceipts)},
        ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)},
        ${input.periodId === SEED_IDS.priorMonth ? 2025 : 2026},
        'INPUT', ${input.componentKey}, ${input.value}, 'VND',
        ${input.validFrom}, 'trust-closure-fixture', ${uuid(input.submissionId)},
        ${input.snapshotId === null ? null : uuid(input.snapshotId)},
        'Pinned child materialisation fixture.'
      )
    `.execute(testDatabase.database);
  }

  it('sums distinct pinned child receipts, keeps prior-period values, and excludes later corrections', async () => {
    const childSnapshots = new Map<string, string>([
      [SEED_IDS.unitA, randomUUID()],
      [SEED_IDS.unitB, randomUUID()],
      [SEED_IDS.unitC, randomUUID()],
    ]);
    const childSubmissions = new Map<string, string>([
      [SEED_IDS.unitA, SEED_IDS.submissions.unitA],
      [SEED_IDS.unitB, SEED_IDS.submissions.unitB],
      [SEED_IDS.unitC, SEED_IDS.submissions.unitC],
    ]);

    for (const [entityId, snapshotId] of childSnapshots) {
      const submissionId = childSubmissions.get(entityId)!;
      await sql`
        INSERT INTO derivation_snapshot (
          snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
          eval_context, fx_rate_scenario, calendar_version
        ) VALUES (
          ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(submissionId)},
          ${uuid(SEED_IDS.templateVersion)}, ${PIN_WATERMARK},
          '{"today":"2026-01-31"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
        )
      `.execute(testDatabase.database);
      await sql`
        UPDATE submission
           SET state = 'APPROVED', snapshot_id = ${uuid(snapshotId)}
         WHERE submission_id = ${uuid(submissionId)}
           AND tenant_id = ${uuid(SEED_IDS.tenant)}
      `.execute(testDatabase.database);
    }

    // Three different current-period values make SUM, FIRST, LAST, blank and
    // a duplicated component observably different. Unit C also gets a second
    // live component, so a query must preserve D5's component summation.
    await insertFact({ entityId: SEED_IDS.unitA, periodId: SEED_IDS.januaryDays[0], submissionId: SEED_IDS.submissions.unitA, snapshotId: childSnapshots.get(SEED_IDS.unitA)!, componentKey: 'receipts', value: 110_000_000, validFrom: new Date('2026-01-31T08:01:00.000Z') });
    await insertFact({ entityId: SEED_IDS.unitB, periodId: SEED_IDS.januaryDays[0], submissionId: SEED_IDS.submissions.unitB, snapshotId: childSnapshots.get(SEED_IDS.unitB)!, componentKey: 'receipts', value: 230_000_000, validFrom: new Date('2026-01-31T08:02:00.000Z') });
    await insertFact({ entityId: SEED_IDS.unitC, periodId: SEED_IDS.januaryDays[0], submissionId: SEED_IDS.submissions.unitC, snapshotId: childSnapshots.get(SEED_IDS.unitC)!, componentKey: 'receipts', value: 470_000_000, validFrom: new Date('2026-01-31T08:03:00.000Z') });
    await insertFact({ entityId: SEED_IDS.unitC, periodId: SEED_IDS.januaryDays[0], submissionId: SEED_IDS.submissions.unitC, snapshotId: childSnapshots.get(SEED_IDS.unitC)!, componentKey: 'receipts-follow-up', value: 11_000_000, validFrom: new Date('2026-01-31T08:04:00.000Z') });

    // B16 is the same binding family at the prior period. The existing 900m
    // seed row is corrected inside C's pinned snapshot to 60m; A and B add
    // distinct values. The expected 120m is therefore SUM(20, 40, 60), not a
    // first/last child, blank, or a doubled component.
    await insertFact({ entityId: SEED_IDS.unitA, periodId: SEED_IDS.priorMonth, submissionId: SEED_IDS.submissions.unitA, snapshotId: childSnapshots.get(SEED_IDS.unitA)!, componentKey: 'receipts-prior-month', value: 20_000_000, validFrom: new Date('2026-01-31T08:05:00.000Z') });
    await insertFact({ entityId: SEED_IDS.unitB, periodId: SEED_IDS.priorMonth, submissionId: SEED_IDS.submissions.unitB, snapshotId: childSnapshots.get(SEED_IDS.unitB)!, componentKey: 'receipts-prior-month', value: 40_000_000, validFrom: new Date('2026-01-31T08:06:00.000Z') });
    await insertFact({ entityId: SEED_IDS.unitC, periodId: SEED_IDS.priorMonth, submissionId: SEED_IDS.submissions.unitC, snapshotId: childSnapshots.get(SEED_IDS.unitC)!, componentKey: 'receipts-prior-month', value: 60_000_000, validFrom: new Date('2026-01-31T08:07:00.000Z') });

    const refreshed = await application().refreshConsolidationInputs(SEED_IDS.submissions.consolidated);
    expect(refreshed.consolidation?.included.map((child) => child.entityId)).toEqual([
      SEED_IDS.unitA,
      SEED_IDS.unitB,
      SEED_IDS.unitC,
    ]);

    const firstDetail = await application().detail(SEED_IDS.submissions.consolidated);
    expect(firstDetail.materialised.inputs.get(`${SHEET}!14:1`)).toBe(821_000_000);
    expect(firstDetail.materialised.inputs.get(`${SHEET}!15:1`)).toBe(120_000_000);

    const firstHistory = await application().cellHistory({
      submissionId: SEED_IDS.submissions.consolidated,
      sheetName: SHEET,
      cellRef: 'B15',
    });
    expect(firstHistory.totalValue).toBe('821000000.000000000');
    const receiptsHistory = firstHistory.components.find((component) => component.componentKey === 'receipts');
    const followUpHistory = firstHistory.components.find((component) => component.componentKey === 'receipts-follow-up');
    expect(receiptsHistory?.liveValue).toBe('810000000.000000000');
    expect(receiptsHistory?.rows.map((row) => row.value)).toEqual(expect.arrayContaining([
      '110000000.000000000',
      '230000000.000000000',
      '470000000.000000000',
    ]));
    expect(followUpHistory?.liveValue).toBe('11000000.000000000');
    expect(followUpHistory?.rows.map((row) => row.value)).toContain('11000000.000000000');

    // A correction without the pinned child snapshot is newer than every
    // pinned row, but it must not leak into the parent's materialisation.
    await insertFact({ entityId: SEED_IDS.unitA, periodId: SEED_IDS.januaryDays[0], submissionId: SEED_IDS.submissions.unitA, snapshotId: null, componentKey: 'receipts', value: 999_000_000, validFrom: new Date('2026-02-01T08:00:00.000Z') });
    const afterCorrection = await application().detail(SEED_IDS.submissions.consolidated);
    expect(afterCorrection.materialised.inputs.get(`${SHEET}!14:1`)).toBe(821_000_000);
    expect(afterCorrection.materialised.inputs.get(`${SHEET}!15:1`)).toBe(120_000_000);

    const afterHistory = await application().cellHistory({
      submissionId: SEED_IDS.submissions.consolidated,
      sheetName: SHEET,
      cellRef: 'B15',
    });
    expect(afterHistory.totalValue).toBe('821000000.000000000');
    expect(afterHistory.components.flatMap((component) => component.rows))
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ value: '999000000.000000000' })]));
  }, 120_000);
});
