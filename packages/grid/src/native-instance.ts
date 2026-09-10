import { FUniver } from '@univerjs/core/facade';
import { HorizontalAlign, InterceptorEffectEnum, LocaleType, numfmt, Univer, UniverInstanceType } from '@univerjs/core';
import { UniverDataValidationPlugin } from '@univerjs/data-validation';
import viDesign from '@univerjs/design/locale/vi-VN';
import { UniverDocsPlugin } from '@univerjs/docs';
import { RichTextEditor, UniverDocsUIPlugin } from '@univerjs/docs-ui';
import viDocsUi from '@univerjs/docs-ui/locale/vi-VN';
import { IRenderManagerService, UniverRenderEnginePlugin } from '@univerjs/engine-render';
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula';
import { AFTER_CELL_EDIT, BEFORE_CELL_EDIT, deserializeListOptions, INTERCEPTOR_POINT, SheetInterceptorService, UniverSheetsPlugin } from '@univerjs/sheets';
import {
  FormulaCalculationSessionController,
  TriggerCalculationController,
  UniverSheetsFormulaPlugin,
} from '@univerjs/sheets-formula';
import '@univerjs/sheets-formula/facade';
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation';
import '@univerjs/sheets-data-validation/facade';
// `@univerjs/sheets-data-validation-ui` is loaded dynamically inside mount: its
// module body touches Path2D, which is a render-surface API the jsdom test
// environment does not provide. The model plugins above are headless-safe.
import { EMBEDDING_FORMULA_EDITOR_COMPONENT_KEY, HoverManagerService, SetScrollRelativeCommand, UniverSheetsUIPlugin } from '@univerjs/sheets-ui';
import viSheetsUi from '@univerjs/sheets-ui/locale/vi-VN';
import { ComponentManager, UniverUIPlugin } from '@univerjs/ui';
import viUi from '@univerjs/ui/locale/vi-VN';
import type { CellAddr, CellValue, WorkbookDef } from '@tide/calc-engine';
import type { CellEdit, GridInstance, NumericEditRejection } from './types';
import './univer-overrides.css';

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

export type NumericInputResult =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'empty'; readonly value: null }
  | { readonly kind: 'invalid'; readonly input: string };

function matchesCanonicalNumber(input: string, canonical: string, decimal: string): boolean {
  if (input === canonical) return true;
  const inputDecimalIndex = input.indexOf(decimal);
  const canonicalDecimalIndex = canonical.indexOf(decimal);
  if (inputDecimalIndex < 0 || canonicalDecimalIndex < 0) return false;
  const inputInteger = input.slice(0, inputDecimalIndex);
  const canonicalInteger = canonical.slice(0, canonicalDecimalIndex);
  if (inputInteger !== canonicalInteger) return false;
  const inputFraction = input.slice(inputDecimalIndex + decimal.length);
  const canonicalFraction = canonical.slice(canonicalDecimalIndex + decimal.length);
  return canonicalFraction.startsWith(inputFraction)
    && /^0*$/.test(canonicalFraction.slice(inputFraction.length));
}

export function parseGridNumericInput(value: CellValue, numberFormat: string): NumericInputResult {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Number.isInteger(value)
      ? { kind: 'value', value }
      : { kind: 'invalid', input: String(value) };
  }
  if (value === null || value === '') {
    return { kind: 'empty', value: null };
  }
  if (typeof value !== 'string') {
    return { kind: 'invalid', input: String(value) };
  }

  const input = value.trim();
  if (input === '') return { kind: 'empty', value: null };
  const parsed = numfmt.parseNumber(input, { locale: GRID_NUMBER_LOCALE });
  if (parsed === null || typeof parsed.v !== 'number' || !Number.isFinite(parsed.v) || !Number.isInteger(parsed.v)) {
    return { kind: 'invalid', input };
  }
  const locale = numfmt.getLocale(GRID_NUMBER_LOCALE);
  if (locale === null) return { kind: 'invalid', input };
  const isPlainInteger = /^[+-]?\d+$/.test(input);
  const canonical = formattedValue(parsed.v, numberFormat);
  if (!isPlainInteger && (canonical === undefined || !matchesCanonicalNumber(input, canonical, locale.decimal))) {
    return { kind: 'invalid', input };
  }
  return { kind: 'value', value: parsed.v };
}

function numericCellValue(value: CellValue, numberFormat: string): CellValue {
  const parsed = parseGridNumericInput(value, numberFormat);
  return parsed.kind === 'value' || parsed.kind === 'empty' ? parsed.value : null;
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
  const parsed = parseGridNumericInput(value, numberFormat ?? 'General');
  if (parsed.kind !== 'invalid') return parsed.value;
  return previous ?? null;
}

export function formatGridNumber(value: number, numberFormat = '#,##0'): string {
  return numfmt.format(numberFormat, value, { locale: GRID_NUMBER_LOCALE, throws: false });
}

function formattedValue(value: unknown, numberFormat: string | undefined): string | undefined {
  if (typeof value !== 'number' || numberFormat === undefined) {
    return undefined;
  }
  return formatGridNumber(value, numberFormat);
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
        : numericCellValue(toCellValue(toStoredValue(cell.value ?? null)), cell.numberFormat);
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

function installRawNumericEditInterceptor(univer: Univer) {
  const sheetInterceptorService = univer.__getInjector().get(SheetInterceptorService);
  return sheetInterceptorService.writeCellInterceptor.intercept(BEFORE_CELL_EDIT, {
    priority: 12,
    handler: (cell, context, next) => {
      const origin = context.origin;
      if (origin === null || origin === undefined || typeof origin.v !== 'number') {
        return next(cell);
      }
      const pattern = context.workbook.getStyles().getStyleByCell(origin)?.n?.pattern;
      if (pattern === undefined || typeof cell?.v !== 'string') {
        return next(cell);
      }
      // CELL_CONTENT intentionally changes the render value to a localized
      // string. The editor must start from the raw number, otherwise a
      // partial edit asks Number() to interpret Vietnamese grouping as text.
      return next({ ...cell, v: origin.v });
    },
  });
}

function installNumericWriteInterceptor(
  univer: Univer,
  numericFormats: ReadonlyMap<string, string>,
) {
  const sheetInterceptorService = univer.__getInjector().get(SheetInterceptorService);
  return sheetInterceptorService.writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    priority: 12,
    handler: (cell, context, next) => {
      const numberFormat = numericFormats.get(`${context.subUnitId}:${context.row}:${context.col}`);
      if (numberFormat === undefined || typeof cell?.v !== 'string') {
        return next(cell);
      }
      const parsed = parseGridNumericInput(cell.v, numberFormat);
      return parsed.kind === 'value' ? next({ ...cell, v: parsed.value }) : next(cell);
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

interface FDataValidationBuilderLike {
  requireValueInList(values: string[]): FDataValidationBuilderLike;
  setAllowBlank(allowBlank: boolean): FDataValidationBuilderLike;
  setOptions(options: { readonly showErrorMessage?: boolean }): FDataValidationBuilderLike;
  build(): unknown;
}

type MemberValidationApi = NativeApi & {
  newDataValidation(): FDataValidationBuilderLike;
};

/**
 * A MEMBER cell offers its catalogue as a Univer list rule. The server is the
 * control — M1b refuses an unknown code at submit — so this is convenience, not
 * enforcement. `allowBlank` stays true because M1b skips a blank member cell on
 * purpose (a unit with 20 objectives leaves 80 rows empty). `showErrorMessage`
 * is false: `packages/grid` carries no i18n and the localised refusal already
 * lives on the submit path (rule #10).
 */
export async function applyMemberValidations(api: MemberValidationApi, workbook: WorkbookDef): Promise<void> {
  for (const sheet of workbook.sheets) {
    const nativeSheet = api.getActiveWorkbook()?.getSheetByName(sheet.name);
    for (const cell of sheet.cells) {
      if (cell.vocabulary === undefined) continue;
      const range = nativeSheet?.getRange(cell.addr.row, cell.addr.col) as
        (NativeRange & { setDataValidation(rule: unknown): unknown }) | undefined;
      if (range === undefined) continue;
      const rule = api.newDataValidation()
        .requireValueInList([...cell.vocabulary])
        .setAllowBlank(true)
        .setOptions({ showErrorMessage: false })
        .build();
      range.setDataValidation(rule);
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
  onCellEditRejected?: (rejection: NumericEditRejection) => void,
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
      const numericResult = cell.numberFormat === undefined || rawAfter === undefined
        ? undefined
        : parseGridNumericInput(rawAfter, cell.numberFormat);
      if (numericResult?.kind === 'invalid') {
        (range as (NativeRange & { setValue(value: CellValue): unknown }) | undefined)?.setValue(before);
        onCellEditRejected?.({ addr: cell.addr, input: numericResult.input });
        continue;
      }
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
  let facade: ReturnType<typeof FUniver.newAPI> | undefined;
  let commandListener: { dispose(): void } | undefined;
  let selectionListener: { dispose(): void } | undefined;
  let numberFormatInterceptor: { dispose(): void } | undefined;
  let rawNumericEditInterceptor: (() => boolean) | undefined;
  let numericWriteInterceptor: (() => boolean) | undefined;
  let disposed = false;
  let normalizingNumericEdit = false;
  let unitId: string | undefined;
  let nativeApi: NativeApi | undefined;
  let numericFormats = new Map<string, string>();
  let calculationSequence: Promise<void> = Promise.resolve();

  return {
    async mount(
      host,
      workbook,
      readOnly,
      onCellsChanged,
      onSelectionChanged,
      markedCells = [],
      selectedCell = null,
      onCellEditRejected,
      onRecalculated,
    ) {
      disposed = false;
      calculationSequence = Promise.resolve();
      const [, , , , dataValidationUi, dataValidationUiLocale] = await Promise.all([
        import('@univerjs/docs-ui/lib/index.css'),
        import('@univerjs/sheets-ui/lib/index.css'),
        import('@univerjs/sheets/facade'),
        import('@univerjs/ui/lib/index.css'),
        import('@univerjs/sheets-data-validation-ui'),
        import('@univerjs/sheets-data-validation-ui/locale/vi-VN'),
      ]);
      if (disposed) {
        return;
      }
      const { UniverSheetsDataValidationUIPlugin } = dataValidationUi;
      const locales = {
        [LocaleType.VI_VN]: {
          ...viDesign,
          ...viDocsUi,
          ...viUi,
          ...viSheetsUi,
          ...dataValidationUiLocale.default,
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
        formulaBar: true,
        footer: false,
        disableAutoFocus: true,
      });
      // Data-validation: the shared model, the sheets binding, and the UI that
      // renders the dropdown arrow and list. Registered after the sheets UI
      // plugin so the cell-dropdown manager it hooks already exists.
      univer.registerPlugin(UniverDataValidationPlugin);
      univer.registerPlugin(UniverSheetsDataValidationPlugin);
      univer.registerPlugin(UniverSheetsDataValidationUIPlugin);
      univer.__getInjector().get(ComponentManager).register(EMBEDDING_FORMULA_EDITOR_COMPONENT_KEY, RichTextEditor);
      univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbook, markedCells) as never);
      univer.__getInjector().get(TriggerCalculationController);
      univer.__getInjector().get(FormulaCalculationSessionController);
      const api = FUniver.newAPI(univer);
      nativeApi = api;
      facade = api;
      if (!readOnly) {
        await protectLockedCells(api, workbook);
      }
      // A MEMBER cell offers its catalogue as a list rule (M1c). Applied to
      // both read-only and editable grids: the rule is inert without an editor
      // and the dropdown still reads as "these are the values".
      await applyMemberValidations(api as never, workbook);
      unitId = api.getActiveWorkbook()?.getId();
      numberFormatInterceptor = installNumberFormatInterceptor(univer);

      numericFormats = new Map(
        workbook.sheets.flatMap((sheet) => sheet.cells
          .filter((cell): cell is typeof cell & { numberFormat: string } => cell.numberFormat !== undefined)
          .map((cell) => [`${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`, cell.numberFormat] as const)),
      );
      rawNumericEditInterceptor = installRawNumericEditInterceptor(univer);
      numericWriteInterceptor = installNumericWriteInterceptor(univer, numericFormats);

      if (selectedCell) {
        const selectedSheet = api.getActiveWorkbook()?.getSheetByName(selectedCell.sheet);
        selectedSheet?.getRange(selectedCell.row, selectedCell.col).activate();
      }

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
          changed = collectCellChanges(api, workbook, numericFormats, previous, onCellEditRejected);
        } finally {
          normalizingNumericEdit = false;
        }
        if (changed.length > 0) {
          onCellsChanged(changed);
          // Univer emits the command before formula results settle. Queue the
          // native completion signal so readers never inspect the prior batch.
          calculationSequence = calculationSequence
            .then(() => api.getFormula().onCalculationResultApplied(30_000))
            .then(() => {
              if (!disposed) onRecalculated?.();
            })
            .catch(() => undefined);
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
      if (!disposed) onRecalculated?.();
    },
    scrollBy(deltaX, deltaY) {
      if (!facade) return;
      void facade.executeCommand(SetScrollRelativeCommand.id, {
        offsetX: deltaX,
        offsetY: deltaY,
      });
    },
    resize() {
      if (!univer || !unitId) return;
      const renderer = univer.__getInjector()
        .get(IRenderManagerService)
        .getRenderUnitById(unitId);
      renderer?.engine.resize();
    },
    readValues(addrs) {
      if (!nativeApi) return addrs.map(() => null);
      return addrs.map((addr) => valueAt(
        nativeApi!,
        addr.sheet,
        addr.row,
        addr.col,
        numericFormats,
      ));
    },
    async inspectValidation(addr) {
      const range = nativeApi?.getActiveWorkbook()?.getSheetByName(addr.sheet)?.getRange(addr.row, addr.col) as
        | (NativeRange & {
          getDataValidation(): { getCriteriaValues(): [string | undefined, string | undefined, string | undefined] } | null | undefined;
          getValidatorStatus(): Promise<string[][]>;
        })
        | undefined;
      const rule = range?.getDataValidation();
      if (range === undefined || rule === null || rule === undefined) {
        return { criteria: null, status: null };
      }
      const statuses = await range.getValidatorStatus();
      // getCriteriaValues() is [operator, formula1, formula2]; the list lives
      // in formula1, serialized by @univerjs/sheets' serializeListOptions.
      return {
        criteria: deserializeListOptions(rule.getCriteriaValues()[1] ?? ''),
        status: (statuses[0]?.[0] as 'valid' | 'invalid' | 'validating' | undefined) ?? null,
      };
    },
    dispose() {
      disposed = true;
      commandListener?.dispose();
      commandListener = undefined;
      selectionListener?.dispose();
      selectionListener = undefined;
      numberFormatInterceptor?.dispose();
      numberFormatInterceptor = undefined;
      rawNumericEditInterceptor?.();
      rawNumericEditInterceptor = undefined;
      numericWriteInterceptor?.();
      numericWriteInterceptor = undefined;
      // Dispose the hover service before the instance. `sheets-data-validation-ui`
      // subscribes to `currentCell$` through `debounceTime(100)`, which flushes
      // its buffered cell on completion; if that lands after `univer.dispose()`
      // the plugin dereferences a null unit. Completing the subject while the
      // instance is still alive lets that final callback resolve cleanly.
      try {
        univer?.__getInjector().get(HoverManagerService).dispose();
      } catch {
        // The hover service is only present when the sheets-ui plugin loaded.
      }
      univer?.dispose();
      univer = undefined;
      facade = undefined;
      nativeApi = undefined;
      numericFormats = new Map();
      unitId = undefined;
    },
  };
}
