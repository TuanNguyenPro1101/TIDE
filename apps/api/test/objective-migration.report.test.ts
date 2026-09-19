/**
 * `reconciliation.md` content (BRIEF-M7a.md, Deliverables). Checks the
 * report carries every mandatory section with real numbers, in Vietnamese.
 */
import { describe, expect, it } from 'vitest';

import type { QuarterClassification } from '../src/objective-migration/classifier';
import { buildReconciliationReport, type RegisterMissingRow } from '../src/objective-migration/report';

function emptyQuarter(overrides: Partial<QuarterClassification>): QuarterClassification {
  return {
    quarter: '2026-Q1',
    input: 0,
    kept: [],
    dropped: [],
    distinctCodes: 0,
    multiBlockCodes: 0,
    affectedRows: 0,
    unitShares: [],
    measureMultiples: [],
    dateAnomalies: [],
    unmappedStatuses: [],
    malformedCodes: [],
    ...overrides,
  };
}

describe('buildReconciliationReport', () => {
  it('states the totals line as input = kept + dropped, with the three real numbers', () => {
    const md = buildReconciliationReport(
      [
        emptyQuarter({
          quarter: '2026-Q1',
          input: 10,
          kept: Array.from({ length: 7 }, () => ({} as never)),
          dropped: Array.from({ length: 3 }, () => ({} as never)),
        }),
      ],
      [[]],
    );
    expect(md).toContain('10 = 7 + 3');
  });

  it('lists the share table for a unit with a multi-block code, and the dropped rows with their replacement', () => {
    const md = buildReconciliationReport(
      [
        emptyQuarter({
          unitShares: [
            { quarter: '2026-Q1', unit: 'UNITA', multiBlockCodes: 22, distinctCodes: 28, share: 22 / 28, classification: 'RESUBMISSION' },
          ],
          dropped: [
            { quarter: '2026-Q1', code: 'TC-UNITA-01', sourceRow: 12, date: '2026-01-31', status: 'Đang thực hiện', statusRaw: 'Đang thực hiện', replacedByRow: 40 },
          ],
        }),
      ],
      [[]],
    );
    expect(md).toContain('UNITA');
    expect(md).toContain('22/28');
    expect(md).toContain('RESUBMISSION');
    expect(md).toContain('TC-UNITA-01');
    expect(md).toContain('12');
    expect(md).toContain('40');
  });

  it('lists a code with more than one measure, and its per-measure source rows', () => {
    const md = buildReconciliationReport(
      [
        emptyQuarter({
          measureMultiples: [{ quarter: '2026-Q1', code: 'NB-UNITB-01', unit: 'UNITB', measureCount: 2, sourceRowsByMeasure: [[5, 6, 7], [8, 9, 10]] }],
        }),
      ],
      [[]],
    );
    expect(md).toContain('NB-UNITB-01');
    expect(md).toContain('2');
    expect(md).toContain('5, 6, 7');
    expect(md).toContain('8, 9, 10');
  });

  it('lists date anomalies and unmapped statuses, including a blank status labeled', () => {
    const md = buildReconciliationReport(
      [
        emptyQuarter({
          dateAnomalies: [{ quarter: '2026-Q1', code: 'TC-X-01', sourceRow: 9, raw: '15/06/2026' }],
          unmappedStatuses: [
            { quarter: '2026-Q1', raw: 'Chưa đạt', count: 3 },
            { quarter: '2026-Q1', raw: '0', count: 59 },
            { quarter: '2026-Q1', raw: '', count: 156 },
          ],
        }),
      ],
      [[]],
    );
    expect(md).toContain('TC-X-01');
    expect(md).toContain('15/06/2026');
    expect(md).toContain('Chưa đạt');
    expect(md).toContain('3');
    expect(md).toMatch(/\|\s*0\s*\|\s*59\s*\|/);
    expect(md).toContain('(trống)');
    expect(md).toContain('156');
  });

  it('lists codes absent from the register', () => {
    const registerMissing: RegisterMissingRow[] = [{ quarter: '2026-Q1', code: 'NB-UNITX-10', sourceRows: [431] }];
    const md = buildReconciliationReport([emptyQuarter({})], [registerMissing]);
    expect(md).toContain('NB-UNITX-10');
    expect(md).toContain('431');
  });

  it('lists malformed codes', () => {
    const md = buildReconciliationReport(
      [emptyQuarter({ malformedCodes: [{ quarter: '2026-Q1', code: 'BADCODE-01', sourceRows: [4, 9] }] })],
      [[]],
    );
    expect(md).toContain('BADCODE-01');
    expect(md).toContain('4, 9');
  });

  it('states rulings 9 and 10 in Vietnamese prose', () => {
    const md = buildReconciliationReport([emptyQuarter({})], [[]]);
    expect(md).toContain('Quy tắc 9');
    expect(md).toContain('Quy tắc 10');
    expect(md).toMatch(/[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệ]/); // is Vietnamese text, not a placeholder
  });

  it('says so when a section has nothing to list, instead of an empty table', () => {
    const md = buildReconciliationReport([emptyQuarter({})], [[]]);
    expect(md).toContain('Không có');
  });
});
