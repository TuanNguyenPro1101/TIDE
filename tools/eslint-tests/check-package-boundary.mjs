import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(repositoryRoot, 'tools/eslint-fixtures/cross-package-import.ts');

if (!fs.existsSync(fixture)) {
  console.error('Package boundary fixture is missing.');
  process.exit(1);
}

const result = spawnSync('npx', ['eslint', '--no-ignore', fixture], {
  cwd: repositoryRoot,
  encoding: 'utf8',
});

if (result.status === 0) {
  console.error('Expected the cross-package import fixture to fail linting.');
  console.error(result.stdout || result.stderr);
  process.exit(1);
}

if (!result.stdout.includes('no-restricted-imports')) {
  console.error('Fixture failed, but not for the boundary rule.');
  console.error(result.stdout || result.stderr);
  process.exit(1);
}

console.log('Cross-package import fixture correctly fails linting.');
