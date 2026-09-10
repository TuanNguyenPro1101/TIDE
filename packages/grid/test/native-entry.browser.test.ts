import { commands, page, userEvent } from '@vitest/browser/context';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { DataValidationStatus } from '@univerjs/core';
import { Grid } from '../src/Grid';
import type { CellAddr } from '@tide/calc-engine';
import type { CellEdit } from '../src/types';
import { createNativeGridInstance } from '../src/native-instance';

declare module '@vitest/browser/context' {
  interface BrowserCommands {
    wheelOver(selector: string, deltaY: number): Promise<void>;
  }
}

async function selectAllEditorText(): Promise<void> {
  const modifier = navigator.platform.startsWith('Mac') ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}a{/${modifier}}`);
}

it('types a Vietnamese numeric edit, refuses a malformed deletion, and keeps a number', async () => {
  await page.viewport(900, 500);
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '500px';
  document.body.append(host);

  const edits: CellEdit[] = [];
  const rejected: string[] = [];
  const selections: unknown[] = [];
  const instance = createNativeGridInstance();
  // Put the target at the centre of the visible canvas so the browser-mode
  // interaction can use the provider's real element double-click command.
  const target = { sheet: 'S1', row: 9, col: 4 } as const;
  const workbook = {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: { sheet: 'S1', row: 0, col: 0 }, value: 'Amount' },
        { addr: target, value: 1_000_000_000, numberFormat: '#,##0', locked: false },
      ],
    }],
  } as const;

  try {
    await instance.mount(
      host,
      workbook,
      false,
      (cells) => edits.push(...cells),
      (selection) => selections.push(selection),
      [],
      target,
      ({ input }) => rejected.push(input),
    );

    // Native mounting happens before the host has a measured render surface in
    // this isolated browser fixture. Exercise the same explicit resize path
    // the web workspace uses before interacting with the canvas.
    await new Promise((resolve) => setTimeout(resolve, 500));
    instance.resize();
    await expect.poll(() => document.querySelector('canvas[id^="univer-sheet-main-canvas"]')).not.toBeNull();
    const canvas = document.querySelector('canvas[id^="univer-sheet-main-canvas"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;

    // The target is centered in the sheet canvas. Keyboard input then
    // exercises Univer's real editor and command path rather than
    // readCellValue directly.
    await userEvent.dblClick(canvas);
    const editor = document.querySelector('[contenteditable="true"]');
    expect(editor).not.toBeNull();
    if (!editor) return;
    Object.assign((editor as HTMLElement).style, {
      left: '0px',
      top: '0px',
      width: '300px',
      height: '24px',
      opacity: '1',
      zIndex: '100',
    });
    (editor as HTMLElement).focus();
    await selectAllEditorText();
    await userEvent.type(editor, '1.000.000.00');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => rejected).toEqual(['1.000.000.00']);
    expect(edits).toEqual([]);

    await userEvent.dblClick(canvas);
    const secondEditor = document.querySelector('[contenteditable="true"]');
    expect(secondEditor).not.toBeNull();
    if (!secondEditor) return;
    await selectAllEditorText();
    await userEvent.type(secondEditor, '1.000');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => edits.at(-1)?.value).toBe(1_000);
    expect(typeof edits.at(-1)?.value).toBe('number');
    expect(instance.readValues([target])).toEqual([1_000]);
  } finally {
    instance.dispose();
    host.remove();
  }
});

it('reads a recalculated formula through the native edit path', async () => {
  await page.viewport(900, 500);
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '500px';
  document.body.append(host);

  const input = { sheet: 'S1', row: 9, col: 4 } as const;
  const formula = { sheet: 'S1', row: 10, col: 4 } as const;
  const threshold = { sheet: 'S1', row: 11, col: 4 } as const;
  const workbook = {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: input, value: 0, numberFormat: '#,##0', locked: false },
        { addr: formula, formula: 'E10*2', value: null, numberFormat: '#,##0', locked: true },
        { addr: threshold, value: 10, numberFormat: '#,##0', locked: true },
      ],
    }],
  } as const;
  const instance = createNativeGridInstance();
  let editObserved = false;
  let recalculationObserved = false;
  let formulaValueAtEdit: number | null = null;

  try {
    await instance.mount(
      host,
      workbook,
      false,
      () => {
        editObserved = true;
      },
      undefined,
      [],
      input,
      undefined,
      () => {
        if (!editObserved) return;
        recalculationObserved = true;
        const value = instance.readValues([formula])[0];
        formulaValueAtEdit = typeof value === 'number' ? value : null;
      },
    );

    await new Promise((resolve) => setTimeout(resolve, 500));
    instance.resize();
    await expect.poll(() => document.querySelector('canvas[id^="univer-sheet-main-canvas"]')).not.toBeNull();
    const canvas = document.querySelector('canvas[id^="univer-sheet-main-canvas"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;

    await userEvent.dblClick(canvas);
    const editor = document.querySelector('[contenteditable="true"]');
    expect(editor).not.toBeNull();
    if (!editor) return;
    (editor as HTMLElement).focus();
    await selectAllEditorText();
    await userEvent.type(editor, '20');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => editObserved, { timeout: 5_000 }).toBe(true);
    await expect.poll(() => recalculationObserved, { timeout: 5_000 }).toBe(true);
    expect(formulaValueAtEdit).toBe(40);
    expect(formulaValueAtEdit).toBeGreaterThan(10);
    expect(instance.readValues([formula])).toEqual([40]);
    expect(instance.readValues([threshold])).toEqual([10]);
  } finally {
    instance.dispose();
    host.remove();
  }
});

it('shows only a centered confirmation action for a protected cell', async () => {
  await page.viewport(900, 500);
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '500px';
  document.body.append(host);

  const target = { sheet: 'S1', row: 9, col: 4 } as const;
  const workbook = {
    sheets: [{
      name: 'S1',
      cells: [{ addr: target, value: 1_000_000_000, numberFormat: '#,##0', locked: true }],
    }],
  } as const;
  const instance = createNativeGridInstance();

  try {
    await instance.mount(host, workbook, false, () => undefined, undefined, [], target);
    await new Promise((resolve) => setTimeout(resolve, 500));
    instance.resize();
    await expect.poll(() => document.querySelector('canvas[id^="univer-sheet-main-canvas"]')).not.toBeNull();
    const canvas = document.querySelector('canvas[id^="univer-sheet-main-canvas"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;

    await userEvent.dblClick(canvas);
    await expect.poll(() => document.querySelector('.sheet-permission-user-dialog')).not.toBeNull();
    const dialog = document.querySelector('.sheet-permission-user-dialog');
    expect(dialog).not.toBeNull();
    if (!dialog) return;

    const close = dialog.querySelector(':scope > button');
    const footer = dialog.querySelector('.univer-flex.univer-justify-end');
    expect(close).not.toBeNull();
    expect(footer).not.toBeNull();
    if (!close || !footer) return;
    expect(getComputedStyle(close).display).toBe('none');
    const actions = footer.querySelectorAll('button');
    expect(actions).toHaveLength(1);
    expect(actions[0]?.textContent).toBe('Xác nhận');
    // Geometry, not `justify-content`. A centred flex container still renders
    // the button hard right when Univer gives it `margin-left: auto`, which is
    // what the founder saw on screen while the property assertion passed.
    const footerBox = footer.getBoundingClientRect();
    const buttonBox = actions[0]!.getBoundingClientRect();
    const offset = Math.abs(
      (buttonBox.left + buttonBox.right) / 2 - (footerBox.left + footerBox.right) / 2,
    );
    // The footer must have free space or this cannot discriminate: with the
    // width override it measures 286px against a 77px button, and flipping to
    // flex-end moves the centre 104px.
    expect(footerBox.width).toBeGreaterThan(buttonBox.width + 100);
    expect(offset).toBeLessThan(2);
  } finally {
    instance.dispose();
    host.remove();
  }
});

it('shows the selected bound cell description in the source bar', async () => {
  await page.viewport(900, 500);
  const mount = document.createElement('div');
  document.body.append(mount);
  const style = document.createElement('style');
  style.textContent = '.tide-grid__canvas { width: 900px; height: 500px; }';
  document.head.append(style);
  const root = createRoot(mount);
  const target = { sheet: 'S1', row: 9, col: 4 } as const;
  const workbook = {
    sheets: [{
      name: 'S1',
      cells: [{ addr: target, value: 1_000_000_000, numberFormat: '#,##0', locked: false }],
    }],
  } as const;

  function Harness() {
    const [selected, setSelected] = useState<CellAddr | null>(null);
    const isTarget = selected?.sheet === target.sheet
      && selected.row === target.row
      && selected.col === target.col;
    return createElement(Grid, {
      workbook,
      readOnly: false,
      onCellsChanged: () => undefined,
      locale: 'vi',
      onSelectionChanged: setSelected,
      formulaBarLabel: 'Công thức hoặc nguồn hình thành',
      formulaBarValue: isTarget ? 'Tiền thu trong kỳ · Số liệu nhập' : 'Chọn một ô',
    });
  }

  try {
    root.render(createElement(Harness));
    await expect.poll(() => document.querySelector('canvas[id^="univer-sheet-main-canvas"]')).not.toBeNull();
    const canvas = document.querySelector('canvas[id^="univer-sheet-main-canvas"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;
    await userEvent.dblClick(canvas);
    await expect.poll(() => document.querySelector('[data-testid="grid-formula-bar"]')?.textContent)
      .toContain('Tiền thu trong kỳ · Số liệu nhập');
  } finally {
    root.unmount();
    mount.remove();
    style.remove();
  }
});

it('keeps the detail panel fixed while a real wheel moves the sheet viewport', async () => {
  await page.viewport(900, 700);
  const style = document.createElement('style');
  style.textContent = '.tide-grid__canvas { width: 820px; height: 320px; }';
  const outer = document.createElement('div');
  outer.id = 'wheel-fixture-outer';
  Object.assign(outer.style, {
    width: '860px',
    height: '360px',
    overflowY: 'auto',
  });
  const mount = document.createElement('div');
  const after = document.createElement('div');
  after.style.height = '500px';
  outer.append(mount, after);
  document.head.append(style);
  document.body.append(outer);
  const root = createRoot(mount);
  const workbook = {
    sheets: [{
      name: 'S1',
      cells: Array.from({ length: 80 }, (_, row) => ({
        addr: { sheet: 'S1', row, col: 0 },
        value: `ROW_${String(row + 1).padStart(2, '0')}`,
      })),
    }],
  } as const;

  try {
    root.render(createElement(Grid, {
      workbook,
      readOnly: true,
      onCellsChanged: () => undefined,
      locale: 'vi',
    }));
    await expect.poll(() => document.querySelector('canvas[id^="univer-sheet-main-canvas"]')).not.toBeNull();
    const canvas = document.querySelector('canvas[id^="univer-sheet-main-canvas"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;
    await new Promise((resolve) => setTimeout(resolve, 300));

    const outerBefore = outer.scrollTop;
    const sheetBefore = (canvas as HTMLCanvasElement).toDataURL();
    await commands.wheelOver('canvas[id^="univer-sheet-main-canvas"]', 240);
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(outer.scrollTop).toBe(outerBefore);
    expect((canvas as HTMLCanvasElement).toDataURL()).not.toBe(sheetBefore);
  } finally {
    root.unmount();
    outer.remove();
    style.remove();
  }
});

// M1c — a MEMBER cell offers its catalogue. The server is still the control
// (M1b refuses an unknown code at submit); this is the dropdown on top.
const STATUSES = ['Đạt', 'Đang thực hiện', 'Không đạt'] as const;
// A code that is NOT in the list and not a plausible typo of one — the exact
// value that reached Ban ATCL's Q1 sheet while absent from their catalogue.
const OFF_LIST = 'Chưa đạt';

it('offers a member cell its catalogue, refuses an off-list value, and shows the dropdown', async () => {
  await page.viewport(900, 500);
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '500px';
  document.body.append(host);

  const target = { sheet: 'S1', row: 9, col: 4 } as const;
  const plain = { sheet: 'S1', row: 8, col: 4 } as const;
  const workbook = {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: plain, value: 'Ghi chú', locked: false },
        { addr: target, value: null, locked: false, vocabulary: STATUSES },
      ],
    }],
  } as const;
  const instance = createNativeGridInstance();

  try {
    await instance.mount(host, workbook, false, () => undefined, undefined, [], target);
    await new Promise((resolve) => setTimeout(resolve, 500));
    instance.resize();
    await expect.poll(() => document.querySelector('canvas[id^="univer-sheet-main-canvas"]')).not.toBeNull();
    const canvas = document.querySelector('canvas[id^="univer-sheet-main-canvas"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;

    // 1 — a rule is present on the cell that declared a vocabulary, and its
    // criteria values are exactly STATUSES in that order. Without the ordered
    // check an empty list, or the wrong cell's list, would pass.
    const applied = await instance.inspectValidation!(target);
    expect(applied.criteria).toEqual([...STATUSES]);

    // 2 — no rule on a neighbouring cell that declared none. Without this an
    // implementation that applies one rule to the whole sheet passes.
    expect((await instance.inspectValidation!(plain)).criteria).toBeNull();

    // 4 — a blank cell reports VALID (allowBlank: true). Checked while the cell
    // is still genuinely empty, before the off-list edit below.
    expect(applied.status).toBe(DataValidationStatus.VALID);

    // 3 — typing OFF_LIST into the cell leaves the validator reporting INVALID.
    // Without this a rule that exists but validates nothing passes — a dropdown
    // that is only decoration.
    await userEvent.dblClick(canvas);
    const editor = document.querySelector('[contenteditable="true"]');
    expect(editor).not.toBeNull();
    if (!editor) return;
    (editor as HTMLElement).focus();
    const modifier = navigator.platform.startsWith('Mac') ? 'Meta' : 'Control';
    await userEvent.keyboard(`{${modifier}>}a{/${modifier}}`);
    await userEvent.type(editor, OFF_LIST);
    await userEvent.keyboard('{Enter}');
    await expect.poll(async () => (await instance.inspectValidation!(target)).status, { timeout: 5_000 })
      .toBe(DataValidationStatus.INVALID);

    // 5 — the dropdown is visible to a user. `getValidatorStatus` reporting
    // INVALID is a statement about the model; this is the arrow the user sees.
    // Univer surfaces a list rule through its own cell dropdown widget
    // (`data-u-comp="sheets-dropdown-list"`), populated with the rule's codes.
    const dropdownVisible = () => {
      const widget = document.querySelector('[data-u-comp="sheets-dropdown-list"]');
      return widget !== null && STATUSES.every((code) => (widget.textContent ?? '').includes(code));
    };
    expect(dropdownVisible()).toBe(false); // not there until the cell is activated
    await userEvent.dblClick(canvas);
    await expect.poll(dropdownVisible, { timeout: 5_000 }).toBe(true);
  } finally {
    instance.dispose();
    host.remove();
  }
});
