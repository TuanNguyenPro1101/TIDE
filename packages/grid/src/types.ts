import type { CellAddr, CellValue, WorkbookDef } from '@tide/calc-engine';

export type GridLocale = 'vi';

/** A TIDE-shaped edit emitted by the grid; no engine object crosses this boundary. */
export interface CellEdit {
  readonly addr: CellAddr;
  readonly value: CellValue;
  /** D52 — adjustment explanations travel with the value in one batch. */
  readonly reason?: string | null;
}

export interface NumericEditRejection {
  readonly addr: CellAddr;
  readonly input: string;
}

/** Pull-only read of values already calculated by the native workbook. */
export type GridValueReader = (addrs: readonly CellAddr[]) => readonly CellValue[];

/** Mutable hand-off for consumers that need to re-read after an edit batch. */
export interface GridValueReaderRef {
  current: GridValueReader | null;
}

export interface GridReasonRow {
  readonly addr: CellAddr;
  readonly value: CellValue;
  readonly reason: string | null;
  readonly editable: boolean;
  readonly label: string;
  readonly ariaLabel: string;
}

/** The small lifecycle surface the React component needs from a grid engine. */
export interface GridInstance {
  mount(
    host: HTMLElement,
    workbook: WorkbookDef,
    readOnly: boolean,
    onCellsChanged: (cells: CellEdit[]) => void,
    onSelectionChanged?: (addr: CellAddr | null) => void,
    markedCells?: readonly CellAddr[],
    selectedCell?: CellAddr | null,
    onCellEditRejected?: (rejection: NumericEditRejection) => void,
    onRecalculated?: () => void,
  ): void | Promise<void>;
  /** Move the engine viewport by a browser wheel delta. */
  scrollBy(deltaX: number, deltaY: number): void;
  /** Resize the existing engine surface without rebuilding its workbook. */
  resize(): void;
  /** Read native values without exposing Univer types across the package boundary. */
  readValues(addrs: readonly CellAddr[]): readonly CellValue[];
  /**
   * Inspection seam for the member list rule on a cell: the codes it offers
   * (`null` when the cell carries no rule) and its current validator verdict.
   * Sibling of `readValues` — pull-only, no Univer type crosses the boundary.
   * Optional: only the native adapter implements it, for the browser fixture.
   */
  inspectValidation?(addr: CellAddr): Promise<{
    readonly criteria: readonly string[] | null;
    readonly status: 'valid' | 'invalid' | 'validating' | null;
  }>;
  dispose(): void;
}

export type GridInstanceFactory = () => GridInstance;

export interface GridProps {
  workbook: WorkbookDef;
  readOnly: boolean;
  onCellsChanged: (cells: CellEdit[]) => void;
  locale: GridLocale;
  /** The selected formula or structured binding description, localized by the SPA. */
  formulaBarLabel?: string;
  formulaBarValue?: string | null;
  /** Rendered beside the engine canvas so an amount and its reason stay visible together. */
  reasonRows?: readonly GridReasonRow[];
  reasonHeader?: string;
  /** The workspace opens this when a changed adjustment still needs a reason. */
  reasonPanelOpen?: boolean;
  onReasonPanelOpenChange?: (open: boolean) => void;
  reasonPanelOpenLabel?: string;
  reasonPanelCloseLabel?: string;
  /** Cells with publish issues are marked without changing the authored workbook. */
  markedCells?: readonly CellAddr[];
  /** The selected cell drives the authoring inspector. */
  selectedCell?: CellAddr | null;
  onSelectionChanged?: (addr: CellAddr | null) => void;
  /** Numeric input that cannot be parsed is refused instead of becoming text. */
  onCellEditRejected?: (rejection: NumericEditRejection) => void;
  /** Pull handle used to re-read native formula results after an edit batch. */
  readValuesRef?: GridValueReaderRef;
  /** Notify after the native formula engine has applied the latest result. */
  onRecalculated?: () => void;
  /** Test seam for lifecycle tests; production uses the pinned OSS adapter. */
  instanceFactory?: GridInstanceFactory;
}

export interface SubmissionCellBatch {
  readonly submissionId: string;
  readonly cells: readonly CellEdit[];
}
