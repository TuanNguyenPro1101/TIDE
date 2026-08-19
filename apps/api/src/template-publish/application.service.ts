import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  authoredTemplateDocumentSchema,
  type CreateTemplateVersionRequest,
  type PublishTemplateRequest,
} from '@tide/shared';

import { BindingError } from '../binding/binding.errors';
import { BindingService } from '../binding/binding.service';
import type { PublishWorkbookDocument, WorkbookFileStore } from '../binding/types';
import { assertParentApprover } from '../authorization/authorization';
import { RequestContextProvider } from '../http/request-context';
import {
  TEMPLATE_BINDING_REPOSITORY_FACTORY,
  TEMPLATE_WORKBOOK_FILE_STORE,
  type BindingRepositoryFactory,
} from './template-publish.tokens';

@Injectable()
export class TemplatePublishApplicationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(TEMPLATE_BINDING_REPOSITORY_FACTORY)
    private readonly repositoryFactory: BindingRepositoryFactory,
    @Inject(TEMPLATE_WORKBOOK_FILE_STORE)
    private readonly fileStore: WorkbookFileStore,
  ) {}

  async publish(tvId: string, request: PublishTemplateRequest) {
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

    const { workbookFileId, ...document } = request;
    await new BindingService(repository, this.fileStore).publish({
      tvId,
      workbook: document as PublishWorkbookDocument,
      publishedBy: context.actor.userId,
      ...(workbookFileId === undefined ? {} : { workbookFileId }),
    });

    const published = await repository.getTemplateVersion(tvId);
    if (!published || published.status !== 'PUBLISHED' || !published.workbookFileId) {
      throw new Error('Template publish completed without a published version.');
    }
    const [bindings, platformCalls] = await Promise.all([
      repository.getBindings(tvId, context.tenantId),
      repository.getPlatformCalls(tvId, context.tenantId),
    ]);
    return {
      tvId: published.tvId,
      status: 'PUBLISHED' as const,
      workbookFileId: published.workbookFileId,
      bindingCount: bindings.length,
      platformCallCount: platformCalls.length,
    };
  }

  async createVersion(templateId: string, request: CreateTemplateVersionRequest) {
    const context = this.requestContext.get();
    assertParentApprover(context.roleCode);
    const repository = this.repositoryFactory.forTenant(context.tenantId);
    const source = await repository.getTemplateVersion(request.sourceVersionId);
    if (!source || source.templateId !== templateId) {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_FOUND',
        `Template version not found: ${request.sourceVersionId}`,
        { templateId, sourceVersionId: request.sourceVersionId },
      );
    }
    if ((source.status !== 'PUBLISHED' && source.status !== 'RETIRED') || !source.authoredDocumentFileId) {
      throw new BindingError(
        'TEMPLATE_SOURCE_NOT_PUBLISHED',
        'A new version must be seeded from a published or retired authored version.',
        { templateId, sourceVersionId: source.tvId, status: source.status },
      );
    }

    const document = authoredTemplateDocumentSchema.parse(
      await this.fileStore.readJson(source.authoredDocumentFileId),
    );
    const authoredDocumentFileId = `authored-${randomUUID()}`;
    const result = await repository.withTransaction(async (transaction) => {
      const created = await transaction.createTemplateVersion({
        templateId,
        tenantId: context.tenantId,
        authoredDocumentFileId,
      });
      if (created.kind === 'CREATED') {
        await this.fileStore.writeJson(document, authoredDocumentFileId);
      }
      return created;
    });

    if (result.kind === 'TEMPLATE_NOT_FOUND') {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_FOUND',
        `Template not found: ${templateId}`,
        { templateId },
      );
    }
    if (result.kind === 'DRAFT_EXISTS') {
      throw new BindingError(
        'TEMPLATE_DRAFT_EXISTS',
        'The template already has an open draft version.',
        { templateId, existingDraftTvId: result.draftTvId },
      );
    }
    if (result.kind === 'VERSION_CONFLICT') {
      throw new BindingError(
        'TEMPLATE_VERSION_CONFLICT',
        'The next template version number is already in use.',
        { templateId, versionNo: result.versionNo },
      );
    }

    return {
      tvId: result.version.tvId,
      templateId: result.version.templateId,
      versionNo: result.version.versionNo,
      status: 'DRAFT' as const,
      document,
    };
  }
}
