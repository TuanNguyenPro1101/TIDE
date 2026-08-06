import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getSubmissionEvents,
  patchDraftCells,
  refreshConsolidationInputs,
  transitionSubmission,
} from '../src/features/submissions/api';

const submissionId = '00000000-0000-4000-8000-000000000901';

describe('submission API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends many edited cells and their reasons in one request', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        submissionId,
        cells: [
          {
            sheetName: 'Cash Flow',
            cellRef: 'B10',
            rawValue: '100',
            valueType: 'NUMBER',
            updatedBy: 'dev-user',
            updatedAt: '2026-01-31T08:00:00.000Z',
          },
          {
            sheetName: 'Cash Flow',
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
        { sheetName: 'Cash Flow', cellRef: 'B10', rawValue: '100', valueType: 'NUMBER' },
        {
          sheetName: 'Cash Flow',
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
        { sheetName: 'Cash Flow', cellRef: 'B10', rawValue: '100', valueType: 'NUMBER' },
        {
          sheetName: 'Cash Flow',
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
          entityId: '00000000-0000-4000-8000-000000000102',
          periodId: '00000000-0000-4000-8000-000000000321',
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
          comment: 'Please explain the changed coefficient.',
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
          comment: 'Unverified coefficient needs confirmation before resubmission.',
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
});
