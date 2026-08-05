import { afterEach, describe, expect, it, vi } from 'vitest';

import { patchDraftCells } from '../src/features/submissions/api';

const submissionId = '00000000-0000-4000-8000-000000000901';

describe('submission API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends many edited cells and their reasons in one request', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        submissionId,
        cells: [
          {
            sheetName: 'Cash Flow',
            cellRef: 'B10',
            rawValue: '100',
            valueType: 'NUMBER',
            updatedBy: 'dev-user',
            updatedAt: '2026-01-31T08:00:00.000Z',
          },
          {
            sheetName: 'Cash Flow',
            cellRef: 'B11',
            rawValue: '200',
            valueType: 'NUMBER',
            updatedBy: 'dev-user',
            updatedAt: '2026-01-31T08:00:00.000Z',
          },
        ],
        updatedAt: '2026-01-31T08:00:00.000Z',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await patchDraftCells({
      submissionId,
      cells: [
        { sheetName: 'Cash Flow', cellRef: 'B10', rawValue: '100', valueType: 'NUMBER' },
        {
          sheetName: 'Cash Flow',
          cellRef: 'B11',
          rawValue: '200',
          valueType: 'NUMBER',
          reason: 'Đơn vị đã đối chiếu số liệu.',
        },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      submissionId,
      cells: [
        { sheetName: 'Cash Flow', cellRef: 'B10', rawValue: '100', valueType: 'NUMBER' },
        {
          sheetName: 'Cash Flow',
          cellRef: 'B11',
          rawValue: '200',
          valueType: 'NUMBER',
          reason: 'Đơn vị đã đối chiếu số liệu.',
        },
      ],
    });
  });
});
