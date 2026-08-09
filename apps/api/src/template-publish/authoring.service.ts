import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  authoredTemplateDocumentSchema,
  saveTemplateDocumentResponseSchema,
  templateVersionDocumentResponseSchema,
  templatesResponseSchema,
  type AuthoredTemplateDocument,
} from '@tide/shared';

import { BindingError } from '../binding/binding.errors';
import type { WorkbookFileStore } from '../binding/types';
import {
  type TemplateAuthoringRepository,
  type TemplateAuthoringVersionRecord,
} from '../data/template-authoring.repository';
import { RequestContextProvider } from '../http/request-context';
import {
  TEMPLATE_AUTHORING_REPOSITORY,
  TEMPLATE_WORKBOOK_FILE_STORE,
} from './template-publish.tokens';

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

@Injectable()
export class TemplateAuthoringApplicationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(TEMPLATE_AUTHORING_REPOSITORY)
    private readonly repository: TemplateAuthoringRepository,
    @Inject(TEMPLATE_WORKBOOK_FILE_STORE)
    private readonly fileStore: WorkbookFileStore,
  ) {}

  async listTemplates() {
    const records = await this.repository.getTemplates(this.requestContext.get().tenantId);
    return templatesResponseSchema.parse({
      templates: records.map((template) => ({
        templateId: template.templateId,
        code: template.code,
        name: template.name,
        versions: template.versions.map((version) => ({
          tvId: version.tvId,
          versionNo: version.versionNo,
          status: version.status,
          publishedAt: iso(version.publishedAt),
        })),
      })),
    });
  }

  async getVersion(tvId: string) {
    const version = await this.findVersion(tvId);
    const document = version.authoredDocumentFileId === null
      ? null
      : authoredTemplateDocumentSchema.parse(
        await this.fileStore.readJson(version.authoredDocumentFileId),
      );

    return templateVersionDocumentResponseSchema.parse({
      tvId: version.tvId,
      templateId: version.templateId,
      versionNo: version.versionNo,
      status: version.status,
      document,
    });
  }

  async saveVersion(tvId: string, document: AuthoredTemplateDocument) {
    const tenantId = this.requestContext.get().tenantId;
    const version = await this.findVersion(tvId);
    if (version.status !== 'DRAFT') {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_DRAFT',
        'Only a DRAFT template version may be edited.',
        { tvId, status: version.status },
      );
    }

    const authoredDocumentFileId = await this.fileStore.writeJson(
      authoredTemplateDocumentSchema.parse(document),
      `authored-${randomUUID()}`,
    );
    const result = await this.repository.saveAuthoredDocumentFile(
      tenantId,
      tvId,
      authoredDocumentFileId,
    );
    if (result.kind === 'NOT_FOUND') {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_FOUND',
        `Template version not found: ${tvId}`,
        { tvId },
      );
    }
    if (result.kind === 'NOT_DRAFT') {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_DRAFT',
        'Only a DRAFT template version may be edited.',
        { tvId, status: result.status },
      );
    }

    return saveTemplateDocumentResponseSchema.parse({
      tvId,
      savedAt: result.savedAt.toISOString(),
    });
  }

  private async findVersion(tvId: string): Promise<TemplateAuthoringVersionRecord> {
    const version = await this.repository.getTemplateVersion(
      this.requestContext.get().tenantId,
      tvId,
    );
    if (!version) {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_FOUND',
        `Template version not found: ${tvId}`,
        { tvId },
      );
    }
    return version;
  }
}
