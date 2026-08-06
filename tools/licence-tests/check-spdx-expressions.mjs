import { isLicenceAllowed } from '../licence-check.mjs';

// The allowlist from rule #12, passed explicitly so this fixture does not
// silently start passing if someone widens the real one.
const allowed = new Set(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC']);

// Each case says what wrong answer it rejects, because a table of booleans
// nobody can read is not a fixture either.
const cases = [
  ['MIT', true, 'a bare allowlisted identifier'],
  ['GPL-3.0-only', false, 'a bare identifier that is not allowlisted'],

  // The case that cost us: a disjunction lets us choose, so one allowed term
  // is enough. Round 21 pinned pg-boss five majors back over exactly this.
  ['(MIT OR CC0-1.0)', true, 'a disjunction with one allowlisted term'],
  ['MIT OR CC0-1.0', true, 'the same disjunction without parentheses'],
  ['(GPL-3.0-only OR CC0-1.0)', false, 'a disjunction with no allowlisted term'],

  // A conjunction binds us to every term, so one bad term poisons it. This is
  // the direction that must never be loosened into an `includes` check.
  ['(MIT AND Apache-2.0)', true, 'a conjunction where every term is allowlisted'],
  ['(MIT AND CC-BY-4.0)', false, 'a conjunction carrying a term we do not allow'],
  ['(MIT AND GPL-3.0-only)', false, 'the specific trap: allowlisted term first, copyleft second'],

  // Anything we cannot parse confidently must stop the build.
  ['(MIT OR (ISC AND CC0-1.0))', false, 'nested parentheses we do not parse'],
  ['MIT OR Apache-2.0 AND CC0-1.0', false, 'mixed OR/AND with no precedence rules'],
  ['Apache-2.0 WITH LLVM-exception', false, 'a WITH exception clause'],
  ['', false, 'an empty declaration'],
  [undefined, false, 'a missing declaration'],
];

let failed = 0;
for (const [expression, expected, why] of cases) {
  const actual = isLicenceAllowed(expression, allowed);
  if (actual !== expected) {
    console.error(`SPDX expression case failed (${why}): ${JSON.stringify(expression)} → ${actual}, expected ${expected}`);
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`${failed} SPDX expression case(s) failed.`);
  process.exit(1);
}

console.log(`SPDX expression parsing passed: ${cases.length} cases, disjunction and conjunction both.`);
