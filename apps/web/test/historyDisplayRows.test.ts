import { describe, expect, it } from 'vitest';
import type { SubmissionEvent } from '@tide/shared';

import { collapseProcessingHistory } from '../src/features/submissions/SubmissionDetail';

const submissionId = '00000000-0000-4000-8000-000000009901';

function event(
  eventId: string,
  fromState: SubmissionEvent['fromState'],
  toState: SubmissionEvent['toState'],
  comment: string | null,
): SubmissionEvent {
  return {
    eventId,
    submissionId,
    fromState,
    toState,
    actor: '00000000-0000-4000-8000-000000009902',
    actorName: null,
    comment,
    failureCode: null,
    at: '2026-03-05T06:15:36.089332Z',
  };
}

describe('submission history display rows', () => {
  it('collapses an adjacent processing pair into one business transition and keeps the comment once', () => {
    const comment = 'Thiếu hụt do tiến độ thu hồi công nợ chậm.';
    const rows = collapseProcessingHistory([
      event('00000000-0000-4000-8000-000000009903', 'DRAFT', 'PROCESSING', comment),
      event('00000000-0000-4000-8000-000000009904', 'PROCESSING', 'SUBMITTED', null),
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fromState: 'DRAFT',
      toState: 'SUBMITTED',
      comment,
    });
    expect(rows[0]?.fromState).not.toBe('PROCESSING');
    expect(rows[0]?.toState).not.toBe('PROCESSING');
  });

  it('collapses the same pair when equal timestamps leave the API array backwards', () => {
    const rows = collapseProcessingHistory([
      event('00000000-0000-4000-8000-000000009904', 'PROCESSING', 'SUBMITTED', 'Submit comment'),
      event('00000000-0000-4000-8000-000000009903', 'DRAFT', 'PROCESSING', 'Submit comment'),
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fromState: 'DRAFT', toState: 'SUBMITTED' });
    expect(rows[0]?.comment).toBe('Submit comment');
  });

  it('does not alter history that has no processing events', () => {
    const rows = [
      event('00000000-0000-4000-8000-000000009905', null, 'DRAFT', null),
      event('00000000-0000-4000-8000-000000009906', 'DRAFT', 'SUBMITTED', 'Submit comment'),
      event('00000000-0000-4000-8000-000000009907', 'SUBMITTED', 'UNDER_REVIEW', null),
    ];

    expect(collapseProcessingHistory(rows)).toEqual(rows);
  });

  it('keeps a failed processing pair visible so the returned draft and reason are readable', () => {
    const rows = collapseProcessingHistory([
      event('00000000-0000-4000-8000-000000009908', 'DRAFT', 'PROCESSING', null),
      {
        ...event('00000000-0000-4000-8000-000000009909', 'PROCESSING', 'DRAFT', null),
        failureCode: 'MIN_CASH_COMMENT_REQUIRED',
      },
    ]);

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => [row.fromState, row.toState])).toEqual([
      ['DRAFT', 'PROCESSING'],
      ['PROCESSING', 'DRAFT'],
    ]);
    expect(rows[1]?.failureCode).toBe('MIN_CASH_COMMENT_REQUIRED');
  });
});
