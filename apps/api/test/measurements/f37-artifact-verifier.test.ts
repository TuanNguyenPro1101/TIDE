import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { verifyF37C3PairArtifacts } from './f37-artifact-verifier';
import { resolveF37CaptureResultsDirectory } from './f37-capture-output';

const historicalResultsDirectory = path.resolve(__dirname, '../../../../founder docs/F37-R2-results');
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function c3PairDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'f37-c3-pair-'));
  temporaryDirectories.push(directory);
  await Promise.all([
    cp(path.join(historicalResultsDirectory, 'c3-edge-unanalysed.json'), path.join(directory, 'c3-edge-unanalysed.json')),
    cp(path.join(historicalResultsDirectory, 'c3-edge-analysed.json'), path.join(directory, 'c3-edge-analysed.json')),
  ]);
  return directory;
}

describe('F37 C3-pair artifact verifier', () => {
  it('accepts the isolated C3 evidence pair without requiring the five unrelated screen artifacts', async () => {
    const index = await verifyF37C3PairArtifacts(await c3PairDirectory());

    expect(index.expectedFiles).toEqual(['c3-edge-unanalysed.json', 'c3-edge-analysed.json']);
    expect(index.cells).toHaveLength(2);
    expect(index.localScreen).toBe('FAIL');
  });
});

describe('F37 capture output directory', () => {
  it('uses only the dedicated capture variable and leaves the verifier input variable unable to redirect writes', () => {
    const defaultDirectory = path.resolve('/private/tmp/f37-default-results');

    expect(resolveF37CaptureResultsDirectory(defaultDirectory, {
      F37_R2_RESULTS_DIRECTORY: '/private/tmp/f37-verifier-input',
    })).toBe(defaultDirectory);
    expect(resolveF37CaptureResultsDirectory(defaultDirectory, {
      F37_R2_CAPTURE_RESULTS_DIRECTORY: '/private/tmp/f37-capture-output',
      F37_R2_RESULTS_DIRECTORY: '/private/tmp/f37-verifier-input',
    })).toBe('/private/tmp/f37-capture-output');
  });
});
