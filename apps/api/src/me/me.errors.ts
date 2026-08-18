export class MeError extends Error {
  constructor(
    readonly code: 'NOT_FOUND',
    message: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'MeError';
  }
}
