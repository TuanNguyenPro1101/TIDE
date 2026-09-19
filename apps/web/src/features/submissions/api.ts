import {
  approveSubmissionResponseSchema,
  cellHistoryResponseSchema,
  createExportRequestSchema,
  createExportResponseSchema,
  exportStatusResponseSchema,
  getSubmissionResponseSchema,
  listSubmissionsResponseSchema,
  patchDraftCellsRequestSchema,
  patchDraftCellsResponseSchema,
  reviseSubmissionRequestSchema,
  reviseSubmissionResponseSchema,
  refreshConsolidationInputsRequestSchema,
  refreshConsolidationInputsResponseSchema,
  submissionEventsResponseSchema,
  submitSubmissionResponseSchema,
  transitionSubmissionRequestSchema,
  transitionSubmissionResponseSchema,
  issuanceProgressResponseSchema,
  issuancePeriodsResponseSchema,
  liquidityReportResponseSchema,
  objectiveReportResponseSchema,
  type IssuancePeriodsResponse,
  type IssuanceProgressResponse,
  type LiquidityReportResponse,
  type ObjectiveReportResponse,
  type CellHistoryResponse,
  type ApproveSubmissionRequest,
  type GetSubmissionResponse,
  type ListSubmissionsResponse,
  type PatchDraftCellsRequest,
  type ReviseSubmissionRequest,
  type ReviseSubmissionResponse,
  type RefreshConsolidationInputsRequest,
  type RefreshConsolidationInputsResponse,
  type SubmissionEventsResponse,
  type SubmitSubmissionRequest,
  type TransitionSubmissionRequest,
  type CreateExportRequest,
  type ExportStatusResponse,
} from '@tide/shared';
import { AuthUnavailableError } from '../../auth-errors';

interface ParseSchema<T> {
  parse(input: unknown): T;
}

export class ApiRequestError extends Error {
  constructor(
    readonly messageKey: string,
    readonly params: Readonly<Record<string, unknown>> = {},
    readonly status = 0,
    readonly code: string | null = null,
    readonly payload: unknown = null,
  ) {
    super(messageKey);
    this.name = 'ApiRequestError';
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken: () => string | null | Promise<string | null>;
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
  let accessToken: string | null;
  try {
    accessToken = await clientConfig.getAccessToken();
  } catch (error: unknown) {
    if (error instanceof AuthUnavailableError) {
      clientConfig.onAuthUnavailable();
      throw new ApiRequestError('api.error.authUnavailable', {}, 503, 'AUTH_UNAVAILABLE');
    }
    throw error;
  }
  if (accessToken === null) {
    throw new ApiRequestError('auth.sessionExpired', {}, 401, 'REQUEST_CONTEXT_INVALID');
  }
  let response: Response;

  try {
    response = await fetch(requestUrl(path), {
      ...init,
      headers: requestHeaders(init, accessToken),
    });
  } catch {
    throw new ApiRequestError('api.error.unavailable');
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw errorFromResponse(response, payload);
  }

  return schema.parse(payload);
}

/**
 * The one browser-to-API boundary. Feature clients use this wrapper instead
 * of recreating token, JSON and auth-unavailable handling.
 */
export function apiRequest<T>(
  path: string,
  schema: ParseSchema<T>,
  init?: RequestInit,
): Promise<T> {
  return request(path, schema, init);
}

function requestHeaders(init: RequestInit | undefined, accessToken: string | null): Headers {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body !== undefined) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  return headers;
}

function errorFromResponse(response: Response, payload: unknown): ApiRequestError {
  const error = typeof payload === 'object' && payload !== null
    ? (payload as { error?: { code?: unknown; messageKey?: unknown; params?: unknown } }).error
    : undefined;
  const code = typeof error?.code === 'string' ? error.code : null;
  if (response.status === 401) clientConfig.onUnauthorized();
  if (code === 'AUTH_UNAVAILABLE') clientConfig.onAuthUnavailable();
  return new ApiRequestError(
    typeof error?.messageKey === 'string' ? error.messageKey : 'api.error.internal',
    typeof error?.params === 'object' && error.params !== null ? error.params as Record<string, unknown> : {},
    response.status,
    code,
    payload,
  );
}

async function requestFile(path: string, init?: RequestInit): Promise<Blob> {
  let accessToken: string | null;
  try {
    accessToken = await clientConfig.getAccessToken();
  } catch (error: unknown) {
    if (error instanceof AuthUnavailableError) {
      clientConfig.onAuthUnavailable();
      throw new ApiRequestError('api.error.authUnavailable', {}, 503, 'AUTH_UNAVAILABLE');
    }
    throw error;
  }
  if (accessToken === null) {
    throw new ApiRequestError('auth.sessionExpired', {}, 401, 'REQUEST_CONTEXT_INVALID');
  }
  let response: Response;
  try {
    response = await fetch(requestUrl(path), {
      ...init,
      headers: requestHeaders(init, accessToken),
    });
  } catch {
    throw new ApiRequestError('api.error.unavailable');
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    throw errorFromResponse(response, payload);
  }
  return response.blob();
}

export function listSubmissions(): Promise<ListSubmissionsResponse> {
  return request('/submissions?page=1&pageSize=200', listSubmissionsResponseSchema);
}

export function getIssuanceProgress(periodId: string, scenarioId: string): Promise<IssuanceProgressResponse> {
  const params = new URLSearchParams({ periodId, scenarioId });
  return request(`/issuances/progress?${params.toString()}`, issuanceProgressResponseSchema);
}

export function getIssuancePeriods(): Promise<IssuancePeriodsResponse> {
  return request('/issuances/periods', issuancePeriodsResponseSchema);
}

export function getLiquidityReport(periodId: string, scenarioId: string): Promise<LiquidityReportResponse> {
  const params = new URLSearchParams({ periodId, scenarioId });
  return request(`/reports/liquidity?${params.toString()}`, liquidityReportResponseSchema);
}

export function getObjectiveReport(
  periodId: string,
  scenarioId: string,
  entityId?: string,
): Promise<ObjectiveReportResponse> {
  const params = new URLSearchParams({ periodId, scenarioId });
  if (entityId) params.set('entityId', entityId);
  return request(`/reports/objectives?${params.toString()}`, objectiveReportResponseSchema);
}

export function getSubmission(submissionId: string): Promise<GetSubmissionResponse> {
  return request(`/submissions/${encodeURIComponent(submissionId)}`, getSubmissionResponseSchema);
}

export function getSubmissionEvents(submissionId: string): Promise<SubmissionEventsResponse> {
  return request(`/submissions/${encodeURIComponent(submissionId)}/events`, submissionEventsResponseSchema);
}

export function getCellHistory(
  submissionId: string,
  sheetName: string,
  cellRef: string,
): Promise<CellHistoryResponse> {
  const params = new URLSearchParams({ sheetName, cellRef });
  return request(
    `/submissions/${encodeURIComponent(submissionId)}/cell-history?${params.toString()}`,
    cellHistoryResponseSchema,
  );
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

export function reviseSubmission(input: ReviseSubmissionRequest): Promise<ReviseSubmissionResponse> {
  const parsed = reviseSubmissionRequestSchema.parse(input);
  return request(
    `/submissions/${encodeURIComponent(parsed.submissionId)}/revise`,
    reviseSubmissionResponseSchema,
    { method: 'POST', body: JSON.stringify(parsed) },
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

export function createExport(submissionId: string, input: CreateExportRequest) {
  const parsed = createExportRequestSchema.parse(input);
  return request(
    `/submissions/${encodeURIComponent(submissionId)}/export`,
    createExportResponseSchema,
    { method: 'POST', body: JSON.stringify(parsed) },
  );
}

export function getExportStatus(exportId: string): Promise<ExportStatusResponse> {
  return request(`/exports/${encodeURIComponent(exportId)}`, exportStatusResponseSchema);
}

export function downloadExportFile(exportId: string): Promise<Blob> {
  return requestFile(`/exports/${encodeURIComponent(exportId)}/file`);
}
