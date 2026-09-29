import { randomUUID } from 'node:crypto';

import {
  cellKey,
  isPlatformFunction,
  parseA1,
  PHASE_1_PLATFORM_FUNCTIONS,
  platformCallKey,
  resolvePlatformCalls,
  type CellAddr,
  type CellDef,
  type CellValue,
  type PlatformArg,
  type PlatformFunctionName,
  type WorkbookDef,
} from '@tide/calc-engine';
import {
  evalContextSchema,
  isSubmissionCellEditable,
  type PublishBindingBand,
  type SubmissionState,
  type TemplateIssue,
} from '@tide/shared';

import { expandBindingBands } from './bands';
import { BindingError } from './binding.errors';
import { PublishedWorkbookCache } from './file-store';
import { NUMERIC_VALUE_TYPES } from './types';
import type {
  AdjustmentMaterialisation,
  BindingDeclaration,
  BindingRecord,
  BindingRepository,
  IndicatorAggMethod,
  IndicatorComponentRecord,
  IndicatorRecord,
  MaterialiseInput,
  MaterialisedWorkbook,
  PersistedTemplateIssue,
  PlatformCallRecord,
  PlatformResolutionRequest,
  PublishInput,
  PublishWorkbookDocument,
  SubmissionOverlay,
  WorkbookFileStore,
} from './types';

type NumericValueType = 'MONEY' | 'RATIO' | 'QUANTITY' | 'COUNT';

const isNumericValueType = (valueType: BindingRecord['valueType']): valueType is NumericValueType =>
  NUMERIC_VALUE_TYPES.has(valueType);

// A number format is a claim that the cell is a number, and packages/grid
// believes it: native-instance.ts:151 stores any formatted cell through
// numericCellValue, :483 lists it in numericFormats, and :376 reverts an edit
// that fails numeric parsing. Giving a qualitative cell a format — even '@' —
// makes the browser refuse the words this round exists to allow.
const NUMBER_FORMATS: Readonly<Record<NumericValueType, string>> = {
  MONEY: '#,##0',
  RATIO: '0.00%',
  QUANTITY: '#,##0.00',
  COUNT: '#,##0',
};

const PLATFORM_FUNCTION_SET = new Set<PlatformFunctionName>(PHASE_1_PLATFORM_FUNCTIONS);
const IMPLEMENTED_AGG_METHODS: ReadonlySet<IndicatorAggMethod> = new Set([
  'SUM',
  'AVG',
  'FIRST',
  'LAST',
  'NONE',
]);

export class PublishValidationError extends Error {
  constructor(readonly issues: readonly TemplateIssue[]) {
    super('Template version contains blocking validation issues.');
    this.name = 'PublishValidationError';
  }
}

interface ParsedWorkbook {
  readonly def: WorkbookDef;
  readonly bindings: readonly BindingDeclaration[];
  readonly bands: readonly PublishBindingBand[];
}

function authoredDocument(
  parsed: ParsedWorkbook,
  bindings: readonly BindingDeclaration[],
): PublishWorkbookDocument {
  return {
    // Binding ids are database identities, not authoring data. Omitting them
    // lets a copied document publish as a new version without colliding with
    // v1's primary keys while preserving every authored semantic field.
    sheets: parsed.def.sheets,
    bindings: bindings.map(({ bindingId: _bindingId, ...binding }) => binding),
    bands: parsed.bands,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseWorkbook(value: unknown): ParsedWorkbook {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!isRecord(parsed)) {
    throw new Error('Workbook JSON must be an object.');
  }

  const candidate = isRecord(parsed.def) ? parsed.def : parsed;
  if (!Array.isArray(candidate.sheets)) {
    throw new Error('Workbook JSON must contain sheets.');
  }

  const sheets = candidate.sheets.map((sheet, sheetIndex) => {
    if (!isRecord(sheet) || typeof sheet.name !== 'string' || !Array.isArray(sheet.cells)) {
      throw new Error(`Workbook sheet at index ${sheetIndex} is invalid.`);
    }
    const cells = sheet.cells.map((cell, cellIndex) => {
      if (!isRecord(cell) || !isRecord(cell.addr)) {
        throw new Error(`Workbook cell at ${sheet.name}[${cellIndex}] is invalid.`);
      }
      const addr = cell.addr;
      if (
        addr.sheet !== sheet.name
        || typeof addr.row !== 'number'
        || !Number.isInteger(addr.row)
        || addr.row < 0
        || typeof addr.col !== 'number'
        || !Number.isInteger(addr.col)
        || addr.col < 0
      ) {
        throw new Error(`Workbook cell at ${sheet.name}[${cellIndex}] has an invalid address.`);
      }
      if ('formula' in cell && cell.formula !== undefined && typeof cell.formula !== 'string') {
        throw new Error(`Workbook cell at ${sheet.name}[${cellIndex}] has an invalid formula.`);
      }
      return cell as unknown as CellDef;
    });
    const columnWidths = isRecord(sheet.columnWidths)
      ? Object.fromEntries(Object.entries(sheet.columnWidths).flatMap(([column, width]) => (
        /^\d+$/.test(column) && typeof width === 'number' && Number.isFinite(width) && width > 0
          ? [[Number(column), width]]
          : []
      ))) as Record<number, number>
      : undefined;
    return {
      name: sheet.name,
      cells,
      ...(columnWidths === undefined ? {} : { columnWidths }),
    };
  });

  const bindings = Array.isArray(parsed.bindings)
    ? parsed.bindings as BindingDeclaration[]
    : [];
  const bands = Array.isArray(parsed.bands)
    ? parsed.bands as PublishBindingBand[]
    : [];
  return { def: { sheets }, bindings, bands };
}

function normalizedCellRef(value: string): string {
  return value.trim().toUpperCase().replace(/\$/g, '');
}

function bindingAddress(binding: Pick<BindingDeclaration, 'sheetName' | 'cellRef'>): CellAddr | undefined {
  try {
    return parseA1(`${binding.sheetName}!${normalizedCellRef(binding.cellRef)}`);
  } catch {
    return undefined;
  }
}

function bindingKey(binding: Pick<BindingDeclaration, 'sheetName' | 'cellRef'>): string | undefined {
  const addr = bindingAddress(binding);
  return addr ? cellKey(addr) : undefined;
}

function workbookCellMap(def: WorkbookDef): ReadonlyMap<string, CellDef> {
  const cells = new Map<string, CellDef>();
  for (const sheet of def.sheets) {
    for (const cell of sheet.cells) {
      cells.set(cellKey(cell.addr), cell);
    }
  }
  return cells;
}

function columnName(col: number): string {
  let value = col + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function cellRef(addr: CellAddr): string {
  return `${columnName(addr.col)}${addr.row + 1}`;
}

function issue(input: {
  readonly severity?: TemplateIssue['severity'];
  readonly code: string;
  readonly messageKey: string;
  readonly sheetName?: string | null;
  readonly cellRef?: string | null;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly tvId?: string;
}): TemplateIssue {
  return {
    issueId: null,
    tvId: input.tvId ?? null,
    severity: input.severity ?? 'ERROR',
    code: input.code,
    sheetName: input.sheetName ?? null,
    cellRef: input.cellRef ?? null,
    messageKey: input.messageKey,
    params: { ...input.params },
    detectedAt: null,
  };
}

function isFilledQualitativeValue(value: CellValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  return typeof value === 'string' ? value.trim().length > 0 : true;
}

function addObjectiveTctLinkWarnings(
  bindings: readonly BindingRecord[],
  inputs: ReadonlyMap<string, CellValue>,
  issues: TemplateIssue[],
  tvId: string,
): void {
  const rows = new Map<string, {
    readonly code?: { readonly binding: BindingRecord; readonly key: string };
    readonly tctLink?: { readonly binding: BindingRecord; readonly key: string };
  }>();
  for (const binding of bindings) {
    if (binding.indicatorCode !== 'OBJ_CODE' && binding.indicatorCode !== 'OBJ_TCT_LINK') continue;
    const address = bindingAddress(binding);
    if (!address) continue;
    const key = cellKey(address);
    const rowKey = `${address.sheet}\u0000${address.row}`;
    const current = rows.get(rowKey) ?? {};
    rows.set(rowKey, binding.indicatorCode === 'OBJ_CODE'
      ? { ...current, code: { binding, key } }
      : { ...current, tctLink: { binding, key } });
  }

  for (const row of rows.values()) {
    if (!row.code || !row.tctLink) continue;
    if (!isFilledQualitativeValue(inputs.get(row.code.key)) || isFilledQualitativeValue(inputs.get(row.tctLink.key))) {
      continue;
    }
    const address = bindingAddress(row.tctLink.binding);
    issues.push(issue({
      severity: 'WARNING',
      code: 'OBJECTIVE_TCT_LINK_MISSING',
      messageKey: 'binding.materialise.objectiveTctLinkMissing',
      sheetName: row.tctLink.binding.sheetName,
      cellRef: row.tctLink.binding.cellRef,
      params: {
        cell: `${row.tctLink.binding.sheetName}!${row.tctLink.binding.cellRef}`,
        row: address ? address.row + 1 : null,
      },
      tvId,
    }));
  }
}

function persistedIssues(
  tvId: string,
  tenantId: string,
  issues: readonly TemplateIssue[],
): readonly PersistedTemplateIssue[] {
  return issues.map((current) => ({
    ...current,
    issueId: randomUUID(),
    tvId,
    tenantId,
  }));
}

function hasErrors(issues: readonly TemplateIssue[]): boolean {
  return issues.some((current) => current.severity === 'ERROR');
}

function bindingRecord(
  declaration: BindingDeclaration,
  tvId: string,
  tenantId: string,
  indicator: IndicatorRecord,
): BindingRecord {
  return {
    ...declaration,
    bindingId: declaration.bindingId ?? randomUUID(),
    tvId,
    tenantId,
    periodOffset: declaration.periodOffset ?? 0,
    periodGrain: declaration.periodGrain ?? null,
    entityScope: declaration.entityScope ?? 'SELF',
    valueType: indicator.valueType,
    currencyCode: declaration.currencyCode ?? null,
    indicatorUnit: indicator.unit ?? null,
  };
}

function isWritableInState(binding: BindingRecord, state: SubmissionState): boolean {
  if (!isSubmissionCellEditable(state) || binding.direction !== 'WRITE') {
    return false;
  }
  return binding.inputMode === 'INPUT_ONLY'
    || (binding.inputMode === 'DERIVED_PLUS_ADJUSTMENT' && binding.sourceType === 'ADJUSTMENT');
}

function isApprovalInputBinding(binding: BindingRecord, cell: CellDef): boolean {
  return binding.direction === 'WRITE'
    && (binding.sourceType === 'INPUT' || binding.sourceType === 'ADJUSTMENT')
    && cell.formula === undefined;
}

function parseDraftValue(rawValue: string | null, valueType: string): CellValue {
  if (rawValue === null || valueType === 'EMPTY') {
    return null;
  }
  if (valueType === 'NUMBER') {
    const value = Number(rawValue);
    return Number.isFinite(value) ? value : { kind: 'error', code: '#VALUE!' };
  }
  if (valueType === 'BOOLEAN') {
    if (rawValue === 'true') return true;
    if (rawValue === 'false') return false;
    return { kind: 'error', code: '#VALUE!' };
  }
  return rawValue;
}

function factValue(value: string): CellValue {
  const number = Number(value);
  return Number.isFinite(number) ? number : { kind: 'error', code: '#NUM!' };
}

function numericOrNull(value: CellValue | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asScalar(value: unknown): PlatformArg | undefined {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : undefined;
}

export class BindingService {
  private readonly cache: PublishedWorkbookCache;

  constructor(
    private readonly repository: BindingRepository,
    private readonly fileStore: WorkbookFileStore,
    cache?: PublishedWorkbookCache,
  ) {
    this.cache = cache ?? new PublishedWorkbookCache();
  }

  async publish(input: PublishInput): Promise<void> {
    const version = await this.repository.getTemplateVersion(input.tvId);
    if (!version) {
      throw new Error(`Template version not found: ${input.tvId}`);
    }
    if (version.status !== 'DRAFT') {
      throw new Error('Only a DRAFT template version may be published.');
    }
    if (!input.publishedBy.trim()) {
      throw new Error('publishedBy is required.');
    }

    const parsed = parseWorkbook(input.workbook);
    const expandedBands = expandBindingBands(parsed.bands);
    const declarations = [
      ...(input.bindings ?? parsed.bindings),
      ...expandedBands.bindings.map((expanded) => expanded.declaration),
    ];
    const cells = workbookCellMap(parsed.def);
    const issues: TemplateIssue[] = [];
    for (const expansionIssue of expandedBands.issues) {
      issues.push(issue({
        code: expansionIssue.code,
        messageKey: expansionIssue.code === 'BINDING_BAND_ANCHOR_INVALID'
          ? 'binding.publish.bandAnchorInvalid'
          : 'binding.publish.bandAxisDuplicate',
        sheetName: expansionIssue.sheetName,
        cellRef: expansionIssue.cellRef,
        params: expansionIssue.params,
        tvId: input.tvId,
      }));
    }
    for (const collision of expandedBands.collisions) {
      issues.push(issue({
        code: 'BINDING_BAND_OVERLAP',
        messageKey: 'binding.publish.bandOverlap',
        sheetName: collision.sheetName,
        cellRef: collision.cellRef,
        params: {
          cell: `${collision.sheetName}!${collision.cellRef}`,
          firstBand: `band[${collision.firstBandIndex}]`,
          secondBand: `band[${collision.secondBandIndex}]`,
        },
        tvId: input.tvId,
      }));
    }
    const indicators = await this.repository.getIndicators(
      version.tenantId,
      [...new Set(declarations.map((binding) => binding.indicatorId))],
    );
    const indicatorById = new Map(indicators.map((indicator) => [indicator.indicatorId, indicator]));
    const validBindings: BindingRecord[] = [];
    const seenAddresses = new Set<string>();
    const componentsByIndicator = new Map<string, Set<string>>();
    const declaredComponentLocations = new Map<string, { readonly sheetName: string; readonly cellRef: string }>();

    for (const declaration of declarations) {
      const address = bindingAddress(declaration);
      const addressKey = bindingKey(declaration);
      const indicator = indicatorById.get(declaration.indicatorId);
      const location = address
        ? { sheetName: address.sheet, cellRef: cellRef(address) }
        : { sheetName: declaration.sheetName, cellRef: declaration.cellRef };

      if (!address || !addressKey) {
        issues.push(issue({
          code: 'BINDING_ADDRESS_INVALID',
          messageKey: 'binding.publish.bindingAddressInvalid',
          ...location,
          params: { sheetName: declaration.sheetName, cellRef: declaration.cellRef },
          tvId: input.tvId,
        }));
        continue;
      }
      if (!cells.has(addressKey)) {
        issues.push(issue({
          code: 'BINDING_CELL_MISSING',
          messageKey: 'binding.publish.bindingCellMissing',
          ...location,
          params: { sheetName: address.sheet, cellRef: cellRef(address) },
          tvId: input.tvId,
        }));
      }
      if (seenAddresses.has(addressKey)) {
        issues.push(issue({
          code: 'BINDING_ADDRESS_DUPLICATE',
          messageKey: 'binding.publish.bindingAddressDuplicate',
          ...location,
          params: { sheetName: address.sheet, cellRef: cellRef(address) },
          tvId: input.tvId,
        }));
      }
      seenAddresses.add(addressKey);

      if (!indicator) {
        issues.push(issue({
          code: 'BINDING_INDICATOR_MISSING',
          messageKey: 'binding.publish.indicatorMissing',
          ...location,
          params: { indicatorId: declaration.indicatorId },
          tvId: input.tvId,
        }));
        continue;
      }

      if (declaration.componentKey !== null && declaration.componentKey.trim().length === 0) {
        issues.push(issue({
          code: 'BINDING_COMPONENT_KEY_INVALID',
          messageKey: 'binding.publish.componentKeyInvalid',
          ...location,
          params: { indicatorId: indicator.indicatorId },
          tvId: input.tvId,
        }));
      }
      if (declaration.componentKey !== null && declaration.componentKey.trim().length > 0) {
        const componentLocationKey = `${indicator.indicatorId}\u0000${declaration.componentKey}`;
        declaredComponentLocations.set(componentLocationKey, location);
      }

      if (!IMPLEMENTED_AGG_METHODS.has(indicator.aggMethod)) {
        issues.push(issue({
          code: 'BINDING_AGG_METHOD_UNSUPPORTED',
          messageKey: 'binding.publish.aggMethodUnsupported',
          ...location,
          params: { aggMethod: indicator.aggMethod, indicatorId: indicator.indicatorId },
          tvId: input.tvId,
        }));
      }

      if (declaration.direction === 'WRITE' && indicator.parentId !== null) {
        issues.push(issue({
          code: 'BINDING_WRITE_SYSTEM_INDICATOR',
          messageKey: 'binding.publish.writeSystemIndicator',
          ...location,
          params: { indicatorId: indicator.indicatorId },
          tvId: input.tvId,
        }));
      }
      if (declaration.direction === 'WRITE' && indicator.inputMode === 'DERIVED_ONLY') {
        issues.push(issue({
          code: 'BINDING_WRITE_DERIVED_ONLY',
          messageKey: 'binding.publish.writeDerivedOnly',
          ...location,
          params: { indicatorId: indicator.indicatorId },
          tvId: input.tvId,
        }));
      }
      if (
        declaration.sourceType === null
        ? declaration.componentKey !== null
        : declaration.componentKey === null
      ) {
        issues.push(issue({
          code: 'BINDING_COMPONENT_PAIR_INVALID',
          messageKey: 'binding.publish.componentPairInvalid',
          ...location,
          params: { indicatorId: indicator.indicatorId },
          tvId: input.tvId,
        }));
      }
      const declaredPeriodOffset = declaration.periodOffset ?? 0;
      const declaredEntityScope = declaration.entityScope ?? 'SELF';
      if (
        declaration.componentKey !== null
        && (declaredPeriodOffset < 0 || declaredEntityScope !== 'SELF')
      ) {
        issues.push(issue({
          code: 'BINDING_FACT_OWNER_COORDINATE_INVALID',
          messageKey: 'binding.publish.factOwnerCoordinateInvalid',
          ...location,
          params: {
            componentKey: declaration.componentKey,
            periodOffset: declaredPeriodOffset,
            entityScope: declaredEntityScope,
          },
          tvId: input.tvId,
        }));
      }
      // A qualitative indicator holds a sentence. entity_scope other than SELF
      // means rolling it up — summing sentences. A CHECK cannot express this
      // because it is cross-table, so it is refused here at publish.
      if (!NUMERIC_VALUE_TYPES.has(indicator.valueType) && declaredEntityScope !== 'SELF') {
        issues.push(issue({
          code: 'BINDING_QUALITATIVE_SCOPE_INVALID',
          messageKey: 'binding.publish.qualitativeScopeInvalid',
          ...location,
          params: { indicatorId: indicator.indicatorId, entityScope: declaredEntityScope },
          tvId: input.tvId,
        }));
      }
      if (declaration.direction === 'WRITE' && declaration.sourceType !== 'INPUT' && declaration.sourceType !== 'ADJUSTMENT') {
        issues.push(issue({
          code: 'BINDING_WRITE_SOURCE_INVALID',
          messageKey: 'binding.publish.writeSourceInvalid',
          ...location,
          params: { sourceType: declaration.sourceType },
          tvId: input.tvId,
        }));
      }
      if (declaration.inputMode !== indicator.inputMode) {
        issues.push(issue({
          severity: 'WARNING',
          code: 'BINDING_INPUT_MODE_MISMATCH',
          messageKey: 'binding.publish.inputModeMismatch',
          ...location,
          params: { declared: declaration.inputMode, actual: indicator.inputMode },
          tvId: input.tvId,
        }));
      }
      const cell = cells.get(addressKey);
      if (cell?.formula !== undefined && declaration.direction === 'WRITE') {
        issues.push(issue({
          code: 'BINDING_WRITE_FORMULA_CELL',
          messageKey: 'binding.publish.writeFormulaCell',
          ...location,
          params: { indicatorId: indicator.indicatorId },
          tvId: input.tvId,
        }));
      }

      if (declaration.sourceType !== null) {
        const components = componentsByIndicator.get(indicator.indicatorId) ?? new Set<string>();
        components.add(declaration.sourceType);
        componentsByIndicator.set(indicator.indicatorId, components);
      }
      validBindings.push(bindingRecord(declaration, input.tvId, version.tenantId, indicator));
    }

    for (const indicator of indicators) {
      if (indicator.inputMode !== 'DERIVED_PLUS_ADJUSTMENT') {
        continue;
      }
      const components = componentsByIndicator.get(indicator.indicatorId) ?? new Set<string>();
      for (const required of ['INPUT', 'ADJUSTMENT'] as const) {
        if (!components.has(required)) {
          issues.push(issue({
            code: 'BINDING_COMPONENT_MISSING',
            messageKey: 'binding.publish.componentMissing',
            params: { indicatorId: indicator.indicatorId, missingComponent: required },
            tvId: input.tvId,
          }));
        }
      }
    }

    const registeredComponents = await this.repository.getIndicatorComponents(
      version.tenantId,
      indicators.map((indicator) => indicator.indicatorId),
    );
    const registeredByIndicator = new Map<string, Set<string>>();
    for (const component of registeredComponents) {
      const keys = registeredByIndicator.get(component.indicatorId) ?? new Set<string>();
      keys.add(component.componentKey);
      registeredByIndicator.set(component.indicatorId, keys);
    }
    const componentsToRegister: IndicatorComponentRecord[] = [];
    for (const [componentLocationKey, location] of declaredComponentLocations) {
      const separator = componentLocationKey.indexOf('\u0000');
      const indicatorId = componentLocationKey.slice(0, separator);
      const componentKey = componentLocationKey.slice(separator + 1);
      const registered = registeredByIndicator.get(indicatorId);
      if (!registered || registered.size === 0) {
        componentsToRegister.push({
          tenantId: version.tenantId,
          indicatorId,
          componentKey,
          name: componentKey,
        });
        continue;
      }
      if (!registered.has(componentKey)) {
        issues.push(issue({
          code: 'BINDING_COMPONENT_UNREGISTERED',
          messageKey: 'binding.publish.componentUnregistered',
          ...location,
          params: {
            indicatorId,
            componentKey,
            registeredComponents: [...registered].sort(),
          },
          tvId: input.tvId,
        }));
      }
    }

    const platform = resolvePlatformCalls(parsed.def);
    for (const violation of platform.violations) {
      issues.push(issue({
        code: 'D40_PLATFORM_ARGUMENT',
        messageKey: violation.kind === 'NON_STATIC_ARGUMENT'
          ? 'binding.publish.platformArgumentFormulaReference'
          : 'binding.publish.platformArgumentUnresolvable',
        sheetName: violation.at.sheet,
        cellRef: cellRef(violation.at),
        params: {
          functionName: violation.fn,
          argumentIndex: violation.argIndex,
          reference: violation.ref,
          cell: `${violation.at.sheet}!${cellRef(violation.at)}`,
        },
        tvId: input.tvId,
      }));
    }

    const calls = platform.resolved.map((resolved) => ({
      callId: randomUUID(),
      tvId: input.tvId,
      tenantId: version.tenantId,
      sheetName: resolved.at.sheet,
      cellRef: cellRef(resolved.at),
      fnName: resolved.fn,
      args: resolved.args,
      callKey: resolved.callKey,
    } satisfies PlatformCallRecord));

    for (const call of calls) {
      if (!PLATFORM_FUNCTION_SET.has(call.fnName as PlatformFunctionName)) {
        issues.push(issue({
          code: 'PLATFORM_FUNCTION_UNSUPPORTED',
          messageKey: 'binding.publish.platformFunctionUnsupported',
          sheetName: call.sheetName,
          cellRef: call.cellRef,
          params: { functionName: call.fnName },
          tvId: input.tvId,
        }));
      }
    }

    const callsByCell = new Map<string, PlatformCallRecord[]>();
    for (const call of calls) {
      const key = `${call.sheetName}!${normalizedCellRef(call.cellRef)}`;
      const group = callsByCell.get(key) ?? [];
      group.push(call);
      callsByCell.set(key, group);
    }
    for (const [location, group] of callsByCell) {
      if (group.length > 1) {
        issues.push(issue({
          code: 'PLATFORM_CALLS_SHARE_CELL',
          messageKey: 'binding.publish.multiplePlatformCallsInCell',
          params: { cell: location, count: group.length },
          tvId: input.tvId,
        }));
      }
    }

    if (hasErrors(issues)) {
      const persisted = persistedIssues(input.tvId, version.tenantId, issues);
      await this.repository.withTransaction(async (transaction) => {
        await transaction.clearPublishedRows(input.tvId, version.tenantId);
        await transaction.insertIssues(persisted);
      });
      throw new PublishValidationError(issues);
    }

    const authored = authoredDocument(parsed, input.bindings ?? parsed.bindings);
    const workbookFileId = input.workbookFileId ?? await this.fileStore.writeJson(parsed.def);
    const authoredDocumentFileId = await this.fileStore.writeJson(
      authored,
      input.authoredDocumentFileId,
    );
    const publishedAt = input.publishedAt ?? new Date();
    const persisted = persistedIssues(input.tvId, version.tenantId, issues);

    await this.repository.withTransaction(async (transaction) => {
      if (input.workflowRouteSourceTvId !== undefined) {
        if (!transaction.copyWorkflowRoute) {
          throw new Error('The binding repository cannot copy a workflow route.');
        }
        await transaction.copyWorkflowRoute({
          sourceTvId: input.workflowRouteSourceTvId,
          targetTvId: input.tvId,
          tenantId: version.tenantId,
        });
      } else {
        if (!transaction.copyNearestPredecessorWorkflowRoute) {
          throw new Error('The binding repository cannot copy a predecessor workflow route.');
        }
        await transaction.copyNearestPredecessorWorkflowRoute({
          targetTvId: input.tvId,
          tenantId: version.tenantId,
        });
      }
      if (input.issuanceScope !== undefined) {
        if (!transaction.insertIssuanceScope) {
          throw new Error('The binding repository cannot persist an issuance scope.');
        }
        await transaction.insertIssuanceScope({
          tvId: input.tvId,
          tenantId: version.tenantId,
          entityId: input.issuanceScope.entityId,
          periodId: input.issuanceScope.periodId,
        });
      }
      await transaction.clearPublishedRows(input.tvId, version.tenantId);
      await transaction.insertIndicatorComponents(componentsToRegister);
      await transaction.insertBindings(validBindings);
      await transaction.insertPlatformCalls(calls);
      await transaction.insertIssues(persisted);
      await transaction.publishTemplateVersion({
        tvId: input.tvId,
        tenantId: version.tenantId,
        workbookFileId,
        authoredDocumentFileId,
        publishedBy: input.publishedBy,
        publishedAt,
      });
      await transaction.insertAuditLog({
        at: publishedAt,
        actor: input.publishedBy,
        action: 'TEMPLATE_PUBLISHED',
        objectType: 'template_version',
        objectId: input.tvId,
        payload: { workbookFileId, authoredDocumentFileId },
      });
    });
  }

  async materialise(input: MaterialiseInput): Promise<MaterialisedWorkbook> {
    if (!(input.watermark instanceof Date) || !Number.isFinite(input.watermark.getTime())) {
      throw new Error('materialise requires a valid watermark Date.');
    }
    const evalContext = evalContextSchema.parse(input.evalContext);
    const version = await this.repository.getTemplateVersion(input.tvId);
    if (!version) {
      throw new BindingError(
        'TEMPLATE_VERSION_NOT_FOUND',
        `Template version not found: ${input.tvId}`,
        { tvId: input.tvId },
      );
    }
    if ((version.status !== 'PUBLISHED' && version.status !== 'RETIRED') || !version.workbookFileId) {
      throw new BindingError(
        'TEMPLATE_NOT_PUBLISHED',
        'materialise requires a PUBLISHED or RETIRED template version with a workbook file.',
        { tvId: input.tvId, status: version.status },
      );
    }

    const cached = this.cache.get(version.workbookFileId);
    const def = cached ?? parseWorkbook(await this.fileStore.readJson(version.workbookFileId)).def;
    if (!cached) {
      this.cache.set(version.workbookFileId, def);
    }

    const bindings = await this.repository.getBindings(input.tvId, version.tenantId);
    const calls = await this.repository.getPlatformCalls(input.tvId, version.tenantId);

    // A MEMBER cell offers its dimension's catalogue as a grid dropdown (M1c).
    // Resolve the dimensions of the MEMBER bindings once, then one batched
    // listDimensionMembers — never a query per cell, and a hundred-row register
    // holds a hundred MEMBER cells of the same indicator.
    const memberIndicatorIds = [...new Set(
      bindings.filter((binding) => binding.valueType === 'MEMBER').map((binding) => binding.indicatorId),
    )];
    const dimensionByMemberIndicator = new Map(
      (memberIndicatorIds.length === 0
        ? []
        : await this.repository.getIndicators(version.tenantId, memberIndicatorIds))
        .map((indicator) => [indicator.indicatorId, indicator.dimensionId] as const),
    );
    const memberDimensionIds = [...new Set(
      [...dimensionByMemberIndicator.values()].filter((id): id is string => id !== null),
    )];
    const codesByDimension = new Map<string, string[]>();
    for (const member of memberDimensionIds.length === 0
      ? []
      : await this.repository.listDimensionMembers(version.tenantId, memberDimensionIds)) {
      const codes = codesByDimension.get(member.dimensionId) ?? [];
      codes.push(member.code);
      codesByDimension.set(member.dimensionId, codes);
    }
    const vocabularyByIndicator = new Map<string, readonly string[]>();
    for (const [indicatorId, dimensionId] of dimensionByMemberIndicator) {
      const codes = dimensionId === null ? undefined : codesByDimension.get(dimensionId);
      if (codes !== undefined) vocabularyByIndicator.set(indicatorId, codes);
    }

    const resolution = await this.repository.resolveBindings({
      tenantId: version.tenantId,
      entityId: input.entityId,
      periodId: input.periodId,
      bindings,
      scenarioId: input.scenarioId,
      watermark: input.watermark,
      consolidatedSubmissionId: input.consolidatedSubmissionId,
    });
    const facts = resolution.facts;
    const overlay = input.submissionOverlay ?? await this.repository.getSubmissionOverlay({
      tvId: input.tvId,
      tenantId: version.tenantId,
      entityId: input.entityId,
      periodId: input.periodId,
      scenarioId: input.scenarioId,
    });

    const issues: TemplateIssue[] = [];
    const bindingById = new Map(bindings.map((binding) => [binding.bindingId, binding]));
    const periodByBinding = new Map<string, { readonly periodId: string; readonly fiscalYear: number }>();
    for (const period of resolution.periods) {
      const binding = bindingById.get(period.bindingId);
      if (period.periodId === null || period.fiscalYear === null) {
        const address = binding ? bindingAddress(binding) : undefined;
        issues.push(issue({
          code: 'PERIOD_OFFSET_OUT_OF_RANGE',
          messageKey: 'binding.materialise.periodOffsetOutOfRange',
          sheetName: address?.sheet ?? binding?.sheetName ?? null,
          cellRef: address ? cellRef(address) : binding?.cellRef ?? null,
          params: {
            periodOffset: binding?.periodOffset ?? null,
            requestedPeriodId: input.periodId,
          },
          tvId: input.tvId,
        }));
        continue;
      }
      periodByBinding.set(period.bindingId, {
        periodId: period.periodId,
        fiscalYear: period.fiscalYear,
      });
    }
    const cells = workbookCellMap(def);
    const bindingByCell = new Map<string, BindingRecord>();
    for (const binding of bindings) {
      const key = bindingKey(binding);
      if (!key) {
        issues.push(issue({
          code: 'BINDING_ADDRESS_INVALID',
          messageKey: 'binding.materialise.bindingAddressInvalid',
          sheetName: binding.sheetName,
          cellRef: binding.cellRef,
          params: { sheetName: binding.sheetName, cellRef: binding.cellRef },
          tvId: input.tvId,
        }));
        continue;
      }
      if (!cells.has(key)) {
        issues.push(issue({
          code: 'BINDING_CELL_MISSING',
          messageKey: 'binding.materialise.bindingCellMissing',
          sheetName: binding.sheetName,
          cellRef: binding.cellRef,
          params: { sheetName: binding.sheetName, cellRef: binding.cellRef },
          tvId: input.tvId,
        }));
        continue;
      }
      bindingByCell.set(key, binding);
    }

    const factRows = new Map<string, typeof facts[number]>();
    const factCurrencies = new Map<string, Set<string>>();
    for (const row of facts) {
      const currencies = factCurrencies.get(row.bindingId) ?? new Set<string>();
      currencies.add(row.currencyCode);
      factCurrencies.set(row.bindingId, currencies);
      factRows.set(`${row.bindingId}\u0000${row.currencyCode}`, row);
    }
    const inputs = new Map<string, CellValue>();
    const currencyByCell = new Map<string, string>();
    const reasonByCell = new Map<string, { reason: string; valueNum: string }>();
    for (const binding of bindings) {
      const key = bindingKey(binding);
      if (!key || !bindingByCell.has(key)) continue;
      const currencies = factCurrencies.get(binding.bindingId) ?? new Set<string>();
      const address = bindingAddress(binding);
      if (!address) continue;
      if (currencies.size > 1) {
        inputs.set(cellKey(address), { kind: 'error', code: '#N/A' });
        issues.push(issue({
          code: 'FACT_MULTIPLE_CURRENCIES',
          messageKey: 'binding.materialise.multipleCurrencies',
          sheetName: address.sheet,
          cellRef: cellRef(address),
          params: { currencies: [...currencies].sort() },
          tvId: input.tvId,
        }));
        continue;
      }
      const currency = [...currencies][0];
      const row = currency ? factRows.get(`${binding.bindingId}\u0000${currency}`) : undefined;
      if (row?.errorCode === 'AGG_METHOD_UNSUPPORTED') {
        inputs.set(cellKey(address), { kind: 'error', code: '#N/A' });
        issues.push(issue({
          severity: 'ERROR',
          code: 'AGG_METHOD_UNSUPPORTED',
          messageKey: 'binding.materialise.aggMethodUnsupported',
          sheetName: address.sheet,
          cellRef: cellRef(address),
          params: { aggMethod: row.errorDetail ?? 'unknown' },
          tvId: input.tvId,
        }));
        continue;
      }
      if (row?.errorCode) {
        inputs.set(cellKey(address), { kind: 'error', code: row.errorCode });
        issues.push(issue({
          severity: 'WARNING',
          code: 'FACT_COARSER_THAN_REQUEST',
          messageKey: 'binding.materialise.factCoarserThanRequest',
          sheetName: address.sheet,
          cellRef: cellRef(address),
          params: { requestedPeriodId: input.periodId },
          tvId: input.tvId,
        }));
        continue;
      }
      inputs.set(cellKey(address), row ? factValue(row.valueNum) : null);
      if (currency) {
        currencyByCell.set(cellKey(address), currency);
      }
      if (row?.reason) {
        reasonByCell.set(cellKey(address), { reason: row.reason, valueNum: row.valueNum });
      }
    }
    const resolvedInputs = new Map(inputs);

    const editable = new Set<string>();
    const approvalInputs = new Set<string>();
    const materialisedSheets = def.sheets.map((sheet) => ({
      name: sheet.name,
      cells: sheet.cells.map((cell) => {
        const binding = bindingByCell.get(cellKey(cell.addr));
        const approvalInput = Boolean(binding && isApprovalInputBinding(binding, cell));
        if (approvalInput) approvalInputs.add(cellKey(cell.addr));
        const editableNow = Boolean(binding && isWritableInState(binding, overlay.state) && cell.formula === undefined);
        if (editableNow) editable.add(cellKey(cell.addr));
        return {
          ...cell,
          locked: !editableNow,
          ...(binding && cell.numberFormat === undefined && isNumericValueType(binding.valueType)
            ? { numberFormat: NUMBER_FORMATS[binding.valueType] }
            : {}),
          ...(binding && vocabularyByIndicator.has(binding.indicatorId)
            ? { vocabulary: vocabularyByIndicator.get(binding.indicatorId) }
            : {}),
        };
      }),
    }));

    const draftByCell = new Map<string, SubmissionOverlay['cells'][number]>();
    for (const draft of overlay.cells) {
      const address = bindingAddress(draft);
      if (!address || !approvalInputs.has(cellKey(address))) continue;
      const key = cellKey(address);
      draftByCell.set(key, draft);
      inputs.set(key, parseDraftValue(draft.rawValue, draft.valueType));
    }

    addObjectiveTctLinkWarnings(bindings, inputs, issues, input.tvId);

    const adjustments = bindings
      .filter((binding) => binding.direction === 'WRITE' && binding.sourceType === 'ADJUSTMENT')
      .flatMap((binding): AdjustmentMaterialisation[] => {
        const address = bindingAddress(binding);
        if (!address) return [];
        const key = cellKey(address);
        const row = factRows.get(`${binding.bindingId}\u0000${[...(factCurrencies.get(binding.bindingId) ?? [])][0] ?? ''}`);
        const draft = draftByCell.get(key);
        return [{
          bindingId: binding.bindingId,
          sheetName: address.sheet,
          cellRef: cellRef(address),
          originalValue: numericOrNull(resolvedInputs.get(key)),
          draftValue: draft ? numericOrNull(inputs.get(key)) : numericOrNull(resolvedInputs.get(key)),
          draftReason: draft?.reason?.trim() || null,
          priorFactReason: reasonByCell.get(key)?.reason ?? null,
          hasPriorFact: row !== undefined,
        }];
      });

    const platformData = new Map<string, CellValue>();
    const requestsByFamily = new Map<PlatformFunctionName, PlatformResolutionRequest[]>();
    for (const call of calls) {
      if (!isPlatformFunction(call.fnName)) {
        issues.push(issue({
          code: 'PLATFORM_FUNCTION_UNKNOWN',
          messageKey: 'binding.materialise.platformFunctionUnknown',
          sheetName: call.sheetName,
          cellRef: call.cellRef,
          params: { functionName: call.fnName },
          tvId: input.tvId,
        }));
        continue;
      }
      const args: PlatformArg[] = [];
      let validArgs = true;
      for (const value of call.args) {
        const scalar = asScalar(value);
        if (scalar === undefined) {
          validArgs = false;
          break;
        }
        args.push(scalar);
      }
      if (!validArgs) {
        issues.push(issue({
          code: 'PLATFORM_ARGUMENT_INVALID',
          messageKey: 'binding.materialise.platformArgumentInvalid',
          sheetName: call.sheetName,
          cellRef: call.cellRef,
          params: { callKey: call.callKey },
          tvId: input.tvId,
        }));
        continue;
      }
      const family = call.fnName as PlatformFunctionName;
      const request: PlatformResolutionRequest = {
        call,
        args,
        binding: bindingByCell.get(`${call.sheetName}!${normalizedCellRef(call.cellRef)}`),
      };
      if (family === 'TODAY') {
        platformData.set(platformCallKey({ fn: family, args }), evalContext.today);
      } else {
        const familyRequests = requestsByFamily.get(family) ?? [];
        familyRequests.push(request);
        requestsByFamily.set(family, familyRequests);
      }
    }

    for (const [family, requests] of requestsByFamily) {
      const resolved = await this.repository.resolvePlatformFamily(family, requests, {
        ...input,
        evalContext,
        tenantId: version.tenantId,
      });
      for (const result of resolved) {
        platformData.set(result.callKey, result.value);
      }
    }

    for (const [family, requests] of requestsByFamily) {
      for (const request of requests) {
        const key = platformCallKey({ fn: family, args: request.args });
        if (!platformData.has(key)) {
          issues.push(issue({
            code: 'PLATFORM_VALUE_MISSING',
            messageKey: 'binding.materialise.platformValueMissing',
            sheetName: request.call.sheetName,
            cellRef: request.call.cellRef,
            params: { functionName: family, callKey: key },
            tvId: input.tvId,
          }));
        } else {
          const value = platformData.get(key);
          if (value && typeof value === 'object' && 'kind' in value) {
            issues.push(issue({
              severity: 'WARNING',
              code: 'PLATFORM_VALUE_ERROR',
              messageKey: 'binding.materialise.platformValueError',
              sheetName: request.call.sheetName,
              cellRef: request.call.cellRef,
              params: { functionName: family, code: value.code },
              tvId: input.tvId,
            }));
          }
        }
      }
    }

    return {
      def: { sheets: materialisedSheets },
      bindings,
      // getBindings already joins indicator; keep the code on the materialised
      // result without adding another database round trip to submit.
      indicatorCodeById: new Map(
        bindings.flatMap((binding) => binding.indicatorCode
          ? [[binding.indicatorId, binding.indicatorCode] as const]
          : []),
      ),
      inputs,
      platformData,
      editable: [...editable].map((key) => {
        const cell = [...cells.values()].find((candidate) => cellKey(candidate.addr) === key);
        if (!cell) throw new Error(`Editable cell disappeared: ${key}`);
        return cell.addr;
      }),
      issues,
      currencyByCell,
      periodByBinding,
      reasonByCell,
      adjustments,
    };
  }
}
