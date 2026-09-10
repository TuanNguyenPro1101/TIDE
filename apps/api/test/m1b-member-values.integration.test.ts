import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { PublishWorkbookDocument } from '../src/binding/types';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * M1b — the server refuses a status cell that holds a code the tenant's
 * vocabulary does not declare, and accepts one it does. It does not build the
 * dropdown (M1c); a user types the code and the server rules on it.
 */

const SHEET = 'SHEET_A';
const WORKBOOK_FILE_ID = 'm1b-member-workbook';
const STATUS_INDICATOR_ID = '00000000-0000-4000-8000-0000000009f2';
const STATUS_DIMENSION_ID = '00000000-0000-4000-8000-0000000009f3';
const OTHER_DIMENSION_ID = '00000000-0000-4000-8000-0000000009f4';

const ACTOR = { userId: 'm1b-unit-a', entityId: SEED_IDS.unitA } as const;
const UNIT_APPROVER = { roleCode: 'UNIT_APPROVER' } as const;

const WORKBOOK: PublishWorkbookDocument = {
  def: {
    sheets: [{
      name: SHEET,
      cells: [
        { addr: { sheet: SHEET, row: 1, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 2, col: 1 }, value: null },
      ],
    }],
  },
  bindings: [
    {
      sheetName: SHEET, cellRef: 'B2', direction: 'WRITE',
      indicatorId: SEED_IDS.indicators.cashReceipts, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT', componentKey: 'receipts', currencyCode: 'VND',
    },
    {
      sheetName: SHEET, cellRef: 'B3', direction: 'WRITE',
      indicatorId: STATUS_INDICATOR_ID, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT', componentKey: 'status',
    },
  ],
};

interface Fixture {
  readonly testDatabase: TestDatabase;
  readonly database: TideDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
}

async function createFixture(): Promise<Fixture> {
  const testDatabase = await createTestDatabase();
  const database = testDatabase.database;

  await sql`
    INSERT INTO dimension (dimension_id, tenant_id, code, name) VALUES
      (${STATUS_DIMENSION_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'objective_status', 'Objective status'),
      (${OTHER_DIMENSION_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'objective_perspective', 'Perspective')
  `.execute(database);
  await sql`
    INSERT INTO dimension_member (dimension_id, tenant_id, code, name) VALUES
      (${STATUS_DIMENSION_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'Đạt', 'Đạt'),
      (${STATUS_DIMENSION_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'Đang thực hiện', 'Đang thực hiện'),
      (${OTHER_DIMENSION_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'Tài chính', 'Tài chính')
  `.execute(database);
  await sql`
    INSERT INTO indicator (indicator_id, tenant_id, code, name, agg_method, input_mode, value_type, dimension_id)
    VALUES (
      ${STATUS_INDICATOR_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'OBJ_STATUS', 'Objective status',
      'NONE', 'INPUT_ONLY', 'MEMBER', ${STATUS_DIMENSION_ID}::uuid
    )
  `.execute(database);

  const fileStore = new InMemoryWorkbookFileStore();
  await fileStore.writeJson(WORKBOOK.def!, WORKBOOK_FILE_ID);
  await new BindingService(PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant), fileStore).publish({
    tvId: SEED_IDS.templateVersion,
    workbook: WORKBOOK,
    publishedBy: 'm1b-publisher',
    workbookFileId: WORKBOOK_FILE_ID,
    publishedAt: new Date('2026-01-21T07:00:00.000Z'),
  });

  return { testDatabase, database, fileStore };
}

async function approveWithStatus(fixture: Fixture, status: string | null): Promise<unknown> {
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: SEED_IDS.submissions.unitA,
    actor: ACTOR,
    cells: [
      { sheetName: SHEET, cellRef: 'B2', rawValue: '100000000', valueType: 'NUMBER', reason: null },
      status === null
        ? { sheetName: SHEET, cellRef: 'B3', rawValue: null, valueType: 'EMPTY', reason: null }
        : { sheetName: SHEET, cellRef: 'B3', rawValue: status, valueType: 'TEXT', reason: null },
    ],
  }));

  const service = new SubmissionCommitService(
    new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant),
    fixture.fileStore,
    createCalcEngine,
  );
  await service.submit(SEED_IDS.submissions.unitA, ACTOR);
  await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'UNDER_REVIEW', UNIT_APPROVER);
  return service.approve(SEED_IDS.submissions.unitA, ACTOR, UNIT_APPROVER);
}

describe('M1b — the server refuses a status outside the declared vocabulary', () => {
  const fixtures: TestDatabase[] = [];

  afterEach(async () => {
    while (fixtures.length > 0) await fixtures.pop()!.cleanup();
  });

  async function fixture(): Promise<Fixture> {
    const created = await createFixture();
    fixtures.push(created.testDatabase);
    return created;
  }

  it('refuses a status outside the declared vocabulary', async () => {
    // 'Chưa đạt' is a real value from Ban ATCL's own Q1 sheet that is absent
    // from their own catalogue — the exact defect this guard exists to stop.
    await expect(approveWithStatus(await fixture(), 'Chưa đạt')).rejects.toThrow(/MEMBER_VALUE_UNKNOWN/);
  }, 120_000);

  it('accepts a status that is in the vocabulary', async () => {
    await expect(approveWithStatus(await fixture(), 'Đạt')).resolves.toBeDefined();
  }, 120_000);

  // THE CASE THAT DECIDES WHETHER THE REGISTER WORKS AT ALL. A unit with 20
  // objectives leaves 80 rows blank; a validator that walks every MEMBER
  // binding without this exception refuses every partly filled register.
  it('accepts a blank member cell', async () => {
    await expect(approveWithStatus(await fixture(), null)).resolves.toBeDefined();
  }, 120_000);

  // The decoy. A validator that looks up the code without the indicator's
  // dimension passes the first two cases and this one too — unless the
  // neighbouring dimension genuinely holds the code. 'Tài chính' is a real
  // member of objective_perspective, not of objective_status.
  it('refuses a code that belongs to another dimension', async () => {
    await expect(approveWithStatus(await fixture(), 'Tài chính')).rejects.toThrow(/MEMBER_VALUE_UNKNOWN/);
  }, 120_000);
});
