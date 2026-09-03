// @vitest-environment jsdom

import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submissionSummarySchema, type GetSubmissionResponse, type SubmissionState } from '@tide/shared';
import i18n from '../src/i18n';

vi.mock('../src/features/submissions/GridWorkspace', () => ({
  default: () => <div data-testid="mock-grid" />,
}));

import { SubmissionDetail } from '../src/features/submissions/SubmissionDetail';
import { useSubmissionProcessingPoll } from '../src/features/submissions/useSubmissionProcessingPoll';

const submissionId = '00000000-0000-4000-8000-000000001301';

function makeSubmission(
  state: SubmissionState,
  latestEvent: GetSubmissionResponse['latestEvent'] = null,
): GetSubmissionResponse {
  const submission = submissionSummarySchema.parse({
    submissionId,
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
    state,
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: '2026-03-09T01:00:00.000Z',
    submittedAt: state === 'PROCESSING' ? '2026-03-02T01:00:00.000Z' : null,
    createdAt: '2026-03-01T01:00:00.000Z',
  });
  return {
    submission,
    cells: [],
    legalNextStates: state === 'PROCESSING' ? ['SUBMITTED', 'DRAFT'] : ['PROCESSING', 'CANCELLED'],
    canEditCells: state === 'DRAFT',
    workbook: { sheets: [], values: [], platformData: [] },
    adjustments: [],
    latestEvent,
    approval: null,
    consolidation: null,
    issues: [],
  };
}

function failureEvent(): NonNullable<GetSubmissionResponse['latestEvent']> {
  return {
    eventId: '00000000-0000-4000-8000-000000001302',
    submissionId,
    fromState: 'PROCESSING',
    toState: 'DRAFT',
    actor: 'submitter-fixture',
    actorName: null,
    comment: null,
    failureCode: 'MIN_CASH_COMMENT_REQUIRED',
    at: '2026-03-02T01:00:00.001Z',
  };
}

function PollProbe({
  fetchSubmission,
  onResult,
  submissionId: selectedSubmissionId = submissionId,
  submissionState = 'PROCESSING',
}: {
  fetchSubmission: (id: string) => Promise<GetSubmissionResponse>;
  onResult?: (result: GetSubmissionResponse) => void;
  submissionId?: string | null;
  submissionState?: SubmissionState | null;
}) {
  const poll = useSubmissionProcessingPoll({
    enabled: true,
    fetchSubmission,
    onProcessingComplete: () => undefined,
    onSubmission: (result) => { onResult?.(result); },
    submissionId: selectedSubmissionId,
    submissionState,
  });
  return <output data-testid="poll-exhausted">{poll.exhausted ? 'exhausted' : 'polling'}</output>;
}

function PollingDetailFixture({
  fetchSubmission,
  initialSubmission,
}: {
  fetchSubmission: (id: string) => Promise<GetSubmissionResponse>;
  initialSubmission: GetSubmissionResponse;
}) {
  const [submission, setSubmission] = useState(initialSubmission);
  const poll = useSubmissionProcessingPoll({
    enabled: true,
    fetchSubmission,
    onProcessingComplete: () => undefined,
    onSubmission: setSubmission,
    submissionId: submission.submission.submissionId,
    submissionState: submission.submission.state,
  });

  return (
    <I18nextProvider i18n={i18n}>
      <SubmissionDetail
        submission={submission}
        onBack={() => undefined}
        onExport={async () => undefined}
        onHistoryOpen={() => undefined}
        onRefresh={async () => { poll.restart(); }}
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
        processingPollExhausted={poll.exhausted}
      />
    </I18nextProvider>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('selected submission PROCESSING polling', () => {
  it('updates the detail and shows the mapped failure banner after recovery', async () => {
    const recovered = makeSubmission('DRAFT', failureEvent());
    const fetchSubmission = vi.fn(async () => recovered);

    render(<PollingDetailFixture fetchSubmission={fetchSubmission} initialSubmission={makeSubmission('PROCESSING')} />);
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
    });

    expect(fetchSubmission).toHaveBeenCalledTimes(1);
    const alert = screen.queryByRole('alert');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('Cần nhận xét khi số dư cuối kỳ thấp hơn mức tối thiểu.');
  });

  it('stops after the response leaves PROCESSING', async () => {
    const fetchSubmission = vi.fn(async () => makeSubmission('SUBMITTED'));
    let resultState: SubmissionState | null = 'PROCESSING';
    const onResult = vi.fn((result: GetSubmissionResponse) => { resultState = result.submission.state; });
    const view = render(<PollProbe fetchSubmission={fetchSubmission} onResult={onResult} />);

    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
    });
    expect(resultState).toBe('SUBMITTED');
    view.rerender(<PollProbe fetchSubmission={fetchSubmission} onResult={onResult} submissionState={resultState} />);
    await act(async () => {
      vi.advanceTimersByTime(9_000);
      await Promise.resolve();
    });

    expect(fetchSubmission).toHaveBeenCalledTimes(1);
  });

  it('stops after unmount and after the selected submission changes', async () => {
    const fetchSubmission = vi.fn(async () => makeSubmission('PROCESSING'));
    const unmounted = render(<PollProbe fetchSubmission={fetchSubmission} />);
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
    });
    unmounted.unmount();
    const callsAfterUnmount = fetchSubmission.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(9_000);
      await Promise.resolve();
    });
    expect(fetchSubmission).toHaveBeenCalledTimes(callsAfterUnmount);

    const selected = render(<PollProbe fetchSubmission={fetchSubmission} />);
    selected.rerender(
      <PollProbe
        fetchSubmission={fetchSubmission}
        submissionId="00000000-0000-4000-8000-000000001399"
        submissionState="SUBMITTED"
      />,
    );
    const callsAfterSelectionChange = fetchSubmission.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(9_000);
      await Promise.resolve();
    });
    expect(fetchSubmission).toHaveBeenCalledTimes(callsAfterSelectionChange);
  });

  it('does not start a poll for a non-PROCESSING submission', async () => {
    const fetchSubmission = vi.fn(async () => makeSubmission('SUBMITTED'));
    render(<PollProbe fetchSubmission={fetchSubmission} submissionState="SUBMITTED" />);
    await act(async () => {
      vi.advanceTimersByTime(12_000);
      await Promise.resolve();
    });

    expect(fetchSubmission).not.toHaveBeenCalled();
  });

  it('stops at 80 attempts and exposes the explicit refresh affordance', async () => {
    const fetchSubmission = vi.fn(async () => makeSubmission('PROCESSING'));

    render(<PollingDetailFixture fetchSubmission={fetchSubmission} initialSubmission={makeSubmission('PROCESSING')} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 3_000);
    });

    expect(fetchSubmission).toHaveBeenCalledTimes(80);
    expect(screen.getByRole('button', { name: 'Làm mới' })).toBeTruthy();
  });

  it('updates the happy path to SUBMITTED without showing a failure banner', async () => {
    const submitted = makeSubmission('SUBMITTED');
    const fetchSubmission = vi.fn(async () => submitted);

    render(<PollingDetailFixture fetchSubmission={fetchSubmission} initialSubmission={makeSubmission('PROCESSING')} />);
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
    });

    expect(Boolean(screen.queryByText('Chờ tiếp nhận'))).toBe(true);
    expect(screen.queryByText('Hồ sơ đang được máy chủ tính toán. Màn hình này sẽ tự cập nhật khi máy chủ xử lý xong.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps a dismissed recovery banner hidden for the same event', () => {
    const recovered = makeSubmission('DRAFT', failureEvent());
    const view = render(<PollingDetailFixture fetchSubmission={vi.fn()} initialSubmission={recovered} />);

    fireEvent.click(screen.getByRole('button', { name: 'Đóng thông báo' }));
    expect(Boolean(screen.queryByRole('alert'))).toBe(false);
    view.rerender(<PollingDetailFixture fetchSubmission={vi.fn()} initialSubmission={recovered} />);
    expect(Boolean(screen.queryByRole('alert'))).toBe(false);
  });
});
