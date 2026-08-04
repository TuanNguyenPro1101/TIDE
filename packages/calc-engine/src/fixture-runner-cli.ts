import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import {
  fixtureRunExitCode,
  formatHumanSummary,
  runFixtureSuite,
  type FixtureReportOutputs,
} from './fixture-runner';
import { fixtureSuiteSchema } from './fixture';
import type { ICalcEngine } from './engine';

interface CliOptions {
  suitePath: string;
  enginePath: string;
  outputs: FixtureReportOutputs;
}

function usage(): string {
  return [
    'Usage: fixture-runner --suite suite.json --engine engine-module [--json report.json] [--html report.html]',
    '',
    'The engine module must be CommonJS and export createCalcEngine() or a default ICalcEngine/factory.',
  ].join('\n');
}

function parseArgs(args: readonly string[]): CliOptions {
  let suitePath: string | undefined;
  let enginePath: string | undefined;
  let jsonPath = 'fixture-report.json';
  let htmlPath = 'fixture-report.html';

  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    const value = args[index + 1];
    if ((flag === '--suite' || flag === '--engine' || flag === '--json' || flag === '--html') && !value) {
      throw new Error(`${usage()}\n\nMissing value for ${flag}`);
    }

    switch (flag) {
      case '--suite':
        suitePath = value;
        index += 1;
        break;
      case '--engine':
        enginePath = value;
        index += 1;
        break;
      case '--json':
        jsonPath = value ?? jsonPath;
        index += 1;
        break;
      case '--html':
        htmlPath = value ?? htmlPath;
        index += 1;
        break;
      case '--help':
        throw new Error(usage());
      default:
        throw new Error(`${usage()}\n\nUnknown argument: ${flag}`);
    }
  }

  if (!suitePath || !enginePath) {
    throw new Error(usage());
  }

  return { suitePath, enginePath, outputs: { jsonPath, htmlPath } };
}

async function loadEngine(enginePath: string): Promise<ICalcEngine> {
  const requireModule = createRequire(__filename);
  const loaded = requireModule(resolve(enginePath)) as {
    createCalcEngine?: () => ICalcEngine | Promise<ICalcEngine>;
    default?: ICalcEngine | (() => ICalcEngine | Promise<ICalcEngine>);
    engine?: ICalcEngine;
  };
  const candidate = loaded.createCalcEngine ?? loaded.default ?? loaded.engine;
  const engine = typeof candidate === 'function' ? await candidate() : candidate;

  if (!engine || typeof engine.loadWorkbook !== 'function') {
    throw new Error('Engine module did not provide an ICalcEngine instance or factory');
  }
  return engine;
}

export async function main(args: readonly string[] = process.argv.slice(2)): Promise<number> {
  try {
    const options = parseArgs(args);
    const suite = fixtureSuiteSchema.parse(
      JSON.parse(readFileSync(resolve(options.suitePath), 'utf8')),
    );
    const engine = await loadEngine(options.enginePath);
    const report = await runFixtureSuite(engine, suite, { outputs: options.outputs });
    console.log(formatHumanSummary(report));
    return fixtureRunExitCode(report);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (require.main === module) {
  main().then((exitCode) => {
    process.exitCode = exitCode;
  });
}
