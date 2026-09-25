// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { objectiveReportResponseSchema, type ObjectiveReportAttentionItem } from '@tide/shared';
import '../src/i18n';
import { ObjectiveReportTable } from '../src/features/reports/ObjectiveReport';

const UNIT_A = '00000000-0000-4000-8000-00000000a001';
const UNIT_B = '00000000-0000-4000-8000-00000000a002';
const UNIT_C = '00000000-0000-4000-8000-00000000a003';
const NAMES: Record<string, string> = { [UNIT_A]: 'Ban Alpha', [UNIT_B]: 'Ban Beta', [UNIT_C]: 'Ban Gamma' };

function item(entityId: string, objectiveCode: string, statusCode: ObjectiveReportAttentionItem['statusCode']): ObjectiveReportAttentionItem {
  return {
    entityId,
    entityCode: objectiveCode.split('-')[0]!,
    entityName: NAMES[entityId]!,
    objectiveCode,
    measure: 'MEASURE',
    statusCode,
    quarterResult: statusCode === 'Không đạt' ? '10' : null,
    explanation: `explain ${objectiveCode}`,
  };
}

function report(attention: ObjectiveReportAttentionItem[]) {
  const statusCounts = ['Đạt', 'Không đạt', 'Đang thực hiện', 'Đã hoàn thành', 'Chưa thực hiện', 'Chưa đánh giá']
    .map((statusCode) => ({ statusCode, count: 0 }));
  const summary = { objectiveCount: 0, linkedObjectiveCount: 0, linkedPercent: null, statusCounts };
  return objectiveReportResponseSchema.parse({
    periodId: '00000000-0000-4000-8000-00000000b001',
    periodCode: '2026-Q3',
    scenarioId: '00000000-0000-4000-8000-00000000b002',
    summary,
    rows: [],
    attention,
    pending: [],
  });
}

// Input order is Gamma, Beta, Alpha so a list that keeps server order cannot
// pass the ordering assertion. Beta holds 2 "Không đạt" and Gamma 1, so a
// header counting over the whole list (3) cannot pass either; Alpha holds
// none and must show no count at all.
const THREE_UNITS = [
  item(UNIT_C, 'G-01', 'Không đạt'),
  item(UNIT_B, 'B-01', 'Không đạt'),
  item(UNIT_B, 'B-02', 'Chưa đánh giá'),
  item(UNIT_B, 'B-03', 'Không đạt'),
  item(UNIT_A, 'A-01', 'Chưa đánh giá'),
  item(UNIT_A, 'A-02', 'Chưa đánh giá'),
];

function groupButtons() {
  return screen.queryAllByRole('button').filter((button) => button.classList.contains('grouped-rows__header'));
}

afterEach(() => cleanup());

describe('objective report attention list grouped by unit', () => {
  it('shows one collapsed group per unit, ordered by unit name, with no row rendered', () => {
    render(<ObjectiveReportTable data={report(THREE_UNITS)} />);

    const buttons = groupButtons();
    expect(buttons.map((button) => button.querySelector('.grouped-rows__label')?.textContent)).toEqual(['Ban Alpha', 'Ban Beta', 'Ban Gamma']);
    for (const button of buttons) expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('explain A-01')).toBeNull();
    expect(screen.queryByText('explain G-01')).toBeNull();
  });

  it('puts each unit\'s own "không đạt" count and row count on its header, and nothing for a unit with none', () => {
    render(<ObjectiveReportTable data={report(THREE_UNITS)} />);

    const [alpha, beta, gamma] = groupButtons();
    expect(within(beta!).getByText('2 không đạt')).toBeTruthy();
    expect(within(beta!).getByText('3 dòng')).toBeTruthy();
    expect(within(gamma!).getByText('1 không đạt')).toBeTruthy();
    expect(within(gamma!).getByText('1 dòng')).toBeTruthy();
    expect(alpha!.querySelector('.grouped-rows__detail')).toBeNull();
    expect(within(alpha!).getByText('2 dòng')).toBeTruthy();
  });

  it('opening one unit shows exactly its rows, without a unit column', () => {
    render(<ObjectiveReportTable data={report(THREE_UNITS)} />);

    fireEvent.click(groupButtons()[1]!);

    expect(screen.getByText('explain B-01')).toBeTruthy();
    expect(screen.getByText('explain B-02')).toBeTruthy();
    expect(screen.getByText('explain B-03')).toBeTruthy();
    expect(screen.queryByText('explain A-01')).toBeNull();
    expect(screen.queryByText('explain G-01')).toBeNull();
    const table = screen.getByRole('table', { name: 'Danh sách mục tiêu cần chú ý' });
    const headers = within(table).getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual(['Mục tiêu', 'Thước đo', 'Trạng thái', 'Kết quả quý', 'Giải trình']);
  });

  it('opens the only group by default when the report holds one unit', () => {
    render(<ObjectiveReportTable data={report(THREE_UNITS.filter((row) => row.entityId === UNIT_A))} />);

    expect(groupButtons()).toHaveLength(1);
    expect(groupButtons()[0]!.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('explain A-01')).toBeTruthy();
  });

  it('shows the empty message and no group when nothing needs attention', () => {
    render(<ObjectiveReportTable data={report([])} />);

    expect(groupButtons()).toHaveLength(0);
    expect(screen.getByText('Không có mục tiêu cần chú ý.')).toBeTruthy();
  });
});
