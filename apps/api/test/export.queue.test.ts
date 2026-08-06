import { describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../src/json.logger';
import { RequestContextProvider } from '../src/http/request-context';
import { ExportApplicationService } from '../src/export/application.service';
import { ExportQueueService } from '../src/export/queue.service';
import { InMemoryExportFileStore } from '../src/export/file-store';
import type {
  ExportRepositoryFactory,
  ExportRequestRecord,
  TenantExportRepository,
} from '../src/export/types';

const IDS = {
  tenant: '00000000-0000-0000-0000-000000000001',
  otherTenant: '00000000-0000-0000-0000-000000000002',
  exportId: '00000000-0000-0000-0000-000000000003',
  submissionId: '00000000-0000-0000-0000-000000000004',
} as const;

class FakeExportRepository implements TenantExportRepository {
  record: ExportRequestRecord = {
    exportId: IDS.exportId,
    tenantId: IDS.tenant,
    submissionId: IDS.submissionId,
    format: 'XLSX',
    state: 'QUEUED',
    fileId: null,
    error: null,
  };

  async create(): Promise<ExportRequestRecord> { return this.record; }
  async get(_exportId: string): Promise<ExportRequestRecord | undefined> { return this.record; }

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
}

describe('xlsx export queue boundary', () => {
  it('marks a forced generator failure FAILED and exposes that state to status reads', async () => {
    const repository = new FakeExportRepository();
    const queue = new ExportQueueService(
      'postgres://unused',
      { forTenant: () => repository },
      { generate: vi.fn().mockRejectedValue(new Error('fixture failure')) },
      new InMemoryExportFileStore(),
      new JsonLogger(),
    );

    await (queue as unknown as {
      process(job: { readonly data: { readonly exportId: string; readonly tenantId: string; readonly submissionId: string } }): Promise<void>;
    }).process({
      data: { exportId: IDS.exportId, tenantId: IDS.tenant, submissionId: IDS.submissionId },
    });

    expect(repository.record).toMatchObject({ state: 'FAILED', error: 'GENERATION_FAILED' });
    expect((await repository.get(IDS.exportId))?.error).toBe('GENERATION_FAILED');
  });

  it('turns a foreign-tenant file lookup into a not-found result', async () => {
    const foreignRepository: TenantExportRepository = {
      create: async () => undefined,
      get: async () => undefined,
      claimQueued: async () => undefined,
      markDone: async () => undefined,
      markFailed: async () => undefined,
    };
    const repositoryFactory: ExportRepositoryFactory = {
      forTenant: (tenantId) => tenantId === IDS.tenant ? foreignRepository : foreignRepository,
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
      {} as ExportQueueService,
      new InMemoryExportFileStore(),
    );

    await expect(application.file(IDS.exportId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
