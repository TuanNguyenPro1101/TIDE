export type ExportErrorCode =
  | 'NOT_FOUND'
  | 'QUEUE_UNAVAILABLE'
  | 'NOT_READY'
  | 'FILE_NOT_FOUND'
  | 'SNAPSHOT_MISSING'
  | 'MATERIALISE_FAILED'
  | 'GENERATION_FAILED'
  | 'CURRENCY_UNRESOLVED';

export class ExportError extends Error {
  constructor(
    readonly code: ExportErrorCode,
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'ExportError';
  }
}

export class ExportFileStoreError extends Error {
  constructor(
    readonly code: 'FILE_NOT_FOUND' | 'FILE_WRITE_FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'ExportFileStoreError';
  }
}
