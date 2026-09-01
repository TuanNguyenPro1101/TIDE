import { randomUUID } from 'node:crypto';

import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';
import {
  exportFormatSchema,
  exportStateSchema,
  type ExportFormat,
  type ExportState,
} from '@tide/shared';

import type {
  CreateExportRecordInput,
  ExportRepositoryFactory,
  ExportRetentionCandidate,
  ExportRequestRecord,
  TenantExportRepository,
} from '../export/types';

/** The migration already owns this table; this row is its data-access shape. */
interface ExportRequestRow {
  export_id: string;
  tenant_id: string;
  submission_id: string;
  format: string;
  state: string;
  file_id: string | null;
  error: string | null;
  requested_at: Date;
}

function uuid(value: string): unknown {
  return sql`${value}::uuid`;
}

function record(row: ExportRequestRow): ExportRequestRecord {
  return {
    exportId: row.export_id,
    tenantId: row.tenant_id,
    submissionId: row.submission_id,
    format: exportFormatSchema.parse(row.format),
    state: exportStateSchema.parse(row.state),
    fileId: row.file_id,
    error: row.error,
    requestedAt: row.requested_at,
  };
}

const columns = sql`export_id, tenant_id, submission_id, format, state, file_id, error, requested_at`;

export class PostgresExportRepository implements TenantExportRepository {
  constructor(
    private readonly db: TideDatabase,
    private readonly tenantId: string,
  ) {}

  async create(input: CreateExportRecordInput): Promise<ExportRequestRecord | undefined> {
    const result = await sql<ExportRequestRow>`
      INSERT INTO export_request (
        export_id, tenant_id, submission_id, format, state, requested_by
      )
      SELECT ${uuid(input.exportId)}, s.tenant_id, s.submission_id,
             ${input.format}, 'QUEUED', ${input.requestedBy}
        FROM submission s
       WHERE s.submission_id = ${uuid(input.submissionId)}
         AND s.tenant_id = ${uuid(this.tenantId)}
      RETURNING ${columns}
    `.execute(this.db);
    const row = result.rows[0];
    return row ? record(row) : undefined;
  }

  async get(exportId: string): Promise<ExportRequestRecord | undefined> {
    const result = await sql<ExportRequestRow>`
      SELECT ${columns}
        FROM export_request
       WHERE export_id = ${uuid(exportId)}
         AND tenant_id = ${uuid(this.tenantId)}
    `.execute(this.db);
    const row = result.rows[0];
    return row ? record(row) : undefined;
  }

  async findPending(): Promise<readonly ExportRequestRecord[]> {
    const result = await sql<ExportRequestRow>`
      SELECT ${columns}
        FROM export_request
       WHERE tenant_id = ${uuid(this.tenantId)}
         AND state IN ('QUEUED', 'RUNNING')
       ORDER BY requested_at, export_id
    `.execute(this.db);
    return result.rows.map(record);
  }

  async findDoneBefore(cutoff: Date): Promise<readonly ExportRetentionCandidate[]> {
    const result = await sql<ExportRetentionCandidate>`
      SELECT export_id AS "exportId", file_id AS "fileId"
        FROM export_request
       WHERE tenant_id = ${uuid(this.tenantId)}
         AND state = 'DONE'
         AND requested_at < ${cutoff}
         AND file_id IS NOT NULL
       ORDER BY requested_at, export_id
    `.execute(this.db);
    return result.rows;
  }

  async claimQueued(exportId: string): Promise<ExportRequestRecord | undefined> {
    const result = await sql<ExportRequestRow>`
      UPDATE export_request
         SET state = 'RUNNING', error = NULL
       WHERE export_id = ${uuid(exportId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND state = 'QUEUED'
      RETURNING ${columns}
    `.execute(this.db);
    const row = result.rows[0];
    return row ? record(row) : undefined;
  }

  async markDone(exportId: string, fileId: string): Promise<void> {
    const result = await sql<Pick<ExportRequestRow, 'export_id'>>`
      UPDATE export_request
         SET state = 'DONE', file_id = ${fileId}, error = NULL
       WHERE export_id = ${uuid(exportId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND state = 'RUNNING'
      RETURNING export_id
    `.execute(this.db);
    if (result.rows.length !== 1) {
      throw new Error(`Export ${exportId} was not running when marked done.`);
    }
  }

  async markFailed(exportId: string, error: string): Promise<void> {
    await sql`
      UPDATE export_request
         SET state = 'FAILED', error = ${error}, file_id = NULL
       WHERE export_id = ${uuid(exportId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND state IN ('QUEUED', 'RUNNING')
    `.execute(this.db);
  }

  async markExpired(exportId: string): Promise<void> {
    await sql`
      UPDATE export_request
         SET state = 'EXPIRED', error = NULL
       WHERE export_id = ${uuid(exportId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND state = 'DONE'
    `.execute(this.db);
  }
}

export class PostgresExportRepositoryFactory implements ExportRepositoryFactory {
  constructor(private readonly db: TideDatabase) {}

  forTenant(tenantId: string): TenantExportRepository {
    return new PostgresExportRepository(this.db, tenantId);
  }

  async listTenantIds(): Promise<readonly string[]> {
    const result = await sql<{ readonly tenant_id: string }>`
      SELECT tenant_id
        FROM tenant
       ORDER BY tenant_id
    `.execute(this.db);
    return result.rows.map((row) => row.tenant_id);
  }
}

export function newExportId(): string {
  return randomUUID();
}
