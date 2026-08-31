import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';

export const READINESS_REPOSITORY = Symbol('READINESS_REPOSITORY');

export class PostgresReadinessRepository {
  constructor(private readonly database: TideDatabase) {}

  async check(): Promise<boolean> {
    try { await sql`select 1`.execute(this.database); return true; } catch { return false; }
  }
}
