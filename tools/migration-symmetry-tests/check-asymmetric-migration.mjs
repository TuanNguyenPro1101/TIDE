import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(repositoryRoot, 'tools/migration-symmetry.mjs');
const directory = path.join(repositoryRoot, 'tools/migration-symmetry-fixtures');
const exemptions = path.join(repositoryRoot, 'tools/migration-symmetry-tests/empty-exemptions.json');
const expectedObjects = [
  'a1_missing_down_table',
  'a2_not_created_table',
  'a3_idempotent_table',
];

try {
  execFileSync(process.execPath, [checker, '--directory', directory, '--exemptions', exemptions], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (error) {
  if (error.status !== 1) {
    throw new Error(`Expected migration checker to exit 1, got ${error.status ?? 'no status'}.`);
  }

  const stderr = String(error.stderr ?? '');
  const missing = expectedObjects.filter((objectName) => !stderr.includes(objectName));
  if (missing.length > 0) {
    throw new Error(`Migration checker did not name expected objects: ${missing.join(', ')}\n${stderr}`);
  }

  console.log('Migration symmetry negative fixtures failed with all expected object names.');
  process.exit(0);
}

throw new Error(`Expected asymmetric migration fixtures to fail with exit code 1 and name: ${expectedObjects.join(', ')}.`);
