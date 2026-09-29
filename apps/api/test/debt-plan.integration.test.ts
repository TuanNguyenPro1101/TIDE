import { afterEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { BindingService } from '../src/binding/binding.service';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { loadDemoOpeningBalances } from '../src/demo/opening-balances';
import { publishDebtPlanWorkbook } from '../src/demo/publish-debt-plan';
import { publishDemoWorkbook } from '../src/demo/publish';
import { XlsxExportGenerator } from '../src/export/generator';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import type { DraftCellPatchInput } from '../src/submission/types';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const CASH_SHEET = 'Dòng tiền';
const DEBT_SHEET = 'Kế hoạch vay – trả nợ';
const PERIOD_ID = SEED_IDS.months[2];
const ACTOR = { userId: 'j2-unit-a', entityId: SEED_IDS.unitA } as const;

function columnName(offset: number): string {
  return String.fromCharCode('B'.charCodeAt(0) + offset);
}

function cashDraftCells(): DraftCellPatchInput[] {
  const cells: DraftCellPatchInput[] = [
    { sheetName: CASH_SHEET, cellRef: 'B32', rawValue: '0', valueType: 'NUMBER', reason: 'J2 cross-form fixture adjustment.' },
  ];
  for (let offset = 0; offset < 6; offset += 1) {
    const column = columnName(offset);
    cells.push(
      { sheetName: CASH_SHEET, cellRef: `${column}7`, rawValue: String(100000000 + offset * 1000000), valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}8`, rawValue: '0', valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}9`, rawValue: '0', valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}10`, rawValue: '0', valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}11`, rawValue: '0', valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}15`, rawValue: '0', valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}16`, rawValue: '0', valueType: 'NUMBER', reason: null },
      { sheetName: CASH_SHEET, cellRef: `${column}20`, rawValue: '0', valueType: 'NUMBER', reason: null },
    );
  }
  return cells;
}

function debtDraftCells(): DraftCellPatchInput[] {
  return Array.from({ length: 6 }, (_, offset) => ({
    sheetName: DEBT_SHEET,
    cellRef: `${columnName(offset)}10`,
    rawValue: String((offset + 1) * 10000000),
    valueType: 'NUMBER' as const,
    reason: null,
  }));
}

async function materialiseDebt(
  database: TestDatabase['database'],
  fileStore: InMemoryWorkbookFileStore,
) {
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  return new BindingService(repository, fileStore).materialise({
    tvId: SEED_IDS.debtTemplateVersion,
    entityId: SEED_IDS.unitA,
    periodId: PERIOD_ID,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: new Date('2027-01-01T00:00:00.000Z'),
    evalContext: { today: '2026-03-01' },
  });
}

describe('J2 debt plan reads approved cash-flow facts', () => {
  const fixtures: TestDatabase[] = [];

  afterEach(async () => {
    while (fixtures.length > 0) await fixtures.pop()!.cleanup();
  });

  it('approves a derived-period cash submission before that period begins', async () => {
    const fixture = await createTestDatabase();
    fixtures.push(fixture);
    const { database } = fixture;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);

    // The period must still be in the future when this runs, or the fixture
    // stops discriminating: a past-dated period is visible to a now-watermark
    // whichever way the loader dates its row. Pinning a month literal made
    // this test both blind and self-reddening on 2026-09-01.
    const { rows: seededMonths } = await sql<{
      period_id: string;
      code: string;
      start_date: Date;
    }>`
      SELECT period_id, code, start_date
        FROM period
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND grain = 'MONTH'
       ORDER BY start_date
    `.execute(database);
    const futurePeriod = seededMonths.find((month) =>
      month.code !== '2026-03' && month.start_date.getTime() > Date.now());
    expect(
      futurePeriod,
      'no seeded month starts in the future; working_calendar ends 2027-01-31 and the demo refuses to start past it',
    ).toBeDefined();

    const loadStartedAt = new Date();
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: futurePeriod!.code });
    const loadFinishedAt = new Date();
    const periodId = futurePeriod!.period_id;
    const issuance = new PostgresIssuanceRepository(database);
    const issued = await issuance.issue({
      tvId: SEED_IDS.templateVersion,
      periodId,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      tenantId: SEED_IDS.tenant,
      actor: 'future-period-fixture-issuer',
      now: new Date(),
    });
    const cashUnit = issued.issued.find((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT');
    expect(cashUnit).toBeDefined();

    const submissionRepository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: cashUnit!.submissionId,
      actor: ACTOR,
      cells: cashDraftCells(),
    }));
    const commit = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);
    await commit.submit(
      cashUnit!.submissionId,
      ACTOR,
      'Future-period approval fixture is below the configured cash buffer.',
    );
    await commit.transition(cashUnit!.submissionId, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    const approved = await commit.approve(cashUnit!.submissionId, ACTOR, { roleCode: 'UNIT_APPROVER' });

    expect(approved.event).toMatchObject({ toState: 'APPROVED' });
    const { rows: [opening] } = await sql<{ valid_from: Date }>`
      SELECT valid_from
        FROM fact_value
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND entity_id = ${SEED_IDS.unitA}::uuid
         AND period_id = ${periodId}::uuid
         AND indicator_id = ${SEED_IDS.indicators.cashOpening}::uuid
         AND source_type = 'INPUT'
         AND component_key = 'opening-balance'
    `.execute(database);
    expect(opening?.valid_from.getTime()).toBeGreaterThanOrEqual(loadStartedAt.getTime());
    expect(opening?.valid_from.getTime()).toBeLessThanOrEqual(loadFinishedAt.getTime());
    expect(opening?.valid_from.getTime()).toBeLessThan(futurePeriod!.start_date.getTime());
  }, 120_000);

  it('keeps rows 4 and 6 empty before cash approval, then reads all six closing balances', async () => {
    const fixture = await createTestDatabase();
    fixtures.push(fixture);
    const { database } = fixture;
    const fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    await publishDebtPlanWorkbook(database, fileStore);
    await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });

    const issuance = new PostgresIssuanceRepository(database);
    const issueInput = {
      periodId: PERIOD_ID,
      scenarioId: SEED_IDS.scenarioPlan,
      hvId: SEED_IDS.hierarchy,
      now: new Date(),
    } as const;
    const cash = await issuance.issue({
      tvId: SEED_IDS.templateVersion,
      ...issueInput,
      tenantId: SEED_IDS.tenant,
      actor: 'j2-issuer',
    });
    const debt = await issuance.issue({
      tvId: SEED_IDS.debtTemplateVersion,
      ...issueInput,
      tenantId: SEED_IDS.tenant,
      actor: 'j2-issuer',
    });
    const cashUnit = cash.issued.find((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT');
    const debtUnit = debt.issued.find((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT');
    expect(cashUnit).toBeDefined();
    expect(debtUnit).toBeDefined();

    const beforeApproval = await materialiseDebt(database, fileStore);
    expect(beforeApproval.inputs.get(`${DEBT_SHEET}!3:1`)).toBeNull();
    expect(beforeApproval.inputs.get(`${DEBT_SHEET}!5:1`)).toBeNull();
    // J1 deliberately seeds the minimum-buffer source row. It is therefore
    // available before approval; the cash closing and funding-need rows are
    // the cross-form values this fixture proves.
    expect(beforeApproval.inputs.get(`${DEBT_SHEET}!4:1`)).toBeGreaterThan(0);

    const submissionRepository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: cashUnit!.submissionId,
      actor: ACTOR,
      cells: cashDraftCells(),
    }));
    const commit = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);
    await commit.submit(
      cashUnit!.submissionId,
      ACTOR,
      'Cross-form cash fixture is below the configured cash buffer.',
    );
    await commit.transition(cashUnit!.submissionId, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await commit.approve(cashUnit!.submissionId, ACTOR, { roleCode: 'UNIT_APPROVER' });

    const closingRows = await sql<{ period_id: string; value_num: string }>`
      SELECT period_id, value_num::text
        FROM fact_value
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND submission_id = ${sql.raw(`'${cashUnit!.submissionId}'::uuid`)}
         AND indicator_id = ${sql.raw(`'${SEED_IDS.indicators.cashClosing}'::uuid`)}
         AND source_type = 'DERIVED'
         AND component_key = 'closing-balance'
       ORDER BY period_id
    `.execute(database);
    expect(closingRows.rows).toHaveLength(6);
    const expectedClosing = closingRows.rows.map((row) => Number(row.value_num));
    const fundingRows = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_value
       WHERE tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND submission_id = ${sql.raw(`'${cashUnit!.submissionId}'::uuid`)}
         AND indicator_id = ${sql.raw(`'${SEED_IDS.indicators.cashFundingNeed}'::uuid`)}
         AND source_type = 'DERIVED'
         AND component_key = 'funding-need'
       ORDER BY period_id
    `.execute(database);
    expect(fundingRows.rows).toHaveLength(6);
    const expectedFunding = fundingRows.rows.map((row) => Number(row.value_num));

    const afterApproval = await materialiseDebt(database, fileStore);
    const actualClosing = Array.from({ length: 6 }, (_, offset) => (
      afterApproval.inputs.get(`${DEBT_SHEET}!3:${offset + 1}`)
    ));
    expect(actualClosing).toEqual(expectedClosing);
    const actualFunding = Array.from({ length: 6 }, (_, offset) => (
      afterApproval.inputs.get(`${DEBT_SHEET}!5:${offset + 1}`)
    ));
    expect(actualFunding).toEqual(expectedFunding);

    const debtSubmissionRepository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    await debtSubmissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: debtUnit!.submissionId,
      actor: ACTOR,
      cells: debtDraftCells(),
    }));
    const debtCommit = new SubmissionCommitService(debtSubmissionRepository, fileStore, createCalcEngine);
    // No comment on purpose. This form displays the shortfall CASHFLOW_DEMO
    // owns and explained; charging a second explanation here would be a toll
    // on a number this form cannot change.
    await debtCommit.submit(debtUnit!.submissionId, ACTOR);
    await debtCommit.transition(debtUnit!.submissionId, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
    await debtCommit.approve(debtUnit!.submissionId, ACTOR, { roleCode: 'UNIT_APPROVER' });

    const debtClosingRows = await sql<{ period_id: string; value_num: string }>`
      SELECT fact.period_id, fact.value_num::text
        FROM fact_value fact
        JOIN period ON period.period_id = fact.period_id AND period.tenant_id = fact.tenant_id
       WHERE fact.tenant_id = ${sql.raw(`'${SEED_IDS.tenant}'::uuid`)}
         AND fact.submission_id = ${sql.raw(`'${debtUnit!.submissionId}'::uuid`)}
         AND fact.indicator_id = ${sql.raw(`'${SEED_IDS.indicators.debtClosing}'::uuid`)}
         AND fact.source_type = 'DERIVED'
         AND fact.component_key = 'debt-closing'
       ORDER BY period.start_date, period.period_id
    `.execute(database);
    expect(debtClosingRows.rows).toHaveLength(6);
    expect(debtClosingRows.rows.map((row) => row.period_id)).toEqual(SEED_IDS.months.slice(2, 8));
    expect(new Set(debtClosingRows.rows.map((row) => row.period_id)).size).toBe(6);

    const debtXlsx = await new XlsxExportGenerator(
      new PostgresSubmissionRepositoryFactory(database),
      fileStore,
      createCalcEngine,
    ).generate({ tenantId: SEED_IDS.tenant, submissionId: debtUnit!.submissionId });
    const debtSheet = XLSX.read(debtXlsx, { type: 'buffer', cellNF: true }).Sheets[DEBT_SHEET];
    // B14 = B10 - B6 = 10,000,000 - 789,002,023 = -779,002,023.
    // B6 is the funding need produced by the approved cash-flow fixture;
    // the explicit arithmetic keeps this display-only expectation reviewable.
    // The formula is display-only, so its explicit template format—not a
    // binding—must make it read like the money cells above.
    expect(debtSheet?.B14?.v).toBe(-779002023);
    expect(debtSheet?.B14?.z).toBe('[$VND] #,##0;[$VND] -#,##0');
    expect(debtSheet?.B14?.w).toBe('VND -779,002,023');
  }, 120_000);
});
