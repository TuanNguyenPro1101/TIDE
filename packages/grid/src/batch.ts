import { useCallback, useEffect, useRef } from 'react';
import type { CellEdit, SubmissionCellBatch } from './types';

const DEFAULT_DEBOUNCE_MS = 4_000;

export interface SubmissionCellBatcher {
  push(cells: readonly CellEdit[]): void;
  flush(): void;
  clear(): void;
  dispose(): void;
}

export interface SubmissionCellBatcherOptions {
  submissionId: string;
  onFlush: (batch: SubmissionCellBatch) => void;
  delayMs?: number;
}

function editKey(edit: CellEdit): string {
  return `${edit.addr.sheet}:${edit.addr.row}:${edit.addr.col}`;
}

export function createSubmissionCellBatcher({
  submissionId,
  onFlush,
  delayMs = DEFAULT_DEBOUNCE_MS,
}: SubmissionCellBatcherOptions): SubmissionCellBatcher {
  const pending = new Map<string, CellEdit>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const clearTimer = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const clear = () => {
    pending.clear();
    clearTimer();
  };

  const flush = () => {
    clearTimer();
    if (disposed || pending.size === 0) {
      return;
    }

    const cells = [...pending.values()];
    pending.clear();
    onFlush({ submissionId, cells });
  };

  const push = (cells: readonly CellEdit[]) => {
    if (disposed || cells.length === 0) {
      return;
    }

    for (const cell of cells) {
      pending.set(editKey(cell), cell);
    }

    clearTimer();
    timer = setTimeout(flush, delayMs);
  };

  return {
    push,
    flush,
    clear,
    dispose: () => {
      disposed = true;
      clear();
    },
  };
}

export function useSubmissionCellBatch({
  submissionId,
  onFlush,
  delayMs = DEFAULT_DEBOUNCE_MS,
}: SubmissionCellBatcherOptions) {
  const onFlushRef = useRef(onFlush);
  onFlushRef.current = onFlush;
  const batcherRef = useRef<SubmissionCellBatcher | null>(null);

  useEffect(() => {
    const batcher = createSubmissionCellBatcher({
      submissionId,
      delayMs,
      onFlush: (batch) => onFlushRef.current(batch),
    });
    batcherRef.current = batcher;

    return () => {
      batcher.flush();
      batcher.dispose();
      if (batcherRef.current === batcher) {
        batcherRef.current = null;
      }
    };
  }, [delayMs, submissionId]);

  const push = useCallback((cells: readonly CellEdit[]) => {
    batcherRef.current?.push(cells);
  }, []);

  const flush = useCallback(() => {
    batcherRef.current?.flush();
  }, []);

  const clear = useCallback(() => {
    batcherRef.current?.clear();
  }, []);

  return { push, flush, clear };
}
