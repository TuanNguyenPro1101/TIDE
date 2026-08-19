import { Inject, Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { createExportRequestSchema, type CreateExportRequest } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { ExportError, ExportFileStoreError } from './export.errors';
import {
  EXPORT_FILE_STORE,
  EXPORT_REPOSITORY_FACTORY,
  ExportQueueService,
} from './queue.service';
import { EXPORT_SUBMISSION_REPOSITORY_FACTORY } from './export.tokens';
import { newExportId } from '../data/export.repository';
import type { SubmissionRepositoryFactory } from '../submission/types';
import { assertCanReadSubmission } from '../submission/read-authorization';
import type { ExportFileStore, ExportRepositoryFactory, ExportRequestRecord } from './types';

@Injectable()
export class ExportApplicationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(EXPORT_REPOSITORY_FACTORY)
    private readonly repositoryFactory: ExportRepositoryFactory,
    @Inject(EXPORT_SUBMISSION_REPOSITORY_FACTORY)
    private readonly submissionRepositoryFactory: SubmissionRepositoryFactory,
    @Inject(ExportQueueService)
    private readonly queue: ExportQueueService,
    @Inject(EXPORT_FILE_STORE)
    private readonly fileStore: ExportFileStore,
  ) {}

  async create(submissionId: string, input: CreateExportRequest): Promise<ExportRequestRecord> {
    const parsed = createExportRequestSchema.parse(input);
    const context = this.requestContext.get();
    await this.assertCanReadSubmission(submissionId, context);
    const repository = this.repositoryFactory.forTenant(context.tenantId);
    const exportId = newExportId();
    const created = await repository.create({
      exportId,
      submissionId,
      format: parsed.format,
      requestedBy: context.actor.userId,
    });
    if (!created) {
      throw new ExportError('NOT_FOUND', 'The submission was not found.', { submissionId });
    }

    try {
      await this.queue.enqueue({
        exportId: created.exportId,
        tenantId: context.tenantId,
        submissionId: created.submissionId,
        format: created.format,
      });
    } catch (error) {
      await repository.markFailed(created.exportId, error instanceof ExportError ? error.code : 'QUEUE_UNAVAILABLE');
      throw error;
    }
    return created;
  }

  async status(exportId: string): Promise<ExportRequestRecord> {
    const record = await this.repository().get(exportId);
    if (!record) throw new ExportError('NOT_FOUND', 'The export was not found.', { exportId });
    await this.assertCanReadSubmission(record.submissionId, this.requestContext.get());
    return record;
  }

  async file(exportId: string): Promise<{ readonly record: ExportRequestRecord; readonly stream: Readable }> {
    const record = await this.status(exportId);
    if (record.state === 'EXPIRED') {
      throw new ExportError('FILE_EXPIRED', 'The export file has expired.', { exportId });
    }
    if (record.state !== 'DONE' || !record.fileId) {
      throw new ExportError('NOT_READY', 'The export file is not ready.', { exportId, state: record.state });
    }
    try {
      return { record, stream: await this.fileStore.open(record.fileId) };
    } catch (error) {
      if (error instanceof ExportFileStoreError && error.code === 'FILE_NOT_FOUND') {
        throw new ExportError('FILE_NOT_FOUND', 'The export file was not found.', { exportId });
      }
      throw new ExportError(
        'FILE_STORE_UNAVAILABLE',
        'The export file store could not be reached.',
        { exportId },
      );
    }
  }

  private repository() {
    return this.repositoryFactory.forTenant(this.requestContext.get().tenantId);
  }

  private async assertCanReadSubmission(
    submissionId: string,
    context: ReturnType<RequestContextProvider['get']>,
  ): Promise<void> {
    const summary = await this.submissionRepositoryFactory
      .forTenant(context.tenantId)
      .getSubmissionSummary(submissionId);
    if (!summary) {
      throw new ExportError('NOT_FOUND', 'The submission was not found.', { submissionId });
    }
    assertCanReadSubmission(context, summary);
  }
}
