#!/usr/bin/env node
// The negative fixtures for `brief-check`. Each red case is a shape that has
// either happened or is one hand-edit away from happening, and each has been
// watched to fail before this file was committed.
import { spawnSync } from 'node:child_process';

const CASES = [
  {
    directory: 'tools/brief-check-fixtures/green',
    expect: 0,
    why: 'header, Revision section and both changelogs agree on v3',
  },
  {
    directory: 'tools/brief-check-fixtures/missing-changelog',
    expect: 1,
    contains: 'Changed from v2',
    why: 'v3 with no record of what v2 changed — a reader cannot follow the revisions',
  },
  {
    directory: 'tools/brief-check-fixtures/orphan-changelog',
    expect: 1,
    contains: 'the header says version 2',
    why: 'a v2 document carrying a "Changed from v2" section, which is the shape a stale changelog leaves behind',
  },
  {
    directory: 'tools/brief-check-fixtures/revision-disagrees',
    expect: 1,
    contains: 'never says v3',
    why: 'the F38 shape: header says one version, Revision section says another, and a round correctly stopped rather than guess',
  },
];

let failed = 0;
for (const testCase of CASES) {
  const run = spawnSync('node', ['tools/brief-check.mjs'], {
    env: { ...process.env, BRIEF_CHECK_DIRECTORY: testCase.directory },
    encoding: 'utf8',
  });
  const output = `${run.stdout}${run.stderr}`;
  if (run.status !== testCase.expect) {
    failed += 1;
    console.error(`FAIL ${testCase.directory}: expected exit ${testCase.expect}, got ${run.status}`);
    console.error(output);
    continue;
  }
  if (testCase.contains && !output.includes(testCase.contains)) {
    failed += 1;
    console.error(`FAIL ${testCase.directory}: exit code was right but the message never said "${testCase.contains}"`);
    console.error(output);
    continue;
  }
  console.log(`ok   ${testCase.directory} — ${testCase.why}`);
}

if (failed > 0) process.exit(1);
console.log(`\nBrief check fixtures passed: ${CASES.length} cases, ${CASES.length - 1} of them watched red.`);
