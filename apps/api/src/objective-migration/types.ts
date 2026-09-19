/**
 * Types for the Q1/Q2 objective-result migration reader (M7a, BRIEF-M7a.md).
 *
 * No `zod` here: `apps/api` has no `zod` dependency and adding one is
 * Ask first (BRIEF-M7a.md, Out of scope). M7b decides whether it needs a
 * runtime schema over this shape; this module only carries the static type.
 */

/** How a code's blocks were resolved into what is kept (rule 6, BRIEF-M7a.md). */
export type ObjectiveClassification = 'SINGLE' | 'RESUBMISSION' | 'MULTI_MEASURE';

export interface SourceMapRegisterColumns {
  level1: string;
  level2: string;
  level3: string;
  tctLink: string;
  ownerUnit: string;
  coordinatingUnit: string;
  code: string;
  detail: string;
  indicator: string;
}

export interface SourceMapRegister {
  sheet: string;
  headerRow: number;
  columns: SourceMapRegisterColumns;
}

/** One quarter's result sheet: `quarter` is `YYYY-Qn`, e.g. `2026-Q1`. */
export interface SourceMapResultSheet {
  quarter: string;
  sheet: string;
  headerRow: number;
}

export interface SourceMapResultColumns {
  date: string;
  code: string;
  ownerUnit: string;
  result: string;
  milestone: string;
  status: string;
  reason: string;
  attachment: string;
}

/**
 * M7b additions (BRIEF-M7b.md, "Environment"): the entity catalogue, the
 * migration tenant's own code/name, and which demo Keycloak account views
 * which entity. Optional so M7a's source map (and its fixtures) stay valid
 * without these keys.
 */
export interface SourceMapEntities {
  sheet: string;
  firstRow: number;
  lastRow: number;
  codeColumn: string;
  nameColumn: string;
  parentCode: string;
  branchCodes: string[];
}

export interface SourceMapTenant {
  code: string;
  name: string;
}

/** Keys are demo Keycloak usernames (e.g. `parent-demo`); values are entity codes. */
export type SourceMapViewers = Record<string, string>;

export interface SourceMap {
  register: SourceMapRegister;
  results: SourceMapResultSheet[];
  resultColumns: SourceMapResultColumns;
  entities?: SourceMapEntities;
  tenant?: SourceMapTenant;
  viewers?: SourceMapViewers;
}

/** One row of the entity catalogue sheet (M7b ruling 2). */
export interface EntityCatalogRow {
  sourceRow: number;
  code: string;
  name: string;
  entityType: 'PARENT' | 'BRANCH' | 'MEMBER_UNIT';
}

/** A register row, all nine columns kept as trimmed text (BRIEF-M7a.md, Field normalization). */
export interface RegisterRow {
  sourceRow: number;
  level1: string;
  level2: string;
  level3: string;
  tctLink: string;
  ownerUnit: string;
  coordinatingUnit: string;
  code: string;
  detail: string;
  indicator: string;
}

/**
 * A kept result row for M7b to consume. `unit` is the code's middle token
 * (rule 2), never the `ownerUnit` column, which is kept separately as raw
 * text. `date` is the normalized ISO date or `null` when the cell is an
 * anomaly (unparseable, or outside the quarter's three allowed dates);
 * `dateAnomaly` says which. `status` is the mapped enum value or `null`
 * when the raw text did not match (rule: Field normalization); `statusRaw`
 * always carries the trimmed original text.
 */
export interface DatasetResultRow {
  quarter: string;
  sourceRow: number;
  code: string;
  unit: string | null;
  classification: ObjectiveClassification;
  measureIndex: number;
  measureCount: number;
  date: string | null;
  dateAnomaly: boolean;
  status: string | null;
  statusRaw: string;
  result: string;
  milestone: string;
  reason: string;
  attachment: string;
  ownerUnit: string;
}

export interface Dataset {
  register: RegisterRow[];
  results: DatasetResultRow[];
}
