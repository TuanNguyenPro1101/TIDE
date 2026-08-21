export const QUEUE_START_MAX_ATTEMPTS = 6;
export const QUEUE_START_INITIAL_BACKOFF_MS = 1_000;

export type QueueStartState = 'starting' | 'connected' | 'unavailable';

export interface QueueStartStatus {
  readonly state: QueueStartState;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly lastError: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export interface QueueStartRetryOptions {
  readonly run: () => Promise<void>;
  readonly onAttempt: (attempt: number) => void;
  readonly onRetry: (input: {
    readonly attempt: number;
    readonly error: unknown;
    readonly backoffMs: number;
  }) => void;
  readonly onExhausted: (input: { readonly attempt: number; readonly error: unknown }) => void;
}

/**
 * Queue startup is optional to API boot, but it is not optional to queue work.
 * Keep the retry budget in one place so submit and export cannot quietly get
 * different recovery behaviour.
 */
export async function startWithRetry(options: QueueStartRetryOptions): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= QUEUE_START_MAX_ATTEMPTS; attempt += 1) {
    options.onAttempt(attempt);
    try {
      await options.run();
      return;
    } catch (error) {
      lastError = error;
      if (attempt === QUEUE_START_MAX_ATTEMPTS) break;

      const backoffMs = QUEUE_START_INITIAL_BACKOFF_MS * (2 ** (attempt - 1));
      options.onRetry({ attempt, error, backoffMs });
      await delay(backoffMs);
    }
  }

  options.onExhausted({
    attempt: QUEUE_START_MAX_ATTEMPTS,
    error: lastError,
  });
}

export function toQueueStartStatus(
  state: QueueStartState,
  attempt: number,
  lastError: unknown,
): QueueStartStatus {
  return {
    state,
    attempt,
    maxAttempts: QUEUE_START_MAX_ATTEMPTS,
    lastError: lastError === null || lastError === undefined ? null : errorMessage(lastError),
  };
}
