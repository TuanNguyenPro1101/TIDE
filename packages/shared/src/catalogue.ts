import { z } from 'zod';

export const catalogueComponentSchema = z.object({
  componentKey: z.string().min(1),
  name: z.string().min(1),
});

export const catalogueIndicatorSchema = z.object({
  indicatorId: z.string().uuid(),
  code: z.string().min(1),
  name: z.string().min(1),
  aggMethod: z.string().min(1),
  inputMode: z.string().min(1),
  valueType: z.string().min(1),
  unit: z.string().nullable(),
  signConvention: z.string().min(1),
  parentId: z.string().uuid().nullable(),
  components: z.array(catalogueComponentSchema),
});

export const catalogueCurrencySchema = z.object({
  code: z.string().min(1),
  minorUnit: z.number().int().nonnegative(),
  name: z.string().min(1),
});

export const catalogueDimensionTupleSchema = z.object({
  tupleId: z.string().uuid(),
  signature: z.string(),
});

export const catalogueResponseSchema = z.object({
  indicators: z.array(catalogueIndicatorSchema),
  currencies: z.array(catalogueCurrencySchema),
  dimensionTuples: z.array(catalogueDimensionTupleSchema),
});

export type CatalogueComponent = z.infer<typeof catalogueComponentSchema>;
export type CatalogueIndicator = z.infer<typeof catalogueIndicatorSchema>;
export type CatalogueCurrency = z.infer<typeof catalogueCurrencySchema>;
export type CatalogueDimensionTuple = z.infer<typeof catalogueDimensionTupleSchema>;
export type CatalogueResponse = z.infer<typeof catalogueResponseSchema>;
