import { createDatabase } from '@tide/db';

import { FilesystemWorkbookFileStore } from './binding/file-store';
import { publishDemoWorkbook } from './demo/publish';
import { loadEnvironment } from './config';

async function main(): Promise<void> {
  // The publisher is a local bootstrap command, not the API process. Keep the
  // documented three-command demo convenient while the API boot schema still
  // rejects a filesystem driver with no explicit writable directory.
  const environment = loadEnvironment({
    ...process.env,
    ...(process.env.EXPORT_STORAGE_DRIVER === undefined && process.env.EXPORT_DIRECTORY === undefined
      ? { EXPORT_DIRECTORY: './var/exports' }
      : {}),
  });
  const database = createDatabase({ connectionString: environment.DATABASE_URL });
  try {
    const result = await publishDemoWorkbook(
      database,
      new FilesystemWorkbookFileStore(environment.WORKBOOK_DIRECTORY),
    );
    process.stdout.write(JSON.stringify({
      event: result.published ? 'demo_publish_complete' : 'demo_publish_already_complete',
      workbookFileId: result.fileId,
    }) + '\n');
  } finally {
    await database.destroy();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({ event: 'demo_publish_failed', message: String(error) })}\n`);
  process.exitCode = 1;
});
