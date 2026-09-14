import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CellAddr } from '@tide/calc-engine';
import {
  adjustmentReasonRequired,
  isSubmissionCellEditable,
  PERIOD_HEADER_ROW,
  periodOffsetToYearMonth,
  periodOffsetsByColumn as selectPeriodOffsetsByColumn,
  shortfallPeriodOffsets,
  type CatalogueResponse,
  type MaterialisedCellBinding,
  type GetSubmissionResponse,
} from '@tide/shared';
import {
  Grid,
  useSubmissionCellBatch,
  type CellEdit,
  type GridProps,
  type GridReasonRow,
  type GridValueReader,
} from '@tide/grid';

import { getCatalogue } from '../templates/api';
import { ApiRequestError, getCellHistory, patchDraftCells } from './api';
import { CellHistoryPanel } from './CellHistoryPanel';
import { Icon } from '../../components/icons';

type GridWorkspaceProps = {
  submission: GetSubmissionResponse;
  onRegisterFlush: (flush: () => Promise<void>) => void;
  onValidationChange: (missingCells: readonly string[]) => void;
  onShortfallChange: (periodOffsets: readonly number[]) => void;
};

type LocalAdjustment = {
  value: number | null;
  reason: string | null;
};

function initialAdjustment(
  submission: GetSubmissionResponse,
  adjustment: GetSubmissionResponse['adjustments'][number],
): LocalAdjustment {
  const materialisedCell = submission.workbook.sheets
    .flatMap((sheet) => sheet.cells)
    .find((cell) => (
      cell.addr.sheet === adjustment.sheetName
      && cell.addr.row === cellRefToAddress(adjustment.sheetName, adjustment.cellRef)?.row
      && cell.addr.col === cellRefToAddress(adjustment.sheetName, adjustment.cellRef)?.col
    ));
  const materialisedValue = materialisedCell?.value;
  const numericValue = typeof materialisedValue === 'number'
    ? materialisedValue
    : typeof materialisedValue === 'string' && materialisedValue.trim() !== ''
      ? Number(materialisedValue.trim())
      : null;
  return {
    value: typeof numericValue === 'number' && Number.isFinite(numericValue)
      ? numericValue
      : adjustment.draftValue,
    reason: adjustment.draftReason,
  };
}

function addressKey(addr: { readonly sheet: string; readonly row: number; readonly col: number }): string {
  return `${addr.sheet}!${addr.row}:${addr.col}`;
}

function cellRefToAddress(sheet: string, reference: string) {
  const match = /^\$?([A-Z]+)\$?(\d+)$/.exec(reference.trim().toUpperCase());
  if (!match) return undefined;
  let col = 0;
  for (const letter of match[1]!) {
    col = col * 26 + letter.charCodeAt(0) - 64;
  }
  return { sheet, row: Number(match[2]) - 1, col: col - 1 };
}

function cellRefFromAddress(addr: { readonly row: number; readonly col: number }): string {
  let value = addr.col + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return `${result}${addr.row + 1}`;
}

function valueType(value: CellEdit['value']): 'NUMBER' | 'TEXT' | 'BOOLEAN' | 'EMPTY' {
  if (value === null) return 'EMPTY';
  if (typeof value === 'number') return 'NUMBER';
  if (typeof value === 'boolean') return 'BOOLEAN';
  return 'TEXT';
}

function rawValue(value: CellEdit['value']): string | null {
  if (value === null) return null;
  if (typeof value === 'object') return value.code;
  return String(value);
}

function periodDescription(
  binding: MaterialisedCellBinding,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (binding.periodOffset === 0) return t('detail.formulaBar.currentPeriod');
  if (binding.periodOffset < 0) {
    return t('detail.formulaBar.previousPeriod', { count: Math.abs(binding.periodOffset) });
  }
  return t('detail.formulaBar.nextPeriod', { count: binding.periodOffset });
}

function bindingDescription(
  binding: MaterialisedCellBinding,
  catalogue: CatalogueResponse,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const indicator = catalogue.indicators.find((item) => item.indicatorId === binding.indicatorId);
  if (!indicator) return t('detail.formulaBar.unavailable');
  const component = binding.componentKey === null
    ? t('detail.formulaBar.allComponents')
    : indicator.components.find((item) => item.componentKey === binding.componentKey)?.name
      ?? binding.componentKey;
  const source = binding.sourceType === null
    ? t('detail.formulaBar.noSource')
    : t(`detail.formulaBar.source.${binding.sourceType}`);
  const scope = t(`detail.formulaBar.scope.${binding.entityScope}`);
  return t(component === indicator.name
    ? 'detail.formulaBar.bindingWithoutComponent'
    : 'detail.formulaBar.binding', {
    indicator: indicator.name,
    component,
    source,
    scope,
    period: periodDescription(binding, t),
  });
}

function periodHeaderLabels(
  sheet: GetSubmissionResponse['workbook']['sheets'][number],
  periodCode: string,
  t: (key: string, options?: Record<string, unknown>) => string,
): ReadonlyMap<number, string> {
  const labels = new Map<number, string>();
  // A quarterly result workbook owns its child-month captions as literals.
  // Quarter-level bindings still carry offset 0 for resolution, but that
  // offset is not a month caption and must not be parsed as YYYY-MM.
  if (!/^\d{4}-\d{2}$/u.test(periodCode.trim())) return labels;
  const pairs = sheet.cells.flatMap((cell) => cell.binding === undefined
    ? []
    : [[cell.addr.col, cell.binding.periodOffset] as const]);
  for (const [col, offset] of selectPeriodOffsetsByColumn(pairs)) {
    const existing = sheet.cells.find((cell) => (
      cell.addr.row === PERIOD_HEADER_ROW && cell.addr.col === col
    ));
    if (existing !== undefined && (
      existing.binding !== undefined
      || existing.formula !== undefined
      || (existing.value !== null && existing.value !== '')
    )) continue;
    const { year, month } = periodOffsetToYearMonth(periodCode, offset);
    labels.set(col, t('common.monthLabel', {
      month: String(month).padStart(2, '0'),
      year,
    }));
  }
  return labels;
}

function serverWorkbook(
  workbook: GetSubmissionResponse['workbook'],
  periodCode: string,
  t: (key: string, options?: Record<string, unknown>) => string,
): GridProps['workbook'] {
  // This is a structural hand-off of the validated server materialisation.
  // The browser does not add rows, formulas, values, or bindings here (R-4).
  return {
    sheets: workbook.sheets.map((sheet) => {
      const headers = periodHeaderLabels(sheet, periodCode, t);
      const cells = sheet.cells.map((cell) => ({
        addr: cell.addr,
        ...(cell.formula === undefined ? {} : { formula: cell.formula }),
        value: cell.addr.row === PERIOD_HEADER_ROW && headers.has(cell.addr.col)
          ? headers.get(cell.addr.col)!
          : cell.value,
        locked: cell.locked,
        ...(cell.numberFormat === undefined ? {} : { numberFormat: cell.numberFormat }),
        ...(cell.vocabulary === undefined ? {} : { vocabulary: cell.vocabulary }),
      }));
      const existing = new Set(cells.map((cell) => `${cell.addr.row}:${cell.addr.col}`));
      for (const [col, label] of headers) {
        if (existing.has(`${PERIOD_HEADER_ROW}:${col}`)) continue;
        cells.push({
          addr: { sheet: sheet.name, row: PERIOD_HEADER_ROW, col },
          value: label,
          locked: true,
        });
      }
      return {
        name: sheet.name,
        cells,
      };
    }),
  };
}

export default function GridWorkspace({ submission, onRegisterFlush, onValidationChange, onShortfallChange }: GridWorkspaceProps) {
  const { t } = useTranslation();
  const [savedCells, setSavedCells] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [numericInputError, setNumericInputError] = useState<string | null>(null);
  const [reasonPanelOpen, setReasonPanelOpen] = useState(false);
  const [selectedCell, setSelectedCell] = useState<CellAddr | null>(null);
  const [cellHistory, setCellHistory] = useState<Awaited<ReturnType<typeof getCellHistory>> | null>(null);
  const [cellHistoryLoading, setCellHistoryLoading] = useState(false);
  const [cellHistoryError, setCellHistoryError] = useState<unknown>(null);
  const [catalogue, setCatalogue] = useState<CatalogueResponse | null>(null);
  const readValuesRef = useRef<GridValueReader | null>(null);
  const [shortfallOffsets, setShortfallOffsets] = useState<readonly number[]>([]);
  const [adjustmentState, setAdjustmentState] = useState<Map<string, LocalAdjustment>>(
    () => new Map(submission.adjustments.map((adjustment) => [
      `${adjustment.sheetName}!${adjustment.cellRef}`,
      initialAdjustment(submission, adjustment),
    ])),
  );
  const pendingSaveRef = useRef<Promise<void>>(Promise.resolve());
  const readOnly = !submission.canEditCells || !isSubmissionCellEditable(submission.submission.state);
  const workbook = useMemo(
    () => serverWorkbook(submission.workbook, submission.submission.periodCode, t),
    [submission.submission.periodCode, submission.workbook, t],
  );

  const cashControlCells = useMemo(() => {
    if (catalogue === null) return [];
    const codeByIndicatorId = new Map(catalogue.indicators.map((indicator) => [indicator.indicatorId, indicator.code]));
    return submission.workbook.sheets.flatMap((sheet) => sheet.cells.flatMap((cell) => {
      const binding = cell.binding;
      if (binding === undefined) return [];
      const indicatorCode = codeByIndicatorId.get(binding.indicatorId);
      return indicatorCode === 'CASH_CLOSING' || indicatorCode === 'CASH_MIN_BUFFER'
        ? [{
          addr: cell.addr,
          indicatorCode,
          periodOffset: binding.periodOffset,
          owning: binding.sourceType !== null,
        }]
        : [];
    }));
  }, [catalogue, submission.workbook.sheets]);

  useEffect(() => {
    let active = true;
    void getCatalogue()
      .then((result) => {
        if (active) setCatalogue(result);
      })
      .catch(() => {
        if (active) setCatalogue(null);
      });
    return () => { active = false; };
  }, []);

  const adjustmentByKey = useMemo(
    () => new Map(submission.adjustments.map((adjustment) => [
      `${adjustment.sheetName}!${adjustment.cellRef}`,
      adjustment,
    ])),
    [submission.adjustments],
  );

  useEffect(() => {
    setAdjustmentState(new Map(submission.adjustments.map((adjustment) => [
      `${adjustment.sheetName}!${adjustment.cellRef}`,
      initialAdjustment(submission, adjustment),
    ])));
    setSaveError(null);
    setNumericInputError(null);
    setReasonPanelOpen(false);
    setSelectedCell(null);
  }, [submission.submission.submissionId, submission.adjustments]);

  const evaluateMinimumCash = useCallback(() => {
    const reader = readValuesRef.current;
    if (reader === null || cashControlCells.length === 0) {
      setShortfallOffsets([]);
      onShortfallChange([]);
      return;
    }
    const values = reader(cashControlCells.map((cell) => cell.addr));
    const offsets = shortfallPeriodOffsets(cashControlCells.map((cell, index) => ({
      indicatorCode: cell.indicatorCode,
      periodOffset: cell.periodOffset,
      owning: cell.owning,
      value: values[index] === undefined
        ? null
        : typeof values[index] === 'number' && Number.isFinite(values[index])
          ? values[index]
          : null,
    })));
    setShortfallOffsets(offsets);
    onShortfallChange(offsets);
  }, [cashControlCells, onShortfallChange]);

  useEffect(() => {
    evaluateMinimumCash();
    return () => {
      setShortfallOffsets([]);
      onShortfallChange([]);
    };
  }, [evaluateMinimumCash, onShortfallChange, submission.submission.submissionId]);

  useEffect(() => {
    if (selectedCell === null) {
      setCellHistory(null);
      setCellHistoryError(null);
      return undefined;
    }
    let active = true;
    setCellHistoryLoading(true);
    setCellHistoryError(null);
    void getCellHistory(
      submission.submission.submissionId,
      selectedCell.sheet,
      cellRefFromAddress(selectedCell),
    )
      .then((result) => {
        if (active) setCellHistory(result);
      })
      .catch((error: unknown) => {
        if (active) setCellHistoryError(error);
      })
      .finally(() => {
        if (active) setCellHistoryLoading(false);
      });
    return () => { active = false; };
  }, [selectedCell, submission.submission.submissionId]);

  const missingCells = useMemo(() => submission.adjustments
    .filter((adjustment) => {
      const current = adjustmentState.get(`${adjustment.sheetName}!${adjustment.cellRef}`) ?? {
        ...initialAdjustment(submission, adjustment),
      };
      return adjustmentReasonRequired({
        originalValue: adjustment.originalValue,
        draftValue: current.value,
        draftReason: current.reason,
      });
    })
    .map((adjustment) => `${adjustment.sheetName}!${adjustment.cellRef}`), [adjustmentState, submission.adjustments]);

  useEffect(() => {
    if (missingCells.length > 0) {
      setReasonPanelOpen(true);
    }
  }, [missingCells.length]);

  useEffect(() => {
    onValidationChange(missingCells);
  }, [missingCells, onValidationChange]);

  const { push, flush: flushBatch } = useSubmissionCellBatch({
    submissionId: submission.submission.submissionId,
    onFlush: ({ cells }) => {
      // Queue request creation itself, not only the promise returned to submit.
      // Recovering a failed predecessor keeps later saves moving.
      const request = pendingSaveRef.current
        .catch(() => undefined)
        .then(() => patchDraftCells({
          submissionId: submission.submission.submissionId,
          cells: cells.map((cell) => ({
            sheetName: cell.addr.sheet,
            cellRef: cellRefFromAddress(cell.addr),
            rawValue: rawValue(cell.value),
            valueType: valueType(cell.value),
            reason: cell.reason?.trim() || null,
          })),
        }))
        .then((result) => {
          setSavedCells(result.cells.length);
          setSaveError(null);
        })
        .catch((error: unknown) => {
          setSaveError(error instanceof ApiRequestError ? error.messageKey : 'api.error.internal');
          throw error;
        });
      pendingSaveRef.current = request;
      // Debounced saves must not create an unhandled rejection. An explicit
      // submit still awaits the original promise stored above.
      void request.catch(() => undefined);
    },
  });

  const handleCellsChanged = useCallback((cells: readonly CellEdit[]) => {
    setNumericInputError(null);
    setAdjustmentState((current) => {
      const next = new Map(current);
      for (const cell of cells) {
        const adjustment = adjustmentByKey.get(`${cell.addr.sheet}!${cellRefFromAddress(cell.addr)}`);
        if (!adjustment) continue;
        const existing = next.get(`${adjustment.sheetName}!${adjustment.cellRef}`) ?? {
          ...initialAdjustment(submission, adjustment),
        };
        next.set(`${adjustment.sheetName}!${adjustment.cellRef}`, {
          value: typeof cell.value === 'number' && Number.isFinite(cell.value) ? cell.value : null,
          reason: cell.reason === undefined ? existing.reason : cell.reason,
        });
      }
      return next;
    });
    push(cells);
  }, [adjustmentByKey, push, submission]);

  const handleNumericEditRejected = useCallback(({ addr }: { addr: CellAddr }) => {
    setNumericInputError(t('detail.numericInputInvalid', {
      cell: `${addr.sheet}!${cellRefFromAddress(addr)}`,
    }));
  }, [t]);

  const flush = useCallback(() => {
    flushBatch();
    return pendingSaveRef.current;
  }, [flushBatch]);

  useEffect(() => {
    onRegisterFlush(flush);
    return () => onRegisterFlush(() => Promise.resolve());
  }, [flush, onRegisterFlush]);

  const editableKeys = useMemo(() => new Set(
    workbook.sheets.flatMap((sheet) => sheet.cells
      .filter((cell) => !cell.locked)
      .map((cell) => addressKey(cell.addr))),
  ), [workbook]);

  const reasonRows = useMemo<readonly GridReasonRow[]>(() => submission.adjustments.flatMap((adjustment) => {
    const addr = cellRefToAddress(adjustment.sheetName, adjustment.cellRef);
    if (!addr) return [];
    const current = adjustmentState.get(`${adjustment.sheetName}!${adjustment.cellRef}`) ?? {
      ...initialAdjustment(submission, adjustment),
    };
    return [{
      addr,
      value: current.value,
      reason: current.reason,
      editable: editableKeys.has(addressKey(addr)),
      label: t('detail.adjustmentCellLabel', { cell: `${adjustment.sheetName}!${adjustment.cellRef}` }),
      ariaLabel: t('detail.adjustmentReasonForCell', { cell: `${adjustment.sheetName}!${adjustment.cellRef}` }),
    }];
  }), [adjustmentState, editableKeys, submission.adjustments, t]);

  const selectedMaterialisedCell = useMemo(() => {
    if (selectedCell === null) return undefined;
    return submission.workbook.sheets
      .flatMap((sheet) => sheet.cells)
      .find((cell) => (
        cell.addr.sheet === selectedCell.sheet
        && cell.addr.row === selectedCell.row
        && cell.addr.col === selectedCell.col
      ));
  }, [selectedCell, submission.workbook.sheets]);

  const formulaBarValue = useMemo(() => {
    if (selectedMaterialisedCell === undefined) return t('detail.formulaBar.noSelection');
    if (selectedMaterialisedCell.formula !== undefined) return `=${selectedMaterialisedCell.formula}`;
    if (selectedMaterialisedCell.binding === undefined) return t('detail.formulaBar.noBinding');
    if (catalogue === null) return t('detail.formulaBar.catalogueLoading');
    return bindingDescription(selectedMaterialisedCell.binding, catalogue, t);
  }, [catalogue, selectedMaterialisedCell, t]);

  return (
    <section className="grid-workspace" aria-labelledby="grid-heading">
      <div className="grid-workspace__heading">
        <div>
          <h2 id="grid-heading">{t('detail.gridTitle')}</h2>
          <p>{t(readOnly ? 'detail.gridReadOnlyDescription' : 'detail.gridDescription')}</p>
        </div>
        <span className={`grid-workspace__state ${readOnly ? 'is-readonly' : 'is-editable'}`}>
          {t(readOnly ? 'detail.gridReadOnly' : 'detail.gridEditable')}
        </span>
      </div>
      {missingCells.length > 0 && (
        <p className="grid-workspace__blocked" role="status">
          {t('detail.adjustmentReasonRequired', { cells: missingCells.join(', ') })}
        </p>
      )}
      {shortfallOffsets.length > 0 && (
        <p className="grid-workspace__warning" data-testid="minimum-cash-alert" role="alert">
          <Icon name="warning" size={18} />
          {t('detail.minimumCashShortfall', {
            periods: shortfallOffsets
              .map((offset) => {
                const { year, month } = periodOffsetToYearMonth(submission.submission.periodCode, offset);
                return t('common.monthLabel', {
                  month: String(month).padStart(2, '0'),
                  year,
                });
              })
              .join(t('common.separator')),
          })}
        </p>
      )}
      {numericInputError && <p className="grid-workspace__error" role="alert">{numericInputError}</p>}
      {saveError && <p className="grid-workspace__error" role="alert">{t(saveError)}</p>}
      {savedCells > 0 && <p className="grid-workspace__saved" role="status">{t('detail.savedCells', { count: savedCells })}</p>}
      <Grid
        formulaBarLabel={t('detail.formulaBar.label')}
        formulaBarValue={formulaBarValue}
        locale="vi"
        onCellsChanged={handleCellsChanged}
        readOnly={readOnly}
        reasonHeader={t('detail.adjustmentReason')}
        reasonPanelCloseLabel={t('detail.reasonPanelClose')}
        reasonPanelOpen={reasonPanelOpen}
        reasonPanelOpenLabel={t('detail.reasonPanelOpen')}
        onReasonPanelOpenChange={setReasonPanelOpen}
        reasonRows={reasonRows}
        onSelectionChanged={setSelectedCell}
        onCellEditRejected={handleNumericEditRejected}
        onRecalculated={evaluateMinimumCash}
        readValuesRef={readValuesRef}
        workbook={workbook}
      />
      <CellHistoryPanel
        data={cellHistory}
        error={cellHistoryError}
        loading={cellHistoryLoading}
        selectedCell={selectedCell === null ? null : `${selectedCell.sheet}!${cellRefFromAddress(selectedCell)}`}
        submissionState={submission.submission.state}
      />
    </section>
  );
}
