import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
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
import { displayedWidth, formattedCellText } from '../src/export/layout';
import type {
  BindingRecord,
  BindingRepository,
  FactBindingValue,
  MaterialiseInput,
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
  submission: '00000000-0000-0000-0000-000000000002',
  tv: '00000000-0000-0000-0000-000000000003',
  entity: '00000000-0000-0000-0000-000000000004',
  period: '00000000-0000-0000-0000-000000000005',
  scenario: '00000000-0000-0000-0000-000000000006',
  opening: '00000000-0000-0000-0000-000000000007',
  adjustment: '00000000-0000-0000-0000-000000000008',
  tuple: '00000000-0000-0000-0000-000000000009',
  snapshot: '00000000-0000-0000-0000-000000000010',
} as const;

const snapshotWatermark = new Date('2026-01-31T08:00:00.000Z');
const evalContext: EvalContext = { today: '2026-01-31' };

const workbook: WorkbookDef = {
  sheets: [{
    name: 'S1',
    cells: [
      { addr: { sheet: 'S1', row: 0, col: 0 }, value: null },
      { addr: { sheet: 'S1', row: 0, col: 1 }, value: null },
      { addr: { sheet: 'S1', row: 0, col: 2 }, formula: 'A1+B1' },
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
    entityScope: 'SELF',
    valueType: 'MONEY',
    currencyCode: 'VND',
  },
];

class ExportBindingRepository implements BindingRepository {
  openingValue = 1_000;
  correctedValue = 1_000;

  async withTransaction<T>(callback: (repository: BindingRepository) => Promise<T>): Promise<T> {
    return callback(this);
  }

  async getTemplateVersion(_tvId: string): Promise<TemplateVersionRecord> {
    return { tvId: IDS.tv, tenantId: IDS.tenant, status: 'PUBLISHED', workbookFileId: 's1' };
  }

  async getIndicators(): Promise<readonly []> { return []; }
  async getBindings(): Promise<readonly BindingRecord[]> { return bindings; }
  async getPlatformCalls(): Promise<readonly PlatformCallRecord[]> { return []; }
  async getSubmissionOverlay(): Promise<SubmissionOverlay> { return { state: 'APPROVED', cells: [] }; }

  async resolveFacts(input: {
    readonly bindings: readonly BindingRecord[];
    readonly watermark: Date;
  }): Promise<readonly FactBindingValue[]> {
    // This is the fixture's fact store: a later correction exists, but the
    // export is required to use the approved snapshot watermark.
    const opening = input.watermark <= snapshotWatermark ? this.openingValue : this.correctedValue;
    return input.bindings.map((binding) => ({
      bindingId: binding.bindingId,
      currencyCode: 'VND',
      valueNum: binding.bindingId === IDS.opening ? String(opening) : '25',
    }));
  }

  async resolvePlatformFamily(
    _family: PlatformCallRecord['fnName'] & 'AGG',
    _requests: readonly PlatformResolutionRequest[],
    _input: MaterialiseInput & { readonly tenantId: string },
  ): Promise<readonly PlatformResolution[]> { return []; }

  async clearPublishedRows(): Promise<void> {}
  async insertBindings(_bindings: readonly BindingRecord[]): Promise<void> {}
  async insertPlatformCalls(_calls: readonly PlatformCallRecord[]): Promise<void> {}
  async insertIssues(_issues: readonly PersistedTemplateIssue[]): Promise<void> {}
  async publishTemplateVersion(_input: {
    readonly tvId: string;
    readonly tenantId: string;
    readonly workbookFileId: string;
    readonly publishedBy: string;
    readonly publishedAt: Date;
  }): Promise<void> {}
}

class ExportSubmissionRepository implements TenantSubmissionRepository {
  readonly bindingRepository: ExportBindingRepository;

  constructor(bindingRepository: ExportBindingRepository) {
    this.bindingRepository = bindingRepository;
  }

  async withTransaction<T>(): Promise<T> {
    throw new Error('Not used by export generation.');
  }

  async listSubmissions(): Promise<{ readonly items: readonly []; readonly total: number }> {
    return { items: [], total: 0 };
  }

  async getSubmissionSummary(_submissionId: string): Promise<SubmissionSummaryRecord> {
    return summary;
  }

  async getSubmissionDetail(_submissionId: string): Promise<SubmissionDetailRecord> {
    return {
      summary,
      fiscalYear: 2026,
      snapshot: {
        snapshotId: IDS.snapshot,
        factWatermark: snapshotWatermark,
        evalContext,
      },
      latestEvent: null,
      consolidation: null,
      cells: [],
      overlay: { state: 'APPROVED', cells: [] },
    };
  }

  async getSubmissionEvents(): Promise<readonly []> { return []; }
  async getConsolidationState(): Promise<null> { return null; }
}

const summary: SubmissionSummaryRecord = {
  submissionId: IDS.submission,
  tenantId: IDS.tenant,
  tvId: IDS.tv,
  entityId: IDS.entity,
  periodId: IDS.period,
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

function generator(repository: ExportSubmissionRepository): XlsxExportGenerator {
  return new XlsxExportGenerator(
    new ExportRepositoryFactory(repository),
    new InMemoryWorkbookFileStore(new Map([['s1', workbook]])),
    () => new ExportCalcEngine(),
  );
}

describe('xlsx export generation', () => {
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
    expect(XLSX.read(first, { type: 'buffer', cellNF: true }).Sheets.S1?.A1?.z).toContain('VND');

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
    expect(formattedMoney).toBe('VND1,000,000,000');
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
