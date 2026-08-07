import { Readable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import {
  MinioExportFileStore,
  type MinioExportClientFactory,
} from '../src/export/file-store';
import type { ExportFileStoreError } from '../src/export/export.errors';

const endpoint = { host: 'minio.internal', port: 9000, useSSL: true } as const;

function storeWithClient() {
  const objects = new Map<string, Buffer>();
  const client = {
    putObject: vi.fn(async (_bucket: string, fileId: string, contents: Buffer) => {
      objects.set(fileId, Buffer.from(contents));
      return { etag: 'fixture', versionId: null };
    }),
    getObject: vi.fn(async (_bucket: string, fileId: string) => {
      const contents = objects.get(fileId);
      if (!contents) {
        throw Object.assign(new Error('SDK leaked this message'), { code: 'NoSuchKey', statusCode: 404 });
      }
      return Readable.from(Buffer.from(contents));
    }),
    removeObject: vi.fn(async (_bucket: string, fileId: string) => {
      objects.delete(fileId);
    }),
  };
  const clientFactory = vi.fn<MinioExportClientFactory>(() => client);
  return {
    store: new MinioExportFileStore({
      endpoint,
      bucket: 'tide-exports',
      region: 'fixture-region',
      accessKey: 'fixture-access',
      secretKey: 'fixture-secret',
    }, clientFactory),
    client,
    clientFactory,
  };
}

async function readBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe('MinioExportFileStore', () => {
  it('round-trips the same bytes through the ExportFileStore interface', async () => {
    const { store, client, clientFactory } = storeWithClient();
    const contents = Buffer.from('PK\x03\x04 fixture workbook');

    // Client construction is lazy: assembling the store does not call MinIO.
    expect(clientFactory).not.toHaveBeenCalled();
    await store.write('export-1.xlsx', contents);
    expect(await readBuffer(await store.open('export-1.xlsx'))).toEqual(contents);
    expect(clientFactory).toHaveBeenCalledOnce();
    expect(client.putObject).toHaveBeenCalledWith('tide-exports', 'export-1.xlsx', contents, contents.length);

    await store.delete('export-1.xlsx');
    await expect(store.open('export-1.xlsx')).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
    expect(client.removeObject).toHaveBeenCalledWith('tide-exports', 'export-1.xlsx');
  });

  it('maps a missing object without exposing the SDK message', async () => {
    const { store } = storeWithClient();

    let result: unknown;
    try {
      await store.open('missing.xlsx');
    } catch (error: unknown) {
      result = error;
    }
    expect(result).toMatchObject({ code: 'FILE_NOT_FOUND' });
    expect((result as ExportFileStoreError).message).not.toContain('SDK leaked this message');
  });

  // The distinction is the whole point: "your file does not exist" and "the
  // store is unreachable" send the user and the operator to different places.
  // A single FILE_NOT_FOUND for both would pass the test above and still lie.
  it.each([
    ['a network failure', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
    ['a rejected key', Object.assign(new Error('nope'), { code: 'AccessDenied', statusCode: 403 })],
    ['a bucket that does not exist', Object.assign(new Error('nope'), { code: 'NoSuchBucket', statusCode: 404 })],
  ])('reports %s as FILE_STORE_UNAVAILABLE, not a missing file', async (_label, thrown) => {
    const clientFactory = vi.fn<MinioExportClientFactory>(() => ({
      putObject: vi.fn(async () => { throw thrown; }),
      getObject: vi.fn(async () => { throw thrown; }),
      removeObject: vi.fn(async () => { throw thrown; }),
    }));
    const store = new MinioExportFileStore({
      endpoint,
      bucket: 'tide-exports',
      accessKey: 'fixture-access',
      secretKey: 'fixture-secret',
    }, clientFactory);

    let result: unknown;
    try {
      await store.open('export-1.xlsx');
    } catch (error: unknown) {
      result = error;
    }
    expect(result).toMatchObject({ code: 'FILE_STORE_UNAVAILABLE' });
    expect((result as ExportFileStoreError).message).not.toContain(thrown.message);
  });

  it('passes the parsed client endpoint and never creates a bucket', async () => {
    const { store, clientFactory } = storeWithClient();

    await store.write('export-2.xlsx', Buffer.from('content'));

    expect(clientFactory).toHaveBeenCalledWith({
      endPoint: 'minio.internal',
      port: 9000,
      useSSL: true,
      accessKey: 'fixture-access',
      secretKey: 'fixture-secret',
      region: 'fixture-region',
    });
  });
});
