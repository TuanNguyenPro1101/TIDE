import { randomUUID } from 'node:crypto';

import {
  cellKey,
  parseA1,
  type CellValue,
  type ICalcEngine,
} from '@tide/calc-engine';
import { canTransition, type SubmissionState } from '@tide/shared';

import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import type { BindingRecord, MaterialisedWorkbook } from '../binding/types';
import type {
  FactWrite,
  SubmissionActor,
  SubmissionRecord,
  SubmissionRepository,
} from './types';

export interface CommitResult {
  readonly submissionId: string;
  readonly snapshotId: string;
  readonly factsWritten: number;
}

export class SubmissionCommitError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'UNAUTHORISED'
      | 'ILLEGAL_TRANSITION'
      | 'CONFLICT'
      | 'SNAPSHOT_MISSING'
      | 'MATERIALISE_FAILED'
      | 'VALUE_INVALID'
      | 'CURRENCY_UNRESOLVED'
      | 'ADJUSTMENT_REASON_MISSING'
      | 'ADJUSTMENT_REASON_STALE',
    message: string,
  ) {
    super(message);
    this.name = 'SubmissionCommitError';
  }
}

function actorValue(actor: SubmissionActor): SubmissionActor {
  if (!actor.userId.trim() || !actor.entityId.trim()) {
    throw new SubmissionCommitError('UNAUTHORISED', 'An actor user_id and entity_id are required.');
  }
  return { userId: actor.userId.trim(), entityId: actor.entityId.trim() };
}

function assertActorOwnsSubmission(submission: SubmissionRecord, actor: SubmissionActor): void {
  if (submission.entityId !== actor.entityId) {
    throw new SubmissionCommitError(
      'UNAUTHORISED',
      'The actor entity does not own this submission.',
    );
  }
}

function assertTransition(submission: SubmissionRecord, target: SubmissionState): void {
  if (!canTransition(submission.state, target)) {
    throw new SubmissionCommitError(
      'ILLEGAL_TRANSITION',
      `Cannot move submission from ${submission.state} to ${target}.`,
    );
  }
}

function numericValue(value: CellValue, binding: BindingRecord): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SubmissionCommitError(
      'VALUE_INVALID',
      `Binding ${binding.bindingId} did not recalculate to a finite number.`,
    );
  }
  return String(value);
}

function addressFor(binding: BindingRecord) {
  try {
    return parseA1(`${binding.sheetName}!${binding.cellRef}`);
  } catch {
    throw new SubmissionCommitError(
      'VALUE_INVALID',
      `Binding ${binding.bindingId} has an invalid cell address.`,
    );
  }
}

function currencyFor(
  materialised: MaterialisedWorkbook,
  binding: BindingRecord,
  currencies: ReadonlySet<string>,
): string {
  const address = addressFor(binding);
  const direct = materialised.currencyByCell.get(cellKey(address));
  if (direct) return direct;
  if (currencies.size === 1) return [...currencies][0]!;
  if (binding.currencyCode) return binding.currencyCode;
  throw new SubmissionCommitError(
    'CURRENCY_UNRESOLVED',
    `No native currency can be resolved for binding ${binding.bindingId}.`,
  );
}

function calculatedValue(
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
  binding: BindingRecord,
): string {
  const address = addressFor(binding);
  const key = cellKey(address);
  const value = recalculated.has(key)
    ? recalculated.get(key) ?? null
    : engine.getValue(session, address);
  return numericValue(value, binding);
}

function factsFromCalculation(
  submission: SubmissionRecord,
  actor: SubmissionActor,
  snapshotId: string,
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: Parameters<ICalcEngine['getValue']>[0],
  recalculated: ReadonlyMap<string, CellValue>,
): readonly FactWrite[] {
  const currencies = new Set(materialised.currencyByCell.values());
  if (currencies.size > 1) {
    throw new SubmissionCommitError(
      'CURRENCY_UNRESOLVED',
      'Approval refuses a calculation with more than one native currency.',
    );
  }

  const facts: FactWrite[] = [];
  for (const binding of materialised.bindings) {
    let sourceType: FactWrite['sourceType'] | undefined;
    if (binding.direction === 'WRITE' && binding.sourceType === 'INPUT') {
      sourceType = 'INPUT';
    } else if (binding.direction === 'WRITE' && binding.sourceType === 'ADJUSTMENT') {
      sourceType = 'ADJUSTMENT';
    } else if (binding.direction === 'READ' && binding.sourceType === 'DERIVED') {
      sourceType = 'DERIVED';
    } else {
      continue;
    }

    if (!binding.componentKey) {
      throw new SubmissionCommitError(
        'VALUE_INVALID',
        `Owning binding ${binding.bindingId} has no component key.`,
      );
    }

    const valueNum = calculatedValue(engine, session, recalculated, binding);
    const address = addressFor(binding);
    let reason: string | null = null;
    if (sourceType === 'ADJUSTMENT') {
      const carried = materialised.reasonByCell.get(cellKey(address));
      if (!carried) {
        throw new SubmissionCommitError(
          'ADJUSTMENT_REASON_MISSING',
          `Adjustment binding ${binding.bindingId} has no persisted reason.`,
        );
      }
      // The reason belongs to the number it was written for. There is nowhere
      // for a user-typed reason to go yet, so this one is carried forward —
      // and carrying it onto a *different* value produces a signed adjustment
      // whose stated justification is about some other figure. A stop is the
      // only honest outcome until `submission_cell_value` can hold a reason.
      if (Number(carried.valueNum) !== Number(valueNum)) {
        throw new SubmissionCommitError(
          'ADJUSTMENT_REASON_STALE',
          `Adjustment binding ${binding.bindingId} changed from ${carried.valueNum} to ${valueNum}, `
          + 'but the stored reason was written for the old value. A user-entered reason has nowhere '
          + 'to be stored yet, so this approval is refused rather than signed with a stale explanation.',
        );
      }
      reason = carried.reason;
    }

    facts.push({
      factId: randomUUID(),
      entityId: submission.entityId,
      periodId: submission.periodId,
      indicatorId: binding.indicatorId,
      scenarioId: submission.scenarioId,
      dimTupleId: binding.dimTupleId,
      fiscalYear: submission.fiscalYear,
      sourceType,
      componentKey: binding.componentKey,
      valueNum,
      currencyCode: currencyFor(materialised, binding, currencies),
      createdBy: actor.userId,
      submissionId: submission.submissionId,
      snapshotId,
      reason,
    });
  }
  return facts;
}

export class SubmissionCommitService {
  private readonly cache: PublishedWorkbookCache;

  constructor(
    private readonly repository: SubmissionRepository,
    private readonly fileStore: import('../binding/types').WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
    cache?: PublishedWorkbookCache,
  ) {
    this.cache = cache ?? new PublishedWorkbookCache();
  }

  async submit(submissionId: string, actorInput: SubmissionActor): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    return this.repository.withTransaction(async (transaction) => {
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      assertTransition(submission, 'SUBMITTED');

      if (!await transaction.compareAndSetState({
        submissionId,
        from: submission.state,
        to: 'SUBMITTED',
      })) {
        throw new SubmissionCommitError('CONFLICT', 'The submission changed before it was submitted.');
      }

      const snapshot = await transaction.createSnapshot({
        submissionId,
        tvId: submission.tvId,
      });
      await transaction.pointSubmissionAtSnapshot(submissionId, snapshot.snapshotId);
      await transaction.insertSubmissionEvent({
        submissionId,
        from: submission.state,
        to: 'SUBMITTED',
        actor: actor.userId,
        comment: null,
      });

      return { submissionId, snapshotId: snapshot.snapshotId, factsWritten: 0 };
    });
  }

  async approve(
    submissionId: string,
    actorInput: SubmissionActor,
    comment?: string,
  ): Promise<CommitResult> {
    const actor = actorValue(actorInput);
    const approvalComment = comment?.trim() || null;
    return this.repository.withTransaction(async (transaction) => {
      const submission = await transaction.getSubmission(submissionId);
      if (!submission) {
        throw new SubmissionCommitError('NOT_FOUND', `Submission ${submissionId} was not found.`);
      }
      assertActorOwnsSubmission(submission, actor);
      assertTransition(submission, 'APPROVED');
      if (!submission.snapshot) {
        throw new SubmissionCommitError(
          'SNAPSHOT_MISSING',
          `Submission ${submissionId} has no pinned derivation snapshot.`,
        );
      }

      if (!await transaction.compareAndSetState({
        submissionId,
        from: submission.state,
        to: 'APPROVED',
      })) {
        throw new SubmissionCommitError('CONFLICT', 'The submission changed before it was approved.');
      }

      const bindingService = new BindingService(
        transaction.bindingRepository,
        this.fileStore,
        this.cache,
      );
      const materialised = await bindingService.materialise({
        tvId: submission.tvId,
        entityId: submission.entityId,
        periodId: submission.periodId,
        scenarioId: submission.scenarioId,
        watermark: submission.snapshot.factWatermark,
        evalContext: submission.snapshot.evalContext,
      });
      const blockingIssues = materialised.issues.filter((issue) => issue.severity === 'ERROR');
      if (blockingIssues.length > 0) {
        throw new SubmissionCommitError(
          'MATERIALISE_FAILED',
          `Approval materialisation failed with ${blockingIssues.length} error(s).`,
        );
      }

      const engine = this.engineFactory();
      let session: Parameters<ICalcEngine['getValue']>[0] | undefined;
      try {
        session = await engine.loadWorkbook(
          materialised.def,
          materialised.inputs,
          { platformData: materialised.platformData },
        );
        const recalculated = await engine.recalcAll(session);
        const facts = factsFromCalculation(
          submission,
          actor,
          submission.snapshot.snapshotId,
          materialised,
          engine,
          session,
          recalculated,
        );
        await transaction.insertFacts(facts);
        await transaction.insertApproval({
          submissionId,
          actor: actor.userId,
          comment: approvalComment,
        });
        await transaction.insertSubmissionEvent({
          submissionId,
          from: submission.state,
          to: 'APPROVED',
          actor: actor.userId,
          comment: approvalComment,
        });
        await transaction.insertApprovalAudit({
          submissionId,
          actor: actor.userId,
          snapshotId: submission.snapshot.snapshotId,
          factCount: facts.length,
        });
        return { submissionId, snapshotId: submission.snapshot.snapshotId, factsWritten: facts.length };
      } finally {
        if (session) {
          engine.dispose(session);
        }
      }
    });
  }
}
