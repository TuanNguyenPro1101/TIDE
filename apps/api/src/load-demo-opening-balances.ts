import { createDatabase } from '@tide/db';

import { loadDemoOpeningBalances } from './demo/opening-balances';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to load the demo opening balances.');
  }

  const database = createDatabase({ connectionString });
  try {
    const result = await loadDemoOpeningBalances(database);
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
