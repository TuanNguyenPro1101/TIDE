import { Readable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import {
  MinioWorkbookFileStore,
  type MinioWorkbookClientFactory,
} from '../src/binding/file-store';

const endpoint = { host: 'minio.internal', port: 9000, useSSL: false } as const;

function storeWithClient() {
  const objects = new Map<string, Buffer>();
  const missing = () => Object.assign(new Error('missing'), { code: 'NotFound', statusCode: 404 });
  const client = {
    statObject: vi.fn(async (_bucket: string, objectName: string) => {
      if (!objects.has(objectName)) throw missing();
      return {
        etag: 'fixture',
        lastModified: new Date(0),
        metaData: {},
        size: objects.get(objectName)!.length,
      };
    }),
    putObject: vi.fn(async (_bucket: string, objectName: string, contents: Buffer) => {
      objects.set(objectName, Buffer.from(contents));
      return { etag: 'fixture', versionId: null };
    }),
    getObject: vi.fn(async (_bucket: string, objectName: string) => {
      const contents = objects.get(objectName);
      if (!contents) throw missing();
      return Readable.from(Buffer.from(contents));
    }),
  };
  const clientFactory = vi.fn<MinioWorkbookClientFactory>(() => client);
  return {
    store: new MinioWorkbookFileStore({
      endpoint,
      bucket: 'tide-workbooks',
      region: 'fixture-region',
      accessKey: 'fixture-access',
      secretKey: 'fixture-secret',
    }, clientFactory),
    client,
    clientFactory,
    objects,
  };
}

describe('MinioWorkbookFileStore', () => {
  it('round-trips workbook JSON and keeps client construction lazy', async () => {
    const { store, client, clientFactory } = storeWithClient();
    const workbook = { sheets: [{ name: 'Fixture', cells: [] }] };

    expect(clientFactory).not.toHaveBeenCalled();
    const fileId = await store.writeJson(workbook, 'published-fixture');
    expect(await store.readJson(fileId)).toEqual(workbook);
    expect(clientFactory).toHaveBeenCalledOnce();
    expect(client.statObject).toHaveBeenCalledWith('tide-workbooks', 'published-fixture.json');
    expect(client.putObject).toHaveBeenCalledWith(
      'tide-workbooks',
      'published-fixture.json',
      expect.any(Buffer),
      expect.any(Number),
    );
    expect(client.getObject).toHaveBeenCalledWith('tide-workbooks', 'published-fixture.json');
  });

  it('refuses a second write for the same id instead of overwriting the workbook', async () => {
    const { store, client, objects } = storeWithClient();

    await store.writeJson({ version: 1 }, 'immutable-fixture');
    await expect(store.writeJson({ version: 2 }, 'immutable-fixture'))
      .rejects.toMatchObject({ code: 'FILE_ALREADY_EXISTS' });

    expect(client.putObject).toHaveBeenCalledOnce();
    expect(JSON.parse(objects.get('immutable-fixture.json')!.toString('utf8'))).toEqual({ version: 1 });
  });

  it('maps a missing object to FILE_NOT_FOUND', async () => {
    const { store } = storeWithClient();

    await expect(store.readJson('missing-fixture')).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
  });
});
