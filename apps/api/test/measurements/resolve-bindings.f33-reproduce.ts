import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = path.resolve(__dirname, '../../../..');
const startCommit = '0576b3c8718d27fce6a5e282bcdb67b622f68c05';
const sourceRelative = 'apps/api/src/data/binding.repository.ts';
const patchPath = path.join(repoRoot, 'founder docs/F33-candidate.patch');
const outputPath = path.join(repoRoot, 'founder docs/F33-reproduction.json');
const outputCell = '/private/tmp/f33-reproduction-cell.json';
const databaseUrl = process.env.DATABASE_URL ?? 'postgresql://tide:tide_dev_password@127.0.0.1:15432/tide';
const expectedCandidateSource = '571e8200035a730fe221d940a34c66ac99962de831498a4f84c30e6ea90385ae';
const expectedMainSource = 'e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2';
const expectedSql = [
  'a5c4fdfeed320bb03f97da43ff8c1dac3c552fdc7e9b48426ebfb6a7493e8785',
  '3d41e11995fb663d995fe03cae321fd21f477e7dcc18c70fd2ddb673a9a6c848',
];

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hashFile(filePath: string): string {
  return sha256(readFileSync(filePath, 'utf8'));
}

function run(command: string, args: readonly string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(command + ' ' + args.join(' ') + ' failed:\n' + result.stdout + result.stderr);
  return result.stdout;
}

const temporaryParent = mkdtempSync('/private/tmp/f33-reproduce-');
const temporaryWorktree = path.join(temporaryParent, 'worktree');

try {
  run('git', ['worktree', 'add', '--detach', temporaryWorktree, startCommit], repoRoot);
  run('git', ['apply', '--check', patchPath], temporaryWorktree);
  run('git', ['apply', patchPath], temporaryWorktree);
  const candidateSourceHash = hashFile(path.join(temporaryWorktree, sourceRelative));
  if (candidateSourceHash !== expectedCandidateSource) throw new Error('Reproduced candidate source hash mismatch: ' + candidateSourceHash);

  const copiedMeasurements = [
    'apps/api/test/measurements/resolve-bindings.f33-cell.ts',
    'apps/api/test/measurements/resolve-bindings.f33-fixtures.ts',
  ];
  for (const relative of copiedMeasurements) {
    const destination = path.join(temporaryWorktree, relative);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(path.join(repoRoot, relative), destination);
  }
  for (const relative of [
    'node_modules',
    'apps/api/node_modules',
    'packages/db/node_modules',
    'packages/shared/node_modules',
    'packages/calc-engine/node_modules',
    'packages/db/dist',
    'packages/shared/dist',
    'packages/calc-engine/dist',
  ]) {
    const destination = path.join(temporaryWorktree, relative);
    if (existsSync(destination)) rmSync(destination, { recursive: true, force: true });
    symlinkSync(path.join(repoRoot, relative), destination, 'junction');
  }

  const tsxPath = path.join(temporaryWorktree, 'apps/api/node_modules/.bin/tsx');
  const cellEnvironment = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    TSX_TSCONFIG_PATH: path.join(temporaryWorktree, 'apps/api/tsconfig.json'),
    F33_VARIANT: 'candidate',
    F33_SHAPE: 'demo',
    F33_VOLUME: '159',
    F33_REPLICATE: '1',
    F33_STATE: 'unanalysed',
    F33_ORDER_INDEX: '0',
    F33_EXPECTED_SOURCE_SHA256: expectedCandidateSource,
    F33_OUTPUT: outputCell,
    PATH: path.dirname(process.execPath) + ':' + (process.env.PATH ?? ''),
  };
  const cell = spawnSync(tsxPath, [path.join(temporaryWorktree, 'apps/api/test/measurements/resolve-bindings.f33-cell.ts')], {
    cwd: temporaryWorktree,
    env: cellEnvironment,
    encoding: 'utf8',
    timeout: 120000,
  });
  if (cell.status !== 0) throw new Error('Reproduction cell failed:\n' + cell.stdout + cell.stderr);
  const artifact = JSON.parse(readFileSync(outputCell, 'utf8')) as Record<string, any>;
  const compiledSql = (artifact.statements ?? []).map((statement: Record<string, unknown>) => String(statement.sqlSha256));
  if (JSON.stringify(compiledSql) !== JSON.stringify(expectedSql)) throw new Error('Reproduced compiled SQL hashes mismatch: ' + JSON.stringify(compiledSql));

  run('git', ['apply', '--reverse', '--check', patchPath], temporaryWorktree);
  run('git', ['apply', '--reverse', patchPath], temporaryWorktree);
  const restoredSourceHash = hashFile(path.join(temporaryWorktree, sourceRelative));
  if (restoredSourceHash !== expectedMainSource) throw new Error('Reproduced restored source hash mismatch: ' + restoredSourceHash);

  const result = {
    schemaVersion: 1,
    startCommit,
    patchSha256: hashFile(patchPath),
    candidateSourceHash,
    compiledSqlSha256: compiledSql,
    restoredSourceHash,
    cellWitness: {
      shape: artifact.capture.shape,
      volume: artifact.capture.volume,
      facts: artifact.workload.facts,
      bindings: artifact.workload.bindings,
      resolvedFacts: artifact.workload.resolvedFacts,
      resolvedPeriods: artifact.workload.resolvedPeriods,
      node: artifact.capture.node,
    },
  };
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ kind: 'f33-reproduction', ...result, outputPath }));
} finally {
  try {
    if (existsSync(temporaryWorktree)) run('git', ['worktree', 'remove', '--force', temporaryWorktree], repoRoot);
  } finally {
    rmSync(temporaryParent, { recursive: true, force: true });
    rmSync(outputCell, { force: true });
  }
}
