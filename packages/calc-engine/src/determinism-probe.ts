import type { ICalcEngine } from './engine';
import { cellKey, parseA1, type CellAddr, type CellValue, type CellValueMap, type WorkbookDef } from './types';

export interface TextNormalizationResult {
  readonly len: CellValue;
  readonly left: CellValue;
  readonly right: CellValue;
  readonly mid: CellValue;
}

export interface TextNormalizationProbe {
  readonly nfc: TextNormalizationResult;
  readonly nfd: TextNormalizationResult;
}

export interface LocaleProbe {
  readonly sum: CellValue;
  readonly dateSerial: CellValue;
  readonly dateText: CellValue;
}

async function readValues(
  engine: ICalcEngine,
  def: WorkbookDef,
  inputs: CellValueMap,
  targets: Record<string, CellAddr>,
): Promise<Record<string, CellValue>> {
  const session = await engine.loadWorkbook(def, inputs);
  try {
    await engine.recalcAll(session);
    return Object.fromEntries(
      Object.entries(targets).map(([name, addr]) => [name, engine.getValue(session, addr)]),
    );
  } finally {
    engine.dispose(session);
  }
}

async function textForm(engine: ICalcEngine, input: string): Promise<TextNormalizationResult> {
  const inputAddr = parseA1('S1!A1');
  const targets = {
    len: parseA1('S1!B1'),
    left: parseA1('S1!B2'),
    right: parseA1('S1!B3'),
    mid: parseA1('S1!B4'),
  };
  const def: WorkbookDef = {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: inputAddr, value: input },
        { addr: targets.len, formula: 'LEN(A1)' },
        { addr: targets.left, formula: 'LEFT(A1,1)' },
        { addr: targets.right, formula: 'RIGHT(A1,1)' },
        { addr: targets.mid, formula: 'MID(A1,1,1)' },
      ],
    }],
  };
  const inputs = new Map([[cellKey(inputAddr), input]]);
  const values = await readValues(engine, def, inputs, targets);
  return {
    len: values.len ?? null,
    left: values.left ?? null,
    right: values.right ?? null,
    mid: values.mid ?? null,
  };
}

/** The policy is NFC at the engine boundary; this probe proves all four text functions. */
export async function runTextNormalizationProbe(engine: ICalcEngine): Promise<TextNormalizationProbe> {
  const nfc = 'ệ';
  const nfd = nfc.normalize('NFD');
  return { nfc: await textForm(engine, nfc), nfd: await textForm(engine, nfd) };
}

/** Number and date formulas are evaluated under the engine's fixed locale, not process locale. */
export async function runLocaleProbe(engine: ICalcEngine): Promise<LocaleProbe> {
  const values = {
    one: parseA1('S1!A1'),
    two: parseA1('S1!A2'),
    sum: parseA1('S1!B1'),
    dateSerial: parseA1('S1!B2'),
    dateText: parseA1('S1!B3'),
  };
  const def: WorkbookDef = {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: values.one, value: 1.25 },
        { addr: values.two, value: 2.75 },
        { addr: values.sum, formula: 'SUM(A1:A2)' },
        { addr: values.dateSerial, formula: 'DATE(2024,2,29)' },
        { addr: values.dateText, formula: 'TEXT(DATE(2024,2,29),"yyyy-mm-dd")' },
      ],
    }],
  };
  const inputs = new Map([
    [cellKey(values.one), 1.25],
    [cellKey(values.two), 2.75],
  ]);
  const result = await readValues(engine, def, inputs, {
    sum: values.sum,
    dateSerial: values.dateSerial,
    dateText: values.dateText,
  });
  return {
    sum: result.sum ?? null,
    dateSerial: result.dateSerial ?? null,
    dateText: result.dateText ?? null,
  };
}
