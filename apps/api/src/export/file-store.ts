import { access, mkdir, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';

import { ExportFileStoreError } from './export.errors';
import type { ExportFileStore } from './types';

function assertFileId(fileId: string): void {
  if (path.basename(fileId) !== fileId || !fileId.endsWith('.xlsx')) {
    throw new ExportFileStoreError('FILE_NOT_FOUND', 'Export file id must be an xlsx file name.');
  }
}

export class InMemoryExportFileStore implements ExportFileStore {
  private readonly files = new Map<string, Buffer>();

  async write(fileId: string, contents: Buffer): Promise<void> {
    assertFileId(fileId);
    if (this.files.has(fileId)) {
      throw new ExportFileStoreError('FILE_WRITE_FAILED', `Export file already exists: ${fileId}`);
    }
    this.files.set(fileId, Buffer.from(contents));
  }

  async open(fileId: string): Promise<Readable> {
    assertFileId(fileId);
    const contents = this.files.get(fileId);
    if (!contents) {
      throw new ExportFileStoreError('FILE_NOT_FOUND', `Export file not found: ${fileId}`);
    }
    return Readable.from(Buffer.from(contents));
  }
}

/** Local/on-premise seam. The directory is distinct from immutable workbooks. */
export class FilesystemExportFileStore implements ExportFileStore {
  constructor(private readonly directory: string) {}

  async write(fileId: string, contents: Buffer): Promise<void> {
    assertFileId(fileId);
    try {
      await mkdir(this.directory, { recursive: true });
      await writeFile(path.join(this.directory, fileId), contents, { flag: 'wx' });
    } catch (error) {
      throw new ExportFileStoreError(
        'FILE_WRITE_FAILED',
        error instanceof Error ? error.message : 'Could not write export file.',
      );
    }
  }

  async open(fileId: string): Promise<Readable> {
    assertFileId(fileId);
    const target = path.join(this.directory, fileId);
    try {
      await access(target);
    } catch {
      throw new ExportFileStoreError('FILE_NOT_FOUND', `Export file not found: ${fileId}`);
    }
    return createReadStream(target);
  }
}
