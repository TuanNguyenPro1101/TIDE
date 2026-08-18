import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { BindingService } from '../src/binding/binding.service';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { loadDemoOpeningBalances } from '../src/demo/opening-balances';
import { publishDemoWorkbook } from '../src/demo/publish';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const DEMO_PERIODS = [
  { periodId: SEED_IDS.months[2], watermark: '2026-03-02T08:00:00.000Z', today: '2026-03-02' },
  { periodId: SEED_IDS.months[11], watermark: '2026-12-02T08:00:00.000Z', today: '2026-12-02' },
] as const;
const DEMO_ENTITIES = [
  { entityId: SEED_IDS.parent, value: SEED_IDS.demoOpeningBalances.parent },
  { entityId: SEED_IDS.unitA, value: SEED_IDS.demoOpeningBalances.unitA },
  { entityId: SEED_IDS.unitB, value: SEED_IDS.demoOpeningBalances.unitB },
  { entityId: SEED_IDS.unitC, value: SEED_IDS.demoOpeningBalances.unitC },
] as const;

function valueAt(databaseValueMap: ReadonlyMap<string, unknown>, row: number): number {
  const entry = [...databaseValueMap.entries()].find(([key]) => key.endsWith(`!${row}:1`));
  if (!entry || typeof entry[1] !== 'number') {
    throw new Error(`Expected a numeric materialised value at workbook row ${row}.`);
  }
  return entry[1];
}

describe('demo opening balance bootstrap against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let database: TideDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    database = testDatabase.database;
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('loads both demo periods through the controlled path and reconciles each B31 to its prior B4', async () => {
    const result = await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });
    expect(result.factIds).toHaveLength(DEMO_ENTITIES.length * DEMO_PERIODS.length);

    const { rows: loadedFacts } = await sql<{
      entity_id: string;
      value_num: string;
      source_type: string;
      submission_id: string | null;
      snapshot_id: string | null;
    }>`
      SELECT entity_id, value_num::text, source_type, submission_id, snapshot_id
        FROM fact_value
       WHERE tenant_id = ${SEED_IDS.tenant}::uuid
         AND indicator_id = ${SEED_IDS.indicators.cashOpening}::uuid
         AND created_by = 'seed-demo-opening-loader'
       ORDER BY entity_id
    `.execute(database);
    expect(loadedFacts).toHaveLength(DEMO_ENTITIES.length * DEMO_PERIODS.length);
    expect(loadedFacts.every((fact) => (
      fact.source_type === 'INPUT'
      && fact.submission_id === null
      && fact.snapshot_id === null
    ))).toBe(true);

    const repository = new PostgresSubmissionRepository(database, SEED_IDS.tenant);
    const materialiser = new BindingService(repository.bindingRepository, fileStore);
    for (const { periodId, watermark, today } of DEMO_PERIODS) {
      for (const { entityId, value } of DEMO_ENTITIES) {
        const materialised = await materialiser.materialise({
          tvId: SEED_IDS.templateVersion,
          entityId,
          periodId,
          scenarioId: SEED_IDS.scenarioPlan,
          watermark: new Date(watermark),
          evalContext: { today },
        });
        const openingBalance = valueAt(materialised.inputs, 30);
        const priorClosingBalance = valueAt(materialised.inputs, 3);
        expect(openingBalance).toBe(Number(value));
        expect(priorClosingBalance).toBe(Number(value));
        expect(openingBalance - priorClosingBalance).toBe(0);
      }
    }
  }, 60_000);
});
