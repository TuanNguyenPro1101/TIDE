import { randomUUID } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { publishDemoWorkbook } from '../src/demo/publish';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const JANUARY_ADJ_REASON = 'Unit adjustment used to prove the period chain.';
const FEBRUARY_ZERO_REASON = 'No February adjustment for the period-chain fixture.';
const FORECAST_COLUMNS = ['B', 'C', 'D', 'E', 'F', 'G'] as const;

interface LoopFixture {
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly januarySubmissionId: string;
  readonly februarySubmissionId: string;
}

async function createLoopFixture(): Promise<LoopFixture> {
  const testDatabase = await createTestDatabase();
  const database = testDatabase.database;
  const fileStore = new InMemoryWorkbookFileStore();
  await publishDemoWorkbook(database, fileStore);

  const januarySubmissionId = randomUUID();
  await sql`
    UPDATE submission
       SET is_current = FALSE
     WHERE submission_id = ${sql.raw(`'${SEED_IDS.submissions.unitC}'::uuid`)}
       AND tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
  `.execute(database);
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, created_at, kind, version_no, supersedes_id, is_current
    ) VALUES (
      ${sql.raw(`'${januarySubmissionId}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.templateVersion}'::uuid`)}, ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.months[0]}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      'DRAFT', TIMESTAMPTZ '2026-02-05 08:00:00+00', TIMESTAMPTZ '2026-02-01 08:00:00+00',
      'UNIT', 2, ${sql.raw(`'${SEED_IDS.submissions.unitC}'::uuid`)}, TRUE
    )
  `.execute(database);

  // The six-month demo now includes locked principal and minimum-buffer rows.
  // The legacy January/February period-chain fixture predates those rows, so
  // supply only its two missing months here. The production seed covers the
  // March-August demo span; this keeps the period-chain assertion focused on
  // carry-forward rather than on an unrelated missing source fact.
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES
      (${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[0]}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashLoanPrincipal}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'DERIVED', 'loan-principal', 100,
       'VND', TIMESTAMPTZ '2026-01-01 08:00:00+00', 'period-chain-fixture', NULL, NULL, NULL),
      (${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[0]}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashMinBuffer}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'DERIVED', 'min-buffer', 1000,
       'VND', TIMESTAMPTZ '2026-01-01 08:00:00+00', 'period-chain-fixture', NULL, NULL, NULL),
      (${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[1]}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashLoanPrincipal}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'DERIVED', 'loan-principal', 110,
       'VND', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'period-chain-fixture', NULL, NULL, NULL),
      (${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.months[1]}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.indicators.cashMinBuffer}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
       ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'DERIVED', 'min-buffer', 1100,
       'VND', TIMESTAMPTZ '2026-02-01 08:00:00+00', 'period-chain-fixture', NULL, NULL, NULL)
  `.execute(database);

  return {
    testDatabase,
    database,
    fileStore,
    januarySubmissionId,
    februarySubmissionId: SEED_IDS.submissions.unitCFebruary,
  };
}

async function patchCell(
  fixture: LoopFixture,
  submissionId: string,
  cellRef: string,
  rawValue: string,
  reason: string | null,
): Promise<void> {
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId,
    actor: { userId: 'unit-c-period-chain', entityId: SEED_IDS.unitC },
    cells: [{
      sheetName: 'Dòng tiền',
      cellRef,
      rawValue,
      valueType: 'NUMBER',
      reason,
    }],
  }));
}

async function insertReceiptsInput(fixture: LoopFixture, value: number): Promise<void> {
  // A later row at the same INPUT coordinate supersedes the seed correction;
  // the differing values make a broken B18 formula observable.
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES (
      ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.januaryDays[0]}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.indicators.cashReceipts}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'receipts',
      ${value}, 'VND', TIMESTAMPTZ '2026-02-04 08:00:00+00', 'period-chain-receipts',
      ${sql.raw(`'${fixture.januarySubmissionId}'::uuid`)}, NULL, NULL
    )
  `.execute(fixture.database);
}

async function insertAssetDisposalInput(fixture: LoopFixture, value: number): Promise<void> {
  await sql`
    INSERT INTO fact_value (
      fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
      dim_tuple_id, fiscal_year, source_type, component_key, value_num,
      currency_code, valid_from, created_by, submission_id, snapshot_id, reason
    ) VALUES (
      ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.januaryDays[0]}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.indicators.cashAssetDisposal}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
      ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'investing-flow',
      ${value}, 'VND', TIMESTAMPTZ '2026-02-04 08:00:00+00', 'period-chain-investing',
      ${sql.raw(`'${fixture.januarySubmissionId}'::uuid`)}, NULL, NULL
    )
  `.execute(fixture.database);
}

async function approveJanuary(
  fixture: LoopFixture,
  adjustment: number,
  assetDisposal: number | null = 0,
): Promise<{ readonly snapshotId: string; readonly closingValue: number }> {
  await patchCell(
    fixture,
    fixture.januarySubmissionId,
    'B32',
    String(adjustment),
    JANUARY_ADJ_REASON,
  );
  for (const [cellRef, rawValue] of [
    ['B8', '0'], ['B9', '0'], ['B10', '0'], ['B11', '0'],
    ['B16', '0'], ['B20', '100'],
  ] as const) {
    await patchCell(fixture, fixture.januarySubmissionId, cellRef, rawValue, null);
  }
  if (assetDisposal !== null) {
    await patchCell(fixture, fixture.januarySubmissionId, 'B15', String(assetDisposal), null);
  }
  const januaryPrincipalByColumn = ['100', '110', '131003028', '132003031', '133003034', '134003037'] as const;
  for (const [index, column] of FORECAST_COLUMNS.entries()) {
    for (const row of [8, 9, 10, 11, 16]) {
      await patchCell(fixture, fixture.januarySubmissionId, `${column}${row}`, '0', null);
    }
    if (index > 0) {
      await patchCell(fixture, fixture.januarySubmissionId, `${column}15`, '0', null);
    }
    await patchCell(fixture, fixture.januarySubmissionId, `${column}20`, januaryPrincipalByColumn[index]!, null);
    if (index > 0) {
      await patchCell(fixture, fixture.januarySubmissionId, `${column}7`, '0', null);
    }
  }
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  const service = new SubmissionCommitService(repository, fixture.fileStore, createCalcEngine);
  await service.submit(fixture.januarySubmissionId, {
    userId: 'unit-c-period-chain',
    entityId: SEED_IDS.unitC,
  }, 'January period-chain fixture is below the configured cash buffer.');
  await service.transition(fixture.januarySubmissionId, {
    userId: 'unit-c-period-chain',
    entityId: SEED_IDS.unitC,
  }, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
  const approved = await service.approve(fixture.januarySubmissionId, {
    userId: 'unit-c-period-chain',
    entityId: SEED_IDS.unitC,
  }, { roleCode: 'UNIT_APPROVER' });

  const { rows: [fact] } = await sql<{ value_num: string; source_type: string; component_key: string }>`
    SELECT value_num::text, source_type, component_key
      FROM fact_value
     WHERE submission_id = ${sql.raw(`'${fixture.januarySubmissionId}'::uuid`)}
       AND indicator_id = ${sql.raw(`'${SEED_IDS.indicators.cashClosing}'::uuid`)}
       AND source_type = 'DERIVED'
       AND component_key = 'closing-balance'
  `.execute(fixture.database);
  expect(fact).toEqual({
    value_num: expect.any(String),
    source_type: 'DERIVED',
    component_key: 'closing-balance',
  });
  if (approved.snapshotId === null) throw new Error('Approved submission must have a snapshot.');
  return { snapshotId: approved.snapshotId, closingValue: Number(fact!.value_num) };
}

async function materialise(
  fixture: LoopFixture,
  submissionId: string,
  watermark: Date,
): Promise<Awaited<ReturnType<BindingService['materialise']>>> {
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  const detail = await repository.getSubmissionDetail(submissionId);
  if (!detail) throw new Error(`Missing submission ${submissionId}`);
  return new BindingService(repository.bindingRepository, fixture.fileStore).materialise({
    tvId: detail.summary.tvId,
    entityId: detail.summary.entityId,
    periodId: detail.summary.periodId,
    scenarioId: detail.summary.scenarioId,
    watermark,
    evalContext: detail.snapshot?.evalContext ?? { today: '2026-02-01' },
    submissionOverlay: detail.overlay,
  });
}

async function approveFebruary(fixture: LoopFixture): Promise<string> {
  await patchCell(
    fixture,
    fixture.februarySubmissionId,
    'B32',
    '0',
    FEBRUARY_ZERO_REASON,
  );
  await patchCell(
    fixture,
    fixture.februarySubmissionId,
    'B7',
    '0',
    null,
  );
  for (const [cellRef, rawValue] of [
    ['B9', '0'], ['B10', '0'], ['B11', '0'], ['B15', '0'],
    ['B16', '0'], ['B20', '110'],
  ] as const) {
    await patchCell(fixture, fixture.februarySubmissionId, cellRef, rawValue, null);
  }
  const februaryPrincipalByColumn = ['110', '131003028', '132003031', '133003034', '134003037', '135003040'] as const;
  for (const [index, column] of FORECAST_COLUMNS.entries()) {
    for (const row of [8, 9, 10, 11, 15, 16]) {
      await patchCell(fixture, fixture.februarySubmissionId, `${column}${row}`, '0', null);
    }
    await patchCell(fixture, fixture.februarySubmissionId, `${column}20`, februaryPrincipalByColumn[index]!, null);
    if (index > 0) {
      await patchCell(fixture, fixture.februarySubmissionId, `${column}7`, '0', null);
    }
  }
  await patchCell(
    fixture,
    fixture.februarySubmissionId,
    'B8',
    '0',
    null,
  );
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  const service = new SubmissionCommitService(repository, fixture.fileStore, createCalcEngine);
  await service.submit(fixture.februarySubmissionId, {
    userId: 'unit-c-period-chain',
    entityId: SEED_IDS.unitC,
  }, 'February period-chain fixture is below the configured cash buffer.');
  await service.transition(fixture.februarySubmissionId, {
    userId: 'unit-c-period-chain',
    entityId: SEED_IDS.unitC,
  }, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
  const approved = await service.approve(fixture.februarySubmissionId, {
    userId: 'unit-c-period-chain',
    entityId: SEED_IDS.unitC,
  }, { roleCode: 'UNIT_APPROVER' });
  if (approved.snapshotId === null) throw new Error('Approved submission must have a snapshot.');
  return approved.snapshotId;
}

describe('Gate 2.5 period chain against seeded PostgreSQL', () => {
  const fixtures: TestDatabase[] = [];

  afterEach(async () => {
    while (fixtures.length > 0) {
      await fixtures.pop()!.cleanup();
    }
  });

  it('closes the loop: January approval becomes February B10 exactly', async () => {
    const fixture = await createLoopFixture();
    fixtures.push(fixture.testDatabase);

    const january = await approveJanuary(fixture, 700000000);
    const february = await materialise(fixture, fixture.februarySubmissionId, new Date());

    expect(february.inputs.get('Dòng tiền!3:1')).toBe(january.closingValue);
  }, 60_000);

  it('moves the next period by the same delta when January investing receipts change', async () => {
    const firstFixture = await createLoopFixture();
    fixtures.push(firstFixture.testDatabase);
    await insertAssetDisposalInput(firstFixture, 700000000);
    const first = await approveJanuary(firstFixture, 700000000, null);
    const firstFebruary = await materialise(firstFixture, firstFixture.februarySubmissionId, new Date());
    const firstOpening = Number(firstFebruary.inputs.get('Dòng tiền!3:1'));

    const secondFixture = await createLoopFixture();
    fixtures.push(secondFixture.testDatabase);
    await insertAssetDisposalInput(secondFixture, 900000000);
    const second = await approveJanuary(secondFixture, 700000000, null);
    const secondFebruary = await materialise(secondFixture, secondFixture.februarySubmissionId, new Date());
    const secondOpening = Number(secondFebruary.inputs.get('Dòng tiền!3:1'));

    expect(secondOpening - firstOpening).toBe(200000000);
    expect(second.closingValue - first.closingValue).toBe(200000000);
  }, 120_000);

  it('moves closing and next opening when a January CASH_RECEIPTS input changes', async () => {
    const firstFixture = await createLoopFixture();
    fixtures.push(firstFixture.testDatabase);
    await insertReceiptsInput(firstFixture, 700000000);
    const first = await approveJanuary(firstFixture, 700000000);
    const firstFebruary = await materialise(firstFixture, firstFixture.februarySubmissionId, new Date());
    const firstOpening = Number(firstFebruary.inputs.get('Dòng tiền!3:1'));

    const secondFixture = await createLoopFixture();
    fixtures.push(secondFixture.testDatabase);
    await insertReceiptsInput(secondFixture, 900000000);
    const second = await approveJanuary(secondFixture, 700000000);
    const secondFebruary = await materialise(secondFixture, secondFixture.februarySubmissionId, new Date());
    const secondOpening = Number(secondFebruary.inputs.get('Dòng tiền!3:1'));

    expect(secondOpening - firstOpening).toBe(200000000);
    expect(second.closingValue - first.closingValue).toBe(200000000);
  }, 120_000);

  it('rejects a client write to the derived closing cell and stores the server value', async () => {
    const fixture = await createLoopFixture();
    fixtures.push(fixture.testDatabase);
    await expect(patchCell(
      fixture,
      fixture.januarySubmissionId,
      'B26',
      '-999',
      'This client value must not be accepted.',
    )).rejects.toMatchObject({
      code: 'DRAFT_CELL_INVALID',
    });

    const january = await approveJanuary(fixture, 700000000);
    expect(january.closingValue).not.toBe(-999);
    const { rows: [stored] } = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_value
       WHERE submission_id = ${sql.raw(`'${fixture.januarySubmissionId}'::uuid`)}
         AND indicator_id = ${sql.raw(`'${SEED_IDS.indicators.cashClosing}'::uuid`)}
         AND component_key = 'closing-balance'
    `.execute(fixture.database);
    expect(Number(stored!.value_num)).toBe(january.closingValue);
  }, 60_000);

  it('keeps the approved February carry pinned after a later January correction', async () => {
    const fixture = await createLoopFixture();
    fixtures.push(fixture.testDatabase);
    await approveJanuary(fixture, 700000000);
    const februarySnapshotId = await approveFebruary(fixture);
    const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
    const februaryDetail = await repository.getSubmissionDetail(fixture.februarySubmissionId);
    if (!februaryDetail?.snapshot) throw new Error('February approval did not create a snapshot.');
    expect(februaryDetail.snapshot.snapshotId).toBe(februarySnapshotId);

    const before = await materialise(
      fixture,
      fixture.februarySubmissionId,
      februaryDetail.snapshot.factWatermark,
    );
    const approvedOpening = before.inputs.get('Dòng tiền!3:1');
    const januaryDetail = await repository.getSubmissionDetail(fixture.januarySubmissionId);
    if (!januaryDetail?.snapshot) throw new Error('January approval did not create a snapshot.');
    const januaryBefore = await materialise(
      fixture,
      fixture.januarySubmissionId,
      januaryDetail.snapshot.factWatermark,
    );
    const correctionAt = new Date(februaryDetail.snapshot.factWatermark.getTime() + 1000);
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        ${sql.raw(`'${randomUUID()}'::uuid`)}, ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.unitC}'::uuid`)}, ${sql.raw(`'${SEED_IDS.januaryDays[0]}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.indicators.cashReceipts}'::uuid`)}, ${sql.raw(`'${SEED_IDS.scenarioPlan}'::uuid`)},
        ${sql.raw(`'${SEED_IDS.emptyTuple}'::uuid`)}, 2026, 'INPUT', 'receipts',
        987654321, 'VND', ${correctionAt}, 'post-snapshot-correction',
        ${sql.raw(`'${fixture.januarySubmissionId}'::uuid`)}, ${sql.raw(`'${februarySnapshotId}'::uuid`)}, NULL
      )
    `.execute(fixture.database);

    const freshJanuary = await materialise(fixture, fixture.januarySubmissionId, new Date(correctionAt.getTime() + 1));
    expect(freshJanuary.inputs.get('Dòng tiền!6:1')).not.toBe(januaryBefore.inputs.get('Dòng tiền!6:1'));

    const after = await materialise(
      fixture,
      fixture.februarySubmissionId,
      new Date(correctionAt.getTime() + 1),
    );
    expect(after.inputs.get('Dòng tiền!3:1')).toBe(approvedOpening);
    // 180s, and the number is the point. On the last green CI run this test
    // took 59,597 ms against a 60,000 ms limit — 403 ms of headroom, 0.7%. It
    // had been sitting on its own threshold for weeks, so the next change of
    // any kind was going to turn it red and look like the culprit. One did.
    //
    // The clock moves, the assertions do not: the pinned February carry is
    // still compared exactly, and this test still fails if a later January
    // correction leaks into it.
  }, 180_000);
});
