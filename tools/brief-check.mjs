#!/usr/bin/env node
// A brief states its version in three places: the header, the Revision section,
// and one changelog per superseded version. I have hand-synchronised those three
// on every revision, and F40 needed three. This checks they agree.
//
// A brief opts in by writing `**Version N.**` in its body. Briefs written before
// that convention are not retrofitted: a brief is the historical record of what a
// round was told, and editing one to satisfy a checker added later would falsify
// it.
//
// What this deliberately does NOT do, because I built both and both were noise:
//
// - Resolving citations. Briefs cite bare basenames by convention — `f37.ts:348`,
//   not the full path — after naming the path once. Resolving those means
//   guessing among duplicate basenames, and the check produced ~60 false
//   failures on documents whose citations two reviews had already confirmed
//   correct. There is no evidence this class of error is happening; the reviews
//   found thirty-seven faults across three briefs and not one was a bad citation.
//
// - Machine-readable field symmetry. The report template IS the definition for
//   most fields, so "the template asks for X but nothing defines it" is wrong by
//   construction. The reverse direction flags changelog entries quoting a
//   superseded field name, and the `F40_<X>_FIELD` placeholder convention the
//   briefs use is not matchable at all.
//
// A guard that fires on things that are fine teaches everyone to ignore it, which
// is worse than not having it. Both are recorded here so nobody rebuilds them.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIRECTORY = process.env.BRIEF_CHECK_DIRECTORY ?? 'founder docs';
const BRIEF = /^BRIEF-.*\.md$/;
const HEADER_VERSION = /\*\*Version (\d+)\.\*\*/;
const CHANGELOG = /^## Changed from v(\d+)\s*$/gm;

function revisionSection(body) {
  const start = body.indexOf('## Revision');
  if (start === -1) return null;
  const next = body.indexOf('\n## ', start + 1);
  return body.slice(start, next === -1 ? body.length : next);
}

const failures = [];
let versioned = 0;
let unversioned = 0;

for (const name of readdirSync(DIRECTORY).sort()) {
  if (!BRIEF.test(name)) continue;
  const body = readFileSync(join(DIRECTORY, name), 'utf8');
  const header = body.match(HEADER_VERSION);
  if (!header) {
    unversioned += 1;
    continue;
  }
  versioned += 1;

  const version = Number(header[1]);
  const problems = [];
  const changelogs = new Set([...body.matchAll(CHANGELOG)].map((match) => Number(match[1])));

  for (let previous = 1; previous < version; previous += 1) {
    if (!changelogs.has(previous)) {
      problems.push(`the header says version ${version}, so a "## Changed from v${previous}" section must say what that revision changed`);
    }
  }
  for (const logged of changelogs) {
    if (logged >= version) {
      problems.push(`there is a "## Changed from v${logged}" section but the header says version ${version}`);
    }
  }

  const revision = revisionSection(body);
  if (revision === null) {
    problems.push('there is no `## Revision` section, so the version is stated in only one place');
  } else if (!new RegExp(`\\bv${version}\\b`).test(revision)) {
    problems.push(`the Revision section never says v${version}; the header and the Revision section disagree about which version this is`);
  }

  if (problems.length > 0) failures.push({ name, problems });
}

if (failures.length > 0) {
  console.error('Brief version identity check failed.\n');
  console.error('A round that cannot tell which version of a brief is the specification stops');
  console.error('and asks, which is correct and costs a round-trip. It has happened twice.\n');
  for (const failure of failures) {
    console.error(`  ${DIRECTORY}/${failure.name}`);
    for (const problem of failure.problems) console.error(`    - ${problem}`);
  }
  process.exit(1);
}

console.log(`Brief version identity check passed: ${versioned} versioned brief(s), ${unversioned} predating the convention.`);
