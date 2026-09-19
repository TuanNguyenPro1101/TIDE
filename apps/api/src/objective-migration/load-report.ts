/**
 * `load-report.md` / `load-report.json` (BRIEF-M7b.md, Part B step 3).
 * Written next to the M7a output, outside the repo.
 */
import { mkdir, writeFile } from 'node:fs/promises';

import type { RegisterPlan } from './register-plan';
import type { QuarterLoadResult, RegisterLoadResult } from './loader';
import type { TenantCloneResult } from './tenant-clone';

export interface LoadReportInput {
  readonly tenantCode: string;
  readonly tenantName: string;
  readonly entityCount: number;
  readonly branchCount: number;
  readonly memberUnitCount: number;
  readonly hierarchyCode: string;
  readonly clone: TenantCloneResult;
  readonly registerPlan: RegisterPlan;
  readonly registerLoad: RegisterLoadResult;
  readonly recordsProjected: number;
  readonly quarters: readonly QuarterLoadResult[];
  readonly unregisteredResultCodes: readonly string[];
}

export function buildLoadReportJson(input: LoadReportInput): unknown {
  return {
    tenant: { code: input.tenantCode, name: input.tenantName, id: input.clone.tenantId },
    entities: {
      total: input.entityCount,
      branch: input.branchCount,
      memberUnit: input.memberUnitCount,
      parent: 1,
    },
    hierarchy: { code: input.hierarchyCode, note: 'Branch and member-unit edges are both 100% / FULL; nothing in this tenant consolidates (D69).' },
    register: {
      rowsPlanned: input.registerPlan.rows.reduce((sum, row) => sum + row.measureCount, 0),
      submissionsApproved: input.registerLoad.entitiesSubmitted.length,
      entitySkippedNoRows: input.registerLoad.entitySkippedNoRows,
      consolidatedSubmissionSkipped: input.registerLoad.consolidatedSubmissionSkipped,
      placeholderLevel3Rows: input.registerPlan.placeholderRows,
      measureMembers: input.registerPlan.measureMembers,
      recordsProjected: input.recordsProjected,
    },
    unregisteredResultCodes: input.unregisteredResultCodes,
    quarters: input.quarters.map((quarter) => ({
      quarter: quarter.quarter,
      rowsLoaded: quarter.rowsLoaded,
      statusCellsWritten: quarter.statusCellsWritten,
      nonEmptyResultCellsWritten: quarter.nonEmptyResultCellsWritten,
      milestoneCellsWritten: quarter.milestoneCellsWritten,
      skippedUnregistered: quarter.skippedUnregistered,
      skippedDateAnomaly: quarter.skippedDateAnomaly,
      explanationCount: quarter.explanationCount,
      evidenceCount: quarter.evidenceCount,
      resultSubmissions: quarter.entitiesLoaded.length,
      entitiesLoaded: quarter.entitiesLoaded,
    })),
  };
}

export function buildLoadReportMarkdown(input: LoadReportInput): string {
  const lines: string[] = [];
  lines.push('# Objective migration load report');
  lines.push('');
  lines.push(`Tenant: \`${input.tenantCode}\` (${input.tenantName}), id \`${input.clone.tenantId}\`.`);
  lines.push('');
  lines.push('## Entities');
  lines.push('');
  lines.push(`${input.entityCount} = ${input.branchCount} BRANCH + ${input.memberUnitCount} MEMBER_UNIT + 1 PARENT.`);
  lines.push(
    `Hierarchy \`${input.hierarchyCode}\` — every entity hangs directly under the parent; branch and `
    + 'member-unit edges are both 100% / FULL. Nothing in this tenant consolidates (D69): the true '
    + 'ownership of a member unit is unknown, and this name says so.',
  );
  lines.push('');
  lines.push('## Register');
  lines.push('');
  lines.push(
    `${input.registerLoad.entitiesSubmitted.length} of ${input.entityCount} entities have an approved `
    + `register submission (rows: ${input.registerPlan.rows.reduce((sum, row) => sum + row.measureCount, 0)} total).`,
  );
  if (input.registerLoad.entitySkippedNoRows) {
    lines.push(
      `Entity \`${input.registerLoad.entitySkippedNoRows}\` has zero register rows — it was created and issued `
      + 'a register submission like every other entity (ruling 2), but that submission was never submitted or '
      + 'approved, because an approved register with zero objectives is exactly the state §3 of the spec '
      + 'refuses to generate a result form from ("Đầu mối có 0 mục tiêu đã duyệt → từ chối"). Leaving it '
      + 'unapproved makes that refusal moot rather than reaching it.',
    );
  }
  if (input.registerLoad.consolidatedSubmissionSkipped) {
    lines.push(
      'Issuing the register for the whole hierarchy also created one CONSOLIDATED submission for the parent '
      + '(the issuance service always creates one when no entity is named). It was left untouched in DRAFT — '
      + 'the objective register is never consolidated (D69) and nothing approves it.',
    );
  }
  lines.push(`Records projected into the \`objective\` collection at approval: ${input.recordsProjected}.`);
  if (input.registerPlan.placeholderRows.length > 0) {
    lines.push('');
    lines.push(
      `Ruling 10 — ${input.registerPlan.placeholderRows.length} register row(s) had an empty level-3 cell `
      + 'in the source and now carry the placeholder `(Trống trong file gốc)`:',
    );
    for (const row of input.registerPlan.placeholderRows) {
      lines.push(`- \`${row.code}\` (source row ${row.sourceRow})`);
    }
  }
  lines.push('');
  lines.push(`Measure members created: ${input.registerPlan.measureMembers.join(', ')}.`);
  if (input.unregisteredResultCodes.length > 0) {
    lines.push('');
    lines.push(
      `Ruling 5 — ${input.unregisteredResultCodes.length} result code(s) never appear in the register and were `
      + `not loaded: ${input.unregisteredResultCodes.join(', ')}.`,
    );
  }
  lines.push('');
  lines.push('## Results, per quarter');
  for (const quarter of input.quarters) {
    lines.push('');
    lines.push(`### ${quarter.quarter}`);
    lines.push('');
    lines.push(`- dataset rows → cells written: ${quarter.rowsLoaded} loaded rows`);
    lines.push(`- status cells written: ${quarter.statusCellsWritten}`);
    lines.push(`- non-empty result cells written: ${quarter.nonEmptyResultCellsWritten}`);
    lines.push(`- milestone cells written: ${quarter.milestoneCellsWritten} (ruling 11 — always blank)`);
    lines.push(`- explanation values written: ${quarter.explanationCount}; evidence values written: ${quarter.evidenceCount} (ruling 12, quarter-level)`);
    lines.push(`- rows skipped, code absent from register (ruling 5): ${quarter.skippedUnregistered}`);
    lines.push(`- rows skipped, date could not be placed in the quarter's three months: ${quarter.skippedDateAnomaly}`);
    lines.push(`- result submissions approved: ${quarter.entitiesLoaded.length}`);
    lines.push('');
    lines.push('| entity | cells written |');
    lines.push('|---|---|');
    for (const entity of quarter.entitiesLoaded) {
      lines.push(`| ${entity.entityCode} | ${entity.cellsWritten} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export async function writeLoadReport(outDir: string, input: LoadReportInput): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await writeFile(`${outDir}/load-report.json`, `${JSON.stringify(buildLoadReportJson(input), null, 2)}\n`, 'utf8');
  await writeFile(`${outDir}/load-report.md`, buildLoadReportMarkdown(input), 'utf8');
}
