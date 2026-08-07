export type ExportErrorCode =
  | 'NOT_FOUND'
  | 'QUEUE_UNAVAILABLE'
  | 'NOT_READY'
  | 'FILE_NOT_FOUND'
  | 'FILE_EXPIRED'
  /**
   * The store could not be reached or refused us. Distinct from FILE_NOT_FOUND
   * on purpose: telling a user their file does not exist when the object store
   * is down sends them to re-run an export that will fail the same way, and
   * sends the operator looking in the wrong place.
   */
  | 'FILE_STORE_UNAVAILABLE'
  | 'SNAPSHOT_MISSING'
  | 'MATERIALISE_FAILED'
  | 'GENERATION_FAILED'
  | 'CURRENCY_UNRESOLVED'
  | 'FORMAT_UNSUPPORTED';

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
    readonly code: 'FILE_NOT_FOUND' | 'FILE_WRITE_FAILED' | 'FILE_DELETE_FAILED' | 'FILE_STORE_UNAVAILABLE',
    message: string,
  ) {
    super(message);
    this.name = 'ExportFileStoreError';
  }
}
