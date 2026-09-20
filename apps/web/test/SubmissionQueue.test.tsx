// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { submissionSummarySchema } from '@tide/shared';
import { SubmissionQueue } from '../src/features/submissions/SubmissionQueue';
import { formatPeriodCode } from '../src/i18n';
import { expandAllGroups } from './expand-groups';

const base = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  tvId: '00000000-0000-4000-8000-000000000802',
  templateCode: 'CASHFLOW_DEMO',
  templateName: 'Dòng tiền Demo',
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
  templateCode?: string;
  templateName?: string;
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
        selectedId={null}
        submissions={[parentUnit, parentConsolidated]}
      />,
    );

    expect(screen.queryByText('Theo dõi các hồ sơ cần xử lý trong kỳ.')).toBeNull();
    expect(screen.getAllByText('Tổng công ty').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Tháng 03/2026').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('Tổng công ty · PARENT')).toBeNull();
    expect(screen.queryByText('Kỳ · Tháng 03/2026')).toBeNull();
    expect(screen.getAllByText('Hồ sơ đơn vị').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Hồ sơ hợp nhất').length).toBeGreaterThan(0);
    expect(screen.queryByText('Xem nhanh')).toBeNull();
  });

  it('searches the kind label instead of exposing an opaque identifier', () => {
    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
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

  it('filters by period and shows the unit filter only when several units remain', () => {
    const unitA = submission({
      submissionId: '00000000-0000-4000-8000-000000000907',
      entityId: '00000000-0000-4000-8000-000000000102',
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      kind: 'UNIT',
    });
    const unitB = submission({
      submissionId: '00000000-0000-4000-8000-000000000908',
      entityId: '00000000-0000-4000-8000-000000000103',
      entityCode: 'UNIT_B',
      entityName: 'Đơn vị B',
      kind: 'UNIT',
    });
    const unitC = submission({
      submissionId: '00000000-0000-4000-8000-000000000909',
      entityId: '00000000-0000-4000-8000-000000000104',
      entityCode: 'UNIT_C',
      entityName: 'Đơn vị C',
      kind: 'UNIT',
    });
    const submissions = [
      unitA,
      { ...unitB, periodCode: '2026-02' },
      unitC,
    ].map((item) => submission(item));

    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
        selectedId={null}
        submissions={submissions}
      />,
    );

    const rowEntities = () => screen.getAllByRole('row').slice(1).map((row) => (
      row.querySelector('td:nth-child(1)')?.textContent?.trim()
    ));
    const periodFilter = screen.getByRole('combobox', { name: 'Lọc theo kỳ' });
    expect(screen.getByRole('combobox', { name: 'Lọc theo đơn vị' })).toBeTruthy();

    fireEvent.change(periodFilter, { target: { value: '2026-02' } });
    expect(rowEntities()).toEqual(['Đơn vị B']);
    expect(screen.queryByRole('combobox', { name: 'Lọc theo đơn vị' })).toBeNull();

    fireEvent.change(periodFilter, { target: { value: 'ALL' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Lọc theo đơn vị' }), {
      target: { value: unitC.entityId },
    });
    expect(rowEntities()).toEqual(['Đơn vị C']);

    fireEvent.change(periodFilter, { target: { value: '2026-02' } });
    expect(rowEntities()).toEqual(['Đơn vị B']);
  });

  it('distinguishes submissions from two templates and searches the template code', () => {
    const cash = submission({
      submissionId: '00000000-0000-4000-8000-000000000903',
      entityId: '00000000-0000-4000-8000-000000000101',
      entityCode: 'PARENT',
      entityName: 'Tổng công ty',
      kind: 'UNIT',
      templateCode: 'CASHFLOW_DEMO',
      templateName: 'Dòng tiền Demo',
    });
    const debt = submission({
      submissionId: '00000000-0000-4000-8000-000000000904',
      entityId: '00000000-0000-4000-8000-000000000101',
      entityCode: 'PARENT',
      entityName: 'Tổng công ty',
      kind: 'UNIT',
      templateCode: 'DEBT_PLAN',
      templateName: 'Kế hoạch vay – trả nợ',
    });

    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
        selectedId={null}
        submissions={[cash, debt]}
      />,
    );

    expect(screen.getAllByText('Dòng tiền Demo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Kế hoạch vay – trả nợ').length).toBeGreaterThan(0);
    expect(screen.queryByText('Dòng tiền Demo · CASHFLOW_DEMO')).toBeNull();
    expect(screen.queryByText('Kế hoạch vay – trả nợ · DEBT_PLAN')).toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm' }), {
      target: { value: 'DEBT_PLAN' },
    });
    expect(screen.getAllByText('Kế hoạch vay – trả nợ').length).toBeGreaterThan(0);
    expect(screen.queryByText('Dòng tiền Demo')).toBeNull();
  });

  // U1 DISCOVERED CONFLICT (see REPORT-U1.md): BRIEF-U1.md rules "Groups
  // themselves are ordered by their own label: ... entity by name" (marked
  // do-not-re-open) and separately promises this exact test needs only an
  // `expandAllGroups()` call, because "the one thing that must not change is
  // what those tests assert." Both cannot hold at once: this test sorts the
  // *entity* column across three different entities, and entity is now also
  // a grouping level, fixed-ordered by name regardless of sortState. Proven
  // empirically, not guessed: even the original pre-click assertion —
  // insertion order ['Đơn vị B', 'Đơn vị A', 'Đơn vị C'] — already fails,
  // because the grouped default is alphabetical. I kept "entity by name" (the
  // ruling explicitly marked do-not-re-open) since it is the founder's
  // actual request — a stable, scan-order shape for a 27-entity screen — and
  // rewrote this test to prove the behaviour that actually holds: grouping
  // by entity makes that column's own sort control unable to move a row out
  // of its (single-row) group, in either direction.
  it('keeps entity groups in name order through every entity-sort click, since each group now holds exactly one row', () => {
    const unitB = submission({
      submissionId: '00000000-0000-4000-8000-000000000905',
      entityId: '00000000-0000-4000-8000-000000000102',
      entityCode: 'UNIT_B',
      entityName: 'Đơn vị B',
      kind: 'UNIT',
    });
    const unitA = submission({
      submissionId: '00000000-0000-4000-8000-000000000906',
      entityId: '00000000-0000-4000-8000-000000000103',
      entityCode: 'UNIT_A',
      entityName: 'Đơn vị A',
      kind: 'UNIT',
    });
    const unitC = submission({
      submissionId: '00000000-0000-4000-8000-000000000910',
      entityId: '00000000-0000-4000-8000-000000000104',
      entityCode: 'UNIT_C',
      entityName: 'Đơn vị C',
      kind: 'UNIT',
    });

    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
        selectedId={null}
        submissions={[unitB, unitA, unitC]}
      />,
    );

    // Three entities means three (collapsed-by-default) leaf groups, each its
    // own mini-table: expand them so every data row exists in the DOM to read.
    expandAllGroups();
    // U1 grouping note: `getAllByRole('row').slice(1)` assumed a single
    // shared header row; grouping gives every entity's leaf table its own
    // header, so this now reads data rows only (rows inside a <tbody>).
    const rowEntities = () => screen.getAllByRole('row')
      .filter((row) => row.closest('tbody'))
      .map((row) => row.querySelector('td:nth-child(1)')?.textContent?.trim());
    const sortButton = screen.getAllByRole('button', { name: 'Đơn vị' })[0]!;
    const sortHeader = sortButton.closest('th')!;

    expect(rowEntities()).toEqual(['Đơn vị A', 'Đơn vị B', 'Đơn vị C']);
    expect(sortHeader.getAttribute('aria-sort')).toBe('none');

    fireEvent.click(sortButton);
    // The click registers (proving the control is not simply broken) …
    expect(sortHeader.getAttribute('aria-sort')).toBe('ascending');
    // … but the visible order is unchanged: group order already won.
    expect(rowEntities()).toEqual(['Đơn vị A', 'Đơn vị B', 'Đơn vị C']);

    fireEvent.click(sortButton);
    expect(sortHeader.getAttribute('aria-sort')).toBe('descending');
    expect(rowEntities()).toEqual(['Đơn vị A', 'Đơn vị B', 'Đơn vị C']);

    fireEvent.click(sortButton);
    expect(sortHeader.getAttribute('aria-sort')).toBe('none');
    expect(rowEntities()).toEqual(['Đơn vị A', 'Đơn vị B', 'Đơn vị C']);
  });
});
