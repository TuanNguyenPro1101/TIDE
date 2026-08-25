import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

type Variant = 'main' | 'candidate';
type Shape = 'demo' | 'pilot';
type StatisticsState = 'unanalysed' | 'analysed';

const repoRoot = path.resolve(__dirname, '../../../..');
const sourcePath = path.join(repoRoot, 'apps/api/src/data/binding.repository.ts');
const patchPath = path.join(repoRoot, 'founder docs/F33-candidate.patch');
const cellPath = path.join(repoRoot, 'apps/api/test/measurements/resolve-bindings.f33-cell.ts');
const verifierPath = path.join(repoRoot, 'apps/api/test/measurements/resolve-bindings.f33-verify.ts');
const plansDirectory = path.join(repoRoot, 'founder docs/F33-plans');
const snapshotPath = path.resolve(process.env.F33_SNAPSHOT_FILE ?? '/private/tmp/f33-snapshot.json');
const databaseUrl = process.env.DATABASE_URL ?? 'postgresql://tide:tide_dev_password@127.0.0.1:15432/tide';
const tsxPath = path.join(repoRoot, 'apps/api/node_modules/.bin/tsx');

const MAIN_SOURCE = 'e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2';
const CANDIDATE_SOURCE = '571e8200035a730fe221d940a34c66ac99962de831498a4f84c30e6ea90385ae';
const MAIN_SQL = ['659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c'];
const CANDIDATE_SQL = [
  'a5c4fdfeed320bb03f97da43ff8c1dac3c552fdc7e9b48426ebfb6a7493e8785',
  '3d41e11995fb663d995fe03cae321fd21f477e7dcc18c70fd2ddb673a9a6c848',
];

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sourceHash(): string {
  return sha256(readFileSync(sourcePath, 'utf8'));
}

function expectedSource(variant: Variant): string {
  return variant === 'main' ? MAIN_SOURCE : CANDIDATE_SOURCE;
}

function expectedSql(variant: Variant): readonly string[] {
  return variant === 'main' ? MAIN_SQL : CANDIDATE_SQL;
}

function git(args: readonly string[]): void {
  const result = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error('git ' + args.join(' ') + ' failed:\n' + result.stdout + result.stderr);
  }
}

function ensureVariant(variant: Variant): void {
  const current = sourceHash();
  if (current === expectedSource(variant)) return;
  if (variant === 'main' && current === CANDIDATE_SOURCE) {
    git(['apply', '--reverse', patchPath]);
  } else if (variant === 'candidate' && current === MAIN_SOURCE) {
    git(['apply', patchPath]);
  } else {
    throw new Error('Unexpected source hash before ' + variant + ': ' + current);
  }
  const after = sourceHash();
  if (after !== expectedSource(variant)) throw new Error('Source hash after swap does not match ' + variant + ': ' + after);
}

function sequence(replicate: number): readonly { variant: Variant; state: StatisticsState }[] {
  if (replicate === 1) return [
    { variant: 'main', state: 'unanalysed' },
    { variant: 'candidate', state: 'unanalysed' },
    { variant: 'main', state: 'analysed' },
    { variant: 'candidate', state: 'analysed' },
  ];
  if (replicate === 2) return [
    { variant: 'candidate', state: 'analysed' },
    { variant: 'main', state: 'analysed' },
    { variant: 'candidate', state: 'unanalysed' },
    { variant: 'main', state: 'unanalysed' },
  ];
  if (replicate === 3) return [
    { variant: 'main', state: 'unanalysed' },
    { variant: 'candidate', state: 'unanalysed' },
    { variant: 'candidate', state: 'analysed' },
    { variant: 'main', state: 'analysed' },
  ];
  throw new Error('Invalid replicate ' + replicate);
}

function artifactName(shape: Shape, variant: Variant, volume: number, replicate: number, state: StatisticsState): string {
  return shape === 'pilot'
    ? `pilot-${variant}-r${replicate}-${state}.json`
    : `demo-${variant}-${volume}-r${replicate}-${state}.json`;
}

function cleanArtifacts(): void {
  mkdirSync(plansDirectory, { recursive: true });
  for (const file of readdirSync(plansDirectory)) {
    if (/^(?:demo-(?:main|candidate)-(?:159|359|1159)|pilot-(?:main|candidate)-r[123])-(?:r[123]-)?(?:unanalysed|analysed)\.json$/.test(file)
      || /^demo-(?:main|candidate)-(?:159|359|1159)-r[123]-(?:unanalysed|analysed)\.json$/.test(file)
      || /^pilot-(?:main|candidate)-r[123]-(?:unanalysed|analysed)\.json$/.test(file)) {
      rmSync(path.join(plansDirectory, file));
    }
  }
}

function verifyArtifact(fileName: string, variant: Variant, shape: Shape, volume: number, replicate: number, state: StatisticsState, orderIndex: number): void {
  const artifact = JSON.parse(readFileSync(path.join(plansDirectory, fileName), 'utf8')) as Record<string, any>;
  if (artifact.sourceSha256 !== expectedSource(variant)) throw new Error(fileName + ': source hash mismatch');
  if (artifact.capture?.variant !== variant || artifact.capture?.shape !== shape
    || Number(artifact.capture?.volume) !== volume || Number(artifact.capture?.replicate) !== replicate
    || artifact.capture?.statisticsState !== state || Number(artifact.capture?.orderIndex) !== orderIndex) {
    throw new Error(fileName + ': capture metadata mismatch');
  }
  if (artifact.capture?.node !== 'v22.18.0') throw new Error(fileName + ': Node version mismatch');
  const hashes = (artifact.statements ?? []).map((statement: Record<string, unknown>) => String(statement.sqlSha256));
  if (JSON.stringify(hashes) !== JSON.stringify(expectedSql(variant))) throw new Error(fileName + ': compiled SQL hash mismatch');
  if (variant === 'candidate' && hashes.length !== 2) throw new Error(fileName + ': candidate statement count mismatch');
  if (variant === 'main' && hashes.length !== 1) throw new Error(fileName + ': main statement count mismatch');
}

function runCell(shape: Shape, volume: number, replicate: number, step: { variant: Variant; state: StatisticsState }, orderIndex: number): void {
  ensureVariant(step.variant);
  const fileName = artifactName(shape, step.variant, volume, replicate, step.state);
  const outputPath = path.join(plansDirectory, fileName);
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    TSX_TSCONFIG_PATH: path.join(repoRoot, 'apps/api/tsconfig.json'),
    F33_VARIANT: step.variant,
    F33_SHAPE: shape,
    F33_VOLUME: String(volume),
    F33_REPLICATE: String(replicate),
    F33_STATE: step.state,
    F33_ORDER_INDEX: String(orderIndex),
    F33_EXPECTED_SOURCE_SHA256: expectedSource(step.variant),
    F33_OUTPUT: outputPath,
    PATH: path.dirname(process.execPath) + ':' + (process.env.PATH ?? ''),
  };
  const result = spawnSync(tsxPath, [cellPath], {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    timeout: 180000,
  });
  if (result.error) throw new Error(fileName + ': child process error: ' + result.error.message);
  if (result.status !== 0) throw new Error(fileName + ': child process failed:\n' + result.stdout + result.stderr);
  verifyArtifact(fileName, step.variant, shape, volume, replicate, step.state, orderIndex);
  process.stdout.write(result.stdout);
}

function runVerifier(mode: 'full' | 'full-with-pilot'): void {
  const env = {
    ...process.env,
    F33_VERIFY_MODE: mode,
    F33_PLANS_DIR: plansDirectory,
    F33_SNAPSHOT_FILE: snapshotPath,
    PATH: path.dirname(process.execPath) + ':' + (process.env.PATH ?? ''),
  };
  const result = spawnSync(tsxPath, [verifierPath], {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    timeout: 120000,
  });
  if (result.error) throw new Error('verifier process error: ' + result.error.message);
  process.stdout.write(result.stdout);
  if (result.status !== 0) throw new Error('verifier failed:\n' + result.stderr);
}

function runShape(shape: Shape, volumes: readonly number[]): void {
  for (const volume of volumes) {
    for (let replicate = 1; replicate <= 3; replicate += 1) {
      sequence(replicate).forEach((step, index) => runCell(shape, volume, replicate, step, index));
    }
  }
}

function main(): void {
  const mode = process.env.F33_RUN ?? 'all';
  if (mode !== 'demo' && mode !== 'pilot' && mode !== 'all') throw new Error('F33_RUN must be demo, pilot or all');
  if (sourceHash() !== MAIN_SOURCE && sourceHash() !== CANDIDATE_SOURCE) throw new Error('Unexpected starting source hash: ' + sourceHash());
  if (mode === 'demo' || mode === 'all') {
    ensureVariant('main');
    cleanArtifacts();
    runShape('demo', [159, 359, 1159]);
    ensureVariant('main');
    runVerifier('full');
  }
  if (mode === 'pilot' || mode === 'all') {
    runShape('pilot', [159]);
    ensureVariant('main');
    runVerifier('full-with-pilot');
  }
  ensureVariant('main');
  console.log(JSON.stringify({ kind: 'f33-run', mode, plansDirectory, restoredSourceSha256: sourceHash() }));
}

try {
  main();
} catch (error) {
  console.error(error);
  try {
    ensureVariant('main');
  } catch (restoreError) {
    console.error('RESTORE FAILED', restoreError);
  }
  process.exitCode = 1;
}
