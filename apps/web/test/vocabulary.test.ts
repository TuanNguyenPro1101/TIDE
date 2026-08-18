import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { submissionFailureCodeSchema, submissionStateSchema } from '@tide/shared';
import { describe, expect, it } from 'vitest';
import i18n from '../src/i18n';
import { stageKey } from '../src/features/submissions/SubmissionDetail';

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

  it('does not give a stage the badge of a different submission state', () => {
    const badges = new Map(
      submissionStateSchema.options.map((state) => [state, i18n.t(`states.${state}`)]),
    );
    const collisions = submissionStateSchema.options.flatMap((state) => {
      const stage = i18n.t(`stages.${stageKey(state)}`);
      return submissionStateSchema.options
        .filter((otherState) => otherState !== state && badges.get(otherState) === stage)
        .map((otherState) => ({ state, stage, otherState }));
    });

    expect(collisions).toEqual([]);
  });

  // D2 writes a failure code onto the event that hands a failed submit back.
  // The screen falls back to a generic sentence for a code it does not know, so
  // a missing label is silent: the unit is told the submit failed and never
  // told why. Enumerated from the shared enum for the same reason as above.
  it('explains every submit failure code in its own words', () => {
    const generic = i18n.t('detail.submitFailure.UNKNOWN');
    const unexplained = submissionFailureCodeSchema.options.filter((code) => {
      const key = `detail.submitFailure.${code}`;
      const label = i18n.t(key, { defaultValue: generic });
      return label === generic || label === key;
    });

    expect(unexplained).toEqual([]);
  });
});
