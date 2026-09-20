// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import '../src/i18n';
import { GroupedRows, type GroupLevel } from '../src/components/GroupedRows';

type Row = { id: string; group: string; sub: string; label: string };

function row(id: string, group: string, sub: string): Row {
  return { id, group, sub, label: `Row ${id}` };
}

function byString(key: 'group' | 'sub'): GroupLevel<Row> {
  return {
    groupKey: (r) => r[key],
    label: (r) => r[key],
    compareGroups: (a, b) => a[key].localeCompare(b[key]),
  };
}

function renderLeafRows(rows: readonly Row[]) {
  return (
    <ul>
      {rows.map((r) => <li key={r.id}>{r.label}</li>)}
    </ul>
  );
}

afterEach(() => cleanup());

describe('GroupedRows', () => {
  it('collapses a multi-group level by default and removes its rows from the DOM — rejects CSS-hiding everything', () => {
    const rows = [row('1', 'A', 'x'), row('2', 'A', 'x'), row('3', 'B', 'x')];
    render(<GroupedRows forceExpanded={false} levels={[byString('group')]} renderLeaf={renderLeafRows} rows={rows} />);

    // Two groups exist ('A', 'B'), so both collapse by default.
    expect(screen.queryByText('Row 1')).toBeNull();
    expect(screen.queryByText('Row 3')).toBeNull();
    // Absent from the DOM, not merely styled away.
    expect(document.querySelector('li')).toBeNull();
    expect(screen.getByRole('button', { name: /A/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('expanding one group reveals exactly its own rows and leaves the sibling collapsed — rejects a single shared "expanded" flag', () => {
    const rows = [row('1', 'A', 'x'), row('2', 'B', 'x')];
    render(<GroupedRows forceExpanded={false} levels={[byString('group')]} renderLeaf={renderLeafRows} rows={rows} />);

    fireEvent.click(screen.getByRole('button', { name: /A/ }));

    expect(screen.getByText('Row 1')).toBeTruthy();
    expect(screen.queryByText('Row 2')).toBeNull();
    expect(screen.getByRole('button', { name: /A/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /B/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('renders a level expanded when exactly one group exists — rejects a blanket collapse', () => {
    const rows = [row('1', 'A', 'x'), row('2', 'A', 'x')];
    render(<GroupedRows forceExpanded={false} levels={[byString('group')]} renderLeaf={renderLeafRows} rows={rows} />);

    expect(screen.getByText('Row 1')).toBeTruthy();
    expect(screen.getByText('Row 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: /A/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('states the leaf-row count per group, not the subgroup count — checked on subgroups of different sizes', () => {
    const rows = [
      row('1', 'A', 'x'), row('2', 'A', 'x'),
      row('3', 'A', 'y'), row('4', 'A', 'y'), row('5', 'A', 'y'), row('6', 'A', 'y'), row('7', 'A', 'y'),
      row('8', 'B', 'z'),
    ];
    render(
      <GroupedRows forceExpanded={false} levels={[byString('group'), byString('sub')]} renderLeaf={renderLeafRows} rows={rows} />,
    );

    // Group A has two subgroups (sizes 2 and 5) — its own header must read 7
    // leaf rows, not "2" (the subgroup count).
    expect(screen.getByRole('button', { name: /A.*7 dòng/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /A.*2 dòng/ })).toBeNull();
  });

  it('is a real button with aria-expanded, toggled by keyboard — rejects a div with an onClick', () => {
    const rows = [row('1', 'A', 'x'), row('2', 'B', 'x')];
    render(<GroupedRows forceExpanded={false} levels={[byString('group')]} renderLeaf={renderLeafRows} rows={rows} />);

    const button = screen.getByRole('button', { name: /A/ });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('aria-expanded')).toBe('false');

    fireEvent.keyDown(button, { key: 'Enter' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Row 1')).toBeTruthy();

    fireEvent.keyDown(button, { key: ' ' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Row 1')).toBeNull();
  });

  it('renders every group expanded while forceExpanded is set — rejects the collapsed default surviving an active filter', () => {
    const rows = [row('1', 'A', 'x'), row('2', 'B', 'x'), row('3', 'C', 'x')];
    render(<GroupedRows forceExpanded rows={rows} levels={[byString('group')]} renderLeaf={renderLeafRows} />);

    expect(screen.getByText('Row 1')).toBeTruthy();
    expect(screen.getByText('Row 2')).toBeTruthy();
    expect(screen.getByText('Row 3')).toBeTruthy();
  });

  it('renders three nested levels of disclosure for a template × period × entity shape', () => {
    const rows = [
      row('1', 'T1', 'P1'),
      row('2', 'T1', 'P2'),
      row('3', 'T2', 'P1'),
    ];
    const levels: GroupLevel<Row>[] = [byString('group'), byString('sub')];
    render(<GroupedRows forceExpanded={false} levels={levels} renderLeaf={renderLeafRows} rows={rows} />);

    // T1 and T2 both collapse (two template groups); nothing from either is visible.
    expect(screen.queryByText('Row 1')).toBeNull();
    expect(screen.queryByText('Row 3')).toBeNull();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('T1'), expect.stringContaining('T2')]),
    );

    fireEvent.click(screen.getByRole('button', { name: /T1/ }));
    // T1 has two periods (P1, P2) so its own period level also collapses.
    expect(screen.queryByText('Row 1')).toBeNull();
    expect(screen.getByRole('button', { name: /P1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /P2/ })).toBeTruthy();
  });
});
