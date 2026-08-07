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
  // Added 2026-08-06, on its own merits, not to unblock a build (D55). Blue Oak
  // 1.0.0 is OSI-approved, permissive, and carries an explicit patent grant —
  // strictly friendlier to us than MIT, which has none. It arrived via `sax`
  // under the MinIO SDK, and the alternative client cost 150 MB in an image we
  // copy to an on-premise DC; the size was the reason to look, the licence text
  // was the reason to accept.
  'BlueOak-1.0.0',
  // Added 2026-08-07 (D57). SIL OFL 1.1 governs the *font files* we
  // redistribute, not the documents rendered with them: a PDF produced using
  // an OFL font carries no OFL obligation. Shipping the font in an image does
  // — keep the licence text beside it and never rename a reserved font name.
  //
  // Scope warning, and it is the whole reason this entry is nearly decorative:
  // this checker reads `pnpm licenses list`, so it only sees npm packages. The
  // fonts that actually ship with LibreOffice arrive as OS packages and are
  // invisible here. See D57 — the container needs its own licence inventory.
  'OFL-1.1',
  // Added 2026-08-07 (D59). The zlib licence: OSI-approved, permissive, three
  // obligations — do not misrepresent the origin, mark altered versions, keep
  // the notice. It arrived as one half of `pako`'s `(MIT AND Zlib)`, and the
  // conjunction rule from D55 correctly refused to take MIT and ignore the
  // rest. That refusal working on a real package is the point of the rule.
  'Zlib',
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

/**
 * SPDX licence *expressions*, not just bare identifiers.
 *
 * The fourth time this guard named one shape and reality had another. A
 * package may declare `(MIT OR CC0-1.0)` — a disjunction, meaning we may take
 * it under either, so MIT alone satisfies us. Literal string matching rejected
 * it, and that false red cost a real decision: round 21 pinned `pg-boss` five
 * major versions back to avoid a transitive `type-fest`, when nothing was
 * wrong with the licence at all.
 *
 * Conjunctions are the opposite: `(MIT AND CC-BY-4.0)` binds us to both, so
 * every term must be allowlisted. Anything this cannot parse confidently —
 * nested parentheses, `WITH` exception clauses — is rejected, because the
 * failure direction of a licence check must be to stop the build, not to
 * wave a licence through on a guess.
 */
export function isLicenceAllowed(expression, allowed = ALLOWED_LICENCES) {
  if (typeof expression !== 'string') return false;

  const trimmed = expression.trim();
  if (allowed.has(trimmed)) return true;

  const inner = /^\((.*)\)$/s.exec(trimmed)?.[1]?.trim() ?? trimmed;
  if (inner.includes('(') || inner.includes(')')) return false;
  if (/\bWITH\b/.test(inner)) return false;

  const hasOr = /\bOR\b/.test(inner);
  const hasAnd = /\bAND\b/.test(inner);
  // Mixing the two needs precedence rules we deliberately do not implement.
  if (hasOr && hasAnd) return false;

  if (hasOr) {
    return inner.split(/\bOR\b/).some((term) => allowed.has(term.trim()));
  }
  if (hasAnd) {
    return inner.split(/\bAND\b/).every((term) => allowed.has(term.trim()));
  }
  return false;
}

export function findViolations(packages, allowed = ALLOWED_LICENCES) {
  return packages.filter(({ name, licence }) => {
    if (isLicenceAllowed(licence, allowed)) return false;

    const evidenced = UNDECLARED_BUT_EVIDENCED.get(name);
    if (evidenced && isLicenceAllowed(evidenced.licence, allowed)) return false;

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
