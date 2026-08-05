import { FUniver } from '@univerjs/core/facade';
import { LocaleType, Univer, UniverInstanceType } from '@univerjs/core';
import viDesign from '@univerjs/design/locale/vi-VN';
import { UniverDocsPlugin } from '@univerjs/docs';
import { UniverDocsUIPlugin } from '@univerjs/docs-ui';
import viDocsUi from '@univerjs/docs-ui/locale/vi-VN';
import { UniverRenderEnginePlugin } from '@univerjs/engine-render';
import { UniverSheetsPlugin } from '@univerjs/sheets';
import { UniverSheetsUIPlugin } from '@univerjs/sheets-ui';
import viSheetsUi from '@univerjs/sheets-ui/locale/vi-VN';
import { UniverUIPlugin } from '@univerjs/ui';
import viUi from '@univerjs/ui/locale/vi-VN';
import type { CellValue, WorkbookDef } from '@tide/calc-engine';
import type { CellEdit, GridInstance } from './types';

type StoredCell = { v?: unknown; f?: string };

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

function toWorkbookData(workbook: WorkbookDef) {
  const sheets: Record<string, unknown> = {};

  for (const sheet of workbook.sheets) {
    const cellData: Record<number, Record<number, StoredCell>> = {};
    for (const cell of sheet.cells) {
      const row = (cellData[cell.addr.row] ??= {});
      row[cell.addr.col] = cell.formula === undefined
        ? { v: toStoredValue(cell.value ?? null) }
        : { f: `=${cell.formula}` };
    }
    sheets[sheet.name] = {
      id: sheet.name,
      name: sheet.name,
      rowCount: Math.max(24, ...sheet.cells.map((cell) => cell.addr.row + 8)),
      columnCount: Math.max(8, ...sheet.cells.map((cell) => cell.addr.col + 4)),
      cellData,
    };
  }

  return {
    id: 'tide-grid',
    sheetOrder: workbook.sheets.map((sheet) => sheet.name),
    sheets,
  };
}

function valueAt(api: ReturnType<typeof FUniver.newAPI>, sheetName: string, row: number, col: number): CellValue {
  const sheet = api.getActiveWorkbook()?.getSheetByName(sheetName);
  return toCellValue(sheet?.getRange(row, col).getValue());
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

export function createNativeGridInstance(): GridInstance {
  let univer: Univer | undefined;
  let commandListener: { dispose(): void } | undefined;
  let mountedHost: HTMLElement | undefined;
  let disposed = false;

  return {
    async mount(host, workbook, readOnly, onCellsChanged) {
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
      mountedHost = host;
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
      univer.registerPlugin(UniverSheetsPlugin);
      univer.registerPlugin(UniverSheetsUIPlugin, {
        disableEdit: readOnly,
        formulaBar: false,
        footer: false,
        disableAutoFocus: true,
      });
      univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbook) as never);

      const api = FUniver.newAPI(univer);
      const previous = new Map<string, CellValue>();
      for (const sheet of workbook.sheets) {
        for (const cell of sheet.cells) {
          previous.set(`${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`, valueAt(api, cell.addr.sheet, cell.addr.row, cell.addr.col));
        }
      }

      const activeWorkbook = api.getActiveWorkbook();
      commandListener = activeWorkbook?.onCommandExecuted(() => {
        const changed: CellEdit[] = [];
        for (const sheet of workbook.sheets) {
          for (const cell of sheet.cells) {
            const key = `${cell.addr.sheet}:${cell.addr.row}:${cell.addr.col}`;
            const before = previous.get(key) ?? null;
            const after = valueAt(api, cell.addr.sheet, cell.addr.row, cell.addr.col);
            if (!sameValue(before, after)) {
              previous.set(key, after);
              changed.push({ addr: cell.addr, value: after });
            }
          }
        }
        if (changed.length > 0) {
          onCellsChanged(changed);
        }
      });
    },
    dispose() {
      disposed = true;
      commandListener?.dispose();
      commandListener = undefined;
      univer?.dispose();
      univer = undefined;
      mountedHost = undefined;
    },
  };
}
