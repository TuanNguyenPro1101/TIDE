import { afterEach, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishObjectiveRegisterWorkbook } from '../src/demo/publish-objective-register';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { createCalcEngine } from '@tide/calc-engine';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const SHEET = 'REGISTER';
const ACTOR = { userId: 'm4-register-preparer', entityId: SEED_IDS.unitA } as const;

const BASE_ROW = {
  OBJ_CODE: 'L1-UNIT-01',
  OBJ_OWNER: 'Neutral owner',
  OBJ_LEVEL_1: 'L1_ALPHA',
  OBJ_LEVEL_2: 'L2_ALPHA',
  OBJ_LEVEL_3: 'L3_ALPHA',
  OBJ_TCT_LINK: 'TCT-01',
  OBJ_MEASURE: 'MEASURE_ALPHA',
  OBJ_DETAIL: 'Neutral objective detail',
  OBJ_TARGET: 'Neutral target',
} as const;

const CELL_BY_INDICATOR = {
  OBJ_CODE: 'B',
  OBJ_OWNER: 'C',
  OBJ_LEVEL_1: 'D',
  OBJ_LEVEL_2: 'E',
  OBJ_LEVEL_3: 'F',
  OBJ_TCT_LINK: 'G',
  OBJ_MEASURE: 'H',
  OBJ_DETAIL: 'I',
  OBJ_TARGET: 'J',
} as const;

type IndicatorCode = keyof typeof BASE_ROW;
type Fixture = {
  readonly testDatabase: TestDatabase;
  readonly fileStore: InMemoryWorkbookFileStore;
  readonly submissionId: string;
};

async function createFixture(): Promise<Fixture> {
  const testDatabase = await createTestDatabase();
  const fileStore = new InMemoryWorkbookFileStore();
  await publishObjectiveRegisterWorkbook(testDatabase.database, fileStore, 'm4-register-publisher');
  const issued = await new PostgresIssuanceRepository(testDatabase.database).issue({
    tvId: SEED_IDS.objectiveRegisterTemplateVersion,
    periodId: SEED_IDS.year,
    scenarioId: SEED_IDS.scenarioPlan,
    hvId: SEED_IDS.hierarchy,
    tenantId: SEED_IDS.tenant,
    actor: 'm4-register-issuer',
    now: new Date(),
  });
  const submission = issued.issued.find((row) => row.kind === 'UNIT' && row.entityId === SEED_IDS.unitA);
  if (!submission) throw new Error('The register fixture did not issue a Unit A submission.');
  return { testDatabase, fileStore, submissionId: submission.submissionId };
}

function patchCells(
  row: number,
  values: Partial<Record<IndicatorCode, string>> = BASE_ROW,
): readonly {
  readonly sheetName: string;
  readonly cellRef: string;
  readonly rawValue: string;
  readonly valueType: 'TEXT';
  readonly reason: null;
}[] {
  return (Object.entries(values) as [IndicatorCode, string][]) .map(([indicatorCode, rawValue]) => ({
    sheetName: SHEET,
    cellRef: `${CELL_BY_INDICATOR[indicatorCode]}${row}`,
    rawValue,
    valueType: 'TEXT',
    reason: null,
  }));
}

async function submit(fixture: Fixture): Promise<void> {
  const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: fixture.submissionId,
    actor: ACTOR,
    cells: patchCells(2),
  }));
  await new SubmissionCommitService(repository, fixture.fileStore, createCalcEngine)
    .submit(fixture.submissionId, ACTOR);
}

async function submitRows(
  fixture: Fixture,
  rows: readonly { row: number; values: Partial<Record<IndicatorCode, string>> }[],
): Promise<void> {
  const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
  await repository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: fixture.submissionId,
    actor: ACTOR,
    cells: rows.flatMap(({ row, values }) => patchCells(row, values)),
  }));
  await new SubmissionCommitService(repository, fixture.fileStore, createCalcEngine)
    .submit(fixture.submissionId, ACTOR);
}

describe('M4 objective register submit validators', () => {
  let fixture: Fixture | undefined;

  afterEach(async () => {
    await fixture?.testDatabase.cleanup();
    fixture = undefined;
  });

  it('accepts a wholly blank row among filled rows', async () => {
    fixture = await createFixture();
    await expect(submit(fixture)).resolves.toBeUndefined();
  }, 120_000);

  it.each([
    ['OBJ_CODE', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_OWNER', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_LEVEL_1', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_LEVEL_2', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_LEVEL_3', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_MEASURE', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_DETAIL', 'REGISTRATION_ROW_INCOMPLETE'],
    ['OBJ_TARGET', 'REGISTRATION_ROW_INCOMPLETE'],
  ] as const)('refuses a row missing %s at submit', async (missingIndicator, expectedCode) => {
    fixture = await createFixture();
    const values: Partial<Record<IndicatorCode, string>> = { ...BASE_ROW };
    delete values[missingIndicator];
    await expect(submitRows(fixture, [{ row: 2, values }])).rejects.toMatchObject({ code: expectedCode });
  }, 120_000);

  it('refuses a TCT-link-only row at submit', async () => {
    fixture = await createFixture();
    await expect(submitRows(fixture, [{ row: 2, values: { OBJ_TCT_LINK: 'TCT-ONLY' } }]))
      .rejects.toMatchObject({ code: 'REGISTRATION_ROW_INCOMPLETE' });
  }, 120_000);

  it('accepts one objective code with two measures', async () => {
    fixture = await createFixture();
    await expect(submitRows(fixture, [
      { row: 2, values: BASE_ROW },
      {
        row: 3,
        values: {
          ...BASE_ROW,
          OBJ_MEASURE: 'MEASURE_BETA',
          OBJ_DETAIL: 'Second neutral detail',
        },
      },
    ])).resolves.toBeUndefined();
  }, 120_000);

  it('refuses a partial row with no objective code at submit', async () => {
    fixture = await createFixture();
    const values: Partial<Record<IndicatorCode, string>> = { ...BASE_ROW };
    delete values.OBJ_CODE;
    await expect(submitRows(fixture, [{ row: 2, values }]))
      .rejects.toMatchObject({ code: 'REGISTRATION_ROW_INCOMPLETE' });
  }, 120_000);

  it('refuses duplicate objective code and measure pairs with the measure parameter', async () => {
    fixture = await createFixture();
    await expect(submitRows(fixture, [
      { row: 2, values: BASE_ROW },
      { row: 3, values: { ...BASE_ROW, OBJ_DETAIL: 'Second neutral detail' } },
    ])).rejects.toMatchObject({
      code: 'OBJECTIVE_CODE_DUPLICATE',
      params: {
        measure: 'MEASURE_ALPHA',
        cell: 'REGISTER!B3',
        firstCell: 'REGISTER!B2',
      },
    });
  }, 120_000);

  it('refuses a malformed objective code at submit', async () => {
    fixture = await createFixture();
    await expect(submitRows(fixture, [{
      row: 2,
      values: { ...BASE_ROW, OBJ_CODE: 'MALFORMED' },
    }])).rejects.toMatchObject({ code: 'OBJECTIVE_CODE_MALFORMED' });
  }, 120_000);

  it('reports one non-blocking warning for the unlinked filled row and still submits and approves', async () => {
    fixture = await createFixture();
    const repository = new PostgresSubmissionRepository(fixture.testDatabase.database, SEED_IDS.tenant);
    await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: fixture!.submissionId,
      actor: ACTOR,
      cells: [
        ...patchCells(2, BASE_ROW),
        ...patchCells(3, { ...BASE_ROW, OBJ_CODE: 'L1-UNIT-02', OBJ_TCT_LINK: '' }),
      ],
    }));

    const materialised = await new BindingService(
      PostgresBindingRepository.fromDatabase(fixture.testDatabase.database, SEED_IDS.tenant),
      fixture.fileStore,
    ).materialise({
      tvId: SEED_IDS.objectiveRegisterTemplateVersion,
      entityId: SEED_IDS.unitA,
      periodId: SEED_IDS.year,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: new Date('2026-02-01T00:00:00.000Z'),
      evalContext: { today: '2026-02-01' },
    });
    const warnings = materialised.issues.filter((issue) => issue.code === 'OBJECTIVE_TCT_LINK_MISSING');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      severity: 'WARNING',
      sheetName: SHEET,
      cellRef: 'G3',
      messageKey: 'binding.materialise.objectiveTctLinkMissing',
    });

    const service = new SubmissionCommitService(repository, fixture.fileStore, createCalcEngine);
    await expect(service.submit(fixture.submissionId, ACTOR)).resolves.toBeDefined();
    await service.transition(fixture.submissionId, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await expect(service.approve(fixture.submissionId, ACTOR, { roleCode: 'UNIT_APPROVER' }))
      .resolves.toBeDefined();
  }, 120_000);

});
