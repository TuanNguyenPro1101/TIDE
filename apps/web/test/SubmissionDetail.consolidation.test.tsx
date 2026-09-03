// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { submissionSummarySchema, type GetSubmissionResponse } from '@tide/shared';

import i18n from '../src/i18n';

vi.mock('../src/features/submissions/GridWorkspace', () => ({
  default: () => <div data-testid="d65-grid" />,
}));

import { SubmissionDetail } from '../src/features/submissions/SubmissionDetail';

const parent = submissionSummarySchema.parse({
  submissionId: '00000000-0000-4000-8000-00000000d650',
  tenantId: '00000000-0000-4000-8000-000000000001',
  tvId: '00000000-0000-4000-8000-000000000802',
  templateCode: 'CASHFLOW_DEMO',
  templateName: 'Dòng tiền Demo',
  entityId: '00000000-0000-4000-8000-000000000101',
  entityCode: 'PARENT',
  entityName: 'Tổng công ty',
  periodId: '00000000-0000-4000-8000-000000000321',
  periodCode: '2026-03',
  scenarioId: '00000000-0000-4000-8000-000000000601',
  kind: 'CONSOLIDATED',
  state: 'DRAFT',
  versionNo: 1,
  supersedesId: null,
  isCurrent: true,
  dueAt: null,
  submittedAt: null,
  createdAt: '2026-03-01T00:00:00.000Z',
});

function response(
  readiness: 'WAITING_FOR_UNIT_APPROVALS' | 'READY_TO_REFRESH' | 'READY' | 'STALE' | 'INVALID_HIERARCHY',
  state: 'DRAFT' | 'UNDER_REVIEW' = 'DRAFT',
): GetSubmissionResponse {
  const editable = state === 'DRAFT';
  const legalNextStates: GetSubmissionResponse['legalNextStates'] = readiness === 'READY'
    ? state === 'DRAFT' ? ['PROCESSING', 'CANCELLED'] : ['APPROVED', 'RETURNED']
    : state === 'UNDER_REVIEW' ? ['RETURNED'] : ['CANCELLED'];
  return {
    submission: { ...parent, state },
    cells: [],
    legalNextStates,
    canEditCells: editable,
    latestEvent: null,
    approval: null,
    consolidation: {
      submissionId: parent.submissionId,
      entityId: parent.entityId,
      hierarchyVersionId: '00000000-0000-4000-8000-000000000201',
      state,
      canRefresh: editable,
      stale: readiness === 'STALE',
      readiness,
      eligibleCount: readiness === 'INVALID_HIERARCHY' ? 0 : 3,
      approvedCount: readiness === 'WAITING_FOR_UNIT_APPROVALS' ? 2 : 3,
      pinnedCount: readiness === 'READY' ? 3 : readiness === 'READY_TO_REFRESH' ? 1 : 2,
      included: readiness === 'INVALID_HIERARCHY' ? [] : [{
        childSubmissionId: '00000000-0000-4000-8000-00000000d651',
        entityId: '00000000-0000-4000-8000-000000000102',
        entityCode: 'UNIT_A',
        versionNo: 1,
        state: 'APPROVED' as const,
        isCurrent: true,
        stale: false,
      }],
      missing: readiness === 'INVALID_HIERARCHY' ? [] : [{
        entityId: '00000000-0000-4000-8000-000000000103',
        entityCode: 'UNIT_B',
        currentSubmissionId: '00000000-0000-4000-8000-00000000d652',
        currentState: 'DRAFT' as const,
        currentVersionNo: 1,
      }],
    },
    workbook: { sheets: [], values: [], platformData: [] },
    adjustments: [],
    issues: [],
  };
}

function renderDetail(submission: GetSubmissionResponse) {
  return render(
    <I18nextProvider i18n={i18n}>
      <SubmissionDetail
        submission={submission}
        onBack={vi.fn()}
        onExport={vi.fn(async () => undefined)}
        onHistoryOpen={vi.fn()}
        onRefresh={vi.fn(async () => undefined)}
        onRefreshConsolidation={vi.fn(async () => undefined)}
        onTransition={vi.fn(async () => undefined)}
        onRevise={vi.fn(async () => undefined)}
        onSaveDraft={vi.fn(async () => undefined)}
        consolidationError={null}
        consolidationRefreshing={false}
        historyError={null}
        historyEvents={[]}
        historyLoading={false}
        returnComment={null}
        exportError={null}
        exportState={null}
      />
    </I18nextProvider>,
  );
}

describe('D65 consolidation screen contract', () => {
  afterEach(() => cleanup());

  it('shows the partial count and does not offer submit', () => {
    renderDetail(response('WAITING_FOR_UNIT_APPROVALS'));
    expect(screen.getByText('Tạm tính · 2/3 đơn vị đã phê duyệt')).toBeTruthy();
    expect(screen.getByText('UNIT_B · Bản nháp')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gửi duyệt' })).toBeNull();
  });

  it('makes refresh primary when all current units are approved but old pins remain', () => {
    renderDetail(response('READY_TO_REFRESH'));
    expect(screen.getByText('Đủ 3/3 đơn vị · Cần làm mới dữ liệu hợp nhất')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Làm mới dữ liệu hợp nhất' }).className).toContain('button--primary');
    expect(screen.queryByRole('button', { name: 'Gửi duyệt' })).toBeNull();
  });

  it('shows the exact pinned set as ready and offers submit', () => {
    renderDetail(response('READY'));
    expect(screen.getByText('Đã pin 3/3 đơn vị · Sẵn sàng gửi duyệt')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gửi duyệt' })).toBeTruthy();
  });

  it('removes approval and explains the stale review path', () => {
    renderDetail(response('STALE', 'UNDER_REVIEW'));
    expect(screen.getByText('Dữ liệu đơn vị đã thay đổi; chưa thể phê duyệt. Hãy trả lại hồ sơ trước khi làm mới dữ liệu hợp nhất.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Phê duyệt' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Trả lại' })).toBeTruthy();
  });
});
