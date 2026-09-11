// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { submissionSummarySchema, type GetSubmissionResponse } from '@tide/shared';
import i18n from '../src/i18n';

vi.mock('../src/features/submissions/GridWorkspace', () => ({
  default: ({ onShortfallChange }: { onShortfallChange: (offsets: readonly number[]) => void }) => (
    <button data-testid="emit-shortfall" type="button" onClick={() => onShortfallChange([4])} />
  ),
}));

import { SubmissionDetail } from '../src/features/submissions/SubmissionDetail';

function draftSubmission(): GetSubmissionResponse {
  const submission = submissionSummarySchema.parse({
    submissionId: '00000000-0000-4000-8000-000000001101',
    tenantId: '00000000-0000-4000-8000-000000000001',
    tvId: '00000000-0000-4000-8000-000000000802',
    templateCode: 'CASHFLOW_DEMO',
    templateName: 'Mẫu dòng tiền',
    entityId: '00000000-0000-4000-8000-000000000102',
    entityCode: 'UNIT_A',
    entityName: 'Đơn vị A',
    periodId: '00000000-0000-4000-8000-000000000321',
    periodCode: '2026-03',
    scenarioId: '00000000-0000-4000-8000-000000000601',
    kind: 'UNIT',
    state: 'DRAFT',
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: '2026-03-09T01:00:00.000Z',
    submittedAt: null,
    createdAt: '2026-03-01T01:00:00.000Z',
  });
  return {
    submission,
    cells: [],
    legalNextStates: ['PROCESSING'],
    canEditCells: true,
    workbook: { sheets: [], values: [], platformData: [] },
    adjustments: [],
    latestEvent: null,
    approval: null,
    consolidation: null,
    issues: [],
  };
}

function approvedSubmission(): GetSubmissionResponse {
  const draft = draftSubmission();
  return {
    ...draft,
    submission: { ...draft.submission, state: 'APPROVED' },
    legalNextStates: ['DRAFT'],
    canEditCells: false,
    approval: {
      actor: 'approver-fixture',
      actorName: 'Nguyễn Văn An',
      decision: 'APPROVED',
      at: '2026-03-02T08:00:00.000Z',
      onBehalfOf: null,
      comment: 'Đã kiểm tra số liệu.',
      versionNo: 1,
      snapshotId: '00000000-0000-4000-8000-000000001199',
    },
  };
}

function reviewSubmission(): GetSubmissionResponse {
  const draft = draftSubmission();
  return {
    ...draft,
    submission: { ...draft.submission, state: 'UNDER_REVIEW' },
    legalNextStates: ['APPROVED'],
    canEditCells: false,
  };
}

function processingSubmission(): GetSubmissionResponse {
  const draft = draftSubmission();
  return {
    ...draft,
    submission: { ...draft.submission, state: 'PROCESSING' },
    legalNextStates: ['SUBMITTED', 'DRAFT'],
    canEditCells: false,
  };
}

function revisedDraftSubmission(): GetSubmissionResponse {
  const approved = approvedSubmission();
  return {
    ...approved,
    submission: {
      ...approved.submission,
      state: 'DRAFT',
      versionNo: 2,
      supersedesId: approved.submission.submissionId,
      createdAt: '2026-09-03T08:00:00.000Z',
    },
    legalNextStates: ['PROCESSING'],
    approval: null,
  };
}

describe('minimum-cash submit comment composer', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('opens for a later shortfall, names the month, and sends the comment', async () => {
    const onTransition = vi.fn(async () => undefined);
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={draftSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={onTransition}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    fireEvent.click(await screen.findByTestId('emit-shortfall'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi duyệt' }));

    expect(await screen.findByLabelText('Nhận xét cho bước chuyển')).toBeTruthy();
    expect(screen.getByText('Cần nhập nhận xét giải trình cho các tháng dưới định mức: Tháng 07/2026.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Nhận xét cho bước chuyển'), {
      target: { value: 'Đã rà soát kế hoạch dòng tiền tháng 5.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onTransition).toHaveBeenCalledWith(
      'SUBMITTED',
      'Đã rà soát kế hoạch dòng tiền tháng 5.',
    ));
  });

  it('uses submit wording when the required comment is empty', async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={draftSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    fireEvent.click(await screen.findByTestId('emit-shortfall'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi duyệt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    expect(await screen.findByText('Vui lòng nhập nhận xét giải trình trước khi gửi duyệt.')).toBeTruthy();
  });

  it('sends an optional comment when approving', async () => {
    const onTransition = vi.fn(async () => undefined);
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={reviewSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={onTransition}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }));
    expect(await screen.findByRole('dialog', { name: 'Phê duyệt hồ sơ' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nhận xét phê duyệt'), {
      target: { value: 'Đã rà soát và thống nhất số liệu.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => expect(onTransition).toHaveBeenCalledWith(
      'APPROVED',
      'Đã rà soát và thống nhất số liệu.',
    ));
  });

  it('allows approval without sending an empty comment', async () => {
    const onTransition = vi.fn(async () => undefined);
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={reviewSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={onTransition}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => expect(onTransition).toHaveBeenCalledWith('APPROVED', ''));
  });

  it('renders the approval record for an approved submission', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={approvedSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    expect(screen.getByRole('heading', { name: 'Bản ghi phê duyệt' })).toBeTruthy();
    // The name the tenant supplied, not the id it is stored against.
    expect(screen.getByText('Nguyễn Văn An')).toBeTruthy();
    expect(screen.queryByText('approver-fixture')).toBeNull();
    expect(screen.getByText('00000000-0000-4000-8000-000000001199')).toBeTruthy();
    expect(screen.getByText('Dữ liệu đã phê duyệt là bất biến; mọi điều chỉnh phải tạo phiên bản mới.')).toBeTruthy();
  });

  it('falls back to the approver id when the tenant filled in no name', () => {
    const nameless = approvedSubmission();
    nameless.approval = { ...nameless.approval!, actorName: null };
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={nameless}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    // An empty approver line is worse than an illegible one.
    expect(screen.getByText('approver-fixture')).toBeTruthy();
  });

  it('does not render an approval record for a returned submission', () => {
    const returned = draftSubmission();
    returned.submission = { ...returned.submission, state: 'RETURNED' };
    returned.legalNextStates = ['SUBMITTED'];
    returned.approval = null;
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={returned}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    expect(screen.queryByRole('heading', { name: 'Bản ghi phê duyệt' })).toBeNull();
  });

  it('opens a new version with a required reason and preserves the approved-version wording', async () => {
    const onRevise = vi.fn(async () => undefined);
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={approvedSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={onRevise}
          onSaveDraft={async () => undefined}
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

    const action = screen.getByRole('button', { name: 'Tạo bản sửa mới' });
    expect((action as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(action);
    expect(await screen.findByRole('dialog', { name: 'Mở phiên bản mới' })).toBeTruthy();
    expect(screen.getByText('Phiên bản đã phê duyệt được giữ nguyên. TIDE sẽ mở một phiên bản mới để bạn chỉnh sửa số liệu.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect(await screen.findByText('Vui lòng nhập lý do mở phiên bản mới.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Lý do mở phiên bản mới'), {
      target: { value: 'Đã cập nhật giả định dự báo.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onRevise).toHaveBeenCalledWith('Đã cập nhật giả định dự báo.'));
  });

  it('shows a failed submit reason and keeps the server recovery out of the action rail', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={processingSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
          consolidationError={null}
          consolidationRefreshing={false}
          historyError={null}
          historyEvents={[
            {
              eventId: '00000000-0000-4000-8000-000000001191',
              submissionId: '00000000-0000-4000-8000-000000001101',
              fromState: 'DRAFT',
              toState: 'PROCESSING',
              actor: 'submitter-fixture',
              actorName: null,
              comment: null,
              failureCode: null,
              at: '2026-03-01T01:00:00.000Z',
            },
            {
              eventId: '00000000-0000-4000-8000-000000001192',
              submissionId: '00000000-0000-4000-8000-000000001101',
              fromState: 'PROCESSING',
              toState: 'DRAFT',
              actor: 'submitter-fixture',
              actorName: null,
              comment: null,
              failureCode: 'MIN_CASH_COMMENT_REQUIRED',
              at: '2026-03-01T01:00:00.001Z',
            },
          ]}
          historyLoading={false}
          returnComment={null}
          exportError={null}
          exportState={null}
        />
      </I18nextProvider>,
    );

    expect(screen.getByText('Hồ sơ đang được máy chủ tính toán. Màn hình này sẽ tự cập nhật khi máy chủ xử lý xong.')).toBeTruthy();
    expect(screen.getByText('Hồ sơ chưa có số liệu được chốt nên chưa xuất được tệp.')).toBeTruthy();
    expect(screen.queryByText(/trạng thái bản nháp/)).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Lịch sử xử lý' }));
    expect(screen.getByText('Cần nhận xét khi số dư cuối kỳ thấp hơn mức tối thiểu.')).toBeTruthy();
    expect(screen.getByText('Bản nháp → Đang tính toán')).toBeTruthy();
    expect(screen.getByText('Đang tính toán → Bản nháp')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gửi duyệt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tạo bản sửa mới' })).toBeNull();
  });

  it('renders the revision date and dedicated revision history line for a successor', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={revisedDraftSubmission()}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
          consolidationError={null}
          consolidationRefreshing={false}
          historyError={null}
          historyEvents={[{
            eventId: '00000000-0000-4000-8000-000000001193',
            submissionId: '00000000-0000-4000-8000-000000001101',
            fromState: 'APPROVED',
            toState: 'DRAFT',
            actor: 'owner-fixture',
            actorName: null,
            comment: 'Đã cập nhật giả định dự báo.',
            failureCode: null,
            at: '2026-09-03T08:00:00.000Z',
          }]}
          historyLoading={false}
          returnComment={null}
          exportError={null}
          exportState={null}
        />
      </I18nextProvider>,
    );

    expect(screen.getByText('Ngày mở phiên bản')).toBeTruthy();
    expect(screen.getByText(/03\/09\/2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Lịch sử xử lý' }));
    expect(screen.getByText('Mở phiên bản 2 từ phiên bản 1 đã phê duyệt')).toBeTruthy();
  });

  it('renders a materialisation warning with its localised message and cell', () => {
    const submission = {
      ...draftSubmission(),
      issues: [{
        issueId: null,
        tvId: null,
        severity: 'WARNING' as const,
        code: 'OBJECTIVE_TCT_LINK_MISSING',
        sheetName: 'REGISTER',
        cellRef: 'F3',
        messageKey: 'binding.materialise.objectiveTctLinkMissing',
        params: { cell: 'REGISTER!F3', row: 3 },
        detectedAt: null,
      }],
    };
    render(
      <I18nextProvider i18n={i18n}>
        <SubmissionDetail
          submission={submission}
          onBack={() => undefined}
          onExport={async () => undefined}
          onHistoryOpen={() => undefined}
          onRefresh={async () => undefined}
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
          onRevise={async () => undefined}
          onSaveDraft={async () => undefined}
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

    expect(screen.getByRole('heading', { name: 'Lưu ý biểu mẫu' })).toBeTruthy();
    expect(screen.getByText('Cảnh báo')).toBeTruthy();
    expect(screen.getByText('OBJECTIVE_TCT_LINK_MISSING')).toBeTruthy();
    expect(screen.getByText('Ô REGISTER!F3 chưa nối tới mục tiêu cấp trên.')).toBeTruthy();
  });
});
