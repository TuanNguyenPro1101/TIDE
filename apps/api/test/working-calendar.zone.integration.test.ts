import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import type { Database } from '@tide/db';
import { sql, type Transaction } from 'kysely';

import {
  calculateWorkingDaysRemaining,
  calculateWorkingDeadline,
  WorkingCalendarUnavailableError,
} from '../src/data/working-calendar';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

// BRIEF-CAL1, Parts A and B. `working_calendar.office_open`/`office_close`
// are wall-clock times in Asia/Ho_Chi_Minh, never the session's own
// TimeZone, and the seeded calendar reaches 2027-01-31 with four extra 2026
// holidays. Every expected literal below is derived by hand against the
// seeded calendar (the arithmetic is in the handback) and independently
// checked with a standalone SQL probe before being committed — never
// computed by calling the function under test.

const SESSION_ZONES = ['UTC', 'Asia/Ho_Chi_Minh'] as const;

describe('working-calendar zone independence and the extended seeded calendar', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  // Runs `fn` inside a transaction with `SET LOCAL TimeZone` pinned to
  // `zone`, and asserts the setting actually took *before* calling `fn` — a
  // `SET LOCAL` issued on the database handle instead of the transaction is
  // silently inert, and every "Hanoi" arm below would then silently test UTC
  // twice. `zone` is one of two hardcoded literals, never external input, so
  // `sql.raw` here is not a parameterisation hole.
  async function underZone<T>(
    zone: (typeof SESSION_ZONES)[number],
    fn: (trx: Transaction<Database>) => Promise<T>,
  ): Promise<T> {
    return testDatabase.database.transaction().execute(async (trx) => {
      await sql`SET LOCAL TimeZone = ${sql.raw(`'${zone}'`)}`.execute(trx);
      const setting = await sql<{ current_setting: string }>`SELECT current_setting('TimeZone')`.execute(trx);
      expect(setting.rows[0]?.current_setting).toBe(zone);
      return fn(trx);
    });
  }

  describe.each(SESSION_ZONES)('under session TimeZone %s', (zone) => {
    // Rejects: the current `AT TIME ZONE 'UTC'` (gives 17:00Z, which prints
    // as the next day in Hanoi); a fix that casts through the session zone
    // (`::timestamptz`) instead of a fixed zone — green under a Hanoi
    // session, red under UTC.
    it('A1 — a same-day 9h SLA from 2026-07-01 lands at 17:00 Hanoi', async () => {
      const dueAt = await underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2026-07-01',
        slaHours: 9,
      }));
      expect(dueAt.toISOString()).toBe('2026-07-01T10:00:00.000Z');
    });

    // Rejects the same two, and ties the fix to the founder's measured row:
    // 01/01 is a holiday; 02, 05, 06, 07, 08/01 give 45h; 3h more on 09/01 is
    // 11:00 Hanoi.
    it('A2 — a 48h SLA from 2026-01-01 lands at 11:00 Hanoi on 2026-01-09', async () => {
      const dueAt = await underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2026-01-01',
        slaHours: 48,
      }));
      expect(dueAt.toISOString()).toBe('2026-01-09T04:00:00.000Z');
    });

    // Rejects *today* taken in UTC: `now` is 2026-09-27T18:00:00Z, which is
    // Mon 28/09 01:00 in Hanoi but still Sun 27/09 in UTC — one extra
    // weekday (28/09) would be counted, giving 25 instead of 24.
    it('A3 — workingDaysRemaining takes "today" in Hanoi, not the session zone', async () => {
      const remaining = await underZone(zone, (trx) => calculateWorkingDaysRemaining(trx, {
        tenantId: SEED_IDS.tenant,
        now: new Date('2026-09-27T18:00:00.000Z'),
        dueAt: new Date('2026-10-31T16:59:59.000Z'),
      }));
      expect(remaining).toBe(24);
    });

    // Rejects *due date* taken in UTC — the arm A3 cannot reach: `dueAt` is
    // 2026-10-29T18:00:00Z, which is Fri 30/10 01:00 in Hanoi but still Thu
    // 29/10 in UTC, one working day short (24 instead of 25).
    it('A4 — workingDaysRemaining takes the due date in Hanoi too', async () => {
      const remaining = await underZone(zone, (trx) => calculateWorkingDaysRemaining(trx, {
        tenantId: SEED_IDS.tenant,
        now: new Date('2026-09-25T05:00:00.000Z'),
        dueAt: new Date('2026-10-29T18:00:00.000Z'),
      }));
      expect(remaining).toBe(25);
    });

    // Rejects a seed without 27/04 (gives 27/04): Giỗ Tổ Hùng Vương moves
    // from Sun 26/04 to Mon 27/04 (Labour Code 2019 art. 111(3)), so an 18h
    // SLA from Fri 24/04 needs a second working day past it.
    it('B1 — Giỗ Tổ Hùng Vương (27/04) extends an 18h SLA from 2026-04-24 to 2026-04-28', async () => {
      const dueAt = await underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2026-04-24',
        slaHours: 18,
      }));
      expect(dueAt.toISOString()).toBe('2026-04-28T10:00:00.000Z');
    });

    // Rejects a seed without 01/09 (gives 01/09), and a seed that took the
    // civil-service swap (31/08 off -> 04/09): the swap is deliberately not
    // seeded, so 31/08 stays a working day and only 01-02/09 are holidays.
    it('B2 — the adjacent National Day holiday (01/09) extends an 18h SLA from 2026-08-31 to 2026-09-03', async () => {
      const dueAt = await underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2026-08-31',
        slaHours: 18,
      }));
      expect(dueAt.toISOString()).toBe('2026-09-03T10:00:00.000Z');
    });

    // Rejects a seed without 24/11 (gives 24/11): Ngày Văn hóa Việt Nam.
    it('B3 — Ngày Văn hóa Việt Nam (24/11) extends an 18h SLA from 2026-11-23 to 2026-11-25', async () => {
      const dueAt = await underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2026-11-23',
        slaHours: 18,
      }));
      expect(dueAt.toISOString()).toBe('2026-11-25T10:00:00.000Z');
    });

    // Rejects a calendar ending 2026-12-31 (`WorkingCalendarUnavailableError`)
    // and a seed that treats 01/01/2027 as working (gives 01/01): the
    // calendar now reaches 2027-01-31 and 2027-01-01 is a public holiday.
    it('B4 — an 18h SLA from 2026-12-31 crosses into 2027 and skips its New Year holiday', async () => {
      const dueAt = await underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2026-12-31',
        slaHours: 18,
      }));
      expect(dueAt.toISOString()).toBe('2027-01-04T10:00:00.000Z');
    });

    // Rejects a seed extended by *any* amount into February 2027 (gives
    // 2027-02-01T10:00:00.000Z): the calendar's real end is 2027-01-31, so a
    // second 9h block starting Fri 29/01 has nowhere to land. B6
    // (issuance.result-deadline.integration.test.ts) alone cannot catch an
    // over-extension, because its due date also happens to be a month-end;
    // this pins the exact boundary.
    it('B7 — the calendar refuses an SLA whose second working day needs February 2027', async () => {
      await expect(underZone(zone, (trx) => calculateWorkingDeadline(trx, {
        tenantId: SEED_IDS.tenant,
        startDate: '2027-01-29',
        slaHours: 18,
      }))).rejects.toBeInstanceOf(WorkingCalendarUnavailableError);
    });
  });
});
