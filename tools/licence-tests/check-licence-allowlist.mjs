import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(repositoryRoot, 'tools/licence-check.mjs');

// Narrow the allowlist to a licence the tree does not use everywhere, so the
// check must report violations. A licence check nobody has watched fail is not
// a licence check — and this one specifically replaced a flag that could not
// fail in the scope it was run in.
const result = spawnSync(process.execPath, [checker, '--allow', 'ISC'], {
  cwd: repositoryRoot,
  encoding: 'utf8',
});

if (result.status !== 1) {
  console.error('Expected the narrowed licence allowlist to fail with exit code 1.');
  console.error(result.stdout || result.stderr);
  process.exit(1);
}

if (!result.stderr.includes('Licence allowlist violations:')) {
  console.error('Narrowed allowlist failed, but not for the allowlist reason.');
  console.error(result.stderr);
  process.exit(1);
}

console.log('Licence allowlist fixture correctly fails the check.');
