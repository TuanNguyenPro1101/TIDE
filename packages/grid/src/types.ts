import type { CellAddr, CellValue, WorkbookDef } from '@tide/calc-engine';

export type GridLocale = 'vi';

/** A TIDE-shaped edit emitted by the grid; no engine object crosses this boundary. */
export interface CellEdit {
  readonly addr: CellAddr;
  readonly value: CellValue;
}

/** The small lifecycle surface the React component needs from a grid engine. */
export interface GridInstance {
  mount(
    host: HTMLElement,
    workbook: WorkbookDef,
    readOnly: boolean,
    onCellsChanged: (cells: CellEdit[]) => void,
  ): void | Promise<void>;
  dispose(): void;
}

export type GridInstanceFactory = () => GridInstance;

export interface GridProps {
  workbook: WorkbookDef;
  readOnly: boolean;
  onCellsChanged: (cells: CellEdit[]) => void;
  locale: GridLocale;
  /** Test seam for lifecycle tests; production uses the pinned OSS adapter. */
  instanceFactory?: GridInstanceFactory;
}

export interface SubmissionCellBatch {
  readonly submissionId: string;
  readonly cells: readonly CellEdit[];
}
