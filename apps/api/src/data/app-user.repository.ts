import type { TideDatabase } from '@tide/db';

export interface AppUserRecord {
  readonly userId: string;
  readonly tenantId: string;
  readonly externalSubject: string;
  readonly entityId: string;
  readonly roleCode: string;
}

export interface AppUserRepository {
  findActiveByExternalSubject(externalSubject: string): Promise<AppUserRecord | undefined>;
}

/** The identity lookup failed; an absent user is a normal invalid-token result. */
export class AppUserLookupUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('The application-user store is temporarily unavailable.', { cause });
    this.name = 'AppUserLookupUnavailableError';
  }
}

/** The only request-edge lookup from a Keycloak subject into TIDE identity. */
export class PostgresAppUserRepository implements AppUserRepository {
  constructor(private readonly database: TideDatabase) {}

  async findActiveByExternalSubject(externalSubject: string): Promise<AppUserRecord | undefined> {
    let row;
    try {
      row = await this.database
        .selectFrom('app_user')
        .select([
          'user_id',
          'tenant_id',
          'external_subject',
          'entity_id',
          'role_code',
        ])
        .where('external_subject', '=', externalSubject)
        .where('is_active', '=', true)
        .executeTakeFirst();
    } catch (error) {
      throw new AppUserLookupUnavailableError(error);
    }

    return row === undefined
      ? undefined
      : {
        userId: row.user_id,
        tenantId: row.tenant_id,
        externalSubject: row.external_subject,
        entityId: row.entity_id,
        roleCode: row.role_code,
      };
  }
}
