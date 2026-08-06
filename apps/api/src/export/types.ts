import type { ExportFormat, ExportState } from '@tide/shared';
import type { Readable } from 'node:stream';

export interface ExportRequestRecord {
  readonly exportId: string;
  readonly tenantId: string;
  readonly submissionId: string;
  readonly format: ExportFormat;
  readonly state: ExportState;
  readonly fileId: string | null;
  /** A stable error code, never an exception message. */
  readonly error: string | null;
}

export interface CreateExportRecordInput {
  readonly exportId: string;
  readonly submissionId: string;
  readonly format: ExportFormat;
  readonly requestedBy: string;
}

export interface TenantExportRepository {
  create(input: CreateExportRecordInput): Promise<ExportRequestRecord | undefined>;
  get(exportId: string): Promise<ExportRequestRecord | undefined>;
  claimQueued(exportId: string): Promise<ExportRequestRecord | undefined>;
  markDone(exportId: string, fileId: string): Promise<void>;
  markFailed(exportId: string, error: string): Promise<void>;
}

export interface ExportRepositoryFactory {
  forTenant(tenantId: string): TenantExportRepository;
}

export interface ExportJob {
  readonly exportId: string;
  readonly tenantId: string;
  readonly submissionId: string;
}

export interface ExportGenerator {
  generate(input: {
    readonly tenantId: string;
    readonly submissionId: string;
  }): Promise<Buffer>;
}

export interface ExportFileStore {
  write(fileId: string, contents: Buffer): Promise<void>;
  open(fileId: string): Promise<Readable>;
}
