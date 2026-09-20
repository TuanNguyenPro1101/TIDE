// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateCatalogue } from '../src/features/templates/TemplateCatalogue';
import { configureApiClient, resetApiClient } from '../src/features/submissions/api';

function response(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

// Template codes that happen to contain a period-like substring ("2026-Q1"),
// per BRIEF-U1: "Do not invent a period axis by parsing template codes: the
// migration's codes happen to contain 2026-Q1, and a screen that reads
// meaning out of a name is wrong the moment someone names a template
// differently." The two templates below share the SAME "2026-Q1" substring,
// so a candidate that groups by a parsed period (instead of template code)
// would wrongly merge them into one group.
const templates = {
  templates: [
    {
      templateId: '00000000-0000-4000-8000-000000000801',
      code: 'CASHFLOW_2026-Q1',
      name: 'Dòng tiền quý',
      versions: [
        { tvId: '00000000-0000-4000-8000-000000000811', versionNo: 1, status: 'RETIRED', publishedAt: '2026-01-01T00:00:00.000Z', issuanceScope: null },
        { tvId: '00000000-0000-4000-8000-000000000812', versionNo: 3, status: 'DRAFT', publishedAt: null, issuanceScope: null },
        { tvId: '00000000-0000-4000-8000-000000000813', versionNo: 2, status: 'PUBLISHED', publishedAt: '2026-02-01T00:00:00.000Z', issuanceScope: null },
      ],
    },
    {
      templateId: '00000000-0000-4000-8000-000000000802',
      code: 'DEBT_2026-Q1',
      name: 'Kế hoạch vay quý',
      versions: [
        { tvId: '00000000-0000-4000-8000-000000000821', versionNo: 1, status: 'PUBLISHED', publishedAt: '2026-01-15T00:00:00.000Z', issuanceScope: null },
      ],
    },
  ],
};

function groupButton(label: string): HTMLElement {
  return screen.getByText(label, { selector: '.grouped-rows__label' }).closest('button')!;
}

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

describe('TemplateCatalogue grouping (BRIEF-U1)', () => {
  it('groups by template code (not a parsed period) and orders versions newest first — rejects grouping by a parsed period', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(templates)));

    render(<TemplateCatalogue onOpenVersion={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Mẫu biểu' });

    // Two groups (one per template code), collapsed by default.
    const cashflowHeader = groupButton('CASHFLOW_2026-Q1 · Dòng tiền quý');
    const debtHeader = groupButton('DEBT_2026-Q1 · Kế hoạch vay quý');
    expect(cashflowHeader.getAttribute('aria-expanded')).toBe('false');
    expect(debtHeader.getAttribute('aria-expanded')).toBe('false');
    // A candidate that grouped by the shared "2026-Q1" substring would merge
    // both templates into a single group — there must be exactly two.
    expect(screen.getAllByText(/2026-Q1/, { selector: '.grouped-rows__label' }).length).toBe(2);

    fireEvent.click(cashflowHeader);
    // Newest version first: 3 (DRAFT), then 2 (PUBLISHED), then 1 (RETIRED).
    const versionCells = screen.getAllByRole('row').slice(1).map((row) => row.querySelector('td:nth-child(3)')?.textContent);
    expect(versionCells).toEqual(['3', '2', '1']);
  });
});
