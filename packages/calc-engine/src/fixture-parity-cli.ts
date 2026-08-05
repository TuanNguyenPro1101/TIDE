import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

/**
 * The R2 architecture check is "amd64 agrees with arm64", so the expected
 * value has to be committed. It lives in its own file, not in the Gate 1
 * report: a report is regenerated as a matter of course, and a gate whose
 * expected value can be rewritten by regenerating a document is not a gate.
 * Changing this file is a deliberate act and shows up alone in a diff.
 */
const FINGERPRINT_PATH = resolve(__dirname, '../gate1-fingerprint.txt');

function checkFingerprint(actual: string, write: boolean): void {
  if (write) {
    writeFileSync(FINGERPRINT_PATH, `${actual}\n`, 'utf8');
    console.log(`fingerprint reference written: ${actual}`);
    return;
  }
  if (!existsSync(FINGERPRINT_PATH)) {
    console.error('Gate 1 fingerprint reference is missing; re-record it with --write-fingerprint.');
    process.exitCode = 1;
    return;
  }
  const expected = readFileSync(FINGERPRINT_PATH, 'utf8').trim();
  if (expected !== actual) {
    console.error('Gate 1 fixture fingerprint differs from the committed reference.');
    console.error(`expected=${expected}`);
    console.error(`actual=${actual}`);
    console.error('A fixture or engine result changed. Do not re-record to make this pass.');
    process.exitCode = 1;
    return;
  }
  console.log(`fingerprint matches the committed reference: ${actual}`);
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
  checkFingerprint(reference.fingerprint, process.argv.includes('--write-fingerprint'));
  if (counts.error > 0) {
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
