import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const localeDirectory = path.resolve(testDirectory, '../src');

describe('Vietnamese domain vocabulary', () => {
  it('keeps the rejected submission noun out of every locale file', () => {
    const localeFiles = readdirSync(localeDirectory)
      .filter((fileName) => fileName.includes('i18n') && fileName.endsWith('.ts'));
    const localeText = localeFiles
      .map((fileName) => readFileSync(path.join(localeDirectory, fileName), 'utf8'))
      .join('\n');

    expect(localeText).not.toContain('tờ trình');
  });
});
