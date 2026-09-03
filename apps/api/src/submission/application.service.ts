import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  type ApproveSubmissionRequest,
  type ListSubmissionsRequest,
  type PatchDraftCellsRequest,
  type ReviseSubmissionRequest,
  type SubmitSubmissionRequest,
  type TransitionSubmissionRequest,
  cellHistoryResponseSchema,
  type CellHistoryRequest,
} from '@tide/shared';
import type { ICalcEngine } from '@tide/calc-engine';

import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import type { WorkbookFileStore } from '../binding/types';
import { DraftPatchError } from './draft.errors';
import {
  SubmissionCommitError,
  SubmissionCommitService,
} from './commit.service';
import type {
  SubmissionDetailRecord,
  SubmissionRepositoryFactory,
  SubmissionSummaryRecord,
} from './types';
import { assertCanReadSubmission } from './read-authorization';
import { RequestContextProvider } from '../http/request-context';
import {
  CALC_ENGINE_FACTORY,
  SUBMISSION_REPOSITORY_FACTORY,
  SUBMISSION_SUBMIT_COORDINATOR,
  WORKBOOK_FILE_STORE,
} from './tokens';
import type { SubmissionSubmitCoordinator } from './submit-coordinator.service';

export {
  CALC_ENGINE_FACTORY,
  SUBMISSION_REPOSITORY_FACTORY,
  WORKBOOK_FILE_STORE,
} from './tokens';

export interface SubmissionDetailResult {
  readonly detail: SubmissionDetailRecord;
  readonly materialised: Awaited<ReturnType<BindingService['materialise']>>;
}

function currentEvalContext(): { readonly today: string } {
  return { today: new Date().toISOString().slice(0, 10) };
}

export interface SubmissionActionRecord {
  readonly submission: SubmissionSummaryRecord;
  readonly event: import('./types').SubmissionEventRecord | null;
}

/** Application boundary shared by HTTP now and a future pg-boss handler. */
@Injectable()
export class SubmissionApplicationService {
  private readonly cache = new PublishedWorkbookCache();

  constructor(
    // Explicit, not inferred. `emitDecoratorMetadata` is a tsc feature and
    // esbuild does not implement it, so under `tsx` — which is how `start:dev`
    // runs — an undecorated parameter resolves to undefined and the app cannot
    // boot at all. Naming the token makes the wiring independent of which
    // toolchain compiled it.
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(SUBMISSION_REPOSITORY_FACTORY)
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    @Inject(WORKBOOK_FILE_STORE)
    private readonly fileStore: WorkbookFileStore,
    @Inject(CALC_ENGINE_FACTORY)
    private readonly engineFactory: () => ICalcEngine,
    @Optional()
    @Inject(SUBMISSION_SUBMIT_COORDINATOR)
    private readonly submitCoordinator?: SubmissionSubmitCoordinator,
  ) {}

  private context() {
    return this.requestContext.get();
  }

  private repository() {
    return this.repositoryFactory.forTenant(this.context().tenantId);
  }

  async list(input: ListSubmissionsRequest) {
    const context = this.context();
    const scopedInput = context.roleCode === 'PARENT_APPROVER'
      ? input
      : { ...input, entityId: context.actor.entityId };
    return this.repository().listSubmissions(scopedInput);
  }

  async detail(submissionId: string): Promise<SubmissionDetailResult> {
    const repository = this.repository();
    const detail = await repository.getSubmissionDetail(submissionId);
    if (!detail) {
      throw new SubmissionCommitError('NOT_FOUND', 'The submission was not found.', { submissionId });
    }
    assertCanReadSubmission(this.context(), detail.summary);
    const snapshot = detail.snapshot;
    const materialised = await new BindingService(
      repository.bindingRepository,
      this.fileStore,
      this.cache,
    ).materialise({
      tvId: detail.summary.tvId,
      entityId: detail.summary.entityId,
      periodId: detail.summary.periodId,
      scenarioId: detail.summary.scenarioId,
      watermark: snapshot?.factWatermark ?? new Date(),
      evalContext: snapshot?.evalContext ?? currentEvalContext(),
      ...(detail.summary.kind === 'CONSOLIDATED'
        ? { consolidatedSubmissionId: detail.summary.submissionId }
        : {}),
      submissionOverlay: detail.overlay,
    });
    return { detail, materialised };
  }

  async refreshConsolidationInputs(submissionId: string) {
    const context = this.context();
    const repository = this.repository();
    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId,
      actor: context.actor,
    }));
    const consolidation = await repository.getConsolidationState(submissionId);
    if (!consolidation) {
      throw new SubmissionCommitError('NOT_FOUND', 'The submission was not found.', { submissionId });
    }
    return { consolidation };
  }

  async events(submissionId: string) {
    const repository = this.repository();
    const submission = await repository.getSubmissionSummary(submissionId);
    if (!submission) {
      throw new SubmissionCommitError('NOT_FOUND', 'The submission was not found.', { submissionId });
    }
    assertCanReadSubmission(this.context(), submission);
    return {
      submissionId,
      events: await repository.getSubmissionEvents(submissionId),
    };
  }

  async cellHistory(input: CellHistoryRequest & { readonly submissionId: string }) {
    const repository = this.repository();
    const submission = await repository.getSubmissionSummary(input.submissionId);
    if (!submission) {
      throw new SubmissionCommitError('NOT_FOUND', 'The submission was not found.', {
        submissionId: input.submissionId,
      });
    }
    assertCanReadSubmission(this.context(), submission);
    return cellHistoryResponseSchema.parse(await repository.getCellHistory({
      submission,
      sheetName: input.sheetName,
      cellRef: input.cellRef,
    }));
  }

  async patch(input: PatchDraftCellsRequest) {
    const context = this.context();
    const repository = this.repository();
    const cells = await repository.withTransaction((transaction) => transaction.patchDraftCells({
      submissionId: input.submissionId,
      actor: context.actor,
      cells: input.cells.map((cell) => ({
        sheetName: cell.sheetName,
        cellRef: cell.cellRef,
        rawValue: cell.rawValue,
        valueType: cell.valueType,
        reason: cell.reason ?? null,
      })),
    }));
    const updatedAt = cells.reduce<Date | null>((latest, cell) => (
      latest === null || cell.updatedAt > latest ? cell.updatedAt : latest
    ), null);
    if (!updatedAt) {
      throw new DraftPatchError('DRAFT_CELL_INVALID', 'The draft cell batch was empty.');
    }
    return { submissionId: input.submissionId, cells, updatedAt };
  }

  async submit(input: SubmitSubmissionRequest): Promise<SubmissionActionRecord> {
    const context = this.context();
    const repository = this.repository();
    const result = this.submitCoordinator
      ? await this.submitCoordinator.submit(input, context)
      : await new SubmissionCommitService(
        repository,
        this.fileStore,
        this.engineFactory,
        this.cache,
      ).submit(input.submissionId, context.actor, input.comment, input.idempotencyKey);
    return this.action(repository, input.submissionId, result.event);
  }

  async approve(input: ApproveSubmissionRequest): Promise<SubmissionActionRecord> {
    const context = this.context();
    const repository = this.repository();
    const result = await new SubmissionCommitService(
      repository,
      this.fileStore,
      this.engineFactory,
      this.cache,
    ).approve(input.submissionId, context.actor, { roleCode: context.roleCode }, {
      comment: input.comment,
      onBehalfOf: input.onBehalfOf,
      signatureRef: input.signatureRef,
    });
    return this.action(repository, input.submissionId, result.event);
  }

  async revise(input: ReviseSubmissionRequest): Promise<SubmissionActionRecord> {
    const context = this.context();
    const repository = this.repository();
    const result = await new SubmissionCommitService(
      repository,
      this.fileStore,
      this.engineFactory,
      this.cache,
    ).revise(input.submissionId, context.actor, { roleCode: context.roleCode }, input.comment);
    return this.action(repository, result.submissionId, result.event);
  }

  async transition(input: TransitionSubmissionRequest): Promise<SubmissionActionRecord> {
    const context = this.context();
    const repository = this.repository();
    const event = await new SubmissionCommitService(
      repository,
      this.fileStore,
      this.engineFactory,
      this.cache,
    ).transition(
      input.submissionId,
      context.actor,
      input.target,
      { roleCode: context.roleCode },
      input.comment,
    );
    return this.action(repository, input.submissionId, event);
  }

  private async action(
    repository: ReturnType<SubmissionRepositoryFactory['forTenant']>,
    submissionId: string,
    event: import('./types').SubmissionEventRecord | null,
  ): Promise<SubmissionActionRecord> {
    const submission = await repository.getSubmissionSummary(submissionId);
    if (!submission) {
      throw new SubmissionCommitError('NOT_FOUND', 'The submission was not found.', { submissionId });
    }
    return { submission, event };
  }

}
