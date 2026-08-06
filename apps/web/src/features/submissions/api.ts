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
    readonly code: string | null = null,
  ) {
    super(messageKey);
    this.name = 'ApiRequestError';
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken: () => string | null;
  onUnauthorized: () => void;
  onAuthUnavailable: () => void;
}

let clientConfig: ApiClientConfig = {
  baseUrl: '/api',
  getAccessToken: () => null,
  onUnauthorized: () => undefined,
  onAuthUnavailable: () => undefined,
};

export function configureApiClient(config: ApiClientConfig): void {
  clientConfig = config;
}

export function resetApiClient(): void {
  clientConfig = {
    baseUrl: '/api',
    getAccessToken: () => null,
    onUnauthorized: () => undefined,
    onAuthUnavailable: () => undefined,
  };
}

function requestUrl(path: string): string {
  return `${clientConfig.baseUrl.replace(/\/$/, '')}${path}`;
}

async function request<T>(
  path: string,
  schema: ParseSchema<T>,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body !== undefined) headers.set('Content-Type', 'application/json');
  const accessToken = clientConfig.getAccessToken();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  try {
    response = await fetch(requestUrl(path), {
      ...init,
      headers,
    });
  } catch {
    throw new ApiRequestError('api.error.unavailable');
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof payload === 'object' && payload !== null
      ? (payload as { error?: { code?: unknown; messageKey?: unknown; params?: unknown } }).error
      : undefined;
    const code = typeof error?.code === 'string' ? error.code : null;
    if (response.status === 401) clientConfig.onUnauthorized();
    if (response.status === 503 || code === 'AUTH_UNAVAILABLE') clientConfig.onAuthUnavailable();
    throw new ApiRequestError(
      typeof error?.messageKey === 'string' ? error.messageKey : 'api.error.internal',
      typeof error?.params === 'object' && error.params !== null ? error.params as Record<string, unknown> : {},
      response.status,
      code,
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
