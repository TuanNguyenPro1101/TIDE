import {
  authoredTemplateDocumentSchema,
  catalogueResponseSchema,
  createTemplateRequestSchema,
  createTemplateResponseSchema,
  createTemplateVersionRequestSchema,
  createTemplateVersionResponseSchema,
  issueSubmissionsRequestSchema,
  issueSubmissionsResponseSchema,
  objectiveResultRequestSchema,
  objectiveResultResponseSchema,
  publishTemplateRequestSchema,
  publishTemplateResponseSchema,
  publishTemplateValidationResponseSchema,
  saveTemplateDocumentResponseSchema,
  templateVersionDocumentResponseSchema,
  templatesResponseSchema,
  type AuthoredTemplateDocument,
  type CatalogueResponse,
  type CreateTemplateResponse,
  type CreateTemplateVersionResponse,
  type IssueSubmissionsRequest,
  type IssueSubmissionsResponse,
  type ObjectiveResultRequest,
  type ObjectiveResultResponse,
  type PublishTemplateRequest,
  type PublishTemplateResponse,
  type TemplateIssue,
  type TemplateVersionDocumentResponse,
  type TemplatesResponse,
} from '@tide/shared';

import { apiRequest, ApiRequestError } from '../submissions/api';

export { ApiRequestError } from '../submissions/api';
export { getAdministration } from '../administration/api';

export class TemplatePublishValidationError extends Error {
  constructor(readonly issues: readonly TemplateIssue[]) {
    super('template.publish.validation');
    this.name = 'TemplatePublishValidationError';
  }
}

export function listTemplates(): Promise<TemplatesResponse> {
  return apiRequest('/templates', templatesResponseSchema);
}

export function createTemplate(code: string, name: string): Promise<CreateTemplateResponse> {
  const body = createTemplateRequestSchema.parse({ code, name });
  return apiRequest('/templates', createTemplateResponseSchema, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function getTemplateVersion(tvId: string): Promise<TemplateVersionDocumentResponse> {
  return apiRequest(`/template-versions/${encodeURIComponent(tvId)}`, templateVersionDocumentResponseSchema);
}

export function getCatalogue(): Promise<CatalogueResponse> {
  return apiRequest('/catalogue', catalogueResponseSchema);
}

export function createTemplateVersion(
  templateId: string,
  sourceVersionId: string,
): Promise<CreateTemplateVersionResponse> {
  const body = createTemplateVersionRequestSchema.parse({ sourceVersionId });
  return apiRequest(
    `/templates/${encodeURIComponent(templateId)}/versions`,
    createTemplateVersionResponseSchema,
    { method: 'POST', body: JSON.stringify(body) },
  );
}

export function saveTemplateDocument(
  tvId: string,
  document: AuthoredTemplateDocument,
) {
  const body = authoredTemplateDocumentSchema.parse(document);
  return apiRequest(
    `/template-versions/${encodeURIComponent(tvId)}/document`,
    saveTemplateDocumentResponseSchema,
    { method: 'PUT', body: JSON.stringify(body) },
  );
}

export async function publishTemplateVersion(
  tvId: string,
  request: PublishTemplateRequest,
): Promise<PublishTemplateResponse> {
  const body = publishTemplateRequestSchema.parse(request);
  try {
    return await apiRequest(
      `/template-versions/${encodeURIComponent(tvId)}/publish`,
      publishTemplateResponseSchema,
      { method: 'POST', body: JSON.stringify(body) },
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 422) {
      const parsed = publishTemplateValidationResponseSchema.safeParse(error.payload);
      if (parsed.success) throw new TemplatePublishValidationError(parsed.data.issues);
    }
    throw error;
  }
}

export function issueSubmissions(request: IssueSubmissionsRequest): Promise<IssueSubmissionsResponse> {
  const body = issueSubmissionsRequestSchema.parse(request);
  return apiRequest('/issuances', issueSubmissionsResponseSchema, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function generateObjectiveResult(
  tvId: string,
  request: ObjectiveResultRequest,
): Promise<ObjectiveResultResponse> {
  const body = objectiveResultRequestSchema.parse(request);
  return apiRequest(
    `/template-versions/${encodeURIComponent(tvId)}/objective-result`,
    objectiveResultResponseSchema,
    { method: 'POST', body: JSON.stringify(body) },
  );
}
