import { createHash } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { PostgresOpeningBalanceRepository } from '../src/data/opening-balance.repository';
import { OpeningBalanceLoaderService } from '../src/opening-balance/loader.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

const OTHER_TENANT = '00000000-0000-4000-8000-00000000d901';
const OTHER_ENTITY = '00000000-0000-4000-8000-00000000d902';

function uuid(value: string) {
  return sql.raw(`'${value}'::uuid`);
}

function loadInput(input: {
  readonly actor: string;
  readonly approvedBy?: string;
  readonly value: string;
  readonly validFrom: string;
  readonly currencyCode?: string;
  readonly entityId?: string;
  readonly periodId?: string;
}) {
  return {
    tenantId: SEED_IDS.tenant,
    actor: input.actor,
    approvedBy: input.approvedBy ?? 'opening-approver',
    entries: [{
      entityId: input.entityId ?? SEED_IDS.unitA,
      periodId: input.periodId ?? SEED_IDS.januaryDays[0],
      indicatorId: SEED_IDS.indicators.cashOpening,
      scenarioId: SEED_IDS.scenarioPlan,
      dimTupleId: SEED_IDS.emptyTuple,
      fiscalYear: 2026,
      value: input.value,
      currencyCode: input.currencyCode ?? 'VND',
      validFrom: input.validFrom,
      reason: 'Opening balance from the controlled opening statement.',
    }],
  };
}

describe('controlled opening-balance load against PostgreSQL', () => {
  let testDatabase: TestDatabase;
  let loader: OpeningBalanceLoaderService;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    await sql`
      INSERT INTO tenant (tenant_id, code, name)
      VALUES (${uuid(OTHER_TENANT)}, 'OTHER', 'Other Tenant')
    `.execute(testDatabase.database);
    await sql`
      INSERT INTO entity (entity_id, tenant_id, code, name, entity_type, valid_from)
      VALUES (${uuid(OTHER_ENTITY)}, ${uuid(OTHER_TENANT)}, 'OTHER_UNIT', 'Other Unit', 'MEMBER_UNIT', DATE '2026-01-01')
    `.execute(testDatabase.database);
    loader = new OpeningBalanceLoaderService(
      new PostgresOpeningBalanceRepository(testDatabase.database),
    );
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('writes a controlled INPUT with no submission or snapshot, then resolves the newer reload', async () => {
    const first = await loader.load(loadInput({
      actor: 'opening-loader-a',
      value: '1000000000',
      validFrom: '2026-02-01T08:00:00.000Z',
    }));
    const second = await loader.load(loadInput({
      actor: 'opening-loader-b',
      value: '1200000000',
      validFrom: '2026-02-02T08:00:00.000Z',
    }));

    const { rows: facts } = await sql<{
      fact_id: string;
      value_num: string;
      source_type: string;
      component_key: string;
      created_by: string;
      submission_id: string | null;
      snapshot_id: string | null;
    }>`
      SELECT fact_id::text, value_num::text, source_type, component_key, created_by,
             submission_id, snapshot_id
        FROM fact_value
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND entity_id = ${uuid(SEED_IDS.unitA)}
         AND period_id = ${uuid(SEED_IDS.januaryDays[0])}
         AND indicator_id = ${uuid(SEED_IDS.indicators.cashOpening)}
         AND component_key = 'opening-balance'
         AND created_by IN ('opening-loader-a', 'opening-loader-b')
       ORDER BY valid_from
    `.execute(testDatabase.database);
    expect(facts).toHaveLength(2);
    expect(facts.map((fact) => fact.fact_id)).toEqual([first.factIds[0], second.factIds[0]]);
    expect(facts.every((fact) => (
      fact.source_type === 'INPUT'
      && fact.component_key === 'opening-balance'
      && fact.submission_id === null
      && fact.snapshot_id === null
    ))).toBe(true);

    const { rows: [current] } = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_current
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND entity_id = ${uuid(SEED_IDS.unitA)}
         AND period_id = ${uuid(SEED_IDS.januaryDays[0])}
         AND indicator_id = ${uuid(SEED_IDS.indicators.cashOpening)}
         AND scenario_id = ${uuid(SEED_IDS.scenarioPlan)}
         AND dim_tuple_id = ${uuid(SEED_IDS.emptyTuple)}
         AND source_type = 'INPUT'
         AND component_key = 'opening-balance'
    `.execute(testDatabase.database);
    expect(current!.value_num).toBe('1200000000.000000000');
  });

  it('preserves a fractional non-VND native amount as a decimal string', async () => {
    await loader.load(loadInput({
      actor: 'opening-loader-usd',
      approvedBy: 'opening-approver-usd',
      value: '1234567.89',
      currencyCode: 'USD',
      entityId: SEED_IDS.unitB,
      periodId: SEED_IDS.januaryDays[2],
      validFrom: '2026-02-05T08:00:00.000Z',
    }));

    const { rows: [fact] } = await sql<{ value_num: string; currency_code: string }>`
      SELECT value_num::text, currency_code
        FROM fact_value
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND entity_id = ${uuid(SEED_IDS.unitB)}
         AND period_id = ${uuid(SEED_IDS.januaryDays[2])}
         AND created_by = 'opening-loader-usd'
    `.execute(testDatabase.database);
    expect(fact).toEqual({ value_num: '1234567.890000000', currency_code: 'USD' });
  });

  it('keeps NUMERIC(38,9) precision without a JavaScript number boundary', async () => {
    const value = '12345678901234567890.123456789';
    await loader.load(loadInput({
      actor: 'opening-loader-precision',
      approvedBy: 'opening-approver-precision',
      value,
      currencyCode: 'USD',
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.januaryDays[3],
      validFrom: '2026-02-06T08:00:00.000Z',
    }));

    const { rows: [fact] } = await sql<{ value_num: string }>`
      SELECT value_num::text
        FROM fact_value
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND entity_id = ${uuid(SEED_IDS.unitC)}
         AND period_id = ${uuid(SEED_IDS.januaryDays[3])}
         AND created_by = 'opening-loader-precision'
    `.execute(testDatabase.database);
    expect(fact!.value_num).toBe('12345678901234567890.123456789');
  });

  it('rolls back every fact and the audit row when a later coordinate is invalid', async () => {
    const invalidInput = {
      tenantId: SEED_IDS.tenant,
      actor: 'opening-loader-invalid',
      approvedBy: 'opening-approver-invalid',
      entries: [
        loadInput({
          actor: 'ignored',
          value: '800000000',
          validFrom: '2026-02-03T08:00:00.000Z',
          periodId: SEED_IDS.januaryDays[1],
        }).entries[0],
        {
          ...loadInput({
            actor: 'ignored',
            value: '900000000',
            validFrom: '2026-02-03T08:00:00.000Z',
          }).entries[0],
          entityId: OTHER_ENTITY,
        },
      ],
    };

    await expect(loader.load(invalidInput)).rejects.toThrow(/foreign key|violates/i);

    const { rows: [facts] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM fact_value
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND created_by = 'opening-loader-invalid'
    `.execute(testDatabase.database);
    const { rows: [audits] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM audit_log
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND actor = 'opening-loader-invalid'
    `.execute(testDatabase.database);
    expect(Number(facts!.count)).toBe(0);
    expect(Number(audits!.count)).toBe(0);
  });

  it('rejects a schema-invalid row before opening a write transaction', async () => {
    await expect(loader.load({
      ...loadInput({
        actor: 'opening-loader-schema-invalid',
        value: '100',
        validFrom: '2026-02-04T08:00:00.000Z',
      }),
      entries: [{
        ...loadInput({
          actor: 'ignored',
          value: '100',
          validFrom: '2026-02-04T08:00:00.000Z',
        }).entries[0],
        value: 100.5,
      }],
    })).rejects.toThrow(/expected string|invalid/i);
  });

  it('rejects a load without an approver before writing a fact or audit row', async () => {
    const missingApprover = loadInput({
      actor: 'opening-loader-missing-approver',
      value: '100',
      validFrom: '2026-02-07T08:00:00.000Z',
    });
    Reflect.deleteProperty(missingApprover, 'approvedBy');

    await expect(loader.load(missingApprover)).rejects.toThrow(/approvedBy|expected string/i);

    const { rows: [facts] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM fact_value
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND created_by = 'opening-loader-missing-approver'
    `.execute(testDatabase.database);
    const { rows: [audits] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM audit_log
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND actor = 'opening-loader-missing-approver'
    `.execute(testDatabase.database);
    expect(Number(facts!.count)).toBe(0);
    expect(Number(audits!.count)).toBe(0);
  });

  it('rejects an unregistered opening-balance component before writing a fact or audit row', async () => {
    await expect(loader.load({
      ...loadInput({
        actor: 'opening-loader-unregistered',
        approvedBy: 'opening-approver-unregistered',
        value: '100',
        validFrom: '2026-02-08T08:00:00.000Z',
      }),
      entries: [{
        ...loadInput({
          actor: 'ignored',
          value: '100',
          validFrom: '2026-02-08T08:00:00.000Z',
        }).entries[0],
        indicatorId: SEED_IDS.indicators.cashPayments,
      }],
    })).rejects.toThrow(/Opening-balance component is not registered/);

    const { rows: [facts] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM fact_value
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND created_by = 'opening-loader-unregistered'
    `.execute(testDatabase.database);
    const { rows: [audits] } = await sql<{ count: string }>`
      SELECT count(*)
        FROM audit_log
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND actor = 'opening-loader-unregistered'
    `.execute(testDatabase.database);
    expect(Number(facts!.count)).toBe(0);
    expect(Number(audits!.count)).toBe(0);
  });

  it('records the actor and verifies the complete audit chain', async () => {
    const { rows } = await sql<{
      tenant_id: string;
      at_text: string;
      actor: string;
      action: string;
      object_type: string;
      object_id: string;
      payload: { actor: string; approvedBy: string };
      payload_text: string;
      payload_hash: string;
      prev_hash: string;
      entry_hash: string;
    }>`
      SELECT tenant_id::text, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text, actor, action, object_type, object_id,
             payload, payload::text AS payload_text, payload_hash, prev_hash, entry_hash
        FROM audit_log
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
       ORDER BY seq
    `.execute(testDatabase.database);
    const auditedLoad = rows.find((row) => row.actor === 'opening-loader-b');
    expect(auditedLoad).toBeDefined();
    expect(auditedLoad?.action).toBe('OPENING_BALANCE_LOADED');
    expect(auditedLoad?.payload).toMatchObject({
      actor: 'opening-loader-b',
      approvedBy: 'opening-approver',
    });

    let previous = '';
    for (const row of rows) {
      expect(row.prev_hash).toBe(previous);
      const payloadHash = createHash('sha256').update(row.payload_text, 'utf8').digest('hex');
      expect(row.payload_hash).toBe(payloadHash);
      const entryHash = createHash('sha256')
        .update([
          row.prev_hash,
          row.tenant_id,
          row.at_text,
          row.actor,
          row.action,
          row.object_type,
          row.object_id,
          row.payload_hash,
        ].join('|'), 'utf8')
        .digest('hex');
      expect(row.entry_hash).toBe(entryHash);
      previous = row.entry_hash;
    }
  });

  // D7-GAP / S1 — the audit's attack through the product's own route. Rule #1
  // permits INSERT and this loader lets the caller choose `valid_from`, so a
  // prior-period figure dated behind the watermark of the *next* period's
  // approved submission changes a signed report with no UPDATE and no new
  // version. This runs last in the file: it approves a seeded submission, and
  // that is not a state the earlier cases should inherit.
  it('refuses an entry dated behind the watermark of a later approved period', async () => {
    const snapshotId = '00000000-0000-4000-8000-00000000d903';
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)},
        ${uuid(SEED_IDS.submissions.unitCFebruary)}, ${uuid(SEED_IDS.templateVersion)},
        TIMESTAMPTZ '2026-02-10 08:00:00+00', '{"today":"2026-02-10"}'::jsonb,
        'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitCFebruary)}
    `.execute(testDatabase.database);

    const behind = loadInput({
      actor: 'opening-backdater',
      value: '9999000000',
      validFrom: '2026-02-01T08:00:00.000Z',
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
    });
    await expect(loader.load(behind)).rejects.toThrow(/at or behind the watermark/);

    const { rows: written } = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM fact_value
       WHERE entity_id = ${uuid(SEED_IDS.unitC)}
         AND created_by = 'opening-backdater'
    `.execute(testDatabase.database);
    expect(written[0]?.count).toBe(0);

    // The same coordinate, dated after the watermark, is ordinary forward
    // activity and stays legal. Without this the fixture could not tell a
    // working rule from one that refuses every load for that entity.
    const ahead = await loader.load(loadInput({
      actor: 'opening-forward',
      value: '1111000000',
      validFrom: '2026-02-20T08:00:00.000Z',
      entityId: SEED_IDS.unitC,
      periodId: SEED_IDS.months[0],
    }));
    expect(ahead.factIds).toHaveLength(1);
  });
});
