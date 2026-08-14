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
    legalNextStates: ['SUBMITTED'],
    canEditCells: true,
    workbook: { sheets: [], values: [], platformData: [] },
    adjustments: [],
    latestEvent: null,
    consolidation: null,
    issues: [],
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
          onRefreshConsolidation={async () => undefined}
          onTransition={onTransition}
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
    expect(screen.getByText('Cần nhập nhận xét giải trình cho các tháng dưới định mức: Tháng 5.')).toBeTruthy();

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
          onRefreshConsolidation={async () => undefined}
          onTransition={async () => undefined}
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
});
