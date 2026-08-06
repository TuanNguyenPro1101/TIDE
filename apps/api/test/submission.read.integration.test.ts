import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type KyselyPlugin } from 'kysely';
import { SEED_IDS } from '@tide/db';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { publishDemoWorkbook } from '../src/demo/publish';
import { PostgresSubmissionRepositoryFactory } from '../src/data/submission.repository';
import { RequestContextProvider } from '../src/http/request-context';
import {
  SubmissionApplicationService,
} from '../src/submission/application.service';
import { DraftPatchError } from '../src/submission/draft.errors';
import { createTestDatabase, type TestDatabase } from './support/test-database';

describe('submission detail query budget', () => {
  let testDatabase: TestDatabase;
  let fileStore: InMemoryWorkbookFileStore;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    fileStore = new InMemoryWorkbookFileStore();
    await publishDemoWorkbook(testDatabase.database, fileStore);
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('keeps GET detail at one detail query plus the four materialise batches', async () => {
    let queries = 0;
    const counter: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        queries += 1;
        return result;
      },
    };
    const countedDatabase = testDatabase.database.withPlugin(counter);
    const application = new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'detail-reader', entityId: SEED_IDS.unitA },
        },
      }),
      new PostgresSubmissionRepositoryFactory(countedDatabase),
      fileStore,
      () => { throw new Error('The detail path must not load the calc engine.'); },
    );

    const result = await application.detail(SEED_IDS.submissions.unitA);
    expect(result.detail.summary.submissionId).toBe(SEED_IDS.submissions.unitA);
    expect(result.materialised.def.sheets[0]?.name).toBe('Cash Flow');
    expect(result.materialised.adjustments).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheetName: 'Cash Flow', cellRef: 'B11' }),
    ]));
    expect(queries).toBe(5);
  });

  it('materialises the seeded monthly values from DAY-grain facts', async () => {
    const application = new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'approved-reader', entityId: SEED_IDS.unitA },
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      fileStore,
      () => { throw new Error('The detail path must not load the calc engine.'); },
    );

    const result = await application.detail(SEED_IDS.submissions.unitC);
    expect(result.materialised.inputs.get('Cash Flow!9:1')).toBe(1000000000);
    expect(result.materialised.inputs.get('Cash Flow!10:1')).toBe(600000000);
    // The approved snapshot is pinned at 2026-01-31, before the 300m
    // correction became valid.  The live post-correction value is 475m; this
    // form correctly shows 250m + 175m = 425m at its pinned watermark.
    expect(result.materialised.inputs.get('Cash Flow!11:1')).toBe(425000000);

    const consolidated = await application.detail(SEED_IDS.submissions.consolidated);
    // The parent has no SELF facts. Its CHILDREN rows reach unitC through the
    // active hierarchy: current January receipts are 475m after correction,
    // while the -1 binding reaches the seeded December 2025 fact.
    expect(consolidated.materialised.inputs.get('Cash Flow!14:1')).toBe(475000000);
    expect(consolidated.materialised.inputs.get('Cash Flow!15:1')).toBe(900000000);
  });

  it('writes a draft batch once, stores the unit reason, and rejects locked cells', async () => {
    const application = new SubmissionApplicationService(
      new RequestContextProvider({
        tideContext: {
          tenantId: SEED_IDS.tenant,
          actor: { userId: 'draft-owner', entityId: SEED_IDS.unitA },
        },
      }),
      new PostgresSubmissionRepositoryFactory(testDatabase.database),
      new InMemoryWorkbookFileStore(),
      () => { throw new Error('The patch path must not load the calc engine.'); },
    );

    const result = await application.patch({
      submissionId: SEED_IDS.submissions.unitA,
      cells: [{
        sheetName: 'Cash Flow',
        cellRef: 'B11',
        rawValue: '4242',
        valueType: 'NUMBER',
        reason: 'Unit reason for the changed adjustment.',
      }],
    });
    expect(result.cells).toHaveLength(1);
    const { rows: [saved] } = await sql<{ raw_value: string; reason: string; updated_by: string }>`
      SELECT raw_value, reason, updated_by
        FROM submission_cell_value
       WHERE submission_id = ${sql.raw(`'${SEED_IDS.submissions.unitA}'::uuid`)}
         AND cell_ref = 'B11'
    `.execute(testDatabase.database);
    expect(saved).toEqual({
      raw_value: '4242',
      reason: 'Unit reason for the changed adjustment.',
      updated_by: 'draft-owner',
    });

    const listed = await application.list({ page: 1, pageSize: 50 });
    expect(listed.total).toBe(4);
    expect(listed.items.map((item) => item.tenantId)).toEqual([SEED_IDS.tenant, SEED_IDS.tenant, SEED_IDS.tenant, SEED_IDS.tenant]);

    await expect(application.patch({
      submissionId: SEED_IDS.submissions.unitA,
      cells: [{ sheetName: 'Cash Flow', cellRef: 'B10', rawValue: '1', valueType: 'NUMBER' }],
    })).rejects.toBeInstanceOf(DraftPatchError);
  });
});
