// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { submissionSummarySchema } from '@tide/shared';
import { SubmissionQueue } from '../src/features/submissions/SubmissionQueue';

const templates = [
  { code: 'CASHFLOW_DEMO', name: 'Dòng tiền Demo' },
  { code: 'DEBT_PLAN', name: 'Kế hoạch vay – trả nợ' },
] as const;
const periods = ['2026-01', '2026-02'] as const;
const entities = [
  { id: '00000000-0000-4000-8000-000000000101', code: 'PARENT', name: 'Tổng công ty' },
  { id: '00000000-0000-4000-8000-000000000102', code: 'UNIT_A', name: 'Đơn vị A' },
  { id: '00000000-0000-4000-8000-000000000103', code: 'UNIT_B', name: 'Đơn vị B' },
] as const;

let counter = 0;
function submission(template: typeof templates[number], period: typeof periods[number], entity: typeof entities[number]) {
  counter += 1;
  return submissionSummarySchema.parse({
    tenantId: '00000000-0000-4000-8000-000000000001',
    tvId: '00000000-0000-4000-8000-000000000802',
    templateCode: template.code,
    templateName: template.name,
    entityId: entity.id,
    entityCode: entity.code,
    entityName: entity.name,
    periodId: `00000000-0000-4000-8000-0000000003${String(periods.indexOf(period)).padStart(2, '0')}`,
    periodCode: period,
    scenarioId: '00000000-0000-4000-8000-000000000601',
    kind: 'UNIT',
    state: 'DRAFT',
    submissionId: `00000000-0000-4000-8000-0000000009${String(counter).padStart(2, '0')}`,
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: '2026-02-05T01:00:00.000Z',
    submittedAt: null,
    createdAt: '2026-01-05T01:00:00.000Z',
  });
}

// Two templates × two periods × three entities — every combination, matching
// BRIEF-U1's own acceptance fixture shape.
const grid = templates.flatMap((template) => periods.flatMap((period) => entities.map((entity) => (
  submission(template, period, entity)
))));

// The group header's own text is fixed to just the label (BRIEF-U1); the
// leaf-row count sits in a sibling span, so a button's *accessible name*
// (label + count concatenated) is not what the acceptance table means by
// "the group header's text". Resolve the disclosure button from the label
// span alone, decoupled from the count.
function groupButton(label: string): HTMLElement {
  return screen.getByText(label, { selector: '.grouped-rows__label' }).closest('button')!;
}

afterEach(() => cleanup());

describe('SubmissionQueue grouping (BRIEF-U1)', () => {
  it('renders three levels of disclosure, and a collapsed group\'s leaf rows are absent from the DOM — rejects rendering everything and styling it away', () => {
    render(
      <SubmissionQueue error={null} loading={false} onOpen={() => undefined} onRefresh={() => undefined} selectedId={null} submissions={grid} />,
    );

    // Template level: two groups, collapsed by default.
    const cashflowHeader = groupButton('Dòng tiền Demo');
    const debtHeader = groupButton('Kế hoạch vay – trả nợ');
    expect(cashflowHeader.getAttribute('aria-expanded')).toBe('false');
    expect(debtHeader.getAttribute('aria-expanded')).toBe('false');

    // Nothing below the template level exists yet — absent from the DOM.
    expect(screen.queryByText('Tháng 01/2026', { selector: '.grouped-rows__label' })).toBeNull();
    expect(screen.queryByText('Tổng công ty', { selector: '.grouped-rows__label' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Mở chi tiết/ })).toBeNull();

    fireEvent.click(cashflowHeader);
    // Period level (two periods under CASHFLOW_DEMO) also collapses.
    const periodHeader = groupButton('Tháng 01/2026');
    expect(periodHeader.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Tổng công ty', { selector: '.grouped-rows__label' })).toBeNull();
    // The sibling template's own rows are still nowhere in the DOM.
    expect(screen.queryByText('Kế hoạch vay – trả nợ')?.closest('button')?.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: /^Mở chi tiết/ })).toBeNull();

    fireEvent.click(periodHeader);
    // Entity level (three entities) also collapses.
    expect(groupButton('Tổng công ty').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: /^Mở chi tiết/ })).toBeNull();

    fireEvent.click(groupButton('Tổng công ty'));
    expect(screen.getByRole('button', { name: /^Mở chi tiết/ })).toBeTruthy();
  });

  it('states the leaf-row count per group — checked on a group with two subgroups of different sizes, rejects counting subgroups or the whole screen', () => {
    // Give CASHFLOW_DEMO / 2026-01 a second row for one entity, so its
    // period group holds two entity subgroups of different sizes: 4 rows for
    // 2026-01 (the extra one) against 3 for 2026-02.
    const extra = submission(templates[0], '2026-01', entities[0]);
    render(
      <SubmissionQueue
        error={null}
        loading={false}
        onOpen={() => undefined}
        onRefresh={() => undefined}
        selectedId={null}
        submissions={[...grid, extra]}
      />,
    );

    fireEvent.click(groupButton('Dòng tiền Demo'));
    // The template group holds 6 + 1 = 7 leaf rows in total (not "2", the
    // number of period subgroups underneath it).
    expect(groupButton('Dòng tiền Demo').textContent).toContain('7 dòng');
    expect(groupButton('Tháng 01/2026').textContent).toContain('4 dòng');
    expect(groupButton('Tháng 02/2026').textContent).toContain('3 dòng');
  });

  it('does not render a group whose only matching row is filtered out, and renders the remaining groups expanded — rejects filtering inside the leaf only and the collapsed default surviving a search', () => {
    render(
      <SubmissionQueue error={null} loading={false} onOpen={() => undefined} onRefresh={() => undefined} selectedId={null} submissions={grid} />,
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Lọc theo kỳ' }), {
      target: { value: '2026-02' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm' }), {
      target: { value: 'DEBT_PLAN' },
    });

    // Only DEBT_PLAN / 2026-02 rows match; CASHFLOW_DEMO has none left after
    // filtering and must not render at all (not even its header).
    expect(screen.queryByText('Dòng tiền Demo')).toBeNull();
    expect(screen.queryByText('Tháng 01/2026', { selector: '.grouped-rows__label' })).toBeNull();

    // The surviving template/period/entity groups render expanded because a
    // filter is active — the reader already narrowed to what they searched.
    expect(groupButton('Kế hoạch vay – trả nợ').getAttribute('aria-expanded')).toBe('true');
    expect(groupButton('Tháng 02/2026').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('button', { name: /^Mở chi tiết/ }).length).toBe(3);
  });

  it('fixes the group header text: template name, period code, and entity name', () => {
    render(
      <SubmissionQueue error={null} loading={false} onOpen={() => undefined} onRefresh={() => undefined} selectedId={null} submissions={grid} />,
    );

    expect(groupButton('Dòng tiền Demo')).toBeTruthy();
    fireEvent.click(groupButton('Dòng tiền Demo'));
    expect(groupButton('Tháng 01/2026')).toBeTruthy();
    fireEvent.click(groupButton('Tháng 01/2026'));
    expect(groupButton('Tổng công ty')).toBeTruthy();
  });

  it('orders period groups by code descending (newest first) and template/entity groups by name', () => {
    render(
      <SubmissionQueue error={null} loading={false} onOpen={() => undefined} onRefresh={() => undefined} selectedId={null} submissions={grid} />,
    );

    // Template groups ordered by name: "Dòng tiền Demo" before "Kế hoạch...".
    const cashflowHeader = groupButton('Dòng tiền Demo');
    const topLevelButtons = [...cashflowHeader.parentElement!.parentElement!.children].map((el) => el.querySelector('.grouped-rows__label')?.textContent);
    expect(topLevelButtons.indexOf('Dòng tiền Demo')).toBeLessThan(topLevelButtons.indexOf('Kế hoạch vay – trả nợ'));

    fireEvent.click(cashflowHeader);
    const periodGroupList = groupButton('Tháng 01/2026').closest('.grouped-rows__group')!.parentElement!;
    const periodOrder = [...periodGroupList.children].map((el) => el.querySelector('.grouped-rows__label')?.textContent);
    // Newest period first: 2026-02 before 2026-01.
    expect(periodOrder).toEqual(['Tháng 02/2026', 'Tháng 01/2026']);

    // Entity groups ordered by name, checked within one (template, period)
    // group so the check is not confused by the same three names repeating
    // once per group.
    fireEvent.click(groupButton('Tháng 02/2026'));
    const entityGroupList = groupButton('Tổng công ty').closest('.grouped-rows__group')!.parentElement!;
    const entityOrder = [...entityGroupList.children].map((el) => el.querySelector('.grouped-rows__label')?.textContent);
    expect(entityOrder).toEqual(['Đơn vị A', 'Đơn vị B', 'Tổng công ty']);
  });

  it('each disclosure is a real button with aria-expanded, toggled by keyboard', () => {
    render(
      <SubmissionQueue error={null} loading={false} onOpen={() => undefined} onRefresh={() => undefined} selectedId={null} submissions={grid} />,
    );

    const button = groupButton('Dòng tiền Demo');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });
});
