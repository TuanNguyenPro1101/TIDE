// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  administrationResponseSchema,
  liquidityReportResponseSchema,
  objectiveReportResponseSchema,
  submissionSummarySchema,
} from '@tide/shared';
import i18n, { resources } from '../src/i18n';
import { expandAllGroups } from './expand-groups';
import { LiquidityReportTable } from '../src/features/reports/LiquidityReport';

vi.mock('@tide/grid', () => ({
  formatGridNumber: (value: number) => value.toLocaleString('vi-VN'),
  Grid: ({ onSelectionChanged, reasonRows = [], workbook }: {
    reasonRows?: readonly { ariaLabel: string; label: string; reason: string | null; editable: boolean }[];
    workbook?: { sheets: readonly { cells: readonly { value?: unknown; addr?: { sheet: string } }[] }[] };
    onSelectionChanged?: (addr: { sheet: string; row: number; col: number } | null) => void;
  }) => (
    <div data-testid="mock-grid">
      {workbook?.sheets.flatMap((sheet) => sheet.cells).map((cell, index) => <span key={index}>{typeof cell.value === 'string' ? cell.value : null}</span>)}
      {reasonRows.map((row) => <div key={row.ariaLabel}><span>{row.label}</span><textarea aria-label={row.ariaLabel} disabled={!row.editable} value={row.reason ?? ''} readOnly /></div>)}
      <button
        data-testid="select-history-cell"
        onClick={() => onSelectionChanged?.({ sheet: workbook?.sheets[0]?.cells[0]?.addr?.sheet ?? '', row: 8, col: 1 })}
        type="button"
      />
    </div>
  ),
  useSubmissionCellBatch: () => ({
    push: () => undefined,
    flush: () => undefined,
    clear: () => undefined,
  }),
}));

import { App } from '../src/App';
import type { AuthContextValue } from '../src/auth';

const testAuth: AuthContextValue = {
  status: 'authenticated',
  errorKey: null,
  serviceUnavailable: false,
  apiBaseUrl: '/api',
  getAccessToken: () => 'test-access-token',
  expireSession: vi.fn(),
  markAuthUnavailable: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  retryAuthAvailability: vi.fn(async () => undefined),
};

const IDs = {
  tenant: '00000000-0000-4000-8000-000000000001',
  tv: '00000000-0000-4000-8000-000000000802',
  scenario: '00000000-0000-4000-8000-000000000601',
  period: '00000000-0000-4000-8000-000000000321',
  quarter: '00000000-0000-4000-8000-000000000311',
  unitA: '00000000-0000-4000-8000-000000000102',
  unitB: '00000000-0000-4000-8000-000000000103',
  unitC: '00000000-0000-4000-8000-000000000104',
  unitP: '00000000-0000-4000-8000-000000000101',
} as const;

const states = ['DRAFT', 'RETURNED', 'UNDER_REVIEW', 'APPROVED'] as const;
const submissionIds = states.map((_, index) => `00000000-0000-4000-8000-00000000090${index + 1}`);

function summary(index: number) {
  return submissionSummarySchema.parse({
    submissionId: submissionIds[index],
    tenantId: IDs.tenant,
    tvId: IDs.tv,
    templateCode: 'CASHFLOW_DEMO',
    templateName: 'Dòng tiền Demo',
    entityId: [IDs.unitA, IDs.unitB, IDs.unitC, IDs.unitP][index],
    entityCode: ['UNIT_A', 'UNIT_B', 'UNIT_C', 'PARENT'][index],
    entityName: ['Đơn vị A', 'Đơn vị B', 'Đơn vị C', 'Tổng công ty'][index],
    periodId: IDs.period,
    periodCode: '2026-01',
    scenarioId: IDs.scenario,
    kind: 'UNIT',
    state: states[index],
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: '2026-02-05T01:00:00.000Z',
    submittedAt: index === 0 ? null : '2026-01-21T01:00:00.000Z',
    createdAt: '2026-01-05T01:00:00.000Z',
  });
}

function detail(index: number) {
  const current = summary(index);
  const editable = current.state === 'DRAFT' || current.state === 'RETURNED';
  return {
    submission: current,
    cells: [],
    legalNextStates: current.state === 'DRAFT'
      ? ['PROCESSING', 'CANCELLED']
      : current.state === 'RETURNED'
        ? ['SUBMITTED', 'CANCELLED']
        : current.state === 'UNDER_REVIEW'
          ? ['APPROVED', 'RETURNED', 'CANCELLED']
          : current.state === 'APPROVED'
            ? ['DRAFT']
            : [],
    canEditCells: editable,
    workbook: {
      sheets: [{
        name: 'Dòng tiền',
        cells: [
          { addr: { sheet: 'Dòng tiền', row: 8, col: 0 }, value: 'Số dư đầu kỳ · đối chiếu số liệu nguồn', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 8, col: 1 }, value: 1_000_000_000, locked: !editable, numberFormat: '#,##0' },
          { addr: { sheet: 'Dòng tiền', row: 9, col: 0 }, value: 'Số dư đầu kỳ · kỳ trước', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 9, col: 1 }, value: 2_400_000_000, locked: true, numberFormat: '#,##0' },
          { addr: { sheet: 'Dòng tiền', row: 10, col: 0 }, value: 'Số dư đầu kỳ · điều chỉnh', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 10, col: 1 }, value: 600_000_000, locked: !editable, numberFormat: '#,##0' },
          { addr: { sheet: 'Dòng tiền', row: 13, col: 0 }, value: 'Biến động tiền thuần', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 13, col: 1 }, formula: 'B10+B11+B12-B17+B13', value: null, locked: true, numberFormat: '#,##0' },
          { addr: { sheet: 'Dòng tiền', row: 16, col: 0 }, value: 'Tiền chi trong kỳ', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 16, col: 1 }, value: null, locked: !editable, numberFormat: '#,##0' },
          { addr: { sheet: 'Dòng tiền', row: 17, col: 0 }, value: 'Số dư cuối kỳ', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 17, col: 1 }, formula: 'B10+B11+B12-B17', value: null, locked: true, numberFormat: '#,##0' },
          { addr: { sheet: 'Dòng tiền', row: 18, col: 0 }, value: 'Chênh lệch số dư đầu kỳ', locked: true },
          { addr: { sheet: 'Dòng tiền', row: 18, col: 1 }, formula: 'B9-B10', value: null, locked: true, numberFormat: '#,##0' },
        ],
      }],
      values: [],
      platformData: [],
    },
    adjustments: [{
      sheetName: 'Dòng tiền',
      cellRef: 'B11',
      originalValue: 600_000_000,
      draftValue: 600_000_000,
      draftReason: 'Giải trình của đơn vị.',
    }],
    issues: [],
    latestEvent: current.state === 'RETURNED'
      ? {
        eventId: '00000000-0000-4000-8000-000000000999',
        submissionId: current.submissionId,
        fromState: 'UNDER_REVIEW',
        toState: 'RETURNED',
        actor: 'seed-approver',
        actorName: null,
        comment: 'Unverified coefficient needs confirmation before resubmission.',
        failureCode: null,
        at: '2026-01-21T08:00:00.000Z',
      }
      : null,
    approval: null,
    consolidation: null,
  };
}

const listPayload = {
  items: states.map((_, index) => summary(index)),
  page: 1,
  pageSize: 200,
  total: 4,
  nextPage: null,
};

const progressPayload = {
  periodId: IDs.period,
  scenarioId: IDs.scenario,
  items: [
    {
      submissionId: submissionIds[0],
      entityId: IDs.unitA,
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      templateCode: 'CASHFLOW_DEMO',
      templateName: 'Dòng tiền Demo',
      kind: 'UNIT' as const,
      state: 'DRAFT' as const,
      dueAt: '2026-02-05T01:00:00.000Z',
      workingDaysRemaining: -2,
      lastEvent: { actor: 'unit-a', actorName: 'Nguyễn Văn An', at: '2026-01-05T01:00:00.000Z' },
    },
    {
      submissionId: submissionIds[3],
      entityId: IDs.unitP,
      entityCode: 'PARENT',
      entityName: 'Tổng công ty',
      templateCode: 'CASHFLOW_DEMO',
      templateName: 'Dòng tiền Demo',
      kind: 'CONSOLIDATED' as const,
      state: 'APPROVED' as const,
      dueAt: '2026-02-15T01:00:00.000Z',
      workingDaysRemaining: -5,
      lastEvent: { actor: 'parent', actorName: null, at: '2026-01-31T01:00:00.000Z' },
    },
    {
      submissionId: '00000000-0000-4000-8000-000000000914',
      entityId: IDs.unitB,
      entityCode: 'FIXTURE_UNIT_B',
      entityName: 'FIXTURE_UNIT_B',
      templateCode: 'CASHFLOW_DEMO',
      templateName: 'Dòng tiền Demo',
      kind: 'UNIT' as const,
      state: 'CANCELLED' as const,
      dueAt: '2026-02-16T01:00:00.000Z',
      workingDaysRemaining: -7,
      lastEvent: { actor: 'fixture-unit-b', actorName: null, at: '2026-01-30T01:00:00.000Z' },
    },
    {
      submissionId: '00000000-0000-4000-8000-000000000915',
      entityId: IDs.unitC,
      entityCode: 'FIXTURE_UNIT_C',
      entityName: 'FIXTURE_UNIT_C',
      templateCode: 'CASHFLOW_DEMO',
      templateName: 'Dòng tiền Demo',
      kind: 'UNIT' as const,
      state: 'SUBMITTED' as const,
      dueAt: '2026-02-17T01:00:00.000Z',
      workingDaysRemaining: 1,
      lastEvent: { actor: 'fixture-unit-c', actorName: null, at: '2026-01-29T01:00:00.000Z' },
    },
    {
      submissionId: '00000000-0000-4000-8000-000000000916',
      entityId: IDs.unitA,
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      templateCode: 'CASHFLOW_DEMO',
      templateName: 'Dòng tiền Demo',
      kind: 'UNIT' as const,
      state: 'PROCESSING' as const,
      dueAt: '2026-02-18T01:00:00.000Z',
      workingDaysRemaining: 2,
      lastEvent: { actor: 'submitter-fixture', actorName: null, at: '2026-01-29T01:00:00.000Z' },
    },
  ],
  summary: [
    { state: 'DRAFT' as const, count: 1 },
    { state: 'PROCESSING' as const, count: 1 },
    { state: 'SUBMITTED' as const, count: 1 },
    { state: 'UNDER_REVIEW' as const, count: 0 },
    { state: 'RETURNED' as const, count: 0 },
    { state: 'APPROVED' as const, count: 1 },
    { state: 'CANCELLED' as const, count: 1 },
  ],
};

const issuedPeriodsPayload = {
  periods: [
    {
      periodId: IDs.period,
      code: '2026-01',
      scenarioId: IDs.scenario,
      issuedAt: '2026-01-05T01:00:00.000Z',
      hasApprovedData: true,
    },
    {
      periodId: IDs.quarter,
      code: '2026-Q1',
      scenarioId: IDs.scenario,
      issuedAt: '2026-01-05T01:00:00.000Z',
      hasApprovedData: true,
    },
  ],
};

const administrationPayload = administrationResponseSchema.parse({
  entities: [{
    entityId: IDs.unitP,
    code: 'PARENT',
    name: 'Tổng công ty',
    entityType: 'PARENT',
    validFrom: '2026-01-01',
    validTo: null,
  }],
  hierarchyVersions: [{
    hvId: '00000000-0000-4000-8000-000000000201',
    code: 'DEMO_2026',
    status: 'ACTIVE',
    validFrom: '2026-01-01',
    validTo: null,
    edges: [],
  }],
  users: [{
    userId: '00000000-0000-4000-8000-000000000951',
    displayName: 'Nguyễn Văn An',
    entityId: IDs.unitP,
    entityCode: 'PARENT',
    entityName: 'Tổng công ty',
    roleCode: 'PARENT_APPROVER',
    isActive: true,
  }],
  periods: [{
    periodId: IDs.period,
    grain: 'MONTH',
    code: '2026-01',
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    fiscalYear: 2026,
    parentPeriodId: null,
    isClosed: false,
  }],
  workingCalendar: [{
    calDate: '2026-01-01',
    isWorkingDay: false,
    dayType: 'PUBLIC_HOLIDAY',
    officeOpen: null,
    officeClose: null,
  }],
  scenarios: [],
});

const parentProfile = {
  displayName: 'Nguyễn Văn An',
  entityName: 'Tổng công ty',
  entityCode: 'PARENT',
  roleCode: 'PARENT_APPROVER',
};

const unitProfile = {
  displayName: 'Lê Văn Cường',
  entityName: 'Đơn vị B',
  entityCode: 'UNIT_B',
  roleCode: 'UNIT_APPROVER',
};

let profileResponse = parentProfile;

const parentSummary = submissionSummarySchema.parse({
  ...summary(3),
  kind: 'CONSOLIDATED',
  state: 'DRAFT',
  submittedAt: null,
});

const liquidityPeriodIds = Array.from({ length: 6 }, (_, index) => `00000000-0000-4000-8000-00000000032${index + 1}`);
const liquidityReportPayload = liquidityReportResponseSchema.parse({
  periodId: liquidityPeriodIds[0],
  scenarioId: IDs.scenario,
  periods: liquidityPeriodIds.map((periodId, index) => ({
    periodId,
    code: `2026-${String(index + 3).padStart(2, '0')}`,
    periodOffset: index,
  })),
  rows: [
    {
      entityId: IDs.unitA,
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      status: 'REPORTED',
      values: liquidityPeriodIds.map((periodId, index) => ({
        periodId,
        closingBalance: { valueNum: `${5000000000 + (index * 1000000)}.000000000`, currencyCode: 'VND' },
        minimumBuffer: { valueNum: '6000000000.000000000', currencyCode: 'VND' },
        fundingNeed: { valueNum: `${1000000000 - (index * 1000000)}.000000000`, currencyCode: 'VND' },
      })),
    },
    ...[IDs.unitB, IDs.unitC, IDs.unitP].map((entityId, index) => ({
      entityId,
      entityCode: ['UNIT_B', 'UNIT_C', 'PARENT'][index],
      entityName: ['Đơn vị B', 'Đơn vị C', 'Tổng công ty'][index],
      status: 'NOT_REPORTED' as const,
      values: liquidityPeriodIds.map((periodId) => ({
        periodId,
        closingBalance: null,
        minimumBuffer: null,
        fundingNeed: null,
      })),
    })),
  ],
  totals: liquidityPeriodIds.map((periodId) => ({ periodId, fundingNeed: null })),
});

const objectiveReportPayload = objectiveReportResponseSchema.parse({
  periodId: IDs.quarter,
  periodCode: '2026-Q1',
  scenarioId: IDs.scenario,
  summary: {
    objectiveCount: 4,
    linkedObjectiveCount: 2,
    linkedPercent: 50,
    statusCounts: [
      { statusCode: 'Đạt', count: 0 },
      { statusCode: 'Chưa đánh giá', count: 2 },
      { statusCode: 'Đang thực hiện', count: 0 },
      { statusCode: 'Không đạt', count: 2 },
      { statusCode: 'Chưa thực hiện', count: 0 },
      { statusCode: 'Đã hoàn thành', count: 0 },
    ],
  },
  rows: [
    {
      entityId: IDs.unitA,
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      objectiveCount: 2,
      linkedObjectiveCount: 1,
      linkedPercent: 50,
      statusCounts: [
        { statusCode: 'Đạt', count: 0 },
        { statusCode: 'Chưa đánh giá', count: 1 },
        { statusCode: 'Đang thực hiện', count: 0 },
        { statusCode: 'Không đạt', count: 1 },
        { statusCode: 'Chưa thực hiện', count: 0 },
        { statusCode: 'Đã hoàn thành', count: 0 },
      ],
    },
    {
      entityId: IDs.unitB,
      entityCode: 'UNIT_B',
      entityName: 'Đơn vị B',
      objectiveCount: 2,
      linkedObjectiveCount: 1,
      linkedPercent: 50,
      statusCounts: [
        { statusCode: 'Đạt', count: 0 },
        { statusCode: 'Chưa đánh giá', count: 1 },
        { statusCode: 'Đang thực hiện', count: 0 },
        { statusCode: 'Không đạt', count: 1 },
        { statusCode: 'Chưa thực hiện', count: 0 },
        { statusCode: 'Đã hoàn thành', count: 0 },
      ],
    },
  ],
  attention: [
    { entityId: IDs.unitA, entityCode: 'UNIT_A', entityName: 'Đơn vị A', objectiveCode: 'OBJ_SHARED', measure: 'MEASURE_ALPHA', statusCode: 'Không đạt', quarterResult: '30', explanation: 'A alpha explanation' },
    { entityId: IDs.unitB, entityCode: 'UNIT_B', entityName: 'Đơn vị B', objectiveCode: 'OBJ_BETA', measure: 'MEASURE_BETA', statusCode: 'Chưa đánh giá', quarterResult: '80', explanation: 'B beta explanation' },
  ],
  pending: [
    { entityId: IDs.unitC, entityCode: 'UNIT_C', entityName: 'Đơn vị C', reason: 'NOT_SUBMITTED', currentState: 'DRAFT' },
    { entityId: IDs.unitP, entityCode: 'PARENT', entityName: 'Tổng công ty', reason: 'NOT_APPROVED', currentState: 'SUBMITTED' },
  ],
});

function parentConsolidation(stale = false) {
  return {
    submissionId: parentSummary.submissionId,
    entityId: parentSummary.entityId,
    hierarchyVersionId: '00000000-0000-4000-8000-000000000201',
    state: parentSummary.state,
    canRefresh: true,
    stale,
    readiness: stale ? 'STALE' as const : 'WAITING_FOR_UNIT_APPROVALS' as const,
    eligibleCount: 3,
    approvedCount: 1,
    pinnedCount: 1,
    included: [{
      childSubmissionId: submissionIds[2],
      entityId: IDs.unitC,
      entityCode: 'UNIT_C',
      versionNo: 1,
      state: 'APPROVED' as const,
      isCurrent: !stale,
      stale,
    }],
    missing: [
      {
        entityId: IDs.unitA,
        entityCode: 'UNIT_A',
        currentSubmissionId: submissionIds[0],
        currentState: 'DRAFT' as const,
        currentVersionNo: 1,
      },
      {
        entityId: IDs.unitB,
        entityCode: 'UNIT_B',
        currentSubmissionId: submissionIds[1],
        currentState: 'RETURNED' as const,
        currentVersionNo: 1,
      },
    ],
  };
}

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

beforeEach(() => {
  profileResponse = parentProfile;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/submissions?page=')) return response(listPayload);
    if (url.endsWith('/administration')) return response(administrationPayload);
    if (url.endsWith('/me')) return response(profileResponse);
    if (url.endsWith('/issuances/periods')) return response(issuedPeriodsPayload);
    if (url.includes('/issuances/progress?')) return response(progressPayload);
    if (url.includes('/reports/liquidity?')) return response(liquidityReportPayload);
    const id = submissionIds.find((candidate) => url.includes(candidate));
    if (url.endsWith('/events')) return response({ submissionId: id ?? submissionIds[0], events: [] });
    if (init?.method === 'POST') return response({ submission: summary(0), event: { eventId: submissionIds[0], submissionId: submissionIds[0], fromState: 'DRAFT', toState: 'SUBMITTED', actor: 'test', actorName: null, comment: null, failureCode: null, at: '2026-01-22T01:00:00.000Z' } });
    return response(detail(Math.max(0, submissionIds.indexOf(id ?? submissionIds[0]!))));
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('API-backed submission shell', () => {
  // The finding this round exists for: four signed-in windows looked identical,
  // and the only way to tell them apart was to read which rows the queue
  // returned. The avatar letter has to be the user's before anyone hovers, so
  // this asserts it with no interaction at all. The fallback letter is 'T';
  // this fixture's is 'L', or the assertion could not tell them apart.
  it('shows the signed-in user in the avatar without any interaction', async () => {
    render(<App authOverride={testAuth} />);
    await waitFor(() => expect(
      screen.getByRole('button', { name: 'Mở thông tin tài khoản của Nguyễn Văn An' }).textContent,
    ).toBe('N'));
  });

  it('hides authoring and administration navigation from a unit approver', async () => {
    profileResponse = unitProfile;
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });

    const sideNav = screen.getByRole('complementary');
    expect(within(sideNav).queryAllByRole('button', { name: 'Mẫu biểu' })).toHaveLength(0);
    expect(within(sideNav).queryAllByRole('button', { name: 'Quản trị' })).toHaveLength(0);
  });

  it('renders the failed cell in the VALUE_INVALID translation', () => {
    expect(i18n.t('submission.error.valueInvalid', { cell: 'Dòng tiền!B17' }))
      .toContain('Dòng tiền!B17');
  });

  it('opens the period progress board from Tổng quan and keeps the consolidated row separate', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    fireEvent.click(screen.getByRole('button', { name: 'Tổng quan' }));

    expect(await screen.findByRole('heading', { name: 'Theo dõi kỳ' })).toBeTruthy();
    expect(screen.queryByText('Theo dõi trạng thái xử lý của các hồ sơ trong cùng một kỳ.')).toBeNull();
    expect(screen.queryByText('Số lượng hồ sơ theo từng trạng thái trong kỳ đang chọn.')).toBeNull();
    const controls = screen.getByRole('group', { name: 'Điều khiển kỳ báo cáo' });
    expect(within(controls).getByRole('combobox', { name: 'Kỳ' })).toBeTruthy();
    expect(within(controls).getByRole('button', { name: 'Làm mới' })).toBeTruthy();

    const summarySection = screen.getByRole('heading', { name: 'Tình hình xử lý' }).closest('section');
    expect(summarySection).not.toBeNull();
    if (!summarySection) return;
    expect(within(summarySection).getAllByRole('term')).toHaveLength(8);
    expect(within(summarySection).getAllByRole('definition').map((cell) => cell.textContent)).toEqual([
      '1', '1', '1', '0', '0', '1', '1', '1',
    ]);
    expect(within(summarySection).getByText('Đang tính toán')).toBeTruthy();

    const detailSection = screen.getByRole('heading', { name: 'Chi tiết hồ sơ' }).closest('section');
    expect(detailSection).not.toBeNull();
    expect(within(detailSection as HTMLElement).getByRole('table', { name: 'Bảng theo dõi tiến độ hồ sơ' })).toBeTruthy();
    const progressTable = within(detailSection as HTMLElement).getByRole('table', { name: 'Bảng theo dõi tiến độ hồ sơ' });
    expect(progressTable).toBeTruthy();
    expect(within(progressTable).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Hồ sơ',
      'Mẫu biểu',
      'Trạng thái',
      'Hạn xử lý',
      'Sự kiện gần nhất',
    ]);
    expect(screen.getByText('Hồ sơ hợp nhất')).toBeTruthy();
    expect(screen.getByText('-2')).toBeTruthy();
    expect(screen.getByText('Hồ sơ quá hạn')).toBeTruthy();
    const overdueSummary = screen.getByText('Hồ sơ quá hạn').parentElement;
    const progressRows = screen.getAllByRole('row').slice(1);
    expect(within(progressRows[0] as HTMLElement).getByText('Nguyễn Văn An')).toBeTruthy();
    const overdueRows = progressRows.filter((row) => row.classList.contains('progress-row--overdue'));
    expect({
      summary: overdueSummary?.textContent,
      tintedRows: overdueRows.length,
    }).toEqual({ summary: 'Hồ sơ quá hạn1', tintedRows: 1 });
    expect(progressRows[1]?.classList.contains('progress-row--overdue')).toBe(false);
    expect(progressRows[2]?.classList.contains('progress-row--overdue')).toBe(false);
    expect(progressRows[3]?.classList.contains('progress-row--overdue')).toBe(false);
    expect(progressRows.map((row) => row.querySelector('.progress-row__next-action')?.textContent)).toEqual([
      resources.vi.translation.progress.nextSteps.DRAFT,
      resources.vi.translation.progress.nextSteps.APPROVED,
      resources.vi.translation.progress.nextSteps.CANCELLED,
      resources.vi.translation.progress.nextSteps.SUBMITTED,
      resources.vi.translation.progress.nextSteps.PROCESSING,
    ]);
    expect(screen.getAllByRole('button', { name: /^Mở Hồ sơ/ })).toHaveLength(5);
    expect(screen.getAllByText('Đã phê duyệt')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở Hồ sơ/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị A' })).toBeTruthy();
  });

  it('opens the administration page and explains its planned scope', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });

    fireEvent.click(screen.getByRole('button', { name: 'Quản trị' }));

    expect(await screen.findByRole('heading', { name: 'Quản trị' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mẫu biểu' })).toBeTruthy();
    const administrationHeading = screen.getByRole('heading', { name: 'Quản trị' });
    expect(administrationHeading).toBeTruthy();
    const administrationPage = administrationHeading.closest('section');
    expect(administrationPage).not.toBeNull();
    expect(within(administrationPage as HTMLElement).queryByText('Không gian làm việc')).toBeNull();
    expect(screen.getByText('Đơn vị và phân cấp tổ chức')).toBeTruthy();
    expect(screen.getByText('Người dùng và vai trò')).toBeTruthy();
    expect(screen.getByText('Kỳ và lịch làm việc')).toBeTruthy();
  });

  it('opens Báo cáo and distinguishes approved figures from a unit that has not reported', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expect(screen.getByRole('combobox', { name: 'Lọc theo đơn vị' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Báo cáo' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo' }));

    expect(await screen.findByRole('heading', { name: 'Thanh khoản toàn Tổng công ty' })).toBeTruthy();
    expect(screen.getAllByText('Số dư cuối kỳ').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Đã phê duyệt').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Chưa báo cáo').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/5\.000\.000\.000/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/(?:^|\s)0(?:\s|$)/)).toBeNull();
  });

  it('switches to the objective report and renders all statuses, attention, and pending units', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.endsWith('/me')) return response(parentProfile);
      if (url.endsWith('/issuances/periods')) return response(issuedPeriodsPayload);
      if (url.includes('/reports/liquidity?')) return response(liquidityReportPayload);
      if (url.includes('/reports/objectives?')) return response(objectiveReportPayload);
      return response(detail(0));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo' }));
    await screen.findByRole('heading', { name: 'Thanh khoản toàn Tổng công ty' });
    fireEvent.click(screen.getByRole('button', { name: 'Mục tiêu' }));

    expect(await screen.findByRole('heading', { name: 'Báo cáo mục tiêu' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/reports/objectives?periodId=${IDs.quarter}&scenarioId=${IDs.scenario}`,
      expect.anything(),
    );
    for (const status of ['Đạt', 'Chưa đánh giá', 'Đang thực hiện', 'Không đạt', 'Chưa thực hiện', 'Đã hoàn thành']) {
      expect(screen.getAllByText(status).length).toBeGreaterThan(0);
    }
    // The attention list is grouped by unit, collapsed while two units show.
    expect(screen.queryByText('A alpha explanation')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Đơn vị A/ }));
    fireEvent.click(screen.getByRole('button', { name: /Đơn vị B/ }));
    expect(screen.getByText('A alpha explanation')).toBeTruthy();
    expect(screen.getByText('B beta explanation')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Tổng hợp mục tiêu theo đơn vị' })).toBeTruthy();
    expect(screen.getByText('2 / 4 mục tiêu liên kết TCT · 50%')).toBeTruthy();
    expect(screen.getByText('2 đơn vị chưa hoàn tất')).toBeTruthy();
    expect(screen.getByText('Chưa nộp')).toBeTruthy();
    expect(screen.getByText('Chưa duyệt')).toBeTruthy();
    // The unit column carries the name alone. The code used to sit in a <span>
    // beside it, which paints as one word: "Đơn vị AUNIT_A".
    expect(screen.getAllByText('Đơn vị A').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('UNIT_A')).toHaveLength(0);
  });

  it('renders the unit-scoped objective report without a neighbour or group total', async () => {
    profileResponse = unitProfile;
    const unitObjectiveReport = objectiveReportResponseSchema.parse({
      ...objectiveReportPayload,
      summary: objectiveReportPayload.rows[1],
      rows: [objectiveReportPayload.rows[1]],
      attention: [objectiveReportPayload.attention[1]],
      pending: [],
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.endsWith('/me')) return response(unitProfile);
      if (url.endsWith('/issuances/periods')) return response(issuedPeriodsPayload);
      if (url.includes('/reports/liquidity?')) return response(liquidityReportPayload);
      if (url.includes('/reports/objectives?')) return response(unitObjectiveReport);
      return response(detail(0));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo' }));
    await screen.findByRole('heading', { name: 'Thanh khoản toàn Tổng công ty' });
    fireEvent.click(screen.getByRole('button', { name: 'Mục tiêu' }));

    expect(await screen.findByRole('heading', { name: 'Báo cáo mục tiêu' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/reports/objectives?periodId=${IDs.quarter}&scenarioId=${IDs.scenario}`,
      expect.anything(),
    );
    expect(screen.getByText('B beta explanation')).toBeTruthy();
    expect(screen.queryByText('A alpha explanation')).toBeNull();
    expect(screen.queryByText('Tổng số mục tiêu')).toBeTruthy();
    expect(screen.queryByText('Đơn vị A')).toBeNull();
    expect(screen.queryByText('Chưa nộp')).toBeNull();
    expect(screen.queryByText('Chưa duyệt')).toBeNull();
  });

  it('does not show a group total for a report scoped to one unit', () => {
    const singleUnitReport = liquidityReportResponseSchema.parse({
      ...liquidityReportPayload,
      rows: [liquidityReportPayload.rows[0]!],
    });

    render(<LiquidityReportTable data={singleUnitReport} />);

    expect(screen.queryByText('Tổng nhu cầu vốn bổ sung')).toBeNull();
  });

  it('defaults to the newest issued period and switches only among issued periods', async () => {
    const olderPeriodId = '00000000-0000-4000-8000-000000000320';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.endsWith('/issuances/periods')) {
        return response({
          periods: [
            { periodId: IDs.period, code: '2026-02', scenarioId: IDs.scenario, issuedAt: '2026-02-05T01:00:00.000Z', hasApprovedData: true },
            { periodId: olderPeriodId, code: '2026-01', scenarioId: IDs.scenario, issuedAt: '2026-01-05T01:00:00.000Z', hasApprovedData: false },
          ],
        });
      }
      if (url.includes('/issuances/progress?')) {
        const query = new URL(url, 'http://test.local').searchParams;
        return response({ ...progressPayload, periodId: query.get('periodId') });
      }
      return response(detail(0));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    fireEvent.click(screen.getByRole('button', { name: 'Tổng quan' }));

    const picker = await screen.findByRole('combobox', { name: 'Kỳ' }) as HTMLSelectElement;
    expect(picker.value).toBe(`${IDs.period}:${IDs.scenario}`);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.getByRole('option', { name: 'Tháng 02/2026' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Tháng 01/2026' })).toBeTruthy();

    fireEvent.change(picker, { target: { value: `${olderPeriodId}:${IDs.scenario}` } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      `/api/issuances/progress?periodId=${olderPeriodId}&scenarioId=${IDs.scenario}`,
      expect.anything(),
    ));
  });

  it('defaults Báo cáo to the newest issued period that has approved data', async () => {
    const olderPeriodId = '00000000-0000-4000-8000-000000000320';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.endsWith('/issuances/periods')) {
        return response({
          periods: [
            { periodId: IDs.period, code: '2026-02', scenarioId: IDs.scenario, issuedAt: '2026-02-05T01:00:00.000Z', hasApprovedData: false },
            { periodId: olderPeriodId, code: '2026-01', scenarioId: IDs.scenario, issuedAt: '2026-01-05T01:00:00.000Z', hasApprovedData: true },
          ],
        });
      }
      if (url.includes('/reports/liquidity?')) {
        const query = new URL(url, 'http://test.local').searchParams;
        return response({ ...liquidityReportPayload, periodId: query.get('periodId') });
      }
      return response(detail(0));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo' }));

    const picker = await screen.findByRole('combobox', { name: 'Kỳ' }) as HTMLSelectElement;
    expect(picker.value).toBe(`${olderPeriodId}:${IDs.scenario}`);
    expect(screen.getByRole('option', { name: 'Tháng 01/2026' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Tháng 02/2026' })).toBeTruthy();
  });

  it('explains that the report has no approved data when every issued period is unreported', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.endsWith('/issuances/periods')) {
        return response({
          periods: [
            { periodId: IDs.period, code: '2026-02', scenarioId: IDs.scenario, issuedAt: '2026-02-05T01:00:00.000Z', hasApprovedData: false },
            { periodId: '00000000-0000-4000-8000-000000000320', code: '2026-01', scenarioId: IDs.scenario, issuedAt: '2026-01-05T01:00:00.000Z', hasApprovedData: false },
          ],
        });
      }
      return response(detail(0));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo' }));

    expect(await screen.findByRole('heading', { name: 'Chưa có số liệu đã phê duyệt' })).toBeTruthy();
    expect(screen.getByText('Chưa có kỳ nào có số liệu được phê duyệt để hiển thị.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/reports/liquidity?'))).toBe(false);
  });

  it('renders the Vietnamese queue and persisted return comment from the API payload', async () => {
    render(<App authOverride={testAuth} />);

    expect(await screen.findByRole('heading', { name: 'Danh sách hồ sơ' })).toBeTruthy();
    expect(screen.getAllByText('Đơn vị B').length).toBeGreaterThan(0);
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[1]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị B' })).toBeTruthy();
    expect(screen.getByText('Unverified coefficient needs confirmation before resubmission.')).toBeTruthy();
  });

  it('opens a submission on its content and history tabs only', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });

    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị A' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Thông tin chung' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Nội dung hồ sơ' }).getAttribute('aria-selected')).toBe('true');
  });

  it('gives the action card one forward primary and separates destructive and export actions', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });

    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị A' })).toBeTruthy();
    expect(document.querySelector('.detail-layout')?.classList.contains('is-actions-collapsed')).toBe(false);
    const card = screen.getByRole('heading', { name: 'Thao tác' }).closest('section');
    expect(card).not.toBeNull();
    if (!card) return;

    const workflowGroup = within(card).getByRole('group', { name: 'Thao tác khả dụng' });
    const destructiveGroup = within(card).getByRole('group', { name: 'Quản lý hồ sơ' });
    const exportGroup = within(card).getByRole('region', { name: 'Xuất hồ sơ' });
    const submit = within(workflowGroup).getByRole('button', { name: 'Gửi duyệt' });
    const cancel = within(destructiveGroup).getByRole('button', { name: 'Hủy hồ sơ' });

    expect(card.querySelectorAll('[data-action-role="primary"]')).toHaveLength(1);
    expect(submit.getAttribute('data-action-role')).toBe('primary');
    expect(cancel.getAttribute('data-action-role')).toBe('destructive');
    expect(within(exportGroup).getByRole('button', { name: 'Xuất hồ sơ ra Excel' })).toBeTruthy();
    fireEvent.click(cancel);

    const dialog = screen.getByRole('dialog', { name: 'Hủy hồ sơ?' });
    const beforeConfirm = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(beforeConfirm).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy hồ sơ' }));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([input, init]) => (
      String(input).endsWith('/transition') && init?.method === 'POST'
    ))).toBe(true));
  });

  it('sends an approval comment when the approver provides one', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[2]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị C' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }));
    fireEvent.change(screen.getByLabelText('Nhận xét phê duyệt'), {
      target: { value: 'Đã rà soát và thống nhất số liệu.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      const approveCall = vi.mocked(fetch).mock.calls.find(([input, init]) => (
        String(input).endsWith('/approve') && init?.method === 'POST'
      ));
      expect(approveCall).toBeDefined();
      expect(JSON.parse(String(approveCall?.[1]?.body))).toEqual({
        submissionId: submissionIds[2],
        comment: 'Đã rà soát và thống nhất số liệu.',
      });
    });
  });

  it('omits an empty approval comment from the request', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[2]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị C' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      const approveCall = vi.mocked(fetch).mock.calls.find(([input, init]) => (
        String(input).endsWith('/approve') && init?.method === 'POST'
      ));
      expect(approveCall).toBeDefined();
      expect(JSON.parse(String(approveCall?.[1]?.body))).toEqual({ submissionId: submissionIds[2] });
    });
  });

  it('labels an explicit draft save as saved content', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });

    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị A' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));

    expect((await screen.findByRole('status')).textContent).toContain('Đã lưu nội dung hồ sơ.');
  });

  it('requires a comment before attempting UNDER_REVIEW to RETURNED', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });

    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[2]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị C' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    expect(screen.getByText('Vui lòng nhập nhận xét trước khi trả lại hồ sơ.')).toBeTruthy();
  });

  it('renders the server workbook beside the visible adjustment reason and locks approved data', async () => {
    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[3]!);

    expect(await screen.findByRole('heading', { name: 'Biểu mẫu số liệu' })).toBeTruthy();
    expect(screen.getByText('Ô Dòng tiền!B11')).toBeTruthy();
    expect((screen.getByDisplayValue('Giải trình của đơn vị.') as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByText('Số dư đầu kỳ · đối chiếu số liệu nguồn')).toBeTruthy();
    expect(screen.getByText('Số dư đầu kỳ · kỳ trước')).toBeTruthy();
    expect(screen.getByText('Số dư đầu kỳ · điều chỉnh')).toBeTruthy();
    expect(screen.getByText('Chênh lệch số dư đầu kỳ')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Tạo bản sửa mới' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Tạo phiên bản mới sau khi phê duyệt chưa được cung cấp; hồ sơ đã phê duyệt chỉ được xem.')).toBeNull();
  });

  it('selects the successor returned by the approved revision action', async () => {
    const predecessorId = submissionIds[2]!;
    const successorId = '00000000-0000-4000-8000-000000000990';
    const predecessor = submissionSummarySchema.parse({
      ...summary(2),
      state: 'APPROVED',
      submittedAt: '2026-01-21T01:00:00.000Z',
    });
    const successor = submissionSummarySchema.parse({
      ...predecessor,
      submissionId: successorId,
      state: 'DRAFT',
      versionNo: 2,
      supersedesId: predecessorId,
      submittedAt: null,
      createdAt: '2026-01-23T01:00:00.000Z',
    });
    let current = 'predecessor';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) {
        return response({
          ...listPayload,
          items: [current === 'predecessor' ? predecessor : successor],
          total: 1,
        });
      }
      if (url.endsWith('/me')) return response(parentProfile);
      if (init?.method === 'POST' && url.endsWith('/revise')) {
        current = 'successor';
        return response({
          submission: successor,
          event: {
            eventId: '00000000-0000-4000-8000-000000000991',
            submissionId: successorId,
            fromState: 'APPROVED',
            toState: 'DRAFT',
            actor: 'parent',
            actorName: null,
            comment: 'Mở lại để cập nhật giả định.',
            failureCode: null,
            at: '2026-01-23T01:00:00.000Z',
          },
        });
      }
      if (url.includes(successorId)) return response({
        ...detail(2),
        submission: successor,
        legalNextStates: ['PROCESSING', 'CANCELLED'],
        canEditCells: true,
      });
      return response({
        ...detail(2),
        submission: predecessor,
        legalNextStates: ['DRAFT'],
        canEditCells: false,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getByRole('button', { name: /^Mở chi tiết/ }));
    expect(await screen.findByRole('heading', { name: 'Đơn vị C' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản sửa mới' }));
    const dialog = screen.getByRole('dialog', { name: 'Mở phiên bản mới' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Lý do mở phiên bản mới' }), {
      target: { value: 'Mở lại để cập nhật giả định.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));

    expect(await screen.findByText('Đã mở phiên bản mới; phiên bản đã phê duyệt được giữ nguyên.')).toBeTruthy();
    expect(await screen.findByText('Phiên bản 2 được mở từ phiên bản 1 đã phê duyệt.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([input, request]) => (
      String(input).endsWith(`/submissions/${predecessorId}/revise`)
      && request?.method === 'POST'
      && JSON.parse(String(request.body)).comment === 'Mở lại để cập nhật giả định.'
    ))).toBe(true);
  });

  it('loads cell history from the selected grid cell and shows both components', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.includes('/cell-history?')) {
        return response({
          submissionId: submissionIds[0],
          sheetName: detail(0).workbook.sheets[0]!.name,
          cellRef: 'B9',
          bindingId: '00000000-0000-4000-8000-000000000701',
          totalValue: '125.000000000',
          currencyCode: 'VND',
          components: [
            {
              sourceType: 'INPUT',
              componentKey: 'opening-balance',
              currencyCode: 'VND',
              liveValue: '100.000000000',
              rows: [{
                factId: '00000000-0000-4000-8000-000000000711',
                value: '100.000000000',
                validFrom: '2026-01-20T01:00:00.000Z',
                createdBy: 'unit-a',
                reason: null,
                isLive: true,
              }],
            },
            {
              sourceType: 'ADJUSTMENT',
              componentKey: 'legacy-coefficient',
              currencyCode: 'VND',
              liveValue: '25.000000000',
              rows: [{
                factId: '00000000-0000-4000-8000-000000000712',
                value: '25.000000000',
                validFrom: '2026-01-21T01:00:00.000Z',
                createdBy: 'unit-a',
                reason: 'Điều chỉnh theo đối chiếu.',
                isLive: true,
              }],
            },
          ],
        });
      }
      const id = submissionIds.find((candidate) => url.includes(candidate));
      return response(detail(Math.max(0, submissionIds.indexOf(id ?? submissionIds[0]!))));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'Biểu mẫu số liệu' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('select-history-cell'));

    expect(await screen.findByRole('heading', { name: 'Nguồn hình thành số liệu' })).toBeTruthy();
    expect(screen.getByText('Tổng ô: 125 VND')).toBeTruthy();
    expect(screen.getByText('Mã thành phần: opening-balance')).toBeTruthy();
    expect(screen.getByText('Mã thành phần: legacy-coefficient')).toBeTruthy();
    expect(screen.getByText('Điều chỉnh theo đối chiếu.')).toBeTruthy();
    const historySection = screen.getByRole('heading', { name: 'Nguồn hình thành số liệu' }).closest('section');
    expect(historySection).not.toBeNull();
    const historyRows = within(historySection as HTMLElement).getAllByRole('listitem');
    expect(historyRows).toHaveLength(2);
    expect(historyRows[0]?.querySelector('dl')).not.toBeNull();
    expect(historyRows[0]?.querySelectorAll('dt')).toHaveLength(4);
    expect(historyRows[0]?.querySelector('dt')?.textContent).toBe(
      resources.vi.translation.detail.cellHistoryValueLabel,
    );
    expect(historyRows[0]?.querySelector('dd')?.textContent).toBe('100');
    const expectedHistoryQuery = new URLSearchParams({
      sheetName: detail(0).workbook.sheets[0]!.name,
      cellRef: 'B9',
    }).toString();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/submissions/00000000-0000-4000-8000-000000000901/cell-history?${expectedHistoryQuery}`,
      expect.anything(),
    );
  });

  it('shows the reviewer sentence returned by the transition response', async () => {
    let state: 'UNDER_REVIEW' | 'RETURNED' = 'UNDER_REVIEW';
    const reviewerComment = 'Vui lòng đối chiếu lại hệ số đã thay đổi.';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) {
        const items = listPayload.items.map((item, index) => index === 2
          ? { ...item, state }
          : item);
        return response({ ...listPayload, items });
      }
      const id = submissionIds.find((candidate) => url.includes(candidate));
      if (init?.method === 'POST' && url.endsWith('/transition')) {
        state = 'RETURNED';
        return response({
          submission: { ...summary(2), state: 'RETURNED' },
          event: {
            eventId: '00000000-0000-4000-8000-000000000999',
            submissionId: submissionIds[2],
            fromState: 'UNDER_REVIEW',
            toState: 'RETURNED',
            actor: 'reviewer',
            actorName: null,
            comment: reviewerComment,
            failureCode: null,
            at: '2026-01-22T01:00:00.000Z',
          },
        });
      }
      const index = submissionIds.indexOf(id ?? submissionIds[0]!);
      return response(state === 'RETURNED' && index === 2
        ? { ...detail(2), submission: { ...summary(2), state: 'RETURNED' }, legalNextStates: ['SUBMITTED', 'CANCELLED'], canEditCells: true }
        : detail(Math.max(0, index)));
    }));

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[2]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị C' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Nhận xét cho bước chuyển' }), {
      target: { value: reviewerComment },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    expect(await screen.findByText(reviewerComment)).toBeTruthy();
  });

  it('loads event history when the history tab opens', async () => {
    const historyComment = 'The reviewer returned this form for one more check.';
    const namedHistoryComment = 'The named actor event remains readable.';
    const technicalActorId = '00000000-0000-4000-8000-000000000953';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (url.endsWith('/events')) {
        return response({
          submissionId: submissionIds[1],
          events: [
            {
              eventId: '00000000-0000-4000-8000-000000000998',
              submissionId: submissionIds[1],
              fromState: 'UNDER_REVIEW',
              toState: 'RETURNED',
              actor: technicalActorId,
              actorName: null,
              comment: historyComment,
              failureCode: null,
              at: '2026-01-21T08:00:00.000Z',
            },
            {
              eventId: '00000000-0000-4000-8000-000000000997',
              submissionId: submissionIds[1],
              fromState: 'DRAFT',
              toState: 'SUBMITTED',
              actor: '00000000-0000-4000-8000-000000000952',
              actorName: 'Trần Thị Bình',
              comment: namedHistoryComment,
              failureCode: null,
              at: '2026-01-22T08:00:00.000Z',
            },
          ],
        });
      }
      return response(detail(1));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[1]!);
    expect(await screen.findByRole('heading', { name: 'Đơn vị B' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Lịch sử xử lý' }));

    const historyTable = await screen.findByRole('table', { name: 'Danh sách sự kiện chuyển trạng thái' });
    expect(within(historyTable).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Chuyển trạng thái',
      'Người thực hiện',
      'Thời gian',
      'Nhận xét',
    ]);
    const eventRow = within(historyTable).getByRole('row', { name: new RegExp(historyComment) });
    expect(within(eventRow).getByText('Đang xử lý → Đã trả lại')).toBeTruthy();
    expect(within(eventRow).queryByText('Danh tính kỹ thuật')).toBeNull();
    expect(within(eventRow).getByText(technicalActorId)).toBeTruthy();
    expect(within(eventRow).getByText(historyComment)).toBeTruthy();
    expect(within(eventRow).getAllByRole('cell')).toHaveLength(4);
    const namedEventRow = within(historyTable).getByRole('row', { name: new RegExp(namedHistoryComment) });
    expect(within(namedEventRow).getByText('Trần Thị Bình')).toBeTruthy();
    expect(within(namedEventRow).queryByText('00000000-0000-4000-8000-000000000952')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/api/submissions/00000000-0000-4000-8000-000000000902/events', expect.anything());
  });

  it('shows pinned and missing children, then renders stale state after refresh', async () => {
    let current = {
      ...detail(3),
      submission: parentSummary,
      legalNextStates: ['PROCESSING', 'CANCELLED'] as const,
      canEditCells: true,
      consolidation: parentConsolidation(),
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) {
        return response({ ...listPayload, items: [parentSummary], total: 1 });
      }
      if (init?.method === 'POST' && url.endsWith('/consolidation/refresh')) {
        current = { ...current, consolidation: parentConsolidation(true) };
        return response({ consolidation: current.consolidation });
      }
      return response(current);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[0]!);

    expect(await screen.findByText('Tạm tính · 1/3 đơn vị đã phê duyệt')).toBeTruthy();
    expect(screen.getByText('UNIT_C · phiên bản 1')).toBeTruthy();
    expect(screen.getByText('UNIT_A · Bản nháp')).toBeTruthy();
    expect(screen.getByText('UNIT_B · Đã trả lại')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới dữ liệu hợp nhất' }));

    expect(await screen.findByText('Dữ liệu đơn vị đã thay đổi; chưa thể phê duyệt. Hãy trả lại hồ sơ trước khi làm mới dữ liệu hợp nhất.')).toBeTruthy();
    const consolidationCard = screen.getByRole('region', { name: 'Dữ liệu hợp nhất' });
    expect(consolidationCard.textContent).toContain('đã có phiên bản mới hơn');
    expect(consolidationCard.textContent).toContain('UNIT_C · phiên bản 1');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/submissions/00000000-0000-4000-8000-000000000904/consolidation/refresh',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ submissionId: submissionIds[3] }),
      }),
    );
  });

  it('shows the typed export failure returned by the queue', async () => {
    const exportId = '00000000-0000-0000-0000-000000000997';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      if (init?.method === 'POST' && url.endsWith('/export')) {
        return response({ exportId, state: 'QUEUED' }, 202);
      }
      if (url === `/api/exports/${exportId}`) {
        return response({
          exportId,
          submissionId: submissionIds[2],
          format: 'XLSX',
          state: 'FAILED',
          error: 'SNAPSHOT_MISSING',
        });
      }
      return response(detail(2));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[2]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Xuất hồ sơ ra Excel' }));

    expect((await screen.findAllByText('Hồ sơ chưa có dữ liệu được chốt để xuất.')).length).toBeGreaterThan(0);
  });

  it('queues the selected format and derives the matching download extension', async () => {
    const runs = [
      { format: 'PDF' as const, exportId: '00000000-0000-0000-0000-000000000996' },
      { format: 'XLSX' as const, exportId: '00000000-0000-0000-0000-000000000995' },
    ];
    const requestBodies: unknown[] = [];
    const downloadNames: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadNames.push(this.download);
    });
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:export'),
      revokeObjectURL: vi.fn(),
    });

    for (const run of runs) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/submissions?page=')) return response(listPayload);
        if (init?.method === 'POST' && url.endsWith('/export')) {
          requestBodies.push(JSON.parse(String(init.body)));
          return response({ exportId: run.exportId, state: 'QUEUED' }, 202);
        }
        if (url === `/api/exports/${run.exportId}`) {
          return response({
            exportId: run.exportId,
            submissionId: submissionIds[3],
            format: run.format,
            state: 'DONE',
            error: null,
          });
        }
        if (url === `/api/exports/${run.exportId}/file`) {
          return { ok: true, status: 200, blob: async () => new Blob([run.format]) } as Response;
        }
        return response(detail(3));
      });
      vi.stubGlobal('fetch', fetchMock);

      render(<App authOverride={testAuth} />);
      await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
      expandAllGroups();
      fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[3]!);
      const formatSelect = await screen.findByLabelText('Định dạng tệp');
      fireEvent.change(formatSelect, { target: { value: run.format } });
      fireEvent.click(await screen.findByRole('button', {
        name: run.format === 'PDF' ? 'Xuất hồ sơ ra PDF' : 'Xuất hồ sơ ra Excel',
      }));

      const expectedDownloads = downloadNames.length + 1;
      await waitFor(() => expect(downloadNames).toHaveLength(expectedDownloads));
      cleanup();
    }

    expect(requestBodies).toEqual([{ format: 'PDF' }, { format: 'XLSX' }]);
    expect(downloadNames).toEqual([
      `tide-${runs[0]!.exportId}.pdf`,
      `tide-${runs[1]!.exportId}.xlsx`,
    ]);
    click.mockRestore();
  });

  // A draft has no derivation snapshot, so the export can only ever fail. The
  // button must say so rather than queue a request that is certain to be lost.
  it('offers no export on a draft, and explains why', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/submissions?page=')) return response(listPayload);
      return response(detail(0));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App authOverride={testAuth} />);
    await screen.findByRole('heading', { name: 'Danh sách hồ sơ' });
    expandAllGroups();
    fireEvent.click(screen.getAllByRole('button', { name: /^Mở chi tiết/ })[0]!);

    const exportButton = await screen.findByRole('button', { name: 'Xuất hồ sơ ra Excel' });
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
    expect((await screen.findAllByText(/chưa có số liệu được chốt/)).length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/export'))).toBe(false);
  });
});
