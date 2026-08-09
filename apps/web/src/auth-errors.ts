export class AuthUnavailableError extends Error {
  constructor() {
    super('The identity provider is unavailable.');
    this.name = 'AuthUnavailableError';
  }
}
