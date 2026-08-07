import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createCalcEngine } from '@tide/calc-engine';
import { createDatabase, SEED_IDS } from '@tide/db';

import { FilesystemWorkbookFileStore } from '../../../apps/api/src/binding/file-store';
import { PostgresSubmissionRepositoryFactory } from '../../../apps/api/src/data/submission.repository';
import { XlsxExportGenerator } from '../../../apps/api/src/export/generator';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const output = process.env.OUTPUT_XLSX;
  if (!databaseUrl || !output) {
    throw new Error('DATABASE_URL and OUTPUT_XLSX are required.');
  }

  const database = createDatabase({ connectionString: databaseUrl });
  try {
    const repositoryFactory = new PostgresSubmissionRepositoryFactory(database);
    const generator = new XlsxExportGenerator(
      repositoryFactory,
      new FilesystemWorkbookFileStore(process.env.WORKBOOK_DIRECTORY ?? './var/workbooks'),
      createCalcEngine,
    );
    const workbook = await generator.generate({
      tenantId: SEED_IDS.tenant,
      submissionId: SEED_IDS.submissions.unitC,
    });
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, workbook);

    const detail = await repositoryFactory.forTenant(SEED_IDS.tenant).getSubmissionDetail(SEED_IDS.submissions.unitC);
    if (!detail?.snapshot) throw new Error('The seeded approved submission has no snapshot.');
    process.stdout.write(JSON.stringify({
      output,
      bytes: workbook.length,
      submissionId: detail.summary.submissionId,
      versionNo: detail.summary.versionNo,
      snapshotId: detail.snapshot.snapshotId,
      approver: 'seed-approver',
      approvedAt: '2026-01-31T08:00:00.000Z',
    }) + '\n');
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
