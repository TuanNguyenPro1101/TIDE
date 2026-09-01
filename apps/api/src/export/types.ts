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
  /** When the request row was written. The reconciler's handoff-grace anchor. */
  readonly requestedAt: Date;
}

export interface CreateExportRecordInput {
  readonly exportId: string;
  readonly submissionId: string;
  readonly format: ExportFormat;
  readonly requestedBy: string;
}

export interface ExportRetentionCandidate {
  readonly exportId: string;
  readonly fileId: string;
}

export interface TenantExportRepository {
  create(input: CreateExportRecordInput): Promise<ExportRequestRecord | undefined>;
  get(exportId: string): Promise<ExportRequestRecord | undefined>;
  findPending(): Promise<readonly ExportRequestRecord[]>;
  findDoneBefore(cutoff: Date): Promise<readonly ExportRetentionCandidate[]>;
  claimQueued(exportId: string): Promise<ExportRequestRecord | undefined>;
  markDone(exportId: string, fileId: string): Promise<void>;
  markFailed(exportId: string, error: string): Promise<void>;
  markExpired(exportId: string): Promise<void>;
}

export interface ExportRepositoryFactory {
  forTenant(tenantId: string): TenantExportRepository;
  listTenantIds(): Promise<readonly string[]>;
}

export interface ExportJob {
  readonly exportId: string;
  readonly tenantId: string;
  readonly submissionId: string;
  /** Optional for jobs written before PDF support; the row remains the source of truth. */
  readonly format?: ExportFormat;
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
  delete(fileId: string): Promise<void>;
}
