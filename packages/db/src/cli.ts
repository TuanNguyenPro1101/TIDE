import { runMigrations } from './migrate';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to run migrations.');
}

void runMigrations({ connectionString })
  .then((versions) => {
    process.stdout.write(`${JSON.stringify({ event: 'migrations_applied', versions })}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${JSON.stringify({ event: 'migration_failed', message: String(error) })}\n`);
    process.exitCode = 1;
  });
