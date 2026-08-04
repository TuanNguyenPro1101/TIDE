/**
 * Golden-file fixture format.
 *
 * This is the most important test asset in the project. It is simultaneously
 * the engine selection criterion, the safety net if we ever swap engines, and
 * the evidence we hand the client when they ask whether the formulas compute
 * the same as Excel.
 *
 * ## The expected answer is a precommitted golden value
 *
 * Extracted cases use the result Excel itself cached in the workbook the last
 * time it calculated. Hand-authored commitment cases are the explicit
 * Appendix A exception: their expected values are computed from the literals
 * before an engine is run. Both forms are fixed before comparison, so the
 * runner never derives an expected value from the engine under test.
 *
 * Cells whose cached result is an error are excluded from the corpus. The
 * pilot workbook is 8.3% broken and the USD workbook 32.2%; those cells are
 * broken at source and prove nothing about an engine.
 *
 * ## Fixtures carry no business content
 *
 * Formulas, coordinates and numbers only. Entity, project and customer names
 * are replaced with tokens (`PROJ_A`, `UNIT_1`) and figures are scaled on
 * extraction. The corpus itself is never committed.
 */

import { z } from 'zod';

/**
 * Which stratum a case belongs to. The strata do not gate equally, so the
 * runner has to know which is which — see ROADMAP Gate 1.
 */
export const fixtureStratumSchema = z.enum([
  /** Appendix A commitment: what we sold. Must be 100%. */
  'A_COMMITMENT',
  /** The real cash-flow cluster: what the pilot runs on. Must be 100%. */
  'B_PILOT',
  /** GETPIVOTDATA reproduced through AGG(). Must be 100%. */
  'B2_AGG',
  /** Repository-wide heavy hitters. Measured and reported; gates Phase 2–3, not Phase 1. */
  'C_REPO_WIDE',
]);

export type FixtureStratum = z.infer<typeof fixtureStratumSchema>;

const cellErrorSchema = z.object({
  kind: z.literal('error'),
  code: z.enum(['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NULL!', '#NUM!']),
});

const cellValueSchema = z.union([z.number(), z.string(), z.boolean(), cellErrorSchema, z.null()]);

const a1Schema = z
  .string()
  .regex(/^(?:'[^']+'|[^!]+)!\$?[A-Z]+\$?\d+$/, 'must be a sheet-qualified A1 reference');

/**
 * Where a case came from. Mandatory, and not bureaucracy: when a case fails
 * we need to know whether it reflects something real before we change an
 * engine decision over it.
 */
export const fixtureProvenanceSchema = z.object({
  /** Anonymised workbook identifier, never the client's filename. */
  workbook: z.string().min(1),
  sheet: z.string().min(1),
  cell: z.string().min(1),
  /** How often this shape occurs in the corpus — drives triage order on failure. */
  occurrences: z.number().int().positive().optional(),
  /** Set when the case was written by hand rather than extracted. */
  handAuthored: z.boolean().default(false),
});

export const fixtureCaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'kebab-case'),
  stratum: fixtureStratumSchema,
  /** Excel functions the case exercises, uppercase. Drives per-function reporting. */
  functions: z.array(z.string().regex(/^[A-Z][A-Z0-9._]*$/)).min(1),
  description: z.string().min(1),

  /** Sheets and their literal input cells, in A1 notation for readability. */
  inputs: z.record(a1Schema, cellValueSchema),

  /**
   * Input cells that are themselves formulas.
   *
   * Extracted cases flatten precedents to literals so a failure names one
   * formula rather than a chain. That is right for isolation and wrong for one
   * specific thing: `SUBTOTAL(9,…)` **ignores nested SUBTOTAL results inside
   * its range**, which is the behaviour that separates it from `SUM`. Flatten
   * the inner subtotal to a number and the outer one has nothing to ignore, so
   * the test passes on an engine that would silently double every consolidated
   * total in the pilot form — a shape that occurs 176 times.
   *
   * Use this only where the nesting *is* the thing under test.
   */
  inputFormulas: z.record(a1Schema, z.string().min(1)).optional(),
  /** The cell under test, and the formula in it, without the leading `=`. */
  target: a1Schema,
  formula: z.string().min(1),

  /** The precommitted golden result for `target`. */
  expected: cellValueSchema,

  /**
   * What a correct engine is expected to do with this case.
   *
   * `unsupported` is for functions that are specified but deliberately not
   * built yet — the rest of the `AGG` family in Phase 1 (D42). Without it, a
   * fully correct Phase 1 engine reports four failures and the gate can never
   * go green, which trains everyone to ignore a red result.
   *
   * When one of them is implemented its case starts failing until the fixture
   * is updated. That is intended: a specified function nothing exercises is one
   * that quietly stops matching its specification.
   */
  expectedOutcome: z.enum(['pass', 'unsupported']).default('pass'),

  /**
   * Pre-resolved platform-function values, keyed by `platformCallKey` (D36).
   * Required for platform-function cases in the hand-authored commitment
   * suite and for `B2_AGG` cases. A case that needs platform data but carries
   * none is incomplete.
   */
  platformData: z.record(z.string(), cellValueSchema).optional(),

  /**
   * Per-case override of the comparison tolerance. Use sparingly and say why
   * in `description`; the default exists so nobody negotiates it case by case
   * after seeing a result.
   */
  toleranceOverride: z.number().positive().optional(),

  provenance: fixtureProvenanceSchema,
});

export type FixtureCase = z.infer<typeof fixtureCaseSchema>;

export const fixtureSuiteSchema = z.object({
  version: z.literal(1),
  /** Free-text note about how this suite was extracted, for reproducibility. */
  extractedBy: z.string().min(1),
  cases: z.array(fixtureCaseSchema).min(1),
});

export type FixtureSuite = z.infer<typeof fixtureSuiteSchema>;

/**
 * Comparison rules, fixed before any result is seen.
 *
 * A threshold agreed after seeing the number is not a threshold. These are
 * pre-committed in ROADMAP Gate 1; changing one is a decision taken with the
 * founder, not an adjustment made by whoever is debugging a failure.
 */
export const COMPARISON = {
  /** Relative tolerance against Excel's cached value. */
  relativeTolerance: 1e-9,
  /**
   * Node and browser must agree exactly. Different results from the same
   * engine on the same input means the server figure and the figure the user
   * approved can differ — which breaks R5 in a way no tolerance can excuse.
   */
  nodeBrowserParity: 'bit-identical',
} as const;

/** Whether a computed value matches Excel's cached value. */
export function matches(
  actual: unknown,
  expected: unknown,
  relativeTolerance: number = COMPARISON.relativeTolerance,
): boolean {
  if (typeof actual === 'number' && typeof expected === 'number') {
    if (Number.isNaN(actual) || Number.isNaN(expected)) {
      return false;
    }
    if (actual === expected) {
      return true;
    }
    const scale = Math.max(Math.abs(actual), Math.abs(expected));
    return Math.abs(actual - expected) <= relativeTolerance * scale;
  }

  if (
    typeof actual === 'object' &&
    actual !== null &&
    typeof expected === 'object' &&
    expected !== null
  ) {
    const a = actual as { kind?: unknown; code?: unknown };
    const e = expected as { kind?: unknown; code?: unknown };
    return a.kind === 'error' && e.kind === 'error' && a.code === e.code;
  }

  return Object.is(actual, expected);
}
