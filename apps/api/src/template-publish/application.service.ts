import { Inject, Injectable } from '@nestjs/common';
import type { PublishTemplateRequest } from '@tide/shared';

import { BindingError } from '../binding/binding.errors';
import { BindingService } from '../binding/binding.service';
import type { PublishWorkbookDocument, WorkbookFileStore } from '../binding/types';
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
}
