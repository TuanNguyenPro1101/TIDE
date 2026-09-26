import { SEED_IDS, writeDemoPriorPeriodClosing, type TideDatabase } from '@tide/db';

import { PostgresOpeningBalanceRepository } from '../data/opening-balance.repository';
import type { OpeningBalanceLoadResult } from '../data/opening-balance.repository';
import { OpeningBalanceLoaderService } from '../opening-balance/loader.service';

export interface DemoOpeningBalanceOptions {
  readonly demonstrationPeriodCode: string;
}

async function demonstrationPeriodId(
  database: TideDatabase,
  code: string,
): Promise<string> {
  const row = await database
    .selectFrom('period')
    .select('period_id')
    .where('tenant_id', '=', SEED_IDS.tenant)
    .where('code', '=', code)
    .executeTakeFirst();
  if (!row) throw new Error(`The demo period ${code} was not found in the seeded period table.`);
  return row.period_id;
}

/**
 * Prepare March and the derived demonstration period through the controlled
 * opening-statement path. The database seed supplies each prior month's closing facts;
 * this loader supplies the matching current-period INPUT facts and their audit
 * provenance.
 */
export async function loadDemoOpeningBalances(
  database: TideDatabase,
  options: DemoOpeningBalanceOptions,
): Promise<OpeningBalanceLoadResult> {
  if (options.demonstrationPeriodCode === '2026-03') {
    throw new Error('The derived demo period must differ from the fixed March comparison period.');
  }
  const demonstrationId = await demonstrationPeriodId(database, options.demonstrationPeriodCode);
  const periods = [
    { periodId: SEED_IDS.months[2], code: '2026-03' },
    { periodId: demonstrationId, code: options.demonstrationPeriodCode },
  ] as const;
  const service = new OpeningBalanceLoaderService(
    new PostgresOpeningBalanceRepository(database),
  );
  // valid_from orders recordings at one fact coordinate. The period is already
  // part of that coordinate, so a future period must still be recorded now.
  const recordedAt = new Date().toISOString();
  // BRIEF-DM1 — before the opening load, write the derived period's P−1
  // closing. Only the derived period needs this: March's prior period
  // (February) already carries a seeded closing that this round does not
  // touch.
  await writeDemoPriorPeriodClosing(database, { periodId: demonstrationId, recordedAt });
  return service.load({
    tenantId: SEED_IDS.tenant,
    actor: 'seed-demo-opening-loader',
    approvedBy: 'seed-demo-opening-approver',
    entries: periods.flatMap(({ periodId, code }) => [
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
      fiscalYear: Number(code.slice(0, 4)),
      value,
      currencyCode: 'VND',
      validFrom: recordedAt,
      reason: `Số dư đầu kỳ kỳ ${code} lấy từ số dư kỳ trước đã được phê duyệt.`,
    }))),
  });
}
