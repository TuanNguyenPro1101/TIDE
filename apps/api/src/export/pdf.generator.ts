import { readFile } from 'node:fs/promises';
import path from 'node:path';

import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type {
  CalcSession,
  CellValue,
  ICalcEngine,
} from '@tide/calc-engine';

import type { MaterialisedWorkbook, WorkbookFileStore } from '../binding/types';
import type { SubmissionDetailRecord, SubmissionRepositoryFactory } from '../submission/types';
import { formattedCellText, measureColumnWidths, type DisplayCell } from './layout';
import { ExportMaterialiser } from './materialiser';
import { bindingCell, bindingMap, renderCellsForSheet, type RenderCell } from './render';
import type { ExportGenerator } from './types';

const FONT_SIZE = 10;
const TITLE_SIZE = 17;
const LINE_HEIGHT = 22;
const PAGE_MARGIN = 36;
const CELL_PADDING = 5;
const COLUMN_CHARACTER_POINTS = 5.5;
const PROVENANCE_LINE_HEIGHT = 17;
const PROVENANCE_HEIGHT = 156;
const MIN_PAGE_WIDTH = 842;
const MIN_PAGE_HEIGHT = 595;
// pdf-lib creates a real subset when this option is enabled. The six-letter
// prefix is the PDF convention that lets pdffonts identify that subset in
// operational checks; it is not a second font file or a licence identifier.
const SUBSET_FONT_NAME = 'TIDEAA+NotoSans-Regular';
const RULE_COLOR = rgb(0.78, 0.81, 0.84);
const INK_COLOR = rgb(0.08, 0.1, 0.12);
const MUTED_COLOR = rgb(0.32, 0.36, 0.4);
const PANEL_COLOR = rgb(0.96, 0.97, 0.98);

const DEFAULT_FONT_PATH = path.join(__dirname, 'fonts', 'NotoSans-Regular.ttf');

interface PdfCell {
  readonly col: number;
  readonly text: string;
  readonly numeric: boolean;
}

export interface PdfRenderRow {
  readonly row: number;
  readonly cells: readonly PdfCell[];
}

export interface PdfRenderPage {
  readonly sheetName: string;
  readonly rows: readonly PdfRenderRow[];
  readonly columns: readonly number[];
  readonly columnWidths: readonly number[];
}

export interface PdfProvenanceField {
  readonly label: string;
  readonly value: string;
}

export interface PdfRenderModel {
  readonly pages: readonly PdfRenderPage[];
  readonly provenance: readonly PdfProvenanceField[];
}

function textCell(rendered: RenderCell): PdfCell {
  return {
    col: rendered.cell.addr.col,
    text: formattedCellText(rendered.value, rendered.numberFormat),
    numeric: typeof rendered.value === 'number',
  };
}

function rowsForSheet(
  materialised: MaterialisedWorkbook,
  sheet: MaterialisedWorkbook['def']['sheets'][number],
  rendered: readonly RenderCell[],
): PdfRenderPage {
  const bindingRows = new Set<number>();
  for (const binding of materialised.bindings) {
    const address = bindingCell(binding);
    if (address?.sheet === sheet.name) bindingRows.add(address.row);
  }

  const cellsInBindingRows = rendered.filter((cell) => bindingRows.has(cell.cell.addr.row));
  const rows = [...bindingRows].sort((left, right) => left - right).map((row) => ({
    row,
    cells: cellsInBindingRows
      .filter((cell) => cell.cell.addr.row === row)
      .sort((left, right) => left.cell.addr.col - right.cell.addr.col)
      .map(textCell),
  }));
  const displayCells: DisplayCell[] = cellsInBindingRows.map((cell) => ({
    col: cell.cell.addr.col,
    value: cell.value,
    numberFormat: cell.numberFormat,
  }));
  // The width measurement is deliberately shared with XLSX. The PDF maps the
  // resulting character widths to points only after the measurement is done.
  const columnWidths = measureColumnWidths(displayCells);
  const columns = [...new Set(rows.flatMap((row) => row.cells.map((cell) => cell.col)))].sort(
    (left, right) => left - right,
  );
  return { sheetName: sheet.name, rows, columns, columnWidths };
}

function provenance(detail: SubmissionDetailRecord): readonly PdfProvenanceField[] {
  const approval = detail.latestApproval?.decision === 'APPROVED' ? detail.latestApproval : null;
  return [
    { label: 'đơn vị', value: `${detail.summary.entityCode} — ${detail.summary.entityName}` },
    { label: 'kỳ', value: detail.summary.periodCode },
    { label: 'submission_id', value: detail.summary.submissionId },
    { label: 'version_no', value: String(detail.summary.versionNo) },
    { label: 'snapshot_id', value: detail.snapshot?.snapshotId ?? '' },
    { label: 'approver', value: approval?.actor ?? '' },
    { label: 'approval_timestamp', value: approval?.at.toISOString() ?? '' },
  ];
}

/**
 * Build the data-only PDF model from the same materialised cells used by the
 * XLSX renderer. No row label or section name is authored here; both come from
 * the published workbook and its cell bindings (D58).
 */
export function buildPdfRenderModel(
  detail: SubmissionDetailRecord,
  materialised: MaterialisedWorkbook,
  engine: ICalcEngine,
  session: CalcSession,
  recalculated: ReadonlyMap<string, CellValue>,
): PdfRenderModel {
  const bindingByCell = bindingMap(materialised);
  const pages = materialised.def.sheets.map((sheet) => rowsForSheet(
    materialised,
    sheet,
    renderCellsForSheet(materialised, sheet, engine, session, recalculated, bindingByCell),
  ));
  return { pages, provenance: provenance(detail) };
}

function columnPointWidth(columnWidths: readonly number[], column: number): number {
  return (columnWidths[column] ?? 8.43) * COLUMN_CHARACTER_POINTS;
}

function xForColumn(page: PdfRenderPage, column: number): number {
  const index = page.columns.indexOf(column);
  if (index < 0) throw new Error(`PDF column disappeared: ${column}`);
  return PAGE_MARGIN + page.columns
    .slice(0, index)
    .reduce((total, current) => total + columnPointWidth(page.columnWidths, current), 0);
}

function tableWidth(page: PdfRenderPage): number {
  return page.columns.reduce((total, column) => total + columnPointWidth(page.columnWidths, column), 0);
}

function drawText(page: PDFPage, font: PDFFont, value: string, x: number, y: number, size = FONT_SIZE, color = INK_COLOR): void {
  if (value.length === 0) return;
  page.drawText(value, { x, y, size, font, color });
}

function drawProvenance(
  page: PDFPage,
  font: PDFFont,
  fields: readonly PdfProvenanceField[],
  y: number,
  width: number,
): void {
  page.drawRectangle({
    x: PAGE_MARGIN,
    y: y - PROVENANCE_HEIGHT + 16,
    width,
    height: PROVENANCE_HEIGHT,
    color: PANEL_COLOR,
    borderColor: RULE_COLOR,
    borderWidth: 0.5,
  });
  let current = y - 4;
  for (const field of fields) {
    drawText(page, font, `${field.label}:`, PAGE_MARGIN + 10, current, FONT_SIZE, MUTED_COLOR);
    drawText(page, font, field.value, PAGE_MARGIN + 160, current);
    current -= PROVENANCE_LINE_HEIGHT;
  }
}

function drawPage(
  pdf: PDFDocument,
  font: PDFFont,
  pageModel: PdfRenderPage,
  provenanceFields: readonly PdfProvenanceField[] | null,
): void {
  const width = Math.max(MIN_PAGE_WIDTH, PAGE_MARGIN * 2 + tableWidth(pageModel));
  const tableHeight = 70 + pageModel.rows.length * LINE_HEIGHT;
  const height = Math.max(
    MIN_PAGE_HEIGHT,
    PAGE_MARGIN * 2 + tableHeight + (provenanceFields ? PROVENANCE_HEIGHT + 24 : 0),
  );
  const page = pdf.addPage([width, height]);

  drawText(page, font, pageModel.sheetName, PAGE_MARGIN, height - PAGE_MARGIN - TITLE_SIZE, TITLE_SIZE);
  page.drawLine({
    start: { x: PAGE_MARGIN, y: height - PAGE_MARGIN - TITLE_SIZE - 12 },
    end: { x: width - PAGE_MARGIN, y: height - PAGE_MARGIN - TITLE_SIZE - 12 },
    thickness: 0.8,
    color: RULE_COLOR,
  });

  let y = height - PAGE_MARGIN - 66;
  for (const row of pageModel.rows) {
    for (const cell of row.cells) {
      const cellX = xForColumn(pageModel, cell.col);
      const cellWidth = columnPointWidth(pageModel.columnWidths, cell.col);
      const textWidth = font.widthOfTextAtSize(cell.text, FONT_SIZE);
      const x = cell.numeric
        ? cellX + cellWidth - CELL_PADDING - textWidth
        : cellX + CELL_PADDING;
      drawText(page, font, cell.text, Math.max(cellX + CELL_PADDING, x), y);
    }
    page.drawLine({
      start: { x: PAGE_MARGIN, y: y - 7 },
      end: { x: width - PAGE_MARGIN, y: y - 7 },
      thickness: 0.35,
      color: RULE_COLOR,
    });
    y -= LINE_HEIGHT;
  }

  if (provenanceFields) drawProvenance(page, font, provenanceFields, y - 8, width - PAGE_MARGIN * 2);
}

export class PdfExportGenerator implements ExportGenerator {
  private readonly materialiser: ExportMaterialiser;

  constructor(
    repositoryFactory: SubmissionRepositoryFactory,
    workbookFileStore: WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
    private readonly fontPath = DEFAULT_FONT_PATH,
  ) {
    this.materialiser = new ExportMaterialiser(repositoryFactory, workbookFileStore);
  }

  async generate(input: { readonly tenantId: string; readonly submissionId: string }): Promise<Buffer> {
    const { detail, materialised } = await this.materialiser.prepare(input);
    const engine = this.engineFactory();
    let session: CalcSession | undefined;
    try {
      session = await engine.loadWorkbook(materialised.def, materialised.inputs, {
        platformData: materialised.platformData,
      });
      const recalculated = await engine.recalcAll(session);
      const model = buildPdfRenderModel(detail, materialised, engine, session, recalculated);
      const pdf = await PDFDocument.create();
      pdf.registerFontkit(fontkit);
      const font = await pdf.embedFont(await readFile(this.fontPath), {
        subset: true,
        customName: SUBSET_FONT_NAME,
      });
      const pages = model.pages.length === 0 ? [{
        sheetName: '',
        rows: [],
        columns: [],
        columnWidths: [],
      }] : model.pages;
      pages.forEach((page, index) => drawPage(pdf, font, page, index === pages.length - 1 ? model.provenance : null));
      return Buffer.from(await pdf.save());
    } finally {
      if (session) engine.dispose(session);
    }
  }
}
