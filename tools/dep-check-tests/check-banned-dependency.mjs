import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(repositoryRoot, 'tools/dep-check.mjs');
const fixture = path.join(repositoryRoot, 'tools/dep-check-fixtures/banned-package.json');

const result = spawnSync(process.execPath, [checker, '--file', fixture], {
  cwd: repositoryRoot,
  encoding: 'utf8',
});

if (result.status !== 1) {
  console.error('Expected the dependency allowlist fixture to fail with exit code 1.');
  console.error(result.stderr || result.stdout);
  process.exit(1);
}

const expected = ['redis', 'next', '@univerjs-pro/exchange-client'];
const missing = expected.filter((name) => !result.stderr.includes(name));
if (missing.length > 0) {
  console.error(`Expected fixture output to name every banned dependency; missing: ${missing.join(', ')}`);
  console.error(result.stderr);
  process.exit(1);
}

if (!fs.existsSync(fixture)) {
  console.error('Dependency allowlist fixture is missing.');
  process.exit(1);
}

console.log('Dependency allowlist fixture correctly fails the check.');
console.log(result.stderr.trim());
