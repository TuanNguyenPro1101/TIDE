import { readFile } from 'node:fs/promises';
import path from 'node:path';

import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import fontkit from '@pdf-lib/fontkit';
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
} from 'pdf-lib';
import type {
  CellAddr,
  CellDelta,
  CellValue,
  CellValueMap,
  CalcSession,
  ICalcEngine,
  LoadOptions,
  WorkbookDef,
} from '@tide/calc-engine';
import type { EvalContext } from '@tide/shared';

import { XlsxExportGenerator } from '../src/export/generator';
import {
  buildPdfRenderModel,
  PdfExportGenerator,
  type PdfRenderModel,
} from '../src/export/pdf.generator';
import { ExportMaterialiser } from '../src/export/materialiser';
import { numberFormatForCell } from '../src/export/render';
import { periodHeadersForSheet } from '../src/export/period-labels';
import { vietnameseNumericText } from '../src/export/layout';
import { displayedWidth, formattedCellText } from '../src/export/layout';
import type {
  BindingRecord,
  BindingRepository,
  FactBindingValue,
  MaterialiseInput,
  MaterialisedWorkbook,
  PersistedTemplateIssue,
  PlatformCallRecord,
  PlatformResolution,
  PlatformResolutionRequest,
  SubmissionOverlay,
  TemplateVersionRecord,
} from '../src/binding/types';
import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import type {
  SubmissionDetailRecord,
  SubmissionRepositoryFactory,
  SubmissionSummaryRecord,
  TenantSubmissionRepository,
} from '../src/submission/types';

const IDS = {
  tenant: '00000000-0000-0000-0000-000000000001',
  template: '00000000-0000-0000-0000-000000000011',
  submission: '00000000-0000-0000-0000-000000000002',
  tv: '00000000-0000-0000-0000-000000000003',
  entity: '00000000-0000-0000-0000-000000000004',
  period: '00000000-0000-0000-0000-000000000005',
  scenario: '00000000-0000-0000-0000-000000000006',
  opening: '00000000-0000-0000-0000-000000000007',
  adjustment: '00000000-0000-0000-0000-000000000008',
  tuple: '00000000-0000-0000-0000-000000000009',
  snapshot: '00000000-0000-0000-0000-000000000010',
  empty: '00000000-0000-0000-0000-000000000013',
  zero: '00000000-0000-0000-0000-000000000014',
  header: '00000000-0000-0000-0000-000000000015',
} as const;

const snapshotWatermark = new Date('2026-01-31T08:00:00.000Z');
const evalContext: EvalContext = { today: '2026-01-31' };

const workbook: WorkbookDef = {
  sheets: [{
    name: 'S1',
    cells: [
      { addr: { sheet: 'S1', row: 0, col: 0 }, value: null },
      { addr: { sheet: 'S1', row: 0, col: 1 }, value: null },
      { addr: { sheet: 'S1', row: 0, col: 2 }, formula: 'A1+B1', numberFormat: '#,##0' },
      { addr: { sheet: 'S1', row: 0, col: 3 }, value: 'Số dư đầu kỳ ế ữ ợ ằ ẵ ọ đ' },
      { addr: { sheet: 'S1', row: 0, col: 4 }, value: null, numberFormat: '#,##0' },
      { addr: { sheet: 'S1', row: 0, col: 5 }, value: null, numberFormat: '#,##0' },
    ],
  }],
};

const bindings: readonly BindingRecord[] = [
  {
    bindingId: IDS.opening,
    sheetName: 'S1',
    cellRef: 'A1',
    direction: 'READ',
    indicatorId: IDS.opening,
    dimTupleId: IDS.tuple,
    inputMode: 'DERIVED_PLUS_ADJUSTMENT',
    sourceType: 'INPUT',
    componentKey: 'opening',
    tvId: IDS.tv,
    tenantId: IDS.tenant,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    valueType: 'MONEY',
    currencyCode: 'VND',
  },
  {
    bindingId: IDS.adjustment,
    sheetName: 'S1',
    cellRef: 'B1',
    direction: 'WRITE',
    indicatorId: IDS.adjustment,
    dimTupleId: IDS.tuple,
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'adjustment',
    tvId: IDS.tv,
    tenantId: IDS.tenant,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    valueType: 'MONEY',
    currencyCode: 'VND',
  },
  {
    bindingId: IDS.empty,
    sheetName: 'S1',
    cellRef: 'E1',
    direction: 'READ',
    indicatorId: IDS.adjustment,
    dimTupleId: IDS.tuple,
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'empty',
    tvId: IDS.tv,
    tenantId: IDS.tenant,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    valueType: 'MONEY',
    currencyCode: 'VND',
  },
  {
    bindingId: IDS.zero,
    sheetName: 'S1',
    cellRef: 'F1',
    direction: 'READ',
    indicatorId: IDS.adjustment,
    dimTupleId: IDS.tuple,
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: 'zero',
    tvId: IDS.tv,
    tenantId: IDS.tenant,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    valueType: 'MONEY',
    currencyCode: 'VND',
  },
];

const occupiedHeaderBindings: readonly BindingRecord[] = [
  ...bindings,
  { ...bindings[1]!, bindingId: IDS.header, cellRef: 'B2' },
];

const occupiedHeaderWorkbook: WorkbookDef = {
  ...workbook,
  sheets: [{
    ...workbook.sheets[0]!,
    cells: [
      ...workbook.sheets[0]!.cells,
      { addr: { sheet: 'S1', row: 1, col: 1 }, value: 777 },
    ],
  }],
};

const quarterlyHeaderBindings: readonly BindingRecord[] = Array.from({ length: 6 }, (_, offset) => ({
  ...bindings[1]!,
  bindingId: `00000000-0000-0000-0000-00000000001${6 + offset}`,
  cellRef: `${String.fromCharCode('J'.charCodeAt(0) + offset)}3`,
  periodOffset: offset,
}));

const quarterlyHeaderWorkbook: WorkbookDef = {
  ...workbook,
  sheets: [{
    ...workbook.sheets[0]!,
    cells: [
      ...workbook.sheets[0]!.cells,
      ...Array.from({ length: 6 }, (_, offset) => ({
        addr: { sheet: 'S1', row: 1, col: 9 + offset },
        value: `Literal quarter ${offset + 1}`,
      })),
      ...Array.from({ length: 6 }, (_, offset) => ({
        addr: { sheet: 'S1', row: 2, col: 9 + offset },
        value: null,
      })),
    ],
  }],
};

describe('export number formats', () => {
  it('places a negative sign after the native currency code', () => {
    const numberFormat = numberFormatForCell(
      { currencyByCell: new Map([['S1!0:0', 'VND']]) } as unknown as MaterialisedWorkbook,
      new Map([['S1!0:0', bindings[0]!]]),
      { addr: { sheet: 'S1', row: 0, col: 0 }, numberFormat: '#,##0' },
      -111_001_010,
    );

    expect(formattedCellText(-111_001_010, numberFormat)).toBe('VND -111,001,010');
  });

  // The PoC browser walk of 2026-08-31 found the PDF handing a Vietnamese
  // finance reader `VND 4,222,000,000`. `XLSX.SSF` has no locale and Excel
  // re-renders the format on the reader's machine, so the `.xlsx` was never
  // wrong — but a PDF's text is drawn once. The assertion above is the .xlsx
  // and width story; this is the drawn story, and they legitimately differ.
  it('draws a figure in Vietnamese convention, which is the reverse of SheetJS', () => {
    expect(vietnameseNumericText('VND 4,222,000,000')).toBe('VND 4.222.000.000');
    expect(vietnameseNumericText('VND -111,001,010')).toBe('VND -111.001.010');
    expect(vietnameseNumericText('1,234.56')).toBe('1.234,56');
    // A literal separator in a format's text is not a number and is left alone.
    expect(vietnameseNumericText('Tr.đ 1,200')).toBe('Tr.đ 1.200');
    expect(vietnameseNumericText('—')).toBe('—');
  });
});

class ExportBindingRepository implements BindingRepository {
  openingValue = 1_000;
  correctedValue = 1_000;

  constructor(private readonly bindingRows: readonly BindingRecord[] = bindings) {}

  async withTransaction<T>(callback: (repository: BindingRepository) => Promise<T>): Promise<T> {
    return callback(this);
  }

  async getTemplateVersion(_tvId: string): Promise<TemplateVersionRecord> {
    return {
      tvId: IDS.tv,
      templateId: IDS.template,
      tenantId: IDS.tenant,
      versionNo: 1,
      status: 'PUBLISHED',
      workbookFileId: 's1',
      authoredDocumentFileId: 'authored-s1',
    };
  }

  async createTemplateVersion(): Promise<import('../src/binding/types').CreateTemplateVersionResult> {
    return { kind: 'TEMPLATE_NOT_FOUND' };
  }

  async getIndicators(): Promise<readonly []> { return []; }
  async getIndicatorComponents(): Promise<readonly []> { return []; }
  async findKnownMemberValues(): Promise<readonly []> { return []; }
  async listDimensionMembers(): Promise<readonly []> { return []; }
  async getBindings(): Promise<readonly BindingRecord[]> { return this.bindingRows; }
  async getPlatformCalls(): Promise<readonly PlatformCallRecord[]> { return []; }
  async getSubmissionOverlay(): Promise<SubmissionOverlay> { return { state: 'APPROVED', cells: [] }; }
  async getSubmissionOverlayById(): Promise<SubmissionOverlay> { return { state: 'APPROVED', cells: [] }; }

  async resolveFacts(input: {
    readonly bindings: readonly BindingRecord[];
    readonly watermark: Date;
  }): Promise<readonly FactBindingValue[]> {
    // This is the fixture's fact store: a later correction exists, but the
    // export is required to use the approved snapshot watermark.
    const opening = input.watermark <= snapshotWatermark ? this.openingValue : this.correctedValue;
    return input.bindings.flatMap((binding) => binding.bindingId === IDS.empty ? [] : [{
      bindingId: binding.bindingId,
      currencyCode: 'VND',
      valueNum: binding.bindingId === IDS.opening ? String(opening) : binding.bindingId === IDS.zero ? '0' : '25',
    }]);
  }

  async resolveBindings(input: {
    readonly periodId: string;
    readonly bindings: readonly BindingRecord[];
    readonly watermark: Date;
  }) {
    return {
      facts: await this.resolveFacts(input),
      periods: input.bindings.map((binding) => ({
        bindingId: binding.bindingId,
        periodId: input.periodId,
        fiscalYear: 2026,
      })),
    };
  }

  async resolvePlatformFamily(
    _family: PlatformCallRecord['fnName'] & 'AGG',
    _requests: readonly PlatformResolutionRequest[],
    _input: MaterialiseInput & { readonly tenantId: string },
  ): Promise<readonly PlatformResolution[]> { return []; }

  async clearPublishedRows(): Promise<void> {}
  async insertIndicatorComponents(): Promise<void> {}
  async insertBindings(_bindings: readonly BindingRecord[]): Promise<void> {}
  async insertPlatformCalls(_calls: readonly PlatformCallRecord[]): Promise<void> {}
  async insertIssues(_issues: readonly PersistedTemplateIssue[]): Promise<void> {}
  async publishTemplateVersion(_input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly workbookFileId: string;
    readonly authoredDocumentFileId: string;
    readonly publishedBy: string;
    readonly publishedAt: Date;
  }): Promise<void> {}
  async insertAuditLog(): Promise<void> {}
}

class ExportSubmissionRepository implements TenantSubmissionRepository {
  readonly bindingRepository: ExportBindingRepository;

  constructor(
    bindingRepository: ExportBindingRepository,
    readonly periodCode = summary.periodCode,
  ) {
    this.bindingRepository = bindingRepository;
  }

  async withTransaction<T>(): Promise<T> {
    throw new Error('Not used by export generation.');
  }

  async listSubmissions(): Promise<{ readonly items: readonly []; readonly total: number }> {
    return { items: [], total: 0 };
  }

  async getSubmissionSummary(_submissionId: string): Promise<SubmissionSummaryRecord> {
    return { ...summary, periodCode: this.periodCode };
  }

  async getSubmissionDetail(_submissionId: string): Promise<SubmissionDetailRecord> {
    return {
      summary: { ...summary, periodCode: this.periodCode },
      fiscalYear: 2026,
      snapshot: {
        snapshotId: IDS.snapshot,
        factWatermark: snapshotWatermark,
        evalContext,
      },
      latestEvent: {
        eventId: '00000000-0000-0000-0000-000000000011',
        submissionId: IDS.submission,
        fromState: 'UNDER_REVIEW',
        toState: 'APPROVED',
        actor: 'approver-fixture',
        actorName: null,
        comment: null,
        failureCode: null,
        at: new Date('2026-02-01T08:00:00.000Z'),
      },
      latestApproval: {
        approvalId: '00000000-0000-0000-0000-000000000012',
        submissionId: IDS.submission,
        actor: 'approver-fixture',
        actorName: 'Nguyễn Văn An',
        decision: 'APPROVED',
        comment: 'Approved fixture.',
        onBehalfOf: null,
        at: new Date('2026-02-01T08:00:00.000Z'),
      },
      consolidation: null,
      cells: [],
      overlay: { state: 'APPROVED', cells: [] },
    };
  }

  async getSubmissionEvents(): Promise<readonly []> { return []; }
  async findPendingProcessing(): Promise<readonly []> { return []; }
  async getCellHistory(): Promise<never> {
    throw new Error('Not used by export generation.');
  }
  async getConsolidationState(): Promise<null> { return null; }

  async listApprovedRenders(): Promise<readonly []> { return []; }
}

const summary: SubmissionSummaryRecord = {
  submissionId: IDS.submission,
  tenantId: IDS.tenant,
  tvId: IDS.tv,
  templateCode: 'FIXTURE_FORM',
  templateName: 'Biểu mẫu kiểm thử',
  entityId: IDS.entity,
  entityCode: 'UNIT_FIXTURE',
  entityName: 'Fixture Unit',
  periodId: IDS.period,
  periodCode: '2026-01',
  scenarioId: IDS.scenario,
  kind: 'UNIT',
  state: 'APPROVED',
  versionNo: 1,
  supersedesId: null,
  isCurrent: true,
  dueAt: null,
  submittedAt: snapshotWatermark,
  createdAt: new Date('2026-01-01T08:00:00.000Z'),
};

class ExportRepositoryFactory implements SubmissionRepositoryFactory {
  constructor(readonly repository: ExportSubmissionRepository) {}
  forTenant(_tenantId: string): TenantSubmissionRepository { return this.repository; }
  async listTenantIds(): Promise<readonly string[]> { return [summary.tenantId]; }
}

interface FakeSession extends CalcSession {
  values: Map<string, CellValue>;
  disposed: boolean;
}

class ExportCalcEngine implements ICalcEngine {
  async loadWorkbook(_def: WorkbookDef, inputs: CellValueMap, _options?: LoadOptions): Promise<CalcSession> {
    return { __brand: 'CalcSession', values: new Map(inputs), disposed: false } as FakeSession;
  }

  async setCellValue(): Promise<readonly CellDelta[]> { return []; }

  async recalcAll(session: CalcSession): Promise<CellValueMap> {
    const active = session as FakeSession;
    active.values.set('S1!0:2', Number(active.values.get('S1!0:0')) + Number(active.values.get('S1!0:1')));
    return new Map(active.values);
  }

  getValue(session: CalcSession, addr: CellAddr): CellValue {
    return (session as FakeSession).values.get(`${addr.sheet}!${addr.row}:${addr.col}`) ?? null;
  }

  getFormula(_session: CalcSession, _addr: CellAddr): string | null { return null; }

  dispose(session: CalcSession): void { (session as FakeSession).disposed = true; }
}

function extractedCells(buffer: Buffer): Record<string, { readonly value: unknown; readonly formula: unknown }> {
  const parsed = XLSX.read(buffer, { type: 'buffer' });
  const sheet = parsed.Sheets.S1;
  const output: Record<string, { readonly value: unknown; readonly formula: unknown }> = {};
  for (const address of ['A1', 'B1', 'C1']) {
    const cell = sheet?.[address];
    output[address] = { value: cell?.v, formula: cell?.f };
  }
  return output;
}

function generator(repository: ExportSubmissionRepository, xlsxWorkbook: WorkbookDef = workbook): XlsxExportGenerator {
  return new XlsxExportGenerator(
    new ExportRepositoryFactory(repository),
    new InMemoryWorkbookFileStore(new Map([['s1', xlsxWorkbook]])),
    () => new ExportCalcEngine(),
  );
}

function pdfGenerator(
  repository: ExportSubmissionRepository,
  pdfWorkbook: WorkbookDef = workbook,
): PdfExportGenerator {
  return new PdfExportGenerator(
    new ExportRepositoryFactory(repository),
    new InMemoryWorkbookFileStore(new Map([['s1', pdfWorkbook]])),
    () => new ExportCalcEngine(),
  );
}

async function pdfModel(
  repository: ExportSubmissionRepository,
  pdfWorkbook: WorkbookDef = workbook,
  withDetail: (detail: SubmissionDetailRecord) => SubmissionDetailRecord = (detail) => detail,
): Promise<PdfRenderModel> {
  const prepared = await new ExportMaterialiser(
    new ExportRepositoryFactory(repository),
    new InMemoryWorkbookFileStore(new Map([['s1', pdfWorkbook]])),
  ).prepare({ tenantId: IDS.tenant, submissionId: IDS.submission });
  const engine = new ExportCalcEngine();
  const session = await engine.loadWorkbook(prepared.materialised.def, prepared.materialised.inputs);
  const recalculated = await engine.recalcAll(session);
  try {
    return buildPdfRenderModel(
      withDetail(prepared.detail),
      prepared.materialised,
      engine,
      session,
      recalculated,
    );
  } finally {
    engine.dispose(session);
  }
}

async function embeddedFont(buffer: Buffer): Promise<{
  readonly font: ReturnType<typeof fontkit.create>;
  readonly fontName: string;
}> {
  const document = await PDFDocument.load(buffer);
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const descriptorReference = object.get(PDFName.of('FontDescriptor'));
    if (!descriptorReference) continue;
    const descriptor = document.context.lookup(descriptorReference, PDFDict);
    const fontReference = descriptor.get(PDFName.of('FontFile2'));
    if (!fontReference) continue;
    const stream = document.context.lookup(fontReference, PDFStream);
    if (!(stream instanceof PDFRawStream)) continue;
    const fontName = descriptor.lookup(PDFName.of('FontName'), PDFName).decodeText();
    return { font: fontkit.create(decodePDFRawStream(stream).decode()), fontName };
  }
  throw new Error('No embedded TrueType font found in PDF.');
}

function codePointsFromUtf16Hex(value: string): readonly number[] {
  const units = value.match(/.{4}/gu)?.map((unit) => Number.parseInt(unit, 16)) ?? [];
  const codePoints: number[] = [];
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index]!;
    if (unit >= 0xd800 && unit <= 0xdbff && units[index + 1] !== undefined) {
      const low = units[index + 1]!;
      if (low >= 0xdc00 && low <= 0xdfff) {
        codePoints.push(0x10000 + ((unit - 0xd800) << 10) + low - 0xdc00);
        index += 1;
        continue;
      }
    }
    codePoints.push(unit);
  }
  return codePoints;
}

async function embeddedUnicodeCodePoints(buffer: Buffer): Promise<ReadonlySet<number>> {
  const document = await PDFDocument.load(buffer);
  const codePoints = new Set<number>();
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const toUnicodeReference = object.get(PDFName.of('ToUnicode'));
    if (!toUnicodeReference) continue;
    const stream = document.context.lookup(toUnicodeReference, PDFStream);
    if (!(stream instanceof PDFRawStream)) continue;
    const cmap = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    const bfchar = cmap.split('beginbfchar', 2)[1]?.split('endbfchar', 1)[0] ?? '';
    for (const match of bfchar.matchAll(/<[^>]+>\s+<([0-9A-F]+)>/gu)) {
      for (const codePoint of codePointsFromUtf16Hex(match[1]!)) codePoints.add(codePoint);
    }
  }
  return codePoints;
}

describe('xlsx export generation', () => {
  it('keeps an occupied period header cell in the XLSX and PDF models', async () => {
    const repository = new ExportSubmissionRepository(new ExportBindingRepository(occupiedHeaderBindings));
    const xlsx = await generator(repository, occupiedHeaderWorkbook)
      .generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const sheet = XLSX.read(xlsx, { type: 'buffer', cellNF: true }).Sheets.S1;
    expect(sheet?.B2?.v).toBe(25);
    expect(sheet?.B2?.v).not.toBe('Tháng 01/2026');

    const model = await pdfModel(repository, occupiedHeaderWorkbook);
    const cell = model.pages[0]?.rows
      .find((row) => row.row === 1)?.cells.find((item) => item.col === 1);
    expect(cell?.text).toBe('VND 25');
    expect(cell?.text).not.toBe('Tháng 01/2026');
  });

  it('keeps occupied quarterly headers literal without parsing the quarter code', async () => {
    const repository = new ExportSubmissionRepository(
      new ExportBindingRepository(quarterlyHeaderBindings),
      '2026-Q1',
    );
    const headers = periodHeadersForSheet('2026-Q1', quarterlyHeaderBindings, 'S1', quarterlyHeaderWorkbook.sheets[0]!.cells.map((cell) => ({
      row: cell.addr.row,
      col: cell.addr.col,
      hasBinding: false,
      hasFormula: cell.formula !== undefined,
      value: cell.value,
    })));
    expect(headers).toEqual([]);

    const xlsx = await generator(repository, quarterlyHeaderWorkbook)
      .generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const sheet = XLSX.read(xlsx, { type: 'buffer' }).Sheets.S1;
    expect(sheet?.J2?.v).toBe('Literal quarter 1');
    expect(sheet?.O2?.v).toBe('Literal quarter 6');

    const model = await pdfModel(repository, quarterlyHeaderWorkbook);
    const headerCells = model.pages[0]?.rows
      .find((row) => row.row === 1)?.cells ?? [];
    expect(headerCells.find((cell) => cell.col === 9)?.text).toBe('Literal quarter 1');
    expect(headerCells.find((cell) => cell.col === 14)?.text).toBe('Literal quarter 6');
  });

  it('synthesises no month caption for a quarter even over an empty header cell', () => {
    // The case above has every header cell occupied, so it never reached the
    // parse. A generated result workbook leaves some bound columns without a
    // literal on the header row, and '2026-Q1' is not a month to count from.
    expect(periodHeadersForSheet('2026-Q1', quarterlyHeaderBindings, 'S1', [])).toEqual([]);
  });

  it('renders a grouped figure through the PDF model in Vietnamese convention', async () => {
    const bindingRepository = new ExportBindingRepository();
    bindingRepository.openingValue = 4_222_000_000;
    bindingRepository.correctedValue = 4_222_000_000;
    const repository = new ExportSubmissionRepository(bindingRepository);
    const model = await pdfModel(repository);
    const drawn = model.pages[0]?.rows.flatMap((row) => row.cells.map((item) => item.text)) ?? [];
    const grouped = drawn.filter((text) => /\d[.,]\d{3}/u.test(text));

    expect(grouped.length).toBeGreaterThan(0);
    // Every drawn figure groups with dots. One that groups with commas is the
    // SheetJS default reaching the page, which is the defect this guards.
    for (const text of grouped) {
      expect(text, `drawn figure ${text}`).not.toMatch(/\d,\d{3}/u);
      expect(text, `drawn figure ${text}`).toMatch(/\d\.\d{3}/u);
    }
  });

  it('pins approved values, matches screen addresses, is deterministic, and materialises formulas', async () => {
    const bindingRepository = new ExportBindingRepository();
    const repository = new ExportSubmissionRepository(bindingRepository);
    const exportGenerator = generator(repository);

    const first = await exportGenerator.generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const firstCells = extractedCells(first);
    expect(firstCells).toEqual({
      A1: { value: 1_000, formula: undefined },
      B1: { value: 25, formula: undefined },
      C1: { value: 1_025, formula: undefined },
    });
    const firstSheet = XLSX.read(first, { type: 'buffer', cellNF: true }).Sheets.S1;
    expect(firstSheet?.B2?.v).toBe('Tháng 01/2026');
    expect(firstSheet?.B2?.v).not.toBe('Tháng 1');
    const numericFormattedCells = Object.entries(firstSheet ?? {})
      .filter(([address, cell]) => /^[A-Z]+\d+$/u.test(address) && typeof cell?.v === 'number' && typeof cell?.z === 'string');
    expect(numericFormattedCells).not.toHaveLength(0);
    for (const [, cell] of numericFormattedCells) expect(cell.z).toContain('VND');

    // A later fact correction is visible to a live query but not to this
    // approved export, whose materialisation is pinned at snapshotWatermark.
    bindingRepository.correctedValue = 1_500;
    const second = await exportGenerator.generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    expect(extractedCells(second)).toEqual(firstCells);
  });

  it('sizes every column from the widest formatted display value, including money', async () => {
    const bindingRepository = new ExportBindingRepository();
    bindingRepository.openingValue = 1_000_000_000;
    const repository = new ExportSubmissionRepository(bindingRepository);
    const buffer = await generator(repository).generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const sheet = XLSX.read(buffer, { type: 'buffer', cellNF: true, cellStyles: true }).Sheets.S1;
    const columns = sheet?.['!cols'] ?? [];

    for (const [index, address] of ['A1', 'B1', 'C1'].entries()) {
      const cell = sheet?.[address];
      const value = cell?.v === undefined ? null : cell.v as CellValue;
      const width = columns[index]?.wch;
      expect(width).toBeDefined();
      expect(width).toBeGreaterThanOrEqual(displayedWidth(value, cell?.z));
    }

    const money = sheet?.A1;
    const formattedMoney = formattedCellText(money?.v as CellValue, money?.z);
    expect(formattedMoney).toBe('VND 1,000,000,000');
    expect(formattedMoney.length).toBeGreaterThan(String(money?.v).length);
    expect(columns[0]?.wch).toBeGreaterThanOrEqual(formattedMoney.length);
  });

  it('refuses to manufacture a reproducible export for an unpinned submission', async () => {
    const bindingRepository = new ExportBindingRepository();
    const repository = new ExportSubmissionRepository(bindingRepository);
    const original = repository.getSubmissionDetail;
    repository.getSubmissionDetail = async () => ({
      ...(await original.call(repository, IDS.submission)),
      snapshot: null,
    });

    await expect(generator(repository).generate({ tenantId: IDS.tenant, submissionId: IDS.submission }))
      .rejects.toMatchObject({ code: 'SNAPSHOT_MISSING' });
  });
});

describe('pdf export generation', () => {
  it('renders a real period header from the submission period and binding offset', async () => {
    const repository = new ExportSubmissionRepository(new ExportBindingRepository());
    const model = await pdfModel(repository, {
      sheets: [{
        ...workbook.sheets[0]!,
        cells: [
          ...workbook.sheets[0]!.cells,
          { addr: { sheet: 'S1', row: 1, col: 0 }, value: 'Chỉ tiêu' },
        ],
      }],
    });
    const header = model.pages[0]?.rows.find((row) => row.row === 1);

    expect(header?.cells.find((cell) => cell.col === 1)?.text).toBe('Tháng 01/2026');
    expect(header?.cells.find((cell) => cell.col === 1)?.text).not.toBe('Tháng 1');
  });

  it('does not repeat the sheet heading as a PDF content row, but keeps another title row', async () => {
    const repository = new ExportSubmissionRepository(new ExportBindingRepository([]));
    const repeatedTitleWorkbook: WorkbookDef = {
      sheets: [{
        name: 'S1',
        cells: [{ addr: { sheet: 'S1', row: 0, col: 0 }, value: 'S1' }],
      }],
    };
    const distinctTitleWorkbook: WorkbookDef = {
      sheets: [{
        name: 'S1',
        cells: [{ addr: { sheet: 'S1', row: 0, col: 0 }, value: 'Tiêu đề riêng' }],
      }],
    };

    const repeated = await pdfModel(repository, repeatedTitleWorkbook);
    const distinct = await pdfModel(repository, distinctTitleWorkbook);
    const repeatedRowText = repeated.pages[0]?.rows.flatMap((row) => row.cells.map((cell) => cell.text)) ?? [];
    const distinctRowText = distinct.pages[0]?.rows.flatMap((row) => row.cells.map((cell) => cell.text)) ?? [];

    expect(repeated.pages[0]?.sheetName).toBe('S1');
    expect(repeatedRowText.filter((text) => text === 'S1')).toHaveLength(0);
    expect(distinct.pages[0]?.sheetName).toBe('S1');
    expect(distinctRowText).toContain('Tiêu đề riêng');
  });

  it('uses the pinned snapshot, agrees with XLSX figures, and carries provenance', async () => {
    const bindingRepository = new ExportBindingRepository();
    bindingRepository.openingValue = 1_000_000_000;
    const repository = new ExportSubmissionRepository(bindingRepository);
    const xlsx = await generator(repository).generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const pdf = await pdfGenerator(repository).generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const xlsxSheet = XLSX.read(xlsx, { type: 'buffer', cellNF: true }).Sheets.S1;
    const xlsxFigures = ['A1', 'B1', 'C1'].map((address) => {
      const cell = xlsxSheet?.[address];
      return formattedCellText(cell?.v as CellValue, cell?.z);
    });
    const model = await pdfModel(repository);
    const pdfFigures = model.pages[0]?.rows[0]?.cells
      .filter((cell) => cell.col <= 2)
      .map((cell) => cell.text);

    expect(pdf.length).toBeGreaterThan(0);
    // The two agree on the figure and differ on the convention, deliberately:
    // an `.xlsx` carries the format and Excel renders it on the reader's
    // machine, while a PDF's text is drawn once and must already be Vietnamese.
    expect(pdfFigures).toEqual(xlsxFigures.map(vietnameseNumericText));
    expect(pdfFigures?.[0]).toBe('VND 1.000.000.000');
    expect(xlsxFigures[0]).toBe('VND 1,000,000,000');
    expect(model.provenance.map((field) => field.label)).toEqual([
      'đơn vị',
      'kỳ',
      'mã hồ sơ',
      'phiên bản',
      'mã ảnh chụp',
      'người phê duyệt',
      'thời điểm phê duyệt',
    ]);
    expect(model.provenance).toEqual([
      { label: 'đơn vị', value: 'UNIT_FIXTURE — Fixture Unit' },
      { label: 'kỳ', value: '2026-01' },
      { label: 'mã hồ sơ', value: IDS.submission },
      { label: 'phiên bản', value: '1' },
      { label: 'mã ảnh chụp', value: IDS.snapshot },
      // The name wins over the id when the tenant has one.
      { label: 'người phê duyệt', value: 'Nguyễn Văn An' },
      { label: 'thời điểm phê duyệt', value: '2026-02-01T08:00:00.000Z' },
    ]);

    const cells = model.pages[0]?.rows[0]?.cells ?? [];
    expect(cells.find((cell) => cell.col === 4)?.text).toBe('—');
    expect(cells.find((cell) => cell.col === 5)?.text).toBe('VND 0');

    // A later correction must not move either renderer away from the approved
    // submission's snapshot watermark.
    bindingRepository.correctedValue = 1_500_000_000;
    const secondModel = await pdfModel(repository);
    expect(secondModel.pages[0]?.rows[0]?.cells.map((cell) => cell.text))
      .toEqual(model.pages[0]?.rows[0]?.cells.map((cell) => cell.text));
  });

  it('prints the approver id when the tenant filled in no name, never a blank', async () => {
    const repository = new ExportSubmissionRepository(new ExportBindingRepository());
    // The same approval, with the name this tenant never supplied.
    const model = await pdfModel(repository, workbook, (detail) => ({
      ...detail,
      latestApproval: { ...detail.latestApproval!, actorName: null },
    }));
    const approver = model.provenance.find((field) => field.label === 'người phê duyệt');

    expect(approver?.value).toBe('approver-fixture');
    expect(approver?.value).not.toBe('');
  });

  it('embeds a subset that carries every Vietnamese codepoint it draws', async () => {
    const repository = new ExportSubmissionRepository(new ExportBindingRepository());
    const pdf = await pdfGenerator(repository).generate({ tenantId: IDS.tenant, submissionId: IDS.submission });
    const embedded = await embeddedFont(pdf);
    expect(embedded.fontName).toMatch(/^TIDEAA\+NotoSans-Regular$/u);
    const source = fontkit.create(await readFile(path.join(__dirname, '../src/export/fonts/NotoSans-Regular.ttf')));
    expect(embedded.font.numGlyphs).toBeLessThan(source.numGlyphs);

    const drawnText = 'Số dư đầu kỳ ế ữ ợ ằ ẵ ọ đ';
    const embeddedCodePoints = await embeddedUnicodeCodePoints(pdf);
    for (const character of new Set(Array.from(drawnText))) {
      expect(embeddedCodePoints.has(character.codePointAt(0)!)).toBe(true);
    }
  });

  it('takes the configured label from the workbook rather than hardcoding it', async () => {
    const repository = new ExportSubmissionRepository(new ExportBindingRepository());
    const originalPdf = await pdfGenerator(repository).generate({
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
    });
    const changedWorkbook: WorkbookDef = {
      sheets: workbook.sheets.map((sheet) => ({
        ...sheet,
        cells: sheet.cells.map((cell) => cell.addr.col === 3
          ? { ...cell, value: 'Nhãn cấu hình đã đổi' }
          : cell),
      })),
    };
    const changedModel = await pdfModel(repository, changedWorkbook);
    const changedPdf = await pdfGenerator(repository, changedWorkbook).generate({
      tenantId: IDS.tenant,
      submissionId: IDS.submission,
    });

    expect(changedModel.pages[0]?.rows[0]?.cells.find((cell) => cell.col === 3)?.text)
      .toBe('Nhãn cấu hình đã đổi');
    expect(changedPdf).not.toEqual(originalPdf);
  });
});
