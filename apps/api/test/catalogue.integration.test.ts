import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS } from '@tide/db';
import { catalogueResponseSchema } from '@tide/shared';

import { InMemoryWorkbookFileStore } from '../src/binding/file-store';
import { CatalogueController } from '../src/catalogue/catalogue.controller';
import { CatalogueService } from '../src/catalogue/catalogue.service';
import { PostgresCatalogueRepository } from '../src/data/catalogue.repository';
import { RequestContextProvider } from '../src/http/request-context';
import { publishDemoWorkbook } from '../src/demo/publish';
import type { TestDatabase } from './support/test-database';
import { createTestDatabase } from './support/test-database';

const OTHER_TENANT_ID = '00000000-0000-4000-8000-00000000a001';
const OTHER_INDICATOR_ID = '00000000-0000-4000-8000-00000000a201';
const OTHER_DIM_TUPLE_ID = '00000000-0000-4000-8000-00000000a301';
const OTHER_CURRENCY_CODE = 'TBC';
const SYSTEM_INDICATOR_ID = '00000000-0000-4000-8000-00000000a401';
const SHARED_COMPONENT_KEY = 'shared-component';

function catalogueFor(
  database: TestDatabase['database'],
  tenantId: string,
) {
  const repository = new PostgresCatalogueRepository(database);
  const requestContext = new RequestContextProvider({
    tideContext: {
      tenantId,
      actor: { userId: 'catalogue-fixture', entityId: SEED_IDS.parent },
      roleCode: 'PARENT_APPROVER',
    },
  });
  return new CatalogueController(new CatalogueService(requestContext, repository));
}

describe('GET /catalogue against seeded PostgreSQL', () => {
  let testDatabase: TestDatabase;

  beforeAll(async () => {
    testDatabase = await createTestDatabase();
    await publishDemoWorkbook(testDatabase.database, new InMemoryWorkbookFileStore());

    await testDatabase.database.insertInto('tenant').values({
      tenant_id: OTHER_TENANT_ID,
      code: 'TENANT_B',
      name: 'Tenant B',
    }).execute();
    await testDatabase.database.insertInto('indicator').values({
      indicator_id: OTHER_INDICATOR_ID,
      tenant_id: OTHER_TENANT_ID,
      code: 'TENANT_B_INDICATOR',
      name: 'Tenant B indicator',
      parent_id: null,
      agg_method: 'SUM',
      input_mode: 'INPUT_ONLY',
      value_type: 'MONEY',
      unit: 'USD',
      sign_convention: 'NATURAL',
    }).execute();
    await testDatabase.database.insertInto('indicator_component').values({
      tenant_id: OTHER_TENANT_ID,
      indicator_id: OTHER_INDICATOR_ID,
      component_key: 'tenant-b-component',
      name: 'Tenant B component',
    }).execute();
    await testDatabase.database.insertInto('currency').values({
      tenant_id: OTHER_TENANT_ID,
      code: OTHER_CURRENCY_CODE,
      minor_unit: 2,
      name: 'Tenant B currency',
    }).execute();
    await testDatabase.database.insertInto('dim_tuple').values({
      tuple_id: OTHER_DIM_TUPLE_ID,
      tenant_id: OTHER_TENANT_ID,
      signature: '',
      arity: 0,
    }).execute();

    await testDatabase.database.insertInto('indicator').values({
      indicator_id: SYSTEM_INDICATOR_ID,
      tenant_id: SEED_IDS.tenant,
      code: 'SYSTEM_CHILD',
      name: 'System child indicator',
      parent_id: SEED_IDS.indicators.cashNet,
      agg_method: 'SUM',
      input_mode: 'DERIVED_ONLY',
      value_type: 'MONEY',
      unit: 'VND',
      sign_convention: 'NATURAL',
    }).execute();
    await testDatabase.database.insertInto('indicator_component').values([
      {
        tenant_id: SEED_IDS.tenant,
        indicator_id: SEED_IDS.indicators.cashOpening,
        component_key: SHARED_COMPONENT_KEY,
        name: 'Opening shared component',
      },
      {
        tenant_id: SEED_IDS.tenant,
        indicator_id: SEED_IDS.indicators.cashClosing,
        component_key: SHARED_COMPONENT_KEY,
        name: 'Closing shared component',
      },
    ]).execute();
  }, 60_000);

  afterAll(async () => {
    await testDatabase?.cleanup();
  });

  it('keeps every catalogue resource inside the authenticated tenant', async () => {
    const response = await catalogueFor(testDatabase.database, SEED_IDS.tenant).getCatalogue();
    const parsed = catalogueResponseSchema.parse(response);
    const encoded = JSON.stringify(parsed);

    expect(parsed.indicators.filter((indicator) => (
      indicator.indicatorId === OTHER_INDICATOR_ID || indicator.code === 'TENANT_B_INDICATOR'
    ))).toEqual([]);
    expect(parsed.currencies.filter((currency) => currency.code === OTHER_CURRENCY_CODE)).toEqual([]);
    expect(encoded).not.toContain(OTHER_TENANT_ID);
    expect(encoded).not.toContain('TENANT_B');
    expect(encoded).not.toContain('tenant-b-component');
    expect(encoded).not.toContain(OTHER_DIM_TUPLE_ID);
  });

  it('nests equal component keys under the indicator that owns each one', async () => {
    const response = await catalogueFor(testDatabase.database, SEED_IDS.tenant).getCatalogue();
    const opening = response.indicators.find((indicator) => (
      indicator.indicatorId === SEED_IDS.indicators.cashOpening
    ));
    const closing = response.indicators.find((indicator) => (
      indicator.indicatorId === SEED_IDS.indicators.cashClosing
    ));

    expect(opening?.components).toContainEqual({
      componentKey: SHARED_COMPONENT_KEY,
      name: 'Opening shared component',
    });
    expect(closing?.components).toContainEqual({
      componentKey: SHARED_COMPONENT_KEY,
      name: 'Closing shared component',
    });
    expect(response.indicators
      .filter((indicator) => ![opening?.indicatorId, closing?.indicatorId].includes(indicator.indicatorId))
      .every((indicator) => indicator.components.every((component) => (
        component.componentKey !== SHARED_COMPONENT_KEY
      )))).toBe(true);
  });

  it('returns parentId for a system indicator', async () => {
    const response = await catalogueFor(testDatabase.database, SEED_IDS.tenant).getCatalogue();
    const systemIndicator = response.indicators.find((indicator) => indicator.indicatorId === SYSTEM_INDICATOR_ID);

    expect(systemIndicator?.parentId).toBe(SEED_IDS.indicators.cashNet);
  });

  // Enumerated from the catalogue, not from a written list: several indicators
  // deliberately share a component *key* to keep a band contiguous, and the
  // defect this guards was four of them sharing one section-level *name*, so
  // the source bar said "Dòng tiền ra hoạt động kinh doanh" on the tax line. A
  // list of the six known indicators would let the seventh pass in silence.
  it('never lets two indicators share one component name', async () => {
    const response = await catalogueFor(testDatabase.database, SEED_IDS.tenant).getCatalogue();
    const owners = new Map<string, string[]>();
    for (const indicator of response.indicators) {
      for (const component of indicator.components) {
        owners.set(component.name, [...owners.get(component.name) ?? [], indicator.code]);
      }
    }

    const shared = [...owners].filter(([, codes]) => codes.length > 1);
    expect(shared).toEqual([]);
    expect(owners.size).toBeGreaterThan(0);
  });

  it('parses the endpoint response against the shared Zod contract', async () => {
    const response = await catalogueFor(testDatabase.database, SEED_IDS.tenant).getCatalogue();

    expect(() => catalogueResponseSchema.parse(response)).not.toThrow();
  });

  it('reports the current unpaginated catalogue size', async () => {
    const response = await catalogueFor(testDatabase.database, SEED_IDS.tenant).getCatalogue();

    expect(response.indicators).toHaveLength(21);
    expect(response.currencies).toHaveLength(2);
    expect(response.dimensionTuples).toHaveLength(1);
    expect(response.indicators.reduce((total, indicator) => total + indicator.components.length, 0)).toBe(24);
  });
});
