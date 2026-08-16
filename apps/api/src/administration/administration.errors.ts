export class AdministrationError extends Error {
  constructor(
    readonly code: 'UNAUTHORISED',
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'AdministrationError';
  }
}
