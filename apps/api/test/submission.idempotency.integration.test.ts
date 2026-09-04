import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitError, SubmissionCommitService } from '../src/submission/commit.service';
import type {
  SubmissionEventIdentity,
  SubmissionRepository,
  SubmissionTransactionRepository,
} from '../src/submission/types';
import { createTestDatabase, type TestDatabase } from './support/test-database';

type CompareAndSetInput = Parameters<SubmissionTransactionRepository['compareAndSetState']>[0];

interface CompareAndSetAttempt {
  readonly input: CompareAndSetInput;
  readonly claimed: boolean;
  readonly durationMs: number;
}

interface TransactionInstrumentation {
  readonly casAttempts?: CompareAndSetAttempt[];
  readonly afterSuccessfulClaim?: () => Promise<void>;
  readonly onReplayLookup?: (value: SubmissionEventIdentity | undefined) => void;
}

function instrumentTransaction(
  transaction: SubmissionTransactionRepository,
  instrumentation: TransactionInstrumentation,
): SubmissionTransactionRepository {
  let eventLookupCount = 0;
  return new Proxy(transaction, {
    get(target, property, receiver) {
      if (property === 'compareAndSetState') {
        return async (input: CompareAndSetInput): Promise<boolean> => {
          const startedAt = process.hrtime.bigint();
          const claimed = await target.compareAndSetState(input);
          const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
          instrumentation.casAttempts?.push({ input, claimed, durationMs });
          if (
            claimed
            && input.from === 'DRAFT'
            && input.to === 'PROCESSING'
            && input.lockTimeoutMs === 250
          ) {
            await instrumentation.afterSuccessfulClaim?.();
          }
          return claimed;
        };
      }
      if (property === 'getSubmissionEventById') {
        return async (eventId: string): Promise<SubmissionEventIdentity | undefined> => {
          const value = await target.getSubmissionEventById(eventId);
          eventLookupCount += 1;
          if (eventLookupCount === 2) instrumentation.onReplayLookup?.(value);
          return value;
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function instrumentRepository(
  repository: SubmissionRepository,
  instrumentation: TransactionInstrumentation,
): SubmissionRepository {
  return {
    withTransaction<T>(callback: (transaction: SubmissionTransactionRepository) => Promise<T>) {
      return repository.withTransaction((transaction) => callback(
        instrumentTransaction(transaction, instrumentation),
      ));
    },
  };
}

/**
 * This is deliberately a cross-tenant collision, not an empty-table check.
 * Both submissions carry different draft figures and tenant B already owns
 * the token. A tenant-A retry must be refused without revealing or changing
 * tenant B's event.
 */
describe('submission idempotency tenant boundary', () => {
  let testDatabase: TestDatabase;
  const tenantB = randomUUID();
  const entityB = randomUUID();
  const periodB = randomUUID();
  const scenarioB = randomUUID();
  const templateB = randomUUID();
  const tvB = randomUUID();
  const submissionB = randomUUID();
  const token = randomUUID();

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${tenantB}::uuid, ${'IDEMPOTENCY_OTHER'} , ${'Idempotency other tenant'})
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${entityB}::uuid, ${tenantB}::uuid, 'OTHER_UNIT', 'Other unit', 'MEMBER_UNIT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO period (
        period_id, tenant_id, grain, code, start_date, end_date, fiscal_year
      ) VALUES (
        ${periodB}::uuid, ${tenantB}::uuid, 'MONTH', '2026-OTHER',
        DATE '2026-01-01', DATE '2026-01-31', 2026
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO scenario (scenario_id, tenant_id, code, kind, version_no)
      VALUES (${scenarioB}::uuid, ${tenantB}::uuid, 'PLAN', 'PLAN', 1)
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template (template_id, tenant_id, code, name)
      VALUES (${templateB}::uuid, ${tenantB}::uuid, 'IDEMPOTENCY_FORM', 'Idempotency form')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO template_version (
        tv_id, template_id, tenant_id, version_no, status
      ) VALUES (${tvB}::uuid, ${templateB}::uuid, ${tenantB}::uuid, 1, 'DRAFT')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission (
        submission_id, tenant_id, tv_id, entity_id, period_id, scenario_id, state
      ) VALUES (
        ${submissionB}::uuid, ${tenantB}::uuid, ${tvB}::uuid, ${entityB}::uuid,
        ${periodB}::uuid, ${scenarioB}::uuid, 'DRAFT'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${submissionB}::uuid, 'TEST', 'A1', ${tenantB}::uuid, '222', 'NUMBER', 'tenant-b'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${SEED_IDS.submissions.unitA}::uuid, 'TEST', 'A1', ${SEED_IDS.tenant}::uuid,
        '111', 'NUMBER', 'tenant-a'
      )
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO submission_event (
        event_id, submission_id, tenant_id, from_state, to_state, actor, comment
      ) VALUES (
        ${token}::uuid, ${submissionB}::uuid, ${tenantB}::uuid,
        'DRAFT', 'PROCESSING', 'tenant-b-actor', NULL
      )
    `.execute(testDatabase.database);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('refuses a colliding token across tenants while both figures remain distinct', async () => {
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    const service = new SubmissionCommitService(
      repository,
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The collision must be rejected before recalculation.'); },
    );

    await expect(service.claimProcessing(
      SEED_IDS.submissions.unitA,
      { userId: 'tenant-a-actor', entityId: SEED_IDS.unitA },
      undefined,
      token,
    )).rejects.toMatchObject({ code: 'CONFLICT' } satisfies Partial<SubmissionCommitError>);

    const { rows } = await sql<{
      tenant_id: string;
      submission_id: string;
      raw_value: string;
      state: string;
    }>`
      SELECT s.tenant_id, s.submission_id, c.raw_value, s.state
        FROM submission s
        JOIN submission_cell_value c
          ON c.submission_id = s.submission_id
         AND c.tenant_id = s.tenant_id
         AND c.sheet_name = 'TEST'
         AND c.cell_ref = 'A1'
       WHERE s.submission_id IN (${SEED_IDS.submissions.unitA}::uuid, ${submissionB}::uuid)
       ORDER BY s.tenant_id
    `.execute(testDatabase.database);

    expect(rows).toEqual([
      {
        tenant_id: SEED_IDS.tenant,
        submission_id: SEED_IDS.submissions.unitA,
        raw_value: '111',
        state: 'DRAFT',
      },
      {
        tenant_id: tenantB,
        submission_id: submissionB,
        raw_value: '222',
        state: 'DRAFT',
      },
    ]);

    const { rows: events } = await sql<{ tenant_id: string; submission_id: string }>`
      SELECT tenant_id, submission_id
        FROM submission_event
       WHERE event_id = ${token}::uuid
    `.execute(testDatabase.database);
    expect(events).toEqual([{ tenant_id: tenantB, submission_id: submissionB }]);
  });

  it('replays the winning claim after a 400 ms PostgreSQL lock timeout', async () => {
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    let releaseWinner!: () => void;
    const winnerBarrier = new Promise<void>((resolve) => { releaseWinner = resolve; });
    let resolveWinnerCas!: () => void;
    let winnerClaimed = false;
    const winnerCasReached = new Promise<void>((resolve) => { resolveWinnerCas = resolve; });
    const winnerRepository = instrumentRepository(repository, {
      afterSuccessfulClaim: async () => {
        if (winnerClaimed) return;
        winnerClaimed = true;
        resolveWinnerCas();
        await winnerBarrier;
      },
    });
    const winnerService = new SubmissionCommitService(
      winnerRepository,
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The claim race must not load the workbook.'); },
    );
    const loserAttempts: CompareAndSetAttempt[] = [];
    let replayLookupValue: SubmissionEventIdentity | undefined;
    let replayLookupObserved = false;
    let resolveReplayLookup!: () => void;
    const replayLookup = new Promise<void>((resolve) => { resolveReplayLookup = resolve; });
    const loserRepository = instrumentRepository(repository, {
      casAttempts: loserAttempts,
      onReplayLookup: (value) => {
        replayLookupObserved = true;
        replayLookupValue = value;
        resolveReplayLookup();
      },
    });
    const loserService = new SubmissionCommitService(
      loserRepository,
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The claim race must not load the workbook.'); },
    );
    const concurrentToken = randomUUID();
    const winner = winnerService.claimProcessing(
      SEED_IDS.submissions.unitA,
      { userId: 'tenant-a-actor', entityId: SEED_IDS.unitA },
      undefined,
      concurrentToken,
    );
    await winnerCasReached;
    expect(winnerClaimed).toBe(true);

    const loser = loserService.claimProcessing(
      SEED_IDS.submissions.unitA,
      { userId: 'tenant-a-actor', entityId: SEED_IDS.unitA },
      undefined,
      concurrentToken,
    );

    await replayLookup;
    const lockAttempts = loserAttempts.filter((attempt) => (
      attempt.input.from === 'DRAFT'
      && attempt.input.to === 'PROCESSING'
      && attempt.input.lockTimeoutMs === 250
    ));
    expect(lockAttempts).toHaveLength(2);
    expect(lockAttempts.every((attempt) => !attempt.claimed && attempt.durationMs >= 200)).toBe(true);
    expect(replayLookupObserved).toBe(true);
    expect(replayLookupValue).toBeUndefined();
    console.log(
      `F63_BARRIER=winner CAS returned true before event insert; winner held=${winnerClaimed}`,
    );
    console.log(
      `F63_LOSER_EXHAUSTED_BOTH=YES attempts=${lockAttempts.length}`
      + ` durationsMs=${lockAttempts.map((attempt) => attempt.durationMs.toFixed(1)).join(',')}`
      + ` winnerHeld=${winnerClaimed}`,
    );
    console.log(`F63_LOOKUP_VALUE=${String(replayLookupValue)}`);

    releaseWinner();
    try {
      await loser;
      throw new Error('F63 loser unexpectedly replayed after an absent event lookup.');
    } finally {
      const winnerResult = await winner;
      expect(winnerResult.kind).toBe('CLAIMED');
      expect(winnerResult.result.event?.eventId).toBe(concurrentToken);

      const { rows: events } = await sql<{
        event_id: string;
        submission_id: string;
        tenant_id: string;
        from_state: string;
        to_state: string;
        actor: string;
        comment: string | null;
      }>`
        SELECT event_id, submission_id, tenant_id, from_state, to_state, actor, comment
          FROM submission_event
         WHERE event_id = ${concurrentToken}::uuid
           AND tenant_id = ${SEED_IDS.tenant}::uuid
      `.execute(testDatabase.database);
      expect(events).toEqual([{
        event_id: concurrentToken,
        submission_id: SEED_IDS.submissions.unitA,
        tenant_id: SEED_IDS.tenant,
        from_state: 'DRAFT',
        to_state: 'PROCESSING',
        actor: 'tenant-a-actor',
        comment: null,
      }]);
      console.log(`F63_WINNER_COMMITTED_MATCHING=YES event=${concurrentToken}`);
    }
  });
});
