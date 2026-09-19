/**
 * Orchestrates reader + classifier + report into the CLI's single call
 * (BRIEF-M7a.md, Deliverables). No I/O beyond reading the workbook — the
 * CLI does the writing, after checking `accountingOk`.
 */
import { classifyQuarter, type QuarterClassification } from './classifier';
import { readRegister, readResults, readWorkbook } from './reader';
import { buildReconciliationReport, type RegisterMissingRow } from './report';
import type { Dataset, SourceMap } from './types';

export class AccountingMismatchError extends Error {
  constructor(quarter: string, input: number, kept: number, dropped: number) {
    super(
      `Accounting mismatch for ${quarter}: input=${input} kept=${kept} dropped=${dropped} ` +
        '(kept + dropped must equal input). Refusing to write — see BRIEF-M7a.md, Deliverables.',
    );
    this.name = 'AccountingMismatchError';
  }
}

/** Rule: kept + dropped must equal input for every quarter, or the tool refuses to write. */
export function assertAccountingBalances(classification: QuarterClassification): void {
  const kept = classification.kept.length;
  const dropped = classification.dropped.length;
  if (classification.input !== kept + dropped) {
    throw new AccountingMismatchError(classification.quarter, classification.input, kept, dropped);
  }
}

function findRegisterMissing(
  quarter: string,
  rawRows: readonly { code: string; sourceRow: number }[],
  registerCodes: ReadonlySet<string>,
): RegisterMissingRow[] {
  const byCode = new Map<string, number[]>();
  for (const row of rawRows) {
    if (registerCodes.has(row.code)) continue;
    const list = byCode.get(row.code) ?? [];
    list.push(row.sourceRow);
    byCode.set(row.code, list);
  }
  return [...byCode.entries()].map(([code, sourceRows]) => ({ quarter, code, sourceRows }));
}

export interface MigrationPlanResult {
  dataset: Dataset;
  reconciliationMarkdown: string;
  quarterStats: QuarterClassification[];
}

export function planObjectiveMigration(workbookPath: string, sourceMap: SourceMap): MigrationPlanResult {
  const workbook = readWorkbook(workbookPath);
  const register = readRegister(workbook, sourceMap);
  const registerCodes = new Set(register.map((row) => row.code));

  const quarterStats: QuarterClassification[] = [];
  const registerMissingByQuarter: RegisterMissingRow[][] = [];

  for (const resultSheet of sourceMap.results) {
    const rawRows = readResults(workbook, sourceMap, resultSheet);
    const classification = classifyQuarter(resultSheet.quarter, rawRows);
    assertAccountingBalances(classification);
    quarterStats.push(classification);
    registerMissingByQuarter.push(findRegisterMissing(resultSheet.quarter, rawRows, registerCodes));
  }

  const dataset: Dataset = {
    register,
    results: quarterStats.flatMap((quarter) => quarter.kept),
  };

  const reconciliationMarkdown = buildReconciliationReport(quarterStats, registerMissingByQuarter);

  return { dataset, reconciliationMarkdown, quarterStats };
}
