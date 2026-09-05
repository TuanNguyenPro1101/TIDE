import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createCalcEngine } from '@tide/calc-engine';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepository } from '../src/data/submission.repository';
import { SubmissionCommitService } from '../src/submission/commit.service';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { JsonLogger } from '../src/json.logger';
import { RenderDriftService, RenderDriftVerifier } from '../src/submission/render-drift.service';
import { createTestDatabase, type TestDatabase } from './support/test-database';

/**
 * D7-GAP — rule #6 says approved data is immutable, and D7 pins a submission
 * to a `tv_id` and a `fact_watermark`. Both of those are identifiers. Every
 * table the resolver walks to turn them into a number is writable by the
 * application role, so an approved figure can move with no UPDATE of approved
 * data, no new version, and nothing red.
 *
 * The three writes below are the ones an adversarial audit found. The point of
 * this fixture is *not* that these three are covered — it is that the detector
 * was told about none of them. It recomputes the whole render and compares a
 * hash, so a fourth write path nobody has listed is caught by the same code.
 *
 * What it still cannot do: name the cell that moved. The record is a
 * fingerprint, not the figures.
 */

function uuid(value: string) {
  return sql`${value}::uuid`;
}

const parentActor = { userId: 'drift-parent', entityId: SEED_IDS.parent } as const;
const parentAuthorization = { roleCode: 'PARENT_APPROVER' } as const;
const children = [
  SEED_IDS.submissions.unitA,
  SEED_IDS.submissions.unitB,
  SEED_IDS.submissions.unitC,
] as const;

// The children are approved by direct SQL, as the D65 fixture does. That is
// deliberate here: it also gives the "approved, but carrying no recorded
// render" case its own witness, which must read as unverifiable rather than
// as clean.
const CHILD_WATERMARK = '2026-08-25 08:00:00+00';

describe('D7-GAP — an approved render is recomputed and compared', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;
  let repository: PostgresSubmissionRepository;
  let commit: SubmissionCommitService;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
    repository = new PostgresSubmissionRepository(testDatabase.database, SEED_IDS.tenant);
    commit = new SubmissionCommitService(repository, fileStore, createCalcEngine);
    await approveChildren();
    await approveConsolidated();
  }, 120_000);

  afterEach(async () => {
    await testDatabase?.cleanup();
  });

  function drift() {
    return new RenderDriftService(repository, fileStore, createCalcEngine);
  }

  function scheduledRun(lines: { level: string; message: string }[]) {
    const logger = {
      log: (message: unknown) => lines.push({ level: 'log', message: JSON.stringify(message) }),
      warn: (message: unknown) => lines.push({ level: 'warn', message: JSON.stringify(message) }),
      error: (message: unknown) => lines.push({ level: 'error', message: JSON.stringify(message) }),
    } as unknown as JsonLogger;
    return new RenderDriftVerifier(
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      createCalcEngine,
      logger,
    );
  }

  async function approveChildren(): Promise<void> {
    for (const submissionId of children) {
      const snapshotId = randomUUID();
      await sql`
        INSERT INTO derivation_snapshot (
          snapshot_id, tenant_id, submission_id, tv_id, fact_watermark,
          eval_context, fx_rate_scenario, calendar_version
        ) VALUES (
          ${uuid(snapshotId)}, ${uuid(SEED_IDS.tenant)}, ${uuid(submissionId)},
          ${uuid(SEED_IDS.templateVersion)}, TIMESTAMPTZ ${sql.lit(CHILD_WATERMARK)},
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
    // A child that contributes nothing to the roll-up is a decoy with nothing
    // to hide: unpinning it would move no figure, and the fixture would pass
    // for the wrong reason. Unit A gets a receipt the consolidated report
    // actually aggregates, behind the pinned child watermark.
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        gen_random_uuid(), ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitA)},
        ${uuid(SEED_IDS.months[0]!)}, ${uuid(SEED_IDS.indicators.cashReceipts)},
        ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)}, 2026,
        'INPUT', 'drift-baseline', 555000000, 'VND',
        TIMESTAMPTZ ${sql.lit(CHILD_WATERMARK)}, 'drift-fixture', NULL, NULL,
        'D7-GAP fixture: Unit A contributes to the consolidated roll-up.'
      )
    `.execute(testDatabase.database);
  }

  async function approveConsolidated(): Promise<void> {
    await repository.withTransaction((transaction) => transaction.refreshConsolidationInputs({
      submissionId: SEED_IDS.submissions.consolidated,
      actor: parentActor,
    }));
    await commit.submit(SEED_IDS.submissions.consolidated, parentActor, 'D7-GAP drift fixture.');
    await commit.transition(
      SEED_IDS.submissions.consolidated,
      parentActor,
      'UNDER_REVIEW',
      parentAuthorization,
    );
    const approved = await commit.approve(
      SEED_IDS.submissions.consolidated,
      parentActor,
      parentAuthorization,
    );
    expect(approved.event?.toState).toBe('APPROVED');
  }

  it('records a fingerprint at approval, and the recomputation matches it', async () => {
    const { rows } = await sql<{ rendered_hash: string | null; rendered_cell_count: number | null }>`
      SELECT rendered_hash, rendered_cell_count
        FROM approval
       WHERE submission_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    expect(rows[0]?.rendered_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.rendered_cell_count ?? 0).toBeGreaterThan(0);

    const report = await drift().verify();
    expect(report.drift).toEqual([]);
    expect(report.verifiedCount).toBe(1);
    // The three children were approved without the product, so they carry no
    // recorded render. Unverifiable is a third answer, and it is not clean.
    expect(report.unverifiableCount).toBe(3);
    expect(report.approvedCount).toBe(4);
  }, 180_000);

  it('reports drift when a fact is inserted behind the approved watermark', async () => {
    // Rule #1 permits exactly this verb. `valid_from` is NOT NULL DEFAULT
    // now() with no CHECK, so a single INSERT — no UPDATE, no new version —
    // puts a newer live row behind a watermark that has already been signed.
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, valid_from, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        gen_random_uuid(), ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.unitA)},
        ${uuid(SEED_IDS.months[0]!)}, ${uuid(SEED_IDS.indicators.cashReceipts)},
        ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)}, 2026,
        'INPUT', 'drift-witness', 777000000, 'VND',
        TIMESTAMPTZ ${sql.lit(CHILD_WATERMARK)}, 'drift-attacker', NULL, NULL,
        'D7-GAP witness: a backdated insert behind an approved watermark.'
      )
    `.execute(testDatabase.database);

    const report = await drift().verify();
    expect(report.drift.map((finding) => finding.submissionId))
      .toEqual([SEED_IDS.submissions.consolidated]);
    expect(report.drift[0]?.reason).toBe('HASH_MISMATCH');
    expect(report.verifiedCount).toBe(0);
  }, 180_000);

  // Without this, the whole fixture cannot tell D7's pinned watermark from
  // `now()`: every other fact here is older than both. A verifier that ignored
  // the pin would pass all four tests above, and would then alarm on every
  // ordinary approval that came after.
  it('does not report drift for a fact written after the approval', async () => {
    await sql`
      INSERT INTO fact_value (
        fact_id, tenant_id, entity_id, period_id, indicator_id, scenario_id,
        dim_tuple_id, fiscal_year, source_type, component_key, value_num,
        currency_code, created_by, submission_id, snapshot_id, reason
      ) VALUES (
        gen_random_uuid(), ${uuid(SEED_IDS.tenant)}, ${uuid(SEED_IDS.parent)},
        ${uuid(SEED_IDS.months[0]!)}, ${uuid(SEED_IDS.indicators.cashOpening)},
        ${uuid(SEED_IDS.scenarioPlan)}, ${uuid(SEED_IDS.emptyTuple)}, 2026,
        'INPUT', 'opening-balance', 888000000, 'VND',
        'drift-fixture', NULL, NULL,
        'D7-GAP witness: ordinary later activity, ahead of the pinned watermark.'
      )
    `.execute(testDatabase.database);

    const report = await drift().verify();
    expect(report.drift).toEqual([]);
    expect(report.verifiedCount).toBe(1);
  }, 180_000);

  // A revision makes the approved version and the current version two
  // different submissions. materialise looks the overlay up by
  // `is_current = true`, so replaying a superseded approval through that
  // lookup reads the *successor's* draft cells — a false alarm on every
  // revised submission, which in a pilot is the normal case.
  it('verifies a superseded approved version against its own cells', async () => {
    await commit.revise(
      SEED_IDS.submissions.consolidated,
      parentActor,
      { roleCode: 'PARENT_APPROVER' },
      'D7-GAP revision fixture.',
    );
    const { rows: successor } = await sql<{ submission_id: string }>`
      SELECT submission_id FROM submission
       WHERE tenant_id = ${uuid(SEED_IDS.tenant)}
         AND supersedes_id = ${uuid(SEED_IDS.submissions.consolidated)}
    `.execute(testDatabase.database);
    expect(successor).toHaveLength(1);

    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${uuid(successor[0]!.submission_id)}, 'Dòng tiền', 'B7',
        ${uuid(SEED_IDS.tenant)}, '313131000', 'NUMBER', 'drift-successor'
      )
    `.execute(testDatabase.database);

    const report = await drift().verify();
    expect(report.drift).toEqual([]);
    expect(report.verifiedCount).toBe(1);
  }, 180_000);

  // 0026 refuses the two writes the audit found — a repointed binding under a
  // published version, a deleted D6 pin — so neither is reachable here any
  // more, and both moved to the write-path fixture as refusals. This one is
  // still open, and nobody listed it: `submission_cell_value` carries full
  // CRUD for tide_app, `patchDraftCells` refuses an approved submission in
  // application code only, and the resolver reads the overlay of whichever
  // submission is current. The detector was told about this no more than it
  // was told about the other three.
  it('reports drift when the draft overlay of an approved submission is rewritten', async () => {
    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${uuid(SEED_IDS.submissions.consolidated)}, 'Dòng tiền', 'B7',
        ${uuid(SEED_IDS.tenant)}, '424242000', 'NUMBER', 'drift-attacker'
      )
    `.execute(testDatabase.database);

    const report = await drift().verify();
    expect(report.drift.map((finding) => finding.submissionId))
      .toEqual([SEED_IDS.submissions.consolidated]);
    expect(report.verifiedCount).toBe(0);
  }, 180_000);
  // The alarm is the deliverable of the scheduled half. A verification that
  // finds a moved figure and says nothing is the same as no verification, and
  // the level decides whether anyone is woken.
  it('says nothing has moved at warn, and says a moved figure at error', async () => {
    const clean: { level: string; message: string }[] = [];
    await scheduledRun(clean).verifyAllTenants();
    // warn, not log: three approved children carry no recorded render, and an
    // approved submission this control cannot speak for is not a pass.
    expect(clean.map((line) => line.level)).toEqual(['warn']);
    expect(clean[0]!.message).toContain('render_drift_verified');
    expect(clean[0]!.message).toContain('"unverifiableCount":3');

    await sql`
      INSERT INTO submission_cell_value (
        submission_id, sheet_name, cell_ref, tenant_id, raw_value, value_type, updated_by
      ) VALUES (
        ${uuid(SEED_IDS.submissions.consolidated)}, 'Dòng tiền', 'B7',
        ${uuid(SEED_IDS.tenant)}, '515151000', 'NUMBER', 'drift-attacker'
      )
    `.execute(testDatabase.database);

    const moved: { level: string; message: string }[] = [];
    await scheduledRun(moved).verifyAllTenants();
    expect(moved.map((line) => line.level)).toEqual(['error']);
    expect(moved[0]!.message).toContain('render_drift_detected');
    expect(moved[0]!.message).toContain(SEED_IDS.submissions.consolidated);
  }, 180_000);
});
