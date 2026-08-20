import { useCallback, useEffect, useRef, useState } from 'react';
import type { GetSubmissionResponse } from '@tide/shared';

export const PROCESSING_POLL_INTERVAL_MS = 3_000;
export const PROCESSING_POLL_MAX_ATTEMPTS = 80;

type UseSubmissionProcessingPollArgs = {
  enabled: boolean;
  submissionId: string | null;
  submissionState: GetSubmissionResponse['submission']['state'] | null;
  fetchSubmission: (submissionId: string) => Promise<GetSubmissionResponse>;
  onSubmission: (submission: GetSubmissionResponse) => void;
  onProcessingComplete: () => void;
};

/**
 * Poll one selected detail while it is in the server's internal PROCESSING
 * seam. The queue is deliberately not refreshed here; the parent decides what
 * to do once a response leaves PROCESSING.
 */
export function useSubmissionProcessingPoll({
  enabled,
  submissionId,
  submissionState,
  fetchSubmission,
  onSubmission,
  onProcessingComplete,
}: UseSubmissionProcessingPollArgs): { exhausted: boolean; restart: () => void } {
  const [restartKey, setRestartKey] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const fetchSubmissionRef = useRef(fetchSubmission);
  const onSubmissionRef = useRef(onSubmission);
  const onProcessingCompleteRef = useRef(onProcessingComplete);

  fetchSubmissionRef.current = fetchSubmission;
  onSubmissionRef.current = onSubmission;
  onProcessingCompleteRef.current = onProcessingComplete;

  const restart = useCallback(() => {
    setRestartKey((current) => current + 1);
  }, []);

  useEffect(() => {
    setExhausted(false);
    if (!enabled || !submissionId || submissionState !== 'PROCESSING') return undefined;

    const polledSubmissionId = submissionId;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (!active) return;
      if (attempts >= PROCESSING_POLL_MAX_ATTEMPTS) {
        setExhausted(true);
        return;
      }

      timer = setTimeout(() => {
        timer = null;
        if (!active) return;
        attempts += 1;
        void fetchSubmissionRef.current(polledSubmissionId)
          .then((result) => {
            if (!active) return;
            onSubmissionRef.current(result);
            if (result.submission.state !== 'PROCESSING') {
              onProcessingCompleteRef.current();
              return;
            }
            schedule();
          })
          .catch(() => {
            if (active) schedule();
          });
      }, PROCESSING_POLL_INTERVAL_MS);
    };

    schedule();
    return () => {
      active = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [enabled, restartKey, submissionId, submissionState]);

  return { exhausted, restart };
}
