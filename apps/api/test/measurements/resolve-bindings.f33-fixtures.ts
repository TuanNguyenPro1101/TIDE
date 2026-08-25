import { SEED_IDS, type TideDatabase } from '@tide/db';

export function measurementEntityId(index: number): string {
  return '00000000-0000-4000-8000-00000000d' + String(index).padStart(3, '0');
}

export async function addMeasurementEntities(database: TideDatabase, count: number): Promise<readonly string[]> {
  if (count === 0) return [];
  const values = Array.from({ length: count }, (_, index) => {
    const code = 'UNIT_' + String.fromCharCode('D'.charCodeAt(0) + index);
    return {
      entity_id: measurementEntityId(index + 1),
      tenant_id: SEED_IDS.tenant,
      code,
      name: code,
      entity_type: 'MEMBER_UNIT' as const,
      valid_from: '2026-01-01',
    };
  });
  await database.insertInto('entity').values(values).execute();
  await database.insertInto('entity_edge').values(values.map((value) => ({
    hv_id: SEED_IDS.hierarchy,
    child_entity_id: value.entity_id,
    parent_entity_id: SEED_IDS.parent,
    tenant_id: SEED_IDS.tenant,
    ownership_pct: 100,
    method: 'FULL' as const,
  }))).execute();
  return values.map((value) => value.entity_id);
}
