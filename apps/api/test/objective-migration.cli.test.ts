/**
 * `plan-objective-migration.ts`, following `load-opening-balances.ts`'s
 * pattern: usage error on missing args, JSON event lines to stdout/stderr,
 * non-zero exit on failure (BRIEF-M7a.md, Deliverables).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { afterEach, describe, expect, it } from 'vitest';

import { excelDate, writeSyntheticWorkbook } from './support/objective-migration-workbook';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const API_DIR = path.resolve(__dirname, '..');
const TSX_BIN = path.join(API_DIR, 'node_modules', '.bin', 'tsx');
const SCRIPT = path.join(API_DIR, 'src', 'plan-objective-migration.ts');

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(TSX_BIN, [SCRIPT, ...args], { encoding: 'utf8', cwd: API_DIR });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('plan-objective-migration CLI', () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('exits non-zero with a usage message when arguments are missing', () => {
    const result = runCli([]);
    expect(result.status).not.toBe(0);
    const event = JSON.parse(result.stderr.trim().split('\n').pop() ?? '{}') as { event: string; message: string };
    expect(event.event).toBe('objective_migration_plan_failed');
    expect(event.message).toMatch(/Usage/);
  });

  it('refuses an out-dir inside the repository and writes nothing', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [{ code: 'KH-UNITA-01' }],
      resultSheets: [
        { quarter: '2026-Q1', sheetName: 'KQ1', headerRow: 1, rows: [{ date: excelDate('2026-01-31'), code: 'KH-UNITA-01' }] },
      ],
    });
    tempDirs.push(path.dirname(workbookPath));

    const sourceMapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-cli-sm-'));
    tempDirs.push(sourceMapDir);
    const sourceMapPath = path.join(sourceMapDir, 'source-map.json');
    fs.writeFileSync(sourceMapPath, JSON.stringify(sourceMap));

    const insideRepoOutDir = path.join(REPO_ROOT, 'apps', 'api', 'tide-m7a-cli-test-should-not-exist');
    const result = runCli([workbookPath, sourceMapPath, insideRepoOutDir]);

    expect(result.status).not.toBe(0);
    expect(fs.existsSync(insideRepoOutDir)).toBe(false);
    const event = JSON.parse(result.stderr.trim().split('\n').pop() ?? '{}') as { event: string; message: string };
    expect(event.event).toBe('objective_migration_plan_failed');
    expect(event.message).toMatch(/inside the repository/);
  });

  it('writes dataset.json and reconciliation.md to an out-dir outside the repo, and prints a success event', () => {
    const { workbookPath, sourceMap } = writeSyntheticWorkbook({
      registerSheetName: 'REG',
      registerHeaderRow: 1,
      registerRows: [{ code: 'KH-UNITA-01' }],
      resultSheets: [
        { quarter: '2026-Q1', sheetName: 'KQ1', headerRow: 1, rows: [{ date: excelDate('2026-01-31'), code: 'KH-UNITA-01', status: 'Đạt' }] },
      ],
    });
    tempDirs.push(path.dirname(workbookPath));

    const sourceMapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-cli-sm-'));
    tempDirs.push(sourceMapDir);
    const sourceMapPath = path.join(sourceMapDir, 'source-map.json');
    fs.writeFileSync(sourceMapPath, JSON.stringify(sourceMap));

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-m7a-cli-out-'));
    tempDirs.push(outDir);
    const targetOutDir = path.join(outDir, 'nested-output');

    const result = runCli([workbookPath, sourceMapPath, targetOutDir]);

    expect(result.status).toBe(0);
    const event = JSON.parse(result.stdout.trim().split('\n').pop() ?? '{}') as {
      event: string;
      quarters: { quarter: string; input: number; kept: number; dropped: number }[];
    };
    expect(event.event).toBe('objective_migration_plan_complete');
    expect(event.quarters).toEqual([{ quarter: '2026-Q1', input: 1, kept: 1, dropped: 0 }]);

    const dataset = JSON.parse(fs.readFileSync(path.join(targetOutDir, 'dataset.json'), 'utf8')) as { results: unknown[] };
    expect(dataset.results).toHaveLength(1);
    const reconciliation = fs.readFileSync(path.join(targetOutDir, 'reconciliation.md'), 'utf8');
    expect(reconciliation).toContain('1 = 1 + 0');
  });
});
