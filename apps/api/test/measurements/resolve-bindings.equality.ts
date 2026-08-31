import { readFileSync } from 'node:fs';
import path from 'node:path';

import { matrixJson, runPooledEqualityMatrix } from './resolve-bindings.equality-cases';

async function main(): Promise<void> {
  const matrix = await runPooledEqualityMatrix();
  const scalarBaselinePath = path.join(__dirname, 'resolve-bindings.equality.baseline.json');
  const scalarBaseline = JSON.parse(readFileSync(scalarBaselinePath, 'utf8')) as typeof matrix.cases;
  const scalarEqual = JSON.stringify(scalarBaseline) === JSON.stringify(matrix.cases);
  console.log(JSON.stringify({
    kind: 'equality',
    equal: scalarEqual,
    cases: Object.keys(matrix.cases),
  }));
  if (!scalarEqual) throw new Error(`Equality matrix differs from ${scalarBaselinePath}.`);

  const batchBaselinePath = path.join(__dirname, 'resolve-bindings.batch-equality.baseline.json');
  const batchBaseline = JSON.parse(readFileSync(batchBaselinePath, 'utf8')) as typeof matrix.batchCases;
  const batchEqual = JSON.stringify(batchBaseline) === JSON.stringify(matrix.batchCases);
  console.log(JSON.stringify({
    kind: 'batch-equality',
    equal: batchEqual,
    cases: Object.keys(matrix.batchCases),
  }));
  if (!batchEqual) throw new Error(`Batch equality matrix differs from ${batchBaselinePath}.`);

  console.log(matrixJson(matrix));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
