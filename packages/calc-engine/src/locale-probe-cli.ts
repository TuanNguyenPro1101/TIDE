import { runLocaleProbe } from './determinism-probe';
import { UniverCalcEngine } from './univer-engine';

async function main(): Promise<void> {
  console.log(JSON.stringify(await runLocaleProbe(new UniverCalcEngine())));
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
