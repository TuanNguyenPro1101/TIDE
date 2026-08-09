import { FUniver } from '@univerjs/core/facade';
import { LocaleType, Univer, UniverInstanceType } from '@univerjs/core';
import {
  FormulaCalculationSessionController,
  TriggerCalculationController,
} from '@univerjs/sheets-formula';
import '@univerjs/sheets/facade';
import '@univerjs/sheets-formula/facade';
import { afterEach, describe, expect, it } from 'vitest';
import { registerFormulaPlugins, toWorkbookData } from '../src/native-instance';

const workbook = {
  sheets: [{
    name: 'Sheet A',
    cells: [
      { addr: { sheet: 'Sheet A', row: 8, col: 1 }, value: 4_222_000_000, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 9, col: 1 }, value: 4_222_000_000, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 10, col: 1 }, value: 100_000_000, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 11, col: 1 }, value: 1_000_000_000, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 16, col: 1 }, value: 250_000_000, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 17, col: 1 }, formula: 'B10+B11+B12-B17', value: null, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 18, col: 1 }, formula: 'IF(B9="","",B9-B10)', value: null, numberFormat: '#,##0' },
      { addr: { sheet: 'Sheet A', row: 19, col: 1 }, formula: 'IF(A1="","",A1)', value: null, numberFormat: '#,##0' },
    ],
  }],
} as const;

let univer: Univer | undefined;

afterEach(() => {
  univer?.dispose();
  univer = undefined;
});

describe('native grid formula display', () => {
  it('recalculates valid formula cells while leaving an empty figure empty', async () => {
    univer = new Univer({ locale: LocaleType.EN_US, locales: {} });
    registerFormulaPlugins(univer);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, toWorkbookData(workbook) as never);
    univer.__getInjector().get(TriggerCalculationController);
    univer.__getInjector().get(FormulaCalculationSessionController);

    const api = FUniver.newAPI(univer);
    await api.getFormula().onCalculationResultApplied(5_000);
    const sheet = api.getActiveWorkbook()?.getSheetByName('Sheet A');

    expect(sheet?.getRange(17, 1).getValue()).toBe(5_072_000_000);
    expect(sheet?.getRange(18, 1).getValue()).toBe(0);
    expect(sheet?.getRange(19, 1).getValue()).toBe('');
  });
});
