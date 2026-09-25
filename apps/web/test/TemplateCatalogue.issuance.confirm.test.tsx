// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TemplateCatalogue } from '../src/features/templates/TemplateCatalogue';
import { configureApiClient, resetApiClient } from '../src/features/submissions/api';

/**
 * BRIEF-U3: the issue dialog must not issue on one careless click. Every
 * fixture below states the wrong implementation it rejects, per the brief's
 * acceptance table. `TemplateCatalogue.issuance.test.tsx` (BRIEF-U2) keeps the
 * gating and single-field fixtures; this file adds the two-step confirm, the
 * grain-aware period label and the hierarchy-scoped unit list.
 */

const ids = {
  template: '00000000-0000-4000-8000-0000000a0001',
  versionPublished: '00000000-0000-4000-8000-0000000a0002',
  scopedTemplate: '00000000-0000-4000-8000-0000000a0003',
  versionScoped: '00000000-0000-4000-8000-0000000a0004',
  root: '00000000-0000-4000-8000-0000000a0010',
  unitA: '00000000-0000-4000-8000-0000000a0011',
  unitB: '00000000-0000-4000-8000-0000000a0012',
  unitC: '00000000-0000-4000-8000-0000000a0013',
  unitA1: '00000000-0000-4000-8000-0000000a0014',
  unitE: '00000000-0000-4000-8000-0000000a0015',
  periodOld: '00000000-0000-4000-8000-0000000a0020',
  periodNew: '00000000-0000-4000-8000-0000000a0021',
  periodScoped: '00000000-0000-4000-8000-0000000a0022',
  periodMonth: '00000000-0000-4000-8000-0000000a0023',
  periodQuarter: '00000000-0000-4000-8000-0000000a0024',
  periodYear: '00000000-0000-4000-8000-0000000a0025',
  periodDay: '00000000-0000-4000-8000-0000000a0026',
  periodWeek: '00000000-0000-4000-8000-0000000a0027',
  scenario: '00000000-0000-4000-8000-0000000a0030',
  hv: '00000000-0000-4000-8000-0000000a0040',
  hvDraft: '00000000-0000-4000-8000-0000000a0041',
  hvV1: '00000000-0000-4000-8000-0000000a0042',
  hvV2: '00000000-0000-4000-8000-0000000a0043',
} as const;

type EntityRef = { id: string; code: string; name: string };

const root: EntityRef = { id: ids.root, code: 'ROOT', name: 'Đơn vị gốc' };
const unitA: EntityRef = { id: ids.unitA, code: 'UNIT_A', name: 'Đơn vị A' };
const unitB: EntityRef = { id: ids.unitB, code: 'UNIT_B', name: 'Đơn vị B' };
const unitC: EntityRef = { id: ids.unitC, code: 'UNIT_C', name: 'Đơn vị C' };
const unitA1: EntityRef = { id: ids.unitA1, code: 'UNIT_A1', name: 'Đơn vị A1' };
const unitE: EntityRef = { id: ids.unitE, code: 'UNIT_E', name: 'Đơn vị E' };

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

// Written parent→child, per the brief's convention.
function edge(parent: EntityRef, child: EntityRef) {
  return {
    childEntityId: child.id,
    childCode: child.code,
    childName: child.name,
    parentEntityId: parent.id,
    parentCode: parent.code,
    parentName: parent.name,
    ownershipPct: '1.0000',
    method: 'FULL',
  };
}

function entityRow(entity: EntityRef) {
  return { entityId: entity.id, code: entity.code, name: entity.name, entityType: 'MEMBER_UNIT', validFrom: '2026-01-01', validTo: null };
}

function unscopedTemplatesPayload() {
  return {
    templates: [{
      templateId: ids.template,
      code: 'CASHFLOW_2027',
      name: 'Dòng tiền',
      versions: [
        { tvId: ids.versionPublished, versionNo: 1, status: 'PUBLISHED', publishedAt: '2026-02-01T00:00:00.000Z', issuanceScope: null },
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
          periodId: ids.periodScoped,
          // A period code no parser could read (the second review round's
          // fix): the label must come from `data.periods`, not this string.
          periodCode: 'SCOPE-X',
        },
      }],
    }],
  };
}

function administration(overrides: {
  entities?: unknown[];
  hierarchyVersions?: unknown[];
  periods?: unknown[];
}) {
  return {
    entities: overrides.entities ?? [],
    hierarchyVersions: overrides.hierarchyVersions ?? [],
    users: [],
    periods: overrides.periods ?? [],
    workingCalendar: [],
    scenarios: [{ scenarioId: ids.scenario, code: 'PLAN', kind: 'PLAN' }],
  };
}

function issuanceResult(issuedCount: number, skippedCount: number) {
  return {
    issued: Array.from({ length: issuedCount }, (_, index) => ({
      submissionId: `00000000-0000-4000-8000-0000000b${String(index).padStart(4, '0')}`,
      entityId: ids.unitA,
      kind: 'UNIT',
      state: 'DRAFT',
      dueAt: '2026-04-10T00:00:00.000Z',
    })),
    skipped: Array.from({ length: skippedCount }, () => ({
      entityId: ids.unitB,
      kind: 'UNIT',
      reason: 'ALREADY_ISSUED',
    })),
  };
}

async function openIssueDialog() {
  await screen.findByRole('heading', { name: 'Mẫu biểu' });
  fireEvent.click(screen.getByRole('button', { name: 'Phát hành kỳ' }));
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

describe('issue dialog — no default period', () => {
  it('opens with no period selected and the submit button disabled; choosing a period enables it — rejects defaulting to the newest period, or to any period', async () => {
    const singleHv = { hvId: ids.hv, code: 'DEMO', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [edge(root, unitA)] };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        entities: [entityRow(root), entityRow(unitA)],
        hierarchyVersions: [singleHv],
        periods: [
          { periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodNew, grain: 'QUARTER', code: '2026-Q2', startDate: '2026-04-01', endDate: '2026-06-30', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
        ],
      }))));

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    const periodSelect = await screen.findByRole('combobox', { name: 'Kỳ' });
    expect((periodSelect as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('option', { name: 'Chọn kỳ' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Phát hành' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(periodSelect, { target: { value: ids.periodOld } });
    expect((screen.getByRole('button', { name: 'Phát hành' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('issue dialog — grain-aware period labels', () => {
  it('renders labels from grain and start date, never from a code a parser could read', async () => {
    const singleHv = { hvId: ids.hv, code: 'DEMO', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [] };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        hierarchyVersions: [singleHv],
        periods: [
          // The quarter digit in the code (Q1) disagrees with the start
          // month (October) on purpose — the label must come from the date.
          { periodId: ids.periodMonth, grain: 'MONTH', code: 'M-A', startDate: '2026-03-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodQuarter, grain: 'QUARTER', code: 'Q1-FY27', startDate: '2026-10-01', endDate: '2026-12-31', fiscalYear: 2027, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodYear, grain: 'YEAR', code: 'FY-X', startDate: '2026-01-01', endDate: '2026-12-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodDay, grain: 'DAY', code: 'D-X', startDate: '2026-03-05', endDate: '2026-03-05', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodWeek, grain: 'WEEK', code: 'W-9', startDate: '2026-03-02', endDate: '2026-03-08', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
        ],
      }))));

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();
    await screen.findByRole('combobox', { name: 'Kỳ' });

    expect(screen.getByRole('option', { name: 'Tháng 03/2026' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Quý 4/2026' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Năm 2026' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Ngày 05/03/2026' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'W-9' })).toBeTruthy();
  });
});

describe('issue dialog — two-step confirm', () => {
  it('pressing Phát hành only opens the review step; Xác nhận phát hành then posts once, with the chosen fields and the older of two periods — rejects a single-click issue, a double post, or posting a default while displaying the choice', async () => {
    const singleHv = { hvId: ids.hv, code: 'DEMO', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [edge(root, unitA)] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        entities: [entityRow(root), entityRow(unitA)],
        hierarchyVersions: [singleHv],
        periods: [
          { periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodNew, grain: 'QUARTER', code: '2026-Q2', startDate: '2026-04-01', endDate: '2026-06-30', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
        ],
      })))
      .mockResolvedValueOnce(response(issuanceResult(1, 0)));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    const entitySelect = await screen.findByRole('combobox', { name: 'Đơn vị' });
    fireEvent.change(entitySelect, { target: { value: ids.unitA } });
    const periodSelect = screen.getByRole('combobox', { name: 'Kỳ' });
    fireEvent.change(periodSelect, { target: { value: ids.periodOld } });

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    await screen.findByRole('button', { name: 'Xác nhận phát hành' });
    // After awaiting pending promises, no issuance request has fired yet —
    // only the two administration GETs from render.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Two rapid clicks must still post once.
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phát hành' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phát hành' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));

    const issuanceCall = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(issuanceCall[0]).toBe('/api/issuances');
    const body = JSON.parse(String(issuanceCall[1].body)) as Record<string, unknown>;
    expect(body.periodId).toBe(ids.periodOld);
    expect(body.entityId).toBe(ids.unitA);
    expect(body.hvId).toBe(ids.hv);
  });

  it('Quay lại restores the fields with the unit and period still selected, and posts nothing — rejects a back button that resets the form', async () => {
    const singleHv = { hvId: ids.hv, code: 'DEMO', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [edge(root, unitA)] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        entities: [entityRow(root), entityRow(unitA)],
        hierarchyVersions: [singleHv],
        periods: [
          { periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
          { periodId: ids.periodNew, grain: 'QUARTER', code: '2026-Q2', startDate: '2026-04-01', endDate: '2026-06-30', fiscalYear: 2026, parentPeriodId: null, isClosed: false },
        ],
      })));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    const entitySelect = await screen.findByRole('combobox', { name: 'Đơn vị' });
    fireEvent.change(entitySelect, { target: { value: ids.unitA } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Kỳ' }), { target: { value: ids.periodNew } });

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    await screen.findByRole('button', { name: 'Quay lại' });
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));

    const restoredEntitySelect = await screen.findByRole('combobox', { name: 'Đơn vị' });
    expect((restoredEntitySelect as HTMLSelectElement).value).toBe(ids.unitA);
    expect((screen.getByRole('combobox', { name: 'Kỳ' }) as HTMLSelectElement).value).toBe(ids.periodNew);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('issue dialog — hierarchy-scoped unit list and counts', () => {
  it('counts and offers only the selected ACTIVE version\'s members — rejects entities.length, edges.length, a fixed "1 consolidated", or reading hierarchyVersions[0]', async () => {
    const activeVersion = {
      hvId: ids.hv,
      code: 'ACTIVE_2026',
      status: 'ACTIVE',
      validFrom: '2026-01-01',
      validTo: null,
      edges: [edge(root, unitA), edge(root, unitB), edge(unitA, unitA1)],
    };
    // The newest entry in the list is a DRAFT decoy — a hierarchy version
    // status the database cannot even hold as RETIRED (0002_master_data.sql:44).
    const draftDecoy = {
      hvId: ids.hvDraft,
      code: 'DRAFT_2027',
      status: 'DRAFT',
      validFrom: '2027-01-01',
      validTo: null,
      edges: [edge(root, unitA), edge(root, unitE)],
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        entities: [entityRow(root), entityRow(unitA), entityRow(unitB), entityRow(unitA1), entityRow(unitE)],
        hierarchyVersions: [draftDecoy, activeVersion],
        periods: [{ periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false }],
      })));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    await screen.findByRole('combobox', { name: 'Đơn vị' });
    expect(screen.queryByRole('option', { name: 'UNIT_E · Đơn vị E' })).toBeNull();

    fireEvent.change(screen.getByRole('combobox', { name: 'Kỳ' }), { target: { value: ids.periodOld } });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    expect(await screen.findByText('Sẽ tạo 4 hồ sơ đơn vị và 2 hồ sơ hợp nhất.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Đơn vị' }), { target: { value: ids.unitA } });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    expect(await screen.findByText('Sẽ tạo 1 hồ sơ cho Đơn vị A.')).toBeTruthy();
  });

  it('switching the hierarchy version resets a non-member unit and recomputes counts and the posted hvId — rejects never resetting, counting from the first ACTIVE version, or posting the first version\'s id', async () => {
    const v1 = { hvId: ids.hvV1, code: 'V1_2026', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [edge(root, unitA), edge(root, unitB)] };
    const v2 = { hvId: ids.hvV2, code: 'V2_2026', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [edge(root, unitC)] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        entities: [entityRow(root), entityRow(unitA), entityRow(unitB), entityRow(unitC)],
        hierarchyVersions: [v1, v2],
        periods: [{ periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false }],
      })))
      .mockResolvedValueOnce(response(issuanceResult(2, 0)));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    fireEvent.change(await screen.findByRole('combobox', { name: 'Đơn vị' }), { target: { value: ids.unitB } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Kỳ' }), { target: { value: ids.periodOld } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Sơ đồ tổ chức' }), { target: { value: ids.hvV2 } });

    expect((screen.getByRole('combobox', { name: 'Đơn vị' }) as HTMLSelectElement).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    expect(await screen.findByText('Sẽ tạo 2 hồ sơ đơn vị và 1 hồ sơ hợp nhất.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phát hành' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const issuanceCall = fetchMock.mock.calls[2] as [string, RequestInit];
    const body = JSON.parse(String(issuanceCall[1].body)) as Record<string, unknown>;
    expect(body.hvId).toBe(ids.hvV2);
    expect('entityId' in body).toBe(false);
  });

  it('a selected ACTIVE version with no edges disables the confirm and says there is nothing to issue — rejects a summary of "0" that still posts', async () => {
    const emptyVersion = { hvId: ids.hv, code: 'EMPTY_2026', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(unscopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        hierarchyVersions: [emptyVersion],
        periods: [{ periodId: ids.periodOld, grain: 'QUARTER', code: '2026-Q1', startDate: '2026-01-01', endDate: '2026-03-31', fiscalYear: 2026, parentPeriodId: null, isClosed: false }],
      })));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    fireEvent.change(await screen.findByRole('combobox', { name: 'Kỳ' }), { target: { value: ids.periodOld } });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));

    expect(await screen.findByText('Sơ đồ tổ chức này chưa có đơn vị nào để phát hành.')).toBeTruthy();
    const confirmButton = screen.getByRole('button', { name: 'Xác nhận phát hành' });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(confirmButton);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('issue dialog — scoped version, two-step confirm', () => {
  it('a period code a parser could not read still shows the grain-aware label in the notice and the summary, and the summary says 1 submission — rejects skipping the confirmation, or a label parsed from scope.periodCode', async () => {
    const someHv = { hvId: ids.hv, code: 'DEMO', status: 'ACTIVE', validFrom: '2026-01-01', validTo: null, edges: [] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(scopedTemplatesPayload()))
      .mockResolvedValueOnce(response(administration({
        hierarchyVersions: [someHv],
        periods: [{ periodId: ids.periodScoped, grain: 'QUARTER', code: 'SCOPE-X', startDate: '2026-07-01', endDate: '2026-09-30', fiscalYear: 2026, parentPeriodId: null, isClosed: false }],
      })));
    vi.stubGlobal('fetch', fetchMock);

    render(<TemplateCatalogue onOpenVersion={vi.fn()} roleCode="PARENT_APPROVER" />);
    await openIssueDialog();

    await screen.findByText('Biểu mẫu này đã được sinh riêng cho Đơn vị A, kỳ Quý 3/2026.');

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    // The scoped version goes through the same review step — it must not post yet.
    await screen.findByRole('button', { name: 'Xác nhận phát hành' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(screen.getByText('Sẽ tạo 1 hồ sơ cho Đơn vị A.')).toBeTruthy();
    expect(screen.getAllByText('Quý 3/2026').length).toBeGreaterThan(0);
  });
});
