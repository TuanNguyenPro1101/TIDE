import type { TideDatabase } from '@tide/db';
import { roleCodeSchema, type MeResponse } from '@tide/shared';

export interface MeRepository {
  getProfile(tenantId: string, userId: string): Promise<MeResponse | undefined>;
}

export class PostgresMeRepository implements MeRepository {
  constructor(private readonly database: TideDatabase) {}

  async getProfile(tenantId: string, userId: string): Promise<MeResponse | undefined> {
    const row = await this.database
      .selectFrom('app_user as app_user')
      .innerJoin('entity as entity', (join) => join
        .onRef('entity.entity_id', '=', 'app_user.entity_id')
        .onRef('entity.tenant_id', '=', 'app_user.tenant_id'))
      .select([
        'app_user.display_name as display_name',
        'entity.name as entity_name',
        'entity.code as entity_code',
        'app_user.role_code as role_code',
      ])
      .where('app_user.tenant_id', '=', tenantId)
      .where('app_user.user_id', '=', userId)
      .where('app_user.is_active', '=', true)
      .executeTakeFirst();

    return row === undefined
      ? undefined
      : {
        displayName: row.display_name,
        entityName: row.entity_name,
        entityCode: row.entity_code,
        roleCode: roleCodeSchema.parse(row.role_code),
      };
  }
}
