import { mkdirSync } from 'node:fs';

import { SEED_IDS } from '@tide/db';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresBindingRepository } from '../src/data/binding.repository';
import { loadDemoOpeningBalances } from '../src/demo/opening-balances';
import { publishDebtPlanWorkbook } from '../src/demo/publish-debt-plan';
import { publishDemoWorkbook } from '../src/demo/publish';
import {
  assertResolverBaseline,
  captureResolverBaseline,
  F43_BASELINE_DIRECTORY,
  type F43ResolverBaseline,
  readResolverBaseline,
  writeResolverBaseline,
} from './measurements/resolve-bindings.f43.baseline';
import { createTestDatabase } from './support/test-database';

const SOURCE_REVISION = 'ff9f95b';
const WATERMARK = new Date('2026-12-31T23:59:59.000Z');

async function captureCase(
  database: import('@tide/db').TideDatabase,
  templateVersionId: string,
  caseName: F43ResolverBaseline['caseName'],
): Promise<F43ResolverBaseline> {
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const bindings = await repository.getBindings(templateVersionId, SEED_IDS.tenant);
  const input = {
    tenantId: SEED_IDS.tenant,
    entityId: SEED_IDS.parent,
    periodId: SEED_IDS.months[0],
    bindings,
    scenarioId: SEED_IDS.scenarioPlan,
    watermark: WATERMARK,
  } as const;
  const unanalysed = await captureResolverBaseline(database, input);
  await sql.raw('ANALYZE entity_edge').execute(database);
  const analysed = await captureResolverBaseline(database, input);
  return {
    schemaVersion: 1,
    diagnostic: 'F43',
    sourceRevision: SOURCE_REVISION,
    caseName,
    templateVersionId,
    bindingCount: bindings.length,
    states: { unanalysed, analysed },
  };
}

describe('F43 committed seeded resolver baselines', () => {
  it('matches the committed cashflow and debt-plan before states with input witnesses', async () => {
    const testDatabase = await createTestDatabase();
    try {
      const { database } = testDatabase;
      const fileStore = new InMemoryWorkbookFileStore();
      await publishDemoWorkbook(database, fileStore);
      await publishDebtPlanWorkbook(database, fileStore);
      await loadDemoOpeningBalances(database, { demonstrationPeriodCode: '2026-12' });

      for (const table of ['tenant', 'entity', 'period', 'indicator', 'fact_value']) {
        await sql.raw(`ANALYZE ${table}`).execute(database);
      }
      const cashflow = await captureCase(database, SEED_IDS.templateVersion, 'cashflow');
      const debtPlan = await captureCase(database, SEED_IDS.debtTemplateVersion, 'debt-plan');

      if (process.env.F43_CAPTURE_BASELINE === '1') {
        mkdirSync(F43_BASELINE_DIRECTORY, { recursive: true });
        writeResolverBaseline(cashflow);
        writeResolverBaseline(debtPlan);
      } else {
        assertResolverBaseline(readResolverBaseline('cashflow'), cashflow);
        assertResolverBaseline(readResolverBaseline('debt-plan'), debtPlan);
      }

      expect(cashflow.bindingCount).toBe(101);
      expect(debtPlan.bindingCount).toBeGreaterThan(0);
    } finally {
      await testDatabase.cleanup();
    }
  }, 120_000);
});
