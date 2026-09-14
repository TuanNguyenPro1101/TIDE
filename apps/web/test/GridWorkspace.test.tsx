// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import { submissionSummarySchema } from '@tide/shared';
import type { CellAddr, CellValue } from '@tide/calc-engine';
import type { CellEdit, GridInstance, GridProps } from '@tide/grid';
import { readCellValue } from '@tide/grid';
import type { GetSubmissionResponse } from '@tide/shared';
import i18n from '../src/i18n';

const harness = vi.hoisted(() => ({
  mountedReadOnly: undefined as boolean | undefined,
  mountedWorkbook: undefined as GridProps['workbook'] | undefined,
  emitNativeCells: undefined as ((cells: CellEdit[]) => void) | undefined,
  emitNativeRecalculated: undefined as (() => void) | undefined,
  emitNativeRejected: undefined as ((rejection: { addr: { sheet: string; row: number; col: number }; input: string }) => void) | undefined,
  emitNativeSelection: undefined as ((addr: { sheet: string; row: number; col: number } | null) => void) | undefined,
  readNativeValues: undefined as ((addrs: readonly CellAddr[]) => readonly CellValue[]) | undefined,
  patchDraftCells: vi.fn(async () => ({ cells: [{ cellRef: 'B11' }] })),
  getCellHistory: vi.fn(async () => null),
  getCatalogue: vi.fn(async () => ({
    indicators: [{
      indicatorId: '00000000-0000-4000-8000-000000000701',
      code: 'CASH_RECEIPTS',
      name: 'Tiền thu trong kỳ',
      aggMethod: 'SUM',
      inputMode: 'INPUT_ONLY',
      valueType: 'MONEY',
      unit: 'VND',
      signConvention: 'INFLOW_POSITIVE',
      parentId: null,
      components: [{ componentKey: 'receipts', name: 'Tiền thu trong kỳ' }],
    }, {
      indicatorId: '00000000-0000-4000-8000-000000000702',
      code: 'CASH_OPENING',
      name: 'Số dư tiền đầu kỳ',
      aggMethod: 'SUM',
      inputMode: 'DERIVED_PLUS_ADJUSTMENT',
      valueType: 'MONEY',
      unit: 'VND',
      signConvention: 'NATURAL',
      parentId: null,
      components: [{ componentKey: 'legacy-coefficient', name: 'Điều chỉnh số dư đầu kỳ' }],
    }, {
      indicatorId: '00000000-0000-4000-8000-000000000703',
      code: 'CASH_CLOSING',
      name: 'Số dư tiền cuối kỳ',
      aggMethod: 'SUM',
      inputMode: 'DERIVED_ONLY',
      valueType: 'MONEY',
      unit: 'VND',
      signConvention: 'NATURAL',
      parentId: null,
      components: [{ componentKey: 'closing-balance', name: 'Số dư tiền cuối kỳ' }],
    }, {
      indicatorId: '00000000-0000-4000-8000-000000000704',
      code: 'CASH_MIN_BUFFER',
      name: 'Định mức tồn quỹ tối thiểu',
      aggMethod: 'LAST',
      inputMode: 'DERIVED_ONLY',
      valueType: 'MONEY',
      unit: 'VND',
      signConvention: 'NATURAL',
      parentId: null,
      components: [{ componentKey: 'minimum-buffer', name: 'Định mức tồn quỹ tối thiểu' }],
    }],
    currencies: [],
    dimensionTuples: [],
  })),
}));

vi.mock('../src/features/submissions/api', () => ({
  ApiRequestError: class TestApiRequestError extends Error {
    readonly messageKey = 'api.error.internal';
  },
  getCellHistory: harness.getCellHistory,
  patchDraftCells: harness.patchDraftCells,
}));

vi.mock('../src/features/templates/api', () => ({
  getCatalogue: harness.getCatalogue,
}));

vi.mock('@tide/grid', async () => {
  const actual = await vi.importActual<typeof import('@tide/grid')>('@tide/grid');
  const instanceFactory = (): GridInstance => ({
    mount: async (
      _host,
      workbook,
      readOnly,
      onCellsChanged,
      onSelectionChanged,
      _markedCells,
      _selectedCell,
      onCellEditRejected,
      onRecalculated,
    ) => {
      harness.mountedReadOnly = readOnly;
      harness.mountedWorkbook = workbook;
      harness.emitNativeCells = onCellsChanged;
      harness.emitNativeRecalculated = onRecalculated;
      harness.emitNativeSelection = onSelectionChanged;
      harness.emitNativeRejected = onCellEditRejected;
    },
    readValues: (addrs) => harness.readNativeValues?.(addrs) ?? addrs.map(() => null),
    scrollBy: () => undefined,
    resize: () => undefined,
    dispose: () => undefined,
  });

  return {
    ...actual,
    Grid: (props: GridProps) => <actual.Grid {...props} instanceFactory={instanceFactory} />,
  };
});

import GridWorkspace from '../src/features/submissions/GridWorkspace';

const submissionId = '00000000-0000-4000-8000-000000000951';
const address = { sheet: 'Sheet1', row: 10, col: 1 } as const;

function draftSubmission(): GetSubmissionResponse {
  const submission = submissionSummarySchema.parse({
    submissionId,
    tenantId: '00000000-0000-4000-8000-000000000001',
    tvId: '00000000-0000-4000-8000-000000000802',
    templateCode: 'CASHFLOW_DEMO',
    templateName: 'Dòng tiền Demo',
    entityId: '00000000-0000-4000-8000-000000000102',
    entityCode: 'ENTITY_1',
    entityName: 'Entity 1',
    periodId: '00000000-0000-4000-8000-000000000321',
    periodCode: '2026-03',
    scenarioId: '00000000-0000-4000-8000-000000000601',
    kind: 'UNIT',
    state: 'DRAFT',
    versionNo: 1,
    supersedesId: null,
    isCurrent: true,
    dueAt: '2026-03-09T01:00:00.000Z',
    submittedAt: null,
    createdAt: '2026-03-01T01:00:00.000Z',
  });

  return {
    submission,
    cells: [],
    legalNextStates: ['PROCESSING', 'CANCELLED'],
    canEditCells: true,
    workbook: {
      sheets: [{
        name: 'Sheet1',
        cells: [{
          addr: address,
          value: 100_000_000,
          locked: false,
          numberFormat: '#,##0',
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000701',
            entityScope: 'SELF',
            periodOffset: 0,
            periodGrain: null,
            sourceType: 'INPUT',
            componentKey: 'receipts',
          },
        }, {
          addr: { sheet: 'Sheet1', row: 10, col: 2 },
          formula: 'B11+1',
          value: null,
          locked: true,
        }, {
          addr: { sheet: 'Sheet1', row: 31, col: 1 },
          value: 100_000_000,
          locked: false,
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000702',
            entityScope: 'SELF',
            periodOffset: 0,
            periodGrain: null,
            sourceType: 'ADJUSTMENT',
            componentKey: 'legacy-coefficient',
          },
        }],
      }],
      values: [],
      platformData: [],
    },
    adjustments: [{
      sheetName: 'Sheet1',
      cellRef: 'B11',
      originalValue: 0,
      draftValue: 0,
      draftReason: null,
    }],
    latestEvent: null,
    approval: null,
    consolidation: null,
    issues: [],
  };
}

function shortfallSubmission(): GetSubmissionResponse {
  const draft = draftSubmission();
  const sheet = draft.workbook.sheets[0]!;
  return {
    ...draft,
    workbook: {
      ...draft.workbook,
      sheets: [{
        ...sheet,
        cells: [...sheet.cells, {
          addr: { sheet: sheet.name, row: 25, col: 1 },
          value: null,
          locked: true,
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000703',
            entityScope: 'SELF',
            periodOffset: 4,
            periodGrain: null,
            sourceType: 'DERIVED',
            componentKey: 'closing-balance',
          },
        }, {
          addr: { sheet: sheet.name, row: 27, col: 1 },
          value: 100,
          locked: true,
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000704',
            entityScope: 'SELF',
            periodOffset: 4,
            periodGrain: null,
            sourceType: 'DERIVED',
            componentKey: 'minimum-buffer',
          },
        }],
      }],
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('GridWorkspace formula/source bar', () => {
  afterEach(() => cleanup());

  it('shows a formula for formula cells and a catalogue-backed binding description otherwise', async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={draftSubmission()}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.emitNativeSelection).toBeDefined());
    const bar = screen.getByTestId('grid-formula-bar');

    harness.emitNativeSelection?.({ sheet: 'Sheet1', row: 10, col: 2 });
    await waitFor(() => expect(bar.textContent).toContain('=B11+1'));

    harness.emitNativeSelection?.(address);
    await waitFor(() => expect(bar.textContent).toContain(
      'Tiền thu trong kỳ · số liệu nhập · đơn vị của hồ sơ · kỳ hiện tại',
    ));
    expect(bar.textContent).not.toContain('Tiền thu trong kỳ · Tiền thu trong kỳ');
    harness.emitNativeSelection?.({ sheet: 'Sheet1', row: 31, col: 1 });
    await waitFor(() => expect(bar.textContent).toContain(
      'Số dư tiền đầu kỳ · Điều chỉnh số dư đầu kỳ · điều chỉnh · đơn vị của hồ sơ · kỳ hiện tại',
    ));
    expect(harness.getCatalogue).toHaveBeenCalledTimes(1);
  });
});

describe('GridWorkspace numeric adjustment reason path', () => {
  afterEach(() => {
    cleanup();
    harness.emitNativeCells = undefined;
    harness.mountedReadOnly = undefined;
    harness.emitNativeRecalculated = undefined;
    harness.emitNativeRejected = undefined;
    harness.emitNativeSelection = undefined;
    harness.readNativeValues = undefined;
    harness.patchDraftCells.mockClear();
    harness.getCellHistory.mockClear();
    harness.getCatalogue.mockClear();
  });

  it('serializes a formatted B11 edit and a reason-only change as one numeric patch', async () => {
    let flush: (() => Promise<void>) | undefined;
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={(nextFlush) => { flush = nextFlush; }}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={draftSubmission()}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.emitNativeCells).toBeDefined());

    // This is the value crossing the real native adapter boundary. The old
    // adapter supplied the localized getValue() string here; the fixed one
    // reads the stored raw number while leaving rendering formatted.
    const emittedValue = readCellValue({
      getValue: () => '100.000.000',
      getRawValue: () => 100_000_000,
    }, true);
    harness.emitNativeCells?.([{ addr: address, value: emittedValue }]);

    const reason = await screen.findByRole('textbox');
    fireEvent.change(reason, { target: { value: 'Updated explanation' } });

    await act(async () => {
      await flush?.();
    });

    expect(harness.patchDraftCells).toHaveBeenCalledTimes(1);
    expect(harness.patchDraftCells).toHaveBeenCalledWith({
      submissionId,
      cells: [{
        sheetName: 'Sheet1',
        cellRef: 'B11',
        rawValue: '100000000',
        valueType: 'NUMBER',
        reason: 'Updated explanation',
      }],
    });
  });

  it('serializes an autosave behind an unresolved earlier save and waits for both', async () => {
    vi.useFakeTimers();
    try {
      const firstSave = deferred<{ cells: [{ cellRef: string }] }>();
      const secondSave = deferred<{ cells: [{ cellRef: string }] }>();
      harness.patchDraftCells
        .mockImplementationOnce(() => firstSave.promise)
        .mockImplementationOnce(() => secondSave.promise);

      let flush: (() => Promise<void>) | undefined;
      render(
        <I18nextProvider i18n={i18n}>
          <GridWorkspace
            onRegisterFlush={(nextFlush) => { flush = nextFlush; }}
            onShortfallChange={() => undefined}
            onValidationChange={() => undefined}
            submission={draftSubmission()}
          />
        </I18nextProvider>,
      );

      await act(async () => { await flushMicrotasks(); });
      expect(harness.emitNativeCells).toBeDefined();
      expect(flush).toBeDefined();

      harness.emitNativeCells?.([{ addr: address, value: 200_000_000 }]);
      await act(async () => {
        vi.advanceTimersByTime(4_000);
        await flushMicrotasks();
      });
      expect(harness.patchDraftCells).toHaveBeenCalledTimes(1);
      expect(harness.patchDraftCells).toHaveBeenNthCalledWith(1, {
        submissionId,
        cells: [{
          sheetName: 'Sheet1',
          cellRef: 'B11',
          rawValue: '200000000',
          valueType: 'NUMBER',
          reason: null,
        }],
      });

      harness.emitNativeCells?.([{ addr: address, value: 300_000_000 }]);
      const submitPromise = flush!();
      let submitSettled = false;
      void submitPromise.then(
        () => { submitSettled = true; },
        () => { submitSettled = true; },
      );
      await act(async () => { await flushMicrotasks(); });

      expect(harness.patchDraftCells).toHaveBeenCalledTimes(1);
      expect(submitSettled).toBe(false);

      firstSave.resolve({ cells: [{ cellRef: 'B11' }] });
      await act(async () => { await flushMicrotasks(); });

      expect(harness.patchDraftCells).toHaveBeenCalledTimes(2);
      expect(harness.patchDraftCells).toHaveBeenNthCalledWith(2, {
        submissionId,
        cells: [{
          sheetName: 'Sheet1',
          cellRef: 'B11',
          rawValue: '300000000',
          valueType: 'NUMBER',
          reason: null,
        }],
      });
      expect(submitSettled).toBe(false);

      secondSave.resolve({ cells: [{ cellRef: 'B11' }] });
      await act(async () => { await submitPromise; });
      expect(submitSettled).toBe(true);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it('keeps saving after a failed autosave instead of stalling the chain', async () => {
    // Serialising the sends means every later save now hangs off the previous
    // promise. Without recovery at the head of that chain, one failed save
    // leaves the ref permanently rejected and no further edit is ever sent —
    // while the user keeps typing into a form that has silently stopped saving.
    vi.useFakeTimers();
    try {
      const failingSave = deferred<{ cells: [{ cellRef: string }] }>();
      const laterSave = deferred<{ cells: [{ cellRef: string }] }>();
      harness.patchDraftCells
        .mockImplementationOnce(() => failingSave.promise)
        .mockImplementationOnce(() => laterSave.promise);

      let flush: (() => Promise<void>) | undefined;
      render(
        <I18nextProvider i18n={i18n}>
          <GridWorkspace
            onRegisterFlush={(nextFlush) => { flush = nextFlush; }}
            onShortfallChange={() => undefined}
            onValidationChange={() => undefined}
            submission={draftSubmission()}
          />
        </I18nextProvider>,
      );

      await act(async () => { await flushMicrotasks(); });

      harness.emitNativeCells?.([{ addr: address, value: 200_000_000 }]);
      await act(async () => {
        vi.advanceTimersByTime(4_000);
        await flushMicrotasks();
      });
      expect(harness.patchDraftCells).toHaveBeenCalledTimes(1);

      failingSave.reject(new Error('network went away'));
      await act(async () => { await flushMicrotasks(); });

      harness.emitNativeCells?.([{ addr: address, value: 300_000_000 }]);
      const submitPromise = flush!();
      await act(async () => { await flushMicrotasks(); });

      // The whole point: the failure must not stall the chain.
      expect(harness.patchDraftCells).toHaveBeenCalledTimes(2);
      expect(harness.patchDraftCells).toHaveBeenNthCalledWith(2, {
        submissionId,
        cells: [{
          sheetName: 'Sheet1',
          cellRef: 'B11',
          rawValue: '300000000',
          valueType: 'NUMBER',
          reason: null,
        }],
      });

      laterSave.resolve({ cells: [{ cellRef: 'B11' }] });
      await act(async () => { await submitPromise; });
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it('shows the cell when the native adapter refuses an unparseable numeric edit', async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={draftSubmission()}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.emitNativeRejected).toBeDefined());
    harness.emitNativeRejected?.({ addr: address, input: '1.000.000.00' });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Sheet1!B11');
    expect(alert.textContent).toContain('không được hiểu là số');
  });

  it('keeps a foreign draft in read-only mode', async () => {
    const foreign = draftSubmission();
    foreign.canEditCells = false;
    foreign.legalNextStates = [];
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={foreign}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.mountedReadOnly).toBe(true));
  });

  it('announces a later strict shortfall from native values and clears it at equality', async () => {
    harness.readNativeValues = (addrs) => addrs.map((_addr, index) => index === 0 ? 99 : 100);
    const observed: number[][] = [];
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={(offsets) => { observed.push([...offsets]); }}
          onValidationChange={() => undefined}
          submission={shortfallSubmission()}
        />
      </I18nextProvider>,
    );

    const alert = await screen.findByTestId('minimum-cash-alert');
    expect(alert.textContent).toContain('Tháng 07/2026');
    expect(alert.className).toContain('grid-workspace__warning');
    expect(alert.querySelector('svg')).not.toBeNull();
    expect(observed.at(-1)).toEqual([4]);

    harness.readNativeValues = (addrs) => addrs.map(() => 100);
    await act(async () => {
      harness.emitNativeCells?.([{ addr: address, value: 1 }]);
      harness.emitNativeRecalculated?.();
    });
    await waitFor(() => expect(screen.queryByTestId('minimum-cash-alert')).toBeNull());
    expect(observed.at(-1)).toEqual([]);
  });

  // The same rule guards the PDF and the XLSX, and both are covered in
  // apps/api/test/export.generator.test.ts. The grid is the third surface that
  // injects a period caption, and it was the one with no fixture: a template
  // designed on screen may already own its header row, and replacing a real
  // figure with a plausible month is worse than showing no header at all.
  it('labels an empty header cell but never overwrites one that carries a figure', async () => {
    const occupied = draftSubmission();
    const sheet = occupied.workbook.sheets[0]!;
    occupied.workbook.sheets[0] = {
      ...sheet,
      cells: [
        ...sheet.cells,
        {
          addr: { sheet: 'Sheet1', row: 1, col: 1 },
          value: 25,
          locked: false,
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000701',
            entityScope: 'SELF',
            periodOffset: 0,
            periodGrain: null,
            sourceType: 'INPUT',
            componentKey: 'receipts',
          },
        },
        {
          addr: { sheet: 'Sheet1', row: 1, col: 2 },
          value: null,
          locked: true,
        },
        {
          addr: { sheet: 'Sheet1', row: 12, col: 2 },
          value: 7,
          locked: true,
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000701',
            entityScope: 'SELF',
            periodOffset: 1,
            periodGrain: null,
            sourceType: 'INPUT',
            componentKey: 'receipts',
          },
        },
      ],
    };

    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={occupied}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.mountedWorkbook).toBeDefined());
    const mounted = harness.mountedWorkbook!.sheets[0]!.cells;
    const cellAt = (col: number) => mounted.find((cell) => cell.addr.row === 1 && cell.addr.col === col);

    expect(cellAt(1)?.value).toBe(25);
    expect(cellAt(2)?.value).toBe('Tháng 04/2026');
  });

  it('opens a quarterly result workbook with literal month headers and quarter-level text cells', async () => {
    const quarterly = draftSubmission();
    quarterly.submission = {
      ...quarterly.submission,
      templateCode: 'M5B_OBJECTIVE_RESULT_UAT',
      periodCode: '2026-Q1',
    };
    quarterly.workbook = {
      ...quarterly.workbook,
      sheets: [{
        name: 'OBJECTIVES',
        cells: [
          ...Array.from({ length: 6 }, (_, offset) => ({
            addr: { sheet: 'OBJECTIVES', row: 1, col: 9 + offset },
            value: `2026-0${offset + 1}`,
            locked: true,
          })),
          ...Array.from({ length: 3 }, (_, offset) => ({
            addr: { sheet: 'OBJECTIVES', row: 2, col: 15 + offset },
            value: null,
            locked: false,
            binding: {
              indicatorId: '00000000-0000-4000-8000-000000000701',
              entityScope: 'SELF' as const,
              periodOffset: 0,
              periodGrain: null,
              sourceType: 'INPUT' as const,
              componentKey: 'value',
            },
          })),
        ],
      }],
    };

    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={quarterly}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.mountedWorkbook).toBeDefined());
    const mounted = harness.mountedWorkbook!.sheets[0]!.cells;
    expect(mounted.find((cell) => cell.addr.row === 1 && cell.addr.col === 9)?.value).toBe('2026-01');
    expect(mounted.find((cell) => cell.addr.row === 1 && cell.addr.col === 14)?.value).toBe('2026-06');
    expect(mounted.some((cell) => cell.addr.row === 1 && cell.addr.col >= 15)).toBe(false);
  });

  // M1c — the seam both other guards are blind to. serverWorkbook copies each
  // grid cell field by field; a `vocabulary` the API sends is dropped there in
  // silence, and the browser fixture (its own workbook) and the API fixture
  // (its own output) both stay green. The sentinel is one no other fixture in
  // the repository produces, so a stale or copied cell cannot satisfy this.
  it('carries a MEMBER cell vocabulary from the API response to the mounted workbook', async () => {
    const withMember = draftSubmission();
    const sheet = withMember.workbook.sheets[0]!;
    const VOCAB = ['M1C_JOIN_SENTINEL_ALPHA', 'M1C_JOIN_SENTINEL_OMEGA'];
    withMember.workbook.sheets[0] = {
      ...sheet,
      cells: [
        ...sheet.cells,
        {
          addr: { sheet: 'Sheet1', row: 40, col: 1 },
          value: null,
          locked: false,
          vocabulary: VOCAB,
          binding: {
            indicatorId: '00000000-0000-4000-8000-000000000701',
            entityScope: 'SELF',
            periodOffset: 0,
            periodGrain: null,
            sourceType: 'INPUT',
            componentKey: 'status',
          },
        },
      ],
    };

    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
          onShortfallChange={() => undefined}
          onValidationChange={() => undefined}
          submission={withMember}
        />
      </I18nextProvider>,
    );

    await waitFor(() => expect(harness.mountedWorkbook).toBeDefined());
    const mounted = harness.mountedWorkbook!.sheets[0]!.cells;
    const memberCell = mounted.find((cell) => cell.addr.row === 40 && cell.addr.col === 1);
    expect(memberCell?.vocabulary).toEqual(VOCAB);
  });
});
