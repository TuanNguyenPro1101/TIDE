import { Inject, Injectable } from '@nestjs/common';
import type { ICalcEngine } from '@tide/calc-engine';
import type { SubmitSubmissionRequest } from '@tide/shared';

import type { WorkbookFileStore } from '../binding/types';
import { JsonLogger } from '../json.logger';
import {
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
        const claim = await commit.claimProcessing(
          input.submissionId,
          context.actor,
          input.comment,
          input.idempotencyKey,
        );
        if (claim.kind === 'CLAIMED') {
          await this.queue.enqueue(job);
        }
        return claim.result;
      }
      throw error;
    }
  }
}
