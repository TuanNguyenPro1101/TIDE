import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Rule #12 says *allowlist*. The previous check said blocklist.
 *
 * `license-checker --failOn "GPL-2.0;…"` only fails on licences someone
 * thought to name, so anything unforeseen — SIL OFL, a proprietary package, a
 * missing `license` field — passed in silence. That is how `@univerjs-pro/*`
 * would have slipped through, and it is why a font question surfaced as a
 * blocked agent rather than as a red build.
 *
 * `--onlyAllow` is not usable either: it stops at the first violation, and the
 * first thing it meets is one of our own private workspace packages, which is
 * `UNLICENSED` by design. So the allowlist is enforced here instead.
 *
 * Adding a licence to this list is an Ask-first decision, not a fix for a red
 * build.
 */
export const ALLOWED_LICENCES = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'ISC',
  'MPL-2.0',
]);

/** SPDX expressions: `(MIT OR Apache-2.0)`, `MIT AND ISC`, `Apache-2.0 WITH LLVM-exception`. */
export function licenceTokens(expression) {
  return String(expression)
    .replace(/[()]/g, ' ')
    .split(/\s+(?:OR|AND|WITH)\s+/i)
    .map((token) => token.trim().replace(/\*$/, ''))
    .filter(Boolean);
}

/** A package passes if ANY branch of its expression is allowed — `(MIT OR GPL-3.0)` is fine. */
export function isAllowed(expression, allowed = ALLOWED_LICENCES) {
  const tokens = licenceTokens(expression);
  return tokens.length > 0 && tokens.some((token) => allowed.has(token));
}

export function workspaceDirectories(root = repositoryRoot) {
  const directories = [];
  for (const group of ['apps', 'packages']) {
    const base = path.join(root, group);
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (entry.isDirectory() && fs.existsSync(path.join(base, entry.name, 'package.json'))) {
        directories.push(path.join(group, entry.name));
      }
    }
  }
  return directories;
}

function inspect(workspace, root) {
  const output = execFileSync(
    'npx',
    ['license-checker', '--production', '--json', '--start', workspace],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  return JSON.parse(output);
}

export function findViolations(allowed = ALLOWED_LICENCES, root = repositoryRoot) {
  const violations = [];
  let inspected = 0;

  for (const workspace of workspaceDirectories(root)) {
    for (const [name, meta] of Object.entries(inspect(workspace, root))) {
      // Our own workspace packages are private and deliberately UNLICENSED.
      if (meta.private === true) continue;
      inspected += 1;
      if (!isAllowed(meta.licenses, allowed)) {
        violations.push({ workspace, name, licence: String(meta.licenses) });
      }
    }
  }

  return { violations, inspected };
}

export function main(argv = process.argv.slice(2)) {
  // `--allow a,b` narrows the list. Used by the negative fixture to prove this
  // check can actually fail; not for making a red build green.
  const allowIndex = argv.indexOf('--allow');
  const allowed = allowIndex === -1
    ? ALLOWED_LICENCES
    : new Set(String(argv[allowIndex + 1] ?? '').split(',').map((entry) => entry.trim()).filter(Boolean));

  const { violations, inspected } = findViolations(allowed);

  if (violations.length > 0) {
    console.error('Licence allowlist violations:');
    for (const { workspace, name, licence } of violations) {
      console.error(`- ${workspace}: ${name} is "${licence}"`);
    }
    console.error(`\nAllowed: ${[...allowed].join(', ')}`);
    console.error('Adding a licence to the allowlist is an Ask-first decision (rule #12).');
    return 1;
  }

  console.log(`Licence allowlist passed: ${inspected} third-party packages across ${workspaceDirectories().length} workspaces.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
