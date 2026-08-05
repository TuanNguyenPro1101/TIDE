import { expect, it } from 'vitest';
import { UniverCalcEngine } from '../src/univer-engine';
import { fixtureSuiteSchema } from '../src/fixture';
import { combineFixtureSuites } from '../src/fixture-suite';
import { runFixtureExactly } from '../src/fixture-parity';
import { runLocaleProbe, runTextNormalizationProbe } from '../src/determinism-probe';
import stratumA from '../fixtures/stratum-a.json';
import stratumBArith from '../fixtures/stratum-b-arith.json';
import stratumB from '../fixtures/stratum-b.json';
import stratumB2 from '../fixtures/stratum-b2.json';
import nodeReference from './.generated/node-fixture-parity.json';

const suite = combineFixtureSuites([
  fixtureSuiteSchema.parse(stratumA),
  fixtureSuiteSchema.parse(stratumBArith),
  fixtureSuiteSchema.parse(stratumB),
  fixtureSuiteSchema.parse(stratumB2),
]);

it('matches Node bit-for-bit for all Gate 1 fixtures and probes', async () => {
  const report = await runFixtureExactly(new UniverCalcEngine(), suite, { concurrency: 4 });
  const reference = nodeReference as typeof nodeReference & {
    results: typeof report.results;
  };
  const nodeById = new Map(reference.results.map((result) => [result.id, result]));
  const divergences: string[] = [];

  for (const browserResult of report.results) {
    const nodeResult = nodeById.get(browserResult.id);
    if (!nodeResult) {
      divergences.push(`fixture ${browserResult.id}: Node result missing; browser=${browserResult.serializedValue}`);
      continue;
    }
    if (nodeResult.serializedValue !== browserResult.serializedValue) {
      divergences.push(
        `fixture ${browserResult.id}: Node ${nodeResult.serializedValue} vs browser ${browserResult.serializedValue}`,
      );
    }
  }

  const browserNormalization = await runTextNormalizationProbe(new UniverCalcEngine());
  const browserLocale = await runLocaleProbe(new UniverCalcEngine());
  if (JSON.stringify(reference.normalization) !== JSON.stringify(browserNormalization)) {
    divergences.push(
      `probe normalization: Node ${JSON.stringify(reference.normalization)} vs browser ${JSON.stringify(browserNormalization)}`,
    );
  }
  if (JSON.stringify(reference.locale) !== JSON.stringify(browserLocale)) {
    divergences.push(
      `probe locale: Node ${JSON.stringify(reference.locale)} vs browser ${JSON.stringify(browserLocale)}`,
    );
  }

  if (divergences.length > 0) {
    console.error(divergences.join('\n'));
  }
  expect(report.totalCases).toBe(114);
  expect(divergences).toEqual([]);
});
