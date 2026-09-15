import { Inject, Injectable } from '@nestjs/common';
import { objectiveResultResponseSchema, type ObjectiveResultRequest, type ObjectiveResultResponse } from '@tide/shared';

import {
  BindingError,
  IssuanceScopeConflictError,
  WorkflowRouteCopyError,
} from '../binding/binding.errors';
import { BindingService } from '../binding/binding.service';
import type { WorkbookFileStore } from '../binding/types';
import { assertParentApprover } from '../authorization/authorization';
import { ObjectiveResultError } from '../data/objective-result.repository';
import { RequestContextProvider } from '../http/request-context';
import { generateObjectiveResultDocument } from './generator';
import {
  OBJECTIVE_RESULT_REPOSITORY,
  type ObjectiveResultRepository,
} from './objective-results.tokens';
import {
  TEMPLATE_BINDING_REPOSITORY_FACTORY,
  TEMPLATE_WORKBOOK_FILE_STORE,
  type BindingRepositoryFactory,
} from '../template-publish/template-publish.tokens';

@Injectable()
export class ObjectiveResultApplicationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(TEMPLATE_BINDING_REPOSITORY_FACTORY)
    private readonly repositoryFactory: BindingRepositoryFactory,
    @Inject(TEMPLATE_WORKBOOK_FILE_STORE)
    private readonly fileStore: WorkbookFileStore,
    @Inject(OBJECTIVE_RESULT_REPOSITORY)
    private readonly sourceRepository: ObjectiveResultRepository,
  ) {}

  async generateAndPublish(
    tvId: string,
    input: ObjectiveResultRequest,
  ): Promise<ObjectiveResultResponse> {
    const context = this.requestContext.get();
    assertParentApprover(context.roleCode);
    const repository = this.repositoryFactory.forTenant(context.tenantId);
    const version = await repository.getTemplateVersion(tvId);
    if (!version) {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_FOUND',
        `Template version not found: ${tvId}`,
        { tvId },
      );
    }
    if (version.status !== 'DRAFT') {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_DRAFT',
        'Only a DRAFT template version may be published.',
        { tvId, status: version.status },
      );
    }

    const source = await this.sourceRepository.getSource({
      tenantId: context.tenantId,
      entityId: input.entityId,
      quarterPeriodId: input.quarterPeriodId,
    });
    const generated = generateObjectiveResultDocument(source);
    if (generated.rowCount !== source.rows.length) {
      throw new ObjectiveResultError(
        'OBJECTIVE_RESULT_ROW_COUNT_MISMATCH',
        'The generated objective result document did not preserve every source row.',
        { generatedRows: generated.rowCount, sourceRows: source.rows.length },
      );
    }

    try {
      await new BindingService(repository, this.fileStore).publish({
        tvId,
        workbook: generated.document,
        publishedBy: context.actor.userId,
        workflowRouteSourceTvId: source.sourceTemplateVersionId,
        issuanceScope: {
          entityId: input.entityId,
          periodId: source.quarter.periodId,
        },
      });
    } catch (error) {
      if (error instanceof WorkflowRouteCopyError) {
        throw new ObjectiveResultError(
          'OBJECTIVE_RESULT_SOURCE_INVALID',
          error.message,
          error.params,
        );
      }
      if (error instanceof IssuanceScopeConflictError) {
        throw new ObjectiveResultError(
          'OBJECTIVE_RESULT_SCOPE_CONFLICT',
          error.message,
          error.params,
        );
      }
      // The publisher locks the DRAFT row at its final transaction seam. A
      // concurrent generator therefore loses with the same normal conflict as
      // a second ordinary publish.
      if (
        error instanceof Error
        && [
          'Only one DRAFT template version may be published.',
          'Only a DRAFT template version may be published.',
        ].includes(error.message)
      ) {
        throw new BindingError(
          'TEMPLATE_VERSION_NOT_DRAFT',
          'Only a DRAFT template version may be published.',
          { tvId },
        );
      }
      throw error;
    }

    const published = await repository.getTemplateVersion(tvId);
    if (!published || published.status !== 'PUBLISHED' || !published.workbookFileId) {
      throw new Error('Objective result publish completed without a published version.');
    }
    const bindings = await repository.getBindings(tvId, context.tenantId);
    return objectiveResultResponseSchema.parse({
      tvId: published.tvId,
      status: 'PUBLISHED',
      workbookFileId: published.workbookFileId,
      entityId: input.entityId,
      yearPeriodId: source.yearPeriodId,
      quarterPeriodId: source.quarter.periodId,
      objectiveCount: generated.rowCount,
      bindingCount: bindings.length,
    });
  }
}
