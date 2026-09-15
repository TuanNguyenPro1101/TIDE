/**
 * Foreseeable states of the binding layer, as codes rather than prose.
 *
 * `materialise` also throws bare `Error` for a bad watermark or a bad eval
 * context. Those stay bare on purpose: they mean the *caller* is wrong, and a
 * caller bug has no business becoming a user-facing error code. These two are
 * different — they are ordinary states of the data, reachable by anyone who
 * seeds a database and opens a submission before the template is published.
 */
export class BindingError extends Error {
  constructor(
    readonly code:
      | 'TEMPLATE_VERSION_NOT_FOUND'
      | 'TEMPLATE_NOT_PUBLISHED'
      | 'TEMPLATE_VERSION_NOT_DRAFT'
      | 'TEMPLATE_SOURCE_NOT_PUBLISHED'
      | 'TEMPLATE_DRAFT_EXISTS'
      | 'TEMPLATE_VERSION_CONFLICT'
      | 'TEMPLATE_CODE_EXISTS',
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'BindingError';
  }
}

export class WorkflowRouteCopyError extends Error {
  constructor(
    readonly code: 'SOURCE_ROUTE_MISSING' | 'TARGET_ROUTE_CONFLICT',
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'WorkflowRouteCopyError';
  }
}

export class IssuanceScopeConflictError extends Error {
  constructor(
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'IssuanceScopeConflictError';
  }
}
