import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fixtureSuiteSchema } from './fixture';
import { combineFixtureSuites, GATE_1_FIXTURE_FILES } from './fixture-suite';
import { runFixtureExactly } from './fixture-parity';
import { runLocaleProbe, runTextNormalizationProbe } from './determinism-probe';
import { UniverCalcEngine } from './univer-engine';

function loadSuite(): ReturnType<typeof combineFixtureSuites> {
  const suites = GATE_1_FIXTURE_FILES.map((fileName) => {
    const path = resolve(__dirname, '../fixtures', fileName);
    return fixtureSuiteSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  });
  return combineFixtureSuites(suites);
}

function fingerprint(reference: unknown): string {
  return createHash('sha256').update(JSON.stringify(reference)).digest('hex');
}

async function main(): Promise<void> {
  const suite = loadSuite();
  const engine = new UniverCalcEngine();
  const report = await runFixtureExactly(engine, suite);
  const referenceWithoutFingerprint = {
    ...report,
    normalization: await runTextNormalizationProbe(new UniverCalcEngine()),
    locale: await runLocaleProbe(new UniverCalcEngine()),
  };
  const reference = {
    ...referenceWithoutFingerprint,
    fingerprint: fingerprint(referenceWithoutFingerprint),
  };
  const generatedDir = resolve(__dirname, '../test/.generated');
  mkdirSync(generatedDir, { recursive: true });
  writeFileSync(
    resolve(generatedDir, 'node-fixture-parity.json'),
    `${JSON.stringify(reference, null, 2)}\n`,
    'utf8',
  );

  const counts = report.results.reduce(
    (result, item) => ({ ...result, [item.status]: result[item.status] + 1 }),
    { value: 0, unsupported: 0, error: 0 },
  );
  console.log(`Node exact fixture parity: ${report.totalCases} cases`);
  console.log(`value=${counts.value} unsupported=${counts.unsupported} error=${counts.error}`);
  console.log(`normalization=${JSON.stringify(reference.normalization)}`);
  console.log(`locale=${JSON.stringify(reference.locale)}`);
  console.log(`fingerprint=${reference.fingerprint}`);
  if (counts.error > 0) {
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
