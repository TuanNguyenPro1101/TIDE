import { readFile } from 'node:fs/promises';

import { createDatabase } from '@tide/db';
import { indicatorComponentRegistrationSchema } from '@tide/shared';

import { registerIndicatorComponents } from './binding/component-registry.service';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  const filePath = process.argv[2];
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to register indicator components.');
  }
  if (!filePath) {
    throw new Error('Usage: pnpm -F api register:components <file.json>');
  }

  const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
  const input = indicatorComponentRegistrationSchema.parse(raw);
  const database = createDatabase({ connectionString });
  try {
    const result = await registerIndicatorComponents(database, input);
    process.stdout.write(`${JSON.stringify({
      event: 'indicator_components_registered',
      tenantId: input.tenantId,
      ...result,
    })}\n`);
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({
    event: 'indicator_components_registration_failed',
    message: String(error),
  })}\n`);
  process.exitCode = 1;
});
