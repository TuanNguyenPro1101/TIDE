import { randomUUID } from 'node:crypto';

import { sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';
import { submissionStateSchema, type SubmissionState } from '@tide/shared';

import { PostgresBindingRepository } from './binding.repository';
import type {
  DerivationSnapshotRecord,
  FactWrite,
  SubmissionRecord,
  SubmissionRepository,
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
    snapshot: hasPinnedId
      ? {
        snapshotId: row.snapshot_id!,
        factWatermark: row.fact_watermark!,
        evalContext: evalContext(row.eval_context),
      }
      : null,
  };
}

function uuid(value: string): unknown {
  return sql`${value}::uuid`;
}

export class PostgresSubmissionRepository implements SubmissionRepository {
  constructor(
    private readonly db: TideDatabase,
    private readonly tenantId: string,
  ) {}

  async withTransaction<T>(
    callback: (repository: SubmissionTransactionRepository) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction().execute(async (transaction) => callback(
      new PostgresSubmissionTransactionRepository(transaction, this.tenantId),
    ));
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
             snapshot.eval_context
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
  }): Promise<void> {
    await sql`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        ${input.from}, ${input.to}, ${input.actor}, ${input.comment}
      )
    `.execute(this.db);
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

  async insertApproval(input: {
    readonly submissionId: string;
    readonly actor: string;
    readonly comment: string | null;
  }): Promise<void> {
    await sql`
      INSERT INTO approval (
        approval_id, submission_id, tenant_id, step_no, actor, decision, comment
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        1, ${input.actor}, 'APPROVED', ${input.comment}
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
