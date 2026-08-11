export interface RuntimeConfig {
  apiBaseUrl: string;
  keycloak: {
    issuerUrl: string;
    clientId: string;
  };
}

export const DEFAULT_KEYCLOAK_ISSUER_URL = 'http://keycloak.localhost:8081/realms/tide';

export const defaultRuntimeConfig: RuntimeConfig = {
  apiBaseUrl: '/api',
  keycloak: {
    issuerUrl: DEFAULT_KEYCLOAK_ISSUER_URL,
    clientId: 'tide-web',
  },
};

export class RuntimeConfigError extends Error {
  constructor() {
    super('The runtime configuration is invalid.');
    this.name = 'RuntimeConfigError';
  }
}

function readString(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new RuntimeConfigError();
  }
  return value.trim();
}

function assertSameOriginApiBaseUrl(value: string): string {
  if (typeof window === 'undefined') return value;

  const url = new URL(value, window.location.origin);
  if (url.origin !== window.location.origin) {
    throw new RuntimeConfigError();
  }
  return `${url.pathname.replace(/\/$/, '')}${url.search}${url.hash}`;
}

export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  let response: Response;
  try {
    response = await fetch('/config.json', { cache: 'no-store' });
  } catch {
    throw new RuntimeConfigError();
  }

  if (!response.ok) throw new RuntimeConfigError();

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new RuntimeConfigError();
  }

  if (typeof payload !== 'object' || payload === null) throw new RuntimeConfigError();
  const record = payload as {
    apiBaseUrl?: unknown;
    keycloak?: { issuerUrl?: unknown; clientId?: unknown };
  };
  if (typeof record.keycloak !== 'object' || record.keycloak === null) {
    throw new RuntimeConfigError();
  }

  const apiBaseUrl = assertSameOriginApiBaseUrl(readString(record.apiBaseUrl));
  const issuerUrl = readString(record.keycloak.issuerUrl).replace(/\/$/, '');
  const clientId = readString(record.keycloak.clientId);

  return {
    apiBaseUrl,
    keycloak: { issuerUrl, clientId },
  };
}
