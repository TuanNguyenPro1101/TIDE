import { describe, expect, it } from 'vitest';
import type {
  CellAddr,
  CellDef,
  CellValue,
  WorkbookDef,
} from '@tide/calc-engine';
import { platformCallKey } from '@tide/calc-engine';
import type { EvalContext } from '@tide/shared';

import { InMemoryWorkbookFileStore, PublishedWorkbookCache } from '../src/binding/file-store';
import { BindingService, PublishValidationError } from '../src/binding/binding.service';
import type {
  BindingDeclaration,
  BindingRecord,
  BindingRepository,
  FactBindingValue,
  IndicatorRecord,
  MaterialiseInput,
  PersistedTemplateIssue,
  PlatformCallRecord,
  PlatformResolution,
  PlatformResolutionRequest,
  SubmissionOverlay,
  TemplateVersionRecord,
} from '../src/binding/types';

const IDS = {
  tenant: '00000000-0000-4000-8000-000000000001',
  template: '00000000-0000-4000-8000-000000000012',
  tv: '00000000-0000-4000-8000-000000000002',
  entity: '00000000-0000-4000-8000-000000000003',
  period: '00000000-0000-4000-8000-000000000004',
  scenario: '00000000-0000-4000-8000-000000000005',
  tuple: '00000000-0000-4000-8000-000000000006',
  indicator: '00000000-0000-4000-8000-000000000007',
  childIndicator: '00000000-0000-4000-8000-000000000008',
  readBinding: '00000000-0000-4000-8000-000000000009',
  adjustmentBinding: '00000000-0000-4000-8000-000000000010',
  weightedIndicator: '00000000-0000-4000-8000-000000000011',
  textIndicator: '00000000-0000-4000-8000-000000000013',
  memberIndicator: '00000000-0000-4000-8000-000000000014',
  memberDimension: '00000000-0000-4000-8000-000000000015',
  // A second MEMBER indicator on a second dimension. The register form has four
  // member columns over more than one dimension, so a fixture with one
  // dimension cannot tell a correct lookup from one that hands every MEMBER
  // indicator the first dimension's codes.
  memberIndicatorB: '00000000-0000-4000-8000-000000000016',
  memberDimensionB: '00000000-0000-4000-8000-000000000017',
  // Distinct from IDS.tuple, so a publish that quietly used the band's own
  // tuple instead of the axis values is visible.
  tupleRowA: '00000000-0000-4000-8000-000000000021',
  tupleRowB: '00000000-0000-4000-8000-000000000022',
} as const;

const evalContext: EvalContext = { today: '2026-01-31' };

function address(sheet: string, row: number, col: number): CellAddr {
  return { sheet, row, col };
}

function workbook(
  formula?: { readonly at: CellAddr; readonly value: string },
  authoredNumberFormat?: string,
): WorkbookDef {
  const cells: CellDef[] = [
    {
      addr: address('S1', 9, 1),
      value: null,
      ...(authoredNumberFormat === undefined ? {} : { numberFormat: authoredNumberFormat }),
    },
    { addr: address('S1', 10, 1), value: null },
  ];
  if (formula) {
    cells.push({ addr: formula.at, formula: formula.value });
  }
  return { sheets: [{ name: 'S1', cells }] };
}

function d40Workbook(): WorkbookDef {
  return {
    sheets: [{
      name: 'S1',
      cells: [
        { addr: address('S1', 0, 0), formula: '1+1' },
        { addr: address('S1', 0, 1), formula: 'PRIOR(A1,1)' },
      ],
    }],
  };
}

const declarations: readonly BindingDeclaration[] = [
  {
    sheetName: 'S1',
    cellRef: 'B10',
    direction: 'READ',
    indicatorId: IDS.indicator,
    dimTupleId: IDS.tuple,
    inputMode: 'DERIVED_PLUS_ADJUSTMENT',
    sourceType: 'INPUT',
    componentKey: 'opening',
  },
  {
    sheetName: 'S1',
    cellRef: 'B11',
    direction: 'WRITE',
    indicatorId: IDS.indicator,
    dimTupleId: IDS.tuple,
    inputMode: 'DERIVED_PLUS_ADJUSTMENT',
    sourceType: 'ADJUSTMENT',
    componentKey: 'adjustment',
  },
];

const indicators: readonly IndicatorRecord[] = [
  {
    indicatorId: IDS.indicator,
    code: 'INDICATOR_A',
    parentId: null,
    aggMethod: 'FIRST',
    inputMode: 'DERIVED_PLUS_ADJUSTMENT',
    valueType: 'MONEY',
    dimensionId: null,
  },
  {
    indicatorId: IDS.childIndicator,
    code: 'INDICATOR_B',
    parentId: IDS.indicator,
    aggMethod: 'SUM',
    inputMode: 'DERIVED_ONLY',
    valueType: 'RATIO',
    dimensionId: null,
  },
  {
    indicatorId: IDS.weightedIndicator,
    code: 'INDICATOR_C',
    parentId: null,
    aggMethod: 'WEIGHTED',
    inputMode: 'INPUT_ONLY',
    valueType: 'MONEY',
    unit: 'VND',
    dimensionId: null,
  },
  {
    indicatorId: IDS.textIndicator,
    code: 'INDICATOR_TEXT',
    parentId: null,
    aggMethod: 'NONE',
    inputMode: 'INPUT_ONLY',
    valueType: 'TEXT',
    dimensionId: null,
  },
  {
    indicatorId: IDS.memberIndicator,
    code: 'INDICATOR_MEMBER',
    parentId: null,
    aggMethod: 'NONE',
    inputMode: 'INPUT_ONLY',
    valueType: 'MEMBER',
    dimensionId: IDS.memberDimension,
  },
  {
    indicatorId: IDS.memberIndicatorB,
    code: 'INDICATOR_MEMBER_B',
    parentId: null,
    aggMethod: 'NONE',
    inputMode: 'INPUT_ONLY',
    valueType: 'MEMBER',
    dimensionId: IDS.memberDimensionB,
  },
];

class CountingRepository implements BindingRepository {
  version: TemplateVersionRecord = {
    tvId: IDS.tv,
    templateId: IDS.template,
    tenantId: IDS.tenant,
    versionNo: 1,
    status: 'PUBLISHED',
    workbookFileId: 'published-s1',
    authoredDocumentFileId: 'authored-s1',
  };

  bindings: readonly BindingRecord[] = declarations.map((declaration, index) => ({
    ...declaration,
    bindingId: index === 0 ? IDS.readBinding : IDS.adjustmentBinding,
    tvId: IDS.tv,
    tenantId: IDS.tenant,
    periodOffset: 0,
    periodGrain: null,
    entityScope: 'SELF',
    valueType: 'MONEY',
  }));

  calls: readonly PlatformCallRecord[] = [];
  overlay: SubmissionOverlay = { state: 'DRAFT', cells: [] };
  issues: readonly PersistedTemplateIssue[] = [];
  publishedCalls: readonly PlatformCallRecord[] = [];
  publishedBindings: readonly BindingRecord[] = [];
  platformResults: readonly PlatformResolution[] = [];
  predecessorRouteCopies: Array<{ readonly targetTvId: string; readonly tenantId: string }> = [];
  multiCurrency = false;
  unsupportedAggMethod: string | null = null;
  correctionAt = new Date('2026-01-15T00:00:00.000Z');
  queryCounts = {
    templateVersion: 0,
    bindings: 0,
    platformCalls: 0,
    facts: 0,
    submissionOverlay: 0,
    platformFamilies: 0,
    dimensionMembers: 0,
  };

  /**
   * Codes per dimension, in the order the catalogue would return them. Keyed by
   * dimension on purpose: a double that answers the same codes for every
   * dimension cannot tell a correct per-dimension lookup from one that hands
   * every MEMBER indicator the first dimension's list.
   */
  dimensionCatalogue: ReadonlyMap<string, readonly string[]> = new Map();

  async withTransaction<T>(callback: (repository: BindingRepository) => Promise<T>): Promise<T> {
    return callback(this);
  }

  async getTemplateVersion(): Promise<TemplateVersionRecord | undefined> {
    this.queryCounts.templateVersion += 1;
    return this.version;
  }

  async createTemplateVersion(): Promise<import('../src/binding/types').CreateTemplateVersionResult> {
    return { kind: 'TEMPLATE_NOT_FOUND' };
  }

  async getIndicators(_tenantId: string, indicatorIds: readonly string[]): Promise<readonly IndicatorRecord[]> {
    return indicators.filter((indicator) => indicatorIds.includes(indicator.indicatorId));
  }

  async getIndicatorComponents(): Promise<readonly []> { return []; }

  async findKnownMemberValues(): Promise<readonly []> { return []; }

  async listDimensionMembers(
    _tenantId: string,
    dimensionIds: readonly string[],
  ): Promise<readonly { dimensionId: string; code: string }[]> {
    this.queryCounts.dimensionMembers += 1;
    return dimensionIds.flatMap((dimensionId) => (this.dimensionCatalogue.get(dimensionId) ?? [])
      .map((code) => ({ dimensionId, code })));
  }

  async getBindings(): Promise<readonly BindingRecord[]> {
    this.queryCounts.bindings += 1;
    return this.bindings;
  }

  async getPlatformCalls(): Promise<readonly PlatformCallRecord[]> {
    this.queryCounts.platformCalls += 1;
    return this.calls;
  }

  async getSubmissionOverlay(): Promise<SubmissionOverlay> {
    this.queryCounts.submissionOverlay += 1;
    return this.overlay;
  }

  async getSubmissionOverlayById(): Promise<SubmissionOverlay> {
    this.queryCounts.submissionOverlay += 1;
    return this.overlay;
  }

  async resolveFacts(input: {
    readonly bindings: readonly BindingRecord[];
    readonly watermark: Date;
  }): Promise<readonly FactBindingValue[]> {
    this.queryCounts.facts += 1;
    const corrected = input.watermark >= this.correctionAt;
    const rows: FactBindingValue[] = input.bindings.map((binding) => ({
      bindingId: binding.bindingId,
      currencyCode: 'VND',
      valueNum: binding.bindingId === IDS.readBinding
        ? corrected ? '1250' : '1000'
        : '600',
    }));
    if (this.multiCurrency) {
      rows.push({ bindingId: IDS.readBinding, currencyCode: 'USD', valueNum: '9' });
    }
    if (this.unsupportedAggMethod) {
      rows.push({
        bindingId: IDS.readBinding,
        currencyCode: 'VND',
        valueNum: '',
        errorCode: 'AGG_METHOD_UNSUPPORTED',
        errorDetail: this.unsupportedAggMethod,
      });
    }
    return rows;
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
  ): Promise<readonly PlatformResolution[]> {
    this.queryCounts.platformFamilies += 1;
    return this.platformResults;
  }

  async clearPublishedRows(): Promise<void> {}

  async insertIndicatorComponents(): Promise<void> {}

  async insertBindings(bindings: readonly BindingRecord[]): Promise<void> {
    this.publishedBindings = bindings;
  }

  async insertPlatformCalls(calls: readonly PlatformCallRecord[]): Promise<void> {
    this.publishedCalls = calls;
  }

  async insertIssues(issues: readonly PersistedTemplateIssue[]): Promise<void> {
    this.issues = issues;
  }

  async copyNearestPredecessorWorkflowRoute(input: {
    readonly targetTvId: string;
    readonly tenantId: string;
  }): Promise<void> {
    this.predecessorRouteCopies.push(input);
  }

  async publishTemplateVersion(input: {
    readonly workbookFileId: string;
    readonly authoredDocumentFileId: string;
  }): Promise<void> {
    this.version = {
      ...this.version,
      status: 'PUBLISHED',
      workbookFileId: input.workbookFileId,
      authoredDocumentFileId: input.authoredDocumentFileId,
    };
  }

  async insertAuditLog(): Promise<void> {}
}

function materialiseInput(watermark = new Date('2026-01-01T00:00:00.000Z')): MaterialiseInput {
  return {
    tvId: IDS.tv,
    entityId: IDS.entity,
    periodId: IDS.period,
    scenarioId: IDS.scenario,
    watermark,
    evalContext,
  };
}

function valueAt(def: WorkbookDef, row: number): CellValue | undefined {
  return def.sheets[0]?.cells.find((cell) => cell.addr.row === row)?.value;
}

describe('BindingService', () => {
  it('publishes valid bindings and platform calls, then flips the version', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const fileStore = new InMemoryWorkbookFileStore();
    const service = new BindingService(repository, fileStore);

    await service.publish({
      tvId: IDS.tv,
      workbook: workbook({ at: address('S1', 0, 0), value: 'TODAY()' }),
      bindings: declarations,
      publishedBy: 'author-1',
    });

    expect(repository.version.status).toBe('PUBLISHED');
    expect(repository.publishedBindings).toHaveLength(2);
    expect(repository.publishedCalls).toEqual([
      expect.objectContaining({
        fnName: 'TODAY',
        args: [],
        callKey: platformCallKey({ fn: 'TODAY', args: [] }),
      }),
    ]);
    expect(repository.issues).toHaveLength(0);
    expect(repository.predecessorRouteCopies).toEqual([{
      targetTvId: IDS.tv,
      tenantId: IDS.tenant,
    }]);
  });

  it('blocks D40 and stores an actionable issue key instead of a sentence', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await expect(service.publish({
      tvId: IDS.tv,
      workbook: d40Workbook(),
      bindings: [],
      publishedBy: 'author-1',
    })).rejects.toBeInstanceOf(PublishValidationError);

    expect(repository.version.status).toBe('DRAFT');
    expect(repository.issues).toEqual([
      expect.objectContaining({
        code: 'D40_PLATFORM_ARGUMENT',
        messageKey: 'binding.publish.platformArgumentFormulaReference',
        cellRef: 'B1',
        params: expect.objectContaining({ reference: 'A1' }),
      }),
    ]);
  });

  it('blocks a system-indicator write and an incomplete component pair', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await expect(service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{
        ...declarations[0]!,
        direction: 'WRITE',
        indicatorId: IDS.childIndicator,
        inputMode: 'DERIVED_ONLY',
        sourceType: 'INPUT',
        componentKey: 'system',
      }, {
        ...declarations[0]!,
        sheetName: 'S1',
        cellRef: 'B11',
      }],
      publishedBy: 'author-1',
    })).rejects.toBeInstanceOf(PublishValidationError);

    expect(repository.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining([
      'BINDING_WRITE_SYSTEM_INDICATOR',
      'BINDING_WRITE_DERIVED_ONLY',
      'BINDING_COMPONENT_MISSING',
    ]));
  });

  it('blocks a fact-owning binding outside the submission coordinate', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await expect(service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{ ...declarations[0]!, direction: 'WRITE', periodOffset: -1 }, declarations[1]!],
      publishedBy: 'author-1',
    })).rejects.toBeInstanceOf(PublishValidationError);

    expect(repository.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'BINDING_FACT_OWNER_COORDINATE_INVALID',
        messageKey: 'binding.publish.factOwnerCoordinateInvalid',
        cellRef: 'B10',
        params: expect.objectContaining({ periodOffset: -1, entityScope: 'SELF' }),
      }),
    ]));
  });

  it('allows a fact-owning binding at a future period coordinate', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [declarations[0]!, { ...declarations[1]!, periodOffset: 3 }],
      publishedBy: 'author-1',
    });

    expect(repository.publishedBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ cellRef: 'B11', periodOffset: 3 }),
    ]));
  });

  it('blocks a qualitative binding published outside SELF scope', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await expect(service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{
        sheetName: 'S1',
        cellRef: 'B10',
        direction: 'WRITE',
        indicatorId: IDS.textIndicator,
        dimTupleId: IDS.tuple,
        entityScope: 'CHILDREN',
        inputMode: 'INPUT_ONLY',
        sourceType: 'INPUT',
        componentKey: 'explanation',
      }],
      publishedBy: 'author-1',
    })).rejects.toBeInstanceOf(PublishValidationError);

    expect(repository.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'BINDING_QUALITATIVE_SCOPE_INVALID', severity: 'ERROR' }),
    ]));
  });

  it('allows the same qualitative binding at SELF scope', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{
        sheetName: 'S1',
        cellRef: 'B10',
        direction: 'WRITE',
        indicatorId: IDS.textIndicator,
        dimTupleId: IDS.tuple,
        entityScope: 'SELF',
        inputMode: 'INPUT_ONLY',
        sourceType: 'INPUT',
        componentKey: 'explanation',
      }],
      publishedBy: 'author-1',
    });

    expect(repository.version.status).toBe('PUBLISHED');
    expect(repository.issues).toHaveLength(0);
  });

  // M1's BINDING_QUALITATIVE_SCOPE_INVALID is keyed on !NUMERIC_VALUE_TYPES.has,
  // so MEMBER is covered by construction — but nothing asserted it. A brief
  // review of M1 named exactly this gap: "M1 TEXT/CHILDREN refused → DATE and
  // MEMBER scopes remain unrestricted."
  it('blocks a MEMBER binding published outside SELF scope', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await expect(service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{
        sheetName: 'S1',
        cellRef: 'B10',
        direction: 'WRITE',
        indicatorId: IDS.memberIndicator,
        dimTupleId: IDS.tuple,
        entityScope: 'CHILDREN',
        inputMode: 'INPUT_ONLY',
        sourceType: 'INPUT',
        componentKey: 'status',
      }],
      publishedBy: 'author-1',
    })).rejects.toBeInstanceOf(PublishValidationError);

    expect(repository.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'BINDING_QUALITATIVE_SCOPE_INVALID', severity: 'ERROR' }),
    ]));
  });

  it('allows the same MEMBER binding at SELF scope', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{
        sheetName: 'S1',
        cellRef: 'B10',
        direction: 'WRITE',
        indicatorId: IDS.memberIndicator,
        dimTupleId: IDS.tuple,
        entityScope: 'SELF',
        inputMode: 'INPUT_ONLY',
        sourceType: 'INPUT',
        componentKey: 'status',
      }],
      publishedBy: 'author-1',
    });

    expect(repository.version.status).toBe('PUBLISHED');
    expect(repository.issues).toHaveLength(0);
  });

  it('persists the tuple ids a dimension-tuple band axis produced, in row order', async () => {
    // The seam. Task 1 proves the contract accepts a dimTupleId axis and Task 2
    // proves the expander varies it; neither proves publish carries what the
    // expander produced through to insertBindings. Break Task 2's push back to
    // band.dimTupleId and this test — not the other two — goes red.
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await service.publish({
      tvId: IDS.tv,
      workbook: {
        def: workbook(),
        bands: [{
          sheetName: 'S1',
          anchorCellRef: 'B10',
          direction: 'WRITE',
          indicatorId: IDS.textIndicator,
          dimTupleId: IDS.tuple,
          periodOffset: 0,
          entityScope: 'SELF',
          inputMode: 'INPUT_ONLY',
          sourceType: 'INPUT',
          componentKey: 'result',
          axes: [{ direction: 'ROW', field: 'dimTupleId', values: [IDS.tupleRowA, IDS.tupleRowB] }],
        }],
      },
      publishedBy: 'author-1',
    });

    expect(repository.version.status).toBe('PUBLISHED');
    expect(repository.publishedBindings.map((binding) => [binding.cellRef, binding.dimTupleId]))
      .toEqual([
        ['B10', IDS.tupleRowA],
        ['B11', IDS.tupleRowB],
      ]);
  });

  it('blocks WEIGHTED at publish before a template can be used', async () => {
    const repository = new CountingRepository();
    repository.version = { ...repository.version, status: 'DRAFT', workbookFileId: null };
    const service = new BindingService(repository, new InMemoryWorkbookFileStore());

    await expect(service.publish({
      tvId: IDS.tv,
      workbook: workbook(),
      bindings: [{
        ...declarations[0]!,
        indicatorId: IDS.weightedIndicator,
        inputMode: 'INPUT_ONLY',
        sourceType: null,
        componentKey: null,
      }],
      publishedBy: 'author-1',
    })).rejects.toBeInstanceOf(PublishValidationError);

    expect(repository.version.status).toBe('DRAFT');
    expect(repository.issues).toEqual([
      expect.objectContaining({
        code: 'BINDING_AGG_METHOD_UNSUPPORTED',
        messageKey: 'binding.publish.aggMethodUnsupported',
        params: expect.objectContaining({ aggMethod: 'WEIGHTED' }),
      }),
    ]);
  });

  it('materialises facts, applies the submission overlay, and locks by state', async () => {
    const repository = new CountingRepository();
    repository.overlay = {
      state: 'DRAFT',
      cells: [{ sheetName: 'S1', cellRef: 'B11', rawValue: '650', valueType: 'NUMBER' }],
    };
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['published-s1', workbook()],
    ]));
    const service = new BindingService(repository, fileStore);

    const draft = await service.materialise(materialiseInput());
    expect(valueAt(draft.def, 9)).toBeNull();
    expect(draft.inputs.get('S1!9:1')).toBe(1000);
    expect(draft.inputs.get('S1!10:1')).toBe(650);
    expect(draft.editable).toEqual([address('S1', 10, 1)]);
    expect(draft.def.sheets[0]?.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({ addr: address('S1', 9, 1), locked: true, numberFormat: '#,##0' }),
      expect.objectContaining({ addr: address('S1', 10, 1), locked: false, numberFormat: '#,##0' }),
    ]));

    repository.overlay = { state: 'RETURNED', cells: [] };
    const returned = await service.materialise(materialiseInput());
    expect(returned.editable).toEqual([address('S1', 10, 1)]);

    repository.overlay = { state: 'UNDER_REVIEW', cells: [] };
    const underReview = await service.materialise(materialiseInput());
    expect(underReview.editable).toEqual([]);
    expect(underReview.def.sheets[0]?.cells).toEqual(expect.arrayContaining([
      expect.objectContaining({ addr: address('S1', 10, 1), locked: true }),
    ]));
    expect(underReview.inputs.get('S1!10:1')).toBe(600);
  });

  it('lets an authored format win while defaulting an unformatted bound cell', async () => {
    const repository = new CountingRepository();
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['published-s1', workbook(undefined, '#,##0.00')],
    ]));
    const materialised = await new BindingService(repository, fileStore).materialise(materialiseInput());
    const cells = materialised.def.sheets[0]?.cells ?? [];

    expect(cells).toEqual(expect.arrayContaining([
      expect.objectContaining({ addr: address('S1', 9, 1), numberFormat: '#,##0.00' }),
      expect.objectContaining({ addr: address('S1', 10, 1), numberFormat: '#,##0' }),
    ]));
  });

  // The seam between this package and packages/grid. The grid proves that a cell
  // carrying a numberFormat has its text edits reverted; the cases above prove a
  // numeric binding still gets its format. Neither proves the API withholds the
  // format from a qualitative binding — and with the guard clause deleted the
  // whole API suite stayed green, so this is the only assertion standing between
  // a TEXT cell and a browser that refuses the words typed into it.
  it('gives a qualitative binding no number format, while its numeric neighbour keeps one', async () => {
    const repository = new CountingRepository();
    repository.bindings = repository.bindings.map((binding) => (
      binding.cellRef === 'B11'
        ? {
          ...binding,
          indicatorId: IDS.textIndicator,
          valueType: 'TEXT' as const,
          inputMode: 'INPUT_ONLY' as const,
          sourceType: 'INPUT' as const,
          direction: 'WRITE' as const,
        }
        : binding
    ));
    const fileStore = new InMemoryWorkbookFileStore(new Map([['published-s1', workbook()]]));
    const materialised = await new BindingService(repository, fileStore).materialise(materialiseInput());
    const cells = materialised.def.sheets[0]?.cells ?? [];

    const numeric = cells.find((cell) => cell.addr.row === 9 && cell.addr.col === 1);
    const qualitative = cells.find((cell) => cell.addr.row === 10 && cell.addr.col === 1);

    expect(numeric?.numberFormat).toBe('#,##0');
    // Absent, not undefined-valued: the grid keys on the property existing.
    expect(qualitative).toBeDefined();
    expect(Object.hasOwn(qualitative as object, 'numberFormat')).toBe(false);
  });

  // M1c — a MEMBER cell carries its dimension's catalogue as `vocabulary`, in
  // catalogue order; a non-MEMBER cell carries none; and a register with many
  // MEMBER cells of one indicator costs one dimension lookup, not one per cell.
  it('attaches a MEMBER cell its dimension catalogue in a single batched lookup', async () => {
    const repository = new CountingRepository();
    // Two dimensions with disjoint codes. Disjoint is the point: with one
    // dimension, an implementation that hands every MEMBER indicator the first
    // dimension's codes is indistinguishable from a correct one — and the
    // register form has four member columns over more than one dimension.
    repository.dimensionCatalogue = new Map([
      [IDS.memberDimension, ['DONE', 'WIP', 'BLOCKED']],
      [IDS.memberDimensionB, ['FINANCE', 'CUSTOMER']],
    ]);
    const base = repository.bindings[0]!;
    repository.bindings = [
      { ...base, cellRef: 'B10', bindingId: IDS.readBinding, indicatorId: IDS.indicator,
        direction: 'WRITE', sourceType: 'INPUT', inputMode: 'INPUT_ONLY', componentKey: 'amount', valueType: 'MONEY' },
      { ...base, cellRef: 'B11', bindingId: IDS.adjustmentBinding, indicatorId: IDS.memberIndicator,
        direction: 'WRITE', sourceType: 'INPUT', inputMode: 'INPUT_ONLY', componentKey: 'status', valueType: 'MEMBER' },
      { ...base, cellRef: 'B12', bindingId: IDS.tupleRowA, indicatorId: IDS.memberIndicator,
        direction: 'WRITE', sourceType: 'INPUT', inputMode: 'INPUT_ONLY', componentKey: 'status', valueType: 'MEMBER' },
      { ...base, cellRef: 'B13', bindingId: IDS.tupleRowB, indicatorId: IDS.memberIndicatorB,
        direction: 'WRITE', sourceType: 'INPUT', inputMode: 'INPUT_ONLY', componentKey: 'status', valueType: 'MEMBER' },
    ];
    const wb: WorkbookDef = { sheets: [{ name: 'S1', cells: [
      { addr: address('S1', 9, 1), value: null },
      { addr: address('S1', 10, 1), value: null },
      { addr: address('S1', 11, 1), value: null },
      { addr: address('S1', 12, 1), value: null },
    ] }] };
    const fileStore = new InMemoryWorkbookFileStore(new Map([['published-s1', wb]]));
    const materialised = await new BindingService(repository, fileStore).materialise(materialiseInput());
    const cells = materialised.def.sheets[0]?.cells ?? [];
    const numeric = cells.find((cell) => cell.addr.row === 9 && cell.addr.col === 1);
    const member1 = cells.find((cell) => cell.addr.row === 10 && cell.addr.col === 1) as { vocabulary?: readonly string[] };
    const member2 = cells.find((cell) => cell.addr.row === 11 && cell.addr.col === 1) as { vocabulary?: readonly string[] };
    const otherDimension = cells.find((cell) => cell.addr.row === 12 && cell.addr.col === 1) as { vocabulary?: readonly string[] };

    expect(member1.vocabulary).toEqual(['DONE', 'WIP', 'BLOCKED']);
    expect(member2.vocabulary).toEqual(['DONE', 'WIP', 'BLOCKED']);
    // The cell that decides it: a second MEMBER indicator on a second dimension
    // gets its OWN codes, not the first dimension's.
    expect(otherDimension.vocabulary).toEqual(['FINANCE', 'CUSTOMER']);
    // Absent, not undefined-valued — `undefined` and absent differ over the wire.
    expect(Object.hasOwn(numeric as object, 'vocabulary')).toBe(false);
    // Still one lookup, now across two dimensions.
    expect(repository.queryCounts.dimensionMembers).toBe(1);
  });

  it('pins fact resolution to the required watermark and keeps workbook cache read-only', async () => {
    const repository = new CountingRepository();
    const fileStore = new InMemoryWorkbookFileStore(new Map([
      ['published-s1', workbook()],
    ]));
    let reads = 0;
    const countingStore = {
      readJson: async (fileId: string): Promise<unknown> => {
        reads += 1;
        return fileStore.readJson(fileId);
      },
      writeJson: fileStore.writeJson.bind(fileStore),
    };
    const service = new BindingService(repository, countingStore, new PublishedWorkbookCache(1));

    const before = await service.materialise(materialiseInput(new Date('2026-01-01T00:00:00.000Z')));
    const after = await service.materialise(materialiseInput(new Date('2026-02-01T00:00:00.000Z')));

    expect(before.inputs.get('S1!9:1')).toBe(1000);
    expect(after.inputs.get('S1!9:1')).toBe(1250);
    expect(reads).toBe(1);
    const mutableCell = after.def.sheets[0]!.cells[0]! as unknown as { locked?: boolean };
    mutableCell.locked = false;
    const cached = await service.materialise(materialiseInput());
    expect(cached.def.sheets[0]?.cells[0]?.locked).toBe(true);
  });

  it('turns multi-currency facts into #N/A with a structured issue', async () => {
    const repository = new CountingRepository();
    repository.multiCurrency = true;
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['published-s1', workbook()]])),
    );

    const materialised = await service.materialise(materialiseInput());

    expect(materialised.inputs.get('S1!9:1')).toEqual({ kind: 'error', code: '#N/A' });
    expect(materialised.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'FACT_MULTIPLE_CURRENCIES',
        messageKey: 'binding.materialise.multipleCurrencies',
      }),
    ]));
  });

  it('does not turn an agg method changed after publish into an empty cell', async () => {
    const repository = new CountingRepository();
    repository.unsupportedAggMethod = 'WEIGHTED';
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['published-s1', workbook()]])),
    );

    const materialised = await service.materialise(materialiseInput());

    expect(materialised.inputs.get('S1!9:1')).toEqual({ kind: 'error', code: '#N/A' });
    expect(materialised.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'AGG_METHOD_UNSUPPORTED',
        messageKey: 'binding.materialise.aggMethodUnsupported',
        params: expect.objectContaining({ aggMethod: 'WEIGHTED' }),
      }),
    ]));
  });

  it('surfaces a platform value absent from the dataset instead of returning zero', async () => {
    const repository = new CountingRepository();
    const args = ['collection', 'field', 'dimension', 'member'];
    repository.calls = [{
      callId: '00000000-0000-4000-8000-000000000011',
      tvId: IDS.tv,
      tenantId: IDS.tenant,
      sheetName: 'S1',
      cellRef: 'B1',
      fnName: 'AGG',
      args,
      callKey: platformCallKey({ fn: 'AGG', args }),
    }];
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['published-s1', workbook()]])),
    );

    const materialised = await service.materialise(materialiseInput());

    expect(materialised.platformData.size).toBe(0);
    expect(materialised.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'PLATFORM_VALUE_MISSING',
        messageKey: 'binding.materialise.platformValueMissing',
      }),
    ]));
  });

  it('keeps materialise within the fixed batch query budget', async () => {
    const repository = new CountingRepository();
    const service = new BindingService(
      repository,
      new InMemoryWorkbookFileStore(new Map([['published-s1', workbook()]])),
    );

    await service.materialise(materialiseInput());

    expect(repository.queryCounts).toEqual({
      templateVersion: 1,
      bindings: 1,
      platformCalls: 1,
      facts: 1,
      submissionOverlay: 1,
      platformFamilies: 0,
      // A workbook with no MEMBER binding pays nothing for the vocabulary lookup.
      dimensionMembers: 0,
    });
  });
});
