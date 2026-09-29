import { randomUUID } from 'node:crypto';

import { Kysely, sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';
import {
  type CellError,
  type PlatformFunctionName,
} from '@tide/calc-engine';
import type { SubmissionState } from '@tide/shared';

import type {
  BindingRecord,
  BindingResolution,
  BindingRepository,
  FactBindingValue,
  IndicatorComponentRecord,
  IndicatorRecord,
  MaterialiseInput,
  MemberValueRef,
  PersistedTemplateIssue,
  PlatformCallRecord,
  PlatformResolution,
  PlatformResolutionRequest,
  SubmissionOverlay,
  TemplateVersionRecord,
} from '../binding/types';
import { IssuanceScopeConflictError, WorkflowRouteCopyError } from '../binding/binding.errors';
import { periodCoordinateCtes } from './period-coordinate';
import { periodAggregateSql, periodScopeCte } from './period-rollup';

type QueryExecutor = Kysely<Database> | Transaction<Database>;

const SUBMISSION_STATES = new Set<SubmissionState>([
  'DRAFT',
  'PROCESSING',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED',
  'APPROVED',
  'CANCELLED',
]);

function submissionState(value: string | undefined): SubmissionState {
  if (value && SUBMISSION_STATES.has(value as SubmissionState)) {
    return value as SubmissionState;
  }
  throw new Error(`Unknown submission state from database: ${value ?? '<missing>'}`);
}

function arrayJson(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  }
  throw new Error('platform_call.args_json must be a JSON array.');
}

function asCellError(code: CellError['code']): CellError {
  return { kind: 'error', code };
}

export class PostgresBindingRepository implements BindingRepository {
  private readonly root: TideDatabase | undefined;

  constructor(
    private readonly db: QueryExecutor,
    root: TideDatabase | undefined,
    private readonly tenantId?: string,
  ) {
    this.root = root;
  }

  static fromDatabase(db: TideDatabase, tenantId: string): PostgresBindingRepository {
    return new PostgresBindingRepository(db, db, tenantId);
  }

  static fromTransaction(
    transaction: Transaction<Database>,
    tenantId: string,
  ): PostgresBindingRepository {
    return new PostgresBindingRepository(transaction, undefined, tenantId);
  }

  async withTransaction<T>(callback: (repository: BindingRepository) => Promise<T>): Promise<T> {
    if (!this.root) {
      throw new Error('A transaction cannot be started from a transaction-bound repository.');
    }
    return this.root.transaction().execute(async (transaction) => (
      callback(new PostgresBindingRepository(transaction, undefined, this.tenantId))
    ));
  }

  async getTemplateVersion(tvId: string): Promise<TemplateVersionRecord | undefined> {
    if (!this.tenantId) {
      throw new Error('PostgresBindingRepository must be bound to a tenant.');
    }
    const row = await this.db
      .selectFrom('template_version')
      .select([
        'tv_id',
        'template_id',
        'tenant_id',
        'version_no',
        'status',
        'workbook_file_id',
        'authored_document_file_id',
      ])
      .where('tv_id', '=', tvId)
      .where('tenant_id', '=', this.tenantId)
      .executeTakeFirst();

    if (!row) {
      return undefined;
    }
    if (row.status !== 'DRAFT' && row.status !== 'PUBLISHED' && row.status !== 'RETIRED') {
      throw new Error(`Unknown template version status from database: ${row.status}`);
    }
    return {
      tvId: row.tv_id,
      templateId: row.template_id,
      tenantId: row.tenant_id,
      versionNo: row.version_no,
      status: row.status,
      workbookFileId: row.workbook_file_id,
      authoredDocumentFileId: row.authored_document_file_id,
    };
  }

  async createTemplateVersion(input: {
    readonly templateId: string;
    readonly tenantId: string;
    readonly versionNo?: number;
    readonly authoredDocumentFileId?: string | null;
  }): Promise<import('../binding/types').CreateTemplateVersionResult> {
    const template = await this.db
      .selectFrom('template')
      .select('template_id')
      .where('template_id', '=', input.templateId)
      .where('tenant_id', '=', input.tenantId)
      .forUpdate()
      .executeTakeFirst();
    if (!template) {
      return { kind: 'TEMPLATE_NOT_FOUND' };
    }

    const openDraft = await this.db
      .selectFrom('template_version')
      .select('tv_id')
      .where('template_id', '=', input.templateId)
      .where('tenant_id', '=', input.tenantId)
      .where('status', '=', 'DRAFT')
      .executeTakeFirst();
    if (openDraft) {
      return { kind: 'DRAFT_EXISTS', draftTvId: openDraft.tv_id };
    }

    const maxVersion = await this.db
      .selectFrom('template_version')
      .select(sql<number>`coalesce(max(version_no), 0)`.as('max_version_no'))
      .where('template_id', '=', input.templateId)
      .where('tenant_id', '=', input.tenantId)
      .executeTakeFirstOrThrow();
    const versionNo = input.versionNo ?? Number(maxVersion.max_version_no) + 1;

    const existingVersion = await this.db
      .selectFrom('template_version')
      .select('tv_id')
      .where('template_id', '=', input.templateId)
      .where('tenant_id', '=', input.tenantId)
      .where('version_no', '=', versionNo)
      .executeTakeFirst();
    if (existingVersion) {
      return { kind: 'VERSION_CONFLICT', versionNo };
    }

    const row = await this.db
      .insertInto('template_version')
      .values({
        template_id: input.templateId,
        tenant_id: input.tenantId,
        version_no: versionNo,
        status: 'DRAFT',
        workbook_file_id: null,
        authored_document_file_id: input.authoredDocumentFileId ?? null,
        published_at: null,
        published_by: null,
      })
      .returning([
        'tv_id',
        'template_id',
        'tenant_id',
        'version_no',
        'status',
        'workbook_file_id',
        'authored_document_file_id',
      ])
      .executeTakeFirstOrThrow();

    return {
      kind: 'CREATED',
      version: {
        tvId: row.tv_id,
        templateId: row.template_id,
        tenantId: row.tenant_id,
        versionNo: row.version_no,
        status: row.status as TemplateVersionRecord['status'],
        workbookFileId: row.workbook_file_id,
        authoredDocumentFileId: row.authored_document_file_id,
      },
    };
  }

  async getIndicators(tenantId: string, indicatorIds: readonly string[]): Promise<readonly IndicatorRecord[]> {
    if (indicatorIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom('indicator')
      .select(['indicator_id', 'code', 'parent_id', 'agg_method', 'input_mode', 'value_type', 'unit', 'dimension_id'])
      .where('tenant_id', '=', tenantId)
      .where('indicator_id', 'in', [...indicatorIds])
      .execute();

    return rows.map((row) => ({
      indicatorId: row.indicator_id,
      code: row.code,
      parentId: row.parent_id,
      aggMethod: row.agg_method as IndicatorRecord['aggMethod'],
      inputMode: row.input_mode as IndicatorRecord['inputMode'],
      valueType: row.value_type as IndicatorRecord['valueType'],
      unit: row.unit,
      dimensionId: row.dimension_id,
    }));
  }

  async findKnownMemberValues(
    tenantId: string,
    refs: readonly MemberValueRef[],
  ): Promise<readonly MemberValueRef[]> {
    if (refs.length === 0) {
      return [];
    }
    // One batched query: the requested (dimension, code) coordinates are a
    // VALUES list, and each is kept iff the tenant's vocabulary declares it.
    // The EXISTS predicates are copied from the AGG member resolution in this
    // file (the "JOIN dimension_member member ON member.dimension_id = ... AND
    // member.tenant_id = ... AND member.code = ..." block): dimension, tenant,
    // code — and no validity filter. dimension_member carries valid_from and
    // valid_to, but nothing in the repository sets valid_to, so a validity
    // predicate here would be a branch no fixture in this codebase ever takes.
    const requested = sql.join(refs.map((ref) => sql`(${ref.dimensionId}::uuid, ${ref.code})`));
    const rows = await sql<{ dimension_id: string; code: string }>`
      SELECT req.dimension_id, req.code
        FROM (VALUES ${requested}) AS req (dimension_id, code)
       WHERE EXISTS (
         SELECT 1
           FROM dimension_member member
          WHERE member.dimension_id = req.dimension_id
            AND member.tenant_id = ${tenantId}
            AND member.code = req.code
       )
    `.execute(this.db);

    return rows.rows.map((row) => ({ dimensionId: row.dimension_id, code: row.code }));
  }

  async listDimensionMembers(
    tenantId: string,
    dimensionIds: readonly string[],
  ): Promise<readonly MemberValueRef[]> {
    if (dimensionIds.length === 0) {
      return [];
    }
    // One batched query regardless of how many dimensions are asked for. The
    // predicates are the same three findKnownMemberValues and the AGG member
    // resolution use — dimension, tenant, and no validity filter, because
    // nothing in this repository sets dimension_member.valid_to. Ordered by
    // code: dimension_member has no catalogue-order column, and a stable order
    // is what the grid dropdown needs.
    const ids = sql.join(dimensionIds.map((id) => sql`${id}::uuid`));
    const rows = await sql<{ dimension_id: string; code: string }>`
      SELECT member.dimension_id, member.code
        FROM dimension_member member
       WHERE member.dimension_id IN (${ids})
         AND member.tenant_id = ${tenantId}
       ORDER BY member.dimension_id, member.code
    `.execute(this.db);

    return rows.rows.map((row) => ({ dimensionId: row.dimension_id, code: row.code }));
  }

  async getIndicatorComponents(
    tenantId: string,
    indicatorIds: readonly string[],
  ): Promise<readonly IndicatorComponentRecord[]> {
    if (indicatorIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom('indicator_component')
      .select(['tenant_id', 'indicator_id', 'component_key', 'name'])
      .where('tenant_id', '=', tenantId)
      .where('indicator_id', 'in', [...indicatorIds])
      .orderBy('indicator_id')
      .orderBy('component_key')
      .execute();

    return rows.map((row) => ({
      tenantId: row.tenant_id,
      indicatorId: row.indicator_id,
      componentKey: row.component_key,
      name: row.name,
    }));
  }

  async getBindings(tvId: string, tenantId: string): Promise<readonly BindingRecord[]> {
    const rows = await this.db
      .selectFrom('cell_binding')
      .innerJoin('indicator as i', (join) => join
        .onRef('i.indicator_id', '=', 'cell_binding.indicator_id')
        .onRef('i.tenant_id', '=', 'cell_binding.tenant_id'))
      .select([
        'cell_binding.binding_id',
        'cell_binding.tv_id',
        'cell_binding.tenant_id',
        'cell_binding.sheet_name',
        'cell_binding.cell_ref',
        'cell_binding.direction',
        'cell_binding.indicator_id',
        'cell_binding.dim_tuple_id',
        'cell_binding.period_offset',
        'cell_binding.period_grain',
        'cell_binding.entity_scope',
        'cell_binding.input_mode',
        'cell_binding.source_type',
        'cell_binding.component_key',
        'cell_binding.currency_code as binding_currency_code',
        'cell_binding.adjustment_reason',
        'i.code as indicator_code',
        'i.value_type as indicator_value_type',
        'i.unit as indicator_unit',
      ])
      .where('cell_binding.tv_id', '=', tvId)
      .where('cell_binding.tenant_id', '=', tenantId)
      .orderBy('cell_binding.sheet_name')
      .orderBy('cell_binding.cell_ref')
      .execute();

    return rows.map((row) => ({
      bindingId: row.binding_id,
      tvId: row.tv_id,
      indicatorCode: row.indicator_code,
      tenantId: row.tenant_id,
      sheetName: row.sheet_name,
      cellRef: row.cell_ref,
      direction: row.direction as BindingRecord['direction'],
      indicatorId: row.indicator_id,
      dimTupleId: row.dim_tuple_id,
      periodOffset: row.period_offset,
      periodGrain: row.period_grain as BindingRecord['periodGrain'],
      entityScope: row.entity_scope as BindingRecord['entityScope'],
      inputMode: row.input_mode as BindingRecord['inputMode'],
      sourceType: row.source_type as BindingRecord['sourceType'],
      componentKey: row.component_key,
      adjustmentReason: row.adjustment_reason,
      valueType: row.indicator_value_type as BindingRecord['valueType'],
      currencyCode: row.binding_currency_code,
      indicatorUnit: row.indicator_unit,
    }));
  }

  async getPlatformCalls(tvId: string, tenantId: string): Promise<readonly PlatformCallRecord[]> {
    const rows = await this.db
      .selectFrom('platform_call')
      .select([
        'call_id',
        'tv_id',
        'tenant_id',
        'sheet_name',
        'cell_ref',
        'fn_name',
        'args_json',
        'call_key',
      ])
      .where('tv_id', '=', tvId)
      .where('tenant_id', '=', tenantId)
      .orderBy('sheet_name')
      .orderBy('cell_ref')
      .execute();

    return rows.map((row) => ({
      callId: row.call_id,
      tvId: row.tv_id,
      tenantId: row.tenant_id,
      sheetName: row.sheet_name,
      cellRef: row.cell_ref,
      fnName: row.fn_name,
      args: arrayJson(row.args_json),
      callKey: row.call_key,
    }));
  }

  /**
   * D7-GAP — the same projection keyed by submission_id. getSubmissionOverlay
   * filters `is_current = true`, which is right for opening a form and wrong
   * for replaying a superseded approved version: it would return a different
   * submission's cells.
   */
  async getSubmissionOverlayById(submissionId: string): Promise<SubmissionOverlay> {
    if (!this.tenantId) {
      throw new Error('PostgresBindingRepository must be bound to a tenant.');
    }
    const rows = await this.db
      .selectFrom('submission as s')
      .leftJoin('submission_cell_value as c', (join) => join
        .onRef('c.submission_id', '=', 's.submission_id')
        .onRef('c.tenant_id', '=', 's.tenant_id'))
      .select([
        's.state as state',
        'c.sheet_name as sheet_name',
        'c.cell_ref as cell_ref',
        'c.raw_value as raw_value',
        'c.value_type as value_type',
        'c.reason as reason',
      ])
      .where('s.submission_id', '=', submissionId)
      .where('s.tenant_id', '=', this.tenantId)
      .execute();

    return {
      state: submissionState(rows[0]?.state ?? 'DRAFT'),
      cells: rows
        .filter((row): row is typeof row & { sheet_name: string; cell_ref: string; value_type: string } => (
          row.sheet_name !== null && row.cell_ref !== null && row.value_type !== null
        ))
        .map((row) => ({
          sheetName: row.sheet_name,
          cellRef: row.cell_ref,
          rawValue: row.raw_value,
          valueType: row.value_type as SubmissionOverlay['cells'][number]['valueType'],
          reason: row.reason,
        })),
    };
  }

  async getSubmissionOverlay(input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
    readonly scenarioId: string;
  }): Promise<SubmissionOverlay> {
    const rows = await this.db
      .selectFrom('submission as s')
      .leftJoin('submission_cell_value as c', (join) => join
        .onRef('c.submission_id', '=', 's.submission_id')
        .onRef('c.tenant_id', '=', 's.tenant_id'))
      .select([
        's.state as state',
        'c.sheet_name as sheet_name',
        'c.cell_ref as cell_ref',
        'c.raw_value as raw_value',
        'c.value_type as value_type',
        'c.reason as reason',
      ])
      .where('s.tv_id', '=', input.tvId)
      .where('s.tenant_id', '=', input.tenantId)
      .where('s.entity_id', '=', input.entityId)
      .where('s.period_id', '=', input.periodId)
      .where('s.scenario_id', '=', input.scenarioId)
      .where('s.is_current', '=', true)
      .execute();

    const state = submissionState(rows[0]?.state ?? 'DRAFT');
    return {
      state,
      cells: rows
        .filter((row): row is typeof row & { sheet_name: string; cell_ref: string; value_type: string } => (
          row.sheet_name !== null && row.cell_ref !== null && row.value_type !== null
        ))
        .map((row) => ({
          sheetName: row.sheet_name,
          cellRef: row.cell_ref,
          rawValue: row.raw_value,
          valueType: row.value_type as SubmissionOverlay['cells'][number]['valueType'],
          reason: row.reason,
        })),
    };
  }

  /**
   * Resolve every binding in one statement. The CTE is a watermark-pinned
   * equivalent of `fact_current`: the live row is chosen after applying D7's
   * `valid_from <= watermark`, so a later correction cannot rewrite history.
   * Periods expand downward through `period.parent_period_id`; an ancestor
   * fact requested by a finer-grain cell is returned as an explicit #N/A so a
   * monthly total is never presented as a daily value.
   */
  async resolveFacts(input: {
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
    readonly bindings: readonly BindingRecord[];
    readonly scenarioId: string;
    readonly watermark: Date;
    readonly consolidatedSubmissionId?: string;
  }): Promise<readonly FactBindingValue[]> {
    return (await this.resolveBindings(input)).facts;
  }

  async resolveBindings(input: {
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
    readonly bindings: readonly BindingRecord[];
    readonly scenarioId: string;
    readonly watermark: Date;
    readonly consolidatedSubmissionId?: string;
  }): Promise<BindingResolution> {
    if (input.bindings.length === 0) {
      return { facts: [], periods: [] };
    }

    const payload = input.bindings.map((binding) => ({
      binding_id: binding.bindingId,
      tenant_id: binding.tenantId,
      indicator_id: binding.indicatorId,
      dim_tuple_id: binding.dimTupleId,
      period_offset: binding.periodOffset,
      period_grain: binding.periodGrain ?? null,
      entity_scope: binding.entityScope,
      source_type: binding.sourceType,
      component_key: binding.componentKey,
      currency_code: binding.currencyCode,
    }));

    const query = sql<{
      binding_id: string;
      currency_code: string;
      value_num: string | null;
      reason: string | null;
      error_code: string | null;
      error_detail: string | null;
      period_id: string | null;
      fiscal_year: number | null;
      result_kind: 'FACT' | 'PERIOD';
    }>`
      WITH RECURSIVE requests AS (
        SELECT *
        FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb)
          AS r(binding_id uuid, tenant_id uuid, indicator_id uuid, dim_tuple_id uuid,
              period_offset integer, entity_scope text, source_type text, component_key text,
              currency_code text, period_grain text)
      ),
      request_methods AS (
        SELECT r.*, i.agg_method, i.unit AS indicator_unit
        FROM requests r
        JOIN indicator i
          ON i.tenant_id = r.tenant_id
         AND i.indicator_id = r.indicator_id
      ),
      ${periodCoordinateCtes({ tenantId: input.tenantId, periodId: input.periodId })},
      ${periodScopeCte(sql`
        SELECT DISTINCT bp.period_id AS root_period_id,
                        bp.tenant_id,
                        bp.agg_method
        FROM binding_period bp
      `)},
      unsupported_values AS (
        SELECT DISTINCT r.binding_id, r.indicator_unit, r.agg_method
        FROM request_methods r
        WHERE r.agg_method NOT IN ('SUM', 'AVG', 'FIRST', 'LAST', 'NONE')
      ),
      active_hierarchy AS (
        SELECT DISTINCT ON (hv.tenant_id) hv.hv_id, hv.tenant_id
        FROM hierarchy_version hv
        WHERE hv.tenant_id = ${input.tenantId}::uuid
          AND hv.status = 'ACTIVE'
        ORDER BY hv.tenant_id, hv.valid_from DESC, hv.hv_id DESC
      ),
      pinned_children AS (
        SELECT child.entity_id, child_snapshot.fact_watermark, child_snapshot.snapshot_id
        FROM consolidation_input input_row
        JOIN submission child
          ON child.submission_id = input_row.child_submission_id
         AND child.tenant_id = input_row.tenant_id
         AND child.kind = 'UNIT'
         AND child.state = 'APPROVED'
        JOIN derivation_snapshot child_snapshot
          ON child_snapshot.snapshot_id = child.snapshot_id
         AND child_snapshot.tenant_id = child.tenant_id
        WHERE input_row.consolidated_submission_id = ${input.consolidatedSubmissionId ?? null}::uuid
          AND input_row.tenant_id = ${input.tenantId}::uuid
      ),
      subtree(binding_id, entity_id) AS (
        SELECT r.binding_id, ${input.entityId}::uuid
        FROM request_methods r
        WHERE r.entity_scope = 'SUBTREE'
        UNION
        SELECT s.binding_id, edge.child_entity_id
        FROM subtree s
        JOIN active_hierarchy ah ON TRUE
        JOIN entity_edge edge
          ON edge.hv_id = ah.hv_id
         AND edge.tenant_id = ${input.tenantId}::uuid
         AND edge.parent_entity_id = s.entity_id
      ),
      entity_scope AS (
        SELECT r.binding_id, ${input.entityId}::uuid AS entity_id,
               ${input.watermark}::timestamptz AS fact_watermark,
               NULL::uuid AS snapshot_id
        FROM request_methods r
        WHERE r.entity_scope = 'SELF'
        UNION
        SELECT r.binding_id, edge.parent_entity_id,
               ${input.watermark}::timestamptz AS fact_watermark,
               NULL::uuid AS snapshot_id
        FROM request_methods r
        JOIN active_hierarchy ah ON TRUE
        JOIN entity_edge edge
          ON edge.hv_id = ah.hv_id
         AND edge.tenant_id = ${input.tenantId}::uuid
         AND edge.child_entity_id = ${input.entityId}::uuid
        WHERE r.entity_scope = 'PARENT'
        UNION
        SELECT r.binding_id, edge.child_entity_id,
               ${input.watermark}::timestamptz AS fact_watermark,
               NULL::uuid AS snapshot_id
        FROM request_methods r
        JOIN active_hierarchy ah ON TRUE
        JOIN entity_edge edge
          ON edge.hv_id = ah.hv_id
         AND edge.tenant_id = ${input.tenantId}::uuid
         AND edge.parent_entity_id = ${input.entityId}::uuid
        WHERE r.entity_scope = 'CHILDREN'
          AND ${input.consolidatedSubmissionId ?? null}::uuid IS NULL
        UNION
        SELECT r.binding_id, pinned.entity_id, pinned.fact_watermark, pinned.snapshot_id
        FROM request_methods r
        JOIN pinned_children pinned ON TRUE
        WHERE r.entity_scope = 'CHILDREN'
          AND ${input.consolidatedSubmissionId ?? null}::uuid IS NOT NULL
        UNION
        SELECT binding_id, entity_id, ${input.watermark}::timestamptz AS fact_watermark,
               NULL::uuid AS snapshot_id
        FROM subtree
      ),
      candidates AS (
        SELECT r.binding_id, fv.entity_id, fv.period_id, fv.fact_id,
               fv.source_type, fv.component_key, fv.currency_code,
               fv.value_num, fv.reason, fv.is_void,
               ps.start_date AS period_start_date,
               r.agg_method,
               row_number() OVER (
                 PARTITION BY r.binding_id, fv.entity_id, fv.source_type,
                              fv.component_key, fv.currency_code, fv.period_id
                 ORDER BY fv.valid_from DESC, fv.fact_id DESC
               ) AS ordinal
        FROM request_methods r
        JOIN binding_period bp
          ON bp.binding_id = r.binding_id
         AND bp.tenant_id = r.tenant_id
         AND bp.agg_method = r.agg_method
        JOIN period_scope ps
          ON ps.root_period_id = bp.period_id
         AND ps.tenant_id = bp.tenant_id
         AND ps.agg_method = bp.agg_method
        JOIN entity_scope es ON es.binding_id = r.binding_id
        JOIN fact_value fv
          ON fv.tenant_id = r.tenant_id
         AND fv.entity_id = es.entity_id
         AND fv.period_id = ps.period_id
         AND fv.fiscal_year = ps.fiscal_year
         AND fv.indicator_id = r.indicator_id
         AND fv.scenario_id = ${input.scenarioId}::uuid
           AND fv.dim_tuple_id = r.dim_tuple_id
           AND (
             fv.valid_from <= es.fact_watermark
             OR (es.snapshot_id IS NOT NULL AND fv.snapshot_id = es.snapshot_id)
           )
         AND (r.currency_code IS NULL OR fv.currency_code = r.currency_code)
         AND (
           (r.source_type IS NULL AND r.component_key IS NULL)
           OR (fv.source_type = r.source_type AND fv.component_key = r.component_key)
         )
      ),
      live_components AS (
        SELECT candidates.*,
               row_number() OVER (
                 PARTITION BY candidates.binding_id, candidates.entity_id,
                              candidates.source_type, candidates.component_key,
                              candidates.currency_code
                 ORDER BY candidates.period_start_date, candidates.period_id,
                          candidates.fact_id
               ) AS first_ordinal,
               row_number() OVER (
                 PARTITION BY candidates.binding_id, candidates.entity_id,
                              candidates.source_type, candidates.component_key,
                              candidates.currency_code
                 ORDER BY candidates.period_start_date DESC, candidates.period_id DESC,
                          candidates.fact_id DESC
               ) AS last_ordinal
        FROM candidates
        WHERE candidates.ordinal = 1 AND candidates.is_void = FALSE
      ),
      component_values AS (
        SELECT live.binding_id,
               live.entity_id,
               live.source_type,
               live.component_key,
               live.currency_code,
               ${periodAggregateSql({
                 method: sql`live.agg_method`,
                 value: sql`live.value_num`,
                 firstOrdinal: sql`live.first_ordinal`,
                 lastOrdinal: sql`live.last_ordinal`,
               })} AS value_num,
               MAX(live.reason) AS reason
        FROM live_components live
        GROUP BY live.binding_id,
                 live.entity_id,
                 live.source_type,
                 live.component_key,
                 live.currency_code,
                 live.agg_method
      ),
      resolved_values AS (
        SELECT components.binding_id,
               components.currency_code,
               SUM(components.value_num)::text AS value_num,
               MAX(components.reason) AS reason
        FROM component_values components
        WHERE components.value_num IS NOT NULL
        GROUP BY components.binding_id, components.currency_code
      ),
      coarse_candidates AS (
        SELECT r.binding_id,
               fv.entity_id,
               fv.period_id,
               fv.fact_id,
               fv.source_type,
               fv.component_key,
               fv.currency_code,
               fv.is_void,
               1::bigint AS ordinal
        FROM request_methods r
        JOIN binding_period bp
          ON bp.binding_id = r.binding_id
         AND bp.tenant_id = r.tenant_id
         AND bp.agg_method = r.agg_method
        JOIN period_ancestors ancestor
          ON ancestor.root_period_id = bp.period_id
         AND ancestor.tenant_id = bp.tenant_id
         AND ancestor.period_id <> bp.period_id
        JOIN entity_scope es ON es.binding_id = r.binding_id
        LEFT JOIN LATERAL (
          SELECT DISTINCT ON (fv.source_type, fv.component_key, fv.currency_code)
                 fv.entity_id,
                 fv.period_id,
                 fv.fact_id,
                 fv.source_type,
                 fv.component_key,
                 fv.currency_code,
                 fv.is_void
          FROM fact_value fv
          WHERE fv.tenant_id = r.tenant_id
            AND fv.entity_id = es.entity_id
            AND fv.period_id = ancestor.period_id
            AND fv.indicator_id = r.indicator_id
            AND fv.scenario_id = ${input.scenarioId}::uuid
            AND fv.dim_tuple_id = r.dim_tuple_id
            AND (
              fv.valid_from <= es.fact_watermark
              OR (es.snapshot_id IS NOT NULL AND fv.snapshot_id = es.snapshot_id)
            )
            AND (r.currency_code IS NULL OR fv.currency_code = r.currency_code)
            AND (
              (r.source_type IS NULL AND r.component_key IS NULL)
              OR (fv.source_type = r.source_type AND fv.component_key = r.component_key)
            )
          ORDER BY fv.source_type,
                   fv.component_key,
                   fv.currency_code,
                   fv.valid_from DESC,
                   fv.fact_id DESC
        ) fv ON TRUE
      ),
      coarse_values AS (
        SELECT DISTINCT coarse.binding_id, coarse.currency_code
        FROM coarse_candidates coarse
        WHERE coarse.ordinal = 1 AND coarse.is_void = FALSE
      )
      SELECT resolved.binding_id,
             resolved.currency_code,
             resolved.value_num,
             resolved.reason,
             NULL::text AS error_code,
             NULL::text AS error_detail,
             NULL::uuid AS period_id,
             NULL::integer AS fiscal_year,
             'FACT'::text AS result_kind
      FROM resolved_values resolved
      UNION ALL
      SELECT unsupported.binding_id,
             COALESCE(unsupported.indicator_unit, '') AS currency_code,
             NULL::text AS value_num,
             NULL::text AS reason,
             'AGG_METHOD_UNSUPPORTED'::text AS error_code,
             unsupported.agg_method AS error_detail,
             NULL::uuid AS period_id,
             NULL::integer AS fiscal_year,
             'FACT'::text AS result_kind
      FROM unsupported_values unsupported
      UNION ALL
      SELECT coarse.binding_id,
             coarse.currency_code,
             NULL::text AS value_num,
             NULL::text AS reason,
             '#N/A'::text AS error_code,
             NULL::text AS error_detail,
             NULL::uuid AS period_id,
             NULL::integer AS fiscal_year,
             'FACT'::text AS result_kind
      FROM coarse_values coarse
      WHERE NOT EXISTS (
        SELECT 1
        FROM resolved_values resolved
        WHERE resolved.binding_id = coarse.binding_id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM unsupported_values unsupported
        WHERE unsupported.binding_id = coarse.binding_id
      )
      UNION ALL
      SELECT resolution.binding_id,
             ''::text AS currency_code,
             NULL::text AS value_num,
             NULL::text AS reason,
             CASE WHEN resolution.period_id IS NULL
               THEN 'PERIOD_OFFSET_OUT_OF_RANGE'::text
               ELSE 'PERIOD_RESOLVED'::text
             END AS error_code,
             resolution.period_offset::text AS error_detail,
             resolution.period_id,
             resolution.fiscal_year,
             'PERIOD'::text AS result_kind
      FROM period_resolution resolution
    `;

    const result = await query.execute(this.db);
    return {
      facts: result.rows
        .filter((row) => row.result_kind === 'FACT')
        .map((row) => ({
          bindingId: row.binding_id,
          currencyCode: row.currency_code,
          valueNum: row.value_num ?? '',
          reason: row.reason,
          errorCode: row.error_code === '#N/A' || row.error_code === 'AGG_METHOD_UNSUPPORTED'
            ? row.error_code
            : undefined,
          errorDetail: row.error_detail,
        })),
      periods: result.rows
        .filter((row) => row.result_kind === 'PERIOD')
        .map((row) => ({
          bindingId: row.binding_id,
          periodId: row.period_id,
          fiscalYear: row.fiscal_year,
        })),
    };
  }

  /**
   * AGG is the one record-store family built in Phase 1. TODAY is resolved by
   * the service from the pinned EvalContext; other named families deliberately
   * return no value so the service can surface the missing resolver rather than
   * turning it into zero.
   */
  async resolvePlatformFamily(
    family: PlatformFunctionName,
    requests: readonly PlatformResolutionRequest[],
    input: MaterialiseInput & { readonly tenantId: string },
  ): Promise<readonly PlatformResolution[]> {
    if (family !== 'AGG' || requests.length === 0) {
      return [];
    }

    const payload = requests.map((request) => ({
      call_key: request.call.callKey,
      args: request.args,
      tenant_id: input.tenantId,
      entity_id: input.entityId,
      period_id: input.periodId,
    }));

    const query = sql<{
      call_key: string;
      value_num: string | null;
      invalid_filter: boolean;
    }>`
      WITH requested AS (
        SELECT *
        FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb)
          AS r(call_key text, args jsonb, tenant_id uuid, entity_id uuid, period_id uuid)
      ),
      shaped AS (
        SELECT r.call_key, r.args, r.tenant_id, r.entity_id, r.period_id,
               r.args ->> 0 AS collection_code,
               r.args ->> 1 AS field_code
        FROM requested r
      )
      SELECT s.call_key,
        CASE
          WHEN c.collection_id IS NULL OR f.field_id IS NULL THEN NULL
          WHEN jsonb_array_length(s.args) < 4
            OR mod(jsonb_array_length(s.args) - 2, 2) <> 0 THEN NULL
          WHEN EXISTS (
            SELECT 1
            FROM jsonb_array_elements(s.args) WITH ORDINALITY AS pair(value, ordinal)
            WHERE pair.ordinal >= 3
              AND mod(pair.ordinal - 3, 2) = 0
              AND NOT EXISTS (
                SELECT 1
                FROM collection_field filter_field
                JOIN dimension_member member
                  ON member.dimension_id = filter_field.dimension_id
                 AND member.tenant_id = s.tenant_id
                 AND member.code = s.args ->> (pair.ordinal::int)
                WHERE filter_field.tenant_id = s.tenant_id
                  AND filter_field.collection_id = c.collection_id
                  AND filter_field.code = pair.value #>> '{}'
              )
          ) THEN NULL
          ELSE COALESCE(aggregate_value.value_num, 0)::text
        END AS value_num,
        (
          c.collection_id IS NULL OR f.field_id IS NULL
          OR jsonb_array_length(s.args) < 4
          OR mod(jsonb_array_length(s.args) - 2, 2) <> 0
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(s.args) WITH ORDINALITY AS pair(value, ordinal)
            WHERE pair.ordinal >= 3
              AND mod(pair.ordinal - 3, 2) = 0
              AND NOT EXISTS (
                SELECT 1
                FROM collection_field filter_field
                JOIN dimension_member member
                  ON member.dimension_id = filter_field.dimension_id
                 AND member.tenant_id = s.tenant_id
                 AND member.code = s.args ->> (pair.ordinal::int)
                WHERE filter_field.tenant_id = s.tenant_id
                  AND filter_field.collection_id = c.collection_id
                  AND filter_field.code = pair.value #>> '{}'
              )
          )
        ) AS invalid_filter
      FROM shaped s
      LEFT JOIN collection c
        ON c.tenant_id = s.tenant_id AND c.code = s.collection_code
      LEFT JOIN collection_field f
        ON f.tenant_id = s.tenant_id
       AND f.collection_id = c.collection_id
       AND f.code = s.field_code
      LEFT JOIN LATERAL (
        SELECT SUM(value.value_num) AS value_num
        FROM record record_row
        JOIN record_value value
          ON value.record_id = record_row.record_id
         AND value.tenant_id = s.tenant_id
         AND value.field_id = f.field_id
        WHERE record_row.tenant_id = s.tenant_id
          AND record_row.collection_id = c.collection_id
          AND record_row.entity_id = s.entity_id
          AND record_row.period_id = s.period_id
          AND record_row.created_at <= ${input.watermark}
          AND NOT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(s.args) WITH ORDINALITY AS pair(value, ordinal)
            WHERE pair.ordinal >= 3
              AND mod(pair.ordinal - 3, 2) = 0
              AND NOT EXISTS (
                SELECT 1
                FROM collection_field filter_field
                JOIN dimension_member member
                  ON member.dimension_id = filter_field.dimension_id
                 AND member.tenant_id = s.tenant_id
                 AND member.code = s.args ->> (pair.ordinal::int)
                JOIN record_value filter_value
                  ON filter_value.field_id = filter_field.field_id
                 AND filter_value.tenant_id = s.tenant_id
                 AND filter_value.record_id = record_row.record_id
                 AND filter_value.value_member = member.member_id
                WHERE filter_field.tenant_id = s.tenant_id
                  AND filter_field.collection_id = c.collection_id
                  AND filter_field.code = pair.value #>> '{}'
              )
          )
      ) aggregate_value ON TRUE
    `;

    const result = await query.execute(this.db);
    return result.rows.map((row) => ({
      callKey: row.call_key,
      value: row.invalid_filter || row.value_num === null
        ? asCellError('#N/A')
        : Number(row.value_num),
    }));
  }

  async clearPublishedRows(tvId: string, tenantId: string): Promise<void> {
    await this.db
      .deleteFrom('template_issue')
      .where('tv_id', '=', tvId)
      .where('tenant_id', '=', tenantId)
      .execute();
    await this.db
      .deleteFrom('platform_call')
      .where('tv_id', '=', tvId)
      .where('tenant_id', '=', tenantId)
      .execute();
    await this.db
      .deleteFrom('cell_binding')
      .where('tv_id', '=', tvId)
      .where('tenant_id', '=', tenantId)
      .execute();
  }

  async insertIndicatorComponents(components: readonly IndicatorComponentRecord[]): Promise<void> {
    if (components.length === 0) {
      return;
    }
    await this.db.insertInto('indicator_component').values(components.map((component) => ({
      tenant_id: component.tenantId,
      indicator_id: component.indicatorId,
      component_key: component.componentKey,
      name: component.name,
    }))).execute();
  }

  async insertBindings(bindings: readonly BindingRecord[]): Promise<void> {
    if (bindings.length === 0) {
      return;
    }
    await this.db.insertInto('cell_binding').values(bindings.map((binding) => ({
      binding_id: binding.bindingId,
      tv_id: binding.tvId,
      tenant_id: binding.tenantId,
      sheet_name: binding.sheetName,
      cell_ref: binding.cellRef,
      direction: binding.direction,
      indicator_id: binding.indicatorId,
      dim_tuple_id: binding.dimTupleId,
      period_offset: binding.periodOffset,
      period_grain: binding.periodGrain ?? null,
      entity_scope: binding.entityScope,
      input_mode: binding.inputMode,
      source_type: binding.sourceType,
      component_key: binding.componentKey,
      currency_code: binding.currencyCode,
      adjustment_reason: binding.adjustmentReason ?? null,
    }))).execute();
  }

  async insertPlatformCalls(calls: readonly PlatformCallRecord[]): Promise<void> {
    if (calls.length === 0) {
      return;
    }
    await this.db.insertInto('platform_call').values(calls.map((call) => ({
      call_id: call.callId,
      tv_id: call.tvId,
      tenant_id: call.tenantId,
      sheet_name: call.sheetName,
      cell_ref: call.cellRef,
      fn_name: call.fnName,
      args_json: JSON.stringify(call.args),
      call_key: call.callKey,
    }))).execute();
  }

  async insertIssues(issues: readonly PersistedTemplateIssue[]): Promise<void> {
    if (issues.length === 0) {
      return;
    }
    await this.db.insertInto('template_issue').values(issues.map((issue) => ({
      issue_id: issue.issueId,
      tv_id: issue.tvId,
      tenant_id: issue.tenantId,
      severity: issue.severity,
      code: issue.code,
      sheet_name: issue.sheetName,
      cell_ref: issue.cellRef,
      message_key: issue.messageKey,
      params: JSON.stringify(issue.params) as never,
    }))).execute();
  }

  async insertIssuanceScope(input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
  }): Promise<void> {
    if (this.tenantId !== input.tenantId) {
      throw new Error('Issuance scope must use the repository tenant.');
    }
    const existing = await this.db
      .selectFrom('template_version_issuance_scope')
      .select(['entity_id', 'period_id'])
      .where('tv_id', '=', input.tvId)
      .where('tenant_id', '=', input.tenantId)
      .executeTakeFirst();
    if (existing !== undefined) {
      if (existing.entity_id === input.entityId && existing.period_id === input.periodId) return;
      throw new IssuanceScopeConflictError(
        'The target template version already has a different issuance scope.',
        {
          tvId: input.tvId,
          existingEntityId: existing.entity_id,
          existingPeriodId: existing.period_id,
          entityId: input.entityId,
          periodId: input.periodId,
        },
      );
    }
    await this.db.insertInto('template_version_issuance_scope').values({
      tv_id: input.tvId,
      tenant_id: input.tenantId,
      entity_id: input.entityId,
      period_id: input.periodId,
    }).execute();
  }

  async copyWorkflowRoute(input: {
    readonly sourceTvId: string;
    readonly targetTvId: string;
    readonly tenantId: string;
  }): Promise<void> {
    if (this.tenantId !== input.tenantId) {
      throw new Error('Workflow route copy must use the repository tenant.');
    }
    const target = await this.db
      .selectFrom('template_version')
      .select('status')
      .where('tv_id', '=', input.targetTvId)
      .where('tenant_id', '=', input.tenantId)
      .forUpdate()
      .executeTakeFirst();
    if (!target || target.status !== 'DRAFT') {
      throw new Error('Only one DRAFT template version may be published.');
    }

    const sourceRoutes = await sql<{
      readonly step_no: number;
      readonly role_code: string;
      readonly sla_hours: number;
      readonly is_final: boolean;
    }>`
      SELECT route.step_no, route.role_code, route.sla_hours, route.is_final
        FROM workflow_route route
        JOIN template_version version
          ON version.tv_id = route.tv_id
         AND version.tenant_id = route.tenant_id
        JOIN template
          ON template.template_id = version.template_id
         AND template.tenant_id = version.tenant_id
         AND template.code = 'OBJECTIVE_REGISTER'
       WHERE route.tenant_id = ${input.tenantId}::uuid
         AND route.tv_id = ${input.sourceTvId}::uuid
       ORDER BY route.step_no
    `.execute(this.db);
    if (sourceRoutes.rows.length === 0) {
      throw new WorkflowRouteCopyError(
        'SOURCE_ROUTE_MISSING',
        'The approved objective register template has no workflow route.',
        { sourceTvId: input.sourceTvId },
      );
    }

    const targetRoutes = await sql<{
      readonly step_no: number;
      readonly role_code: string;
      readonly sla_hours: number;
      readonly is_final: boolean;
    }>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${input.tenantId}::uuid
         AND tv_id = ${input.targetTvId}::uuid
       ORDER BY step_no
    `.execute(this.db);
    const sameRoute = targetRoutes.rows.length === sourceRoutes.rows.length
      && targetRoutes.rows.every((route, index) => {
        const source = sourceRoutes.rows[index];
        return source !== undefined
          && route.step_no === source.step_no
          && route.role_code === source.role_code
          && route.sla_hours === source.sla_hours
          && route.is_final === source.is_final;
      });
    if (targetRoutes.rows.length > 0 && !sameRoute) {
      throw new WorkflowRouteCopyError(
        'TARGET_ROUTE_CONFLICT',
        'The target template has a conflicting or extra workflow route.',
        { targetTvId: input.targetTvId },
      );
    }
    if (sameRoute) return;

    await sql`
      INSERT INTO workflow_route (
        route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final
      ) VALUES ${sql.join(sourceRoutes.rows.map((route) => sql`(
        ${randomUUID()}::uuid,
        ${input.tenantId}::uuid,
        ${input.targetTvId}::uuid,
        ${route.step_no},
        ${route.role_code},
        ${route.sla_hours},
        ${route.is_final}
      )`), sql`, `)}
    `.execute(this.db);
  }

  async ensureWorkflowRoute(input: {
    readonly targetTvId: string;
    readonly tenantId: string;
  }): Promise<void> {
    if (this.tenantId !== input.tenantId) {
      throw new Error('Workflow route ensure must use the repository tenant.');
    }
    const target = await this.db
      .selectFrom('template_version')
      .select(['template_id', 'version_no', 'status'])
      .where('tv_id', '=', input.targetTvId)
      .where('tenant_id', '=', input.tenantId)
      .forUpdate()
      .executeTakeFirst();
    if (!target || target.status !== 'DRAFT') {
      throw new Error('Only one DRAFT template version may be published.');
    }

    const targetRoute = await sql<{ readonly route_id: string }>`
      SELECT route_id::text AS route_id
        FROM workflow_route
       WHERE tenant_id = ${input.tenantId}::uuid
         AND tv_id = ${input.targetTvId}::uuid
       LIMIT 1
    `.execute(this.db);
    if (targetRoute.rows.length > 0) return;

    const predecessor = await sql<{ readonly tv_id: string }>`
      SELECT version.tv_id
       FROM template_version version
       WHERE version.tenant_id = ${input.tenantId}::uuid
         AND version.template_id = ${target.template_id}::uuid
         AND version.version_no < ${target.version_no}
         AND EXISTS (
           SELECT 1
             FROM workflow_route previous_route
            WHERE previous_route.tenant_id = ${input.tenantId}::uuid
              AND previous_route.tenant_id = version.tenant_id
              AND previous_route.tv_id = version.tv_id
         )
       ORDER BY version.version_no DESC
       LIMIT 1
    `.execute(this.db);
    const predecessorTvId = predecessor.rows[0]?.tv_id;
    if (!predecessorTvId) {
      const DEFAULT_WORKFLOW_ROUTE = {
        stepNo: 1,
        roleCode: 'UNIT_APPROVER',
        slaHours: 48,
        isFinal: true,
      } as const;
      await sql`
        INSERT INTO workflow_route (
          route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final
        ) VALUES (
          ${randomUUID()}::uuid,
          ${input.tenantId}::uuid,
          ${input.targetTvId}::uuid,
          ${DEFAULT_WORKFLOW_ROUTE.stepNo},
          ${DEFAULT_WORKFLOW_ROUTE.roleCode},
          ${DEFAULT_WORKFLOW_ROUTE.slaHours},
          ${DEFAULT_WORKFLOW_ROUTE.isFinal}
        )
      `.execute(this.db);
      return;
    }

    const predecessorRoutes = await sql<{
      readonly step_no: number;
      readonly role_code: string;
      readonly sla_hours: number;
      readonly is_final: boolean;
    }>`
      SELECT step_no, role_code, sla_hours, is_final
        FROM workflow_route
       WHERE tenant_id = ${input.tenantId}::uuid
         AND tv_id = ${predecessorTvId}::uuid
       ORDER BY step_no
    `.execute(this.db);
    if (predecessorRoutes.rows.length === 0) return;

    const copiedRoutes = sql.join(predecessorRoutes.rows.map((route) => sql`(
      ${randomUUID()}::uuid,
      ${input.tenantId}::uuid,
      ${input.targetTvId}::uuid,
      ${route.step_no},
      ${route.role_code},
      ${route.sla_hours},
      ${route.is_final}
    )`), sql`, `);
    await sql`
      INSERT INTO workflow_route (
        route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final
      ) VALUES ${copiedRoutes}
    `.execute(this.db);
  }

  async publishTemplateVersion(input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly workbookFileId: string;
    readonly authoredDocumentFileId: string;
    readonly publishedBy: string;
    readonly publishedAt: Date;
  }): Promise<void> {
    const target = await this.db
      .selectFrom('template_version')
      .select(['template_id', 'status'])
      .where('tv_id', '=', input.tvId)
      .where('tenant_id', '=', input.tenantId)
      .forUpdate()
      .executeTakeFirst();

    if (!target || target.status !== 'DRAFT') {
      throw new Error('Only one DRAFT template version may be published.');
    }

    // RETIRED is an issuance state, not a read barrier. Retire the previous
    // published version in the same transaction that publishes its successor;
    // a rollback therefore cannot leave two current versions behind.
    await this.db
      .updateTable('template_version')
      .set({ status: 'RETIRED' })
      .where('template_id', '=', target.template_id)
      .where('tenant_id', '=', input.tenantId)
      .where('status', '=', 'PUBLISHED')
      .where('tv_id', '!=', input.tvId)
      .execute();

    const result = await this.db
      .updateTable('template_version')
      .set({
        status: 'PUBLISHED',
        workbook_file_id: input.workbookFileId,
        authored_document_file_id: input.authoredDocumentFileId,
        published_at: input.publishedAt,
        published_by: input.publishedBy,
      })
      .where('tv_id', '=', input.tvId)
      .where('tenant_id', '=', input.tenantId)
      .where('status', '=', 'DRAFT')
      .executeTakeFirst();

    if (Number(result.numUpdatedRows) !== 1) {
      throw new Error('Only one DRAFT template version may be published.');
    }
  }

  async insertAuditLog(input: {
    readonly at: Date;
    readonly actor: string;
    readonly action: string;
    readonly objectType: string;
    readonly objectId: string;
    readonly payload: Readonly<Record<string, unknown>>;
  }): Promise<void> {
    if (!this.tenantId) {
      throw new Error('PostgresBindingRepository must be bound to a tenant.');
    }
    await this.db.insertInto('audit_log').values({
      tenant_id: this.tenantId,
      at: input.at,
      actor: input.actor,
      action: input.action,
      object_type: input.objectType,
      object_id: input.objectId,
      payload: JSON.stringify(input.payload),
    }).execute();
  }
}
