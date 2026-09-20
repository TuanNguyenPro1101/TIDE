import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submissionStates } from '@tide/shared';

import {
  configureApiClient,
  createExport,
  downloadExportFile,
  getExportStatus,
  getIssuanceProgress,
  getIssuancePeriods,
  getSubmissionEvents,
  listSubmissions,
  patchDraftCells,
  refreshConsolidationInputs,
  reviseSubmission,
  resetApiClient,
  transitionSubmission,
} from '../src/features/submissions/api';
import { getAdministration } from '../src/features/administration/api';

const submissionId = '00000000-0000-4000-8000-000000000901';

describe('submission API client', () => {
  beforeEach(() => {
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => 'test-token',
      onUnauthorized: vi.fn(),
      onAuthUnavailable: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetApiClient();
  });

  it('adds the in-memory access token at the single API boundary', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ items: [], page: 1, pageSize: 200, total: 0, nextPage: null }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => 'memory-only-token',
      onUnauthorized: vi.fn(),
      onAuthUnavailable: vi.fn(),
    });

    await listSubmissions();

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer memory-only-token');
  });

  it('reads the period progress board with its period and scenario query', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        periodId: '00000000-0000-4000-8000-000000000321',
        scenarioId: '00000000-0000-4000-8000-000000000601',
        items: [],
        summary: submissionStates.map((state) => ({ state, count: 0 })),
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await getIssuanceProgress(
      '00000000-0000-4000-8000-000000000321',
      '00000000-0000-4000-8000-000000000601',
    );

    expect(result.summary.map((entry) => entry.state).sort()).toEqual([...submissionStates].sort());

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/issuances/progress?periodId=00000000-0000-4000-8000-000000000321&scenarioId=00000000-0000-4000-8000-000000000601',
    );
  });

  it('reads only periods issued for the progress board', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        periods: [{
          periodId: '00000000-0000-4000-8000-000000000321',
          code: '2026-01',
          scenarioId: '00000000-0000-4000-8000-000000000601',
          issuedAt: '2026-01-05T01:00:00.000Z',
          hasApprovedData: true,
        }],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await getIssuancePeriods();

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/issuances/periods');
  });

  it('passes the selected calendar month to administration', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        entities: [],
        hierarchyVersions: [],
        users: [],
        periods: [],
        workingCalendar: [],
        scenarios: [],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await getAdministration('2026-03');

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/administration?month=2026-03');
  });

  it('clears the session on 401 without retrying the expired request', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'REQUEST_CONTEXT_INVALID', messageKey: 'api.error.requestContextInvalid', params: {} },
      }),
    }));
    const onUnauthorized = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => 'expired-token',
      onUnauthorized,
      onAuthUnavailable: vi.fn(),
    });

    await expect(listSubmissions()).rejects.toMatchObject({ status: 401, code: 'REQUEST_CONTEXT_INVALID' });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the session on AUTH_UNAVAILABLE and exposes an explicit retry signal', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({
        error: { code: 'AUTH_UNAVAILABLE', messageKey: 'api.error.authUnavailable', params: {} },
      }),
    }));
    const onUnauthorized = vi.fn();
    const onAuthUnavailable = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => 'still-valid-in-memory-token',
      onUnauthorized,
      onAuthUnavailable,
    });

    await expect(listSubmissions()).rejects.toMatchObject({ status: 503, code: 'AUTH_UNAVAILABLE' });
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(onAuthUnavailable).toHaveBeenCalledTimes(1);
  });

  it('sends many edited cells and their reasons in one request', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        submissionId,
        cells: [
          {
            sheetName: 'Dòng tiền',
            cellRef: 'B10',
            rawValue: '100',
            valueType: 'NUMBER',
            updatedBy: 'dev-user',
            updatedAt: '2026-01-31T08:00:00.000Z',
          },
          {
            sheetName: 'Dòng tiền',
            cellRef: 'B11',
            rawValue: '200',
            valueType: 'NUMBER',
            updatedBy: 'dev-user',
            updatedAt: '2026-01-31T08:00:00.000Z',
          },
        ],
        updatedAt: '2026-01-31T08:00:00.000Z',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await patchDraftCells({
      submissionId,
      cells: [
        { sheetName: 'Dòng tiền', cellRef: 'B10', rawValue: '100', valueType: 'NUMBER' },
        {
          sheetName: 'Dòng tiền',
          cellRef: 'B11',
          rawValue: '200',
          valueType: 'NUMBER',
          reason: 'Đơn vị đã đối chiếu số liệu.',
        },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      submissionId,
      cells: [
        { sheetName: 'Dòng tiền', cellRef: 'B10', rawValue: '100', valueType: 'NUMBER' },
        {
          sheetName: 'Dòng tiền',
          cellRef: 'B11',
          rawValue: '200',
          valueType: 'NUMBER',
          reason: 'Đơn vị đã đối chiếu số liệu.',
        },
      ],
    });
  });

  it('uses the single state-only transition endpoint', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        submission: {
          submissionId,
          tenantId: '00000000-0000-4000-8000-000000000001',
          tvId: '00000000-0000-4000-8000-000000000802',
          templateCode: 'CASHFLOW_DEMO',
          templateName: 'Dòng tiền Demo',
          entityId: '00000000-0000-4000-8000-000000000102',
          entityCode: 'UNIT_A',
          entityName: 'Unit A',
          periodId: '00000000-0000-4000-8000-000000000321',
          periodCode: '2026-01',
          scenarioId: '00000000-0000-4000-8000-000000000601',
          kind: 'UNIT',
          state: 'RETURNED',
          versionNo: 1,
          supersedesId: null,
          isCurrent: true,
          dueAt: null,
          submittedAt: '2026-01-31T08:00:00.000Z',
          createdAt: '2026-01-05T08:00:00.000Z',
        },
        event: {
          eventId: '00000000-0000-4000-8000-000000000902',
          submissionId,
          fromState: 'UNDER_REVIEW',
          toState: 'RETURNED',
          actor: 'reviewer',
          actorName: null,
          comment: 'Please explain the changed coefficient.',
          failureCode: null,
          at: '2026-01-31T08:00:00.000Z',
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await transitionSubmission({
      submissionId,
      target: 'RETURNED',
      comment: 'Please explain the changed coefficient.',
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/submissions/${submissionId}/transition`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      submissionId,
      target: 'RETURNED',
      comment: 'Please explain the changed coefficient.',
    });
  });

  it('opens an approved successor through the dedicated revision endpoint', async () => {
    const successorId = '00000000-0000-4000-8000-000000000904';
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        submission: {
          submissionId: successorId,
          tenantId: '00000000-0000-4000-8000-000000000001',
          tvId: '00000000-0000-4000-8000-000000000802',
          templateCode: 'CASHFLOW_DEMO',
          templateName: 'Dòng tiền Demo',
          entityId: '00000000-0000-4000-8000-000000000102',
          entityCode: 'UNIT_A',
          entityName: 'Unit A',
          periodId: '00000000-0000-4000-8000-000000000321',
          periodCode: '2026-01',
          scenarioId: '00000000-0000-4000-8000-000000000601',
          kind: 'UNIT',
          state: 'DRAFT',
          versionNo: 2,
          supersedesId: submissionId,
          isCurrent: true,
          dueAt: null,
          submittedAt: null,
          createdAt: '2026-09-03T01:00:00.000Z',
        },
        event: {
          eventId: '00000000-0000-4000-8000-000000000905',
          submissionId: successorId,
          fromState: 'APPROVED',
          toState: 'DRAFT',
          actor: 'owner',
          actorName: null,
          comment: 'Corrected forecast assumption.',
          failureCode: null,
          at: '2026-09-03T01:00:00.000Z',
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await reviseSubmission({
      submissionId,
      comment: 'Corrected forecast assumption.',
    });

    expect(result.submission.supersedesId).toBe(submissionId);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/submissions/${submissionId}/revise`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      submissionId,
      comment: 'Corrected forecast assumption.',
    });
  });

  it('reads submission events through the history endpoint', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        submissionId,
        events: [{
          eventId: '00000000-0000-4000-8000-000000000902',
          submissionId,
          fromState: 'UNDER_REVIEW',
          toState: 'RETURNED',
          actor: 'seed-approver',
          actorName: null,
          comment: 'Unverified coefficient needs confirmation before resubmission.',
          failureCode: null,
          at: '2026-01-21T08:00:00.000Z',
        }],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await getSubmissionEvents(submissionId);

    expect(result.events[0]?.actor).toBe('seed-approver');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/submissions/${submissionId}/events`);
  });

  it('refreshes consolidation inputs through the explicit endpoint', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        consolidation: {
          submissionId,
          entityId: '00000000-0000-4000-8000-000000000904',
          hierarchyVersionId: '00000000-0000-4000-8000-000000000201',
          state: 'DRAFT',
          canRefresh: true,
          stale: false,
          readiness: 'WAITING_FOR_UNIT_APPROVALS',
          eligibleCount: 0,
          approvedCount: 0,
          pinnedCount: 0,
          included: [],
          missing: [],
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await refreshConsolidationInputs({ submissionId });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/submissions/${submissionId}/consolidation/refresh`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ submissionId });
  });

  it('queues, polls and downloads an export through the same bearer boundary', async () => {
    const exportId = '00000000-0000-0000-0000-000000000903';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({ exportId, state: 'QUEUED' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          exportId,
          submissionId,
          format: 'XLSX',
          state: 'DONE',
          error: null,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        blob: async () => new Blob(['xlsx']),
      });
    vi.stubGlobal('fetch', fetchMock);
    configureApiClient({
      baseUrl: '/api',
      getAccessToken: () => 'memory-only-token',
      onUnauthorized: vi.fn(),
      onAuthUnavailable: vi.fn(),
    });

    const created = await createExport(submissionId, { format: 'XLSX' });
    const status = await getExportStatus(created.exportId);
    const file = await downloadExportFile(status.exportId);

    expect(status.state).toBe('DONE');
    expect(await file.text()).toBe('xlsx');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer memory-only-token');
    }
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/submissions/${submissionId}/export`);
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ format: 'XLSX' });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(`/api/exports/${exportId}/file`);
  });
});
