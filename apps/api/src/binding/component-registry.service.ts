import type { TideDatabase } from '@tide/db';
import type { IndicatorComponentRegistration } from '@tide/shared';

export interface ComponentRegistrationResult {
  readonly registered: number;
}

/** The deliberate, non-publish path for extending an indicator's vocabulary. */
export async function registerIndicatorComponents(
  database: TideDatabase,
  input: IndicatorComponentRegistration,
): Promise<ComponentRegistrationResult> {
  return database.transaction().execute(async (transaction) => {
    const indicatorIds = [...new Set(input.components.map((component) => component.indicatorId))];
    const indicators = await transaction
      .selectFrom('indicator')
      .select('indicator_id')
      .where('tenant_id', '=', input.tenantId)
      .where('indicator_id', 'in', indicatorIds)
      .execute();
    const knownIndicatorIds = new Set(indicators.map((indicator) => indicator.indicator_id));
    const missingIndicatorIds = indicatorIds.filter((indicatorId) => !knownIndicatorIds.has(indicatorId));
    if (missingIndicatorIds.length > 0) {
      throw new Error(`Indicator(s) are not registered for tenant: ${missingIndicatorIds.join(', ')}`);
    }

    const existing = await transaction
      .selectFrom('indicator_component')
      .select(['indicator_id', 'component_key'])
      .where('tenant_id', '=', input.tenantId)
      .where('indicator_id', 'in', indicatorIds)
      .execute();
    const existingKeys = new Set(existing.map((component) => `${component.indicator_id}\u0000${component.component_key}`));
    const inputKeys = new Set<string>();
    for (const component of input.components) {
      const key = `${component.indicatorId}\u0000${component.componentKey}`;
      if (existingKeys.has(key)) {
        throw new Error(
          `Indicator component is already registered: ${component.indicatorId}/${component.componentKey}`,
        );
      }
      if (inputKeys.has(key)) {
        throw new Error(
          `Indicator component is repeated in the registration: ${component.indicatorId}/${component.componentKey}`,
        );
      }
      inputKeys.add(key);
    }

    await transaction.insertInto('indicator_component').values(input.components.map((component) => ({
      tenant_id: input.tenantId,
      indicator_id: component.indicatorId,
      component_key: component.componentKey,
      name: component.name,
    }))).execute();

    return { registered: input.components.length };
  });
}
