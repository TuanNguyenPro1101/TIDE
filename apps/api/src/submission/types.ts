import type { BindingRepository } from '../binding/types';
import type {
  CellHistoryRequest,
  CellHistoryResponse,
  ConsolidationReadiness,
  ListSubmissionsRequest,
  SubmissionCellValueType,
  SubmissionFailureCode,
  SubmissionKind,
  SubmissionState,
} from '@tide/shared';
import type { SubmissionOverlay } from '../binding/types';

export interface SubmissionActor {
  readonly userId: string;
  readonly entityId: string;
}

export interface SubmissionSummaryRecord {
  readonly submissionId: string;
  readonly tenantId: string;
  readonly tvId: string;
  readonly templateCode: string;
  readonly templateName: string;
  readonly entityId: string;
  readonly entityCode: string;
  readonly entityName: string;
  readonly periodId: string;
  readonly periodCode: string;
  readonly scenarioId: string;
  readonly kind: SubmissionKind;
  readonly state: SubmissionState;
  readonly versionNo: number;
  readonly supersedesId: string | null;
  readonly isCurrent: boolean;
  readonly dueAt: Date | null;
  readonly submittedAt: Date | null;
  readonly createdAt: Date;
}

export interface SubmissionCellRecord {
  readonly sheetName: string;
  readonly cellRef: string;
  readonly rawValue: string | null;
  readonly valueType: SubmissionCellValueType;
  readonly updatedBy: string;
  readonly updatedAt: Date;
}

export interface SubmissionEventRecord {
  readonly eventId: string;
  readonly submissionId: string;
  readonly fromState: SubmissionState | null;
  readonly toState: SubmissionState;
  readonly actor: string;
  readonly actorName: string | null;
  readonly comment: string | null;
  readonly failureCode: SubmissionFailureCode | null;
  readonly at: Date;
}

export interface SubmissionEventIdentity {
  readonly tenantId: string;
  readonly event: SubmissionEventRecord;
}

export interface SubmissionSubmitJob {
  readonly tenantId: string;
  readonly submissionId: string;
  readonly actor: SubmissionActor;
  readonly comment: string | null;
  readonly idempotencyKey: string;
}

export interface SubmissionSubmitRecovery {
  readonly tenantId: string;
  readonly submissionId: string;
  readonly actor: SubmissionActor;
}

export interface SubmissionProcessingRecord {
  readonly submissionId: string;
  readonly actor: SubmissionActor | null;
  /** Time of the latest DRAFT -> PROCESSING event, used to protect the queue handoff window. */
  readonly processingAt: Date | null;
}

export interface SubmissionApprovalRecord {
  readonly approvalId: string;
  readonly submissionId: string;
  readonly actor: string;
  /** app_user.display_name, or null when the tenant has not filled one in. */
  readonly actorName: string | null;
  readonly decision: 'APPROVED' | 'RETURNED';
  readonly comment: string | null;
  readonly onBehalfOf: string | null;
  readonly at: Date;
}

export interface WorkflowRouteRecord {
  readonly stepNo: number;
  readonly roleCode: string;
  readonly slaHours: number;
  readonly isFinal: boolean;
}

export interface ConsolidationIncludedRecord {
  readonly childSubmissionId: string;
  readonly entityId: string;
  readonly entityCode: string;
  readonly versionNo: number;
  readonly state: SubmissionState;
  readonly isCurrent: boolean;
  readonly stale: boolean;
}

export interface ConsolidationMissingRecord {
  readonly entityId: string;
  readonly entityCode: string;
  readonly currentSubmissionId: string | null;
  readonly currentState: SubmissionState | null;
  readonly currentVersionNo: number | null;
}

export interface ConsolidationStateRecord {
  readonly submissionId: string;
  readonly entityId: string;
  readonly hierarchyVersionId: string;
  readonly state: SubmissionState;
  readonly canRefresh: boolean;
  readonly stale: boolean;
  readonly readiness: ConsolidationReadiness;
  readonly eligibleCount: number;
  readonly approvedCount: number;
  readonly pinnedCount: number;
  readonly included: readonly ConsolidationIncludedRecord[];
  readonly missing: readonly ConsolidationMissingRecord[];
}

export interface SubmissionDetailRecord {
  readonly summary: SubmissionSummaryRecord;
  readonly fiscalYear: number;
  readonly snapshot: DerivationSnapshotRecord | null;
  readonly latestEvent: SubmissionEventRecord | null;
  /** Approval is separate from the workflow event and is the provenance source for exports. */
  readonly latestApproval: SubmissionApprovalRecord | null;
  readonly consolidation: ConsolidationStateRecord | null;
  readonly cells: readonly SubmissionCellRecord[];
  readonly overlay: SubmissionOverlay;
}

export interface SubmissionListResult {
  readonly items: readonly SubmissionSummaryRecord[];
  readonly total: number;
}

export interface DraftCellPatchInput {
  readonly sheetName: string;
  readonly cellRef: string;
  readonly rawValue: string | null;
  readonly valueType: SubmissionCellValueType;
  readonly reason: string | null;
}

export interface SubmissionReadRepository {
  listSubmissions(input: ListSubmissionsRequest): Promise<SubmissionListResult>;
  getSubmissionSummary(submissionId: string): Promise<SubmissionSummaryRecord | undefined>;
  getSubmissionDetail(submissionId: string): Promise<SubmissionDetailRecord | undefined>;
  getSubmissionEvents(submissionId: string): Promise<readonly SubmissionEventRecord[]>;
  findPendingProcessing(): Promise<readonly SubmissionProcessingRecord[]>;
  getCellHistory(input: CellHistoryRequest & {
    readonly submission: SubmissionSummaryRecord;
  }): Promise<CellHistoryResponse>;
  getConsolidationState(submissionId: string): Promise<ConsolidationStateRecord | null>;
  listApprovedRenders(): Promise<readonly ApprovedRenderRecord[]>;
}

/**
 * An approved submission and the fingerprint of what it rendered when it was
 * approved. D7-GAP — the input to drift verification.
 */
export interface ApprovedRenderRecord {
  readonly submissionId: string;
  readonly tvId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly kind: SubmissionKind;
  readonly versionNo: number;
  readonly snapshot: DerivationSnapshotRecord;
  /**
   * `null` for an approval written before this column existed, or by any path
   * other than the product's own approve. Those are unverifiable, which is a
   * different answer from verified-clean and is reported as such.
   */
  readonly renderedHash: string | null;
  readonly renderedCellCount: number | null;
}

export interface DerivationSnapshotRecord {
  readonly snapshotId: string;
  readonly factWatermark: Date;
  readonly evalContext: { readonly today: string };
}

export interface SubmissionRecord {
  readonly submissionId: string;
  readonly tenantId: string;
  readonly tvId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly scenarioId: string;
  readonly fiscalYear: number;
  readonly state: SubmissionState;
  readonly kind: SubmissionKind;
  readonly versionNo: number;
  readonly supersedesId: string | null;
  readonly isCurrent: boolean;
  readonly dueAt: Date | null;
  readonly submittedAt: Date | null;
  readonly createdAt: Date;
  readonly snapshot: DerivationSnapshotRecord | null;
}

export interface FactWrite {
  readonly factId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly indicatorId: string;
  readonly scenarioId: string;
  readonly dimTupleId: string;
  readonly fiscalYear: number;
  readonly sourceType: 'INPUT' | 'ADJUSTMENT' | 'DERIVED';
  readonly componentKey: string;
  readonly valueNum: string;
  readonly currencyCode: string;
  readonly createdBy: string;
  readonly submissionId: string;
  readonly snapshotId: string;
  readonly reason: string | null;
}

export interface ObjectiveTupleSpec {
  readonly pairs: readonly {
    readonly dimensionId: string;
    readonly memberId: string;
  }[];
}

export interface InternedObjectiveTuple {
  readonly tupleId: string;
  readonly signature: string;
  readonly arity: number;
  readonly pairs: readonly {
    readonly dimensionId: string;
    readonly memberId: string;
  }[];
}

export interface ObjectiveRegisterProjectionRow {
  readonly objectiveCode: string;
  readonly ownerDepartment: string;
  readonly level1: string;
  readonly level2: string;
  readonly level3: string;
  readonly tctObjectiveLink: string | null;
  readonly measure: string;
  readonly detail: string;
  readonly targetText: string;
}

export interface ObjectiveRegisterProjectionInput {
  readonly submission: SubmissionRecord;
  readonly actor: string;
  readonly rows: readonly ObjectiveRegisterProjectionRow[];
}

export interface SubmissionTransactionRepository {
  readonly bindingRepository: BindingRepository;

  getSubmission(submissionId: string): Promise<SubmissionRecord | undefined>;
  createApprovedSubmissionVersion(input: {
    readonly submissionId: string;
    readonly actor: SubmissionActor;
    readonly comment: string;
  }): Promise<{
    readonly submissionId: string;
    readonly event: SubmissionEventRecord;
  }>;
  getSubmissionEventById(eventId: string): Promise<SubmissionEventIdentity | undefined>;
  getWorkflowRoute(tvId: string, stepNo: number): Promise<WorkflowRouteRecord | undefined>;
  compareAndSetState(input: {
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
    readonly lockTimeoutMs?: number;
  }): Promise<boolean>;
  createSnapshot(input: {
    readonly submissionId: string;
    readonly tvId: string;
  }): Promise<DerivationSnapshotRecord>;
  pointSubmissionAtSnapshot(submissionId: string, snapshotId: string): Promise<void>;
  insertSubmissionEvent(input: {
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
    readonly actor: string;
    readonly comment: string | null;
    readonly failureCode?: SubmissionFailureCode | null;
  }): Promise<SubmissionEventRecord>;
  insertIdempotentSubmissionEvent(input: {
    readonly eventId: string;
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
    readonly actor: string;
    readonly comment: string | null;
    readonly failureCode?: SubmissionFailureCode | null;
  }): Promise<SubmissionEventRecord | undefined>;
  insertFacts(facts: readonly FactWrite[]): Promise<void>;
  internObjectiveTuples(input: readonly ObjectiveTupleSpec[]): Promise<readonly InternedObjectiveTuple[]>;
  projectObjectiveRegister(input: ObjectiveRegisterProjectionInput): Promise<void>;
  insertApproval(input: {
    readonly submissionId: string;
    readonly stepNo: number;
    readonly actor: string;
    readonly comment: string | null;
    readonly onBehalfOf: string | null;
    readonly signatureRef: string | null;
    /**
     * D7-GAP — the fingerprint of what this approval rendered. Absent for a
     * non-final step, which approves without rendering anything.
     */
    readonly rendered?: { readonly hash: string; readonly cellCount: number };
  }): Promise<void>;
  insertApprovalAudit(input: {
    readonly submissionId: string;
    readonly actor: string;
    readonly snapshotId: string;
    readonly factCount: number;
  }): Promise<void>;

  patchDraftCells(input: {
    readonly submissionId: string;
    readonly actor: SubmissionActor;
    readonly cells: readonly DraftCellPatchInput[];
  }): Promise<readonly SubmissionCellRecord[]>;
  refreshConsolidationInputs(input: {
    readonly submissionId: string;
    readonly actor: SubmissionActor;
  }): Promise<void>;
  /** Re-evaluate and lock the parent plus its exact current direct children. */
  getConsolidationReadiness(submissionId: string): Promise<ConsolidationStateRecord | null>;
}

export interface SubmissionRepository {
  withTransaction<T>(
    callback: (repository: SubmissionTransactionRepository) => Promise<T>,
  ): Promise<T>;
}

export interface TenantSubmissionRepository extends SubmissionRepository, SubmissionReadRepository {
  readonly bindingRepository: BindingRepository;
}

export interface SubmissionRepositoryFactory {
  forTenant(tenantId: string): TenantSubmissionRepository;
  listTenantIds(): Promise<readonly string[]>;
}
