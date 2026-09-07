#!/usr/bin/env node
// The negative fixture for `brief-language-check`. J13/J14 shipped a handoff in
// Vietnamese and it happened again in a PROMPT-* script on 2026-08-24; the
// vietnamese case below is that shape, and it was watched red before this file
// was committed. The english case proves a prompt that only *quotes* Vietnamese
// UI strings still passes.
import { spawnSync } from 'node:child_process';

const CASES = [
  {
    directory: 'tools/brief-language-check-fixtures/english',
    expect: 0,
    why: 'an English PROMPT-* handoff that quotes a few Vietnamese UI strings',
  },
  {
    directory: 'tools/brief-language-check-fixtures/vietnamese',
    expect: 1,
    contains: 'PROMPT-FIXTURE.md',
    why: 'a PROMPT-* handoff written in Vietnamese — the J13/J14 shape, now inside a prompt',
  },
  {
    // The same Vietnamese prompt under a name the anchored pattern could not
    // see. `founder docs/AUDIT-PROMPT-CODEX.md` is the real instance: a prompt
    // for Codex, unchecked for as long as it has existed, purely because
    // `AUDIT-` preceded `PROMPT-`. Watched green before the pattern changed —
    // which is the whole finding — and red after.
    directory: 'tools/brief-language-check-fixtures/unanchored',
    expect: 1,
    contains: 'AUDIT-PROMPT-FIXTURE.md',
    why: 'a Vietnamese prompt whose handoff token is not at the start of the name',
  },
];

let failed = 0;
for (const testCase of CASES) {
  const run = spawnSync('node', ['tools/brief-language-check.mjs'], {
    env: { ...process.env, BRIEF_LANGUAGE_CHECK_DIRECTORY: testCase.directory },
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
console.log(`\nBrief language check fixtures passed: ${CASES.length} cases, 2 watched red.`);
