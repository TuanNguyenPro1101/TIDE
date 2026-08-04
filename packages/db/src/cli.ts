import { rollbackMigrations, runMigrations } from './migrate';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to run migrations.');
}

const [command = 'up', stepsArgument] = process.argv.slice(2);

if (command !== 'up' && command !== 'down') {
  throw new Error(`Unknown migration command "${command}". Use "up" or "down [steps]".`);
}

const task = command === 'up'
  ? runMigrations({ connectionString })
      .then((versions) => ({ event: 'migrations_applied', versions }))
  : rollbackMigrations({ connectionString, steps: stepsArgument ? Number(stepsArgument) : 1 })
      .then((versions) => ({ event: 'migrations_rolled_back', versions }));

void task
  .then((result) => {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${JSON.stringify({ event: 'migration_failed', message: String(error) })}\n`);
    process.exitCode = 1;
  });
