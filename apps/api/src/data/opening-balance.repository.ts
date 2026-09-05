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

      // D7-GAP / S1 — the product route into the fact store that lets a signed
      // figure move.
      //
      // Rule #1 permits INSERT and `valid_from` is writer-supplied, so a load
      // dated behind a watermark that has already been signed changes an
      // approved report with no UPDATE and no new version. The audit's own
      // demonstration was exactly this shape: a prior-period closing balance,
      // dated behind the watermark of the *next* period's approved
      // submission, which reads it as its opening.
      //
      // So the check looks forward as well as at the coordinate itself: this
      // entity's approved submissions in the same scenario, at this period or
      // any later one, whose watermark is at or after the entry's date. It is
      // application-level and it is not a control against a direct SQL writer
      // — that residue is what the approval render hash detects (0025). This
      // closes the route the product itself offers.
      for (const entry of input.entries) {
        const signed = await transaction
          .selectFrom('submission as s')
          .innerJoin('derivation_snapshot as snapshot', (join) => join
            .onRef('snapshot.snapshot_id', '=', 's.snapshot_id')
            .onRef('snapshot.tenant_id', '=', 's.tenant_id'))
          .innerJoin('period as signed_period', (join) => join
            .onRef('signed_period.period_id', '=', 's.period_id')
            .onRef('signed_period.tenant_id', '=', 's.tenant_id'))
          .innerJoin('period as entry_period', (join) => join
            .on('entry_period.period_id', '=', entry.periodId)
            .onRef('entry_period.tenant_id', '=', 's.tenant_id'))
          .select(['s.submission_id', 'snapshot.fact_watermark'])
          .where('s.tenant_id', '=', input.tenantId)
          .where('s.entity_id', '=', entry.entityId)
          .where('s.scenario_id', '=', entry.scenarioId)
          .where('s.state', '=', 'APPROVED')
          .whereRef('signed_period.start_date', '>=', 'entry_period.start_date')
          .where('snapshot.fact_watermark', '>=', new Date(entry.validFrom))
          .orderBy('snapshot.fact_watermark', 'desc')
          .executeTakeFirst();
        if (signed) {
          throw new Error(
            `Opening-balance entry is dated ${entry.validFrom}, at or behind the watermark `
            + `${signed.fact_watermark.toISOString()} of approved submission ${signed.submission_id}`,
          );
        }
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
