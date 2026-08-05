import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { UniverCalcEngine } from './univer-engine';
import { fixtureSuiteSchema } from './fixture';
import { combineFixtureSuites, GATE_1_FIXTURE_FILES } from './fixture-suite';
import {
  fixtureRunExitCode,
  formatHumanSummary,
  runFixtureSuite,
} from './fixture-runner';

function loadSuite(): ReturnType<typeof combineFixtureSuites> {
  const suites = GATE_1_FIXTURE_FILES.map((fileName) => {
    const path = resolve(__dirname, '../fixtures', fileName);
    return fixtureSuiteSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  });
  return combineFixtureSuites(suites);
}

async function main(): Promise<void> {
  const suite = loadSuite();
  const generatedDir = resolve(__dirname, '../test/.generated');
  mkdirSync(generatedDir, { recursive: true });
  const report = await runFixtureSuite(new UniverCalcEngine(), suite, {
    outputs: {
      jsonPath: resolve(generatedDir, 'fixture-report.json'),
      htmlPath: resolve(generatedDir, 'fixture-report.html'),
    },
  });
  console.log(formatHumanSummary(report));
  process.exitCode = fixtureRunExitCode(report);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
