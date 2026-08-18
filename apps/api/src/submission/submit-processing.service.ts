import { Inject, Injectable } from '@nestjs/common';
import type { ICalcEngine } from '@tide/calc-engine';
import type { SubmissionFailureCode } from '@tide/shared';

import { PublishedWorkbookCache } from '../binding/file-store';
import type { WorkbookFileStore } from '../binding/types';
import { SubmissionCommitService, type CommitResult } from './commit.service';
import {
  CALC_ENGINE_FACTORY,
  SUBMIT_MAX_CONCURRENT_RECALCULATIONS,
  SUBMISSION_REPOSITORY_FACTORY,
  WORKBOOK_FILE_STORE,
} from './tokens';
import type {
  SubmissionRepositoryFactory,
  SubmissionSubmitJob,
  SubmissionSubmitRecovery,
} from './types';

export interface SubmissionSubmitProcessor {
  process(job: SubmissionSubmitJob): Promise<CommitResult>;
  recover(job: SubmissionSubmitRecovery, failureCode: SubmissionFailureCode): Promise<CommitResult>;
}

/**
 * D28 fallback 2's single recalculation boundary. HTTP and pg-boss both call
 * this method; neither owns a second copy of workbook loading or recalc.
 */
@Injectable()
export class SubmissionSubmitProcessorService implements SubmissionSubmitProcessor {
  private readonly cache = new PublishedWorkbookCache();

  constructor(
    @Inject(SUBMISSION_REPOSITORY_FACTORY)
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    @Inject(WORKBOOK_FILE_STORE)
    private readonly fileStore: WorkbookFileStore,
    @Inject(CALC_ENGINE_FACTORY)
    private readonly engineFactory: () => ICalcEngine,
  ) {}

  async process(job: SubmissionSubmitJob): Promise<CommitResult> {
    const repository = this.repositoryFactory.forTenant(job.tenantId);
    return new SubmissionCommitService(
      repository,
      this.fileStore,
      this.engineFactory,
      this.cache,
    ).processSubmit(
      job.submissionId,
      job.actor,
      job.comment ?? undefined,
      job.idempotencyKey,
    );
  }

  async recover(job: SubmissionSubmitRecovery, failureCode: SubmissionFailureCode): Promise<CommitResult> {
    const repository = this.repositoryFactory.forTenant(job.tenantId);
    return new SubmissionCommitService(
      repository,
      this.fileStore,
      this.engineFactory,
      this.cache,
    ).recoverProcessingFailure(job.submissionId, job.actor, failureCode);
  }
}

/** One process-local ceiling for both synchronous and queued recalculations. */
@Injectable()
export class SubmitRecalculationLimiter {
  private active = 0;
  private readonly waiters: Array<(release: () => void) => void> = [];

  constructor(@Inject(SUBMIT_MAX_CONCURRENT_RECALCULATIONS) private readonly ceiling: number) {}

  get activeCount(): number {
    return this.active;
  }

  tryAcquire(): (() => void) | undefined {
    if (this.active >= this.ceiling) return undefined;
    this.active += 1;
    return this.releaseOnce();
  }

  acquire(): Promise<() => void> {
    const immediate = this.tryAcquire();
    if (immediate) return Promise.resolve(immediate);
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private releaseOnce(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      const waiter = this.waiters.shift();
      if (waiter) {
        this.active += 1;
        waiter(this.releaseOnce());
      }
    };
  }
}
