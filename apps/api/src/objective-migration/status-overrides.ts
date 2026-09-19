/**
 * The optional status-overrides file (BRIEF-M7b.md, founder ruling 6):
 * `{ "<raw text>": "<one of objectiveStatusCodes>" }`, kept outside the repo.
 * Every unmapped status — `0`, empty, `Chưa đạt`, or anything else M7a's
 * normalizer did not match — loads as blank unless this file names it.
 */
import { readFile } from 'node:fs/promises';

import { objectiveStatusCodes } from '@tide/shared';

export class StatusOverrideInvalidError extends Error {
  constructor(readonly rawText: string, readonly target: string) {
    super(
      `Status override ${JSON.stringify(rawText)} -> ${JSON.stringify(target)} is not one of `
      + `objectiveStatusCodes: ${objectiveStatusCodes.join(', ')}.`,
    );
    this.name = 'StatusOverrideInvalidError';
  }
}

/** Validates every value is a real status code (rejects trusting the file blindly). */
export function validateStatusOverrides(overrides: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
  const codes = new Set<string>(objectiveStatusCodes);
  const map = new Map<string, string>();
  for (const [rawText, target] of Object.entries(overrides)) {
    if (!codes.has(target)) {
      throw new StatusOverrideInvalidError(rawText, target);
    }
    map.set(rawText, target);
  }
  return map;
}

/** Loads and validates the overrides file. Returns an empty map when `filePath` is undefined. */
export async function loadStatusOverrides(filePath: string | undefined): Promise<ReadonlyMap<string, string>> {
  if (filePath === undefined) return new Map();
  const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`Status overrides file must be a JSON object: ${filePath}`);
  }
  return validateStatusOverrides(raw as Record<string, string>);
}
