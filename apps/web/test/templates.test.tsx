// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authoredTemplateDocumentSchema } from '@tide/shared';
import { configureApiClient, resetApiClient } from '../src/features/submissions/api';

vi.mock('@tide/grid', () => ({
  Grid: ({ markedCells = [], onCellsChanged, onSelectionChanged, readOnly, selectedCell, workbook }: {
    markedCells?: readonly { sheet: string; row: number; col: number }[];
    onCellsChanged?: (cells: readonly { addr: { sheet: string; row: number; col: number }; value: string }[]) => void;
    onSelectionChanged?: (address: { sheet: string; row: number; col: number }) => void;
    readOnly?: boolean;
    selectedCell?: { sheet: string; row: number; col: number } | null;
    workbook?: { sheets: readonly { cells: readonly { value?: unknown }[] }[] };
  }) => (
    <div data-read-only={readOnly ? 'true' : 'false'} data-testid="template-grid">
      <button data-testid="select-cell" onClick={() => onSelectionChanged?.({ sheet: 'Sheet A', row: 0, col: 1 })} type="button" />
      <button data-testid="emit-new-cell" onClick={() => onCellsChanged?.([{ addr: { sheet: 'Sheet A', row: 1, col: 2 }, value: 'Ô mới' }])} type="button" />
      <button data-testid="emit-selected-cell" onClick={() => onCellsChanged?.([{ addr: { sheet: 'Sheet A', row: 0, col: 1 }, value: 'Ô đã chọn' }])} type="button" />
      <output data-testid="marked-cells">{markedCells.map((cell) => `${cell.sheet}:${cell.row}:${cell.col}`).join(',')}</output>
      <output data-testid="selected-cell">{selectedCell ? `${selectedCell.sheet}:${selectedCell.row}:${selectedCell.col}` : ''}</output>
      <output data-testid="grid-values">{workbook?.sheets.flatMap((sheet) => sheet.cells.map((cell) => String(cell.value ?? ''))).join('|')}</output>
    </div>
  ),
}));

import { TemplateCatalogue } from '../src/features/templates/TemplateCatalogue';
import { TemplateEditor } from '../src/features/templates/TemplateEditor';

const ids = {
  template: '00000000-0000-4000-8000-000000000701',
  tv: '00000000-0000-4000-8000-000000000702',
  indicator: '00000000-0000-4000-8000-000000000703',
  indicatorTwo: '00000000-0000-4000-8000-000000000704',
  tuple: '00000000-0000-4000-8000-000000000705',
  tupleTwo: '00000000-0000-4000-8000-000000000708',
  entity: '00000000-0000-4000-8000-000000000706',
  quarter: '00000000-0000-4000-8000-000000000707',
} as const;

const catalogue = {
  indicators: [{
    indicatorId: ids.indicator,
    code: 'IND_A',
    name: 'Chỉ tiêu A',
    aggMethod: 'SUM',
    inputMode: 'INPUT',
    valueType: 'MONEY',
    unit: 'VND',
    signConvention: 'NATURAL',
    parentId: null,
    components: [],
  }, {
    indicatorId: ids.indicatorTwo,
    code: 'IND_B',
    name: 'Chỉ tiêu B',
    aggMethod: 'SUM',
    inputMode: 'INPUT',
    valueType: 'MONEY',
    unit: 'VND',
    signConvention: 'NATURAL',
    parentId: null,
    components: [],
  }],
  currencies: [{ code: 'VND', minorUnit: 0, name: 'Đồng Việt Nam' }, { code: 'USD', minorUnit: 2, name: 'Đô la Mỹ' }],
  dimensionTuples: [
    { tupleId: ids.tuple, signature: 'DEFAULT' },
    { tupleId: ids.tupleTwo, signature: 'SECOND' },
  ],
};

const document = authoredTemplateDocumentSchema.parse({
  sheets: [{
    name: 'Sheet A',
    cells: [
      { addr: { sheet: 'Sheet A', row: 0, col: 0 }, value: 'Nhãn', locked: false },
      { addr: { sheet: 'Sheet A', row: 0, col: 1 }, value: null, locked: false },
    ],
  }],
  bindings: [{
    sheetName: 'Sheet A',
    cellRef: 'B1',
    direction: 'READ',
    indicatorId: ids.indicator,
    dimTupleId: ids.tuple,
    periodOffset: 0,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: null,
    currencyCode: null,
  }],
  bands: [{
    sheetName: 'Sheet A',
    anchorCellRef: 'B1',
    direction: 'READ',
    indicatorId: ids.indicator,
    dimTupleId: ids.tuple,
    periodOffset: 0,
    entityScope: 'SELF',
    inputMode: 'INPUT_ONLY',
    sourceType: 'INPUT',
    componentKey: null,
    currencyCode: null,
    axes: [
      { direction: 'ROW', field: 'periodOffset', values: [0, 1] },
      { direction: 'COLUMN', field: 'currencyCode', values: ['VND', 'USD'] },
    ],
  }],
});

const generatedBandDocument = authoredTemplateDocumentSchema.parse({
  ...document,
  bands: [{
    ...document.bands?.[0],
    periodGrain: 'MONTH',
    axes: [
      ...(document.bands?.[0]?.axes ?? []),
      { direction: 'ROW', field: 'dimTupleId', values: [ids.tuple, ids.tupleTwo] },
    ],
  }],
});

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function version(
  status: 'DRAFT' | 'PUBLISHED' | 'RETIRED' = 'DRAFT',
  sourceDocument = document,
) {
  return { tvId: ids.tv, templateId: ids.template, versionNo: 2, status, document: sourceDocument };
}

function setupFetch(
  status: 'DRAFT' | 'PUBLISHED' | 'RETIRED' = 'DRAFT',
  sourceDocument = document,
) {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(response(version(status, sourceDocument)))
    .mockResolvedValueOnce(response(catalogue))
    .mockResolvedValueOnce(response(administration));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function setupCatalogueFetch() {
  const fetchMock = vi.fn().mockResolvedValueOnce(response({
    templates: [{
      templateId: ids.template,
      code: 'FORM_A',
      name: 'Mẫu A',
      versions: [{ tvId: ids.tv, versionNo: 1, status: 'DRAFT', publishedAt: null, issuanceScope: null }],
    }],
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const administration = {
  entities: [{
    entityId: ids.entity,
    code: 'ENTITY_M5B',
    name: 'Entity M5B',
    entityType: 'MEMBER_UNIT',
    validFrom: '2026-01-01',
    validTo: null,
  }],
  hierarchyVersions: [],
  users: [],
  periods: [{
    periodId: ids.quarter,
    grain: 'QUARTER',
    code: '2026-Q1',
    startDate: '2026-01-01',
    endDate: '2026-03-31',
    fiscalYear: 2026,
    parentPeriodId: null,
    isClosed: false,
  }],
  workingCalendar: [],
  scenarios: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetApiClient();
});

beforeEach(() => {
  configureApiClient({
    baseUrl: '/api',
    getAccessToken: () => 'test-token',
    onUnauthorized: vi.fn(),
    onAuthUnavailable: vi.fn(),
  });
});

describe('template designer', () => {
  it('creates a new empty template and opens its first draft', async () => {
    const fetchMock = setupCatalogueFetch();
    const newTvId = '00000000-0000-4000-8000-000000000706';
    fetchMock.mockResolvedValueOnce(response({
      tvId: newTvId,
      templateId: '00000000-0000-4000-8000-000000000707',
      versionNo: 1,
      status: 'DRAFT',
      document: { sheets: [{ name: 'SCREEN_CREATED', cells: [] }], bindings: [], bands: [] },
    }, 201));
    const onOpenVersion = vi.fn();

    render(<TemplateCatalogue onOpenVersion={onOpenVersion} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mẫu biểu' }));
    fireEvent.change(screen.getByLabelText('Mã mẫu biểu mới'), { target: { value: 'SCREEN_CREATED' } });
    fireEvent.change(screen.getByLabelText('Tên mẫu biểu mới'), { target: { value: 'SCREEN_CREATED_NAME' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo và mở bản nháp' }));

    await waitFor(() => expect(onOpenVersion).toHaveBeenCalledWith(newTvId));
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))).toEqual({
      code: 'SCREEN_CREATED',
      name: 'SCREEN_CREATED_NAME',
    });
  });

  it('shows a duplicate-code error on the code field', async () => {
    const fetchMock = setupCatalogueFetch();
    fetchMock.mockResolvedValueOnce(response({
      error: {
        code: 'TEMPLATE_CODE_EXISTS',
        messageKey: 'binding.error.templateCodeExists',
        params: { code: 'FORM_A' },
      },
    }, 409));

    render(<TemplateCatalogue onOpenVersion={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mẫu biểu' }));
    fireEvent.change(screen.getByLabelText('Mã mẫu biểu mới'), { target: { value: 'FORM_A' } });
    fireEvent.change(screen.getByLabelText('Tên mẫu biểu mới'), { target: { value: 'OTHER_NAME' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo và mở bản nháp' }));

    expect(await screen.findByText('Mã mẫu biểu này đã tồn tại. Hãy chọn mã khác.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /Mã mẫu biểu mới/ }).getAttribute('aria-describedby'))
      .toBe('new-template-code-error');
  });

  it('round-trips a two-axis band through save and publish without UUID inputs', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ tvId: ids.tv, savedAt: '2026-02-01T00:00:00.000Z' }));
    fetchMock.mockResolvedValueOnce(response({ tvId: ids.tv, status: 'PUBLISHED', workbookFileId: 'workbook-1', bindingCount: 4, platformCallCount: 0 }));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const saveBody = JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body));
    expect(saveBody.bands).toEqual(document.bands);

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    const publishBody = JSON.parse(String((fetchMock.mock.calls[4] as [string, RequestInit])[1].body));
    expect(publishBody.bands).toEqual(document.bands);
    expect(publishBody.bindings).toEqual(document.bindings);
  });

  it('round-trips generated month grain and tuple axes through the existing band editor', async () => {
    const fetchMock = setupFetch('DRAFT', generatedBandDocument);
    fetchMock.mockResolvedValueOnce(response({ tvId: ids.tv, savedAt: '2026-02-01T00:00:00.000Z' }));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở phiên bản' }));

    expect((screen.getByLabelText('Grain kỳ') as HTMLSelectElement).value).toBe('MONTH');
    expect((screen.getAllByLabelText('Thuộc tính thay đổi').at(-1) as HTMLSelectElement | undefined)?.value)
      .toBe('dimTupleId');
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật dải' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const saveBody = JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body));
    expect(saveBody.bands).toEqual(generatedBandDocument.bands);
  });

  it('echoes parsed period offsets as a visible list', async () => {
    setupFetch();

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở phiên bản' }));

    expect(screen.getByTestId('template-axis-parsed-values').textContent)
      .toContain('0 · 1');
  });

  it('persists a newly authored cell from the grid before binding and publish', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ tvId: ids.tv, savedAt: '2026-02-01T00:00:00.000Z' }));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByTestId('emit-new-cell'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const saveBody = JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body));
    expect(saveBody.sheets[0].cells).toContainEqual({
      addr: { sheet: 'Sheet A', row: 1, col: 2 },
      value: 'Ô mới',
    });
  });

  it('materialises a blank selected cell before its first edit', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ tvId: ids.tv, savedAt: '2026-02-01T00:00:00.000Z' }));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByTestId('select-cell'));
    fireEvent.click(screen.getByTestId('emit-selected-cell'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const saveBody = JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body));
    expect(saveBody.sheets[0].cells).toContainEqual({
      addr: { sheet: 'Sheet A', row: 0, col: 1 },
      locked: false,
      value: 'Ô đã chọn',
    });
  });

  it('marks the located cell and renders the translated issue returned by publish', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ issues: [{
      severity: 'ERROR',
      code: 'BINDING_ADDRESS_INVALID',
      sheetName: 'Sheet A',
      cellRef: 'B1',
      messageKey: 'binding.publish.bindingAddressInvalid',
      params: {},
    }] }, 422));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));

    expect(await screen.findByText('Địa chỉ ô không hợp lệ.')).toBeTruthy();
    expect(screen.getByTestId('marked-cells').textContent).toBe('Sheet A:0:1');
  });

  it('keeps the selected cell visible after publish returns a located issue', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ issues: [{
      severity: 'ERROR',
      code: 'BINDING_ADDRESS_INVALID',
      sheetName: 'Sheet A',
      cellRef: 'B1',
      messageKey: 'binding.publish.bindingAddressInvalid',
      params: {},
    }] }, 422));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByTestId('select-cell'));
    expect(screen.getByTestId('selected-cell').textContent).toBe('Sheet A:0:1');

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));

    await screen.findByText('Địa chỉ ô không hợp lệ.');
    expect(screen.getByTestId('selected-cell').textContent).toBe('Sheet A:0:1');
  });

  it('explains why adding a band is disabled before a cell is selected', async () => {
    setupFetch();

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });

    expect(screen.getByRole('button', { name: 'Thêm dải' }).getAttribute('disabled')).not.toBeNull();
    expect(screen.getByText('Hãy chọn một ô trên biểu mẫu trước khi thêm dải.')).toBeTruthy();
  });

  it('marks an issue for a cell absent from the workbook with a visible indicator', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ issues: [{
      severity: 'ERROR',
      code: 'BINDING_ADDRESS_INVALID',
      sheetName: 'Missing sheet',
      cellRef: 'Z99',
      messageKey: 'binding.publish.bindingAddressInvalid',
      params: {},
    }] }, 422));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));

    expect(await screen.findByText('Ô này không có trong biểu mẫu nên không thể tô dấu trên lưới.')).toBeTruthy();
    expect(screen.getByTestId('marked-cells').textContent).toBe('');
  });

  it('keeps published versions read-only and offers no draft actions', async () => {
    setupFetch('PUBLISHED');

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    expect(screen.getByText('Đã phát hành · chỉ xem')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lưu bản nháp' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Phát hành' })).toBeNull();
    expect(screen.getByTestId('template-grid').getAttribute('data-read-only')).toBe('true');
  });

  it('persists presentation controls on the selected cell and column', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({ tvId: ids.tv, savedAt: '2026-02-01T00:00:00.000Z' }));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.click(screen.getByTestId('select-cell'));
    fireEvent.change(screen.getByLabelText('Định dạng số'), { target: { value: '#,##0.00' } });
    fireEvent.change(screen.getByLabelText('Độ rộng cột (px)'), { target: { value: '240' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const saveBody = JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body));
    expect(saveBody.sheets[0].cells.find((cell: { addr: { col: number } }) => cell.addr.col === 1).numberFormat).toBe('#,##0.00');
    expect(saveBody.sheets[0].columnWidths['1']).toBe(240);
  });

  it('generates from the human entity and quarter controls, then reloads the published source row', async () => {
    const fetchMock = setupFetch();
    fetchMock.mockResolvedValueOnce(response({
      tvId: ids.tv,
      status: 'PUBLISHED',
      workbookFileId: 'objective-result-workbook',
      entityId: ids.entity,
      yearPeriodId: '00000000-0000-4000-8000-000000000708',
      quarterPeriodId: ids.quarter,
      objectiveCount: 2,
      bindingCount: 18,
    }));
    fetchMock.mockResolvedValueOnce(response({
      ...version('PUBLISHED'),
      document: {
        ...document,
        sheets: [{
          ...document.sheets[0]!,
          cells: [...document.sheets[0]!.cells, {
            addr: { sheet: 'Sheet A', row: 2, col: 6 },
            value: 'DISTINCTIVE_SOURCE_ROW',
            locked: true,
          }],
        }],
      },
    }));

    render(<TemplateEditor onBack={vi.fn()} onOpenSubmissions={vi.fn()} tvId={ids.tv} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu · phiên bản 2' });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Đơn vị tạo biểu mẫu kết quả' }), {
      target: { value: ids.entity },
    });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Kỳ quý tạo biểu mẫu kết quả' }), {
      target: { value: ids.quarter },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sinh biểu mẫu kết quả' }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes(`/template-versions/${ids.tv}/objective-result`))).toBe(true));
    const objectiveCall = fetchMock.mock.calls.find(([url]) => String(url).includes(`/template-versions/${ids.tv}/objective-result`));
    expect(objectiveCall?.[0]).toBe(`/api/template-versions/${ids.tv}/objective-result`);
    expect(JSON.parse(String((objectiveCall?.[1] as RequestInit).body))).toEqual({
      entityId: ids.entity,
      quarterPeriodId: ids.quarter,
    });
    await waitFor(() => expect(screen.getByTestId('grid-values').textContent).toContain('DISTINCTIVE_SOURCE_ROW'));
    expect(screen.getByText('Đã phát hành · chỉ xem')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sinh biểu mẫu kết quả' })).toBeNull();
  });
});
