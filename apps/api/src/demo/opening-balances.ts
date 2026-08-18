import { SEED_IDS, type TideDatabase } from '@tide/db';

import { PostgresOpeningBalanceRepository } from '../data/opening-balance.repository';
import type { OpeningBalanceLoadResult } from '../data/opening-balance.repository';
import { OpeningBalanceLoaderService } from '../opening-balance/loader.service';

const DEMO_OPENING_PERIODS = [
  {
    periodId: SEED_IDS.months[2],
    validFrom: '2026-03-01T08:00:00.000Z',
    reason: 'Số dư đầu kỳ tháng 03 lấy từ số dư cuối kỳ tháng 02 đã được phê duyệt.',
  },
  {
    periodId: SEED_IDS.months[11],
    validFrom: '2026-12-01T08:00:00.000Z',
    reason: 'Số dư đầu kỳ tháng 12 lấy từ số dư cuối kỳ tháng 11 đã được phê duyệt.',
  },
] as const;

/**
 * Prepare the March and December demos through the controlled opening-
 * statement path. The database seed supplies each prior month's closing facts;
 * this loader supplies the matching current-period INPUT facts and their audit
 * provenance.
 */
export async function loadDemoOpeningBalances(
  database: TideDatabase,
): Promise<OpeningBalanceLoadResult> {
  const service = new OpeningBalanceLoaderService(
    new PostgresOpeningBalanceRepository(database),
  );
  return service.load({
    tenantId: SEED_IDS.tenant,
    actor: 'seed-demo-opening-loader',
    approvedBy: 'seed-demo-opening-approver',
    entries: DEMO_OPENING_PERIODS.flatMap(({ periodId, validFrom, reason }) => [
      { entityId: SEED_IDS.parent, value: SEED_IDS.demoOpeningBalances.parent },
      { entityId: SEED_IDS.unitA, value: SEED_IDS.demoOpeningBalances.unitA },
      { entityId: SEED_IDS.unitB, value: SEED_IDS.demoOpeningBalances.unitB },
      { entityId: SEED_IDS.unitC, value: SEED_IDS.demoOpeningBalances.unitC },
    ].map(({ entityId, value }) => ({
      entityId,
      periodId,
      indicatorId: SEED_IDS.indicators.cashOpening,
      scenarioId: SEED_IDS.scenarioPlan,
      dimTupleId: SEED_IDS.emptyTuple,
      fiscalYear: 2026,
      value,
      currencyCode: 'VND',
      validFrom,
      reason,
    }))),
  });
}
