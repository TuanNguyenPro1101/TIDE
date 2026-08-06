import { randomUUID } from 'node:crypto';

import { sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';
import {
  submissionKindSchema,
  isSubmissionCellEditable,
  submissionStateSchema,
  type ListSubmissionsRequest,
  type SubmissionState,
} from '@tide/shared';

import { PostgresBindingRepository } from './binding.repository';
import { DraftPatchError } from '../submission/draft.errors';
import type {
  DerivationSnapshotRecord,
  FactWrite,
  DraftCellPatchInput,
  SubmissionRecord,
  SubmissionCellRecord,
  SubmissionDetailRecord,
  SubmissionEventRecord,
  SubmissionListResult,
  SubmissionReadRepository,
  SubmissionRepository,
  SubmissionRepositoryFactory,
  SubmissionSummaryRecord,
  SubmissionTransactionRepository,
} from '../submission/types';

interface SubmissionRow {
  submission_id: string;
  tenant_id: string;
  tv_id: string;
  entity_id: string;
  period_id: string;
  scenario_id: string;
  fiscal_year: number;
  state: string;
  pinned_snapshot_id: string | null;
  snapshot_id: string | null;
  fact_watermark: Date | null;
  eval_context: unknown;
  kind: string;
  version_no: number;
  supersedes_id: string | null;
  is_current: boolean;
  due_at: Date | null;
  submitted_at: Date | null;
  created_at: Date;
}

interface SubmissionDetailRow extends SubmissionRow {
  cell_sheet_name: string | null;
  cell_ref: string | null;
  cell_raw_value: string | null;
  cell_value_type: string | null;
  cell_reason: string | null;
  cell_updated_by: string | null;
  cell_updated_at: Date | null;
}

interface SubmissionEventRow {
  event_id: string;
  submission_id: string;
  from_state: string | null;
  to_state: string;
  actor: string;
  comment: string | null;
  at: Date;
}

interface PatchedCellRow {
  sheet_name: string;
  cell_ref: string;
  raw_value: string | null;
  value_type: string;
  updated_by: string;
  updated_at: Date;
}

interface SnapshotRow {
  snapshot_id: string;
  fact_watermark: Date;
  eval_context: unknown;
}

function evalContext(value: unknown): { readonly today: string } {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (
    typeof parsed !== 'object'
    || parsed === null
    || typeof (parsed as { today?: unknown }).today !== 'string'
  ) {
    throw new Error('Derivation snapshot has an invalid eval_context.');
  }
  return { today: (parsed as { today: string }).today };
}

function snapshotRecord(row: SnapshotRow): DerivationSnapshotRecord {
  return {
    snapshotId: row.snapshot_id,
    factWatermark: row.fact_watermark,
    evalContext: evalContext(row.eval_context),
  };
}

function summaryFromRow(row: SubmissionRow): SubmissionSummaryRecord {
  return {
    submissionId: row.submission_id,
    tenantId: row.tenant_id,
    tvId: row.tv_id,
    entityId: row.entity_id,
    periodId: row.period_id,
    scenarioId: row.scenario_id,
    kind: submissionKindSchema.parse(row.kind),
    state: submissionStateSchema.parse(row.state),
    versionNo: row.version_no,
    supersedesId: row.supersedes_id,
    isCurrent: row.is_current,
    dueAt: row.due_at,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
  };
}

function rowToSubmission(row: SubmissionRow): SubmissionRecord {
  const state = submissionStateSchema.parse(row.state);
  const hasPinnedId = row.pinned_snapshot_id !== null;
  if (hasPinnedId && (row.snapshot_id === null || row.fact_watermark === null)) {
    throw new Error(`Submission ${row.submission_id} points at a missing derivation snapshot.`);
  }

  return {
    submissionId: row.submission_id,
    tenantId: row.tenant_id,
    tvId: row.tv_id,
    entityId: row.entity_id,
    periodId: row.period_id,
    scenarioId: row.scenario_id,
    fiscalYear: row.fiscal_year,
    state,
    kind: submissionKindSchema.parse(row.kind),
    versionNo: row.version_no,
    supersedesId: row.supersedes_id,
    isCurrent: row.is_current,
    dueAt: row.due_at,
    submittedAt: row.submitted_at,
    createdAt: row.created_at,
    snapshot: hasPinnedId
      ? {
        snapshotId: row.snapshot_id!,
        factWatermark: row.fact_watermark!,
        evalContext: evalContext(row.eval_context),
      }
      : null,
  };
}

function eventFromRow(row: SubmissionEventRow): SubmissionEventRecord {
  return {
    eventId: row.event_id,
    submissionId: row.submission_id,
    fromState: row.from_state === null ? null : submissionStateSchema.parse(row.from_state),
    toState: submissionStateSchema.parse(row.to_state),
    actor: row.actor,
    comment: row.comment,
    at: row.at,
  };
}

function uuid(value: string): unknown {
  return sql`${value}::uuid`;
}

function normalizeCellRef(value: string): string {
  return value.trim().toUpperCase().replace(/\$/g, '');
}

export class PostgresSubmissionRepository implements SubmissionRepository, SubmissionReadRepository {
  readonly bindingRepository: PostgresBindingRepository;

  constructor(
    private readonly db: TideDatabase,
    private readonly tenantId: string,
  ) {
    this.bindingRepository = PostgresBindingRepository.fromDatabase(db, tenantId);
  }

  async listSubmissions(input: ListSubmissionsRequest): Promise<SubmissionListResult> {
    let query = this.db
      .selectFrom('submission as s')
      .select([
        's.submission_id',
        's.tenant_id',
        's.tv_id',
        's.entity_id',
        's.period_id',
        's.scenario_id',
        's.kind',
        's.state',
        's.version_no',
        's.supersedes_id',
        's.is_current',
        's.due_at',
        's.submitted_at',
        's.created_at',
        sql<string>`count(*) over()`.as('total_count'),
      ])
      .where('s.tenant_id', '=', this.tenantId);
    if (input.state) query = query.where('s.state', '=', input.state);
    if (input.kind) query = query.where('s.kind', '=', input.kind);
    if (input.entityId) query = query.where('s.entity_id', '=', input.entityId);
    if (input.periodId) query = query.where('s.period_id', '=', input.periodId);
    if (input.scenarioId) query = query.where('s.scenario_id', '=', input.scenarioId);

    const rows = await query
      .orderBy('s.created_at', 'desc')
      .orderBy('s.submission_id', 'asc')
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize)
      .execute();
    const items = rows.map((row) => summaryFromRow({
      ...row,
      fiscal_year: 0,
      pinned_snapshot_id: null,
      snapshot_id: null,
      fact_watermark: null,
      eval_context: null,
      kind: row.kind,
      version_no: row.version_no,
      supersedes_id: row.supersedes_id,
      is_current: row.is_current,
      due_at: row.due_at,
      submitted_at: row.submitted_at,
      created_at: row.created_at,
    }));
    return {
      items,
      total: rows.length === 0 ? 0 : Number(rows[0]!.total_count),
    };
  }

  async getSubmissionSummary(submissionId: string): Promise<SubmissionSummaryRecord | undefined> {
    const row = await this.db
      .selectFrom('submission as s')
      .select([
        's.submission_id',
        's.tenant_id',
        's.tv_id',
        's.entity_id',
        's.period_id',
        's.scenario_id',
        's.kind',
        's.state',
        's.version_no',
        's.supersedes_id',
        's.is_current',
        's.due_at',
        's.submitted_at',
        's.created_at',
      ])
      .where('s.submission_id', '=', submissionId)
      .where('s.tenant_id', '=', this.tenantId)
      .executeTakeFirst();
    if (!row) return undefined;
    return summaryFromRow({
      ...row,
      fiscal_year: 0,
      pinned_snapshot_id: null,
      snapshot_id: null,
      fact_watermark: null,
      eval_context: null,
      kind: row.kind,
      version_no: row.version_no,
      supersedes_id: row.supersedes_id,
      is_current: row.is_current,
      due_at: row.due_at,
      submitted_at: row.submitted_at,
      created_at: row.created_at,
    });
  }

  async getSubmissionDetail(submissionId: string): Promise<SubmissionDetailRecord | undefined> {
    const result = await sql<SubmissionDetailRow>`
      SELECT s.submission_id,
             s.tenant_id,
             s.tv_id,
             s.entity_id,
             s.period_id,
             s.scenario_id,
             p.fiscal_year,
             s.state,
             s.snapshot_id AS pinned_snapshot_id,
             snapshot.snapshot_id,
             snapshot.fact_watermark,
             snapshot.eval_context,
             s.kind,
             s.version_no,
             s.supersedes_id,
             s.is_current,
             s.due_at,
             s.submitted_at,
             s.created_at,
             c.sheet_name AS cell_sheet_name,
             c.cell_ref AS cell_ref,
             c.raw_value AS cell_raw_value,
             c.value_type AS cell_value_type,
             c.reason AS cell_reason,
             c.updated_by AS cell_updated_by,
             c.updated_at AS cell_updated_at
        FROM submission s
        JOIN period p
          ON p.period_id = s.period_id
         AND p.tenant_id = s.tenant_id
        LEFT JOIN derivation_snapshot snapshot
          ON snapshot.snapshot_id = s.snapshot_id
         AND snapshot.tenant_id = s.tenant_id
        LEFT JOIN submission_cell_value c
          ON c.submission_id = s.submission_id
         AND c.tenant_id = s.tenant_id
       WHERE s.submission_id = ${uuid(submissionId)}
         AND s.tenant_id = ${uuid(this.tenantId)}
       ORDER BY c.updated_at ASC NULLS FIRST, c.sheet_name ASC NULLS FIRST, c.cell_ref ASC NULLS FIRST
    `.execute(this.db);
    const first = result.rows[0];
    if (!first) return undefined;
    const latestEvent = await this.getLatestSubmissionEvent(submissionId);
    const submission = rowToSubmission(first);
    const cells = result.rows
      .filter((row) => (
        row.cell_sheet_name !== null
        && row.cell_ref !== null
        && row.cell_value_type !== null
        && row.cell_updated_by !== null
        && row.cell_updated_at !== null
      ))
      .map((row) => ({
        sheetName: row.cell_sheet_name!,
        cellRef: row.cell_ref!,
        rawValue: row.cell_raw_value,
        valueType: row.cell_value_type! as SubmissionCellRecord['valueType'],
        updatedBy: row.cell_updated_by!,
        updatedAt: row.cell_updated_at!,
      }));
    return {
      summary: summaryFromRow(first),
      fiscalYear: submission.fiscalYear,
      snapshot: submission.snapshot,
      latestEvent,
      cells,
      overlay: {
        state: submission.state,
        cells: result.rows
          .filter((row) => row.cell_sheet_name !== null && row.cell_ref !== null && row.cell_value_type !== null)
          .map((row) => ({
            sheetName: row.cell_sheet_name!,
            cellRef: row.cell_ref!,
            rawValue: row.cell_raw_value,
            valueType: row.cell_value_type! as SubmissionDetailRecord['overlay']['cells'][number]['valueType'],
            reason: row.cell_reason,
          })),
      },
    };
  }

  async getSubmissionEvents(submissionId: string): Promise<readonly SubmissionEventRecord[]> {
    const result = await sql<SubmissionEventRow>`
      SELECT event_id, submission_id, from_state, to_state, actor, comment, at
        FROM submission_event
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
       ORDER BY at ASC, event_id ASC
    `.execute(this.db);
    return result.rows.map(eventFromRow);
  }

  private async getLatestSubmissionEvent(submissionId: string): Promise<SubmissionEventRecord | null> {
    const result = await sql<SubmissionEventRow>`
      SELECT event_id, submission_id, from_state, to_state, actor, comment, at
        FROM submission_event
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
       ORDER BY at DESC, event_id DESC
       LIMIT 1
    `.execute(this.db);
    const row = result.rows[0];
    return row ? eventFromRow(row) : null;
  }

  async withTransaction<T>(
    callback: (repository: SubmissionTransactionRepository) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction().execute(async (transaction) => callback(
      new PostgresSubmissionTransactionRepository(transaction, this.tenantId),
    ));
  }
}

/** The only constructor for tenant-scoped repositories (D11). */
export class PostgresSubmissionRepositoryFactory implements SubmissionRepositoryFactory {
  constructor(private readonly db: TideDatabase) {}

  forTenant(tenantId: string): PostgresSubmissionRepository {
    return new PostgresSubmissionRepository(this.db, tenantId);
  }
}

class PostgresSubmissionTransactionRepository implements SubmissionTransactionRepository {
  readonly bindingRepository: PostgresBindingRepository;

  constructor(
    private readonly db: Transaction<Database>,
    private readonly tenantId: string,
  ) {
    this.bindingRepository = PostgresBindingRepository.fromTransaction(db, tenantId);
  }

  async getSubmission(submissionId: string): Promise<SubmissionRecord | undefined> {
    const result = await sql<SubmissionRow>`
      SELECT s.submission_id,
             s.tenant_id,
             s.tv_id,
             s.entity_id,
             s.period_id,
             s.scenario_id,
             p.fiscal_year,
             s.state,
             s.snapshot_id AS pinned_snapshot_id,
             snapshot.snapshot_id,
             snapshot.fact_watermark,
             snapshot.eval_context,
             s.kind,
             s.version_no,
             s.supersedes_id,
             s.is_current,
             s.due_at,
             s.submitted_at,
             s.created_at
        FROM submission s
        JOIN period p
          ON p.period_id = s.period_id
         AND p.tenant_id = s.tenant_id
        LEFT JOIN derivation_snapshot snapshot
          ON snapshot.snapshot_id = s.snapshot_id
         AND snapshot.tenant_id = s.tenant_id
       WHERE s.submission_id = ${uuid(submissionId)}
         AND s.tenant_id = ${uuid(this.tenantId)}
    `.execute(this.db);
    const row = result.rows[0];
    return row ? rowToSubmission(row) : undefined;
  }

  async compareAndSetState(input: {
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
  }): Promise<boolean> {
    const submittedAt = input.to === 'SUBMITTED' ? sql`now()` : sql`submitted_at`;
    const result = await sql<{ count: string }>`
      UPDATE submission
         SET state = ${input.to},
             submitted_at = ${submittedAt}
       WHERE submission_id = ${uuid(input.submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND state = ${input.from}
      RETURNING submission_id
    `.execute(this.db);
    return result.rows.length === 1;
  }

  async createSnapshot(input: {
    readonly submissionId: string;
    readonly tvId: string;
  }): Promise<DerivationSnapshotRecord> {
    const result = await sql<SnapshotRow>`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(this.tenantId)}, ${uuid(input.submissionId)},
        ${uuid(input.tvId)}, now(),
        jsonb_build_object('today', CURRENT_DATE::text), 'PLAN-DEFAULT', 'DEFAULT'
      )
      RETURNING snapshot_id, fact_watermark, eval_context
    `.execute(this.db);
    const row = result.rows[0];
    if (!row) {
      throw new Error('The derivation snapshot was not created.');
    }
    return snapshotRecord(row);
  }

  async pointSubmissionAtSnapshot(submissionId: string, snapshotId: string): Promise<void> {
    const result = await sql<{ submission_id: string }>`
      UPDATE submission
         SET snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
    `.execute(this.db);
    if (result.numAffectedRows !== 1n) {
      throw new Error(`Submission ${submissionId} could not be pinned to its snapshot.`);
    }
  }

  async insertSubmissionEvent(input: {
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
    readonly actor: string;
    readonly comment: string | null;
  }): Promise<SubmissionEventRecord> {
    const result = await sql<SubmissionEventRow>`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        ${input.from}, ${input.to}, ${input.actor}, ${input.comment}
      )
      RETURNING event_id, submission_id, from_state, to_state, actor, comment, at
    `.execute(this.db);
    const row = result.rows[0];
    if (!row) throw new Error('The submission event was not created.');
    return eventFromRow(row);
  }

  async insertFacts(facts: readonly FactWrite[]): Promise<void> {
    if (facts.length === 0) {
      return;
    }

    const values = sql.join(
      facts.map((fact) => sql`(
        ${uuid(fact.factId)}, ${uuid(this.tenantId)}, ${uuid(fact.entityId)},
        ${uuid(fact.periodId)}, ${uuid(fact.indicatorId)}, ${uuid(fact.scenarioId)},
        ${uuid(fact.dimTupleId)}, ${fact.fiscalYear}, ${fact.sourceType},
        ${fact.componentKey}, ${fact.valueNum}, ${fact.currencyCode}, now(),
        ${fact.createdBy}, ${uuid(fact.submissionId)}, ${uuid(fact.snapshotId)},
        ${fact.reason}
      )`),
      sql`,`,
    );

    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES ${values}
    `.execute(this.db);
  }

  async patchDraftCells(input: {
    readonly submissionId: string;
    readonly actor: { readonly userId: string; readonly entityId: string };
    readonly cells: readonly DraftCellPatchInput[];
  }): Promise<readonly SubmissionCellRecord[]> {
    const submission = await this.getSubmission(input.submissionId);
    if (!submission) {
      throw new DraftPatchError('NOT_FOUND', 'The submission was not found.', {
        submissionId: input.submissionId,
      });
    }
    if (submission.entityId !== input.actor.entityId) {
      throw new DraftPatchError('UNAUTHORISED', 'The actor entity does not own this submission.', {
        submissionId: input.submissionId,
      });
    }
    if (!isSubmissionCellEditable(submission.state)) {
      throw new DraftPatchError('ILLEGAL_TRANSITION', 'The submission is not editable in its current state.', {
        submissionId: input.submissionId,
        state: submission.state,
      });
    }

    const bindings = await this.bindingRepository.getBindings(submission.tvId, this.tenantId);
    const writable = new Map(
      bindings
        .filter((binding) => (
          binding.direction === 'WRITE'
          && (binding.inputMode === 'INPUT_ONLY'
            || (binding.inputMode === 'DERIVED_PLUS_ADJUSTMENT' && binding.sourceType === 'ADJUSTMENT'))
        ))
        .map((binding) => [`${binding.sheetName}\u0000${normalizeCellRef(binding.cellRef)}`, binding]),
    );
    for (const cell of input.cells) {
      const binding = writable.get(`${cell.sheetName}\u0000${normalizeCellRef(cell.cellRef)}`);
      if (!binding || (cell.reason !== null && binding.sourceType !== 'ADJUSTMENT')) {
        throw new DraftPatchError('DRAFT_CELL_INVALID', 'The cell is not a writable adjustment/input cell.', {
          sheetName: cell.sheetName,
          cellRef: cell.cellRef,
        });
      }
    }

    const values = sql.join(
      input.cells.map((cell) => sql`(
        ${uuid(input.submissionId)}, ${cell.sheetName}, ${normalizeCellRef(cell.cellRef)},
        ${uuid(this.tenantId)}, ${cell.rawValue}, ${cell.valueType}, ${input.actor.userId},
        now(), ${cell.reason}
      )`),
      sql`,`,
    );
    const result = await sql<PatchedCellRow>`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type,
        updated_by, updated_at, reason
      ) VALUES ${values}
      ON CONFLICT (submission_id, sheet_name, cell_ref) DO UPDATE
        SET raw_value = EXCLUDED.raw_value,
            value_type = EXCLUDED.value_type,
            updated_by = EXCLUDED.updated_by,
            updated_at = EXCLUDED.updated_at,
            reason = EXCLUDED.reason
      RETURNING sheet_name, cell_ref, raw_value, value_type, updated_by, updated_at
    `.execute(this.db);
    return result.rows.map((row) => ({
      sheetName: row.sheet_name,
      cellRef: row.cell_ref,
      rawValue: row.raw_value,
      valueType: row.value_type as SubmissionCellRecord['valueType'],
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    }));
  }

  async insertApproval(input: {
    readonly submissionId: string;
    readonly actor: string;
    readonly comment: string | null;
    readonly onBehalfOf: string | null;
    readonly signatureRef: string | null;
  }): Promise<void> {
    await sql`
      INSERT INTO approval (
        approval_id, submission_id, tenant_id, step_no, actor, decision, comment,
        signature_ref, on_behalf_of
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        1, ${input.actor}, 'APPROVED', ${input.comment},
        ${input.signatureRef}, ${input.onBehalfOf}
      )
    `.execute(this.db);
  }

  async insertApprovalAudit(input: {
    readonly submissionId: string;
    readonly actor: string;
    readonly snapshotId: string;
    readonly factCount: number;
  }): Promise<void> {
    const payload = JSON.stringify({
      snapshotId: input.snapshotId,
      factCount: input.factCount,
    });
    await sql`
      INSERT INTO audit_log (
        tenant_id, actor, action, object_type, object_id, payload
      ) VALUES (
        ${uuid(this.tenantId)}, ${input.actor}, 'SUBMISSION_APPROVED',
        'submission', ${input.submissionId}, ${payload}::jsonb
      )
    `.execute(this.db);
  }
}
