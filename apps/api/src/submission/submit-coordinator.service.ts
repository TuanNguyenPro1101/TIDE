import { Inject, Injectable } from '@nestjs/common';
import type { ICalcEngine } from '@tide/calc-engine';
import type { SubmitSubmissionRequest } from '@tide/shared';

import type { WorkbookFileStore } from '../binding/types';
import { JsonLogger } from '../json.logger';
import {
  SubmissionCommitError,
  SubmissionCommitService,
  type CommitResult,
  type SubmissionClaimResult,
} from './commit.service';
import {
  CALC_ENGINE_FACTORY,
  SUBMISSION_REPOSITORY_FACTORY,
  SUBMISSION_SUBMIT_PROCESSOR,
  SUBMISSION_SUBMIT_QUEUE,
  SUBMIT_QUEUE_LOGGER,
  SUBMIT_RECALCULATION_LIMITER,
  SUBMIT_TIMEOUT_MS,
  WORKBOOK_FILE_STORE,
} from './tokens';
import type { RequestContext } from '../http/request-context';
import type { SubmissionRepositoryFactory, SubmissionSubmitJob } from './types';
import { SubmitRecalculationLimiter } from './submit-processing.service';
import type { SubmissionSubmitProcessor } from './submit-processing.service';
import type { SubmissionSubmitQueue } from './submit-queue.service';

export interface SubmissionSubmitCoordinator {
  submit(input: SubmitSubmissionRequest, context: RequestContext): Promise<CommitResult>;
}

class SubmitTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Submit recalculation exceeded ${timeoutMs}ms.`);
    this.name = 'SubmitTimeoutError';
  }
}

function isLockTimeoutError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code?: unknown }).code === '55P03';
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SubmitTimeoutError(timeoutMs)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Owns the D28 route decision; the processor remains the shared recalc path. */
@Injectable()
export class SubmissionSubmitCoordinatorService implements SubmissionSubmitCoordinator {
  constructor(
    @Inject(SUBMISSION_REPOSITORY_FACTORY)
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    @Inject(WORKBOOK_FILE_STORE)
    private readonly fileStore: WorkbookFileStore,
    @Inject(CALC_ENGINE_FACTORY)
    private readonly engineFactory: () => ICalcEngine,
    @Inject(SUBMISSION_SUBMIT_PROCESSOR)
    private readonly processor: SubmissionSubmitProcessor,
    @Inject(SUBMISSION_SUBMIT_QUEUE)
    private readonly queue: SubmissionSubmitQueue,
    @Inject(SUBMIT_RECALCULATION_LIMITER)
    private readonly limiter: SubmitRecalculationLimiter,
    @Inject(SUBMIT_TIMEOUT_MS)
    private readonly timeoutMs: number,
    @Inject(SUBMIT_QUEUE_LOGGER)
    private readonly logger: JsonLogger,
  ) {}

  private claimWaitMs(): number {
    // The application timeout remains the user-facing hard limit. The claim
    // gets a short, bounded grace window so a final COMMIT can win without
    // turning a row-lock wait into an unbounded second request.
    return Math.min(Math.max(this.timeoutMs, 100), 1_000);
  }

  private async claimAfterTimeout(
    commit: SubmissionCommitService,
    job: SubmissionSubmitJob,
    processing: Promise<CommitResult>,
  ): Promise<CommitResult> {
    const waitMs = this.claimWaitMs();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const claim = await withTimeout(
          commit.claimProcessing(job.submissionId, job.actor, job.comment ?? undefined, job.idempotencyKey),
          waitMs,
        );
        if (claim.kind === 'REPLAYED') {
          // A timed-out claim can finish after this request stops waiting. If
          // this is that claim's own event, REPLAYED means only that the
          // PROCESSING handoff was committed; it does not mean pg-boss owns
          // the work. Inspect the durable state before deciding whether a job
          // is still needed. An already SUBMITTED row needs no queue job.
          const current = await this.repositoryFactory
            .forTenant(job.tenantId)
            .getSubmissionSummary(job.submissionId);
          if (current?.state === 'PROCESSING') await this.queue.enqueue(job);
          return current?.state === 'SUBMITTED'
            ? { ...claim.result, event: null }
            : claim.result;
        }
        await this.queue.enqueue(job);
        return claim.result;
      } catch (error) {
        if (!(error instanceof SubmitTimeoutError) && !isLockTimeoutError(error)) throw error;
        const outcome = await Promise.race([
          processing.then(
            (result) => ({ kind: 'RESOLVED' as const, result }),
            (processingError: unknown) => ({ kind: 'REJECTED' as const, error: processingError }),
          ),
          delay(waitMs).then(() => ({ kind: 'PENDING' as const })),
        ]);
        if (outcome.kind === 'RESOLVED') return outcome.result;
        // When the inline transaction failed, its row lock is gone. The next
        // bounded claim hands the same idempotent job to pg-boss, where the
        // worker applies the deterministic-failure recovery rule.
      }
    }
    throw new SubmissionCommitError(
      'CONFLICT',
      'The submit could not hand work to the queue within the claim deadline.',
      { submissionId: job.submissionId },
    );
  }

  async submit(input: SubmitSubmissionRequest, context: RequestContext): Promise<CommitResult> {
    const repository = this.repositoryFactory.forTenant(context.tenantId);
    const commit = new SubmissionCommitService(
      repository,
      this.fileStore,
      this.engineFactory,
    );
    // RETURNED -> SUBMITTED is the pre-existing synchronous resubmission
    // transition. PROCESSING is intentionally not inserted into that path:
    // another state-machine transition would require a separate approval.
    const current = await repository.getSubmissionSummary(input.submissionId);
    if (current?.state === 'RETURNED') {
      return commit.submit(
        input.submissionId,
        context.actor,
        input.comment,
        input.idempotencyKey,
      );
    }
    if (current?.state !== 'DRAFT') {
      return commit.submit(
        input.submissionId,
        context.actor,
        input.comment,
        input.idempotencyKey,
      );
    }

    const job: SubmissionSubmitJob = {
      tenantId: context.tenantId,
      submissionId: input.submissionId,
      actor: context.actor,
      comment: input.comment?.trim() || null,
      idempotencyKey: input.idempotencyKey,
    };
    const release = this.limiter.tryAcquire();
    if (!release) {
      const claim: SubmissionClaimResult = await commit.claimProcessing(
        input.submissionId,
        context.actor,
        input.comment,
        input.idempotencyKey,
      );
      if (claim.kind === 'REPLAYED') return claim.result;
      // Controlled degradation: PROCESSING is a successful response, and the
      // existing event is the durable proof that the queue owns this submit.
      await this.queue.enqueue(job);
      return claim.result;
    }

    const processing = this.processor.process(job).then(
      (result) => {
        release();
        return result;
      },
      (error: unknown) => {
        release();
        throw error;
      },
    );
    void processing.catch((error: unknown) => {
      this.logger.error(
        {
          event: 'submit_processing_failed',
          submissionId: input.submissionId,
          error: error instanceof Error ? error.message : String(error),
        },
        'SubmitCoordinator',
      );
    });

    try {
      return await withTimeout(processing, this.timeoutMs);
    } catch (error) {
      if (error instanceof SubmitTimeoutError) {
        // The processor continues on the same shared path. The request only
        // stops waiting, and the caller receives the durable PROCESSING state.
        this.logger.warn(
          { event: 'submit_timeout', submissionId: input.submissionId, timeoutMs: this.timeoutMs },
          'SubmitCoordinator',
        );
        return this.claimAfterTimeout(commit, job, processing);
      }
      throw error;
    }
  }
}
