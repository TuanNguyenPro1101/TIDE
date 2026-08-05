import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSubmissionCellBatcher } from '../src/batch';

describe('submission cell batching', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('emits one payload for many edits after the four-second debounce', () => {
    const onFlush = vi.fn();
    const batcher = createSubmissionCellBatcher({ submissionId: 'submission-1', onFlush });

    batcher.push([
      { addr: { sheet: 'S1', row: 9, col: 1 }, value: 1_000_000_000 },
      { addr: { sheet: 'S1', row: 10, col: 1 }, value: 250_000_000 },
    ]);
    batcher.push([
      { addr: { sheet: 'S1', row: 9, col: 1 }, value: 1_100_000_000 },
    ]);

    vi.advanceTimersByTime(3_999);
    expect(onFlush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledWith({
      submissionId: 'submission-1',
      cells: [
        { addr: { sheet: 'S1', row: 9, col: 1 }, value: 1_100_000_000 },
        { addr: { sheet: 'S1', row: 10, col: 1 }, value: 250_000_000 },
      ],
    });
  });

  it('flushes the same batch immediately for an explicit save', () => {
    const onFlush = vi.fn();
    const batcher = createSubmissionCellBatcher({ submissionId: 'submission-2', onFlush });

    batcher.push([{ addr: { sheet: 'S1', row: 9, col: 1 }, value: 1 }]);
    batcher.flush();

    expect(onFlush).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(onFlush).toHaveBeenCalledTimes(1);
  });

  it('keeps the latest adjustment reason beside the latest value in one payload', () => {
    const onFlush = vi.fn();
    const batcher = createSubmissionCellBatcher({ submissionId: 'submission-3', onFlush });
    const addr = { sheet: 'Cash Flow', row: 10, col: 1 };

    batcher.push([{ addr, value: 700, reason: 'Giải trình lần một.' }]);
    batcher.push([{ addr, value: 800, reason: 'Giải trình lần hai.' }]);
    batcher.flush();

    expect(onFlush).toHaveBeenCalledWith({
      submissionId: 'submission-3',
      cells: [{ addr, value: 800, reason: 'Giải trình lần hai.' }],
    });
  });
});
