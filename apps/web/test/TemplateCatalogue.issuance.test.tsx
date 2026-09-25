// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TemplateCatalogue } from '../src/features/templates/TemplateCatalogue';
import { configureApiClient, resetApiClient } from '../src/features/submissions/api';

/**
 * BRIEF-U2: the issue-a-period dialog on the template catalogue row. Every
 * fixture below states the wrong implementation it rejects, per the brief's
 * acceptance table.
 */

const ids = {
  template: '00000000-0000-4000-8000-000000000901',
  versionDraft: '00000000-0000-4000-8000-000000000911',
  versionPublished: '00000000-0000-4000-8000-000000000912',
  scopedTemplate: '00000000-0000-4000-8000-000000000902',
  versionScoped: '00000000-0000-4000-8000-000000000921',
  unitA: '00000000-0000-4000-8000-000000000931',
  unitB: '00000000-0000-4000-8000-000000000932',
  periodOld: '00000000-0000-4000-8000-000000000941',
  periodNew: '00000000-0000-4000-8000-000000000942',
  scenario: '00000000-0000-4000-8000-000000000951',
  hv: '00000000-0000-4000-8000-000000000961',
} as const;

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function unscopedTemplatesPayload() {
  return {
    templates: [{
      templateId: ids.template,
      code: 'CASHFLOW_2026',
      name: 'Dòng tiền',
      versions: [
        { tvId: ids.versionDraft, versionNo: 1, status: 'DRAFT', publishedAt: null, issuanceScope: null },
        { tvId: ids.versionPublished, versionNo: 2, status: 'PUBLISHED', publishedAt: '2026-02-01T00:00:00.000Z', issuanceScope: null },
      ],
    }],
  };
}

function scopedTemplatesPayload() {
  return {
    templates: [{
      templateId: ids.scopedTemplate,
      code: 'OBJECTIVE_RESULT',
      name: 'Kết quả mục tiêu',
      versions: [{
        tvId: ids.versionScoped,
        versionNo: 1,
        status: 'PUBLISHED',
        publishedAt: '2026-02-01T00:00:00.000Z',
        issuanceScope: {
          entityId: ids.unitA,
          entityCode: 'UNIT_A',
          entityName: 'Đơn vị A',
          periodId: ids.periodOld,
          periodCode: '2026-Q1',
        },
      }],
    }],
  };
}

function administrationPayload() {
  return {
    entities: [
      { entityId: ids.unitA, code: 'UNIT_A', name: 'Đơn vị A', entityType: 'MEMBER_UNIT', validFrom: '2026-01-01', validTo: null },
      { entityId: ids.unitB, code: 'UNIT_B', name: 'Đơn vị B', entityType: 'MEMBER_UNIT', validFrom: '2026-01-01', validTo: null },
    ],
    hierarchyVersions: [
      {
        hvId: ids.hv,
        code: 'DEMO_2026',
        status: 'ACTIVE',
        validFrom: '2026-01-01',
        validTo: null,
        // BRIEF-U3 #3: the unit select is built from the version's own edges,
        // never from `entities` — an edge is required for unitA to be offered.
        edges: [{
          childEntityId: ids.unitB,
          childCode: 'UNIT_B',
          childName: 'Đơn vị B',
          parentEntityId: ids.unitA,
          parentCode: 'UNIT_A',
          parentName: 'Đơn vị A',
          ownershipPct: '1.0000',
          method: 'FULL',
        }],
      },
    ],
    users: [],
    // Deliberately out of order — the dialog must sort newest first rather
    // than trust the administration response's own order.
    periods: [
      { periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
      { periodId: ids.periodNew, grain: 'QUARTER', code: '2026-Q2', startDate: '2026-04-01', endDate: '2026-06-30', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
    ],
    workingCalendar: [],
    scenarios: [{ scenarioId: ids.scenario, code: 'PLAN', kind: 'PLAN' }],
  };
}

function issuanceResult(issuedCount: number, skippedCount: number) {
  return {
    issued: Array.from({ length: issuedCount }, (_, index) => ({
      submissionId: `00000000-0000-4000-8000-0000000a${String(index).padStart(4, '0')}`,
      entityId: ids.unitA,
      kind: 'UNIT',
      state: 'DRAFT',
      dueAt: '2026-04-10T00:00:00.000Z',
    })),
    skipped: Array.from({ length: skippedCount }, (_, index) => ({
      entityId: ids.unitB,
      kind: 'UNIT',
      reason: 'ALREADY_ISSUED',
    })),
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetApiClient();
});

beforeEach(() => {
  configureApiClient({
    baseUrl: '/api',
    getAccessToken: () => 'test-token',
    onUnauthorized: vi.fn(),
    onAuthUnavailable: vi.fn(),
  });
});

describe('issue-a-period dialog', () => {
  it('shows the action only to a PARENT_APPROVER on a PUBLISHED row — rejects a button the server will refuse', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(unscopedTemplatesPayload())));
    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });

    // Exactly one PUBLISHED row exists; the DRAFT row must carry no action.
    expect(screen.getAllByRole('button', { name: 'Phát hành kỳ' })).toHaveLength(1);
  });

  it('hides the action from a UNIT_APPROVER even on a PUBLISHED row', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(unscopedTemplatesPayload())));
    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="UNIT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });

    expect(screen.queryByRole('button', { name: 'Phát hành kỳ' })).toBeNull();
  });

  it('hides the action with no role known at all', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(unscopedTemplatesPayload())));
    render(<TemplateCatalogue onOpenVersion={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });

    expect(screen.queryByRole('button', { name: 'Phát hành kỳ' })).toBeNull();
  });

  it('posts no entityId for "tất cả đơn vị" — rejects sending the string "ALL"', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administrationPayload()))
      .mockResolvedValueOnce(response(issuanceResult(0, 0)));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành kỳ' }));
    const periodSelect = await screen.findByRole('combobox', { name: 'Kỳ' });
    // BRIEF-U3 #1: an unscoped version opens with no period chosen.
    fireEvent.change(periodSelect, { target: { value: ids.periodNew } });

    // BRIEF-U3 #4: "Phát hành" now only opens the review step.
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    await screen.findByRole('button', { name: 'Xác nhận phát hành' });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phát hành' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const issuanceCall = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(issuanceCall[0]).toBe('/api/issuances');
    const body = JSON.parse(String(issuanceCall[1].body)) as Record<string, unknown>;
    expect('entityId' in body).toBe(false);
  });

  it('posts the chosen unit\'s id — rejects always sending an id regardless of the selection', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administrationPayload()))
      .mockResolvedValueOnce(response(issuanceResult(1, 0)));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành kỳ' }));
    const entitySelect = await screen.findByRole('combobox', { name: 'Đơn vị' });
    fireEvent.change(entitySelect, { target: { value: ids.unitA } });
    const periodSelect = screen.getByRole('combobox', { name: 'Kỳ' });
    fireEvent.change(periodSelect, { target: { value: ids.periodNew } });

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    await screen.findByRole('button', { name: 'Xác nhận phát hành' });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phát hành' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const issuanceCall = fetchMock.mock.calls[2] as [string, RequestInit];
    const body = JSON.parse(String(issuanceCall[1].body)) as Record<string, unknown>;
    expect(body.entityId).toBe(ids.unitA);
  });

  it('opens a scoped version with its unit and period fixed and read-only — rejects a dialog that lets the founder choose a mismatched combination', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(scopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administrationPayload()));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành kỳ' }));

    // BRIEF-U3 #2: the label states the grain, from `data.periods`, not the raw code.
    await screen.findByText('Biểu mẫu này đã được sinh riêng cho Đơn vị A, kỳ Quý 1/2026.');
    // No entity or period select is offered — the scope is fixed, not a choice.
    expect(screen.queryByRole('combobox', { name: 'Đơn vị' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Kỳ' })).toBeNull();
  });

  it('reports both the issued and the skipped counts on success — rejects hiding that nothing new was issued', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administrationPayload()))
      .mockResolvedValueOnce(response(issuanceResult(3, 24)));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành kỳ' }));
    const periodSelect = await screen.findByRole('combobox', { name: 'Kỳ' });
    fireEvent.change(periodSelect, { target: { value: ids.periodNew } });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận phát hành' }));

    expect(await screen.findByText('Đã phát hành: 3 hồ sơ.')).toBeTruthy();
    expect(screen.getByText('Đã bỏ qua (đã phát hành trước đó): 24 hồ sơ.')).toBeTruthy();
  });

  it('shows the working-calendar refusal instead of swallowing it and closing the dialog', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administrationPayload()))
      .mockResolvedValueOnce(response({
        error: {
          code: 'CALENDAR_UNAVAILABLE',
          messageKey: 'submission.error.calendarUnavailable',
          params: {},
        },
      }, 422));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành kỳ' }));
    const periodSelect = await screen.findByRole('combobox', { name: 'Kỳ' });
    fireEvent.change(periodSelect, { target: { value: ids.periodNew } });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận phát hành' }));

    expect(await screen.findByText('Lịch làm việc chưa đủ dữ liệu để tính hạn xử lý.')).toBeTruthy();
    // The dialog is still open — the confirm did not close it out from under the error.
    expect(screen.getByRole('dialog', { name: 'Phát hành kỳ' })).toBeTruthy();
  });
});
