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
  };
}

const columns = sql`export_id, tenant_id, submission_id, format, state, file_id, error`;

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
}

export class PostgresExportRepositoryFactory implements ExportRepositoryFactory {
  constructor(private readonly db: TideDatabase) {}

  forTenant(tenantId: string): TenantExportRepository {
    return new PostgresExportRepository(this.db, tenantId);
  }
}

export function newExportId(): string {
  return randomUUID();
}
