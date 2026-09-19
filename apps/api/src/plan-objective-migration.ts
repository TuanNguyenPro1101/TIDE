import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { assertOutDirOutsideRepo } from './objective-migration/out-dir-guard';
import { planObjectiveMigration } from './objective-migration/migrate';
import type { SourceMap } from './objective-migration/types';

async function main(): Promise<void> {
  const [workbookPath, sourceMapPath, outDir] = process.argv.slice(2);
  if (!workbookPath || !sourceMapPath || !outDir) {
    throw new Error(
      'Usage: pnpm -F api plan:objective-migration <workbook.xlsx> <source-map.json> <out-dir>',
    );
  }

  // `apps/api/src/` -> repo root is three levels up. `apps/api` is CommonJS
  // (package.json "type": "commonjs"), so `__dirname` is available directly
  // — `import.meta.url` is an ESM-only construct and would fail under tsx here.
  const repoRoot = path.resolve(__dirname, '../../..');
  const resolvedOutDir = assertOutDirOutsideRepo(outDir, repoRoot);

  const sourceMap = JSON.parse(await readFile(sourceMapPath, 'utf8')) as SourceMap;
  const result = planObjectiveMigration(workbookPath, sourceMap);

  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'dataset.json'), JSON.stringify(result.dataset, null, 2));
  await writeFile(path.join(outDir, 'reconciliation.md'), result.reconciliationMarkdown);

  process.stdout.write(
    `${JSON.stringify({
      event: 'objective_migration_plan_complete',
      outDir: resolvedOutDir,
      quarters: result.quarterStats.map((quarter) => ({
        quarter: quarter.quarter,
        input: quarter.input,
        kept: quarter.kept.length,
        dropped: quarter.dropped.length,
      })),
    })}\n`,
  );
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      event: 'objective_migration_plan_failed',
      message: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
});
