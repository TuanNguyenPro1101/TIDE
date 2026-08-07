import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import { Client, type ClientOptions } from 'minio';

import { ExportFileStoreError } from './export.errors';
import type { ExportFileStore } from './types';

function assertFileId(fileId: string): void {
  if (
    path.basename(fileId) !== fileId
    || (!fileId.endsWith('.xlsx') && !fileId.endsWith('.pdf'))
  ) {
    throw new ExportFileStoreError('FILE_NOT_FOUND', 'Export file id must be an xlsx or pdf file name.');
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

  async delete(fileId: string): Promise<void> {
    assertFileId(fileId);
    this.files.delete(fileId);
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

  async delete(fileId: string): Promise<void> {
    assertFileId(fileId);
    try {
      await rm(path.join(this.directory, fileId), { force: true });
    } catch (error) {
      throw new ExportFileStoreError(
        'FILE_DELETE_FAILED',
        error instanceof Error ? error.message : 'Could not delete export file.',
      );
    }
  }
}

export interface MinioExportFileStoreConfig {
  readonly endpoint: {
    readonly host: string;
    readonly port: number;
    readonly useSSL: boolean;
  };
  readonly bucket: string;
  readonly region?: string;
  readonly accessKey: string;
  readonly secretKey: string;
}

type MinioExportClient = Pick<Client, 'getObject' | 'putObject' | 'removeObject'>;
export type MinioExportClientFactory = (options: ClientOptions) => MinioExportClient;

// A missing *object* only. `NoSuchBucket` is deliberately absent: a bucket that
// does not exist is a configuration fault, and reporting it as a missing file
// sends the operator looking in the wrong place.
const MISSING_OBJECT_CODES = new Set(['NoSuchKey', 'NoSuchObject', 'NotFound']);

function minioErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = (error as { readonly code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function isMissingObject(error: unknown): boolean {
  // Code first, and decisive. Falling through to `statusCode === 404` when a
  // code is present re-admits exactly what the set excludes: `NoSuchBucket`
  // is a 404 too, and a missing bucket is configuration, not a missing file.
  const code = minioErrorCode(error);
  if (code !== undefined) return MISSING_OBJECT_CODES.has(code);
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return false;
  return (error as { readonly statusCode?: unknown }).statusCode === 404;
}

/**
 * Request-scoped object storage seam. Client construction is lazy so module
 * assembly and `/healthz` never contact the client's MinIO endpoint.
 */
export class MinioExportFileStore implements ExportFileStore {
  private client: MinioExportClient | undefined;

  constructor(
    private readonly config: MinioExportFileStoreConfig,
    private readonly clientFactory: MinioExportClientFactory = (options) => new Client(options),
  ) {}

  async write(fileId: string, contents: Buffer): Promise<void> {
    assertFileId(fileId);
    try {
      await this.getClient().putObject(
        this.config.bucket,
        fileId,
        contents,
        contents.length,
      );
    } catch {
      throw new ExportFileStoreError('FILE_WRITE_FAILED', 'Could not write export file.');
    }
  }

  async open(fileId: string): Promise<Readable> {
    assertFileId(fileId);
    try {
      return await this.getClient().getObject(this.config.bucket, fileId);
    } catch (error) {
      if (isMissingObject(error)) {
        throw new ExportFileStoreError('FILE_NOT_FOUND', 'Export file not found.');
      }
      // Anything else is the store being unreachable, misconfigured or refusing
      // us. Collapsing it into FILE_NOT_FOUND would tell the user their file
      // does not exist during an outage — the same mistake AUTH_UNAVAILABLE
      // made one round ago, where every app_user failure blamed Keycloak.
      throw new ExportFileStoreError('FILE_STORE_UNAVAILABLE', 'Could not reach the export file store.');
    }
  }

  async delete(fileId: string): Promise<void> {
    assertFileId(fileId);
    try {
      await this.getClient().removeObject(this.config.bucket, fileId);
    } catch {
      throw new ExportFileStoreError('FILE_DELETE_FAILED', 'Could not delete export file.');
    }
  }

  private getClient(): MinioExportClient {
    if (!this.client) {
      const options: ClientOptions = {
        endPoint: this.config.endpoint.host,
        port: this.config.endpoint.port,
        useSSL: this.config.endpoint.useSSL,
        accessKey: this.config.accessKey,
        secretKey: this.config.secretKey,
        ...(this.config.region ? { region: this.config.region } : {}),
      };
      this.client = this.clientFactory(options);
    }
    return this.client;
  }
}
