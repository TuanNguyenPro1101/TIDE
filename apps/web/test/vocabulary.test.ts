import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { submissionStateSchema } from '@tide/shared';
import { describe, expect, it } from 'vitest';
import i18n from '../src/i18n';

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

  // D1 shipped PROCESSING and UNDER_REVIEW both reading 'Đang xử lý', so the
  // badge could not say whether the server was still computing or a person had
  // taken the submission. UAT step 16 tells those two apart by exactly this
  // word. Enumerated from the shared schema, not from a list written here — a
  // guard that reads its own list tests its own list.
  it('gives every submission state a badge no other state uses', () => {
    const byLabel = new Map<string, string[]>();
    for (const state of submissionStateSchema.options) {
      const label = i18n.t(`states.${state}`);
      byLabel.set(label, [...(byLabel.get(label) ?? []), state]);
    }

    const collisions = [...byLabel.entries()].filter(([, states]) => states.length > 1);
    expect(collisions).toEqual([]);
  });
});
