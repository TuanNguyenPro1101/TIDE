/**
 * Refuses an output directory that resolves inside the repository — real
 * paths compared, so `..` segments and symlinks cannot slip through
 * (BRIEF-M7a.md, "The source, and the rule that it never enters the repo").
 */
import fs from 'node:fs';
import path from 'node:path';

export class OutDirInsideRepoError extends Error {
  constructor(repoRoot: string, target: string) {
    super(`Output directory resolves inside the repository (${repoRoot}): ${target}`);
    this.name = 'OutDirInsideRepoError';
  }
}

/**
 * Resolves `outDir` to a real path — walking up to the nearest existing
 * ancestor when `outDir` itself does not exist yet, so a fresh directory is
 * checked exactly like one already on disk — and throws
 * `OutDirInsideRepoError` if that real path is `repoRoot` or under it.
 * Returns the resolved real path otherwise.
 */
export function assertOutDirOutsideRepo(outDir: string, repoRoot: string): string {
  const realRepoRoot = fs.realpathSync(repoRoot);
  const target = path.resolve(outDir);

  let existingAncestor = target;
  const missingSegments: string[] = [];
  while (!fs.existsSync(existingAncestor)) {
    missingSegments.unshift(path.basename(existingAncestor));
    const parent = path.dirname(existingAncestor);
    if (parent === existingAncestor) break;
    existingAncestor = parent;
  }

  const realAncestor = fs.realpathSync(existingAncestor);
  const realTarget = missingSegments.length > 0 ? path.join(realAncestor, ...missingSegments) : realAncestor;

  const relative = path.relative(realRepoRoot, realTarget);
  const isInsideRepo = relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  if (isInsideRepo) {
    throw new OutDirInsideRepoError(realRepoRoot, realTarget);
  }
  return realTarget;
}
