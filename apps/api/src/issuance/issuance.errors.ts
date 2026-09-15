export type IssuanceErrorCode =
  | 'TEMPLATE_VERSION_NOT_FOUND'
  | 'TEMPLATE_NOT_PUBLISHED'
  | 'ISSUANCE_NOT_FOUND'
  | 'ISSUANCE_TARGET_INVALID'
  | 'ISSUANCE_SCOPE_MISMATCH'
  | 'CALENDAR_UNAVAILABLE'
  | 'CONSOLIDATION_METHOD_UNSUPPORTED';

export class IssuanceError extends Error {
  constructor(
    readonly code: IssuanceErrorCode,
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'IssuanceError';
  }
}
