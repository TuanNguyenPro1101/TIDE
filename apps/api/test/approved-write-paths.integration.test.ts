import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase, SEED_IDS, type TideDatabase } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * D7-GAP — the write paths that move an approved figure without an UPDATE of
 * approved data.
 *
 * Every write here is attempted as `tide_app`, the credential the API actually
 * runs with, because 0008 grants that role UPDATE and DELETE on all three
 * tables. A refusal therefore proves the trigger refused, not that the grant
 * was missing — and the assertions check for the trigger's own word.
 *
 * `publishDemoWorkbook` in the setup is not scaffolding: it inserts bindings
 * and platform calls and then flips the version to PUBLISHED, so its success
 * is the control that the rule forbids nothing the publisher does.
 */

function uuid(value: string) {
  return sql`${value}::uuid`;
}

function asApplicationRole(connectionString: string): string {
  const url = new URL(connectionString);
  url.searchParams.set('options', '-c role=tide_app');
  return url.toString();
}

const parentActor = { userId: 'write-path-parent', entityId: SEED_IDS.parent } as const;

describe('D7-GAP — writes under a published template and an approved pin', () => {
  let testDatabase: TestDatabase;
  let applicationDatabase: TideDatabase;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    await publishDemoWorkbook(testDatabase.database, new InMemoryWorkbookFileStore());
    applicationDatabase = createDatabase({
      connectionString: asApplicationRole(testDatabase.connectionString),
    });
  }, 120_000);

  afterEach(async () => {
    await applicationDatabase?.destroy();
    await testDatabase?.cleanup();
  });

  async function bindingCount(): Promise<number> {
    const { rows } = await sql<{ count: number }>`
      SELECT count(*)::int AS count
        FROM cell_binding
       WHERE tv_id = ${uuid(SEED_IDS.templateVersion)}
    `.execute(testDatabase.database);
    return rows[0]?.count ?? 0;
  }

  it('refuses to let tide_app repoint a binding under a published template version', async () => {
    // The period offset, not the indicator: repointing the indicator also
    // trips cell_binding_component_registry_fk, so it would fail with the
    // trigger removed and the fixture would pass for the wrong reason. Moving
    // the offset is a coordinate change that nothing else refuses — it just
    // makes every approved submission on this version read a different month.
    const offsets = async () => (await sql<{ binding_id: string; period_offset: number }>`
      SELECT binding_id, period_offset FROM cell_binding
       WHERE tv_id = ${uuid(SEED_IDS.templateVersion)}
       ORDER BY binding_id
    `.execute(testDatabase.database)).rows;
    const before = await offsets();
    expect(before.length).toBeGreaterThan(0);

    await expect(sql`
      UPDATE cell_binding
         SET period_offset = period_offset + 1
       WHERE tv_id = ${uuid(SEED_IDS.templateVersion)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);

    expect(await offsets()).toEqual(before);
  }, 120_000);

  it('refuses to let tide_app delete a binding under a published template version', async () => {
    const before = await bindingCount();
    expect(before).toBeGreaterThan(0);

    await expect(sql`
      DELETE FROM cell_binding
       WHERE tv_id = ${uuid(SEED_IDS.templateVersion)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);

    expect(await bindingCount()).toBe(before);
  }, 120_000);

  it('refuses to let tide_app add a binding to a published template version', async () => {
    const before = await bindingCount();

    await expect(sql`
      INSERT INTO cell_binding (
        binding_id, tv_id, tenant_id, sheet_name, cell_ref, direction,
        indicator_id, dim_tuple_id, period_offset, entity_scope, input_mode,
        source_type, component_key
      )
      SELECT gen_random_uuid(), tv_id, tenant_id, sheet_name, 'ZZ99', direction,
             indicator_id, dim_tuple_id, period_offset, entity_scope, input_mode,
             source_type, component_key
        FROM cell_binding
       WHERE tv_id = ${uuid(SEED_IDS.templateVersion)}
       ORDER BY binding_id
       LIMIT 1
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);

    expect(await bindingCount()).toBe(before);
  }, 120_000);

  it('refuses to let tide_app repoint a platform call under a published template version', async () => {
    // The demo workbook declares no platform call, so the INSERT arm is the
    // reachable one — and it is the arm that matters: a platform call added to
    // a published version puts a value in a cell that carried none.
    await expect(sql`
      INSERT INTO platform_call (call_id, tv_id, tenant_id, sheet_name, cell_ref, fn_name, args_json, call_key)
      VALUES (
        gen_random_uuid(), ${uuid(SEED_IDS.templateVersion)}, ${uuid(SEED_IDS.tenant)},
        'X', 'A1', 'TIDE_LOOKUP', '[]'::jsonb, 'write-path-witness'
      )
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);
  }, 120_000);

  it('still lets the product rebuild the pins while the consolidated form is a draft', async () => {
    const repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    await approveChildren();
    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: SEED_IDS.submissions.consolidated,
      actor: parentActor,
    }));
    const { rows } = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    expect(rows[0]?.count).toBe(3);
  }, 120_000);

  it('refuses to let tide_app delete or add a pin once the consolidation is approved', async () => {
    await approveChildren();
    await sql`
      INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id)
      VALUES (
        ${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(SEED_IDS.submissions.unitA)},
        ${uuid(SEED_IDS.tenant)}
      )
    `.execute(testDatabase.database);
    await approve(SEED_IDS.submissions.consolidated);
    const { rows: pinnedBefore } = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    expect(pinnedBefore[0]?.count ?? 0).toBeGreaterThan(0);

    await expect(sql`
      DELETE FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);

    await expect(sql`
      INSERT INTO consolidation_input (consolidated_submission_id, child_submission_id, tenant_id)
      VALUES (
        ${uuid(SEED_IDS.submissions.consolidated)}, ${uuid(SEED_IDS.submissions.unitB)},
        ${uuid(SEED_IDS.tenant)}
      )
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);

    const { rows } = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM consolidation_input
       WHERE consolidated_submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    expect(rows[0]?.count).toBe(pinnedBefore[0]?.count);
  }, 120_000);

  // A submission may not read APPROVED without a pinned snapshot, so approving
  // one by hand means writing the snapshot too.
  async function approve(submissionId: string): Promise<void> {
    const snapshotId = randomUUID();
    await sql`
      INSERT INTO derivation_snapshot (
        snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
        eval_context, fx_rate_scenario, calendar_version
      ) VALUES (
        ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(submissionId)},
        ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ '2026-08-25 08:00:00+00',
        '{"today":"2026-08-25"}'::jsonb, 'PLAN-DEFAULT', '2026-DEMO'
      )
    `.execute(testDatabase.database);
    await sql`
      UPDATE submission
         SET state = 'APPROVED', snapshot_id = ${uuid(snapshotId)}
       WHERE submission_id = ${uuid(submissionId)}
         AND tenant_id = ${uuid(SEED_IDS.tenant)}
    `.execute(testDatabase.database);
  }

  async function approveChildren(): Promise<void> {
    await approve(SEED_IDS.submissions.unitA);
    await approve(SEED_IDS.submissions.unitB);
    await approve(SEED_IDS.submissions.unitC);
  }
  // F72 — the fourth surface, and the one the adversarial audit did not find:
  // 0025's drift detector did. `submission_cell_value` holds the figures the
  // unit typed, `0008` grants tide_app full CRUD on it, and the rule saying
  // when they may change lived only in application code. The resolver reads
  // the overlay whatever the state, so a swapped row moves the rendered
  // figure — and swapped *before* approval it becomes a signed fact.
  it('refuses to let tide_app rewrite the typed figures of a submission under review', async () => {
    await sql`
      UPDATE submission SET state = 'UNDER_REVIEW'
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitA)}
    `.execute(testDatabase.database);
    const before = await typedCells(SEED_IDS.submissions.unitA);
    expect(before.length).toBeGreaterThan(0);

    await expect(sql`
      UPDATE submission_cell_value SET raw_value = '424242'
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitA)}
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);
    await expect(sql`
      DELETE FROM submission_cell_value
       WHERE submission_id = ${uuid(SEED_IDS.submissions.unitA)}
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);

    expect(await typedCells(SEED_IDS.submissions.unitA)).toEqual(before);
  }, 120_000);

  it('refuses to let tide_app add a typed figure to an approved submission', async () => {
    await approve(SEED_IDS.submissions.unitA);

    await expect(sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${uuid(SEED_IDS.submissions.unitA)}, 'Dòng tiền', 'B7',
        ${uuid(SEED_IDS.tenant)}, '424242', 'NUMBER', 'write-path-attacker'
      )
    `.execute(applicationDatabase)).rejects.toThrow(/refused/);
  }, 120_000);

  // The control, and it must cover **both** editable states: the rule permits
  // DRAFT and RETURNED, and a trigger that refused either would break the
  // product outright — RETURNED is where a unit fixes what a reviewer sent
  // back, which is the busiest writing there is.
  it('still lets a draft and a returned form take a typed figure', async () => {
    const { rows: states } = await sql<{ submission_id: string; state: string }>`
      SELECT submission_id, state FROM submission
       WHERE submission_id IN (${uuid(SEED_IDS.submissions.unitA)}, ${uuid(SEED_IDS.submissions.unitB)})
       ORDER BY submission_id
    `.execute(testDatabase.database);
    expect(states.map((row) => row.state)).toEqual(['DRAFT', 'RETURNED']);

    for (const submissionId of [SEED_IDS.submissions.unitA, SEED_IDS.submissions.unitB]) {
      await sql`
        INSERT INTO submission_cell_value (
          submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
        ) VALUES (
          ${uuid(submissionId)}, 'Dòng tiền', 'B7',
          ${uuid(SEED_IDS.tenant)}, '777777', 'NUMBER', 'write-path-preparer'
        )
        ON CONFLICT (submission_id, sheet_name, cell_ref) DO UPDATE SET raw_value = '777777'
      `.execute(applicationDatabase);

      const { rows: written } = await sql<{ raw_value: string }>`
        SELECT raw_value FROM submission_cell_value
         WHERE submission_id = ${uuid(submissionId)} AND cell_ref = 'B7'
      `.execute(testDatabase.database);
      expect(written[0]?.raw_value).toBe('777777');
    }
  }, 120_000);

  async function typedCells(submissionId: string) {
    const { rows } = await sql<{ cell_ref: string; raw_value: string | null }>`
      SELECT cell_ref, raw_value FROM submission_cell_value
       WHERE submission_id = ${uuid(submissionId)}
       ORDER BY cell_ref
    `.execute(testDatabase.database);
    return rows;
  }
});
