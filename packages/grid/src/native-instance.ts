import { FUniver } from '@univerjs/core/facade';
import { HorizontalAlign, InterceptorEffectEnum, LocaleType, numfmt, Univer, UniverInstanceType } from '@univerjs/core';
import viDesign from '@univerjs/design/locale/vi-VN';
import { UniverDocsPlugin } from '@univerjs/docs';
import { RichTextEditor, UniverDocsUIPlugin } from '@univerjs/docs-ui';
import viDocsUi from '@univerjs/docs-ui/locale/vi-VN';
import { IRenderManagerService, UniverRenderEnginePlugin } from '@univerjs/engine-render';
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula';
import { INTERCEPTOR_POINT, SheetInterceptorService, UniverSheetsPlugin } from '@univerjs/sheets';
import {
  FormulaCalculationSessionController,
  TriggerCalculationController,
  UniverSheetsFormulaPlugin,
} from '@univerjs/sheets-formula';
import '@univerjs/sheets-formula/facade';
import { EMBEDDING_FORMULA_EDITOR_COMPONENT_KEY, UniverSheetsUIPlugin } from '@univerjs/sheets-ui';
import viSheetsUi from '@univerjs/sheets-ui/locale/vi-VN';
import { ComponentManager, UniverUIPlugin } from '@univerjs/ui';
import viUi from '@univerjs/ui/locale/vi-VN';
import type { CellAddr, CellValue, WorkbookDef } from '@tide/calc-engine';
import type { CellEdit, GridInstance } from './types';

type StoredCell = { v?: unknown; f?: string; s?: string; displayV?: string };

type StoredStyle = {
  n?: { pattern: string };
  ht?: HorizontalAlign;
  bg?: { rgb: string };
};

const GRID_NUMBER_LOCALE = 'vi';

function toStoredValue(value: CellValue): unknown {
  if (value && typeof value === 'object' && 'code' in value) {
    return value.code;
  }
  return value;
}

function toCellValue(value: unknown): CellValue {
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return value ?? null;
  }
  return null;
}

function numericCellValue(value: CellValue): CellValue {
  if (typeof value !== 'string' || value.trim() === '') {
    return value;
  }
  const number = Number(value.trim());
  return Number.isFinite(number) ? number : value;
}

function numericEditValue(
  value: CellValue,
  numberFormat: string | undefined,
  previous: CellValue | undefined,
): CellValue {
  // Univer can put the localized render string back into a numeric cell when
  // a user presses Enter without changing the displayed value. Recognise only
  // that exact no-op against the previous numeric value; arbitrary localized
  // text remains text and is never parsed as a number globally.
  if (typeof value === 'string' && typeof previous === 'number' && numberFormat !== undefined) {
    const previousDisplay = formattedValue(previous, numberFormat);
    if (previousDisplay === value) {
      return previous;
    }
  }
  return numericCellValue(value);
}

function formattedValue(value: unknown, numberFormat: string | undefined): string | undefined {
  if (typeof value !== 'number' || numberFormat === undefined) {
    return undefined;
  }
  return numfmt.format(numberFormat, value, { locale: GRID_NUMBER_LOCALE, throws: false });
}

function contentWidth(value: unknown): number {
  const text = typeof value === 'string'
    ? value
    : value && typeof value === 'object' && 'code' in value
      ? String(value.code)
      : String(value ?? '');
  return Math.min(420, Math.max(96, text.length * 9 + 32));
}

export function toWorkbookData(workbook: WorkbookDef, markedCells: readonly CellAddr[] = []) {
  const sheets: Record<string, unknown> = {};
  const styles: Record<string, StoredStyle> = {};
  const markedCellKeys = new Set(markedCells.map((addr) => `${addr.sheet}:${addr.row}:${addr.col}`));

  for (const sheet of workbook.sheets) {
    const cellData: Record<number, Record<number, StoredCell>> = {};
    const columnWidths: Record<number, { w: number }> = {};
    for (const cell of sheet.cells) {
      const row = (cellData[cell.addr.row] ??= {});
      const storedValue = cell.numberFormat === undefined
        ? toStoredValue(cell.value ?? null)
        : numericCellValue(toCellValue(toStoredValue(cell.value ?? null)));
      const marked = markedCellKeys.has(`${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`);
      const styleId = cell.numberFormat === undefined
        ? marked ? 'tide-marked-cell' : undefined
        : `tide-number-format-${cell.numberFormat}${marked ? '-marked' : ''}`;
      if (styleId !== undefined) {
        // `ht` is not decoration. The render interceptor below replaces the
        // numeric `v` with a formatted string, and Univer left-aligns strings
        // — so formatting a money column silently unaligns it. A finance
        // reader scans a column by its right edge; losing that is how an
        // order-of-magnitude error stops being visible.
        styles[styleId] ??= {
          ...(cell.numberFormat === undefined ? {} : {
            n: { pattern: cell.numberFormat },
            ht: HorizontalAlign.RIGHT,
          }),
          // Univer's style model accepts named CSS colours; this keeps the
          // warning tint engine-local while the surrounding app owns its
          // design tokens.
          ...(marked ? { bg: { rgb: 'lightgoldenrodyellow' } } : {}),
        };
      }
      const storedCell: StoredCell = cell.formula === undefined
        ? { v: storedValue }
        : { f: `=${cell.formula}` };
      if (styleId !== undefined) {
        storedCell.s = styleId;
      }
      const displayValue = formattedValue(storedValue, cell.numberFormat);
      if (displayValue !== undefined) {
        storedCell.displayV = displayValue;
      }
      row[cell.addr.col] = storedCell;
      columnWidths[cell.addr.col] = {
        w: Math.max(columnWidths[cell.addr.col]?.w ?? 0, contentWidth(displayValue ?? storedValue)),
      };
    }
    for (const [column, width] of Object.entries(sheet.columnWidths ?? {})) {
      columnWidths[Number(column)] = { w: width };
    }
    sheets[sheet.name] = {
      id: sheet.name,
      name: sheet.name,
      rowCount: Math.max(24, ...sheet.cells.map((cell) => cell.addr.row + 8)),
      columnCount: Math.max(8, ...sheet.cells.map((cell) => cell.addr.col + 4)),
      columnData: columnWidths,
      cellData,
    };
  }

  return {
    id: 'tide-grid',
    sheetOrder: workbook.sheets.map((sheet) => sheet.name),
    styles,
    sheets,
  };
}

export function registerFormulaPlugins(univer: Univer): void {
  univer.registerPlugin(UniverFormulaEnginePlugin);
  univer.registerPlugin(UniverSheetsPlugin);
  univer.registerPlugin(UniverSheetsFormulaPlugin);
}

function installNumberFormatInterceptor(univer: Univer) {
  const sheetInterceptorService = univer.__getInjector().get(SheetInterceptorService);
  return sheetInterceptorService.intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    priority: 12,
    effect: InterceptorEffectEnum.Style,
    handler: (cell, context, next) => {
      if (!cell || typeof cell.v !== 'number') {
        return next(cell);
      }
      const pattern = context.workbook.getStyles().getStyleByCell(cell)?.n?.pattern;
      if (pattern === undefined) {
        return next(cell);
      }
      return next({
        ...cell,
        // Univer 0.25.1's sheet renderer reads cell.v directly; keep raw
        // numeric values for getValue(), and format only the render view.
        v: numfmt.format(pattern, cell.v, { locale: GRID_NUMBER_LOCALE, throws: false }),
      });
    },
  });
}

function valueAt(
  api: NativeApi,
  sheetName: string,
  row: number,
  col: number,
  numericFormats: ReadonlyMap<string, string>,
  previous?: CellValue,
): CellValue {
  const sheet = api.getActiveWorkbook()?.getSheetByName(sheetName);
  const numberFormat = numericFormats.get(`${sheetName}:${row}:${col}`);
  const value = readCellValue(
    sheet?.getRange(row, col),
    numberFormat !== undefined,
    numberFormat,
    previous,
  );
  return value;
}

type NativeRange = {
  getValue(): unknown;
  getRawValue(): unknown;
};

type NativeApi = {
  getActiveWorkbook(): {
    getSheetByName(name: string): {
      getRange(row: number, col: number): NativeRange | undefined;
    } | null | undefined;
  } | null | undefined;
};

export async function protectLockedCells(api: NativeApi, workbook: WorkbookDef): Promise<void> {
  for (const sheet of workbook.sheets) {
    const nativeSheet = api.getActiveWorkbook()?.getSheetByName(sheet.name);
    for (const cell of sheet.cells) {
      if (!cell.locked) continue;
      const range = nativeSheet?.getRange(cell.addr.row, cell.addr.col);
      if (range === undefined) continue;
      const protectedRange = range as NativeRange & {
        getRangePermission(): {
          protect(): Promise<{ setPoint(point: string, value: boolean): Promise<void> }>;
        };
      };
      const rule = await protectedRange.getRangePermission().protect();
      await rule.setPoint('RangeEdit', false);
    }
  }
}

export function readCellValue(
  range: { getValue(): unknown; getRawValue(): unknown } | undefined,
  numeric: boolean,
  numberFormat?: string,
  previous?: CellValue,
): CellValue {
  // getValue() runs CELL_CONTENT and therefore returns the localized render
  // string for numeric cells. Numeric edits use the raw value plus the exact
  // no-op comparison above; text, formulas and errors retain getValue() so
  // their display/value semantics do not change.
  const value = toCellValue(numeric ? range?.getRawValue() : range?.getValue());
  return numeric ? numericEditValue(value, numberFormat, previous) : value;
}

function sameValue(left: CellValue, right: CellValue): boolean {
  if (left === right) {
    return true;
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    return left.code === right.code;
  }
  return false;
}

/**
 * Reads one native command's editable cells and repairs a no-op formatted
 * number before formula calculation can observe its localized render text.
 * Keeping this beside the command listener makes the native edit path testable
 * with a real Univer range rather than with a hand-built number.
 */
export function collectCellChanges(
  api: NativeApi,
  workbook: WorkbookDef,
  numericFormats: ReadonlyMap<string, string>,
  previous: Map<string, CellValue>,
): CellEdit[] {
  const changed: CellEdit[] = [];
  for (const sheet of workbook.sheets) {
    for (const cell of sheet.cells) {
      if (cell.locked) continue;
      const key = `${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`;
      const before = previous.get(key) ?? null;
      const range = api.getActiveWorkbook()?.getSheetByName(cell.addr.sheet)?.getRange(cell.addr.row, cell.addr.col);
      const rawAfter = cell.numberFormat === undefined
        ? undefined
        : toCellValue(range?.getRawValue());
      const after = valueAt(api, cell.addr.sheet, cell.addr.row, cell.addr.col, numericFormats, before);
      const shouldRestoreNumericNoOp = cell.numberFormat !== undefined
        && typeof rawAfter === 'string'
        && typeof after === 'number'
        && sameValue(before, after);
      if (shouldRestoreNumericNoOp && range !== undefined) {
        (range as NativeRange & { setValue(value: CellValue): unknown }).setValue(after);
      }
      if (!sameValue(before, after)) {
        previous.set(key, after);
        changed.push({ addr: cell.addr, value: after });
      }
    }
  }
  return changed;
}

export function createNativeGridInstance(): GridInstance {
  let univer: Univer | undefined;
  let commandListener: { dispose(): void } | undefined;
  let selectionListener: { dispose(): void } | undefined;
  let numberFormatInterceptor: { dispose(): void } | undefined;
  let disposed = false;
  let normalizingNumericEdit = false;
  let unitId: string | undefined;

  return {
    async mount(host, workbook, readOnly, onCellsChanged, onSelectionChanged, markedCells = [], selectedCell = null) {
      disposed = false;
      await Promise.all([
        import('@univerjs/docs-ui/lib/index.css'),
        import('@univerjs/sheets-ui/lib/index.css'),
        import('@univerjs/sheets/facade'),
        import('@univerjs/ui/lib/index.css'),
      ]);
      if (disposed) {
        return;
      }
      const locales = {
        [LocaleType.VI_VN]: {
          ...viDesign,
          ...viDocsUi,
          ...viUi,
          ...viSheetsUi,
        },
      };
      univer = new Univer({
        locale: LocaleType.VI_VN,
        locales,
        logCommandExecution: false,
      });
      univer.registerPlugin(UniverRenderEnginePlugin);
      univer.registerPlugin(UniverDocsPlugin);
      univer.registerPlugin(UniverUIPlugin, {
        container: host,
        header: false,
        toolbar: true,
        footer: false,
        contextMenu: !readOnly,
        disableAutoFocus: true,
      });
      univer.registerPlugin(UniverDocsUIPlugin);
      registerFormulaPlugins(univer);
      univer.registerPlugin(UniverSheetsUIPlugin, {
        disableEdit: readOnly,
        formulaBar: false,
        footer: false,
        disableAutoFocus: true,
      });
      univer.__getInjector().get(ComponentManager).register(EMBEDDING_FORMULA_EDITOR_COMPONENT_KEY, RichTextEditor);
      univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbook, markedCells) as never);
      univer.__getInjector().get(TriggerCalculationController);
      univer.__getInjector().get(FormulaCalculationSessionController);
      const api = FUniver.newAPI(univer);
      if (!readOnly) {
        await protectLockedCells(api, workbook);
      }
      unitId = api.getActiveWorkbook()?.getId();
      numberFormatInterceptor = installNumberFormatInterceptor(univer);

      if (selectedCell) {
        const selectedSheet = api.getActiveWorkbook()?.getSheetByName(selectedCell.sheet);
        selectedSheet?.getRange(selectedCell.row, selectedCell.col).activate();
      }

      const numericFormats = new Map(
        workbook.sheets.flatMap((sheet) => sheet.cells
          .filter((cell): cell is typeof cell & { numberFormat: string } => cell.numberFormat !== undefined)
          .map((cell) => [`${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`, cell.numberFormat] as const)),
      );
      // Formula calculation is display-only in the grid. Wait for native
      // results before taking the baseline so the first calculation cannot be
      // mistaken for a user edit and sent to the draft write path.
      await api.getFormula().onCalculationResultApplied(30_000);
      const previous = new Map<string, CellValue>();
      for (const sheet of workbook.sheets) {
        for (const cell of sheet.cells) {
          previous.set(
            `${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`,
            valueAt(api, cell.addr.sheet, cell.addr.row, cell.addr.col, numericFormats),
          );
        }
      }

      const activeWorkbook = api.getActiveWorkbook();
      commandListener = activeWorkbook?.onCommandExecuted(() => {
        if (normalizingNumericEdit) return;
        let changed: CellEdit[] = [];
        normalizingNumericEdit = true;
        try {
          changed = collectCellChanges(api, workbook, numericFormats, previous);
        } finally {
          normalizingNumericEdit = false;
        }
        if (changed.length > 0) {
          onCellsChanged(changed);
        }
      });
      selectionListener = activeWorkbook?.onSelectionChange((selections) => {
        const selection = selections[0];
        if (!selection) {
          onSelectionChanged?.(null);
          return;
        }
        const activeSheet = api.getActiveWorkbook()?.getActiveSheet();
        const sheet = activeSheet?.getSheet().getName()
          ?? workbook.sheets.find((candidate) => candidate.name === selection.sheetId)?.name;
        if (sheet === undefined) {
          onSelectionChanged?.(null);
          return;
        }
        onSelectionChanged?.({ sheet, row: selection.startRow, col: selection.startColumn });
      });
    },
    resize() {
      if (!univer || !unitId) return;
      const renderer = univer.__getInjector()
        .get(IRenderManagerService)
        .getRenderUnitById(unitId);
      renderer?.engine.resize();
    },
    dispose() {
      disposed = true;
      commandListener?.dispose();
      commandListener = undefined;
      selectionListener?.dispose();
      selectionListener = undefined;
      numberFormatInterceptor?.dispose();
      numberFormatInterceptor = undefined;
      univer?.dispose();
      univer = undefined;
      unitId = undefined;
    },
  };
}
