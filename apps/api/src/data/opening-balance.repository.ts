import { randomUUID } from 'node:crypto';

import type { TideDatabase } from '@tide/db';
import type { OpeningBalanceLoad } from '@tide/shared';

export interface OpeningBalanceLoadResult {
  readonly loadId: string;
  readonly factIds: readonly string[];
  readonly auditSeq: string;
}

/** The only database writer used by the controlled opening-balance loader. */
export class PostgresOpeningBalanceRepository {
  constructor(private readonly db: TideDatabase) {}

  async insertLoad(input: OpeningBalanceLoad): Promise<OpeningBalanceLoadResult> {
    const loadId = randomUUID();
    const factIds = input.entries.map(() => randomUUID());
    const payload = JSON.stringify({
      loadId,
      factIds,
      entryCount: input.entries.length,
      sourceType: 'INPUT',
      componentKey: 'opening-balance',
      actor: input.actor,
      approvedBy: input.approvedBy,
    });

    return this.db.transaction().execute(async (transaction) => {
      const indicatorIds = [...new Set(input.entries.map((entry) => entry.indicatorId))];
      const registered = await transaction
        .selectFrom('indicator_component')
        .select('indicator_id')
        .where('tenant_id', '=', input.tenantId)
        .where('indicator_id', 'in', indicatorIds)
        .where('component_key', '=', 'opening-balance')
        .execute();
      const registeredIndicatorIds = new Set(registered.map((row) => row.indicator_id));
      const missingIndicatorIds = indicatorIds.filter((indicatorId) => !registeredIndicatorIds.has(indicatorId));
      if (missingIndicatorIds.length > 0) {
        throw new Error(
          `Opening-balance component is not registered for indicator(s): ${missingIndicatorIds.join(', ')}`,
        );
      }

      // Keep each fact write inside this transaction. A later bad coordinate
      // must roll back earlier rows; one multi-row INSERT would make the
      // transaction boundary impossible to prove with the negative fixture.
      for (const [index, entry] of input.entries.entries()) {
        await transaction.insertInto('fact_value').values({
          fact_id: factIds[index]!,
          tenant_id: input.tenantId,
          entity_id: entry.entityId,
          period_id: entry.periodId,
          indicator_id: entry.indicatorId,
          scenario_id: entry.scenarioId,
          dim_tuple_id: entry.dimTupleId,
          fiscal_year: entry.fiscalYear,
          source_type: 'INPUT',
          component_key: 'opening-balance',
          value_num: entry.value,
          currency_code: entry.currencyCode,
          valid_from: new Date(entry.validFrom),
          created_by: input.actor,
          submission_id: null,
          snapshot_id: null,
          reason: entry.reason,
        }).execute();
      }

      const audit = await transaction.insertInto('audit_log').values({
        tenant_id: input.tenantId,
        actor: input.actor,
        action: 'OPENING_BALANCE_LOADED',
        object_type: 'opening_balance_load',
        object_id: loadId,
        payload,
      }).returning('seq').executeTakeFirstOrThrow();

      return {
        loadId,
        factIds,
        auditSeq: String(audit.seq),
      };
    });
  }
}
