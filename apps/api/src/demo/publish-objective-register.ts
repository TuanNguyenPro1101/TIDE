import type { TideDatabase } from '@tide/db';
import { SEED_IDS } from '@tide/db';

import { BindingService } from '../binding/binding.service';
import type { PublishWorkbookDocument, WorkbookFileStore } from '../binding/types';
import { PostgresBindingRepository } from '../data/binding.repository';

export const OBJECTIVE_REGISTER_WORKBOOK_FILE_ID = 'seed-workbook-objective-register-v2';
export const OBJECTIVE_REGISTER_AUTHORED_DOCUMENT_FILE_ID = 'seed-authored-objective-register-v2';
export const OBJECTIVE_REGISTER_PUBLISHED_AT = new Date('2026-01-21T07:20:00.000Z');
export const OBJECTIVE_REGISTER_SHEET = 'REGISTER';
export const OBJECTIVE_REGISTER_ROW_COUNT = 100;

export const OBJECTIVE_REGISTER_INDICATOR_IDS = [
  SEED_IDS.indicators.objectiveCode,
  SEED_IDS.indicators.objectiveOwner,
  SEED_IDS.indicators.objectiveLevel1,
  SEED_IDS.indicators.objectiveLevel2,
  SEED_IDS.indicators.objectiveLevel3,
  SEED_IDS.indicators.objectiveTctLink,
  SEED_IDS.indicators.objectiveMeasure,
  SEED_IDS.indicators.objectiveDetail,
  SEED_IDS.indicators.objectiveTarget,
] as const;

// One heading per column, in the same order as the register's indicator ids.
// Workbook content, not interface chrome — the cash-flow form labels its rows
// the same way (`demoCells` in ./publish.ts). Without it the form is a hundred
// rows of eight identical empty cells and a unit cannot tell the columns apart.
const OBJECTIVE_REGISTER_HEADINGS = [
  'Mã mục tiêu',
  'Ban đầu mối',
  'Mục tiêu cấp 1',
  'Mục tiêu cấp 2',
  'Mục tiêu cấp 3',
  'Liên kết mục tiêu cấp trên',
  'Chỉ số đo lường',
  'Chi tiết',
  'Chỉ tiêu',
] as const;

/**
 * Parameterised register workbook builder (BRIEF-M7b.md, Part A: "If that
 * file needs a parameterised builder, add one and keep its current export
 * byte-identical in behaviour"). `OBJECTIVE_REGISTER_WORKBOOK` below is that
 * unchanged export — it calls this with the seed's own ids and row count.
 */
export function buildObjectiveRegisterWorkbook(input: {
  readonly indicatorIds: readonly string[];
  readonly emptyTupleId: string;
  readonly rowCount: number;
}): PublishWorkbookDocument {
  const headingCells = OBJECTIVE_REGISTER_HEADINGS.map((heading, column) => ({
    addr: { sheet: OBJECTIVE_REGISTER_SHEET, row: 0, col: column + 1 },
    value: heading,
  }));
  const registerCells = Array.from(
    { length: input.rowCount },
    (_, row) => input.indicatorIds.map((_, column) => ({
      addr: {
        sheet: OBJECTIVE_REGISTER_SHEET,
        row: row + 1,
        col: column + 1,
      },
      value: null,
    })),
  ).flat();

  return {
    def: {
      sheets: [{
        name: OBJECTIVE_REGISTER_SHEET,
        cells: [...headingCells, ...registerCells],
      }],
    },
    bands: [{
      sheetName: OBJECTIVE_REGISTER_SHEET,
      anchorCellRef: 'B2',
      direction: 'WRITE',
      indicatorId: input.indicatorIds[0]!,
      dimTupleId: input.emptyTupleId,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT',
      componentKey: 'value',
      axes: [
        {
          direction: 'ROW',
          field: 'dimTupleId',
          values: Array.from({ length: input.rowCount }, () => input.emptyTupleId),
        },
        {
          direction: 'COLUMN',
          field: 'indicatorId',
          values: [...input.indicatorIds],
        },
      ],
    }],
  };
}

export const OBJECTIVE_REGISTER_WORKBOOK: PublishWorkbookDocument = buildObjectiveRegisterWorkbook({
  indicatorIds: OBJECTIVE_REGISTER_INDICATOR_IDS,
  emptyTupleId: SEED_IDS.emptyTuple,
  rowCount: OBJECTIVE_REGISTER_ROW_COUNT,
});

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && ['EEXIST', 'FILE_ALREADY_EXISTS'].includes(String((error as { code?: unknown }).code));
}

async function ensureWorkbookFile(fileStore: WorkbookFileStore): Promise<void> {
  try {
    await fileStore.writeJson(OBJECTIVE_REGISTER_WORKBOOK.def, OBJECTIVE_REGISTER_WORKBOOK_FILE_ID);
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    await fileStore.readJson(OBJECTIVE_REGISTER_WORKBOOK_FILE_ID);
  }
}

/** Publish the seeded register through the same binding path as an authored template. */
export async function publishObjectiveRegisterWorkbook(
  database: TideDatabase,
  fileStore: WorkbookFileStore,
  publishedBy = 'seed-demo',
): Promise<{
  readonly published: boolean;
  readonly fileId: string;
  readonly bindingCount: number;
  readonly bandCount: number;
}> {
  const repository = PostgresBindingRepository.fromDatabase(database, SEED_IDS.tenant);
  const version = await repository.getTemplateVersion(SEED_IDS.objectiveRegisterTemplateVersion);
  if (!version) {
    throw new Error(
      'Seed objective register template version not found: '
      + SEED_IDS.objectiveRegisterTemplateVersion,
    );
  }

  await ensureWorkbookFile(fileStore);
  const result = {
    fileId: OBJECTIVE_REGISTER_WORKBOOK_FILE_ID,
    bindingCount: OBJECTIVE_REGISTER_ROW_COUNT * OBJECTIVE_REGISTER_INDICATOR_IDS.length,
    bandCount: OBJECTIVE_REGISTER_WORKBOOK.bands?.length ?? 0,
  };

  if (version.status === 'PUBLISHED') {
    if (version.workbookFileId !== OBJECTIVE_REGISTER_WORKBOOK_FILE_ID) {
      throw new Error('The seeded objective register points at a different workbook file.');
    }
    return { published: false, ...result };
  }
  if (version.status !== 'DRAFT') {
    throw new Error('The seeded objective register cannot be published from ' + version.status + '.');
  }

  await new BindingService(repository, fileStore).publish({
    tvId: SEED_IDS.objectiveRegisterTemplateVersion,
    workbook: OBJECTIVE_REGISTER_WORKBOOK,
    publishedBy,
    workbookFileId: OBJECTIVE_REGISTER_WORKBOOK_FILE_ID,
    authoredDocumentFileId: OBJECTIVE_REGISTER_AUTHORED_DOCUMENT_FILE_ID,
    publishedAt: OBJECTIVE_REGISTER_PUBLISHED_AT,
  });

  return { published: true, ...result };
}

/**
 * M7b's Part A: publish a freshly-created `DRAFT` register template version
 * for a tenant that is not the seeded demo — every id supplied by the
 * caller, nothing read from `SEED_IDS`. The workflow route is not copied
 * here: `copyWorkflowRoute` scopes its source by `tenant_id` (#2), so a
 * cross-tenant copy at publish time is not possible. Instead
 * `cloneMigrationTenant` (`tenant-clone.ts`) clones the route directly onto
 * this DRAFT tv beforehand, the same way `seedDemo()` inserts
 * `objectiveRegisterWorkflowRoute` onto the still-DRAFT demo register tv
 * (`packages/db/src/seed.ts`) — so by the time this runs, the route already
 * exists in-tenant, exactly like `publishObjectiveRegisterWorkbook` above.
 */
export async function publishObjectiveRegisterWorkbookForTenant(
  database: TideDatabase,
  fileStore: WorkbookFileStore,
  input: {
    readonly tenantId: string;
    readonly tvId: string;
    readonly indicatorIds: readonly string[];
    readonly emptyTupleId: string;
    readonly rowCount: number;
    readonly publishedBy: string;
  },
): Promise<{ readonly bindingCount: number; readonly bandCount: number }> {
  const repository = PostgresBindingRepository.fromDatabase(database, input.tenantId);
  const version = await repository.getTemplateVersion(input.tvId);
  if (!version) {
    throw new Error(`Objective register template version not found: ${input.tvId}`);
  }
  if (version.status !== 'DRAFT') {
    throw new Error(`Objective register template version ${input.tvId} is not DRAFT (${version.status}).`);
  }

  const workbook = buildObjectiveRegisterWorkbook({
    indicatorIds: input.indicatorIds,
    emptyTupleId: input.emptyTupleId,
    rowCount: input.rowCount,
  });
  await new BindingService(repository, fileStore).publish({
    tvId: input.tvId,
    workbook,
    publishedBy: input.publishedBy,
  });

  return {
    bindingCount: input.rowCount * input.indicatorIds.length,
    bandCount: workbook.bands?.length ?? 0,
  };
}
