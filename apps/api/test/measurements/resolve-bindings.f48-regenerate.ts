import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { matrixJson, runPooledEqualityMatrix } from './resolve-bindings.equality-cases';

const scalarBaselinePath = path.join(__dirname, 'resolve-bindings.equality.baseline.json');
const batchBaselinePath = path.join(__dirname, 'resolve-bindings.batch-equality.baseline.json');

async function main(): Promise<void> {
  if (process.version !== 'v22.18.0') {
    throw new Error(`F48 regeneration requires Node v22.18.0, got ${process.version}.`);
  }
  const matrix = await runPooledEqualityMatrix();
  await writeFile(scalarBaselinePath, `${JSON.stringify(matrix.cases, null, 2)}\n`, 'utf8');
  await writeFile(batchBaselinePath, `${JSON.stringify(matrix.batchCases, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    kind: 'f48-baselines-regenerated',
    scalarBaselinePath,
    batchBaselinePath,
  }));
  console.log(matrixJson(matrix));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
