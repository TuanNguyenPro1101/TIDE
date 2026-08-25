import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';

type Variant = 'main' | 'candidate';

const repoRoot = path.resolve(__dirname, '../../../..');
const sourcePath = path.join(repoRoot, 'apps/api/src/data/binding.repository.ts');
const patchPath = path.join(repoRoot, 'founder docs/F33-candidate.patch');
const outputPath = path.resolve(process.env.F33_INTEGRATION_OUTPUT ?? path.join(repoRoot, 'founder docs/F33-integration.json'));
const databaseUrl = process.env.DATABASE_URL ?? 'postgresql://tide:tide_dev_password@127.0.0.1:15432/tide';
const MAIN_SOURCE = 'e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2';
const CANDIDATE_SOURCE = '571e8200035a730fe221d940a34c66ac99962de831498a4f84c30e6ea90385ae';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sourceHash(): string {
  return sha256(readFileSync(sourcePath, 'utf8'));
}

function git(args: readonly string[]): void {
  const result = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('git ' + args.join(' ') + ' failed:\n' + result.stdout + result.stderr);
}

function ensureVariant(variant: Variant): void {
  const expected = variant === 'main' ? MAIN_SOURCE : CANDIDATE_SOURCE;
  const current = sourceHash();
  if (current === expected) return;
  if (variant === 'candidate' && current === MAIN_SOURCE) git(['apply', patchPath]);
  else if (variant === 'main' && current === CANDIDATE_SOURCE) git(['apply', '--reverse', patchPath]);
  else throw new Error('Unexpected source hash before ' + variant + ': ' + current);
  if (sourceHash() !== expected) throw new Error('Source hash after swap does not match ' + variant);
}

function runOnce(variant: Variant, replicate: number): { readonly durationMs: number; readonly outputTail: string; readonly exitCode: number | null } {
  ensureVariant(variant);
  const started = performance.now();
  const result = spawnSync('pnpm', [
    'exec', 'vitest', 'run', 'test/submission.commit.integration.test.ts', '--reporter=default',
  ], {
    cwd: path.join(repoRoot, 'apps/api'),
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PATH: path.dirname(process.execPath) + ':' + (process.env.PATH ?? ''),
    },
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 20 * 1024 * 1024,
  });
  const durationMs = Number((performance.now() - started).toFixed(3));
  const output = (result.stdout ?? '') + (result.stderr ?? '');
  if (result.error) throw new Error(`${variant} integration run ${replicate} process error: ${result.error.message}`);
  const record = { variant, replicate, durationMs, exitCode: result.status, outputTail: output.slice(-2000) };
  console.log(JSON.stringify({ kind: 'f33-integration-run', ...record }));
  return { durationMs, outputTail: record.outputTail, exitCode: record.exitCode };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[1]!;
}

try {
  const mainRuns: { readonly durationMs: number; readonly outputTail: string; readonly exitCode: number | null }[] = [];
  const candidateRuns: { readonly durationMs: number; readonly outputTail: string; readonly exitCode: number | null }[] = [];
  try {
    for (let replicate = 1; replicate <= 3; replicate += 1) mainRuns.push(runOnce('main', replicate));
    for (let replicate = 1; replicate <= 3; replicate += 1) candidateRuns.push(runOnce('candidate', replicate));
  } finally {
    ensureVariant('main');
  }
  const mainDurations = mainRuns.map((run) => run.durationMs);
  const candidateDurations = candidateRuns.map((run) => run.durationMs);
  const artifact = {
    schemaVersion: 1,
    command: 'cd apps/api && pnpm exec vitest run test/submission.commit.integration.test.ts --reporter=default',
    node: process.version,
    databaseTopology: 'each Vitest run creates its own private database; six sequential child processes',
    sourceHashes: { main: MAIN_SOURCE, candidate: CANDIDATE_SOURCE },
    mainRuns: mainRuns.map((run, index) => ({ replicate: index + 1, ...run })),
    candidateRuns: candidateRuns.map((run, index) => ({ replicate: index + 1, ...run })),
    allMainRunsPassed: mainRuns.every((run) => run.exitCode === 0),
    allCandidateRunsPassed: candidateRuns.every((run) => run.exitCode === 0),
    mainMedian: median(mainDurations),
    candidateMedian: median(candidateDurations),
    ratio: median(candidateDurations) / median(mainDurations),
  };
  writeFileSync(outputPath, JSON.stringify(artifact, null, 2) + '\n');
  console.log(JSON.stringify({
    kind: 'f33-integration',
    mainDurations,
    candidateDurations,
    mainMedian: artifact.mainMedian,
    candidateMedian: artifact.candidateMedian,
    ratio: Number(artifact.ratio.toFixed(6)),
    outputPath,
  }));
} catch (error) {
  console.error(error);
  try {
    ensureVariant('main');
  } catch (restoreError) {
    console.error('RESTORE FAILED', restoreError);
  }
  process.exitCode = 1;
}
