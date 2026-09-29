import type {
  CellAddr,
  CellValue,
  CellValueMap,
  PlatformDataset,
  PlatformFunctionName,
  WorkbookDef,
} from '@tide/calc-engine';
import type {
  EvalContext,
  PeriodGrain,
  PublishBindingBand,
  SubmissionState,
  TemplateIssue,
  TemplateIssueSeverity,
} from '@tide/shared';

export type BindingDirection = 'READ' | 'WRITE';
export type BindingEntityScope = 'SELF' | 'PARENT' | 'CHILDREN' | 'SUBTREE';
export type BindingInputMode =
  | 'INPUT_ONLY'
  | 'DERIVED_ONLY'
  | 'DERIVED_PLUS_ADJUSTMENT'
  | 'CALCULATED';
export type IndicatorAggMethod = 'SUM' | 'AVG' | 'FIRST' | 'LAST' | 'WEIGHTED' | 'NONE';
export type BindingSourceType = 'INPUT' | 'DERIVED' | 'ADJUSTMENT' | 'ROLLUP';

export interface BindingDeclaration {
  readonly bindingId?: string;
  readonly sheetName: string;
  readonly cellRef: string;
  readonly direction: BindingDirection;
  readonly indicatorId: string;
  readonly dimTupleId: string;
  readonly periodOffset?: number;
  readonly periodGrain?: PeriodGrain;
  readonly entityScope?: BindingEntityScope;
  readonly inputMode: BindingInputMode;
  readonly sourceType: BindingSourceType | null;
  readonly componentKey: string | null;
  /** D24 — NULL means the cell accepts the resolver's multi-currency guard. */
  readonly currencyCode?: string | null;
  /** D52 - the template's standing explanation for an adjustment. */
  readonly adjustmentReason?: string | null;
}

/** Author metadata may travel with the workbook, but is never the data source. */
export interface PublishWorkbookDocument {
  readonly def?: WorkbookDef;
  readonly sheets?: WorkbookDef['sheets'];
  readonly bindings?: readonly BindingDeclaration[];
  readonly bands?: readonly PublishBindingBand[];
  readonly [key: string]: unknown;
}

export interface PublishInput {
  readonly tvId: string;
  readonly workbook: WorkbookDef | PublishWorkbookDocument | string;
  readonly bindings?: readonly BindingDeclaration[];
  readonly publishedBy: string;
  readonly workbookFileId?: string;
  /** Test/demo bootstrap may supply a stable id; real authors omit it. */
  readonly authoredDocumentFileId?: string;
  readonly publishedAt?: Date;
  /** M5b only: copy the approved objective-register workflow into this draft. */
  readonly workflowRouteSourceTvId?: string;
  /** M5b/D73 only: persist the entity and quarter this published version owns. */
  readonly issuanceScope?: {
    readonly entityId: string;
    readonly periodId: string;
  };
}

export interface MaterialiseInput {
  readonly tvId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly watermark: Date;
  readonly evalContext: EvalContext;
  /** Set only for a consolidated submission; CHILDREN then uses its pins. */
  readonly consolidatedSubmissionId?: string;
  /** GET detail can supply the already-fetched overlay and keep the budget at five queries. */
  readonly submissionOverlay?: SubmissionOverlay;
}

export interface AdjustmentMaterialisation {
  readonly bindingId: string;
  readonly sheetName: string;
  readonly cellRef: string;
  readonly originalValue: number | null;
  readonly draftValue: number | null;
  readonly draftReason: string | null;
  readonly priorFactReason: string | null;
  readonly hasPriorFact: boolean;
}

export interface MaterialisedWorkbook {
  readonly def: WorkbookDef;
  readonly bindings: readonly BindingRecord[];
  /** Indicator codes resolved during the same materialisation query. */
  readonly indicatorCodeById: ReadonlyMap<string, string>;
  readonly inputs: CellValueMap;
  readonly platformData: PlatformDataset;
  readonly editable: readonly CellAddr[];
  readonly issues: readonly TemplateIssue[];
  /** Native currency provenance for values resolved from the fact store. */
  readonly currencyByCell: ReadonlyMap<string, string>;
  /** Owned fact coordinates resolved with the same period rule as reads. */
  readonly periodByBinding: ReadonlyMap<string, { readonly periodId: string; readonly fiscalYear: number }>;
  /** D52 - the values and reasons needed by both submit and approve. */
  readonly adjustments: readonly AdjustmentMaterialisation[];
  /**
   * The reason on the adjustment component that is already stored, **with the
   * value it was written for**.
   *
   * The value is not decoration: a reason carried onto a *different* number is
   * an explanation that no longer explains anything. The unit's own reason is
   * tracked separately in `adjustments`; commit compares both values before
   * signing.
   */
  readonly reasonByCell: ReadonlyMap<string, { readonly reason: string; readonly valueNum: string }>;
}

export interface TemplateVersionRecord {
  readonly tvId: string;
  readonly templateId: string;
  readonly tenantId: string;
  readonly versionNo: number;
  readonly status: 'DRAFT' | 'PUBLISHED' | 'RETIRED';
  readonly workbookFileId: string | null;
  readonly authoredDocumentFileId: string | null;
}

export type CreateTemplateVersionResult =
  | { readonly kind: 'CREATED'; readonly version: TemplateVersionRecord }
  | { readonly kind: 'TEMPLATE_NOT_FOUND' }
  | { readonly kind: 'DRAFT_EXISTS'; readonly draftTvId: string }
  | { readonly kind: 'VERSION_CONFLICT'; readonly versionNo: number };

export interface IndicatorRecord {
  readonly indicatorId: string;
  readonly code: string;
  readonly parentId: string | null;
  readonly aggMethod: IndicatorAggMethod;
  readonly inputMode: BindingInputMode;
  readonly valueType: 'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT' | 'TEXT' | 'MEMBER';
  readonly unit?: string | null;
  /** Set only for a MEMBER indicator — the dimension its vocabulary comes from. */
  readonly dimensionId: string | null;
}

/** One (dimension, code) coordinate in the member vocabulary. */
export interface MemberValueRef {
  readonly dimensionId: string;
  readonly code: string;
}

export interface IndicatorComponentRecord {
  readonly tenantId: string;
  readonly indicatorId: string;
  readonly componentKey: string;
  readonly name: string;
}

export interface BindingRecord extends Omit<BindingDeclaration, 'periodGrain'> {
  readonly bindingId: string;
  readonly tenantId: string;
  readonly tvId: string;
  /** Resolved from the existing binding query for server-side controls. */
  readonly indicatorCode?: string;
  readonly periodOffset: number;
  readonly periodGrain: PeriodGrain | null;
  readonly entityScope: BindingEntityScope;
  readonly valueType: 'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT' | 'TEXT' | 'MEMBER';
  /** D24 — the currency explicitly named by this binding, if any. */
  readonly currencyCode?: string | null;
  /** Indicator unit remains a display/default hint, not fact identity. */
  readonly indicatorUnit?: string | null;
  /** D52 - the template's standing explanation, when one exists. */
  readonly adjustmentReason?: string | null;
}

/**
 * The value types that have a home in fact_value, whose value_num is
 * NUMERIC(38,9) NOT NULL. Everything else is a qualitative cell: typed by a
 * person, frozen by the 0027 trigger, covered by 0025's render hash, and never
 * a fact.
 */
export const NUMERIC_VALUE_TYPES: ReadonlySet<BindingRecord['valueType']> =
  new Set(['MONEY', 'RATIO', 'QUANTITY', 'COUNT']);

export interface PlatformCallRecord {
  readonly callId: string;
  readonly tvId: string;
  readonly tenantId: string;
  readonly sheetName: string;
  readonly cellRef: string;
  readonly fnName: string;
  readonly args: readonly unknown[];
  readonly callKey: string;
}

export interface FactBindingValue {
  readonly bindingId: string;
  readonly currencyCode: string;
  readonly valueNum: string;
  readonly reason?: string | null;
  /** A coarser fact is explicit #N/A, never a silently repeated value. */
  readonly errorCode?: '#N/A' | 'AGG_METHOD_UNSUPPORTED';
  readonly errorDetail?: string | null;
}

export interface BindingPeriodResolution {
  readonly bindingId: string;
  readonly periodId: string | null;
  readonly fiscalYear: number | null;
}

export interface BindingResolution {
  readonly facts: readonly FactBindingValue[];
  readonly periods: readonly BindingPeriodResolution[];
}

export interface SubmissionOverlay {
  readonly state: SubmissionState;
  readonly cells: readonly {
    readonly sheetName: string;
    readonly cellRef: string;
    readonly rawValue: string | null;
    readonly valueType: 'NUMBER' | 'TEXT' | 'BOOLEAN' | 'DATE' | 'EMPTY';
    readonly reason?: string | null;
  }[];
}

export interface PlatformResolutionRequest {
  readonly call: PlatformCallRecord;
  readonly args: readonly (string | number | boolean)[];
  readonly binding: BindingRecord | undefined;
}

export interface PlatformResolution {
  readonly callKey: string;
  readonly value: CellValue;
}

export interface BindingRepository {
  withTransaction<T>(callback: (repository: BindingRepository) => Promise<T>): Promise<T>;

  getTemplateVersion(tvId: string): Promise<TemplateVersionRecord | undefined>;
  createTemplateVersion(input: {
    readonly templateId: string;
    readonly tenantId: string;
    /** Omit to allocate the next version under the template lock. */
    readonly versionNo?: number;
    readonly authoredDocumentFileId?: string | null;
  }): Promise<CreateTemplateVersionResult>;
  getIndicators(tenantId: string, indicatorIds: readonly string[]): Promise<readonly IndicatorRecord[]>;
  getIndicatorComponents(
    tenantId: string,
    indicatorIds: readonly string[],
  ): Promise<readonly IndicatorComponentRecord[]>;
  /**
   * Of the given (dimension, code) coordinates, the ones the tenant's member
   * vocabulary actually declares. One batched query — the objective form has up
   * to 73 rows x 3 months of status cells, and a query per cell is 219 round
   * trips per submit.
   */
  findKnownMemberValues(
    tenantId: string,
    refs: readonly MemberValueRef[],
  ): Promise<readonly MemberValueRef[]>;
  /**
   * Every code the tenant's vocabulary declares for these dimensions, in
   * catalogue order. One batched query — a form may hold several MEMBER
   * indicators and a query per dimension is a round trip per column.
   */
  listDimensionMembers(
    tenantId: string,
    dimensionIds: readonly string[],
  ): Promise<readonly MemberValueRef[]>;
  getBindings(tvId: string, tenantId: string): Promise<readonly BindingRecord[]>;
  getPlatformCalls(tvId: string, tenantId: string): Promise<readonly PlatformCallRecord[]>;
  getSubmissionOverlay(input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
    readonly scenarioId: string;
  }): Promise<SubmissionOverlay>;
  /**
   * The overlay of one named submission, rather than of whichever version of
   * its slot is current. D7-GAP — verifying an approved render must read the
   * cells of the submission that was approved, and a revision makes those two
   * different submissions.
   */
  getSubmissionOverlayById(submissionId: string): Promise<SubmissionOverlay>;
  resolveFacts(input: {
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
    readonly bindings: readonly BindingRecord[];
    readonly scenarioId: string;
    readonly watermark: Date;
    /** When set, CHILDREN is resolved from this consolidation's pins. */
    readonly consolidatedSubmissionId?: string;
  }): Promise<readonly FactBindingValue[]>;
  /** Facts and period coordinates resolved in the same database statement. */
  resolveBindings(input: {
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
    readonly bindings: readonly BindingRecord[];
    readonly scenarioId: string;
    readonly watermark: Date;
    readonly consolidatedSubmissionId?: string;
  }): Promise<BindingResolution>;
  resolvePlatformFamily(
    family: PlatformFunctionName,
    requests: readonly PlatformResolutionRequest[],
    input: MaterialiseInput & { readonly tenantId: string },
  ): Promise<readonly PlatformResolution[]>;

  clearPublishedRows(tvId: string, tenantId: string): Promise<void>;
  insertIndicatorComponents(components: readonly IndicatorComponentRecord[]): Promise<void>;
  insertBindings(bindings: readonly BindingRecord[]): Promise<void>;
  insertPlatformCalls(calls: readonly PlatformCallRecord[]): Promise<void>;
  insertIssues(issues: readonly PersistedTemplateIssue[]): Promise<void>;
  /** Optional narrow route copy used by objective-result generation. */
  copyWorkflowRoute?(input: {
    readonly sourceTvId: string;
    readonly targetTvId: string;
    readonly tenantId: string;
  }): Promise<void>;
  /** Ensures the target keeps its own route, inherits its nearest predecessor, or gets the default. */
  ensureWorkflowRoute?(input: {
    readonly targetTvId: string;
    readonly tenantId: string;
  }): Promise<void>;
  /** Optional narrow issuance scope write used by objective-result generation. */
  insertIssuanceScope?(input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly entityId: string;
    readonly periodId: string;
  }): Promise<void>;
  publishTemplateVersion(input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly workbookFileId: string;
    readonly authoredDocumentFileId: string;
    readonly publishedBy: string;
    readonly publishedAt: Date;
  }): Promise<void>;
  insertAuditLog(input: {
    readonly at: Date;
    readonly actor: string;
    readonly action: string;
    readonly objectType: string;
    readonly objectId: string;
    readonly payload: Readonly<Record<string, unknown>>;
  }): Promise<void>;
}

export interface PersistedTemplateIssue extends TemplateIssue {
  readonly issueId: string;
  readonly tvId: string;
  readonly tenantId: string;
  readonly severity: TemplateIssueSeverity;
}

export interface WorkbookFileStore {
  readJson(fileId: string): Promise<unknown>;
  writeJson(workbook: unknown, preferredFileId?: string): Promise<string>;
}
