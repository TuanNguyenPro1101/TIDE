import {
  approveSubmissionResponseSchema,
  getSubmissionResponseSchema,
  listSubmissionsResponseSchema,
  patchDraftCellsRequestSchema,
  patchDraftCellsResponseSchema,
  refreshConsolidationInputsRequestSchema,
  refreshConsolidationInputsResponseSchema,
  submissionEventsResponseSchema,
  submitSubmissionResponseSchema,
  transitionSubmissionRequestSchema,
  transitionSubmissionResponseSchema,
  type ApproveSubmissionRequest,
  type GetSubmissionResponse,
  type ListSubmissionsResponse,
  type PatchDraftCellsRequest,
  type RefreshConsolidationInputsRequest,
  type RefreshConsolidationInputsResponse,
  type SubmissionEventsResponse,
  type SubmitSubmissionRequest,
  type TransitionSubmissionRequest,
} from '@tide/shared';

interface ParseSchema<T> {
  parse(input: unknown): T;
}

export class ApiRequestError extends Error {
  constructor(
    readonly messageKey: string,
    readonly params: Readonly<Record<string, unknown>> = {},
    readonly status = 0,
  ) {
    super(messageKey);
    this.name = 'ApiRequestError';
  }
}

async function request<T>(
  path: string,
  schema: ParseSchema<T>,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiRequestError('api.error.unavailable');
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof payload === 'object' && payload !== null
      ? (payload as { error?: { messageKey?: unknown; params?: unknown } }).error
      : undefined;
    throw new ApiRequestError(
      typeof error?.messageKey === 'string' ? error.messageKey : 'api.error.internal',
      typeof error?.params === 'object' && error.params !== null ? error.params as Record<string, unknown> : {},
      response.status,
    );
  }

  return schema.parse(payload);
}

export function listSubmissions(): Promise<ListSubmissionsResponse> {
  return request('/submissions?page=1&pageSize=200', listSubmissionsResponseSchema);
}

export function getSubmission(submissionId: string): Promise<GetSubmissionResponse> {
  return request(`/submissions/${encodeURIComponent(submissionId)}`, getSubmissionResponseSchema);
}

export function getSubmissionEvents(submissionId: string): Promise<SubmissionEventsResponse> {
  return request(`/submissions/${encodeURIComponent(submissionId)}/events`, submissionEventsResponseSchema);
}

export function refreshConsolidationInputs(
  input: RefreshConsolidationInputsRequest,
): Promise<RefreshConsolidationInputsResponse> {
  const parsed = refreshConsolidationInputsRequestSchema.parse(input);
  return request(
    `/submissions/${encodeURIComponent(parsed.submissionId)}/consolidation/refresh`,
    refreshConsolidationInputsResponseSchema,
    { method: 'POST', body: JSON.stringify(parsed) },
  );
}

export function patchDraftCells(input: PatchDraftCellsRequest) {
  const parsed = patchDraftCellsRequestSchema.parse(input);
  return request(
    `/submissions/${encodeURIComponent(parsed.submissionId)}/cells`,
    patchDraftCellsResponseSchema,
    { method: 'PATCH', body: JSON.stringify(parsed) },
  );
}

export function submitSubmission(input: SubmitSubmissionRequest) {
  return request(
    `/submissions/${encodeURIComponent(input.submissionId)}/submit`,
    submitSubmissionResponseSchema,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function approveSubmission(input: ApproveSubmissionRequest) {
  return request(
    `/submissions/${encodeURIComponent(input.submissionId)}/approve`,
    approveSubmissionResponseSchema,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function transitionSubmission(input: TransitionSubmissionRequest) {
  const parsed = transitionSubmissionRequestSchema.parse(input);
  return request(
    `/submissions/${encodeURIComponent(parsed.submissionId)}/transition`,
    transitionSubmissionResponseSchema,
    { method: 'POST', body: JSON.stringify(parsed) },
  );
}
