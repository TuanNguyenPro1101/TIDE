/**
 * M7b CLI (BRIEF-M7b.md, "migration-up.sh ... 3. the loader"). Follows
 * `load-opening-balances.ts` / `plan-objective-migration.ts`: usage error on
 * missing args, JSON event lines to stdout/stderr, non-zero exit on failure.
 *
 * Usage:
 *   migrate-objective-data <workbook> <source-map.json> <dataset.json> <out-dir> [status-overrides.json]
 *
 * `<dataset.json>` is M7a's `plan:objective-migration` output (register +
 * kept result rows). `<workbook>` is read again only for the entity
 * catalogue (BRIEF-M7b.md ruling 2), which M7a never extracted. `<out-dir>`
 * must be outside the repository — `load-report.md`/`.json` are written
 * there, next to M7a's own output.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { createDatabase } from '@tide/db';

import { createWorkbookFileStore } from './binding/file-store';
import { loadEnvironment } from './config';
import { readEntities, readWorkbook } from './objective-migration/reader';
import { assertOutDirOutsideRepo } from './objective-migration/out-dir-guard';
import { buildLoadReportJson, writeLoadReport } from './objective-migration/load-report';
import { loadObjectiveRegister, loadObjectiveResultsForQuarter } from './objective-migration/loader';
import { buildRegisterPlan } from './objective-migration/register-plan';
import { loadStatusOverrides } from './objective-migration/status-overrides';
import { publishObjectiveRegisterWorkbookForTenant } from './demo/publish-objective-register';
import { cloneMigrationTenant } from './objective-migration/tenant-clone';
import type { Dataset, SourceMap } from './objective-migration/types';

const QUARTERS = ['2026-Q1', '2026-Q2'] as const;

async function main(): Promise<void> {
  const [workbookPath, sourceMapPath, datasetPath, outDir, statusOverridesPath] = process.argv.slice(2);
  if (!workbookPath || !sourceMapPath || !datasetPath || !outDir) {
    throw new Error(
      'Usage: pnpm -F api migrate:objective-data <workbook> <source-map.json> <dataset.json> <out-dir> [status-overrides.json]',
    );
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required.');

  // `apps/api/src/` -> repo root is three levels up (see `plan-objective-migration.ts`).
  const repoRoot = path.resolve(__dirname, '../../..');
  const resolvedOutDir = assertOutDirOutsideRepo(outDir, repoRoot);

  const sourceMap = JSON.parse(await readFile(sourceMapPath, 'utf8')) as SourceMap;
  if (!sourceMap.entities || !sourceMap.tenant || !sourceMap.viewers) {
    throw new Error('Source map is missing entities/tenant/viewers — BRIEF-M7b.md requires all three.');
  }
  const dataset = JSON.parse(await readFile(datasetPath, 'utf8')) as Dataset;
  const statusOverrides = await loadStatusOverrides(statusOverridesPath);

  const workbook = readWorkbook(workbookPath);
  const entities = readEntities(workbook, sourceMap.entities);
  const branchCount = entities.filter((entity) => entity.entityType === 'BRANCH').length;
  const memberUnitCount = entities.filter((entity) => entity.entityType === 'MEMBER_UNIT').length;
  const parentCount = entities.filter((entity) => entity.entityType === 'PARENT').length;
  process.stdout.write(`${JSON.stringify({
    event: 'objective_migration_entities_read',
    total: entities.length,
    branch: branchCount,
    memberUnit: memberUnitCount,
    parent: parentCount,
  })}\n`);

  const registerPlan = buildRegisterPlan(dataset, entities, QUARTERS);

  const database = createDatabase({ connectionString, statementTimeoutMs: 120_000 });
  const environment = loadEnvironment();
  const fileStore = createWorkbookFileStore(environment);
  try {
    const clone = await cloneMigrationTenant(database, {
      tenantCode: sourceMap.tenant.code,
      tenantName: sourceMap.tenant.name,
      entities,
      registerPlan,
      viewers: sourceMap.viewers,
    });
    process.stdout.write(`${JSON.stringify({
      event: 'objective_migration_tenant_cloned',
      tenantId: clone.tenantId,
      registerRowCount: clone.registerRowCount,
      repointedViewers: clone.repointedViewers,
    })}\n`);

    await publishObjectiveRegisterWorkbookForTenant(database, fileStore, {
      tenantId: clone.tenantId,
      tvId: clone.registerTemplateVersionId,
      indicatorIds: [
        clone.indicatorIds.get('OBJ_CODE')!,
        clone.indicatorIds.get('OBJ_OWNER')!,
        clone.indicatorIds.get('OBJ_LEVEL_1')!,
        clone.indicatorIds.get('OBJ_LEVEL_2')!,
        clone.indicatorIds.get('OBJ_LEVEL_3')!,
        clone.indicatorIds.get('OBJ_TCT_LINK')!,
        clone.indicatorIds.get('OBJ_MEASURE')!,
        clone.indicatorIds.get('OBJ_DETAIL')!,
        clone.indicatorIds.get('OBJ_TARGET')!,
      ],
      emptyTupleId: clone.emptyTupleId,
      rowCount: clone.registerRowCount,
      publishedBy: clone.migrationActorUserId,
    });
    process.stdout.write(`${JSON.stringify({ event: 'objective_migration_register_published' })}\n`);

    const registerLoad = await loadObjectiveRegister(database, fileStore, clone, registerPlan);
    process.stdout.write(`${JSON.stringify({
      event: 'objective_migration_register_loaded',
      ...registerLoad,
      entitiesSubmitted: registerLoad.entitiesSubmitted.length,
    })}\n`);

    const approvedEntityCodes = registerLoad.entitiesSubmitted.map((entry) => entry.entityCode);
    const quarterResults = [];
    for (const quarter of QUARTERS) {
      const result = await loadObjectiveResultsForQuarter(
        database, fileStore, clone, registerPlan, dataset, statusOverrides, quarter, approvedEntityCodes,
      );
      quarterResults.push(result);
      process.stdout.write(`${JSON.stringify({
        event: 'objective_migration_quarter_loaded',
        quarter: result.quarter,
        rowsLoaded: result.rowsLoaded,
        statusCellsWritten: result.statusCellsWritten,
        nonEmptyResultCellsWritten: result.nonEmptyResultCellsWritten,
        milestoneCellsWritten: result.milestoneCellsWritten,
        resultSubmissions: result.entitiesLoaded.length,
      })}\n`);
    }

    const recordsProjected = registerPlan.rows.reduce((sum, row) => sum + row.measureCount, 0);
    const reportInput = {
      tenantCode: sourceMap.tenant.code,
      tenantName: sourceMap.tenant.name,
      entityCount: entities.length,
      branchCount,
      memberUnitCount,
      hierarchyCode: clone.hvId,
      clone,
      registerPlan,
      registerLoad,
      recordsProjected,
      quarters: quarterResults,
      unregisteredResultCodes: registerPlan.unregisteredCodes,
    };
    await writeLoadReport(resolvedOutDir, reportInput);
    process.stdout.write(`${JSON.stringify({
      event: 'objective_migration_load_complete',
      outDir: resolvedOutDir,
      summary: buildLoadReportJson(reportInput),
    })}\n`);
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({
    event: 'objective_migration_load_failed',
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  })}\n`);
  process.exitCode = 1;
});
