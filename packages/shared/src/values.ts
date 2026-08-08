import { z } from 'zod';

export const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/, 'Currency codes must be ISO-style uppercase codes.');
export type CurrencyCode = z.infer<typeof currencyCodeSchema>;

/** The exact decimal shape accepted by fact_value.value_num NUMERIC(38,9). */
export const decimalStringSchema = z.string().regex(
  /^[+-]?(?:\d{1,29}(?:\.\d{1,9})?|\.\d{1,9})$/,
  'Values must be decimal strings with at most 29 integer and 9 fractional digits.',
);

export const valueTypeSchema = z.enum(['MONEY', 'RATIO', 'QUANTITY', 'COUNT']);
export type ValueType = z.infer<typeof valueTypeSchema>;

export const moneyValueSchema = z.object({
  valueType: z.literal('MONEY'),
  value: decimalStringSchema,
  currencyCode: currencyCodeSchema,
});

export const ratioValueSchema = z.object({
  valueType: z.literal('RATIO'),
  value: decimalStringSchema,
});

export const quantityValueSchema = z.object({
  valueType: z.literal('QUANTITY'),
  value: decimalStringSchema,
});

export const countValueSchema = z.object({
  valueType: z.literal('COUNT'),
  value: z.number().int().safe(),
});

export const indicatorValueSchema = z.discriminatedUnion('valueType', [
  moneyValueSchema,
  ratioValueSchema,
  quantityValueSchema,
  countValueSchema,
]);
export type IndicatorValue = z.infer<typeof indicatorValueSchema>;
