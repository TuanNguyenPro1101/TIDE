import type { TideDatabase } from '@tide/db';
import type {
  CatalogueComponent,
  CatalogueCurrency,
  CatalogueDimensionTuple,
  CatalogueIndicator,
  CatalogueResponse,
} from '@tide/shared';

export interface CatalogueRepository {
  getCatalogue(tenantId: string): Promise<CatalogueResponse>;
}

export class PostgresCatalogueRepository implements CatalogueRepository {
  constructor(private readonly database: TideDatabase) {}

  async getCatalogue(tenantId: string): Promise<CatalogueResponse> {
    const [indicatorRows, componentRows, currencyRows, dimensionTupleRows] = await Promise.all([
      this.database
        .selectFrom('indicator')
        .select([
          'indicator_id',
          'code',
          'name',
          'agg_method',
          'input_mode',
          'value_type',
          'unit',
          'sign_convention',
          'parent_id',
        ])
        .where('tenant_id', '=', tenantId)
        .orderBy('code')
        .orderBy('indicator_id')
        .execute(),
      this.database
        .selectFrom('indicator_component')
        .select(['indicator_id', 'component_key', 'name'])
        .where('tenant_id', '=', tenantId)
        .orderBy('indicator_id')
        .orderBy('component_key')
        .execute(),
      this.database
        .selectFrom('currency')
        .select(['code', 'minor_unit', 'name'])
        .where('tenant_id', '=', tenantId)
        .orderBy('code')
        .execute(),
      this.database
        .selectFrom('dim_tuple')
        .select(['tuple_id', 'signature'])
        .where('tenant_id', '=', tenantId)
        .orderBy('signature')
        .orderBy('tuple_id')
        .execute(),
    ]);

    const componentsByIndicator = new Map<string, CatalogueComponent[]>();
    for (const row of componentRows) {
      const components = componentsByIndicator.get(row.indicator_id) ?? [];
      components.push({
        componentKey: row.component_key,
        name: row.name,
      });
      componentsByIndicator.set(row.indicator_id, components);
    }

    const indicators: CatalogueIndicator[] = indicatorRows.map((row) => ({
      indicatorId: row.indicator_id,
      code: row.code,
      name: row.name,
      aggMethod: row.agg_method,
      inputMode: row.input_mode,
      valueType: row.value_type,
      unit: row.unit,
      signConvention: row.sign_convention,
      parentId: row.parent_id,
      components: componentsByIndicator.get(row.indicator_id) ?? [],
    }));

    const currencies: CatalogueCurrency[] = currencyRows.map((row) => ({
      code: row.code,
      minorUnit: row.minor_unit,
      name: row.name,
    }));

    const dimensionTuples: CatalogueDimensionTuple[] = dimensionTupleRows.map((row) => ({
      tupleId: row.tuple_id,
      signature: row.signature,
    }));

    return { indicators, currencies, dimensionTuples };
  }
}
