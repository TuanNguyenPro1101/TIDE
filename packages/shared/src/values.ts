import { z } from 'zod';

export const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/, 'Currency codes must be ISO-style uppercase codes.');
export type CurrencyCode = z.infer<typeof currencyCodeSchema>;

export const moneySchema = z.object({
  amountMinor: z.number().int().safe(),
  currencyCode: currencyCodeSchema,
});
export type Money = z.infer<typeof moneySchema>;

export const valueTypeSchema = z.enum(['MONEY', 'RATIO', 'QUANTITY', 'COUNT']);
export type ValueType = z.infer<typeof valueTypeSchema>;

const finiteNumberSchema = z.number().finite();

export const moneyValueSchema = z.object({
  valueType: z.literal('MONEY'),
  value: moneySchema,
});

export const ratioValueSchema = z.object({
  valueType: z.literal('RATIO'),
  value: finiteNumberSchema,
});

export const quantityValueSchema = z.object({
  valueType: z.literal('QUANTITY'),
  value: finiteNumberSchema,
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
