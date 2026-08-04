import path from 'node:path';

import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadMigrations, rollbackMigrations, runMigrations } from '../src/migrate';
import {
  dropApplicationRole,
  resetTestDatabase,
  testConnectionString,
  testPool,
} from './support/database';

const migrationDirectory = path.join(__dirname, '../migrations');

let pool: Pool;
let seeded: Awaited<ReturnType<typeof seed>>;

/**
 * The smallest coherent graph the fact store will accept: one tenant, one
 * currency, one unit, a year/month/day period chain, one indicator, one
 * scenario, and the empty dimension tuple that every Phase 1 fact points at.
 */
async function seed(target: Pool) {
  const { rows: [tenant] } = await target.query<{ tenant_id: string }>(
    `INSERT INTO tenant (code, name) VALUES ('T1', 'Tenant One') RETURNING tenant_id`,
  );

  await target.query(
    `INSERT INTO currency (tenant_id, code, minor_unit, name) VALUES ($1, 'VND', 0, 'Vietnamese dong')`,
    [tenant.tenant_id],
  );

  const { rows: [entity] } = await target.query<{ entity_id: string }>(
    `INSERT INTO entity (tenant_id, code, name, entity_type, valid_from)
     VALUES ($1, 'U1', 'Unit One', 'MEMBER_UNIT', DATE '2025-01-01') RETURNING entity_id`,
    [tenant.tenant_id],
  );

  const { rows: [year] } = await target.query<{ period_id: string }>(
    `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year)
     VALUES ($1, 'YEAR', '2026', DATE '2026-01-01', DATE '2026-12-31', 2026) RETURNING period_id`,
    [tenant.tenant_id],
  );

  const { rows: [month] } = await target.query<{ period_id: string }>(
    `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
     VALUES ($1, 'MONTH', '2026-01', DATE '2026-01-01', DATE '2026-01-31', 2026, $2) RETURNING period_id`,
    [tenant.tenant_id, year.period_id],
  );

  // D44 — DAY grain is a Phase 1 requirement, so it is exercised here.
  const { rows: [day] } = await target.query<{ period_id: string }>(
    `INSERT INTO period (tenant_id, grain, code, start_date, end_date, fiscal_year, parent_period_id)
     VALUES ($1, 'DAY', '2026-01-15', DATE '2026-01-15', DATE '2026-01-15', 2026, $2) RETURNING period_id`,
    [tenant.tenant_id, month.period_id],
  );

  const { rows: [indicator] } = await target.query<{ indicator_id: string }>(
    `INSERT INTO indicator (tenant_id, code, name, agg_method, input_mode, value_type)
     VALUES ($1, 'CASH_OPENING', 'Opening cash', 'LAST', 'INPUT_ONLY', 'MONEY') RETURNING indicator_id`,
    [tenant.tenant_id],
  );

  const { rows: [scenario] } = await target.query<{ scenario_id: string }>(
    `INSERT INTO scenario (tenant_id, code, kind) VALUES ($1, 'PLAN', 'PLAN') RETURNING scenario_id`,
    [tenant.tenant_id],
  );

  // D43 — the empty tuple. Phase 1 consolidates on the entity axis only, so
  // every fact points here, which is what keeps the mechanism exercised.
  const { rows: [tuple] } = await target.query<{ tuple_id: string }>(
    `INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 0) RETURNING tuple_id`,
    [tenant.tenant_id],
  );

  return {
    tenantId: tenant.tenant_id,
    entityId: entity.entity_id,
    monthId: month.period_id,
    dayId: day.period_id,
    indicatorId: indicator.indicator_id,
    scenarioId: scenario.scenario_id,
    tupleId: tuple.tuple_id,
  };
}

function insertFact(
  target: Pool,
  overrides: Partial<{ sourceType: string; componentKey: string; value: string; reason: string | null }> = {},
) {
  const {
    sourceType = 'INPUT',
    componentKey = '',
    value = '100',
    reason = null,
  } = overrides;

  return target.query(
    `INSERT INTO fact_value (
       tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key, value_num, currency_code, created_by, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, 2026, $7, $8, $9, 'VND', 'tester', $10)`,
    [
      seeded.tenantId,
      seeded.entityId,
      seeded.monthId,
      seeded.indicatorId,
      seeded.scenarioId,
      seeded.tupleId,
      sourceType,
      componentKey,
      value,
      reason,
    ],
  );
}

beforeAll(async () => {
  await dropApplicationRole();
  await resetTestDatabase();
  await runMigrations({ connectionString: testConnectionString(), migrationDirectory });
  pool = testPool();
  seeded = await seed(pool);
}, 60_000);

afterAll(async () => {
  await pool?.end();
});

describe('migrations', () => {
  it('applies every migration from an empty database', async () => {
    const migrations = await loadMigrations(migrationDirectory);
    const { rows } = await pool.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version',
    );
    expect(rows.map((row) => row.version)).toEqual(migrations.map((migration) => migration.version));
  });

  it('partitions fact_value by fiscal year', async () => {
    const { rows } = await pool.query<{ relname: string }>(
      `SELECT c.relname FROM pg_inherits i
         JOIN pg_class c ON c.oid = i.inhrelid
         JOIN pg_class p ON p.oid = i.inhparent
        WHERE p.relname = 'fact_value' ORDER BY c.relname`,
    );
    expect(rows.map((row) => row.relname)).toContain('fact_value_2026');
    expect(rows.map((row) => row.relname)).toContain('fact_value_default');
  });
});

describe('rule #1 — fact_value is INSERT-only (D45)', () => {
  let client: PoolClient;

  beforeAll(async () => {
    await insertFact(pool);
    client = await pool.connect();
    await client.query('SET ROLE tide_app');
  });

  afterAll(async () => {
    await client.query('RESET ROLE');
    client.release();
  });

  it('lets the application role insert', async () => {
    await expect(
      client.query(
        `INSERT INTO fact_value (
           tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
           fiscal_year, source_type, value_num, currency_code, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 1, 'VND', 'role-test')`,
        [
          seeded.tenantId,
          seeded.entityId,
          seeded.dayId,
          seeded.indicatorId,
          seeded.scenarioId,
          seeded.tupleId,
        ],
      ),
    ).resolves.toBeDefined();
  });

  it('refuses UPDATE through the partitioned table', async () => {
    await expect(client.query('UPDATE fact_value SET value_num = 0')).rejects.toThrow(/permission denied/i);
  });

  it('refuses DELETE through the partitioned table', async () => {
    await expect(client.query('DELETE FROM fact_value')).rejects.toThrow(/permission denied/i);
  });

  it('refuses UPDATE directly against a partition', async () => {
    // Privileges on partitions are separate from the parent's. Nothing is
    // granted on them, so the back door is closed too — but only a test that
    // tries it can say so.
    await expect(client.query('UPDATE fact_value_2026 SET value_num = 0')).rejects.toThrow(/permission denied/i);
  });
});

describe('D5 — a cell is the sum of its live components', () => {
  beforeAll(async () => {
    await pool.query('DELETE FROM fact_value');
    await insertFact(pool, { value: '100' });
    // a correction: same component_key, newer row, older row untouched
    await insertFact(pool, { value: '120' });
    await insertFact(pool, {
      sourceType: 'ADJUSTMENT',
      componentKey: 'legacy-coefficient',
      value: '5',
      reason: 'inherited from the source workbook, meaning unknown',
    });
  });

  it('keeps every superseded row', async () => {
    const { rows } = await pool.query<{ count: string }>('SELECT count(*) FROM fact_value');
    expect(Number(rows[0].count)).toBe(3);
  });

  it('resolves fact_current to the newest row per component', async () => {
    const { rows } = await pool.query<{ source_type: string; value_num: string }>(
      'SELECT source_type, value_num FROM fact_current ORDER BY source_type',
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => `${row.source_type}:${Number(row.value_num)}`)).toEqual([
      'ADJUSTMENT:5',
      'INPUT:120',
    ]);
  });

  it('sums the components into the cell value', async () => {
    const { rows } = await pool.query<{ value_num: string; component_count: string }>(
      'SELECT value_num, component_count FROM fact_cell',
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].value_num)).toBe(125);
    expect(Number(rows[0].component_count)).toBe(2);
  });

  it('rejects an adjustment with no reason (D38)', async () => {
    await expect(
      insertFact(pool, { sourceType: 'ADJUSTMENT', componentKey: 'x', value: '1', reason: null }),
    ).rejects.toThrow(/fact_value_check|violates check constraint/i);
  });
});

describe('tenant and coordinate integrity', () => {
  it('refuses a fact pointing at another tenant\'s entity (D11)', async () => {
    const { rows: [other] } = await pool.query<{ tenant_id: string }>(
      `INSERT INTO tenant (code, name) VALUES ('T2', 'Tenant Two') RETURNING tenant_id`,
    );
    const { rows: [foreign] } = await pool.query<{ entity_id: string }>(
      `INSERT INTO entity (tenant_id, code, name, entity_type, valid_from)
       VALUES ($1, 'U9', 'Foreign unit', 'MEMBER_UNIT', DATE '2025-01-01') RETURNING entity_id`,
      [other.tenant_id],
    );

    await expect(
      pool.query(
        `INSERT INTO fact_value (
           tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
           fiscal_year, source_type, value_num, currency_code, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 2026, 'INPUT', 1, 'VND', 'tester')`,
        [
          seeded.tenantId,
          foreign.entity_id,
          seeded.monthId,
          seeded.indicatorId,
          seeded.scenarioId,
          seeded.tupleId,
        ],
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('refuses a fiscal_year that disagrees with its period', async () => {
    await expect(
      pool.query(
        `INSERT INTO fact_value (
           tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
           fiscal_year, source_type, value_num, currency_code, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 2027, 'INPUT', 1, 'VND', 'tester')`,
        [
          seeded.tenantId,
          seeded.entityId,
          seeded.monthId,
          seeded.indicatorId,
          seeded.scenarioId,
          seeded.tupleId,
        ],
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('keeps dim_tuple arity and signature in agreement (D43)', async () => {
    await expect(
      pool.query(
        `INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 2)`,
        [seeded.tenantId],
      ),
    ).rejects.toThrow(/violates check constraint/i);
  });

  it('refuses a second empty tuple for the same tenant', async () => {
    await expect(
      pool.query(`INSERT INTO dim_tuple (tenant_id, signature, arity) VALUES ($1, '', 0)`, [
        seeded.tenantId,
      ]),
    ).rejects.toThrow(/duplicate key/i);
  });
});

describe('D13 — audit_log is chained and immutable', () => {
  beforeAll(async () => {
    for (const action of ['SUBMIT', 'APPROVE']) {
      await pool.query(
        `INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
         VALUES ($1, 'tester', $2, 'submission', 'S1', '{"n":1}'::jsonb)`,
        [seeded.tenantId, action],
      );
    }
  });

  it('links each entry to the one before it', async () => {
    const { rows } = await pool.query<{ prev_hash: string; entry_hash: string }>(
      'SELECT prev_hash, entry_hash FROM audit_log ORDER BY seq',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].prev_hash).toBe('');
    expect(rows[0].entry_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[1].prev_hash).toBe(rows[0].entry_hash);
  });

  it('computes the hash in the database, ignoring whatever the caller supplied', async () => {
    // An application that computes its own hashes can be persuaded to compute
    // convenient ones. This asserts the trigger overwrites the caller.
    const { rows: [row] } = await pool.query<{ entry_hash: string }>(
      `INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload, entry_hash, prev_hash)
       VALUES ($1, 'tester', 'FORGE', 'submission', 'S1', '{}'::jsonb, 'deadbeef', 'deadbeef')
       RETURNING entry_hash`,
      [seeded.tenantId],
    );
    expect(row.entry_hash).not.toBe('deadbeef');
    expect(row.entry_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses UPDATE and DELETE to the application role', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE tide_app');
      await expect(client.query(`UPDATE audit_log SET actor = 'x'`)).rejects.toThrow(/permission denied/i);
      await expect(client.query('DELETE FROM audit_log')).rejects.toThrow(/permission denied/i);
      await client.query('RESET ROLE');
    } finally {
      client.release();
    }
  });
});

describe('rollback', () => {
  it('rolls every migration back and applies them again', async () => {
    // A `-- down` that has never run is not a rollback. Every migration in
    // this package is required to carry one, so the requirement is tested.
    const migrations = await loadMigrations(migrationDirectory);
    await pool.end();

    const rolledBack = await rollbackMigrations({
      connectionString: testConnectionString(),
      migrationDirectory,
      steps: migrations.length,
    });
    expect(rolledBack).toEqual([...migrations].reverse().map((migration) => migration.version));

    const reapplied = await runMigrations({
      connectionString: testConnectionString(),
      migrationDirectory,
    });
    expect(reapplied).toEqual(migrations.map((migration) => migration.version));

    pool = testPool();
    const { rows } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    expect(Number(rows[0].count)).toBeGreaterThan(30);
  }, 60_000);
});
