/**
 * The TypeScript mirror of the migrations — rule #2's "one data-access layer"
 * starts here.
 *
 * This file describes **what tables exist and what shape they are**. It does
 * not build queries and it knows nothing about a request, which is why tenant
 * scoping lives in `apps/api/src/data/` instead: `tenant_id` is a request-scoped
 * fact and this package has no request.
 *
 * ## It is hand-written, and a test keeps it honest
 *
 * Hand-maintaining types beside hand-written migrations is drift waiting to
 * happen — so `test/schema-types.test.ts` compares every table declared here
 * against `information_schema` in a real database and fails on any difference,
 * including nullability. It also prints the tables not yet declared, so the gap
 * is visible rather than invisible.
 *
 * Generating them instead would need `kysely-codegen`, which is a new
 * dependency and therefore Ask first. The test buys the same guarantee for
 * nothing, and it fails in CI rather than at someone's next `pnpm install`.
 *
 * ## Reading the types
 *
 * `Generated<T>` marks a column the database fills in — do not pass it on
 * insert. `numeric` maps to `string`, not `number`: `NUMERIC(38, 9)` does not
 * fit in a double, and silently rounding a money column is exactly the failure
 * D24 and rule #3 exist to prevent. Convert deliberately, at the edge.
 */

import type { ColumnType, Generated } from 'kysely';

/** A timestamptz: read as Date, written as Date or an ISO string. */
type Timestamp = ColumnType<Date, Date | string, Date | string>;
/** A date column. Same treatment; the driver returns a string for `date`. */
type DateColumn = ColumnType<string, Date | string, Date | string>;
/** `NUMERIC` arrives as a string on purpose. See the note above. */
type Numeric = ColumnType<string, string | number, string | number>;
type Json = ColumnType<unknown, string, string>;

/**
 * A column with a database default, spelled out rather than wrapped.
 *
 * `Generated<Timestamp>` does not do this: `Generated` only widens a *bare*
 * type, so wrapping an alias that is already a `ColumnType` leaves the insert
 * side as the whole `ColumnType` and every insert needs a cast. Round 9 hit
 * exactly that and cast its way past it, which is how a type mirror stops
 * being worth having.
 */
type DefaultedTimestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type DefaultedJson = ColumnType<unknown, string | undefined, string>;

export interface TenantTable {
  tenant_id: Generated<string>;
  code: string;
  name: string;
  created_at: DefaultedTimestamp;
}

export interface EntityTable {
  entity_id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  entity_type: string;
  valid_from: DateColumn;
  valid_to: DateColumn | null;
  created_at: DefaultedTimestamp;
}

export interface HierarchyVersionTable {
  hv_id: Generated<string>;
  tenant_id: string;
  code: string;
  status: string;
  valid_from: DateColumn;
  valid_to: DateColumn | null;
  created_at: DefaultedTimestamp;
}

export interface EntityEdgeTable {
  hv_id: string;
  child_entity_id: string;
  parent_entity_id: string;
  tenant_id: string;
  ownership_pct: Numeric;
  method: string;
}

export interface AppUserTable {
  user_id: Generated<string>;
  tenant_id: string;
  external_subject: string;
  entity_id: string;
  role_code: string;
  is_active: Generated<boolean>;
  display_name: string | null;
}

export interface PeriodTable {
  period_id: Generated<string>;
  tenant_id: string;
  grain: string;
  code: string;
  start_date: DateColumn;
  end_date: DateColumn;
  fiscal_year: number;
  parent_period_id: string | null;
  is_closed: Generated<boolean>;
}

export interface WorkingCalendarTable {
  tenant_id: string;
  cal_date: DateColumn;
  is_working_day: boolean;
  day_type: string;
  office_open: string | null;
  office_close: string | null;
}

export interface IndicatorTable {
  indicator_id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  parent_id: string | null;
  agg_method: string;
  input_mode: string;
  value_type: string;
  unit: string | null;
  sign_convention: Generated<string>;
  dimension_id: string | null;
}

export interface IndicatorComponentTable {
  tenant_id: string;
  indicator_id: string;
  component_key: string;
  name: string;
}

export interface ScenarioTable {
  scenario_id: Generated<string>;
  tenant_id: string;
  code: string;
  kind: string;
  version_no: Generated<number>;
}

export interface DimTupleTable {
  tuple_id: Generated<string>;
  tenant_id: string;
  signature: string;
  arity: number;
}

export interface DimTupleMemberTable {
  tuple_id: string;
  dimension_id: string;
  member_id: string;
  tenant_id: string;
}

export interface DimensionMemberTable {
  member_id: Generated<string>;
  dimension_id: string;
  tenant_id: string;
  code: string;
  name: string;
  parent_member_id: string | null;
  valid_from: DateColumn;
  valid_to: DateColumn | null;
}

export interface RecordTable {
  record_id: Generated<string>;
  tenant_id: string;
  collection_id: string;
  entity_id: string;
  period_id: string;
  dim_tuple_id: string;
  ingest_batch_id: string | null;
  created_by: string;
  created_at: DefaultedTimestamp;
  business_key: string | null;
}

export interface RecordValueTable {
  record_id: string;
  field_id: string;
  tenant_id: string;
  value_num: Numeric | null;
  value_text: string | null;
  value_date: DateColumn | null;
  value_member: string | null;
  currency_code: string | null;
}

export interface CurrencyTable {
  tenant_id: string;
  code: string;
  minor_unit: number;
  name: string;
}

export interface FxRateTable {
  tenant_id: string;
  from_ccy: string;
  to_ccy: string;
  period_id: string;
  rate_scenario: string;
  rate: Numeric;
  source: string;
}

export interface TemplateTable {
  template_id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
}

export interface TemplateVersionTable {
  tv_id: Generated<string>;
  template_id: string;
  tenant_id: string;
  version_no: number;
  status: string;
  workbook_file_id: string | null;
  authored_document_file_id: string | null;
  published_at: Timestamp | null;
  published_by: string | null;
}

export interface TemplateVersionIssuanceScopeTable {
  tv_id: string;
  tenant_id: string;
  entity_id: string;
  period_id: string;
}

/**
 * D50 — `source_type` and `component_key` are both NULL, meaning "the whole
 * cell", or both set, meaning one component. The database enforces the pair;
 * the types cannot, so read `packages/db/ERD.md` §L3 before writing one.
 */
export interface CellBindingTable {
  binding_id: Generated<string>;
  tv_id: string;
  tenant_id: string;
  sheet_name: string;
  cell_ref: string;
  direction: string;
  indicator_id: string;
  dim_tuple_id: string;
  period_offset: Generated<number>;
  period_grain: string | null;
  entity_scope: Generated<string>;
  input_mode: string;
  component_key: string | null;
  source_type: string | null;
  /** D24 — NULL keeps the binding currency-agnostic; a value selects native currency. */
  currency_code: string | null;
  /** D52 — the template's standing explanation. Only on an ADJUSTMENT binding. */
  adjustment_reason: string | null;
}

export interface PlatformCallTable {
  call_id: Generated<string>;
  tv_id: string;
  tenant_id: string;
  sheet_name: string;
  cell_ref: string;
  fn_name: string;
  args_json: Json;
  call_key: string;
}

export interface TemplateIssueTable {
  issue_id: Generated<string>;
  tv_id: string;
  tenant_id: string;
  severity: string;
  code: string;
  sheet_name: string | null;
  cell_ref: string | null;
  message_key: string;
  params: DefaultedJson;
  detected_at: DefaultedTimestamp;
}

export interface SubmissionTable {
  submission_id: Generated<string>;
  tenant_id: string;
  tv_id: string;
  entity_id: string;
  period_id: string;
  scenario_id: string;
  state: string;
  locked_by: string | null;
  lock_expires_at: Timestamp | null;
  due_at: Timestamp | null;
  submitted_at: Timestamp | null;
  snapshot_id: string | null;
  created_at: DefaultedTimestamp;
  kind: Generated<string>;
  version_no: Generated<number>;
  supersedes_id: string | null;
  is_current: Generated<boolean>;
  hv_id: string | null;
}

export interface SubmissionCellValueTable {
  submission_id: string;
  sheet_name: string;
  cell_ref: string;
  tenant_id: string;
  raw_value: string | null;
  value_type: string;
  updated_by: string;
  updated_at: DefaultedTimestamp;
  /** D52 — the unit's own words for an adjustment they changed. */
  reason: string | null;
}

export interface DerivationSnapshotTable {
  snapshot_id: Generated<string>;
  tenant_id: string;
  submission_id: string;
  tv_id: string;
  fact_watermark: Timestamp;
  eval_context: Json;
  fx_rate_scenario: Generated<string>;
  calendar_version: Generated<string>;
  created_at: DefaultedTimestamp;
}

/**
 * Rule #1 — INSERT only. `UPDATE` and `DELETE` are revoked from the
 * application role and asserted under `SET ROLE` in the schema tests, so a
 * query builder that offers `.updateTable('fact_value')` still cannot succeed.
 * Do not write one anyway; the type system is not the guard here, the database
 * is.
 */
export interface FactValueTable {
  fact_id: Generated<string>;
  tenant_id: string;
  entity_id: string;
  period_id: string;
  indicator_id: string;
  scenario_id: string;
  dim_tuple_id: string;
  fiscal_year: number;
  source_type: string;
  component_key: Generated<string>;
  value_num: Numeric;
  currency_code: string;
  valid_from: DefaultedTimestamp;
  is_void: Generated<boolean>;
  created_by: string;
  submission_id: string | null;
  snapshot_id: string | null;
  reason: string | null;
}

/** View — the newest row per `(coordinate, source_type, component_key, currency)`. */
export interface FactCurrentView {
  fact_id: string | null;
  tenant_id: string | null;
  entity_id: string | null;
  period_id: string | null;
  indicator_id: string | null;
  scenario_id: string | null;
  dim_tuple_id: string | null;
  fiscal_year: number | null;
  source_type: string | null;
  component_key: string | null;
  value_num: Numeric | null;
  currency_code: string | null;
  valid_from: Timestamp | null;
  is_void: boolean | null;
  created_by: string | null;
  submission_id: string | null;
  snapshot_id: string | null;
  reason: string | null;
}

/**
 * View — the value of a cell: the sum of its live components (D5), grouped by
 * currency because nothing is ever converted on write (D24). More than one row
 * for a coordinate means more than one currency, and the binding layer refuses
 * to guess rather than converting silently.
 */
export interface FactCellView {
  tenant_id: string | null;
  entity_id: string | null;
  period_id: string | null;
  indicator_id: string | null;
  scenario_id: string | null;
  dim_tuple_id: string | null;
  currency_code: string | null;
  value_num: Numeric | null;
  component_count: string | null;
}

export interface ApprovalTable {
  approval_id: Generated<string>;
  submission_id: string;
  tenant_id: string;
  step_no: number;
  actor: string;
  decision: string;
  comment: string | null;
  signature_ref: string | null;
  at: DefaultedTimestamp;
  /** D46 — the director may delegate, and the delegation is recorded, not hidden. */
  on_behalf_of: string | null;
  /** D7-GAP — sha256 over every cell the approved workbook rendered. */
  rendered_hash: string | null;
  rendered_cell_count: number | null;
}

export interface SubmissionEventTable {
  event_id: Generated<string>;
  submission_id: string;
  tenant_id: string;
  from_state: string | null;
  to_state: string;
  actor: string;
  comment: string | null;
  failure_code: string | null;
  at: DefaultedTimestamp;
}

/**
 * D13 — INSERT only, and the three hash columns are **computed by a trigger**.
 * They are typed as defaulted for that reason: whatever an application passes
 * is overwritten. An application that computes its own hashes can be made to
 * compute convenient ones, which is the whole point of doing it in the
 * database. `bigserial` reads back as a string; do not parse it into a number.
 */
export interface AuditLogTable {
  seq: Generated<string>;
  tenant_id: string;
  at: DefaultedTimestamp;
  actor: string;
  action: string;
  object_type: string;
  object_id: string;
  payload: DefaultedJson;
  payload_hash: Generated<string>;
  prev_hash: Generated<string>;
  entry_hash: Generated<string>;
}

export interface Database {
  tenant: TenantTable;
  entity: EntityTable;
  hierarchy_version: HierarchyVersionTable;
  entity_edge: EntityEdgeTable;
  app_user: AppUserTable;
  period: PeriodTable;
  working_calendar: WorkingCalendarTable;
  indicator: IndicatorTable;
  indicator_component: IndicatorComponentTable;
  scenario: ScenarioTable;
  dim_tuple: DimTupleTable;
  dim_tuple_member: DimTupleMemberTable;
  dimension_member: DimensionMemberTable;
  record: RecordTable;
  record_value: RecordValueTable;
  currency: CurrencyTable;
  fx_rate: FxRateTable;
  template: TemplateTable;
  template_version: TemplateVersionTable;
  template_version_issuance_scope: TemplateVersionIssuanceScopeTable;
  cell_binding: CellBindingTable;
  platform_call: PlatformCallTable;
  template_issue: TemplateIssueTable;
  submission: SubmissionTable;
  submission_cell_value: SubmissionCellValueTable;
  derivation_snapshot: DerivationSnapshotTable;
  fact_value: FactValueTable;
  approval: ApprovalTable;
  submission_event: SubmissionEventTable;
  audit_log: AuditLogTable;
  fact_current: FactCurrentView;
  fact_cell: FactCellView;
}

/** Names of everything declared above, for the drift test to iterate. */
export const DECLARED_RELATIONS = [
  'tenant', 'entity', 'hierarchy_version', 'entity_edge', 'app_user', 'period', 'working_calendar', 'indicator', 'indicator_component', 'scenario', 'dim_tuple', 'currency', 'fx_rate',
  'template', 'template_version', 'template_version_issuance_scope', 'cell_binding', 'platform_call', 'template_issue',
  'dim_tuple_member', 'dimension_member', 'record', 'record_value',
  'submission', 'submission_cell_value', 'derivation_snapshot', 'fact_value',
  'approval', 'submission_event', 'audit_log',
  'fact_current', 'fact_cell',
] as const satisfies readonly (keyof Database)[];
