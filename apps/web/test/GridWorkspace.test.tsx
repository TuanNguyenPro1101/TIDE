// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import { submissionSummarySchema } from '@tide/shared';
import type { CellEdit, GridInstance, GridProps } from '@tide/grid';
import { readCellValue } from '@tide/grid';
import type { GetSubmissionResponse } from '@tide/shared';
import i18n from '../src/i18n';

const harness = vi.hoisted(() => ({
  emitNativeCells: undefined as ((cells: CellEdit[]) => void) | undefined,
  emitNativeRejected: undefined as ((rejection: { addr: { sheet: string; row: number; col: number }; input: string }) => void) | undefined,
  patchDraftCells: vi.fn(async () => ({ cells: [{ cellRef: 'B11' }] })),
  getCellHistory: vi.fn(async () => null),
}));

vi.mock('../src/features/submissions/api', () => ({
  ApiRequestError: class TestApiRequestError extends Error {
    readonly messageKey = 'api.error.internal';
  },
  getCellHistory: harness.getCellHistory,
  patchDraftCells: harness.patchDraftCells,
}));

vi.mock('@tide/grid', async () => {
  const actual = await vi.importActual<typeof import('@tide/grid')>('@tide/grid');
  const instanceFactory = (): GridInstance => ({
    mount: async (
      _host,
      _workbook,
      _readOnly,
      onCellsChanged,
      _onSelectionChanged,
      _markedCells,
      _selectedCell,
      onCellEditRejected,
    ) => {
      harness.emitNativeCells = onCellsChanged;
      harness.emitNativeRejected = onCellEditRejected;
    },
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
    legalNextStates: ['SUBMITTED', 'CANCELLED'],
    canEditCells: true,
    workbook: {
      sheets: [{
        name: 'Sheet1',
        cells: [{
          addr: address,
          value: 100_000_000,
          locked: false,
          numberFormat: '#,##0',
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
    consolidation: null,
    issues: [],
  };
}

describe('GridWorkspace numeric adjustment reason path', () => {
  afterEach(() => {
    cleanup();
    harness.emitNativeCells = undefined;
    harness.emitNativeRejected = undefined;
    harness.patchDraftCells.mockClear();
    harness.getCellHistory.mockClear();
  });

  it('serializes a formatted B11 edit and a reason-only change as one numeric patch', async () => {
    let flush: (() => Promise<void>) | undefined;
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={(nextFlush) => { flush = nextFlush; }}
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

  it('shows the cell when the native adapter refuses an unparseable numeric edit', async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <GridWorkspace
          onRegisterFlush={() => undefined}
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
});
