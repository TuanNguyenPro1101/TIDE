import { page, userEvent } from '@vitest/browser/context';
import { expect, it } from 'vitest';
import type { CellEdit } from '../src/types';
import { createNativeGridInstance } from '../src/native-instance';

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
    await userEvent.keyboard('{Control>}a{/Control}');
    await userEvent.type(editor, '1.000.000.00');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => rejected).toEqual(['1.000.000.00']);
    expect(edits).toEqual([]);

    await userEvent.dblClick(canvas);
    const secondEditor = document.querySelector('[contenteditable="true"]');
    expect(secondEditor).not.toBeNull();
    if (!secondEditor) return;
    await userEvent.keyboard('{Control>}a{/Control}');
    await userEvent.type(secondEditor, '1.000');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => edits.at(-1)?.value).toBe(1_000);
    expect(typeof edits.at(-1)?.value).toBe('number');
  } finally {
    instance.dispose();
    host.remove();
  }
});
