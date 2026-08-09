import { SEED_IDS, type TideDatabase } from '@tide/db';

import { PostgresOpeningBalanceRepository } from '../data/opening-balance.repository';
import type { OpeningBalanceLoadResult } from '../data/opening-balance.repository';
import { OpeningBalanceLoaderService } from '../opening-balance/loader.service';

const DEMO_OPENING_PERIOD_ID = SEED_IDS.months[2];
const DEMO_OPENING_VALID_FROM = '2026-03-01T08:00:00.000Z';
const DEMO_OPENING_REASON = 'Opening balance carried from the approved prior-period closing statement.';

/**
 * Prepare the March demo through the controlled opening-statement path. The
 * database seed supplies February's closing facts; this loader supplies the
 * matching current-period INPUT facts and their audit provenance.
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
    entries: [
      { entityId: SEED_IDS.parent, value: SEED_IDS.demoOpeningBalances.parent },
      { entityId: SEED_IDS.unitA, value: SEED_IDS.demoOpeningBalances.unitA },
      { entityId: SEED_IDS.unitB, value: SEED_IDS.demoOpeningBalances.unitB },
      { entityId: SEED_IDS.unitC, value: SEED_IDS.demoOpeningBalances.unitC },
    ].map(({ entityId, value }) => ({
      entityId,
      periodId: DEMO_OPENING_PERIOD_ID,
      indicatorId: SEED_IDS.indicators.cashOpening,
      scenarioId: SEED_IDS.scenarioPlan,
      dimTupleId: SEED_IDS.emptyTuple,
      fiscalYear: 2026,
      value,
      currencyCode: 'VND',
      validFrom: DEMO_OPENING_VALID_FROM,
      reason: DEMO_OPENING_REASON,
    })),
  });
}
