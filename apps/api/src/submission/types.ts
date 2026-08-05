import type { BindingRepository } from '../binding/types';
import type { SubmissionState } from '@tide/shared';

export interface SubmissionActor {
  readonly userId: string;
  readonly entityId: string;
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

export interface SubmissionTransactionRepository {
  readonly bindingRepository: BindingRepository;

  getSubmission(submissionId: string): Promise<SubmissionRecord | undefined>;
  compareAndSetState(input: {
    readonly submissionId: string;
    readonly from: SubmissionState;
    readonly to: SubmissionState;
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
  }): Promise<void>;
  insertFacts(facts: readonly FactWrite[]): Promise<void>;
  insertApproval(input: {
    readonly submissionId: string;
    readonly actor: string;
    readonly comment: string | null;
  }): Promise<void>;
  insertApprovalAudit(input: {
    readonly submissionId: string;
    readonly actor: string;
    readonly snapshotId: string;
    readonly factCount: number;
  }): Promise<void>;
}

export interface SubmissionRepository {
  withTransaction<T>(
    callback: (repository: SubmissionTransactionRepository) => Promise<T>,
  ): Promise<T>;
}
