// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { submissionSummarySchema } from '@tide/shared';
import { SubmissionQueue } from '../src/features/submissions/SubmissionQueue';
import { formatPeriodCode } from '../src/i18n';

const base = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  tvId: '00000000-0000-4000-8000-000000000802',
  periodId: '00000000-0000-4000-8000-000000000303',
  periodCode: '2026-03',
  scenarioId: '00000000-0000-4000-8000-000000000601',
  state: 'DRAFT' as const,
  versionNo: 1,
  supersedesId: null,
  isCurrent: true,
  dueAt: '2026-03-09T01:00:00.000Z',
  submittedAt: null,
  createdAt: '2026-03-01T01:00:00.000Z',
};

function submission(input: {
  entityId: string;
  entityCode: string;
  entityName: string;
  kind: 'UNIT' | 'CONSOLIDATED';
  submissionId: string;
}) {
  return submissionSummarySchema.parse({ ...base, ...input });
}

const parentUnit = submission({
  submissionId: '00000000-0000-4000-8000-000000000901',
  entityId: '00000000-0000-4000-8000-000000000101',
  entityCode: 'PARENT',
  entityName: 'Tổng công ty',
  kind: 'UNIT',
});

const parentConsolidated = submission({
  submissionId: '00000000-0000-4000-8000-000000000902',
  entityId: '00000000-0000-4000-8000-000000000101',
  entityCode: 'PARENT',
  entityName: 'Tổng công ty',
  kind: 'CONSOLIDATED',
});

afterEach(() => cleanup());

describe('submission queue identity labels', () => {
  it('formats monthly period codes and keeps unknown codes unchanged', () => {
    expect(formatPeriodCode('2026-03')).toBe('Tháng 03/2026');
    expect(formatPeriodCode('FY-2026')).toBe('FY-2026');
  });

  it('distinguishes parent unit and consolidated rows with finance-readable periods', () => {
    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
        onSelect={() => undefined}
        selectedId={null}
        submissions={[parentUnit, parentConsolidated]}
      />,
    );

    expect(screen.getAllByText('Tổng công ty · PARENT').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Kỳ · Tháng 03/2026').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Hồ sơ đơn vị').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Hồ sơ hợp nhất').length).toBeGreaterThan(0);
  });

  it('searches the kind label instead of exposing an opaque identifier', () => {
    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
        onSelect={() => undefined}
        selectedId={null}
        submissions={[parentUnit, parentConsolidated]}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm' }), {
      target: { value: 'hợp nhất' },
    });

    expect(screen.getAllByText('Hồ sơ hợp nhất').length).toBeGreaterThan(0);
    expect(screen.queryByText('Hồ sơ đơn vị')).toBeNull();
  });
});
