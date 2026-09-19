/**
 * The CLI refuses an output directory that resolves inside the repository,
 * comparing real paths so `..` segments and symlinks cannot slip through
 * (BRIEF-M7a.md, "The source, and the rule that it never enters the repo").
 *
 * Fixture -> wrong implementation it rejects:
 * - repoRoot itself, a nested path, and a path reached through `..` ->
 *   a prefix check on the unresolved string (which a `..` segment defeats).
 * - a symlink into the repo -> not resolving real paths at all.
 * - a path outside, including one that does not exist yet -> refusing
 *   every path, or crashing on a path with no existing ancestor check.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { assertOutDirOutsideRepo, OutDirInsideRepoError } from '../src/objective-migration/out-dir-guard';

describe('assertOutDirOutsideRepo', () => {
  let repoRoot: string;
  let tempDirs: string[];

  beforeEach(() => {
    repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-repo-'));
    tempDirs = [repoRoot];
  });

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses the repo root itself', () => {
    expect(() => assertOutDirOutsideRepo(repoRoot, repoRoot)).toThrow(OutDirInsideRepoError);
  });

  it('refuses a directory nested inside the repo, even one that does not exist yet', () => {
    const outDir = path.join(repoRoot, 'apps', 'api', 'does-not-exist-yet');
    expect(() => assertOutDirOutsideRepo(outDir, repoRoot)).toThrow(OutDirInsideRepoError);
  });

  it('refuses a path reached through ".." that resolves back inside the repo', () => {
    const outsideSibling = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-sibling-'));
    tempDirs.push(outsideSibling);
    // Built with plain string concatenation, NOT path.join — path.join
    // would normalize the ".." away before the guard ever saw it, which
    // would let a naive `outDir.startsWith(repoRoot)` check pass by
    // accident on an already-resolved string. Keeping the literal ".."
    // in the string is what actually exercises "resolve before compare".
    const outDir = `${outsideSibling}/../${path.basename(repoRoot)}/apps`;
    expect(outDir.startsWith(repoRoot)).toBe(false); // decoy check: the raw string does NOT start with repoRoot
    expect(() => assertOutDirOutsideRepo(outDir, repoRoot)).toThrow(OutDirInsideRepoError);
  });

  it('refuses a symlink whose real target is inside the repo', () => {
    const linkParent = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-link-'));
    tempDirs.push(linkParent);
    const symlinkPath = path.join(linkParent, 'looks-external');
    fs.symlinkSync(repoRoot, symlinkPath, 'dir');
    const outDir = path.join(symlinkPath, 'output');
    expect(() => assertOutDirOutsideRepo(outDir, repoRoot)).toThrow(OutDirInsideRepoError);
  });

  it('accepts a path genuinely outside the repo, including one that does not exist yet', () => {
    const outsideBase = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-outside-'));
    tempDirs.push(outsideBase);
    const outDir = path.join(outsideBase, 'nested', 'output-that-does-not-exist');
    expect(() => assertOutDirOutsideRepo(outDir, repoRoot)).not.toThrow();
  });
});
