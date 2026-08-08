import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';

import type { WorkbookDef } from '@tide/calc-engine';
import { Client, type ClientOptions } from 'minio';
import type { ApiEnvironment } from '@tide/shared';

import type { WorkbookFileStore } from './types';

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** A bounded LRU for immutable published workbook JSON, never for sessions. */
export class PublishedWorkbookCache {
  private readonly entries = new Map<string, WorkbookDef>();

  constructor(private readonly capacity = 32) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new Error('Workbook cache capacity must be a positive integer.');
    }
  }

  get(fileId: string): WorkbookDef | undefined {
    const hit = this.entries.get(fileId);
    if (!hit) {
      return undefined;
    }
    this.entries.delete(fileId);
    this.entries.set(fileId, hit);
    return cloneJson(hit);
  }

  set(fileId: string, workbook: WorkbookDef): void {
    this.entries.delete(fileId);
    this.entries.set(fileId, cloneJson(workbook));
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest === undefined) {
        break;
      }
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Test/local adapter; production can provide MinIO/S3 without changing binding code. */
export class InMemoryWorkbookFileStore implements WorkbookFileStore {
  private readonly files = new Map<string, unknown>();

  constructor(initial: ReadonlyMap<string, unknown> = new Map()) {
    for (const [fileId, workbook] of initial) {
      this.files.set(fileId, cloneJson(workbook));
    }
  }

  async readJson(fileId: string): Promise<unknown> {
    const value = this.files.get(fileId);
    if (value === undefined) {
      throw new Error(`Workbook file not found: ${fileId}`);
    }
    return cloneJson(value);
  }

  async writeJson(workbook: unknown, preferredFileId?: string): Promise<string> {
    const fileId = preferredFileId ?? `workbook-${randomUUID()}`;
    if (this.files.has(fileId)) {
      throw new WorkbookFileStoreError('FILE_ALREADY_EXISTS', `Workbook file already exists: ${fileId}`);
    }
    this.files.set(fileId, cloneJson(workbook));
    return fileId;
  }
}

/** Local adapter for development and the standalone bootstrap command. */
export class FilesystemWorkbookFileStore implements WorkbookFileStore {
  constructor(private readonly directory: string) {}

  async readJson(fileId: string): Promise<unknown> {
    if (path.basename(fileId) !== fileId) {
      throw new Error('Workbook file id must be a file name.');
    }
    const source = await readFile(path.join(this.directory, `${fileId}.json`), 'utf8');
    return JSON.parse(source) as unknown;
  }

  async writeJson(workbook: unknown, preferredFileId?: string): Promise<string> {
    const fileId = preferredFileId ?? `workbook-${randomUUID()}`;
    if (path.basename(fileId) !== fileId) {
      throw new Error('Workbook file id must be a file name.');
    }
    await mkdir(this.directory, { recursive: true });
    await writeFile(
      path.join(this.directory, `${fileId}.json`),
      `${JSON.stringify(workbook)}\n`,
      { encoding: 'utf8', flag: 'wx' },
    );
    return fileId;
  }
}

export interface MinioWorkbookFileStoreConfig {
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

type MinioWorkbookClient = Pick<Client, 'getObject' | 'putObject' | 'statObject'>;
export type MinioWorkbookClientFactory = (options: ClientOptions) => MinioWorkbookClient;

const MISSING_OBJECT_CODES = new Set(['NoSuchKey', 'NoSuchObject', 'NotFound']);

function minioErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = (error as { readonly code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function isMissingObject(error: unknown): boolean {
  const code = minioErrorCode(error);
  if (code !== undefined) return MISSING_OBJECT_CODES.has(code);
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return false;
  return (error as { readonly statusCode?: unknown }).statusCode === 404;
}

function assertFileId(fileId: string): void {
  if (!fileId || path.basename(fileId) !== fileId) {
    throw new Error('Workbook file id must be a file name.');
  }
}

function objectName(fileId: string): string {
  assertFileId(fileId);
  return `${fileId}.json`;
}

async function readStream(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Immutable published workbook adapter. MinIO's client does not expose a
 * conditional put, so this uses stat-then-put. A generated id is a UUID and a
 * caller-supplied id is checked before it can overwrite an existing object.
 */
export class MinioWorkbookFileStore implements WorkbookFileStore {
  private client: MinioWorkbookClient | undefined;

  constructor(
    private readonly config: MinioWorkbookFileStoreConfig,
    private readonly clientFactory: MinioWorkbookClientFactory = (options) => new Client(options),
  ) {}

  async readJson(fileId: string): Promise<unknown> {
    const name = objectName(fileId);
    try {
      const object = await this.getClient().getObject(this.config.bucket, name);
      return JSON.parse((await readStream(object)).toString('utf8')) as unknown;
    } catch (error) {
      if (isMissingObject(error)) {
        throw new WorkbookFileStoreError('FILE_NOT_FOUND', 'Workbook file not found.');
      }
      if (error instanceof WorkbookFileStoreError) throw error;
      throw new WorkbookFileStoreError('FILE_STORE_UNAVAILABLE', 'Could not read the workbook file store.');
    }
  }

  async writeJson(workbook: unknown, preferredFileId?: string): Promise<string> {
    const fileId = preferredFileId ?? `workbook-${randomUUID()}`;
    const name = objectName(fileId);
    const contents = Buffer.from(`${JSON.stringify(workbook)}\n`, 'utf8');

    try {
      await this.getClient().statObject(this.config.bucket, name);
      throw new WorkbookFileStoreError('FILE_ALREADY_EXISTS', `Workbook file already exists: ${fileId}`);
    } catch (error) {
      if (error instanceof WorkbookFileStoreError) throw error;
      if (!isMissingObject(error)) {
        throw new WorkbookFileStoreError('FILE_STORE_UNAVAILABLE', 'Could not check the workbook file store.');
      }
    }

    try {
      await this.getClient().putObject(this.config.bucket, name, contents, contents.length);
      return fileId;
    } catch {
      throw new WorkbookFileStoreError('FILE_WRITE_FAILED', 'Could not write the workbook file.');
    }
  }

  private getClient(): MinioWorkbookClient {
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

export type WorkbookFileStoreErrorCode =
  | 'FILE_NOT_FOUND'
  | 'FILE_ALREADY_EXISTS'
  | 'FILE_WRITE_FAILED'
  | 'FILE_STORE_UNAVAILABLE';

export class WorkbookFileStoreError extends Error {
  constructor(readonly code: WorkbookFileStoreErrorCode, message: string) {
    super(message);
    this.name = 'WorkbookFileStoreError';
  }
}

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`${name} is required for the MinIO workbook driver.`);
  return value;
}

export function createWorkbookFileStore(
  environment: Pick<ApiEnvironment, 'WORKBOOK_STORAGE_DRIVER' | 'WORKBOOK_DIRECTORY' | 'WORKBOOK_S3_BUCKET'
    | 'EXPORT_S3_ENDPOINT' | 'EXPORT_S3_REGION' | 'EXPORT_S3_ACCESS_KEY_ID' | 'EXPORT_S3_SECRET_ACCESS_KEY'>,
): WorkbookFileStore {
  if (environment.WORKBOOK_STORAGE_DRIVER === 'filesystem') {
    return new FilesystemWorkbookFileStore(environment.WORKBOOK_DIRECTORY);
  }
  return new MinioWorkbookFileStore({
    endpoint: required(environment.EXPORT_S3_ENDPOINT, 'EXPORT_S3_ENDPOINT'),
    bucket: required(environment.WORKBOOK_S3_BUCKET, 'WORKBOOK_S3_BUCKET'),
    region: environment.EXPORT_S3_REGION,
    accessKey: required(environment.EXPORT_S3_ACCESS_KEY_ID, 'EXPORT_S3_ACCESS_KEY_ID'),
    secretKey: required(environment.EXPORT_S3_SECRET_ACCESS_KEY, 'EXPORT_S3_SECRET_ACCESS_KEY'),
  });
}
