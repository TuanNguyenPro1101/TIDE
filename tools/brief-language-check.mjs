#!/usr/bin/env node
// A brief is a handoff artefact. CLAUDE.md has required English since J13/J14,
// and the rule was broken again on 2026-08-24 by a handoff script written in
// Vietnamese four turns after that file was read. Prose did not survive the
// orchestrator; this does. Chat with the founder stays Vietnamese; anything an
// agent executes from does not.
//
// Keyed on a ratio, not a count, because an English brief legitimately quotes
// Vietnamese UI strings — the product is Vietnamese. Measured over all 41
// handoff documents on 2026-08-24 the two written in Vietnamese scored 91.2%
// and 84.0%, and the highest English brief scored 13.7%. The threshold sits in
// that gap with room on both sides; if a future English brief approaches it,
// that is worth knowing rather than silencing.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIRECTORY = process.env.BRIEF_LANGUAGE_CHECK_DIRECTORY ?? 'founder docs';
// PROMPT-* files are handoff artefacts too: the same five models execute from
// them, so the English rule applies identically and a Vietnamese prompt would
// reproduce the J13/J14 failure with nothing catching it.
//
// **That fix was a prefix, and a prefix was the wrong shape.** This pattern was
// anchored at the start of the name until 2026-09-07, so
// `AUDIT-PROMPT-CODEX.md` — a prompt for Codex, by name and by content — was
// invisible purely because `AUDIT-` came first. `AGENTS.md` already records
// PROMPT-* escaping this same anchor until 2026-08-31; that round added one
// literal prefix rather than changing the mechanism, and the blind spot
// reappeared in the next naming convention. So the token is matched wherever it
// sits in the name, on hyphen boundaries.
//
// A REPORT-* is deliberately outside the set. The rule is about documents an
// agent *executes from*; a session report is written by an agent afterwards and
// nobody runs it. Sweeping reports in would widen CLAUDE.md's rule rather than
// enforce it — that is the founder's call, not this tool's.
const HANDOFF = /^(?!REPORT-).*(^|-)(BRIEF|PROMPT|CODEX|UAT-E2E)(-|\.).*\.md$/;
const THRESHOLD = 0.4;
const VIETNAMESE = /[ăâđêôơưĂÂĐÊÔƠƯáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/u;

// Named exemptions only, each with the reason in the code.
const EXEMPT = new Map([
  ['BRIEF-J13-J14.md', 'the historical record of the failure this check exists to prevent — kept as written'],
  ['BRIEF-J13-J14-ROUNDTRIP.md', 'its round-trip, same reason'],
]);

const failures = [];
const measured = [];
for (const name of readdirSync(DIRECTORY).sort()) {
  if (!HANDOFF.test(name) || EXEMPT.has(name)) continue;
  const lines = readFileSync(join(DIRECTORY, name), 'utf8').split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0) continue;
  const vietnamese = lines.filter((line) => VIETNAMESE.test(line)).length;
  const ratio = vietnamese / lines.length;
  measured.push({ name, ratio });
  if (ratio > THRESHOLD) failures.push({ name, ratio, vietnamese, total: lines.length });
}

if (failures.length > 0) {
  console.error(`Handoff documents must be written in English (CLAUDE.md line 113).`);
  console.error('Quoting Vietnamese UI strings is fine; writing the brief in Vietnamese is not.\n');
  for (const failure of failures) {
    console.error(`  ${DIRECTORY}/${failure.name} — ${(failure.ratio * 100).toFixed(1)}% of ${failure.total} lines`);
  }
  process.exit(1);
}

const closest = measured.sort((left, right) => right.ratio - left.ratio)[0];
console.log(`Brief language check passed: ${measured.length} handoff documents, ${EXEMPT.size} exempted.`);
if (closest) console.log(`  closest to the ${THRESHOLD * 100}% threshold: ${closest.name} at ${(closest.ratio * 100).toFixed(1)}%`);
