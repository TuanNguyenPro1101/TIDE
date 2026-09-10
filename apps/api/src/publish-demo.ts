import { createDatabase } from '@tide/db';

import { createWorkbookFileStore } from './binding/file-store';
import { publishDemoWorkbook } from './demo/publish';
import { publishDebtPlanWorkbook } from './demo/publish-debt-plan';
import { publishObjectiveRegisterWorkbook } from './demo/publish-objective-register';
import { loadEnvironment } from './config';

async function main(): Promise<void> {
  // The publisher is a bootstrap command, not the API process. It uses the
  // same selected workbook driver so a cluster bootstrap can publish into the
  // durable bucket while the documented local command keeps its filesystem
  // defaults.
  const environment = loadEnvironment({
    ...process.env,
    ...(process.env.EXPORT_STORAGE_DRIVER === undefined && process.env.EXPORT_DIRECTORY === undefined
      ? { EXPORT_DIRECTORY: './var/exports' }
      : {}),
  });
  const database = createDatabase({ connectionString: environment.DATABASE_URL });
  try {
    const fileStore = createWorkbookFileStore(environment);
    const cashflow = await publishDemoWorkbook(database, fileStore);
    const debt = await publishDebtPlanWorkbook(database, fileStore);
    const objectiveRegister = await publishObjectiveRegisterWorkbook(database, fileStore);
    process.stdout.write(JSON.stringify({
      event: cashflow.published || debt.published || objectiveRegister.published
        ? 'demo_publish_complete'
        : 'demo_publish_already_complete',
      workbooks: [
        { templateCode: 'CASHFLOW_DEMO', workbookFileId: cashflow.fileId },
        { templateCode: 'DEBT_PLAN', workbookFileId: debt.fileId },
        { templateCode: 'OBJECTIVE_REGISTER', workbookFileId: objectiveRegister.fileId },
      ],
    }) + '\n');
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({ event: 'demo_publish_failed', message: String(error) })}\n`);
  process.exitCode = 1;
});
