import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { resources } from '../src/i18n';

const designerSources = [
  'src/features/templates/TemplateEditor.tsx',
  'src/features/templates/TemplateCatalogue.tsx',
];

const progressSources = [
  'src/features/submissions/SubmissionProgressBoard.tsx',
];

const reportSources = [
  'src/features/reports/LiquidityReport.tsx',
];

const cellHistorySources = [
  'src/features/submissions/CellHistoryPanel.tsx',
];

const progressMessageKeys = [
  'progress.emptyTitle',
  'progress.emptyDescription',
  'progress.period',
  'progress.loadingTitle',
  'progress.loadingDescription',
  'progress.errorTitle',
  'progress.title',
  'progress.description',
  'progress.summaryLabel',
  'progress.tableCaption',
  'progress.entity',
  'progress.template',
  'progress.kindLabel',
  'progress.state',
  'progress.dueAt',
  'progress.workingDaysRemaining',
  'progress.lastEvent',
  'progress.noEvent',
  'progress.overdueCount',
  'progress.nextStep',
  'progress.open',
  'progress.openFor',
  'progress.nextSteps.DRAFT',
  'progress.nextSteps.SUBMITTED',
  'progress.nextSteps.UNDER_REVIEW',
  'progress.nextSteps.RETURNED',
  'progress.nextSteps.APPROVED',
  'progress.nextSteps.CANCELLED',
  'progress.kind.UNIT',
  'progress.kind.CONSOLIDATED',
] as const;

const publishMessageKeys = [
  'aggMethodUnsupported',
  'bandOverlap',
  'bindingAddressDuplicate',
  'bindingAddressInvalid',
  'bindingCellMissing',
  'componentKeyInvalid',
  'componentMissing',
  'componentPairInvalid',
  'componentUnregistered',
  'factOwnerCoordinateInvalid',
  'indicatorMissing',
  'inputModeMismatch',
  'multiplePlatformCallsInCell',
  'platformFunctionUnsupported',
  'qualitativeScopeInvalid',
  'writeDerivedOnly',
  'writeFormulaCell',
  'writeSourceInvalid',
  'writeSystemIndicator',
] as const;

const materialiseMessageKeys = [
  'aggMethodUnsupported',
  'bindingAddressInvalid',
  'bindingCellMissing',
  'factCoarserThanRequest',
  'multipleCurrencies',
  'periodOffsetOutOfRange',
  'platformArgumentInvalid',
  'platformFunctionUnknown',
  'platformValueError',
  'platformValueMissing',
] as const;

describe('template issue messages', () => {
  it('has Vietnamese i18n text for every publish and materialise issue key', () => {
    const binding = resources.vi.translation.binding;
    for (const key of publishMessageKeys) {
      expect(binding.publish[key], key).toEqual(expect.any(String));
      expect(binding.publish[key], key).not.toBe(`binding.publish.${key}`);
    }
    for (const key of materialiseMessageKeys) {
      expect(binding.materialise[key], key).toEqual(expect.any(String));
      expect(binding.materialise[key], key).not.toBe(`binding.materialise.${key}`);
    }
  });

  // The list above is hand-copied, so it cannot see a key the designer screen
  // uses and nobody defined — `t()` then renders the key itself, which is
  // invisible to every green suite and obvious to a client. Read the source
  // instead of a list.
  it('defines every templates.* key the designer screens ask for', () => {
    const used = new Set<string>();
    for (const source of designerSources) {
      const text = readFileSync(path.resolve(__dirname, '..', source), 'utf8');
      for (const match of text.matchAll(/\bt\(\s*'(templates\.[A-Za-z0-9_.]+)'/g)) {
        used.add(match[1]!);
      }
    }
    expect(used.size).toBeGreaterThan(20);

    const missing = [...used].filter((key) => {
      const value = key.split('.').reduce<unknown>(
        (node, part) => (typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined),
        resources.vi.translation,
      );
      return typeof value !== 'string' || value.length === 0 || value === key;
    });

    expect(missing.sort()).toEqual([]);
  });

  it('defines every progress.* key the progress board asks for', () => {
    const used = new Set<string>(progressMessageKeys);
    for (const source of progressSources) {
      const text = readFileSync(path.resolve(__dirname, '..', source), 'utf8');
      for (const match of text.matchAll(/\bt\(\s*'(progress\.[A-Za-z0-9_.]+)'/g)) {
        used.add(match[1]!);
      }
    }

    const missing = [...used].filter((key) => {
      const value = key.split('.').reduce<unknown>(
        (node, part) => (typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined),
        resources.vi.translation,
      );
      return typeof value !== 'string' || value.length === 0 || value === key;
    });

    expect(missing.sort()).toEqual([]);
  });

  it('defines every reports.* key the liquidity report asks for', () => {
    const used = new Set<string>();
    for (const source of reportSources) {
      const text = readFileSync(path.resolve(__dirname, '..', source), 'utf8');
      for (const match of text.matchAll(/\bt\(\s*'(reports\.[A-Za-z0-9_.]+)'/g)) {
        used.add(match[1]!);
      }
    }

    const missing = [...used].filter((key) => {
      const value = key.split('.').reduce<unknown>(
        (node, part) => (typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined),
        resources.vi.translation,
      );
      return typeof value !== 'string' || value.length === 0 || value === key;
    });

    expect(missing.sort()).toEqual([]);
  });

  it('defines every detail.* key the cell history panel asks for', () => {
    const used = new Set<string>();
    for (const source of cellHistorySources) {
      const text = readFileSync(path.resolve(__dirname, '..', source), 'utf8');
      for (const match of text.matchAll(/\bt\(\s*'(detail\.[A-Za-z0-9_.]+)'/g)) {
        used.add(match[1]!);
      }
    }

    const missing = [...used].filter((key) => {
      const value = key.split('.').reduce<unknown>(
        (node, part) => (typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined),
        resources.vi.translation,
      );
      return typeof value !== 'string' || value.length === 0 || value === key;
    });

    expect(missing.sort()).toEqual([]);
  });
});
