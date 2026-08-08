import { readFile } from 'node:fs/promises';

import { createDatabase } from '@tide/db';

import { PostgresOpeningBalanceRepository } from './data/opening-balance.repository';
import { OpeningBalanceLoaderService } from './opening-balance/loader.service';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  const filePath = process.argv[2];
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to load opening balances.');
  }
  if (!filePath) {
    throw new Error('Usage: pnpm -F api load:opening-balances <file.json>');
  }

  const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
  const database = createDatabase({ connectionString });
  try {
    const result = await new OpeningBalanceLoaderService(
      new PostgresOpeningBalanceRepository(database),
    ).load(raw);
    process.stdout.write(`${JSON.stringify({
      event: 'opening_balance_load_complete',
      ...result,
    })}\n`);
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({
    event: 'opening_balance_load_failed',
    message: String(error),
  })}\n`);
  process.exitCode = 1;
});
