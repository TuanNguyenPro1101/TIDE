import { createDatabase } from '@tide/db';

import { loadDemoOpeningBalances } from './demo/opening-balances';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to load the demo opening balances.');
  }

  const database = createDatabase({ connectionString });
  try {
    // The two local demo scripts pass the period derived from today. Keep the
    // old December default for the delivery bootstrap, which intentionally
    // issues only the fixed March period and does not run either script.
    const demonstrationPeriodCode = process.env.DEMO_PERIOD_CODE ?? '2026-12';
    const result = await loadDemoOpeningBalances(database, { demonstrationPeriodCode });
    process.stdout.write(`${JSON.stringify({
      event: 'demo_opening_balance_load_complete',
      ...result,
    })}\n`);
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({
    event: 'demo_opening_balance_load_failed',
    message: String(error),
  })}\n`);
  process.exitCode = 1;
});
