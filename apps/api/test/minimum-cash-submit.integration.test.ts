import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  cellKey,
  type CalcSession,
  type CellAddr,
  type CellDelta,
  type CellValue,
  type CellValueMap,
  type ICalcEngine,
  type LoadOptions,
  type WorkbookDef,
} from '@tide/calc-engine';
import { SEED_IDS, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { DEMO_WORKBOOK, publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitError, SubmissionCommitService } from '../src/submission/commit.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

type ShortfallPlan = {
  readonly closingBelowOffsets?: readonly number[];
  readonly missingBufferOffsets?: readonly number[];
};

interface TestSession extends CalcSession {
  readonly values: Map<string, CellValue>;
  disposed: boolean;
}

/** A submit-only engine fixture with independent closing/buffer values per offset. */
class ShortfallCalcEngine implements ICalcEngine {
  constructor(private readonly plan: ShortfallPlan) {}

  async loadWorkbook(
    _def: WorkbookDef,
    inputs: CellValueMap,
    _options?: LoadOptions,
  ): Promise<CalcSession> {
    return {
      __brand: 'CalcSession',
      values: new Map(inputs),
      disposed: false,
    } as TestSession;
  }

  async setCellValue(session: CalcSession, addr: CellAddr, value: CellValue): Promise<readonly CellDelta[]> {
    const active = this.active(session);
    const key = cellKey(addr);
    const before = active.values.get(key) ?? null;
    active.values.set(key, value);
    return [{ addr, before, after: value }];
  }

  async recalcAll(session: CalcSession): Promise<CellValueMap> {
    const active = this.active(session);
    const below = new Set(this.plan.closingBelowOffsets ?? []);
    const missing = new Set(this.plan.missingBufferOffsets ?? []);
    const key = (row: number, column: number) => cellKey({
      sheet: 'Dòng tiền',
      row: row - 1,
      col: column,
    });
    for (let offset = 0; offset < 6; offset += 1) {
      active.values.set(
        key(26, offset + 1),
        below.has(offset) ? (missing.has(offset) ? -1 : 99) : 100,
      );
      active.values.set(key(28, offset + 1), missing.has(offset) ? null : 100);
    }
    return new Map(active.values);
  }

  getValue(session: CalcSession, addr: CellAddr): CellValue {
    return this.active(session).values.get(cellKey(addr)) ?? null;
  }

  getFormula(): string | null {
    return null;
  }

  dispose(session: CalcSession): void {
    this.active(session).disposed = true;
  }

  private active(session: CalcSession): TestSession {
    const active = session as TestSession;
    if (active.disposed) throw new Error('Fixture session was disposed.');
    return active;
  }
}

type SubmitFixture = {
  readonly submissionId: string;
  readonly entityId: string;
  readonly periodId: string;
  readonly state: 'DRAFT' | 'RETURNED';
};

function fixture(state: SubmitFixture['state'], entityId: string, periodIndex: number): SubmitFixture {
  return {
    submissionId: randomUUID(),
    entityId,
    periodId: SEED_IDS.months2027[periodIndex]!,
    state,
  };
}

async function insertSubmission(database: TideDatabase, item: SubmitFixture): Promise<void> {
  await sql`
    INSERT INTO submission (
      submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id,
      state, due_at, submitted_at, created_at, kind, version_no, is_current
    ) VALUES (
      ${item.submissionId}::uuid, ${SEED_IDS.tenant}::uuid, ${SEED_IDS.templateVersion}::uuid,
      ${item.entityId}::uuid, ${item.periodId}::uuid, ${SEED_IDS.scenarioPlan}::uuid,
      ${item.state}, TIMESTAMPTZ '2026-04-01 08:00:00+00',
      ${item.state === 'DRAFT' ? null : sql`TIMESTAMPTZ '2026-03-31 08:00:00+00'`},
      TIMESTAMPTZ '2026-03-01 08:00:00+00', 'UNIT', 1, TRUE
    )
  `.execute(database);
}

describe('minimum-cash submit control against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let database: TideDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  const fixtures = {
    below: fixture('DRAFT', SEED_IDS.unitA, 0),
    comment: fixture('DRAFT', SEED_IDS.unitA, 1),
    equal: fixture('DRAFT', SEED_IDS.unitA, 2),
    missingBuffer: fixture('DRAFT', SEED_IDS.unitA, 3),
    later: fixture('DRAFT', SEED_IDS.unitA, 4),
    returned: fixture('RETURNED', SEED_IDS.unitB, 0),
  } as const;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    database = testDatabase.database;
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(database, fileStore);
    for (const item of Object.values(fixtures)) {
      await insertSubmission(database, item);
    }
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  function service(plan: ShortfallPlan): SubmissionCommitService {
    return new SubmissionCommitService(
      new PostgresSubmissionRepository(database, SEED_IDS.tenant),
      fileStore,
      () => new ShortfallCalcEngine(plan),
    );
  }

  it('refuses a below-buffer month without a comment and names offset zero', async () => {
    await expect(service({ closingBelowOffsets: [0] }).submit(fixtures.below.submissionId, {
      userId: 'shortfall-preparer',
      entityId: SEED_IDS.unitA,
    })).rejects.toMatchObject({
      code: 'MIN_CASH_COMMENT_REQUIRED',
      params: { periodOffsets: [0] },
    });
  });

  it('accepts the same shortfall with a comment and records it on the event', async () => {
    const result = await service({ closingBelowOffsets: [0] }).submit(fixtures.comment.submissionId, {
      userId: 'shortfall-preparer',
      entityId: SEED_IDS.unitA,
    }, 'Cần giải trình tháng đầu vì dòng tiền thấp hơn định mức.');
    expect(result.event).toMatchObject({
      fromState: 'PROCESSING',
      toState: 'SUBMITTED',
      comment: 'Cần giải trình tháng đầu vì dòng tiền thấp hơn định mức.',
    });
  });

  it('does not require a comment when closing equals the buffer', async () => {
    const result = await service({}).submit(fixtures.equal.submissionId, {
      userId: 'shortfall-preparer',
      entityId: SEED_IDS.unitA,
    });
    expect(result.event?.toState).toBe('SUBMITTED');
  });

  it('does not treat a missing buffer as zero', async () => {
    const result = await service({ closingBelowOffsets: [2], missingBufferOffsets: [2] }).submit(
      fixtures.missingBuffer.submissionId,
      { userId: 'shortfall-preparer', entityId: SEED_IDS.unitA },
    );
    expect(result.event?.toState).toBe('SUBMITTED');
  });

  it('finds a shortfall in a later column instead of reading only the first', async () => {
    await expect(service({ closingBelowOffsets: [4] }).submit(fixtures.later.submissionId, {
      userId: 'shortfall-preparer',
      entityId: SEED_IDS.unitA,
    })).rejects.toMatchObject({
      code: 'MIN_CASH_COMMENT_REQUIRED',
      params: { periodOffsets: [4] },
    });
  });

  it('applies the same rule when resubmitting a returned submission', async () => {
    await expect(service({ closingBelowOffsets: [2] }).submit(fixtures.returned.submissionId, {
      userId: 'shortfall-preparer',
      entityId: SEED_IDS.unitB,
    })).rejects.toMatchObject({
      code: 'MIN_CASH_COMMENT_REQUIRED',
      params: { periodOffsets: [2] },
    });
  });
});
