import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContrast } from '../contrast-check.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(repositoryRoot, 'tools/contrast-fixtures/low-contrast-tokens.css');
const source = fs.readFileSync(fixture, 'utf8');
const failures = validateContrast(source, [['test-fg', 'test-bg', 4.5]]);

if (failures.length !== 1 || failures[0].ratio >= 4.5) {
  console.error('Expected the contrast fixture to fail the WCAG AA threshold.');
  process.exit(1);
}

console.log(`Contrast fixture correctly fails: ${failures[0].ratio.toFixed(2)}:1 (minimum 4.50:1).`);
