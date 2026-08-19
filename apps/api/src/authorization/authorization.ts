export class AuthorizationError extends Error {
  readonly code = 'UNAUTHORISED' as const;
  readonly params: Readonly<Record<string, unknown>>;

  constructor(message: string, params: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.name = 'AuthorizationError';
    this.params = params;
  }
}

export function assertParentApprover(roleCode: string): void {
  if (roleCode === 'PARENT_APPROVER') return;
  throw new AuthorizationError('Only the parent approver may perform this operation.');
}
