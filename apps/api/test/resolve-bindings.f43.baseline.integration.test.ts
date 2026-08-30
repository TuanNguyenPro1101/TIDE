import { execFileSync } from 'node:child_process';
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
  assertResolverSourceIdentity,
  captureResolverBaseline,
  F43_BASELINE_DIRECTORY,
  type F43ResolverBaseline,
  readResolverBaseline,
  writeResolverBaseline,
} from './measurements/resolve-bindings.f43.baseline';
import { createTestDatabase } from './support/test-database';

const WATERMARK = new Date('2026-12-31T23:59:59.000Z');

function sourceRevision(): string {
  return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
}

async function entityEdgeStatistics(database: import('@tide/db').TideDatabase) {
  const result = await sql<{
    readonly last_analyze: Date | null;
    readonly last_autoanalyze: Date | null;
  }>`
    SELECT last_analyze, last_autoanalyze
    FROM pg_stat_user_tables
    WHERE relname = 'entity_edge'
  `.execute(database);
  if (result.rows.length !== 1) throw new Error('entity_edge statistics row was not found.');
  return result.rows[0]!;
}

type ResolverCaseInput = {
  readonly templateVersionId: string;
  readonly bindingCount: number;
  readonly input: import('./measurements/resolve-bindings.measurement-support').ResolveBindingsInput;
};

async function resolverCaseInput(
  database: import('@tide/db').TideDatabase,
  templateVersionId: string,
): Promise<ResolverCaseInput> {
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const bindings = await repository.getBindings(templateVersionId, SEED_IDS.tenant);
  return {
    templateVersionId,
    bindingCount: bindings.length,
    input: {
      tenantId: SEED_IDS.tenant,
      entityId: SEED_IDS.parent,
      periodId: SEED_IDS.months[0],
      bindings,
      scenarioId: SEED_IDS.scenarioPlan,
      watermark: WATERMARK,
    },
  };
}

async function captureState(
  database: import('@tide/db').TideDatabase,
  input: ResolverCaseInput['input'],
  state: 'unanalysed' | 'analysed',
) {
  const statisticsBefore = await entityEdgeStatistics(database);
  if (state === 'unanalysed') {
    expect(statisticsBefore.last_analyze).toBeNull();
    expect(statisticsBefore.last_autoanalyze).toBeNull();
  } else {
    expect(statisticsBefore.last_analyze).not.toBeNull();
  }
  const capture = await captureResolverBaseline(database, input);
  const statisticsAfter = await entityEdgeStatistics(database);
  const observedState: 'unanalysed' | 'analysed' | null = statisticsAfter.last_analyze === null && statisticsAfter.last_autoanalyze === null
    ? 'unanalysed'
    : statisticsAfter.last_analyze === null
      ? null
      : 'analysed';
  expect(observedState).toBe(state);
  if (observedState === null) throw new Error('entity_edge statistics state was indeterminate.');
  return { ...capture, statisticsState: observedState };
}

function capturedCase(
  input: ResolverCaseInput,
  caseName: F43ResolverBaseline['caseName'],
  states: F43ResolverBaseline['states'],
): F43ResolverBaseline {
  return {
    schemaVersion: 1,
    diagnostic: 'F43',
    sourceRevision: sourceRevision(),
    caseName,
    templateVersionId: input.templateVersionId,
    bindingCount: input.bindingCount,
    states,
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
      const cashflowInput = await resolverCaseInput(database, SEED_IDS.templateVersion);
      const debtPlanInput = await resolverCaseInput(database, SEED_IDS.debtTemplateVersion);
      const cashflowUnanalysed = await captureState(database, cashflowInput.input, 'unanalysed');
      const debtPlanUnanalysed = await captureState(database, debtPlanInput.input, 'unanalysed');
      await sql.raw('ANALYZE entity_edge').execute(database);
      const cashflowAnalysed = await captureState(database, cashflowInput.input, 'analysed');
      const debtPlanAnalysed = await captureState(database, debtPlanInput.input, 'analysed');
      const cashflow = capturedCase(cashflowInput, 'cashflow', { unanalysed: cashflowUnanalysed, analysed: cashflowAnalysed });
      const debtPlan = capturedCase(debtPlanInput, 'debt-plan', { unanalysed: debtPlanUnanalysed, analysed: debtPlanAnalysed });

      if (process.env.F43_CAPTURE_BASELINE === '1') {
        mkdirSync(F43_BASELINE_DIRECTORY, { recursive: true });
        writeResolverBaseline(cashflow);
        writeResolverBaseline(debtPlan);
      } else {
        const cashflowBaseline = readResolverBaseline('cashflow');
        assertResolverBaseline(cashflowBaseline, cashflow);
        if (process.env.F44_G0_SOURCE_IDENTITY === '1') assertResolverSourceIdentity(cashflowBaseline, cashflow);
        if (process.env.F44_CAPTURE_DEBT_PLAN_BASELINE === '1') {
          writeResolverBaseline(debtPlan);
        } else {
          const debtPlanBaseline = readResolverBaseline('debt-plan');
          expect(debtPlanBaseline.states.unanalysed.statisticsState).toBe('unanalysed');
          expect(debtPlanBaseline.states.analysed.statisticsState).toBe('analysed');
          assertResolverBaseline(debtPlanBaseline, debtPlan);
          if (process.env.F44_G0_SOURCE_IDENTITY === '1') assertResolverSourceIdentity(debtPlanBaseline, debtPlan);
        }
      }

      expect(cashflow.bindingCount).toBe(101);
      expect(debtPlan.bindingCount).toBeGreaterThan(0);
    } finally {
      await testDatabase.cleanup();
    }
  }, 120_000);
});
