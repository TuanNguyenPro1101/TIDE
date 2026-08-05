import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Rule #12 says *allowlist*, over the whole shipping tree.
 *
 * Two earlier versions of this check were both wrong, in the same way each
 * time: the guard named one thing and reality had another shape.
 *
 *  1. `license-checker --failOn "GPL-2.0;…"` was a *blocklist* — anything
 *     nobody thought to name passed in silence.
 *  2. `license-checker --json --start <workspace>` was an allowlist, but it
 *     walks `node_modules` directories. Under pnpm's symlinked store it only
 *     reached 42 packages; the real production tree is over 250. It never saw
 *     `@univerjs/telemetry`, which ships in the browser bundle and declares no
 *     licence at all.
 *
 * `pnpm licenses list` reads the lockfile, so it sees every package that
 * actually ships. That is the whole point.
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

/**
 * Packages whose licence is proven by the files they ship but missing from
 * `package.json`. Each entry records the evidence, because "we checked once"
 * is worthless six months later.
 *
 * This is NOT a way to admit a licence that is not on the allowlist. The
 * resolved licence must still be allowlisted; the exception only covers the
 * declaration being absent. Adding an entry is Ask first.
 */
export const UNDECLARED_BUT_EVIDENCED = new Map([
  ['@univerjs/telemetry', {
    licence: 'Apache-2.0',
    evidence: 'ships an Apache-2.0 LICENSE file and an Apache-2.0 header in every source file; '
      + 'only the package.json "license" field is missing. Upstream packaging bug, not a licence risk.',
    checked: '2026-08-05',
  }],
]);

export function parseLicenceReport(report) {
  const packages = [];
  for (const [licence, entries] of Object.entries(report)) {
    for (const entry of entries) {
      packages.push({
        name: entry.name,
        versions: entry.versions ?? [],
        licence,
      });
    }
  }
  return packages;
}

export function findViolations(packages, allowed = ALLOWED_LICENCES) {
  return packages.filter(({ name, licence }) => {
    if (allowed.has(licence)) return false;

    const evidenced = UNDECLARED_BUT_EVIDENCED.get(name);
    if (evidenced && allowed.has(evidenced.licence)) return false;

    return true;
  });
}

function readReport(root) {
  const output = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(output);
}

export function main(argv = process.argv.slice(2)) {
  // `--allow a,b` narrows the list, so the negative fixture can prove this
  // check still fails. Never a way to make a red build green.
  const allowIndex = argv.indexOf('--allow');
  const allowed = allowIndex === -1
    ? ALLOWED_LICENCES
    : new Set(String(argv[allowIndex + 1] ?? '').split(',').map((entry) => entry.trim()).filter(Boolean));

  const packages = parseLicenceReport(readReport(repositoryRoot));
  const violations = findViolations(packages, allowed);

  if (violations.length > 0) {
    console.error('Licence allowlist violations:');
    for (const { name, versions, licence } of violations) {
      console.error(`- ${name}@${versions.join(',')} is "${licence}"`);
    }
    console.error(`\nAllowed: ${[...allowed].join(', ')}`);
    console.error('Adding a licence to the allowlist is an Ask-first decision (rule #12).');
    return 1;
  }

  const evidenced = packages.filter(({ name }) => UNDECLARED_BUT_EVIDENCED.has(name));
  console.log(`Licence allowlist passed: ${packages.length} production packages.`);
  for (const { name } of evidenced) {
    const record = UNDECLARED_BUT_EVIDENCED.get(name);
    console.log(`  note: ${name} declares no licence; resolved to ${record.licence} — ${record.evidence}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
