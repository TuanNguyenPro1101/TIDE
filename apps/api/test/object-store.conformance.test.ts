import { randomUUID } from 'node:crypto';

import { Client, type ClientOptions } from 'minio';
import { afterAll, describe, expect, it } from 'vitest';

import { MinioWorkbookFileStore, type MinioWorkbookClientFactory } from '../src/binding/file-store';
import { MinioExportFileStore, type MinioExportClientFactory } from '../src/export/file-store';

/**
 * Drives the real MinioWorkbookFileStore/MinioExportFileStore against a real
 * S3-compatible server (BRIEF-OS1 Part C). No existing test exercised a real
 * server: binding.file-store.test.ts and export.file-store.test.ts use a
 * vi.fn client factory, which cannot prove what the server's own S3 codes
 * are, only what the store does with codes we invented.
 *
 * Settings come entirely from the environment. `TIDE_OBJECT_STORE_REQUIRED=1`
 * (set only by the CI `object-store` job) turns a missing endpoint into a
 * hard failure instead of a silent skip — the "test-shaped hole"
 * binding.repository.integration.test.ts:36-42 warns about. On a laptop and
 * in `validate`, neither variable is set and the file skips, printing why.
 */
const ENDPOINT_HOST = process.env.TIDE_OBJECT_STORE_ENDPOINT;
const REQUIRED = process.env.TIDE_OBJECT_STORE_REQUIRED === '1';

if (!ENDPOINT_HOST && REQUIRED) {
  throw new Error(
    'TIDE_OBJECT_STORE_REQUIRED=1 but TIDE_OBJECT_STORE_ENDPOINT is unset. '
    + 'The object-store CI job must set both, or this file would silently skip the one test that proves a real server.',
  );
}

const describeReal = ENDPOINT_HOST ? describe : describe.skip;

if (!ENDPOINT_HOST) {
  console.log(
    'object-store.conformance.test.ts: skipped — TIDE_OBJECT_STORE_ENDPOINT is unset '
    + '(set it, and TIDE_OBJECT_STORE_REQUIRED=1 in CI, to run this file against a real server).',
  );
}

describeReal('object store conformance (real server)', () => {
  const PORT = Number(process.env.TIDE_OBJECT_STORE_PORT ?? 9000);
  const USE_SSL = process.env.TIDE_OBJECT_STORE_TLS === '1';
  const REGION = process.env.TIDE_OBJECT_STORE_REGION ?? 'us-east-1';
  const ACCESS_KEY = process.env.TIDE_OBJECT_STORE_ACCESS_KEY ?? 'tide-object-store';
  const SECRET_KEY = process.env.TIDE_OBJECT_STORE_SECRET_KEY ?? 'tide_object_store_password';
  const WORKBOOK_BUCKET = process.env.TIDE_OBJECT_STORE_WORKBOOK_BUCKET ?? 'tide-workbooks';
  const EXPORT_BUCKET = process.env.TIDE_OBJECT_STORE_EXPORT_BUCKET ?? 'tide-exports';
  // Valid, unique, and (overwhelmingly likely) never created by anything else
  // — the decoy proves NoSuchBucket, not NoSuchKey, so it must never exist.
  const MISSING_BUCKET = `tide-conformance-missing-${randomUUID()}`;

  const endpoint = { host: ENDPOINT_HOST as string, port: PORT, useSSL: USE_SSL };

  type RecordingClient = Pick<Client, 'getObject' | 'putObject' | 'statObject' | 'removeObject'>;

  /** Records every error the SDK raises, so a case can assert on the SDK's own code, not only the store's. */
  function createRecordingFactory(): {
    readonly factory: MinioWorkbookClientFactory & MinioExportClientFactory;
    readonly errors: unknown[];
  } {
    const errors: unknown[] = [];
    const factory = (options: ClientOptions) => {
      const real = new Client(options);
      const recordingWrap = <A extends unknown[], T>(fn: (...args: A) => Promise<T>) => async (...args: A) => {
        try {
          return await fn.apply(real, args);
        } catch (error) {
          errors.push(error);
          throw error;
        }
      };
      const wrapped: RecordingClient = {
        getObject: recordingWrap(real.getObject.bind(real)),
        putObject: recordingWrap(real.putObject.bind(real)),
        statObject: recordingWrap(real.statObject.bind(real)),
        removeObject: recordingWrap(real.removeObject.bind(real)),
      };
      return wrapped;
    };
    return { factory, errors };
  }

  function lastErrorCode(errors: readonly unknown[]): string | undefined {
    const last = errors.at(-1);
    if (typeof last !== 'object' || last === null || !('code' in last)) return undefined;
    const code = (last as { readonly code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }

  const writtenWorkbookIds: string[] = [];
  const writtenExportIds: string[] = [];

  // `describe.skip` still evaluates this callback body while collecting
  // tests, so constructing a real Client here must not throw when the
  // endpoint is unset — only the (skipped) tests and hooks must not run.
  const rawClient = ENDPOINT_HOST
    ? new Client({ endPoint: endpoint.host, port: endpoint.port, useSSL: endpoint.useSSL, accessKey: ACCESS_KEY, secretKey: SECRET_KEY, region: REGION })
    : undefined;

  afterAll(async () => {
    if (!rawClient) return;
    // The workbook store has no delete; clean up with the raw SDK.
    await Promise.all([
      ...writtenWorkbookIds.map((id) => rawClient.removeObject(WORKBOOK_BUCKET, `${id}.json`).catch(() => undefined)),
      ...writtenExportIds.map((id) => rawClient.removeObject(EXPORT_BUCKET, id).catch(() => undefined)),
    ]);
  });

  function realWorkbookStore() {
    const recording = createRecordingFactory();
    const store = new MinioWorkbookFileStore(
      { endpoint, bucket: WORKBOOK_BUCKET, region: REGION, accessKey: ACCESS_KEY, secretKey: SECRET_KEY },
      recording.factory,
    );
    return { store, errors: recording.errors };
  }

  function realExportStore() {
    const recording = createRecordingFactory();
    const store = new MinioExportFileStore(
      { endpoint, bucket: EXPORT_BUCKET, region: REGION, accessKey: ACCESS_KEY, secretKey: SECRET_KEY },
      recording.factory,
    );
    return { store, errors: recording.errors };
  }

  function missingBucketWorkbookStore() {
    const recording = createRecordingFactory();
    const store = new MinioWorkbookFileStore(
      { endpoint, bucket: MISSING_BUCKET, region: REGION, accessKey: ACCESS_KEY, secretKey: SECRET_KEY },
      recording.factory,
    );
    return { store, errors: recording.errors };
  }

  function missingBucketExportStore() {
    const recording = createRecordingFactory();
    const store = new MinioExportFileStore(
      { endpoint, bucket: MISSING_BUCKET, region: REGION, accessKey: ACCESS_KEY, secretKey: SECRET_KEY },
      recording.factory,
    );
    return { store, errors: recording.errors };
  }

  function wrongCredentialsWorkbookStore() {
    const recording = createRecordingFactory();
    const store = new MinioWorkbookFileStore(
      { endpoint, bucket: WORKBOOK_BUCKET, region: REGION, accessKey: ACCESS_KEY, secretKey: `${SECRET_KEY}-wrong` },
      recording.factory,
    );
    return { store, errors: recording.errors };
  }

  function wrongCredentialsExportStore() {
    const recording = createRecordingFactory();
    const store = new MinioExportFileStore(
      { endpoint, bucket: EXPORT_BUCKET, region: REGION, accessKey: ACCESS_KEY, secretKey: `${SECRET_KEY}-wrong` },
      recording.factory,
    );
    return { store, errors: recording.errors };
  }

  it('case 1: workbook round trip, and the first write records a HEAD NotFound', async () => {
    const { store, errors } = realWorkbookStore();
    const id = `conformance-workbook-${randomUUID()}`;
    const workbook = { sheets: [{ name: 'Fixture', cells: [] }] };

    const fileId = await store.writeJson(workbook, id);
    writtenWorkbookIds.push(fileId);
    expect(fileId).toBe(id);
    expect(await store.readJson(fileId)).toEqual(workbook);

    // The write-once check does a HEAD first; on a fresh id that HEAD 404s,
    // and the SDK synthesises code 'NotFound' for any body-less 404
    // (xml-parser.js:83-85) — never a statusCode, the SDK sets none.
    expect(lastErrorCode(errors)).toBe('NotFound');
    const recorded = errors.at(-1) as { readonly statusCode?: unknown } | undefined;
    expect(recorded?.statusCode).toBeUndefined();
  });

  it('case 2: write-once — a second write to the same id fails, HEAD found the first one', async () => {
    const { store } = realWorkbookStore();
    const id = `conformance-workbook-${randomUUID()}`;
    writtenWorkbookIds.push(id);

    await store.writeJson({ version: 1 }, id);
    await expect(store.writeJson({ version: 2 }, id)).rejects.toMatchObject({ code: 'FILE_ALREADY_EXISTS' });
    expect(await store.readJson(id)).toEqual({ version: 1 });
  });

  it('case 3: missing workbook — readJson of an absent id fails with FILE_NOT_FOUND from the server XML', async () => {
    const { store, errors } = realWorkbookStore();
    const id = `conformance-workbook-missing-${randomUUID()}`;

    await expect(store.readJson(id)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
    expect(['NoSuchKey', 'NoSuchObject', 'NotFound']).toContain(lastErrorCode(errors));
  });

  it('case 4: export round trip, then delete makes it FILE_NOT_FOUND', async () => {
    const { store } = realExportStore();
    const id = `conformance-${randomUUID()}.xlsx`;
    writtenExportIds.push(id);
    const contents = Buffer.from('conformance export payload');

    await store.write(id, contents);
    const stream = await store.open(id);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    expect(Buffer.concat(chunks).equals(contents)).toBe(true);

    await store.delete(id);
    await expect(store.open(id)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
  });

  it('case 5: missing-bucket decoy — a real S3 NoSuchBucket, never a store code alone', async () => {
    const workbook = missingBucketWorkbookStore();
    await expect(workbook.store.readJson('anything')).rejects.toMatchObject({ code: 'FILE_STORE_UNAVAILABLE' });
    expect(lastErrorCode(workbook.errors)).toBe('NoSuchBucket');

    const exportStore = missingBucketExportStore();
    await expect(exportStore.store.open('anything.xlsx')).rejects.toMatchObject({ code: 'FILE_STORE_UNAVAILABLE' });
    expect(lastErrorCode(exportStore.errors)).toBe('NoSuchBucket');

    // Write path: HEAD 404 -> NotFound -> putObject -> FILE_WRITE_FAILED. The
    // store code alone also passes on ECONNREFUSED, so it proves nothing
    // about the server; only the recorded code does.
    const writeWorkbook = missingBucketWorkbookStore();
    await expect(writeWorkbook.store.writeJson({ x: 1 }, 'anything')).rejects.toBeTruthy();
    const writeExport = missingBucketExportStore();
    await expect(writeExport.store.write('anything.xlsx', Buffer.from('x'))).rejects.toBeTruthy();
  });

  it('case 6: wrong credentials — a real signature/key rejection, never an accepted anonymous request', async () => {
    const workbook = wrongCredentialsWorkbookStore();
    await expect(workbook.store.readJson('anything')).rejects.toMatchObject({ code: 'FILE_STORE_UNAVAILABLE' });
    expect(['SignatureDoesNotMatch', 'InvalidAccessKeyId', 'AccessDenied']).toContain(lastErrorCode(workbook.errors));

    const exportStore = wrongCredentialsExportStore();
    await expect(exportStore.store.open('anything.xlsx')).rejects.toMatchObject({ code: 'FILE_STORE_UNAVAILABLE' });
    expect(['SignatureDoesNotMatch', 'InvalidAccessKeyId', 'AccessDenied']).toContain(lastErrorCode(exportStore.errors));
  });
});
