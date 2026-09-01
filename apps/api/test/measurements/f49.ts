import { runF49Measurement } from './f49-support';

void runF49Measurement().catch((error: unknown) => {
  console.error(JSON.stringify({ kind: 'f49-failed', message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
