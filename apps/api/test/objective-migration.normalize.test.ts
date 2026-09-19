/**
 * Field normalization (BRIEF-M7a.md, "Field normalization"). Pure unit
 * tests, no workbook needed.
 *
 * Fixture -> wrong implementation it rejects:
 * - "ĐẠT maps to Đạt; Chưa đạt and 0 stay unmapped" -> guessing a meaning
 *   for text that is not an exact (case/NFC-insensitive) match.
 * - quarter month-end dates -> hardcoding 30/31 instead of computing per
 *   month, and getting February (28 in 2026, a non-leap year) wrong.
 * - date anomaly cases -> silently dropping or fabricating a date instead
 *   of keeping the row and flagging it.
 */
import { describe, expect, it } from 'vitest';

import { normalizeDate, normalizeStatus, quarterAllowedDates } from '../src/objective-migration/normalize';

describe('normalizeStatus', () => {
  it('maps ĐẠT (different case) to the canonical Đạt, keeping the raw original text', () => {
    const result = normalizeStatus('ĐẠT');
    expect(result.status).toBe('Đạt');
    expect(result.raw).toBe('ĐẠT');
  });

  it('maps trimmed whitespace and different case for a multi-word status', () => {
    const result = normalizeStatus('  đang thực hiện  ');
    expect(result.status).toBe('Đang thực hiện');
    expect(result.raw).toBe('đang thực hiện');
  });

  it('does not map "Chưa đạt" — it is not in objectiveStatusCodes, so it must stay unmapped with its raw text', () => {
    const result = normalizeStatus('Chưa đạt');
    expect(result.status).toBeNull();
    expect(result.raw).toBe('Chưa đạt');
  });

  it('does not map "0" to anything', () => {
    const result = normalizeStatus('0');
    expect(result.status).toBeNull();
    expect(result.raw).toBe('0');
  });

  it('an empty status stays unmapped with empty raw text', () => {
    const result = normalizeStatus('   ');
    expect(result.status).toBeNull();
    expect(result.raw).toBe('');
  });
});

describe('quarterAllowedDates', () => {
  it('2026-Q1 is Jan 31 / Feb 28 (2026 is not a leap year) / Mar 31', () => {
    expect(quarterAllowedDates('2026-Q1')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });

  it('2026-Q2 is Apr 30 / May 31 / Jun 30', () => {
    expect(quarterAllowedDates('2026-Q2')).toEqual(['2026-04-30', '2026-05-31', '2026-06-30']);
  });

  it('a leap year Q1 gets Feb 29 (2028 is a leap year) — rejects a hardcoded 28', () => {
    expect(quarterAllowedDates('2028-Q1')).toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('rejects a quarter code that is not YYYY-Qn', () => {
    expect(() => quarterAllowedDates('Q1-2026')).toThrow();
  });
});

describe('normalizeDate', () => {
  const allowed = quarterAllowedDates('2026-Q1');

  it('reads an Excel date serial and accepts one of the quarter\'s allowed dates', () => {
    // 46053 is the Excel serial for 2026-01-31 (verified against the real
    // workbook's cells during BRIEF-M7a.md's probe).
    const result = normalizeDate({ t: 'n', v: 46053 }, allowed);
    expect(result.iso).toBe('2026-01-31');
    expect(result.anomaly).toBe(false);
  });

  it('reads dd/mm/yyyy text and accepts it', () => {
    const result = normalizeDate({ t: 's', v: '28/02/2026' }, allowed);
    expect(result.iso).toBe('2026-02-28');
    expect(result.anomaly).toBe(false);
  });

  it('a parseable date outside the quarter\'s three allowed dates is kept and flagged as an anomaly', () => {
    const result = normalizeDate({ t: 's', v: '15/01/2026' }, allowed);
    expect(result.iso).toBe('2026-01-15');
    expect(result.anomaly).toBe(true);
  });

  it('an unparseable value is kept (iso null) and flagged as an anomaly, not thrown away', () => {
    const result = normalizeDate({ t: 's', v: 'không rõ' }, allowed);
    expect(result.iso).toBeNull();
    expect(result.anomaly).toBe(true);
    expect(result.raw).toBe('không rõ');
  });

  it('a blank cell is an anomaly, not a valid date', () => {
    const result = normalizeDate(undefined, allowed);
    expect(result.iso).toBeNull();
    expect(result.anomaly).toBe(true);
  });
});
