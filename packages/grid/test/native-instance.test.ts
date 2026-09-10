import { FUniver } from '@univerjs/core/facade';
import { DataValidationStatus, HorizontalAlign, LocaleType, Univer, UniverInstanceType } from '@univerjs/core';
import { UniverDataValidationPlugin } from '@univerjs/data-validation';
import { UniverSheetsPlugin } from '@univerjs/sheets';
import '@univerjs/sheets/facade';
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation';
import '@univerjs/sheets-data-validation/facade';
import { describe, expect, it } from 'vitest';
import type { CellValue } from '@tide/calc-engine';
import { applyMemberValidations, collectCellChanges, protectLockedCells, readCellValue, toWorkbookData } from '../src/native-instance';

describe('native grid workbook adapter', () => {
  it('parses Vietnamese numeric edits instead of applying JavaScript Number to the rendered text', () => {
    const cases = [
      ['1.000', 1_000],
      ['1.000.000', 1_000_000],
      ['4.222.000.000', 4_222_000_000],
      ['250000000', 250_000_000],
    ] as const;

    for (const [input, expected] of cases) {
      expect(readCellValue({
        getValue: () => input,
        getRawValue: () => input,
      }, true, '#,##0')).toBe(expected);
    }

    // numfmt recognises this as 100,000,000 unless the input is checked
    // against the same format that renders the cell. It must be refused.
    expect(readCellValue({
      getValue: () => '1.000.000.00',
      getRawValue: () => '1.000.000.00',
    }, true, '#,##0')).toBeNull();
  });

  it('keeps the grid formatter and parser inverse for demo money values', () => {
    for (const value of [0, 1_000, 250_000_000, 4_222_000_000]) {
      const display = toWorkbookData({
        sheets: [{
          name: 'S1',
          cells: [{ addr: { sheet: 'S1', row: 0, col: 0 }, value, numberFormat: '#,##0' }],
        }],
      }).sheets.S1 as {
        cellData: Record<number, Record<number, { displayV?: string }>>;
      };
      const rendered = display.cellData[0]?.[0]?.displayV;
      expect(rendered).toBeDefined();
      expect(readCellValue({
        getValue: () => rendered,
        getRawValue: () => rendered,
      }, true, '#,##0')).toBe(value);
    }
  });

  it('uses the grid locale for number-format display and sizes columns to content', () => {
    const snapshot = toWorkbookData({
      sheets: [{
        name: 'S1',
        cells: [
          { addr: { sheet: 'S1', row: 0, col: 0 }, value: 'Chỉ tiêu' },
          { addr: { sheet: 'S1', row: 0, col: 1 }, value: 1_000_000_000, numberFormat: '#,##0' },
          { addr: { sheet: 'S1', row: 1, col: 0 }, value: '12', numberFormat: '#,##0' },
        ],
      }],
    });
    const sheet = snapshot.sheets.S1 as {
      columnData: Record<number, { w: number }>;
      cellData: Record<number, Record<number, { displayV?: string; s?: string; v?: unknown }>>;
    };

    expect(sheet.cellData[0]?.[1]).toMatchObject({
      v: 1_000_000_000,
      displayV: '1.000.000.000',
      s: 'tide-number-format-#,##0',
    });
    expect(sheet.cellData[1]?.[0]).toMatchObject({
      v: 12,
      displayV: '12',
      s: 'tide-number-format-#,##0',
    });
    expect(sheet.columnData[0]?.w).toBeGreaterThan(96);
    expect(sheet.columnData[1]?.w).toBeGreaterThan(96);
    // Right alignment travels with the format: the renderer is handed a
    // string, and an unaligned money column hides magnitude errors.
    expect(snapshot.styles['tide-number-format-#,##0']).toEqual({
      n: { pattern: '#,##0' },
      ht: HorizontalAlign.RIGHT,
    });
  });

  it('keeps authored widths while auto-fitting columns without one', () => {
    const snapshot = toWorkbookData({
      sheets: [{
        name: 'S1',
        columnWidths: { 0: 180 },
        cells: [
          { addr: { sheet: 'S1', row: 0, col: 0 }, value: 'short' },
          { addr: { sheet: 'S1', row: 0, col: 1 }, value: 'Nhãn dài cần tự căn theo nội dung của ô' },
        ],
      }],
    });
    const sheet = snapshot.sheets.S1 as { columnData: Record<number, { w: number }> };

    expect(sheet.columnData[0]?.w).toBe(180);
    expect(sheet.columnData[1]?.w).toBeGreaterThan(180);
  });

  it('rejects an edit to a locked cell in the native command path', async () => {
    const workbookDef = {
      sheets: [{
        name: 'S1',
        cells: [
          { addr: { sheet: 'S1', row: 9, col: 1 }, value: 4_222_000_000, locked: true },
          { addr: { sheet: 'S1', row: 11, col: 1 }, value: 100_000_000 },
        ],
      }],
    } as const;
    const univer = new Univer({ locale: LocaleType.VI_VN, locales: {} });
    univer.registerPlugin(UniverSheetsPlugin);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbookDef) as never);

    const api = FUniver.newAPI(univer);
    const sheet = api.getActiveWorkbook()?.getSheetByName('S1');
    const lockedRange = sheet?.getRange(9, 1);
    const editableRange = sheet?.getRange(11, 1);

    await protectLockedCells(api, workbookDef);
    expect(lockedRange?.getRangePermission().isProtected()).toBe(true);
    const rules = await lockedRange?.getRangePermission().listRules();
    expect(rules?.[0]?.getPoint(api.Enum.RangePermissionPoint.Edit)).toBe(false);

    lockedRange?.setValue(1_000_000_000);
    expect(lockedRange?.getRawValue()).toBe(4_222_000_000);

    editableRange?.setValue(250_000_000);
    expect(editableRange?.getRawValue()).toBe(250_000_000);
    expect(typeof editableRange?.getRawValue()).toBe('number');

    univer.dispose();
  });

  it('keeps a native no-op re-edit numeric through the production change collector', () => {
    const workbookDef = {
      sheets: [{
        name: 'S1',
        cells: [
          {
            addr: { sheet: 'S1', row: 10, col: 1 },
            value: 250_000_000,
            numberFormat: '#,##0',
          },
          {
            addr: { sheet: 'S1', row: 17, col: 1 },
            formula: 'B11+B12',
            value: null,
            locked: true,
          },
        ],
      }],
    } as const;
    const univer = new Univer({ locale: LocaleType.VI_VN, locales: {} });
    univer.registerPlugin(UniverSheetsPlugin);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbookDef) as never);

    const api = FUniver.newAPI(univer);
    const workbook = api.getActiveWorkbook();
    const range = workbook?.getSheetByName('S1')?.getRange(10, 1);
    const commands: string[] = [];
    const commandSubscription = workbook?.onCommandExecuted((command) => {
      commands.push(command.id);
    });
    const numericFormats = new Map([['S1:10:1', '#,##0']]);
    const previous = new Map([['S1:10:1', 250_000_000] as const]);

    expect(range).toBeDefined();
    expect(readCellValue(range, true, '#,##0')).toBe(250_000_000);

    // This is the native edit path: Univer stores the rendered localized text
    // when the user confirms an unchanged formatted value with Enter. The
    // production collector both restores the native number and emits no edit.
    range?.setValue('250.000.000');
    const noOpChanges = collectCellChanges(api, workbookDef, numericFormats, previous);
    expect(noOpChanges).toEqual([]);
    expect(range?.getRawValue()).toBe(250_000_000);

    range?.setValue(300_000_000);
    const changed = collectCellChanges(api, workbookDef, numericFormats, previous);
    expect(changed).toEqual([{
      addr: { sheet: 'S1', row: 10, col: 1 },
      value: 300_000_000,
    }]);
    expect(typeof changed[0]?.value).toBe('number');

    range?.setValue('1.000.000.00');
    const invalidChanges = collectCellChanges(api, workbookDef, numericFormats, previous);
    expect(invalidChanges).toEqual([]);
    expect(range?.getRawValue()).toBe(300_000_000);

    // A valid localized input is parsed as a new numeric value, not persisted
    // as the rendered text.
    range?.setValue('250.000.000');
    const differentLocalizedValue = readCellValue(range, true, '#,##0', 300_000_000);
    expect(differentLocalizedValue).toBe(250_000_000);
    expect(typeof differentLocalizedValue).toBe('number');
    expect(commands.length).toBeGreaterThanOrEqual(2);

    commandSubscription?.dispose();
    univer.dispose();
  });

  it('keeps the existing display read for non-numeric cells', () => {
    const range = {
      getValue: () => 'calculated display',
      getRawValue: () => 'stored raw value',
    };

    expect(readCellValue(range, false)).toBe('calculated display');
  });

  // M1 — a qualitative cell reaches the grid with no numberFormat, and the
  // words a person types survive. The api round suppresses the format
  // (binding.service.ts NUMERIC_VALUE_TYPES); this proves the grid honours it.
  const QUALITATIVE_WITNESS = 'Đơn vị đã hoàn thành 3/5 hạng mục';

  it('keeps a typed sentence in a cell that declares no number format', () => {
    const workbookDef = {
      sheets: [{
        name: 'S1',
        cells: [{ addr: { sheet: 'S1', row: 0, col: 1 }, value: null }],
      }],
    } as const;
    const univer = new Univer({ locale: LocaleType.VI_VN, locales: {} });
    univer.registerPlugin(UniverSheetsPlugin);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbookDef) as never);

    const api = FUniver.newAPI(univer);
    const range = api.getActiveWorkbook()?.getSheetByName('S1')?.getRange(0, 1);
    const previous = new Map<string, CellValue>([['S1:0:1', null]]);

    range?.setValue(QUALITATIVE_WITNESS);
    const changes = collectCellChanges(api, workbookDef, new Map(), previous);

    expect(readCellValue(range, false)).toBe(QUALITATIVE_WITNESS);
    expect(changes).toEqual([{ addr: { sheet: 'S1', row: 0, col: 1 }, value: QUALITATIVE_WITNESS }]);

    univer.dispose();
  });

  // M1c Step 7 — the data-validation model runs headless in jsdom (no render
  // engine, no -ui plugin). This is the part of D70's "does it run in vitest"
  // that a jsdom fixture can answer: the rule is applied, its codes are
  // readable back, an off-list value validates INVALID, and a blank is VALID.
  // The dropdown *arrow* needs the browser fixture (native-entry.browser).
  const MEMBER_CODES = ['Đạt', 'Đang thực hiện', 'Không đạt'];

  it('applies a member list rule and validates against it without a render surface', async () => {
    const workbookDef = {
      sheets: [{
        name: 'S1',
        cells: [
          { addr: { sheet: 'S1', row: 0, col: 0 }, value: null, vocabulary: MEMBER_CODES },
          { addr: { sheet: 'S1', row: 1, col: 0 }, value: 'plain' },
        ],
      }],
    } as const;
    const univer = new Univer({ locale: LocaleType.VI_VN, locales: {} });
    univer.registerPlugin(UniverSheetsPlugin);
    univer.registerPlugin(UniverDataValidationPlugin);
    univer.registerPlugin(UniverSheetsDataValidationPlugin);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbookDef) as never);

    const api = FUniver.newAPI(univer);
    await applyMemberValidations(api as never, workbookDef);

    const sheet = api.getActiveWorkbook()?.getSheetByName('S1');
    const memberRange = sheet?.getRange(0, 0) as unknown as {
      getDataValidation(): { getCriteriaValues(): [string?, string?, string?] } | null;
      getValidatorStatus(): Promise<string[][]>;
      setValue(value: string): unknown;
    };
    const plainRange = sheet?.getRange(1, 0) as unknown as { getDataValidation(): unknown | null };

    expect(JSON.parse(memberRange.getDataValidation()!.getCriteriaValues()[1] ?? '[]')).toEqual(MEMBER_CODES);
    expect(plainRange.getDataValidation()).toBeFalsy();

    expect((await memberRange.getValidatorStatus())[0]?.[0]).toBe(DataValidationStatus.VALID); // blank
    memberRange.setValue('Chưa đạt');
    expect((await memberRange.getValidatorStatus())[0]?.[0]).toBe(DataValidationStatus.INVALID);

    univer.dispose();
  });

  // The control, and the reason this task exists: with a number format the same
  // input is reverted. If this case ever goes green, the suppression in the api
  // round has stopped mattering and the round's whole point is gone.
  it('reverts the same sentence when the cell declares a number format', () => {
    const workbookDef = {
      sheets: [{
        name: 'S1',
        cells: [{ addr: { sheet: 'S1', row: 0, col: 1 }, value: 0, numberFormat: '@' }],
      }],
    } as const;
    const univer = new Univer({ locale: LocaleType.VI_VN, locales: {} });
    univer.registerPlugin(UniverSheetsPlugin);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbookDef) as never);

    const api = FUniver.newAPI(univer);
    const range = api.getActiveWorkbook()?.getSheetByName('S1')?.getRange(0, 1);
    const numericFormats = new Map([['S1:0:1', '@']]);
    const previous = new Map<string, CellValue>([['S1:0:1', 0]]);

    range?.setValue(QUALITATIVE_WITNESS);
    const changes = collectCellChanges(api, workbookDef, numericFormats, previous);

    expect(readCellValue(range, true, '@')).not.toBe(QUALITATIVE_WITNESS);
    expect(changes).toEqual([]);

    univer.dispose();
  });
});
