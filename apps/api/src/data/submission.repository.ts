import { randomUUID } from 'node:crypto';

import { sql, type Kysely, type Transaction } from 'kysely';
import { tupleSignature, type Database, type TideDatabase } from '@tide/db';
import {
  cellHistorySourceTypeSchema,
  submissionFailureCodeSchema,
  submissionKindSchema,
  isSubmissionCellEditable,
  submissionStateSchema,
  type ConsolidationReadiness,
  type ListSubmissionsRequest,
  type SubmissionState,
} from '@tide/shared';

import { PostgresBindingRepository } from './binding.repository';
import { periodCoordinateCtes } from './period-coordinate';
import { periodAggregateSql, periodScopeCte } from './period-rollup';
import { DraftPatchError } from '../submission/draft.errors';
import { SubmissionCommitError } from '../submission/commit.service';
import type {
  ApprovedRenderRecord,
  ConsolidationIncludedRecord,
  ConsolidationMissingRecord,
  ConsolidationStateRecord,
  DerivationSnapshotRecord,
  FactWrite,
  InternedObjectiveTuple,
  ObjectiveTupleSpec,
  ObjectiveRegisterProjectionInput,
  DraftCellPatchInput,
  SubmissionRecord,
  SubmissionCellRecord,
  SubmissionDetailRecord,
  SubmissionEventRecord,
  SubmissionApprovalRecord,
  SubmissionListResult,
  SubmissionProcessingRecord,
  SubmissionReadRepository,
  SubmissionRepository,
  SubmissionRepositoryFactory,
  SubmissionSummaryRecord,
  SubmissionTransactionRepository,
  WorkflowRouteRecord,
} from '../submission/types';

interface SubmissionRow {
  submission_id: string;
  tenant_id: string;
  tv_id: string;
  template_code: string;
  template_name: string;
  entity_id: string;
  entity_code: string;
  entity_name: string;
  period_id: string;
  period_code: string;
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
  approval_id: string | null;
  approval_submission_id: string | null;
  approval_actor: string | null;
  approval_decision: string | null;
  approval_comment: string | null;
  approval_on_behalf_of: string | null;
  approval_at: Date | null;
}

interface SubmissionEventRow {
  event_id: string;
  submission_id: string;
  tenant_id: string;
  from_state: string | null;
  to_state: string;
  actor: string;
  comment: string | null;
  failure_code: string | null;
  actor_name: string | null;
  at: Date;
}

interface SubmissionProcessingRow {
  submission_id: string;
  entity_id: string;
  processing_actor: string | null;
  processing_at: Date | null;
}

function isPostgresLockTimeout(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === '55P03';
}

interface CellHistoryQueryRow {
  binding_id: string;
  fact_id: string;
  source_type: string;
  component_key: string;
  currency_code: string;
  value_num: string;
  valid_from: Date;
  created_by: string;
  reason: string | null;
  is_live: boolean;
  live_value: string | null;
  total_value: string | null;
  total_currency_code: string | null;
}

interface ConsolidationStateRow {
  submission_id: string;
  entity_id: string;
  hierarchy_version_id: string;
  state: string;
  status_type: string | null;
  child_submission_id: string | null;
  child_entity_id: string | null;
  entity_code: string | null;
  child_state: string | null;
  version_no: number | null;
  is_current: boolean | null;
  has_successor: boolean | null;
  is_eligible: boolean | null;
  eligible_count: number;
  approved_count: number;
  pinned_count: number;
  exact_pinned_count: number;
}

interface ConsolidationParentRow {
  submission_id: string;
  tenant_id: string;
  entity_id: string;
  tv_id: string;
  period_id: string;
  scenario_id: string;
  kind: string;
  state: string;
  hv_id: string | null;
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

interface WorkflowRouteRow {
  step_no: number;
  role_code: string;
  sla_hours: number;
  is_final: boolean;
}

interface ApprovedRenderRow {
  submission_id: string;
  tv_id: string;
  entity_id: string;
  period_id: string;
  scenario_id: string;
  kind: string;
  version_no: number;
  snapshot_id: string;
  fact_watermark: Date;
  eval_context: unknown;
  rendered_hash: string | null;
  rendered_cell_count: number | null;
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

type QueryExecutor = Kysely<Database> | Transaction<Database>;

async function loadConsolidationState(
  db: QueryExecutor,
  tenantId: string,
  submissionId: string,
): Promise<ConsolidationStateRecord | null> {
  const result = await sql<ConsolidationStateRow>`
    WITH parent AS (
      SELECT s.submission_id, s.tenant_id, s.entity_id, s.period_id,
             s.tv_id, s.scenario_id, s.kind, s.state, s.hv_id
        FROM submission s
       WHERE s.submission_id = ${uuid(submissionId)}
         AND s.tenant_id = ${uuid(tenantId)}
         AND s.kind = 'CONSOLIDATED'
    ),
    eligible AS (
      SELECT edge.child_entity_id AS entity_id,
             child_entity.code AS entity_code,
             current_submission.submission_id AS current_submission_id,
             current_submission.state AS current_state,
             current_submission.version_no AS current_version_no
        FROM parent
        JOIN entity_edge edge
          ON edge.hv_id = parent.hv_id
         AND edge.parent_entity_id = parent.entity_id
         AND edge.tenant_id = parent.tenant_id
        JOIN entity child_entity
          ON child_entity.entity_id = edge.child_entity_id
         AND child_entity.tenant_id = parent.tenant_id
        LEFT JOIN LATERAL (
          SELECT s.submission_id, s.state, s.version_no
            FROM submission s
           WHERE s.tenant_id = parent.tenant_id
             AND s.tv_id = parent.tv_id
             AND s.entity_id = edge.child_entity_id
             AND s.period_id = parent.period_id
             AND s.scenario_id = parent.scenario_id
             AND s.kind = 'UNIT'
             AND s.is_current = TRUE
           ORDER BY s.version_no DESC, s.submission_id ASC
           LIMIT 1
        ) current_submission ON TRUE
    ),
    pinned AS (
      SELECT child.submission_id AS child_submission_id,
             child.entity_id,
             child_entity.code AS entity_code,
             child.version_no,
             child.state AS child_state,
             child.is_current,
             EXISTS (
               SELECT 1
                 FROM submission successor
                WHERE successor.tenant_id = child.tenant_id
                  AND successor.supersedes_id = child.submission_id
                  AND successor.is_current = TRUE
             ) AS has_successor,
             EXISTS (
               SELECT 1
                 FROM eligible
                WHERE eligible.current_submission_id = child.submission_id
             ) AS is_eligible,
             child.is_current
               AND child.state = 'APPROVED'
               AND EXISTS (
                 SELECT 1
                   FROM eligible
                  WHERE eligible.current_submission_id = child.submission_id
               ) AS is_exact_current
        FROM parent
        JOIN consolidation_input input
          ON input.consolidated_submission_id = parent.submission_id
         AND input.tenant_id = parent.tenant_id
        JOIN submission child
          ON child.submission_id = input.child_submission_id
         AND child.tenant_id = input.tenant_id
        JOIN entity child_entity
          ON child_entity.entity_id = child.entity_id
         AND child_entity.tenant_id = child.tenant_id
    ),
    metrics AS (
      SELECT
        (SELECT COUNT(*)::int FROM eligible) AS eligible_count,
        (SELECT COUNT(*) FILTER (WHERE eligible.current_state = 'APPROVED')::int FROM eligible)
          AS approved_count,
        (SELECT COUNT(*)::int FROM pinned) AS pinned_count,
        (SELECT COUNT(*) FILTER (WHERE pinned.is_exact_current)::int FROM pinned)
          AS exact_pinned_count
    ),
    status_rows AS (
      SELECT 'INCLUDED'::text AS status_type,
             pinned.child_submission_id,
             pinned.entity_id AS child_entity_id,
             pinned.entity_code,
             pinned.child_state,
             pinned.version_no,
             pinned.is_current,
             pinned.has_successor,
             pinned.is_eligible
        FROM pinned
      UNION ALL
      SELECT 'MISSING'::text AS status_type,
             eligible.current_submission_id AS child_submission_id,
             eligible.entity_id AS child_entity_id,
             eligible.entity_code,
             eligible.current_state AS child_state,
             eligible.current_version_no AS version_no,
             NULL::boolean AS is_current,
             NULL::boolean AS has_successor,
             NULL::boolean AS is_eligible
        FROM eligible
       WHERE eligible.current_submission_id IS NULL
          OR NOT EXISTS (
               SELECT 1
                 FROM pinned
                WHERE pinned.child_submission_id = eligible.current_submission_id
             )
    )
    SELECT parent.submission_id,
           parent.entity_id,
           parent.hv_id AS hierarchy_version_id,
           parent.state,
           status.status_type,
           status.child_submission_id,
           status.child_entity_id,
           status.entity_code,
           status.child_state,
           status.version_no,
           status.is_current,
           status.has_successor,
           status.is_eligible,
           metrics.eligible_count,
           metrics.approved_count,
           metrics.pinned_count,
           metrics.exact_pinned_count
      FROM parent
      CROSS JOIN metrics
      LEFT JOIN status_rows status ON TRUE
     ORDER BY CASE WHEN status.status_type = 'INCLUDED' THEN 0 ELSE 1 END,
              status.entity_code ASC NULLS LAST,
              status.version_no ASC NULLS LAST,
              status.child_submission_id ASC NULLS LAST
  `.execute(db);
  const first = result.rows[0];
  if (!first) return null;
  if (first.hierarchy_version_id === null) {
    throw new Error(`Consolidation ${submissionId} has no hierarchy version.`);
  }
  const state = submissionStateSchema.parse(first.state);
  const eligibleCount = first.eligible_count;
  const approvedCount = first.approved_count;
  const pinnedCount = first.pinned_count;
  const exactPinnedCount = first.exact_pinned_count;
  const exactCurrentApprovedSet = eligibleCount > 0
    && approvedCount === eligibleCount
    && pinnedCount === eligibleCount
    && exactPinnedCount === eligibleCount;
  const editable = isSubmissionCellEditable(state);
  const readiness: ConsolidationReadiness = eligibleCount === 0
    ? 'INVALID_HIERARCHY'
    : !editable && !exactCurrentApprovedSet
      ? 'STALE'
      : approvedCount < eligibleCount
        ? 'WAITING_FOR_UNIT_APPROVALS'
        : !exactCurrentApprovedSet
          ? 'READY_TO_REFRESH'
          : 'READY';
  const included: ConsolidationIncludedRecord[] = [];
  const missing: ConsolidationMissingRecord[] = [];
  for (const row of result.rows) {
    if (row.status_type === null) continue;
    if (row.status_type === 'INCLUDED') {
      if (
        row.child_submission_id === null
        || row.child_entity_id === null
        || row.entity_code === null
        || row.child_state === null
        || row.version_no === null
        || row.is_current === null
        || row.has_successor === null
        || row.is_eligible === null
      ) {
        throw new Error(`Consolidation ${submissionId} has an incomplete included child row.`);
      }
      included.push({
        childSubmissionId: row.child_submission_id,
        entityId: row.child_entity_id,
        entityCode: row.entity_code,
        versionNo: row.version_no,
        state: submissionStateSchema.parse(row.child_state),
        isCurrent: row.is_current,
        stale: !row.is_current || row.has_successor || !row.is_eligible,
      });
      continue;
    }
    if (row.status_type !== 'MISSING' || row.child_entity_id === null || row.entity_code === null) {
      throw new Error(`Consolidation ${submissionId} has an unknown child status row.`);
    }
    missing.push({
      entityId: row.child_entity_id,
      entityCode: row.entity_code,
      currentSubmissionId: row.child_submission_id,
      currentState: row.child_state === null ? null : submissionStateSchema.parse(row.child_state),
      currentVersionNo: row.version_no,
    });
  }
  return {
    submissionId: first.submission_id,
    entityId: first.entity_id,
    hierarchyVersionId: first.hierarchy_version_id,
    state,
    canRefresh: editable,
    stale: included.some((child) => child.stale),
    readiness,
    eligibleCount,
    approvedCount,
    pinnedCount,
    included,
    missing,
  };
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
    templateCode: row.template_code,
    templateName: row.template_name,
    entityId: row.entity_id,
    entityCode: row.entity_code,
    entityName: row.entity_name,
    periodId: row.period_id,
    periodCode: row.period_code,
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
    actorName: row.actor_name,
    comment: row.comment,
    failureCode: submissionFailureCodeSchema.nullable().parse(row.failure_code),
    at: row.at,
  };
}

function approvalFromDetailRow(row: SubmissionDetailRow): SubmissionApprovalRecord | null {
  if (
    row.approval_id === null
    || row.approval_submission_id === null
    || row.approval_actor === null
    || row.approval_decision === null
    || row.approval_at === null
  ) return null;
  if (row.approval_decision !== 'APPROVED' && row.approval_decision !== 'RETURNED') {
    throw new Error(`Submission ${row.submission_id} has an invalid approval decision.`);
  }
  return {
    approvalId: row.approval_id,
    submissionId: row.approval_submission_id,
    actor: row.approval_actor,
    actorName: null,
    decision: row.approval_decision,
    comment: row.approval_comment,
    onBehalfOf: row.approval_on_behalf_of,
    at: row.approval_at,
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
      .innerJoin('entity as e', (join) => join
        .onRef('e.entity_id', '=', 's.entity_id')
        .onRef('e.tenant_id', '=', 's.tenant_id'))
      .innerJoin('period as p', (join) => join
        .onRef('p.period_id', '=', 's.period_id')
        .onRef('p.tenant_id', '=', 's.tenant_id'))
      .innerJoin('template_version as tv', (join) => join
        .onRef('tv.tv_id', '=', 's.tv_id')
        .onRef('tv.tenant_id', '=', 's.tenant_id'))
      .innerJoin('template as t', (join) => join
        .onRef('t.template_id', '=', 'tv.template_id')
        .onRef('t.tenant_id', '=', 'tv.tenant_id'))
      .select([
        's.submission_id',
        's.tenant_id',
        's.tv_id',
        't.code as template_code',
        't.name as template_name',
        's.entity_id',
        'e.code as entity_code',
        'e.name as entity_name',
        's.period_id',
        'p.code as period_code',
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
      entity_code: row.entity_code,
      entity_name: row.entity_name,
      period_code: row.period_code,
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
      .innerJoin('entity as e', (join) => join
        .onRef('e.entity_id', '=', 's.entity_id')
        .onRef('e.tenant_id', '=', 's.tenant_id'))
      .innerJoin('period as p', (join) => join
        .onRef('p.period_id', '=', 's.period_id')
        .onRef('p.tenant_id', '=', 's.tenant_id'))
      .innerJoin('template_version as tv', (join) => join
        .onRef('tv.tv_id', '=', 's.tv_id')
        .onRef('tv.tenant_id', '=', 's.tenant_id'))
      .innerJoin('template as t', (join) => join
        .onRef('t.template_id', '=', 'tv.template_id')
        .onRef('t.tenant_id', '=', 'tv.tenant_id'))
      .select([
        's.submission_id',
        's.tenant_id',
        's.tv_id',
        't.code as template_code',
        't.name as template_name',
        's.entity_id',
        'e.code as entity_code',
        'e.name as entity_name',
        's.period_id',
        'p.code as period_code',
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
      entity_code: row.entity_code,
      entity_name: row.entity_name,
      period_code: row.period_code,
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
             t.code AS template_code,
             t.name AS template_name,
             s.entity_id,
             e.code AS entity_code,
             e.name AS entity_name,
             s.period_id,
             p.code AS period_code,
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
             c.updated_at AS cell_updated_at,
             approval.approval_id,
             approval.submission_id AS approval_submission_id,
             approval.actor AS approval_actor,
             approval.decision AS approval_decision,
             approval.comment AS approval_comment,
             approval.on_behalf_of AS approval_on_behalf_of,
             approval.at AS approval_at
        FROM submission s
        JOIN entity e
          ON e.entity_id = s.entity_id
         AND e.tenant_id = s.tenant_id
        JOIN period p
          ON p.period_id = s.period_id
         AND p.tenant_id = s.tenant_id
        JOIN template_version tv
          ON tv.tv_id = s.tv_id
         AND tv.tenant_id = s.tenant_id
        JOIN template t
          ON t.template_id = tv.template_id
         AND t.tenant_id = tv.tenant_id
        LEFT JOIN derivation_snapshot snapshot
          ON snapshot.snapshot_id = s.snapshot_id
         AND snapshot.tenant_id = s.tenant_id
        LEFT JOIN submission_cell_value c
          ON c.submission_id = s.submission_id
         AND c.tenant_id = s.tenant_id
        LEFT JOIN LATERAL (
          SELECT a.approval_id, a.submission_id, a.actor, a.decision, a.comment,
                 a.on_behalf_of, a.at
            FROM approval a
           WHERE a.submission_id = s.submission_id
             AND a.tenant_id = s.tenant_id
           ORDER BY a.at DESC, a.approval_id DESC
           LIMIT 1
        ) approval ON TRUE
       WHERE s.submission_id = ${uuid(submissionId)}
         AND s.tenant_id = ${uuid(this.tenantId)}
       ORDER BY c.updated_at ASC NULLS FIRST, c.sheet_name ASC NULLS FIRST, c.cell_ref ASC NULLS FIRST
    `.execute(this.db);
    const first = result.rows[0];
    if (!first) return undefined;
    const latestEvent = await this.getLatestSubmissionEvent(submissionId);
    const latestApproval = await this.withApproverName(approvalFromDetailRow(first));
    const submission = rowToSubmission(first);
    const consolidation = submission.kind === 'CONSOLIDATED'
      ? await this.getConsolidationState(submissionId)
      : null;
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
      latestApproval,
      consolidation,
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

  async getConsolidationState(submissionId: string): Promise<ConsolidationStateRecord | null> {
    return loadConsolidationState(this.db, this.tenantId, submissionId);
  }

  /**
   * Every approved submission with the fingerprint of what it rendered.
   *
   * Every approved submission, not the current version of each slot: a
   * superseded version is still signed, and rule #6 protects it too.
   *
   * The approval row is picked by *having* a render first and by time second.
   * A non-final approval step writes a row with no render, and it must not
   * mask the final step's fingerprint.
   */
  async listApprovedRenders(): Promise<readonly ApprovedRenderRecord[]> {
    const result = await sql<ApprovedRenderRow>`
      SELECT s.submission_id,
             s.tv_id,
             s.entity_id,
             s.period_id,
             s.scenario_id,
             s.kind,
             s.version_no,
             snapshot.snapshot_id,
             snapshot.fact_watermark,
             snapshot.eval_context,
             approved.rendered_hash,
             approved.rendered_cell_count
        FROM submission s
        JOIN derivation_snapshot snapshot
          ON snapshot.snapshot_id = s.snapshot_id
         AND snapshot.tenant_id = s.tenant_id
        LEFT JOIN LATERAL (
          SELECT approval.rendered_hash, approval.rendered_cell_count
            FROM approval
           WHERE approval.submission_id = s.submission_id
             AND approval.tenant_id = s.tenant_id
             AND approval.decision = 'APPROVED'
           ORDER BY (approval.rendered_hash IS NOT NULL) DESC, approval.at DESC
           LIMIT 1
        ) approved ON TRUE
       WHERE s.tenant_id = ${uuid(this.tenantId)}
         AND s.state = 'APPROVED'
       ORDER BY s.submission_id
    `.execute(this.db);
    return result.rows.map((row) => ({
      submissionId: row.submission_id,
      tvId: row.tv_id,
      entityId: row.entity_id,
      periodId: row.period_id,
      scenarioId: row.scenario_id,
      kind: submissionKindSchema.parse(row.kind),
      versionNo: row.version_no,
      snapshot: {
        snapshotId: row.snapshot_id,
        factWatermark: row.fact_watermark,
        evalContext: evalContext(row.eval_context),
      },
      renderedHash: row.rendered_hash,
      renderedCellCount: row.rendered_cell_count,
    }));
  }

  async getSubmissionEvents(submissionId: string): Promise<readonly SubmissionEventRecord[]> {
    const result = await sql<SubmissionEventRow>`
      SELECT event.event_id, event.submission_id, event.tenant_id, event.from_state,
             event.to_state, event.actor, event.comment, event.failure_code,
             actor_user.display_name AS actor_name, event.at
        FROM submission_event event
        LEFT JOIN app_user actor_user
          ON actor_user.tenant_id = event.tenant_id
         AND actor_user.user_id::text = event.actor
       WHERE event.submission_id = ${uuid(submissionId)}
         AND event.tenant_id = ${uuid(this.tenantId)}
       ORDER BY event.at ASC, event.event_id ASC
    `.execute(this.db);
    return result.rows.map(eventFromRow);
  }

  async findPendingProcessing(): Promise<readonly SubmissionProcessingRecord[]> {
    const result = await sql<SubmissionProcessingRow>`
      SELECT submission.submission_id,
             submission.entity_id,
             processing_event.actor AS processing_actor,
             processing_event.at AS processing_at
        FROM submission
        LEFT JOIN LATERAL (
          SELECT event.actor, event.at
            FROM submission_event event
           WHERE event.submission_id = submission.submission_id
             AND event.tenant_id = submission.tenant_id
             AND event.to_state = 'PROCESSING'
           ORDER BY event.at DESC, event.event_id DESC
           LIMIT 1
        ) processing_event ON TRUE
       WHERE submission.tenant_id = ${uuid(this.tenantId)}
         AND submission.state = 'PROCESSING'
       ORDER BY submission.submission_id
    `.execute(this.db);
    return result.rows.map((row) => ({
      submissionId: row.submission_id,
      actor: row.processing_actor === null
        ? null
        : { userId: row.processing_actor, entityId: row.entity_id },
      processingAt: row.processing_at,
    }));
  }

  async getCellHistory(input: Parameters<SubmissionReadRepository['getCellHistory']>[0]) {
    const bindings = await this.bindingRepository.getBindings(
      input.submission.tvId,
      this.tenantId,
    );
    const binding = bindings.find((candidate) => (
      candidate.sheetName === input.sheetName
      && normalizeCellRef(candidate.cellRef) === normalizeCellRef(input.cellRef)
    ));
    const cellRef = normalizeCellRef(input.cellRef);
    if (!binding) {
      return {
        submissionId: input.submission.submissionId,
        sheetName: input.sheetName,
        cellRef,
        bindingId: null,
        totalValue: null,
        currencyCode: null,
        components: [],
      };
    }

    // A resubmission after a return leaves an earlier derivation_snapshot in
    // place, so this must name which one it means. D7: an approved submission
    // pins exactly one, and that is the snapshot its facts were written under;
    // anything not yet approved reads its newest. Taking whichever row the
    // scan yielded first returned the pre-approval snapshot and emptied the
    // provenance panel for every cell of a returned-then-approved submission.
    const { rows: [snapshot] } = await sql<{
      snapshot_id: string;
      fact_watermark: Date;
    }>`
      SELECT snapshot.snapshot_id, snapshot.fact_watermark
        FROM derivation_snapshot AS snapshot
        JOIN submission
          ON submission.submission_id = snapshot.submission_id
         AND submission.tenant_id = snapshot.tenant_id
       WHERE snapshot.submission_id = ${uuid(input.submission.submissionId)}
         AND snapshot.tenant_id = ${uuid(this.tenantId)}
       ORDER BY COALESCE(submission.snapshot_id = snapshot.snapshot_id, FALSE) DESC,
                snapshot.created_at DESC,
                snapshot.snapshot_id DESC
       LIMIT 1
    `.execute(this.db);
    const watermark = snapshot?.fact_watermark ?? new Date();
    // Approval writes its server-recalculated facts after the snapshot's
    // clock watermark, but pins those rows to this snapshot_id. Include that
    // output while keeping later, unpinned corrections outside the history.
    const snapshotFacts = snapshot?.snapshot_id === undefined
      ? sql`FALSE`
      : sql`fact.snapshot_id = ${uuid(snapshot.snapshot_id)}`;
    const consolidatedSubmissionId = input.submission.kind === 'CONSOLIDATED'
      ? input.submission.submissionId
      : null;

    const result = await sql<CellHistoryQueryRow>`
      WITH RECURSIVE
      request_methods AS (
        SELECT ${binding.bindingId}::uuid AS binding_id,
               ${this.tenantId}::uuid AS tenant_id,
               ${binding.indicatorId}::uuid AS indicator_id,
               ${binding.dimTupleId}::uuid AS dim_tuple_id,
               ${binding.periodOffset}::integer AS period_offset,
               ${binding.periodGrain ?? null}::text AS period_grain,
               ${binding.entityScope}::text AS entity_scope,
               ${binding.currencyCode ?? null}::text AS currency_code,
               ${binding.sourceType ?? null}::text AS source_type,
               ${binding.componentKey ?? null}::text AS component_key,
               ${binding.inputMode}::text AS input_mode,
               indicator.agg_method
          FROM indicator
         WHERE indicator.tenant_id = ${this.tenantId}::uuid
           AND indicator.indicator_id = ${binding.indicatorId}::uuid
      ),
      ${periodCoordinateCtes({ tenantId: this.tenantId, periodId: input.submission.periodId })},
      ${periodScopeCte(sql`
        SELECT DISTINCT binding_period.period_id AS root_period_id,
                        binding_period.tenant_id,
                        binding_period.agg_method
          FROM binding_period
      `)},
      active_hierarchy AS (
        SELECT DISTINCT ON (hierarchy.tenant_id) hierarchy.hv_id, hierarchy.tenant_id
          FROM hierarchy_version hierarchy
         WHERE hierarchy.tenant_id = ${this.tenantId}::uuid
           AND hierarchy.status = 'ACTIVE'
         ORDER BY hierarchy.tenant_id, hierarchy.valid_from DESC, hierarchy.hv_id DESC
      ),
      pinned_children AS (
        SELECT child.entity_id, child_snapshot.snapshot_id, child_snapshot.fact_watermark
          FROM consolidation_input input_row
          JOIN submission child
            ON child.submission_id = input_row.child_submission_id
           AND child.tenant_id = input_row.tenant_id
           AND child.kind = 'UNIT'
           AND child.state = 'APPROVED'
          JOIN derivation_snapshot child_snapshot
            ON child_snapshot.snapshot_id = child.snapshot_id
           AND child_snapshot.tenant_id = child.tenant_id
         WHERE input_row.consolidated_submission_id = ${consolidatedSubmissionId}::uuid
           AND input_row.tenant_id = ${this.tenantId}::uuid
      ),
      subtree(binding_id, entity_id) AS (
        SELECT request.binding_id, ${input.submission.entityId}::uuid
          FROM request_methods request
         WHERE request.entity_scope = 'SUBTREE'
        UNION
        SELECT subtree.binding_id, edge.child_entity_id
          FROM subtree
          JOIN active_hierarchy ON TRUE
          JOIN entity_edge edge
            ON edge.hv_id = active_hierarchy.hv_id
           AND edge.tenant_id = ${this.tenantId}::uuid
           AND edge.parent_entity_id = subtree.entity_id
      ),
      entity_scope AS (
        SELECT request.binding_id,
               ${input.submission.entityId}::uuid AS entity_id,
               ${watermark}::timestamptz AS fact_watermark,
               NULL::uuid AS snapshot_id
          FROM request_methods request
         WHERE request.entity_scope = 'SELF'
        UNION
        SELECT request.binding_id,
               edge.parent_entity_id,
               ${watermark}::timestamptz,
               NULL::uuid
          FROM request_methods request
          JOIN active_hierarchy ON TRUE
          JOIN entity_edge edge
            ON edge.hv_id = active_hierarchy.hv_id
           AND edge.tenant_id = ${this.tenantId}::uuid
           AND edge.child_entity_id = ${input.submission.entityId}::uuid
         WHERE request.entity_scope = 'PARENT'
        UNION
        SELECT request.binding_id,
               edge.child_entity_id,
               ${watermark}::timestamptz,
               NULL::uuid
          FROM request_methods request
          JOIN active_hierarchy ON TRUE
          JOIN entity_edge edge
            ON edge.hv_id = active_hierarchy.hv_id
           AND edge.tenant_id = ${this.tenantId}::uuid
           AND edge.parent_entity_id = ${input.submission.entityId}::uuid
         WHERE request.entity_scope = 'CHILDREN'
           AND ${consolidatedSubmissionId}::uuid IS NULL
        UNION
        SELECT request.binding_id,
               pinned.entity_id,
               pinned.fact_watermark,
               pinned.snapshot_id
          FROM request_methods request
          JOIN pinned_children pinned ON TRUE
         WHERE request.entity_scope = 'CHILDREN'
           AND ${consolidatedSubmissionId}::uuid IS NOT NULL
        UNION
        SELECT subtree.binding_id,
               subtree.entity_id,
               ${watermark}::timestamptz,
               NULL::uuid
          FROM subtree
      ),
      candidates AS (
        SELECT request.binding_id,
               fact.entity_id,
               fact.period_id,
               fact.fact_id,
               fact.indicator_id,
               fact.source_type,
               fact.component_key,
               fact.currency_code,
               fact.value_num,
               fact.valid_from,
               fact.created_by,
               fact.reason,
               fact.is_void,
               scope.start_date AS period_start_date,
               request.agg_method,
               row_number() OVER (
                 PARTITION BY fact.entity_id, fact.period_id, fact.indicator_id, fact.source_type,
                              fact.component_key, fact.currency_code
                 ORDER BY fact.valid_from DESC, fact.fact_id DESC
               ) AS ordinal
          FROM request_methods request
          JOIN binding_period binding_period
            ON binding_period.binding_id = request.binding_id
           AND binding_period.tenant_id = request.tenant_id
           AND binding_period.agg_method = request.agg_method
          JOIN period_scope scope
            ON scope.root_period_id = binding_period.period_id
           AND scope.tenant_id = binding_period.tenant_id
           AND scope.agg_method = binding_period.agg_method
          JOIN entity_scope entity_scope
            ON entity_scope.binding_id = request.binding_id
          JOIN fact_value fact
            ON fact.tenant_id = request.tenant_id
           AND fact.entity_id = entity_scope.entity_id
           AND fact.period_id = scope.period_id
           AND fact.scenario_id = ${input.submission.scenarioId}::uuid
           AND fact.dim_tuple_id = request.dim_tuple_id
           AND (
             fact.valid_from <= entity_scope.fact_watermark
             OR (
               entity_scope.snapshot_id IS NULL
               AND ${snapshotFacts}
             )
             OR (
               entity_scope.snapshot_id IS NOT NULL
               AND fact.snapshot_id = entity_scope.snapshot_id
             )
           )
           AND (request.currency_code IS NULL OR fact.currency_code = request.currency_code)
           AND (
             fact.indicator_id = request.indicator_id
             AND (
               (request.source_type IS NULL AND request.component_key IS NULL)
               OR (fact.source_type = request.source_type AND fact.component_key = request.component_key)
             )
           )
      ),
      live_candidates AS (
        SELECT candidates.*,
               row_number() OVER (
                 PARTITION BY candidates.entity_id, candidates.indicator_id, candidates.source_type,
                              candidates.component_key, candidates.currency_code
                 ORDER BY candidates.period_start_date, candidates.period_id, candidates.fact_id
               ) AS first_ordinal,
                row_number() OVER (
                 PARTITION BY candidates.entity_id, candidates.indicator_id, candidates.source_type,
                              candidates.component_key, candidates.currency_code
                 ORDER BY candidates.period_start_date DESC, candidates.period_id DESC, candidates.fact_id DESC
               ) AS last_ordinal
          FROM candidates
         WHERE candidates.ordinal = 1
           AND candidates.is_void = FALSE
      ),
      component_values AS (
        SELECT live_candidates.binding_id,
               live_candidates.entity_id,
               live_candidates.indicator_id,
               live_candidates.source_type,
               live_candidates.component_key,
               live_candidates.currency_code,
               ${periodAggregateSql({
                 method: sql`live_candidates.agg_method`,
                 value: sql`live_candidates.value_num`,
                 firstOrdinal: sql`live_candidates.first_ordinal`,
                 lastOrdinal: sql`live_candidates.last_ordinal`,
               })} AS live_value
          FROM live_candidates
         GROUP BY live_candidates.binding_id,
                  live_candidates.entity_id,
                  live_candidates.indicator_id,
                  live_candidates.source_type,
                  live_candidates.component_key,
                  live_candidates.currency_code,
                  live_candidates.agg_method
      ),
      component_totals AS (
        SELECT component_values.binding_id,
               component_values.indicator_id,
               component_values.source_type,
               component_values.component_key,
               component_values.currency_code,
               SUM(component_values.live_value)::text AS live_value
          FROM component_values
         GROUP BY component_values.binding_id,
                  component_values.indicator_id,
                  component_values.source_type,
                  component_values.component_key,
                  component_values.currency_code
      ),
      cell_total AS (
        SELECT CASE WHEN COUNT(DISTINCT component_totals.currency_code) = 1
                    THEN SUM(component_totals.live_value::numeric)::text
                    ELSE NULL END AS total_value,
               CASE WHEN COUNT(DISTINCT component_totals.currency_code) = 1
                    THEN MAX(component_totals.currency_code)
                    ELSE NULL END AS total_currency_code
          FROM component_totals
      )
      SELECT candidates.binding_id,
             candidates.fact_id,
             candidates.source_type,
             candidates.component_key,
             candidates.currency_code,
             candidates.value_num,
             candidates.valid_from,
             candidates.created_by,
             candidates.reason,
             candidates.ordinal = 1 AND candidates.is_void = FALSE AS is_live,
             component_totals.live_value,
             cell_total.total_value,
             cell_total.total_currency_code
        FROM candidates
        LEFT JOIN component_totals
         ON component_totals.binding_id = candidates.binding_id
         AND component_totals.indicator_id = candidates.indicator_id
         AND component_totals.source_type = candidates.source_type
         AND component_totals.component_key = candidates.component_key
         AND component_totals.currency_code = candidates.currency_code
       CROSS JOIN cell_total
       ORDER BY candidates.valid_from DESC, candidates.fact_id DESC
    `.execute(this.db);

    const componentMap = new Map<string, {
      sourceType: import('@tide/shared').CellHistorySourceType;
      componentKey: string;
      currencyCode: string;
      liveValue: string | null;
      rows: {
        factId: string;
        value: string;
        validFrom: string;
        createdBy: string;
        reason: string | null;
        isLive: boolean;
      }[];
    }>();
    for (const row of result.rows) {
      const key = `${row.source_type}\u0000${row.component_key}\u0000${row.currency_code}`;
      let component = componentMap.get(key);
      if (!component) {
        component = {
          sourceType: cellHistorySourceTypeSchema.parse(row.source_type),
          componentKey: row.component_key,
          currencyCode: row.currency_code,
          liveValue: row.live_value,
          rows: [],
        };
        componentMap.set(key, component);
      }
      component.rows.push({
        factId: row.fact_id,
        value: row.value_num,
        validFrom: row.valid_from.toISOString(),
        createdBy: row.created_by,
        reason: row.reason,
        isLive: row.is_live,
      });
    }

    const first = result.rows[0];
    return {
      submissionId: input.submission.submissionId,
      sheetName: input.sheetName,
      cellRef,
      bindingId: binding.bindingId,
      totalValue: first?.total_value ?? null,
      currencyCode: first?.total_currency_code ?? null,
      components: [...componentMap.values()],
    };
  }

  /**
   * Resolve the approver's name from `app_user` — identity lives there and
   * nowhere else (#11, D62).
   *
   * Its own query on purpose. `getSubmissionDetail` returns one row per cell,
   * so a join here is evaluated across that whole fan-out, and `actor` is TEXT
   * against a UUID key: the cast needed to compare them cannot use the index.
   * Joined into the detail query it doubled the Gate 2.5 period chain, from
   * 13.7s to 25.7s on one machine, and took CI past its timeout. One extra
   * round trip, only when an approval exists, costs nothing measurable.
   */
  private async withApproverName(
    approval: SubmissionApprovalRecord | null,
  ): Promise<SubmissionApprovalRecord | null> {
    if (approval === null) return approval;
    const row = await this.db
      .selectFrom('app_user')
      .select('display_name')
      .where('tenant_id', '=', this.tenantId)
      .where(sql`user_id::text`, '=', approval.actor)
      .executeTakeFirst();
    return { ...approval, actorName: row?.display_name ?? null };
  }

  private async getLatestSubmissionEvent(submissionId: string): Promise<SubmissionEventRecord | null> {
    const result = await sql<SubmissionEventRow>`
      SELECT event.event_id, event.submission_id, event.tenant_id, event.from_state,
             event.to_state, event.actor, event.comment, event.failure_code,
             actor_user.display_name AS actor_name, event.at
        FROM submission_event event
        LEFT JOIN app_user actor_user
          ON actor_user.tenant_id = event.tenant_id
         AND actor_user.user_id::text = event.actor
       WHERE event.submission_id = ${uuid(submissionId)}
         AND event.tenant_id = ${uuid(this.tenantId)}
       ORDER BY event.at DESC, event.event_id DESC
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

  async listTenantIds(): Promise<readonly string[]> {
    const result = await sql<{ readonly tenant_id: string }>`
      SELECT tenant_id
        FROM tenant
       ORDER BY tenant_id
    `.execute(this.db);
    return result.rows.map((row) => row.tenant_id);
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

  async createApprovedSubmissionVersion(input: {
    readonly submissionId: string;
    readonly actor: { readonly userId: string; readonly entityId: string };
    readonly comment: string;
  }): Promise<{ readonly submissionId: string; readonly event: SubmissionEventRecord }> {
    // F57: the claim is the serialization point. Do not add a read before it:
    // two callers must both reach this real row lock, and a zero-row claim is
    // the clean loser branch after the predecessor has been superseded.
    const predecessor = await sql<{
      submission_id: string;
      tenant_id: string;
      tv_id: string;
      entity_id: string;
      period_id: string;
      scenario_id: string;
      state: string;
      locked_by: string | null;
      lock_expires_at: Date | null;
      due_at: Date | null;
      submitted_at: Date | null;
      snapshot_id: string | null;
      kind: string;
      version_no: number;
      supersedes_id: string | null;
      is_current: boolean;
      hv_id: string | null;
    }>`
      UPDATE submission
         SET is_current = FALSE
       WHERE submission_id = ${uuid(input.submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND state = 'APPROVED'
         AND is_current = TRUE
       RETURNING submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
                 state, locked_by, lock_expires_at, due_at, submitted_at, snapshot_id,
                 kind, version_no, supersedes_id, is_current, hv_id
    `.execute(this.db);
    const claimed = predecessor.rows[0];
    if (!claimed) {
      throw new SubmissionCommitError(
        'CONFLICT',
        'The approved submission is no longer the current version.',
        { submissionId: input.submissionId },
      );
    }
    const successorId = randomUUID();
    const successor = await sql<{ submission_id: string; created_at: Date }>`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
        state, locked_by, lock_expires_at, due_at, submitted_at, snapshot_id,
        kind, version_no, supersedes_id, is_current, hv_id
      )
      SELECT ${uuid(successorId)}, source.tenant_id, source.tv_id, source.entity_id,
             source.period_id, source.scenario_id, 'DRAFT', NULL, NULL, source.due_at,
             NULL, NULL, source.kind, source.version_no + 1, source.submission_id,
             TRUE, source.hv_id
        FROM submission AS source
       WHERE source.submission_id = ${uuid(input.submissionId)}
         AND source.tenant_id = ${uuid(this.tenantId)}
         AND source.state = 'APPROVED'
         AND source.is_current = FALSE
      RETURNING submission_id, created_at
    `.execute(this.db);
    if (!successor.rows[0]) {
      throw new Error(`The successor for submission ${input.submissionId} was not created.`);
    }

    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type,
        updated_by, updated_at, reason
      )
      SELECT ${uuid(successorId)}, cell.sheet_name, cell.cell_ref, cell.tenant_id,
             cell.raw_value, cell.value_type, cell.updated_by, cell.updated_at, cell.reason
        FROM submission_cell_value AS cell
       WHERE cell.submission_id = ${uuid(input.submissionId)}
         AND cell.tenant_id = ${uuid(this.tenantId)}
    `.execute(this.db);

    const event = await sql<SubmissionEventRow>`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(successorId)}, ${uuid(this.tenantId)},
        'APPROVED', 'DRAFT', ${input.actor.userId}, ${input.comment}
      )
      RETURNING event_id, submission_id, tenant_id, from_state, to_state, actor,
                comment, failure_code, NULL::text AS actor_name, at
    `.execute(this.db);
    const eventRow = event.rows[0];
    if (!eventRow) throw new Error('The submission revision event was not created.');
    return { submissionId: successorId, event: eventFromRow(eventRow) };
  }

  async getSubmissionEventById(eventId: string) {
    const result = await sql<SubmissionEventRow>`
      SELECT event.event_id, event.submission_id, event.tenant_id, event.from_state,
             event.to_state, event.actor, event.comment, event.failure_code,
             actor_user.display_name AS actor_name, event.at
        FROM submission_event event
        LEFT JOIN app_user actor_user
          ON actor_user.tenant_id = event.tenant_id
         AND actor_user.user_id::text = event.actor
       WHERE event.event_id = ${uuid(eventId)}
         AND event.tenant_id = ${uuid(this.tenantId)}
    `.execute(this.db);
    const row = result.rows[0];
    return row === undefined
      ? undefined
      : { tenantId: row.tenant_id, event: eventFromRow(row) };
  }

  async getConsolidationReadiness(submissionId: string): Promise<ConsolidationStateRecord | null> {
    const parentResult = await sql<ConsolidationParentRow>`
      SELECT submission_id, tenant_id, entity_id, tv_id, period_id, scenario_id,
             kind, state, hv_id
        FROM submission
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND kind = 'CONSOLIDATED'
       FOR UPDATE
    `.execute(this.db);
    const parent = parentResult.rows[0];
    if (!parent) return null;
    if (parent.hv_id === null) {
      throw new Error(`Consolidation ${submissionId} has no hierarchy version.`);
    }

    // Child version creation first marks the current row non-current. Locking
    // every current direct child after the parent serializes that transition
    // with the readiness decision without changing transaction isolation.
    await sql`
      SELECT child.submission_id
        FROM submission parent
        JOIN entity_edge edge
          ON edge.hv_id = parent.hv_id
         AND edge.parent_entity_id = parent.entity_id
         AND edge.tenant_id = parent.tenant_id
        JOIN submission child
          ON child.tenant_id = parent.tenant_id
         AND child.tv_id = parent.tv_id
         AND child.entity_id = edge.child_entity_id
         AND child.period_id = parent.period_id
         AND child.scenario_id = parent.scenario_id
         AND child.kind = 'UNIT'
         AND child.is_current = TRUE
       WHERE parent.submission_id = ${uuid(submissionId)}
         AND parent.tenant_id = ${uuid(this.tenantId)}
       AND parent.kind = 'CONSOLIDATED'
       FOR UPDATE OF child
    `.execute(this.db);
    return loadConsolidationState(this.db, this.tenantId, submissionId);
  }

  async getWorkflowRoute(tvId: string, stepNo: number): Promise<WorkflowRouteRecord | undefined> {
    const result = await sql<WorkflowRouteRow>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tv_id = ${uuid(tvId)}
         AND tenant_id = ${uuid(this.tenantId)}
         AND step_no = ${stepNo}
    `.execute(this.db);
    const row = result.rows[0];
    return row === undefined
      ? undefined
      : {
        stepNo: row.step_no,
        roleCode: row.role_code,
        slaHours: row.sla_hours,
        isFinal: row.is_final,
      };
  }

  async refreshConsolidationInputs(input: {
    readonly submissionId: string;
    readonly actor: { readonly entityId: string };
  }): Promise<void> {
    const result = await sql<ConsolidationParentRow>`
      SELECT submission_id, tenant_id, entity_id, tv_id, period_id, scenario_id,
             kind, state, hv_id
        FROM submission
       WHERE submission_id = ${uuid(input.submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
       FOR UPDATE
    `.execute(this.db);
    const parent = result.rows[0];
    if (!parent) {
      throw new SubmissionCommitError('NOT_FOUND', 'The submission was not found.', { submissionId: input.submissionId });
    }
    if (parent.entity_id !== input.actor.entityId) {
      throw new SubmissionCommitError(
        'UNAUTHORISED',
        'The actor entity does not own this submission.',
        { submissionId: input.submissionId },
      );
    }
    if (parent.kind !== 'CONSOLIDATED' || parent.hv_id === null) {
      throw new SubmissionCommitError(
        'ILLEGAL_TRANSITION',
        'Only a consolidated submission can refresh consolidation inputs.',
        { submissionId: input.submissionId },
      );
    }
    const state = submissionStateSchema.parse(parent.state);
    if (state === 'APPROVED') {
      throw new SubmissionCommitError(
        'ILLEGAL_TRANSITION',
        'Approved consolidation inputs are immutable.',
        { submissionId: input.submissionId },
      );
    }
    if (!isSubmissionCellEditable(state)) {
      throw new SubmissionCommitError(
        'ILLEGAL_TRANSITION',
        'Consolidation inputs can only be refreshed while the form is editable.',
        { submissionId: input.submissionId, state },
      );
    }

    await sql`
      DELETE FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(input.submissionId)}
         AND tenant_id = ${uuid(this.tenantId)}
    `.execute(this.db);
    await sql`
      INSERT INTO consolidation_input (
        consolidated_submission_id, child_submission_id, tenant_id
      )
      SELECT parent.submission_id, child.submission_id, parent.tenant_id
        FROM submission parent
        JOIN entity_edge edge
          ON edge.hv_id = parent.hv_id
         AND edge.parent_entity_id = parent.entity_id
         AND edge.tenant_id = parent.tenant_id
        JOIN submission child
          ON child.tenant_id = parent.tenant_id
         AND child.tv_id = parent.tv_id
         AND child.entity_id = edge.child_entity_id
         AND child.period_id = parent.period_id
         AND child.scenario_id = parent.scenario_id
         AND child.kind = 'UNIT'
         AND child.state = 'APPROVED'
         AND child.is_current = TRUE
       WHERE parent.submission_id = ${uuid(input.submissionId)}
         AND parent.tenant_id = ${uuid(this.tenantId)}
         AND parent.kind = 'CONSOLIDATED'
         AND parent.hv_id = ${uuid(parent.hv_id)}
    `.execute(this.db);
  }

  async compareAndSetState(input: {
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
    readonly lockTimeoutMs?: number;
  }): Promise<boolean> {
    // PostgreSQL aborts the current transaction when lock_timeout cancels an
    // UPDATE. Keep the CAS inside a savepoint so the caller can still inspect
    // the row and decide whether a competing submit has already completed.
    const savepoint = 'submission_state_cas';
    if (input.lockTimeoutMs !== undefined) {
      await sql`SAVEPOINT ${sql.raw(savepoint)}`.execute(this.db);
      await sql`SELECT set_config('lock_timeout', ${`${input.lockTimeoutMs}ms`}, true)`.execute(this.db);
    }
    const submittedAt = input.to === 'SUBMITTED' ? sql`now()` : sql`submitted_at`;
    try {
      const result = await sql<{ count: string }>`
        UPDATE submission
           SET state = ${input.to},
               submitted_at = ${submittedAt}
         WHERE submission_id = ${uuid(input.submissionId)}
           AND tenant_id = ${uuid(this.tenantId)}
           AND state = ${input.from}
        RETURNING submission_id
      `.execute(this.db);
      if (input.lockTimeoutMs !== undefined) {
        await sql`RELEASE SAVEPOINT ${sql.raw(savepoint)}`.execute(this.db);
      }
      return result.rows.length === 1;
    } catch (error) {
      if (input.lockTimeoutMs === undefined || !isPostgresLockTimeout(error)) {
        throw error;
      }
      await sql`ROLLBACK TO SAVEPOINT ${sql.raw(savepoint)}`.execute(this.db);
      await sql`RELEASE SAVEPOINT ${sql.raw(savepoint)}`.execute(this.db);
      return false;
    }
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
    readonly failureCode?: import('@tide/shared').SubmissionFailureCode | null;
  }): Promise<SubmissionEventRecord> {
    const result = await sql<SubmissionEventRow>`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment, failure_code
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        ${input.from}, ${input.to}, ${input.actor}, ${input.comment}, ${input.failureCode ?? null}
      )
      RETURNING event_id, submission_id, tenant_id, from_state, to_state, actor, comment, failure_code,
                NULL::text AS actor_name, at
    `.execute(this.db);
    const row = result.rows[0];
    if (!row) throw new Error('The submission event was not created.');
    return eventFromRow(row);
  }

  async insertIdempotentSubmissionEvent(input: {
    readonly eventId: string;
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
    readonly actor: string;
    readonly comment: string | null;
    readonly failureCode?: import('@tide/shared').SubmissionFailureCode | null;
  }): Promise<SubmissionEventRecord | undefined> {
    const result = await sql<SubmissionEventRow>`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment, failure_code
      ) VALUES (
        ${uuid(input.eventId)}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        ${input.from}, ${input.to}, ${input.actor}, ${input.comment}, ${input.failureCode ?? null}
      )
      ON CONFLICT (event_id) DO NOTHING
      RETURNING event_id, submission_id, tenant_id, from_state, to_state, actor, comment, failure_code,
                NULL::text AS actor_name, at
    `.execute(this.db);
    const row = result.rows[0];
    return row ? eventFromRow(row) : undefined;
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

  async internObjectiveTuples(input: readonly ObjectiveTupleSpec[]): Promise<readonly InternedObjectiveTuple[]> {
    if (input.length === 0) return [];

    const requested = input.map((tuple) => ({
      ...tupleSignature(tuple.pairs),
      pairs: tuple.pairs,
    }));
    const unique = [...new Map(requested.map((tuple) => [tuple.signature, tuple])).values()];
    const pairRows = unique.flatMap((tuple) => tuple.pairs);
    if (pairRows.length > 0) {
      const values = sql.join(
        pairRows.map((pair) => sql`(${uuid(pair.dimensionId)}, ${uuid(pair.memberId)})`),
        sql`,`,
      );
      const membership = await sql<{ total: string; valid: string }>`
        WITH requested(dimension_id, member_id) AS (VALUES ${values})
        SELECT count(*)::text AS total,
               count(*) FILTER (WHERE member.dimension_id = requested.dimension_id
                                  AND member.tenant_id = ${uuid(this.tenantId)}
                                  AND dimension.tenant_id = ${uuid(this.tenantId)})::text AS valid
          FROM requested
          LEFT JOIN dimension_member member ON member.member_id = requested.member_id
          LEFT JOIN dimension ON dimension.dimension_id = requested.dimension_id
      `.execute(this.db);
      const row = membership.rows[0];
      if (!row || row.total !== row.valid) {
        throw new SubmissionCommitError(
          'MEMBER_VALUE_UNKNOWN',
          'A tuple member is not declared by the tenant dimension.',
          { tenantId: this.tenantId },
        );
      }
    }

    const tupleValues = sql.join(
      unique.map((tuple) => sql`(
        ${uuid(randomUUID())}, ${uuid(this.tenantId)}, ${tuple.signature}, ${tuple.arity}
      )`),
      sql`,`,
    );
    await sql`
      INSERT INTO dim_tuple (tuple_id, tenant_id, signature, arity)
      VALUES ${tupleValues}
      ON CONFLICT (tenant_id, signature) DO NOTHING
    `.execute(this.db);

    const signatures = sql.join(unique.map((tuple) => sql`${tuple.signature}`), sql`, `);
    const tupleRows = await sql<{ tuple_id: string; signature: string; arity: number }>`
      SELECT tuple_id, signature, arity
        FROM dim_tuple
       WHERE tenant_id = ${uuid(this.tenantId)}
         AND signature IN (${signatures})
    `.execute(this.db);
    const tupleBySignature = new Map(tupleRows.rows.map((row) => [row.signature, row]));
    if (tupleBySignature.size !== unique.length) {
      throw new Error('The objective tuple was not available after interning.');
    }

    const memberValues = sql.join(
      unique.flatMap((tuple) => {
        const row = tupleBySignature.get(tuple.signature)!;
        return tuple.pairs.map((pair) => sql`(
          ${uuid(row.tuple_id)}, ${uuid(pair.dimensionId)}, ${uuid(pair.memberId)}, ${uuid(this.tenantId)}
        )`);
      }),
      sql`,`,
    );
    if (unique.some((tuple) => tuple.pairs.length > 0)) {
      await sql`
        INSERT INTO dim_tuple_member (tuple_id, dimension_id, member_id, tenant_id)
        VALUES ${memberValues}
        ON CONFLICT (tuple_id, dimension_id) DO NOTHING
      `.execute(this.db);
    }

    return requested.map((tuple) => {
      const row = tupleBySignature.get(tuple.signature);
      if (!row) throw new Error(`Tuple ${tuple.signature} was not interned.`);
      return {
        tupleId: row.tuple_id,
        signature: row.signature,
        arity: row.arity,
        pairs: tuple.pairs,
      };
    });
  }

  async projectObjectiveRegister(input: ObjectiveRegisterProjectionInput): Promise<void> {
    if (input.rows.length === 0 || input.submission.kind === 'CONSOLIDATED') return;

    const fieldRows = await sql<{
      readonly collection_id: string;
      readonly field_id: string;
      readonly field_code: string;
      readonly data_type: string;
      readonly dimension_id: string | null;
      readonly objective_dimension_id: string | null;
      readonly measure_dimension_id: string | null;
    }>`
      SELECT collection.collection_id,
             field.field_id,
             field.code AS field_code,
             field.data_type,
             field_dimension.dimension_id,
             objective_dimension.dimension_id AS objective_dimension_id,
             measure_dimension.dimension_id AS measure_dimension_id
        FROM collection
        JOIN collection_field field
          ON field.collection_id = collection.collection_id
         AND field.tenant_id = ${uuid(this.tenantId)}
        LEFT JOIN dimension field_dimension
          ON field_dimension.dimension_id = field.dimension_id
         AND field_dimension.tenant_id = ${uuid(this.tenantId)}
        LEFT JOIN dimension objective_dimension
          ON objective_dimension.code = 'objective'
         AND objective_dimension.tenant_id = ${uuid(this.tenantId)}
        LEFT JOIN dimension measure_dimension
          ON measure_dimension.code = 'objective_measure'
         AND measure_dimension.tenant_id = ${uuid(this.tenantId)}
       WHERE collection.tenant_id = ${uuid(this.tenantId)}
         AND collection.code = 'objective'
    `.execute(this.db);
    const firstField = fieldRows.rows[0];
    const fieldsByCode = new Map(fieldRows.rows.map((row) => [row.field_code, row]));
    const requiredFields = [
      'objective_code',
      'owner_department',
      'level_1',
      'level_2',
      'level_3',
      'tct_objective_link',
      'detail',
      'target_text',
    ] as const;
    const missingFields = requiredFields.filter((code) => !fieldsByCode.has(code));
    const objectiveDimensionId = firstField?.objective_dimension_id ?? null;
    const level1DimensionId = fieldsByCode.get('level_1')?.dimension_id ?? null;
    const level2DimensionId = fieldsByCode.get('level_2')?.dimension_id ?? null;
    const level3DimensionId = fieldsByCode.get('level_3')?.dimension_id ?? null;
    const measureDimensionId = firstField?.measure_dimension_id ?? null;
    if (
      missingFields.length > 0
      || objectiveDimensionId === null
      || level1DimensionId === null
      || level2DimensionId === null
      || level3DimensionId === null
      || measureDimensionId === null
    ) {
      throw new SubmissionCommitError(
        'MATERIALISE_FAILED',
        'The objective collection is not configured for projection.',
        { missingFields, objectiveDimensionId },
      );
    }

    const collectionId = firstField?.collection_id;
    if (!collectionId) {
      throw new SubmissionCommitError(
        'MATERIALISE_FAILED',
        'The objective collection is not configured for projection.',
      );
    }

    await sql`
      SELECT pg_advisory_xact_lock(
        hashtextextended(
          concat_ws(
            ':',
            CAST(${this.tenantId} AS text),
            CAST(${collectionId} AS text),
            CAST(${input.submission.entityId} AS text),
            CAST(${input.submission.periodId} AS text)
          ),
          0
        )
      )
    `.execute(this.db);

    const businessKeys = input.rows.map((row) => `${row.objectiveCode}:${row.measure}`);
    const sortedUniqueKeys = [...new Set(businessKeys)].sort();
    if (sortedUniqueKeys.length !== businessKeys.length) {
      const occurrences = new Map<string, number>();
      for (const key of businessKeys) occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
      const duplicateKeys = [...occurrences.entries()]
        .filter(([, count]) => count > 1)
        .map(([key]) => key)
        .sort();
      throw new SubmissionCommitError(
        'OBJECTIVE_REGISTER_KEY_CONFLICT',
        'The objective register contains a business key more than once.',
        { conflicts: duplicateKeys },
      );
    }
    const keyValues = sql.join(sortedUniqueKeys.map((key) => sql`${key}`), sql`, `);
    const existing = await sql<{ readonly business_key: string }>`
      SELECT business_key
        FROM record
       WHERE tenant_id = ${uuid(this.tenantId)}
         AND collection_id = ${uuid(collectionId)}
         AND entity_id = ${uuid(input.submission.entityId)}
         AND period_id = ${uuid(input.submission.periodId)}
         AND business_key IN (${keyValues})
       ORDER BY business_key
    `.execute(this.db);
    if (existing.rows.length > 0) {
      const conflicts = existing.rows.map((row) => row.business_key);
      throw new SubmissionCommitError(
        'OBJECTIVE_REGISTER_KEY_CONFLICT',
        'The objective register contains an already projected business key.',
        { conflicts },
      );
    }

    const requestedMembers = new Map<string, { readonly dimensionId: string; readonly code: string }>();
    const requestMember = (dimensionId: string, code: string): void => {
      requestedMembers.set(`${dimensionId}\u0000${code}`, { dimensionId, code });
    };
    for (const row of input.rows) {
      requestMember(objectiveDimensionId, row.objectiveCode);
      requestMember(level1DimensionId, row.level1);
      requestMember(level2DimensionId, row.level2);
      requestMember(level3DimensionId, row.level3);
      requestMember(measureDimensionId, row.measure);
    }
    const requested = [...requestedMembers.values()];
    const requestedValues = sql.join(
      requested.map((member) => sql`(${uuid(member.dimensionId)}, ${member.code})`),
      sql`,`,
    );
    const readMembers = async (): Promise<readonly {
      readonly dimension_id: string;
      readonly code: string;
      readonly member_id: string | null;
    }[]> => {
      const result = await sql<{
        readonly dimension_id: string;
        readonly code: string;
        readonly member_id: string | null;
      }>`
        WITH requested(dimension_id, code) AS (VALUES ${requestedValues})
        SELECT requested.dimension_id,
               requested.code,
               member.member_id
          FROM requested
          LEFT JOIN dimension_member member
            ON member.dimension_id = requested.dimension_id
           AND member.code = requested.code
           AND member.tenant_id = ${uuid(this.tenantId)}
      `.execute(this.db);
      return result.rows;
    };

    const initialMembers = await readMembers();
    const initialByKey = new Map(initialMembers.map((row) => [
      `${row.dimension_id}\u0000${row.code}`,
      row,
    ]));
    const missingNonObjective = requested.filter((member) => (
      member.dimensionId !== objectiveDimensionId
      && initialByKey.get(`${member.dimensionId}\u0000${member.code}`)?.member_id === null
    ));
    if (missingNonObjective.length > 0) {
      throw new SubmissionCommitError(
        'MEMBER_VALUE_UNKNOWN',
        'A register member is not declared by the tenant dimension.',
        {
          dimensionId: missingNonObjective[0]!.dimensionId,
          value: missingNonObjective[0]!.code,
        },
      );
    }

    const missingObjective = requested.filter((member) => (
      member.dimensionId === objectiveDimensionId
      && initialByKey.get(`${member.dimensionId}\u0000${member.code}`)?.member_id === null
    ));
    if (missingObjective.length > 0) {
      const missingValues = sql.join(
        missingObjective.map((member) => sql`(${member.code})`),
        sql`,`,
      );
      await sql`
        INSERT INTO dimension_member (
          member_id, dimension_id, tenant_id, code, name, valid_from
        )
        SELECT gen_random_uuid(), ${uuid(objectiveDimensionId)}, ${uuid(this.tenantId)},
               requested.code, requested.code, CURRENT_DATE
          FROM (VALUES ${missingValues}) AS requested(code)
        ON CONFLICT (dimension_id, code) DO NOTHING
      `.execute(this.db);
    }

    const members = await readMembers();
    const memberIds = new Map(members.map((row) => [
      `${row.dimension_id}\u0000${row.code}`,
      row.member_id,
    ]));
    const missingAfterInsert = requested.filter((member) => (
      memberIds.get(`${member.dimensionId}\u0000${member.code}`) === null
    ));
    if (missingAfterInsert.length > 0) {
      throw new SubmissionCommitError(
        'MEMBER_VALUE_UNKNOWN',
        'A register member is not declared by the tenant dimension.',
        {
          dimensionId: missingAfterInsert[0]!.dimensionId,
          value: missingAfterInsert[0]!.code,
        },
      );
    }

    const memberId = (dimensionId: string, code: string): string => {
      const value = memberIds.get(`${dimensionId}\u0000${code}`);
      if (!value) throw new Error(`Missing objective member ${dimensionId}:${code}.`);
      return value;
    };
    const tupleSpecs = input.rows.map((row) => ({
      pairs: [
        { dimensionId: objectiveDimensionId, memberId: memberId(objectiveDimensionId, row.objectiveCode) },
        { dimensionId: measureDimensionId, memberId: memberId(measureDimensionId, row.measure) },
      ],
    }));
    const tuples = await this.internObjectiveTuples(tupleSpecs);

    const recordRows = input.rows.map((row, index) => ({
      recordId: randomUUID(),
      tupleId: tuples[index]!.tupleId,
      businessKey: `${row.objectiveCode}:${row.measure}`,
      row,
    }));
    await sql`
      INSERT INTO record (
        record_id, tenant_id, collection_id, entity_id, period_id,
        dim_tuple_id, ingest_batch_id, created_by, business_key
      ) VALUES ${sql.join(recordRows.map((record) => sql`(
        ${uuid(record.recordId)}, ${uuid(this.tenantId)}, ${uuid(collectionId)},
        ${uuid(input.submission.entityId)}, ${uuid(input.submission.periodId)},
        ${uuid(record.tupleId)}, NULL, ${input.actor}, ${record.businessKey}
      )`), sql`, `)}
    `.execute(this.db);

    const textValue = (recordId: string, fieldCode: string, value: string): ReturnType<typeof sql> => {
      const field = fieldsByCode.get(fieldCode);
      if (!field) throw new Error(`Missing objective field ${fieldCode}.`);
      return sql`(
        ${uuid(recordId)}, ${uuid(field.field_id)}, ${uuid(this.tenantId)},
        NULL, ${value}, NULL, NULL, NULL
      )`;
    };
    const memberValue = (recordId: string, fieldCode: string, dimensionId: string, value: string): ReturnType<typeof sql> => {
      const field = fieldsByCode.get(fieldCode);
      if (!field) throw new Error(`Missing objective field ${fieldCode}.`);
      return sql`(
        ${uuid(recordId)}, ${uuid(field.field_id)}, ${uuid(this.tenantId)},
        NULL, NULL, NULL, ${uuid(memberId(dimensionId, value))}, NULL
      )`;
    };
    const allValueRows = recordRows.flatMap((record) => {
      const values = [
        textValue(record.recordId, 'objective_code', record.row.objectiveCode),
        textValue(record.recordId, 'owner_department', record.row.ownerDepartment),
        memberValue(record.recordId, 'level_1', level1DimensionId, record.row.level1),
        memberValue(record.recordId, 'level_2', level2DimensionId, record.row.level2),
        memberValue(record.recordId, 'level_3', level3DimensionId, record.row.level3),
        textValue(record.recordId, 'detail', record.row.detail),
        textValue(record.recordId, 'target_text', record.row.targetText),
      ];
      if (record.row.tctObjectiveLink !== null) {
        values.splice(5, 0, textValue(record.recordId, 'tct_objective_link', record.row.tctObjectiveLink));
      }
      return values;
    });
    await sql`
      INSERT INTO record_value (
        record_id, field_id, tenant_id, value_num, value_text,
        value_date, value_member, currency_code
      ) VALUES ${sql.join(allValueRows, sql`, `)}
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
    readonly stepNo: number;
    readonly actor: string;
    readonly comment: string | null;
    readonly onBehalfOf: string | null;
    readonly signatureRef: string | null;
    readonly rendered?: { readonly hash: string; readonly cellCount: number };
  }): Promise<void> {
    await sql`
      INSERT INTO approval (
        approval_id, submission_id, tenant_id, step_no, actor, decision, comment,
        signature_ref, on_behalf_of, rendered_hash, rendered_cell_count
      ) VALUES (
        ${uuid(randomUUID())}, ${uuid(input.submissionId)}, ${uuid(this.tenantId)},
        ${input.stepNo}, ${input.actor}, 'APPROVED', ${input.comment},
        ${input.signatureRef}, ${input.onBehalfOf},
        ${input.rendered?.hash ?? null}, ${input.rendered?.cellCount ?? null}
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
