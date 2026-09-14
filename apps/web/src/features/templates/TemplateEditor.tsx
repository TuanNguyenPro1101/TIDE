import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  authoredTemplateDocumentSchema,
  publishBindingBandSchema,
  type AuthoredTemplateDocument,
  type AdministrationResponse,
  type CatalogueResponse,
  type CatalogueIndicator,
  type PublishBindingBand,
  type PublishBindingBandAxis,
  type PublishBindingDeclaration,
  type PeriodGrain,
  type TemplateIssue,
  type TemplateVersionDocumentResponse,
} from '@tide/shared';
import { Grid, type CellEdit, type GridProps } from '@tide/grid';
import type { CellAddr } from '@tide/calc-engine';

import { Button, InlineError, Select, TextInput } from '../../components/ui';
import { formatDateTime } from '../../i18n';
import {
  ApiRequestError,
  generateObjectiveResult,
  getAdministration,
  getTemplateVersion,
  publishTemplateVersion,
  saveTemplateDocument,
  TemplatePublishValidationError,
} from './api';
import { useTemplateAuthoring } from './hooks';

type TemplateEditorProps = {
  tvId: string;
  onBack: () => void;
  onOpenSubmissions: () => void;
};

type AxisField = PublishBindingBandAxis['field'];
type AxisDirection = PublishBindingBandAxis['direction'];
type BindingInputMode = PublishBindingDeclaration['inputMode'];
type BindingDirection = PublishBindingDeclaration['direction'];
type BindingSourceType = Exclude<PublishBindingDeclaration['sourceType'], undefined>;
type BindingEntityScope = NonNullable<PublishBindingDeclaration['entityScope']>;

type EditableBand = {
  sheetName: string;
  anchorCellRef: string;
  direction: BindingDirection;
  indicatorId: string;
  dimTupleId: string;
  periodOffset: number;
  periodGrain: PeriodGrain | null;
  entityScope: BindingEntityScope;
  inputMode: BindingInputMode;
  sourceType: BindingSourceType;
  componentKey: string | null;
  currencyCode: string | null;
  axes: Array<{ direction: AxisDirection; field: AxisField; values: string[] }>;
};

function cellRefFromAddress(addr: Pick<CellAddr, 'row' | 'col'>): string {
  let value = addr.col + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return `${result}${addr.row + 1}`;
}

function cellRefToAddress(sheet: string, cellRef: string): CellAddr | null {
  const match = /^\$?([A-Z]+)\$?(\d+)$/.exec(cellRef.trim().toUpperCase());
  if (!match) return null;
  let col = 0;
  for (const letter of match[1]!) col = col * 26 + letter.charCodeAt(0) - 64;
  return { sheet, row: Number(match[2]) - 1, col: col - 1 };
}

function authoredWorkbook(document: AuthoredTemplateDocument): GridProps['workbook'] {
  return {
    sheets: document.sheets.map((sheet) => ({
      name: sheet.name,
      cells: sheet.cells.map((cell) => ({
        addr: cell.addr,
        ...(cell.formula === undefined ? {} : { formula: cell.formula }),
        ...(cell.value === undefined ? {} : { value: cell.value }),
        ...(cell.locked === undefined ? {} : { locked: cell.locked }),
        ...(cell.numberFormat === undefined ? {} : { numberFormat: cell.numberFormat }),
      })),
      ...(sheet.columnWidths === undefined ? {} : { columnWidths: sheet.columnWidths }),
    })),
  };
}

function addressMatchesBinding(addr: CellAddr, binding: PublishBindingDeclaration): boolean {
  const bindingAddr = cellRefToAddress(binding.sheetName, binding.cellRef);
  return bindingAddr?.sheet === addr.sheet && bindingAddr.row === addr.row && bindingAddr.col === addr.col;
}

function workbookHasCell(workbook: GridProps['workbook'], address: CellAddr): boolean {
  return workbook.sheets.some((sheet) => sheet.name === address.sheet && sheet.cells.some((cell) => (
    cell.addr.row === address.row && cell.addr.col === address.col
  )));
}

function issueAddress(issue: TemplateIssue): CellAddr | null {
  if (!issue.sheetName || !issue.cellRef) return null;
  return cellRefToAddress(issue.sheetName, issue.cellRef);
}

function issueCells(issues: readonly TemplateIssue[], workbook: GridProps['workbook']): CellAddr[] {
  return issues.flatMap((issue) => {
    const address = issueAddress(issue);
    return address && workbookHasCell(workbook, address) ? [address] : [];
  });
}

function issueIsAbsentFromWorkbook(issue: TemplateIssue, workbook: GridProps['workbook']): boolean {
  const address = issueAddress(issue);
  return address !== null && !workbookHasCell(workbook, address);
}

function firstIndicator(catalogue: CatalogueResponse) {
  return catalogue.indicators[0];
}

function defaultBinding(
  sheetName: string,
  cellRef: string,
  catalogue: CatalogueResponse,
): PublishBindingDeclaration | null {
  const indicator = firstIndicator(catalogue);
  const tuple = catalogue.dimensionTuples[0];
  if (!indicator || !tuple) return null;
  return {
    sheetName,
    cellRef,
    direction: 'READ',
    indicatorId: indicator.indicatorId,
    dimTupleId: tuple.tupleId,
    periodOffset: 0,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: null,
    currencyCode: null,
  };
}

function bandFromBinding(binding: PublishBindingDeclaration): EditableBand {
  return {
    sheetName: binding.sheetName,
    anchorCellRef: binding.cellRef,
    direction: binding.direction,
    indicatorId: binding.indicatorId,
    dimTupleId: binding.dimTupleId,
    periodOffset: binding.periodOffset ?? 0,
    periodGrain: binding.periodGrain ?? null,
    entityScope: binding.entityScope ?? 'SELF',
    inputMode: binding.inputMode,
    sourceType: binding.sourceType,
    componentKey: binding.componentKey,
    currencyCode: binding.currencyCode ?? null,
    axes: [{
      direction: 'COLUMN',
      field: 'periodOffset',
      values: ['0', '1'],
    }],
  };
}

function bandCandidate(band: EditableBand): PublishBindingBand {
  return {
    sheetName: band.sheetName,
    anchorCellRef: band.anchorCellRef,
    direction: band.direction,
    indicatorId: band.indicatorId,
    dimTupleId: band.dimTupleId,
    periodOffset: band.periodOffset,
    ...(band.periodGrain === null ? {} : { periodGrain: band.periodGrain }),
    entityScope: band.entityScope,
    inputMode: band.inputMode,
    sourceType: band.sourceType,
    componentKey: band.componentKey,
    currencyCode: band.currencyCode,
    axes: band.axes.map((axis) => {
      if (axis.field === 'periodOffset') {
        return { direction: axis.direction, field: axis.field, values: axis.values.map((value) => Number(value.trim())) };
      }
      if (axis.field === 'currencyCode') {
        return { direction: axis.direction, field: axis.field, values: axis.values.map((value) => value === '' ? null : value) };
      }
      return { direction: axis.direction, field: axis.field, values: axis.values };
    }) as PublishBindingBandAxis[],
  };
}

function withBindings(document: AuthoredTemplateDocument, bindings: PublishBindingDeclaration[]): AuthoredTemplateDocument {
  return { ...document, bindings };
}

function withBands(document: AuthoredTemplateDocument, bands: PublishBindingBand[]): AuthoredTemplateDocument {
  return { ...document, bands };
}

export function TemplateEditor({ tvId, onBack, onOpenSubmissions }: TemplateEditorProps) {
  const { t } = useTranslation();
  const {
    version: loadedVersion,
    catalogue: loadedCatalogue,
    loading,
    error: loadFailure,
  } = useTemplateAuthoring(tvId);
  const [version, setVersion] = useState<TemplateVersionDocumentResponse | null>(null);
  const [document, setDocument] = useState<AuthoredTemplateDocument | null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueResponse | null>(null);
  const [selectedCell, setSelectedCell] = useState<CellAddr | null>(null);
  const [issues, setIssues] = useState<readonly TemplateIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [bandDraft, setBandDraft] = useState<EditableBand | null>(null);
  const [editingBandIndex, setEditingBandIndex] = useState<number | null>(null);
  const [bandError, setBandError] = useState<string | null>(null);
  const [administration, setAdministration] = useState<AdministrationResponse | null>(null);
  const [administrationLoading, setAdministrationLoading] = useState(false);
  const [administrationError, setAdministrationError] = useState<string | null>(null);
  const [generationEntityId, setGenerationEntityId] = useState('');
  const [generationQuarterPeriodId, setGenerationQuarterPeriodId] = useState('');
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!loadedVersion || !loadedCatalogue) return;
    setVersion(loadedVersion);
    setDocument(loadedVersion.document ?? { sheets: [], bindings: [], bands: [] });
    setCatalogue(loadedCatalogue);
  }, [loadedCatalogue, loadedVersion]);

  useEffect(() => {
    if (version?.status !== 'DRAFT') return;
    let active = true;
    setAdministrationLoading(true);
    setAdministrationError(null);
    void getAdministration()
      .then((nextAdministration) => {
        if (!active) return;
        setAdministration(nextAdministration);
        setGenerationEntityId((current) => current || nextAdministration.entities[0]?.entityId || '');
        setGenerationQuarterPeriodId((current) => current || nextAdministration.periods.find((period) => period.grain === 'QUARTER')?.periodId || '');
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setAdministrationError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
      })
      .finally(() => {
        if (active) setAdministrationLoading(false);
      });
    return () => { active = false; };
  }, [t, version?.status]);

  const readOnly = version !== null && version.status !== 'DRAFT';
  const loadError = loadFailure
    ? loadFailure instanceof ApiRequestError
      ? t(loadFailure.messageKey, loadFailure.params)
      : t('templates.loadError')
    : null;
  const workbook = useMemo(
    () => document ? authoredWorkbook(document) : { sheets: [] },
    [document],
  );
  const markedCells = useMemo(() => issueCells(issues, workbook), [issues, workbook]);
  const bindings = document?.bindings ?? [];
  const bands = document?.bands ?? [];
  const selectedCellRef = selectedCell ? cellRefFromAddress(selectedCell) : null;
  const selectedBindingIndex = selectedCell
    ? bindings.findIndex((binding) => addressMatchesBinding(selectedCell, binding))
    : -1;
  const selectedBinding = selectedBindingIndex >= 0 ? bindings[selectedBindingIndex] : undefined;
  const selectedIndicator = selectedBinding && catalogue
    ? catalogue.indicators.find((indicator) => indicator.indicatorId === selectedBinding.indicatorId)
    : undefined;
  const selectedCellDef = selectedCell
    ? document?.sheets.flatMap((sheet) => sheet.cells).find((cell) => (
      cell.addr.sheet === selectedCell.sheet
      && cell.addr.row === selectedCell.row
      && cell.addr.col === selectedCell.col
    ))
    : undefined;
  const selectedColumnWidth = selectedCell
    ? document?.sheets.find((sheet) => sheet.name === selectedCell.sheet)?.columnWidths?.[selectedCell.col]
    : undefined;

  const updateDocument = useCallback((next: AuthoredTemplateDocument) => {
    setDocument(authoredTemplateDocumentSchema.parse(next));
    setSavedAt(null);
    setIssues([]);
  }, []);

  const updateBinding = (patch: Partial<PublishBindingDeclaration>) => {
    if (readOnly || selectedBindingIndex < 0 || !document) return;
    const nextBindings = bindings.map((binding, index) => index === selectedBindingIndex ? { ...binding, ...patch } : binding);
    updateDocument(withBindings(document, nextBindings));
  };

  const handleIndicatorChange = (indicatorId: string) => {
    const indicator = catalogue?.indicators.find((candidate) => candidate.indicatorId === indicatorId);
    const componentKey = indicator?.components.some((component) => component.componentKey === selectedBinding?.componentKey)
      ? selectedBinding?.componentKey ?? null
      : null;
    updateBinding({ indicatorId, componentKey });
  };

  const addBinding = () => {
    if (readOnly || !selectedCell || !document || !catalogue || !selectedCellRef) return;
    const binding = defaultBinding(selectedCell.sheet, selectedCellRef, catalogue);
    if (!binding) {
      setError(t('templates.addBindingError'));
      return;
    }
    updateDocument(withBindings(document, [...bindings, binding]));
  };

  const removeBinding = () => {
    if (readOnly || selectedBindingIndex < 0 || !document) return;
    updateDocument(withBindings(document, bindings.filter((_, index) => index !== selectedBindingIndex)));
  };

  const startBand = (index: number | null = null) => {
    if (readOnly || !catalogue || (index === null && !selectedCell)) return;
    if (index !== null) {
      const source = bands[index];
      if (!source) return;
      const sourceBinding: PublishBindingDeclaration = {
        sheetName: source.sheetName,
        cellRef: source.anchorCellRef,
        direction: source.direction,
        indicatorId: source.indicatorId,
        dimTupleId: source.dimTupleId,
        periodOffset: source.periodOffset,
        periodGrain: source.periodGrain,
        entityScope: source.entityScope,
        inputMode: source.inputMode,
        sourceType: source.sourceType,
        componentKey: source.componentKey,
        currencyCode: source.currencyCode,
      };
      setBandDraft({
        ...bandFromBinding(sourceBinding),
        axes: source.axes.map((axis) => ({
        direction: axis.direction,
        field: axis.field,
        values: axis.values.map((value) => value === null ? '' : String(value)),
        })),
      });
    } else {
      if (!selectedCell) return;
      const source = selectedBinding ?? defaultBinding(selectedCell.sheet, selectedCellRef ?? cellRefFromAddress(selectedCell), catalogue);
      if (!source) return;
      setBandDraft(bandFromBinding(source));
    }
    setEditingBandIndex(index);
    setBandError(null);
  };

  const updateBand = (patch: Partial<EditableBand>) => {
    setBandDraft((current) => current ? { ...current, ...patch } : current);
    setBandError(null);
  };

  const updateAxis = (index: number, patch: Partial<EditableBand['axes'][number]>) => {
    setBandDraft((current) => current ? {
      ...current,
      axes: current.axes.map((axis, axisIndex) => axisIndex === index ? { ...axis, ...patch } : axis),
    } : current);
    setBandError(null);
  };

  const changeAxisField = (index: number, field: AxisField) => {
    const defaultValues = field === 'periodOffset'
      ? ['0', '1']
      : field === 'currencyCode'
        ? (catalogue?.currencies.slice(0, 2).map((currency) => currency.code) ?? [])
      : field === 'indicatorId'
        ? (catalogue?.indicators.slice(0, 2).map((indicator) => indicator.indicatorId) ?? [])
        : (catalogue?.dimensionTuples.slice(0, 2).map((tuple) => tuple.tupleId) ?? []);
    updateAxis(index, { field, values: defaultValues });
  };

  const saveBand = () => {
    if (readOnly || !document || !bandDraft) return;
    const parsed = publishBindingBandSchema.safeParse(bandCandidate(bandDraft));
    if (!parsed.success) {
      const duplicate = parsed.error.issues.some((issue) => issue.path[0] === 'axes');
      setBandError(duplicate ? t('binding.publish.bandAxisDuplicate') : t('templates.invalidBand'));
      return;
    }
    const nextBands = editingBandIndex === null
      ? [...bands, parsed.data]
      : bands.map((band, index) => index === editingBandIndex ? parsed.data : band);
    updateDocument(withBands(document, nextBands));
    setBandDraft(null);
    setEditingBandIndex(null);
    setBandError(null);
  };

  const removeBand = (index: number) => {
    if (readOnly || !document) return;
    updateDocument(withBands(document, bands.filter((_, bandIndex) => bandIndex !== index)));
    if (editingBandIndex === index) {
      setBandDraft(null);
      setEditingBandIndex(null);
    }
  };

  const handleCellsChanged = (cells: readonly CellEdit[]) => {
    if (readOnly || !document) return;
    const nextSheets = document.sheets.map((sheet) => {
      const sheetEdits = cells.filter((edit) => edit.addr.sheet === sheet.name);
      const editedCells = sheet.cells.map((cell) => {
        const edit = sheetEdits.find((candidate) => candidate.addr.row === cell.addr.row
          && candidate.addr.col === cell.addr.col);
        if (!edit) return cell;
        const { formula: _formula, ...withoutFormula } = cell;
        return { ...withoutFormula, value: edit.value };
      });
      const existingAddresses = new Set(sheet.cells.map((cell) => `${cell.addr.row}:${cell.addr.col}`));
      const newCells = sheetEdits
        .filter((edit) => !existingAddresses.has(`${edit.addr.row}:${edit.addr.col}`))
        .map((edit) => ({ addr: edit.addr, value: edit.value }));
      return { ...sheet, cells: [...editedCells, ...newCells] };
    });
    updateDocument({ ...document, sheets: nextSheets });
  };

  const handleSelectionChanged = (address: CellAddr | null) => {
    setSelectedCell(address);
    if (!address || !document) return;
    const sheet = document.sheets.find((candidate) => candidate.name === address.sheet);
    if (!sheet || sheet.cells.some((cell) => cell.addr.row === address.row && cell.addr.col === address.col)) return;
    const nextSheets = document.sheets.map((candidate) => candidate.name === address.sheet
      ? { ...candidate, cells: [...candidate.cells, { addr: address, value: null }] }
      : candidate);
    updateDocument({ ...document, sheets: nextSheets });
  };

  const updateCellPresentation = (numberFormat: string) => {
    if (readOnly || !document || !selectedCell) return;
    const nextSheets = document.sheets.map((sheet) => ({
      ...sheet,
      cells: sheet.cells.map((cell) => {
        if (cell.addr.sheet !== selectedCell.sheet || cell.addr.row !== selectedCell.row || cell.addr.col !== selectedCell.col) return cell;
        if (numberFormat.trim() !== '') return { ...cell, numberFormat: numberFormat.trim() };
        const { numberFormat: _numberFormat, ...withoutFormat } = cell;
        return withoutFormat;
      }),
    }));
    updateDocument({ ...document, sheets: nextSheets });
  };

  const updateColumnWidth = (rawWidth: string) => {
    if (readOnly || !document || !selectedCell) return;
    const nextSheets = document.sheets.map((sheet) => {
      if (sheet.name !== selectedCell.sheet) return sheet;
      const widths = { ...(sheet.columnWidths ?? {}) };
      if (rawWidth.trim() === '') {
        delete widths[selectedCell.col];
      } else {
        const width = Number(rawWidth);
        if (!Number.isFinite(width) || width <= 0) return sheet;
        widths[selectedCell.col] = width;
      }
      const { columnWidths: _columnWidths, ...withoutWidths } = sheet;
      return Object.keys(widths).length > 0 ? { ...withoutWidths, columnWidths: widths } : withoutWidths;
    });
    updateDocument({ ...document, sheets: nextSheets });
  };

  const save = async () => {
    if (!document || readOnly) return;
    setSaving(true);
    setError(null);
    try {
      const result = await saveTemplateDocument(tvId, document);
      setSavedAt(result.savedAt);
    } catch (reason: unknown) {
      setError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!document || readOnly) return;
    setPublishing(true);
    setError(null);
    setIssues([]);
    try {
      const result = await publishTemplateVersion(tvId, {
        sheets: document.sheets,
        ...(document.bindings === undefined ? {} : { bindings: document.bindings }),
        ...(document.bands === undefined ? {} : { bands: document.bands }),
      });
      setVersion((current) => current ? { ...current, status: result.status, document } : current);
      setIssues([]);
      setSavedAt(null);
    } catch (reason: unknown) {
      if (reason instanceof TemplatePublishValidationError) {
        setIssues(reason.issues);
      } else {
        setError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
      }
    } finally {
      setPublishing(false);
    }
  };

  const generate = async () => {
    if (readOnly || !generationEntityId || !generationQuarterPeriodId) return;
    setGenerating(true);
    setError(null);
    try {
      await generateObjectiveResult(tvId, {
        entityId: generationEntityId,
        quarterPeriodId: generationQuarterPeriodId,
      });
      const refreshed = await getTemplateVersion(tvId);
      setVersion(refreshed);
      setDocument(refreshed.document ?? { sheets: [], bindings: [], bands: [] });
      setSavedAt(null);
      setIssues([]);
    } catch (reason: unknown) {
      setError(reason instanceof ApiRequestError ? t(reason.messageKey, reason.params) : t('templates.loadError'));
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return <section className="content-card"><p>{t('templates.loadingVersion')}</p></section>;
  if ((error ?? loadError) && (version === null || document === null || catalogue === null)) {
    return <section className="content-card"><InlineError>{error ?? loadError}</InlineError><Button variant="ghost" onClick={onBack}>{t('common.back')}</Button></section>;
  }
  if (!version || !document || !catalogue) return null;

  return (
    <section className="template-editor" aria-labelledby="template-editor-heading">
      <div className="template-editor__header">
        <div className="template-editor__header-main">
          <Button icon="arrow-left" variant="ghost" onClick={onBack}>{t('common.back')}</Button>
          <div>
            <h1 id="template-editor-heading">{t('templates.versionHeading', { title: t('templates.title'), version: version.versionNo })}</h1>
            <p>{readOnly ? t('templates.readOnlyDescription') : t('templates.draftDescription')}</p>
          </div>
        </div>
        <div className="template-editor__actions">
          {readOnly ? (
            <span className="badge badge--neutral">
              {t(`templates.${version.status === 'PUBLISHED' ? 'publishedReadOnly' : 'retiredReadOnly'}`)}
            </span>
          ) : (
            <>
              <Button disabled={saving || publishing} loading={saving} variant="secondary" onClick={() => { void save(); }}>
                {t('templates.save')}
              </Button>
              <Button disabled={saving || publishing} loading={publishing} onClick={() => { void publish(); }}>
                {t('templates.publish')}
              </Button>
            </>
          )}
        </div>
      </div>
      {(error ?? loadError) && <InlineError>{error ?? loadError}</InlineError>}
      {savedAt && <p className="template-editor__saved">{t('templates.savedAt', { at: formatDateTime(savedAt) })}</p>}
      {version.status === 'DRAFT' && (
        <section className="template-editor__objective-result" aria-labelledby="objective-result-heading">
          <div className="template-editor__subheading">
            <div>
              <h2 id="objective-result-heading">{t('templates.objectiveResult.title')}</h2>
              <p>{t('templates.objectiveResult.description')}</p>
            </div>
          </div>
          {administrationLoading && <p role="status">{t('templates.objectiveResult.loading')}</p>}
          {administrationError && <InlineError>{administrationError}</InlineError>}
          {administration && (
            <div className="template-editor__objective-result-controls">
              <Select
                disabled={generating}
                label={t('templates.objectiveResult.entity')}
                value={generationEntityId}
                onChange={(event) => setGenerationEntityId(event.currentTarget.value)}
              >
                {administration.entities.map((entity) => (
                  <option key={entity.entityId} value={entity.entityId}>
                    {t('templates.optionWithName', { code: entity.code, name: entity.name })}
                  </option>
                ))}
              </Select>
              <Select
                disabled={generating}
                label={t('templates.objectiveResult.quarter')}
                value={generationQuarterPeriodId}
                onChange={(event) => setGenerationQuarterPeriodId(event.currentTarget.value)}
              >
                {administration.periods.filter((period) => period.grain === 'QUARTER').map((period) => (
                  <option key={period.periodId} value={period.periodId}>{period.code}</option>
                ))}
              </Select>
              <Button
                disabled={generating || generationEntityId === '' || generationQuarterPeriodId === ''}
                loading={generating}
                onClick={() => { void generate(); }}
              >
                {t('templates.objectiveResult.generate')}
              </Button>
            </div>
          )}
        </section>
      )}
      {issues.length > 0 && <ValidationIssues issues={issues} workbook={workbook} />}
      {version.status === 'PUBLISHED' && (
        <div className="template-editor__success">
          <span>{t('templates.afterPublish')}</span>
          <Button variant="ghost" onClick={onOpenSubmissions}>{t('templates.openSubmissions')}</Button>
        </div>
      )}
      <div className="template-editor__workspace">
        <div className="template-editor__grid" aria-label={t('templates.title')}>
          <Grid
            locale="vi"
            markedCells={markedCells}
            onCellsChanged={handleCellsChanged}
            onSelectionChanged={handleSelectionChanged}
            readOnly={readOnly}
            selectedCell={selectedCell}
            workbook={workbook}
          />
        </div>
        <aside className="template-editor__inspector" aria-label={t('templates.bindingInspector')}>
          <p className="section-kicker">{t('templates.selectedCell')}</p>
          <h2>{selectedCell ? `${selectedCell.sheet}!${selectedCellRef}` : t('templates.noSelectedCell')}</h2>
          {selectedCell && selectedBinding ? (
            <BindingInspector
              binding={selectedBinding}
              catalogue={catalogue}
              disabled={readOnly}
              indicator={selectedIndicator}
              onChange={updateBinding}
              onIndicatorChange={handleIndicatorChange}
              onRemove={removeBinding}
              t={t}
            />
          ) : selectedCell ? (
            <div className="template-editor__empty-inspector">
              <p>{t('templates.noBinding')}</p>
              <Button disabled={readOnly} variant="secondary" onClick={addBinding}>{t('templates.addBinding')}</Button>
            </div>
          ) : null}
          {selectedCell && selectedCellDef && (
            <div className="template-editor__form">
              <TextInput
                disabled={readOnly}
                label={t('templates.numberFormat')}
                value={selectedCellDef.numberFormat ?? ''}
                onChange={(event) => updateCellPresentation(event.currentTarget.value)}
              />
              <p className="field__hint">{t('templates.numberFormatHint')}</p>
              <TextInput
                disabled={readOnly}
                label={t('templates.columnWidth')}
                min="1"
                type="number"
                value={selectedColumnWidth ?? ''}
                onChange={(event) => updateColumnWidth(event.currentTarget.value)}
              />
              <p className="field__hint">{t('templates.columnWidthHint')}</p>
            </div>
          )}
      <BandBuilder
            bandDraft={bandDraft}
            bands={bands}
            catalogue={catalogue}
            disabled={readOnly}
            canStart={selectedCell !== null}
            bandError={bandError}
            editingBandIndex={editingBandIndex}
            onAddAxis={() => setBandDraft((current) => current && current.axes.length < 3
              ? { ...current, axes: [...current.axes, { direction: 'COLUMN', field: 'currencyCode', values: [] }] }
              : current)}
            onChange={updateBand}
            onChangeAxis={updateAxis}
            onChangeAxisField={changeAxisField}
            onEdit={startBand}
            onRemove={removeBand}
            onRemoveAxis={(index) => setBandDraft((current) => current
              ? { ...current, axes: current.axes.filter((_, axisIndex) => axisIndex !== index) }
              : current)}
            onSave={saveBand}
            onStart={() => startBand()}
            t={t}
          />
        </aside>
      </div>
    </section>
  );
}

function BindingInspector({
  binding,
  catalogue,
  disabled,
  indicator,
  onChange,
  onIndicatorChange,
  onRemove,
  t,
}: {
  binding: PublishBindingDeclaration;
  catalogue: CatalogueResponse;
  disabled: boolean;
  indicator: CatalogueIndicator | undefined;
  onChange: (patch: Partial<PublishBindingDeclaration>) => void;
  onIndicatorChange: (indicatorId: string) => void;
  onRemove: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  return (
    <div className="template-editor__form">
      <Select disabled={disabled} label={t('templates.indicator')} value={binding.indicatorId} onChange={(event) => onIndicatorChange(event.currentTarget.value)}>
        {catalogue.indicators.map((item) => <option key={item.indicatorId} value={item.indicatorId}>{t('templates.optionWithName', { code: item.code, name: item.name })}</option>)}
      </Select>
      <Select disabled={disabled} label={t('templates.component')} value={binding.componentKey ?? ''} onChange={(event) => onChange({ componentKey: event.currentTarget.value || null })}>
        <option value="">{t('templates.allComponents')}</option>
        {(indicator?.components ?? []).map((component) => <option key={component.componentKey} value={component.componentKey}>{t('templates.optionWithName', { code: component.componentKey, name: component.name })}</option>)}
      </Select>
      <Select disabled={disabled} label={t('templates.currency')} value={binding.currencyCode ?? ''} onChange={(event) => onChange({ currencyCode: event.currentTarget.value || null })}>
        <option value="">{t('templates.allCurrencies')}</option>
        {catalogue.currencies.map((currency) => <option key={currency.code} value={currency.code}>{t('templates.optionWithName', { code: currency.code, name: currency.name })}</option>)}
      </Select>
      <Select disabled={disabled} label={t('templates.dimensionTuple')} value={binding.dimTupleId} onChange={(event) => onChange({ dimTupleId: event.currentTarget.value })}>
        {catalogue.dimensionTuples.map((tuple) => <option key={tuple.tupleId} value={tuple.tupleId}>{tuple.signature}</option>)}
      </Select>
      <Select disabled={disabled} label={t('templates.direction')} value={binding.direction} onChange={(event) => onChange({ direction: event.currentTarget.value as BindingDirection })}>
        <option value="READ">{t('templates.read')}</option>
        <option value="WRITE">{t('templates.write')}</option>
      </Select>
      <Select disabled={disabled} label={t('templates.inputMode')} value={binding.inputMode} onChange={(event) => onChange({ inputMode: event.currentTarget.value as BindingInputMode })}>
        <option value="INPUT_ONLY">{t('templates.inputOnly')}</option>
        <option value="DERIVED_ONLY">{t('templates.derivedOnly')}</option>
        <option value="DERIVED_PLUS_ADJUSTMENT">{t('templates.derivedPlusAdjustment')}</option>
        <option value="CALCULATED">{t('templates.calculated')}</option>
      </Select>
      <Select disabled={disabled} label={t('templates.sourceType')} value={binding.sourceType ?? ''} onChange={(event) => onChange({ sourceType: (event.currentTarget.value || null) as BindingSourceType })}>
        <option value="">{t('templates.allSourceTypes')}</option>
        <option value="INPUT">{t('templates.input')}</option>
        <option value="DERIVED">{t('templates.derived')}</option>
        <option value="ADJUSTMENT">{t('templates.adjustment')}</option>
        <option value="ROLLUP">{t('templates.rollup')}</option>
      </Select>
      <TextInput disabled={disabled} label={t('templates.periodOffset')} type="number" value={binding.periodOffset ?? 0} onChange={(event) => onChange({ periodOffset: Number(event.currentTarget.value) })} />
      <Select disabled={disabled} label={t('templates.entityScope')} value={binding.entityScope ?? 'SELF'} onChange={(event) => onChange({ entityScope: event.currentTarget.value as BindingEntityScope })}>
        <option value="SELF">{t('templates.self')}</option>
        <option value="PARENT">{t('templates.parent')}</option>
        <option value="CHILDREN">{t('templates.children')}</option>
        <option value="SUBTREE">{t('templates.subtree')}</option>
      </Select>
      <Button disabled={disabled} variant="danger-quiet" onClick={onRemove}>{t('templates.removeBinding')}</Button>
    </div>
  );
}

function BandBuilder({
  bandDraft,
  bands,
  catalogue,
  canStart,
  disabled,
  bandError,
  editingBandIndex,
  onAddAxis,
  onChange,
  onChangeAxis,
  onChangeAxisField,
  onEdit,
  onRemove,
  onRemoveAxis,
  onSave,
  onStart,
  t,
}: {
  bandDraft: EditableBand | null;
  bands: readonly PublishBindingBand[];
  catalogue: CatalogueResponse;
  canStart: boolean;
  disabled: boolean;
  bandError: string | null;
  editingBandIndex: number | null;
  onAddAxis: () => void;
  onChange: (patch: Partial<EditableBand>) => void;
  onChangeAxis: (index: number, patch: Partial<EditableBand['axes'][number]>) => void;
  onChangeAxisField: (index: number, field: AxisField) => void;
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
  onRemoveAxis: (index: number) => void;
  onSave: () => void;
  onStart: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  return (
    <div className="template-editor__band-panel">
      <div className="template-editor__subheading">
        <div>
          <h2>{t('templates.bandBuilder')}</h2>
          <p>{t('templates.bandDescription')}</p>
        </div>
        <Button disabled={disabled || !canStart} variant="secondary" onClick={onStart}>{t('templates.addBand')}</Button>
      </div>
      {disabled ? (
        <p className="field__hint">{t('templates.addBandReadOnly')}</p>
      ) : !canStart ? (
        <p className="field__hint">{t('templates.addBandDisabled')}</p>
      ) : null}
      {bands.length > 0 && (
        <div className="template-editor__band-list">
          <p className="field__label">{t('templates.existingBands')}</p>
          {bands.map((band, index) => (
            <div className="template-editor__band-row" key={`${band.sheetName}-${band.anchorCellRef}-${index}`}>
              <span>{t('templates.bandAt', { cell: `${band.sheetName}!${band.anchorCellRef}` })}</span>
              <span>{band.axes.map((axis) => t(`templates.axis.${axis.field}`)).join(t('templates.axisSeparator'))}</span>
              <div className="template-editor__band-actions">
                <Button disabled={disabled} variant="ghost" onClick={() => onEdit(index)}>{t('templates.open')}</Button>
                <Button disabled={disabled} variant="danger-quiet" onClick={() => onRemove(index)}>{t('templates.removeBinding')}</Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {bandDraft && (
        <div className="template-editor__band-form">
          <TextInput disabled={disabled} label={t('templates.anchorCell')} value={bandDraft.anchorCellRef} onChange={(event) => onChange({ anchorCellRef: event.currentTarget.value })} />
          <Select disabled={disabled} label={t('templates.indicator')} value={bandDraft.indicatorId} onChange={(event) => onChange({ indicatorId: event.currentTarget.value, componentKey: null })}>
            {catalogue.indicators.map((item) => <option key={item.indicatorId} value={item.indicatorId}>{t('templates.optionWithName', { code: item.code, name: item.name })}</option>)}
          </Select>
          <Select disabled={disabled} label={t('templates.dimensionTuple')} value={bandDraft.dimTupleId} onChange={(event) => onChange({ dimTupleId: event.currentTarget.value })}>
            {catalogue.dimensionTuples.map((tuple) => <option key={tuple.tupleId} value={tuple.tupleId}>{tuple.signature}</option>)}
          </Select>
          <Select disabled={disabled} label={t('templates.direction')} value={bandDraft.direction} onChange={(event) => onChange({ direction: event.currentTarget.value as BindingDirection })}>
            <option value="READ">{t('templates.read')}</option>
            <option value="WRITE">{t('templates.write')}</option>
          </Select>
          <Select disabled={disabled} label={t('templates.inputMode')} value={bandDraft.inputMode} onChange={(event) => onChange({ inputMode: event.currentTarget.value as BindingInputMode })}>
            <option value="INPUT_ONLY">{t('templates.inputOnly')}</option>
            <option value="DERIVED_ONLY">{t('templates.derivedOnly')}</option>
            <option value="DERIVED_PLUS_ADJUSTMENT">{t('templates.derivedPlusAdjustment')}</option>
            <option value="CALCULATED">{t('templates.calculated')}</option>
          </Select>
          <Select disabled={disabled} label={t('templates.sourceType')} value={bandDraft.sourceType ?? ''} onChange={(event) => onChange({ sourceType: (event.currentTarget.value || null) as BindingSourceType })}>
            <option value="">{t('templates.allSourceTypes')}</option>
            <option value="INPUT">{t('templates.input')}</option>
            <option value="DERIVED">{t('templates.derived')}</option>
            <option value="ADJUSTMENT">{t('templates.adjustment')}</option>
            <option value="ROLLUP">{t('templates.rollup')}</option>
          </Select>
          <Select disabled={disabled} label={t('templates.entityScope')} value={bandDraft.entityScope} onChange={(event) => onChange({ entityScope: event.currentTarget.value as BindingEntityScope })}>
            <option value="SELF">{t('templates.self')}</option>
            <option value="PARENT">{t('templates.parent')}</option>
            <option value="CHILDREN">{t('templates.children')}</option>
            <option value="SUBTREE">{t('templates.subtree')}</option>
          </Select>
          <TextInput disabled={disabled} label={t('templates.periodOffset')} type="number" value={bandDraft.periodOffset} onChange={(event) => onChange({ periodOffset: Number(event.currentTarget.value) })} />
          <Select
            disabled={disabled}
            label={t('templates.periodGrain')}
            value={bandDraft.periodGrain ?? ''}
            onChange={(event) => onChange({ periodGrain: (event.currentTarget.value || null) as PeriodGrain | null })}
          >
            <option value="">{t('templates.periodGrainNull')}</option>
            <option value="DAY">{t('templates.periodGrains.DAY')}</option>
            <option value="MONTH">{t('templates.periodGrains.MONTH')}</option>
            <option value="QUARTER">{t('templates.periodGrains.QUARTER')}</option>
            <option value="YEAR">{t('templates.periodGrains.YEAR')}</option>
          </Select>
          <BandComponentPicker band={bandDraft} catalogue={catalogue} disabled={disabled} onChange={onChange} t={t} />
          <div className="template-editor__axes">
            <div className="template-editor__subheading">
              <h3>{t('templates.axes')}</h3>
              <Button disabled={disabled || bandDraft.axes.length >= 3} variant="ghost" onClick={onAddAxis}>{t('templates.addAxis')}</Button>
            </div>
            {bandDraft.axes.map((axis, index) => (
              <AxisEditor
                axis={axis}
                catalogue={catalogue}
                disabled={disabled}
                index={index}
                key={`${index}-${axis.field}`}
                onChange={(patch) => onChangeAxis(index, patch)}
                onChangeField={(field) => onChangeAxisField(index, field)}
                onRemove={() => onRemoveAxis(index)}
                t={t}
              />
            ))}
          </div>
          {bandError && <InlineError>{bandError}</InlineError>}
          <Button disabled={disabled} onClick={onSave}>{editingBandIndex === null ? t('templates.addBand') : t('templates.updateBand')}</Button>
        </div>
      )}
    </div>
  );
}

function BandComponentPicker({
  band,
  catalogue,
  disabled,
  onChange,
  t,
}: {
  band: EditableBand;
  catalogue: CatalogueResponse;
  disabled: boolean;
  onChange: (patch: Partial<EditableBand>) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const indicator = catalogue.indicators.find((item) => item.indicatorId === band.indicatorId);
  return (
    <>
      <Select disabled={disabled} label={t('templates.component')} value={band.componentKey ?? ''} onChange={(event) => onChange({ componentKey: event.currentTarget.value || null })}>
        <option value="">{t('templates.allComponents')}</option>
        {(indicator?.components ?? []).map((component) => <option key={component.componentKey} value={component.componentKey}>{t('templates.optionWithName', { code: component.componentKey, name: component.name })}</option>)}
      </Select>
      <Select disabled={disabled} label={t('templates.currency')} value={band.currencyCode ?? ''} onChange={(event) => onChange({ currencyCode: event.currentTarget.value || null })}>
        <option value="">{t('templates.allCurrencies')}</option>
        {catalogue.currencies.map((currency) => <option key={currency.code} value={currency.code}>{t('templates.optionWithName', { code: currency.code, name: currency.name })}</option>)}
      </Select>
    </>
  );
}

function AxisEditor({
  axis,
  catalogue,
  disabled,
  index,
  onChange,
  onChangeField,
  onRemove,
  t,
}: {
  axis: EditableBand['axes'][number];
  catalogue: CatalogueResponse;
  disabled: boolean;
  index: number;
  onChange: (patch: Partial<EditableBand['axes'][number]>) => void;
  onChangeField: (field: AxisField) => void;
  onRemove: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  const values = axis.values;
  return (
    <div className="template-editor__axis">
      <Select disabled={disabled} label={t('templates.axisDirection')} value={axis.direction} onChange={(event) => onChange({ direction: event.currentTarget.value as AxisDirection })}>
        <option value="ROW">{t('templates.axis.ROW')}</option>
        <option value="COLUMN">{t('templates.axis.COLUMN')}</option>
      </Select>
      <Select disabled={disabled} label={t('templates.axisField')} value={axis.field} onChange={(event) => onChangeField(event.currentTarget.value as AxisField)}>
        <option value="periodOffset">{t('templates.axis.periodOffset')}</option>
        <option value="currencyCode">{t('templates.axis.currencyCode')}</option>
        <option value="indicatorId">{t('templates.axis.indicatorId')}</option>
        <option value="dimTupleId">{t('templates.axis.dimTupleId')}</option>
      </Select>
      {axis.field === 'periodOffset' ? (
        <TextInput disabled={disabled} label={t('templates.axisValues')} value={values.join(',')} onChange={(event) => onChange({ values: event.currentTarget.value.split(',').map((value) => value.trim()) })} />
      ) : (
        <Select
          disabled={disabled}
          label={t('templates.axisValues')}
          multiple
          value={values}
          onChange={(event) => onChange({ values: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}
        >
          {axis.field === 'currencyCode' ? (
            catalogue.currencies.map((currency) => <option key={currency.code} value={currency.code}>{t('templates.optionWithName', { code: currency.code, name: currency.name })}</option>)
          ) : axis.field === 'indicatorId' ? (
            catalogue.indicators.map((indicator) => <option key={indicator.indicatorId} value={indicator.indicatorId}>{t('templates.optionWithName', { code: indicator.code, name: indicator.name })}</option>)
          ) : catalogue.dimensionTuples.map((tuple) => <option key={tuple.tupleId} value={tuple.tupleId}>{tuple.signature}</option>)}
        </Select>
      )}
      <p className="field__hint">{t('templates.axisValuesHint')}</p>
      {axis.field === 'periodOffset' && (
        <p className="field__hint" data-testid="template-axis-parsed-values">
          {t('templates.axisValuesParsed', {
            values: values.map(String).join(t('templates.axisSeparator')),
          })}
        </p>
      )}
      <Button disabled={disabled || index === 0} variant="danger-quiet" onClick={onRemove}>{t('templates.removeAxis')}</Button>
    </div>
  );
}

function ValidationIssues({ issues, workbook }: { issues: readonly TemplateIssue[]; workbook: GridProps['workbook'] }) {
  const { t } = useTranslation();
  return (
    <section className="template-editor__issues" aria-labelledby="template-issues-heading">
      <h2 id="template-issues-heading">{t('templates.publishValidationTitle')}</h2>
      <p>{t('templates.publishValidationCount', { count: issues.length })}</p>
      <ul>
        {issues.map((issue, index) => (
          <li
            data-unplaced-issue={issueIsAbsentFromWorkbook(issue, workbook) ? 'true' : 'false'}
            key={issue.issueId ?? `${issue.code}-${issue.sheetName}-${issue.cellRef}-${index}`}
          >
            <strong>{issue.sheetName && issue.cellRef
              ? t('templates.issueCell', { sheet: issue.sheetName, cell: issue.cellRef })
              : t('templates.issueGlobal')}</strong>
            <span>{t(`templates.issue${issue.severity[0]}${issue.severity.slice(1).toLowerCase()}`)}</span>
            <code>{issue.code}</code>
            {issueIsAbsentFromWorkbook(issue, workbook) && (
              <span className="template-editor__issue-unplaced">{t('templates.issueCellNotInWorkbook')}</span>
            )}
            <span>{t(issue.messageKey, issue.params)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export { authoredWorkbook, bandCandidate, cellRefFromAddress, cellRefToAddress };
