import { describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import { RequestContextProvider } from '../src/http/request-context';
import { ExportApplicationService } from '../src/export/application.service';
import { ExportQueueService } from '../src/export/queue.service';
import { InMemoryExportFileStore } from '../src/export/file-store';
import type {
  ExportRepositoryFactory,
  ExportRetentionCandidate,
  ExportRequestRecord,
  ExportGenerator,
  ExportJob,
  TenantExportRepository,
} from '../src/export/types';
import type { SubmissionRepositoryFactory } from '../src/submission/types';
import { ExportError } from '../src/export/export.errors';

class RecordingLogger extends JsonLogger {
  readonly errors: Array<{ readonly message: unknown; readonly optionalParams: readonly unknown[] }> = [];
  readonly logs: Array<{ readonly message: unknown; readonly optionalParams: readonly unknown[] }> = [];

  override error(message: unknown, ...optionalParams: unknown[]): void {
    this.errors.push({ message, optionalParams });
  }

  override log(message: unknown, ...optionalParams: unknown[]): void {
    this.logs.push({ message, optionalParams });
  }
}

const IDS = {
  tenant: '00000000-0000-0000-0000-000000000001',
  otherTenant: '00000000-0000-0000-0000-000000000002',
  exportId: '00000000-0000-0000-0000-000000000003',
  submissionId: '00000000-0000-0000-0000-000000000004',
} as const;

type ExportJobFixture = Pick<ExportJob, 'exportId' | 'tenantId' | 'submissionId'>;

function exportJob(): ExportJobFixture {
  return {
    exportId: IDS.exportId,
    tenantId: IDS.tenant,
    submissionId: IDS.submissionId,
  };
}

function submissionRepositoryFactory(entityId = 'unit-entity'): SubmissionRepositoryFactory {
  return {
    forTenant: () => ({
      getSubmissionSummary: async () => ({
        submissionId: IDS.submissionId,
        entityId,
      }),
    }),
  } as unknown as SubmissionRepositoryFactory;
}

class FakeExportRepository implements TenantExportRepository {
  record: ExportRequestRecord = {
    exportId: IDS.exportId,
    tenantId: IDS.tenant,
    submissionId: IDS.submissionId,
    format: 'XLSX',
    state: 'QUEUED',
    fileId: null,
    error: null,
    // Recent on purpose: the reconciler's handoff grace keys on this, and a
    // fixture that ages the shared base would pass whether or not the grace
    // works. A test that needs an orphan past the grace ages its own row.
    requestedAt: new Date(),
  };

  async create(): Promise<ExportRequestRecord> { return this.record; }
  async get(_exportId: string): Promise<ExportRequestRecord | undefined> { return this.record; }
  async findPending(): Promise<readonly ExportRequestRecord[]> {
    return this.record.state === 'QUEUED' || this.record.state === 'RUNNING' ? [this.record] : [];
  }
  async findDoneBefore(): Promise<readonly ExportRetentionCandidate[]> { return []; }

  async claimQueued(): Promise<ExportRequestRecord | undefined> {
    if (this.record.state !== 'QUEUED') return undefined;
    this.record = { ...this.record, state: 'RUNNING', error: null };
    return this.record;
  }

  async markDone(_exportId: string, fileId: string): Promise<void> {
    this.record = { ...this.record, state: 'DONE', fileId, error: null };
  }

  async markFailed(_exportId: string, error: string): Promise<void> {
    this.record = { ...this.record, state: 'FAILED', fileId: null, error };
  }

  async markExpired(_exportId: string): Promise<void> {
    this.record = { ...this.record, state: 'EXPIRED' };
  }
}

function xlsxOnly(generator: ExportGenerator): ReadonlyMap<'XLSX' | 'PDF', ExportGenerator> {
  return new Map<'XLSX' | 'PDF', ExportGenerator>([['XLSX', generator]]);
}

describe('xlsx export queue boundary', () => {
  it('selects the PDF generator and persists a PDF file id for a PDF request', async () => {
    const repository = new FakeExportRepository();
    repository.record = { ...repository.record, format: 'PDF' };
    const pdfGenerator = { generate: vi.fn().mockResolvedValue(Buffer.from('%PDF-fixture')) };
    const fileStore = new InMemoryExportFileStore();
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      new Map<'XLSX' | 'PDF', ExportGenerator>([['PDF', pdfGenerator]]),
      fileStore,
      30,
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: { readonly exportId: string; readonly tenantId: string; readonly submissionId: string } }>): Promise<void>;
    }).process([{
      data: { exportId: IDS.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
    }]);

    expect(pdfGenerator.generate).toHaveBeenCalledWith({
      tenantId: IDS.tenant,
      submissionId: IDS.submissionId,
    });
    expect(repository.record).toMatchObject({ state: 'DONE', fileId: `${IDS.exportId}.pdf` });
    const chunks: Buffer[] = [];
    for await (const chunk of await fileStore.open(`${IDS.exportId}.pdf`)) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    expect(Buffer.concat(chunks).toString()).toBe('%PDF-fixture');
  });

  it('marks a forced generator failure FAILED and exposes that state to status reads', async () => {
    const repository = new FakeExportRepository();
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn().mockRejectedValue(new Error('fixture failure')) }),
      new InMemoryExportFileStore(),
      30,
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: { readonly exportId: string; readonly tenantId: string; readonly submissionId: string } }>): Promise<void>;
    }).process([{
      data: { exportId: IDS.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
    }]);

    expect(repository.record).toMatchObject({ state: 'FAILED', error: 'GENERATION_FAILED' });
    expect((await repository.get(IDS.exportId))?.error).toBe('GENERATION_FAILED');
  });

  it('logs the underlying generator error with its message and stack', async () => {
    const repository = new FakeExportRepository();
    const logger = new RecordingLogger();
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn().mockRejectedValue(new Error('distinct generator failure')) }),
      new InMemoryExportFileStore(),
      30,
      logger,
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: { readonly exportId: string; readonly tenantId: string; readonly submissionId: string } }>): Promise<void>;
    }).process([{
      data: { exportId: IDS.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
    }]);

    const failure = logger.errors.find((entry) => (
      typeof entry.message === 'object'
      && entry.message !== null
      && 'event' in entry.message
      && entry.message.event === 'export_failed'
    ));
    expect(failure?.message).toMatchObject({
      event: 'export_failed',
      exportId: IDS.exportId,
      error: 'GENERATION_FAILED',
      errorName: 'Error',
      errorMessage: 'distinct generator failure',
      errorStack: expect.stringContaining('Error: distinct generator failure'),
    });
  });

  it('keeps a typed ExportError code in the failed export row and log', async () => {
    const repository = new FakeExportRepository();
    const logger = new RecordingLogger();
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn().mockRejectedValue(new ExportError('FORMAT_UNSUPPORTED', 'fixture format failure')) }),
      new InMemoryExportFileStore(),
      30,
      logger,
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: { readonly exportId: string; readonly tenantId: string; readonly submissionId: string } }>): Promise<void>;
    }).process([{
      data: { exportId: IDS.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
    }]);

    expect(repository.record).toMatchObject({ state: 'FAILED', error: 'FORMAT_UNSUPPORTED' });
    expect(logger.errors.some((entry) => (
      typeof entry.message === 'object'
      && entry.message !== null
      && 'event' in entry.message
      && entry.message.event === 'export_failed'
      && (entry.message as { readonly error?: unknown }).error === 'FORMAT_UNSUPPORTED'
    ))).toBe(true);
  });

  it('deletes a written object when markDone cannot record the row', async () => {
    const repository = new FakeExportRepository();
    repository.markDone = vi.fn().mockRejectedValue(new Error('export row update failed'));
    const logger = new RecordingLogger();
    const fileStore = new InMemoryExportFileStore();
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn().mockResolvedValue(Buffer.from('fixture export')) }),
      fileStore,
      30,
      logger,
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await (queue as unknown as {
      process(jobs: Array<{ readonly data: ExportJobFixture }>): Promise<void>;
    }).process([{ data: exportJob() }]);

    expect(repository.record).toMatchObject({ state: 'FAILED', fileId: null });
    await expect(fileStore.open(`${IDS.exportId}.xlsx`)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
    expect(logger.logs.some((entry) => (
      typeof entry.message === 'object'
      && entry.message !== null
      && 'event' in entry.message
      && entry.message.event === 'export_file_compensated'
    ))).toBe(true);
    expect(logger.errors.some((entry) => (
      typeof entry.message === 'object'
      && entry.message !== null
      && 'event' in entry.message
      && entry.message.event === 'export_failed'
    ))).toBe(true);
  });

  it('rethrows and reports a compensating delete failure', async () => {
    const repository = new FakeExportRepository();
    repository.markDone = vi.fn().mockRejectedValue(new Error('export row update failed'));
    const deleteFailure = new Error('object store delete failed');
    const logger = new RecordingLogger();
    const fileStore = new InMemoryExportFileStore();
    fileStore.delete = vi.fn().mockRejectedValue(deleteFailure);
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn().mockResolvedValue(Buffer.from('fixture export')) }),
      fileStore,
      30,
      logger,
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await expect((queue as unknown as {
      process(jobs: Array<{ readonly data: ExportJobFixture }>): Promise<void>;
    }).process([{ data: exportJob() }])).rejects.toBe(deleteFailure);

    expect(repository.record).toMatchObject({ state: 'FAILED', fileId: null });
    expect(logger.errors.some((entry) => (
      typeof entry.message === 'object'
      && entry.message !== null
      && 'event' in entry.message
      && entry.message.event === 'export_file_compensation_failed'
    ))).toBe(true);
  });

  it('rejects when persisting a generation failure fails so pg-boss can retry', async () => {
    const repository = new FakeExportRepository();
    const persistenceFailure = new Error('export row unavailable');
    repository.markFailed = vi.fn().mockRejectedValue(persistenceFailure);
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn().mockRejectedValue(new Error('fixture generation failure')) }),
      new InMemoryExportFileStore(),
      30,
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await expect((queue as unknown as {
      process(jobs: Array<{ readonly data: { readonly exportId: string; readonly tenantId: string; readonly submissionId: string } }>): Promise<void>;
    }).process([{
      data: { exportId: IDS.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
    }])).rejects.toBe(persistenceFailure);
    expect(repository.record.state).toBe('RUNNING');
  });

  it('turns a foreign-tenant file lookup into a not-found result', async () => {
    const foreignRepository: TenantExportRepository = {
      create: async () => undefined,
      get: async () => undefined,
      findPending: async () => [],
      findDoneBefore: async () => [],
      claimQueued: async () => undefined,
      markDone: async () => undefined,
      markFailed: async () => undefined,
      markExpired: async () => undefined,
    };
    const repositoryFactory: ExportRepositoryFactory = {
      forTenant: (tenantId) => tenantId === IDS.tenant ? foreignRepository : foreignRepository,
      listTenantIds: async () => [IDS.tenant, IDS.otherTenant],
    };
    const application = new ExportApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: IDS.otherTenant,
          actor: { userId: 'other-user', entityId: 'other-entity' },
          roleCode: 'TEST',
        },
      }),
      repositoryFactory,
      {} as SubmissionRepositoryFactory,
      {} as ExportQueueService,
      new InMemoryExportFileStore(),
    );

    await expect(application.file(IDS.exportId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('fails an orphaned RUNNING export after restart but leaves a QUEUED export with its job alone', async () => {
    const orphaned: ExportRequestRecord = {
      ...new FakeExportRepository().record,
      exportId: IDS.exportId,
      state: 'RUNNING',
      // Older than the handoff grace so worker-loss recovery applies. Aged on
      // this row, not the shared base — a stale base would pass either way.
      requestedAt: new Date(Date.now() - 10 * 60_000),
    };
    const fresh: ExportRequestRecord = {
      ...new FakeExportRepository().record,
      exportId: '00000000-0000-0000-0000-000000000005',
      state: 'QUEUED',
    };
    const records = new Map([
      [orphaned.exportId, orphaned],
      [fresh.exportId, fresh],
    ]);
    const repository: TenantExportRepository = {
      create: async () => undefined,
      get: async (exportId) => records.get(exportId),
      findPending: async () => [...records.values()].filter((record) => record.state === 'QUEUED' || record.state === 'RUNNING'),
      findDoneBefore: async () => [],
      claimQueued: async () => undefined,
      markDone: async () => undefined,
      markFailed: async (exportId, error) => {
        const record = records.get(exportId);
        if (record) records.set(exportId, { ...record, state: 'FAILED', error });
      },
      markExpired: async () => undefined,
    };
    const repositoryFactory: ExportRepositoryFactory = {
      forTenant: () => repository,
      listTenantIds: async () => [IDS.tenant],
    };
    const queue = new ExportQueueService(
      'postgres://unused',
      repositoryFactory,
      xlsxOnly({ generate: vi.fn() }),
      new InMemoryExportFileStore(),
      30,
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );
    const boss = {
      findJobs: vi.fn().mockResolvedValue([
        {
          // A failed pg-boss row is terminal and must not protect the RUNNING
          // export. This is the export-side watched-red control for the shared
          // created | retry | active predicate.
          data: { exportId: orphaned.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
          state: 'failed',
        },
        {
          data: { exportId: fresh.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
          state: 'created',
        },
      ]),
    };

    await (queue as unknown as {
      reconcilePendingExports(value: typeof boss): Promise<void>;
    }).reconcilePendingExports(boss);

    expect(records.get(orphaned.exportId)).toMatchObject({ state: 'FAILED', error: 'WORKER_LOST' });
    expect(records.get(fresh.exportId)).toMatchObject({ state: 'QUEUED', error: null });
  });

  // Nothing else covered the schedule call, and a retention job on the wrong
  // hour runs silently at the wrong hour forever. pg-boss schedules in UTC
  // unless given a zone, so an unzoned '0 3 * * *' fires at 10:00 in Vietnam —
  // mid-morning, and mid-morning at period close is the system's busiest.
  it('schedules retention for quiet hours where the users are, not in UTC', async () => {
    const repositoryFactory: ExportRepositoryFactory = {
      forTenant: () => new FakeExportRepository(),
      listTenantIds: async () => [IDS.tenant],
    };
    const queue = new ExportQueueService(
      'postgres://unused',
      repositoryFactory,
      xlsxOnly({ generate: vi.fn() }),
      new InMemoryExportFileStore(),
      30,
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );
    const calls: string[] = [];
    const boss = {
      start: vi.fn(async () => { calls.push('start'); }),
      createQueue: vi.fn(async (name: string) => { calls.push(`createQueue:${name}`); }),
      updateQueue: vi.fn(async (name: string) => { calls.push(`updateQueue:${name}`); }),
      findJobs: vi.fn(async () => { calls.push('findJobs'); return []; }),
      work: vi.fn(async (name: string) => { calls.push(`work:${name}`); return 'worker'; }),
      schedule: vi.fn(async () => { calls.push('schedule'); }),
      stop: vi.fn(async () => { calls.push('stop'); }),
    };

    await (queue as unknown as {
      startWithClient(value: typeof boss): Promise<void>;
    }).startWithClient(boss);
    // startWithClient arms the 60s periodic reconciler; stop it so it cannot
    // fire into a later test in this file.
    await (queue as unknown as { onApplicationShutdown(): Promise<void> }).onApplicationShutdown();

    expect(boss.schedule).toHaveBeenCalledWith(
      'tide-export-retention',
      '0 3 * * *',
      {},
      { tz: 'Asia/Ho_Chi_Minh' },
    );
    // Order is part of the contract: a queue must exist before anything works
    // or sends it, and reconciliation must read the job table before this
    // process starts adding to it.
    expect(calls.indexOf('createQueue:tide-export-xlsx')).toBeLessThan(calls.indexOf('findJobs'));
    expect(calls.indexOf('findJobs')).toBeLessThan(calls.indexOf('work:tide-export-xlsx'));
    // notify reaches both createQueue and updateQueue for both queues.
    expect(boss.createQueue).toHaveBeenCalledWith('tide-export-xlsx', { notify: false });
    expect(boss.updateQueue).toHaveBeenCalledWith('tide-export-xlsx', { notify: false });
    expect(boss.createQueue).toHaveBeenCalledWith('tide-export-retention', { notify: false });
    expect(boss.updateQueue).toHaveBeenCalledWith('tide-export-retention', { notify: false });
    // D7-GAP — the nightly drift verification rides this same client. Its
    // queue must exist, be worked, and be scheduled at 03:30 in the users'
    // zone: a detector that is registered but never scheduled is a record, not
    // a control, and one scheduled in UTC runs at 10:30 in Vietnam.
    expect(boss.createQueue).toHaveBeenCalledWith('tide-render-drift', { notify: false });
    expect(boss.updateQueue).toHaveBeenCalledWith('tide-render-drift', { notify: false });
    expect(calls).toContain('work:tide-render-drift');
    expect(boss.schedule).toHaveBeenCalledWith(
      'tide-render-drift',
      '30 3 * * *',
      {},
      { tz: 'Asia/Ho_Chi_Minh' },
    );
  });


  it('expires old DONE objects, keeps young objects readable, and preserves file_id in the row', async () => {
    const oldId = '00000000-0000-0000-0000-000000000006';
    const youngId = '00000000-0000-0000-0000-000000000007';
    const oldFile = 'old-export.xlsx';
    const youngFile = 'young-export.xlsx';
    const records = new Map<string, ExportRequestRecord>([
      [oldId, { ...new FakeExportRepository().record, exportId: oldId, state: 'DONE', fileId: oldFile }],
      [youngId, { ...new FakeExportRepository().record, exportId: youngId, state: 'DONE', fileId: youngFile }],
    ]);
    const requestedAt = new Map([
      [oldId, new Date('2026-07-01T00:00:00Z')],
      [youngId, new Date('2026-08-01T00:00:00Z')],
    ]);
    const repository: TenantExportRepository = {
      create: async () => undefined,
      get: async (exportId) => records.get(exportId),
      findPending: async () => [],
      findDoneBefore: async (cutoff) => [...records.values()]
        .filter((record) => record.state === 'DONE' && (requestedAt.get(record.exportId) ?? cutoff) < cutoff)
        .map((record) => ({ exportId: record.exportId, fileId: record.fileId! })),
      claimQueued: async () => undefined,
      markDone: async () => undefined,
      markFailed: async () => undefined,
      markExpired: async (exportId) => {
        const record = records.get(exportId);
        if (record) records.set(exportId, { ...record, state: 'EXPIRED' });
      },
    };
    const store = new InMemoryExportFileStore();
    await store.write(oldFile, Buffer.from('old export'));
    await store.write(youngFile, Buffer.from('young export'));
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      xlsxOnly({ generate: vi.fn() }),
      store,
      30,
      new JsonLogger(),
      { pollingIntervalSeconds: 2, notify: false, batchSize: 1 },
      10,
      { verifyAllTenants: async () => [] },
    );

    await (queue as unknown as {
      runRetention(now: Date): Promise<void>;
    }).runRetention(new Date('2026-08-07T00:00:00Z'));

    expect(records.get(oldId)).toMatchObject({ state: 'EXPIRED', fileId: oldFile });
    await expect(store.open(oldFile)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
    expect(records.get(youngId)).toMatchObject({ state: 'DONE', fileId: youngFile });
    const youngContents: Buffer[] = [];
    for await (const chunk of await store.open(youngFile)) {
      youngContents.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    expect(Buffer.concat(youngContents).toString()).toBe('young export');
  });

  it('returns FILE_EXPIRED distinctly from a DONE row whose object is missing', async () => {
    const repository = new FakeExportRepository();
    const application = new ExportApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: IDS.tenant,
          actor: { userId: 'unit-user', entityId: 'unit-entity' },
          roleCode: 'TEST',
        },
      }),
      { forTenant: () => repository, listTenantIds: async () => [IDS.tenant] },
      submissionRepositoryFactory(),
      {} as ExportQueueService,
      new InMemoryExportFileStore(),
    );

    repository.record = { ...repository.record, state: 'EXPIRED', fileId: 'expired.xlsx' };
    await expect(application.file(IDS.exportId)).rejects.toMatchObject({ code: 'FILE_EXPIRED' });

    repository.record = { ...repository.record, state: 'DONE', fileId: 'missing.xlsx' };
    await expect(application.file(IDS.exportId)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
  });
});
