import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresIssuanceRepository } from '../src/data/issuance.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { loadDemoOpeningBalances } from '../src/demo/opening-balances';
import { publishDebtPlanWorkbook } from '../src/demo/publish-debt-plan';
import { publishDemoWorkbook } from '../src/demo/publish';
import { SubmissionCommitService } from '../src/submission/commit.service';
import type { DraftCellPatchInput } from '../src/submission/types';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const CASH_SHEET = 'Dòng tiền';
const DEBT_SHEET = 'Kế hoạch vay – trả nợ';
const ACTOR = { userId: 'dm1-unit-a', entityId: SEED_IDS.unitA } as const;

const DEMO_ENTITIES = [
  { entityId: SEED_IDS.parent, value: SEED_IDS.demoOpeningBalances.parent },
  { entityId: SEED_IDS.unitA, value: SEED_IDS.demoOpeningBalances.unitA },
  { entityId: SEED_IDS.unitB, value: SEED_IDS.demoOpeningBalances.unitB },
  { entityId: SEED_IDS.unitC, value: SEED_IDS.demoOpeningBalances.unitC },
] as const;

function columnName(offset: number): string {
  return String.fromCharCode('B'.charCodeAt(0) + offset);
}

/** Verbatim shape of `debt-plan.integration.test.ts`'s `cashDraftCells` — a
 * below-buffer cash-flow submission that `commit.submit` accepts with a
 * reason. */
function cashDraftCells(): DraftCellPatchInput[] {
  const cells: DraftCellPatchInput[] = [
    { sheetName: CASH_SHEET, cellRef: 'B32', rawValue: '0', valueType: 'NUMBER', reason: 'DM1 prior-closing fixture adjustment.' },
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

function valueAt(databaseValueMap: ReadonlyMap<string, unknown>, row: number): number | null {
  const entry = [...databaseValueMap.entries()].find(([key]) => key.endsWith(`!${row}:1`));
  if (!entry) throw new Error(`Expected a materialised value at workbook row ${row}.`);
  return entry[1] as number | null;
}

async function setUpDemo(fixture: TestDatabase, fileStore: InMemoryWorkbookFileStore, withDebtPlan: boolean): Promise<void> {
  await publishDemoWorkbook(fixture.database, fileStore);
  if (withDebtPlan) await publishDebtPlanWorkbook(fixture.database, fileStore);
}

/** Approve Unit A's `CASHFLOW_DEMO` submission for `periodId`, following the
 * issue -> patch -> submit -> transition -> approve order of
 * `debt-plan.integration.test.ts:82-156`. */
async function approveUnitACashflow(
  fixture: TestDatabase,
  fileStore: InMemoryWorkbookFileStore,
  periodId: string,
): Promise<void> {
  const issuance = new PostgresIssuanceRepository(fixture.database);
  const issued = await issuance.issue({
    tvId: SEED_IDS.templateVersion,
    periodId,
    scenarioId: SEED_IDS.scenarioPlan,
    hvId: SEED_IDS.hierarchy,
    tenantId: SEED_IDS.tenant,
    actor: 'dm1-prior-closing-issuer',
    now: new Date(),
  });
  const cashUnit = issued.issued.find((row) => row.entityId === SEED_IDS.unitA && row.kind === 'UNIT');
  if (!cashUnit) throw new Error('Expected an issued Unit A CASHFLOW_DEMO submission.');

  const submissionRepository = new PostgresSubmissionRepository(fixture.database, SEED_IDS.tenant);
  await submissionRepository.withTransaction((transaction) => transaction.patchDraftCells({
    submissionId: cashUnit.submissionId,
    actor: ACTOR,
    cells: cashDraftCells(),
  }));
  const commit = new SubmissionCommitService(submissionRepository, fileStore, createCalcEngine);
  await commit.submit(cashUnit.submissionId, ACTOR, 'DM1 prior-closing fixture is below the configured cash buffer.');
  await commit.transition(cashUnit.submissionId, ACTOR, 'UNDER_REVIEW', { roleCode: 'UNIT_APPROVER' });
  const approved = await commit.approve(cashUnit.submissionId, ACTOR, { roleCode: 'UNIT_APPROVER' });
  expect(approved.event).toMatchObject({ toState: 'APPROVED' });
}

describe('BRIEF-DM1 — the demo writes P−1\'s closing when it prepares a period', () => {
  describe('D1+D2 — P = 2026-10, first supported derived month', () => {
    let fixture: TestDatabase;
    let materialiser: BindingService;
    let watermark: Date;
    const periodId = SEED_IDS.months[9]!;

    beforeAll(async () => {
      fixture = await createTestDatabase();
      const fileStore = new InMemoryWorkbookFileStore();
      await setUpDemo(fixture, fileStore, true);
      await loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-10' });
      watermark = new Date();
      materialiser = new BindingService(
        PostgresBindingRepository.fromDatabase(fixture.database, SEED_IDS.tenant),
        fileStore,
      );
    }, 60_000);

    afterAll(async () => {
      await fixture?.cleanup();
    });

    it('D1: rejects today\'s main, which has no September closing so row 3 is empty', async () => {
      for (const { entityId, value } of DEMO_ENTITIES) {
        const materialised = await materialiser.materialise({
          tvId: SEED_IDS.templateVersion,
          entityId,
          periodId,
          scenarioId: SEED_IDS.scenarioPlan,
          watermark,
          evalContext: { today: '2026-10-02' },
        });
        const opening = valueAt(materialised.inputs, 30);
        const priorClosing = valueAt(materialised.inputs, 3);
        expect(opening).toBe(Number(value));
        expect(priorClosing).toBe(Number(value));
        expect((opening ?? 0) - (priorClosing ?? 0)).toBe(0);
      }
    }, 60_000);

    it('D2: rejects today\'s seed, whose November closing fills DEBT_PLAN offset 1', async () => {
      const materialised = await materialiser.materialise({
        tvId: SEED_IDS.debtTemplateVersion,
        entityId: SEED_IDS.parent,
        periodId,
        scenarioId: SEED_IDS.scenarioPlan,
        watermark,
        evalContext: { today: '2026-10-02' },
      });
      const closingRow = Array.from({ length: 6 }, (_, offset) => materialised.inputs.get(`${DEBT_SHEET}!3:${offset + 1}`));
      expect(closingRow).toEqual([null, null, null, null, null, null]);
    }, 60_000);
  });

  describe('D3 — P = 2026-12, the delivery default', () => {
    let fixture: TestDatabase;

    afterAll(async () => {
      await fixture?.cleanup();
    });

    it('holds the same reconciliation and empty DEBT_PLAN as D1/D2 at the actual delivery default', async () => {
      fixture = await createTestDatabase();
      const fileStore = new InMemoryWorkbookFileStore();
      await setUpDemo(fixture, fileStore, true);
      await loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-12' });
      const watermark = new Date();
      const materialiser = new BindingService(
        PostgresBindingRepository.fromDatabase(fixture.database, SEED_IDS.tenant),
        fileStore,
      );
      const periodId = SEED_IDS.months[11]!;

      for (const { entityId, value } of DEMO_ENTITIES) {
        const materialised = await materialiser.materialise({
          tvId: SEED_IDS.templateVersion,
          entityId,
          periodId,
          scenarioId: SEED_IDS.scenarioPlan,
          watermark,
          evalContext: { today: '2026-12-02' },
        });
        const opening = valueAt(materialised.inputs, 30);
        const priorClosing = valueAt(materialised.inputs, 3);
        expect(opening).toBe(Number(value));
        expect(priorClosing).toBe(Number(value));
        expect((opening ?? 0) - (priorClosing ?? 0)).toBe(0);
      }

      const debtMaterialised = await materialiser.materialise({
        tvId: SEED_IDS.debtTemplateVersion,
        entityId: SEED_IDS.parent,
        periodId,
        scenarioId: SEED_IDS.scenarioPlan,
        watermark,
        evalContext: { today: '2026-12-02' },
      });
      const closingRow = Array.from({ length: 6 }, (_, offset) => debtMaterialised.inputs.get(`${DEBT_SHEET}!3:${offset + 1}`));
      expect(closingRow).toEqual([null, null, null, null, null, null]);
    }, 60_000);
  });

  describe('D4 — P = 2027-01, crossing the fiscal year boundary', () => {
    let fixture: TestDatabase;

    afterAll(async () => {
      await fixture?.cleanup();
    });

    it('rejects month arithmetic that fails across the year and a grain-unpartitioned row lookup', async () => {
      fixture = await createTestDatabase();
      const fileStore = new InMemoryWorkbookFileStore();
      await setUpDemo(fixture, fileStore, false);
      await loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2027-01' });
      const watermark = new Date();
      const materialiser = new BindingService(
        PostgresBindingRepository.fromDatabase(fixture.database, SEED_IDS.tenant),
        fileStore,
      );
      const periodId = SEED_IDS.months2027[0]!;

      for (const { entityId, value } of DEMO_ENTITIES) {
        const materialised = await materialiser.materialise({
          tvId: SEED_IDS.templateVersion,
          entityId,
          periodId,
          scenarioId: SEED_IDS.scenarioPlan,
          watermark,
          evalContext: { today: '2027-01-02' },
        });
        const opening = valueAt(materialised.inputs, 30);
        const priorClosing = valueAt(materialised.inputs, 3);
        expect(opening).toBe(Number(value));
        expect(priorClosing).toBe(Number(value));
        expect((opening ?? 0) - (priorClosing ?? 0)).toBe(0);
      }
    }, 60_000);
  });

  describe('D5 — misuse: a P whose P−1 predates the supported window', () => {
    it('P = 2026-04 (P−1 = March, the fixed comparison period) throws, naming the reason', async () => {
      const fixture = await createTestDatabase();
      try {
        const fileStore = new InMemoryWorkbookFileStore();
        await setUpDemo(fixture, fileStore, false);
        await expect(loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-04' }))
          .rejects.toThrow(/2026-09-01/);
      } finally {
        await fixture.cleanup();
      }
    }, 60_000);

    it('P = 2026-09 (P−1 = August, inside March\'s DEBT_PLAN window) throws, naming the reason', async () => {
      const fixture = await createTestDatabase();
      try {
        const fileStore = new InMemoryWorkbookFileStore();
        await setUpDemo(fixture, fileStore, false);
        await expect(loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-09' }))
          .rejects.toThrow(/2026-09-01/);
      } finally {
        await fixture.cleanup();
      }
    }, 60_000);
  });

  describe('D6 — a November approval already writes a November closing', () => {
    it('refuses a December load, distinguishably from the D7-GAP refusal', async () => {
      const fixture = await createTestDatabase();
      try {
        const fileStore = new InMemoryWorkbookFileStore();
        await setUpDemo(fixture, fileStore, false);
        await loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-11' });
        await approveUnitACashflow(fixture, fileStore, SEED_IDS.months[10]!);

        await expect(loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-12' }))
          .rejects.toThrow(/2026-11/);
        // Distinguishable from the D7-GAP refusal in opening-balance.repository.ts,
        // which names a watermark and an approved submission, never a fact.
        await expect(loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-12' }))
          .rejects.toThrow(/cash-closing fact already exists/);
      } finally {
        await fixture.cleanup();
      }
    }, 120_000);
  });

  describe('D6b — an October approval already writes a November closing (its own month plus five)', () => {
    it('refuses a December load keyed on the closing at P−1, not on which month approved', async () => {
      const fixture = await createTestDatabase();
      try {
        const fileStore = new InMemoryWorkbookFileStore();
        await setUpDemo(fixture, fileStore, false);
        await loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-10' });
        await approveUnitACashflow(fixture, fileStore, SEED_IDS.months[9]!);

        await expect(loadDemoOpeningBalances(fixture.database, { demonstrationPeriodCode: '2026-12' }))
          .rejects.toThrow(/2026-11/);
      } finally {
        await fixture.cleanup();
      }
    }, 120_000);
  });
});
