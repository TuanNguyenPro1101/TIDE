import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { WorkbookDef } from '@tide/calc-engine';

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
    this.files.set(fileId, cloneJson(workbook));
    return fileId;
  }
}

/** Local/on-premise adapter: published immutable workbook files are mounted in the image volume. */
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
