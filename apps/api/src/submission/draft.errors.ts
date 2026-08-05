export type DraftPatchErrorCode =
  | 'NOT_FOUND'
  | 'UNAUTHORISED'
  | 'ILLEGAL_TRANSITION'
  | 'DRAFT_CELL_INVALID';

export class DraftPatchError extends Error {
  constructor(
    readonly code: DraftPatchErrorCode,
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'DraftPatchError';
  }
}
