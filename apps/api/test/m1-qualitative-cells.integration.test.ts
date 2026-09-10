import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createCalcEngine, type CellAddr } from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type { PublishWorkbookDocument } from '../src/binding/types';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import {
  PostgresSubmissionRepository,
  PostgresSubmissionRepositoryFactory,
} from '../src/data/submission.repository';
import { ExportMaterialiser } from '../src/export/materialiser';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * M1 — a qualitative binding carries the unit's own words, and approval freezes
 * the cell with the submission without ever writing a fact_value row. An API
 * suite cannot see what the grid does with a cell, so Task 3 covers that in
 * @tide/grid; this proves the approval path.
 */

// Neutral tokens — the repository rule forbids real template or sheet names in
// test sources.
const SHEET = 'SHEET_A';
const WORKBOOK_FILE_ID = 'm1-qualitative-workbook';
const WITNESS = 'M1 witness — giải trình của đơn vị';
const TEXT_INDICATOR_ID = '00000000-0000-4000-8000-0000000009f1';
const TEXT_CELL_ADDR: CellAddr = { sheet: SHEET, row: 3, col: 1 }; // B4

// The two numeric WRITE/INPUT bindings below. Derived by hand, written as a
// literal — never read from the code under test. The workbook has no
// READ/DERIVED binding, so approval writes exactly one INPUT fact per filled
// numeric cell and nothing else.
const EXPECTED_NUMERIC_FACTS = 2;

const ACTOR = { userId: 'm1-unit-a', entityId: SEED_IDS.unitA } as const;
const UNIT_APPROVER = { roleCode: 'UNIT_APPROVER' } as const;

const WORKBOOK: PublishWorkbookDocument = {
  def: {
    sheets: [{
      name: SHEET,
      cells: [
        { addr: { sheet: SHEET, row: 1, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 2, col: 1 }, value: null },
        { addr: { sheet: SHEET, row: 3, col: 1 }, value: null },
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
      indicatorId: SEED_IDS.indicators.cashPayments, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT', componentKey: 'payments', currencyCode: 'VND',
    },
    {
      sheetName: SHEET, cellRef: 'B4', direction: 'WRITE',
      indicatorId: TEXT_INDICATOR_ID, dimTupleId: SEED_IDS.emptyTuple,
      periodOffset: 0, entityScope: 'SELF', inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT', componentKey: 'explanation',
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
    INSERT INTO indicator (indicator_id, tenant_id, code, name, agg_method, input_mode, value_type)
    VALUES (
      ${TEXT_INDICATOR_ID}::uuid, ${SEED_IDS.tenant}::uuid, 'OBJ_EXPLANATION',
      'Objective explanation', 'NONE', 'INPUT_ONLY', 'TEXT'
    )
  `.execute(database);

  const fileStore = new InMemoryWorkbookFileStore();
  await fileStore.writeJson(WORKBOOK.def!, WORKBOOK_FILE_ID);
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  await new BindingService(repository, fileStore).publish({
    tvId: SEED_IDS.templateVersion,
    workbook: WORKBOOK,
    publishedBy: 'm1-publisher',
    workbookFileId: WORKBOOK_FILE_ID,
    publishedAt: new Date('2026-01-21T07:00:00.000Z'),
  });

  return { testDatabase, database, fileStore };
}

async function approve(fixture: Fixture): Promise<void> {
  const repository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: SEED_IDS.submissions.unitA,
    actor: ACTOR,
    cells: [
      { sheetName: SHEET, cellRef: 'B2', rawValue: '100000000', valueType: 'NUMBER', reason: null },
      { sheetName: SHEET, cellRef: 'B3', rawValue: '40000000', valueType: 'NUMBER', reason: null },
      { sheetName: SHEET, cellRef: 'B4', rawValue: WITNESS, valueType: 'TEXT', reason: null },
    ],
  }));

  const service = new SubmissionCommitService(
    new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant),
    fixture.fileStore,
    createCalcEngine,
  );
  await service.submit(SEED_IDS.submissions.unitA, ACTOR);
  await service.transition(SEED_IDS.submissions.unitA, ACTOR, 'UNDER_REVIEW', UNIT_APPROVER);
  await service.approve(SEED_IDS.submissions.unitA, ACTOR, UNIT_APPROVER);
}

async function approvedRenderCell(fixture: Fixture, addr: CellAddr): Promise<unknown> {
  // The export boundary materialises at the pinned watermark and applies the
  // submission overlay — the same path XLSX/PDF export uses. Loading it into a
  // calc engine and reading the cell is a genuine render of the approved
  // submission, not a read of the row the unit autosaved.
  const prepared = await new ExportMaterialiser(
    new PostgresSubmissionRepositoryFactory(fixture.database),
    fixture.fileStore,
  ).prepare({ tenantId: SEED_IDS.tenant, submissionId: SEED_IDS.submissions.unitA });
  const engine = createCalcEngine();
  const session = await engine.loadWorkbook(prepared.materialised.def, prepared.materialised.inputs);
  try {
    await engine.recalcAll(session);
    return engine.getValue(session, addr);
  } finally {
    engine.dispose(session);
  }
}

describe('M1 — a qualitative binding is frozen with the submission, never a fact', () => {
  const fixtures: TestDatabase[] = [];

  afterEach(async () => {
    while (fixtures.length > 0) await fixtures.pop()!.cleanup();
  });

  it('freezes a qualitative cell without writing a fact, and without dropping the others', async () => {
    const fixture = await createFixture();
    fixtures.push(fixture.testDatabase);
    await approve(fixture);

    // 1 — no fact at the qualitative coordinate.
    const textFacts = await fixture.database.selectFrom('fact_value').select('fact_id')
      .where('indicator_id', '=', TEXT_INDICATOR_ID).execute();
    expect(textFacts).toHaveLength(0);

    // 2 — THE CONTROL. An unconditional `continue` also produces zero text
    // facts and lets approval proceed, so only an exact numeric count separates
    // "skipped the sentence" from "skipped everything". seedDemo pre-populates
    // 151 unrelated fact rows, so this is scoped to the submission approval
    // just wrote — 0 seeded there, exactly EXPECTED_NUMERIC_FACTS after.
    const submissionFacts = await fixture.database.selectFrom('fact_value')
      .select(({ fn }) => fn.countAll<number>().as('n'))
      .where('submission_id', '=', SEED_IDS.submissions.unitA)
      .executeTakeFirstOrThrow();
    expect(Number(submissionFacts.n)).toBe(EXPECTED_NUMERIC_FACTS);

    // 3 — the words survived, read back through the approved render rather than
    // from the row the unit autosaved.
    expect(await approvedRenderCell(fixture, TEXT_CELL_ADDR)).toBe(WITNESS);
  }, 120_000);
});
